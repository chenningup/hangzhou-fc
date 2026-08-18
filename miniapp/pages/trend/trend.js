// 历史趋势页 - 用 Canvas 手绘折线图（无第三方依赖）
const api = require('../../utils/api');

Page({
  data: {
    loading: true,
    error: '',
    range: 30,
    rows: [],
    hasData: false
  },

  onLoad() {
    this.loadData(30);
  },

  onPullDownRefresh() {
    this.loadData(this.data.range).finally(() => wx.stopPullDownRefresh());
  },

  setRange(e) {
    const range = Number(e.currentTarget.dataset.r);
    this.setData({ range, loading: true });
    this.loadData(range);
  },

  loadData(limit) {
    return api.fetchHistory(limit)
      .then((d) => {
        const rows = (d.rows || []).slice().reverse(); // 升序（旧→新）
        this.setData({ loading: false, rows, hasData: rows.length > 0, error: '' });
        if (rows.length > 0) {
          // 等页面渲染完再画图（nextTick 在首帧可能 canvas 未就绪，加延时兜底）
          setTimeout(() => {
            this.drawChart();
          }, 300);
        }
      })
      .catch((e) => {
        this.setData({ loading: false, error: e.message });
      });
  },

  // 画三张图：可售趋势（柱+线）、成交趋势（双线）
  drawChart() {
    const rows = this.data.rows;
    if (!rows.length) return;

    const labels = rows.map(r => String(r.record_date).slice(5).replace('-', '/'));
    const avail = rows.map(r => Number(r.available) || 0);
    const newDeal = rows.map(r => Number(r.new_deal) || 0);
    const secondDeal = rows.map(r => Number(r.second_deal) || 0);

    this.drawLineChart('chartAvail', labels, [
      { name: '可售', color: '#1F6FEB', data: avail }
    ], true);

    this.drawLineChart('chartDeal', labels, [
      { name: '新房', color: '#12A150', data: newDeal },
      { name: '二手', color: '#F57C00', data: secondDeal }
    ], false);
  },

  drawLineChart(canvasId, labels, series, fill) {
    const query = wx.createSelectorQuery();
    query.select('#' + canvasId).fields({ node: true, size: true }).exec((res) => {
      if (!res || !res[0] || !res[0].node) return;
      const canvas = res[0].node;
      const ctx = canvas.getContext('2d');
      const dpr = wx.getSystemInfoSync().pixelRatio;
      const W = res[0].width;
      const H = res[0].height;
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      ctx.scale(dpr, dpr);

      // 边距
      const padL = 46, padR = 16, padT = 20, padB = 28;
      const chartW = W - padL - padR;
      const chartH = H - padT - padB;

      // 数据范围
      let maxV = 0;
      series.forEach(s => s.data.forEach(v => { if (v > maxV) maxV = v; }));
      if (maxV <= 0) maxV = 1;
      maxV = Math.ceil(maxV * 1.15 / (maxV >= 100 ? 10 : 1)) * (maxV >= 100 ? 10 : 1);
      if (maxV <= 0) maxV = 10;

      ctx.clearRect(0, 0, W, H);

      // 网格 + Y 轴刻度
      ctx.strokeStyle = '#EDF0F4';
      ctx.lineWidth = 1;
      ctx.fillStyle = '#9AA0A6';
      ctx.font = '10px sans-serif';
      const gridN = 4;
      for (let i = 0; i <= gridN; i++) {
        const y = padT + chartH - (i / gridN) * chartH;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(W - padR, y);
        ctx.stroke();
        const val = (maxV * i / gridN);
        const label = val >= 10000 ? (val / 10000).toFixed(1) + '万' : Math.round(val);
        ctx.textAlign = 'right';
        ctx.fillText(String(label), padL - 6, y + 3);
      }

      // X 轴标签（最多 6 个）
      const n = labels.length;
      ctx.textAlign = 'center';
      const step = Math.max(1, Math.ceil(n / 6));
      for (let i = 0; i < n; i += step) {
        const x = padL + (n === 1 ? 0 : (i / (n - 1)) * chartW);
        ctx.fillText(labels[i], x, H - 8);
      }

      // 折线
      const px = (i) => padL + (n === 1 ? chartW / 2 : (i / (n - 1)) * chartW);
      const py = (v) => padT + chartH - (v / maxV) * chartH;

      series.forEach((s) => {
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        s.data.forEach((v, i) => {
          if (i === 0) ctx.moveTo(px(i), py(v));
          else ctx.lineTo(px(i), py(v));
        });
        ctx.stroke();

        // 面积填充
        if (fill) {
          const grad = ctx.createLinearGradient(0, padT, 0, padT + chartH);
          grad.addColorStop(0, s.color + '44');
          grad.addColorStop(1, s.color + '00');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(px(0), padT + chartH);
          s.data.forEach((v, i) => ctx.lineTo(px(i), py(v)));
          ctx.lineTo(px(n - 1), padT + chartH);
          ctx.closePath();
          ctx.fill();
        }

        // 数据点
        ctx.fillStyle = s.color;
        s.data.forEach((v, i) => {
          ctx.beginPath();
          ctx.arc(px(i), py(v), 2, 0, Math.PI * 2);
          ctx.fill();
        });
      });

      // 图例
      ctx.font = '11px sans-serif';
      let lx = padL;
      series.forEach((s) => {
        ctx.fillStyle = s.color;
        ctx.fillRect(lx, 4, 12, 4);
        ctx.fillStyle = '#646A73';
        ctx.fillText(s.name, lx + 16, 9);
        lx += 16 + ctx.measureText(s.name).width + 20;
      });
    });
  },

  // 分享给好友
  onShareAppMessage() {
    const rows = this.data.rows;
    const last = rows.length ? rows[rows.length - 1] : null;
    const title = last
      ? `杭州房产近${this.data.range}天｜最新可售${Number(last.available).toLocaleString()}套`
      : '杭州房产数据趋势';
    return { title, path: '/pages/trend/trend' };
  },

  // 分享到朋友圈
  onShareTimeline() {
    const rows = this.data.rows;
    const last = rows.length ? rows[rows.length - 1] : null;
    const title = last
      ? `杭州房产近${this.data.range}天｜最新可售${Number(last.available).toLocaleString()}套`
      : '杭州房产数据趋势';
    return { title, query: '' };
  }
});
