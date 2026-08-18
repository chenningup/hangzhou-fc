// API 请求封装
const app = getApp();

function request(path, params = {}) {
  return new Promise((resolve, reject) => {
    wx.request({
      url: app.globalData.apiBase + path,
      data: params,
      method: 'GET',
      timeout: 20000,
      success: (res) => {
        if (res.statusCode === 200) {
          resolve(res.data);
        } else {
          reject(new Error('HTTP ' + res.statusCode + ': ' + JSON.stringify(res.data)));
        }
      },
      fail: (err) => reject(new Error(err.errMsg || '网络错误'))
    });
  });
}

// 最新一条完整数据（5 张表）
function fetchReport(date) {
  return request('/api/report', date ? { date } : {});
}

// 历史趋势（合计行）
function fetchHistory(limit = 30) {
  return request('/api/history', { limit });
}

// 服务状态
function fetchStatus() {
  return request('/api/status');
}

module.exports = { fetchReport, fetchHistory, fetchStatus };
