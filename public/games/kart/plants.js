// 植物的幾何：樹用遞迴分枝長出樹幹與枝條、葉叢卡片貼在枝梢；另有灌木、草叢、石頭、倒木、竹子等
// 模型都用世界單位（樹高 100、石頭半徑約 10），實例的 size = 實際大小 / 模型大小；風擺動量寫在頂點的 aFlex
import { clamp01, fbm, lerp, rand, smooth } from './terrain.js';

const UP = [0, 1, 0];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** 繞軸旋轉向量（羅德里格公式） */
const rotate = (v, axis, ang) => {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  return add(add(mul(v, c), mul(cross(axis, v), s)), mul(axis, dot(axis, v) * (1 - c)));
};
/** 0xRRGGBB（sRGB）轉成頂點色用的線性值 */
export const rgb = (hex) => [hex >> 16, (hex >> 8) & 255, hex & 255].map((c) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});
const seeded = (seed) => {
  let i = 0;
  return () => rand(i++, seed);
};
const rad = (deg) => (deg * Math.PI) / 180;
const GOLDEN = 2.39996;

/** 幾何累加器：頂點、法線、uv、頂點色、風的擺動量 aFlex（0 不動、1 搖最多） */
function builder() {
  const pos = [];
  const nor = [];
  const uv = [];
  const col = [];
  const flex = [];
  const idx = [];
  return {
    vert(p, n, u, v, c, f = 0) {
      pos.push(p[0], p[1], p[2]);
      nor.push(n[0], n[1], n[2]);
      uv.push(u, v);
      col.push(c[0], c[1], c[2]);
      flex.push(f);
      return flex.length - 1;
    },
    quad(a, b, c, d) {
      idx.push(a, b, c, a, c, d);
    },
    tri(a, b, c) {
      idx.push(a, b, c);
    },
    get empty() {
      return !idx.length;
    },
    /** 把目前為止所有頂點的 uv 收進圖集的一格 rect；v 先除以 span 再夾在 0～1（樹皮沿枝條方向拉長） */
    fitUv([u0, v0, u1, v1], span = 1) {
      for (let i = 0; i < uv.length; i += 2) {
        uv[i] = lerp(u0, u1, uv[i]);
        uv[i + 1] = lerp(v0, v1, clamp01(uv[i + 1] / span));
      }
    },
    /** 把另一個累加器的內容接在後面（樹皮和葉叢合成一個網格，一棵樹只要一次繪圖呼叫） */
    append(other) {
      const base = flex.length;
      const d = other.data;
      pos.push(...d.pos);
      nor.push(...d.nor);
      uv.push(...d.uv);
      col.push(...d.col);
      flex.push(...d.flex);
      for (const i of d.idx) idx.push(i + base);
    },
    get data() {
      return { pos, nor, uv, col, flex, idx };
    },
    geometry(THREE) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setAttribute('aFlex', new THREE.Float32BufferAttribute(flex, 1));
      g.setIndex(idx);
      return g;
    },
  };
}

/**
 * 沿著折線掃出一根會變細的管子（樹幹、枝條、竹子）
 * @param {number[][]} pts 中心線
 * @param {number[]} radii 每一點的半徑
 * @param {{sides?:number, color:(t:number,k:number)=>number[], flex?:(t:number)=>number, cap?:boolean}} o
 */
function tube(b, pts, radii, { sides = 6, color, flex = () => 0, cap = true }) {
  const n = pts.length;
  const rows = [];
  let u = null;
  let length = 0;
  let last;
  for (let i = 0; i < n; i++) {
    const t = norm(sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]));
    u = u ? norm(sub(u, mul(t, dot(u, t)))) : norm(cross(t, Math.abs(t[1]) < 0.9 ? UP : [1, 0, 0]));
    const v = cross(t, u);
    if (i) length += dist(pts[i], pts[i - 1]);
    const f = flex(i / (n - 1));
    const row = [];
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const d = add(mul(u, Math.cos(a)), mul(v, Math.sin(a)));
      row.push(b.vert(add(pts[i], mul(d, radii[i])), d, k / sides, length / 8, color(i / (n - 1), k / sides), f));
    }
    rows.push(row);
    last = { t, p: pts[i], r: radii[i], f };
  }
  for (let i = 0; i < n - 1; i++) {
    for (let k = 0; k < sides; k++) b.quad(rows[i][k], rows[i][k + 1], rows[i + 1][k + 1], rows[i + 1][k]);
  }
  if (cap) {
    const tip = b.vert(add(last.p, mul(last.t, last.r * 0.8)), last.t, 0.5, length / 8, color(1, 0), last.f);
    for (let k = 0; k < sides; k++) b.tri(rows[n - 1][k], rows[n - 1][k + 1], tip);
  }
}

/** 圖集裡第 cell 格的 uv 範圍（留一點邊，避免 mipmap 滲色） */
function cellRect(cell, cols, rows = cols) {
  const w = 1 / cols;
  const h = 1 / rows;
  const x = (cell % cols) * w;
  const y = Math.floor(cell / cols) * h;
  return [x + w * 0.006, y + h * 0.006, x + w * 0.994, y + h * 0.994];
}

/**
 * 一張（或幾張交叉的）卡片：底邊中點在 p，朝 dir 長出去
 * @param {{cell?:number, cols?:number, n:number[], tone?:number[], shade?:number[], flex?:number[], roll?:number, aspect?:number, planes?:number}} o
 *   n 是打光用的法線（往外撐成球狀才柔順）；shade 是底邊、頂邊的明暗；flex 是底邊、頂邊的擺動量
 */
function card(b, p, dir, size, { cell = 0, cols = 2, n, tone = [1, 1, 1], shade = [1, 1], flex = [0.4, 1], roll = 0, aspect = 1, planes = 2 }) {
  let right = norm(cross(dir, Math.abs(dir[1]) > 0.95 ? [1, 0, 0] : UP));
  right = rotate(right, dir, roll);
  const [u0, v0, u1, v1] = cellRect(cell, cols);
  const lo = mul(tone, shade[0]);
  const hi = mul(tone, shade[1]);
  for (let i = 0; i < planes; i++) {
    const r = rotate(right, dir, (i * Math.PI) / planes);
    const hw = mul(r, size * 0.5 * aspect);
    const top = add(p, mul(dir, size));
    const a = b.vert(sub(p, hw), n, u0, v0, lo, flex[0]);
    const c = b.vert(add(p, hw), n, u1, v0, lo, flex[0]);
    const d = b.vert(add(top, hw), n, u1, v1, hi, flex[1]);
    const e = b.vert(sub(top, hw), n, u0, v1, hi, flex[1]);
    b.quad(a, c, d, e);
  }
}

/**
 * 沿著折線的帶狀卡片，中間高、兩邊往下折成屋脊形（針葉枝、棕櫚葉）；uv 的 u 沿著折線、v 橫跨
 * @param {{fold?:number, normal?:(p:number[])=>number[], soft?:number, color:(t:number)=>number[], flex?:(t:number)=>number, cell?:number, cols?:number, lines?:number, ref?:number[]}} o
 *   lines 是圖集有幾列（預設和 cols 一樣）
 */
function ribbon(b, pts, widths, { fold = 0.3, flat = false, normal, soft = 0.6, color, flex = () => 0.5, cell = 0, cols = 1, lines = cols, ref = UP }) {
  const n = pts.length;
  const [u0, v0, u1, v1] = cellRect(cell, cols, lines);
  const rows = [];
  for (let i = 0; i < n; i++) {
    const t = norm(sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]));
    const s = norm(cross(t, Math.abs(dot(t, ref)) > 0.95 ? [1, 0, 0] : ref));
    const up = cross(s, t);
    const w = widths[i];
    const c = pts[i];
    const k = i / (n - 1);
    const col = color(k);
    const f = flex(k);
    const u = lerp(u0, u1, k);
    const out = normal ? normal(c) : up;
    const nc = norm(mix(up, out, soft));
    if (flat) {
      rows.push([b.vert(add(c, mul(s, -w)), nc, u, v0, col, f), b.vert(add(c, mul(s, w)), nc, u, v1, col, f)]);
      continue;
    }
    const nl = norm(mix(sub(up, mul(s, fold * 1.4)), out, soft));
    const nr = norm(mix(add(up, mul(s, fold * 1.4)), out, soft));
    const drop = mul(up, -fold * w);
    rows.push([
      b.vert(add(add(c, mul(s, -w)), drop), nl, u, v0, col, f),
      b.vert(c, nc, u, lerp(v0, v1, 0.5), col, f),
      b.vert(add(add(c, mul(s, w)), drop), nr, u, v1, col, f),
    ]);
  }
  for (let i = 0; i < n - 1; i++) {
    if (flat) {
      b.quad(rows[i][0], rows[i + 1][0], rows[i + 1][1], rows[i][1]);
      continue;
    }
    b.quad(rows[i][0], rows[i + 1][0], rows[i + 1][1], rows[i][1]);
    b.quad(rows[i][1], rows[i + 1][1], rows[i + 1][2], rows[i][2]);
  }
}

/** 一個沿 pts 方向的圓盤（斷面）；rings 是由內而外的顏色 */
function disc(b, c, axis, r, rings, flex = 0) {
  const u = norm(cross(axis, Math.abs(axis[1]) < 0.9 ? UP : [1, 0, 0]));
  const v = cross(axis, u);
  const sides = 7;
  const mid = b.vert(c, axis, 0.5, 0.5, rings[0], flex);
  const edges = rings.map((col, i) => Array.from({ length: sides + 1 }, (_, k) => {
    const a = (k / sides) * Math.PI * 2;
    return b.vert(add(c, mul(add(mul(u, Math.cos(a)), mul(v, Math.sin(a))), (r * (i + 1)) / rings.length)), axis, 0.5, 0.5, col, flex);
  }));
  for (let k = 0; k < sides; k++) {
    b.tri(mid, edges[0][k], edges[0][k + 1]);
    for (let i = 1; i < rings.length; i++) b.quad(edges[i - 1][k], edges[i][k], edges[i][k + 1], edges[i - 1][k + 1]);
  }
}

// ---------------------------------------------------------------- 樹

/** 樹皮顏色：沿著長度與圓周的明暗變化 */
const barkColor = (base, seed) => (t, k) => mul(base, 0.7 + fbm(k * 7, t * 9, 3, seed) * 0.62);

/** 一條彎曲的枝：回傳每一點與每一段的方向 */
function path(start, dir, len, segs, { up = 0.1, droop = 0, wob = 0.2 }, r) {
  const pts = [start];
  const dirs = [dir];
  let d = dir;
  let p = start;
  for (let i = 0; i < segs; i++) {
    const k = (i + 1) / segs;
    d = norm(add(d, [(r() - 0.5) * wob, up - droop * k + (r() - 0.5) * wob * 0.6, (r() - 0.5) * wob]));
    p = add(p, mul(d, len / segs));
    pts.push(p);
    dirs.push(d);
  }
  return { pts, dirs };
}

const taper = (r0, n, end = 0.22) => Array.from({ length: n }, (_, i) => r0 * lerp(1, end, i / (n - 1)));

/**
 * 闊葉樹參數：trunk 樹幹分枝高度、top 主幹長到哪、crownR 樹冠半徑、hc/hr 樹冠中心與半高（都是樹高的比例）、
 * main 主枝數、elev 主枝仰角（下、上）、r0 樹幹半徑、bend 彎曲、lean 傾斜、droop 下垂、size 葉叢大小
 */
const BROADS = [
  { trunk: 0.34, top: 0.66, crownR: 40, hc: 0.68, hr: 0.3, main: 9, elev: [26, 64], r0: 4.3, bend: 1, lean: 0.04, droop: 0.05, size: 15 },
  { trunk: 0.27, top: 0.9, crownR: 27, hc: 0.63, hr: 0.37, main: 11, elev: [40, 72], r0: 3.4, bend: 0.5, lean: 0, droop: 0, size: 13 },
  { trunk: 0.27, top: 0.6, crownR: 50, hc: 0.64, hr: 0.25, main: 9, elev: [12, 46], r0: 5.2, bend: 1.7, lean: 0.14, droop: 0.1, size: 18 },
];
const CHERRIES = [
  { trunk: 0.27, top: 0.58, crownR: 46, hc: 0.62, hr: 0.24, main: 9, elev: [6, 40], r0: 4.6, bend: 2, lean: 0.1, droop: 0.12, size: 18 },
  { trunk: 0.22, top: 0.62, crownR: 42, hc: 0.6, hr: 0.28, main: 8, elev: [14, 50], r0: 4.2, bend: 1.4, lean: -0.08, droop: 0.08, size: 18 },
  { trunk: 0.3, top: 0.64, crownR: 36, hc: 0.66, hr: 0.28, main: 9, elev: [20, 56], r0: 4, bend: 1.1, lean: 0.05, droop: 0.05, size: 17 },
];
const STREETS = [
  { trunk: 0.4, top: 0.86, crownR: 24, hc: 0.68, hr: 0.3, main: 9, elev: [38, 66], r0: 3.4, bend: 0.4, lean: 0, droop: 0, size: 13 },
  { trunk: 0.36, top: 0.82, crownR: 30, hc: 0.66, hr: 0.28, main: 9, elev: [28, 58], r0: 3.8, bend: 0.5, lean: 0.03, droop: 0.04, size: 15 },
  { trunk: 0.44, top: 0.88, crownR: 20, hc: 0.72, hr: 0.26, main: 8, elev: [44, 70], r0: 3.1, bend: 0.3, lean: 0, droop: 0, size: 13 },
];

/** 長出一棵闊葉樹的骨架：樹幹、主枝、側枝，以及葉叢要貼的位置 */
function growBroad(o, seed, tier) {
  const r = seeded(seed);
  const H = 100;
  const limbs = [];
  const clusters = [];
  const center = [0, o.hc * H, 0];
  const radii = [o.crownR, o.hr * H, o.crownR];
  const env = (y) => Math.sqrt(Math.max(0.1, 1 - ((y / H - o.hc) / o.hr) ** 2));

  // 樹幹：下面點密一點，根部才有膨大的形狀
  const nT = 9;
  const ph = r() * 6.28;
  const trunk = Array.from({ length: nT }, (_, i) => {
    const u = i / (nT - 1);
    const y = o.top * H * u ** 1.45;
    const x = o.bend * 5 * Math.sin(u * 3.1 + ph) * u + o.lean * H * u * u;
    return [x, y, o.bend * 5 * Math.sin(u * 2.6 + ph * 1.7) * u];
  });
  const trunkR = trunk.map((_, i) => {
    const s = i / (nT - 1);
    return o.r0 * (1 - 0.74 * Math.sin(s * 1.4) ** 0.85) * (1 + 0.6 * Math.exp(-(trunk[i][1] / H) * 30));
  });
  limbs.push({ pts: trunk, radii: trunkR, level: 0 });
  const trunkAt = (y) => {
    for (let i = 1; i < nT; i++) {
      if (trunk[i][1] >= y || i === nT - 1) {
        const k = clamp01((y - trunk[i - 1][1]) / (trunk[i][1] - trunk[i - 1][1] + 1e-6));
        return { p: mix(trunk[i - 1], trunk[i], k), r: lerp(trunkR[i - 1], trunkR[i], k) };
      }
    }
    return null;
  };

  const out = (p) => norm(mul(sub(p, center), 1));
  const leafAt = (p, dir, scale) => {
    const o2 = norm(add(add(mul(dir, 0.55), mul(out(p), 0.45)), [0, 0.12, 0]));
    clusters.push({ p, dir: o2, s: o.size * scale * (0.78 + r() * 0.44), roll: r() * 6.28, cell: Math.floor(r() * 4) });
  };

  for (let j = 0; j < o.main; j++) {
    const s = lerp(o.trunk / o.top, 0.99, (j + 0.2 + r() * 0.6) / o.main);
    const y = s * o.top * H;
    const at = trunkAt(y);
    const az = j * GOLDEN + (r() - 0.5) * 0.7;
    const hf = clamp01((y - o.trunk * H) / (H * (o.top - o.trunk) + 1));
    const el = rad(lerp(o.elev[0], o.elev[1], hf) + (r() - 0.5) * 12);
    const dir = [Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)];
    const len = o.crownR * env(y + 14) * (0.85 + r() * 0.35);
    const segs = 5;
    const start = add(at.p, mul([dir[0], 0, dir[2]], at.r * 0.5));
    const { pts, dirs } = path(start, dir, len, segs, { up: 0.09 + hf * 0.05, droop: o.droop, wob: 0.22 }, r);
    const rr = at.r * 0.58;
    limbs.push({ pts, radii: taper(rr, pts.length), level: 1 });
    leafAt(pts[segs], dirs[segs], 1.05);
    leafAt(pts[segs - 1], dirs[segs - 1], 0.85);
    if (tier > 0) leafAt(pts[segs - 2], dirs[segs - 2], 0.8);
    // 側枝
    const subs = tier > 0 ? 3 : 2;
    for (let k = 0; k < subs; k++) {
      const t = 0.36 + (0.55 * (k + 0.5)) / subs;
      const idx = Math.max(1, Math.round(t * segs));
      const d = dirs[idx];
      const lat = norm(cross(d, UP));
      const sd = (k + j) % 2 ? 1 : -1;
      const ang = rad(34 + r() * 24);
      const d2 = norm(add(add(mul(d, Math.cos(ang)), mul(lat, sd * Math.sin(ang))), [0, 0.2, 0]));
      const l2 = len * (0.62 - t * 0.36) * (0.85 + r() * 0.3);
      const sub2 = path(pts[idx], d2, l2, 3, { up: 0.08, droop: o.droop * 0.7, wob: 0.28 }, r);
      limbs.push({ pts: sub2.pts, radii: taper(rr * 0.5, 4), level: 2 });
      leafAt(sub2.pts[3], sub2.dirs[3], 0.95);
      leafAt(sub2.pts[2], sub2.dirs[2], 0.8);
      if (tier > 0) leafAt(sub2.pts[1], sub2.dirs[1], 0.7);
    }
  }
  // 樹頂
  const topP = trunk[nT - 1];
  leafAt(topP, UP, 1.05);
  leafAt(add(topP, [3, -5, 2]), norm([0.6, 1, 0.2]), 0.9);
  // 裡面補幾叢，樹冠才不會有洞
  const fill = tier === 0 ? 6 : tier === 1 ? 16 : 34;
  for (let i = 0; i < fill; i++) {
    const a = r() * 6.28;
    const e = (r() - 0.25) * 1.5;
    const k = 0.3 + r() * 0.35;
    const p = add(center, [Math.cos(a) * Math.cos(e) * radii[0] * k, Math.sin(e) * radii[1] * k, Math.sin(a) * Math.cos(e) * radii[2] * k]);
    leafAt(p, norm(sub(p, center)), 0.9);
  }
  return { limbs, clusters, center, radii, H };
}

/** 把骨架變成幾何；lod 1 只留樹幹與幾根主枝，葉叢減半但放大 */
function emitBroad(plan, lod, tier, { barkHex, seed, flexTrunk = 0.05, dead = false }) {
  const wood = builder();
  const leaf = builder();
  const base = rgb(barkHex);
  // 每一級的枝取幾個點、用幾個邊（lod 0 依畫質、lod 1 一律最簡）
  const points = lod ? [5, 3, 0] : [[6, 4, 0], [6, 4, 0], [9, 6, 4]][tier];
  const sides = lod ? [[4, 3, 0], [5, 3, 0], [6, 4, 0]][tier] : [[5, 3, 0], [5, 3, 0], [8, 5, 4]][tier];
  const thin = (arr, n) => (n >= arr.length ? arr : Array.from({ length: n }, (_, i) => arr[Math.round((i / (n - 1)) * (arr.length - 1))]));
  let mains = 0;
  plan.limbs.forEach((limb, i) => {
    const keep = points[Math.min(limb.level, 2)];
    if (!keep || (lod && limb.level === 1 && ++mains > [4, 6, 9][tier])) return;
    const n = Math.min(keep, limb.pts.length);
    tube(wood, thin(limb.pts, n), thin(limb.radii, n), {
      sides: sides[Math.min(limb.level, 2)],
      color: barkColor(base, seed + i),
      flex: (t) => (limb.level === 0 ? flexTrunk * t * t : 0.08 + 0.18 * t * limb.level),
    });
  });
  if (!lod && tier > 1 && !dead) {
    // 根部往外爬的粗根
    const r = seeded(seed + 70);
    for (let i = 0; i < 5; i++) {
      const a = i * 1.26 + r() * 0.5;
      const d = [Math.cos(a), 0, Math.sin(a)];
      const r0 = plan.limbs[0].radii[0];
      tube(wood, [add(mul(d, r0 * 0.55), [0, 5, 0]), add(mul(d, r0 * 1.2), [0, 1.6, 0]), add(mul(d, r0 * 1.9), [0, -0.8, 0])], [r0 * 0.5, r0 * 0.36, r0 * 0.24], { sides: 4, color: barkColor(base, seed + 90 + i), cap: false });
    }
  }
  if (dead) return { wood, leaf };
  const keep = lod ? plan.clusters.filter((_, i) => i % 2 === 0) : plan.clusters;
  const r = seeded(seed + 5);
  for (const c of keep) {
    const q = norm(div3(sub(c.p, plan.center), plan.radii));
    const d = Math.min(1, Math.hypot(...div3(sub(c.p, plan.center), plan.radii)));
    const top = (c.p[1] - plan.center[1]) / plan.radii[1];
    const ao = lerp(0.42, 1.08, smooth(0.1, 1, d)) * (0.85 + 0.3 * clamp01(top * 0.5 + 0.5)) * (0.8 + r() * 0.4);
    card(leaf, c.p, c.dir, c.s * (lod ? 1.45 : 1), {
      cell: c.cell, cols: 2, n: q, shade: [ao * 0.86, ao], roll: c.roll, aspect: 1.05, planes: 2,
    });
  }
  return { wood, leaf };
}
const div3 = (a, b) => [a[0] / b[0], a[1] / b[1], a[2] / b[2]];

/** 枯樹：只有枝條，沒有葉子 */
function growDead(seed, tier) {
  const r = seeded(seed);
  const H = 100;
  const limbs = [];
  const trunk = path([0, 0, 0], UP, 66, 8, { up: 0.04, wob: 0.18 }, r);
  const tr = taper(4.4, 9, 0.18).map((v, i) => v * (1 + 0.6 * Math.exp(-i * 1.2)));
  limbs.push({ pts: trunk.pts, radii: tr, level: 0 });
  const nb = 6 + tier;
  for (let j = 0; j < nb; j++) {
    const idx = 2 + Math.floor((j / nb) * 6);
    const az = j * GOLDEN + r();
    const el = rad(28 + r() * 40);
    const d = [Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)];
    const len = 34 - idx * 2 + r() * 12;
    const b1 = path(trunk.pts[idx], d, len, 5, { up: 0.05, droop: 0.08, wob: 0.3 }, r);
    limbs.push({ pts: b1.pts, radii: taper(tr[idx] * 0.55, 6), level: 1 });
    for (let k = 0; k < 2 + (tier > 0 ? 1 : 0); k++) {
      const t = 2 + k;
      const lat = norm(cross(b1.dirs[t], UP));
      const d2 = norm(add(add(mul(b1.dirs[t], 0.7), mul(lat, (k % 2 ? 1 : -1) * 0.65)), [0, 0.25, 0]));
      const b2 = path(b1.pts[t], d2, len * 0.5, 3, { up: 0.04, wob: 0.35 }, r);
      limbs.push({ pts: b2.pts, radii: taper(tr[idx] * 0.28, 4), level: 2 });
    }
  }
  return { limbs, clusters: [], center: [0, 60, 0], radii: [30, 40, 30], H };
}

// ---- 針葉樹

const PINES = [
  { whorls: 19, R: 31, droop: 0.4, nb: 9, base: 0.1, w: 0.46 },
  { whorls: 16, R: 37, droop: 0.48, nb: 10, base: 0.06, w: 0.48 },
  { whorls: 20, R: 26, droop: 0.34, nb: 8, base: 0.13, w: 0.44 },
];

/** 針葉樹：直直的樹幹，一圈一圈往外往下垂的枝，每根枝上貼針葉帶 */
function growPine(o, seed, tier, lod) {
  const r = seeded(seed);
  const H = 100;
  const whorls = Math.max(5, Math.round(o.whorls * (lod ? [0.55, 0.75, 0.8][tier] : [0.6, 0.8, 1][tier])));
  const nb = Math.max(4, Math.round(o.nb * (lod ? [0.55, 0.75, 0.8][tier] : [0.6, 0.75, 1][tier])));
  const ph = r() * 6.28;
  // 樹幹中心線：高度 y 對應的水平偏移
  const sway = (y) => {
    const u = (y / (H * 0.97)) ** (1 / 1.2);
    return [Math.sin(u * 3 + ph) * 1.6 * u, Math.sin(u * 2.3 + ph * 1.3) * 1.6 * u];
  };
  const nT = lod ? 6 : 9;
  const trunk = Array.from({ length: nT }, (_, i) => {
    const y = H * 0.97 * (i / (nT - 1)) ** 1.2;
    const [x, z] = sway(y);
    return [x, y, z];
  });
  const trunkR = trunk.map((p) => 2.7 * (1 - 0.9 * (p[1] / (H * 0.97)) ** 0.9) * (1 + 0.5 * Math.exp(-p[1] / 6)));
  const branches = [];
  const segs = lod ? 2 : 2 + (tier > 1 ? 1 : 0);
  for (let w = 0; w < whorls; w++) {
    const hf = w / (whorls - 1);
    // 疏密、長短都不均勻：用平滑雜訊（不是逐圈獨立亂數）決定這一圈偏密還偏疏，相鄰幾圈會連著偏同一邊，
    // 才會像真樹那樣一段一段地有疏有密，不是每圈都剛好差不多；噪聲夠低的地方整圈跳過，
    // 留出像老樹自然落枝的空隙，剪影才不是規則的錐面
    const gap = fbm(w * 0.42, 0, 2, seed + 11);
    if (gap < 0.15 && hf > 0.08 && hf < 0.85) continue;
    const y = H * lerp(o.base, 0.94, hf);
    const count = Math.max(2, Math.round(nb * (1 - hf * 0.45) * (0.5 + gap * 0.85)));
    const len = (o.R * (1 - hf) ** 0.85 + 6) * (0.62 + gap * 0.72);
    const [tx, tz] = sway(y);
    for (let j = 0; j < count; j++) {
      const az = w * 0.9 + (j / count) * Math.PI * 2 + (r() - 0.5) * 0.5;
      const L = len * (0.82 + r() * 0.3);
      const dir = [Math.cos(az), 0, Math.sin(az)];
      const droop = o.droop * (1.05 - hf * 0.5) * (0.75 + gap * 0.5);
      const pts = [];
      const widths = [];
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        pts.push([tx + dir[0] * (2 + L * t), y + L * (0.13 * t - droop * t * t) + (r() - 0.5) * 0.4, tz + dir[2] * (2 + L * t)]);
        widths.push(Math.max(2.2, L * o.w * (0.45 + 0.55 * Math.sin(Math.PI * Math.min(1, t * 1.05 + 0.04) ** 0.75))));
      }
      branches.push({ pts, widths, hf, L });
    }
  }
  return { trunk, trunkR, branches, H };
}

function emitPine(plan, lod, tier, { barkHex, seed }) {
  const wood = builder();
  const leaf = builder();
  const base = rgb(barkHex);
  tube(wood, plan.trunk, plan.trunkR, { sides: lod ? 4 : [5, 6, 7][tier], color: barkColor(base, seed), flex: (t) => 0.04 * t * t });
  const r = seeded(seed + 3);
  for (const br of plan.branches) {
    const shade = lerp(0.62, 1, br.hf) * (0.9 + r() * 0.2);
    ribbon(leaf, br.pts, br.widths, {
      fold: 0.4,
      flat: tier === 0,
      // 法線像圓錐一樣往外撐，整棵樹的明暗才連貫
      normal: (p) => norm([p[0], 0.5 * Math.max(10, br.L), p[2]]),
      soft: 0.72,
      color: (t) => mul([1, 1, 1], shade * lerp(0.58, 1.05, smooth(0, 0.7, t))),
      flex: (t) => 0.12 + 0.88 * t,
    });
  }
  // 樹頂的嫩芽：兩片十字交叉
  const topP = plan.trunk[plan.trunk.length - 1];
  for (const a of [0, Math.PI / 2]) {
    const d = [Math.cos(a), 0, Math.sin(a)];
    ribbon(leaf, [add(topP, [0, -9, 0]), add(topP, [0, 0, 0]), add(topP, [0, 9, 0])], [1.7, 2.6, 0.3], {
      fold: 0.1, color: () => [1, 1, 1], flex: (t) => t, ref: d,
    });
  }
  return { wood, leaf };
}

/** 峽谷的矮松：短短彎彎的樹幹，枝頭一團一團的針葉 */
function growScrub(seed, tier, lod) {
  const r = seeded(seed);
  const trunk = path([0, 0, 0], UP, 52, 6, { up: 0.02, wob: 0.55 }, r);
  const trunkR = taper(3.4, 7, 0.4).map((v, i) => v * (1 + 0.6 * Math.exp(-i * 1.1)));
  const limbs = [{ pts: trunk.pts, radii: trunkR, level: 0 }];
  const pads = [];
  const nb = (lod ? 4 : 5) + tier;
  for (let j = 0; j < nb; j++) {
    const idx = 2 + (j % 4);
    const az = j * GOLDEN + r();
    const el = rad(18 + r() * 40);
    const d = [Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)];
    const b1 = path(trunk.pts[Math.min(idx, 6)], d, 24 + r() * 14, 3, { up: 0.12, wob: 0.4 }, r);
    limbs.push({ pts: b1.pts, radii: taper(trunkR[Math.min(idx, 6)] * 0.55, 4), level: 1 });
    pads.push({ p: b1.pts[3], d: b1.dirs[3] });
  }
  pads.push({ p: trunk.pts[6], d: UP });
  return { limbs, pads, H: 100 };
}

function emitScrub(plan, lod, tier, { barkHex, seed }) {
  const wood = builder();
  const leaf = builder();
  const base = rgb(barkHex);
  plan.limbs.forEach((l, i) => tube(wood, l.pts, l.radii, { sides: i ? 4 : 6, color: barkColor(base, seed + i), flex: (t) => (i ? 0.1 * t : 0.04 * t * t) }));
  const r = seeded(seed + 8);
  const arms = lod ? 5 : [5, 8, 11][tier];
  for (const pad of plan.pads) {
    for (let a = 0; a < arms; a++) {
      const ang = (a / arms) * Math.PI * 2 + r();
      const dir = norm([Math.cos(ang), r() * 0.95 - 0.05, Math.sin(ang)]);
      const L = 15 + r() * 6;
      const segs = lod || tier === 0 ? 2 : 3;
      const pts = [];
      const widths = [];
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        pts.push(add(add(pad.p, mul(dir, L * t)), [0, L * (0.08 * t - 0.22 * t * t), 0]));
        widths.push(Math.max(3, L * 0.4 * (0.5 + 0.5 * Math.sin(Math.PI * Math.min(1, t * 1.05 + 0.04) ** 0.75))));
      }
      const shade = 0.8 + r() * 0.3;
      ribbon(leaf, pts, widths, {
        fold: 0.34, flat: tier === 0 || lod === 1, normal: (p) => norm(sub(p, add(pad.p, [0, -6, 0]))), soft: 0.75,
        color: (t) => mul([1, 1, 1], shade * lerp(0.7, 1.06, t)), flex: (t) => 0.15 + 0.85 * t,
      });
    }
  }
  return { wood, leaf };
}

// ---- 棕櫚

const PALMS = [
  { lean: 0.2, fronds: 15, len: 40, wob: 0.8 },
  { lean: -0.12, fronds: 13, len: 36, wob: 1.2 },
  { lean: 0.07, fronds: 14, len: 38, wob: 0.5 },
];

function emitPalm(o, seed, lod, tier) {
  const r = seeded(seed);
  const wood = builder();
  const leaf = builder();
  const H = 100;
  const nT = lod ? 6 : [10, 16, 22][tier];
  const topY = H * 0.86;
  const ph = r() * 6.28;
  const pts = [];
  const radii = [];
  for (let i = 0; i < nT; i++) {
    const u = i / (nT - 1);
    pts.push([o.lean * H * u * u + Math.sin(u * 4 + ph) * o.wob * u, topY * u, Math.sin(u * 3.1 + ph * 1.7) * o.wob * u]);
    // 環紋：單數段略細，樹幹才看得出一節一節的
    radii.push(3.1 * (1 - 0.3 * u) * (1 + 0.5 * Math.exp(-u * 16)) * (lod || i % 2 ? 1 : 0.93));
  }
  const dark = rgb(0x6a5a44);
  const light = rgb(0x9a8668);
  tube(wood, pts, radii, { sides: lod ? 4 : [5, 6, 7][tier], color: (t, k) => mul(mix(dark, light, (Math.round(t * (nT - 1)) % 2) * 0.8 + fbm(k * 6, t * 9, 2, seed) * 0.4), 0.85 + fbm(t * 20, k * 3, 2, seed + 1) * 0.3), flex: (t) => 0.06 * t * t });
  const crown = pts[nT - 1];
  const count = lod ? Math.round(o.fronds * 0.7) : o.fronds;
  const normal = (p) => norm(sub(p, add(crown, [0, -14, 0])));
  for (let i = 0; i < count; i++) {
    const old = i >= count - (lod ? 2 : 4);
    const az = i * GOLDEN + (r() - 0.5) * 0.3;
    const el = old ? rad(-58 + r() * 14) : rad(lerp(64, -18, (i / count) ** 0.9) + (r() - 0.5) * 8);
    const dir = [Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)];
    const len = o.len * (old ? 0.7 : 0.88 + r() * 0.24);
    const segs = lod ? 3 : [4, 5, 6][tier];
    const { pts: fp } = path(crown, dir, len, segs, { up: -0.2 - r() * 0.15, wob: 0.03 }, r);
    const widths = fp.map((_, s) => Math.max(0.5, 7.4 * (0.2 + 0.8 * Math.sin(Math.PI * Math.min(1, s / segs * 0.96 + 0.04) ** 0.7)) * (old ? 0.7 : 1)));
    const tone = old ? [1.3, 0.95, 0.52] : [1, 1, 1];
    const shade = 0.82 + r() * 0.3;
    ribbon(leaf, fp, widths, {
      fold: 0.4, normal, soft: 0.45, color: (t) => mul(tone, shade * lerp(0.7, 1.02, t)), flex: (t) => 0.2 + 0.8 * t, cell: 0, cols: 1,
    });
  }
  if (!lod) {
    // 椰子
    for (let i = 0; i < 3 + tier; i++) {
      const a = i * 2.1 + r();
      const c = add(crown, [Math.cos(a) * 3, -3.2 - r(), Math.sin(a) * 3]);
      const rr = 2 + r() * 0.4;
      const ring = [rgb(0x7d6a32), rgb(0x6b5a2a)];
      for (let k = 0; k < 2; k++) {
        const y = k ? -rr * 0.6 : rr * 0.5;
        disc(wood, add(c, [0, y, 0]), UP, rr * (k ? 0.7 : 0.95), [ring[0], ring[1]]);
      }
    }
  }
  return { wood, leaf };
}

// ---- 遠景的十字面片

/** 遠處的樹：兩三張交叉的面片貼著剪影貼圖（針葉樹在圖左半、闊葉樹在右半），不要樹幹的幾何 */
function emitFar(kind, tall) {
  const leaf = builder();
  const conifer = kind === 'pine';
  const H = 100;
  const w = conifer ? 62 : 108;
  const planes = conifer ? 3 : 2;
  const [u0, v0, u1, v1] = conifer ? [0.003, 0.004, 0.497, 0.996] : [0.503, 0.004, 0.997, 0.996];
  for (let i = 0; i < planes; i++) {
    const a = (i / planes) * Math.PI;
    const d = [Math.cos(a), 0, Math.sin(a)];
    const n = norm([0, 1, 0]);
    const hw = mul(d, w / 2);
    const top = [0, H * tall, 0];
    const q = [
      leaf.vert(sub([0, 0, 0], hw), n, u0, v0, [1, 1, 1], 0.1),
      leaf.vert(add([0, 0, 0], hw), n, u1, v0, [1, 1, 1], 0.1),
      leaf.vert(add(top, hw), n, u1, v1, [1, 1, 1], 1),
      leaf.vert(sub(top, hw), n, u0, v1, [1, 1, 1], 1),
    ];
    leaf.quad(...q);
  }
  return { wood: builder(), leaf };
}

// ---------------------------------------------------------------- 對外：樹

/** 各種樹的模型清單 */
export const TREE_KINDS = ['broad', 'cherry', 'street', 'pine', 'scrub', 'palm', 'dead'];

const BARK = { broad: 0x6b5340, cherry: 0x4f3d38, street: 0x76624d, pine: 0x5d4333, scrub: 0x6a4b38, palm: 0x8a7658, dead: 0x6f675c };

/** 變化數 */
export const VARIANTS = { broad: 3, cherry: 3, street: 3, pine: 3, scrub: 3, palm: 3, dead: 2 };

/**
 * 一棵樹的幾何；高度約 100
 * @param {'broad'|'cherry'|'street'|'pine'|'scrub'|'palm'|'dead'} kind
 * @param {number} variant 0 起算
 * @param {0|1} lod 0 近景細緻、1 中景簡化
 * @param {0|1|2} tier 畫質：0 手機、1 中、2 高
 * @returns {{wood:any, leaf:any}} 兩個 BufferGeometry（wood 可能是 null）
 */
export function tree(THREE, kind, variant, lod, tier) {
  const seed = 1000 + variant * 37 + TREE_KINDS.indexOf(kind) * 211;
  const barkHex = BARK[kind];
  let out;
  if (kind === 'broad' || kind === 'cherry' || kind === 'street') {
    const o = { broad: BROADS, cherry: CHERRIES, street: STREETS }[kind][variant % 3];
    out = emitBroad(growBroad(o, seed, tier), lod, tier, { barkHex, seed });
  } else if (kind === 'dead') {
    out = emitBroad(growDead(seed, tier), lod, tier, { barkHex, seed, dead: true });
  } else if (kind === 'pine') {
    out = emitPine(growPine(PINES[variant % 3], seed, tier, lod), lod, tier, { barkHex, seed });
  } else if (kind === 'scrub') {
    out = emitScrub(growScrub(seed, tier, lod), lod, tier, { barkHex, seed });
  } else {
    out = emitPalm(PALMS[variant % 3], seed, lod, tier);
  }
  return { wood: out.wood.empty ? null : out.wood.geometry(THREE), leaf: out.leaf.empty ? null : out.leaf.geometry(THREE) };
}

/** 最遠的樹：十字面片（針葉樹 pine，其餘都用闊葉樹的圓冠）；tall 是相對高度 */
export function farTree(THREE, kind, tall = 1) {
  return emitFar(kind === 'pine' || kind === 'scrub' ? 'pine' : 'broad', tall).leaf.geometry(THREE);
}

// ---------------------------------------------------------------- 老街的植栽（天燈山城第一座牌樓前後）
// 櫻花、老松、修剪過的矮灌木各自是「樹皮＋葉」合成的單一網格，共用 textures.js 的 streetFlora 圖集（4×3 格），
// 一種變化只要一次繪圖呼叫。模型單位：樹高 100、灌木半徑約 11

/** streetFlora 圖集的格子：0～5 櫻花簇、6 針葉枝、7 針葉團、8～9 細碎灌木葉、10 小花、11 樹皮 */
const FLORA = { cols: 4, rows: 3, blossom: [0, 1, 2, 3, 4, 5], spray: 6, tuft: 7, shrub: [8, 9], flower: 10, bark: 11 };
const floraRect = (cell) => cellRect(cell, FLORA.cols, FLORA.rows);

/** 一張以 c 為中心、正面朝 face 的小面片（花簇、針葉團、灌木葉）；n 是打光用的法線；
 * twin 時再加一張和它十字交叉的，從側面看也不會只剩一條線 */
function patch(b, c, face, size, { cell, n, col, flex, roll = 0, aspect = 1, twin = false, along }) {
  const f = norm(face);
  // along：貼圖的 u 方向盡量朝這個方向（松枝從枝條往外長）
  const u = along ? norm(sub(along, mul(f, dot(along, f)))) : rotate(norm(cross(f, Math.abs(f[1]) > 0.95 ? [1, 0, 0] : UP)), f, roll);
  const v = cross(f, u);
  const [u0, v0, u1, v1] = floraRect(cell);
  const hv = mul(v, size * 0.5);
  for (const side of twin ? [u, f] : [u]) {
    const hu = mul(side, size * 0.5 * aspect);
    const at = (a, k) => add(add(c, mul(hu, a)), mul(hv, k));
    b.quad(
      b.vert(at(-1, -1), n, u0, v0, col, flex),
      b.vert(at(1, -1), n, u1, v0, col, flex),
      b.vert(at(1, 1), n, u1, v1, col, flex),
      b.vert(at(-1, 1), n, u0, v1, col, flex),
    );
  }
}

/** 樹皮收進圖集的樹皮格，再把葉子接上去 */
function floraTree(wood, leaf, span) {
  wood.fitUv(floraRect(FLORA.bark), span);
  wood.append(leaf);
  return wood;
}

/**
 * 櫻花：split 主幹在多高分枝、limbs 主枝數、spread 主枝長、el 主枝仰角（度，下限～上限）、lean 主幹傾斜、
 * curl 枝條彎曲程度、droop 外圍枝梢下垂
 */
const SAKURAS = [
  { split: 24, limbs: 4, spread: 46, el: [30, 54], lean: 0.08, curl: 0.3, droop: 0.1 },
  { split: 31, limbs: 3, spread: 42, el: [38, 62], lean: -0.05, curl: 0.38, droop: 0.06 },
];
const BLOSSOM_DARK = rgb(0xc88a96); // 樹冠裡面、背光那一側偏紫紅
const SAKURA_BARK = rgb(0xa89080);

/** 櫻花：深褐色的短主幹在低處分成三四枝，彎曲往外長，再分出細枝；枝梢是一簇一簇的花，簇和簇之間留縫 */
function emitSakura(o, seed, tier) {
  const r = seeded(seed);
  const wood = builder();
  const leaf = builder();
  const limbs = [];
  const tips = [];
  const lean = r() * 6.28;
  const nT = 5;
  const trunk = Array.from({ length: nT }, (_, i) => {
    const u = i / (nT - 1);
    return [Math.cos(lean) * o.lean * 60 * u * u + Math.sin(u * 3 + seed) * 1.2 * u, o.split * u, Math.sin(lean) * o.lean * 60 * u * u];
  });
  const trunkR = trunk.map((_, i) => 3.5 * (1 - 0.2 * (i / (nT - 1))) * (1 + 0.5 * Math.exp(-i * 1.6)));
  limbs.push({ pts: trunk, radii: trunkR, sides: [6, 7, 9][tier] });
  const top = trunk[nT - 1];
  const twigs = [0, 2, 2][tier];
  for (let j = 0; j < o.limbs; j++) {
    const az = (j / o.limbs) * Math.PI * 2 + (r() - 0.5) * 0.9;
    const el = rad(lerp(o.el[0], o.el[1], r()));
    const dir = [Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)];
    const L = o.spread * (0.82 + r() * 0.3);
    // 主枝：先往外斜出，再慢慢往上彎（櫻花的枝條是彎的，不是直的）
    const main = path(add(top, mul([dir[0], 0, dir[2]], 2)), dir, L, 6, { up: o.curl * 0.2, wob: o.curl }, r);
    const r1 = trunkR[nT - 1] * 0.62;
    limbs.push({ pts: main.pts, radii: taper(r1, main.pts.length, 0.3), sides: [4, 5, 6][tier] });
    tips.push({ p: main.pts[6], d: main.dirs[6] });
    for (let s = 0; s < 3; s++) {
      const idx = 2 + s + (s === 2 ? 1 : 0);
      const d0 = main.dirs[idx];
      const side = norm(cross(d0, UP));
      const turn = rad(32 + r() * 26) * (s % 2 ? 1 : -1);
      const d1 = norm(add(add(mul(d0, Math.cos(turn)), mul(side, Math.sin(turn))), [0, 0.15 - o.droop, 0]));
      const L2 = L * (0.62 - s * 0.08) * (0.85 + r() * 0.3);
      const sub2 = path(main.pts[idx], d1, L2, 4, { up: 0.04, droop: o.droop, wob: o.curl * 1.2 }, r);
      limbs.push({ pts: sub2.pts, radii: taper(r1 * (0.6 - s * 0.08), 5, 0.3), sides: [3, 4, 5][tier] });
      tips.push({ p: sub2.pts[4], d: sub2.dirs[4] });
      for (let t = 0; t < twigs; t++) {
        const k = 2 + t;
        const d2 = norm(add(rotate(sub2.dirs[k], UP, (t ? 1 : -1) * (0.6 + r() * 0.5)), [0, 0.2 - o.droop, 0]));
        const tw = path(sub2.pts[k], d2, L2 * (0.45 + r() * 0.2), 3, { up: 0.05, droop: o.droop, wob: 0.4 }, r);
        limbs.push({ pts: tw.pts, radii: taper(r1 * 0.22, 4, 0.35), sides: 3 });
        tips.push({ p: tw.pts[3], d: tw.dirs[3] });
        tips.push({ p: mix(tw.pts[1], tw.pts[2], 0.5), d: tw.dirs[2] });
      }
      tips.push({ p: sub2.pts[2], d: sub2.dirs[2] });
    }
  }
  limbs.forEach((l, i) => tube(wood, l.pts, l.radii, {
    sides: l.sides, color: barkColor(SAKURA_BARK, seed + i), flex: (t) => (i ? 0.05 + 0.12 * t : 0.02 * t * t),
  }));
  // 樹冠的中心與半徑（打光法線往外撐、裡面暗外面亮）
  const lo = tips.reduce((m, t) => m.map((v, a) => Math.min(v, t.p[a])), [1e9, 1e9, 1e9]);
  const hi = tips.reduce((m, t) => m.map((v, a) => Math.max(v, t.p[a])), [-1e9, -1e9, -1e9]);
  const center = mul(add(lo, hi), 0.5);
  const radii = mul(sub(hi, lo), 0.5).map((v) => Math.max(8, v));
  const per = [2, 4, 6][tier];
  for (const tip of tips) {
    // 花簇的中心比枝梢再往前一點，細枝的末端才包在花裡面，不會戳出來
    const at = add(tip.p, mul(tip.d, 3));
    for (let i = 0; i < per; i++) {
      const p = add(at, [(r() - 0.5) * 9, (r() - 0.35) * 6, (r() - 0.5) * 9]);
      const rel = div3(sub(p, center), radii);
      const out = norm(rel);
      const d = Math.min(1.1, Math.hypot(...rel));
      const up = clamp01(rel[1] * 0.5 + 0.5);
      // 亮面（外圍、上方）接近原本的淺粉白，暗面（裡面、下方）偏紫紅
      const lit = clamp01(smooth(0.2, 1, d) * 0.65 + up * 0.45) * (0.88 + r() * 0.2);
      // 面片大多朝外、往水平方向壓（鏡頭都在路面高度），樹冠頂上才不會有一片片側看成線的花
      patch(leaf, p, norm(add([out[0], out[1] * 0.4, out[2]], [(r() - 0.5) * 1.1, (r() - 0.3) * 0.5, (r() - 0.5) * 1.1])), 7.5 + r() * 5, {
        cell: FLORA.blossom[Math.floor(r() * FLORA.blossom.length)], n: norm(add(out, [0, 0.35, 0])),
        col: mix(BLOSSOM_DARK, [1.02, 1, 1.02], lit), flex: 0.5 + 0.5 * d, roll: r() * 6.28, twin: tier > 1 && i % 2 === 0,
      });
    }
  }
  return floraTree(wood, leaf, 7);
}

/** 老松：tiers 枝層數、base 最低一層的高度比例、R 最長的枝、droop 下垂、bias 往一側偏長（樹形不對稱） */
const OLDPINES = [
  { tiers: 11, base: 0.36, R: 20, droop: 0.24, bias: 0.45, lean: 0.07 },
  { tiers: 10, base: 0.42, R: 17, droop: 0.32, bias: 0.6, lean: -0.05 },
];
const PINE_BARK = rgb(0xa47e66);
/** 針葉的顏色：中深的灰綠，同一棵裡只有微微深淺（照位置用平滑雜訊混） */
const NEEDLE_TONES = [0x7c9276, 0x8a9e80, 0x72886c].map(rgb);

/** 老松：高瘦、微彎的樹幹，枝條一層一層往外伸、末端下垂，針葉一團一團長在枝上；有的層整層缺掉，裡面比較暗 */
function emitOldPine(o, seed, tier) {
  const r = seeded(seed);
  const r2 = seeded(seed + 9); // 針葉團的細節另外一串亂數，枝條骨架在各畫質都一樣
  const wood = builder();
  const leaf = builder();
  const H = 100;
  const ph = r() * 6.28;
  const nT = [6, 8, 10][tier];
  const trunk = Array.from({ length: nT }, (_, i) => {
    const u = i / (nT - 1);
    return [o.lean * H * u + Math.sin(u * 4 + ph) * 2.6 * u, H * u, Math.sin(u * 3.2 + ph * 1.3) * 2.2 * u];
  });
  const trunkR = trunk.map((p) => 3.1 * (1 - 0.86 * (p[1] / H) ** 0.9) * (1 + 0.5 * Math.exp(-p[1] / 5)));
  tube(wood, trunk, trunkR, { sides: [5, 6, 8][tier], color: barkColor(PINE_BARK, seed), flex: (t) => 0.04 * t * t });
  const at = (y) => {
    const k = (y / H) * (nT - 1);
    const i = Math.min(nT - 2, Math.floor(k));
    return { p: mix(trunk[i], trunk[i + 1], k - i), r: lerp(trunkR[i], trunkR[i + 1], k - i) };
  };
  const favor = r() * 6.28; // 枝條偏長的那一側
  const tone = (p) => {
    const n = fbm(p[0] * 0.05 + seed, p[2] * 0.05 + p[1] * 0.03, 2, seed);
    const k = clamp01(n * 1.6 - 0.3) * (NEEDLE_TONES.length - 1);
    const i = Math.min(NEEDLE_TONES.length - 2, Math.floor(k));
    return mix(NEEDLE_TONES[i], NEEDLE_TONES[i + 1], k - i);
  };
  const pads = [2, 3, 3][tier];
  for (let w = 0; w < o.tiers; w++) {
    const hf = w / (o.tiers - 1);
    // 有的層整層缺掉（自然落枝），樹形才有缺口
    if (w > 0 && w < o.tiers - 2 && fbm(w * 0.55, 3, 2, seed + 21) < 0.36) continue;
    const y = H * lerp(o.base, 0.93, hf);
    const { p: root, r: rr } = at(y);
    const count = hf > 0.8 ? 2 : 2 + Math.floor(r() * 2.2);
    for (let j = 0; j < count; j++) {
      const az = w * 2.1 + (j / count) * Math.PI * 2 + (r() - 0.5) * 1.1;
      const L = (o.R * (1 - hf) ** 0.6 * (0.6 + r() * 0.55) + 5) * (1 + o.bias * Math.cos(az - favor) * 0.6);
      const dir = [Math.cos(az), 0, Math.sin(az)];
      const pts = [];
      for (let i = 0; i <= 3; i++) {
        const t = i / 3;
        pts.push(add(root, [dir[0] * L * t, L * (0.22 * t - o.droop * t * t) + (r() - 0.5) * 1.2, dir[2] * L * t]));
      }
      tube(wood, pts, taper(Math.max(0.5, rr * 0.45), 4, 0.35), { sides: [3, 4, 4][tier], color: barkColor(PINE_BARK, seed + w * 7 + j), flex: (t) => 0.1 * t });
      for (let k = 0; k < pads; k++) {
        const t = pads === 2 ? 0.6 + k * 0.4 : 0.42 + k * 0.29;
        const c = add(mix(pts[Math.floor(t * 3)], pts[Math.min(3, Math.floor(t * 3) + 1)], (t * 3) % 1), [0, 1.5, 0]);
        const outward = Math.hypot(c[0] - trunk[0][0], c[2] - trunk[0][2]) / (L + 4);
        const shade = lerp(0.55, 1.06, clamp01(outward * 0.8 + hf * 0.35)) * (0.85 + r2() * 0.25);
        const col = mul(tone(c), shade);
        const n = norm([dir[0], 0.7, dir[2]]);
        const s = (L * 0.27 + 5.5) * (0.85 + r2() * 0.3);
        // 一層層平展的松枝：幾片朝上微微往外傾的扇形針葉片，從枝條往外散開、上下錯開一點；
        // 上面那層受光亮一點，再加兩三根往外、往下垂的針葉枝當細碎的輪廓
        const fans = tier > 1 ? 4 : 3;
        for (let q = 0; q < fans; q++) {
          const a = az + (q - (fans - 1) / 2) * 0.6 + (r2() - 0.5) * 0.3;
          const out = [Math.cos(a), 0, Math.sin(a)];
          patch(leaf, add(c, add(mul(out, s * 0.3), [0, (q % 2) * 1.4 - 0.4, 0])), norm(add([0, 1, 0], mul(out, 0.55 + r2() * 0.2))), s, {
            cell: FLORA.tuft, n, col: mul(col, q % 2 ? 1.04 : 0.96), flex: 0.3 + 0.6 * t, along: add(out, [0, -0.3, 0]), aspect: 1.25,
          });
        }
        const sprays = tier > 1 ? 3 : 2;
        for (let q = 0; q < sprays; q++) {
          const a = az + (q - (sprays - 1) / 2) * 0.9 + (r2() - 0.5) * 0.4;
          const sd = [Math.cos(a), 0, Math.sin(a)];
          const len = s * (0.7 + r2() * 0.3);
          ribbon(leaf, [c, add(c, add(mul(sd, len * 0.55), [0, len * 0.04, 0])), add(c, add(mul(sd, len), [0, -len * 0.14, 0]))], [len * 0.2, len * 0.24, len * 0.14], {
            flat: true, normal: () => n, soft: 0.8, cell: FLORA.spray, cols: FLORA.cols, lines: FLORA.rows,
            color: (u) => mul(col, lerp(0.8, 1.06, u)), flex: (u) => 0.3 + 0.7 * u,
          });
        }
      }
    }
  }
  // 樹頂一小團
  const crown = trunk[nT - 1];
  patch(leaf, add(crown, [0, 2, 0]), UP, 12, { cell: FLORA.tuft, n: UP, col: tone(crown), flex: 1, aspect: 1.2 });
  patch(leaf, add(crown, [0, 1, 0]), [1, 0.2, 0.3], 10, { cell: FLORA.tuft, n: UP, col: tone(crown), flex: 1 });
  return floraTree(wood, leaf, 12);
}

const SHRUB_LEAF = rgb(0x7e9866);
const SHRUB_FLOWERS = [0xd23a2a, 0xe8742a, 0xc8283a].map(rgb);

/** 修剪過的矮灌木：圓潤的一叢，外面貼滿細碎的小葉片；bloom 時上半部點綴紅、橘色的小花 */
function emitShrubMound(seed, tier, bloom) {
  const r = seeded(seed);
  const leaf = builder();
  const R = 11;
  const center = [0, R * 0.42, 0];
  const count = [12, 28, 44][tier];
  for (let i = 0; i < count; i++) {
    const a = i * GOLDEN + r() * 0.5;
    const e = Math.asin(lerp(-0.15, 0.98, (i + r()) / count));
    const out = [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)];
    const p = add(center, [out[0] * R * (0.78 + r() * 0.2), out[1] * R * 0.62, out[2] * R * (0.78 + r() * 0.2)]);
    const ao = lerp(0.5, 1.04, smooth(-0.2, 0.9, out[1])) * (0.88 + r() * 0.2);
    patch(leaf, p, norm(add(out, [(r() - 0.5) * 0.7, 0.2, (r() - 0.5) * 0.7])), R * (0.62 + r() * 0.26), {
      cell: FLORA.shrub[i % 2], n: norm(add(out, [0, 0.4, 0])), col: mul(SHRUB_LEAF, ao), flex: 0.2 + 0.4 * clamp01(out[1]), roll: r() * 6.28,
    });
  }
  const flowers = bloom ? [2, 4, 6][tier] : 0;
  for (let i = 0; i < flowers; i++) {
    const a = r() * 6.28;
    const e = rad(15 + r() * 65);
    const out = [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)];
    const p = add(center, [out[0] * R * 1.0, out[1] * R * 0.7, out[2] * R * 1.0]);
    patch(leaf, p, out, R * (0.22 + r() * 0.12), {
      cell: FLORA.flower, n: norm(add(out, [0, 0.5, 0])), col: mul(SHRUB_FLOWERS[Math.floor(r() * 3)], 0.9 + r() * 0.15), flex: 0.4, roll: r() * 6.28,
    });
  }
  return leaf;
}

/** 老街植栽的變化數 */
export const STREET_PLANTS = { sakura: SAKURAS.length, oldpine: OLDPINES.length, shrub: 2 };

/**
 * 老街植栽的幾何（樹皮與葉子合成一個網格，配 textures.js 的 streetFlora 圖集）
 * @param {'sakura'|'oldpine'|'shrub'} kind shrub 的變化 0 是只有葉子、1 是開紅橘小花
 * @param {number} variant
 * @param {0|1|2} tier 畫質：0 手機、1 中、2 高
 */
export function streetPlant(THREE, kind, variant, tier) {
  const seed = 5000 + variant * 41 + Object.keys(STREET_PLANTS).indexOf(kind) * 307;
  const b = kind === 'sakura' ? emitSakura(SAKURAS[variant % SAKURAS.length], seed, tier)
    : kind === 'oldpine' ? emitOldPine(OLDPINES[variant % OLDPINES.length], seed, tier)
      : emitShrubMound(seed, tier, variant % 2 === 1);
  return b.geometry(THREE);
}

// ---------------------------------------------------------------- 灌木與地被

const GREEN = [1, 1, 1];

/** 圓圓的灌木：半球殼上貼葉叢 */
function emitRound(seed, tier, cell) {
  const r = seeded(seed);
  const wood = builder();
  const leaf = builder();
  const R = 11;
  const count = [8, 12, 18][tier];
  const center = [0, 3.5, 0];
  for (let i = 0; i < count; i++) {
    const a = i * GOLDEN + r();
    const e = rad(8 + r() * 70);
    const d = [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)];
    const p = add(center, mul(d, R * (0.35 + r() * 0.3)));
    const ao = lerp(0.52, 1.02, smooth(0, 1, d[1] * 0.6 + 0.55 + r() * 0.2));
    card(leaf, p, d, R * (0.7 + r() * 0.3), { cell: cell ?? Math.floor(r() * 4), n: norm(add(d, [0, 0.3, 0])), shade: [ao * 0.82, ao], roll: r() * 6.28, flex: [0.3, 1], planes: 2 });
  }
  if (tier > 0) {
    for (let i = 0; i < 4; i++) {
      const a = i * 1.57 + r();
      tube(wood, [[0, 0, 0], [Math.cos(a) * 3, 3, Math.sin(a) * 3], [Math.cos(a) * 5, 6.4, Math.sin(a) * 5]], [0.7, 0.5, 0.35], { sides: 3, color: barkColor(rgb(0x5d4a38), seed + i), cap: false });
    }
  }
  return { wood, leaf };
}

/** 蕨、竹枝、鼠尾草、乾枝這類單格圖集的叢生植物 */
function emitRosette(seed, tier, { cell, cols = 2, count, size, up = 0.55, planes = 1, tone = GREEN }) {
  const r = seeded(seed);
  const leaf = builder();
  const n = count[tier];
  for (let i = 0; i < n; i++) {
    const a = i * GOLDEN + r() * 0.4;
    const out = norm([Math.cos(a), up + r() * 0.35, Math.sin(a)]);
    const ao = 0.7 + r() * 0.35;
    card(leaf, [Math.cos(a) * 0.8, 0, Math.sin(a) * 0.8], out, size * (0.75 + r() * 0.4), { cell, cols, n: norm(add(UP, mul(out, 0.5))), tone, shade: [ao * 0.78, ao], roll: r() * 0.7, planes, flex: [0.2, 1], aspect: 1 });
  }
  return { wood: builder(), leaf };
}

/** 乾枯灌木：許多細枝，只有稀疏的小葉 */
function emitDry(seed, tier) {
  const r = seeded(seed);
  const wood = builder();
  const leaf = builder();
  const n = [6, 8, 11][tier];
  const base = rgb(0x7d6a50);
  for (let i = 0; i < n; i++) {
    const a = i * GOLDEN + r();
    const el = rad(40 + r() * 35);
    const d = [Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)];
    const { pts, dirs } = path([0, 0, 0], d, 15 + r() * 8, 3, { up: 0.1, wob: 0.5 }, r);
    tube(wood, pts, taper(0.8, 4, 0.25), { sides: 3, color: () => mul(base, 0.8 + r() * 0.4), flex: (t) => 0.3 * t });
    card(leaf, pts[3], dirs[3], 11 + r() * 5, { cell: 3, n: norm(add(d, UP)), shade: [0.75, 1], roll: r() * 6.28, planes: 2 });
    if (tier > 0) card(leaf, pts[2], dirs[2], 8, { cell: 3, n: norm(add(d, UP)), shade: [0.7, 0.95], roll: r() * 6.28, planes: 1 });
  }
  return { wood, leaf };
}

/** 九重葛：拱起的長藤，花苞成團，間著幾片葉 */
function emitBougainvillea(seed, tier) {
  const r = seeded(seed);
  const wood = builder();
  const leaf = builder();
  const bloom = builder();
  const n = [5, 7, 9][tier];
  const base = rgb(0x5c4634);
  for (let i = 0; i < n; i++) {
    const a = i * GOLDEN + r();
    const el = rad(45 + r() * 30);
    const d = [Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)];
    const { pts, dirs } = path([0, 0, 0], d, 20 + r() * 8, 4, { up: 0.02, droop: 0.45, wob: 0.25 }, r);
    tube(wood, pts, taper(0.9, 5, 0.3), { sides: 3, color: () => base, flex: (t) => 0.25 * t });
    for (let k = 2; k <= 4; k++) {
      const out = norm(add(dirs[k], [0, 0.4, 0]));
      card(bloom, pts[k], out, 12 + r() * 5, { cell: Math.floor(r() * 4), n: norm(add(out, UP)), shade: [0.8, 1.05], roll: r() * 6.28, planes: 2 });
      if (tier > 0 || k === 3) card(leaf, pts[k - 1], norm(add(dirs[k - 1], [0.1, 0.2, 0])), 9, { cell: 3, n: UP, shade: [0.7, 0.95], roll: r() * 6.28, planes: 1 });
    }
  }
  return { wood, leaf, bloom };
}

/** 龍舌蘭：一圈一圈往外撐的厚葉片，葉尖有刺 */
function emitAgave(seed, tier) {
  const r = seeded(seed);
  const leaf = builder();
  const n = [10, 14, 18][tier];
  for (let i = 0; i < n; i++) {
    const ring = i / n;
    const a = i * GOLDEN + r() * 0.2;
    const el = rad(lerp(72, 14, (i % 3) / 2.2) - ring * 8 + (r() - 0.5) * 10);
    const dir = [Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)];
    const L = lerp(15, 19, r());
    const pts = [];
    const widths = [];
    const segs = 4;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      pts.push(add(add([0, 1.5, 0], mul(dir, L * t)), [0, -L * 0.2 * t * t + L * 0.12 * t * (1 - t) * 0, 0]));
      widths.push(Math.max(0.2, 3.6 * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.12) ** 0.8) * (1 - t * 0.55)));
    }
    const shade = 0.78 + r() * 0.3;
    ribbon(leaf, pts, widths, {
      fold: 0.55, normal: (p) => norm(sub(p, [0, -3, 0])), soft: 0.4, color: (t) => mul([0.78, 1, 0.9], shade * lerp(0.7, 1.08, t) * (t > 0.96 ? 0.6 : 1)), flex: (t) => 0.1 * t, cell: 0, cols: 1,
    });
  }
  return { wood: builder(), leaf };
}

/** 竹叢：幾根帶節的青竹，上半段有葉 */
function emitBamboo(seed, tier) {
  const r = seeded(seed);
  const wood = builder();
  const leaf = builder();
  const n = [4, 5, 7][tier];
  const green = rgb(0x8fa044);
  const node = rgb(0x5d6a2c);
  for (let i = 0; i < n; i++) {
    const a = i * GOLDEN + r();
    const lean = 0.07 + r() * 0.1;
    const H = 78 + r() * 40;
    const segs = [5, 7, 9][tier];
    const pts = [];
    const radii = [];
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      pts.push([Math.cos(a) * (3 + r() * 0.5) + Math.cos(a) * lean * H * t * t, H * t, Math.sin(a) * 3 + Math.sin(a) * lean * H * t * t]);
      radii.push(1.35 * (1 - 0.55 * t) * (s % 2 ? 1 : 1.12));
    }
    tube(wood, pts, radii, { sides: [4, 5, 6][tier], color: (t, k) => mul(mix(green, node, s2(t, segs)), 0.85 + fbm(k * 3, t * 8, 2, seed + i) * 0.3), flex: (t) => 0.2 * t * t });
    for (let s = Math.floor(segs * 0.45); s <= segs; s++) {
      const out = norm([Math.cos(a) + (r() - 0.5), 0.35 + r() * 0.4, Math.sin(a) + (r() - 0.5)]);
      card(leaf, pts[s], out, 22 + r() * 9, { cell: 1, n: norm(add(out, UP)), shade: [0.72, 1.02], roll: r() * 6.28, planes: 2, flex: [0.4, 1] });
    }
  }
  return { wood, leaf };
}
const s2 = (t, segs) => {
  const k = (t * segs) % 1;
  return k < 0.12 || k > 0.9 ? 0.85 : 0;
};

/** 灌木、蕨、竹等的模型清單 */
export const SHRUB_KINDS = ['round', 'fern', 'sage', 'dry', 'bougainvillea', 'agave', 'bamboo', 'brush'];

/**
 * 灌木與叢生植物的幾何
 * @returns {{wood:any, leaf:any, bloom?:any}} 沒有的部分是 null
 */
export function shrub(THREE, kind, variant, tier) {
  const seed = 2000 + variant * 29 + SHRUB_KINDS.indexOf(kind) * 131;
  let out;
  if (kind === 'round') out = emitRound(seed, tier, variant === 2 ? 0 : undefined);
  else if (kind === 'brush') out = emitRound(seed, tier, 3);
  else if (kind === 'fern') out = emitRosette(seed, tier, { cell: 0, count: [7, 9, 12], size: 17, up: 0.5 });
  else if (kind === 'sage') out = emitRosette(seed, tier, { cell: 2, count: [6, 8, 11], size: 15, up: 1.1, planes: 2 });
  else if (kind === 'dry') out = emitDry(seed, tier);
  else if (kind === 'bougainvillea') out = emitBougainvillea(seed, tier);
  else if (kind === 'agave') out = emitAgave(seed, tier);
  else out = emitBamboo(seed, tier);
  const g = (b) => (b && !b.empty ? b.geometry(THREE) : null);
  return { wood: g(out.wood), leaf: g(out.leaf), bloom: g(out.bloom) };
}

/**
 * 一叢草（圖集第 cell 格）：幾張交叉的卡片，法線朝上讓明暗跟地面一致；底部在原點
 * @param {number} cell 0 一叢、1 矮草、2 帶穗的高草、3 芒草
 */
export function tuft(THREE, cell, planes = 3) {
  const b = builder();
  card(b, [0, 0, 0], UP, 1, { cell, cols: 2, n: UP, shade: [1, 1], flex: [0, 1], planes, aspect: cell === 3 ? 1.15 : 1.05 });
  return b.geometry(THREE);
}

/** 野花叢：和草叢一樣的做法，貼野花圖集 */
export function flowerTuft(THREE, cell) {
  const b = builder();
  card(b, [0, 0, 0], UP, 1, { cell, cols: 2, n: UP, shade: [0.9, 1], flex: [0, 1], planes: 2, aspect: 0.8 });
  return b.geometry(THREE);
}

// ---------------------------------------------------------------- 石頭、倒木、樹樁、蘑菇

/** 重新算法線，位置相同的頂點共用同一條（球面的接縫才不會有裂痕） */
function weldNormals(pos, idx) {
  const key = (i) => `${Math.round(pos[i * 3] * 1000)},${Math.round(pos[i * 3 + 1] * 1000)},${Math.round(pos[i * 3 + 2] * 1000)}`;
  const sums = new Map();
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]];
    const p = (k) => [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]];
    const nrm = cross(sub(p(b), p(a)), sub(p(c), p(a)));
    for (const k of [a, b, c]) {
      const s = sums.get(key(k)) ?? [0, 0, 0];
      sums.set(key(k), add(s, nrm));
    }
  }
  const out = [];
  for (let i = 0; i < pos.length / 3; i++) out.push(...norm(sums.get(key(i))));
  return out;
}

/**
 * 稜角分明的石頭：用幾個隨機平面切出來的凸多面體，邊角倒一點圓，再疊上脊狀雜訊的裂紋；半徑約 10，底部在 -4 附近
 * @param {number} variant 0 圓鈍、1 長條、2 尖角
 * @param {0|1|2} tier 畫質
 */
export function rockModel(THREE, variant, tier) {
  const r = seeded(3000 + variant * 17);
  const planes = [];
  const count = [6, 8, 9][variant];
  for (let i = 0; i < count + 4; i++) {
    const top = i < 2;
    const a = r() * 6.28;
    const e = top ? 0.9 + r() * 0.5 : (r() - 0.55) * 1.7;
    planes.push({ n: norm([Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)]), d: (top ? 0.78 : 0.82) + r() * 0.3 });
  }
  const squash = [[1.1, 0.7, 1], [1.5, 0.62, 0.8], [0.95, 0.9, 0.95]][variant];
  const cols = [8, 9, 15][tier];
  const rows = [5, 6, 10][tier];
  const pos = [];
  const uv = [];
  const col = [];
  const k = [9, 12, 18][variant];
  const R = (d) => {
    let sum = 0;
    for (const p of planes) sum += Math.max(0, dot(p.n, d) / p.d) ** k;
    return 1 / sum ** (1 / k);
  };
  for (let j = 0; j <= rows; j++) {
    const v = j / rows;
    const phi = v * Math.PI;
    for (let i = 0; i <= cols; i++) {
      const th = (i / cols) * Math.PI * 2;
      const d = [Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th)];
      // 脊狀雜訊：1 - |2n - 1| 會在雜訊的零點拉出尖脊
      const ridge = 1 - Math.abs(fbm(d[0] * 2.2 + d[2] * 0.7 + 5, d[1] * 2.2 + d[2] * 1.9 + 3, 4, 3100 + variant) * 2 - 1);
      const grit = fbm(d[0] * 7 + d[2] * 3, d[1] * 7 + d[2] * 5, 3, 3200);
      const rr = Math.min(1.6, R(d)) * (0.86 + ridge * 0.3 + grit * 0.09);
      pos.push(d[0] * rr * squash[0], d[1] * rr * squash[1] - 0.18, d[2] * rr * squash[2]);
      uv.push(i / cols, v);
      const strata = 0.88 + 0.12 * Math.sin((d[1] * rr * squash[1]) * 9 + ridge * 3);
      const c = (0.5 + ridge ** 1.6 * 0.4 + grit * 0.16) * strata * (0.75 + clamp01(d[1] * 0.5 + 0.5) * 0.4);
      col.push(c, c, c);
    }
  }
  const idx = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i;
      const b = a + 1;
      const c = a + cols + 1;
      const d = c + 1;
      if (j > 0) idx.push(a, b, c);
      if (j < rows - 1) idx.push(b, d, c);
    }
  }
  // 以 10 為半徑的尺寸
  const scaled = pos.map((v) => v * 10);
  const nor = weldNormals(scaled, idx);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(scaled, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

/** 倒木：沿 x 軸長 70，兩端是年輪斷面，有幾個斷枝；底部貼地 */
export function logModel(THREE, tier) {
  const r = seeded(3300);
  const b = builder();
  const base = rgb(0x6a5440);
  const L = 70;
  const n = tier ? 6 : 4;
  const pts = Array.from({ length: n }, (_, i) => [(i / (n - 1) - 0.5) * L, 5.2 + Math.sin(i * 1.3) * 0.6, Math.sin(i * 0.9) * 1.4]);
  const radii = pts.map((_, i) => 5.3 - i * 0.18 + (i === 0 ? 0.3 : 0));
  tube(b, pts, radii, { sides: tier ? 8 : 6, color: barkColor(base, 3301), cap: false });
  const rings = [rgb(0xcaa879), rgb(0x9a7a52), rgb(0xc4a173), rgb(0x8a6a46)];
  disc(b, pts[0], [-1, 0, 0], radii[0] * 0.97, rings);
  disc(b, pts[n - 1], [1, 0, 0], radii[n - 1] * 0.97, rings);
  for (const [at, side] of [[1, 1], [3, -1]]) {
    const c = pts[Math.min(n - 1, at)];
    const dir = norm([r() - 0.5, 0.8, side * (0.7 + r() * 0.3)]);
    tube(b, [add(c, mul(dir, 3.5)), add(c, mul(dir, 9))], [1.3, 0.95], { sides: 4, color: barkColor(base, 3305 + at), cap: false });
    disc(b, add(c, mul(dir, 9)), dir, 0.95, [rgb(0xc4a173), rgb(0x8a6a46)]);
  }
  return b.geometry(THREE);
}

/** 樹樁：粗短的樹幹加幾條往外爬的根，頂面是年輪；高約 9、半徑約 6 */
export function stumpModel(THREE, tier) {
  const r = seeded(3400);
  const b = builder();
  const base = rgb(0x66503c);
  const n = 5;
  const pts = Array.from({ length: n }, (_, i) => [Math.sin(i) * 0.3, (i / (n - 1)) * 9, 0]);
  const radii = pts.map((_, i) => 6 * (1 + 0.38 * Math.exp(-i * 1.5)) * (1 - i * 0.015));
  tube(b, pts, radii, { sides: tier ? 9 : 7, color: barkColor(base, 3401), cap: false });
  disc(b, pts[n - 1], UP, radii[n - 1] * 0.96, [rgb(0xd2b283), rgb(0xa88860), rgb(0xcaa879), rgb(0x9a7a52), rgb(0xb8966a)]);
  const roots = tier ? 5 : 3;
  for (let i = 0; i < roots; i++) {
    const a = (i / roots) * Math.PI * 2 + r();
    const d = [Math.cos(a), 0, Math.sin(a)];
    tube(b, [add(mul(d, 5), [0, 3, 0]), add(mul(d, 8.5), [0, 0.6, 0]), add(mul(d, 11.5), [0, -1, 0])], [2.2, 1.3, 0.6], { sides: 4, color: barkColor(base, 3410 + i), cap: false });
  }
  return b.geometry(THREE);
}

/**
 * 小蘑菇：細長的白色菌柄加傘蓋；高約 3.4、傘直徑約 3.2
 * @param {number} variant 0 紅褐、1 棕色、2 米黃
 */
export function mushroomModel(THREE, variant) {
  const b = builder();
  const cap = [rgb(0xb8452e), rgb(0x8a5a36), rgb(0xe0c78a)][variant];
  const stem = rgb(0xe9e0cc);
  tube(b, [[0, 0, 0], [0.04, 1.6, 0], [0, 2.9, 0]], [0.46, 0.34, 0.3], { sides: 5, color: () => stem, cap: false, flex: (t) => 0.2 * t });
  // 傘蓋：由下緣往上收成圓頂
  const rings = [[1.7, 2.7], [1.62, 3.0], [1.25, 3.4], [0.6, 3.68]];
  const sides = 8;
  const rows = rings.map(([rr, y], i) => Array.from({ length: sides + 1 }, (_, k) => {
    const a = -(k / sides) * Math.PI * 2;
    const nrm = norm([Math.cos(a) * rr, (y - 2.3) * 0.9, Math.sin(a) * rr]);
    return b.vert([Math.cos(a) * rr, y, Math.sin(a) * rr], nrm, k / sides, i / 3, mul(cap, 0.72 + i * 0.12), 0.2);
  }));
  const apex = b.vert([0, 3.78, 0], UP, 0.5, 1, mul(cap, 1.1), 0.2);
  for (let i = 0; i < rows.length - 1; i++) for (let k = 0; k < sides; k++) b.quad(rows[i][k], rows[i][k + 1], rows[i + 1][k + 1], rows[i + 1][k]);
  for (let k = 0; k < sides; k++) b.tri(rows[3][k], rows[3][k + 1], apex);
  disc(b, [0, 2.7, 0], [0, -1, 0], 1.68, [rgb(0x4a3a2a), rgb(0xcbbf9e)]);
  return b.geometry(THREE);
}

// ---------------------------------------------------------------- 城市用

/** 樹籬：長 24、寬 8、高 9 的實心綠牆，外面再貼一層葉叢；wood 是實心的部分 */
export function hedgeModel(THREE, tier) {
  const r = seeded(3500);
  const wood = builder();
  const leaf = builder();
  const solid = [0.2, 0.3, 0.1];
  const w = 12;
  const d = 4;
  const h = 8;
  const v = (x, y, z, n) => wood.vert([x, y, z], n, 0, 0, solid, 0.05);
  const faces = [
    [[-w, 0, d], [w, 0, d], [w, h, d], [-w, h, d], [0, 0, 1]],
    [[w, 0, -d], [-w, 0, -d], [-w, h, -d], [w, h, -d], [0, 0, -1]],
    [[w, 0, d], [w, 0, -d], [w, h, -d], [w, h, d], [1, 0, 0]],
    [[-w, 0, -d], [-w, 0, d], [-w, h, d], [-w, h, -d], [-1, 0, 0]],
    [[-w, h, d], [w, h, d], [w, h, -d], [-w, h, -d], [0, 1, 0]],
  ];
  for (const f of faces) wood.quad(...f.slice(0, 4).map((p) => v(p[0] * 0.96, p[1], p[2] * 0.92, f[4])));
  const n = [20, 30, 44][tier];
  for (let i = 0; i < n; i++) {
    const side = i % 3;
    const x = lerp(-w, w, (i + r() * 0.8) / n);
    const p = side === 0 ? [x, 0.5 + r() * 6, d * 0.9] : side === 1 ? [x, 0.5 + r() * 6, -d * 0.9] : [x, h - 0.5, (r() - 0.5) * d * 1.6];
    const dir = side === 0 ? [0, 0.35, 1] : side === 1 ? [0, 0.35, -1] : [0, 1, 0];
    const ao = lerp(0.6, 1.05, clamp01(p[1] / h));
    card(leaf, p, norm(dir), 6.5 + r() * 2.5, { cell: Math.floor(r() * 4), n: norm(dir), shade: [ao * 0.85, ao], roll: r() * 6.28, planes: 1, flex: [0.1, 0.5] });
  }
  return { wood: wood.geometry(THREE), leaf: leaf.geometry(THREE) };
}

/** 植栽箱：長 16、寬 6、高 6 的箱子（box），上面長一整排小灌木（leaf） */
export function planterModel(THREE, tier) {
  const r = seeded(3600);
  const box = builder();
  const leaf = builder();
  const c = [0.78, 0.78, 0.76];
  const [w, d, h] = [8, 3, 5];
  const faces = [
    [[-w, 0, d], [w, 0, d], [w, h, d], [-w, h, d], [0, 0, 1]],
    [[w, 0, -d], [-w, 0, -d], [-w, h, -d], [w, h, -d], [0, 0, -1]],
    [[w, 0, d], [w, 0, -d], [w, h, -d], [w, h, d], [1, 0, 0]],
    [[-w, 0, -d], [-w, 0, d], [-w, h, d], [-w, h, -d], [-1, 0, 0]],
  ];
  for (const f of faces) box.quad(...f.slice(0, 4).map((p, i) => box.vert(p, f[4], i % 2 ? 1 : 0, i > 1 ? 1 : 0, c)));
  box.quad(...[[-w, h - 0.2, d], [w, h - 0.2, d], [w, h - 0.2, -d], [-w, h - 0.2, -d]].map((p) => box.vert(p, UP, 0, 0, [0.24, 0.17, 0.11])));
  const n = [5, 7, 10][tier];
  for (let i = 0; i < n; i++) {
    const x = lerp(-w + 2, w - 2, (i + 0.5) / n);
    const dir = norm([(r() - 0.5) * 0.5, 1, (r() - 0.5) * 0.7]);
    const ao = 0.75 + r() * 0.3;
    card(leaf, [x, h - 0.5, (r() - 0.5) * 2], dir, 7 + r() * 3, { cell: Math.floor(r() * 4), n: norm(add(dir, [0, 0.2, 0])), shade: [ao * 0.7, ao], roll: r() * 6.28, planes: 2 });
  }
  return { box: box.geometry(THREE), leaf: leaf.geometry(THREE) };
}
