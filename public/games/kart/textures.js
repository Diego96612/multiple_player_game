// 程式產生的貼圖：柏油、草地、樹葉、大樓窗戶……全部現算，沒有外部圖檔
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

/** 路面：u 橫跨整條路，v 沿著前進方向；含邊線、中央虛線、胎痕、路邊髒汙 */
export function roadSurface(THREE, size, aniso, { edge, center, tint = [1, 1, 1.03], glow = null }) {
  return make(THREE, size, size, (x, y) => {
    const u = (x + 0.5) / size;
    const v = (y + 0.5) / size;
    let t = asphaltTone(x, y, size, 60);
    const wear = fbm(u * 40, v * 4, 2, 71, 4);
    // 常走的兩條線比較黑
    for (const c of [0.3, 0.7]) t -= smooth(0.11, 0, Math.abs(u - c)) * (9 + wear * 16);
    let r = t * tint[0];
    let g = t * tint[1];
    let b = t * tint[2];
    const rim = Math.min(u, 1 - u);
    if (!glow) {
      const dirt = smooth(0.13, 0, rim + (wear - 0.5) * 0.07) * 0.55;
      r = lerp(r, 128, dirt);
      g = lerp(g, 112, dirt);
      b = lerp(b, 84, dirt);
    }
    const flake = 0.72 + smooth(0.3, 0.55, fbm(u * 60, v * 60, 2, 73, 60)) * 0.24;
    const paint = (col, k) => {
      r = lerp(r, col[0], k * flake);
      g = lerp(g, col[1], k * flake);
      b = lerp(b, col[2], k * flake);
    };
    if (glow) {
      const shine = smooth(0.24, 0, rim) ** 2 * 0.75;
      const col = glow;
      r += col[0] * shine;
      g += col[1] * shine;
      b += col[2] * shine;
    }
    if (rim > 0.022 && rim < 0.045) paint(edge, 1);
    if (Math.abs(u - 0.5) < 0.0095 && v < 0.42) paint(center, 0.92);
    return [r, g, b];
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

export function checker(THREE, cols, rows) {
  const px = 16;
  return make(THREE, cols * px, rows * px, (x, y) => {
    const on = (Math.floor(x / px) + Math.floor(y / px)) % 2;
    const t = (on ? 26 : 236) + (rand(y * cols * px + x, 81) - 0.5) * 18;
    return [t, t, t];
  }, { repeat: false, aniso: 4, nearest: true });
}

/** 針葉：上緣是實的，下緣一根一根散開 */
export function needles(THREE, size) {
  return make(THREE, size, size, (x, y) => {
    const u = x / size;
    const v = y / size; // 0 是裙襬下緣
    const strand = fbm(u * 32, v * 2, 2, 90, 32);
    const fine = rand(Math.floor(u * 64), 91);
    const cut = 0.05 + fine * 0.42;
    const t = 165 + strand * 95 - smooth(0.4, 1, v) * 60 + (rand(y * size + x, 92) - 0.5) * 40;
    return [t, t, t * 0.94, v < cut ? 0 : 255];
  });
}

/** 闊葉：一片一片重疊的葉子，邊緣有洞 */
export function leaves(THREE, size) {
  const tone = new Float32Array(size * size);
  const alpha = new Uint8Array(size * size);
  const count = 420;
  for (let i = 0; i < count; i++) {
    const cx = rand(i, 95) * size;
    const cy = rand(i, 96) * size;
    const ang = rand(i, 97) * Math.PI;
    const len = size * (0.035 + rand(i, 98) * 0.035);
    const base = 165 + rand(i, 99) * 90;
    const reach = Math.ceil(len);
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const a = (dx * Math.cos(ang) + dy * Math.sin(ang)) / len;
        const b = (-dx * Math.sin(ang) + dy * Math.cos(ang)) / (len * 0.55);
        if (a * a + b * b > 1) continue;
        const q = ((Math.floor(cy + dy) + size) % size) * size + ((Math.floor(cx + dx) + size) % size);
        tone[q] = base * (Math.abs(b) < 0.12 ? 0.82 : 1);
        alpha[q] = 255;
      }
    }
  }
  return make(THREE, size, size, (x, y) => {
    const q = y * size + x;
    const t = alpha[q] ? tone[q] : 170;
    return [t, t, t * 0.9, alpha[q]];
  });
}

/** 棕櫚葉：中間一根主軸，兩側細長的小葉 */
export function frond(THREE, size) {
  return make(THREE, size, size, (x, y) => {
    const u = x / size; // 0 靠樹幹
    const v = Math.abs(y / size - 0.5) * 2;
    const comb = ((u * 26 + v * 3.2) % 1) < 0.62;
    const solid = v < 0.09 || (comb && v < 0.35 + smooth(0, 0.25, u) * 0.6 - smooth(0.6, 1, u) * 0.75);
    const t = 165 + rand(Math.floor(u * 26 + v * 3.2), 101) * 70 + (v < 0.09 ? 40 : 0);
    return [t, t, t * 0.8, solid ? 255 : 0];
  }, { repeat: false });
}

/** 一叢草 */
export function grassBlades(THREE, size) {
  const alpha = new Uint8Array(size * size);
  const tone = new Float32Array(size * size).fill(215);
  for (let i = 0; i < 26; i++) {
    const x0 = (0.12 + rand(i, 110) * 0.76) * size;
    const bend = (rand(i, 111) - 0.5) * size * 0.5;
    const h = (0.45 + rand(i, 112) * 0.52) * size;
    const base = 190 + rand(i, 113) * 65;
    for (let y = 0; y < h; y++) {
      const k = y / h;
      const cx = x0 + bend * k * k;
      const w = (1 - k) * size * 0.028 + 0.5;
      for (let x = Math.floor(cx - w); x <= cx + w; x++) {
        if (x < 0 || x >= size) continue;
        const q = y * size + x;
        alpha[q] = 255;
        tone[q] = base * (0.8 + k * 0.3);
      }
    }
  }
  return make(THREE, size, size, (x, y) => {
    const q = y * size + x;
    return [tone[q], tone[q], tone[q] * 0.85, alpha[q]];
  }, { repeat: false });
}

/** 大樓外牆：回傳顏色圖與夜晚發光圖，8×16 個窗戶 */
export function facade(THREE, size) {
  const cols = 8;
  const rows = 16;
  const lit = [[255, 214, 140], [255, 236, 200], [150, 214, 255], [255, 150, 210]];
  const cell = (x, y) => {
    const u = (x / size) * cols;
    const v = (y / size) * rows;
    const id = Math.floor(u) + Math.floor(v) * cols;
    const fu = u % 1;
    const fv = v % 1;
    return { id, glass: fu > 0.16 && fu < 0.84 && fv > 0.22 && fv < 0.82, fv };
  };
  const map = make(THREE, size, size, (x, y) => {
    const c = cell(x, y);
    const t = c.glass ? 96 : 170 + rand(y * size + x, 120) * 24;
    return [t, t, t * 1.08];
  }, { aniso: 4 });
  const glow = make(THREE, size, size, (x, y) => {
    const c = cell(x, y);
    const on = rand(c.id, 121);
    if (!c.glass || on > 0.34) return [0, 0, 0];
    const col = lit[Math.floor(rand(c.id, 122) ** 1.6 * lit.length)];
    const k = (0.35 + rand(c.id, 123) * 0.65) * (0.75 + c.fv * 0.3);
    return [col[0] * k, col[1] * k, col[2] * k];
  }, { aniso: 4 });
  return { map, glow };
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
