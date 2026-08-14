// 本地完整测试：抓图 → 识图(自动重试) → 校验 → 打印汇总（不写库）
require('dotenv').config();
const { fetchScreen } = require('./fetch_fgj');
const { recognize } = require('./vision');
const { validate } = require('./parse_data');

async function run() {
  const img = await fetchScreen();
  console.log('1. 抓图:', img.sizeKB + 'KB');

  let data = null, lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      data = await recognize(img.path);
      console.log(`2. 识图第${attempt}次完成`);
      validate(data);
      console.log('3. ✅ 校验全部通过');
      break;
    } catch (e) {
      lastErr = e;
      console.warn(`   第${attempt}次校验未通过: ${e.message.split('\n').slice(0,3).join('; ')}`);
      if (attempt === 3) throw lastErr;
    }
  }

  const a = data.available.find(r => r.region === '合计');
  const n = data.new_deal.find(r => r.region === '合计');
  const s = data.second_deal.find(r => r.region === '合计');
  const dtSum = data.deal_type.reduce((s2, r) => s2 + (Number(r.houses) || 0), 0);
  console.log('   可售合计:', a.total_houses, '住宅:', a.residential_houses);
  console.log('   新房成交:', n.deal_houses, '住宅:', n.residential_deal_houses);
  console.log('   二手成交:', s.deal_houses, '住宅:', s.residential_deal_houses);
  console.log('   类型表:', data.deal_type.map(r => `${r.type}:${r.houses}`).join(' '), '求和:', dtSum);
  console.log('   预售:', data.presell.map(p => `${p.type}/${p.period}: ${p.houses}套`).join(', '));
  require('fs').writeFileSync('test_output.json', JSON.stringify(data, null, 2));
  console.log('   原始数据已存 test_output.json');
}

run().catch(e => { console.error('❌ 失败:', e.message); process.exit(1); });
