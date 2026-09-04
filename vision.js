/**
 * 千问 VL 识图 — 识别杭州房产数据大屏
 * 迁移自本地 vision.js，用 DashScope API 识别图片中的 5 张表格
 */
const fs = require('fs');
const path = require('path');
const https = require('https');

// 环境变量优先，内置 Key 兜底（与本地 vision.js 一致）
const BASE_URL = process.env.DASHSCOPE_BASE_URL || 'https://dashscope.aliyuncs.com/compatible-mode/v1';
const API_KEY = process.env.DASHSCOPE_API_KEY;
const MODEL = process.env.VISION_MODEL || 'qwen3.8-max-0902';

const PROMPT = `这是一张杭州市房产市场数据大屏截图。请完整读出以下5个表格的全部数据，数字精确到小数点后两位，不得遗漏或臆造：
①今日商品房可售信息（表格含14行：上城区/拱墅区/西湖区/滨江区/临平区/萧山区/余杭区/钱塘区/富阳区/桐庐县/建德市/淳安县/临安区 + 合计行；列为 可售套数/可售面积/住宅可售套数/住宅可售面积）
②新建商品房批准预售（全部/住宅 两类，每类含 本月/本年 两个统计周期；列为 套数/面积）
③今日商品房累计成交-房屋类型（住宅/商业用房/写字楼/其它；列为 成交套数/成交面积）
④今日商品房累计成交-区域（14行同①，列为 成交套数/成交面积/住宅成交套数/住宅成交面积）
⑤今日二手房累计成交（14行同①，列为 成交套数/成交面积/住宅成交套数/住宅成交面积）

请以严格的 JSON 格式输出，结构如下：
{
  "available": [{"region":"上城区","total_houses":0,"total_area":0,"residential_houses":0,"residential_area":0}, ...14行],
  "presell": [{"type":"全部","period":"本月","houses":0,"area":0}, ...4行],
  "deal_type": [{"type":"住宅","houses":0,"area":0}, ...],
  "new_deal": [{"region":"上城区","deal_houses":0,"deal_area":0,"residential_deal_houses":0,"residential_deal_area":0}, ...14行],
  "second_deal": [{"region":"上城区","deal_houses":0,"deal_area":0,"residential_deal_houses":0,"residential_deal_area":0}, ...14行]
}
只输出 JSON，不要输出任何其他文字。`;

function request(payload) {
  const url = new URL(BASE_URL.replace(/\/?$/, '/') + 'chat/completions');
  const body = JSON.stringify(payload);
  return new Promise((resolve, reject) => {
    const req = https.request(url, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${API_KEY}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
      },
      timeout: 120000
    }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        if (res.statusCode >= 400) return reject(new Error(`API ${res.statusCode}: ${data.slice(0, 300)}`));
        try {
          resolve(JSON.parse(data)?.choices?.[0]?.message?.content || data);
        } catch { resolve(data); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('vision timeout')));
    req.write(body);
    req.end();
  });
}

function extractJSON(text) {
  // 兼容模型返回带 ```json 包裹的情况
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) t = fence[1].trim();
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start < 0 || end < 0) throw new Error('返回内容中未找到 JSON');
  return JSON.parse(t.substring(start, end + 1));
}

async function recognize(imagePath) {
  const resolved = path.resolve(imagePath);
  if (!fs.existsSync(resolved)) throw new Error(`图片不存在: ${resolved}`);
  const data = fs.readFileSync(resolved);
  const imageUrl = `data:image/png;base64,${data.toString('base64')}`;
  const raw = await request({
    model: MODEL,
    messages: [{ role: 'user', content: [
      { type: 'image_url', image_url: { url: imageUrl } },
      { type: 'text', text: PROMPT },
    ]}],
    stream: false,
    max_tokens: 4000,
    temperature: 0.1,
    // qwen3.8-max-0902 是思考模型：思考开着全量识图会拖到超时（默认关）。
    // 需要开思考时设环境变量 VISION_THINKING=true
    enable_thinking: process.env.VISION_THINKING === 'true',
  });
  return extractJSON(raw);
}

module.exports = { recognize, PROMPT };
