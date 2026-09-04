/**
 * MySQL 建表 + 入库（当日覆盖，历史保留）
 * 结构对齐本地 SQLite hangzhou_fc.db 的 5 张表
 */
const mysql = require('mysql2/promise');

let pool = null;

function getPool() {
  if (pool) return pool;
  // 注意：不预设 database，否则库不存在时连接直接失败，CREATE DATABASE 无法执行
  pool = mysql.createPool({
    host: process.env.MYSQL_ADDRESS ? process.env.MYSQL_ADDRESS.split(':')[0] : '10.7.111.219',
    port: process.env.MYSQL_ADDRESS ? Number(process.env.MYSQL_ADDRESS.split(':')[1] || 3306) : 3306,
    user: process.env.MYSQL_USERNAME || 'root',
    password: process.env.MYSQL_PASSWORD || '',
    waitForConnections: true,
    connectionLimit: 5,
    charset: 'utf8mb4',
    timezone: '+08:00',
    enableKeepAlive: true,          // 云托管 MySQL 代理会断开空闲连接，keepAlive 保活
    keepAliveInitialDelay: 10000,
    connectTimeout: 15000,
  });
  return pool;
}

const CREATE_TABLES = [
  `CREATE TABLE IF NOT EXISTS new_house_available (
  id INT AUTO_INCREMENT PRIMARY KEY,
  region VARCHAR(20) NOT NULL,
  total_houses INT,
  total_area DECIMAL(20,2),
  residential_houses INT,
  residential_area DECIMAL(20,2),
  record_date DATE NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_date_region (record_date, region)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

  `CREATE TABLE IF NOT EXISTS new_house_presell (
  id INT AUTO_INCREMENT PRIMARY KEY,
  region VARCHAR(20) NOT NULL,
  period VARCHAR(10) NOT NULL,
  presell_houses INT,
  presell_area DECIMAL(20,2),
  record_date DATE NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_date_region_period (record_date, region, period)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

  `CREATE TABLE IF NOT EXISTS new_house_deal_region (
  id INT AUTO_INCREMENT PRIMARY KEY,
  region VARCHAR(20) NOT NULL,
  deal_houses INT,
  deal_area DECIMAL(20,2),
  residential_deal_houses INT,
  residential_deal_area DECIMAL(20,2),
  record_date DATE NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_date_region (record_date, region)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

  `CREATE TABLE IF NOT EXISTS second_house_deal_region (
  id INT AUTO_INCREMENT PRIMARY KEY,
  region VARCHAR(20) NOT NULL,
  deal_houses INT,
  deal_area DECIMAL(20,2),
  residential_deal_houses INT,
  residential_deal_area DECIMAL(20,2),
  record_date DATE NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_date_region (record_date, region)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

  `CREATE TABLE IF NOT EXISTS deal_type (
  id INT AUTO_INCREMENT PRIMARY KEY,
  deal_type VARCHAR(20) NOT NULL,
  deal_houses INT,
  deal_area DECIMAL(20,2),
  record_date DATE NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_date_type (record_date, deal_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
];

async function init() {
  const conn = await getPool().getConnection();
  try {
    const dbName = process.env.MYSQL_DATABASE || 'hangzhou_fc';
    await conn.query('CREATE DATABASE IF NOT EXISTS `' + dbName + '` DEFAULT CHARACTER SET utf8mb4');
    await conn.query('USE `' + dbName + '`');
    // 逐条执行建表语句（mysql2 的 query 传数组会被当作参数绑定，不能一次传多条）
    for (const sql of CREATE_TABLES) {
      await conn.query(sql);
    }
    console.log('[db] 表结构就绪');
  } finally {
    conn.release();
  }
}

function dateStr(d) {
  return d.toISOString().slice(0, 10);
}

/**
 * 入库
 * @param {Object} data 识图结果（5 张表）
 * @param {string} [recordDate] 数据归属日期 YYYY-MM-DD；缺省取当天(GMT+8)
 *   回填历史日期时传入，否则会写错成当天
 */
async function saveDaily(data, recordDate) {
  const today = recordDate || dateStr(new Date(Date.now() + 8 * 3600 * 1000)); // GMT+8
  const dbName = process.env.MYSQL_DATABASE || 'hangzhou_fc';
  let lastErr = null;
  // 云托管 MySQL 代理可能已断开池中的空闲连接（ECONNRESET），失败则重建连接池重试一次
  for (let attempt = 1; attempt <= 2; attempt++) {
    let conn = null;
    try {
      conn = await getPool().getConnection();
      await conn.query('USE `' + dbName + '`');
      await conn.beginTransaction();
      try {
        // 当日覆盖：先删当日，再插入
        const dels = [
          ['new_house_available', data.available],
          ['new_house_presell', data.presell],
          ['new_house_deal_region', data.new_deal],
          ['second_house_deal_region', data.second_deal],
          ['deal_type', data.deal_type],
        ];
        for (const [table] of dels) {
          await conn.query(`DELETE FROM ${table} WHERE record_date = ?`, [today]);
        }

        for (const r of data.available) {
          await conn.query(
            'INSERT INTO new_house_available (region, total_houses, total_area, residential_houses, residential_area, record_date) VALUES (?,?,?,?,?,?)',
            [r.region, r.total_houses, r.total_area, r.residential_houses, r.residential_area, today]
          );
        }
        for (const r of data.presell) {
          await conn.query(
            'INSERT INTO new_house_presell (region, period, presell_houses, presell_area, record_date) VALUES (?,?,?,?,?)',
            [r.type || r.region, r.period, r.houses || r.presell_houses, r.area || r.presell_area, today]
          );
        }
        for (const r of data.new_deal) {
          await conn.query(
            'INSERT INTO new_house_deal_region (region, deal_houses, deal_area, residential_deal_houses, residential_deal_area, record_date) VALUES (?,?,?,?,?,?)',
            [r.region, r.deal_houses, r.deal_area, r.residential_deal_houses, r.residential_deal_area, today]
          );
        }
        for (const r of data.second_deal) {
          await conn.query(
            'INSERT INTO second_house_deal_region (region, deal_houses, deal_area, residential_deal_houses, residential_deal_area, record_date) VALUES (?,?,?,?,?,?)',
            [r.region, r.deal_houses, r.deal_area, r.residential_deal_houses, r.residential_deal_area, today]
          );
        }
        for (const r of data.deal_type) {
          // 过滤模型额外输出的 type=合计 行：类型分布表只存 住宅/商业/写字楼/其它 四类（与历史数据一致）
          if ((r.type || '') === '合计') continue;
          await conn.query(
            'INSERT INTO deal_type (deal_type, deal_houses, deal_area, record_date) VALUES (?,?,?,?)',
            [r.type, r.houses, r.area, today]
          );
        }
        await conn.commit();
        return today;
      } catch (e) {
        await conn.rollback().catch(() => {});
        throw e;
      }
    } catch (e) {
      lastErr = e;
      console.warn(`[db] 入库第${attempt}次失败: ${e.code || e.message}，${
        attempt === 1 ? '重建连接池重试...' : '放弃'
      }`);
      if (conn) { try { conn.release(); } catch (_) {} conn = null; }
      if (attempt === 1) {
        // 池中可能全是死连接，直接销毁重建
        try { await pool.end(); } catch (_) {}
        pool = null;
      }
    } finally {
      if (conn) { try { conn.release(); } catch (_) {} }
    }
  }
  throw lastErr;
}

/**
 * 某天是否已有入库数据（可售表存在即认为有）
 */
async function hasDate(recordDate) {
  const dbName = process.env.MYSQL_DATABASE || 'hangzhou_fc';
  const conn = await getPool().getConnection();
  try {
    await conn.query('USE `' + dbName + '`');
    const [rows] = await conn.query('SELECT 1 FROM new_house_available WHERE record_date = ? LIMIT 1', [recordDate]);
    return rows.length > 0;
  } finally {
    conn.release();
  }
}

module.exports = { init, saveDaily, hasDate, getPool };
