// 像素介面工具：點陣圖示、5×7 像素字、中文像素字、像素外框、小地圖降解析，以及網頁用的主題（九宮格外框、圖示、標題）
import { ICONS, ICON_COLORS } from './pixel-icons.js';

/** 介面調色盤：深藍底、暖黃主色、珊瑚紅、薄荷綠；紅與綠的亮度差很大，色盲也分得出來 */
export const PAL = {
  ink: '#0b1020',
  navy: '#141b3a',
  navy2: '#222d62',
  steel: '#3b4a8c',
  mist: '#aab8f0',
  white: '#f4f6ff',
  yellow: '#ffd23f',
  orange: '#ff8a3c',
  coral: '#ff6b6b',
  mint: '#4fe3a0',
  cyan: '#4cc9f0',
  violet: '#b49cff',
};

// ---------- 畫布（測試在 Node 裡沒有 document，所有繪圖函式都會安靜略過）----------
export function makeCanvas(w, h) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

const cache = new Map();
/** 簡單的快取：太多就整批清掉，避免玩家名字之類的字串無限累積 */
function cached(key, make) {
  let v = cache.get(key);
  if (v === undefined) {
    if (cache.size > 600) cache.clear();
    v = make();
    cache.set(key, v);
  }
  return v;
}

function tinted(mask, color) {
  return cached(`tint|${color}|${mask.dataset.key}`, () => {
    const c = makeCanvas(mask.width, mask.height);
    const g = c.getContext('2d');
    g.drawImage(mask, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = color;
    g.fillRect(0, 0, c.width, c.height);
    return c;
  });
}

/** 關掉平滑，把小圖放大成方塊 */
function blit(ctx, img, x, y, w, h) {
  const smooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  ctx.imageSmoothingEnabled = smooth;
}

// ---------- 圖示 ----------
const SIZE = 16;

/** 補上 1 格墨色輪廓 */
function outline(rows) {
  return rows.map((row, y) => [...row].map((ch, x) => {
    if (ch !== '.') return ch;
    const near = (dx, dy) => (rows[y + dy]?.[x + dx] ?? '.') !== '.';
    return near(1, 0) || near(-1, 0) || near(0, 1) || near(0, -1) ? 'K' : '.';
  }).join(''));
}

function bob(rows) {
  return ['.'.repeat(SIZE), ...rows.slice(0, -1)];
}

function sparkle(rows, [sx, sy]) {
  const grid = rows.map((r) => [...r]);
  for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (grid[sy + dy]?.[sx + dx] !== undefined) grid[sy + dy][sx + dx] = 'W';
  }
  return grid.map((r) => r.join(''));
}

/** 硬幣翻面：左右壓扁，取最近的點 */
function squash(rows, k) {
  return rows.map((row) => {
    const out = [];
    for (let x = 0; x < SIZE; x++) {
      const sx = Math.round(7.5 + (x - 7.5) / k);
      out.push(sx >= 0 && sx < SIZE ? row[sx] : '.');
    }
    return out.join('');
  });
}

const frameCache = new Map();

/** 一個圖示的所有動畫格，每格 16 行 × 16 字（含輪廓）；沒有這個圖示就回傳 null */
export function iconFrames(name) {
  if (!Object.hasOwn(ICONS, name)) return null;
  if (!frameCache.has(name)) {
    const def = ICONS[name];
    let frames;
    if (def.spin) frames = [1, 0.62, 0.26, 0.62].map((k) => squash(def.rows, k));
    else frames = [def.rows, def.alt ?? (def.spark ? sparkle(def.rows, def.spark) : bob(def.rows))];
    if (!def.spin && def.alt && def.spark) frames[1] = sparkle(frames[1], def.spark);
    frameCache.set(name, frames.map(outline));
  }
  return frameCache.get(name);
}

export const iconFrameCount = (name) => iconFrames(name)?.length ?? 0;

/** 畫一格圖示，size 是畫面上的邊長（建議 16 的倍數） */
export function drawIcon(ctx, name, x, y, size = 32, frame = 0) {
  const frames = iconFrames(name);
  if (!frames) return;
  const img = cached(`icon|${name}|${frame % frames.length}`, () => {
    const c = makeCanvas(SIZE, SIZE);
    if (!c) return null;
    const g = c.getContext('2d');
    frames[frame % frames.length].forEach((row, py) => {
      for (let px = 0; px < SIZE; px++) {
        const col = ICON_COLORS[row[px]];
        if (!col) continue;
        g.fillStyle = col;
        g.fillRect(px, py, 1, 1);
      }
    });
    return c;
  });
  if (img) blit(ctx, img, x, y, size, size);
}

// ---------- 道具圖片（item-art/<id>.png）----------
// 比賽中的道具格、晶片計數都用這批圖；先載好，載不到就退回像素圖示。縮小時逐次減半，邊緣才平滑
export const ART_DIR = '/games/kart/item-art/';
const art = new Map();

/** 開始載入一張圖（只載一次）；Node 測試裡沒有 Image，回傳 null */
export function loadArt(name) {
  if (typeof Image === 'undefined') return null;
  let a = art.get(name);
  if (!a) {
    a = { img: new Image(), ok: false, failed: false };
    a.img.onload = () => {
      a.ok = a.img.naturalWidth > 0;
      a.failed = !a.ok;
    };
    a.img.onerror = () => {
      a.failed = true;
    };
    a.img.src = `${ART_DIR}${name}.png`;
    art.set(name, a);
  }
  return a;
}

export const preloadArt = (names) => names.forEach(loadArt);

/** 圖已經載好、可以直接畫了嗎 */
export const artReady = (name) => !!loadArt(name)?.ok;

function artAt(a, name, size) {
  return cached(`art|${name}|${size}`, () => {
    let src = a.img;
    let w = a.img.naturalWidth;
    while (w / 2 >= size) {
      const c = makeCanvas(w / 2, w / 2);
      if (!c) break;
      const g = c.getContext('2d');
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      g.drawImage(src, 0, 0, c.width, c.height);
      src = c;
      w = c.width;
    }
    return src;
  });
}

/**
 * 畫道具圖片，大小是畫面上的邊長；圖還沒載好或載不到，就畫 fallback 這個像素圖示
 * @param {string} name 圖檔名（不含 .png），例如 turtle、coin、box
 * @param {string} [fallback] 退回用的像素圖示名稱
 */
export function drawArt(ctx, name, x, y, size, fallback, frame = 0) {
  const a = loadArt(name);
  if (!a?.ok) {
    if (fallback) drawIcon(ctx, fallback, x, y, size, frame);
    return;
  }
  const px = Math.max(1, Math.round(size));
  const src = artAt(a, name, px);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, x, y, size, size);
  ctx.restore();
}

/** 所有動畫格橫排成一張圖（網頁用 CSS steps 播放） */
export function iconStripURL(name) {
  const frames = iconFrames(name);
  if (!frames) return '';
  return cached(`strip|${name}`, () => {
    const c = makeCanvas(SIZE * frames.length, SIZE);
    if (!c) return '';
    const g = c.getContext('2d');
    frames.forEach((rows, i) => {
      rows.forEach((row, py) => {
        for (let px = 0; px < SIZE; px++) {
          const col = ICON_COLORS[row[px]];
          if (!col) continue;
          g.fillStyle = col;
          g.fillRect(i * SIZE + px, py, 1, 1);
        }
      });
    });
    return c.toDataURL();
  });
}

/** 把元素變成圖示：<i class="ico" data-ico="rocket"> 或在程式裡呼叫 */
export function setIcon(el, name) {
  if (!el) return;
  const url = iconStripURL(name);
  if (el.dataset.ico !== name || !el.style.getPropertyValue('--ico-url')) {
    el.dataset.ico = name;
    el.style.setProperty('--ico-url', url ? `url(${url})` : 'none');
    el.style.setProperty('--ico-n', String(iconFrameCount(name) || 1));
  }
}

export function mountIcons(root = document) {
  for (const el of root.querySelectorAll('[data-ico]')) setIcon(el, el.dataset.ico);
}

// ---------- 5×7 像素字 ----------
const GLYPH_SRC = {
  0: '01110/10001/10011/10101/11001/10001/01110',
  1: '00100/01100/00100/00100/00100/00100/01110',
  2: '01110/10001/00001/00010/00100/01000/11111',
  3: '11110/00001/00001/01110/00001/00001/11110',
  4: '00010/00110/01010/10010/11111/00010/00010',
  5: '11111/10000/11110/00001/00001/10001/01110',
  6: '00110/01000/10000/11110/10001/10001/01110',
  7: '11111/00001/00010/00100/01000/01000/01000',
  8: '01110/10001/10001/01110/10001/10001/01110',
  9: '01110/10001/10001/01111/00001/00010/01100',
  A: '01110/10001/10001/11111/10001/10001/10001',
  B: '11110/10001/10001/11110/10001/10001/11110',
  C: '01110/10001/10000/10000/10000/10001/01110',
  D: '11100/10010/10001/10001/10001/10010/11100',
  E: '11111/10000/10000/11110/10000/10000/11111',
  F: '11111/10000/10000/11110/10000/10000/10000',
  G: '01110/10001/10000/10111/10001/10001/01111',
  H: '10001/10001/10001/11111/10001/10001/10001',
  I: '01110/00100/00100/00100/00100/00100/01110',
  J: '00111/00010/00010/00010/00010/10010/01100',
  K: '10001/10010/10100/11000/10100/10010/10001',
  L: '10000/10000/10000/10000/10000/10000/11111',
  M: '10001/11011/10101/10101/10001/10001/10001',
  N: '10001/10001/11001/10101/10011/10001/10001',
  O: '01110/10001/10001/10001/10001/10001/01110',
  P: '11110/10001/10001/11110/10000/10000/10000',
  Q: '01110/10001/10001/10001/10101/10010/01101',
  R: '11110/10001/10001/11110/10100/10010/10001',
  S: '01111/10000/10000/01110/00001/00001/11110',
  T: '11111/00100/00100/00100/00100/00100/00100',
  U: '10001/10001/10001/10001/10001/10001/01110',
  V: '10001/10001/10001/10001/10001/01010/00100',
  W: '10001/10001/10001/10101/10101/11011/10001',
  X: '10001/10001/01010/00100/01010/10001/10001',
  Y: '10001/10001/01010/00100/00100/00100/00100',
  Z: '11111/00001/00010/00100/01000/10000/11111',
  ':': '00000/00100/00100/00000/00100/00100/00000',
  '/': '00001/00001/00010/00100/01000/10000/10000',
  '.': '00000/00000/00000/00000/00000/01100/01100',
  ',': '00000/00000/00000/00000/01100/00100/01000',
  '+': '00000/00100/00100/11111/00100/00100/00000',
  '-': '00000/00000/00000/11111/00000/00000/00000',
  '=': '00000/00000/11111/00000/11111/00000/00000',
  '!': '00100/00100/00100/00100/00100/00000/00100',
  '?': '01110/10001/00001/00010/00100/00000/00100',
  '%': '11001/11010/00010/00100/01000/01011/10011',
  '#': '01010/01010/11111/01010/11111/01010/01010',
  '×': '00000/10001/01010/00100/01010/10001/00000',
  '(': '00010/00100/01000/01000/01000/00100/00010',
  ')': '01000/00100/00010/00010/00010/00100/01000',
  s: '00000/00000/01111/10000/01110/00001/11110',
  t: '01000/01000/11100/01000/01000/01001/00110',
  n: '00000/00000/10110/11001/10001/10001/10001',
  d: '00001/00001/01101/10011/10001/10011/01101',
  r: '00000/00000/10110/11001/10000/10000/10000',
  h: '10000/10000/10110/11001/10001/10001/10001',
  ' ': '00000/00000/00000/00000/00000/00000/00000',
};

export const GLYPHS = Object.fromEntries(Object.entries(GLYPH_SRC).map(([ch, src]) => [ch, src.split('/')]));
const LOWER_KEPT = new Set('stndrh');

function glyphOf(ch) {
  if (ch === 'x') return GLYPHS['×'];
  if (GLYPHS[ch] && (!/[a-z]/.test(ch) || LOWER_KEPT.has(ch))) return GLYPHS[ch];
  return GLYPHS[ch.toUpperCase()] ?? GLYPHS['?'];
}

/** 這串字能不能用 5×7 點陣字畫（有中文、符號就要改用中文像素字） */
export const isPlain = (str) => [...str].every((ch) => ch === 'x' || Object.hasOwn(GLYPHS, ch) || Object.hasOwn(GLYPHS, ch.toUpperCase()));

/** 點陣字一個字 5 格寬、字距 1 格 */
export const pxTextWidth = (str, scale = 1) => Math.max(0, [...str].length * 6 - 1) * scale;

function textMask(str) {
  return cached(`txt|${str}`, () => {
    const chars = [...str];
    const c = makeCanvas(Math.max(1, chars.length * 6 - 1), 7);
    if (!c) return null;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    chars.forEach((ch, i) => {
      glyphOf(ch).forEach((row, y) => {
        for (let x = 0; x < 5; x++) if (row[x] === '1') g.fillRect(i * 6 + x, y, 1, 1);
      });
    });
    c.dataset.key = `txt|${str}`;
    return c;
  });
}

/** 把遮罩（白色點陣）畫成指定顏色，可加外框（上下左右加右下的硬邊陰影）；回傳寬度 */
function paintMask(mask, ctx, x, y, w, h, scale, color, o) {
  if (!mask) return w;
  const left = o.align === 'center' ? x - w / 2 : o.align === 'right' ? x - w : x;
  const top = o.baseline === 'top' ? y : o.baseline === 'bottom' ? y - h : y - h / 2;
  if (o.outline) {
    const ring = tinted(mask, o.outline);
    const e = Math.max(1, Math.floor(scale / 3)); // 字越大外框越細，才不會糊成一團
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1]]) blit(ctx, ring, left + dx * e, top + dy * e, w, h);
  }
  blit(ctx, tinted(mask, color), left, top, w, h);
  return w;
}

/**
 * 5×7 像素字
 * @param {{align?: 'left'|'center'|'right', baseline?: 'top'|'middle'|'bottom', outline?: string}} [o]
 */
export function pxText(ctx, str, x, y, scale, color, o = {}) {
  const s = Math.max(1, Math.round(scale));
  const mask = textMask(String(str));
  return paintMask(mask, ctx, x, y, pxTextWidth(String(str), s), 7 * s, s, color, o);
}

// ---------- 中文像素字：系統字型畫到低解析、二值化，再放大 ----------
const FONT = '"Noto Sans TC", "Microsoft JhengHei", "PingFang TC", sans-serif';

/** 字高 size 要用幾像素一格、字畫幾格高：小字 1 格 1 像素，大字放大成方塊 */
function cjkGrid(size) {
  const dot = Math.max(1, Math.round(size / 16));
  return { dot, rows: Math.max(12, Math.round(size / dot)) };
}

function cjkMask(str, rows) {
  return cached(`cjk|${rows}|${str}`, () => {
    const probe = makeCanvas(8, 8);
    if (!probe) return null;
    const g0 = probe.getContext('2d');
    const font = `${rows <= 22 ? 600 : rows <= 34 ? 700 : 800} ${rows}px ${FONT}`;
    g0.font = font;
    const w = Math.max(1, Math.ceil(g0.measureText(str).width) + 1);
    const h = Math.ceil(rows * 1.2);
    const c = makeCanvas(w, h);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.font = font;
    g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    g.fillText(str, 0.5, h / 2 + 0.5);
    const img = g.getImageData(0, 0, w, h);
    for (let i = 3; i < img.data.length; i += 4) {
      img.data[i] = img.data[i] > 110 ? 255 : 0;
      img.data[i - 1] = img.data[i - 2] = img.data[i - 3] = 255;
    }
    g.putImageData(img, 0, 0);
    c.dataset.key = `cjk|${rows}|${str}`;
    return c;
  });
}

/** 中文像素字；size 是整行字高（像素），回傳寬度 */
export function cjkText(ctx, str, x, y, size, color, o = {}) {
  const { dot, rows } = cjkGrid(size);
  const mask = cjkMask(String(str), rows);
  if (!mask) return 0;
  return paintMask(mask, ctx, x, y, mask.width * dot, mask.height * dot, dot, color, o);
}

/** 量中文像素字的寬度（不畫） */
export function cjkWidth(ctx, str, size) {
  const { dot, rows } = cjkGrid(size);
  const mask = cjkMask(String(str), rows);
  return mask ? mask.width * dot : 0;
}

/** 看內容挑字體：純英數用點陣字，其他（中文、名字）用中文像素字；size 是字高 */
export function label(ctx, str, x, y, size, color, o = {}) {
  const s = String(str);
  if (isPlain(s)) return pxText(ctx, s, x, y, size / 7, color, o);
  return cjkText(ctx, s, x, y, size, color, o);
}

export function labelWidth(ctx, str, size) {
  const s = String(str);
  return isPlain(s) ? pxTextWidth(s, Math.max(1, Math.round(size / 7))) : cjkWidth(ctx, s, size);
}

// ---------- 像素外框（畫在 Canvas 上）----------
/**
 * 缺角的像素面板：1 格輪廓、左上亮邊、右下暗邊、硬邊陰影
 * @param {{dot?: number, fill?: string, border?: string, hi?: string, lo?: string, shadow?: string|null}} [o]
 */
export function pxPanel(ctx, x, y, w, h, o = {}) {
  const d = o.dot ?? 3;
  const { fill = PAL.navy, border = PAL.ink, hi = PAL.steel, lo = PAL.ink } = o;
  const shadow = o.shadow === undefined ? 'rgba(5,8,20,0.55)' : o.shadow;
  const X = Math.round(x / d) * d;
  const Y = Math.round(y / d) * d;
  const W = Math.max(3, Math.round(w / d)) * d;
  const H = Math.max(3, Math.round(h / d)) * d;
  const notched = (c, ox, oy) => {
    ctx.fillStyle = c;
    ctx.fillRect(X + ox + d, Y + oy, W - 2 * d, H);
    ctx.fillRect(X + ox, Y + oy + d, W, H - 2 * d);
  };
  if (shadow) notched(shadow, d, d);
  notched(border, 0, 0);
  ctx.fillStyle = fill;
  ctx.fillRect(X + d, Y + d, W - 2 * d, H - 2 * d);
  ctx.fillStyle = hi;
  ctx.fillRect(X + 2 * d, Y + d, W - 4 * d, d);
  ctx.fillRect(X + d, Y + 2 * d, d, H - 4 * d);
  ctx.fillStyle = lo;
  ctx.fillRect(X + 2 * d, Y + H - 2 * d, W - 4 * d, d);
  ctx.fillRect(X + W - 2 * d, Y + 2 * d, d, H - 4 * d);
}

// ---------- 小地圖與縮圖：降到低解析、減少色階、再放大 ----------
const smallCache = new WeakMap();

/**
 * 把大圖壓成 cols×rows 的小圖並減少色階，放大時用最近點就會是方塊
 * @param {CanvasImageSource & {width:number,height:number}} src
 */
export function pixelate(src, cols, rows, levels = 6) {
  if (!src || typeof document === 'undefined') return null;
  let bySize = smallCache.get(src);
  if (!bySize) smallCache.set(src, (bySize = new Map()));
  const key = `${cols}x${rows}x${levels}`;
  if (!bySize.has(key)) {
    const c = makeCanvas(cols, rows);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, cols, rows);
    const img = g.getImageData(0, 0, cols, rows);
    const step = 255 / (levels - 1);
    for (let i = 0; i < img.data.length; i += 4) {
      for (let k = 0; k < 3; k++) img.data[i + k] = Math.round(img.data[i + k] / step) * step;
    }
    g.putImageData(img, 0, 0);
    bySize.set(key, c);
  }
  return bySize.get(key);
}

// ---------- 網頁主題 ----------
/**
 * 九宮格外框圖：缺角、1 格輪廓、左上亮邊、右下暗邊
 * @param {number} n 邊框寬度（格）：3 用在大面板，2 用在小按鈕
 */
function frameURL({ fill, border = PAL.ink, hi, lo }, n) {
  const size = n * 3;
  const c = makeCanvas(size, size);
  if (!c) return 'none';
  const g = c.getContext('2d');
  const last = size - 1;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const ring = Math.min(x, y, last - x, last - y);
      const corner = (x === 0 || x === last) && (y === 0 || y === last);
      const step = n === 3 && ring === 1 && (x === 1 || x === last - 1) && (y === 1 || y === last - 1); // 缺角旁邊補一格輪廓
      let col = fill;
      if (corner) col = null;
      else if (ring === 0 || step) col = border;
      else if (ring === 1) col = x === 1 || y === 1 ? hi : lo;
      if (!col) continue;
      g.fillStyle = col;
      g.fillRect(x, y, 1, 1);
    }
  }
  return `url(${c.toDataURL()})`;
}

const FRAMES = {
  panel: { fill: PAL.navy, hi: PAL.steel, lo: '#0e1430' },
  inset: { fill: '#0e1430', hi: '#0b1020', lo: PAL.steel },
  card: { fill: PAL.navy2, hi: '#4a5aa8', lo: '#161f4a' },
  btn: { fill: PAL.navy2, hi: '#5566b8', lo: '#141c44' },
  'btn-down': { fill: '#18214f', hi: '#141c44', lo: '#5566b8' },
  primary: { fill: PAL.yellow, hi: '#fff0a8', lo: '#c98a10' },
  'primary-down': { fill: '#e8b52a', hi: '#c98a10', lo: '#fff0a8' },
  on: { fill: '#2b3f86', hi: PAL.cyan, lo: '#1a2a62' },
  good: { fill: '#1d6b52', hi: PAL.mint, lo: '#124534' },
  warn: { fill: '#7a3340', hi: PAL.coral, lo: '#4a1d27' },
};

let installed = false;

/** 把主題圖片寫進 CSS 變數（--nine-xxx），並開始處理圖示和標題 */
export function installTheme() {
  if (typeof document === 'undefined' || installed) return;
  installed = true;
  const root = document.documentElement;
  for (const [name, def] of Object.entries(FRAMES)) {
    root.style.setProperty(`--nine-${name}`, frameURL(def, 3));
    root.style.setProperty(`--nine-${name}-s`, frameURL(def, 2));
  }
  root.style.setProperty('--ico-check', `url(${iconStripURL('check')})`);
  mountIcons();
  pixelTitles();
  new MutationObserver((list) => {
    for (const m of list) {
      for (const n of m.addedNodes) if (n.nodeType === 1) mountIcons(n.matches?.('[data-ico]') ? n.parentNode : n);
      if (m.type === 'attributes' && m.attributeName === 'data-ico') setIcon(m.target, m.target.dataset.ico);
    }
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-ico'] });
}

// 像素字標題（class="px"）：文字還在（讀螢幕、測試都看得到），畫面上用遮罩換成像素字；英數用 5×7 點陣字，其他用中文像素字
function paintTitle(el) {
  const text = el.textContent.trim();
  const fs = parseFloat(getComputedStyle(el).fontSize) || 28;
  const key = `${text}|${fs}`;
  if (el.dataset.pxKey === key) return;
  el.dataset.pxKey = key;
  if (!text) {
    el.style.removeProperty('--mask');
    return;
  }
  const plain = isPlain(text);
  const large = fs >= 28; // 大字放大成方塊；小字 1 格 1 像素，只做二值化
  const cjkDot = large ? Math.max(2, Math.round(fs / 16)) : 1;
  const mask = plain ? textMask(text) : cjkMask(text, Math.round(fs / cjkDot));
  if (!mask) return;
  const dot = plain ? Math.max(1, Math.round(fs / 7)) : cjkDot;
  const big = makeCanvas(mask.width * dot, mask.height * dot);
  const g = big.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.drawImage(mask, 0, 0, big.width, big.height);
  el.style.setProperty('--mask', `url(${big.toDataURL()})`);
  el.style.setProperty('--mask-w', `${big.width}px`);
  el.style.setProperty('--mask-h', `${big.height}px`);
}

let titleObserver = null;

export function pixelTitles(root = document) {
  const paint = () => root.querySelectorAll('.px').forEach(paintTitle);
  paint();
  if (titleObserver) return;
  titleObserver = new MutationObserver(() => requestAnimationFrame(paint));
  titleObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
  let t = 0;
  window.addEventListener('resize', () => {
    clearTimeout(t);
    t = setTimeout(paint, 120);
  });
  document.fonts?.ready.then(() => {
    cache.clear();
    root.querySelectorAll('.px').forEach((el) => delete el.dataset.pxKey);
    paint();
  });
}
