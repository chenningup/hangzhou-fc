// 测试 MySQL 连接（先试云内网地址，连不上就提示）
require('dotenv').config();
const mysql = require('mysql2/promise');

async function test(addr) {
  const [host, port] = addr.split(':');
  try {
    const conn = await mysql.createConnection({
      host, port: Number(port || 3306),
      user: process.env.MYSQL_USERNAME || 'root',
      password: process.env.MYSQL_PASSWORD || '',
      connectTimeout: 8000,
    });
    const [rows] = await conn.query('SELECT VERSION() v, NOW() n');
    console.log(`✅ 连接成功 ${addr}:`, rows[0].v, rows[0].n);
    await conn.end();
    return true;
  } catch (e) {
    console.log(`❌ 连接失败 ${addr}:`, e.message.split('\n')[0]);
    return false;
  }
}

(async () => {
  const addrs = [process.env.MYSQL_ADDRESS, '10.7.111.219:3306'];
  for (const a of addrs) {
    if (!a) continue;
    await test(a);
  }
})();
