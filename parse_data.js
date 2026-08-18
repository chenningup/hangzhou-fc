/**
 * 数据校验 — 6 项区域求和必须等于官方合计
 * 校验不过则抛错，阻止入库
 */

const REGIONS = ['上城区', '拱墅区', '西湖区', '滨江区', '临平区', '萧山区', '余杭区', '钱塘区', '富阳区', '桐庐县', '建德市', '淳安县', '临安区'];

function sum(rows, key) {
  return rows.reduce((s, r) => s + (Number(r[key]) || 0), 0);
}

function validate(data) {
  const errors = [];

  // 1. 可售：13区域 total_houses / residential_houses 求和 = 合计行
  const avail = data.available;
  if (!Array.isArray(avail) || avail.length !== 14) {
    errors.push(`可售表行数异常: ${avail ? avail.length : 'null'} (应为14)`);
  } else {
    const totalRow = avail.find(r => r.region === '合计');
    const regionRows = avail.filter(r => r.region !== '合计');
    const checks = [
      ['可售套数', sum(regionRows, 'total_houses'), Number(totalRow?.total_houses)],
      ['住宅可售套数', sum(regionRows, 'residential_houses'), Number(totalRow?.residential_houses)],
    ];
    for (const [name, s, official] of checks) {
      if (Math.abs(s - official) > 0.01) errors.push(`${name}: 区域求和 ${s} ≠ 官方合计 ${official}`);
    }
  }

  // 2. 批准预售：4行 (全部/住宅 × 本月/本年)
  const presell = data.presell;
  if (!Array.isArray(presell) || presell.length !== 4) {
    errors.push(`预售表行数异常: ${presell ? presell.length : 'null'} (应为4)`);
  }

  // 3. 新房成交区域：13区域求和 = 合计
  const nd = data.new_deal;
  if (!Array.isArray(nd) || nd.length !== 14) {
    errors.push(`新房成交区域表行数异常: ${nd ? nd.length : 'null'} (应为14)`);
  } else {
    const totalRow = nd.find(r => r.region === '合计');
    const regionRows = nd.filter(r => r.region !== '合计');
    const checks = [
      ['新房成交套数', sum(regionRows, 'deal_houses'), Number(totalRow?.deal_houses)],
      ['新房住宅成交', sum(regionRows, 'residential_deal_houses'), Number(totalRow?.residential_deal_houses)],
    ];
    for (const [name, s, official] of checks) {
      if (Math.abs(s - official) > 0.01) errors.push(`${name}: 区域求和 ${s} ≠ 官方合计 ${official}`);
    }
  }

  // 4. 二手房成交区域：13区域求和 = 合计
  const sd = data.second_deal;
  if (!Array.isArray(sd) || sd.length !== 14) {
    errors.push(`二手房成交区域表行数异常: ${sd ? sd.length : 'null'} (应为14)`);
  } else {
    const totalRow = sd.find(r => r.region === '合计');
    const regionRows = sd.filter(r => r.region !== '合计');
    const checks = [
      ['二手成交套数', sum(regionRows, 'deal_houses'), Number(totalRow?.deal_houses)],
      ['二手住宅成交', sum(regionRows, 'residential_deal_houses'), Number(totalRow?.residential_deal_houses)],
    ];
    for (const [name, s, official] of checks) {
      if (Math.abs(s - official) > 0.01) errors.push(`${name}: 区域求和 ${s} ≠ 官方合计 ${official}`);
    }
  }

  // 5. 成交类型表：新房类型求和 = 新房合计
  const dt = data.deal_type;
  if (!Array.isArray(dt) || dt.length < 1) {
    errors.push('成交类型表为空');
  } else {
    const newTotal = nd ? Number(nd.find(r => r.region === '合计')?.deal_houses) : null;
    // 过滤合计行（部分模型会额外输出 type=合计 行），只对4类房屋类型求和
    const typeSum = sum(dt.filter(r => r.type !== '合计'), 'houses');
    if (newTotal !== null && Math.abs(typeSum - newTotal) > 0.01) {
      errors.push(`类型表成交合计 ${typeSum} ≠ 新房区域合计 ${newTotal}`);
    }
  }

  if (errors.length > 0) {
    throw new Error('校验失败:\n' + errors.join('\n'));
  }
  return true;
}

module.exports = { validate, REGIONS };
