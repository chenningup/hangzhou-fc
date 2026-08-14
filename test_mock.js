/**
 * 本地模拟测试：mock mysql2/promise，验证 db.js 的 SQL 执行序列
 * 不依赖真实 MySQL，检查：
 *  1. init(): CREATE DATABASE → USE → 5 条 CREATE TABLE 逐条执行
 *  2. saveDaily(): USE → DELETE(5表) → INSERT(5表) → COMMIT
 */
const path = require('path');

// ---- mock mysql2/promise ----
const calls = [];
function makeConn() {
  return {
    query: async (sql, params) => {
      calls.push({ sql: typeof sql === 'string' ? sql : String(sql), params });
      return [[], []];
    },
    beginTransaction: async () => { calls.push({ sql: 'BEGIN', params: undefined }); },
    commit: async () => { calls.push({ sql: 'COMMIT', params: undefined }); },
    rollback: async () => { calls.push({ sql: 'ROLLBACK', params: undefined }); },
    release: async () => {},
  };
}
const mockPool = {
  getConnection: async () => makeConn(),
};
require.cache[require.resolve('mysql2/promise')] = {
  id: 'mysql2/promise',
  filename: 'mysql2/promise',
  loaded: true,
  exports: { createPool: () => mockPool },
};

process.env.MYSQL_ADDRESS = '10.7.111.219:3306';
process.env.MYSQL_USERNAME = 'root';
process.env.MYSQL_PASSWORD = 'test-password'; // mock 测试不真连库，占位即可
process.env.MYSQL_DATABASE = 'hangzhou_fc';

const db = require('./db');

(async () => {
  let pass = 0, fail = 0;
  const check = (name, cond) => {
    if (cond) { pass++; console.log('  ✅ ' + name); }
    else { fail++; console.log('  ❌ ' + name); }
  };

  console.log('== 测试 init() ==');
  await db.init();
  const creates = calls.filter(c => /CREATE TABLE IF NOT EXISTS/.test(c.sql));
  check('执行了 CREATE DATABASE', calls.some(c => /CREATE DATABASE IF NOT EXISTS/.test(c.sql)));
  check('执行了 USE hangzhou_fc', calls.some(c => c.sql === 'USE `hangzhou_fc`'));
  check('5 条 CREATE TABLE 逐条执行', creates.length === 5);
  check('表1 new_house_available', creates.some(c => c.sql.includes('new_house_available')));
  check('表2 new_house_presell', creates.some(c => c.sql.includes('new_house_presell')));
  check('表3 new_house_deal_region', creates.some(c => c.sql.includes('new_house_deal_region')));
  check('表4 second_house_deal_region', creates.some(c => c.sql.includes('second_house_deal_region')));
  check('表5 deal_type', creates.some(c => c.sql.includes('deal_type')));
  check('CREATE TABLE 均为单条(无分号拼接)', creates.every(c => c.sql.trim().endsWith('utf8mb4')));

  console.log('== 测试 saveDaily() ==');
  calls.length = 0;
  const fakeData = {
    available: [
      { region: '合计', total_houses: 80701, total_area: 100, residential_houses: 38723, residential_area: 80 },
      { region: '上城区', total_houses: 1000, total_area: 10, residential_houses: 800, residential_area: 8 },
    ],
    presell: [
      { region: '全部', type: '全部', period: '本月', houses: 1001, area: 10 },
      { region: '住宅', type: '住宅', period: '本月', houses: 947, area: 9 },
    ],
    new_deal: [
      { region: '合计', deal_houses: 75, deal_area: 5, residential_deal_houses: 56, residential_deal_area: 4 },
    ],
    second_deal: [
      { region: '合计', deal_houses: 171, deal_area: 12, residential_deal_houses: 152, residential_deal_area: 10 },
    ],
    deal_type: [
      { type: '住宅', houses: 56, area: 4 },
      { type: '写字楼', houses: 9, area: 1 },
    ],
  };
  const date = await db.saveDaily(fakeData);
  check('返回日期', /^\d{4}-\d{2}-\d{2}$/.test(date));
  check('BEGIN 事务', calls.some(c => c.sql === 'BEGIN'));
  check('DELETE 5 表', calls.filter(c => /^DELETE FROM/.test(c.sql)).length === 5);
  check('DELETE 带日期参数', calls.filter(c => /^DELETE FROM/.test(c.sql)).every(c => Array.isArray(c.params) && c.params.length === 1));
  check('INSERT 2 条 available', calls.filter(c => c.sql.includes('INSERT INTO new_house_available')).length === 2);
  check('INSERT 2 条 presell', calls.filter(c => c.sql.includes('INSERT INTO new_house_presell')).length === 2);
  check('INSERT 1 条 new_deal', calls.filter(c => c.sql.includes('INSERT INTO new_house_deal_region')).length === 1);
  check('INSERT 1 条 second_deal', calls.filter(c => c.sql.includes('INSERT INTO second_house_deal_region')).length === 1);
  check('INSERT 2 条 deal_type', calls.filter(c => c.sql.includes('INSERT INTO deal_type')).length === 2);
  check('COMMIT 提交', calls.some(c => c.sql === 'COMMIT'));
  check('无 ROLLBACK', !calls.some(c => c.sql === 'ROLLBACK'));

  console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
  process.exit(fail > 0 ? 1 : 0);
})().catch(e => { console.error('测试崩溃:', e); process.exit(2); });
