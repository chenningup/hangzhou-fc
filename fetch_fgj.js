/**
 * 抓取杭州房管局数据大屏图片
 * 原样迁移自本地 fetch_fgj.js，输出 fgj_screen.png
 */
const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL: NodeURL } = require('url'); // 显式引入，避免与下方 URL 常量冲突

const PAGE_URL = 'https://zwfw.fgj.hangzhou.gov.cn/hzfcweb_ifs/interaction/scxx';

// 微信云托管对象存储配置（控制台-对象存储-存储配置可查）
const COS_BUCKET = process.env.COS_BUCKET || '';
const COS_REGION = process.env.COS_REGION || 'ap-shanghai';

let cosInstance = null; // 懒初始化 COS SDK

function httpCall(url, method = 'GET', data = null) {
  return new Promise((resolve, reject) => {
    const u = new NodeURL(url);
    const payload = data ? JSON.stringify(data) : null;
    const req = https.request({
      hostname: u.hostname,
      port: 443,
      path: u.pathname + u.search,
      method,
      // 云托管容器内访问 api.weixin.qq.com 走内网网关，TLS 证书为内网自签名，
      // Node 默认校验会报 self-signed certificate，需跳过证书校验（仅限本内网接口）
      rejectUnauthorized: false,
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

// 请求内网 getauth（先试 https，云托管部分网络只开 http:80，失败自动换 http）
function cosAuthRequest(url, tryHttps = true) {
  const mod = tryHttps ? https : http;
  return new Promise((resolve, reject) => {
    const u = new NodeURL(url);
    const req = mod.request({
      hostname: u.hostname,
      port: u.port || (tryHttps ? 443 : 80),
      path: u.pathname + u.search,
      method: 'GET',
      // 内网自签名证书，跳过校验
      ...(tryHttps ? { rejectUnauthorized: false } : {}),
      timeout: 10000,
    }, (res) => {
      let body = '';
      res.on('data', c => body += c);
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('getauth timeout')));
    req.end();
  });
}

// 获取 COS 临时密钥并初始化 SDK
async function getCos() {
  if (cosInstance) return cosInstance;
  const COS = require('cos-nodejs-sdk-v5');

  // 模式一：永久密钥（配置 COS_SECRET_ID / COS_SECRET_KEY 后不依赖云托管内网网关，最稳）
  if (process.env.COS_SECRET_ID && process.env.COS_SECRET_KEY) {
    console.log('[cos] 使用永久密钥模式（COS_SECRET_ID/COS_SECRET_KEY）');
    cosInstance = new COS({
      SecretId: process.env.COS_SECRET_ID,
      SecretKey: process.env.COS_SECRET_KEY,
    });
    return cosInstance;
  }

  // 模式二：微信云托管内网免鉴权接口获取临时密钥
  console.log('[cos] 使用内网临时密钥模式（getauth）');
  const base = 'https://api.weixin.qq.com/_/cos/getauth';
  let lastErr = null;
  for (const scheme of [true, false]) { // true=https, false=http
    try {
      const r = await cosAuthRequest(base, scheme);
      if (r.status >= 400) throw new Error(`HTTP ${r.status}`);
      let info;
      try {
        info = JSON.parse(r.body);
      } catch (parseErr) {
        throw new Error('返回非 JSON: ' + r.body.slice(0, 200));
      }
      if (!info.TmpSecretId || !info.TmpSecretKey || !info.Token) {
        throw new Error('返回缺少字段: ' + JSON.stringify(info).slice(0, 200));
      }
      console.log(`[cos] getauth 成功 (${scheme ? 'https' : 'http'})`);
      cosInstance = new COS({
        getAuthorization: (options, callback) => callback({
          TmpSecretId: info.TmpSecretId,
          TmpSecretKey: info.TmpSecretKey,
          SecurityToken: info.Token,
          ExpiredTime: info.ExpiredTime
        })
      });
      return cosInstance;
    } catch (e) {
      lastErr = e;
      console.warn(`[cos] getauth ${scheme ? 'https' : 'http'} 失败: ${e.message.slice(0, 150)}`);
    }
  }
  throw new Error('获取 COS 密钥失败: ' + (lastErr && lastErr.message));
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

// 从对象存储下载归档图到本地（回填用）
async function downloadFromCos(cloudPath, localPath) {
  if (!COS_BUCKET) throw new Error('[cos] 未配置 COS_BUCKET，无法下载归档图');
  const cos = await getCos();
  return new Promise((resolve, reject) => {
    cos.getObject({
      Bucket: COS_BUCKET,
      Region: COS_REGION,
      Key: cloudPath,
    }, (err, data) => {
      if (err) return reject(new Error(`[cos] 下载失败 ${cloudPath}: ${err.message || err}`));
      fs.writeFileSync(localPath, data.Body);
      resolve(localPath);
    });
  });
}

// 列出对象存储上全部归档图日期（fgj_archive/fgj_screen_YYYY-MM-DD.png）
async function listArchiveDates() {
  if (!COS_BUCKET) throw new Error('[cos] 未配置 COS_BUCKET，无法列出归档图');
  const cos = await getCos();
  const res = await cos.getBucket({
    Bucket: COS_BUCKET,
    Region: COS_REGION,
    Prefix: 'fgj_archive/fgj_screen_',
  });
  const dates = (res.Contents || [])
    .map(c => c.Key)
    .filter(k => /fgj_archive\/fgj_screen_(\d{4}-\d{2}-\d{2})\.png$/.test(k))
    .map(k => k.match(/fgj_archive\/fgj_screen_(\d{4}-\d{2}-\d{2})\.png$/)[1])
    .sort();
  return dates;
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
  const html = await fetch(PAGE_URL);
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

module.exports = { fetchScreen, uploadToCos, downloadFromCos, listArchiveDates };
