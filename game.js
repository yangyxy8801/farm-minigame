/**
 * 微信小游戏《我的小菜园》MVP 入口
 * 导入微信开发者工具即可运行；上线前按 js/config.js 顶部说明配置云环境与广告位
 */
const cfg = require('./js/config.js');
const backend = require('./js/backend.js');
const { createRenderer } = require('./js/renderer.js');

if (!cfg.USE_LOCAL_DEV) {
  wx.cloud.init({ env: cfg.CLOUD_ENV, traceUser: true });
}

const canvas = wx.createCanvas();
const state = {
  localDev: cfg.USE_LOCAL_DEV,
  adEnabled: cfg.AD_ENABLED,
  serverTime: Date.now(),
  timeOffset: 0,
  player: { gold: cfg.INITIAL_GOLD, level: 1 },
  plots: [],
  items: {},
  todayGrants: { speedUp: 0, doubleTicket: 0, freeSeed: 0 },
  panel: null,
  toast: '',
  busy: false
};

let toastTimer = null;
function showToast(msg) {
  state.toast = msg;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { state.toast = ''; }, 2200);
}

function refresh() {
  return backend.call('getState').then((res) => {
    if (!res || !res.ok) {
      showToast(res && res.error ? res.error : '加载失败');
      return;
    }
    state.serverTime = res.serverTime;
    state.timeOffset = res.serverTime - Date.now();
    state.player = res.player;
    state.plots = res.plots;
    state.items = res.items;
    state.todayGrants = res.todayGrants;
  });
}

function run(action, payload, afterOk) {
  if (state.busy) return;
  state.busy = true;
  backend.call(action, payload || {}).then((res) => {
    state.busy = false;
    if (!res || !res.ok) {
      showToast(res && res.error ? res.error : '操作失败');
      return;
    }
    if (afterOk) afterOk(res);
    return refresh().then(() => {
      if (res.detail) showToast(res.detail);
      else if (res.total) showToast(`卖出 ${res.count} 份，获得 ${res.total} 金币`);
      else if (res.qty) showToast(`收菜成功：${cfg.CROPS[res.cropId].name} ×${res.qty}`);
    });
  }).catch(() => {
    state.busy = false;
    showToast('操作异常，请重试');
  });
}

function watchAdThen(rewardType, extra) {
  if (!cfg.AD_ENABLED) {
    showToast('广告功能暂未开放');
    return;
  }
  if (state.busy) return;
  state.busy = true;
  backend.watchRewardedAd().then((watched) => {
    if (!watched) {
      state.busy = false;
      showToast('需完整观看广告才能获得道具');
      return;
    }
    const payload = Object.assign({
      rewardType,
      nonce: backend.newNonce()
    }, extra || {});
    return backend.call('grantAdReward', payload).then((res) => {
      state.busy = false;
      if (!res || !res.ok) {
        showToast(res && res.error ? res.error : '发奖失败');
        return;
      }
      if (res.duplicate) {
        showToast('该广告奖励已领取');
        return;
      }
      state.panel = null;
      return refresh().then(() => showToast(res.detail || '奖励已到账'));
    });
  }).catch(() => {
    state.busy = false;
    showToast('广告异常，请重试');
  });
}

const actions = {
  onPlotTap(index) {
    const plot = state.plots[index];
    if (!plot) return;
    if (!plot.cropId) {
      state.panel = { type: 'seedSelect', plotIndex: index };
    } else {
      state.panel = { type: 'plotAction', plotIndex: index };
    }
  },
  openPanel(type) {
    state.panel = { type, plotIndex: state.panel ? state.panel.plotIndex : -1 };
  },
  closePanel() {
    state.panel = null;
  },
  onPlant(plotIndex, cropId) {
    run('plant', { plotIndex, cropId }, () => { state.panel = null; });
  },
  onHarvest(plotIndex, useDouble) {
    run('harvest', { plotIndex, useDouble }, () => { state.panel = null; });
  },
  onSellAll() {
    run('sellAll', {});
  },
  onBuySeed(cropId) {
    run('buySeed', { cropId, count: 1 });
  },
  onSpeedUp(plotIndex) {
    watchAdThen('speedUp', { targetPlotIndex: plotIndex });
  },
  onDoubleTicket() {
    watchAdThen('doubleTicket', {});
  },
  onFreeSeed() {
    watchAdThen('freeSeed', {});
  }
};

const renderer = createRenderer(canvas, actions);

wx.onTouchStart((e) => {
  const t = e.touches && e.touches[0];
  if (!t) return;
  const p = renderer.toDesign(t.clientX, t.clientY);
  renderer.hit(p.x, p.y);
});

let lastDraw = 0;
function loop() {
  const now = Date.now();
  if (now - lastDraw >= 50) {
    lastDraw = now;
    renderer.render(state, now + state.timeOffset);
  }
  requestAnimationFrame(loop);
}

refresh().then(loop);
