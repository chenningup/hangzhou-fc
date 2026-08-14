/**
 * 本地初始化：调用 db.js 的 init()，由程序自动建库建表（与云上同一套代码）
 * 用法: node local_init.js
 */
require('dotenv').config();
// 密码等敏感信息只从 .env 读取，禁止硬编码
if (!process.env.MYSQL_PASSWORD) {
  console.error('请先在 .env 中配置 MYSQL_PASSWORD');
  process.exit(1);
}
process.env.MYSQL_ADDRESS = process.env.MYSQL_ADDRESS || '127.0.0.1:3306';
process.env.MYSQL_USERNAME = process.env.MYSQL_USERNAME || 'root';
process.env.MYSQL_DATABASE = process.env.MYSQL_DATABASE || 'hangzhou_fc';

const db = require('./db');

(async () => {
  try {
    await db.init();
    console.log('✅ [db] 本地建库建表完成（程序自动创建，与云上一致）');
    process.exit(0);
  } catch (e) {
    console.error('❌ 初始化失败:', e.message);
    process.exit(1);
  }
})();
