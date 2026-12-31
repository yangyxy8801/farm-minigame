/**
 * 数据层：统一封装云端调用与本地开发调试模式
 * 线上模式：所有权威状态在云函数 farm 中，客户端仅展示
 * 本地模式：仅用于开发调试，使用 wx.setStorageSync 模拟相同接口
 */
const cfg = require('./config.js');

const STORAGE_KEY = 'farm_dev_state_v1';

function statDate(now) {
  return new Date(now + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

function itemKey(kind, id) {
  return `${kind}:${id}`;
}

function newNonce() {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

function initLocalState() {
  const now = Date.now();
  const items = {};
  Object.keys(cfg.INITIAL_SEEDS).forEach((cropId) => {
    items[itemKey('seed', cropId)] = cfg.INITIAL_SEEDS[cropId];
    items[itemKey('crop', cropId)] = 0;
  });
  items[itemKey('ticket', cfg.DOUBLE_TICKET_KEY)] = 0;
  const plots = [];
  for (let i = 0; i < cfg.PLOT_COUNT; i++) {
    plots.push({ plotIndex: i, cropId: null, plantedAt: 0, matureAt: 0 });
  }
  return {
    statDate: statDate(now),
    player: { gold: cfg.INITIAL_GOLD, level: 1 },
    plots,
    items,
    todayGrants: { speedUp: 0, doubleTicket: 0, freeSeed: 0 },
    nonceLog: []
  };
}

function loadLocal() {
  let s = null;
  try { s = wx.getStorageSync(STORAGE_KEY); } catch (e) {}
  if (!s || !s.player || !s.plots) {
    s = initLocalState();
    wx.setStorageSync(STORAGE_KEY, s);
  }
  const today = statDate(Date.now());
  if (s.statDate !== today) {
    s.statDate = today;
    s.todayGrants = { speedUp: 0, doubleTicket: 0, freeSeed: 0 };
    s.nonceLog = [];
    wx.setStorageSync(STORAGE_KEY, s);
  }
  return s;
}

function saveLocal(s) {
  wx.setStorageSync(STORAGE_KEY, s);
}

function localCall(action, payload) {
  const s = loadLocal();
  const now = Date.now();
  const fail = (msg) => ({ ok: false, error: msg });
  const snapshot = () => ({
    ok: true, serverTime: now, player: s.player, plots: s.plots,
    items: s.items, todayGrants: s.todayGrants
  });

  if (action === 'getState') {
    return Promise.resolve(snapshot());
  }
  if (action === 'plant') {
    const p = s.plots[payload.plotIndex];
    const crop = cfg.CROPS[payload.cropId];
    if (!p || !crop) return Promise.resolve(fail('参数无效'));
    if (p.cropId) return Promise.resolve(fail('这块地已有作物'));
    const k = itemKey('seed', payload.cropId);
    if ((s.items[k] || 0) < 1) return Promise.resolve(fail('种子不足，请先购买或看广告领取'));
    s.items[k] -= 1;
    p.cropId = payload.cropId;
    p.plantedAt = now;
    p.matureAt = now + crop.growMs;
    saveLocal(s);
    return Promise.resolve({ ok: true, matureAt: p.matureAt });
  }
  if (action === 'harvest') {
    const p = s.plots[payload.plotIndex];
    if (!p) return Promise.resolve(fail('参数无效'));
    if (!p.cropId) return Promise.resolve(fail('这块地是空的'));
    if (p.matureAt > now) return Promise.resolve(fail('作物尚未成熟'));
    const tKey = itemKey('ticket', cfg.DOUBLE_TICKET_KEY);
    if (payload.useDouble && (s.items[tKey] || 0) < 1) return Promise.resolve(fail('双倍券不足'));
    const qty = payload.useDouble ? 2 : 1;
    if (payload.useDouble) s.items[tKey] -= 1;
    const cKey = itemKey('crop', p.cropId);
    s.items[cKey] = (s.items[cKey] || 0) + qty;
    const cropId = p.cropId;
    p.cropId = null;
    p.plantedAt = 0;
    p.matureAt = 0;
    saveLocal(s);
    return Promise.resolve({ ok: true, cropId, qty, usedDouble: !!payload.useDouble });
  }
  if (action === 'sellAll') {
    let total = 0;
    let count = 0;
    Object.keys(cfg.CROPS).forEach((cropId) => {
      const k = itemKey('crop', cropId);
      const qty = s.items[k] || 0;
      if (qty > 0) {
        total += qty * cfg.CROPS[cropId].sellPrice;
        count += qty;
        s.items[k] = 0;
      }
    });
    if (count === 0) return Promise.resolve(fail('仓库里没有可卖出的作物'));
    s.player.gold += total;
    saveLocal(s);
    return Promise.resolve({ ok: true, total, count });
  }
  if (action === 'buySeed') {
    const crop = cfg.CROPS[payload.cropId];
    const count = Number(payload.count);
    if (!crop || !Number.isInteger(count) || count < 1 || count > 10) {
      return Promise.resolve(fail('参数无效'));
    }
    const cost = crop.seedPrice * count;
    if (s.player.gold < cost) return Promise.resolve(fail('金币不足'));
    s.player.gold -= cost;
    const k = itemKey('seed', payload.cropId);
    s.items[k] = (s.items[k] || 0) + count;
    saveLocal(s);
    return Promise.resolve({ ok: true, cost });
  }
  if (action === 'grantAdReward') {
    const type = payload.rewardType;
    const nonce = payload.nonce;
    if (!Object.prototype.hasOwnProperty.call(cfg.DAILY_LIMIT, type)) {
      return Promise.resolve(fail('奖励类型无效'));
    }
    if (!nonce || s.nonceLog.indexOf(nonce) !== -1) {
      return Promise.resolve({ ok: true, duplicate: true });
    }
    if ((s.todayGrants[type] || 0) >= cfg.DAILY_LIMIT[type]) {
      return Promise.resolve(fail('今日该奖励次数已用完'));
    }
    let detail = '';
    if (type === 'speedUp') {
      const p = s.plots[payload.targetPlotIndex];
      if (!p || !p.cropId || p.matureAt <= now) {
        return Promise.resolve(fail('该地块没有正在生长的作物'));
      }
      p.matureAt = Math.max(now, p.matureAt - cfg.SPEED_UP_MS);
      detail = `已加速地块 ${payload.targetPlotIndex + 1}`;
    } else if (type === 'doubleTicket') {
      const k = itemKey('ticket', cfg.DOUBLE_TICKET_KEY);
      s.items[k] = (s.items[k] || 0) + 1;
      detail = '双倍收成券 +1';
    } else if (type === 'freeSeed') {
      const k = itemKey('seed', cfg.FREE_SEED_CROP);
      s.items[k] = (s.items[k] || 0) + cfg.FREE_SEED_COUNT;
      detail = `${cfg.FREE_SEED_CROP} 种子 +${cfg.FREE_SEED_COUNT}`;
    }
    s.todayGrants[type] = (s.todayGrants[type] || 0) + 1;
    s.nonceLog.push(nonce);
    saveLocal(s);
    return Promise.resolve({ ok: true, detail });
  }
  return Promise.resolve(fail('未知操作'));
}

function call(action, payload) {
  if (cfg.USE_LOCAL_DEV) return localCall(action, payload || {});
  return wx.cloud.callFunction({
    name: 'farm',
    data: Object.assign({ action }, payload || {})
  }).then((res) => res.result).catch(() => ({ ok: false, error: '网络异常，请稍后重试' }));
}

let rewardedAd = null;
function watchRewardedAd() {
  if (cfg.USE_LOCAL_DEV) {
    // 仅开发调试：模拟广告播放，不产生任何广告收入
    wx.showToast({ title: '开发模式：模拟看完广告', icon: 'none' });
    return new Promise((resolve) => setTimeout(() => resolve(true), 900));
  }
  if (!rewardedAd) {
    rewardedAd = wx.createRewardedVideoAd({ adUnitId: cfg.AD_UNIT_ID });
    rewardedAd.load();
  }
  return new Promise((resolve) => {
    const onClose = (res) => {
      rewardedAd.offClose(onClose);
      resolve(!!(res && res.isEnded));
    };
    rewardedAd.onClose(onClose);
    rewardedAd.show().catch(() => {
      rewardedAd.load().then(() => rewardedAd.show()).catch(() => {
        rewardedAd.offClose(onClose);
        wx.showToast({ title: '广告加载失败，请稍后重试', icon: 'none' });
        resolve(false);
      });
    });
  });
}

module.exports = { call, watchRewardedAd, newNonce, isLocalDev: cfg.USE_LOCAL_DEV };
