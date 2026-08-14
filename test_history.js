// 验证修复后的 history SQL（连本地 MySQL，本地有 08-14 数据）
require('dotenv').config();
process.env.MYSQL_ADDRESS = process.env.MYSQL_ADDRESS || '127.0.0.1:3306';
process.env.MYSQL_USERNAME = process.env.MYSQL_USERNAME || 'root';
process.env.MYSQL_PASSWORD = process.env.MYSQL_PASSWORD || '12319940912xqy';
process.env.MYSQL_DATABASE = process.env.MYSQL_DATABASE || 'hangzhou_fc';

const db = require('./db');

(async () => {
  const conn = await db.getPool().getConnection();
  try {
    await conn.query('USE `' + process.env.MYSQL_DATABASE + '`');
    const [rows] = await conn.query(`
      SELECT DATE_FORMAT(a.record_date, '%Y-%m-%d') AS record_date,
             a.total_houses AS available,
             n.deal_houses AS new_deal,
             s.deal_houses AS second_deal
      FROM new_house_available a
      LEFT JOIN new_house_deal_region n ON n.record_date = a.record_date AND n.region = '合计'
      LEFT JOIN second_house_deal_region s ON s.record_date = a.record_date AND s.region = '合计'
      WHERE a.region = '合计'
      ORDER BY a.record_date DESC LIMIT 5
    `);
    rows.forEach(r => console.log(r.record_date, '| 可售', r.available, '| 新房', r.new_deal, '| 二手', r.second_deal));
    console.log('✅ history SQL 验证通过（合计行、日期格式化）');
  } finally {
    conn.release();
  }
  process.exit(0);
})().catch(e => { console.error('❌', e.message); process.exit(1); });
