// 《旋風卡丁》遊戲邏輯：純函式風格，瀏覽器跟 Node 測試共用
import { RAMP, WORLD, nearestOnTrack } from './tracks.js';
import { barriers, rideHeight, roadHeight } from './terrain.js';
import { ITEMS, pickItem } from './items.js';
import { classConfig, tuneOf } from './loadout.js';

export { ITEMS, pickItem } from './items.js';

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
  spinTime: 1.1,
  boxRadius: 13,
  boxRespawn: 3,
  itemRollTime: 0.9,
  rocketTime: 1.7,
  shieldTime: 8,
  orbSpeed: 520,
  orbTurn: 4.5,
  orbLife: 5,
  trapRadius: 13,
  trapLife: 30,
  finishGrace: 30,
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
  slipTime: 1.8,
  slipGrip: 0.22, // 打滑時抓地力剩多少
  drumRange: 210,
  drumTargets: 3,
  springLift: 1.34, // 彈簧鞋是跳台的幾倍力道
  waveTime: 0.5, // 震波畫面持續多久
  magnetTime: 2.2,
  magnetRange: 700,
  marbleSpeed: 1.75, // 以下三種是極速的幾倍
  marbleLife: 4,
  discSpeed: 1.9,
  discOut: 0.75, // 飛出去多久後開始往回飛
  discLife: 3,
  cometSpeed: 2.6,
  cometLife: 16,
  cometBlast: 48,
  cloakTime: 6.5,
  cloakSpeed: 1.16,
  pilotTime: 3.6,
  pilotSpeed: 1.42,
  pilotTurn: 5.5, // 自動前進時轉得比人快，急彎才不會衝出去
  stormTime: 3.5,
  stormSlow: 0.72,
  globalCooldown: 25, // 雷雨雲、彗星用過之後，隔多久才會再抽到
  maxTraps: 40,
  maxOrbs: 24,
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
    slipTime: 0,
    waveTime: 0,
    cloakTime: 0, // 無敵
    pilotTime: 0, // 自動前進
    stormTime: 0, // 被雨淋
    coins: 0,
    pull: null, // 磁力繩：{ id, time }
    item: null,
    count: 0, // 目前的道具還能用幾次
    spare: null, // 備用的第二個道具
    rollQueue: 0, // 雙道具箱：抽完一個再抽一個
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
    // 最靠邊的那一格是連在一起的雙道具箱，左右輪流
    const twin = track.boxes.indexOf(f) % 2 ? 0 : count - 1;
    for (let c = 0; c < count; c++) {
      const off = (c - (count - 1) / 2) * (track.width / (count + 0.5));
      boxes.push({ x: p.x + p.nx * off, y: p.y + p.ny * off, z: p.z, twin: c === twin, active: true, respawn: 0 });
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
    cooldown: {}, // 影響全場的道具何時才能再出現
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

function hitKart(race, k, events, cause) {
  if (k.finished || k.cloakTime > 0 || k.pilotTime > 0) return false;
  if (k.shieldTime > 0) {
    k.shieldTime = 0;
    events.push({ type: 'block', id: k.id, cause });
    return false;
  }
  if (k.spinTime > 0) return false;
  k.spinTime = race.cfg.spinTime;
  k.drifting = 0;
  k.driftTime = 0;
  k.boostTime = 0;
  k.pull = null;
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

/** 從車頭射出去的東西 */
function launch(race, k, kind, extra = {}) {
  race.orbs.push({
    kind,
    x: k.x + Math.cos(k.angle) * 22,
    y: k.y + Math.sin(k.angle) * 22,
    z: k.z,
    seg: k.seg,
    angle: k.angle,
    owner: k.id,
    target: null,
    age: 0,
    ...extra,
  });
  if (race.orbs.length > race.cfg.maxOrbs) race.orbs.shift();
}

function dash(race, k) {
  k.boostTime = Math.max(k.boostTime, k.cfg.rocketTime);
  k.speed = Math.max(k.speed, k.cfg.maxSpeed);
}

const USE = {
  rocket: dash,
  triple: dash,
  marbles: (race, k) => launch(race, k, 'marble'),
  disc: (race, k) => launch(race, k, 'disc', { hits: [] }),
  comet(race, k) {
    const leader = standings(race).find((o) => !o.finished);
    // 自己就是第一名的話沒有人可以追，換成小加速
    if (!leader || leader === k) k.boostTime = Math.max(k.boostTime, k.cfg.boostBig);
    else launch(race, k, 'comet', { target: leader.id });
  },
  cloak(race, k) {
    k.cloakTime = race.cfg.cloakTime;
    k.spinTime = 0;
    k.slipTime = 0;
    k.stormTime = 0;
  },
  pilot(race, k) {
    k.pilotTime = race.cfg.pilotTime;
    k.spinTime = 0;
    k.slipTime = 0;
    k.stormTime = 0;
    k.drifting = 0;
    k.driftTime = 0;
  },
  storm(race, k, events) {
    for (const o of standings(race)) {
      if (o === k) break; // 只影響排在前面的人
      if (o.finished || o.cloakTime > 0 || o.pilotTime > 0) continue;
      if (o.shieldTime > 0) {
        o.shieldTime = 0;
        events.push({ type: 'block', id: o.id, cause: 'storm' });
        continue;
      }
      o.stormTime = race.cfg.stormTime;
      events.push({ type: 'storm', id: o.id });
    }
  },
  shield(race, k) {
    k.shieldTime = k.cfg.shieldTime;
  },
  gum: (race, k) => dropBehind(race, k, 'gum'),
  frost: (race, k) => dropBehind(race, k, 'frost'),
  orb: (race, k) => launch(race, k, 'orb', { target: rivalAhead(race, k)?.id ?? null }),
  drum(race, k, events) {
    const { drumRange, drumTargets, waveTime } = race.cfg;
    k.waveTime = waveTime;
    race.karts
      .filter((o) => o !== k && !o.finished && !apart(race, k, o))
      .map((o) => [Math.hypot(o.x - k.x, o.y - k.y), o])
      .filter(([d]) => d < drumRange)
      .sort((a, b) => a[0] - b[0])
      .slice(0, drumTargets)
      .forEach(([, o]) => hitKart(race, o, events, 'drum'));
  },
  spring(race, k) {
    k.hop = 0.1;
    k.vz = race.cfg.jumpLift * race.cfg.springLift;
    k.trick = false;
    k.drifting = 0;
    k.driftTime = 0;
  },
  magnet(race, k) {
    const rival = rivalAhead(race, k);
    const near = rival && Math.hypot(rival.x - k.x, rival.y - k.y) < race.cfg.magnetRange;
    // 前面沒人可以拉的話，就當成小加速
    if (near) k.pull = { id: rival.id, time: race.cfg.magnetTime };
    else k.boostTime = Math.max(k.boostTime, race.cfg.boostBig);
  },
};

export function useItem(race, id, events = []) {
  const k = getKart(race, id);
  if (!k || !k.item || race.phase !== 'race' || k.finished) return events;
  const item = k.item;
  if (item === 'spring' && k.hop > 0) return events; // 已經在空中，留著等落地再用
  if (k.count > 1) k.count--;
  else {
    // 用完了，備用的遞補上來
    k.item = k.spare;
    k.count = k.item ? (ITEMS[k.item].count ?? 1) : 0;
    k.spare = null;
  }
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
  Object.assign(k, { x: p.x, y: p.y, z: p.z, angle: p.angle, moveAngle: p.angle, speed: 0, hop: 0, vz: 0, seg: k.lastGood.seg, pull: null });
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
      k.pull = null;
      k.boostTime = k.cloakTime = k.pilotTime = 0; // 衝過終點就收掉效果，不會再往前衝或撞人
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
  const inp = k.finished ? { steer: 0, gas: false, brake: false, drift: false } : k.pilotTime > 0 ? autoSteer(race, k) : k.input;
  const tough = k.cloakTime > 0 || k.pilotTime > 0;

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
    const lift = k.pilotTime > 0 ? cfg.pilotSpeed : (boosting ? cfg.boostFactor : 1) * (k.cloakTime > 0 ? cfg.cloakSpeed : 1);
    const drag = (k.offroad && !boosting && !tough ? cfg.offroadFactor : 1) * (k.stormTime > 0 ? cfg.stormSlow : 1);
    const maxS = cfg.maxSpeed * (1 + k.coins * cfg.coinSpeed) * lift * drag;

    if (boosting || k.pilotTime > 0) {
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
    if (k.pilotTime > 0) turn = inp.steer * cfg.pilotTurn;
    else if (k.drifting) {
      if (!k.offroad) k.driftTime += dt * cfg.driftCharge;
      const eff = k.drifting * (0.75 + 0.45 * k.wheel * k.drifting);
      turn = eff * cfg.driftTurnRate;
    } else {
      const pace = clamp(Math.abs(k.speed) / cfg.maxSpeed, 0, 1);
      turn = k.wheel * (cfg.turnRate + (cfg.turnRateFast - cfg.turnRate) * pace);
    }
    k.angle += turn * speedFactor * (k.hop > 0 ? cfg.airTurn : 1) * dt;
  }

  // 磁力繩：越拉越近，對方稍微變慢，追到就放開
  if (k.pull) {
    const rival = getKart(race, k.pull.id);
    k.pull.time -= dt;
    const gap = rival ? Math.hypot(rival.x - k.x, rival.y - k.y) : 0;
    if (!rival || rival.finished || k.pull.time <= 0 || gap < 45 || k.spinTime > 0) k.pull = null;
    else {
      k.boostTime = Math.max(k.boostTime, 0.12);
      if (rival.shieldTime <= 0 && rival.cloakTime <= 0 && rival.pilotTime <= 0) rival.speed = Math.min(rival.speed, rival.cfg.maxSpeed * 0.88);
    }
  }

  if (k.boostTime > 0) k.boostTime = Math.max(0, k.boostTime - dt);
  if (k.shieldTime > 0) k.shieldTime = Math.max(0, k.shieldTime - dt);
  for (const key of ['waveTime', 'cloakTime', 'pilotTime', 'stormTime']) if (k[key] > 0) k[key] = Math.max(0, k[key] - dt);
  if (k.slipTime > 0) k.slipTime = Math.max(0, k.slipTime - dt);

  // 車頭方向與實際移動方向之間有「抓地力」，甩尾時會滑
  const grip = (k.drifting ? cfg.gripDrift : cfg.gripNormal) * (k.slipTime > 0 ? cfg.slipGrip : 1);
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
      const blocked = new Set(Object.keys(race.cooldown).filter((id) => race.cooldown[id] > race.time));
      const item = pickItem(order.indexOf(k), order.length, race.rng, blocked);
      // 抽到當下就開始冷卻，才不會同時有好幾個人握著
      if (ITEMS[item].global) race.cooldown[item] = race.time + race.cfg.globalCooldown;
      if (!k.item) {
        k.item = item;
        k.count = ITEMS[item].count ?? 1;
      } else k.spare = item;
      events.push({ type: 'item', id: k.id, item });
      if (k.rollQueue > 0) {
        k.rollQueue--;
        if (!k.spare) k.rolling = race.cfg.itemRollTime * 0.6;
      }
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

function collideKarts(race, events) {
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
      // 無敵的車撞到誰，誰就打轉
      const strong = [a, b].map((k) => k.cloakTime > 0 || k.pilotTime > 0);
      if (strong[0] !== strong[1]) hitKart(race, strong[0] ? b : a, events, 'ram');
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
      if (k.finished) continue;
      const rr = cfg.kartRadius + cfg.boxRadius;
      if ((k.x - box.x) ** 2 + (k.y - box.y) ** 2 < rr * rr && !apart(race, k, box)) {
        box.active = false;
        box.respawn = cfg.boxRespawn;
        if (!k.spare && !k.rolling) {
          k.rolling = cfg.itemRollTime;
          k.rollQueue = box.twin && !k.item ? 1 : 0;
          events.push({ type: 'roll', id: k.id });
        }
        break;
      }
    }
  }
}

function updateCoins(race, dt, events) {
  const { cfg } = race;
  const rr = (cfg.kartRadius + cfg.coinRadius) ** 2;
  for (const coin of race.coins) {
    if (!coin.active) {
      coin.respawn -= dt;
      if (coin.respawn <= 0) coin.active = true;
      continue;
    }
    for (const k of race.karts) {
      if (k.finished || (k.x - coin.x) ** 2 + (k.y - coin.y) ** 2 > rr || apart(race, k, coin)) continue;
      coin.active = false;
      coin.respawn = cfg.coinRespawn;
      k.coins = Math.min(cfg.coinMax, k.coins + 1);
      events.push({ type: 'coin', id: k.id, coins: k.coins });
      break;
    }
  }
}

function updateTraps(race, dt, events) {
  const { cfg } = race;
  race.traps = race.traps.filter((tr) => {
    const rr = cfg.kartRadius + cfg.trapRadius * (tr.kind === 'frost' ? 2.2 : 1);
    tr.age += dt;
    if (tr.age > cfg.trapLife) return false;
    for (const k of race.karts) {
      if (k.id === tr.owner && tr.age < 0.6) continue;
      if ((k.x - tr.x) ** 2 + (k.y - tr.y) ** 2 < rr * rr && k.hop < 8 && !apart(race, k, tr)) {
        if (tr.kind === 'frost') {
          // 冰塊留在地上，誰壓過去誰打滑
          if (!k.finished && k.shieldTime <= 0 && k.cloakTime <= 0 && k.pilotTime <= 0 && k.slipTime < race.cfg.slipTime - 0.5) {
            k.slipTime = race.cfg.slipTime;
            events.push({ type: 'slip', id: k.id });
          }
          continue;
        }
        hitKart(race, k, events, 'gum');
        return false;
      }
    }
    return true;
  });
}

/** 沿著賽道飛，靠近目標才直接追過去（追蹤電球、彗星） */
function chase(race, o, near, range) {
  const target = o.target != null ? getKart(race, o.target) : null;
  if (target && !target.finished && Math.hypot(target.x - o.x, target.y - o.y) < range && Math.abs(target.z - (o.z ?? 0)) < 60) return target;
  return race.track.pts[(near.seg + 9) % race.track.n];
}

/** 每種飛行道具怎麼前進；回傳 false 代表消失 */
const FLY = {
  orb(race, o, near) {
    o.want = chase(race, o, near, 320);
    return { speed: race.cfg.orbSpeed, turn: race.cfg.orbTurn, life: race.cfg.orbLife };
  },
  comet(race, o, near) {
    const leader = standings(race).find((k) => !k.finished);
    if (!leader || leader.id === o.owner) return null; // 發射的人自己變成第一名，彗星就消失
    o.target = leader.id; // 中途換人領先就改追新的第一名
    o.want = chase(race, o, near, 260);
    const { cometSpeed, cometLife, maxSpeed, orbTurn } = race.cfg;
    return { speed: maxSpeed * cometSpeed, turn: orbTurn * 2.4, life: cometLife };
  },
  marble(race, o, near) {
    const { marbleSpeed, marbleLife, maxSpeed } = race.cfg;
    const p = race.track.pts[near.seg];
    const side = Math.sign((o.x - near.x) * p.nx + (o.y - near.y) * p.ny);
    const outward = Math.sin(angleDiff(p.angle, o.angle)) * side;
    // 碰到路邊就反彈
    if (near.dist > race.track.width / 2 && outward > 0) o.angle = 2 * p.angle - o.angle;
    return { speed: maxSpeed * marbleSpeed, turn: 0, life: marbleLife };
  },
  disc(race, o, near) {
    const { discSpeed, discOut, discLife, maxSpeed } = race.cfg;
    const owner = getKart(race, o.owner);
    const back = o.age > discOut && owner;
    if (back && Math.hypot(owner.x - o.x, owner.y - o.y) < 24) return null;
    o.want = back ? owner : race.track.pts[(near.seg + 9) % race.track.n];
    return { speed: maxSpeed * discSpeed, turn: back ? 30 : 4.5, life: discLife };
  },
};

function updateOrbs(race, dt, events) {
  const { cfg, track } = race;
  race.orbs = race.orbs.filter((o) => {
    const kind = o.kind ?? 'orb';
    o.age += dt;
    const near = nearestOnTrack(track, o.x, o.y, o.seg ?? 0, o.seg == null ? -1 : 14);
    o.seg = near.seg;
    o.want = null;
    const fly = FLY[kind](race, o, near);
    if (!fly || o.age > fly.life) return false;
    o.z = near.dist < track.width ? roadHeight(track, near.seg, near.t) : (o.z ?? 0);
    if (o.want) o.angle += clamp(angleDiff(o.angle, Math.atan2(o.want.y - o.y, o.want.x - o.x)), -fly.turn * dt, fly.turn * dt);
    o.x += Math.cos(o.angle) * fly.speed * dt;
    o.y += Math.sin(o.angle) * fly.speed * dt;
    if (o.x < 0 || o.y < 0 || o.x > WORLD.w || o.y > WORLD.h) return false;
    const rr = cfg.kartRadius + 9;
    for (const k of race.karts) {
      if (k.finished || (k.id === o.owner && (o.age < 0.5 || kind === 'disc'))) continue;
      // 彗星只對第一名爆炸，不會打到路上的人
      if (kind === 'comet' && k.id !== o.target) continue;
      if ((k.x - o.x) ** 2 + (k.y - o.y) ** 2 > rr * rr || apart(race, k, o)) continue;
      if (kind === 'disc') {
        if (!o.hits.includes(k.id)) {
          o.hits.push(k.id);
          hitKart(race, k, events, kind);
        }
        continue;
      }
      if (kind === 'comet') {
        for (const v of race.karts) if (Math.hypot(v.x - o.x, v.y - o.y) < cfg.cometBlast && !apart(race, v, o)) hitKart(race, v, events, kind);
        events.push({ type: 'blast', id: k.id });
      } else hitKart(race, k, events, kind);
      return false;
    }
    return true;
  });
}

/** 朝前方的賽道點開；自動領航機用 */
function autoSteer(race, k) {
  const p = race.track.pts[(k.seg + Math.round(5 + Math.abs(k.speed) / 45)) % race.track.n];
  return { steer: clamp(angleDiff(k.angle, Math.atan2(p.y - k.y, p.x - k.x)) * 3.5, -1, 1), gas: true, brake: false, drift: false };
}

/** 電腦玩家：看前方賽道點轉向，偶爾甩尾、隨機用道具 */
export function botThink(race, k) {
  const { track } = race;
  if (!k.botBrain) {
    k.botBrain = { lane: (race.rng() - 0.5) * track.width * 0.5, itemDelay: 1 + race.rng() * 2, skill: 0.85 + race.rng() * 0.15 };
  }
  const brain = k.botBrain;
  const ahead = Math.round(5 + Math.abs(k.speed) / 45);
  const p = track.pts[(k.seg + ahead) % track.n];
  const tx = p.x + p.nx * brain.lane;
  const ty = p.y + p.ny * brain.lane;
  const want = Math.atan2(ty - k.y, tx - k.x);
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
  if (k.item) {
    brain.itemDelay -= 1 / 60;
    if (brain.itemDelay <= 0) {
      brain.itemDelay = 1 + race.rng() * 3;
      return true;
    }
  }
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
  collideKarts(race, events);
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
