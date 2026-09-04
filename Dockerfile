# 杭州房产数据日报 — 微信云托管镜像
FROM node:20-slim

WORKDIR /app

# 先复制依赖清单，利用缓存
COPY package.json ./
RUN npm install --production --registry=https://registry.npmmirror.com

# 复制业务代码
COPY server.js fetch_fgj.js vision.js parse_data.js db.js backfill.js ./

# 时区（定时任务用 Asia/Shanghai）
ENV TZ=Asia/Shanghai

EXPOSE 80

CMD ["node", "server.js"]
