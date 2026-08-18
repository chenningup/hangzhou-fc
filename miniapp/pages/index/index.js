// 数据总览页
const api = require('../../utils/api');
const { formatNum, formatArea, fmtDate } = require('../../utils/format');

Page({
  data: {
    loading: true,
    error: '',
    date: '',
    newMode: 'total',   // 新房排序模式: 'total'总套数 | 'res'住宅
    secMode: 'total',   // 二手排序模式
    summary: {
      available: null,        // 可售合计
      availableRes: null,     // 可售住宅合计
      newDeal: null,          // 新房成交合计
      newDealRes: null,
      secondDeal: null,       // 二手成交合计
      secondDealRes: null,
      presellMonth: null,     // 预售本月
      presellMonthRes: null,
      presellYear: null,      // 预售本年
      presellYearRes: null
    },
    availableList: [],        // 可售分区列表
    newDealList: [],
    secondDealList: [],
    dealTypeList: [],
    presellList: [],
    refreshTime: ''
  },

  onLoad() {
    this.loadData();
  },

  onPullDownRefresh() {
    this.loadData().finally(() => wx.stopPullDownRefresh());
  },

  loadData() {
    this.setData({ loading: true, error: '' });
    return api.fetchReport()
      .then((d) => {
        const list = (arr) => (arr || []).filter(r => r.region && r.region !== '合计');
        const sum = (arr, region) => (arr || []).find(r => r.region === region);
        const typeSum = (arr, type) => (arr || []).find(r => r.deal_type === type);

        const avail = sum(d.available, '合计');
        const newD = sum(d.new_deal, '合计');
        const secD = sum(d.second_deal, '合计');
        const pm = (d.presell || []).find(r => r.region === '全部' && r.period === '本月');
        const py = (d.presell || []).find(r => r.region === '全部' && r.period === '本年');

        this.setData({
          loading: false,
          date: fmtDate(d.date),
          summary: {
            available: avail ? avail.total_houses : null,
            availableRes: avail ? avail.residential_houses : null,
            newDeal: newD ? newD.deal_houses : null,
            newDealRes: newD ? newD.residential_deal_houses : null,
            secondDeal: secD ? secD.deal_houses : null,
            secondDealRes: secD ? secD.residential_deal_houses : null,
            presellMonth: pm ? pm.presell_houses : null,
            presellYear: py ? py.presell_houses : null
          },
          availableList: list(d.available).sort((a, b) => b.total_houses - a.total_houses),
          newDealList: this.sortByMode(list(d.new_deal), 'deal_houses'),
          secondDealList: this.sortByMode(list(d.second_deal), 'deal_houses'),
          dealTypeList: d.deal_type || [],
          presellList: d.presell || [],
          refreshTime: new Date().toLocaleTimeString('zh-CN', { hour12: false })
        });
      })
      .catch((e) => {
        this.setData({ loading: false, error: e.message });
      });
  },

  // 按指定字段从高到低排序（稳定排序，避免同值打乱）
  sortByMode(list, field) {
    return list.slice().sort((a, b) => (b[field] || 0) - (a[field] || 0));
  },

  // 切换新房/二手成交的排序模式
  switchMode(e) {
    const { type, mode } = e.currentTarget.dataset; // type: new|second, mode: total|res
    const modeKey = type === 'new' ? 'newMode' : 'secMode';
    if (this.data[modeKey] === mode) return;
    const field = mode === 'res' ? 'residential_deal_houses' : 'deal_houses';
    const listKey = type === 'new' ? 'newDealList' : 'secondDealList';
    this.setData({
      [modeKey]: mode,
      [listKey]: this.sortByMode(this.data[listKey], field)
    });
  },

  goTrend() {
    wx.switchTab({ url: '/pages/trend/trend' });
  },

  // 分享给好友
  onShareAppMessage() {
    const s = this.data.summary;
    const date = this.data.date;
    return {
      title: `杭州房产数据 ${date}｜可售${s.available ? formatNum(s.available) : '-'} 新房${s.newDeal ? formatNum(s.newDeal) : '-'} 二手${s.secondDeal ? formatNum(s.secondDeal) : '-'}`,
      path: '/pages/index/index'
    };
  },

  // 分享到朋友圈
  onShareTimeline() {
    const s = this.data.summary;
    return {
      title: `杭州房产数据 ${this.data.date}｜可售${s.available ? formatNum(s.available) : '-'} 新房${s.newDeal ? formatNum(s.newDeal) : '-'} 二手${s.secondDeal ? formatNum(s.secondDeal) : '-'}`,
      query: ''
    };
  }
});
