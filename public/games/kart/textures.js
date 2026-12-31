// 程式產生的貼圖：柏油、草地、樹葉、水波……全部現算，沒有外部圖檔
// 用 DataTexture，不需要 canvas，所以在 Node 測試裡也能跑
import { clamp01, fbm, lerp, rand, smooth } from './terrain.js';

function make(THREE, w, h, paint, { srgb = true, repeat = true, aniso = 1, nearest = false } = {}) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a = 255] = paint(x, y);
      const q = (y * w + x) * 4;
      data[q] = Math.max(0, Math.min(255, r));
      data[q + 1] = Math.max(0, Math.min(255, g));
      data[q + 2] = Math.max(0, Math.min(255, b));
      data[q + 3] = a;
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.magFilter = nearest ? THREE.NearestFilter : THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = aniso;
  tex.needsUpdate = true;
  return tex;
}

/** 地面細節：灰階的草葉紋理，乘上地形的顏色使用 */
export function groundDetail(THREE, size, aniso, paved = false) {
  const v = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) v[y * size + x] = 150 + fbm((x / size) * 8, (y / size) * 8, 4, 40, 8) * 70;
  }
  if (paved) {
    // 地磚：一格一格的接縫
    const cell = size / 4;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const tone = rand(Math.floor(x / cell) + Math.floor(y / cell) * 4, 41) * 26;
        const seam = x % cell < 2 || y % cell < 2 ? -70 : 0;
        v[y * size + x] += tone + seam + (rand(y * size + x, 42) - 0.5) * 26;
      }
    }
  } else {
    // 一根一根的草
    const strokes = (size * size) / 22;
    for (let i = 0; i < strokes; i++) {
      let x = rand(i, 43) * size;
      let y = rand(i, 44) * size;
      const lean = (rand(i, 45) - 0.5) * 1.4;
      const tone = 105 + rand(i, 46) * 140;
      const len = 4 + rand(i, 47) * 7;
      for (let k = 0; k < len; k++) {
        const q = (Math.floor(y) % size) * size + (Math.floor(x) % size);
        v[q] = lerp(v[q], tone + k * 4, 0.6);
        x = (x + lean + size) % size;
        y = (y + 1) % size;
      }
    }
  }
  return make(THREE, size, size, (x, y) => {
    const t = v[y * size + x];
    return [t, t, t];
  }, { aniso });
}

function asphaltTone(x, y, size, seed) {
  const patch = fbm((x / size) * 6, (y / size) * 6, 4, seed, 6);
  const grain = rand(y * size + x, seed + 5);
  let t = 74 + patch * 30 + (grain - 0.5) * 34;
  if (grain > 0.985) t += 42; // 亮一點的小石子
  const crack = Math.abs(fbm((x / size) * 5, (y / size) * 5, 4, seed + 9, 5) - 0.5);
  if (crack < 0.0028 && patch > 0.56) t -= 22;
  return t;
}

/** 沒有標線的柏油（交叉口用） */
export function asphalt(THREE, size, aniso, tint = [1, 1, 1.03]) {
  return make(THREE, size, size, (x, y) => {
    const t = asphaltTone(x, y, size, 60);
    return [t * tint[0], t * tint[1], t * tint[2]];
  }, { aniso });
}

/** 兩色相間的路緣 */
export function kerbStripes(THREE, a, b, aniso) {
  return make(THREE, 32, 64, (x, y) => {
    const c = y < 32 ? a : b;
    const t = 0.86 + rand(y * 32 + x, 80) * 0.14 - (x < 3 || x > 28 ? 0.12 : 0);
    return [c[0] * t, c[1] * t, c[2] * t];
  }, { aniso });
}

/** 路緣石板每一塊沿路多長（世界單位）、一張貼圖沿路蓋多長；寬度方向 u：0～0.3 前面、0.3～0.8 頂面、0.8～1 後面 */
export const CURB_SLABS = { period: 192, min: 28, max: 50 };

/**
 * 老街的石板路緣：灰褐色花崗岩長條板，板與板之間有深色接縫，少數板角缺了一塊，前面下緣髒髒的帶一點青苔
 * 貼圖 x 橫過路緣、y 沿著路緣，沿路一圈 CURB_SLABS.period
 */
export function curbSlabs(THREE, aniso = 4) {
  const w = 64;
  const h = 1024;
  const edges = [0];
  while (edges[edges.length - 1] < CURB_SLABS.period) edges.push(edges[edges.length - 1] + CURB_SLABS.min + rand(edges.length, 90) * (CURB_SLABS.max - CURB_SLABS.min));
  const fit = CURB_SLABS.period / edges[edges.length - 1];
  const bounds = edges.map((e) => e * fit);
  return make(THREE, w, h, (x, y) => {
    const u = (x + 0.5) / w;
    const a = ((y + 0.5) / h) * CURB_SLABS.period;
    const k = bounds.findIndex((e, i) => a >= e && a < bounds[i + 1]);
    const d0 = a - bounds[k];
    const d1 = bounds[k + 1] - a;
    const near = Math.min(d0, d1);
    let t = 150 + (rand(k, 91) - 0.5) * 26 + (fbm(u * 3, (a / CURB_SLABS.period) * 6, 3, 92, 6) - 0.5) * 30 + (rand(y * w + x, 93) - 0.5) * 16;
    let g = 0;
    // 板與板之間的接縫（兩側各壓暗一點）
    t *= near < 0.22 ? 0.5 : 0.84 + 0.16 * smooth(0.22, 1.4, near);
    // 缺角：接縫旁頂面靠外的角被碰掉一塊，露出顏色比較新的石頭
    const end = d0 < d1 ? d0 : d1;
    if (rand(k, 94) < 0.4 && end < 3.4 && u > 0.3 && u < 0.46 && (3.4 - end) / 3.4 > (u - 0.3) / 0.16) t = 168 + (rand(y * w + x, 95) - 0.5) * 22;
    // 前面下緣的髒污與青苔
    const low = smooth(0.2, 0, u);
    t *= 1 - low * 0.28;
    g += low * 7 * fbm(u * 2, (a / CURB_SLABS.period) * 24, 2, 96, 24);
    // 頂面被踩得比較亮
    t += smooth(0.3, 0.55, u) * smooth(0.8, 0.6, u) * 6;
    return [t * 1.03, t * 0.98 + g, t * 0.9];
  }, { aniso });
}

export function checker(THREE, cols, rows) {
  const px = 16;
  return make(THREE, cols * px, rows * px, (x, y) => {
    const on = (Math.floor(x / px) + Math.floor(y / px)) % 2;
    const t = (on ? 26 : 236) + (rand(y * cols * px + x, 81) - 0.5) * 18;
    return [t, t, t];
  }, { repeat: false, aniso: 4, nearest: true });
}

// ---- 植物貼圖：鏤空的葉叢、針葉枝、羽葉、草叢 ----
// 每張都是「圖集」，一格一種長相；貼圖灰階時由 instance 顏色上色，有標註的才把顏色畫死

const memo = new Map();
const outlines = new Map();

/** 葉形的寬度曲線（0~1，底部尖、中段最寬、葉尖收尖），查表比每個像素算 sin 快 */
function outline(round) {
  if (!outlines.has(round)) outlines.set(round, Float32Array.from({ length: 65 }, (_, i) => Math.sin(Math.PI * (i / 64) ** round) ** 0.85));
  return outlines.get(round);
}

/** 畫板：RGBA，y = 0 在底部（對應 v = 0），圖形都抗鋸齒 */
function sheet(w, h) {
  const px = new Uint8ClampedArray(w * h * 4);
  const put = (x, y, r, g, b, cov) => {
    if (x < 0 || y < 0 || x >= w || y >= h || cov <= 0) return;
    const q = (y * w + x) * 4;
    const a = px[q + 3] / 255;
    if (cov >= 0.995) {
      px[q] = r;
      px[q + 1] = g;
      px[q + 2] = b;
      px[q + 3] = 255;
      return;
    }
    const out = cov + a * (1 - cov);
    const old = (a * (1 - cov)) / out;
    px[q] = r * (1 - old) + px[q] * old;
    px[q + 1] = g * (1 - old) + px[q + 1] * old;
    px[q + 2] = b * (1 - old) + px[q + 2] * old;
    px[q + 3] = out * 255;
  };
  /** 兩端粗細不同的線；color(t) 回傳 [r, g, b] */
  const stroke = (x0, y0, x1, y1, w0, w1, color) => {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len2 = dx * dx + dy * dy || 1;
    const reach = Math.max(w0, w1) / 2 + 1;
    for (let y = Math.max(0, Math.floor(Math.min(y0, y1) - reach)); y <= Math.min(h - 1, Math.ceil(Math.max(y0, y1) + reach)); y++) {
      for (let x = Math.max(0, Math.floor(Math.min(x0, x1) - reach)); x <= Math.min(w - 1, Math.ceil(Math.max(x0, x1) + reach)); x++) {
        const t = clamp01(((x + 0.5 - x0) * dx + (y + 0.5 - y0) * dy) / len2);
        const d = Math.hypot(x + 0.5 - x0 - dx * t, y + 0.5 - y0 - dy * t);
        const [r, g, b] = color(t);
        put(x, y, r, g, b, clamp01((lerp(w0, w1, t) / 2 - d) + 0.5));
      }
    }
  };
  /** 一片葉子：底部在 (cx, cy)、朝 ang 長 len、半寬 wid；round 越大越圓胖 */
  const leaf = (cx, cy, ang, len, wid, color, { vein = true, round = 0.72 } = {}) => {
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    const prof = outline(round);
    const ex = cx + dx * len;
    const ey = cy + dy * len;
    const rw = wid + 1;
    for (let y = Math.max(0, Math.floor(Math.min(cy, ey) - rw)); y <= Math.min(h - 1, Math.ceil(Math.max(cy, ey) + rw)); y++) {
      for (let x = Math.max(0, Math.floor(Math.min(cx, ex) - rw)); x <= Math.min(w - 1, Math.ceil(Math.max(cx, ex) + rw)); x++) {
        const rx = x + 0.5 - cx;
        const ry = y + 0.5 - cy;
        const t = (rx * dx + ry * dy) / len;
        if (t < 0 || t > 1) continue;
        const s = -rx * dy + ry * dx;
        const hw = wid * prof[(t * 64) | 0];
        const cov = clamp01(hw - Math.abs(s) + 0.5);
        if (cov <= 0) continue;
        let k = (s > 0 ? 1.06 : 0.94) * (1 - 0.2 * (Math.abs(s) / (hw + 0.01)) ** 2);
        if (vein) {
          if (Math.abs(s) < Math.max(0.7, wid * 0.07)) k *= 1.22;
          else if (((t * len * 0.22 - Math.abs(s) * 0.2) % 1 + 1) % 1 < 0.12) k *= 1.08;
        }
        const [r, g, b] = color(t, k);
        put(x, y, r, g, b, cov);
      }
    }
  };
  const disc = (cx, cy, rad, color) => stroke(cx, cy, cx, cy, rad * 2, rad * 2, color);
  return { w, h, px, put, stroke, leaf, disc };
}

const seeded = (seed) => {
  let i = 0;
  return () => rand(i++, seed);
};

/** 把畫板變成圖集的一格（同樣大小的格子）；cells 由左到右、由下到上 */
function stitch(cells, cols, cell) {
  const rows = Math.ceil(cells.length / cols);
  const w = cols * cell;
  const px = new Uint8ClampedArray(w * rows * cell * 4);
  cells.forEach((c, i) => {
    const ox = (i % cols) * cell;
    const oy = Math.floor(i / cols) * cell;
    for (let y = 0; y < cell; y++) px.set(c.px.subarray(y * cell * 4, (y + 1) * cell * 4), ((oy + y) * w + ox) * 4);
  });
  return { w, h: rows * cell, px };
}

/** 透明處的顏色填成附近葉子的平均色，邊緣取樣時才不會出現黑邊 */
function bleed(px) {
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let q = 0; q < px.length; q += 4) {
    if (px[q + 3] > 200) {
      r += px[q];
      g += px[q + 1];
      b += px[q + 2];
      n++;
    }
  }
  if (!n) return;
  for (let q = 0; q < px.length; q += 4) {
    if (px[q + 3] < 8) {
      px[q] = r / n;
      px[q + 1] = g / n;
      px[q + 2] = b / n;
    }
  }
}

/**
 * 鏤空貼圖：自己算 mipmap，每一層都調整透明度讓「過了門檻的面積」維持原來的比例，
 * 遠處的葉子、草才不會因為縮小而越變越稀
 */
function cutout(THREE, key, { w, h, px }, cut = 0.5, { srgb = true, aniso = 4 } = {}) {
  let chain = memo.get(key);
  if (!chain) {
    bleed(px);
    const edge = cut * 255;
    const cover = (a, k) => {
      let n = 0;
      for (let q = 3; q < a.length; q += 4) if (a[q] * k >= edge) n++;
      return n / (a.length / 4);
    };
    chain = [{ data: new Uint8Array(px.buffer.slice(0)), width: w, height: h }];
    const want = cover(px, 1);
    let prev = chain[0];
    while (prev.width > 1 || prev.height > 1) {
      const nw = Math.max(1, prev.width >> 1);
      const nh = Math.max(1, prev.height >> 1);
      const data = new Uint8Array(nw * nh * 4);
      for (let y = 0; y < nh; y++) {
        for (let x = 0; x < nw; x++) {
          for (let c = 0; c < 4; c++) {
            let sum = 0;
            for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
              sum += prev.data[((Math.min(prev.height - 1, y * 2 + oy)) * prev.width + Math.min(prev.width - 1, x * 2 + ox)) * 4 + c];
            }
            data[(y * nw + x) * 4 + c] = sum / 4;
          }
        }
      }
      // 找一個倍率讓覆蓋率回到原本的比例
      let lo = 1;
      let hi = 8;
      for (let i = 0; i < 9; i++) {
        const mid = (lo + hi) / 2;
        if (cover(data, mid) < want) lo = mid;
        else hi = mid;
      }
      for (let q = 3; q < data.length; q += 4) data[q] = Math.min(255, data[q] * hi);
      prev = { data, width: nw, height: nh };
      chain.push(prev);
    }
    memo.set(key, chain);
  }
  const t = new THREE.DataTexture(chain[0].data, w, h, THREE.RGBAFormat);
  t.mipmaps = chain;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = false;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

const gray = (tint = [1, 0.99, 0.86]) => (t, k = 1) => [t * k * tint[0], t * k * tint[1], t * k * tint[2]];

/** 闊葉：4 格葉叢（卵形、細長、小圓葉、大葉），每格像一小段帶葉的枝條從底部往上長 */
export function leaves(THREE, size) {
  const c = size / 2;
  const cells = [0, 1, 2, 3].map((v) => {
    const p = sheet(c, c);
    const r = seeded(300 + v);
    const len = c * [0.115, 0.17, 0.085, 0.145][v];
    const wid = len * [0.36, 0.2, 0.5, 0.42][v];
    const spray = 5 + (v === 2 ? 2 : 0);
    const leafList = [];
    const twigs = [];
    for (let j = 0; j < spray; j++) {
      const lean = ((j - (spray - 1) / 2) / spray) * 1.6 + (r() - 0.5) * 0.25;
      const reach = c * (0.4 + r() * 0.16);
      let x = c / 2;
      let y = c * 0.1;
      let a = Math.PI / 2 + lean * 0.7;
      const steps = 9;
      let prev = [x, y];
      for (let s = 1; s <= steps; s++) {
        a += lean * 0.05 + (r() - 0.5) * 0.12;
        x += Math.cos(a) * (reach / steps);
        y += Math.sin(a) * (reach / steps);
        twigs.push([prev[0], prev[1], x, y, s / steps]);
        if (s > 2) {
          for (const side of [-1, 1]) {
            if (r() < 0.68) leafList.push({ x, y, a: a + side * (0.7 + r() * 0.5), k: s / steps, l: len * (0.75 + r() * 0.5) });
          }
        }
        prev = [x, y];
      }
      leafList.push({ x, y, a, k: 1, l: len * 1.05 });
    }
    // 補幾片裡面的葉子，中間才不會空
    for (let i = 0; i < 3; i++) leafList.push({ x: c / 2 + (r() - 0.5) * c * 0.36, y: c * (0.3 + r() * 0.34), a: Math.PI / 2 + (r() - 0.5) * 2.6, k: 0.5, l: len * (0.8 + r() * 0.4) });
    for (const [x0, y0, x1, y1, t] of twigs) p.stroke(x0, y0, x1, y1, Math.max(1.2, c * 0.016 * (1.3 - t)), Math.max(1, c * 0.012 * (1.3 - t)), () => [92, 84, 70]);
    leafList.sort((a, b) => a.k - b.k + (r() - 0.5) * 0.3);
    const tone = gray();
    for (const l of leafList) {
      const base = 168 + r() * 70 - (1 - l.k) * 38;
      p.leaf(l.x, l.y, l.a, l.l, wid * (l.l / len), (t, k) => tone(base * (0.86 + t * 0.16), k), { round: v === 2 ? 0.6 : 0.72 });
    }
    return p;
  });
  const a = stitch(cells, 2, c);
  return cutout(THREE, `leaves${size}`, a);
}

/** 花瓣叢（櫻花、九重葛）：灰階，一束束五瓣小花夾幾片嫩葉；4 格長相不同 */
export function blossoms(THREE, size) {
  const c = size / 2;
  const cells = [0, 1, 2, 3].map((v) => {
    const p = sheet(c, c);
    const r = seeded(330 + v);
    const rad = c * [0.06, 0.05, 0.072, 0.046][v];
    const flowers = [];
    const twigs = [];
    for (let j = 0; j < 5; j++) {
      const lean = ((j - 2) / 5) * 1.9 + (r() - 0.5) * 0.25;
      const reach = c * (0.4 + r() * 0.16);
      let x = c / 2;
      let y = c * 0.1;
      let a = Math.PI / 2 + lean * 0.7;
      let prev = [x, y];
      for (let s = 1; s <= 9; s++) {
        a += lean * 0.05 + (r() - 0.5) * 0.1;
        x += Math.cos(a) * (reach / 9);
        y += Math.sin(a) * (reach / 9);
        twigs.push([prev[0], prev[1], x, y]);
        if (s > 1) for (const side of [-1, 1]) if (r() < 0.78) flowers.push({ x: x + side * rad * 0.9 + (r() - 0.5) * rad, y: y + (r() - 0.5) * rad, k: s / 9, rot: r() * 6.28, big: 0.8 + r() * 0.5 });
        prev = [x, y];
      }
      flowers.push({ x, y, k: 1, rot: r() * 6.28, big: 1.1 });
    }
    for (const [x0, y0, x1, y1] of twigs) p.stroke(x0, y0, x1, y1, c * 0.017, c * 0.012, () => [90, 82, 74]);
    flowers.sort((a, b) => a.k - b.k);
    for (const f of flowers) {
      const tone = 214 + r() * 41 - (1 - f.k) * 30;
      for (let i = 0; i < 5; i++) {
        const a = f.rot + (i / 5) * Math.PI * 2;
        const l = rad * f.big;
        p.leaf(f.x, f.y, a, l, l * 0.52, (t) => [tone * (0.88 + t * 0.12), tone * (0.9 + t * 0.1), tone * (0.9 + t * 0.1)], { vein: false, round: 0.55 });
      }
      p.disc(f.x, f.y, rad * 0.14, () => [110, 90, 80]);
    }
    return p;
  });
  return cutout(THREE, `blossoms${size}`, stitch(cells, 2, c));
}

/** 針葉小枝：一根細枝在中間（左根右尖），兩側長滿朝尖端斜出的針葉；整張是一段枝 */
export function needles(THREE, size) {
  const p = sheet(size, size);
  const r = seeded(360);
  const mid = size / 2;
  const n = Math.round(size * 0.62);
  const tone = gray([1, 1, 0.92]);
  p.stroke(size * 0.01, mid, size * 0.99, mid + size * 0.01, size * 0.03, size * 0.012, () => [110, 92, 70]);
  const need = [];
  for (let i = 0; i < n * 2; i++) {
    const t = 0.02 + 0.97 * ((i >> 1) / n) + (r() - 0.5) * 0.012;
    const side = i % 2 ? 1 : -1;
    const reach = size * 0.47 * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, t * 1.02 + 0.01) ** 0.8)) * (0.8 + r() * 0.28);
    need.push({ t, side, reach, a: 0.7 + r() * 0.5, base: 150 + r() * 105 });
  }
  need.sort(() => r() - 0.5);
  for (const e of need) {
    const x0 = e.t * size;
    const y0 = mid + e.side * size * 0.008;
    const x1 = x0 + Math.cos(e.a) * e.reach * 0.62;
    const y1 = y0 + e.side * Math.sin(e.a) * e.reach;
    p.stroke(x0, y0, x1, y1, size * 0.02, size * 0.006, (t) => tone(e.base * (0.62 + t * 0.45)));
  }
  return cutout(THREE, `needles${size}`, p);
}

/** 棕櫚羽葉：x 由葉柄往葉尖、中間一根葉軸，兩邊是細長的小葉（灰階，寬高比 2:1） */
export function frond(THREE, size) {
  const w = size;
  const h = size / 2;
  const p = sheet(w, h);
  const r = seeded(370);
  const tone = gray([1, 1, 0.82]);
  const rows = Math.round(size * 0.2);
  const mid = h / 2;
  p.stroke(0, mid, w, mid, h * 0.05, h * 0.012, (t) => tone(235 - t * 30));
  const pinnae = [];
  for (let i = 0; i < rows * 2; i++) {
    const t = 0.1 + 0.88 * ((i >> 1) / rows);
    const side = i % 2 ? 1 : -1;
    const reach = h * 0.5 * (0.2 + 0.8 * Math.sin(Math.PI * Math.min(1, t * 1.05) ** 0.75)) * (0.85 + r() * 0.15);
    pinnae.push({ t, side, reach, base: 170 + r() * 80 });
  }
  for (const e of pinnae) {
    const x0 = e.t * w;
    const sweep = 0.9 + (e.t < 0.2 ? 0.1 : 0);
    p.leaf(x0, mid, Math.atan2(e.side * Math.sin(sweep), Math.cos(sweep)), e.reach * 1.1, Math.max(1.2, h * 0.026), (t, k) => tone(e.base * (1.1 - t * 0.25), k), { vein: false, round: 0.9 });
  }
  return cutout(THREE, `frond${size}`, p, 0.5, { aniso: 4 });
}

/** 草叢圖集：細長的葉片，底部深、尖端亮；0 一叢、1 矮草、2 帶穗的高草、3 芒草（拱形葉加羽毛狀花穗） */
export function grassBlades(THREE, size) {
  const c = size / 2;
  const tone = gray([0.98, 1, 0.84]);
  const cells = [0, 1, 2, 3].map((v) => {
    const p = sheet(c, c);
    const r = seeded(390 + v);
    const count = [30, 26, 22, 20][v];
    const blade = (x0, h, bend, w, base, droop = 0) => {
      let px = x0;
      let py = c * 0.01;
      const steps = 12;
      for (let s = 1; s <= steps; s++) {
        const k = s / steps;
        const nx = x0 + bend * k * k + droop * k ** 3;
        const ny = c * 0.01 + h * k - droop * k ** 3 * 0.6;
        p.stroke(px, py, nx, ny, w * (1 - (k - 1 / steps) ** 1.4) + 0.8, w * (1 - k ** 1.4) + 0.6, () => tone(base * (0.62 + k * 0.5)));
        px = nx;
        py = ny;
      }
    };
    for (let i = 0; i < count; i++) {
      const [lo, hi] = [[0.5, 1], [0.28, 0.55], [0.55, 0.96], [0.55, 0.95]][v];
      const x0 = c * (0.5 + (r() - 0.5) * [0.44, 0.5, 0.42, 0.18][v]);
      const h = c * (lo + r() * (hi - lo));
      const bend = (r() - 0.5) * c * (v === 3 ? 1.1 : 0.55) + (x0 - c / 2) * 0.6;
      blade(x0, h, bend, c * (v === 3 ? 0.035 : 0.027), 190 + r() * 65, v === 3 ? c * 0.25 * Math.sign(bend) : 0);
    }
    if (v === 2 || v === 3) {
      for (let i = 0; i < (v === 2 ? 5 : 7); i++) {
        const x0 = c * (0.5 + (r() - 0.5) * 0.4);
        const top = c * (0.8 + r() * 0.16);
        const sway = (r() - 0.5) * c * 0.2;
        p.stroke(x0, c * 0.02, x0 + sway, top, c * 0.012, c * 0.008, () => tone(215));
        if (v === 2) {
          for (let s = 0; s < 14; s++) {
            const yy = top - s * c * 0.012;
            p.stroke(x0 + sway, yy, x0 + sway + (s % 2 ? 1 : -1) * c * 0.022, yy + c * 0.02, c * 0.01, c * 0.005, () => tone(235 - s * 3));
          }
        } else {
          for (let s = 0; s < 34; s++) {
            const k = s / 34;
            const yy = top - c * 0.3 * k;
            const side = s % 2 ? 1 : -1;
            const spread = c * 0.06 * Math.sin(Math.PI * Math.min(1, k + 0.1)) + c * 0.012;
            p.stroke(x0 + sway * (1 - k * 0.5), yy, x0 + sway * (1 - k * 0.5) + side * spread * (0.4 + r() * 0.6), yy + c * 0.05 * (1.1 - k), c * 0.012, c * 0.004, () => tone(236 + r() * 19));
          }
        }
      }
    }
    return p;
  });
  return cutout(THREE, `grass${size}`, stitch(cells, 2, c), 0.5, { aniso: 4 });
}

/** 其他小植物圖集（顏色畫死）：0 蕨葉、1 竹枝、2 鼠尾草（帶紫花穗）、3 乾枯的細枝 */
export function plantCards(THREE, size) {
  const c = size / 2;
  const cells = [0, 1, 2, 3].map((v) => {
    const p = sheet(c, c);
    const r = seeded(420 + v);
    const col = (rgb) => (t, k = 1) => [rgb[0] * k * (0.8 + t * 0.3), rgb[1] * k * (0.8 + t * 0.3), rgb[2] * k * (0.8 + t * 0.3)];
    if (v === 0) {
      // 蕨：一支拱起來的羽狀複葉
      let x = c * 0.4;
      let y = c * 0.03;
      let a = Math.PI / 2 - 0.02;
      const pts = [[x, y, a]];
      for (let s = 1; s <= 30; s++) {
        a -= 0.012 + (s / 30) * 0.03;
        x += Math.cos(a) * c * 0.028;
        y += Math.sin(a) * c * 0.028;
        pts.push([x, y, a]);
      }
      for (let s = 1; s < pts.length; s++) p.stroke(pts[s - 1][0], pts[s - 1][1], pts[s][0], pts[s][1], c * 0.016, c * 0.008, () => [124, 142, 74]);
      for (let s = 3; s < pts.length; s++) {
        const k = s / pts.length;
        const l = c * 0.2 * Math.sin(Math.PI * Math.min(1, k * 1.04) ** 0.8) + c * 0.02;
        for (const side of [-1, 1]) p.leaf(pts[s][0], pts[s][1], pts[s][2] + side * (1.1 - k * 0.25), l, c * 0.024, col([60 + r() * 22, 128 + r() * 24, 48]), { vein: false, round: 0.9 });
      }
    } else if (v === 1) {
      // 竹枝：細細的枝上垂著一把一把窄長的葉子
      for (let j = 0; j < 4; j++) {
        let x = c * 0.5;
        let y = c * 0.06;
        let a = Math.PI / 2 + (j - 1.5) * 0.36;
        for (let s = 0; s < 8; s++) {
          const nx = x + Math.cos(a) * c * 0.065;
          const ny = y + Math.sin(a) * c * 0.065;
          p.stroke(x, y, nx, ny, c * 0.014, c * 0.01, () => [116, 120, 70]);
          x = nx;
          y = ny;
          a += (j - 1.5) * 0.05 - 0.05;
          if (s > 1) for (const side of [-1, 1]) for (let k = 0; k < 3; k++) p.leaf(x, y, a + side * (0.55 + k * 0.28) - 0.25, c * (0.13 + r() * 0.05), c * 0.022, col([78 + r() * 24, 146 + r() * 20, 58]), { round: 0.7 });
        }
      }
    } else if (v === 2) {
      // 鼠尾草：灰綠的小葉成對，枝頂是一串紫花
      for (let j = 0; j < 5; j++) {
        let x = c * (0.3 + j * 0.1);
        let y = c * 0.03;
        const lean = (j - 2) * 0.14;
        const top = c * (0.7 + r() * 0.25);
        const stem = [];
        while (y < top) {
          stem.push([x, y]);
          x += lean * c * 0.02;
          y += c * 0.026;
        }
        for (let s = 1; s < stem.length; s++) p.stroke(stem[s - 1][0], stem[s - 1][1], stem[s][0], stem[s][1], c * 0.012, c * 0.01, () => [130, 128, 98]);
        stem.forEach(([sx, sy], s) => {
          const k = s / stem.length;
          if (k < 0.6) {
            if (s % 3 === 1) for (const side of [-1, 1]) p.leaf(sx, sy, Math.PI / 2 + side * 1.0, c * 0.12 * (1 - k * 0.4), c * 0.03, col([128 + r() * 20, 150 + r() * 16, 120]), { round: 0.7 });
          } else if (s % 2 === 0) {
            for (const side of [-1, 1]) p.disc(sx + side * c * 0.01, sy, c * 0.017, () => [118 + r() * 30, 92 + r() * 22, 176 + r() * 30]);
          }
        });
      }
    } else {
      // 乾枯小枝：幾支枯枝帶幾片稀疏的小葉
      for (let j = 0; j < 6; j++) {
        let x = c * 0.5;
        let y = c * 0.05;
        let a = Math.PI / 2 + (j - 2.5) * 0.28;
        for (let s = 0; s < 9; s++) {
          const nx = x + Math.cos(a) * c * 0.075;
          const ny = y + Math.sin(a) * c * 0.075;
          p.stroke(x, y, nx, ny, c * 0.016, c * 0.01, () => [112, 92, 66]);
          x = nx;
          y = ny;
          a += (r() - 0.5) * 0.35;
          if (s > 2 && r() < 0.7) p.leaf(x, y, a + (r() < 0.5 ? 0.8 : -0.8), c * (0.07 + r() * 0.05), c * 0.022, col([168 + r() * 34, 142 + r() * 24, 80]), { vein: false, round: 0.7 });
        }
      }
    }
    return p;
  });
  return cutout(THREE, `plants${size}`, stitch(cells, 2, c), 0.5, { aniso: 4 });
}

/** 野花圖集（顏色畫死）：白雛菊、黃色毛茛、粉紅波斯菊、紫色穗狀花 */
export function wildflowers(THREE, size) {
  const c = size / 2;
  const cells = [0, 1, 2, 3].map((v) => {
    const p = sheet(c, c);
    const r = seeded(450 + v);
    for (let i = 0; i < 10; i++) {
      const x0 = c * (0.5 + (r() - 0.5) * 0.4);
      p.stroke(x0, c * 0.01, x0 + (r() - 0.5) * c * 0.3, c * (0.3 + r() * 0.2), c * 0.03, c * 0.012, (t) => [60, 120 + t * 30, 50]);
    }
    const heads = v === 3 ? 3 : 5;
    for (let i = 0; i < heads; i++) {
      const x0 = c * (0.5 + (i - (heads - 1) / 2) * 0.17 + (r() - 0.5) * 0.06);
      const top = c * (0.55 + r() * 0.35);
      const sway = (r() - 0.5) * c * 0.12;
      p.stroke(x0, c * 0.02, x0 + sway, top, c * 0.014, c * 0.01, () => [72, 128, 56]);
      const hx = x0 + sway;
      if (v === 3) {
        for (let s = 0; s < 16; s++) {
          const yy = top - s * c * 0.022 + c * 0.2;
          p.disc(hx + (s % 2 ? 1 : -1) * c * 0.014 * (1 - s / 24), yy, c * 0.03 * (1 - s / 30), () => [128 + r() * 40, 84 + r() * 30, 200 + r() * 40]);
        }
      } else {
        const petals = [14, 5, 8][v];
        const colour = [[250, 250, 244], [252, 206, 40], [238, 110, 160]][v];
        const rad = c * [0.085, 0.07, 0.09][v];
        for (let s = 0; s < petals; s++) {
          const a = (s / petals) * Math.PI * 2 + r() * 0.2;
          p.leaf(hx, top, a, rad, v === 0 ? rad * 0.16 : rad * 0.34, (t) => [colour[0] * (0.84 + t * 0.16), colour[1] * (0.84 + t * 0.16), colour[2] * (0.84 + t * 0.16)], { vein: false, round: 0.6 });
        }
        p.disc(hx, top, rad * 0.26, () => (v === 1 ? [210, 150, 20] : [236, 176, 24]));
      }
    }
    return p;
  });
  return cutout(THREE, `flowers${size}`, stitch(cells, 2, c), 0.5, { aniso: 4 });
}

/** 透明的地方先填這一格自己的平均色、透明度留 8（低於 bleed 的門檻，cutout 不會再拿整張圖的平均色蓋掉），
 * 一張圖集裡有粉紅花、綠葉、褐色樹皮時，邊緣取樣才不會滲出別格的顏色 */
function soak(p) {
  const { px } = p;
  const sum = [0, 0, 0];
  let n = 0;
  for (let q = 0; q < px.length; q += 4) {
    if (px[q + 3] > 200) {
      for (let c = 0; c < 3; c++) sum[c] += px[q + c];
      n++;
    }
  }
  if (!n) return p;
  for (let q = 0; q < px.length; q += 4) {
    if (px[q + 3] < 8) px.set([sum[0] / n, sum[1] / n, sum[2] / n, 8], q);
  }
  return p;
}

/** 幾個圓疊成的不規則團塊（花簇、灌木葉叢的外形），回傳「這一點在不在團塊裡」 */
function lumps(r, c, count, spread, size) {
  const list = Array.from({ length: count }, () => ({ x: c * (0.5 + (r() - 0.5) * spread), y: c * (0.5 + (r() - 0.5) * spread), r: c * size * (0.75 + r() * 0.5) }));
  return { list, inside: (x, y, loose = 1) => list.some((l) => Math.hypot(x - l.x, y - l.y) < l.r * loose) };
}

/**
 * 老街植栽的圖集（4×3 格，見 plants.js 的 FLORA）：0～5 櫻花簇（五瓣小花一簇一簇，淺粉到桃粉，顏色畫死）、
 * 6 針葉枝、7 針葉團、8～9 細碎的灌木小葉、10 小花（淺色，由頂點色染成紅、橘）、11 樹皮（不透明，整格都是）；
 * 6～11 是灰階，由頂點色上色
 */
export function streetFlora(THREE, size) {
  const c = size / 4;
  const PINKS = [[255, 244, 247], [254, 232, 239], [251, 216, 229], [247, 198, 216], [240, 176, 202]];
  const tone = gray([1, 1, 0.94]);
  const blossom = (v) => {
    const p = sheet(c, c);
    const r = seeded(470 + v);
    const shape = lumps(r, c, 3 + (v % 3), 0.42, 0.15);
    // 花簇裡露出一小段細枝（只在團塊裡面，不會拖一根棍子到格子外）
    for (const l of shape.list) p.stroke(l.x + (r() - 0.5) * l.r, l.y - l.r * 0.85, l.x, l.y + l.r * 0.2, c * 0.018, c * 0.008, () => [70, 56, 52]);
    const flowers = [];
    // 花簇外緣再撒一些零星的小花，輪廓才是碎的，不是一塊
    for (let i = 0, loose = 0; i < 2400 && flowers.length < 200; i++) {
      const x = c * (0.06 + r() * 0.88);
      const y = c * (0.06 + r() * 0.88);
      const core = shape.inside(x, y, 0.8 + r() * 0.35);
      if (!core && (loose > 18 || !shape.inside(x, y, 1.45))) continue;
      if (!core) loose++;
      flowers.push({ x, y, depth: r(), rot: r() * 6.28, rad: c * 0.026 * (0.8 + r() * 0.45) * (core ? 1 : 0.8), pink: PINKS[Math.floor(r() * PINKS.length)] });
    }
    flowers.sort((a, b) => a.depth - b.depth);
    for (const f of flowers) {
      const k = 0.7 + f.depth * 0.3; // 後面的花暗一點，一簇才有前後
      const deep = [f.pink[0] * 0.92, f.pink[1] * 0.7, f.pink[2] * 0.74];
      for (let i = 0; i < 5; i++) {
        p.leaf(f.x, f.y, f.rot + (i / 5) * Math.PI * 2, f.rad, f.rad * 0.5, (t) => [0, 1, 2].map((ch) => lerp(deep[ch], f.pink[ch], smooth(0, 0.7, t)) * k), { vein: false, round: 1.5 });
      }
      p.disc(f.x, f.y, f.rad * 0.16, () => [228 * k, 132 * k, 160 * k]);
      for (let i = 0; i < 4; i++) {
        const a = f.rot + i * 1.6;
        p.disc(f.x + Math.cos(a) * f.rad * 0.3, f.y + Math.sin(a) * f.rad * 0.3, Math.max(0.6, f.rad * 0.07), () => [236 * k, 206 * k, 150 * k]);
      }
    }
    return soak(p);
  };
  const needleSpray = () => {
    const p = sheet(c, c);
    const r = seeded(480);
    const mid = c / 2;
    p.stroke(c * 0.02, mid, c * 0.96, mid + c * 0.03, c * 0.03, c * 0.012, () => [96, 80, 62]);
    for (let i = 0; i < 260; i++) {
      const t = 0.04 + 0.92 * (i / 260);
      const side = i % 2 ? 1 : -1;
      const x0 = t * c * 0.94;
      const y0 = mid + c * 0.03 * t;
      const reach = c * (0.1 + 0.2 * Math.sin(Math.PI * Math.min(1, t * 1.1)) ** 0.7) * (0.75 + r() * 0.4);
      const a = 0.55 + r() * 0.6;
      p.stroke(x0, y0, x0 + Math.cos(a) * reach * 0.7, y0 + side * Math.sin(a) * reach, c * 0.009, c * 0.004, (k) => tone((150 + r() * 90) * (0.7 + k * 0.4)));
    }
    return soak(p);
  };
  const needleTuft = () => {
    const p = sheet(c, c);
    const r = seeded(481);
    // 一片平展的松枝：細枝從左邊往右扇形散開，枝上一束束往前放射的細針，
    // 束和束擠在一起成一整片，外緣都是細碎的針尖（不是一團團圓鈍的葉形，也不是一根根羽狀的蕨葉）
    const twigs = 11;
    for (let j = 0; j < twigs; j++) {
      const a = (j / (twigs - 1) - 0.5) * 1.6 + (r() - 0.5) * 0.12;
      const x0 = c * 0.08;
      const y0 = c * (0.5 + (r() - 0.5) * 0.05);
      const len = c * (0.6 + r() * 0.2) * (1 - Math.abs(a) * 0.3);
      const [x1, y1] = [x0 + Math.cos(a) * len, y0 + Math.sin(a) * len];
      p.stroke(x0, y0, x1, y1, c * 0.01, c * 0.004, () => [90, 78, 62]);
      for (let b = 0; b < 9; b++) {
        const t = 0.2 + 0.8 * ((b + r() * 0.5) / 9);
        const [bx, by] = [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t];
        const base = 160 + r() * 60;
        for (let i = 0; i < 12; i++) {
          const na = a + (r() - 0.5) * 2.4;
          const nl = c * (0.05 + 0.04 * t) * (0.75 + r() * 0.5);
          p.stroke(bx, by, bx + Math.cos(na) * nl, by + Math.sin(na) * nl, c * 0.006, c * 0.002, (k) => tone(base * (0.75 + k * 0.35)));
        }
      }
    }
    return soak(p);
  };
  const smallLeaves = (v) => {
    const p = sheet(c, c);
    const r = seeded(490 + v);
    const shape = lumps(r, c, 5, 0.4, 0.17);
    const list = [];
    for (let i = 0; i < 1400 && list.length < 340; i++) {
      const x = c * (0.08 + r() * 0.84);
      const y = c * (0.08 + r() * 0.84);
      if (shape.inside(x, y, 0.85 + r() * 0.3)) list.push({ x, y, depth: r(), a: r() * 6.28, len: c * (v ? 0.06 : 0.045) * (0.75 + r() * 0.5) });
    }
    list.sort((a, b) => a.depth - b.depth);
    for (const l of list) {
      const base = (120 + l.depth * 125) * (0.9 + r() * 0.15);
      p.leaf(l.x, l.y, l.a, l.len, l.len * (v ? 0.38 : 0.45), (t, k) => tone(base * (0.86 + t * 0.18), k), { vein: false, round: 0.7 });
    }
    return soak(p);
  };
  const smallFlowers = () => {
    const p = sheet(c, c);
    const r = seeded(495);
    const shape = lumps(r, c, 4, 0.36, 0.2);
    for (let i = 0, n = 0; i < 600 && n < 26; i++) {
      const x = c * (0.12 + r() * 0.76);
      const y = c * (0.12 + r() * 0.76);
      if (!shape.inside(x, y)) continue;
      n++;
      const rad = c * 0.07 * (0.75 + r() * 0.4);
      const rot = r() * 6.28;
      const base = 200 + r() * 55;
      for (let s = 0; s < 5; s++) p.leaf(x, y, rot + (s / 5) * Math.PI * 2, rad, rad * 0.5, (t) => tone(base * (0.8 + t * 0.2)), { vein: false, round: 0.6 });
      p.disc(x, y, rad * 0.25, () => [250, 226, 120]);
    }
    return soak(p);
  };
  const bark = () => {
    const p = sheet(c, c);
    for (let y = 0; y < c; y++) {
      for (let x = 0; x < c; x++) {
        const u = x / c;
        const v = y / c;
        // 細碎、不規則的樹皮紋（細裂紋加小鱗片）和斑駁的舊化，左右可以接起來（繞樹幹一圈）
        const grain = fbm(u * 16, v * 28, 4, 497, 16);
        const crack = smooth(0.08, 0.02, Math.abs(fbm(u * 28, v * 5, 3, 498, 28) - 0.5));
        const flake = fbm(u * 40, v * 40, 2, 496, 40);
        const blot = fbm(u * 5, v * 5, 3, 499, 5);
        const t = (100 + grain * 70 + (flake - 0.5) * 40) * (1 - crack * 0.3) * (0.85 + blot * 0.3);
        p.put(x, y, ...tone(t), 1);
      }
    }
    return p;
  };
  const cells = [0, 1, 2, 3, 4, 5].map(blossom);
  cells.push(needleSpray(), needleTuft(), smallLeaves(0), smallLeaves(1), smallFlowers(), bark());
  return cutout(THREE, `flora${size}`, stitch(cells, 4, c), 0.5, { aniso: 8 });
}

/** 遠處的樹：左邊針葉樹、右邊闊葉樹的剪影（兩張十字面片用，葉叢的明暗直接畫進去；灰階） */
export function treeShapes(THREE, size) {
  const w = size * 2;
  const p = sheet(w, size);
  const tone = gray([1, 1, 0.9]);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size - 0.5;
      // 針葉樹：一層一層往下加寬，邊緣鋸齒狀
      const grain = fbm(x / 7, y / 7, 3, 470);
      const edge = fbm(x / 5, y / 14, 2, 471) - 0.5;
      // 枝層往外垂、左右不對稱又帶雜訊，遠看才不會像疊起來的瓦片
      const tier = (((v + Math.abs(u) * 0.42 + (u > 0 ? 0.043 : 0) + (fbm(x / 11, y / 11, 2, 472) - 0.5) * 0.12) * 9) % 1 + 1) % 1;
      const hw = 0.45 * (1 - v) ** 0.95 * (0.78 + 0.22 * tier ** 0.7) * (1 + edge * 0.34);
      if (v > 0.06 && Math.abs(u) < hw) {
        const t = (150 + grain * 100) * (0.84 + 0.16 * tier) * (0.74 + 0.26 * (1 - Math.abs(u) / hw)) * (0.7 + v * 0.45);
        const [r, g, b] = tone(Math.min(255, t * 1.15));
        p.put(x, y, r, g, b, 1);
      }
    }
  }
  const lumps = [[0, 0.62, 0.38, 0.3], [-0.2, 0.55, 0.26, 0.24], [0.21, 0.55, 0.27, 0.24], [-0.1, 0.75, 0.26, 0.2], [0.12, 0.76, 0.24, 0.2], [0, 0.86, 0.2, 0.14]];
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size - 0.5;
      let best = 0;
      for (const [cx, cy, rx, ry] of lumps) best = Math.max(best, 1 - (((u - cx) / rx) ** 2 + ((v - cy) / ry) ** 2));
      best += (fbm(x / 9, y / 9, 3, 480) - 0.5) * 0.7;
      if (best > 0.08) {
        const grain = fbm(x / 4, y / 4, 2, 481);
        const t = (140 + grain * 105) * (0.5 + 0.5 * clamp01((v - 0.35) * 2)) * (0.8 + 0.2 * clamp01(best * 2.5));
        const [r, g, b] = tone(Math.min(255, t * 1.2));
        p.put(size + x, y, r, g, b, 1);
      } else if (Math.abs(u) < 0.025 && v < 0.4) {
        p.put(size + x, y, 84, 70, 56, 1);
      }
    }
  }
  return cutout(THREE, `treeShapes${size}`, p);
}

/** 水波法線（可無縫重複） */
export function waveNormals(THREE, size) {
  const h = (x, y) => fbm((((x + size) % size) / size) * 7, (((y + size) % size) / size) * 7, 4, 130, 7);
  return make(THREE, size, size, (x, y) => {
    const dx = (h(x + 1, y) - h(x - 1, y)) * size * 0.05;
    const dy = (h(x, y + 1) - h(x, y - 1)) * size * 0.05;
    const len = Math.hypot(dx, dy, 1);
    return [128 - (dx / len) * 127, 128 - (dy / len) * 127, (1 / len) * 255];
  }, { srgb: false, aniso: 4 });
}

/** 雲用的雜訊（可無縫重複） */
export function cloudNoise(THREE, size) {
  return make(THREE, size, size, (x, y) => {
    const a = fbm((x / size) * 5, (y / size) * 5, 6, 140, 5) * 255;
    const b = fbm((x / size) * 9, (y / size) * 9, 5, 150, 9) * 255;
    return [a, b, 0];
  }, { srgb: false });
}

/** 中間亮、外圍透明的光暈；square = true 時是車底用的圓角長方形影子 */
export function softSpot(THREE, size, square = false) {
  return make(THREE, size, size, (x, y) => {
    const u = Math.abs((x + 0.5) / size - 0.5) * 2;
    const v = Math.abs((y + 0.5) / size - 0.5) * 2;
    const k = square ? smooth(1, 0.55, u) * smooth(1, 0.45, v) : clamp01(1 - Math.hypot(u, v)) ** 2;
    return [255, 255, 255, k * 255];
  }, { srgb: false, repeat: false });
}

/** 環繞半山腰的雲霧帶：上下邊緣柔和暈開，橫向用低頻雜訊揉出一絲絲的濃淡（天燈山城的山嵐），
 * 左右可以無縫接起來（環狀的霧帶），上下不重複（一張圖只貼一次） */
export function mistBand(THREE, size) {
  return make(THREE, size, size, (x, y) => {
    const v = y / size;
    const band = smooth(0, 0.22, v) * smooth(1, 0.68, v);
    // 濃淡起伏控制在 0.12～0.5，霧帶才有「半透明、看得到後面」的層次，不會整片糊成不透明的白牆；
    // 山城的霧帶是一整圈繞著場地的環帶，視線斜著穿過去會連續穿過好幾段，濃度要壓得更低才不會疊成一片死白
    const wisp = 0.12 + fbm((x / size) * 3, (y / size) * 1.1, 4, 220, 3) * 0.38;
    const k = clamp01(band * wisp);
    return [255, 255, 255, k * 255];
  }, { srgb: false, repeat: true, aniso: 2 });
}
