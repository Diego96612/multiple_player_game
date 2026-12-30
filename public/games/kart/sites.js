// 森林的建築位置：蓋房子（themes.js）和種樹（foliage.js）共用同一份算法，樹才不會長進房子
import { groundHeight, scatter, trackDistance, trackInfo, waterLine } from './terrain.js';

/** 避開賽道與水、彼此保持距離的建築位置 */
export function plots(track, { seed, count, clear, gap, box, max, test }) {
  const out = [];
  for (const p of scatter(track, { seed, count, clear, box, test })) {
    if (out.length >= max) break;
    if (out.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < gap)) continue;
    out.push(p);
  }
  return out;
}

/** 面向最近的路 */
export const facing = (track, p) => {
  const q = track.pts[p.index];
  return Math.atan2(q.x - p.x, q.y - p.y);
};

/**
 * 離路最近的前 max 個（照 scatter 的候選編號記下來），用來決定誰用精緻模型、誰用面數少的版本
 * @returns {(p: {i:number}) => boolean}
 */
export function nearestFew(list, max) {
  const few = new Set([...list].sort((a, b) => a.d - b.d).slice(0, max).map((p) => p.i));
  return (p) => few.has(p.i);
}

/** 朝向最近一段路的角度 */
export const toRoad = (track, x, y) => facing(track, { x, y, index: trackDistance(track, x, y).index });

/** 地標木屋與樹屋的正面，從垂直對著路再往來車的方向轉這麼多（弧度，約 35 度，規格是 25～45 度） */
export const ONCOMING_TURN = 0.61;
/** 正面前方清空的扇形：半角（弧度）與長度（從建築中心算，要蓋到來車前方約 350 的路面） */
export const FRONT_FAN = { half: 0.55, reach: 430 };

/** 路邊三棟地標木屋放大的倍率（比林間木屋大一些，從路上才看得清楚字牌與門窗） */
export const CABIN_SCALE = 1.5;
/** 地標建築的佔地半徑（含放大，要蓋住模型外框的最遠角，tests/unit/forest-cabins.test.js 會量）：木屋、樹屋 */
export const FOOTPRINT = { cabin: 84, greattree: 52 };

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * 正面朝向「開過來的車」：先朝向最近的路，再往來車的方向（行進方向的反面）轉 ONCOMING_TURN。
 * 角度的慣例同 toRoad：+z 為 0，方向向量是 (sin, cos)。
 */
export function oncoming(track, x, y) {
  const p = track.pts[trackDistance(track, x, y).index];
  const toward = Math.atan2(p.x - x, p.y - y);
  const back = Math.atan2(-Math.cos(p.angle), -Math.sin(p.angle)); // 行進方向的反面
  return toward + Math.sign(wrap(back - toward) || 1) * ONCOMING_TURN;
}

/** 森林四棟大建築（三棟木屋與樹屋）與帳篷：{ x, y, r, front, reach }，樹以外的散布點（草、灌木、石頭、花）也靠它避讓 */
export function landmarkSites(track) {
  const out = [];
  for (const m of trackInfo(track).landmarks) {
    if (m.type === 'cabin') out.push({ x: m.x, y: m.y, r: FOOTPRINT.cabin, front: oncoming(track, m.x, m.y), reach: FRONT_FAN.reach });
    if (m.type === 'greattree') out.push({ x: m.x, y: m.y, r: FOOTPRINT.greattree, front: oncoming(track, m.x, m.y), reach: FRONT_FAN.reach });
    if (m.type === 'tent') out.push({ x: m.x, y: m.y, r: 34, front: -m.angle });
  }
  return out;
}

/** 林間木屋群（高畫質最多 18 棟，手機取前 8 棟，同一個順序） */
export function lodgeSites(track, max) {
  // 離地標建築（三棟木屋、樹屋）的佔地至少再留一棟木屋的半徑，不重疊
  const big = landmarkSites(track);
  const { half } = trackInfo(track);
  return plots(track, { seed: 640, count: 3600, clear: 70, gap: 150, max, test: (p) => p.d < half + 232 && !insideBuilding(big, { x: p.x, y: p.y, r: 46 * (0.9 + p.k * 0.2) + 30 }) })
    .map((p, i) => ({ ...p, h: groundHeight(track, p.x, p.y) - 2, rot: facing(track, p), size: 0.9 + p.k * 0.2, style: i % 2 ? 2 : 0 }));
}

/** 水車磨坊：靠近水邊，朝水面；turn 是模型的轉角（水車在模型的 +x 側） */
export function millSites(track, max) {
  const big = landmarkSites(track);
  const { half } = trackInfo(track);
  const spots = scatter(track, { seed: 680, count: 16000, clear: 100, dry: 20, test: (p) => p.s > -124 && p.s < -60 && p.d < half + 312 && !insideBuilding(big, { x: p.x, y: p.y, r: 70 + 30 }) });
  const mills = [];
  for (const p of spots) {
    if (mills.length >= max) break;
    if (mills.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < 300)) continue;
    const gx = waterLine(track, p.x + 8, p.y) - waterLine(track, p.x - 8, p.y);
    const gz = waterLine(track, p.x, p.y + 8) - waterLine(track, p.x, p.y - 8);
    mills.push({ x: p.x, y: p.y, turn: Math.atan2(-gz, gx) });
  }
  return mills;
}

/**
 * 每張地圖的頒獎台位置：x、z 是圓台中心（世界座標），yaw 是正面朝向（頒獎台的 +z 轉到世界的 (sin yaw, cos yaw)），
 * side 是開場遠景從哪一邊帶進來（1 從右邊、-1 從左邊）。都在起終點附近、看得到地圖的招牌景色；
 * 場地不壓路、不撞房子和樹、鏡頭整段不穿過東西，tests/unit/podium-sites.test.js 會逐張檢查
 */
const TAU = Math.PI * 2;
export const PODIUM_SITES = Object.freeze({
  bay: Object.freeze({ x: 410, z: 3331, yaw: 0.875 * TAU, side: 1 }),
  forest: Object.freeze({ x: 1366, z: 2221, yaw: 0.375 * TAU, side: 1 }),
  neon: Object.freeze({ x: 920, z: 2891, yaw: 0.625 * TAU, side: -1 }),
  lantern: Object.freeze({ x: 1068, z: 2710, yaw: 0.375 * TAU, side: 1 }),
  valley: Object.freeze({ x: 2370, z: 2391, yaw: 0, side: 1 }),
});

/** 頒獎台要留空的半徑：圓台 60，再加上樹冠的餘裕（樹冠實際伸出去約是樹半徑 r 的 3.5 倍，最大約 90） */
export const PODIUM_CLEAR = 150;

/**
 * 森林裡所有要留空地的建築：{ x, y, r, front }。r 是建築外緣半徑，front 是正面朝向（弧度，+z 為 0）或 null。
 * 一律用高畫質的數量（手機的是它的前幾個），所以兩種畫質樹的位置一致。
 */
export function forestSites(track) {
  const out = landmarkSites(track);
  for (const p of lodgeSites(track, 9)) out.push({ x: p.x, y: p.y, r: 46 * p.size, front: p.rot });
  for (const m of millSites(track, 3)) {
    // 房子在中心，水車在 +x 側 50 外，所以圓心往水車那邊挪一點、半徑放大
    out.push({ x: m.x + Math.cos(m.turn) * 24, y: m.y - Math.sin(m.turn) * 24, r: 68, front: m.turn });
  }
  // 頒獎台平常看不到，但那塊地要先空出來，比完賽才不會有樹長在台上
  const podium = PODIUM_SITES[track.id];
  if (podium) out.push({ x: podium.x, y: podium.z, r: PODIUM_CLEAR, front: null });
  return out;
}

/** 這個點（x, y, 半徑 r）有沒有落在建築本身的佔地裡（草、花這種低矮的東西只避開這個） */
export function insideBuilding(sites, t) {
  return sites.some((s) => Math.hypot(t.x - s.x, t.y - s.y) < s.r + t.r);
}

/** 這棵樹（x, y, 樹冠半徑 r）會不會長進建築，或擋住從路上看房子的扇形視線 */
export function blockedByBuilding(sites, t) {
  for (const s of sites) {
    const dx = t.x - s.x;
    const dy = t.y - s.y;
    const d = Math.hypot(dx, dy);
    if (d < s.r + t.r) return true;
    if (s.front != null && d < (s.reach ?? 280)) {
      // 正面朝來車的扇形（左右各約 30 度）清空
      const along = (dx * Math.sin(s.front) + dy * Math.cos(s.front)) / d;
      if (along > Math.cos(FRONT_FAN.half)) return true;
    }
  }
  return false;
}
