/** 对比 qwen3.5-omni-plus vs qwen3.7-plus：耗时 + 数据一致性 + 校验 */
require('dotenv').config();
const { recognize } = require('./vision');
const { validate } = require('./parse_data');

const IMG = 'C:/Users/XuChenNing/.qclaw/workspace/hangzhou-fc/fgj_screen.png';

async function runOnce(model) {
  const t0 = Date.now();
  let data;
  try {
    data = await recognize(IMG);
  } catch (e) {
    return { model, error: e.message.split('\n')[0], ms: Date.now() - t0 };
  }
  const ms = Date.now() - t0;
  let valid = true, vErr = '';
  try { validate(data); } catch (e) { valid = false; vErr = e.message.split('\n').slice(0,2).join(' | '); }
  const a = data.available?.find(r => r.region === '合计');
  const n = data.new_deal?.find(r => r.region === '合计');
  const s = data.second_deal?.find(r => r.region === '合计');
  const p = data.presell?.find(r => r.type === '全部' && r.period === '本月');
  const dt = data.deal_type?.map(r => `${r.type}:${r.houses}`).join(',');
  return {
    model, ms: (ms / 1000).toFixed(0) + 's', valid, vErr,
    可售: a?.total_houses, 可售住宅: a?.residential_houses,
    新房: n?.deal_houses, 二手: s?.deal_houses,
    预售本月: p?.houses, deal_type: dt,
    rows: `avail=${data.available?.length} presell=${data.presell?.length} dt=${data.deal_type?.length} nd=${data.new_deal?.length} sd=${data.second_deal?.length}`
  };
}

(async () => {
  console.log('===== 模型对比（同一张截图 fgj_screen.png 8:00）=====\n');
  const r1 = await runOnce('qwen3.5-omni-plus');
  console.log('【qwen3.5-omni-plus】');
  console.log(JSON.stringify(r1, null, 1), '\n');
  const r2 = await runOnce('qwen3.7-plus');
  console.log('【qwen3.7-plus】');
  console.log(JSON.stringify(r2, null, 1), '\n');
  // 关键数字对比
  if (!r1.error && !r2.error) {
    console.log('===== 关键数据一致性 =====');
    const keys = ['可售', '可售住宅', '新房', '二手', '预售本月'];
    keys.forEach(k => {
      const same = r1[k] === r2[k];
      console.log(`${k}: omni=${r1[k]} vs 3.7=${r2[k]} ${same ? '✅一致' : '❌不一致'}`);
    });
  }
})();
