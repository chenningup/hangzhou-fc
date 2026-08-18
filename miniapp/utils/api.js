// API 请求封装 - 使用 wx.cloud.callContainer（云调用，无需公网域名/合法域名）
const app = getApp();

function callContainer(path, params = {}, method = 'GET') {
  return new Promise((resolve, reject) => {
    wx.cloud.callContainer({
      config: {
        env: app.globalData.envId || undefined
      },
      path,
      method,
      data: params,
      header: {
        'content-type': 'application/json',
        'X-WX-SERVICE': app.globalData.service
      },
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
  return callContainer('/api/report', date ? { date } : {});
}

// 历史趋势（合计行）
function fetchHistory(limit = 30) {
  return callContainer('/api/history', { limit });
}

// 服务状态
function fetchStatus() {
  return callContainer('/api/status');
}

module.exports = { fetchReport, fetchHistory, fetchStatus };
