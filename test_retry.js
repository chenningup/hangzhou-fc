/**
 * 模拟 ECONNRESET 重试：第一次 saveDaily 连接失败，验证重建连接池后重试成功
 */
const calls = [];
let failFirst = true;
let poolCount = 0;

function makeConn() {
  return {
    query: async (sql, params) => {
      if (failFirst && /^USE/.test(String(sql))) {
        failFirst = false;
        const e = new Error('read ECONNRESET');
        e.code = 'ECONNRESET';
        throw e;
      }
      calls.push({ sql: typeof sql === 'string' ? sql : String(sql), params });
      return [[], []];
    },
    beginTransaction: async () => { calls.push({ sql: 'BEGIN', params: undefined }); },
    commit: async () => { calls.push({ sql: 'COMMIT', params: undefined }); },
    rollback: async () => { calls.push({ sql: 'ROLLBACK', params: undefined }); },
    release: async () => {},
  };
}

const mockPools = [];
function fakeCreatePool() {
  const p = {
    getConnection: async () => makeConn(),
    end: async () => {},
  };
  mockPools.push(p);
  return p;
}

require.cache[require.resolve('mysql2/promise')] = {
  id: 'mysql2/promise',
  filename: 'mysql2/promise',
  loaded: true,
  exports: { createPool: fakeCreatePool },
};

process.env.MYSQL_ADDRESS = '10.0.0.1:3306';
process.env.MYSQL_USERNAME = 'root';
process.env.MYSQL_PASSWORD = 'x';
process.env.MYSQL_DATABASE = 'hangzhou_fc';

const db = require('./db');

(async () => {
  console.log('== 测试：ECONNRESET 后自动重建连接池重试 ==');
  const data = {
    available: [{ region: '合计', total_houses: 1, total_area: 1, residential_houses: 1, residential_area: 1 }],
    presell: [],
    new_deal: [],
    second_deal: [],
    deal_type: [],
  };
  const date = await db.saveDaily(data);
  console.log('✅ saveDaily 最终成功, date =', date);
  console.log('✅ 连接池重建次数 =', mockPools.length, '(应为 2: 原池+重建池)');
  const ok = mockPools.length === 2 && /COMMIT/.test(calls.map(c => c.sql).join(' '));
  console.log(ok ? '\n✅ 重试逻辑验证通过' : '\n❌ 重试逻辑异常');
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error('测试崩溃:', e); process.exit(2); });
