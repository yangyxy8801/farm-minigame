/**
 * Canvas 渲染与触控命中：正式农场皮肤（背景/作物/种子袋/双倍券/金币图标 + 木框泥土地块）
 * 竖屏设计宽 375，自适应高度；图片异步加载，加载前用色块兜底
 */
const cfg = require('./config.js');

function createRenderer(canvas, actions) {
  const ctx = canvas.getContext('2d');
  const info = wx.getSystemInfoSync();
  const scale = info.windowWidth / cfg.DESIGN_WIDTH;
  canvas.width = info.windowWidth;
  canvas.height = info.windowHeight;
  const W = cfg.DESIGN_WIDTH;
  const H = info.windowHeight / scale;
  const PAD = 16;
  const GAP = 10;
  const CELL_W = (W - PAD * 2 - GAP) / 2;
  const CELL_H = 104;
  const HUD_H = 58;
  const BAR_H = 84;
  const BAR_TOP = H - BAR_H;
  const FARM_TOP = Math.min(225, Math.max(150, BAR_TOP - CELL_H * 3 - GAP * 2 - 20));

  const C = {
    wood: '#a1887f',
    woodDark: '#795548',
    woodLight: '#d7ccc8',
    soil: '#6d4c41',
    soilLight: '#8d6e63',
    cream: '#fff8e1',
    green: '#43a047',
    greenDark: '#2e7d32',
    teal: '#00897b',
    orange: '#ef6c00',
    gold: '#ffca28',
    text: '#3e2723',
    muted: '#8d6e63'
  };

  const images = {};
  function loadImage(key, src) {
    const img = wx.createImage();
    img.onload = () => { images[key] = img; };
    img.onerror = () => { images[key] = null; };
    img.src = src;
  }
  loadImage('bg', cfg.BG_IMG);
  cfg.CROP_LIST.forEach((crop) => loadImage(`crop:${crop.id}`, crop.img));
  Object.keys(cfg.ICONS).forEach((key) => loadImage(`icon:${key}`, cfg.ICONS[key]));

  let regions = [];

  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function text(str, x, y, size, color, align, bold) {
    ctx.font = `${bold ? 'bold ' : ''}${size}px sans-serif`;
    ctx.fillStyle = color;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(str, x, y);
  }

  function drawImg(img, x, y, w, h) {
    if (img) ctx.drawImage(img, x, y, w, h);
  }

  function button(label, x, y, w, h, onClick, opts) {
    const o = opts || {};
    const bg = o.bg || C.green;
    ctx.fillStyle = o.shadow === false ? 'transparent' : 'rgba(62,39,35,0.25)';
    rr(x, y + 3, w, h, 9);
    ctx.fill();
    ctx.fillStyle = bg;
    rr(x, y, w, h, 9);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    rr(x + 2, y + 2, w - 4, h / 2 - 2, 7);
    ctx.fill();
    ctx.strokeStyle = o.border || 'rgba(62,39,35,0.35)';
    ctx.lineWidth = 1;
    rr(x, y, w, h, 9);
    ctx.stroke();
    const fontSize = o.size || 14;
    const icon = o.icon && images[o.icon];
    let labelX = x + w / 2;
    let align = 'center';
    if (icon) {
      const iconSize = o.iconSize || 18;
      ctx.font = `bold ${fontSize}px sans-serif`;
      const total = iconSize + 4 + ctx.measureText(label).width;
      const startX = x + w / 2 - total / 2;
      drawImg(icon, startX, y + h / 2 - iconSize / 2, iconSize, iconSize);
      labelX = startX + iconSize + 4;
      align = 'left';
    }
    text(label, labelX, y + h / 2, fontSize, o.fg || '#ffffff', align, true);
    if (onClick) regions.push({ x, y, w, h, onClick });
  }

  function fmtTime(ms) {
    if (ms <= 0) return '已成熟';
    const s = Math.ceil(ms / 1000);
    if (s < 60) return `${s} 秒`;
    const m = Math.floor(s / 60);
    const rs = s % 60;
    if (m < 60) return `${m} 分 ${rs} 秒`;
    return `${Math.floor(m / 60)} 时 ${m % 60} 分`;
  }

  function itemCount(state, kind, id) {
    return state.items[`${kind}:${id}`] || 0;
  }

  function drawBackground() {
    if (images.bg) {
      const top = images.bg.height * 0.26;
      ctx.drawImage(images.bg, 0, top, images.bg.width, images.bg.height - top, 0, 0, W, H);
    } else {
      ctx.fillStyle = '#8bc34a';
      ctx.fillRect(0, 0, W, H);
    }
  }

  function drawSprout(cx, cy, size) {
    ctx.strokeStyle = '#2e7d32';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy + size * 0.4);
    ctx.lineTo(cx, cy - size * 0.1);
    ctx.stroke();
    ctx.fillStyle = '#66bb6a';
    ctx.beginPath();
    ctx.ellipse(cx - size * 0.22, cy - size * 0.05, size * 0.22, size * 0.12, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx + size * 0.22, cy - size * 0.05, size * 0.22, size * 0.12, 0.5, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawPlotCard(x, y, plot, now, i, state) {
    const crop = plot.cropId ? cfg.CROPS[plot.cropId] : null;
    const mature = crop && plot.matureAt <= now;
    const pct = crop ? Math.max(0, Math.min(1, 1 - (plot.matureAt - now) / crop.growMs)) : 0;

    ctx.fillStyle = 'rgba(46,35,25,0.25)';
    rr(x + 2, y + 3, CELL_W, CELL_H, 10);
    ctx.fill();
    ctx.fillStyle = mature ? '#ffe082' : C.wood;
    rr(x, y, CELL_W, CELL_H, 10);
    ctx.fill();
    ctx.strokeStyle = C.woodDark;
    ctx.lineWidth = 1.5;
    rr(x, y, CELL_W, CELL_H, 10);
    ctx.stroke();

    const sx = x + 6;
    const sy = y + 6;
    const sw = CELL_W - 12;
    const sh = CELL_H - 12;
    ctx.fillStyle = C.soil;
    rr(sx, sy, sw, sh, 7);
    ctx.fill();
    ctx.strokeStyle = C.soilLight;
    ctx.lineWidth = 1;
    for (let r = 0; r < 3; r++) {
      const ly = sy + 12 + r * 12;
      ctx.beginPath();
      ctx.moveTo(sx + 8, ly);
      ctx.lineTo(sx + sw - 8, ly);
      ctx.stroke();
    }
    [[sx + 6, sy + 6], [sx + sw - 6, sy + 6], [sx + 6, sy + sh - 6], [sx + sw - 6, sy + sh - 6]]
      .forEach((pt) => {
        ctx.fillStyle = '#4e342e';
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], 2, 0, Math.PI * 2);
        ctx.fill();
      });

    const cx = x + CELL_W / 2;
    if (!crop) {
      ctx.fillStyle = 'rgba(255,248,225,0.92)';
      rr(x + 18, y + 32, CELL_W - 36, 24, 6);
      ctx.fill();
      text(`地块 ${i + 1} · 空地`, cx, y + 44, 12, C.text, 'center', true);
      text('点击播种', cx, y + 74, 11, '#ffe082', 'center', true);
    } else {
      const iconSize = mature ? 54 : 30 + 22 * pct;
      if (mature) {
        ctx.fillStyle = 'rgba(255,202,40,0.28)';
        ctx.beginPath();
        ctx.arc(cx, y + 44, 34, 0, Math.PI * 2);
        ctx.fill();
      } else if (pct < 0.35) {
        drawSprout(cx, y + 46, 30);
      }
      ctx.save();
      if (!mature) ctx.globalAlpha = 0.6 + 0.35 * pct;
      drawImg(images[`crop:${crop.id}`], cx - iconSize / 2, y + 44 - iconSize / 2, iconSize, iconSize);
      ctx.restore();
      if (!images[`crop:${crop.id}`] && pct >= 0.35) {
        ctx.fillStyle = crop.color;
        ctx.beginPath();
        ctx.arc(cx, y + 44, iconSize * 0.34, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = 'rgba(255,248,225,0.94)';
      rr(x + 8, y + 8, 66, 19, 5);
      ctx.fill();
      text(`${crop.name} ${i + 1}`, x + 41, y + 18, 11, C.text, 'center', true);

      if (mature) {
        ctx.fillStyle = C.orange;
        rr(x + CELL_W - 48, y + 8, 40, 19, 5);
        ctx.fill();
        text('可收', x + CELL_W - 28, y + 18, 11, '#ffffff', 'center', true);
        text('点击收菜', cx, y + 90, 11, '#fff8e1', 'center', true);
      } else {
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        rr(x + 12, y + 82, CELL_W - 24, 8, 4);
        ctx.fill();
        ctx.fillStyle = '#9ccc65';
        rr(x + 12, y + 82, (CELL_W - 24) * pct, 8, 4);
        ctx.fill();
        text(fmtTime(plot.matureAt - now), cx, y + 70, 10, '#fff8e1', 'center');
      }
    }

    if (!state.panel) {
      regions.push({ x, y, w: CELL_W, h: CELL_H, onClick: () => actions.onPlotTap(i) });
    }
  }

  function drawHud(state) {
    ctx.fillStyle = 'rgba(46,125,50,0.94)';
    ctx.fillRect(0, 0, W, HUD_H);
    ctx.fillStyle = C.woodDark;
    ctx.fillRect(0, HUD_H - 2, W, 2);

    if (images['icon:goldCoin']) {
      drawImg(images['icon:goldCoin'], PAD, 10, 20, 20);
    } else {
      ctx.fillStyle = C.gold;
      ctx.beginPath();
      ctx.arc(PAD + 10, 20, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#f57f17';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    text('我的小菜园', PAD + 26, 20, 17, '#ffffff', 'left', true);
    text(`金币 ${state.player.gold}`, PAD + 26, 43, 13, '#fff8e1', 'left');

    const boxW = 110;
    const boxX = W - PAD - boxW;
    ctx.fillStyle = 'rgba(255,248,225,0.2)';
    rr(boxX, 11, boxW, 36, 8);
    ctx.fill();
    drawImg(images['icon:doubleTicket'], boxX + 4, 16, 26, 26);
    text(`双倍券 ${itemCount(state, 'ticket', cfg.DOUBLE_TICKET_KEY)}`, boxX + 34, 23, 12, '#ffffff', 'left', true);
    text(state.localDev ? '开发模式' : '线上模式', boxX + 34, 39, 10, '#c8e6c9', 'left');
  }

  function drawBar(state) {
    ctx.fillStyle = C.wood;
    ctx.fillRect(0, BAR_TOP, W, BAR_H);
    ctx.fillStyle = C.woodDark;
    ctx.fillRect(0, BAR_TOP, W, 2);
    const cnt = state.adEnabled ? 3 : 2;
    const bw = (W - PAD * 2 - 8 * (cnt - 1)) / cnt;
    const by = BAR_TOP + 12;
    if (!state.panel) {
      button('种子商店', PAD, by, bw, 44, () => actions.openPanel('shop'),
        { bg: C.greenDark, icon: 'icon:seedBag', size: 13 });
      button('一键卖出', PAD + bw + 8, by, bw, 44, () => actions.onSellAll(),
        { bg: C.orange, icon: 'icon:goldCoin', size: 13 });
      if (state.adEnabled) {
        button('免费领种子', PAD + (bw + 8) * 2, by, bw, 44, () => actions.onFreeSeed(),
          { bg: C.teal, icon: 'icon:seedBag', size: 12 });
      }
    }
    const used = state.todayGrants;
    text(state.adEnabled
      ? `今日广告：加速 ${used.speedUp || 0}/${cfg.DAILY_LIMIT.speedUp} · 双倍券 ${used.doubleTicket || 0}/${cfg.DAILY_LIMIT.doubleTicket} · 种子 ${used.freeSeed || 0}/${cfg.DAILY_LIMIT.freeSeed}`
      : '纯单机经营 · 广告功能待开通',
      W / 2, BAR_TOP + 68, 10, '#fff8e1', 'center');
  }

  function drawPanel(state) {
    ctx.fillStyle = 'rgba(46,35,25,0.55)';
    ctx.fillRect(0, 0, W, H);
    const p = state.panel;
    const pw = W - 36;
    const ph = p.type === 'shop' ? 336 : (p.type === 'seedSelect' ? 296 : 196);
    const px = 18;
    const py = Math.max(42, (H - ph) / 2 - 16);

    ctx.fillStyle = C.woodDark;
    rr(px + 2, py + 3, pw, ph, 12);
    ctx.fill();
    ctx.fillStyle = C.cream;
    rr(px, py, pw, ph, 12);
    ctx.fill();
    ctx.fillStyle = C.wood;
    rr(px, py, pw, 42, 12);
    ctx.fill();
    ctx.fillRect(px, py + 30, pw, 12);

    const titles = { shop: '种子商店', seedSelect: '选择要种下的作物', plotAction: '地块操作' };
    text(titles[p.type] || '', px + 16, py + 22, 16, '#ffffff', 'left', true);
    button('×', px + pw - 40, py + 7, 30, 28, () => actions.closePanel(),
      { bg: C.woodDark, fg: '#ffffff', size: 18, shadow: false });

    if (p.type === 'shop' || p.type === 'seedSelect') {
      cfg.CROP_LIST.forEach((crop, idx) => {
        const y = py + 54 + idx * 62;
        ctx.fillStyle = '#ffffff';
        rr(px + 12, y, pw - 24, 54, 8);
        ctx.fill();
        ctx.strokeStyle = C.woodLight;
        ctx.lineWidth = 1;
        rr(px + 12, y, pw - 24, 54, 8);
        ctx.stroke();
        ctx.fillStyle = '#f1e8d6';
        ctx.beginPath();
        ctx.arc(px + 38, y + 27, 20, 0, Math.PI * 2);
        ctx.fill();
        if (images['icon:seedBag']) {
          drawImg(images['icon:seedBag'], px + 20, y + 9, 36, 36);
          ctx.fillStyle = '#fff8e1';
          ctx.beginPath();
          ctx.arc(px + 52, y + 41, 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = C.woodLight;
          ctx.lineWidth = 1;
          ctx.stroke();
          drawImg(images[`crop:${crop.id}`], px + 43, y + 32, 18, 18);
        } else {
          drawImg(images[`crop:${crop.id}`], px + 22, y + 11, 32, 32);
        }
        const label = p.type === 'shop' ? `种子 ${itemCount(state, 'seed', crop.id)}` : `库存 ${itemCount(state, 'seed', crop.id)}`;
        text(`${crop.name}  ${label}`, px + 64, y + 18, 13, C.text, 'left', true);
        text(`成熟 ${fmtTime(crop.growMs)} · 售出 ${crop.sellPrice}`, px + 64, y + 38, 11, C.muted, 'left');
        if (p.type === 'shop') {
          button(`买1包 ${crop.seedPrice}`, px + pw - 106, y + 12, 82, 30,
            () => actions.onBuySeed(crop.id), { bg: C.green, size: 12 });
        } else {
          button('种下', px + pw - 84, y + 12, 60, 30,
            () => actions.onPlant(p.plotIndex, crop.id), { bg: C.green, size: 12 });
        }
      });
      if (p.type === 'shop') {
        if (state.adEnabled) {
          const left = cfg.DAILY_LIMIT.freeSeed - (state.todayGrants.freeSeed || 0);
          button(`看广告免费领${cfg.CROPS[cfg.FREE_SEED_CROP].name}种子（今日剩 ${left} 次）`,
            px + 12, py + 250, pw - 24, 40, () => actions.onFreeSeed(),
            { bg: C.teal, size: 11, icon: 'icon:seedBag', iconSize: 16 });
        } else {
          text('广告奖励待开通，请直接购买种子', px + pw / 2, py + 268, 12, C.muted, 'center');
        }
        text('广告奖励均为游戏内虚拟道具，不可提现', px + pw / 2, py + 318, 10, C.muted, 'center');
      } else {
        button('去商店买种子', px + 12, py + 250, pw - 24, 34,
          () => actions.openPanel('shop'), { bg: C.woodDark, size: 12 });
      }
    }

    if (p.type === 'plotAction') {
      const plot = state.plots[p.plotIndex];
      const crop = plot && plot.cropId ? cfg.CROPS[plot.cropId] : null;
      if (!crop) return;
      const mature = plot.matureAt <= Date.now() + state.timeOffset;
      drawImg(images[`crop:${crop.id}`], px + 16, py + 52, 40, 40);
      text(`${crop.name} · 地块 ${p.plotIndex + 1}`, px + 64, py + 66, 14, C.text, 'left', true);
      if (!mature) {
        text(`还需 ${fmtTime(plot.matureAt - (Date.now() + state.timeOffset))} 成熟`, px + 64, py + 88, 12, C.muted, 'left');
        if (state.adEnabled) {
          const left = cfg.DAILY_LIMIT.speedUp - (state.todayGrants.speedUp || 0);
          button(`看广告加速 30 分钟（今日剩 ${left} 次）`, px + 16, py + 118, pw - 32, 44,
            () => actions.onSpeedUp(p.plotIndex), { bg: C.teal, size: 13 });
        } else {
          text('等待成熟即可收菜', px + 16, py + 134, 11, C.muted, 'left');
        }
      } else {
        const tickets = itemCount(state, 'ticket', cfg.DOUBLE_TICKET_KEY);
        text(`收成 ${crop.name} ×1（售出 ${crop.sellPrice} 金币）`, px + 16, py + 100, 12, C.muted, 'left');
        const fullW = tickets > 0 || !state.adEnabled;
        button(tickets > 0 ? `使用双倍券收菜 ×2（余 ${tickets} 张）` : '收菜 ×1',
          px + 16, py + 130, fullW ? pw - 32 : (pw - 40) / 2, 44,
          () => actions.onHarvest(p.plotIndex, tickets > 0),
          { bg: C.orange, size: 13, icon: tickets > 0 ? 'icon:doubleTicket' : null, iconSize: 20 });
        if (tickets === 0 && state.adEnabled) {
          const left = cfg.DAILY_LIMIT.doubleTicket - (state.todayGrants.doubleTicket || 0);
          button(`看广告领双倍券（剩 ${left} 次）`, px + 24 + (pw - 40) / 2, py + 130, (pw - 40) / 2, 44,
            () => actions.onDoubleTicket(), { bg: C.teal, size: 12 });
        }
      }
    }
  }

  function drawToast(state) {
    if (!state.toast) return;
    const w = W - 60;
    ctx.fillStyle = 'rgba(62,39,35,0.9)';
    rr(30, 96, w, 38, 8);
    ctx.fill();
    text(state.toast, W / 2, 115, 13, '#fff8e1', 'center');
  }

  function render(state, now) {
    regions = [];
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    drawBackground();
    state.plots.forEach((plot, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      drawPlotCard(PAD + col * (CELL_W + GAP), FARM_TOP + row * (CELL_H + GAP), plot, now, i, state);
    });
    drawHud(state);
    drawBar(state);
    if (state.panel) drawPanel(state);
    drawToast(state);
  }

  function hit(x, y) {
    for (let i = regions.length - 1; i >= 0; i--) {
      const r = regions[i];
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
        r.onClick();
        return true;
      }
    }
    return false;
  }

  return { render, hit, toDesign: (x, y) => ({ x: x / scale, y: y / scale }) };
}

module.exports = { createRenderer };
