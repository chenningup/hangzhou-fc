// 格式化工具（JS 版，ES5 兼容，避免真机 toLocaleString 差异）
// 数字千分位: 1234567 -> "1,234,567"
function formatNum(n) {
  if (n === null || n === undefined || isNaN(n)) return '-';
  var s = String(n);
  var res = '';
  var count = 0;
  for (var i = s.length - 1; i >= 0; i--) {
    res = s.charAt(i) + res;
    count++;
    if (count % 3 === 0 && i > 0) res = ',' + res;
  }
  return res;
}

// 面积: 1234567.89 -> "123.46万㎡"
function formatArea(a) {
  if (a === null || a === undefined || isNaN(a)) return '-';
  var v = Number(a);
  if (v >= 10000) return (v / 10000).toFixed(2) + '万㎡';
  if (v >= 1000) return (v / 1000).toFixed(2) + '千㎡';
  return v.toFixed(2) + '㎡';
}

// 后端日期: "2026-08-23"（推荐）或 "2026-08-13T16:00:00.000Z"（MySQL DATE 序列化）-> "2026-08-14"（北京时间）
function fmtDate(d) {
  if (!d) return '-';
  if (typeof d === 'string' && d.indexOf('T') >= 0) {
    var dt = new Date(d);
    // MySQL DATE 类型序列化为 UTC 午夜，直接取 UTC 日期会少一天，需先加 8 小时
    var t = dt.getTime() + 8 * 3600 * 1000;
    var y = new Date(t).getUTCFullYear();
    var m = String(new Date(t).getUTCMonth() + 1).padStart(2, '0');
    var day = String(new Date(t).getUTCDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }
  return String(d).slice(0, 10);
}

module.exports = { formatNum: formatNum, formatArea: formatArea, fmtDate: fmtDate };
