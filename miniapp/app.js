// 杭州房产数据小程序 - 全局逻辑
App({
  globalData: {
    // 云托管服务名（微信云托管控制台-服务列表）
    service: 'hangzhou-fc',
    // 云环境 ID（微信云托管控制台-环境选择器可见）
    envId: 'prod-3gwgwiq1ddbe9e00'
  },
  onLaunch() {
    // 初始化云能力（基础库 2.23.0+），env 可填空
    if (wx.cloud) {
      wx.cloud.init({
        env: this.globalData.envId || undefined,
        traceUser: true
      });
    } else {
      console.error('请使用 2.23.0 或以上的基础库以使用云能力');
    }
  }
});
