// 地形與地標：純計算，2D 俯視圖跟 3D 場景共用，所以兩邊的湖、樹、建築位置一致
// 座標沿用 2D 賽道世界（x、y），高度往上為正；水面固定在 WATER_LEVEL
import { RAMP, WORLD } from './tracks.js';
import { blockedByBuilding, forestSites, landmarkSites } from './sites.js';
import { LANTERN_LOOK, MINE_LOOK } from './looks.js';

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
  let x0 = xi;
  let x1 = xi + 1;
  let y0 = yi;
  let y1 = yi + 1;
  if (period) {
    x0 = ((x0 % period) + period) % period;
    x1 = ((x1 % period) + period) % period;
    y0 = ((y0 % period) + period) % period;
    y1 = ((y1 % period) + period) % period;
  }
  y0 = Math.imul(y0, 7919);
  y1 = Math.imul(y1, 7919);
  return lerp(lerp(rand(x0 + y0, seed), rand(x1 + y0, seed), u), lerp(rand(x0 + y1, seed), rand(x1 + y1, seed), u), v);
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

const GRADS = Array.from({ length: 16 }, (_, i) => [Math.cos((i / 16) * Math.PI * 2), Math.sin((i / 16) * Math.PI * 2)]);

/** 梯度雜訊（Perlin 式），約 -1~1；沒有格點值雜訊的方格感，適合做山脊 */
export function gnoise2(x, y, seed = 0) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const g = (a, b, dx, dy) => {
    const [gx, gy] = GRADS[(rand(a + Math.imul(b, 7919), seed) * 16) | 0];
    return gx * dx + gy * dy;
  };
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  return lerp(lerp(g(xi, yi, fx, fy), g(xi + 1, yi, fx - 1, fy), u), lerp(g(xi, yi + 1, fx, fy - 1), g(xi + 1, yi + 1, fx - 1, fy - 1), u), v) * 1.4;
}

/**
 * 脊狀多重碎形（ridged multifractal）：每一層取 1 - |雜訊| 做出尖稜，
 * 上一層越接近稜線，下一層的權重越大（八度間回饋），所以細碎的岩稜只長在主稜線上、谷底保持平順；
 * 座標先用兩組低頻雜訊扭曲（domain warping），山脈才不會排成整齊的格子。回傳約 0~1
 */
export function ridged(x, y, { octaves = 6, seed = 0, gain = 2.2, warp = 0.55 } = {}) {
  const wx = x + gnoise2(x * 0.7 + 3.1, y * 0.7 - 1.7, seed + 50) * warp;
  const wy = y + gnoise2(x * 0.7 - 6.3, y * 0.7 + 2.9, seed + 52) * warp;
  let sum = 0;
  let norm = 0;
  let amp = 1;
  let freq = 1;
  let weight = 1;
  for (let o = 0; o < octaves; o++) {
    let signal = 1 - Math.abs(gnoise2(wx * freq, wy * freq, seed + o * 17));
    signal *= signal * weight;
    weight = clamp01(signal * gain);
    sum += signal * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

const CELL = 100;
const MARGIN = 400;

/** 把取樣點分格存放，找最近點時只要看附近幾個 */
function makeIndex(pts, ids) {
  const cols = Math.ceil((WORLD.w + MARGIN * 2) / CELL);
  const rows = Math.ceil((WORLD.h + MARGIN * 2) / CELL);
  const cells = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = (c + 0.5) * CELL - MARGIN;
      const y = (r + 0.5) * CELL - MARGIN;
      let near = Infinity;
      const dist = ids.map((i) => {
        const d = Math.sqrt((pts[i].x - x) ** 2 + (pts[i].y - y) ** 2);
        if (d < near) near = d;
        return d;
      });
      const reach = near + CELL * 1.5;
      cells.push(ids.filter((_, k) => dist[k] <= reach));
    }
  }
  return (x, y) => {
    const c = Math.floor((x + MARGIN) / CELL);
    const r = Math.floor((y + MARGIN) / CELL);
    return c >= 0 && r >= 0 && c < cols && r < rows ? cells[r * cols + c] : ids;
  };
}

const indexCache = new WeakMap();
function indexOf(track) {
  let found = indexCache.get(track);
  if (!found) {
    const all = track.pts.map((_, i) => i);
    found = { all: makeIndex(track.pts, all), ground: makeIndex(track.pts, all.filter((i) => !track.pts[i].bridge)), open: null, flat: Float64Array.from(track.pts.flatMap((p) => [p.x, p.y, p.z])) };
    indexCache.set(track, found);
  }
  return found;
}

function nearest(track, ids, x, y, zHint) {
  const { pts } = track;
  const { flat } = indexOf(track);
  const tall = zHint == null ? 0 : 2;
  const level = zHint ?? 0;
  let best = Infinity;
  let index = ids[0];
  for (let k = 0; k < ids.length; k++) {
    const i = ids[k];
    const dx = flat[i * 3] - x;
    const dy = flat[i * 3 + 1] - y;
    const dz = (flat[i * 3 + 2] - level) * tall;
    const d = dx * dx + dy * dy + dz * dz;
    if (d < best) {
      best = d;
      index = i;
    }
  }
  // 投影到中心線上，得到中間的高度
  const p = pts[index];
  const along = (x - p.x) * Math.cos(p.angle) + (y - p.y) * Math.sin(p.angle);
  const q = pts[(index + (along >= 0 ? 1 : -1) + pts.length) % pts.length];
  const t = Math.min(1, Math.abs(along) / track.spacing);
  return { d: Math.hypot(p.x - x, p.y - y), index, z: lerp(p.z, q.z, t) };
}

/** 離中心線最近的取樣點；zHint 用來分辨橋上和橋下 */
export function trackDistance(track, x, y, zHint) {
  return nearest(track, indexOf(track).all(x, y), x, y, zHint);
}

/** 同上，但不看橋（橋面底下的地形跟橋無關） */
export function groundDistance(track, x, y) {
  return nearest(track, indexOf(track).ground(x, y), x, y);
}

/** 同上，但連隧道也不看：峽谷的山要蓋過隧道頂 */
function openDistance(track, x, y) {
  const found = indexOf(track);
  found.open ??= makeIndex(track.pts, track.pts.map((_, i) => i).filter((i) => !track.pts[i].wall));
  return nearest(track, found.open(x, y), x, y).d;
}

/** 路面高度 */
export function roadHeight(track, seg, t = 0) {
  return lerp(track.pts[seg].z, track.pts[(seg + 1) % track.n].z, t);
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
    return Math.sign(k) * smooth(0.0011, 0.0023, Math.abs(k));
  });
  // 前後各平均幾點，路緣才會漸漸出現
  return raw.map((_, i) => {
    let s = 0;
    for (let k = -6; k <= 6; k++) s += raw[(i + k + n) % n];
    return s / 13;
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

export const SHOULDER = 26; // 一般路段的護欄離路緣多遠
const WALL_GAP = 4; // 橋和隧道的護欄緊貼路緣
const barrierCache = new WeakMap();

/**
 * 護欄的位置：每個取樣點左右兩側（位移為負、為正）離中心線多遠。整圈都有，沒有缺口。
 * 橋和隧道緊貼路緣；兩段路靠得太近時擋在正中間；寬窄之間慢慢變化，不會突然凸出一塊
 */
export function barriers(track) {
  let list = barrierCache.get(track);
  if (list) return list;
  const { pts, n } = track;
  const half = track.width / 2;
  list = [-1, 1].map((side) => {
    const want = pts.map((p, i) => {
      if (p.wall) return half + WALL_GAP;
      let room = p.z < -1.5 ? half + 6 : half + SHOULDER; // 海底隧道的引道有自己的擋水牆
      for (let j = 0; j < n; j++) {
        const apart = Math.min(Math.abs(i - j), n - Math.abs(i - j));
        const q = pts[j];
        if (apart < 30 || Math.abs(q.z - p.z) > 45) continue;
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        const d = Math.hypot(dx, dy);
        if (d < room * 2 + 2 && (dx * p.nx + dy * p.ny) * side > d * 0.5) room = d / 2 - 1;
      }
      return Math.max(half + WALL_GAP, Math.abs(safeOffset(track, i, side * room)));
    });
    return want.map((_, i) => {
      let w = Infinity;
      for (let k = -8; k <= 8; k++) w = Math.min(w, want[(i + k + n) % n] + Math.abs(k) * 3);
      return w;
    });
  });
  barrierCache.set(track, list);
  return list;
}

/** 看台放在起跑直線旁邊，離中心比較遠、而且不在水裡的那一側 */
function standSpot(track) {
  const { pts, width } = track;
  let best = null;
  for (const at of [16, 24, 32, 40, 48]) {
    const p = pts[at % pts.length];
    for (const side of [-1, 1]) {
      const off = side * (width / 2 + 62);
      const x = p.x + p.nx * off;
      const y = p.y + p.ny * off;
      let clear = Infinity;
      for (const along of [-95, 0, 95]) {
        for (const depth of [-24, 34]) {
          const cx = x + Math.cos(p.angle) * along + p.nx * side * depth;
          const cy = y + Math.sin(p.angle) * along + p.ny * side * depth;
          clear = Math.min(clear, trackDistance(track, cx, cy).d);
        }
      }
      const away = Math.hypot(x - WORLD.w / 2, y - WORLD.h / 2);
      const score = (clear > width / 2 + 24 ? 1000 : clear) + away * 0.1 - (waterLine(track, x, y) > -80 ? 2000 : 0);
      if (!best || score > best.score) best = { score, type: 'stand', x, y, r: 118, side, angle: p.angle };
    }
  }
  return best;
}

const LANDMARKS = {
  water: [{ type: 'lighthouse', x: 3120, y: 1440, r: 34, angle: 0 }, { type: 'palace', x: 5180, y: 1220, r: 96, angle: -0.5 }],
  // 森林的四棟大建築離路中心約 330～400（路緣外約 110～180；要放在急彎外側輪胎牆之外）（路寬 440，路寬加倍後整批往外搬），正面朝向由 sites.js 的 oncoming() 算出（往來車方向轉 35 度），
  // 彼此沿賽道至少差一圈的 15%；第二棟（掛「森林小屋」字牌）放在最容易看到的位置；位置挑在彎道外側、來車正前方看得到、地勢平的地方（見 tests/unit/forest-cabins.test.js）
  trees: [
    { type: 'greattree', x: 5350, y: 750, r: 64, angle: 0 },
    { type: 'cabin', x: 3430, y: 2390, r: 84, angle: -0.6 }, { type: 'cabin', x: 5990, y: 3270, r: 84, angle: 0.4 },
    { type: 'cabin', x: 350, y: 550, r: 84, angle: 1.1 }, { type: 'tent', x: 1120, y: 2380, r: 30, angle: 0.9 },
    { type: 'tent', x: 1380, y: 2340, r: 30, angle: 2.1 }, { type: 'tent', x: 1240, y: 2620, r: 30, angle: 0.2 },
  ],
  neon: [{ type: 'wheel', x: 1320, y: 960, r: 110, angle: 0 }, { type: 'tower', x: 5120, y: 2160, r: 100, angle: 0 }, { type: 'opera', x: 1440, y: 2360, r: 150, angle: 0 }],
  lantern: [
    { type: 'temple', x: 3660, y: 2240, r: 120, angle: 0 }, { type: 'pavilion', x: 1280, y: 2440, r: 26, angle: 0 },
    { type: 'pagoda', x: 2420, y: 840, r: 56, angle: 0.3 },
  ],
  valley: [
    { type: 'camp', x: 2920, y: 2790, r: 62, angle: 0.2 }, { type: 'arch', x: 4500, y: 2810, r: 70, angle: 0 },
    { type: 'mine', x: 1520, y: 2790, r: 58, angle: 0 },
  ],
};

const infoCache = new WeakMap();

/** 賽道的附加資料（只算一次）：彎道、地標 */
export function trackInfo(track) {
  let info = infoCache.get(track);
  if (info) return info;
  info = { half: track.width / 2, corner: cornerStrength(track), landmarks: [] };
  infoCache.set(track, info);
  const list = [standSpot(track), ...(LANDMARKS[track.theme.deco] ?? [])];
  // 地標底下整平到同一個高度
  info.landmarks = list.map((m) => ({ ...m, z: m.type === 'lighthouse' ? 9 : m.type === 'pavilion' ? WATER_LEVEL + 2 : terrainAt(track, m.x, m.y, []) }));
  return info;
}

/** 離世界邊界多遠，在裡面是 0 */
export function outside(x, y) {
  const dx = Math.max(0, -x, x - WORLD.w);
  const dy = Math.max(0, -y, y - WORLD.h);
  return Math.hypot(dx, dy);
}

const wobble = (x, y, seed, size) => (fbm(x / 180, y / 180, 3, seed) - 0.5) * size;
const southCoast = (x) => 3432 + (fbm(x / 420, 3.3, 3, 5) - 0.5) * 68;

/** 往水裡走多遠（正數在水邊以內），附近沒有水時是很大的負數 */
export function waterLine(track, x, y) {
  const deco = track.theme.deco;
  if (deco === 'water') {
    const e = Math.sqrt(((x - 3060) / 1480) ** 2 + ((y - 1800) / 550) ** 2);
    const lagoon = (1 - e) * 530 + wobble(x, y, 9, 68);
    const inlet = y < 1520 ? 210 - Math.abs(x - 3330 - wobble(0, y, 11, 120)) + wobble(x, y, 9, 60) : -1e4;
    return Math.max(lagoon, inlet, y - southCoast(x), 80 + wobble(x, 0, 12, 100) - y);
  }
  if (deco === 'trees') {
    const pond = 250 - Math.hypot((x - 1220) / 1.2, y - 1760);
    const river = y < 860 ? 124 - Math.abs(x - 3700 - Math.sin(y / 260) * 52) : -1e4;
    const tarn = 200 - Math.hypot(x - 3690, y - 800);
    return Math.max(pond, river, tarn) + wobble(x, y, 9, 80);
  }
  if (deco === 'valley') {
    // 谷底的河：從瀑布下的深潭往東流，穿過石橋流出場外
    let best = -1e4;
    for (let k = 0; k < RIVER.length - 1; k++) {
      const [ax, ay, aw] = RIVER[k];
      const [bx, by, bw] = RIVER[k + 1];
      const dx = bx - ax;
      const dy = by - ay;
      const t = clamp01(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy));
      best = Math.max(best, lerp(aw, bw, t) - Math.hypot(x - ax - dx * t, y - ay - dy * t));
    }
    return Math.max(best, 184 - Math.hypot((x - 2490) / 1.15, y - 2230)) + wobble(x, y, 9, 52);
  }
  if (deco === 'lantern') {
    const pond = 260 - Math.hypot((x - 1280) / 1.25, y - 2440) + wobble(x, y, 9, 68);
    const coast = Math.max(pond, y - 4120 - wobble(x / 2, 0, 12, 180));
    return LANTERN_LOOK.toon ? Math.max(coast, festivalRiver(track, x, y)) : coast;
  }
  return -1e4;
}

const riverCache = new WeakMap();

/**
 * 元宵燈會（lantern-festival.js）的河：每座橋底下一條，順著橋的法線方向往兩邊流，兩頭收成圓角（不會流到別段路）；
 * 回傳離河岸多遠（正數在河裡），沒有河（模型沒齊）時是很大的負數。
 */
export function festivalRivers(track) {
  let list = riverCache.get(track);
  if (!list) {
    list = track.bridges.map((b) => {
      const p = track.pts[Math.floor((b.from + b.to) / 2)];
      return { x: p.x, y: p.y, nx: p.nx, ny: p.ny, reach: 760, width: 112 };
    });
    riverCache.set(track, list);
  }
  return list;
}
function festivalRiver(track, x, y) {
  let best = -1e4;
  for (const r of festivalRivers(track)) {
    const along = Math.max(-r.reach, Math.min(r.reach, (x - r.x) * r.nx + (y - r.y) * r.ny));
    const d = Math.hypot(x - r.x - r.nx * along, y - r.y - r.ny * along);
    best = Math.max(best, r.width - d + wobble(x * 0.6, y * 0.6, 14, 50));
  }
  return best;
}

/** 峽谷的河道折線 [x, y, 半寬]，由上游往下游；照參考照片改成寬而淺的大河，路上就看得到 */
const RIVER = [[2500, 2240, 192], [3120, 2344, 216], [3920, 2444, 236], [4920, 2384, 216], [5920, 2500, 184], [7200, 2600, 260]];

/** 水岸的坡：[岸邊多寬開始往下, 水底坡度, 最深] */
const SHORE = { water: [190, 0.25, 134], trees: [220, 0.2, 30], lantern: [240, 0.15, 40], valley: [240, 0.13, 22] };

/**
 * 峽谷的山壁（只用在場內）：離路越遠越高，先是坡腳的落石堆，再來是陡峭的岩壁，頂上是脊狀碎形的稜線；
 * 一層一層的砂岩做成些微的階梯。河邊的谷地保持開闊
 */
function canyonWalls(track, x, y, s) {
  const half = track.width / 2;
  const far = outside(x, y) > 300;
  if (MINE_LOOK.toon) return toonWalls(track, x, y, s, far);
  const edge = (far ? 1e3 : openDistance(track, x, y)) - half + (fbm(x / 300, y / 300, 3, 71) - 0.5) * 110;
  if (edge < 30) return 0;
  // 台地一階一階往上，頂上再長出脊狀碎形的稜線
  const level = fbm(x / 2200, y / 2200, 3, 33) * 3.2;
  const step = Math.floor(level) + smooth(0.55, 0.9, level - Math.floor(level));
  const crest = ridged(x / 1520, y / 1520, { seed: 31, octaves: 5 });
  const top = 150 + step * 85 + crest * crest * 150;
  const scree = smooth(30, 120, edge) * (0.1 + fbm(x / 60, y / 60, 2, 72) * 0.08);
  const face = smooth(100, 155, edge + (crest - 0.5) * 50);
  let h = (scree + face * (1 - scree)) * top;
  // 砂岩一層一層的小階梯
  const k = h / 17;
  h = lerp(h, 17 * (Math.floor(k) + smooth(0.3, 1, k - Math.floor(k))), 0.4 * smooth(0.2, 0.6, face));
  // 河的南岸到起跑直線之間是開闊的谷地
  return h * (x > RIVER[0][0] && y > riverY(x) ? smooth(-240, -1720, s) : smooth(-80, -520, s));
}

/**
 * 礦車遊樂園（mine-valley.js）的山壁：大塊圓潤的岩體，離路緣 230 以內是開闊的谷底（放得下路旁的大物件），
 * 再往外圓肩一樣鼓起來（顏色由 mine-valley.js 的 rockMaterial 照高度逐點上水平大色帶）；
 * 低頻雜訊決定哪裡是高牆、哪裡是開闊處（看得到藍天）。只有模型齊了（MINE_LOOK.toon）才用這一套。
 */
function toonWalls(track, x, y, s, far) {
  const half = track.width / 2;
  const edge = (far ? 1e3 : openDistance(track, x, y)) - half + (fbm(x / 2400, y / 2400, 1, 71) - 0.5) * 50;
  if (edge < 230) return 0;
  const mass = smooth(0.38, 0.58, fbm(x / 2200, y / 2200, 1, 33));
  const u = smooth(230, 780, edge);
  const rise = 1 - (1 - u) ** 2;
  const top = 300 + fbm(x / 2400, y / 2400, 1, 34) * 220;
  // 不做台階：地形的格子太粗，台階的邊會變成鋸齒；水平大色帶由 mine-valley.js 的 rockMaterial 逐點上色
  const h = rise * top * (0.16 + 0.84 * mass);
  return h * (x > RIVER[0][0] && y > riverY(x) ? smooth(-240, -1720, s) : smooth(-80, -520, s));
}

const flatCache = new WeakMap();

/**
 * 路旁大物件腳下的整平圓（mine-valley.js、lantern-festival.js 擺好之後登記）：[{x, y, r, h, blend?}]；圓內一律是 h，圓外 blend（沒給就是 45）以內慢慢接回原地形。
 * 不登記（模型沒齊）就完全不影響；每張賽道各自記住。
 */
export function setFlats(track, list) {
  if (list && list.length) flatCache.set(track, list);
  else flatCache.delete(track);
}

/** 目前登記的整平圓（沒有就是 null） */
export const getFlats = (track) => flatCache.get(track) ?? null;

function flatten(list, x, y, h) {
  // 圓有自己的接回寬度（blend）時，所有圓一起加權：圓內一律是自己的高度，圓外越遠越接近原地形，圓與圓之間連續、不會出現折痕
  if (list[0].blend) {
    let sum = 0;
    let weight = 0;
    let amount = 0;
    for (const f of list) {
      const gap = Math.max(0, Math.hypot(x - f.x, y - f.y) - f.r);
      if (gap >= f.blend) continue;
      const w = 1 / (1 + gap * gap);
      sum += w * f.h;
      weight += w;
      amount = Math.max(amount, 1 - smooth(0, f.blend, gap));
    }
    return amount > 0 ? lerp(h, sum / weight, amount) : h;
  }
  let best = null;
  let gap = Infinity;
  for (const f of list) {
    const near = Math.hypot(x - f.x, y - f.y) - f.r;
    if (near < gap) {
      gap = near;
      best = f;
    }
  }
  if (!best || gap >= 45) return h;
  return gap <= 0 ? best.h : lerp(best.h, h, smooth(0, 45, gap));
}

/** 河道中心線在某個 x 的 y */
function riverY(x) {
  let k = 0;
  while (k < RIVER.length - 2 && x > RIVER[k + 1][0]) k++;
  const [ax, ay] = RIVER[k];
  const [bx, by] = RIVER[k + 1];
  return lerp(ay, by, clamp01((x - ax) / (bx - ax)));
}

const isleCache = new WeakMap();

/**
 * 海灣的海岬與近處小島：位置由賽道取樣點和離路距離算出來（沒有寫死的世界座標），
 * 地形（島腳下的淺灘）和 Blender 模型（bay-scape.js）共用這一份，才不會對不上。
 * 回傳 [{x, y, r 半徑, h 露出水面多高, rot 轉向, k 亂數}]
 */
export function bayIsles(track) {
  if (track.theme.deco !== 'water') return [];
  let list = isleCache.get(track);
  if (list) return list;
  isleCache.set(track, (list = []));
  const { pts, n } = track;
  const half = track.width / 2;
  const marks = LANDMARKS.water ?? [];
  for (let k = 0; k < 420 && list.length < 7; k++) {
    const p = pts[Math.floor(rand(k, 861) * n)];
    if (p.bridge || p.tunnel) continue;
    const side = rand(k, 862) < 0.5 ? -1 : 1;
    const off = half + 420 + rand(k, 863) * 900;
    const x = p.x + p.nx * off * side;
    const y = p.y + p.ny * off * side;
    // 要在水裡，而且四周都還有水，島才不會卡在岸上
    const s = waterLine(track, x, y);
    if (s < 230) continue;
    if (trackDistance(track, x, y).d < half + 400) continue;
    if (marks.some((m) => Math.hypot(m.x - x, m.y - y) < m.r + 260)) continue;
    // 半徑受限於離岸多遠，島與島之間至少隔兩個半徑
    const r = Math.min(s * 0.62, 112 + rand(k, 864) * 150);
    if (list.some((o) => Math.hypot(o.x - x, o.y - y) < (o.r + r) * 1.5)) continue;
    list.push({ x, y, r, h: r * (0.38 + rand(k, 865) * 0.26), rot: rand(k, 866) * Math.PI * 2, k: rand(k, 867) });
  }
  return list;
}

/** 整體地勢：附近的路有多高，土地就大約多高 */
function landAt(track, x, y) {
  const found = indexOf(track);
  found.land ??= Float64Array.from(track.pts.filter((p, i) => i % 6 === 0 && !p.bridge && p.z >= 0).flatMap((p) => [p.x, p.y, p.z]));
  const { land } = found;
  let sum = 0;
  let weight = 0;
  for (let i = 0; i < land.length; i += 3) {
    const dx = land[i] - x;
    const dy = land[i + 1] - y;
    const far = dx * dx + dy * dy + 1200;
    const w = 1 / (far * Math.sqrt(far));
    sum += land[i + 2] * w;
    weight += w;
  }
  return sum / weight;
}

const STEP = 40;
const COLS = Math.ceil((WORLD.w + MARGIN * 2) / STEP) + 2;
const landCache = new WeakMap();

/** 場內的地勢算在格點上再內插，同一格只算一次 */
function lieOfLand(track, x, y) {
  const gx = (x + MARGIN) / STEP;
  const gy = (y + MARGIN) / STEP;
  if (gx < 0 || gy < 0 || x > WORLD.w + MARGIN || y > WORLD.h + MARGIN) return landAt(track, x, y);
  let grid = landCache.get(track);
  if (!grid) landCache.set(track, (grid = new Map()));
  const i = Math.floor(gx);
  const j = Math.floor(gy);
  const at = (a, b) => {
    const key = b * COLS + a;
    let v = grid.get(key);
    if (v === undefined) grid.set(key, (v = landAt(track, a * STEP - MARGIN, b * STEP - MARGIN)));
    return v;
  };
  return lerp(lerp(at(i, j), at(i + 1, j), gx - i), lerp(at(i, j + 1), at(i + 1, j + 1), gx - i), gy - j);
}

/** 沒有鋪路時的地形 */
export function naturalHeight(track, x, y) {
  const deco = track.theme.deco;
  if (deco === 'neon') return 0;
  const out = outside(x, y);
  const s = waterLine(track, x, y);
  let h = lieOfLand(track, x, y) + fbm(x / 170, y / 170, 3, 2) * (deco === 'water' ? 16 : deco === 'valley' && MINE_LOOK.toon ? 3 : deco === 'lantern' && LANTERN_LOOK.toon ? 5 : 26) - 6;
  if (deco === 'trees') {
    // 洞穴兩側的山壁
    const t = track.tunnels[0];
    const mid = track.pts[Math.floor((t.from + t.to) / 2)];
    h += smooth(840, 120, Math.hypot((x - mid.x) * 1.3, (y - mid.y) * 0.8)) * 95;
  }
  if (deco === 'valley') h += canyonWalls(track, x, y, s);
  if (deco === 'lantern' && !LANTERN_LOOK.toon) {
    h -= smooth(500, 80, Math.hypot(x - 3720, y - 1470)) * 100; // 拱橋下的山谷
    // 一階一階的梯田
    const k = Math.max(0, h) / 15;
    const f = k - Math.floor(k);
    if (h > 0) h = 15 * (Math.floor(k) + smooth(0.6, 1, f));
  }
  if (out > 80 && deco === 'trees') {
    // 森林照參考照片把尖尖的雪峰改成圓緩、覆滿樹的山丘：用一般雜訊（fbm）而不是脊狀碎形，
    // 才不會冒出尖稜；高度也壓低很多，遠看是一波一波矮丘，不是高聳入雲的山峰
    const hill = smooth(80, 1600, out) * 110 * (0.5 + fbm(x / 1200, y / 1200, 4, 44) * 1.1);
    const far = smooth(1400, 6200, out) * 300 * (0.35 + fbm(x / 2600, y / 2600, 3, 46) * 1.1);
    h += (hill + far) * smooth(40, -1200, s);
  } else if (out > 80 && deco === 'lantern' && LANTERN_LOOK.toon) {
    // 元宵燈會的遠山：圓潤低緩的大丘（不用脊狀碎形，才不會有皺褶與尖刺），遠景的圓山由 lf-hill 負責
    const low = smooth(80, 1600, out) * 90 * (0.4 + fbm(x / 1600, y / 1600, 2, 4));
    const high = smooth(1400, 5800, out) * 360 * (0.25 + fbm(x / 3000, y / 3000, 2, 6)) ** 1.3;
    h += (low + high) * smooth(40, -1200, s);
  } else if (out > 80) {
    // 場外的遠山：脊狀碎形，有主稜線和細碎的岩稜
    // 峽谷的遠景改用 Blender 的平頂台地（valley-scape.js），場外地形只留低緩的基座，不再長出尖峰
    const [low, high] = { water: [70, 420], lantern: [130, 820], valley: [70, 80] }[deco];
    const hill = smooth(80, 1600, out) * low * (0.3 + ridged(x / 1400, y / 1400, { seed: 4, octaves: 3 }) * 1.5);
    // 遠山的網格比較粗，只取到格子畫得出來的層數，才不會冒出一根根尖刺
    const peak = ridged(x / 3000, y / 3000, { seed: 6, octaves: 2, warp: 0.4 });
    h += (hill + smooth(1400, 5800, out) * high * peak ** 1.3 * 1.25) * smooth(40, -1200, s);
  }
  // 水邊往下斜
  const [bank, slope, deep] = deco === 'lantern' && LANTERN_LOOK.toon ? [190, 0.13, 26] : SHORE[deco];
  if (s > -bank) h = lerp(h, 0, smooth(-bank, 0, s));
  if (s > 0) h = -Math.min(deep, s * slope);
  // 峽谷的河是寬而淺的辮狀河：河床高低起伏，露出一塊塊沙洲，淺的地方等一下會翻白浪
  if (deco === 'valley' && s > 0) {
    h = Math.min(2.5, h + (fbm(x / 130, y / 190, 3, 88) - 0.44) * 32 + (fbm(x / 46, y / 46, 2, 89) - 0.5) * 6);
  }
  if (deco === 'water') {
    const isle = Math.hypot(x - 3120, y - 1480);
    if (isle < 170) h = Math.max(h, 9 - Math.max(0, isle - 34) * 0.55);
    // 海岬／島本身是 Blender 模型，地形只把島腳下的海底墊淺，水色才會轉成碧綠、島邊也才翻得起白浪
    for (const m of bayIsles(track)) {
      const q = Math.hypot(x - m.x, y - m.y) / m.r;
      if (q < 1.5) h = Math.max(h, lerp(-26, -3, smooth(1.5, 0.98, q)) + (fbm(x / 90, y / 90, 3, 12) - 0.5) * 7);
    }
  }
  return h;
}

/** 這個位置落在哪些路面上，回傳最低的那一段有多高；髮夾彎內側會同時很靠近高低不同的兩段路 */
function lowestRoad(track, x, y, index) {
  const { pts, n } = track;
  let low = Infinity;
  for (let k = -36; k <= 36; k++) {
    const p = pts[(index + k + n) % n];
    if (p.bridge || p.tunnel) continue;
    const dx = x - p.x;
    const dy = y - p.y;
    if (Math.abs(dy * p.nx - dx * p.ny) < 7 && Math.abs(dx * p.nx + dy * p.ny) < track.width / 2 + 2) low = Math.min(low, p.z);
  }
  return low;
}

/**
 * 峽谷的橋跨過很深的河谷：橋頭外面的地不要被拉平到路面高度，直接落到谷底
 * （其他地圖維持原本的地形）
 */
function abutment(track, index, x, y, d) {
  if (track.theme.deco !== 'valley') return d;
  const { pts, n } = track;
  const dir = pts[(index + 1) % n].bridge ? 1 : pts[(index - 1 + n) % n].bridge ? -1 : 0;
  if (!dir) return d;
  const p = pts[index];
  const along = ((x - p.x) * Math.cos(p.angle) + (y - p.y) * Math.sin(p.angle)) * dir;
  return along > 0 ? Math.max(d, track.width / 2 + 20 + along * 2.6) : d;
}

/** 在路基混合之後才整平的地標（離路只有 190 左右，不然佔地內會被路基拉出高低差） */
const FLAT_LAST = new Set(['cabin', 'greattree']);
/** 整平之後往外接回原地形的距離；離路只有 230 左右，不能像別的地標那樣用 90，否則整平的影響會蓋到路肩 */
const FLAT_EDGE = 50;

function terrainAt(track, x, y, landmarks, known, natural) {
  const half = track.width / 2;
  const { d, index, z } = known ?? groundDistance(track, x, y);
  let h = natural ?? naturalHeight(track, x, y);
  for (const m of landmarks) {
    if (m.type === 'lighthouse' || m.type === 'pavilion' || FLAT_LAST.has(m.type)) continue;
    const near = Math.hypot(x - m.x, y - m.y);
    if (near < m.r + 90) h = lerp(m.z, h, smooth(m.r, m.r + 90, near));
  }
  const bed = track.pts[index].tunnel === 'glass' ? Math.min(h, z) : z;
  h = lerp(bed, h, smooth(half + 20, half + (track.pts[index].tunnel === 'glass' ? 80 : 150), abutment(track, index, x, y, d)));
  // 橋頭的山坡削到橋面以下
  const over = trackDistance(track, x, y);
  if (track.pts[over.index].bridge && over.d < half + 60) h = Math.min(h, lerp(over.z - 6, Math.max(h, over.z), smooth(half + 14, half + 60, over.d)));
  if (d < half + 2) h = Math.min(h, lowestRoad(track, x, y, index));
  // 路邊的木屋與樹屋：佔地在路基的緩坡範圍內，最後才整平，佔地內才會真的一樣高（基座貼地）
  for (const m of landmarks) {
    if (!FLAT_LAST.has(m.type)) continue;
    const near = Math.hypot(x - m.x, y - m.y);
    if (near < m.r + FLAT_EDGE) h = lerp(m.z, h, smooth(m.r, m.r + FLAT_EDGE, near));
  }
  // 礦車遊樂園路旁大物件腳下的整平圓（離路緣至少 40，接回原地形的範圍只有 45，不會碰到路基）
  const flats = flatCache.get(track);
  if (flats) h = flatten(flats, x, y, h);
  // 路面正下方的土往下壓，才不會從柏油裡冒出來
  return h - 3.5 * smooth(half + 3, half - 14, d) - 0.25 * smooth(half + 60, half + 20, d);
}

/** 地面高度（橋面底下是橋下的地） */
export function groundHeight(track, x, y, known) {
  return terrainAt(track, x, y, trackInfo(track).landmarks, known);
}

/** 水有多深；負數代表沒有水。海底隧道露出水面的入口段要把水挖掉 */
export function waterDepth(track, x, y, natural = naturalHeight(track, x, y)) {
  const deep = WATER_LEVEL - natural;
  if (deep < -4 || track.theme.deco !== 'water') return deep;
  const near = groundDistance(track, x, y);
  if (track.pts[near.index].z > -100 && near.z < 0) return Math.min(deep, (near.d - track.width / 2 - 6) * 0.4);
  return deep;
}

/** 地面高度和水深一起算（建地形網格用，自然地形只算一次） */
export function groundSample(track, x, y, known) {
  const natural = naturalHeight(track, x, y);
  return [terrainAt(track, x, y, trackInfo(track).landmarks, known, natural), waterDepth(track, x, y, natural)];
}

/** 開出賽道時車子站的高度：在水裡只會沉到車輪一半 */
export function rideHeight(track, x, y) {
  const h = groundHeight(track, x, y);
  return h < WATER_LEVEL - 2 && naturalHeight(track, x, y) < WATER_LEVEL ? WATER_LEVEL - 2 : h;
}

/** 畫面用：某個位置腳下的高度，zHint 用來分辨橋上橋下 */
export function surfaceHeight(track, x, y, zHint) {
  const near = trackDistance(track, x, y, zHint);
  return near.d < track.width / 2 + 12 ? near.z : rideHeight(track, x, y);
}

/** 正在爬跳台斜面時要墊高多少（只影響畫面） */
export function rampLift(track, x, y, z) {
  for (const { seg } of track.jumps) {
    const p = track.pts[seg];
    if (Math.abs(p.z - z) > 24) continue;
    const dx = x - p.x;
    const dy = y - p.y;
    const along = dx * Math.cos(p.angle) + dy * Math.sin(p.angle);
    if (along < -RAMP.length || along > 0 || Math.abs(dx * p.nx + dy * p.ny) > track.width * 0.46) continue;
    return RAMP.height * (1 + along / RAMP.length);
  }
  return 0;
}

const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

const PALETTE = {
  // 海灣環道照實景照片：草坡壓低飽和度成橄欖綠，沙灘是偏灰褐的細沙，濕沙更暗，礁岩是深褐灰
  water: { a: hex('#6b8a4a'), b: hex('#8aa05c'), c: hex('#a3a472'), edge: hex('#8a8070'), sand: hex('#b0aa9c'), wet: hex('#767567'), rock: hex('#8a8276') },
  trees: { a: hex('#476b2c'), b: hex('#6a8a3a'), c: hex('#6b5a36'), edge: hex('#77613f'), sand: hex('#8f7a52'), wet: hex('#574a30'), rock: hex('#7d7b75') },
  neon: { a: hex('#4a4d66'), b: hex('#575a76'), c: hex('#43465c'), edge: hex('#5e6180'), sand: hex('#343649'), wet: hex('#343649'), rock: hex('#4a4d66') },
  lantern: { a: hex('#4d7a45'), b: hex('#6b9150'), c: hex('#7d8a4e'), edge: hex('#8f8574'), sand: hex('#8c8470'), wet: hex('#4a4a40'), rock: hex('#86796a') },
  valley: { a: hex('#7a7c44'), b: hex('#98904f'), c: hex('#a3673f'), edge: hex('#a27a55'), sand: hex('#d6bb8c'), wet: hex('#6a5236'), rock: hex('#b0613d') },
};

/** 岩壁的顏色（sRGB 0~255），地面的 PBR 材質用 */
export const rockColor = (track) => (PALETTE[track.theme.deco] ?? PALETTE.water).rock;

/** 砂岩的岩層：每一層的顏色（由下往上循環，sRGB 0~255） */
export const STRATA = ['#b4643f', '#c0744b', '#a85a3b', '#c88c62', '#b46843', '#cfa077', '#a2553a', '#bd7a51'].map(hex);

/** 某個高度的砂岩顏色：每層厚薄不一，層與層之間有點起伏，不會是死板的水平線 */
export function strataColor(x, y, h) {
  const k = (h + (fbm(x / 400, y / 400, 2, 77) - 0.5) * 40) / 15 + Math.sin(h * 0.061) * 0.35;
  const i = Math.floor(k);
  const a = STRATA[((i % STRATA.length) + STRATA.length) % STRATA.length];
  const b = STRATA[(((i + 1) % STRATA.length) + STRATA.length) % STRATA.length];
  return mix(a, b, smooth(0.78, 1, k - i));
}
const HAZE = hex('#bfd5df'); // 森林遠山的空氣透視霧色，取自參考照片裡透過樹冠縫隙看到的天空色
const GRAVEL = hex('#c2ae86');
// 天燈山城的遠山照參考照片（石巷＋山坡霧氣）做三層空氣透視：近層墨綠灰調亮、中層偏藍灰、最遠層幾乎被霧吃掉
const LANTERN_RIDGE = [hex('#56624a'), hex('#7f8da0'), hex('#d8dde6')];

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
  c = mix(c, p.edge, smooth(info.half + 40, info.half + 6, d + (small - 0.5) * 26) * 0.85);
  if (deco === 'neon') return c;
  // 急彎外側的碎石緩衝區
  const bend = info.corner[index];
  if (Math.abs(bend) > 0.35 && deco !== 'lantern') {
    const q = track.pts[index];
    const side = Math.sign((x - q.x) * q.nx + (y - q.y) * q.ny);
    if (side === -Math.sign(bend)) {
      const zone = smooth(info.half + 100, info.half + 74, d + (small - 0.5) * 30) * smooth(0.35, 0.95, Math.abs(bend));
      c = mix(c, GRAVEL, zone * 0.92);
    }
  }
  const s = waterLine(track, x, y);
  const beach = deco === 'water' ? smooth(-300, -170, s + (small - 0.5) * 34) * smooth(34, 18, h)
    : smooth(deco === 'valley' ? -184 : -92, -44, s + (small - 0.5) * 20) * smooth(22, 12, h);
  c = mix(c, p.sand, beach);
  if (h < 0) c = mix(c, p.wet, smooth(0, -5, h) * 0.8);
  c = mix(c, deco === 'valley' ? strataColor(x, y, h) : p.rock, smooth(0.5, 0.95, slope));
  // 森林的遠山照參考照片不再積雪，改成越遠越淡的藍綠霧氣（空氣透視），近處完全不受影響
  if (deco === 'trees') {
    const out = outside(x, y);
    if (out > 80) c = mix(c, HAZE, smooth(400, 2600, out) * 0.6);
  }
  // 天燈山城的遠山照參考照片做「近深遠淺」的三層空氣透視，一層比一層更淡更藍，不是單一灰白色塊
  if (deco === 'lantern') {
    const out = outside(x, y);
    if (out > 80) {
      c = mix(c, LANTERN_RIDGE[0], smooth(80, 700, out) * 0.5);
      c = mix(c, LANTERN_RIDGE[1], smooth(700, 2000, out) * 0.6);
      c = mix(c, LANTERN_RIDGE[2], smooth(2000, 4800, out) * 0.8);
    }
  }
  return c;
}

/** 固定的散布點，避開賽道、地標和水 */
export function scatter(track, { seed, count, clear, box = [0, 0, WORLD.w, WORLD.h], inWater = false, dry = 14, test }) {
  const out = [];
  const info = trackInfo(track);
  // 森林：樹以外的散布點（灌木、石頭、花、林間木屋、磨坊）也不長進地標建築，並讓開正面朝來車的視線扇形
  const buildings = track.theme.deco === 'trees' ? landmarkSites(track).filter((b) => b.reach) : [];
  for (let i = 0; i < count; i++) {
    const x = lerp(box[0], box[2], rand(i, seed));
    const y = lerp(box[1], box[3], rand(i, seed + 1));
    const near = trackDistance(track, x, y);
    if (near.d < info.half + clear) continue;
    if (info.landmarks.some((m) => Math.hypot(m.x - x, m.y - y) < m.r + 14)) continue;
    if (buildings.length && blockedByBuilding(buildings, { x, y, r: 0 })) continue;
    const s = waterLine(track, x, y);
    if (inWater ? s < 60 : s > -dry) continue;
    const p = { x, y, d: near.d, s, k: rand(i, seed + 2), index: near.index, i };
    if (test && !test(p)) continue;
    out.push(p);
  }
  return out;
}

/** 天然地形的陡峭程度：前後左右各 9 單位的高低差 */
export const steepness = (track, x, y) => Math.hypot(naturalHeight(track, x + 9, y) - naturalHeight(track, x - 9, y), naturalHeight(track, x, y + 9) - naturalHeight(track, x, y - 9));

const TREES = { water: 550, trees: 1800, lantern: 1100, valley: 1300 };

/** 場內的樹（2D 與 3D 共用）；kind 是樹種：pine 針葉、leaf 闊葉、palm 棕櫚、cherry 櫻花 */
export function treePositions(track) {
  const deco = track.theme.deco;
  if (!TREES[deco]) return [];
  // 峽谷的樹只長在緩坡和台地上，不會插在峭壁上
  const gentle = deco === 'valley' ? (p) => steepness(track, p.x, p.y) < 14 : undefined;
  const sites = deco === 'trees' ? forestSites(track) : [];  // 森林：樹不長進房子，也不擋房子正面朝路的視線（2D 地圖與 3D 共用）
  const { half } = trackInfo(track);
  const pick = (p) => (p.d < half + 305 || rand(p.i, 304) < 0.42) && (!gentle || gentle(p));
  // 海灣的樹離水線至少 90，照片裡的沙灘上是空的，樹都長在後面的沙丘與海岬上
  return scatter(track, { seed: 300, count: TREES[deco] * 2, clear: 42, dry: deco === 'water' ? 90 : 14, test: pick }).slice(0, TREES[deco]).map((p, i) => {
    const k = rand(i, 303);
    // 海灣照參考照片：靠海那一帶是棕櫚與低矮灌木（pine 這格在 foliage.js 的 LOOK.water 換成了灌木），
    // 內陸才有矮闊葉樹，不再是整排規則的椰子樹
    const kind = deco === 'trees' ? (k > 0.28 ? 'pine' : 'leaf')
      : deco === 'lantern' ? (k > 0.42 ? 'cherry' : 'pine')
        : deco === 'valley' ? (k > 0.16 ? 'pine' : 'leaf')
        : p.s > -260 ? (k > 0.52 ? 'palm' : 'pine') : (k > 0.62 ? 'leaf' : 'pine');
    return { x: p.x, y: p.y, r: 13 + p.k * 13, kind };
  }).filter((t) => !sites.length || !blockedByBuilding(sites, t));
}
