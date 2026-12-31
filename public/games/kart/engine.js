// 《旋風卡丁》遊戲邏輯：純函式風格，瀏覽器跟 Node 測試共用
import { PAD, RAMP, WORLD, nearestOnTrack } from './tracks.js';
import { barriers, rideHeight, roadHeight } from './terrain.js';
import { pickItem } from './items.js';
import { classConfig, tuneOf } from './loadout.js';

export { ITEMS, pickItem } from './items.js';

// 車身長與震波鼓範圍（幾台車身長）；兩個數字都在這裡改，drumRange 由它們算出來
const BODY_LENGTH = 56;
const DRUM_BODIES = 5;

export const CONFIG = {
  laps: 3,
  countdown: 3,
  maxSpeed: 300,
  accel: 330,
  brakeDecel: 620,
  reverseMax: 90,
  coastDecel: 170,
  offroadFactor: 0.45,
  turnRate: 1.66, // 低速時每秒最多轉幾弧度（試玩回饋嫌太靈敏，從 1.95 降約 15%）
  turnRateFast: 1.23, // 全速時更穩，不會一按就轉太多（從 1.45 降約 15%）
  steerIn: 3, // 方向盤打到底約 1/3 秒，輕點一下只會微調
  steerOut: 10, // 放開按鈕回正比較快
  driftTurnRate: 2.45,
  gripNormal: 14,
  gripDrift: 3.2,
  kartRadius: 13,
  kartReach: 13, // 車子是長的：車跟車碰撞時，前後各放一個圓，離車身中心這麼遠
  driftMinSpeed: 140,
  driftLevel1: 0.55,
  driftLevel2: 1.35,
  boostSmall: 0.55,
  boostBig: 1.1,
  boostFactor: 1.38,
  spinTime: 1.5, // 暈眩時間
  // 車身輪廓：道具箱、能量晶片、加速板都看車身這個長方形有沒有碰到（實測五台車身漆面長 56.7～58.7、含輪子寬 29.6～30）
  hullLength: 57,
  hullWidth: 30,
  boxRadius: 24, // 道具箱放大後邊長約 32、會轉，俯看的外接圓半徑約 23，判定要包住看得到的箱子
  itemSlots: 2, // 道具兩格：手上一格、備用一格
  boxRespawn: 3,
  itemRollTime: 0.9,
  rocketTime: 1.7,
  boostMax: 6, // 加速板與火箭的時間相加，最多累積這麼久
  shieldTime: 3, // 護盾固定 3 秒，不受角色或配備影響
  trapRadius: 13,
  trapLife: 30,
  trapLand: 0.8, // 香蕉皮從用掉到落在路面的時間（人偶出手約 0.35 秒＋飛 0.45 秒），落地前誰都踩不到
  finishGrace: 60,
  maxRaceTime: 900,
  trackWindow: 12,
  layerGap: 32, // 高度差超過這個值就算在不同層，碰不到彼此
  padSlack: 4, // 加速板：車身碰到畫出來的板子（tracks.js 的 PAD）再往外這麼多也算
  padBoost: 1.6, // 加速帶的加速時間，踩一次能衝過一段長直線
  jumpSpeed: 170, // 低於這個速度衝上跳台飛不起來
  jumpLift: 175,
  gravity: 440,
  trickBoost: 0.7,
  overDecel: 420, // 加速結束後，多出來的速度每秒掉多少
  // 以下幾項會被角色和配備調整
  mass: 1, // 越重越不容易被撞開
  driftCharge: 1, // 甩尾蓄力的速度
  airFall: 0.45, // 空中下墜時的重力倍率（跳台的飛行手感）
  airTurn: 0.7, // 空中轉向的倍率
  // 道具
  bodyLength: BODY_LENGTH, // 一台車的車身長
  drumBodies: DRUM_BODIES, // 震波鼓：幾台車身長內的車會暈眩
  drumRange: BODY_LENGTH * DRUM_BODIES, // 同上換成距離
  turtleCount: 1, // 烏龜殼一次丟幾顆，都朝正前方
  waveTime: 1, // 震波畫面持續多久（只是畫面，傷害在用掉的那一刻就判定完）
  magnetTime: 5,
  magnetRange: 260,
  magnetSpeed: 520, // 被吸的晶片比車子多快（再加上車速，才追得上）
  turtleSpeed: 1.75, // 烏龜殼是極速的幾倍
  turtleTilt: (60 * Math.PI) / 180, // 龜殼和賽道切線最多差幾度，才不會倒退
  turtleRadius: 9, // 龜殼的碰撞半徑
  turtleSolo: 2, // 丟的人自己是第一名：龜殼跑這麼多秒就消失
  knockTime: 0.6, // 被震波鼓彈飛的龜殼飛多久消失
  knockSpeed: 300, // 彈飛時往外的速度
  knockLift: 160, // 彈飛時往上拋的速度
  // 食人花：裝在車上，範圍內最近的車會被伸長脖子咬一口（走 hitKart，護盾擋得住）
  flytrapTime: 6, // 裝在車上幾秒
  flytrapGrow: 0.5, // 剛裝上去要長出來，這段時間不咬
  flytrapRange: 130, // 咬得到多遠（兩個多車身）
  flytrapReach: 0.2, // 脖子伸到對方車上要幾秒，伸到了才判定
  flytrapBack: 0.35, // 咬完縮回來要幾秒
  flytrapRest: 0.8, // 縮回來之後隔多久才能再咬
  flytrapRepeat: 3, // 同一台車幾秒內不會再被咬
  flytrapSlack: 20, // 伸出去的過程中對方跑遠了，多這麼多以內還咬得到，再遠就咬空
  maxTraps: 40,
  maxOrbs: 300, // 同時在場的龜殼上限，只是保險，正常不會碰到
  coinMax: 8,
  coinSpeed: 0.0075, // 每片晶片增加多少極速
  coinLoss: 3, // 被打中掉幾片
  coinRadius: 14,
  coinRespawn: 8,
};

/** 可重現的亂數（mulberry32） */
export function makeRng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function angleDiff(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const ROW_GAP = 58; // 起跑格前後兩排至少隔這麼遠（車長約 57）

/** 起跑格位置：在終點線後方排排站，人數多就往後多排幾排 */
export function gridSlot(track, index, total) {
  const cols = total > 24 ? 4 : 3;
  const row = Math.floor(index / cols);
  const edge = ((cols - 1) / 2) * (track.width / (cols + 0.6)) + 6;
  const at = (back) => track.pts[(((-back) % track.n) + track.n) % track.n];
  const spot = (p, side) => [p.x + p.nx * side, p.y + p.ny * side];
  // 一排一排往後找，彎道內側的車道比較短，兩側都要隔得夠遠才放下一排
  let back = 3;
  for (let r = 0; r < row; r++) {
    const front = at(back);
    do back++;
    while ([-edge, edge].some((side) => {
      const [ax, ay] = spot(front, side);
      const [bx, by] = spot(at(back), side);
      return Math.hypot(ax - bx, ay - by) < ROW_GAP;
    }));
  }
  const p = at(back);
  const lane = (index % cols - (cols - 1) / 2) * (track.width / (cols + 0.6)) + (row % 2 ? 6 : -6);
  const [x, y] = spot(p, lane);
  return { x, y, z: p.z, angle: p.angle, seg: track.pts.indexOf(p), progress: -back };
}

function makeKart(p, slot, cfg) {
  return {
    cfg: p.loadout ? tuneOf(p.loadout, cfg) : cfg, // 這台車自己的設定
    loadout: p.loadout ?? null,
    id: p.id,
    name: p.name,
    color: p.color,
    bot: !!p.bot,
    connected: true,
    x: slot.x,
    y: slot.y,
    angle: slot.angle,
    moveAngle: slot.angle,
    speed: 0,
    input: { steer: 0, gas: false, brake: false, drift: false },
    z: slot.z ?? 0, // 腳下地面的高度
    hop: 0, // 離地多高（跳台）
    vz: 0,
    trick: false,
    wheel: 0, // 方向盤目前的角度 -1～1，會慢慢跟上按鈕
    drifting: 0,
    driftTime: 0,
    boostTime: 0,
    spinTime: 0,
    spinAngle: 0,
    shieldTime: 0,
    waveTime: 0,
    magnetTime: 0, // 磁力繩剩下幾秒
    flytrap: null, // 食人花：{ left 剩幾秒, rest 還要隔幾秒才能咬, bite 正在咬的 { target, t, result }, bitAt 每台車上次被咬到的時間 }
    coins: 0,
    item: null, // 手上的道具（按道具鍵用的就是這個）
    next: null, // 備用的道具：手上的用掉後遞補上來
    rolls: [], // 正在抽的道具還要幾秒，一個佔一格（最多同時抽兩個）
    onPads: new Set(), // 現在車身碰著哪幾塊加速板（同一塊踩著不重複加時間）
    boxRows: new Set(), // 拿過箱子、車身還碰著的那幾排道具箱（離開那一排才能再拿）
    lastX: slot.x, // 上一步的位置：加速板從這裡掃到現在的位置，跑很快也不會漏
    lastY: slot.y,
    seg: slot.seg,
    t: 0,
    progress: slot.progress,
    offroad: false,
    lastGood: { x: slot.x, y: slot.y, seg: slot.seg },
    finished: false,
    finishTime: 0,
    place: 0,
    lap: 1,
    bestLapStart: 0,
    botBrain: null,
  };
}

/** 一排道具箱幾個；路寬加倍後箱數跟著加倍，間距維持約 67（箱子邊長約 32、會自轉，間距要大於對角線 46 才不會互相穿插） */
export const BOX_ROW = 8;

/** 道具箱：每排 BOX_ROW 個橫排在路上，row 是第幾排（同一排一台車只拿得到一個） */
export function makeBoxes(track) {
  const boxes = [];
  for (const [row, f] of track.boxes.entries()) {
    const i = Math.floor(f * track.n) % track.n;
    const p = track.pts[i];
    for (let c = 0; c < BOX_ROW; c++) {
      const off = (c - (BOX_ROW - 1) / 2) * (track.width / (BOX_ROW - 0.2));
      boxes.push({ x: p.x + p.nx * off, y: p.y + p.ny * off, z: p.z, row, active: true, respawn: 0 });
    }
  }
  return boxes;
}

/** 能量晶片：賽道資料的 coins 每一筆是一排，從那個取樣點往前每 4 點一片、一排 4 片，排在同一條車道上 */
export function makeCoins(track) {
  return track.coins.flatMap(({ seg, lane }) => [0, 1, 2, 3].map((c) => {
    const p = track.pts[(seg + c * 4) % track.n];
    return { x: p.x + p.nx * lane, y: p.y + p.ny * lane, z: p.z, active: true, respawn: 0 };
  }));
}

/**
 * 建立一場比賽
 * @param {{track:any, players:Array<{id:number,name:string,color:string,bot?:boolean,loadout?:object}>, laps?:number, cc?:50|150|300, seed?:number, config?:object}} opts
 */
export function createRace({ track, players, laps, cc = 150, seed = Date.now() & 0xffff, config = {} }) {
  const cfg = { ...CONFIG, ...classConfig(cc, CONFIG), ...config };
  if (laps) cfg.laps = laps;
  const order = [...players];
  const karts = order.map((p, idx) => makeKart(p, gridSlot(track, idx, order.length), cfg));
  return {
    track,
    cc,
    cfg,
    rng: makeRng(seed),
    karts,
    boxes: makeBoxes(track),
    coins: makeCoins(track),
    traps: [],
    orbs: [],
    phase: 'countdown',
    countdown: cfg.countdown,
    time: 0,
    firstFinishAt: null,
    finishCount: 0,
    ended: false,
  };
}

export function getKart(race, id) {
  return race.karts.find((k) => k.id === id);
}

export function setInput(race, id, input) {
  const k = getKart(race, id);
  if (!k) return;
  k.input = {
    steer: clamp(Number(input.steer) || 0, -1, 1),
    gas: !!input.gas,
    brake: !!input.brake,
    drift: !!input.drift,
  };
}

export function setConnected(race, id, connected) {
  const k = getKart(race, id);
  if (!k) return;
  k.connected = connected;
  if (!connected) k.input = { steer: 0, gas: false, brake: false, drift: false };
}

export function addLateKart(race, p) {
  // 比賽中途加入的人先觀戰，下一場才上場；這個函式保留給機器人補位用
  const slot = gridSlot(race.track, race.karts.length, race.karts.length + 1);
  const k = makeKart(p, slot, race.cfg);
  race.karts.push(k);
  return k;
}

/** 依名次排序：先完賽的在前，其餘看跑的距離 */
export function standings(race) {
  return [...race.karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress + b.t - (a.progress + a.t);
  });
}

/** 被打中就暈眩；護盾期間完全不受影響，暈眩中再被打不會重新計時，也不再掉晶片 */
function hitKart(race, k, events, cause) {
  if (k.finished || k.shieldTime > 0 || k.spinTime > 0) return false;
  k.spinTime = race.cfg.spinTime;
  k.drifting = 0;
  k.driftTime = 0;
  k.boostTime = 0;
  k.flytrap = null; // 自己被打暈，食人花就枯掉收起來
  k.coins = Math.max(0, k.coins - race.cfg.coinLoss);
  k.speed *= 0.3;
  events.push({ type: 'hit', id: k.id, cause });
  return true;
}

/** 前一名（還在跑的） */
function rivalAhead(race, k) {
  const order = standings(race);
  for (let i = order.indexOf(k) - 1; i >= 0; i--) if (!order[i].finished) return order[i];
  return null;
}

/** 在車後放一個東西 */
function dropBehind(race, k, kind) {
  race.traps.push({ kind, x: k.x - Math.cos(k.angle) * 34, y: k.y - Math.sin(k.angle) * 34, z: k.z, owner: k.id, age: 0 });
  if (race.traps.length > race.cfg.maxTraps) race.traps.shift(); // 太多就收掉最舊的
}

/** 烏龜殼：朝車頭正前方丟 turtleCount 顆；丟的人自己是第一名時記下來，龜殼只跑 turtleSolo 秒 */
function throwTurtles(race, k) {
  const { turtleCount, maxOrbs } = race.cfg;
  const solo = standings(race).find((o) => !o.finished) === k;
  for (let i = 0; i < turtleCount; i++) {
    if (race.orbs.length >= maxOrbs) return;
    race.orbs.push({
      kind: 'turtle',
      x: k.x + Math.cos(k.angle) * 22,
      y: k.y + Math.sin(k.angle) * 22,
      z: k.z,
      seg: k.seg,
      angle: k.angle,
      owner: k.id,
      age: 0,
      progress: k.progress, // 沿賽道累計走了多遠（單位是賽道點）
      t: k.t,
      solo,
    });
  }
}

/** 加速板與火箭的加速時間相加（先後順序都一樣），最多累積 boostMax 秒 */
function addBoost(k, time) {
  k.boostTime = Math.min(k.cfg.boostMax, k.boostTime + time);
}

function dash(race, k) {
  addBoost(k, k.cfg.rocketTime);
  k.speed = Math.max(k.speed, k.cfg.maxSpeed);
}

/** 點 (x, y) 到車身輪廓（中心 k.x、k.y，朝 k.angle，車長 hullLength、寬 hullWidth 的長方形）的距離，在車身裡面是 0 */
function hullDist(cfg, k, x, y) {
  const c = Math.cos(k.angle);
  const s = Math.sin(k.angle);
  const dx = x - k.x;
  const dy = y - k.y;
  const along = Math.abs(dx * c + dy * s) - cfg.hullLength / 2;
  const across = Math.abs(dy * c - dx * s) - cfg.hullWidth / 2;
  return Math.hypot(Math.max(0, along), Math.max(0, across));
}

/** 兩個長方形 {x, y, angle, hl 半長, hw 半寬} 有沒有重疊（分離軸檢查，邊碰邊也算） */
function rectsTouch(a, b) {
  for (const axis of [a.angle, a.angle + Math.PI / 2, b.angle, b.angle + Math.PI / 2]) {
    const reach = (r) => r.hl * Math.abs(Math.cos(r.angle - axis)) + r.hw * Math.abs(Math.sin(r.angle - axis));
    const gap = Math.abs((b.x - a.x) * Math.cos(axis) + (b.y - a.y) * Math.sin(axis));
    if (gap > reach(a) + reach(b) + 1e-9) return false;
  }
  return true;
}

/** 道具佔了幾格：手上、備用、正在抽的都算 */
const slotsUsed = (k) => (k.item ? 1 : 0) + (k.next ? 1 : 0) + k.rolls.length;

const USE = {
  rocket: dash,
  turtle: (race, k) => throwTurtles(race, k),
  shield(race, k) {
    k.shieldTime = k.cfg.shieldTime;
  },
  banana: (race, k) => dropBehind(race, k, 'banana'),
  drum(race, k, events) {
    const { drumRange, waveTime, knockSpeed, knockLift } = race.cfg;
    k.waveTime = waveTime;
    for (const o of race.karts) {
      if (o === k || o.finished || apart(race, k, o)) continue;
      if (Math.hypot(o.x - k.x, o.y - k.y) < drumRange) hitKart(race, o, events, 'drum');
    }
    // 範圍內同一層的龜殼（不管誰丟的）往外彈飛，knockTime 秒後消失
    for (const o of race.orbs) {
      const d = Math.hypot(o.x - k.x, o.y - k.y);
      if (o.knock != null || d >= drumRange || apart(race, k, o)) continue;
      const out = d > 0.01 ? Math.atan2(o.y - k.y, o.x - k.x) : k.angle;
      Object.assign(o, { knock: 0, vx: Math.cos(out) * knockSpeed, vy: Math.sin(out) * knockSpeed, vz: knockLift });
    }
  },
  magnet(race, k) {
    k.magnetTime = race.cfg.magnetTime;
  },
  flytrap(race, k) {
    // 還裝著又用一次就重新計時，正在咬的照常咬完；新裝上去的先長出來才咬
    k.flytrap ??= { left: 0, rest: race.cfg.flytrapGrow, bite: null, bitAt: new Map() };
    k.flytrap.left = race.cfg.flytrapTime;
  },
};

export function useItem(race, id, events = []) {
  const k = getKart(race, id);
  if (!k || !k.item || race.phase !== 'race' || k.finished || k.spinTime > 0) return events; // 暈眩中不能用道具，兩格都留著
  const item = k.item;
  k.item = k.next; // 備用的遞補到手上
  k.next = null;
  USE[item](race, k, events);
  events.push({ type: 'use', id: k.id, item });
  return events;
}

const WALL_THICK = 12; // 車子中心最多靠近護欄到這個距離

/** 把車放回最後一次在賽道上的位置 */
function respawn(race, k, events) {
  const p = race.track.pts[k.lastGood.seg];
  // 退回去的距離要扣掉，名次和圈數才不會多算
  const { n } = race.track;
  let back = k.lastGood.seg - k.seg;
  if (back > n / 2) back -= n;
  if (back < -n / 2) back += n;
  k.progress += back;
  Object.assign(k, { x: p.x, y: p.y, z: p.z, lastX: p.x, lastY: p.y, angle: p.angle, moveAngle: p.angle, speed: 0, hop: 0, vz: 0, seg: k.lastGood.seg });
  events.push({ type: 'respawn', id: k.id });
}

/** 整圈兩側的護欄：貼著牆滑過去，稍微減速。飛在空中也越不過去，所以不能抄近路 */
function hitWall(race, k, near, events) {
  const { track } = race;
  const p = track.pts[near.seg];
  const side = (k.x - near.x) * p.nx + (k.y - near.y) * p.ny < 0 ? -1 : 1;
  const wall = barriers(track)[side < 0 ? 0 : 1];
  const edge = wall[near.seg] + (wall[(near.seg + 1) % track.n] - wall[near.seg]) * near.t - WALL_THICK;
  if (near.dist <= edge) return;
  if (near.dist > edge + 48) {
    // 已經整台在牆外：直接放回賽道
    respawn(race, k, events);
    return;
  }
  k.x = near.x + p.nx * side * edge;
  k.y = near.y + p.ny * side * edge;
  k.offroad = edge > track.width / 2;
  const along = Math.abs(angleDiff(k.moveAngle, p.angle)) < Math.PI / 2 ? p.angle : p.angle + Math.PI;
  const outward = Math.sin(angleDiff(p.angle, k.moveAngle)) * side * Math.sign(k.speed || 1);
  if (outward > 0) {
    k.speed *= 1 - Math.min(0.06, outward * 0.09);
    k.moveAngle += angleDiff(k.moveAngle, along) * 0.6;
    k.angle += angleDiff(k.angle, along) * 0.12;
  }
}

/** 加速帶與跳台 */
function roadFeatures(race, k, near, delta, events) {
  const { track, cfg } = race;
  const wrap = (d) => (d > track.n / 2 ? d - track.n : d < -track.n / 2 ? d + track.n : d);
  // 加速板：從上一步的位置一路掃到現在的位置，車身輪廓碰到板子（再寬容 padSlack）就算；
  // 剛踩上去那一下把時間加上去，踩著的時候至少維持 padBoost，同一塊板子要離開再踩才會再加
  const touching = new Set();
  if (k.hop < 5) {
    const moved = Math.hypot(k.x - k.lastX, k.y - k.lastY);
    const reach = moved / track.spacing + (PAD.length + cfg.hullLength) / 2 / track.spacing + 2;
    const samples = Math.max(1, Math.ceil(moved / 6));
    track.pads.forEach((pad, i) => {
      if (Math.abs(wrap(near.seg - pad.seg)) > reach) return;
      const q = track.pts[pad.seg];
      const plate = { x: q.x + q.nx * pad.lane, y: q.y + q.ny * pad.lane, angle: q.angle, hl: PAD.length / 2 + cfg.padSlack, hw: PAD.width / 2 + cfg.padSlack };
      for (let s = 0; s <= samples; s++) {
        const f = s / samples;
        const car = { x: k.lastX + (k.x - k.lastX) * f, y: k.lastY + (k.y - k.lastY) * f, angle: k.angle, hl: cfg.hullLength / 2, hw: cfg.hullWidth / 2 };
        if (rectsTouch(plate, car)) {
          touching.add(i);
          break;
        }
      }
    });
  }
  for (const i of touching) {
    if (!k.onPads.has(i)) {
      addBoost(k, cfg.padBoost);
      events.push({ type: 'boost', id: k.id, level: 0 });
    }
    k.boostTime = Math.max(k.boostTime, cfg.padBoost);
  }
  k.onPads = touching;
  if (k.hop === 0 && k.vz === 0 && delta > 0 && delta < 8 && k.speed > cfg.jumpSpeed && near.dist < track.width / 2) {
    for (const jump of track.jumps) {
      const past = wrap(near.seg - jump.seg);
      if (past < 0 || past >= delta) continue;
      k.hop = RAMP.height; // 從斜面頂端飛出去
      k.vz = cfg.jumpLift;
      k.trick = false;
      k.drifting = 0;
      k.driftTime = 0;
      events.push({ type: 'jump', id: k.id });
    }
  }
}

function updateProgress(race, k, events) {
  const { track, cfg } = race;
  const near = nearestOnTrack(track, k.x, k.y, k.seg, cfg.trackWindow);
  let delta = near.seg - k.seg;
  if (delta > track.n / 2) delta -= track.n;
  if (delta < -track.n / 2) delta += track.n;
  k.seg = near.seg;
  k.t = near.t;
  k.progress += delta;
  k.offroad = near.dist > track.width / 2;
  k.z = near.dist < track.width / 2 + 12 ? roadHeight(track, near.seg, near.t) : rideHeight(track, k.x, k.y);
  hitWall(race, k, near, events);
  if (!k.finished) roadFeatures(race, k, near, delta, events);

  if (near.dist < track.width / 2 - 4) k.lastGood = { x: near.x, y: near.y, seg: near.seg };

  const lap = Math.floor(Math.max(0, k.progress) / track.n) + 1;
  if (lap > k.lap && !k.finished) {
    k.lap = lap;
    if (lap > cfg.laps) {
      k.finished = true;
      k.finishTime = race.time;
      race.finishCount++;
      k.place = race.finishCount;
      k.lap = cfg.laps;
      k.drifting = 0;
      k.boostTime = k.magnetTime = 0; // 衝過終點就收掉效果，不會再往前衝
      if (race.firstFinishAt === null) race.firstFinishAt = race.time;
      events.push({ type: 'finish', id: k.id, place: k.place, time: race.time });
    } else {
      events.push({ type: 'lap', id: k.id, lap });
    }
  } else if (lap < k.lap && !k.finished) {
    k.lap = Math.max(1, lap);
  }
}

function driveKart(race, k, dt, events) {
  const { cfg } = k;
  const inp = k.finished || k.spinTime > 0 ? { steer: 0, gas: false, brake: false, drift: false } : k.input; // 暈眩時不能操控

  // 按鈕只有「按」跟「沒按」，讓方向盤漸進打過去才不會一點就甩很大
  const back = inp.steer === 0 || inp.steer * k.wheel < 0;
  const reach = (back ? cfg.steerOut : cfg.steerIn) * dt;
  k.wheel += clamp(inp.steer - k.wheel, -reach, reach);

  // 飛在空中：按甩尾鍵或煞車做特技，落地就有加速
  const air = k.hop > 0 || k.vz > 0;
  if (air) {
    k.hop += k.vz * dt;
    // 往下掉時重力打折，飛得比較飄
    k.vz -= cfg.gravity * (k.vz < 0 ? cfg.airFall : 1) * dt;
    if ((inp.drift || inp.brake) && !k.trick) {
      k.trick = true;
      events.push({ type: 'trick', id: k.id });
    }
    if (k.hop <= 0) {
      k.hop = 0;
      k.vz = 0;
      if (k.trick && k.spinTime <= 0) {
        k.boostTime = Math.max(k.boostTime, cfg.trickBoost);
        events.push({ type: 'boost', id: k.id, level: 1 });
      }
      k.trick = false;
    }
  }

  if (k.spinTime > 0) {
    k.spinTime = Math.max(0, k.spinTime - dt);
    k.spinAngle += dt * 14;
    k.speed *= Math.pow(0.15, dt);
  } else {
    k.spinAngle = 0;
    const boosting = k.boostTime > 0;
    // 極速：晶片加成、道具效果、草地、加速
    const lift = boosting ? cfg.boostFactor : 1;
    const drag = k.offroad && !boosting ? cfg.offroadFactor : 1;
    const maxS = cfg.maxSpeed * (1 + k.coins * cfg.coinSpeed) * lift * drag;
    // 甩尾：按住甩尾鍵 + 轉向 + 速度夠快；手機在轉彎中按煞車會同時送煞車和甩尾，
    // 正在甩尾或可以開始甩尾就照甩尾走、不減速，否則（太慢、草地上）才當煞車；空中的煞車是特技，也不減速
    const canDrift = Math.abs(inp.steer) > 0.3 && k.speed > cfg.driftMinSpeed && !k.offroad && k.hop === 0;
    const brake = inp.brake && !air && !(inp.drift && (k.drifting || canDrift));

    if (boosting) {
      k.speed = Math.min(maxS, k.speed + cfg.accel * 3 * dt);
    } else if (inp.gas && !brake) {
      if (k.speed < maxS) k.speed = Math.min(maxS, k.speed + cfg.accel * dt);
    } else if (brake) {
      if (k.speed > 0) k.speed = Math.max(0, k.speed - cfg.brakeDecel * dt);
      else k.speed = Math.max(-cfg.reverseMax, k.speed - cfg.accel * 0.5 * dt);
    } else {
      const s = Math.sign(k.speed);
      k.speed -= s * Math.min(Math.abs(k.speed), cfg.coastDecel * dt);
    }
    if (k.speed > maxS) k.speed = Math.max(maxS, k.speed - cfg.overDecel * dt);

    if (inp.drift && !k.drifting && canDrift) {
      k.drifting = Math.sign(inp.steer);
      k.driftTime = 0;
      events.push({ type: 'drift', id: k.id });
    }
    if (k.drifting && (!inp.drift || k.speed < cfg.driftMinSpeed * 0.7)) {
      let boost = 0;
      if (k.driftTime >= cfg.driftLevel2) boost = cfg.boostBig;
      else if (k.driftTime >= cfg.driftLevel1) boost = cfg.boostSmall;
      if (boost) {
        k.boostTime = Math.max(k.boostTime, boost);
        events.push({ type: 'boost', id: k.id, level: boost === cfg.boostBig ? 2 : 1 });
      }
      k.drifting = 0;
      k.driftTime = 0;
    }

    const speedFactor = clamp(Math.abs(k.speed) / 110, 0, 1) * Math.sign(k.speed || 1);
    let turn;
    if (k.drifting) {
      if (!k.offroad) k.driftTime += dt * cfg.driftCharge;
      const eff = k.drifting * (0.75 + 0.45 * k.wheel * k.drifting);
      turn = eff * cfg.driftTurnRate;
    } else {
      const pace = clamp(Math.abs(k.speed) / cfg.maxSpeed, 0, 1);
      turn = k.wheel * (cfg.turnRate + (cfg.turnRateFast - cfg.turnRate) * pace);
    }
    k.angle += turn * speedFactor * (k.hop > 0 ? cfg.airTurn : 1) * dt;
  }

  if (k.boostTime > 0) k.boostTime = Math.max(0, k.boostTime - dt);
  if (k.shieldTime > 0) k.shieldTime = Math.max(0, k.shieldTime - dt);
  for (const key of ['waveTime', 'magnetTime']) if (k[key] > 0) k[key] = Math.max(0, k[key] - dt);

  // 車頭方向與實際移動方向之間有「抓地力」，甩尾時會滑
  const grip = k.drifting ? cfg.gripDrift : cfg.gripNormal;
  k.moveAngle += angleDiff(k.moveAngle, k.angle) * Math.min(1, grip * dt);
  k.lastX = k.x;
  k.lastY = k.y;
  k.x += Math.cos(k.moveAngle) * k.speed * dt;
  k.y += Math.sin(k.moveAngle) * k.speed * dt;

  const r = cfg.kartRadius;
  if (k.x < r || k.x > WORLD.w - r || k.y < r || k.y > WORLD.h - r) {
    k.x = clamp(k.x, r, WORLD.w - r);
    k.y = clamp(k.y, r, WORLD.h - r);
    k.speed *= 0.5;
  }

  // 抽道具：先抽完的先放進手上，手上有了就放備用格
  for (let i = 0; i < k.rolls.length; i++) k.rolls[i] -= dt;
  while (k.rolls.length && k.rolls[0] <= 0) {
    k.rolls.shift();
    const order = standings(race);
    const item = pickItem(order.indexOf(k), order.length, race.rng);
    if (k.item) k.next = item;
    else k.item = item;
    events.push({ type: 'item', id: k.id, item });
  }
}

/** 是否在不同層（橋上和橋下），或是正飛在空中 */
function apart(race, a, b) {
  return Math.abs((a.z ?? 0) + (a.hop ?? 0) - (b.z ?? 0) - (b.hop ?? 0)) > race.cfg.layerGap;
}

/** 兩台車前後共四個圓，找出靠得最近的一對（由 a 指向 b 的位移） */
function closest(a, b, reach) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const [ax, ay, bx, by] = [Math.cos(a.angle) * reach, Math.sin(a.angle) * reach, Math.cos(b.angle) * reach, Math.sin(b.angle) * reach];
  let best = null;
  for (const s of [1, -1]) {
    for (const t of [1, -1]) {
      const x = dx + bx * t - ax * s;
      const y = dy + by * t - ay * s;
      const d2 = x * x + y * y;
      if (!best || d2 < best.d2) best = { dx: x, dy: y, d2 };
    }
  }
  return best;
}

function collideKarts(race) {
  const r2 = race.cfg.kartRadius * 2;
  const reach = race.cfg.kartReach;
  const far = (r2 + reach * 2) ** 2;
  const ks = race.karts;
  for (let i = 0; i < ks.length; i++) {
    for (let j = i + 1; j < ks.length; j++) {
      const a = ks[i];
      const b = ks[j];
      if ((b.x - a.x) ** 2 + (b.y - a.y) ** 2 >= far || apart(race, a, b)) continue;
      const { dx, dy, d2 } = closest(a, b, reach);
      if (d2 >= r2 * r2) continue;
      const d = Math.sqrt(d2) || 0.01;
      // 重的車推開輕的車，掉速也比較少
      const share = b.cfg.mass / (a.cfg.mass + b.cfg.mass);
      const push = r2 - d;
      const nx = d2 ? dx / d : 1;
      const ny = d2 ? dy / d : 0;
      a.x -= nx * push * share;
      a.y -= ny * push * share;
      b.x += nx * push * (1 - share);
      b.y += ny * push * (1 - share);
      a.speed *= 1 - 0.06 * share;
      b.speed *= 1 - 0.06 * (1 - share);
    }
  }
}

/**
 * 道具箱：車身碰到就抽，一排最多拿一個。從上一步的位置掃到這一步，第一次碰到箱子的那個位置，
 * 同時碰到好幾個就拿離車子中心最近的，其他留給別人；拿過之後車身還碰著那一排就不能再拿，離開才算下一次。
 * 兩格（含正在抽的）都滿了不會抽，箱子也留著
 */
function updateBoxes(race, dt, events) {
  const { cfg } = race;
  for (const box of race.boxes) {
    if (!box.active && (box.respawn -= dt) <= 0) box.active = true;
  }
  for (const k of race.karts) {
    if (k.finished) continue;
    const samples = Math.max(1, Math.ceil(Math.hypot(k.x - k.lastX, k.y - k.lastY) / 6));
    const free = slotsUsed(k) < cfg.itemSlots;
    let rows; // 這個位置車身碰到的排（掃完是最後一個位置的）
    let took = null;
    for (let s = 0; s <= samples; s++) {
      const f = s / samples;
      const car = { x: k.lastX + (k.x - k.lastX) * f, y: k.lastY + (k.y - k.lastY) * f, angle: k.angle };
      rows = new Set();
      let best = null;
      for (const box of race.boxes) {
        if (hullDist(cfg, car, box.x, box.y) > cfg.boxRadius || apart(race, k, box)) continue;
        rows.add(box.row);
        const d = Math.hypot(box.x - car.x, box.y - car.y);
        if (box.active && !k.boxRows.has(box.row) && (!best || d < best.d)) best = { box, d };
      }
      if (free && !took && best) took = best.box;
    }
    if (took) {
      took.active = false;
      took.respawn = cfg.boxRespawn;
      k.boxRows.add(took.row);
      k.rolls.push(cfg.itemRollTime);
      events.push({ type: 'roll', id: k.id });
    }
    for (const row of k.boxRows) if (!rows.has(row)) k.boxRows.delete(row);
  }
}

/** 能量晶片：一般碰到就收；開著磁力繩時，範圍內（同一層）的晶片會飛向車子再被吸收 */
function updateCoins(race, dt, events) {
  const { cfg } = race;
  for (const coin of race.coins) {
    if (coin.fly) {
      const k = getKart(race, coin.fly.id);
      if (!k || k.finished) {
        coin.fly = null; // 車子已經不在了，晶片掉回原位等重生
        coin.respawn = 1;
        continue;
      }
      const f = coin.fly;
      const dx = k.x - f.x;
      const dy = k.y - f.y;
      const d = Math.hypot(dx, dy);
      const step = (cfg.magnetSpeed + Math.abs(k.speed)) * dt;
      f.z += ((k.z ?? 0) - f.z) * Math.min(1, dt * 8);
      if (d <= step + cfg.kartRadius) {
        coin.fly = null;
        coin.respawn = cfg.coinRespawn; // 照原本規則在原位重生
        k.coins = Math.min(cfg.coinMax, k.coins + 1);
        events.push({ type: 'coin', id: k.id, coins: k.coins });
      } else {
        f.x += (dx / d) * step;
        f.y += (dy / d) * step;
      }
      continue;
    }
    if (!coin.active) {
      coin.respawn -= dt;
      if (coin.respawn <= 0) coin.active = true;
      continue;
    }
    for (const k of race.karts) {
      if (k.finished || apart(race, k, coin)) continue;
      if (hullDist(cfg, k, coin.x, coin.y) <= cfg.coinRadius) {
        coin.active = false;
        coin.respawn = cfg.coinRespawn;
        k.coins = Math.min(cfg.coinMax, k.coins + 1);
        events.push({ type: 'coin', id: k.id, coins: k.coins });
        break;
      }
      if (k.magnetTime > 0 && k.coins < cfg.coinMax && (k.x - coin.x) ** 2 + (k.y - coin.y) ** 2 <= cfg.magnetRange ** 2) {
        coin.active = false;
        coin.respawn = cfg.coinRespawn;
        coin.fly = { id: k.id, x: coin.x, y: coin.y, z: coin.z ?? 0 };
        break;
      }
    }
  }
}

/** 香蕉皮：踩到的人暈眩，香蕉皮消失；護盾直接穿過去，香蕉皮留在原地 */
function updateTraps(race, dt, events) {
  const { cfg } = race;
  const rr = cfg.kartRadius + cfg.trapRadius;
  race.traps = race.traps.filter((tr) => {
    tr.age += dt;
    if (tr.age > cfg.trapLife) return false;
    for (const k of race.karts) {
      if (k.finished || k.shieldTime > 0 || tr.age < cfg.trapLand) continue; // 還在空中飛的踩不到
      if ((k.x - tr.x) ** 2 + (k.y - tr.y) ** 2 < rr * rr && k.hop < 8 && !apart(race, k, tr)) {
        hitKart(race, k, events, tr.kind);
        return false;
      }
    }
    return true;
  });
}

/**
 * 烏龜殼往前飛一步：直線前進，碰到路邊就用賽道切線反射；
 * 和切線的夾角限制在 turtleTilt 內，所以不會倒退或卡住
 */
function flyTurtle(race, o, dt) {
  const { cfg, track } = race;
  const near = nearestOnTrack(track, o.x, o.y, o.seg ?? 0, 14);
  let delta = near.seg - o.seg;
  if (delta > track.n / 2) delta -= track.n;
  if (delta < -track.n / 2) delta += track.n;
  o.seg = near.seg;
  o.t = near.t;
  o.progress += delta;
  const p = track.pts[near.seg];
  const half = track.width / 2;
  const side = Math.sign((o.x - near.x) * p.nx + (o.y - near.y) * p.ny) || 1;
  const outward = Math.sin(angleDiff(p.angle, o.angle)) * side;
  if (near.dist > half && outward > 0) o.angle = 2 * p.angle - o.angle; // 反射
  const d = angleDiff(p.angle, o.angle);
  o.angle = p.angle + clamp(d, -cfg.turtleTilt, cfg.turtleTilt);
  const speed = cfg.maxSpeed * cfg.turtleSpeed;
  o.x += Math.cos(o.angle) * speed * dt;
  o.y += Math.sin(o.angle) * speed * dt;
  // 保險：絕不飛出路邊，拉回邊線上
  const again = nearestOnTrack(track, o.x, o.y, o.seg, 14);
  const edge = half + 10;
  if (again.dist > edge) {
    const q = track.pts[again.seg];
    const sd = Math.sign((o.x - again.x) * q.nx + (o.y - again.y) * q.ny) || 1;
    o.x = again.x + q.nx * sd * edge;
    o.y = again.y + q.ny * sd * edge;
  }
  o.z = roadHeight(track, again.seg, again.t);
}

/**
 * 龜殼沒打中人時什麼時候消失：丟的人當時自己是第一名，跑 turtleSolo 秒；
 * 其他情況以「目前」名次為準，追的是現在跑最前面的別人（途中換人領先就改追新的第一名，丟的人自己後來超前也一樣），
 * 龜殼的賽道進度到了他的平行位置、再多一個碰得到他的距離還沒打中，就消失
 */
function turtleDone(race, o) {
  const { cfg, track } = race;
  if (o.solo) return o.age >= cfg.turtleSolo;
  const lead = standings(race).find((k) => !k.finished && k.id !== o.owner);
  if (!lead) return true;
  return o.progress + o.t > lead.progress + lead.t + (cfg.kartRadius + cfg.turtleRadius) / track.spacing;
}

function updateOrbs(race, dt, events) {
  const { cfg } = race;
  race.orbs = race.orbs.filter((o) => {
    o.age += dt;
    if (o.knock != null) {
      // 被震波鼓彈飛：往外飛、往上拋，飛行中不會打到人，knockTime 秒後消失
      o.knock += dt;
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      o.z += o.vz * dt;
      o.vz -= cfg.gravity * dt;
      return o.knock < cfg.knockTime;
    }
    flyTurtle(race, o, dt);
    const rr = cfg.kartRadius + cfg.turtleRadius;
    for (const k of race.karts) {
      if (k.finished || k.id === o.owner || k.shieldTime > 0) continue; // 護盾沒有碰撞體，龜殼直接穿過
      if ((k.x - o.x) ** 2 + (k.y - o.y) ** 2 > rr * rr || apart(race, k, o)) continue;
      hitKart(race, k, events, 'turtle');
      return false; // 每顆打中一個人就消失
    }
    return !turtleDone(race, o);
  });
}

/** 食人花要咬誰：範圍內、同一層、沒完賽、沒暈眩、最近 flytrapRepeat 秒沒被咬過的車，挑最近的 */
function flytrapTarget(race, k) {
  const { cfg } = race;
  let best = null;
  let bestDist = cfg.flytrapRange;
  for (const o of race.karts) {
    if (o === k || o.finished || o.spinTime > 0 || apart(race, k, o)) continue;
    if (race.time - (k.flytrap.bitAt.get(o.id) ?? -Infinity) < cfg.flytrapRepeat) continue;
    const d = Math.hypot(o.x - k.x, o.y - k.y);
    if (d < bestDist) {
      best = o;
      bestDist = d;
    }
  }
  return best;
}

/**
 * 食人花：脖子伸 flytrapReach 秒到對方車上才判定（對方跑出範圍加 flytrapSlack 就咬空；有護盾就被彈回來），
 * 再花 flytrapBack 秒縮回來，隔 flytrapRest 秒才找下一個；時間到或完賽就收起來（被打暈在 hitKart 收）
 */
function updateFlytraps(race, dt, events) {
  const { cfg } = race;
  for (const k of race.karts) {
    const f = k.flytrap;
    if (!f) continue;
    f.left -= dt;
    if (f.left <= 0 || k.finished) {
      k.flytrap = null;
      continue;
    }
    const b = f.bite;
    if (b) {
      b.t += dt;
      if (!b.result && b.t >= cfg.flytrapReach) {
        const o = getKart(race, b.target);
        if (!o || o.finished || apart(race, k, o) || Math.hypot(o.x - k.x, o.y - k.y) > cfg.flytrapRange + cfg.flytrapSlack) b.result = 'miss';
        else if (o.shieldTime > 0) b.result = 'block';
        else b.result = hitKart(race, o, events, 'flytrap') ? 'bite' : 'miss';
        if (b.result !== 'miss') f.bitAt.set(o.id, race.time);
        events.push({ type: 'bite', id: k.id, target: b.target, result: b.result });
      }
      if (b.t >= cfg.flytrapReach + cfg.flytrapBack) {
        f.bite = null;
        f.rest = cfg.flytrapRest;
      }
    } else if (f.rest > 0) f.rest -= dt;
    else {
      const o = flytrapTarget(race, k);
      if (o) f.bite = { target: o.id, t: 0, result: null };
    }
  }
}

/** 電腦玩家覺得現在該不該用手上的道具 */
function botWants(race, k) {
  const { cfg } = race;
  const near = (o, r) => !o.finished && o !== k && !apart(race, k, o) && Math.hypot(o.x - k.x, o.y - k.y) < r;
  switch (k.item) {
    case 'turtle':
      return !!rivalAhead(race, k); // 前面有人才丟
    case 'drum':
      return race.karts.some((o) => near(o, cfg.drumRange * 0.85));
    case 'flytrap':
      return race.karts.some((o) => near(o, cfg.flytrapRange * 1.5)); // 附近有對手才放
    case 'magnet':
      return k.coins < cfg.coinMax - 1 && race.coins.filter((c) => c.active && !apart(race, k, c) && Math.hypot(c.x - k.x, c.y - k.y) < cfg.magnetRange * 0.9).length >= 2;
    case 'banana': {
      // 後面有車緊跟著才丟
      const back = (o) => near(o, 320) && Math.cos(Math.atan2(o.y - k.y, o.x - k.x) - k.angle) < -0.3;
      return race.karts.some(back);
    }
    case 'shield':
      return race.orbs.some((o) => o.owner !== k.id && Math.hypot(o.x - k.x, o.y - k.y) < 260 && !apart(race, k, o))
        || race.traps.some((t) => Math.hypot(t.x - k.x, t.y - k.y) < 120 && !apart(race, k, t));
    default:
      return true; // 渦輪火箭隨時可以衝
  }
}

/** 電腦玩家手上的道具條件一直不成立時，抱幾秒就放掉（備用格空著／也滿了） */
const BOT_HOLD = 12;
const BOT_HOLD_FULL = 5;

/** 電腦玩家：看前方賽道點轉向，偶爾甩尾、看情況用道具 */
export function botThink(race, k) {
  const { track } = race;
  if (!k.botBrain) {
    k.botBrain = { lane: (race.rng() - 0.5) * track.width * 0.62, itemDelay: 1 + race.rng() * 2, hold: 0, skill: 0.85 + race.rng() * 0.15 };
  }
  const brain = k.botBrain;
  const ahead = Math.round(5 + Math.abs(k.speed) / 45);
  const p = track.pts[(k.seg + ahead) % track.n];
  const tx = p.x + p.nx * brain.lane;
  const ty = p.y + p.ny * brain.lane;
  let want = Math.atan2(ty - k.y, tx - k.x);
  // 前方正前面有香蕉皮就往旁邊閃
  for (const tr of race.traps) {
    if (apart(race, k, tr)) continue;
    const dx = tr.x - k.x;
    const dy = tr.y - k.y;
    const along = dx * Math.cos(want) + dy * Math.sin(want);
    const across = -dx * Math.sin(want) + dy * Math.cos(want);
    if (along > 0 && along < 150 && Math.abs(across) < 28) {
      want += (across > 0 ? -1 : 1) * Math.min(0.5, 60 / Math.max(along, 30));
      break;
    }
  }
  const diff = angleDiff(k.angle, want);
  const steer = clamp(diff * 2.4, -1, 1);
  const sharp = Math.abs(diff) > 0.45;
  const airborne = k.hop > 0 && brain.skill > 0.92;
  const brake = Math.abs(diff) > 1.3 && k.speed > 150;
  const input = {
    steer,
    gas: Math.abs(diff) < 1.3 || k.speed < 80,
    brake,
    // 要煞車時不送甩尾：煞車和甩尾同時按會被當成甩尾、不減速
    drift: airborne || (sharp && !brake && k.speed > 170 && brain.skill > 0.9),
  };
  if (k.speed < 20 && race.phase === 'race' && Math.abs(diff) > 2) {
    // 卡住了就倒車一下
    input.gas = false;
    input.brake = true;
    input.steer = -steer;
  }
  k.input = input;
  if (k.item && k.spinTime <= 0) {
    brain.hold += 1 / 60;
    brain.itemDelay -= 1 / 60;
    if (brain.itemDelay <= 0) {
      brain.itemDelay = 0.5 + race.rng() * 1.5;
      // 條件沒到就先留著，抱太久才放掉；備用格也滿了就早點放，才撿得到下一個
      if (brain.hold > (k.next ? BOT_HOLD_FULL : BOT_HOLD) || botWants(race, k)) {
        brain.hold = 0;
        return true;
      }
    }
  } else brain.hold = 0;
  return false;
}

/**
 * 推進一個固定時間步（建議 1/60 秒）
 * @returns {Array<object>} 這一步發生的事件
 */
export function step(race, dt = 1 / 60) {
  const events = [];
  if (race.ended) return events;

  if (race.phase === 'countdown') {
    if (!race.countStarted) {
      race.countStarted = true;
      events.push({ type: 'count', value: Math.ceil(race.countdown) });
    }
    const before = Math.ceil(race.countdown);
    race.countdown -= dt;
    const after = Math.ceil(race.countdown);
    if (after !== before && after > 0) events.push({ type: 'count', value: after });
    if (race.countdown <= 0) {
      race.phase = 'race';
      events.push({ type: 'go' });
    }
    return events;
  }

  race.time += dt;
  for (const k of race.karts) {
    if (k.bot && !k.finished && botThink(race, k)) useItem(race, k.id, events);
  }
  for (const k of race.karts) {
    driveKart(race, k, dt, events);
  }
  collideKarts(race);
  for (const k of race.karts) updateProgress(race, k, events);
  updateBoxes(race, dt, events);
  updateCoins(race, dt, events);
  updateTraps(race, dt, events);
  updateOrbs(race, dt, events);
  updateFlytraps(race, dt, events);

  const active = race.karts.filter((k) => k.connected || k.bot);
  const allDone = active.length > 0 && active.every((k) => k.finished);
  const graceOver = race.firstFinishAt !== null && race.time - race.firstFinishAt >= race.cfg.finishGrace;
  if (allDone || graceOver || race.time >= race.cfg.maxRaceTime || race.karts.length === 0) {
    finishRace(race);
    events.push({ type: 'end' });
  }
  return events;
}

export function finishRace(race) {
  race.ended = true;
  race.phase = 'finished';
  const order = standings(race);
  order.forEach((k, i) => {
    k.place = i + 1;
  });
  return order;
}

/** 給結果畫面用的摘要 */
export function results(race) {
  return standings(race).map((k, i) => ({
    id: k.id,
    name: k.name,
    color: k.color,
    bot: k.bot,
    place: i + 1,
    finished: k.finished,
    time: k.finished ? k.finishTime : null,
  }));
}

/**
 * 用引擎實際模擬一次飛跳台（測試與排賽道的道具、加速板用）：一台電腦車從 track.jumps[index] 前面以全速衝上去，
 * boost 為 true 時整段都在加速，false 時不讓路上的加速板干擾；coins 是身上幾片能量晶片。
 * 回傳從斜面頂端到落地沿賽道走了多遠（世界單位）與落地時的速度；太慢飛不起來就回傳 null
 */
export function jumpFlight(track, index, { cc = 150, loadout, boost = false, coins = 0 } = {}) {
  const race = createRace({ track, players: [{ id: 1, name: '', color: '#fff', bot: true, loadout }], cc, seed: 1 });
  race.phase = 'race';
  race.boxes = [];
  race.coins = [];
  const k = race.karts[0];
  const { cfg } = k;
  const run = 6; // 從跳台前幾個取樣點開始
  const seg = (track.jumps[index].seg - run + track.n) % track.n;
  const p = track.pts[seg];
  const speed = cfg.maxSpeed * (1 + coins * cfg.coinSpeed) * (boost ? cfg.boostFactor : 1);
  Object.assign(k, { x: p.x, y: p.y, z: p.z, lastX: p.x, lastY: p.y, seg, angle: p.angle, moveAngle: p.angle, speed, coins, progress: seg, lastGood: { x: p.x, y: p.y, seg } });
  let flying = false;
  for (let i = 0; i < 60 * 10; i++) {
    k.boostTime = boost ? cfg.boostMax : 0;
    step(race);
    if (k.hop > 0) flying = true;
    else if (flying) return { distance: (k.progress + k.t - seg - run) * track.spacing, speed: k.speed };
    else if (i > 30) return null;
  }
  return null;
}
