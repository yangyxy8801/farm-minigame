/**
 * 云函数 farm：所有金币、种子、作物、地块与广告发奖的权威逻辑
 * 集合：player / plot / inventory / ad_grant_log / coin_ledger
 * 注意：常量需与客户端 js/config.js 保持一致
 */
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const CROPS = {
  cabbage: { growMs: 30 * 1000, seedPrice: 5, sellPrice: 12 },
  carrot:  { growMs: 5 * 60 * 1000, seedPrice: 20, sellPrice: 55 },
  tomato:  { growMs: 30 * 60 * 1000, seedPrice: 80, sellPrice: 230 }
};
const PLOT_COUNT = 6;
const INITIAL_GOLD = 100;
const INITIAL_SEEDS = { cabbage: 6, carrot: 3, tomato: 1 };
const SPEED_UP_MS = 30 * 60 * 1000;
const DAILY_LIMIT = { speedUp: 3, doubleTicket: 3, freeSeed: 2 };
const FREE_SEED_CROP = 'tomato';
const FREE_SEED_COUNT = 1;
const DOUBLE_TICKET_KEY = 'double_ticket';

function statDate(now) {
  return new Date(now + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

function fail(msg) {
  return { ok: false, error: msg };
}

function itemKey(kind, id) {
  return `${kind}:${id}`;
}

async function ensurePlayer(openid, now) {
  let exists = true;
  try {
    await db.collection('player').doc(openid).get();
  } catch (e) {
    exists = false;
  }
  if (exists) return;

  try {
    await db.collection('player').add({
      data: { _id: openid, gold: INITIAL_GOLD, level: 1, created_at: now, last_login_at: now }
    });
    for (let i = 0; i < PLOT_COUNT; i++) {
      await db.collection('plot').add({
        data: { _id: `${openid}_${i}`, openid, plot_index: i, crop_id: null, planted_at: 0, mature_at: 0 }
      });
    }
    const items = {};
    Object.keys(INITIAL_SEEDS).forEach((cropId) => {
      items[itemKey('seed', cropId)] = INITIAL_SEEDS[cropId];
      items[itemKey('crop', cropId)] = 0;
    });
    items[itemKey('ticket', DOUBLE_TICKET_KEY)] = 0;
    await db.collection('inventory').add({ data: { _id: openid, openid, items } });
  } catch (e) {
    // 并发首次进入时可能已被另一请求初始化，忽略重复创建
  }
}

async function getState(openid, now) {
  await ensurePlayer(openid, now);
  const player = (await db.collection('player').doc(openid).get()).data;
  const plots = (await db.collection('plot').where({ openid }).get()).data
    .sort((a, b) => a.plot_index - b.plot_index);
  const inv = (await db.collection('inventory').doc(openid).get()).data;
  const logs = (await db.collection('ad_grant_log')
    .where({ openid, stat_date: statDate(now) }).get()).data;
  const todayGrants = { speedUp: 0, doubleTicket: 0, freeSeed: 0 };
  logs.forEach((l) => {
    if (Object.prototype.hasOwnProperty.call(todayGrants, l.reward_type)) todayGrants[l.reward_type]++;
  });
  return {
    ok: true,
    serverTime: now,
    player: { gold: player.gold, level: player.level },
    plots: plots.map((p) => ({
      plotIndex: p.plot_index, cropId: p.crop_id, plantedAt: p.planted_at, matureAt: p.mature_at
    })),
    items: inv.items,
    todayGrants
  };
}

async function withTx(openid, now, handler) {
  const tx = await db.startTransaction();
  try {
    const player = (await tx.collection('player').doc(openid).get()).data;
    const inv = (await tx.collection('inventory').doc(openid).get()).data;
    const result = await handler(tx, player, inv, now);
    if (result && result.ok === false) {
      await tx.rollback();
      return result;
    }
    await tx.commit();
    return result || { ok: true };
  } catch (e) {
    try { await tx.rollback(); } catch (ignore) {}
    throw e;
  }
}

exports.main = async (event) => {
  const wxCtx = cloud.getWXContext();
  const openid = wxCtx.OPENID;
  if (!openid) return fail('无法获取用户身份');

  const action = event.action;
  const now = Date.now();
  try {
    if (action === 'getState') {
      return await getState(openid, now);
    }

    await ensurePlayer(openid, now);

    if (action === 'plant') {
      const idx = Number(event.plotIndex);
      const cropId = event.cropId;
      if (!CROPS[cropId] || !Number.isInteger(idx) || idx < 0 || idx >= PLOT_COUNT) {
        return fail('参数无效');
      }
      const plotId = `${openid}_${idx}`;
      return await withTx(openid, now, async (tx, player, inv) => {
        const plot = (await tx.collection('plot').doc(plotId).get()).data;
        if (plot.crop_id) return fail('这块地已有作物');
        const sKey = itemKey('seed', cropId);
        if ((inv.items[sKey] || 0) < 1) return fail('种子不足，请先购买或看广告领取');
        inv.items[sKey] -= 1;
        await tx.collection('plot').doc(plotId).update({
          data: { crop_id: cropId, planted_at: now, mature_at: now + CROPS[cropId].growMs }
        });
        await tx.collection('inventory').doc(openid).update({ data: { items: inv.items } });
        return { ok: true, matureAt: now + CROPS[cropId].growMs };
      });
    }

    if (action === 'harvest') {
      const idx = Number(event.plotIndex);
      const useDouble = !!event.useDouble;
      const plotId = `${openid}_${idx}`;
      if (!Number.isInteger(idx) || idx < 0 || idx >= PLOT_COUNT) return fail('参数无效');
      return await withTx(openid, now, async (tx, player, inv) => {
        const plot = (await tx.collection('plot').doc(plotId).get()).data;
        if (!plot.crop_id) return fail('这块地是空的');
        if (plot.mature_at > now) return fail('作物尚未成熟');
        const tKey = itemKey('ticket', DOUBLE_TICKET_KEY);
        if (useDouble && (inv.items[tKey] || 0) < 1) return fail('双倍券不足');
        const qty = useDouble ? 2 : 1;
        if (useDouble) inv.items[tKey] -= 1;
        const cKey = itemKey('crop', plot.crop_id);
        inv.items[cKey] = (inv.items[cKey] || 0) + qty;
        await tx.collection('plot').doc(plotId).update({
          data: { crop_id: null, planted_at: 0, mature_at: 0 }
        });
        await tx.collection('inventory').doc(openid).update({ data: { items: inv.items } });
        return { ok: true, cropId: plot.crop_id, qty, usedDouble: useDouble };
      });
    }

    if (action === 'sellAll') {
      return await withTx(openid, now, async (tx, player, inv) => {
        let total = 0;
        let count = 0;
        Object.keys(CROPS).forEach((cropId) => {
          const cKey = itemKey('crop', cropId);
          const qty = inv.items[cKey] || 0;
          if (qty > 0) {
            total += qty * CROPS[cropId].sellPrice;
            count += qty;
            inv.items[cKey] = 0;
          }
        });
        if (count === 0) return fail('仓库里没有可卖出的作物');
        player.gold += total;
        await tx.collection('player').doc(openid).update({ data: { gold: player.gold } });
        await tx.collection('inventory').doc(openid).update({ data: { items: inv.items } });
        await tx.collection('coin_ledger').add({
          data: { openid, delta: total, reason: 'sell_all', ref_id: String(now), created_at: now }
        });
        return { ok: true, total, count };
      });
    }

    if (action === 'buySeed') {
      const cropId = event.cropId;
      const count = Number(event.count);
      if (!CROPS[cropId] || !Number.isInteger(count) || count < 1 || count > 10) {
        return fail('参数无效');
      }
      const cost = CROPS[cropId].seedPrice * count;
      return await withTx(openid, now, async (tx, player, inv) => {
        if (player.gold < cost) return fail('金币不足');
        player.gold -= cost;
        const sKey = itemKey('seed', cropId);
        inv.items[sKey] = (inv.items[sKey] || 0) + count;
        await tx.collection('player').doc(openid).update({ data: { gold: player.gold } });
        await tx.collection('inventory').doc(openid).update({ data: { items: inv.items } });
        await tx.collection('coin_ledger').add({
          data: { openid, delta: -cost, reason: 'buy_seed', ref_id: cropId, created_at: now }
        });
        return { ok: true, cost };
      });
    }

    if (action === 'grantAdReward') {
      const rewardType = event.rewardType;
      const nonce = event.nonce;
      if (!Object.prototype.hasOwnProperty.call(DAILY_LIMIT, rewardType)) return fail('奖励类型无效');
      if (!nonce || typeof nonce !== 'string' || nonce.length < 8) return fail('缺少广告凭证');

      const today = statDate(now);
      const dup = (await db.collection('ad_grant_log')
        .where({ openid, nonce }).get()).data;
      if (dup.length > 0) return { ok: true, duplicate: true };

      const todayLogs = (await db.collection('ad_grant_log')
        .where({ openid, stat_date: today }).get()).data;
      const used = todayLogs.filter((l) => l.reward_type === rewardType).length;
      if (used >= DAILY_LIMIT[rewardType]) return fail('今日该奖励次数已用完');

      const targetIdx = Number(event.targetPlotIndex);
      return await withTx(openid, now, async (tx, player, inv) => {
        let detail = '';
        if (rewardType === 'speedUp') {
          if (!Number.isInteger(targetIdx) || targetIdx < 0 || targetIdx >= PLOT_COUNT) {
            return fail('请选择要加速的地块');
          }
          const plotId = `${openid}_${targetIdx}`;
          const plot = (await tx.collection('plot').doc(plotId).get()).data;
          if (!plot.crop_id || plot.mature_at <= now) return fail('该地块没有正在生长的作物');
          const newMatureAt = Math.max(now, plot.mature_at - SPEED_UP_MS);
          await tx.collection('plot').doc(plotId).update({ data: { mature_at: newMatureAt } });
          detail = `已加速地块 ${targetIdx + 1}`;
        } else if (rewardType === 'doubleTicket') {
          const tKey = itemKey('ticket', DOUBLE_TICKET_KEY);
          inv.items[tKey] = (inv.items[tKey] || 0) + 1;
          await tx.collection('inventory').doc(openid).update({ data: { items: inv.items } });
          detail = '双倍收成券 +1';
        } else if (rewardType === 'freeSeed') {
          const sKey = itemKey('seed', FREE_SEED_CROP);
          inv.items[sKey] = (inv.items[sKey] || 0) + FREE_SEED_COUNT;
          await tx.collection('inventory').doc(openid).update({ data: { items: inv.items } });
          detail = `${FREE_SEED_CROP} 种子 +${FREE_SEED_COUNT}`;
        }
        await tx.collection('ad_grant_log').add({
          data: {
            openid, nonce, reward_type: rewardType,
            target_plot: Number.isInteger(targetIdx) ? targetIdx : -1,
            grant_at: now, stat_date: today
          }
        });
        return { ok: true, detail };
      });
    }

    return fail('未知操作');
  } catch (e) {
    console.error('[farm] error:', e);
    return fail('服务异常，请稍后重试');
  }
};
