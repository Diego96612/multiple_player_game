// 地形與地標：純計算，2D 俯視圖跟 3D 場景共用，所以兩邊的湖、樹、建築位置一致
// 座標沿用 2D 賽道世界（x、y），高度 h 往上為正，路面高度是 0
import { WORLD } from './tracks.js';

export const WATER_LEVEL = -3;

export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a, b, t) => a + (b - a) * t;
/** 平滑階梯：v 從 a 到 b 時輸出 0 到 1（a 可以大於 b） */
export function smooth(a, b, v) {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/** 固定的亂數：同一個 i 永遠得到同一個 0~1 */
export function rand(i, seed = 0) {
  let h = Math.imul((i | 0) + 1, 374761393) ^ Math.imul((seed | 0) + 7, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** 2D 雜訊，0~1；period > 0 時左右上下可以無縫接起來 */
export function noise2(x, y, seed = 0, period = 0) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const at = (a, b) => {
    if (period) {
      a = ((a % period) + period) % period;
      b = ((b % period) + period) % period;
    }
    return rand(a + Math.imul(b, 7919), seed);
  };
  return lerp(lerp(at(xi, yi), at(xi + 1, yi), u), lerp(at(xi, yi + 1), at(xi + 1, yi + 1), u), v);
}

/** 多層雜訊疊加，0~1 */
export function fbm(x, y, octaves = 4, seed = 0, period = 0) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = period;
  for (let o = 0; o < octaves; o++) {
    sum += noise2(x, y, seed + o * 31, p) * amp;
    norm += amp;
    amp *= 0.5;
    x *= 2;
    y *= 2;
    p *= 2;
  }
  return sum / norm;
}

/** 離中心線最近的取樣點 */
export function trackDistance(track, x, y) {
  const { pts } = track;
  let best = Infinity;
  let index = 0;
  for (let i = 0; i < pts.length; i++) {
    const dx = pts[i].x - x;
    const dy = pts[i].y - y;
    const d = dx * dx + dy * dy;
    if (d < best) {
      best = d;
      index = i;
    }
  }
  return { d: Math.sqrt(best), index };
}

function angleDelta(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** 每個取樣點的彎道程度：正負號是轉彎方向，絕對值 0（直線）～1（急彎） */
export function cornerStrength(track) {
  const { pts, spacing } = track;
  const n = pts.length;
  const raw = pts.map((_, i) => {
    const a = pts[(i - 5 + n) % n].angle;
    const b = pts[(i + 5) % n].angle;
    const k = angleDelta(a, b) / (10 * spacing);
    return Math.sign(k) * smooth(0.0022, 0.0046, Math.abs(k));
  });
  // 前後各平均幾點，路緣才會漸漸出現
  return raw.map((_, i) => {
    let s = 0;
    for (let k = -6; k <= 6; k++) s += raw[(i + k + n) % n];
    return s / 13;
  });
}

/** 八字賽道的交叉口：這個取樣點的路面是否跟另一段路重疊 */
export function crossingFlags(track) {
  const { pts, width } = track;
  const n = pts.length;
  const reach = width / 2 + 14;
  return pts.map((p, i) => {
    for (const off of [-width / 2, 0, width / 2]) {
      const x = p.x + p.nx * off;
      const y = p.y + p.ny * off;
      for (let j = 0; j < n; j++) {
        const gap = Math.min(Math.abs(i - j), n - Math.abs(i - j));
        if (gap < 30) continue;
        if ((pts[j].x - x) ** 2 + (pts[j].y - y) ** 2 < reach * reach) return true;
      }
    }
    return false;
  });
}

/**
 * 急彎內側的位移上限：彎道半徑比路寬的一半還小時，兩側的線會互相穿過去，
 * 所以縮到剛好碰到前後路段的地方為止
 */
export function safeOffset(track, i, off) {
  const { pts } = track;
  const n = pts.length;
  const p = pts[i];
  let o = off;
  for (let guard = 0; guard < 60; guard++) {
    const x = p.x + p.nx * o;
    const y = p.y + p.ny * o;
    let best = Infinity;
    for (let k = -30; k <= 30; k++) {
      const q = pts[(i + k + n) % n];
      best = Math.min(best, (q.x - x) ** 2 + (q.y - y) ** 2);
    }
    if (Math.sqrt(best) >= Math.abs(o) - 0.4) break;
    o *= 0.97;
  }
  return o;
}

const POND = { x: 415, y: 470, r: 118 };

function standSpot(track) {
  // 看台：起點旁邊，放在離世界中心比較遠的那一側
  const { pts, width } = track;
  let best = null;
  for (const at of [8, 14, 20, 2, 28, pts.length - 10]) {
    const p = pts[at % pts.length];
    for (const side of [-1, 1]) {
      const off = side * (width / 2 + 62);
      const x = p.x + p.nx * off;
      const y = p.y + p.ny * off;
      let clear = Infinity;
      for (const along of [-95, 0, 95]) {
        for (const depth of [-24, 30]) {
          const cx = x + Math.cos(p.angle) * along + p.nx * side * depth;
          const cy = y + Math.sin(p.angle) * along + p.ny * side * depth;
          clear = Math.min(clear, trackDistance(track, cx, cy).d);
        }
      }
      const away = Math.hypot(x - WORLD.w / 2, y - WORLD.h / 2);
      const score = (clear > width / 2 + 24 ? 1000 : clear) + away * 0.1;
      if (!best || score > best.score) best = { score, type: 'stand', x, y, r: 118, side, angle: p.angle };
    }
  }
  return best;
}

const infoCache = new WeakMap();

/** 賽道的附加資料（只算一次）：彎道、交叉口、地標 */
export function trackInfo(track) {
  let info = infoCache.get(track);
  if (info) return info;
  const deco = track.theme.deco;
  const landmarks = [standSpot(track)];
  if (deco === 'water') landmarks.push({ type: 'lighthouse', x: 800, y: 400, r: 34, angle: 0 });
  if (deco === 'trees') {
    landmarks.push(
      { type: 'cabin', x: 330, y: 310, r: 48, angle: 0.5 },
      { type: 'cabin', x: 1290, y: 440, r: 48, angle: -0.6 },
      { type: 'tent', x: 560, y: 560, r: 30, angle: 0.9 },
      { type: 'tent', x: 610, y: 520, r: 30, angle: 2.1 },
    );
  }
  if (deco === 'neon') {
    landmarks.push(
      { type: 'wheel', x: 385, y: 450, r: 90, angle: 0 },
      { type: 'tower', x: 1215, y: 450, r: 60, angle: 0 },
    );
  }
  info = { half: track.width / 2, corner: cornerStrength(track), crossing: crossingFlags(track), landmarks };
  infoCache.set(track, info);
  return info;
}

/** 離世界邊界多遠，在裡面是 0 */
export function outside(x, y) {
  const dx = Math.max(0, -x, x - WORLD.w);
  const dy = Math.max(0, -y, y - WORLD.h);
  return Math.hypot(dx, dy);
}

const coastY = (x) => 862 + (fbm(x / 160, 3.3, 3, 5) - 0.5) * 30 + Math.max(0, -x - 60) * 0.55 - Math.max(0, x - 1680) * 0.35;

/** 往水裡走多遠（正數在水邊以內），沒有水的地方是很大的負數 */
export function waterDepthLine(track, x, y, d) {
  const deco = track.theme.deco;
  const half = track.width / 2;
  if (deco === 'water') {
    const e = Math.sqrt(((x - 800) / 480) ** 2 + ((y - 420) / 180) ** 2);
    const lake = (1 - e) * 200 + (fbm(x / 90, y / 90, 3, 9) - 0.5) * 26;
    const sea = y - coastY(x);
    return Math.min(Math.max(lake, sea), d - (half + 26));
  }
  if (deco === 'trees') {
    const r = Math.hypot((x - POND.x) / 1.25, y - POND.y);
    return Math.min(POND.r - r + (fbm(x / 70, y / 70, 3, 9) - 0.5) * 50, d - (half + 30));
  }
  return -1e4;
}

const ISLANDS = [[500, 2300, 330, 190], [1500, 2050, 210, 120], [2600, 1500, 380, 230], [-700, 2700, 420, 260], [1000, 3400, 500, 330]];

/** 地面高度；賽道附近一定是 0 */
export function groundHeight(track, x, y, known) {
  const deco = track.theme.deco;
  if (deco === 'neon') return 0;
  const info = trackInfo(track);
  const d = known ?? trackDistance(track, x, y).d;
  const out = outside(x, y);
  const s = waterDepthLine(track, x, y, d);
  let h = 0;

  // 場內的小起伏
  const rise = smooth(info.half + 26, info.half + 130, d);
  if (rise > 0) h += rise * fbm(x / 120, y / 120, 3, 2) * (deco === 'trees' ? 13 : 8);

  // 場外的丘陵和遠山
  if (out > 40) {
    const forest = deco === 'trees';
    const hill = smooth(40, 700, out) * (forest ? 90 : 60) * (0.35 + fbm(x / 380, y / 380, 4, 4) * 1.5);
    const ridge = 1 - Math.abs(fbm(x / 1000, y / 1000, 3, 6) * 2 - 1);
    const mount = smooth(700, 2600, out) * (forest ? 900 : 470) * ridge * ridge;
    h += (hill + mount) * smooth(20, -500, s);
  }

  // 地標底下整平
  for (const m of info.landmarks) {
    if (m.type === 'lighthouse') continue;
    const near = Math.hypot(x - m.x, y - m.y);
    if (near < m.r + 90) h *= smooth(m.r, m.r + 90, near);
  }

  // 水邊往下斜
  if (s > -34) h = lerp(h, 0, smooth(-34, 0, s));
  if (s > 0) h = -Math.min(26, s * 0.24);
  if (deco === 'water') {
    const isle = Math.hypot(x - 800, y - 400);
    if (isle < 90) h = Math.max(h, 9 - Math.max(0, isle - 30) * 0.42);
    for (const [ix, iy, r, top] of ISLANDS) {
      const q = Math.hypot(x - ix, y - iy) / r;
      if (q < 1.3) h = Math.max(h, (1 - q) * top * (0.55 + fbm(x / 130, y / 130, 4, 12) * 0.9) - 6);
    }
  }
  return h;
}

/** 車子站的高度：水裡只會沉到車輪一半 */
export function rideHeight(track, x, y) {
  return Math.max(WATER_LEVEL - 2, groundHeight(track, x, y));
}

const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

const PALETTE = {
  water: { a: hex('#5f8f3a'), b: hex('#86a84a'), c: hex('#a9ad5e'), edge: hex('#9a8a62'), sand: hex('#e6d2a0'), wet: hex('#b99f6e'), rock: hex('#8c8573') },
  trees: { a: hex('#476b2c'), b: hex('#6a8a3a'), c: hex('#6b5a36'), edge: hex('#77613f'), sand: hex('#8f7a52'), wet: hex('#574a30'), rock: hex('#7d7b75') },
  neon: { a: hex('#4a4d66'), b: hex('#575a76'), c: hex('#43465c'), edge: hex('#5e6180'), sand: hex('#343649'), wet: hex('#343649'), rock: hex('#343649') },
};
const SNOW = hex('#f4f7fb');
const GRAVEL = hex('#c2ae86');

/** 地面顏色（sRGB 0~255） */
export function groundColor(track, x, y, h, near, slope = 0) {
  const deco = track.theme.deco;
  const p = PALETTE[deco] ?? PALETTE.water;
  const info = trackInfo(track);
  const { d, index } = near;
  const big = fbm(x / 260, y / 260, 3, 20);
  const small = fbm(x / 46, y / 46, 3, 21);
  let c = mix(p.a, p.b, smooth(0.3, 0.7, big * 0.6 + small * 0.4));
  c = mix(c, p.c, smooth(0.55, 0.8, small) * 0.55);
  // 路邊被壓過的泥土
  c = mix(c, p.edge, smooth(info.half + 34, info.half + 6, d + (small - 0.5) * 26) * 0.85);
  if (deco === 'neon') return c;
  // 急彎外側的碎石緩衝區
  const bend = info.corner[index];
  if (Math.abs(bend) > 0.35) {
    const q = track.pts[index];
    const side = Math.sign((x - q.x) * q.nx + (y - q.y) * q.ny);
    if (side === -Math.sign(bend)) {
      const zone = smooth(info.half + 96, info.half + 70, d + (small - 0.5) * 30) * smooth(0.35, 0.95, Math.abs(bend));
      c = mix(c, GRAVEL, zone * 0.92);
    }
  }
  const s = waterDepthLine(track, x, y, d);
  if (s > -46 && h < 14) c = mix(c, p.sand, smooth(-46, -22, s + (small - 0.5) * 20));
  if (deco === 'water' && h < 12 && Math.hypot(x - 800, y - 400) < 90) c = mix(p.rock, p.sand, smooth(5, -1, h));
  if (h < 0) c = mix(c, p.wet, smooth(0, -5, h));
  if (outside(x, y) > 40) {
    c = mix(c, p.rock, smooth(0.55, 0.95, slope));
    if (deco === 'trees') c = mix(c, SNOW, smooth(330, 520, h + (small - 0.5) * 220) * smooth(1.25, 0.7, slope));
  }
  return c;
}

/** 固定的散布點，避開賽道、地標和水 */
export function scatter(track, { seed, count, clear, box = [0, 0, WORLD.w, WORLD.h], inWater = false, test }) {
  const out = [];
  const info = trackInfo(track);
  for (let i = 0; i < count; i++) {
    const x = lerp(box[0], box[2], rand(i, seed));
    const y = lerp(box[1], box[3], rand(i, seed + 1));
    const near = trackDistance(track, x, y);
    if (near.d < track.width / 2 + clear) continue;
    if (info.landmarks.some((m) => Math.hypot(m.x - x, m.y - y) < m.r + 14)) continue;
    const s = waterDepthLine(track, x, y, near.d);
    if (inWater ? s < 40 : s > -14) continue;
    const p = { x, y, d: near.d, s, k: rand(i, seed + 2), index: near.index };
    if (test && !test(p)) continue;
    out.push(p);
  }
  return out;
}

/** 場內的樹（2D 與 3D 共用）；kind 是樹種：pine 針葉、leaf 闊葉、palm 棕櫚 */
export function treePositions(track) {
  const deco = track.theme.deco;
  if (deco === 'neon') return [];
  const forest = deco === 'trees';
  return scatter(track, { seed: 300, count: forest ? 420 : 260, clear: 34 }).map((p, i) => {
    const k = rand(i, 303);
    const kind = forest ? (k > 0.28 ? 'pine' : 'leaf') : p.s > -110 ? 'palm' : 'leaf';
    return { x: p.x, y: p.y, r: 13 + p.k * 13, kind };
  });
}
