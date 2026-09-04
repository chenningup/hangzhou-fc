/**
 * 杭州房产数据日报 — 微信云托管主服务
 * - HTTP API：/api/report(最新) /api/history(历史) /api/run(手动触发抓取)
 * - 定时任务：每天 23:00 自动抓取+识图+校验+入库
 */
require('dotenv').config();
const express = require('express');
const cron = require('node-cron');
const { fetchScreen } = require('./fetch_fgj');
const { listArchiveDates } = require('./fetch_fgj');
const { recognize } = require('./vision');
const { validate } = require('./parse_data');
const db = require('./db');
const { backfillOne, backfillMissing, listMissing } = require('./backfill');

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
      const date = req.query.date || (await conn.query("SELECT DATE_FORMAT(MAX(record_date), '%Y-%m-%d') d FROM new_house_available"))[0][0].d;
      const q = async (sql, p) => (await conn.query(sql, p))[0];
      const r = {
        date,
        available: await q("SELECT region, total_houses, total_area, residential_houses, residential_area, DATE_FORMAT(record_date, '%Y-%m-%d') AS record_date FROM new_house_available WHERE record_date=? ORDER BY id", [date]),
        presell: await q("SELECT region, period, presell_houses, presell_area, DATE_FORMAT(record_date, '%Y-%m-%d') AS record_date FROM new_house_presell WHERE record_date=? ORDER BY id", [date]),
        new_deal: await q("SELECT region, deal_houses, deal_area, residential_deal_houses, residential_deal_area, DATE_FORMAT(record_date, '%Y-%m-%d') AS record_date FROM new_house_deal_region WHERE record_date=? ORDER BY id", [date]),
        second_deal: await q("SELECT region, deal_houses, deal_area, residential_deal_houses, residential_deal_area, DATE_FORMAT(record_date, '%Y-%m-%d') AS record_date FROM second_house_deal_region WHERE record_date=? ORDER BY id", [date]),
        deal_type: await q("SELECT deal_type, deal_houses, deal_area, DATE_FORMAT(record_date, '%Y-%m-%d') AS record_date FROM deal_type WHERE record_date=? ORDER BY id", [date]),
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

// 回填历史数据：POST {"date":"2026-09-01"} 或 {"all":true}
app.post('/api/backfill', async (req, res) => {
  try {
    const { date, all } = req.body || {};
    if (all) {
      const r = await backfillMissing();
      return res.json(r);
    }
    if (!date) return res.status(400).json({ ok: false, error: '需要 date 或 all 参数' });
    const r = await backfillOne(date);
    res.json({ ok: r.status === 'success', result: r });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// 列出 COS 归档中有、但数据库缺失的日期
app.get('/api/missing', async (req, res) => {
  try {
    res.json(await listMissing());
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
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

  // ===== 启动探针：确认部署的是哪版代码、回填配置是否生效 =====
  console.log('================= 启动配置 =================');
  console.log('[ver] 代码版本 v025 (2026-09-02，回填延迟20s+失败重试3次)');
  console.log('[cfg] VISION_MODEL        =', process.env.VISION_MODEL || '(默认 qwen3.8-max-0902)');
  console.log('[cfg] VISION_THINKING     =', process.env.VISION_THINKING === 'true' ? 'true(思考开)' : 'false(思考关)');
  console.log('[cfg] BACKFILL_ON_START   =', process.env.BACKFILL_ON_START || '(未设置 → 启动不回填)');
  console.log('[cfg] COS_BUCKET          =', process.env.COS_BUCKET ? `已配置(${process.env.COS_BUCKET})` : '(未配置 → 归档/回填都不可用!)');
  console.log('[cfg] COS_SECRET_ID/KEY   =', (process.env.COS_SECRET_ID && process.env.COS_SECRET_KEY) ? '已配置(永久密钥模式，最稳)' : '(未配置 → 走云托管内网 getauth)');
  console.log('[cfg] MYSQL_ADDRESS       =', process.env.MYSQL_ADDRESS ? '已配置' : '(未配置!)');
  console.log('[cfg] DASHSCOPE_API_KEY   =', process.env.DASHSCOPE_API_KEY ? '已配置' : '(未配置 → 识图不可用!)');
  console.log('=============================================');

  // COS 连通性探测：对象存储里到底存了哪些归档图（容器刚启动网络未就绪会误报，延迟 25s 再测）
  if (process.env.COS_BUCKET) {
    setTimeout(() => {
      listArchiveDates()
        .then(dates => console.log(`[cos] 连通性 OK：桶内归档图 ${dates.length} 张，最晚 ${dates[dates.length - 1] || '无'}`))
        .catch(e => console.error(`[cos] 连通性失败（对象存储暂时不可读）: ${(e.message || '').slice(0, 200)}`));
    }, 25000);
  }

  // 定时任务（云托管容器常驻，进程内定时）
  cron.schedule(CRON_EXPR, () => {
    runDaily(false).catch(e => console.error('[cron] 定时执行失败:', e.message));
  }, { timezone: 'Asia/Shanghai' });
  console.log(`[cron] 定时任务已注册: ${CRON_EXPR} (Asia/Shanghai)`);

  // 启动即回填：云托管无公网域名也能用，部署发布后自动补录缺失日期（识图失败的漏录）
  // 开启方式：环境变量 BACKFILL_ON_START=true
  // 幂等：只补数据库里没有的日期，重复部署不会重复入库
  if (process.env.BACKFILL_ON_START === 'true') {
    // 容器刚启动时内网网关(COS getauth)可能还没就绪，延迟 20s 再执行，失败自动重试 3 次
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    console.log('[backfill] BACKFILL_ON_START=true，20s 后启动自动回填（网络就绪后再跑）...');
    setTimeout(async () => {
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          console.log(`[backfill] 第${attempt}次扫描开始`);
          const r = await backfillMissing();
          console.log('[backfill] 启动回填完成:', JSON.stringify(r));
          break;
        } catch (e) {
          console.error(`[backfill] 第${attempt}次失败: ${(e.message || '').slice(0, 200)}`);
          if (attempt < 3) {
            console.log('[backfill] 10s 后重试...');
            await sleep(10000);
          }
        }
      }
    }, 20000);
  } else {
    console.log('[backfill] 未开启启动回填（BACKFILL_ON_START 未设为 true），跳过');
  }

  app.listen(PORT, () => {
    console.log(`[server] hangzhou-fc 已启动, 端口 ${PORT}`);
  });
})();

module.exports = app;
