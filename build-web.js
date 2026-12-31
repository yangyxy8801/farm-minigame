/**
 * 生成浏览器可直接试玩的 play.html
 * 复用真实小游戏源码（config / backend / renderer / game），仅在浏览器层适配 wx API
 * 用法：node build-web.js
 */
const fs = require('fs');
const path = require('path');

const root = __dirname;
const MODULES = ['js/config.js', 'js/backend.js', 'js/renderer.js', 'game.js'];

function wrapModule(rel) {
  const key = rel.replace(/\.js$/, '');
  const code = fs.readFileSync(path.join(root, rel), 'utf8');
  return `__define(${JSON.stringify(key)}, function(require, module, exports){\n${code}\n});`;
}

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<title>我的小菜园 · 网页试玩版</title>
<style>
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  html, body { margin: 0; padding: 0; height: 100%; background: #2e3b2f; font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; }
  .wrap { min-height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 10px; gap: 8px; }
  .topbar { width: 100%; max-width: 420px; color: #e8f5e9; font-size: 12px; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .topbar button { background: #43a047; color: #fff; border: 0; border-radius: 6px; padding: 5px 10px; font-size: 12px; cursor: pointer; }
  #game { display: block; border-radius: 14px; box-shadow: 0 12px 36px rgba(0,0,0,.35); touch-action: none; }
  .tip { width: 100%; max-width: 420px; color: #c8e6c9; font-size: 11px; opacity: .85; text-align: center; }
  #adMask { position: fixed; inset: 0; background: rgba(0,0,0,.72); display: none; align-items: center; justify-content: center; z-index: 99; }
  #adMask.show { display: flex; }
  .adCard { width: 300px; background: #fff8e1; border: 4px solid #8d6e63; border-radius: 14px; padding: 22px 18px; text-align: center; color: #3e2723; }
  .adCard h3 { margin: 0 0 8px; font-size: 17px; }
  .adCard p { margin: 0 0 14px; font-size: 12px; color: #6d4c41; }
  .adBar { height: 8px; background: #d7ccc8; border-radius: 4px; overflow: hidden; margin-bottom: 14px; }
  .adBar i { display: block; height: 100%; width: 0; background: #43a047; transition: width .1s linear; }
  .adCard button { border: 0; border-radius: 8px; padding: 9px 14px; font-size: 13px; cursor: pointer; background: #ef6c00; color: #fff; }
</style>
</head>
<body>
<div class="wrap">
  <div class="topbar">
    <span>我的小菜园 · 网页试玩版</span>
    <button id="resetBtn">重开存档</button>
  </div>
  <canvas id="game"></canvas>
  <div class="tip">数据保存在本机浏览器 · 广告为模拟演示，无真实收益 · 完整看完才发奖</div>
</div>
<div id="adMask"><div class="adCard">
  <h3>演示激励视频广告</h3>
  <p id="adText">模拟广告播放中，看完可获得道具</p>
  <div class="adBar"><i id="adProgress"></i></div>
  <button id="adSkip">关闭广告（不发奖）</button>
</div></div>
<script>
// ===== 轻量 CommonJS 加载器 =====
const __mods = {};
function __define(key, fn) {
  const m = { exports: {} };
  __mods[key] = m;
  fn((id) => {
    const dir = key.includes('/') ? key.slice(0, key.lastIndexOf('/')) : '';
    const k = (id.startsWith('./') ? dir + '/' + id.slice(2) : id).replace(/\\.js$/, '').replace(/^\\/+/, '').replace(/\\/+/g, '/');
    if (!__mods[k]) throw new Error('module missing: ' + k + ' from ' + key);
    return __mods[k].exports;
  }, m, m.exports);
}
const require = (id) => __mods[id.replace(/^\\.\\//, '').replace(/\\.js$/, '')].exports;

// ===== 浏览器 wx API 适配 =====
const canvas = document.getElementById('game');
const STORE_KEY = 'farm_dev_state_v1';
function measure() {
  const mobile = window.innerWidth < 600;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = mobile ? window.innerWidth : 375;
  const cssH = mobile ? window.innerHeight - 84 : Math.min(667, window.innerHeight - 84);
  canvas.style.width = cssW + 'px';
  canvas.style.height = cssH + 'px';
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
}
measure();
window.addEventListener('resize', () => location.reload());

const touchHandlers = [];
const wx = {
  createCanvas: () => canvas,
  getSystemInfoSync: () => ({ windowWidth: canvas.width, windowHeight: canvas.height }),
  createImage: () => new Image(),
  getStorageSync: (k) => {
    try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; }
  },
  setStorageSync: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
  showToast: () => {},
  onTouchStart: (fn) => touchHandlers.push(fn)
};

function emitTouch(clientX, clientY) {
  const r = canvas.getBoundingClientRect();
  const x = (clientX - r.left) * (canvas.width / r.width);
  const y = (clientY - r.top) * (canvas.height / r.height);
  touchHandlers.forEach((fn) => fn({ touches: [{ clientX: x, clientY: y }] }));
}
canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); emitTouch(e.clientX, e.clientY); });

document.getElementById('resetBtn').onclick = () => {
  localStorage.removeItem(STORE_KEY);
  location.reload();
};

// ===== 网页版模拟激励视频（完整看完才发奖）=====
const adMask = document.getElementById('adMask');
const adProgress = document.getElementById('adProgress');
const adText = document.getElementById('adText');
function playDemoAd() {
  return new Promise((resolve) => {
    const DURATION = 3000;
    const start = Date.now();
    adMask.classList.add('show');
    adProgress.style.width = '0%';
    adText.textContent = '模拟广告播放中，看完可获得道具';
    let done = false;
    const timer = setInterval(() => {
      const pct = Math.min(100, (Date.now() - start) / DURATION * 100);
      adProgress.style.width = pct + '%';
      adText.textContent = '模拟广告播放中 ' + Math.ceil((DURATION - (Date.now() - start)) / 1000) + ' 秒…';
      if (pct >= 100) finish(true);
    }, 80);
    function finish(ended) {
      if (done) return;
      done = true;
      clearInterval(timer);
      adMask.classList.remove('show');
      document.getElementById('adSkip').onclick = null;
      resolve(ended);
    }
    document.getElementById('adSkip').onclick = () => finish(false);
  });
}

// ===== 载入真实游戏源码 =====
${MODULES.map(wrapModule).join('\n')}

// 用网页模拟广告替换本地调试的广告播放，发奖仍走真实后端校验与限额
const backend = require('./js/backend.js');
if (backend.isLocalDev) backend.watchRewardedAd = playDemoAd;
</script>
</body>
</html>
`;

fs.writeFileSync(path.join(root, 'play.html'), html, 'utf8');
console.log('built play.html (' + (Buffer.byteLength(html) / 1024).toFixed(1) + ' KB)');
