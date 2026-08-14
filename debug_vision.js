// 只抓图+识图，输出原始 JSON 供排查
require('dotenv').config();
const fs = require('fs');
const { fetchScreen } = require('./fetch_fgj');
const { recognize } = require('./vision');

(async () => {
  try {
    const img = await fetchScreen();
    console.log('图片:', img.sizeKB + 'KB');
    const data = await recognize(img.path);
    fs.writeFileSync('raw_vision.json', JSON.stringify(data, null, 2));
    console.log('已保存 raw_vision.json');

    console.log('\n=== deal_type ===');
    data.deal_type.forEach(r => console.log(JSON.stringify(r)));
    console.log('=== new_deal 合计 ===');
    console.log(JSON.stringify(data.new_deal.find(r => r.region === '合计')));
  } catch (e) {
    console.error('失败:', e.message);
    process.exit(1);
  }
})();
