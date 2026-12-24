// 角色與賽車配備的資料、數值換算、速度等級。不 import 任何東西，引擎、手機、主畫面共用

export const STATS = [
  { key: 'speed', name: '極速' },
  { key: 'accel', name: '加速' },
  { key: 'weight', name: '重量' },
  { key: 'handling', name: '操控' },
  { key: 'grip', name: '抓地' },
  { key: 'charge', name: '集氣' },
  { key: 'glide', name: '滑翔' },
];

/** 畫面上的數值條：中間值代表基準（加總為 0），兩端是 0 和 STAT_MAX */
export const STAT_BASE = 6;
export const STAT_MAX = 12;

/** values 的順序和 STATS 一樣：極速、加速、重量、操控、抓地、集氣、滑翔 */
function item(id, name, desc, values) {
  const stats = {};
  STATS.forEach((s, i) => {
    stats[s.key] = values[i];
  });
  return Object.freeze({ id, name, desc, stats: Object.freeze(stats) });
}

export const CHARACTERS = Object.freeze([
  item('bear', '阿壯', '台灣黑熊，胸口白色 V 字，撞人很有份量', [0, -1, 2, -1, 0, 0, 0]),
  item('cat', '小斑', '石虎，起步快、轉彎靈活', [0, 2, -1, 1, -1, 0, -1]),
  item('magpie', '藍寶', '藍鵲，拖著長尾羽，最會滑翔', [0, 0, -1, 0, -1, 0, 2]),
  item('boba', '珍珍', '戴著珍奶帽，起步和集氣都不錯', [-1, 1, 0, 0, 0, 1, -1]),
  item('rabbit', '咻咻', '郵差兔，身輕如燕、衝得快', [0, 2, -2, 1, 0, -1, 0]),
  item('robot', '鐵罐', '方盒機器人，直線最快', [2, -1, 1, -1, 0, 0, -1]),
  item('stone', '石敢', '石頭人，又重又穩', [0, -1, 2, -1, 1, 0, -1]),
  item('owl', '夜夜', '貓頭鷹，彎道和空中都俐落', [-1, 0, -1, 1, 0, 0, 1]),
  item('chef', '布丁', '點心師傅，走線穩、不打滑', [-1, 0, 0, 1, 1, 0, -1]),
  item('spark', '阿焰', '煙火師，甩尾集氣超快', [1, 0, 0, -1, -1, 2, -1]),
]);

export const PARTS = Object.freeze({
  body: Object.freeze([
    item('top', '陀螺號', '圓盤車身，轉向順手', [0, 0, 0, 1, 0, 0, -1]),
    item('sparrow', '麻雀號', '小巧輕快', [-1, 1, -1, 1, 0, 0, 0]),
    item('ox', '鐵牛號', '寬大厚實', [1, -1, 1, -1, 0, 0, 0]),
    item('shuttle', '飛梭號', '細長車頭，直線快', [1, 0, 0, -1, 0, 0, 0]),
    item('frog', '青蛙號', '高底盤，草地也走得動', [-1, 0, 0, 0, 1, 0, 0]),
    item('comet', '彗尾號', '高尾鰭，甩尾集氣快', [0, 0, 0, 0, -1, 1, 0]),
  ]),
  engine: Object.freeze([
    item('stock', '原廠單缸', '什麼都剛剛好', [0, 0, 0, 0, 0, 0, 0]),
    item('buzz', '蜂鳴二行程', '輕、吵、反應快', [0, 1, -1, 0, 0, 0, 0]),
    item('steady', '老牛四行程', '出力平順好控制', [-1, 0, 0, 1, 0, 0, 0]),
    item('volt', '靜電馬達', '一踩就衝', [-1, 1, 0, 0, 0, 0, 0]),
    item('twin', '轟雷雙缸', '高速很有勁', [1, -1, 0, 0, 0, 0, 0]),
    item('turbo', '旋渦增壓', '甩尾時蓄力更快', [0, -1, 0, 0, 0, 1, 0]),
  ]),
  tyre: Object.freeze([
    item('balloon', '氣球胎', '又胖又輕，飛得遠', [0, 0, -1, 0, 0, 0, 1]),
    item('slick', '熱熔光頭胎', '黏地但拖速', [-1, 0, 0, 0, 1, 0, 0]),
    item('hard', '長途硬胎', '阻力小、較滑', [1, 0, 0, 0, -1, 0, 0]),
    item('rain', '雨紋胎', '抓地好、起步慢', [0, -1, 0, 0, 1, 0, 0]),
    item('mud', '大牙泥胎', '草地之王，重又鈍', [-1, 0, 1, -1, 1, 0, 0]),
    item('drifter', '甩尾胎', '容易滑，集氣快', [0, 0, 0, 0, -1, 1, 0]),
  ]),
  glider: Object.freeze([
    item('kite', '紅紙鳶', '輕巧的傳統風箏', [0, 1, -1, 0, 0, 0, 0]),
    item('delta', '三角翼', '俯衝快', [1, 0, 0, -1, 0, 0, 0]),
    item('dome', '圓頂傘', '慢而好控制', [-1, 0, 0, 1, 0, 0, 0]),
    item('biplane', '雙層帆', '堅固偏重', [0, -1, 1, 0, 0, 0, 0]),
    item('bat', '蝠翼', '短翼，集氣快但飛不遠', [0, 0, 0, 0, 0, 1, -1]),
    item('sail', '海鷗長翼', '滯空最久', [0, 0, 0, 0, -1, 0, 1]),
  ]),
});

export const SLOTS = Object.freeze(['char', 'body', 'engine', 'tyre', 'glider']);
export const SLOT_NAMES = Object.freeze({ char: '角色', body: '車身', engine: '引擎', tyre: '輪胎', glider: '滑翔翼' });
export const optionsOf = (slot) => (slot === 'char' ? CHARACTERS : PARTS[slot]);

/** 把加減寫成一行字，例如「加速+1 重量-1」 */
export const effectText = (stats) => STATS.filter((s) => stats[s.key])
  .map((s) => `${s.name}${stats[s.key] > 0 ? '+' : ''}${stats[s.key]}`)
  .join(' ') || '各項持平';

/** 加總全部是 0：手感和沒有配備時完全一樣 */
export const DEFAULT_LOADOUT = Object.freeze({ char: 'bear', body: 'top', engine: 'stock', tyre: 'balloon', glider: 'kite' });

export function randomLoadout(rng = Math.random) {
  const out = {};
  for (const slot of SLOTS) {
    const list = optionsOf(slot);
    out[slot] = list[Math.min(list.length - 1, Math.max(0, Math.floor(rng() * list.length) || 0))].id;
  }
  return out;
}

/** 手機傳來的東西不可信：不認得的欄位一律換成預設值 */
export function cleanLoadout(input) {
  const out = {};
  for (const slot of SLOTS) {
    const id = input?.[slot];
    out[slot] = optionsOf(slot).some((o) => o.id === id) ? id : DEFAULT_LOADOUT[slot];
  }
  return out;
}

export function statsOf(loadout) {
  const clean = cleanLoadout(loadout);
  const sum = Object.fromEntries(STATS.map((s) => [s.key, 0]));
  for (const slot of SLOTS) {
    const found = optionsOf(slot).find((o) => o.id === clean[slot]);
    for (const { key } of STATS) sum[key] += found.stats[key];
  }
  return sum;
}

/** 每 1 點數值的影響。極速遠比其他項目有效，所以給得最小（tests/tools/balance.mjs 可重新量） */
export const PER_POINT = Object.freeze({
  speed: 0.008,
  accel: 0.04,
  handling: 0.02,
  grip: 0.03,
  offroad: 0.015,
  weight: 0.08,
  charge: 0.05,
  glideFall: -0.035,
  airTurn: 0.08,
  trickBoost: 0.05,
});

/** 這台車自己的設定。cfg 是已經套用速度等級的基本設定 */
export function tuneOf(loadout, cfg, per = PER_POINT) {
  const s = statsOf(loadout);
  const by = (key, points, rate) => cfg[key] * (1 + points * rate);
  return {
    ...cfg,
    maxSpeed: by('maxSpeed', s.speed, per.speed),
    accel: by('accel', s.accel, per.accel),
    turnRate: by('turnRate', s.handling, per.handling),
    turnRateFast: by('turnRateFast', s.handling, per.handling),
    driftTurnRate: by('driftTurnRate', s.handling, per.handling),
    gripNormal: by('gripNormal', s.grip, per.grip),
    gripDrift: by('gripDrift', s.grip, per.grip),
    offroadFactor: cfg.offroadFactor + s.grip * per.offroad,
    mass: (cfg.mass ?? 1) * (1 + s.weight * per.weight),
    driftCharge: (cfg.driftCharge ?? 1) * (1 + s.charge * per.charge),
    glideFall: (cfg.glideFall ?? 0.45) + s.glide * per.glideFall,
    airTurn: (cfg.airTurn ?? 0.7) + s.glide * per.airTurn,
    trickBoost: (cfg.trickBoost ?? 0.7) + s.glide * per.trickBoost,
  };
}

export const CLASSES = Object.freeze({
  50: Object.freeze({ name: '50cc', desc: '慢慢開，適合新手' }),
  150: Object.freeze({ name: '150cc', desc: '標準速度' }),
  300: Object.freeze({ name: '300cc', desc: '速度更快，考驗煞車和甩尾' }),
});

export function cleanClass(value) {
  const n = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
  return n === 50 || n === 300 ? n : 150;
}

const CLASS_RATES = {
  50: { speed: 0.72, power: 0.72, turn: 1, grip: 1 },
  300: { speed: 1.3, power: 1.45, turn: 1.15, grip: 1.3, boostFactor: 1.3 },
};

/** 速度等級要覆寫的欄位；base 是引擎的 CONFIG */
export function classConfig(cc, base) {
  const r = CLASS_RATES[cleanClass(cc)];
  if (!r) return {};
  const times = (keys, k) => Object.fromEntries(keys.map((key) => [key, base[key] * k]));
  return {
    ...times(['maxSpeed', 'driftMinSpeed', 'jumpSpeed', 'coastDecel', 'reverseMax', 'orbSpeed', 'orbTurn', 'jumpLift'], r.speed),
    ...times(['accel', 'brakeDecel'], r.power),
    ...times(['turnRate', 'turnRateFast', 'driftTurnRate'], r.turn),
    ...times(['gripNormal', 'gripDrift'], r.grip),
    // 超速時的減速跟加速用同一個倍率
    ...(base.overDecel == null ? {} : times(['overDecel'], r.power)),
    finishGrace: base.finishGrace * Math.max(1, 1 / r.speed), // 開得慢，最後的倒數也給久一點
    gravity: base.gravity * r.speed * r.speed, // 跳台的飛行弧線維持一樣
    ...(r.boostFactor ? { boostFactor: r.boostFactor } : {}),
  };
}
