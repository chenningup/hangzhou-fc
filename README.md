# 杭州房产数据日报（hangzhou-fc）

自动抓取杭州市住房保障和房产管理局网站的大屏数据（可售房源、新房成交、二手成交、预售），
识图解析后存入 MySQL，并通过微信小程序展示。每 2 小时自动抓取一次，每天 22:00 最后一次抓取归档图片。

## 项目结构

```
hangzhou-fc/
├── server.js            # 后端服务（Express）：/api/report /api/history /api/run /api/status
├── fetch_fgj.js         # 抓取房管局大屏图片 + 归档 + 上传对象存储(COS)
├── vision.js            # 千问 VL 识图（qwen3.8-max-0902，需 enable_thinking:false），提取 5 张表格为 JSON
├── parse_data.js        # 6 项数据校验（区域求和 = 官方合计）
├── db.js                # MySQL 建库建表 + 事务写入（当天覆盖、历史保留）
├── Dockerfile           # 微信云托管部署配置
├── package.json         # 依赖：express / mysql2 / node-cron / cos-nodejs-sdk-v5
├── .env.example         # 环境变量示例（复制为 .env 填写真实值）
│
└── miniapp/             # 微信小程序前端（微信开发者工具打开此目录）
    ├── app.js / app.json / app.wxss
    ├── pages/
    │   ├── index/       # 首页：总览卡片 + 分区列表 + 成交类型分布 + 预售汇总
    │   └── trend/       # 趋势页：近 7/14/30/90 天折线图 + 历史明细
    └── utils/           # api.js 请求封装 / format.js 格式化 / fmt.wxs 千分位
```

## 架构

```
房管局网站 ──抓图──> 识图(qwen3.7-plus) ──校验──> MySQL
                                                      │
小程序(wx.request) <── /api/report /api/history <─────┘
图片归档：每天22点 → 本地 fgj_archive/ + 对象存储(COS)
```

## 部署

### 微信云托管（后端）

1. 上传 `hangzhou-fc.zip`（打包 server.js/fetch_fgj.js/vision.js/parse_data.js/db.js/backfill.js/Dockerfile/package.json/package-lock.json/.env.example/.gitignore）
2. 配置环境变量：
   - `MYSQL_ADDRESS`（如 10.7.111.219:3306）
   - `MYSQL_USERNAME` / `MYSQL_PASSWORD` / `MYSQL_DATABASE`
   - `DASHSCOPE_API_KEY`（阿里云百炼，识图用）
   - `COS_BUCKET` / `COS_REGION`（对象存储，归档图片持久化，控制台-对象存储-存储配置获取）
3. 端口 80，发布后定时任务 `0 */2 * * *`（Asia/Shanghai）自动执行

### 本地运行

```bash
npm install
# 复制 .env.example 为 .env 填写真实值
node server.js   # 默认端口 3000
```

### 小程序

微信开发者工具导入 `miniapp/` 目录（测试号即可），
正式发布需在小程序后台配置 request 合法域名（云托管公网域名）。

## API

| 接口 | 说明 |
|------|------|
| `GET /` | 健康检查 |
| `POST /api/run` | 手动触发一次抓取（抓图→识图→校验→入库） |
| `GET /api/report?date=` | 最新（或指定日期）5 表数据 |
| `GET /api/history?limit=` | 合计行历史趋势 |
| `GET /api/status` | 服务状态与定时任务 |
| `GET /api/missing` | 列出 COS 归档中有、但数据库缺失的日期（识图失败漏录的） |
| `POST /api/backfill` | 回填缺失数据：`{"date":"2026-09-01"}` 或 `{"all":true}`（自动扫描补齐所有缺失日期） |

## 数据回填（识图失败后补录）

某天定时任务若抓图成功但识图失败（如模型过期/额度用尽），归档图已存 COS 但数据库缺当天数据。
重新部署修复后的代码即可自动补录，无需重抓大屏（当天数据无法重抓，必须用归档图）。

**方式一（推荐，无需域名）**：给云托管服务加环境变量 `BACKFILL_ON_START=true`，然后发布新版本。
容器启动时会自动扫描 COS 归档，把数据库缺失的日期逐天识图补录（幂等，已入库的日期自动跳过），
进度看服务日志即可。

**方式二（有公网访问时）**：
```bash
# 先看缺哪些天
curl "https://你的服务公网地址/api/missing"
# 补指定某天 / 一次性全补齐
curl -X POST "https://你的服务公网地址/api/backfill" -H "Content-Type: application/json" -d '{"date":"2026-09-01"}'
curl -X POST "https://你的服务公网地址/api/backfill" -H "Content-Type: application/json" -d '{"all":true}'
```
回填完成后如需避免每次重启都扫描，把 `BACKFILL_ON_START` 关掉或删除即可（留着也无害，空跑一次）。

## 说明

- 数据来自杭州市住房保障和房产管理局公开页面（https://zwfw.fgj.hangzhou.gov.cn/hzfcweb_ifs/interaction/scxx）
- "今日成交"为当天累计值，早上为 0，白天逐步增加，22:00 归档全天数据
- 实例需保持常驻（最小实例数 ≥1），否则进程内定时任务会随实例回收失效
- 识图模型可通过环境变量 `VISION_MODEL` 覆盖（默认 qwen3.8-max-0902）。注意 qwen3.8-max-0902 是思考模型，请求必须带 `enable_thinking: false`，否则识图会拖到超时；老模型 qwen3.7-plus 免费额度已耗尽（403）
