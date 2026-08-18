/**
 * 抓取杭州房管局数据大屏图片
 * 原样迁移自本地 fetch_fgj.js，输出 fgj_screen.png
 */
const https = require('https');
const fs = require('fs');
const path = require('path');

const URL = 'https://zwfw.fgj.hangzhou.gov.cn/hzfcweb_ifs/interaction/scxx';

// 微信云托管对象存储配置（控制台-对象存储-存储配置可查）
const COS_BUCKET = process.env.COS_BUCKET || '';
const COS_REGION = process.env.COS_REGION || 'ap-shanghai';

let cosInstance = null; // 懒初始化 COS SDK

function httpCall(url, method = 'GET', data = null) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const payload = data ? JSON.stringify(data) : null;
    const req = https.request({
      hostname: u.hostname,
      port: 443,
      path: u.pathname + u.search,
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {})
      },
      timeout: 15000
    }, (res) => {
      let body = '';
      res.on('data', c => body += c);
      res.on('end', () => resolve(body));
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
    if (payload) req.write(payload);
    req.end();
  });
}

// 获取 COS 临时密钥并初始化 SDK
async function getCos() {
  if (cosInstance) return cosInstance;
  const COS = require('cos-nodejs-sdk-v5');
  cosInstance = new COS({
    getAuthorization: async (options, callback) => {
      try {
        // 微信云托管内网免鉴权接口：获取对象存储临时密钥
        const res = await httpCall('https://api.weixin.qq.com/_/cos/getauth', 'GET');
        const info = JSON.parse(res);
        callback({
          TmpSecretId: info.TmpSecretId,
          TmpSecretKey: info.TmpSecretKey,
          SecurityToken: info.Token,
          ExpiredTime: info.ExpiredTime
        });
      } catch (e) {
        console.error('[cos] 获取临时密钥失败:', e.message);
        callback(e);
      }
    }
  });
  return cosInstance;
}

// 上传文件到对象存储（归档图），返回 COS 文件 key
async function uploadToCos(localPath, cloudPath) {
  if (!COS_BUCKET) {
    console.warn('[cos] 未配置 COS_BUCKET，跳过对象存储上传');
    return null;
  }
  try {
    const cos = await getCos();
    const res = await cos.putObject({
      Bucket: COS_BUCKET,
      Region: COS_REGION,
      Key: cloudPath,
      Body: fs.createReadStream(localPath),
      ContentType: 'image/png',
      // 文件元数据：标记上传者（openid 用系统占位），保证小程序端可访问
      Headers: {
        'x-cos-meta-fileid': 'eyJvcGVuaWQiOiJzeXN0ZW0iLCJidWNrZXQiOiJzeXN0ZW0iLCJwYXRoIjoic3lzdGVtIn0='
      }
    });
    if (res.statusCode >= 200 && res.statusCode < 300) {
      console.log(`[cos] 已上传 ${cloudPath} (${res.statusCode})`);
      return cloudPath;
    }
    console.warn('[cos] 上传失败 statusCode=', res.statusCode);
    return null;
  } catch (e) {
    console.error('[cos] 上传异常:', e.message);
    return null;
  }
}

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
  let cosPath = null;
  if (saveArchive) {
    // 按日期归档一份，保留每天的抓图（GMT+8）
    const d = new Date(Date.now() + 8 * 3600 * 1000);
    const dateStr = d.toISOString().slice(0, 10);
    const archiveDir = path.join(__dirname, 'fgj_archive');
    fs.mkdirSync(archiveDir, { recursive: true });
    archivePath = path.join(archiveDir, `fgj_screen_${dateStr}.png`);
    fs.writeFileSync(archivePath, buf);
    // 同步上传到对象存储（持久保存，不随容器销毁）
    try {
      cosPath = await uploadToCos(archivePath, `fgj_archive/fgj_screen_${dateStr}.png`);
    } catch (e) {
      console.error('[cos] 归档上传失败:', e.message);
    }
  }
  return { path: outPath, sizeKB: Math.round(buf.length / 1024), archivePath, cosPath };
}

module.exports = { fetchScreen, uploadToCos };
