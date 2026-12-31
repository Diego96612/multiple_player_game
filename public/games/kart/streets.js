// 城市街廓：用決定性亂數切出路網、街廓和地塊（純計算，Node 測試也能跑）
// 整座城的棋盤路網轉 43 度，剛好和 8 字賽道的兩條斜線平行：高架橋下是林蔭大道，地面斜線就是其中一條街
import { WORLD } from './tracks.js';
import { fbm, groundDistance, groundHeight, outside, rand, smooth, trackDistance, trackInfo } from './terrain.js';
import { chain, material } from './materials.js';
import { animate, pick } from './parts.js';
import { streetTrees } from './foliage.js';
import { PODIUM_CLEAR, PODIUM_SITES } from './sites.js';
import { NM, nightMarketNear } from './night-market.js';

/** 路網的方向與原點：u 沿高架橋方向、v 沿地面斜線方向 */
export const GRID = Object.freeze({ angle: 0.751, u0: 3996, v0: -750, reach: 1700 });
const C = Math.cos(GRID.angle);
const S = Math.sin(GRID.angle);
/** 世界座標 → 路網座標 */
export const toGrid = (x, y) => [x * C + y * S, -x * S + y * C];
/** 路網座標 → 世界座標 */
export const toWorld = (u, v) => [u * C - v * S, u * S + v * C];

/**
 * 道路斷面（車長約 30、一層樓約 30）：每個方向幾線道、車道寬、中央分隔島、路邊停車、人行道
 * boulevard 是高架橋下的大道，橋墩落在分隔島上
 */
export const ROADS = Object.freeze({
  boulevard: { lanes: 2, lane: 26, median: 56, park: 0, walk: 34 },
  avenue: { lanes: 2, lane: 26, median: 16, park: 0, walk: 40 },
  street: { lanes: 1, lane: 28, park: 22, median: 0, walk: 30 },
});
/** 路緣到中心線的距離 */
export const halfWidth = (r) => r.median / 2 + r.lanes * r.lane + r.park;

/** 夜裡牆面、地面的亮度（環境光很強，原色直接用會像白天） */
export const NIGHT = 0.8;
/** 人行道、草地墊高多少（路緣石高度） */
export const CURB = 1.6;
const FAR = 1120; // 離場地這麼遠一定碰不到賽道，不用逐點檢查
const NEAR = 1800; // 這個距離以內記下離賽道多遠，決定要不要做細緻模型
const STEP = 16;

/** 賽道中心線的環繞數：8 字的左右兩圈正負相反，用來判斷在哪一圈裡面 */
function winding(pts, x, y) {
  let w = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const cross = (b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y);
    if (a.y <= y) {
      if (b.y > y && cross > 0) w++;
    } else if (b.y <= y && cross < 0) w--;
  }
  return w;
}

/** 一條方向的路線位置：每 400～520 一條，每三條一條大道 */
function gridLines(origin, lo, hi, seed, first) {
  const out = [{ at: origin, kind: first }];
  for (const dir of [1, -1]) {
    let at = origin;
    for (let k = 1; ; k++) {
      at += dir * (400 + Math.floor(rand(k * 2 + (dir > 0 ? 0 : 1), seed) * 13) * 10);
      if (at < lo || at > hi) break;
      out.push({ at, kind: k % 3 === 0 ? 'avenue' : 'street' });
    }
  }
  return out.sort((a, b) => a.at - b.at).map((l) => ({ ...l, road: ROADS[l.kind], hw: halfWidth(ROADS[l.kind]) }));
}

/** 市中心：[x, y, 影響半徑]，摩天樓集中在場地外圍，從賽道上看得到天際線 */
const CORES = [[3000, -1500, 3400], [8000, 2000, 3000], [3600, 5200, 2800], [-1600, 1400, 2600]];

/** 每個位置的開發強度 0～1（越高樓越高） */
export function density(x, y) {
  let d = 0;
  for (const [cx, cy, r] of CORES) d = Math.max(d, smooth(r, r * 0.25, Math.hypot(x - cx, y - cy)));
  d += (fbm(x / 700, y / 700, 3, 77) - 0.5) * 0.45;
  if (outside(x, y) === 0) d = Math.min(d, 0.5); // 場內只蓋中高樓
  return Math.max(0, Math.min(1, d));
}

/** 地塊依區域挑建築類型：[類型, 權重, 最短邊] */
const KINDS = {
  core: [['tower', 44, 150], ['round', 12, 160], ['office', 20, 110], ['hotel', 10, 170], ['construction', 6, 140], ['parking', 4, 120], ['residential', 4, 120]],
  commercial: [['office', 28, 110], ['tower', 12, 150], ['hotel', 10, 170], ['residential', 24, 110], ['parking', 9, 120], ['construction', 7, 140], ['shops', 10, 60]],
  residential: [['residential', 52, 110], ['shops', 34, 60], ['parking', 4, 120], ['construction', 5, 140], ['office', 5, 110]],
};

function chooseKind(zone, w, d, id) {
  const fits = KINDS[zone].filter(([, , min]) => Math.min(w, d) >= min);
  if (!fits.length) return 'shops';
  let k = rand(id, 611) * fits.reduce((s, f) => s + f[1], 0);
  for (const [kind, weight] of fits) {
    k -= weight;
    if (k < 0) return kind;
  }
  return fits[fits.length - 1][0];
}

/** 把長度切成 n 段，每段長短略有不同 */
function cuts(from, to, n, id, seed) {
  const w = Array.from({ length: n }, (_, i) => 0.75 + rand(id * 7 + i, seed) * 0.5);
  const sum = w.reduce((a, b) => a + b, 0);
  const out = [from];
  let at = from;
  for (const k of w) out.push((at += ((to - from) * k) / sum));
  out[n] = to;
  return out;
}

const cache = new WeakMap();
const cacheMarket = new WeakMap(); // 夜市模型有載到時的版本（兩旁清空）
/** 夜市那一段離中心線這麼遠以內不蓋建築 */
const MARKET_CLEAR = 780;
/** 這個點在夜市範圍內：離這一段夠近，而且最近的賽道取樣點本身就在 950～1300（別段路旁邊的東西不動） */
const inMarketZone = (track, x, y) => nightMarketNear(track, x, y, MARKET_CLEAR) && ((i) => i >= NM.from && i <= NM.to)(trackDistance(track, x, y).index);

/**
 * 整座城的配置（同一條賽道只算一次）
 * @returns {{lines:{u:any[],v:any[]}, segments:any[], crossings:any[], pieces:any[], lots:any[], parkSign:number}}
 *   segments 每段路：axis 'u' 表示沿 v 方向延伸（u 固定）；type 為 road（車道）、path（步道）
 *   pieces 街廓墊高的人行道與草地；lots 建築地塊，u0~u1、v0~v1 為路網座標，dist 為離賽道多遠
 */
export function cityPlan(track, market = false) {
  let plan = cache.get(track);
  if (plan && market) return marketPlan(track, plan);
  if (plan) return plan;
  const { half, landmarks } = trackInfo(track);
  const { pts } = track;
  const wheel = landmarks.find((m) => m.type === 'wheel');
  const parkSign = wheel ? winding(pts, wheel.x, wheel.y) : 99;
  const inPark = (x, y) => outside(x, y) === 0 && winding(pts, x, y) === parkSign;
  // 這張地圖的地是平的，只有賽道旁的路基和地標附近才要真的算高度
  const flat = (x, y, g) => g.d > half + 170 || Math.abs(groundHeight(track, x, y, g)) < 0.8;
  const hitsLandmark = (x, y, pad) => landmarks.some((m) => Math.hypot(m.x - x, m.y - y) < m.r + pad);

  /** 車道上的點：離地面賽道夠遠、地是平的、高架橋夠高，而且橋墩只能落在分隔島 */
  const roadOk = (x, y, across, median) => {
    if (outside(x, y) > FAR) return true;
    const g = groundDistance(track, x, y);
    if (g.d < half + 34 || !flat(x, y, g) || hitsLandmark(x, y, 12)) return false;
    const t = trackDistance(track, x, y);
    const p = pts[t.index];
    if (p.bridge && t.d < half + 14) {
      if (p.z - 17 < 44) return false;
      if (t.d < 20 && Math.abs(across) > median / 2 - 2) return false;
    }
    return true;
  };
  /** 墊高的人行道或草地：只要離地面賽道夠遠、地是平的 */
  const slabOk = (x, y) => {
    if (outside(x, y) > FAR) return true;
    const g = groundDistance(track, x, y);
    return g.d >= half + 34 && flat(x, y, g) && !hitsLandmark(x, y, 8);
  };
  /** 建築：離賽道（含高架橋）更遠，不擋住路面 */
  const lotOk = (x, y) => {
    if (outside(x, y) > FAR) return true;
    const g = groundDistance(track, x, y);
    if (g.d < half + 92 || !flat(x, y, g) || hitsLandmark(x, y, 24)) return false;
    const t = trackDistance(track, x, y);
    return t.d >= half + (pts[t.index].bridge ? 60 : 92);
  };
  /** 長方形（路網座標）裡每隔 STEP 取一點都通過檢查；across 給的是相對中心線的橫向位移 */
  /** 離賽道多遠（很遠的就不算了） */
  const distOf = (x, y) => (outside(x, y) < NEAR ? trackDistance(track, x, y).d : Infinity);
  const rectOk = (u0, u1, v0, v1, ok, acrossOf = () => 0) => {
    const nu = Math.max(1, Math.ceil((u1 - u0) / STEP));
    const nv = Math.max(1, Math.ceil((v1 - v0) / STEP));
    const [cx, cy] = toWorld((u0 + u1) / 2, (v0 + v1) / 2);
    if (outside(cx, cy) > FAR + Math.hypot(u1 - u0, v1 - v0)) return true;
    for (let i = 0; i <= nu; i++) {
      for (let j = 0; j <= nv; j++) {
        const u = u0 + ((u1 - u0) * i) / nu;
        const v = v0 + ((v1 - v0) * j) / nv;
        const [x, y] = toWorld(u, v);
        if (!ok(x, y, acrossOf(u, v))) return false;
      }
    }
    return true;
  };

  // 路線：涵蓋場地外圍 reach 的範圍
  const corners = [[-GRID.reach, -GRID.reach], [WORLD.w + GRID.reach, -GRID.reach], [-GRID.reach, WORLD.h + GRID.reach], [WORLD.w + GRID.reach, WORLD.h + GRID.reach]].map(([x, y]) => toGrid(x, y));
  const range = (k) => [Math.min(...corners.map((c) => c[k])), Math.max(...corners.map((c) => c[k]))];
  const U = gridLines(GRID.u0, ...range(0), 401, 'avenue');
  const V = gridLines(GRID.v0, ...range(1), 402, 'boulevard');
  const inReach = (u, v) => {
    const [x, y] = toWorld(u, v);
    return outside(x, y) < GRID.reach;
  };

  // 每段路：相鄰兩個路口之間
  const segments = [];
  const lineSegments = (axis, lines, cross) => {
    lines.forEach((line, li) => {
      for (let k = 0; k + 1 < cross.length; k++) {
        const a = cross[k];
        const b = cross[k + 1];
        const from = a.at + a.hw;
        const to = b.at - b.hw;
        const mid = (a.at + b.at) / 2;
        const [mx, my] = axis === 'u' ? toWorld(line.at, mid) : toWorld(mid, line.at);
        if (!inReach(...(axis === 'u' ? [line.at, mid] : [mid, line.at]))) continue;
        const reach = line.hw + line.road.walk;
        const box = axis === 'u' ? [line.at - reach, line.at + reach, from, to] : [from, to, line.at - reach, line.at + reach];
        const across = axis === 'u' ? (u) => u - line.at : (u, v) => v - line.at;
        const roadTest = (x, y, sv) => roadOk(x, y, sv, line.road.median);
        const slice = (p0, p1) => (axis === 'u' ? [box[0], box[1], p0, p1] : [p0, p1, box[2], box[3]]);
        const base = { axis, line: li, k, at: line.at, kind: line.kind, road: line.road, hw: line.hw };
        if (inPark(mx, my) && line.kind !== 'boulevard') {
          if (rectOk(...box, slabOk)) segments.push({ ...base, from, to, type: 'path', open: [true, true] });
        } else if (rectOk(...box, roadTest, across)) {
          segments.push({ ...base, from, to, type: 'road', open: [true, true] });
        } else {
          // 碰到賽道：從比較長的那一頭留下一段死巷，其餘能走的當步道
          const n = Math.max(1, Math.round((to - from) / 24));
          const step = (to - from) / n;
          const good = Array.from({ length: n }, (_, q) => rectOk(...slice(from + q * step, from + (q + 1) * step), roadTest, across));
          let head = 0;
          while (head < n && good[head]) head++;
          let tail = 0;
          while (tail < n && good[n - 1 - tail]) tail++;
          const keep = Math.max(head, tail) * step;
          if (keep >= 90) {
            const part = head >= tail ? { from, to: from + keep, open: [true, false] } : { from: to - keep, to, open: [false, true] };
            segments.push({ ...base, ...part, type: 'road' });
          } else if (rectOk(...box, slabOk)) segments.push({ ...base, from, to, type: 'path', open: [true, true] });
        }
      }
    });
  };
  lineSegments('u', U, V);
  lineSegments('v', V, U);

  // 路口：至少接一段路
  const crossings = [];
  const segAt = new Map(segments.map((g) => [`${g.axis}${g.line}:${g.k}`, g]));
  for (let i = 0; i < U.length; i++) {
    for (let j = 0; j < V.length; j++) {
      const legs = [[`u${i}:${j - 1}`, 1], [`u${i}:${j}`, 0], [`v${j}:${i - 1}`, 1], [`v${j}:${i}`, 0]].map(([key, end]) => segAt.get(key)?.open[end] && segAt.get(key)).filter(Boolean);
      if (!legs.length) continue;
      const box = [U[i].at - U[i].hw, U[i].at + U[i].hw, V[j].at - V[j].hw, V[j].at + V[j].hw];
      const roads = legs.filter((g) => g.type === 'road');
      const median = V[j].road.median;
      let type = null;
      if (roads.length && rectOk(...box, (x, y, s) => roadOk(x, y, s, median), (u, v) => v - V[j].at)) type = 'road';
      else if (rectOk(...box, slabOk)) type = 'path';
      if (type) crossings.push({ u: U[i].at, v: V[j].at, du: U[i].hw, dv: V[j].hw, type, legs: roads.length, iu: i, iv: j });
    }
  }

  // 街廓：兩兩路線之間，含人行道；碰到賽道的部分一半一半切掉
  const pieces = [];
  const lots = [];
  let lotId = 0;
  for (let i = 0; i + 1 < U.length; i++) {
    for (let j = 0; j + 1 < V.length; j++) {
      const block = [U[i].at + U[i].hw, U[i + 1].at - U[i + 1].hw, V[j].at + V[j].hw, V[j + 1].at - V[j + 1].hw];
      const cu = (block[0] + block[1]) / 2;
      const cv = (block[2] + block[3]) / 2;
      if (!inReach(cu, cv)) continue;
      const [bx, by] = toWorld(cu, cv);
      const park = inPark(bx, by);
      const id = i * 1000 + j;
      const carve = (r, depth) => {
        if (rectOk(...r, slabOk)) {
          pieces.push({ u0: r[0], u1: r[1], v0: r[2], v1: r[3], park, block: id });
          return;
        }
        const wu = r[1] - r[0];
        const wv = r[3] - r[2];
        if (Math.max(wu, wv) < 50 || depth > 7) return;
        if (wu >= wv) {
          const m = (r[0] + r[1]) / 2;
          carve([r[0], m, r[2], r[3]], depth + 1);
          carve([m, r[1], r[2], r[3]], depth + 1);
        } else {
          const m = (r[2] + r[3]) / 2;
          carve([r[0], r[1], r[2], m], depth + 1);
          carve([r[0], r[1], m, r[3]], depth + 1);
        }
      };
      carve(block, 0);
      if (park) continue;
      // 地塊：扣掉四周的人行道
      const inner = [block[0] + U[i].road.walk, block[1] - U[i + 1].road.walk, block[2] + V[j].road.walk, block[3] - V[j + 1].road.walk];
      const zone = density(bx, by) > 0.58 ? 'core' : density(bx, by) > 0.34 ? 'commercial' : 'residential';
      for (const r of subdivide(inner, zone, id)) {
        const [x, y] = toWorld((r[0] + r[1]) / 2, (r[2] + r[3]) / 2);
        const w = r[1] - r[0];
        const d = r[3] - r[2];
        const lid = lotId++;
        const kind = r[4] ?? chooseKind(zone, w, d, id * 31 + lid);
        if (!rectOk(r[0], r[1], r[2], r[3], lotOk)) {
          // 碰到賽道的地塊切小，能蓋的部分蓋小一點的樓，剩下的當廣場
          for (const part of shrink(r, lotOk, rectOk)) {
            const [px, py] = toWorld((part[0] + part[1]) / 2, (part[2] + part[3]) / 2);
            const pid = lotId++;
            const ok = part[4];
            const pk = ok ? r[4] ?? chooseKind(zone === 'core' ? 'commercial' : zone, part[1] - part[0], part[3] - part[2], id * 31 + pid) : 'plaza';
            lots.push({ id: pid, u0: part[0], u1: part[1], v0: part[2], v1: part[3], x: px, y: py, zone, kind: pk, dist: distOf(px, py), faces: edgesOf(part, inner), density: ok ? density(px, py) : 0 });
          }
          continue;
        }
        lots.push({ id: lid, u0: r[0], u1: r[1], v0: r[2], v1: r[3], x, y, zone, kind, dist: distOf(x, y), faces: edgesOf(r, inner), density: density(x, y) });
      }
    }
  }
  plan = { lines: { u: U, v: V }, segments, crossings, pieces, lots, parkSign, market: false };
  cache.set(track, plan);
  return market ? marketPlan(track, plan) : plan;
}

/** 夜市那一段兩旁不蓋公寓：範圍寬到跟車鏡頭看不到灰暗的樓擋在旁邊。事後從原計畫濾掉，其他地方的亂數與配置完全不變 */
function marketPlan(track, plan) {
  let m = cacheMarket.get(track);
  if (!m) {
    m = { ...plan, lots: plan.lots.filter((l) => !inMarketZone(track, l.x, l.y)), market: true };
    cacheMarket.set(track, m);
  }
  return m;
}

/**
 * 把街廓內部切成地塊：市中心一兩塊大基地，住宅區沿街先排一列店面街屋
 * @returns {Array<[number,number,number,number,string?]>}
 */
function subdivide([u0, u1, v0, v1], zone, id) {
  const out = [];
  const wu = u1 - u0;
  const wv = v1 - v0;
  if (wu < 50 || wv < 50) return out;
  const alongU = wu >= wv;
  const long = alongU ? wu : wv;
  const short = alongU ? wv : wu;
  const put = (a0, a1, b0, b1, kind) => out.push(alongU ? [a0, a1, b0, b1, kind] : [b0, b1, a0, a1, kind]);
  const [a0, a1, b0, b1] = alongU ? [u0, u1, v0, v1] : [v0, v1, u0, u1];
  let lo = b0;
  let hi = b1;
  // 住宅與商業區：長邊沿街先切出一列店面街屋（騎樓）
  if (zone !== 'core' && short > 250 && rand(id, 621) < (zone === 'residential' ? 0.85 : 0.4)) {
    const depth = 92 + rand(id, 622) * 26;
    put(a0, a1, b0, b0 + depth, 'shops');
    lo = b0 + depth;
    if (short - depth > 250 && rand(id, 623) < 0.6) {
      put(a0, a1, b1 - depth, b1, 'shops');
      hi = b1 - depth;
    }
  }
  const target = { core: 300, commercial: 220, residential: 180 }[zone];
  const n = Math.max(1, Math.round(long / (target * (0.8 + rand(id, 624) * 0.5))));
  const at = cuts(a0, a1, n, id, 625);
  const rows = zone !== 'core' && hi - lo > 300 ? 2 : 1;
  for (let k = 0; k < n; k++) {
    for (let r = 0; r < rows; r++) put(at[k], at[k + 1], lo + ((hi - lo) * r) / rows, lo + ((hi - lo) * (r + 1)) / rows);
  }
  return out;
}

/** 臨路的邊（u0、u1、v0、v1 四邊）：店面、陽台、招牌朝這幾面 */
const edgesOf = (r, inner) => [r[0] - inner[0] < 1, inner[1] - r[1] < 1, r[2] - inner[2] < 1, inner[3] - r[3] < 1];

/** 碰到賽道的地塊對半切，直到每塊都能蓋（第 5 欄 true）或小到只能當廣場（false） */
function shrink(r, ok, rectOk, depth = 0) {
  if (depth > 0 && rectOk(r[0], r[1], r[2], r[3], ok)) return [[...r.slice(0, 4), true]];
  const wu = r[1] - r[0];
  const wv = r[3] - r[2];
  if (Math.max(wu, wv) < 140 || depth > 4) return [[...r.slice(0, 4), false]];
  const halves = wu >= wv ? [[r[0], (r[0] + r[1]) / 2, r[2], r[3]], [(r[0] + r[1]) / 2, r[1], r[2], r[3]]] : [[r[0], r[1], r[2], (r[2] + r[3]) / 2], [r[0], r[1], (r[2] + r[3]) / 2, r[3]]];
  return halves.flatMap((h) => shrink(h, ok, rectOk, depth + 1));
}

/** 長方形（路網座標）四個角的世界座標 */
export function corners(u0, u1, v0, v1) {
  return [toWorld(u0, v0), toWorld(u1, v0), toWorld(u1, v1), toWorld(u0, v1)];
}

/**
 * 快速拼幾何：方塊、四邊形、圓柱直接寫進陣列，顏色寫進頂點（比一個個建 Geometry 再合併快很多）
 * 方塊預設沿著路網方向擺
 */
export class Mesher {
  /** @param {number} [shade] 所有顏色乘上的亮度（夜景的牆面、地面要暗一點） */
  constructor(THREE, shade = 1) {
    this.THREE = THREE;
    this.shade = shade;
    this.pos = [];
    this.nor = [];
    this.col = [];
    this.uv = null;
    this.idx = [];
    this.tints = new Map();
  }

  rgb(hex) {
    let c = this.tints.get(hex);
    if (!c) this.tints.set(hex, (c = new this.THREE.Color(hex).multiplyScalar(this.shade).toArray()));
    return c;
  }

  vert(x, y, z, nx, ny, nz, c) {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.col.push(c[0], c[1], c[2]);
    return this.pos.length / 3 - 1;
  }

  /** 四個角（逆時針）組成的面；法線由前三點算出 */
  quad(a, b, c, d, color, uv) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    const rgb = this.rgb(color);
    const i = this.vert(...a, nx, ny, nz, rgb);
    this.vert(...b, nx, ny, nz, rgb);
    this.vert(...c, nx, ny, nz, rgb);
    this.vert(...d, nx, ny, nz, rgb);
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    if (uv) (this.uv ??= []).push(...uv);
  }

  /**
   * 方塊：中心 (x, z)、底部高度 y0；本地 x 軸朝 (ax, az)
   * @param {boolean} [bottom] 要不要底面（懸空的東西才需要）
   */
  box(x, y0, z, w, h, d, color, ax = C, az = S, bottom = false) {
    const hw = w / 2;
    const hd = d / 2;
    const y1 = y0 + h;
    const at = (lx, y, lz) => [x + lx * ax - lz * az, y, z + lx * az + lz * ax];
    const p = [at(-hw, 0, -hd), at(hw, 0, -hd), at(hw, 0, hd), at(-hw, 0, hd)];
    const lo = p.map(([px, , pz]) => [px, y0, pz]);
    const hi = p.map(([px, , pz]) => [px, y1, pz]);
    this.quad(lo[2], lo[1], hi[1], hi[2], color);
    this.quad(lo[0], lo[3], hi[3], hi[0], color);
    this.quad(lo[3], lo[2], hi[2], hi[3], color);
    this.quad(lo[1], lo[0], hi[0], hi[1], color);
    this.quad(hi[3], hi[2], hi[1], hi[0], color);
    if (bottom) this.quad(lo[0], lo[1], lo[2], lo[3], color);
  }

  /** 任意方向的方形桿件：從 p0 到 p1，截面 t × t */
  beam(p0, p1, t, color) {
    const d = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    const len = Math.hypot(...d) || 1;
    const f = d.map((v) => v / len);
    const ref = Math.abs(f[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let a = [f[1] * ref[2] - f[2] * ref[1], f[2] * ref[0] - f[0] * ref[2], f[0] * ref[1] - f[1] * ref[0]];
    const al = Math.hypot(...a);
    a = a.map((v) => (v / al) * (t / 2));
    const b = [f[1] * a[2] - f[2] * a[1], f[2] * a[0] - f[0] * a[2], f[0] * a[1] - f[1] * a[0]];
    const at = (p, sa, sb) => [p[0] + a[0] * sa + b[0] * sb, p[1] + a[1] * sa + b[1] * sb, p[2] + a[2] * sa + b[2] * sb];
    const ring = (p) => [at(p, 1, 1), at(p, -1, 1), at(p, -1, -1), at(p, 1, -1)];
    const r0 = ring(p0);
    const r1 = ring(p1);
    for (let k = 0; k < 4; k++) {
      const j = (k + 1) % 4;
      this.quad(r0[k], r0[j], r1[j], r1[k], color);
    }
  }

  /** 路網座標的方塊：u、v 是中心 */
  gbox(u, v, y0, du, dv, h, color, bottom = false) {
    const [x, z] = toWorld(u, v);
    this.box(x, y0, z, du, h, dv, color, C, S, bottom);
  }

  /** 直立圓柱（可上下不同粗），top 為 false 時不封頂 */
  cylinder(x, y0, z, r0, r1, h, seg, color, top = true) {
    const rgb = this.rgb(color);
    const base = this.pos.length / 3;
    const slope = (r0 - r1) / h;
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      const cx = Math.cos(a);
      const cz = Math.sin(a);
      const n = Math.hypot(1, slope);
      this.vert(x + cx * r0, y0, z + cz * r0, cx / n, slope / n, cz / n, rgb);
      this.vert(x + cx * r1, y0 + h, z + cz * r1, cx / n, slope / n, cz / n, rgb);
    }
    for (let k = 0; k < seg; k++) {
      const i = base + k * 2;
      this.idx.push(i, i + 1, i + 3, i, i + 3, i + 2);
    }
    if (top && r1 > 0) {
      const c = this.vert(x, y0 + h, z, 0, 1, 0, rgb);
      const ring = this.pos.length / 3;
      for (let k = 0; k <= seg; k++) {
        const a = (k / seg) * Math.PI * 2;
        this.vert(x + Math.cos(a) * r1, y0 + h, z + Math.sin(a) * r1, 0, 1, 0, rgb);
      }
      for (let k = 0; k < seg; k++) this.idx.push(c, ring + k + 1, ring + k);
    }
  }

  get empty() {
    return this.idx.length === 0;
  }

  geometry() {
    const { THREE } = this;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }

  /** 做成網格加進群組（沒有東西就不加） */
  mesh(group, mat, name, shadow = true) {
    if (this.empty) return null;
    const m = new this.THREE.Mesh(this.geometry(), mat);
    m.name = name;
    m.castShadow = shadow;
    m.receiveShadow = true;
    group.add(m);
    return m;
  }
}

/**
 * 夜景：這張地圖的環境光很強，城市的牆面、地面只吃一部分，窗光、路燈才顯得出來。
 * 月光（平行光）也要一起壓，不然混凝土樓板、人行道會被打成畫面裡最亮的一片灰
 */
export function dusk(mat) {
  if (mat.userData.dusk) return mat;
  mat.userData.dusk = true;
  return chain(mat, 'dusk', (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      reflectedLight.indirectDiffuse *= 0.34;
      reflectedLight.directDiffuse *= 0.5;
      reflectedLight.directSpecular *= 0.5;`);
  });
}

/** 取得共用材質，並套上夜景的環境光 */
export function surface(ctx, kind, o) {
  return dusk(material(ctx, kind, o));
}

/** 一段路上的點：along 沿路（路網座標的絕對值）、across 往行車方向右手邊為正 */
export function roadPoint(seg, along, across) {
  return seg.axis === 'u' ? toWorld(seg.at - across, along) : toWorld(along, seg.at + across);
}
/** 一段路往 along 增加的方向（世界座標） */
const heading = (seg) => (seg.axis === 'u' ? [-S, C] : [C, S]);
/** 讓本地 +x 朝向 (dx, dz) 的旋轉角 */
const yaw = (dx, dz) => Math.atan2(-dz, dx);

// 柏油上的標線：雙黃線、車道虛線、路邊停車格、斑馬線、停止線
const MARKINGS = `
  #include <color_fragment>
  {
    float x = vRoad.x;
    float y = vRoad.y;
    float len = vRoad.z;
    float flags = vRoad.w;
    float fx = fwidth( x ) + 0.002;
    float fy = fwidth( y ) + 0.002;
    float white = 0.0;
    float yellow = 0.0;
    if ( flags < 3.5 ) {
      float lanes = vLanes.x;
      float lane = vLanes.y;
      float med = vLanes.z * 0.5;
      float park = vLanes.w;
      float ax = abs( x );
      float travel = med + lanes * lane;
      float cw = 34.0;
      float startCw = mod( flags, 2.0 );
      float endCw = step( 1.5, flags );
      float zebra = ( startCw * step( 4.0, y ) * step( y, 4.0 + cw ) + endCw * step( len - 4.0 - cw, y ) * step( y, len - 4.0 ) )
        * step( med + 1.0, ax ) * step( ax, travel + park - 2.0 ) * roadLine( fract( x / 9.0 ), 0.5, 0.5, fx / 9.0 );
      float body = smoothstep( 6.0 + cw * startCw, 10.0 + cw * startCw, y ) * smoothstep( len - 6.0 - cw * endCw, len - 10.0 - cw * endCw, y );
      if ( med < 1.0 ) yellow = max( roadLine( x, -1.7, 1.4, fx ), roadLine( x, 1.7, 1.4, fx ) ) * body;
      if ( lanes > 1.5 ) white += roadLine( ax, med + lane, 1.3, fx ) * step( fract( y / 90.0 ), 0.4 ) * body;
      if ( park > 0.5 ) {
        white += roadLine( ax, travel, 1.2, fx ) * body;
        float k = fract( ( y - 30.0 ) / 54.0 );
        white += step( travel, ax ) * step( ax, travel + park - 3.0 ) * roadLine( min( k, 1.0 - k ) * 54.0, 0.0, 1.2, fy ) * step( 60.0, y ) * step( y, len - 60.0 );
      }
      white += endCw * roadLine( y, len - 10.0 - cw, 3.0, fy ) * step( med, x ) * step( x, travel );
      white += startCw * roadLine( y, 10.0 + cw, 3.0, fy ) * step( med, -x ) * step( -x, travel );
      white += zebra;
    }
    float far = smoothstep( 1.5, 4.0, max( fx, fy ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.78 ), clamp( white, 0.0, 1.0 ) * 0.85 * ( 1.0 - far ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.8, 0.58, 0.1 ), yellow * 0.85 * ( 1.0 - far ) );
  }`;

function asphaltMaterial(ctx) {
  const mat = surface(ctx, 'asphalt', { own: true, color: 0x3c3e44 });
  return chain(mat, 'markings', (shader) => {
    shader.vertexShader = `attribute vec4 aRoad;\nattribute vec4 aLanes;\nvarying vec4 vRoad;\nvarying vec4 vLanes;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vRoad = aRoad;\n  vLanes = aLanes;');
    shader.fragmentShader = `varying vec4 vRoad;\nvarying vec4 vLanes;\nfloat roadLine( float x, float c, float w, float fw ) { return 1.0 - smoothstep( w * 0.5 - fw, w * 0.5 + fw, abs( x - c ) ); }\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', MARKINGS);
  });
}

/** 柏油路面：每段路一個長方形，帶著標線需要的座標 */
function asphaltGeometry(THREE, plan) {
  const pos = [];
  const road = [];
  const lanes = [];
  const idx = [];
  const has = new Set(plan.crossings.filter((c) => c.type === 'road').map((c) => `${c.iu}:${c.iv}`));
  const quad = (pts, attrs, lane) => {
    const base = pos.length / 3;
    pts.forEach(([x, z], k) => {
      pos.push(x, 0.3, z);
      road.push(...attrs[k]);
      lanes.push(...lane);
    });
    const [[ax, az], [bx, bz], [cx, cz]] = pts;
    if ((bz - az) * (cx - ax) - (bx - ax) * (cz - az) > 0) idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  };
  for (const s of plan.segments) {
    if (s.type !== 'road') continue;
    const len = s.to - s.from;
    const r = s.road;
    // 兩頭有路口才畫斑馬線
    const [i0, j0, i1, j1] = s.axis === 'u' ? [s.line, s.k, s.line, s.k + 1] : [s.k, s.line, s.k + 1, s.line];
    const flags = (s.open[0] && has.has(`${i0}:${j0}`) ? 1 : 0) + (s.open[1] && has.has(`${i1}:${j1}`) ? 2 : 0);
    const pts = [roadPoint(s, s.from, -s.hw), roadPoint(s, s.to, -s.hw), roadPoint(s, s.to, s.hw), roadPoint(s, s.from, s.hw)];
    const attrs = [[-s.hw, 0, len, flags], [-s.hw, len, len, flags], [s.hw, len, len, flags], [s.hw, 0, len, flags]];
    quad(pts, attrs, [r.lanes, r.lane, r.median, r.park]);
  }
  for (const c of plan.crossings) {
    if (c.type !== 'road') continue;
    const pts = corners(c.u - c.du, c.u + c.du, c.v - c.dv, c.v + c.dv);
    quad(pts, pts.map(() => [0, 0, 0, 4]), [0, 0, 0, 0]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(pos.map(() => 1), 3));
  g.setAttribute('aRoad', new THREE.Float32BufferAttribute(road, 4));
  g.setAttribute('aLanes', new THREE.Float32BufferAttribute(lanes, 4));
  g.setIndex(idx);
  return g;
}

/** 車子：本地 +x 是車頭；body 是車身，lights 是車燈（硬光點用貼圖中心、外圍的柔光用整張貼圖） */
function vehicleGeo(THREE, kind) {
  const body = new Mesher(THREE);
  const lights = new Mesher(THREE);
  const glass = 0x20262e;
  const [L, W, H, cab] = { car: [40, 17, 13, 0], van: [44, 18, 19, 1], bus: [112, 25, 31, 2] }[kind];
  const wheel = (x, z, r) => body.box(x, 0.2, z, r * 2, r * 2 - 0.4, 4, 0x141518, 1, 0);
  const box = (x0, x1, y0, y1, z, color) => body.box((x0 + x1) / 2, y0, 0, x1 - x0, y1 - y0, z, color, 1, 0);
  const r = kind === 'bus' ? 5 : 3.6;
  if (kind === 'bus') {
    box(-L / 2, L / 2, 3, H * 0.42, W, 0xffffff);
    box(-L / 2 + 1, L / 2 - 1, H * 0.42, H * 0.82, W - 0.6, glass);
    box(-L / 2, L / 2, H * 0.82, H, W, 0xffffff);
    // 車內燈從窗戶透出來
    for (const side of [-1, 1]) {
      const z = side * (W / 2 - 0.1);
      const P = (x, y) => [x, y, z];
      const q = side > 0 ? [P(-L / 2 + 8, H * 0.45), P(L / 2 - 14, H * 0.45), P(L / 2 - 14, H * 0.8), P(-L / 2 + 8, H * 0.8)] : [P(L / 2 - 14, H * 0.45), P(-L / 2 + 8, H * 0.45), P(-L / 2 + 8, H * 0.8), P(L / 2 - 14, H * 0.8)];
      lights.quad(...q, 0x6a7a70, [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
    }
    for (const x of [-L / 2 + 16, L / 2 - 20]) for (const z of [-W / 2 + 2, W / 2 - 2]) wheel(x, z, r);
  } else {
    box(-L / 2, L / 2, 2.5, H * 0.55, W, 0xffffff);
    // 車艙：前後擋風玻璃斜斜的
    const y0 = H * 0.55;
    const y1 = H;
    const [b0, b1, t0, t1] = cab ? [-L / 2 + 1, L / 2 - 10, -L / 2 + 2, L / 2 - 14] : [-L * 0.28, L * 0.22, -L * 0.18, L * 0.1];
    const hz = W / 2 - 1;
    const tz = W / 2 - 2;
    const P = (x, y, z) => [x, y, z];
    body.quad(P(b1, y0, hz), P(b1, y0, -hz), P(t1, y1, -tz), P(t1, y1, tz), glass);
    body.quad(P(b0, y0, -hz), P(b0, y0, hz), P(t0, y1, tz), P(t0, y1, -tz), glass);
    body.quad(P(b0, y0, hz), P(b1, y0, hz), P(t1, y1, tz), P(t0, y1, tz), glass);
    body.quad(P(b1, y0, -hz), P(b0, y0, -hz), P(t0, y1, -tz), P(t1, y1, -tz), glass);
    body.quad(P(t0, y1, tz), P(t1, y1, tz), P(t1, y1, -tz), P(t0, y1, -tz), 0xffffff);
    for (const x of [-L / 2 + 8, L / 2 - 8]) for (const z of [-W / 2 + 2, W / 2 - 2]) wheel(x, z, r);
  }
  // 車燈：前白後紅，外面再一圈柔光
  const lamp = (x, z, y, w, h, color, out) => {
    const f = out > 0;
    const P = (zz, yy) => [x, yy, zz];
    const hard = f ? [P(z + w, y), P(z - w, y), P(z - w, y + h), P(z + w, y + h)] : [P(z - w, y), P(z + w, y), P(z + w, y + h), P(z - w, y + h)];
    lights.quad(...hard.map(([a, b, c]) => [a + out * 0.2, b, c]), color, [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
    const g = 7;
    const soft = f ? [P(z + g, y - g + h / 2), P(z - g, y - g + h / 2), P(z - g, y + g + h / 2), P(z + g, y + g + h / 2)] : [P(z - g, y - g + h / 2), P(z + g, y - g + h / 2), P(z + g, y + g + h / 2), P(z - g, y + g + h / 2)];
    lights.quad(...soft.map(([a, b, c]) => [a + out * 0.6, b, c]), color, [0, 0, 1, 0, 1, 1, 0, 1]);
  };
  const ly = kind === 'bus' ? 6 : 5.5;
  for (const side of [-1, 1]) {
    lamp(L / 2, side * (W / 2 - 3), ly, 2, 2, 0xfff1d8, 1);
    lamp(-L / 2, side * (W / 2 - 3), ly + 1, 2, 1.6, 0xff2414, -1);
  }
  return { body: body.geometry(), lights: lights.geometry() };
}

/** 行人剪影：高約 16（1.75 公尺），本地 +x 是前進方向 */
function walkerGeo(THREE) {
  const m = new Mesher(THREE);
  m.box(0, 0, -1.6, 2.2, 8, 2, 0x2a2c34, 1, 0);
  m.box(0, 0, 1.6, 2.2, 8, 2, 0x2a2c34, 1, 0);
  m.box(0, 8, 0, 3.4, 6.2, 6, 0xffffff, 1, 0);
  m.box(0, 8.6, -3.6, 1.6, 5.4, 1.4, 0xffffff, 1, 0);
  m.box(0, 8.6, 3.6, 1.6, 5.4, 1.4, 0xffffff, 1, 0);
  m.box(0, 14.4, 0, 2.6, 2.8, 2.4, 0xd9b08c, 1, 0);
  m.box(-0.3, 16.6, 0, 2.8, 0.9, 2.6, 0x1a1a1a, 1, 0);
  return m.geometry();
}

/** 機車：停在人行道邊，一排一排 */
function scooterGeo(THREE) {
  const m = new Mesher(THREE);
  m.box(0, 2, 0, 16, 3, 4.2, 0xffffff, 1, 0);
  m.box(-3, 5, 0, 8, 2.5, 4.6, 0x1c1c1e, 1, 0);
  m.box(6, 2, 0, 3, 9, 3.6, 0xffffff, 1, 0);
  m.box(7.5, 11, 0, 1, 1, 9, 0x222222, 1, 0);
  for (const x of [-6, 6]) m.box(x, 0, 0, 5, 5, 1.6, 0x111111, 1, 0);
  return m.geometry();
}

/** 依清單放：{x, z, y, rot, w, h, d}；附加的每實例屬性放在 extra */
function placeAll(THREE, geo, mat, list, name, { shadow = false, color, extra } = {}) {
  const mesh = new THREE.InstancedMesh(geo, mat, list.length);
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  const r = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const c = new THREE.Color();
  list.forEach((o, i) => {
    m.compose(p.set(o.x, o.y ?? 0, o.z), r.setFromAxisAngle(up, o.rot ?? 0), sc.set(o.w ?? o.size ?? 1, o.h ?? o.size ?? 1, o.d ?? o.size ?? 1));
    mesh.setMatrixAt(i, m);
    if (color) mesh.setColorAt(i, c.set(color(o, i)));
  });
  if (extra) for (const [key, size, of] of extra) geo.setAttribute(key, new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(of)), size));
  mesh.name = name;
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  return mesh;
}

// 車子與行人沿著直線來回：aMove = 速度、起點偏移、路線長；停著的車速度是 0
const MOVE = `
  float travel = mod( uTime * aMove.x + aMove.y, aMove.z );
  float grow = mix( 1.0, smoothstep( 0.0, 30.0, travel ) * smoothstep( aMove.z, aMove.z - 30.0, travel ), step( 0.01, aMove.x ) );
  transformed *= grow;
  transformed.x += travel;
  transformed.y += aMove.w * abs( sin( travel * 0.55 ) ) * 0.7;`;
const moving = (mat, clock) => chain(animate(mat, clock, MOVE), 'move-attr', (shader) => {
  shader.vertexShader = `attribute vec4 aMove;\n${shader.vertexShader}`;
});

const CAR_COLORS = [0xe9e9e6, 0xe9e9e6, 0x1b1c1f, 0x1b1c1f, 0x9a9ea3, 0x6a6e74, 0x23365a, 0x7a1d1d, 0xb8b2a2, 0xf2c21b];
const BUS_COLORS = [0x2f7a5a, 0x2a5aa8, 0xd8d4c8, 0xb83a2a];
const CLOTHES = [0x3a3f4a, 0x1d1f24, 0x6a5a4a, 0x8a2a2a, 0x2a4a6a, 0xb8b2a2, 0x4a6a4a, 0x7a6a9a, 0xd8d0c0];

/**
 * 蓋街道：柏油與標線、人行道與草地、分隔島、路燈、紅綠燈、行道樹、街道家具、車流與行人
 * @param {any} ctx
 * @param {ReturnType<typeof cityPlan>} plan
 * @param {{cars:any[], plazas:any[]}} extra 建築那邊交過來的停車塔車子、廣場
 * @returns {{lamps:any[]}} 路燈位置（給 city.js 一起放進 lamps）
 */
export function buildStreets(ctx, plan, extra) {
  const { THREE, track, q, clock, group, tick } = ctx;
  const { half, landmarks } = trackInfo(track);
  const { pts } = track;
  const fine = q.crowd === 1;
  // 車流、行人、街道家具只放在賽道附近：場地放大後，光看「離場地多遠」會把整片市區都算進來
  const keep = q.detail > 1 ? 1300 : q.pbr ? 1000 : 520;
  const nearTrack = (x, z) => outside(x, z) < keep && trackDistance(track, x, z).d < keep && !(plan.market && inMarketZone(track, x, z));
  /** 高的東西（路燈、樹）不能在高架橋底下 */
  const underDeck = (x, z) => {
    // 夜市那一段（night-market.js）旁邊的路燈、樹一律不放
    if (plan.market && inMarketZone(track, x, z)) return true;
    if (outside(x, z) > FAR) return false;
    const t = trackDistance(track, x, z);
    // 賽道旁的街道路緣（離路肩很近）擺不下高的東西：路加寬後路燈與行道樹會壓到賽道，一律不放
    return (pts[t.index].bridge && t.d < half + 24) || t.d < half + 30;
  };

  group.add(Object.assign(new THREE.Mesh(asphaltGeometry(THREE, plan), asphaltMaterial(ctx)), { name: 'streets', receiveShadow: true }));

  // 人行道、步道墊高一個路緣石；公園裡是草地
  const walk = new Mesher(THREE, NIGHT);
  const lawn = new Mesher(THREE, NIGHT);
  const curb = new Mesher(THREE, NIGHT);
  for (const p of plan.pieces) {
    const tone = p.park ? 0x5f7a45 : pick([0x8e8a83, 0x96918a, 0x88847e], rand(p.block, 51));
    (p.park ? lawn : walk).gbox((p.u0 + p.u1) / 2, (p.v0 + p.v1) / 2, CURB - 3, p.u1 - p.u0, p.v1 - p.v0, 3, tone);
  }
  for (const s of plan.segments) {
    if (s.type !== 'path') continue;
    const r = s.hw;
    if (s.axis === 'u') walk.gbox(s.at, (s.from + s.to) / 2, CURB - 3.1, r * 2, s.to - s.from, 3, 0xa39c90);
    else walk.gbox((s.from + s.to) / 2, s.at, CURB - 3.1, s.to - s.from, r * 2, 3, 0xa39c90);
  }
  for (const c of plan.crossings) if (c.type === 'path') walk.gbox(c.u, c.v, CURB - 3.1, c.du * 2, c.dv * 2, 3, 0xa39c90);
  // 分隔島：大道上有矮樹籬，高架橋下的種在花台裡
  const hedge = new Mesher(THREE, NIGHT);
  for (const s of plan.segments) {
    if (s.type !== 'road' || s.road.median < 1) continue;
    const m = s.road.median;
    const [a0, a1] = [s.from + (s.open[0] ? 0 : 0), s.to];
    if (s.axis === 'u') curb.gbox(s.at, (a0 + a1) / 2, 0, m, a1 - a0, CURB + 0.4, 0xb0aca4);
    else curb.gbox((a0 + a1) / 2, s.at, 0, a1 - a0, m, CURB + 0.4, 0xb0aca4);
    const hm = m - 6;
    if (s.axis === 'u') hedge.gbox(s.at, (a0 + a1) / 2, CURB, hm, a1 - a0 - 16, 5, 0x3f5a32);
    else hedge.gbox((a0 + a1) / 2, s.at, CURB, a1 - a0 - 16, hm, 5, 0x3f5a32);
  }
  walk.mesh(group, surface(ctx, 'paving'), 'sidewalks', false);
  lawn.mesh(group, surface(ctx, 'plaster', { color: 0x9ab07a }), 'lawn', false);
  curb.mesh(group, surface(ctx, 'concrete'), 'medians', false);
  hedge.mesh(group, surface(ctx, 'plaster', { color: 0x7a9a6a }), 'hedges', false);

  // 沿路擺東西：路燈、行道樹、紅綠燈、公車亭、消防栓、垃圾桶、電箱、機車
  const lamps = [];
  const trees = [];
  const scooters = [];
  const furniture = new Mesher(THREE, NIGHT);
  const lit = new Mesher(THREE);
  const roadSegs = plan.segments.filter((s) => s.type === 'road');
  for (const s of roadSegs) {
    const len = s.to - s.from;
    const [dx, dz] = heading(s);
    for (const side of [-1, 1]) {
      const curbAt = side * (s.hw + 5);
      // 路燈每 110 一支，行道樹排在路燈中間
      const n = Math.max(1, Math.round(len / 110));
      for (let k = 0; k < n; k++) {
        const a = s.from + ((k + 0.5) / n) * len;
        const [x, z] = roadPoint(s, a, curbAt);
        if (!underDeck(x, z)) lamps.push({ x, z, y: CURB, rot: yaw(-side * -dz, -side * dx) });
        if (k === n - 1) continue;
        const b = s.from + ((k + 1) / n) * len;
        const [tx, tz] = roadPoint(s, b, side * (s.hw + 11));
        if (!underDeck(tx, tz)) trees.push({ x: tx, z: tz, k: rand(s.id * 7 + k, 53) });
      }
      if (!nearTrack(...roadPoint(s, (s.from + s.to) / 2, 0))) continue;
      // 消防栓、垃圾桶靠近路口
      const [hx, hz] = roadPoint(s, s.from + 22, side * (s.hw + 6));
      if (rand(s.id + side, 54) < 0.6) {
        furniture.cylinder(hx, CURB, hz, 1.8, 1.8, 6, 8, 0xc8281e);
        furniture.cylinder(hx, CURB + 6, hz, 2.2, 1, 1.6, 8, 0xc8281e);
      }
      const [bx, bz] = roadPoint(s, s.to - 26, side * (s.hw + 7));
      if (rand(s.id + side, 55) < 0.7) furniture.box(bx, CURB, bz, 4.4, 9, 4.4, 0x3d5a46, dx, dz);
      if (rand(s.id + side, 56) < 0.35) {
        const [ex, ez] = roadPoint(s, s.from + len * 0.3, side * (s.hw + s.road.walk - 6));
        furniture.box(ex, CURB, ez, 9, 14, 5, 0x7e8a84, dx, dz);
      }
      // 公車亭：大道兩側各一個，有亮燈的廣告箱
      if (s.kind !== 'street' && len > 240 && rand(s.id + side, 57) < 0.6) {
        const a = s.from + len * 0.62;
        const back = side * (s.hw + s.road.walk - 7);
        const [sx, sz] = roadPoint(s, a, back);
        furniture.box(sx, CURB, sz, 40, 0.8, 1.2, 0x2a2c30, dx, dz);
        const [rx, rz] = roadPoint(s, a, back - side * 6);
        furniture.box(rx, CURB + 22, rz, 46, 1.4, 14, 0x3a3e44, dx, dz);
        for (const e of [-20, 20]) {
          const [px, pz] = roadPoint(s, a + e, back - side * 1);
          furniture.box(px, CURB, pz, 1.2, 22, 1.2, 0x55595e, dx, dz);
        }
        const [gx, gz] = roadPoint(s, a + 23, back - side * 4);
        lit.box(gx, CURB + 3, gz, 1.2, 17, 9, 0xd8e8ff, dx, dz);
        const [cx, cz] = roadPoint(s, a - 4, back - side * 3);
        furniture.box(cx, CURB, cz, 26, 4, 4, 0x6a5a48, dx, dz);
      }
      // 一般街道的人行道邊停一排機車
      if (s.kind === 'street' && len > 200 && rand(s.id + side, 58) < 0.65) {
        const count = 5 + Math.floor(rand(s.id + side, 59) * 9);
        for (let k = 0; k < count; k++) {
          const [mx, mz] = roadPoint(s, s.from + len * 0.4 + k * 7.5, side * (s.hw + 10));
          scooters.push({ x: mx, z: mz, y: CURB, rot: yaw(-dz, dx) + (rand(k, 60) - 0.5) * 0.2, k: rand(s.id * 13 + k, 61) });
        }
      }
    }
  }
  for (const lot of extra.plazas) {
    // 廣場：一格一格的樹
    const n = Math.max(1, Math.floor((lot.u1 - lot.u0) / 60));
    const m = Math.max(1, Math.floor((lot.v1 - lot.v0) / 60));
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < m; j++) {
        const [x, z] = toWorld(lerpN(lot.u0, lot.u1, (i + 0.5) / n), lerpN(lot.v0, lot.v1, (j + 0.5) / m));
        if (!underDeck(x, z) && rand(lot.id * 17 + i * 5 + j, 62) < 0.3 && trackDistance(track, x, z).d > half + 40) trees.push({ x, z, k: rand(lot.id + i + j, 63) });
      }
    }
  }
  // 公園：草地上散落的樹，避開地標
  for (const p of plan.pieces) {
    if (!p.park) continue;
    const area = (p.u1 - p.u0) * (p.v1 - p.v0);
    for (let k = 0; k < area / 21000; k++) {
      const [x, z] = toWorld(lerpN(p.u0 + 10, p.u1 - 10, rand(p.block * 101 + k, 64)), lerpN(p.v0 + 10, p.v1 - 10, rand(p.block * 101 + k, 65)));
      if (!underDeck(x, z) && !landmarks.some((m) => Math.hypot(m.x - x, m.y - z) < m.r + 40) && trackDistance(track, x, z).d > half + 160) trees.push({ x, z, k: rand(k, 66), big: true });
    }
  }
  // 頒獎台那塊地留空（sites.js 的 PODIUM_SITES），比完賽才不會有樹長在台上
  const podium = PODIUM_SITES[track.id];
  const open = trees.filter((t) => !podium || Math.hypot(t.x - podium.x, t.z - podium.z) > PODIUM_CLEAR);
  // 樹池
  for (const t of open) if (!t.big) furniture.box(t.x, CURB, t.z, 11, 0.4, 11, 0x3a342c);

  // 紅綠燈：三條路以上的路口，兩個對角各一支，燈臂伸到路中間
  const heads = [];
  for (const c of plan.crossings) {
    if (c.type !== 'road' || c.legs < 3) continue;
    for (const [su, sv, axis] of [[1, -1, 'u'], [-1, 1, 'v']]) {
      const [x, z] = toWorld(c.u + su * (c.du + 8), c.v + sv * (c.dv + 8));
      if (underDeck(x, z)) continue;
      furniture.cylinder(x, CURB, z, 1.5, 1.2, 62, 8, 0x5a5e64);
      // 燈臂往路中間伸
      const reach = (axis === 'u' ? c.dv : c.du) * 0.9;
      const [ax, az] = axis === 'u' ? toWorld(c.u + su * (c.du + 8), c.v + sv * (c.dv + 8 - reach / 2)) : toWorld(c.u + su * (c.du + 8 - reach / 2), c.v + sv * (c.dv + 8));
      const [dx, dz] = axis === 'u' ? [-S, C] : [C, S];
      furniture.box(ax, CURB + 58, az, axis === 'u' ? 1.6 : reach, 1.6, axis === 'u' ? reach : 1.6, 0x5a5e64, C, S);
      const [hx, hz] = axis === 'u' ? toWorld(c.u + su * (c.du + 8), c.v + sv * (c.dv + 8 - reach * 0.85)) : toWorld(c.u + su * (c.du + 8 - reach * 0.85), c.v + sv * (c.dv + 8));
      furniture.box(hx, CURB + 46, hz, 4.5, 12, 4.5, 0x26282c, dx, dz);
      heads.push({ x: hx, z: hz, y: CURB + 48, rot: yaw(dx, dz), axis, phase: rand(c.iu * 100 + c.iv, 67) * 16 });
    }
  }
  furniture.mesh(group, surface(ctx, 'metal'), 'street-furniture', false);
  lit.mesh(group, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), 'bus-stop-ads', false);
  if (heads.length) {
    const sig = new THREE.BoxGeometry(2.6, 2.6, 5.2);
    sig.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(sig.attributes.position.count * 3).fill(1), 3));
    const signals = placeAll(THREE, sig, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), heads, 'signals', { color: () => 0xff2a1a });
    const colorOf = (h, t) => {
      const k = (t + h.phase + (h.axis === 'u' ? 0 : 8)) % 16;
      return k < 6.5 ? 0x2aff8a : k < 8 ? 0xffb21a : 0xff2a1a;
    };
    const c = new THREE.Color();
    let last = -1;
    tick.push((t) => {
      const step = Math.floor(t * 4);
      if (step === last) return;
      last = step;
      heads.forEach((h, i) => signals.setColorAt(i, c.set(colorOf(h, t))));
      signals.instanceColor.needsUpdate = true;
    });
    group.add(signals);
  }

  const planted = fine ? open : open.filter((t) => nearTrack(t.x, t.z));
  streetTrees(ctx, planted.map((t) => ({ x: t.x, y: t.z, h: CURB - 0.5, size: (t.big ? 46 : 34) + t.k * 8 })));
  if (scooters.length) group.add(placeAll(THREE, scooterGeo(THREE), surface(ctx, 'painted'), scooters, 'scooters', { color: (o) => pick([0xe8e8e8, 0x1d1d20, 0x9aa0a6, 0x2a4a8a, 0xb02a2a, 0xd8c8a0], o.k) }));

  buildTraffic(ctx, plan, extra.cars, nearTrack);
  return { lamps };
}

const lerpN = (a, b, t) => a + (b - a) * t;

/** 車流：同一條路上連續的路段串成一條路線，每個車道一個速度，車子從頭開到尾；另外加上路邊停的車和行人 */
function buildTraffic(ctx, plan, decks, nearTrack) {
  const { THREE, q, clock, group } = ctx;
  const gapOf = q.detail > 1 ? 1.5 : q.pbr ? 2 : 3.2;
  const has = new Set(plan.crossings.filter((c) => c.type === 'road').map((c) => `${c.iu}:${c.iv}`));
  // 串成路線
  const routes = [];
  const byLine = new Map();
  for (const s of plan.segments) {
    if (s.type !== 'road') continue;
    const key = `${s.axis}${s.line}`;
    if (!byLine.has(key)) byLine.set(key, []);
    byLine.get(key).push(s);
  }
  for (const list of byLine.values()) {
    list.sort((a, b) => a.k - b.k);
    let cur = null;
    for (const s of list) {
      const joint = cur && cur.last.k === s.k - 1 && cur.last.open[1] && s.open[0] && has.has(s.axis === 'u' ? `${s.line}:${s.k}` : `${s.k}:${s.line}`);
      if (joint) {
        cur.to = s.to;
        cur.last = s;
      } else {
        cur = { seg: s, from: s.from, to: s.to, last: s };
        routes.push(cur);
      }
    }
  }
  const vehicles = { car: [], van: [], bus: [] };
  const walkers = [];
  routes.forEach((r, ri) => {
    const len = r.to - r.from;
    const s = r.seg;
    if (len < 120 || !nearTrack(...roadPoint(s, (r.from + r.to) / 2, 0))) return;
    const [dx, dz] = heading(s);
    const lanes = s.road.lanes;
    for (const dir of [1, -1]) {
      for (let l = 0; l < lanes; l++) {
        const across = dir * (s.road.median / 2 + s.road.lane * (l + 0.5));
        const speed = 48 + rand(ri * 10 + l * 3 + (dir > 0 ? 0 : 1), 70) * 40 - l * 8;
        const start = dir > 0 ? r.from : r.to;
        const [x, z] = roadPoint(s, start, across);
        const rot = yaw(dx * dir, dz * dir);
        let at = rand(ri + l, 71) * 60;
        let k = 0;
        while (at < len - 20) {
          const id = ri * 1000 + l * 100 + (dir > 0 ? 0 : 50) + k++;
          const pick3 = rand(id, 72);
          const kind = s.kind !== 'street' && l === lanes - 1 && pick3 < 0.1 ? 'bus' : pick3 > 0.82 ? 'van' : 'car';
          vehicles[kind].push({ x, z, y: 0.3, rot, move: [speed, at, len, 0], color: kind === 'bus' ? pick(BUS_COLORS, rand(id, 73)) : pick(CAR_COLORS, rand(id, 73)) });
          at += ((kind === 'bus' ? 170 : 70) + rand(id, 74) * 170) * gapOf;
        }
      }
    }
    // 路邊停車格停著的車
    if (s.road.park) {
      for (const side of [1, -1]) {
        for (let a = r.from + 64; a < r.to - 60; a += 54) {
          const id = ri * 977 + Math.round(a);
          if (rand(id, 75) < 0.35 * gapOf) continue;
          const [x, z] = roadPoint(s, a + 27, side * (s.road.lanes * s.road.lane + s.road.park / 2));
          vehicles[rand(id, 76) < 0.8 ? 'car' : 'van'].push({ x, z, y: 0.3, rot: yaw(dx * side, dz * side), move: [0, 0, 1, 0], color: pick(CAR_COLORS, rand(id, 77)), parked: true });
        }
      }
    }
    // 人行道上的行人
    const people = Math.round((len / 90) / gapOf);
    for (let k = 0; k < people; k++) {
      const id = ri * 313 + k;
      const side = rand(id, 78) < 0.5 ? -1 : 1;
      const dir = rand(id, 79) < 0.5 ? -1 : 1;
      const across = side * (s.hw + s.road.walk * (0.45 + rand(id, 80) * 0.35));
      const [x, z] = roadPoint(s, dir > 0 ? r.from : r.to, across);
      walkers.push({ x, z, y: CURB, rot: yaw(dx * dir, dz * dir), move: [9 + rand(id, 81) * 6, rand(id, 82) * len, len, 1], color: pick(CLOTHES, rand(id, 83)) });
    }
  });
  for (const c of decks) vehicles[rand(c.seed, 84) < 0.85 ? 'car' : 'van'].push({ x: c.x, z: c.z, y: c.y + 0.2, rot: c.rot, move: [0, 0, 1, 0], color: pick(CAR_COLORS, rand(c.seed, 85)), parked: true });

  const extra = [['aMove', 4, (o) => o.move]];
  const bodyMat = moving(surface(ctx, 'painted', { own: true }), clock);
  bodyMat.color.setScalar(0.55);
  const lightMat = moving(new THREE.MeshBasicMaterial({ vertexColors: true, map: ctx.spot, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), clock);
  for (const kind of ['car', 'van', 'bus']) {
    const list = vehicles[kind];
    if (!list.length) continue;
    const geo = vehicleGeo(THREE, kind === 'van' ? 'van' : kind);
    const body = placeAll(THREE, geo.body, bodyMat, list, kind === 'bus' ? 'buses' : 'traffic', { color: (o) => o.color, extra });
    body.frustumCulled = false;
    group.add(body);
    const running = list.filter((o) => !o.parked);
    if (running.length) {
      const glow = placeAll(THREE, geo.lights, lightMat, running, 'traffic-lights', { extra });
      glow.frustumCulled = false;
      glow.renderOrder = 3;
      group.add(glow);
    }
  }
  if (walkers.length) {
    const people = placeAll(THREE, walkerGeo(THREE), moving(surface(ctx, 'smooth', { own: true }), clock), walkers, 'pedestrians', { color: (o) => o.color, extra });
    people.frustumCulled = false;
    group.add(people);
  }
}
