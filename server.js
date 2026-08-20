/**
 * 杭州房产数据日报 — 微信云托管主服务
 * - HTTP API：/api/report(最新) /api/history(历史) /api/run(手动触发抓取)
 * - 定时任务：每天 23:00 自动抓取+识图+校验+入库
 */
require('dotenv').config();
const express = require('express');
const cron = require('node-cron');
const { fetchScreen } = require('./fetch_fgj');
const { recognize } = require('./vision');
const { validate } = require('./parse_data');
const db = require('./db');

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 80;
const CRON_EXPR = process.env.CRON_EXPR || '30 12-22/2 * * *'; // 每天12:30起每2小时一次（12:30/14:30/16:30/18:30/20:30/22:30），0点后不抓

// 每天最后一次抓取（GMT+8 22:30）才保存归档图片，其余抓取不存图
function shouldArchiveImage() {
  const h = new Date(Date.now() + 8 * 3600 * 1000).getUTCHours();
  return h >= 22;
}

let lastRun = null; // { time, date, status, summary }

async function runDaily(manual = false) {
  const startedAt = new Date();
  try {
    console.log(`[${startedAt.toISOString()}] ${manual ? '手动' : '定时'}抓取开始`);
    // 1. 抓图（仅每天最后一次抓取时归档图片）
    const img = await fetchScreen(shouldArchiveImage());
    console.log(`[fetch] 图片已保存 ${img.sizeKB}KB${img.archivePath ? '（已归档' + (img.cosPath ? '，已上传对象存储）' : '）') : '（不归档）'}`);
    // 2. 识图 + 3. 校验（失败自动重试，最多3次）
    let data = null;
    let lastErr = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        data = await recognize(img.path);
        console.log(`[vision] 第${attempt}次识图完成`);
        validate(data);
        console.log('[validate] 6项校验全部通过');
        break;
      } catch (e) {
        lastErr = e;
        console.warn(`[validate] 第${attempt}次校验未通过: ${e.message.split('\n').slice(0,3).join('; ')}`);
        if (attempt === 3) throw lastErr;
      }
    }
    // 4. 入库
    const date = await db.saveDaily(data);
    console.log(`[db] 入库完成 ${date}`);
    lastRun = { time: startedAt.toISOString(), date, status: 'success', summary: buildSummary(data) };
    return { ok: true, date, summary: lastRun.summary };
  } catch (e) {
    console.error('[run] 失败:', e.message);
    lastRun = { time: startedAt.toISOString(), date: null, status: 'failed', error: e.message };
    throw e;
  }
}

function buildSummary(data) {
  const availTotal = data.available.find(r => r.region === '合计');
  const newTotal = data.new_deal.find(r => r.region === '合计');
  const secTotal = data.second_deal.find(r => r.region === '合计');
  return {
    available: availTotal ? { houses: availTotal.total_houses, residential: availTotal.residential_houses } : null,
    newDeal: newTotal ? { houses: newTotal.deal_houses, residential: newTotal.residential_deal_houses } : null,
    secondDeal: secTotal ? { houses: secTotal.deal_houses, residential: secTotal.residential_deal_houses } : null,
  };
}

// ===== API =====
app.get('/', (req, res) => {
  res.json({ service: 'hangzhou-fc', status: 'ok', lastRun });
});

// 最新一条数据（所有表）
app.get('/api/report', async (req, res) => {
  try {
    const conn = await db.getPool().getConnection();
    try {
      await conn.query('USE `' + (process.env.MYSQL_DATABASE || 'hangzhou_fc') + '`');
      const date = req.query.date || (await conn.query('SELECT MAX(record_date) d FROM new_house_available'))[0][0].d;
      const q = async (sql, p) => (await conn.query(sql, p))[0];
      const r = {
        date,
        available: await q('SELECT * FROM new_house_available WHERE record_date=? ORDER BY id', [date]),
        presell: await q('SELECT * FROM new_house_presell WHERE record_date=? ORDER BY id', [date]),
        new_deal: await q('SELECT * FROM new_house_deal_region WHERE record_date=? ORDER BY id', [date]),
        second_deal: await q('SELECT * FROM second_house_deal_region WHERE record_date=? ORDER BY id', [date]),
        deal_type: await q('SELECT * FROM deal_type WHERE record_date=? ORDER BY id', [date]),
      };
      res.json(r);
    } finally { conn.release(); }
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 历史趋势（汇总级）
app.get('/api/history', async (req, res) => {
  try {
    const conn = await db.getPool().getConnection();
    try {
      await conn.query('USE `' + (process.env.MYSQL_DATABASE || 'hangzhou_fc') + '`');
      const limit = Math.min(Number(req.query.limit) || 30, 365);
      const [rows] = await conn.query(`
        SELECT DATE_FORMAT(a.record_date, '%Y-%m-%d') AS record_date,
               a.total_houses AS available,
               a.residential_houses AS available_residential,
               n.deal_houses AS new_deal,
               n.residential_deal_houses AS new_deal_residential,
               s.deal_houses AS second_deal,
               s.residential_deal_houses AS second_deal_residential
        FROM new_house_available a
        LEFT JOIN new_house_deal_region n ON n.record_date = a.record_date AND n.region = '合计'
        LEFT JOIN second_house_deal_region s ON s.record_date = a.record_date AND s.region = '合计'
        WHERE a.region = '合计'
        ORDER BY a.record_date DESC LIMIT ?
      `, [limit]);
      res.json({ rows });
    } finally { conn.release(); }
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 手动触发一次抓取
app.post('/api/run', async (req, res) => {
  try {
    const result = await runDaily(true);
    res.json(result);
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// 任务状态
app.get('/api/status', (req, res) => {
  res.json({ lastRun, cron: CRON_EXPR, time: new Date().toISOString() });
});

// ===== 启动 =====
(async () => {
  try {
    await db.init();
    console.log('[db] 连接成功');
  } catch (e) {
    console.error('[db] 初始化失败:', e.message);
    // 不退出，API 仍可启动（健康检查用）
  }

  // 定时任务（云托管容器常驻，进程内定时）
  cron.schedule(CRON_EXPR, () => {
    runDaily(false).catch(e => console.error('[cron] 定时执行失败:', e.message));
  }, { timezone: 'Asia/Shanghai' });
  console.log(`[cron] 定时任务已注册: ${CRON_EXPR} (Asia/Shanghai)`);

  app.listen(PORT, () => {
    console.log(`[server] hangzhou-fc 已启动, 端口 ${PORT}`);
  });
})();

module.exports = app;
