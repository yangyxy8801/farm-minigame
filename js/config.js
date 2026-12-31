/**
 * 全局配置：上线前只需改这里两处（AppID 在 project.config.json）
 * 1. CLOUD_ENV：微信云开发环境 ID
 * 2. AD_UNIT_ID：微信流量主激励视频广告位 ID（上线跑 UV≥100 后开通流量主获取）
 *
 * USE_LOCAL_DEV 由 CLOUD_ENV 自动决定，无需手改：
 * - 未填 CLOUD_ENV：本地调试模式（数据存本地、广告为模拟演示，仅用于开发/网页试玩）
 * - 已填 CLOUD_ENV：线上模式（数据走云函数，服务端权威校验）
 * AD_ENABLED 自动决定广告入口是否展示：
 * - 本地调试模式或已配置 AD_UNIT_ID 时显示广告入口
 * - 线上模式但尚未拿到广告位时自动隐藏广告入口，避免提审时出现模拟广告或报错
 */
const CLOUD_ENV = '';
const AD_UNIT_ID = '';
const USE_LOCAL_DEV = !CLOUD_ENV;
const AD_ENABLED = USE_LOCAL_DEV || !!AD_UNIT_ID;

const DESIGN_WIDTH = 375;

const BG_IMG = 'images/farm-bg.jpg';
const ICONS = {
  seedBag: 'images/icon-seed-bag.png',
  doubleTicket: 'images/icon-double-ticket.png',
  goldCoin: 'images/icon-gold-coin.png'
};

const CROPS = {
  cabbage: { id: 'cabbage', name: '小白菜', growMs: 30 * 1000, seedPrice: 5, sellPrice: 12, color: '#7cb342', img: 'images/crop-cabbage.png' },
  carrot:  { id: 'carrot',  name: '胡萝卜', growMs: 5 * 60 * 1000, seedPrice: 20, sellPrice: 55, color: '#fb8c00', img: 'images/crop-carrot.png' },
  tomato:  { id: 'tomato',  name: '番茄',   growMs: 30 * 60 * 1000, seedPrice: 80, sellPrice: 230, color: '#e53935', img: 'images/crop-tomato.png' }
};
const CROP_LIST = [CROPS.cabbage, CROPS.carrot, CROPS.tomato];

const PLOT_COUNT = 6;
const INITIAL_GOLD = 100;
const INITIAL_SEEDS = { cabbage: 6, carrot: 3, tomato: 1 };

const SPEED_UP_MS = 30 * 60 * 1000;      // 看广告一键加速 30 分钟
const DAILY_LIMIT = { speedUp: 3, doubleTicket: 3, freeSeed: 2 };
const FREE_SEED_CROP = 'tomato';          // 免费领稀有种子：番茄种子 1 包
const FREE_SEED_COUNT = 1;
const DOUBLE_TICKET_KEY = 'double_ticket';

module.exports = {
  CLOUD_ENV,
  AD_UNIT_ID,
  USE_LOCAL_DEV,
  AD_ENABLED,
  DESIGN_WIDTH,
  BG_IMG,
  ICONS,
  CROPS,
  CROP_LIST,
  PLOT_COUNT,
  INITIAL_GOLD,
  INITIAL_SEEDS,
  SPEED_UP_MS,
  DAILY_LIMIT,
  FREE_SEED_CROP,
  FREE_SEED_COUNT,
  DOUBLE_TICKET_KEY
};
