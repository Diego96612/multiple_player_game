// 五台敞篷超跑的車身：沿車長方向一排橫切面放樣成曲面，再加燈、進氣口、擴散器等零件（不含任何廠徽或文字）
// 車頭朝 +x，y 向上，z 向右；p 是車身色的零件收集器，d 是其他顏色的零件收集器（kart-models.js 的 builder），
// d.glass 是精細版的透明玻璃收集器（手機是 null）

/** 四個輪子的位置：前後軸 x、輪距 z（輪胎中心）、半徑 */
export const WHEEL = Object.freeze({ front: 16.4, rear: -15.6, z: 11.8, r: 4.55 });
const ARCH = WHEEL.r + 0.75; // 輪拱半徑

const BLACK = 0x0b0c0f;
const TRIM = 0x18191d; // 霧黑飾件
const CARBON = 0x1f2228;
const LEATHER = 0x2a1d18;
const BAY = 0x141518;
const GLASS = 0x0e141b;
const CHROME = 0xd8dde3;
const SILVER = 0xb9bec5;
const LAMP = 0xe6f0ff; // 冷白頭燈
const TAIL = 0xff0505; // 純紅尾燈，經過色調映射還是深紅
const TAIL_SHELL = 0x3a0303; // 尾燈燈殼
const AMBER = 0xff8a10;
const PLATE = 0xe4e4de;

const lerp = (a, b, t) => a + (b - a) * t;
/** 平滑的 max：輪拱隆起和車身接得順，不會有折角 */
const smax = (a, b, k = 0.9) => 0.5 * (a + b + Math.sqrt((a - b) ** 2 + k * k));

/**
 * 一個切面（半邊，由底部中央繞到頂部中央，13 個點）
 * w 最寬處、sh 腰線高、deck 上緣高、dw 上緣寬、crown 中央相對上緣的高低、low 下車身寬、sill 側裙底、
 * well 凹槽 [寬, 底高, 顏色]（座艙、引擎室）、pinch 側腰往內凹多少（側進氣口）
 */
function section(s) {
  const { w, sh, deck, dw, crown = 0, sill = 2.4, floor = 1.8, tub = 8, well = null, pinch = 0 } = s;
  const low = s.low ?? w - 0.8;
  const pts = [
    [0, floor], [tub, floor], [tub, sill], [low - 0.4, sill], [low, sill + 1],
    [w - 0.2 - pinch, lerp(sill + 1, sh, 0.55)], [w, sh], [lerp(w, dw, 0.62), lerp(sh, deck, 0.8)], [dw, deck],
  ];
  if (well) {
    const [ww, wy] = well;
    pts.push([ww + 0.5, deck - 0.2], [ww, wy], [ww * 0.5, wy], [0, wy]);
  } else {
    for (const t of [0.28, 0.55, 0.8, 1]) pts.push([dw * (1 - t), deck + crown * (1 - (1 - t) ** 2)]);
  }
  return pts;
}

/** 輪拱內襯往內降到車身表面以下，才不會從引擎蓋或後車蓋戳出來變成一個黑洞 */
function tuck(out) {
  const [inner, lip] = [out[2], out[3]];
  for (let j = 7; j < 12; j++) {
    const [z, y] = out[j];
    if (z <= inner[0] - 1.5 || z >= lip[0]) continue;
    // 內襯在這個位置的高度 = 內點與唇之間的直線
    const t = Math.max(0, (z - inner[0]) / (lip[0] - inner[0]));
    if (t < 0.95) inner[1] = Math.min(inner[1], (y - 0.35 - lip[1] * t) / (1 - t));
  }
  inner[1] = Math.max(inner[1], WHEEL.r);
}

/** 輪拱：在輪子前後一個半徑內，側裙底面沿著圓弧抬高；u 是葉子板隆起的高度 */
function archAt(x) {
  let a = -1;
  let u = -1;
  for (const wx of [WHEEL.front, WHEEL.rear]) {
    const dx = Math.abs(x - wx);
    if (dx < ARCH) a = Math.max(a, WHEEL.r + Math.sqrt(ARCH * ARCH - dx * dx));
    const f = 1 - (dx / (ARCH + 3.5)) ** 2;
    if (f > 0) u = Math.max(u, WHEEL.r + 0.5 + (ARCH + 0.1) * Math.sqrt(f));
  }
  return [a, u];
}

/** Catmull-Rom：切面之間平滑過渡 */
const cr = (a, b, c, d, t) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
const BASE_CREASES = [2, 3, 4, 8];

/**
 * 放樣車身。keys 依 x 由車尾排到車頭；回傳查詢車身表面的函式，方便貼零件
 * facet 是稜角車身（每個面平的法線、切面不加密）
 * @param {any} p 車身色
 * @param {any} d 其他顏色
 * @param {{keys:object[], skirt?:number|null, fender?:number, waist?:number, sharp?:number[], rear?:number|null, front?:number|null, facet?:boolean}} spec
 */
function loft(p, d, spec) {
  const { keys } = spec;
  const pts = keys.map(section);
  const low = p.low;
  const fine = !low && !spec.facet;
  // 取樣位置：關鍵切面＋輪拱附近加密＋太長的空隙補點
  const xs = keys.map((k) => k.x);
  for (const wx of [WHEEL.front, WHEEL.rear]) {
    const n = low ? 2 : fine ? 16 : 6;
    for (let i = 0; i <= n; i++) xs.push(wx - ARCH * Math.cos((i / n) * Math.PI));
  }
  xs.sort((a, b) => a - b);
  const gap = low ? 7 : fine ? 0.75 : 2.6;
  const all = [];
  for (const x of xs) {
    if (x < keys[0].x || x > keys[keys.length - 1].x) continue;
    const prev = all[all.length - 1];
    if (prev != null && x - prev < (low ? 0.7 : 0.2)) continue;
    if (prev != null && x - prev > gap) {
      const n = Math.ceil((x - prev) / gap);
      for (let i = 1; i < n; i++) all.push(prev + ((x - prev) * i) / n);
    }
    all.push(x);
  }
  const keyAt = (x) => {
    let k = 0;
    while (k < keys.length - 2 && keys[k + 1].x <= x) k++;
    return k;
  };
  /** 任一個 x 的切面（含輪拱）：[z, y] × 13 */
  const at = (x) => {
    const k = keyAt(x);
    const t = Math.max(0, Math.min(1, (x - keys[k].x) / (keys[k + 1].x - keys[k].x)));
    const i = [Math.max(0, k - 1), k, k + 1, Math.min(keys.length - 1, k + 2)];
    // 凹槽交界處不做 Catmull-Rom，免得牆面鼓起來
    const sharpEdge = !!keys[k].well !== !!keys[k + 1].well || keys[k].hard;
    const out = pts[k].map((_, j) => [0, 1].map((c) => (sharpEdge
      ? lerp(pts[k][j][c], pts[k + 1][j][c], t)
      : cr(pts[i[0]][j][c], pts[i[1]][j][c], pts[i[2]][j][c], pts[i[3]][j][c], t))));
    // 俯視收腰：座艙兩側往內收，前後葉子板相對變寬
    const waist = (spec.waist ?? 0) * Math.exp(-(((x + 1) / 9) ** 2));
    for (let j = 3; j <= 8; j++) out[j][0] -= waist * (j === 8 ? 0.6 : 1);
    const [a, u] = archAt(x);
    if (a > 0) {
      out[2][1] = out[3][1] = Math.max(out[3][1], a);
      out[4][1] = smax(out[4][1], a + 0.45, 0.4);
      out[5][1] = smax(out[5][1], a + 0.7, 0.4);
      out[3][0] = Math.min(out[3][0], out[4][0] - 0.25); // 輪拱唇往外翻一點
    }
    if (u > 0) {
      const f = spec.fender ?? 0;
      out[6][1] = smax(out[6][1], u - 1.1 + f * 0.5, 0.5);
      out[7][1] = smax(out[7][1], u - 0.45 + f, 0.5);
      out[8][1] = smax(out[8][1], u + f, 0.5);
      out[6][0] += 0.3 * Math.max(0, Math.min(1, (u - 7.5) / 4)); // 輪拱外擴
      for (const j of [5, 6]) out[j][1] = Math.max(out[j][1], out[j - 1][1] + 0.25);
      for (const j of [7, 8]) out[j][1] = Math.max(out[j][1], out[j - 1][1] + 0.1);
    }
    if (a > 0) tuck(out);
    return out;
  };
  // 精細版每條帶子中間再插一點（特徵線兩側用直線外插，才不會把摺線磨圓）
  const creases = new Set([...BASE_CREASES, ...(spec.sharp ?? []), 9, 10]);
  const J = low ? [2, 3, 4, 6, 8, 9, 10, 12].map((o) => ({ o, base: true }))
    : Array.from({ length: fine ? 25 : 13 }, (_, k) => (fine ? { o: k >> 1, base: k % 2 === 0 } : { o: k, base: true }));
  const N = J.length;
  const refine = (r) => {
    if (!fine) return J.map(({ o }) => r[o]);
    const out = [];
    for (let j = 0; j < 13; j++) {
      out.push(r[j]);
      if (j === 12) break;
      const b = r[j];
      const c = r[j + 1];
      const a = j === 0 ? [-r[1][0], r[1][1]] : creases.has(j) ? [2 * b[0] - c[0], 2 * b[1] - c[1]] : r[j - 1];
      const e = j === 11 ? [-r[11][0], r[11][1]] : creases.has(j + 1) ? [2 * c[0] - b[0], 2 * c[1] - b[1]] : r[j + 2];
      out.push([0, 1].map((q) => cr(a[q], b[q], c[q], e[q], 0.5)));
    }
    return out;
  };
  const rings = all.map((x) => refine(at(x)));
  const wellOf = (xa, xb) => {
    const k = keyAt((xa + xb) / 2);
    return keys[k].well?.[2] ?? keys[k + 1].well?.[2] ?? null;
  };
  // 每一條帶子的顏色：0 底盤、1～2 輪拱內襯、3 側裙
  const strip = (j, well) => {
    if (j <= 2) return BLACK;
    if (j === 3) return spec.skirt === undefined ? null : spec.skirt;
    if (j >= 9 && well != null) return well;
    return null;
  };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => {
    const l = Math.hypot(...a) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  };
  /** 第 i 個切面第 j 點、在帶子 s 上的法線（特徵線處只看同一條帶子） */
  const normalAt = (i, j, s, wellNow) => {
    const r = rings[i];
    const { o, base } = J[j];
    const crease = j === 0 || (base && (BASE_CREASES.includes(o) || (spec.sharp ?? []).includes(o) || (wellNow && (o === 9 || o === 10))));
    const q = (jj) => (jj >= N ? [-r[N - 2][0], r[N - 2][1]] : r[jj]);
    const [a, b] = crease ? (s === j ? [r[j], r[j + 1]] : [r[j - 1], r[j]]) : [q(j - 1), q(j + 1)];
    const tp = [0, b[1] - a[1], b[0] - a[0]];
    const i0 = Math.max(0, i - 1);
    const i1 = Math.min(rings.length - 1, i + 1);
    const tx = sub([all[i1], rings[i1][j][1], rings[i1][j][0]], [all[i0], rings[i0][j][1], rings[i0][j][0]]);
    if (Math.hypot(...tp) < 1e-6) return [all[i] > 0 ? 1 : -1, 0, 0];
    return norm(cross(tx, tp));
  };
  const tris = new Map(); // 顏色 → [位置, 法線]
  const push = (color, a, b, c, na, nb, nc) => {
    if (!tris.has(color)) tris.set(color, [[], []]);
    const [pos, nor] = tris.get(color);
    const f = cross(sub(b, a), sub(c, a));
    if (Math.hypot(...f) < 1e-9) return;
    const avg = [na[0] + nb[0] + nc[0], na[1] + nb[1] + nc[1], na[2] + nb[2] + nc[2]];
    if (f[0] * avg[0] + f[1] * avg[1] + f[2] * avg[2] < 0) [b, c] = [c, b];
    if (spec.facet) {
      const fn = norm(cross(sub(b, a), sub(c, a)));
      na = nb = nc = fn;
    } else if (f[0] * avg[0] + f[1] * avg[1] + f[2] * avg[2] < 0) [nb, nc] = [nc, nb];
    pos.push(...a, ...b, ...c);
    nor.push(...na, ...nb, ...nc);
  };
  for (let i = 0; i < rings.length - 1; i++) {
    const well = wellOf(all[i], all[i + 1]);
    for (let j = 0; j < N - 1; j++) {
      const color = strip(J[j].o, well);
      const n = [normalAt(i, j, j, !!well), normalAt(i + 1, j, j, !!well), normalAt(i + 1, j + 1, j, !!well), normalAt(i, j + 1, j, !!well)];
      for (const side of [1, -1]) {
        const v = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([ii, jj]) => [all[ii], rings[ii][jj][1], rings[ii][jj][0] * side]);
        const m = n.map((q) => [q[0], q[1], q[2] * side]);
        // 四邊形沿較短的對角線切，曲面上的反光才不會碎
        const d02 = Math.hypot(...sub(v[0], v[2]));
        const d13 = Math.hypot(...sub(v[1], v[3]));
        if (d02 <= d13) {
          push(color, v[0], v[1], v[2], m[0], m[1], m[2]);
          push(color, v[0], v[2], v[3], m[0], m[2], m[3]);
        } else {
          push(color, v[0], v[1], v[3], m[0], m[1], m[3]);
          push(color, v[1], v[2], v[3], m[1], m[2], m[3]);
        }
      }
    }
  }
  // 頭尾封口：從切面中心扇形展開
  for (const [i, dir, color] of [[0, -1, spec.rear], [rings.length - 1, 1, spec.front]]) {
    const r = rings[i];
    const x = all[i];
    const cy = (r[0][1] + r[N - 1][1]) / 2;
    const nn = [dir, 0, 0];
    for (const side of [1, -1]) {
      for (let j = 0; j < N - 1; j++) {
        push(color === undefined ? null : color, [x, cy, 0], [x, r[j][1], r[j][0] * side], [x, r[j + 1][1], r[j + 1][0] * side], nn, nn, nn);
      }
    }
  }
  for (const [color, [pos, nor]] of tris) (color == null ? p : d).raw(color, pos, nor);
  const body = {
    at,
    /** 車頂表面高度（z 處） */
    top(x, z) {
      const r = at(x);
      if (Math.abs(z) >= r[6][0]) return r[6][1]; // 超出肩線就貼著肩線，燈殼才不會翹起來
      for (let j = 6; j < 12; j++) {
        const [z0, y0] = r[j];
        const [z1, y1] = r[j + 1];
        if (Math.abs(z) <= z0 && Math.abs(z) >= z1) return lerp(y0, y1, (z0 - Math.abs(z)) / Math.max(1e-6, z0 - z1));
      }
      return r[12][1];
    },
    /** 側面在高度 y 處的寬度 */
    side(x, y) {
      const r = at(x);
      for (let j = 3; j < 8; j++) {
        const [z0, y0] = r[j];
        const [z1, y1] = r[j + 1];
        if (y >= y0 && y <= y1) return lerp(z0, z1, (y - y0) / Math.max(1e-6, y1 - y0));
      }
      return r[6][0];
    },
  };
  p.body = body;
  return body;
}

// ---------- 共用零件 ----------
const K = (x, w, sh, deck, dw, crown = 0, more = {}) => ({ x, w, sh, deck, dw, crown, ...more });

/**
 * 車尾三層：上緣往後翹的鴨尾、往內收的尾燈面、下面的保桿面（保桿另外做凸出的零件）
 * @param {number} x 車尾最後面
 * @param {object} b 鴨尾前面那個切面的參數
 */
const tailKeys = (x, b, lip = 0.5) => [
  K(x, b.w - 0.9, b.sh - 0.4, b.deck - 0.5 + lip, b.dw - 1, b.crown, { sill: 5.6, hard: true }),
  K(x + 0.6, b.w - 0.3, b.sh, b.deck + lip, b.dw - 0.2, b.crown, { sill: 5 }),
  K(x + 1.8, b.w, b.sh, b.deck + lip * 0.6, b.dw, b.crown, { sill: 3.6 }),
];

/** 車尾面（x 固定）上的平面形狀：pts 是 [z, y]，往後凸出 depth */
function rearShape(d, color, x, pts, depth = 0.4, kind, bevel) {
  const draw = () => d.shape(color, pts, depth, [x + 0.05, 0, 0], [0, -Math.PI / 2, 0], bevel);
  if (kind) d.as(kind, draw);
  else draw();
}
/** 左右對稱各放一次 */
const both = (fn) => {
  for (const s of [-1, 1]) fn(s);
};
const mirrorZ = (pts, s) => pts.map(([z, y]) => [z * s, y]);

/** 保桿：圓角的凸出面（車身色），上面是車牌凹框，下面接往內斜切的擴散器與立體鰭片 */
function bumper(p, d, x, w, top, { fins = 6, diff = 'carbon', plateY = top - 1.6, deep = 3.8 } = {}) {
  p.shape(null, [[-w, 3], [w, 3], [w + 0.2, top], [-w - 0.2, top]], 0.7, [x + 0.9, 0, 0], [0, -Math.PI / 2, 0], 0.35);
  // 車牌：小一點，四周黑色凹框
  if (!d.low) d.box(BLACK, [0.3, 2.5, 6.8], [x - 0.4, plateY, 0]);
  d.box(PLATE, [0.2, 1.9, 6.2], [x - 0.5, plateY, 0]);
  // 擴散器：從車底往後上方斜切，鰭片是直角三角形
  const c = diff === 'carbon' ? CARBON : BLACK;
  d.as('carbon', () => {
    d.box(c, [deep + 0.4, 0.4, w * 2 - 1], [x + deep / 2, 2.5, 0], [0, 0, -0.32]);
    if (d.low) return;
    for (let i = 0; i < fins; i++) {
      const z = lerp(-w + 1.6, w - 1.6, i / Math.max(1, fins - 1));
      d.shape(c, [[x + deep, 2], [x - 0.2, 2], [x - 0.2, 3.6]], 0.3, [0, 0, z - 0.15]);
    }
  });
}

/** 尾燈：深紅燈殼＋裡面發亮的燈條（pts 是燈條外形，shell 是燈殼外形） */
function tailLamp(d, x, shell, lamp) {
  rearShape(d, TAIL_SHELL, x, shell, 0.35);
  rearShape(d, TAIL, x - 0.2, lamp, 0.25, 'light');
}

/** 擋風玻璃、A 柱、座椅、方向盤、後視鏡：每台車都有，形狀依參數變 */
function cockpit(p, d, b, o) {
  const { cowl, header, top, baseW, topW, seatX = -6.8, mirrorX = 7.6, pillar = BLACK } = o;
  const cy = b.top(cowl, 0) - 0.15;
  // 玻璃：弧面，邊緣往後彎
  const n = p.low ? 2 : 6;
  const glass = [];
  for (let i = 0; i <= n; i++) {
    const z = lerp(-1, 1, i / n);
    const bend = z * z * 1.6;
    glass.push([[cowl - bend, cy - bend * 0.1, z * baseW], [header - bend * 0.9, top - bend * 0.35, z * topW]]);
  }
  if (d.glass) {
    const quads = [];
    for (let i = 0; i < n; i++) {
      const [a0, a1] = glass[i];
      const [b0, b1] = glass[i + 1];
      quads.push([a0, b0, b1], [a0, b1, a1]);
    }
    d.glass.sheet(GLASS, quads);
  }
  // 窗框與 A 柱
  for (let i = 0; i < n; i++) d.bar(pillar, glass[i][1], glass[i + 1][1], 0.38);
  both((s) => d.bar(pillar, ...glass[s > 0 ? n : 0], 0.5));
  // 儀表板（黑色遮光罩）與座椅
  d.box(TRIM, [2.6, 1.6, 15], [cowl - 2.6, cy - 0.9, 0]);
  d.as('fabric', () => {
    d.box(LEATHER, [8, 2.4, 14], [seatX + 3.6, 5.2, 0]); // 坐墊
    if (p.low) {
      d.box(LEATHER, [1.6, 8, 12], [seatX - 0.6, 7.6, 0], [0, 0, -0.12]);
      return;
    }
    d.tube(LEATHER, [[seatX - 0.6, 5, 0, 6, 1.2], [seatX - 0.3, 9.4, 0, 6, 1.4], [seatX - 0.6, 13.6, 0, 5, 1.2], [seatX - 0.8, 14.2, 0, 3.4, 0.6]], 8);
    both((s) => d.tube(LEATHER, [[seatX + 0.3, 5, 6 * s, 0.8, 1.1], [seatX + 1, 9, 6.2 * s, 0.8, 1.3], [seatX + 1.3, 10.2, 5.8 * s, 0.5, 0.5]], 4));
  });
  // 方向盤與轉向柱
  if (!p.low) {
    d.as('fabric', () => d.ring(BLACK, 2.2, 0.42, [3.6, 12.6, 0], [0, Math.PI / 2 - 0.35, 0]));
    d.box(CARBON, [0.3, 0.6, 3.6], [3.6, 12.5, 0], [0, 0, 0.35]);
    d.cyl(TRIM, 0.4, 0.5, 3.4, [5.2, 11.6, 0], [0, 0, 1.2]);
  }
  // 後視鏡：細臂＋水滴殼
  both((s) => {
    const z = b.side(mirrorX, 9.4) - 0.5;
    if (p.low) {
      p.box(null, [2.2, 1.4, 2], [mirrorX - 1.2, 11.6, (z + 1) * s]);
      return;
    }
    d.bar(BLACK, [mirrorX, 9.8, (z - 0.3) * s], [mirrorX - 1, 11.2, (z + 0.7) * s], 0.3);
    p.tube(null, [[mirrorX + 0.3, 11.8, (z + 1) * s, 0.3, 0.3], [mirrorX - 0.5, 11.8, (z + 1.1) * s, 1.2, 0.85], [mirrorX - 1.8, 11.8, (z + 1.1) * s, 1.2, 0.85], [mirrorX - 2.1, 11.8, (z + 1.1) * s, 0.95, 0.6]], 8);
    d.as('glass', () => d.box(GLASS, [0.1, 1.3, 2], [mirrorX - 2.15, 11.8, (z + 1.1) * s]));
  });
}

/** 頭枕後方的駝峰：順著引擎蓋表面放樣，前高後低慢慢融進車身 */
function humps(p, b, x0, len, z = 3.6, h = 2.6, w = 2.5) {
  const n = p.low ? 3 : 9;
  both((s) => {
    const secs = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = x0 - t * len;
      const lift = h * Math.sin(Math.min(1, 0.15 + t * 1.4) * Math.PI * 0.5) * (1 - t) ** 0.9;
      const base = b.top(x, z);
      secs.push([x, base - 0.6, z * s, w * (1 - t * 0.35), lift + 0.6]);
    }
    p.tube(null, secs, p.low ? 4 : 14);
  });
}

/** 防滾桿：兩支 U 形（鍍鉻或碳纖維） */
function hoops(d, seatX, chrome) {
  const c = chrome ? CHROME : CARBON;
  d.as(chrome ? 'chrome' : 'carbon', () => both((s) => {
    d.bar(c, [seatX - 1.4, 9.5, 1.2 * s], [seatX - 1.4, 14.2, 1.4 * s], 0.42);
    d.bar(c, [seatX - 1.4, 14.2, 1.4 * s], [seatX - 1.4, 14.2, 5.4 * s], 0.42);
    d.bar(c, [seatX - 1.4, 14.2, 5.4 * s], [seatX - 1.4, 9.5, 5.8 * s], 0.42);
    if (!d.low) d.bar(c, [seatX - 1.6, 13.6, 3.4 * s], [seatX - 6.4, 10.4, 3.4 * s], 0.3);
  }));
}

/** 引擎室：周圍一圈碳纖維框；glass 時上面加一片深色玻璃蓋 */
function bayFrame(d, b, bay, glass) {
  const { x0, x1, w } = bay;
  const y = b.top((x0 + x1) / 2, w + 1) + 0.05;
  if (!d.low) {
    d.as('carbon', () => {
      both((s) => d.box(CARBON, [x1 - x0, 0.3, 1], [(x0 + x1) / 2, y, (w + 0.3) * s]));
      for (const x of [x0, x1]) d.box(CARBON, [0.8, 0.3, w * 2 + 1.2], [x, b.top(x, w) + 0.05, 0]);
    });
  }
  if (glass && d.glass) {
    const n = 4;
    const tris = [];
    for (let i = 0; i < n; i++) {
      const [za, zb] = [lerp(-w, w, i / n), lerp(-w, w, (i + 1) / n)];
      const dome = (z) => y + 0.5 * (1 - (z / w) ** 2);
      tris.push([[x0, dome(za), za], [x1, dome(za), za], [x1, dome(zb), zb]], [[x0, dome(za), za], [x1, dome(zb), zb], [x0, dome(zb), zb]]);
    }
    d.glass.sheet(GLASS, tris);
    for (let i = 1; i < 4; i++) d.box(BLACK, [0.25, 0.25, w * 2], [lerp(x0, x1, i / 4), y + 0.45, 0]); // 玻璃上的分隔條
  }
}

/** 前下擾流：薄薄一片往前伸 */
const splitter = (d, x, w, y = 2.1) => d.as('carbon', () => d.box(CARBON, [3.4, 0.4, w * 2], [x - 1.2, y, 0]));

/** 表面上的一條縫線（引擎蓋縫、車門縫），沿著 pts 一段一段貼上去 */
function seam(d, pts, wid = 0.13) {
  const tris = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b] = [pts[i], pts[i + 1]];
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const l = Math.hypot(dx, dz) || 1;
    const [ox, oz] = [(-dz / l) * wid, (dx / l) * wid];
    tris.push([[a[0] + ox, a[1], a[2] + oz], [b[0] + ox, b[1], b[2] + oz], [b[0] - ox, b[1], b[2] - oz]], [[a[0] + ox, a[1], a[2] + oz], [b[0] - ox, b[1], b[2] - oz], [a[0] - ox, a[1], a[2] - oz]]);
  }
  d.sheet(TRIM, tris);
}
/** 沿著車頂表面畫一條線：從 (x0,z0) 到 (x1,z1) */
function topLine(d, b, x0, z0, x1, z1, n = 18) {
  if (d.low) return; // 手機看不到縫線
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const x = lerp(x0, x1, i / n);
    const z = lerp(z0, z1, i / n);
    pts.push([x, b.top(x, z) + 0.1, z]);
  }
  seam(d, pts);
}
/** 沿著側面畫一條直立的線（車門縫） */
function sideLine(d, b, x, y0, y1, s, lean = 0) {
  if (d.low) return;
  const pts = [];
  for (let i = 0; i <= 4; i++) {
    const y = lerp(y0, y1, i / 4);
    const xx = x + lean * (i / 4);
    pts.push([xx, y, (b.side(xx, y) + 0.05) * s]);
  }
  const tris = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, c] = [pts[i], pts[i + 1]];
    tris.push([[a[0] - 0.1, a[1], a[2]], [a[0] + 0.1, a[1], a[2]], [c[0] + 0.1, c[1], c[2]]], [[a[0] - 0.1, a[1], a[2]], [c[0] + 0.1, c[1], c[2]], [c[0] - 0.1, c[1], c[2]]]);
  }
  d.sheet(BLACK, tris);
}

/** 貼在側面的平面零件（側進氣口、側刀）：外形是 [x, y]，z 跟著車身側面走 */
function sidePanel(d, color, outline, s, lift = 0.08, kind) {
  const c = outline.reduce((a, q) => [a[0] + q[0] / outline.length, a[1] + q[1] / outline.length], [0, 0]);
  const at = (q) => [q[0], q[1], (d.body.side(q[0], q[1]) + lift) * s];
  const tris = [];
  for (let i = 0; i < outline.length; i++) tris.push([at(c), at(outline[i]), at(outline[(i + 1) % outline.length])]);
  const draw = () => d.sheet(color, tris);
  if (kind) d.as(kind, draw);
  else draw();
}

/** 車頭表面上的平面片（頭燈）：outline 是 [x, z]，y 跟著車頂表面；lamp 時上面再蓋一片透明燈罩 */
function topLamp(d, color, outline, s, lift = 0.1, kind = 'light') {
  const at = (q, up = 0) => [q[0], d.body.top(q[0], q[1]) + lift + up, q[1] * s];
  const c = outline.reduce((a, q) => [a[0] + q[0] / outline.length, a[1] + q[1] / outline.length], [0, 0]);
  const tris = [];
  for (let i = 0; i < outline.length; i++) tris.push([at(c), at(outline[i]), at(outline[(i + 1) % outline.length])]);
  d.as(kind, () => d.sheet(color, tris));
  if (kind === 'lamp' && d.glass) d.glass.sheet(GLASS, tris.map((t) => t.map((q) => [q[0], q[1] + 0.25, q[2]])));
}
/** 頭燈：黑色燈殼＋發亮的燈條（燈條比燈殼小一圈） */
function headLamp(d, shell, lamp, s) {
  if (!d.low) topLamp(d, BLACK, shell, s, 0.08, 'plastic');
  topLamp(d, LAMP, lamp, s, 0.16, 'lamp');
}
/** 車頭正面（封口）上的平面零件 */
function frontShape(d, color, x, pts, kind, depth = 0.4) {
  const draw = () => d.shape(color, pts, depth, [x - 0.3, 0, 0], [0, Math.PI / 2, 0]);
  if (kind) d.as(kind, draw);
  else draw();
}
/** 有深度的進氣口：凸出的外框、很暗的內面、幾條橫格柵 */
function intake(d, x, pts, slats = 2) {
  frontShape(d, TRIM, x + 0.3, pts, 'plastic', 0.5);
  const c = pts.reduce((a, q) => [a[0] + q[0] / pts.length, a[1] + q[1] / pts.length], [0, 0]);
  const inner = pts.map(([z, y]) => [c[0] + (z - c[0]) * 0.85, c[1] + (y - c[1]) * 0.75]);
  frontShape(d, 0x030304, x + 0.55, inner, 'rubber', 0.3);
  if (d.low) return;
  const ys = pts.map((q) => q[1]);
  const zs = pts.map((q) => q[0]);
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  for (let i = 1; i <= slats; i++) d.box(CARBON, [0.4, 0.18, (Math.max(...zs) - Math.min(...zs)) * 0.8], [x + 0.75, lerp(y0, y1, i / (slats + 1)), c[0]]);
}

const hexagon = (cz, cy, rz, ry) => [0, 1, 2, 3, 4, 5].map((i) => {
  const a = (i / 6) * Math.PI * 2;
  return [cz + Math.cos(a) * rz, cy + Math.sin(a) * ry];
});
const circle = (cz, cy, r, n = 14, ry = r) => Array.from({ length: n }, (_, i) => [cz + Math.cos((i / n) * Math.PI * 2) * r, cy + Math.sin((i / n) * Math.PI * 2) * ry]);

const SEAT = [8.6, 3.2, LEATHER];

/**
 * 用幾個高度產生一台車的切面：腰線從前輪拱後緣到後輪拱是一條乾淨的線（前低後高）
 * belt [前, 後] 車門腰線、rear 後車蓋、hood [靠擋風玻璃, 鼻尖] 引擎蓋中央、drop 腰線到肩線的落差、
 * lower 整台再壓低、wedge 腰線從前葉子板到車尾一條直斜線（車頭再往鼻尖收）
 */
function bodyKeys(o) {
  const { tail = -27.2, nose = 28, w = 14.3, belt = [10.4, 11.2], rear = 11.9, hood = [10, 6], drop = 2.2, tailCrown = 0.3, lip = 0.4, bay, seat = SEAT, pinch = [0, 0, 0], lower = 0, wedge = false, cw = 0 } = o;
  const L = (y) => y - lower;
  // 直斜線：鼻尖到車尾的腰線
  const line = (x, y) => (wedge && x <= 11 ? lerp(L(belt[0]), L(rear), (11 - x) / (11 - tail)) : L(y));
  const k = (x, ww, deck, dw, crown, more) => K(x, ww, line(x, deck) - drop, line(x, deck), dw, crown, more);
  const base = k(tail + 1.8, w, rear, w - 1.9, tailCrown);
  const bayWell = [bay.w, bay.y, BAY];
  return [
    ...tailKeys(tail, base, lip),
    k(-23.6, w, rear, w - 2.2, tailCrown * 0.5),
    k(-23, w, rear, w - 2.6, 0, { well: bayWell }),
    k(-12.2, w - 0.1, rear - 0.2, w - 3, 0, { well: bayWell }),
    k(-11.2, w - 0.3, belt[1] + 0.2, w - 3.2, 0.5, { pinch: pinch[0] }),
    k(-9.4, w - 0.4, belt[1], w - 3.4, 0.2, { pinch: pinch[1] }),
    k(-8.4, w - 0.5, belt[1], w - 3.4, 0, { well: seat, pinch: pinch[1] }),
    k(-2, w - 0.5, lerp(belt[1], belt[0], 0.45), w - 3.3, 0, { well: seat, pinch: pinch[2] }),
    k(5.8, w - 0.4, belt[0] + 0.05, w - 3.1, 0, { well: seat }),
    k(6.6, w - 0.3, belt[0], w - 2.9, L(hood[0]) - line(6.6, belt[0])),
    k(11, w - 0.1, belt[0] - 0.4, w - 2.7, L(hood[0]) - 0.5 - line(11, belt[0] - 0.4) - cw),
    k(21, w - 0.3, lerp(belt[0] - 0.4, hood[1], 0.42), w - 3.1, -0.9 - cw),
    k(25.4, w - 1, hood[1] + 1.2, w - 4, -0.4, { sill: 2.5 }),
    k(nose, w - 2.8, hood[1] + 0.1, w - 6.4, -0.1, { sill: 2.6 }),
  ];
}

// ---------- 五台車 ----------
/** 每台車：放樣切面、細節、排氣口位置（x 固定在車尾）、引擎室 */
export const BODIES = {
  // 圓潤水滴、厚實肩線、大六角水箱罩、整片側刀、細長 LED 燈帶、橫向尾燈＋整排格柵、左右各一方形排氣
  r8: {
    exhaust: { tips: [[-28, 4.2, -9], [-28, 4.2, 9]], shape: 'square' },
    bay: { x0: -22.6, x1: -11.6, w: 7.4, y: 6.3 },
    build(p, d) {
      const b = d.body = loft(p, d, {
        rear: BLACK,
        fender: -0.2,
        waist: 0.4,
        keys: bodyKeys({ w: 13.9, belt: [10.7, 11.3], rear: 11.9, hood: [10.1, 6.4], drop: 1.5, bay: this.bay, tail: -27.2, nose: 27.8 }),
      });
      cockpit(p, d, b, { cowl: 10.4, header: 4.4, top: 15.2, baseW: 11.4, topW: 9.8 });
      hoops(d, -6.8, true);
      humps(p, b, -8.6, 13, 3.6, 2, 2.6);
      bayFrame(d, b, this.bay, true);
      // 側刀：車門後方一整片亮銀飾板，從腰線切到側裙
      both((s) => {
        d.as('chrome', () => sidePanel(d, SILVER, [[-9.6, 8.6], [-6.4, 8.4], [-7.4, 3.6], [-10.6, 3.8]], s, 0.12));
        sidePanel(d, BLACK, [[-9.8, 7.4], [-8, 7.3], [-8.4, 5], [-10.2, 5.1]], s, 0.2);
        sideLine(d, b, 8.4, 3.8, 9.2, s, -0.6);
      });
      // 車頭：大六角單框水箱罩（鍍鉻框）、兩側方形進氣、細長 LED 燈帶
      intake(d, 27.8, [[-5.6, 3.2], [5.6, 3.2], [6.6, 4.8], [4.6, 5.9], [-4.6, 5.9], [-6.6, 4.8]], 3);
      frontShape(d, CHROME, 27.9, [[-6.1, 2.9], [6.1, 2.9], [7.1, 4.8], [4.9, 6.2], [-4.9, 6.2], [-7.1, 4.8]], 'chrome', 0.3);
      both((s) => {
        intake(d, 27.5, mirrorZ([[7.8, 3], [10.8, 3.2], [10.4, 5], [8, 5]], s), 1);
        // 橫向細長燈帶，外側往後折一個角
        headLamp(d, [[26.4, 6.4], [25.9, 10.6], [24.2, 12.4], [23.2, 12.1], [24.7, 10.4], [25, 6.4]], [[26, 6.9], [25.5, 10.5], [24, 11.9], [23.7, 11.8], [25.1, 10.3], [25.4, 6.9]], s);
      });
      splitter(d, 28, 11);
      topLine(d, b, 26.4, -5, 11.6, -5.6);
      topLine(d, b, 26.4, 5, 11.6, 5.6);
      topLine(d, b, 11.6, -5.6, 11.6, 5.6);
      // 車尾：橫向尾燈、整排散熱格柵、方形排氣
      both((s) => tailLamp(d, -27.3,
        mirrorZ([[3, 7.6], [12.4, 7.9], [12.6, 9.4], [3, 9.2]], s),
        mirrorZ([[6, 8.2], [12, 8.4], [12, 9], [6.2, 8.9]], s)));
      if (!d.low) for (let i = 0; i < 6; i++) d.box(TRIM, [0.3, 0.22, 22], [-27.25, 6 + i * 0.3, 0]);
      bumper(p, d, -27.4, 12.4, 5.8, { fins: 7, plateY: 4.6 });
    },
  },

  // 車頭最低、葉子板高高隆起、引擎蓋中央下凹、往上往後拉長的直立頭燈、前保兩片細鬚、砲口圓尾燈、中央三管
  f458: {
    exhaust: { tips: [[-28.4, 5, -2.4], [-28.4, 6, 0], [-28.4, 5, 2.4]], shape: 'round', center: true },
    bay: { x0: -22.6, x1: -12, w: 7, y: 6.2 },
    build(p, d) {
      const b = d.body = loft(p, d, {
        rear: null,
        fender: 0.4,
        waist: 1.1,
        keys: bodyKeys({ w: 14.2, belt: [10.3, 11.1], rear: 11.8, hood: [9.8, 5.6], drop: 2.3, cw: 0.5, bay: this.bay, tail: -27.4, nose: 28.2, pinch: [0, 0.6, 0.3] }),
      });
      cockpit(p, d, b, { cowl: 10.4, header: 4.4, top: 15.2, baseW: 11.2, topW: 9.6 });
      humps(p, b, -8.6, 14, 3.8, 2.7, 2.6);
      bayFrame(d, b, this.bay, true);
      both((s) => {
        sideLine(d, b, 8, 3.8, 8.6, s, -0.8);
        sidePanel(d, BLACK, [[-10.4, 8], [-8.2, 7.8], [-9, 6], [-10.8, 6.3]], s, 0.15); // 細長側進氣
      });
      // 車頭：寬嘴、兩片細鬚、從鼻尖往後往上拉長的直立頭燈
      intake(d, 28.2, [[-7, 2.4], [7, 2.4], [6.2, 3.8], [-6.2, 3.8]], 1);
      both((s) => {
        intake(d, 28, mirrorZ([[6, 2.6], [10.2, 2.9], [9, 4.2], [6.2, 4]], s), 1);
        if (!d.low) for (const z of [7.4, 8.6]) d.box(CARBON, [2.4, 1.4, 0.25], [27.8, 3.4, z * s]); // 細鬚
        // 從鼻尖往後往上拉長的直立長條
        headLamp(d, [[26.8, 8.6], [24.6, 11.4], [21, 12.8], [20.2, 12.2], [23.4, 10.2], [26, 7.8]],
          [[26.4, 8.6], [24.4, 11], [21.2, 12.3], [20.9, 12], [23.6, 10.3], [25.8, 8.2]], s);
        topLamp(d, AMBER, [[21.4, 12.5], [20.6, 12.7], [20.4, 12.3], [21, 12.1]], s, 0.16);
      });
      splitter(d, 28.4, 10.4);
      topLine(d, b, 26.8, -4, 11.4, -5);
      topLine(d, b, 26.8, 4, 11.4, 5);
      topLine(d, b, 11.4, -5, 11.4, 5);
      // 車尾：像砲口凸出來的圓尾燈、黑網下保、中央三管
      both((s) => {
        d.cyl(TAIL_SHELL, 1.7, 1.9, 1.2, [-27.5, 8.8, 9.6 * s], [0, 0, Math.PI / 2], d.low ? 6 : 18);
        rearShape(d, TAIL, -28.1, circle(9.6 * s, 8.8, 1.25, d.low ? 8 : 16), 0.2, 'light');
        if (!d.low) d.as('light', () => d.ring(TAIL, 0.6, 0.12, [-28.35, 8.8, 9.6 * s], [0, Math.PI / 2, 0]));
      });
      rearShape(d, BLACK, -27.4, [[-6.4, 3.6], [6.4, 3.6], [6, 7], [-6, 7]], 0.3);
      bumper(p, d, -27.6, 12.2, 5.2, { fins: 4, plateY: 7.4, deep: 3.2 });
    },
  },

  // 寬扁雙格進氣、車側大凹面＋橫鰭分上下兩層的大進氣口、尾部中段下凹、巨大黑擴散器、左右大圓排氣
  f488: {
    exhaust: { tips: [[-28.2, 5.6, -7], [-28.2, 5.6, 7]], shape: 'round' },
    bay: { x0: -22.8, x1: -12, w: 7.2, y: 6.5 },
    build(p, d) {
      const b = d.body = loft(p, d, {
        rear: null,
        skirt: TRIM,
        fender: 0.3,
        waist: 1.3,
        keys: bodyKeys({ w: 14.4, belt: [10.4, 11.2], rear: 12.1, hood: [9.9, 5.8], drop: 2.2, cw: 0.3, tailCrown: -1.3, lip: 0.6, bay: this.bay, tail: -27.2, nose: 28, pinch: [1.8, 2.6, 1.2] }),
      });
      cockpit(p, d, b, { cowl: 10.4, header: 4.4, top: 15.3, baseW: 11.4, topW: 9.8 });
      humps(p, b, -8.6, 13, 3.6, 2.4, 2.5);
      bayFrame(d, b, this.bay, false);
      if (d.glass) d.glass.sheet(GLASS, [[[-23.6, 11.4, -6], [-22.4, 12.4, -6], [-22.4, 12.4, 6]], [[-23.6, 11.4, -6], [-22.4, 12.4, 6], [-23.6, 11.4, 6]]]); // 後擋小玻璃
      both((s) => {
        // 車側大凹面裡的大進氣口，被一片橫鰭分成上下兩層
        sidePanel(d, 0x050506, [[-13.2, 8.6], [-8, 8.2], [-9.4, 4.2], [-13.4, 4.6]], s, 0.06);
        if (!d.low) sidePanel(p, null, [[-13.2, 6.7], [-8.6, 6.5], [-8.7, 6], [-13.2, 6.1]], s, 0.3);
        sideLine(d, b, 8.2, 3.8, 9, s, -0.7);
      });
      // 車頭：寬扁的雙格進氣口
      both((s) => {
        intake(d, 28, mirrorZ([[0.6, 2.4], [9.4, 2.4], [9.6, 4.2], [0.6, 4.4]], s), 2);
        // 往後拉長的水滴形
        headLamp(d, [[26.8, 9.2], [26.2, 10.8], [24.4, 12], [21.6, 12.7], [23.6, 11.1], [25.4, 9.3]],
          [[26.4, 9.5], [26, 10.6], [24.4, 11.6], [22.4, 12.3], [24, 11], [25.4, 9.8]], s);
        topLamp(d, BLACK, [[26.6, 5.8], [26, 7.6], [24.4, 7], [25, 5.4]], s, 0.12, 'plastic'); // 引擎蓋兩側的導流孔
      });
      d.box(CARBON, [1, 2, 0.5], [27.8, 3.4, 0]);
      splitter(d, 28.2, 11);
      topLine(d, b, 26.8, -4.4, 11.4, -5.2);
      topLine(d, b, 26.8, 4.4, 11.4, 5.2);
      topLine(d, b, 11.4, -5.2, 11.4, 5.2);
      // 車尾：扁圓尾燈（燈殼＋LED 環）、吹氣式尾翼的縫、巨大黑擴散器
      both((s) => {
        tailLamp(d, -27.3, circle(10 * s, 9, 2.2, d.low ? 10 : 16, 1.2), circle(10 * s, 9, 1.7, d.low ? 10 : 16, 0.75));
        if (!d.low) rearShape(d, TAIL_SHELL, -27.65, circle(10 * s, 9, 1, 12, 0.4), 0.15);
      });
      d.box(BLACK, [2.4, 0.3, 12], [-25.8, 10.1, 0]); // 尾翼吹氣縫
      bumper(p, d, -27.4, 12.8, 5.8, { fins: 8, plateY: 7.2, deep: 5, diff: 'black' });
    },
  },

  // 全車稜角折面、楔形直線上升、Y 字日行燈、多角形側進氣、六角網、Y 形尾燈、左右雙圓排氣
  huracan: {
    exhaust: { tips: [[-27.8, 5, -8.2], [-27.8, 5, -5.8], [-27.8, 5, 5.8], [-27.8, 5, 8.2]], shape: 'round', small: true },
    bay: { x0: -22.4, x1: -11.8, w: 7.4, y: 6.5 },
    build(p, d) {
      const b = d.body = loft(p, d, {
        rear: BLACK,
        skirt: TRIM,
        sharp: [5, 6, 7],
        facet: true,
        fender: -0.5,
        waist: 1,
        keys: bodyKeys({ w: 14.2, belt: [10.2, 11.2], rear: 12.1, hood: [9.8, 5.2], drop: 2.4, wedge: true, bay: this.bay, tail: -27, nose: 28, pinch: [0, 0.8, 0.4] }),
      });
      cockpit(p, d, b, { cowl: 10, header: 4.4, top: 15.2, baseW: 11.4, topW: 9.8 });
      humps(p, b, -8.6, 13, 3.6, 2.2, 2.6);
      bayFrame(d, b, this.bay, false);
      both((s) => {
        sidePanel(d, 0x050506, [[-12.6, 8.4], [-8.4, 7.8], [-9.4, 5.6], [-11.4, 4.4], [-12.8, 5.2]], s, 0.12); // 多角形側進氣
        sideLine(d, b, 8, 3.6, 8.4, s, -1.4);
      });
      // 車頭：三角大進氣口、Y 字日行燈
      both((s) => {
        intake(d, 28, mirrorZ([[3, 2.2], [10.4, 2.2], [9.8, 3.6], [4.4, 3.2]], s), 1);
        if (!d.low) topLamp(d, BLACK, [[27, 6.4], [25.4, 11.6], [22.8, 12.6], [22.4, 11.2], [25.2, 6.4]], s, 0.08, 'plastic');
        // 大 Y：一條斜的粗燈條，中間分岔一條往內前方
        topLamp(d, LAMP, [[26.5, 7.2], [25.8, 7.6], [23.8, 11.8], [23, 11.7], [25.2, 7.4]], s, 0.16, 'lamp');
        topLamp(d, LAMP, [[25.4, 9.8], [24.7, 10], [23.6, 7.2], [24.4, 7]], s, 0.16, 'lamp');
      });
      splitter(d, 28.4, 11.2, 2);
      topLine(d, b, 27, -3.8, 10.8, -6.2);
      topLine(d, b, 27, 3.8, 10.8, 6.2);
      // 車尾：六角網、Y 形尾燈
      both((s) => {
        rearShape(d, TAIL_SHELL, -27, mirrorZ([[4, 7.6], [13, 8.2], [12.8, 10.6], [4, 10.2]], s), 0.3);
        rearShape(d, TAIL, -27.2, mirrorZ([[8, 8.8], [12.6, 9.1], [12.4, 9.5], [8, 9.3]], s), 0.25, 'light');
        rearShape(d, TAIL, -27.2, mirrorZ([[7.6, 9.3], [8.1, 9.1], [9.6, 10.3], [9.1, 10.4]], s), 0.25, 'light');
        rearShape(d, TAIL, -27.2, mirrorZ([[7.6, 9], [8.1, 9.1], [9.6, 8], [9.1, 7.9]], s), 0.25, 'light');
      });
      if (!d.low) {
        for (const z of [-7.2, -2.4, 2.4, 7.2]) {
          rearShape(d, TRIM, -26.95, hexagon(z, 6.6, 2.3, 1.1), 0.3);
          rearShape(d, 0x050506, -27.2, hexagon(z, 6.6, 1.8, 0.8), 0.2);
        }
      }
      bumper(p, d, -27.2, 12.6, 5.4, { fins: 6, plateY: 9.2, deep: 4 });
    },
  },

  // 初代 NSX-T：最低最長最纖細、長車尾、黑色車頂梁與 A 柱、貫穿尾燈帶、一體拱形尾翼、黑腰線、跳燈蓋
  nsx: {
    exhaust: { tips: [[-29.4, 3.8, -7.4], [-29.4, 3.8, -5.4], [-29.4, 3.8, 5.4], [-29.4, 3.8, 7.4]], shape: 'oval', small: true },
    bay: { x0: -22.8, x1: -12.4, w: 7, y: 5.4 },
    build(p, d) {
      const b = d.body = loft(p, d, {
        rear: null,
        skirt: null,
        fender: -0.4,
        waist: 0.7,
        keys: bodyKeys({ w: 13.7, belt: [10.8, 10.9], rear: 11.6, hood: [10, 5.8], drop: 2, lower: 0.6, lip: 0.2, bay: this.bay, tail: -28.6, nose: 28.6, seat: [8.4, 3, LEATHER] }),
      });
      // 戰機座艙：玻璃包到兩側，A 柱與車頂梁是黑的
      cockpit(p, d, b, { cowl: 10.8, header: 3.2, top: 14.9, baseW: 11.6, topW: 9.2, mirrorX: 7.4 });
      d.as('plastic', () => both((s) => {
        d.bar(BLACK, [3.2, 14.4, 9 * s], [-7.2, 13.6, 8.6 * s], 0.45); // 黑色車頂梁（拿掉車頂板後留下的框）
        d.bar(BLACK, [-7.2, 13.6, 8.6 * s], [-10.6, 10.2, 11.6 * s], 0.45);
      }));
      if (!d.low) d.box(BLACK, [1.2, 0.6, 17.6], [-7.2, 13.7, 0]);
      humps(p, b, -8.8, 14, 3.6, 1.4, 2.6);
      bayFrame(d, b, this.bay, true);
      // 一體拱形尾翼：兩端從後葉子板頂端長出來，中段懸在車尾上方
      const wing = [];
      const n = p.low ? 4 : 12;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const z = lerp(-12.6, 12.6, t);
        const e = Math.abs(z) / 12.6;
        const x = -26.6 + e * e * 2.2;
        const y = 11.4 + 0.3 * (1 - e * e) - e ** 6 * 1.3;
        wing.push([x, y, z, 1.6 * (1 - e * 0.3), 0.32 + e ** 4 * 0.5]);
      }
      p.sweepZ(null, wing, p.low ? 4 : 10);
      both((s) => {
        sidePanel(d, BLACK, [[-12.4, 7.4], [-9.6, 7], [-10, 5], [-12.8, 5.3]], s, 0.15);
        if (!d.low) sidePanel(d, BLACK, [[-24, 6.3], [24, 6.3], [24, 5.7], [-24, 5.7]], s, 0.1); // 黑色腰線
        sideLine(d, b, 7.4, 3.8, 8.2, s, -0.6);
      });
      // 車頭：纖細車頭、跳燈蓋縫線、細長方向燈
      both((s) => {
        topLine(d, b, 24.4, 6.4 * s, 24.4, 10.8 * s, 3);
        topLine(d, b, 20.4, 6.6 * s, 20.4, 11 * s, 3);
        topLine(d, b, 24.4, 6.4 * s, 20.4, 6.6 * s, 3);
        topLine(d, b, 24.4, 10.8 * s, 20.4, 11 * s, 3);
        if (!d.low) frontShape(d, BLACK, 28.55, mirrorZ([[1.4, 3.6], [8.4, 3.4], [8.2, 5], [1.4, 5.1]], s));
        frontShape(d, AMBER, 28.7, mirrorZ([[5.4, 3.8], [8, 3.7], [7.9, 4.8], [5.4, 4.9]], s), 'light');
        frontShape(d, LAMP, 28.7, mirrorZ([[1.8, 3.9], [5, 3.9], [5, 4.8], [1.8, 4.9]], s), 'lamp');
      });
      intake(d, 28.6, [[-6.8, 2.4], [6.8, 2.4], [6.4, 3.5], [-6.4, 3.5]], 1);
      splitter(d, 28.8, 9.4, 2.2);
      // 車尾：貫穿整個車尾的紅色尾燈帶（黑色燈罩裡一條紅燈）
      rearShape(d, BLACK, -28.6, [[-12.6, 6.6], [12.6, 6.6], [12.8, 9.2], [-12.8, 9.2]], 0.3);
      rearShape(d, TAIL_SHELL, -28.8, [[-12.2, 7], [12.2, 7], [12.4, 8.8], [-12.4, 8.8]], 0.2);
      rearShape(d, TAIL, -28.95, [[-12, 7.5], [-2.6, 7.5], [-2.6, 8.4], [-12.1, 8.4]], 0.15, 'light');
      rearShape(d, TAIL, -28.95, [[2.6, 7.5], [12, 7.5], [12.1, 8.4], [2.6, 8.4]], 0.15, 'light');
      bumper(p, d, -28.8, 12, 5.6, { fins: 0, plateY: 4.6, deep: 2.6 });
    },
  },
};
