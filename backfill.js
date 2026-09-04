/**
 * 数据回填 — 补录因识图失败而缺失的历史数据
 *
 * 场景：某天 22:30 归档图已存 COS，但识图/校验失败（如模型过期 403），
 * 导致数据库缺当天数据。回填 = 从 COS 下载当天归档图 → 识图校验 → 按该日期入库。
 *
 * 用法：
 *   CLI:    node backfill.js 2026-09-01 [2026-09-02 ...]   # 回填指定日期
 *           node backfill.js --all                          # 扫描 COS 全部归档日期，自动补缺失的
 *   API:    POST /api/backfill {"date":"2026-09-01"}   或  {"all":true}
 *
 * 注意：COS 走微信云托管内网免鉴权接口（getauth），只能在云托管环境运行；
 *      本地跑会因拿不到临时密钥失败。
 */
const fs = require('fs');
const path = require('path');
const { downloadFromCos, listArchiveDates } = require('./fetch_fgj');
const { recognize } = require('./vision');
const { validate } = require('./parse_data');
const db = require('./db');

// ===== 图片来源：优先本地目录（打进部署包，不依赖 COS 内网网关），否则走 COS =====
const LOCAL_SRC_DIR = process.env.BACKFILL_SOURCE_DIR || path.join(__dirname, 'backfill_src');

// 本地源目录里的归档日期（backfill_src/fgj_screen_YYYY-MM-DD.png）
function localDates() {
  if (!fs.existsSync(LOCAL_SRC_DIR)) return null; // 目录不存在 → 未配置本地源
  const files = fs.readdirSync(LOCAL_SRC_DIR);
  const dates = files
    .map(f => f.match(/^fgj_screen_(\d{4}-\d{2}-\d{2})\.png$/))
    .filter(Boolean)
    .map(m => m[1])
    .sort();
  if (dates.length === 0) console.warn(`[backfill] 本地源目录 ${LOCAL_SRC_DIR} 为空（没有 fgj_screen_*.png）`);
  return dates;
}

function localFileFor(date) {
  const p = path.join(LOCAL_SRC_DIR, `fgj_screen_${date}.png`);
  return fs.existsSync(p) ? p : null;
}

// 下载→识图→校验→按 date 入库，返回 { date, status }
async function backfillOne(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`日期格式错误: ${date}（应为 YYYY-MM-DD）`);
  const cloudPath = `fgj_archive/fgj_screen_${date}.png`;
  let imgPath = null;
  let tmp = null;
  try {
    // 优先用本地打包的图，没有再尝试 COS
    imgPath = localFileFor(date);
    if (imgPath) {
      console.log(`[backfill] 使用本地源 ${path.relative(__dirname, imgPath)}`);
    } else if (process.env.BACKFILL_SOURCE_DIR) {
      throw new Error(`本地源目录 ${LOCAL_SRC_DIR} 里没有 ${date} 的图`);
    } else {
      tmp = path.join(__dirname, `fgj_backfill_${date}.png`);
      console.log(`[backfill] 下载 ${cloudPath}`);
      await downloadFromCos(cloudPath, tmp);
      imgPath = tmp;
    }
    console.log(`[backfill] 开始识图...`);
    // 识图失败自动重试，最多 3 次（与定时任务一致）
    let data = null;
    let lastErr = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        data = await recognize(imgPath);
        validate(data);
        console.log(`[backfill] 第${attempt}次识图校验通过`);
        break;
      } catch (e) {
        lastErr = e;
        console.warn(`[backfill] 第${attempt}次识图/校验未通过: ${e.message.split('\n').slice(0, 2).join('; ')}`);
        if (attempt === 3) throw lastErr;
      }
    }
    const saved = await db.saveDaily(data, date);
    console.log(`[backfill] ✅ ${date} 入库完成`);
    return { date, status: 'success' };
  } catch (e) {
    console.error(`[backfill] ❌ ${date} 失败:`, e.message.split('\n').slice(0, 3).join('; '));
    return { date, status: 'failed', error: e.message };
  } finally {
    if (tmp && fs.existsSync(tmp)) { try { fs.unlinkSync(tmp); } catch (_) {} }
  }
}

// 扫描全部候选日期（本地源目录优先，其次 COS），列出数据库中缺失的
async function listMissing() {
  let archiveDates = null;
  const ld = localDates();
  if (ld !== null) {
    archiveDates = ld;
    console.log(`[backfill] 图片来源: 本地源目录 ${LOCAL_SRC_DIR}（共 ${ld.length} 天）`);
  } else {
    archiveDates = await listArchiveDates();
    console.log(`[backfill] 图片来源: COS 归档（共 ${archiveDates.length} 天，最晚 ${archiveDates[archiveDates.length - 1] || '无'}）`);
    if (archiveDates.length === 0) console.warn('[backfill] COS 归档目录为空：确认 COS_BUCKET/COS_REGION 配置及归档图是否真在 fgj_archive/ 前缀下');
  }
  const missing = [];
  for (const d of archiveDates) {
    try {
      if (!(await db.hasDate(d))) missing.push(d);
    } catch (e) {
      console.warn(`[backfill] 查询 ${d} 状态失败:`, e.message);
    }
  }
  console.log(`[backfill] 数据库中缺失 ${missing.length} 天: ${missing.join(', ') || '无'}`);
  return { archiveTotal: archiveDates.length, archiveDates, missing, source: ld !== null ? 'local' : 'cos' };
}

// 回填全部缺失日期，返回逐日结果
async function backfillMissing() {
  const { missing } = await listMissing();
  if (missing.length === 0) return { ok: true, results: [], message: '没有缺失日期' };
  const results = [];
  for (const d of missing) {
    results.push(await backfillOne(d));
  }
  return { ok: true, results };
}

// ===== CLI 入口 =====
if (require.main === module) {
  require('dotenv').config();
  const args = process.argv.slice(2);
  (async () => {
    try {
      await db.init();
      if (args.includes('--all')) {
        console.log('[backfill] 扫描模式 --all');
        const r = await backfillMissing();
        console.log(JSON.stringify(r, null, 2));
      } else if (args.length === 0) {
        console.log('用法: node backfill.js 2026-09-01 [更多日期...] 或 node backfill.js --all');
        process.exit(1);
      } else {
        for (const d of args) await backfillOne(d);
      }
      process.exit(0);
    } catch (e) {
      console.error('[backfill] 整体失败:', e.message);
      process.exit(1);
    }
  })();
}

module.exports = { backfillOne, backfillMissing, listMissing };
