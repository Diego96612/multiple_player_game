// 天燈山城牌樓的金色浮雕圖集（原創，全部由這支腳本畫出來，不用任何照片或外部素材）：
// 平滑曲線（捲草、卷雲、回紋、渦卷、葉瓣）先算成高度場（每一筆是粗細會變的半圓斷面），
// 再由高度場算出顏色、法線、粗糙度與金屬度。手機不載入（scenery-models.js 只在載入 Blender 場景模型時才下載）。
// 用法：node tools/textures/relief.mjs   → public/games/kart/textures/relief_col.png、relief_nrm.png、relief_orm.png
import fs from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '../../public/games/kart/textures');
export const W = 2048;
export const H = 1024;

/**
 * 圖集裡每一塊的位置（像素，左上角為原點）；遊戲端 gate-look.js 照這張表算 UV。
 * tile：左右可以無縫接；cut：背景透明（鏤空）。
 */
export const RELIEF = Object.freeze({
  vine: { x: 0, y: 0, w: 2048, h: 224, tile: true, ground: [0x84, 0x20, 0x18] }, // 紅枋：連續捲草
  cloud: { x: 0, y: 224, w: 2048, h: 192, tile: true, ground: [0x7c, 0x1e, 0x17] }, // 紅枋：卷雲
  fret: { x: 0, y: 416, w: 2048, h: 64, tile: true, ground: [0x16, 0x3f, 0x35] }, // 窄的回紋邊條
  plaque: { x: 0, y: 480, w: 1536, h: 512, tile: true, ground: [0x15, 0x42, 0x37] }, // 匾額底：滿版捲草
  queti: { x: 1536, y: 480, w: 512, h: 416, tile: false, cut: true }, // 雀替：滿版鏤空捲草（柱子在右、梁在上）
});

const height = new Float32Array(W * H);
const style = new Uint8Array(W * H); // 0 金、1 紅底金邊、2 青綠底金邊
const rel = new Float32Array(W * H); // 離筆畫中心的比例（0 中心、1 邊緣），上色用
const GOLD = 0;
const RED = 1;
const TEAL = 2;

/** 一段粗細會變的筆畫（膠囊），寫進高度場：半圓斷面，比原本高的地方才蓋過去 */
function capsule(r, ax, ay, ar, bx, by, br, st, clip) {
  const x0 = Math.max(0, Math.floor(Math.min(ax - ar, bx - br)) - 1);
  const x1 = Math.min(r.w - 1, Math.ceil(Math.max(ax + ar, bx + br)) + 1);
  const y0 = Math.max(0, Math.floor(Math.min(ay - ar, by - br)) - 1);
  const y1 = Math.min(r.h - 1, Math.ceil(Math.max(ay + ar, by + br)) + 1);
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy || 1e-6;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (clip && !clip(x, y)) continue;
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / len2));
      const rad = ar + (br - ar) * t;
      const d = Math.hypot(x - ax - dx * t, y - ay - dy * t);
      if (d >= rad) continue;
      const h = rad * Math.sqrt(1 - (d / rad) ** 2);
      const i = (r.y + y) * W + r.x + x;
      if (h > height[i]) {
        height[i] = h;
        style[i] = st;
        rel[i] = d / rad;
      }
    }
  }
}

/** 一條曲線 [[x, y, 半寬]…]；可接縫的區塊左右各多畫一次 */
function stroke(r, pts, st = GOLD, clip = null) {
  for (const off of r.tile ? [-r.w, 0, r.w] : [0]) {
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay, aw] = pts[i];
      const [bx, by, bw] = pts[i + 1];
      if (Math.max(ax, bx) + off < -40 || Math.min(ax, bx) + off > r.w + 40) continue;
      capsule(r, ax + off, ay, aw, bx + off, by, bw, st, clip);
    }
  }
}

/** Catmull-Rom 樣條：控制點 [[x, y, 半寬]…] 變成平滑曲線 */
function spline(ctrl, per = 12) {
  const out = [];
  const p = (i) => ctrl[Math.min(ctrl.length - 1, Math.max(0, i))];
  for (let i = 0; i < ctrl.length - 1; i++) {
    const [a, b, c, d] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
    for (let k = 0; k < per; k++) {
      const t = k / per;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push([0, 1, 2].map((j) => 0.5 * (2 * b[j] + (-a[j] + c[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t2 + (-a[j] + 3 * b[j] - 3 * c[j] + d[j]) * t3)));
    }
  }
  out.push(ctrl[ctrl.length - 1]);
  return out;
}

/** 渦卷：從角度 a0、半徑 r0 收到 r1，粗細從 w0 收到 w1；dir 1 逆時針、-1 順時針（影像座標 y 向下） */
function spiral(cx, cy, r0, r1, a0, turns, dir, w0, w1) {
  const n = Math.max(24, Math.round(turns * 64));
  return Array.from({ length: n + 1 }, (_, k) => {
    const t = k / n;
    const a = a0 + dir * t * turns * Math.PI * 2;
    const rr = r0 + (r1 - r0) * t ** 0.8;
    return [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, w0 + (w1 - w0) * t];
  });
}

/** 葉瓣：從 (x, y) 朝角度 a 長出去，彎曲 bend，中段最寬、瓣尖收尖 */
function leaf(x, y, a, len, wid, bend) {
  const n = 28;
  return Array.from({ length: n + 1 }, (_, k) => {
    const t = k / n;
    const ang = a + bend * t;
    const s = len * t;
    return [x + Math.cos(a) * s * 0.6 + Math.cos(ang) * s * 0.4, y + Math.sin(a) * s * 0.6 + Math.sin(ang) * s * 0.4, Math.max(0.8, wid * Math.sin(Math.PI * Math.min(1, t * 1.05)) ** 0.7 * (1 - 0.35 * t))];
  });
}

const rails = (r, w) => {
  for (const y of [w + 2, r.h - w - 2]) stroke(r, [[-10, y, w], [r.w + 10, y, w]]);
};

// ① 紅枋的連續捲草：波浪主藤，每個波峰長出一個往裡捲的渦，藤上兩側長葉瓣與小鬚
function drawVine() {
  const r = RELIEF.vine;
  rails(r, 5);
  const per = 256;
  const mid = r.h / 2;
  const amp = 42;
  const wave = (x) => mid + amp * Math.sin((x / per) * Math.PI * 2);
  const main = [];
  for (let x = -per; x <= r.w + per; x += 4) main.push([x, wave(x), 6.5 + 2 * Math.cos((x / per) * Math.PI * 4)]);
  stroke(r, main);
  for (let k = 0; k < r.w / per; k++) {
    for (const up of [1, -1]) {
      const x = k * per + (up > 0 ? per / 4 : (per * 3) / 4);
      const y = wave(x); // up=1 是波峰（影像上方）
      // 渦從藤上分出來：先往前上方伸，再往裡捲
      const sp = spiral(x + 40, y + up * 30, 34, 4, up > 0 ? -Math.PI * 0.75 : Math.PI * 0.75, 1.4, up, 6, 2.4);
      stroke(r, spline([[x - 4, y, 6.5], [x + 18, y - up * 8, 6.2], sp[0]], 10).concat(sp));
      stroke(r, leaf(x - 10, y + up * 2, up > 0 ? -2.3 : 2.3, 78, 17, up * 1.0));
      stroke(r, leaf(x - 46, y + up * 18, up > 0 ? 2.4 : -2.4, 58, 13, up * -1.0));
      stroke(r, leaf(x + 64, y + up * 38, up > 0 ? 0.9 : -0.9, 60, 13, up * -0.9));
      stroke(r, spiral(x + 92, y + up * 70, 13, 2.5, up > 0 ? Math.PI : -Math.PI, 1.1, -up, 3.6, 1.8));
    }
  }
}

// ① 紅枋的卷雲：三個大小不同的雲頭疊成一朵，雲腳 S 形接到下一朵
function drawCloud() {
  const r = RELIEF.cloud;
  rails(r, 4);
  const per = 192;
  const mid = r.h / 2;
  for (let k = 0; k < r.w / per; k++) {
    const x = k * per;
    const f = k % 2 ? -1 : 1;
    stroke(r, spiral(x + 56, mid + f * 8, 40, 5, Math.PI * 0.5 * f, 1.5, f, 7.5, 2.6));
    stroke(r, spiral(x + 122, mid - f * 22, 28, 4, -Math.PI * 0.5 * f, 1.4, -f, 6.5, 2.4));
    stroke(r, spiral(x + 128, mid + f * 40, 18, 3, Math.PI * f, 1.2, f, 5, 2));
    stroke(r, spline([[x + 56, mid + f * 48, 7.5], [x + 92, mid + f * 46, 7], [x + 112, mid + f * 26, 6.5], [x + 122, mid + f * 6, 6.5]], 16));
    stroke(r, spline([[x + 140, mid - f * 46, 5.5], [x + 172, mid - f * 56, 4.5], [x + 200, mid - f * 30, 3.8], [x + 230, mid + f * 10, 2.8]], 16));
  }
}

// ③ 回紋：連續的方折回紋（轉角是筆畫的圓頭），上下兩條細邊
function drawFret() {
  const r = RELIEF.fret;
  rails(r, 2.5);
  const per = 64;
  for (let k = -1; k <= r.w / per; k++) {
    const x = k * per;
    const p = [[0, 47], [0, 17], [46, 17], [46, 41], [16, 41], [16, 29], [32, 29]].map(([u, v]) => [x + u + 6, v, 3.2]);
    stroke(r, p);
    stroke(r, [[x + 6, 47, 3.2], [x + per + 6, 47, 3.2]]);
  }
}

// ② 匾額底的滿版捲草：一格一個 S 形雙渦，左右鏡像交錯，渦與渦之間長葉瓣把空隙塞滿
function drawPlaque() {
  const r = RELIEF.plaque;
  const cw = 128;
  const ch = 128;
  for (let row = 0; row < r.h / ch; row++) {
    for (let col = 0; col < r.w / cw; col++) {
      const m = (col + row) % 2 ? -1 : 1;
      const cx = col * cw + cw / 2;
      const y = row * ch;
      const X = (u) => cx + m * u;
      const A = (a) => (m > 0 ? a : Math.PI - a); // 鏡像後的角度
      const s1 = spiral(X(-30), y + 82, 28, 3.5, A(Math.PI * 0.5), 1.45, m, 6, 2.2);
      const s2 = spiral(X(30), y + 46, 28, 3.5, A(-Math.PI * 0.5), 1.45, m, 6, 2.2);
      stroke(r, s1);
      stroke(r, s2);
      stroke(r, spline([[X(-30), y + 110, 6], [X(-6), y + 96, 6.5], [X(6), y + 32, 6.5], [X(30), y + 18, 6]], 20));
      stroke(r, leaf(X(-2), y + 64, A(-0.7), 52, 12, m * -0.9));
      stroke(r, leaf(X(2), y + 64, A(Math.PI - 0.7), 52, 12, m * -0.9));
      stroke(r, leaf(X(56), y + 92, A(-2.2), 40, 10, m * 1.0));
      stroke(r, leaf(X(-56), y + 36, A(0.9), 40, 10, m * 1.0));
      stroke(r, leaf(X(-50), y + 120, A(-0.3), 34, 8, m * -0.8));
      stroke(r, leaf(X(50), y + 8, A(Math.PI + 0.3), 34, 8, m * -0.8));
    }
  }
}

// ④ 雀替：三角形透雕，外緣波瓣框（青綠底金邊），裡面渦卷、S 形藤和葉瓣塞滿，空隙透明
function drawQueti() {
  const r = RELIEF.queti;
  // 下緣：靠柱子那半段幾乎直下，往梁的那頭收尖；外緣一個個階梯狀的波瓣
  const edge = (x) => {
    const d = (r.w - x) / r.w; // 0 靠柱子、1 尖端
    return (r.h - 14) * (1 - d ** 1.5) + 18 * Math.abs(Math.sin(d * Math.PI * 5)) ** 0.6;
  };
  const inside = (x, y) => x >= 0 && x < r.w && y >= 0 && y <= edge(x);
  const border = [];
  for (let x = 0; x <= r.w; x += 3) border.push([x, edge(x) - 12, 13]);
  stroke(r, border, TEAL, inside);
  stroke(r, [[0, 13, 13], [r.w, 13, 13]], TEAL, inside);
  stroke(r, [[r.w - 13, 0, 13], [r.w - 13, r.h, 13]], TEAL, inside);
  const g = (pts) => stroke(r, pts, GOLD, inside);
  g(spiral(380, 236, 104, 10, -Math.PI * 0.5, 1.6, -1, 17, 5));
  g(spiral(214, 120, 64, 7, -Math.PI * 0.5, 1.5, 1, 13, 4));
  g(spiral(96, 52, 30, 4, Math.PI * 0.5, 1.3, -1, 9, 3));
  g(spline([[380, 132, 15], [312, 92, 13], [262, 150, 12], [214, 184, 12]], 20));
  g(spline([[214, 56, 11], [168, 30, 9], [126, 64, 8], [96, 82, 8]], 20));
  g(leaf(470, 380, -2.3, 130, 26, -0.6));
  g(leaf(320, 330, -2.8, 120, 24, 0.5));
  g(leaf(478, 140, -1.9, 100, 22, -0.8));
  g(leaf(300, 40, 2.8, 86, 18, 0.6));
  g(leaf(150, 170, -2.8, 70, 15, 0.6));
  g(leaf(440, 44, 3.0, 84, 17, -0.6));
  g(leaf(240, 250, -2.4, 70, 15, -0.5));
  g(leaf(40, 30, 0.2, 40, 9, 0.5));
}

// ---------- 高度場 → 三張圖 ----------
const hex3 = (c) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const BRONZE = { hi: hex3(0xe2c27a), mid: hex3(0xb8903e), lo: hex3(0x6e4f1e) };

function bake() {
  const col = Buffer.alloc(W * H * 4);
  const nrm = Buffer.alloc(W * H * 3);
  const orm = Buffer.alloc(W * H * 3);
  const regions = Object.values(RELIEF);
  // 先把每一塊的底色、陰影算好：背景上靠近浮雕的地方變暗（簡單的模糊遮蔽）
  const shade = new Float32Array(W * H);
  for (const r of regions) {
    const R = 6;
    for (let y = 0; y < r.h; y++) {
      for (let x = 0; x < r.w; x++) {
        let s = 0;
        for (let k = -R; k <= R; k += 3) {
          for (let j = -R; j <= R; j += 3) {
            let xx = x + j;
            if (r.tile) xx = (xx + r.w) % r.w;
            const yy = y + k;
            if (xx < 0 || xx >= r.w || yy < 0 || yy >= r.h) continue;
            s += Math.min(1, height[(r.y + yy) * W + r.x + xx] / 4);
          }
        }
        shade[(r.y + y) * W + r.x + x] = s / 25;
      }
    }
  }
  for (const r of regions) {
    for (let y = 0; y < r.h; y++) {
      for (let x = 0; x < r.w; x++) {
        const i = (r.y + y) * W + r.x + x;
        const h = height[i];
        const at = (dx, dy) => {
          let xx = x + dx;
          if (r.tile) xx = (xx + r.w) % r.w;
          const yy = Math.min(r.h - 1, Math.max(0, y + dy));
          return height[(r.y + yy) * W + r.x + Math.min(r.w - 1, Math.max(0, xx))];
        };
        // 法線：v 往下是正（遊戲端貼圖不翻轉，UV 的 v 和影像列同方向）
        const k = 0.55;
        let nx = -(at(1, 0) - at(-1, 0)) * k;
        let ny = -(at(0, 1) - at(0, -1)) * k;
        let nz = 1;
        const l = Math.hypot(nx, ny, nz);
        nx /= l; ny /= l; nz /= l;
        nrm.set([Math.round((nx * 0.5 + 0.5) * 255), Math.round((ny * 0.5 + 0.5) * 255), Math.round((nz * 0.5 + 0.5) * 255)], i * 3);
        let c;
        let rough = 0.8;
        let metal = 0;
        let alpha = 255;
        if (h > 0.25) {
          const top = Math.min(1, h / 9);
          const light = 0.5 + 0.5 * (nx * -0.5 + ny * -0.6 + nz * 0.62); // 左上光，讓浮雕在遠處也看得出來
          const gold = mix(mix(BRONZE.lo, BRONZE.mid, Math.min(1, top * 2)), BRONZE.hi, Math.max(0, top * 2 - 1) * light);
          if (style[i] === GOLD || rel[i] > 0.62) {
            c = gold;
            rough = 0.38;
            metal = 0.85;
          } else {
            c = style[i] === RED ? hex3(0x8a2418) : hex3(0x1a4a3e);
            c = mix(c, [0, 0, 0], 0.25 * (1 - top));
          }
        } else if (r.cut) {
          c = [0, 0, 0];
          alpha = 0;
        } else {
          c = mix(r.ground, [8, 4, 3], Math.min(0.6, shade[i] * 0.9));
        }
        col.set([c[0], c[1], c[2], alpha].map((v) => Math.round(Math.min(255, Math.max(0, v)))), i * 4);
        orm.set([255, Math.round(rough * 255), Math.round(metal * 255)], i * 3);
      }
    }
  }
  return { col, nrm, orm };
}

// ---------- PNG（不靠套件：自己寫 IHDR、IDAT、IEND） ----------
const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
export function png(width, height, channels, pixels) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = channels === 4 ? 6 : 2;
  const stride = width * channels;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 1; // Sub 濾波：平滑漸層壓得比較小
    for (let x = 0; x < stride; x++) {
      const v = pixels[y * stride + x];
      const left = x >= channels ? pixels[y * stride + x - channels] : 0;
      raw[y * (stride + 1) + 1 + x] = (v - left) & 255;
    }
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  drawVine();
  drawCloud();
  drawFret();
  drawPlaque();
  drawQueti();
  const { col, nrm, orm } = bake();
  for (const [name, ch, data] of [['relief_col.png', 4, col], ['relief_nrm.png', 3, nrm], ['relief_orm.png', 3, orm]]) {
    const file = path.join(OUT, name);
    fs.writeFileSync(file, png(W, H, ch, data));
    console.log(name, `${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
  }
}
