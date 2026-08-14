/**
 * 抓取杭州房管局数据大屏图片
 * 原样迁移自本地 fetch_fgj.js，输出 fgj_screen.png
 */
const https = require('https');
const fs = require('fs');
const path = require('path');

const URL = 'https://zwfw.fgj.hangzhou.gov.cn/hzfcweb_ifs/interaction/scxx';

function fetch(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9'
      },
      timeout: 30000
    }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => resolve(data));
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(new Error('timeout')); });
  });
}

async function fetchScreen(saveArchive = false) {
  const html = await fetch(URL);
  const m = html.match(/src="data:image\/png;base64,([A-Za-z0-9+/=]+)"/);
  if (!m) {
    throw new Error('未找到 base64 图片数据');
  }
  const buf = Buffer.from(m[1], 'base64');
  const outPath = path.join(__dirname, 'fgj_screen.png');
  fs.writeFileSync(outPath, buf);
  let archivePath = null;
  if (saveArchive) {
    // 按日期归档一份，保留每天的抓图（GMT+8）
    const d = new Date(Date.now() + 8 * 3600 * 1000);
    const dateStr = d.toISOString().slice(0, 10);
    const archiveDir = path.join(__dirname, 'fgj_archive');
    fs.mkdirSync(archiveDir, { recursive: true });
    archivePath = path.join(archiveDir, `fgj_screen_${dateStr}.png`);
    fs.writeFileSync(archivePath, buf);
  }
  return { path: outPath, sizeKB: Math.round(buf.length / 1024), archivePath };
}

module.exports = { fetchScreen };
