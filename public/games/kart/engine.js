// 《旋風卡丁》遊戲邏輯：純函式風格，瀏覽器跟 Node 測試共用
import { RAMP, WORLD, nearestOnTrack } from './tracks.js';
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
  turnRate: 1.95, // 低速時每秒最多轉幾弧度
  turnRateFast: 1.45, // 全速時更穩，不會一按就轉太多
  steerIn: 4, // 方向盤打到底約 0.25 秒，輕點一下只會微調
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
  spinTime: 2, // 暈眩時間
  boxRadius: 13,
  boxRespawn: 3,
  itemRollTime: 0.9,
  rocketTime: 1.7,
  shieldTime: 3, // 護盾固定 3 秒，不受角色或配備影響
  trapRadius: 13,
  trapLife: 30,
  finishGrace: 60,
  maxRaceTime: 900,
  trackWindow: 12,
  layerGap: 32, // 高度差超過這個值就算在不同層，碰不到彼此
  padSize: 34, // 加速帶的半徑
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
  turtleCount: 3, // 烏龜殼一次丟幾顆
  waveTime: 0.5, // 震波畫面持續多久
  magnetTime: 5,
  magnetRange: 260,
  magnetSpeed: 520, // 被吸的晶片比車子多快（再加上車速，才追得上）
  turtleSpeed: 1.75, // 烏龜殼是極速的幾倍
  turtleSpread: (12 * Math.PI) / 180, // 左右兩顆偏幾度
  turtleTilt: (60 * Math.PI) / 180, // 龜殼和賽道切線最多差幾度，才不會倒退
  turtlePast: 150, // 追過第一名多遠才消失
  maxTraps: 40,
  maxOrbs: 300, // 同時在場的龜殼上限，只是保險，正常不會碰到
  coinMax: 8,
  coinSpeed: 0.0075, // 每片晶片增加多少極速
  coinLoss: 3, // 被打中掉幾片
  coinRadius: 11,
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
    coins: 0,
    item: null, // 一次只拿一個道具
    rolling: 0,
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

export function makeBoxes(track) {
  const boxes = [];
  for (const f of track.boxes) {
    const i = Math.floor(f * track.n) % track.n;
    const p = track.pts[i];
    const count = 5;
    for (let c = 0; c < count; c++) {
      const off = (c - (count - 1) / 2) * (track.width / (count + 0.5));
      boxes.push({ x: p.x + p.nx * off, y: p.y + p.ny * off, z: p.z, active: true, respawn: 0 });
    }
  }
  return boxes;
}

/** 能量晶片：在兩排道具箱中間，三排三排地放在同一條車道上 */
export function makeCoins(track) {
  const coins = [];
  const rows = [...track.boxes].sort((a, b) => a - b);
  rows.forEach((f, i) => {
    const next = rows[(i + 1) % rows.length] + (i === rows.length - 1 ? 1 : 0);
    [0.35, 0.65].forEach((mid, j) => {
      const start = Math.floor((f + (next - f) * mid) * track.n);
      const lane = [-0.28, 0, 0.28][(i + j * 2) % 3] * track.width;
      for (let c = 0; c < 4; c++) {
        const p = track.pts[(start + c * 4) % track.n];
        coins.push({ x: p.x + p.nx * lane, y: p.y + p.ny * lane, z: p.z, active: true, respawn: 0 });
      }
    });
  });
  return coins;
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

/** 烏龜殼：朝前扇形丟三顆（中間一顆，左右各偏 turtleSpread） */
function throwTurtles(race, k) {
  const { turtleSpread, turtleCount, maxOrbs } = race.cfg;
  for (let i = 0; i < turtleCount; i++) {
    const off = (i - (turtleCount - 1) / 2) * turtleSpread; // 左右對稱扇形
    if (race.orbs.length >= maxOrbs) return;
    race.orbs.push({
      kind: 'turtle',
      x: k.x + Math.cos(k.angle) * 22,
      y: k.y + Math.sin(k.angle) * 22,
      z: k.z,
      seg: k.seg,
      angle: k.angle + off,
      owner: k.id,
      age: 0,
      progress: k.progress, // 沿賽道累計走了多遠（單位是賽道點）
      t: k.t,
      start: k.progress + k.t,
    });
  }
}

function dash(race, k) {
  k.boostTime = Math.max(k.boostTime, k.cfg.rocketTime);
  k.speed = Math.max(k.speed, k.cfg.maxSpeed);
}

const USE = {
  rocket: dash,
  turtle: (race, k) => throwTurtles(race, k),
  shield(race, k) {
    k.shieldTime = k.cfg.shieldTime;
  },
  banana: (race, k) => dropBehind(race, k, 'banana'),
  drum(race, k, events) {
    const { drumRange, waveTime } = race.cfg;
    k.waveTime = waveTime;
    for (const o of race.karts) {
      if (o === k || o.finished || apart(race, k, o)) continue;
      if (Math.hypot(o.x - k.x, o.y - k.y) < drumRange) hitKart(race, o, events, 'drum');
    }
  },
  magnet(race, k) {
    k.magnetTime = race.cfg.magnetTime;
  },
};

export function useItem(race, id, events = []) {
  const k = getKart(race, id);
  if (!k || !k.item || race.phase !== 'race' || k.finished || k.spinTime > 0) return events; // 暈眩中不能用道具，道具留在手上
  const item = k.item;
  k.item = null;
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
  Object.assign(k, { x: p.x, y: p.y, z: p.z, angle: p.angle, moveAngle: p.angle, speed: 0, hop: 0, vz: 0, seg: k.lastGood.seg });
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
  const p = track.pts[near.seg];
  const lateral = (k.x - near.x) * p.nx + (k.y - near.y) * p.ny;
  if (k.hop < 5) {
    for (const pad of track.pads) {
      const along = (wrap(near.seg - pad.seg) + near.t) * track.spacing;
      if (Math.abs(along) > cfg.padSize || Math.abs(lateral - pad.lane) > cfg.padSize) continue;
      if (k.boostTime < 0.3) events.push({ type: 'boost', id: k.id, level: 0 });
      k.boostTime = Math.max(k.boostTime, cfg.padBoost);
    }
  }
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

  // 飛在空中：按甩尾鍵做特技，落地就有加速
  if (k.hop > 0 || k.vz > 0) {
    k.hop += k.vz * dt;
    // 往下掉時重力打折，飛得比較飄
    k.vz -= cfg.gravity * (k.vz < 0 ? cfg.airFall : 1) * dt;
    if (inp.drift && !k.trick) {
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

    if (boosting) {
      k.speed = Math.min(maxS, k.speed + cfg.accel * 3 * dt);
    } else if (inp.gas && !inp.brake) {
      if (k.speed < maxS) k.speed = Math.min(maxS, k.speed + cfg.accel * dt);
    } else if (inp.brake) {
      if (k.speed > 0) k.speed = Math.max(0, k.speed - cfg.brakeDecel * dt);
      else k.speed = Math.max(-cfg.reverseMax, k.speed - cfg.accel * 0.5 * dt);
    } else {
      const s = Math.sign(k.speed);
      k.speed -= s * Math.min(Math.abs(k.speed), cfg.coastDecel * dt);
    }
    if (k.speed > maxS) k.speed = Math.max(maxS, k.speed - cfg.overDecel * dt);

    // 甩尾：按住甩尾鍵 + 轉向 + 速度夠快
    if (inp.drift && !k.drifting && Math.abs(inp.steer) > 0.3 && k.speed > cfg.driftMinSpeed && !k.offroad && k.hop === 0) {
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
  k.x += Math.cos(k.moveAngle) * k.speed * dt;
  k.y += Math.sin(k.moveAngle) * k.speed * dt;

  const r = cfg.kartRadius;
  if (k.x < r || k.x > WORLD.w - r || k.y < r || k.y > WORLD.h - r) {
    k.x = clamp(k.x, r, WORLD.w - r);
    k.y = clamp(k.y, r, WORLD.h - r);
    k.speed *= 0.5;
  }

  if (k.rolling > 0) {
    k.rolling -= dt;
    if (k.rolling <= 0) {
      k.rolling = 0;
      const order = standings(race);
      k.item = pickItem(order.indexOf(k), order.length, race.rng);
      events.push({ type: 'item', id: k.id, item: k.item });
    }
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

function updateBoxes(race, dt, events) {
  const { cfg } = race;
  for (const box of race.boxes) {
    if (!box.active) {
      box.respawn -= dt;
      if (box.respawn <= 0) box.active = true;
      continue;
    }
    for (const k of race.karts) {
      // 手上有道具或正在抽的時候，經過道具箱不會再抽，箱子也留給別人
      if (k.finished || k.item || k.rolling) continue;
      const rr = cfg.kartRadius + cfg.boxRadius;
      if ((k.x - box.x) ** 2 + (k.y - box.y) ** 2 < rr * rr && !apart(race, k, box)) {
        box.active = false;
        box.respawn = cfg.boxRespawn;
        k.rolling = cfg.itemRollTime;
        events.push({ type: 'roll', id: k.id });
        break;
      }
    }
  }
}

/** 能量晶片：一般碰到就收；開著磁力繩時，範圍內（同一層）的晶片會飛向車子再被吸收 */
function updateCoins(race, dt, events) {
  const { cfg } = race;
  const rr = (cfg.kartRadius + cfg.coinRadius) ** 2;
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
      const d2 = (k.x - coin.x) ** 2 + (k.y - coin.y) ** 2;
      if (d2 <= rr) {
        coin.active = false;
        coin.respawn = cfg.coinRespawn;
        k.coins = Math.min(cfg.coinMax, k.coins + 1);
        events.push({ type: 'coin', id: k.id, coins: k.coins });
        break;
      }
      if (k.magnetTime > 0 && k.coins < cfg.coinMax && d2 <= cfg.magnetRange ** 2) {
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
      if (k.finished || k.shieldTime > 0) continue;
      if (k.id === tr.owner && tr.age < 0.6) continue;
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
 * 和切線的夾角限制在 turtleTilt 內，所以不會倒退或卡住。
 * 回傳 false 代表該消失：追過第一名 turtlePast 單位後，丟的人自己是第一名則繞完一整圈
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

  const pos = o.progress + o.t;
  const lead = standings(race).find((k) => !k.finished);
  if (!lead) return false;
  if (lead.id === o.owner) return pos - o.start < track.n; // 丟的人是第一名：繞一整圈
  return pos < lead.progress + lead.t + cfg.turtlePast / track.spacing;
}

function updateOrbs(race, dt, events) {
  const { cfg } = race;
  race.orbs = race.orbs.filter((o) => {
    o.age += dt;
    if (!flyTurtle(race, o, dt)) return false;
    const rr = cfg.kartRadius + 9;
    for (const k of race.karts) {
      if (k.finished || k.id === o.owner || k.shieldTime > 0) continue; // 護盾沒有碰撞體，龜殼直接穿過
      if ((k.x - o.x) ** 2 + (k.y - o.y) ** 2 > rr * rr || apart(race, k, o)) continue;
      hitKart(race, k, events, 'turtle');
      return false; // 每顆打中一個人就消失
    }
    return true;
  });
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

/** 電腦玩家：看前方賽道點轉向，偶爾甩尾、看情況用道具 */
export function botThink(race, k) {
  const { track } = race;
  if (!k.botBrain) {
    k.botBrain = { lane: (race.rng() - 0.5) * track.width * 0.5, itemDelay: 1 + race.rng() * 2, hold: 0, skill: 0.85 + race.rng() * 0.15 };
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
  const input = {
    steer,
    gas: Math.abs(diff) < 1.3 || k.speed < 80,
    brake: Math.abs(diff) > 1.3 && k.speed > 150,
    drift: airborne || (sharp && k.speed > 170 && brain.skill > 0.9),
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
      // 條件沒到就先留著，抱太久（12 秒）才放掉
      if (brain.hold > 12 || botWants(race, k)) {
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
