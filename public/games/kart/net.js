// 主畫面 → 手機的全場狀態（快照），以及畫面模式、分割畫面版面的計算
import { makeBoxes, makeCoins } from './engine.js';

/** 地上陷阱的種類，快照裡只傳編號 */
const TRAPS = ['banana'];
/** 飛行道具的種類 */
const ORBS = ['turtle'];
/** 食人花咬下去的結果：咬到、被護盾擋住、咬空（快照裡只傳編號，-1 是還沒咬下去） */
const BITES = ['bite', 'block', 'miss'];
/** 剛丟出的龜殼在這麼多秒內多帶丟出幾秒與丟的人（手機畫面的出手動畫用），之後就不帶，資料量才小 */
const THROWN = 0.6;

/** 手機快照裡的短暫動作代碼（旗標第 14、15 位），0 是沒有動作 */
const ACT_NAMES = [null, 'turtle', 'banana', 'got'];
/** 動作名稱換成快照代碼，給主畫面記錄用 */
export const actCode = (name) => Math.max(0, ACT_NAMES.indexOf(name));

const bitsOf = (list) => list.map((o) => (o.active ? '1' : '0')).join('');

const r1 = (v) => Math.round(v * 10) / 10;
const r3 = (v) => Math.round(v * 1000) / 1000;

/** 食人花的畫面資料：剩幾秒、正在咬誰（咬了幾秒、結果）；沒裝是 null */
const flytrapOf = (f) => f && { left: f.left, bite: f.bite && { target: f.bite.target, t: f.bite.t, result: f.bite.result } };
/** 食人花壓成快照的一格：[剩幾秒] 或 [剩幾秒, 咬誰, 咬了幾秒, 結果編號] */
const packFlytrap = (f) => [r1(f.left), ...(f.bite ? [f.bite.target, r3(f.bite.t), BITES.indexOf(f.bite.result)] : [])];
const unpackFlytrap = ([left, target, t, result] = []) => ({ left, bite: target == null ? null : { target, t, result: BITES[result] ?? null } });

function driftLevel(k, cfg) {
  if (!k.drifting) return -1;
  if (k.driftTime >= cfg.driftLevel2) return 2;
  if (k.driftTime >= cfg.driftLevel1) return 1;
  return 0;
}

/** 噴射的強弱（只影響畫面）：剩下的時間越長越猛，快結束時縮小 */
const boostKind = (k, cfg) => (k.boostTime > cfg.boostSmall ? 'big' : 'mini');

/** 正被磁力繩吸過去的晶片（飛行中的位置） */
const flyCoinsOf = (coins) => coins.filter((c) => c.fly).map((c) => ({ x: c.fly.x, y: c.fly.y, z: c.fly.z, to: c.fly.id }));

/** 把比賽狀態轉成 3D 繪圖用的統一格式（主畫面直接用） */
/**
 * @param {object} race
 * @param {{rockets?: Set<number>}} [extra] rockets：正在用火箭衝刺的車 id（比賽規則裡分不出火箭與加速帶，由主畫面依 use 事件記下來）
 */
export function viewFromRace(race, { rockets, acts } = {}) {
  return {
    time: race.time,
    phase: race.phase,
    karts: race.karts.map((k) => ({
      id: k.id,
      x: k.x,
      y: k.y,
      z: k.z,
      hop: k.hop,
      angle: k.angle,
      moveAngle: k.moveAngle,
      speed: k.speed,
      boost: k.boostTime > 0,
      boostKind: boostKind(k, race.cfg),
      rocket: k.boostTime > 0 && !!rockets?.has(k.id),
      act: ACT_NAMES[acts?.get(k.id) ?? 0] ?? null,
      shield: k.shieldTime > 0,
      finished: k.finished,
      connected: k.connected || k.bot,
      wave: k.waveTime > 0,
      offroad: k.offroad,
      stun: k.spinTime > 0,
      magnet: k.magnetTime > 0,
      magnetTime: k.magnetTime,
      drift: driftLevel(k, race.cfg),
      spinAngle: k.spinTime > 0 ? k.spinAngle : 0,
      flytrap: flytrapOf(k.flytrap),
    })),
    boxes: race.boxes,
    coins: race.coins,
    flyCoins: flyCoinsOf(race.coins),
    traps: race.traps,
    orbs: race.orbs,
  };
}

/**
 * 壓縮成小小的 JSON，一秒送好幾十次給手機；旗標 8192 是火箭，旗標第 14、15 位是剛做的道具動作（1 丟龜殼、2 丟香蕉皮、3 拿到道具，0 是沒有）；
 * 舊的快照沒有這幾位，解出來火箭是 false、動作是 null
 * @param {object} race
 * @param {{rockets?: Set<number>, acts?: Map<number, number>}} [extra] 同 viewFromRace，acts 是車 id 對應短暫的動作代碼
 */
export function encodeSnapshot(race, { rockets, acts } = {}) {
  return {
    kind: 'snap',
    t: r3(race.time),
    ph: race.phase,
    k: race.karts.map((k) => {
      const flags =
        (k.boostTime > 0 ? 1 : 0) |
        (k.shieldTime > 0 ? 2 : 0) |
        (k.finished ? 4 : 0) |
        (k.connected || k.bot ? 8 : 0) |
        ((driftLevel(k, race.cfg) + 1) << 4) |
        (k.waveTime > 0 ? 128 : 0) |
        (k.spinTime > 0 ? 256 : 0) |
        (k.offroad ? 2048 : 0) |
        (boostKind(k, race.cfg) === 'big' ? 4096 : 0) |
        (k.boostTime > 0 && rockets?.has(k.id) ? 8192 : 0) |
        ((acts?.get(k.id) ?? 0) & 3) << 14;
      // 第 12 格是食人花，只有裝著的車才帶
      return [k.id, r1(k.x), r1(k.y), r3(k.angle), r3(k.moveAngle), Math.round(k.speed), flags, k.spinTime > 0 ? r3(k.spinAngle) : 0, r1(k.z), r1(k.hop), r1(k.magnetTime), ...(k.flytrap ? [packFlytrap(k.flytrap)] : [])];
    }),
    b: bitsOf(race.boxes),
    c: bitsOf(race.coins),
    cf: flyCoinsOf(race.coins).map((c) => [r1(c.x), r1(c.y), Math.round(c.z || 0), c.to]),
    // 還沒落地的香蕉皮多帶丟出幾秒與丟的人（手機畫出飛出去的弧線）
    tr: race.traps.map((t) => [r1(t.x), r1(t.y), Math.round(t.z || 0), Math.max(0, TRAPS.indexOf(t.kind)), ...(t.age < race.cfg.trapLand ? [r3(t.age), t.owner] : [])]),
    // 被震波鼓彈飛的龜殼多帶第 5 個數字（彈飛了幾秒）；剛丟出的第 5 格是 null，再帶丟出幾秒與丟的人；舊快照沒有這幾格，解出來就是一般的龜殼
    o: race.orbs.map((o) => [r1(o.x), r1(o.y), Math.round(o.z || 0), Math.max(0, ORBS.indexOf(o.kind)), ...(o.knock != null ? [r3(o.knock)] : o.age < THROWN ? [null, r3(o.age), o.owner] : [])]),
  };
}

/** 手機端還原快照；道具箱位置由賽道算出來，不用每次傳 */
export function decodeSnapshot(msg, track, boxCache = makeBoxes(track), coinCache = makeCoins(track)) {
  const karts = (msg.k || []).map((a) => ({
    id: a[0],
    x: a[1],
    y: a[2],
    angle: a[3],
    moveAngle: a[4],
    speed: a[5],
    boost: !!(a[6] & 1),
    boostKind: a[6] & 4096 ? 'big' : 'mini',
    rocket: !!(a[6] & 8192),
    act: ACT_NAMES[(a[6] >> 14) & 3] ?? null,
    shield: !!(a[6] & 2),
    finished: !!(a[6] & 4),
    connected: !!(a[6] & 8),
    wave: !!(a[6] & 128),
    stun: !!(a[6] & 256),
    offroad: !!(a[6] & 2048),
    magnet: (a[10] || 0) > 0,
    magnetTime: a[10] || 0,
    drift: ((a[6] >> 4) & 3) - 1,
    spinAngle: a[7] || 0,
    z: a[8] || 0,
    hop: a[9] || 0,
    flytrap: a[11] ? unpackFlytrap(a[11]) : null,
  }));
  const restore = (cache, bits = '') => cache.map((b, i) => ({ x: b.x, y: b.y, z: b.z, active: bits[i] !== '0' }));
  return {
    time: msg.t,
    phase: msg.ph,
    karts,
    boxes: restore(boxCache, msg.b),
    coins: restore(coinCache, msg.c),
    flyCoins: (msg.cf || []).map(([x, y, z, to]) => ({ x, y, z, to })),
    traps: (msg.tr || []).map(([x, y, z, kind, age, owner]) => ({ x, y, z, kind: TRAPS[kind] ?? 'banana', ...(age != null ? { age, owner } : {}) })),
    orbs: (msg.o || []).map(([x, y, z, kind, knock, age, owner]) => ({ x, y, z, kind: ORBS[kind] ?? 'turtle', ...(knock != null ? { knock } : {}), ...(age != null ? { age, owner } : {}) })),
  };
}

/**
 * 畫面模式
 * - split：電視分割畫面（每人一格第三人稱）
 * - phone：每支手機顯示自己的第三人稱，電視顯示全場
 * - overview：沒有真人（只有電腦），電視顯示全場
 * @param {number} humans 真人玩家數
 * @param {'auto'|'split'|'phone'} [pref]
 */
export function chooseViewMode(humans, pref = 'auto') {
  if (humans <= 0) return 'overview';
  if (pref === 'split' || pref === 'phone') return pref;
  return humans <= 4 ? 'split' : 'phone';
}

/**
 * 分割畫面的格子（CSS 像素，左上角為原點）
 * 2 人上下分割；3～4 人四宮格（3 人時第 4 格放小地圖）；更多人就排成網格
 * @returns {{cells:Array<{x:number,y:number,w:number,h:number}>, spare:null|{x:number,y:number,w:number,h:number}}}
 */
export function splitLayout(n, w, h) {
  let cols;
  let rows;
  if (n <= 1) {
    cols = 1;
    rows = 1;
  } else if (n === 2) {
    cols = 1;
    rows = 2;
  } else {
    cols = Math.ceil(Math.sqrt(n));
    rows = Math.ceil(n / cols);
  }
  const cw = w / cols;
  const ch = h / rows;
  const cells = [];
  for (let i = 0; i < Math.max(1, n); i++) {
    const c = i % cols;
    const r = Math.floor(i / cols);
    cells.push({ x: c * cw, y: r * ch, w: cw, h: ch });
  }
  const total = cols * rows;
  const spare = total > n && n > 1 ? { x: (n % cols) * cw, y: Math.floor(n / cols) * ch, w: cw * (total - n), h: ch } : null;
  return { cells: cells.slice(0, Math.max(1, n)), spare };
}
