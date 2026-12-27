// 分割畫面上的 2D 資訊層（像素風）：名次、圈數、道具、金幣、倒數、速度表、小地圖
import { WORLD } from './tracks.js';
import { standings, getKart } from './engine.js';
import { ITEMS, ITEM_IDS } from './items.js';
import { PAL, drawIcon, label, labelWidth, pixelate, pxPanel, pxText, pxTextWidth } from '../../pixel.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const clip = (name, max = 8) => (name.length > max ? `${name.slice(0, max - 1)}…` : name);
const ORDINAL = ['', 'st', 'nd', 'rd'];
const ordinal = (n) => (n >= 1 && n <= 3 ? ORDINAL[n] : 'th');

/** 點陣數字／英文（外框 + 硬邊陰影），dot 是一格的像素數 */
function num(ctx, str, x, y, dot, color, align = 'left', baseline = 'middle') {
  return pxText(ctx, str, x, y, dot, color, { align, baseline, outline: PAL.ink });
}

/** 中文或名字：size 是字高 */
function cjk(ctx, str, x, y, size, color, align = 'left') {
  return label(ctx, str, x, y, size, color, { align, outline: PAL.ink });
}

/** 畫面四邊的框：外側 2 像素墨色線，裡面用玩家顏色 */
function edge(ctx, x, y, w, h, t, color) {
  const bars = (inset, thick) => {
    ctx.fillRect(x + inset, y + inset, w - 2 * inset, thick);
    ctx.fillRect(x + inset, y + h - inset - thick, w - 2 * inset, thick);
    ctx.fillRect(x + inset, y + inset + thick, thick, h - 2 * inset - 2 * thick);
    ctx.fillRect(x + w - inset - thick, y + inset + thick, thick, h - 2 * inset - 2 * thick);
  };
  ctx.fillStyle = PAL.ink;
  bars(0, t + 4);
  ctx.fillStyle = color;
  bars(2, t);
}

/** 小地圖：賽道縮圖壓成低解析再放大，車子是方塊點；有人跑最後一圈時外框閃爍 */
export function drawMinimap(ctx, race, layer, rect, highlight = new Set(), time = 0) {
  const m = clamp(Math.round(rect.w / 100), 2, 5);
  const cols = Math.floor(Math.min(rect.w, rect.h * (WORLD.w / WORLD.h)) / m);
  const rows = Math.round((cols * WORLD.h) / WORLD.w);
  const w = cols * m;
  const h = rows * m;
  const ox = Math.round((rect.x + (rect.w - w) / 2) / m) * m;
  const oy = Math.round((rect.y + (rect.h - h) / 2) / m) * m;
  const final = race.karts.some((k) => highlight.has(k.id) && !k.finished && k.lap >= race.cfg.laps);
  const blink = final && Math.floor(time * 4) % 2 === 0;
  pxPanel(ctx, ox - 2 * m, oy - 2 * m, w + 4 * m, h + 4 * m, {
    dot: m,
    fill: PAL.ink,
    border: blink ? PAL.coral : PAL.ink,
    hi: blink ? PAL.yellow : PAL.steel,
    lo: PAL.navy,
  });
  const small = pixelate(layer, cols, rows, 5);
  if (small) {
    const smooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(small, ox, oy, w, h);
    ctx.imageSmoothingEnabled = smooth;
  }
  const scale = w / WORLD.w;
  const dotAt = (k, s, pad, color) => {
    const x = Math.round((ox + k.x * scale) / m) * m - s / 2;
    const y = Math.round((oy + k.y * scale) / m) * m - s / 2;
    ctx.fillStyle = color;
    ctx.fillRect(x - pad, y - pad, s + 2 * pad, s + 2 * pad);
  };
  const humans = race.karts.filter((k) => highlight.has(k.id));
  for (const k of race.karts) {
    if (highlight.has(k.id)) continue;
    dotAt(k, 2 * m, m, PAL.ink);
    dotAt(k, 2 * m, 0, k.color);
  }
  for (const k of humans) {
    dotAt(k, 2 * m, 2 * m, PAL.ink);
    dotAt(k, 2 * m, m, PAL.white);
    dotAt(k, 2 * m, 0, k.color);
  }
}

/** 3 人時多出來的那一格：小地圖 + 排行 */
function drawSpare(ctx, race, layer, rect, humans, time) {
  const d = clamp(Math.round(Math.min(rect.w, rect.h * 1.6) / 230), 2, 5);
  ctx.fillStyle = PAL.navy;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  ctx.fillStyle = '#18204a'; // 棋盤抖動底
  const tile = d * 3;
  for (let y = 0; y * tile < rect.h; y++) {
    for (let x = (y % 2); x * tile < rect.w; x += 2) ctx.fillRect(rect.x + x * tile, rect.y + y * tile, Math.min(tile, rect.w - x * tile), Math.min(tile, rect.h - y * tile));
  }
  const mapH = rect.h * 0.58;
  drawMinimap(ctx, race, layer, { x: rect.x + 16, y: rect.y + 14, w: rect.w - 32, h: mapH - 14 }, humans, time);
  const order = standings(race);
  const rowH = Math.min(7 * d + 8, (rect.h - mapH - 12) / Math.max(1, order.length));
  const S = Math.max(14, Math.round(rowH * 0.62));
  order.forEach((k, i) => {
    const y = rect.y + mapH + 10 + i * rowH + rowH / 2;
    if (y > rect.y + rect.h - 4) return;
    ctx.fillStyle = k.color;
    ctx.fillRect(rect.x + 14, y - rowH / 2 + 2, 6, rowH - 4);
    num(ctx, String(i + 1), rect.x + 28, y, Math.max(1, Math.round(S / 9)), i === 0 ? PAL.yellow : PAL.white);
    cjk(ctx, clip(k.name, 6), rect.x + 28 + 22, y, S, PAL.white);
    if (k.finished) drawIcon(ctx, 'flag', rect.x + rect.w - 14 - 16, y - 8, 16);
    else num(ctx, `${k.lap}/${race.cfg.laps}`, rect.x + rect.w - 14, y, Math.max(1, Math.round(S / 9)), PAL.mist, 'right');
  });
}

/** 加速時畫面四周的像素速度線：一格一格排出硬邊線段，中間留空；strength 0～1 越大越多越長 */
function speedLines(ctx, cell, time, strength = 1, dot = 3) {
  const cx = cell.x + cell.w / 2;
  const cy = cell.y + cell.h * 0.46;
  const beat = Math.floor(time * 16);
  const count = Math.round(10 + 24 * strength);
  ctx.save();
  ctx.beginPath();
  ctx.rect(cell.x, cell.y, cell.w, cell.h);
  ctx.clip();
  ctx.fillStyle = `rgba(255,255,255,${(0.3 + 0.3 * strength).toFixed(2)})`;
  const at = (r, t) => [cx + Math.cos(t) * r * cell.w * 0.62, cy + Math.sin(t) * r * cell.h * 0.72];
  for (let i = 0; i < count; i++) {
    const seed = Math.abs(Math.sin((i + 1) * 127.1 + beat * 311.7) * 43758.5453) % 1;
    const a = ((i + seed) / count) * Math.PI * 2;
    const near = 0.56 + seed * 0.24; // 從多靠近中心的地方開始
    const far = near + 0.2 + 0.5 * strength;
    const steps = Math.ceil(((far - near) * cell.w * 0.62) / dot);
    for (let s = 0; s < steps; s++) {
      const [x, y] = at(near + ((far - near) * s) / steps, a);
      const thick = s > steps / 2 ? 2 : 1; // 外側比較粗
      ctx.fillRect(Math.round(x / dot) * dot, Math.round(y / dot) * dot, dot * thick, dot * thick);
    }
  }
  ctx.restore();
}

/** 倒數燈號：三顆燈依序亮起，GO 時全部變綠 */
function lamps(ctx, cx, y, size, lit, go) {
  const u = size / 6;
  const gap = u * 2;
  const total = 3 * size + 2 * gap;
  pxPanel(ctx, cx - total / 2 - 2 * u, y - 2 * u, total + 4 * u, size + 4 * u, { dot: u, fill: PAL.ink, hi: PAL.steel, lo: PAL.navy });
  for (let i = 0; i < 3; i++) {
    const x = cx - total / 2 + i * (size + gap);
    const on = go || i < lit;
    const color = go ? PAL.mint : i === 2 ? PAL.yellow : PAL.coral;
    ctx.fillStyle = on ? color : PAL.navy2;
    ctx.fillRect(x + u, y, 4 * u, size);
    ctx.fillRect(x, y + u, size, 4 * u);
    if (on) {
      ctx.fillStyle = PAL.white;
      ctx.fillRect(x + u, y + u, u, u);
    }
  }
}

function drawCell(ctx, race, cell, k, rank, total, time) {
  const unit = Math.min(cell.w, cell.h * 1.6);
  const d = clamp(Math.round(unit / 200), 2, 6); // 點陣字一格
  const S = d * 4 + 6; // 中文字高
  const b = Math.max(2, Math.floor(d / 1.5)); // 面板一格
  const pad = Math.max(10, d * 4);
  const ico = 16 * Math.max(1, Math.round(d / 2));
  const beat = Math.floor(time * 12);
  const slow = Math.floor(time * 4) % 2;
  const left = cell.x + pad;
  const top = cell.y + pad;
  const right = cell.x + cell.w - pad;
  const bottom = cell.y + cell.h - pad;
  const cx = cell.x + cell.w / 2;
  const cy = cell.y + cell.h / 2;
  const final = !k.finished && k.lap >= race.cfg.laps;

  edge(ctx, cell.x, cell.y, cell.w, cell.h, Math.max(3, b * 2), k.color);

  if (k.boostTime > 0) speedLines(ctx, cell, time, clamp(k.boostTime / 0.8, 0.3, 1), Math.max(2, d));

  // 左上：名字、金幣；下面是道具框。放在角落，正前方的路才不會被擋住
  const name = clip(k.name);
  const nameW = labelWidth(ctx, name, S);
  const plateH = Math.round((S * 1.3 + 4 * b) / b) * b;
  pxPanel(ctx, left, top, nameW + 8 * b, plateH, { dot: b, fill: PAL.navy, border: PAL.ink, hi: k.color, lo: PAL.ink });
  cjk(ctx, name, left + 4 * b, top + plateH / 2, S, PAL.white);
  const coinX = left + nameW + 8 * b + 2 * b;
  const full = k.coins >= race.cfg.coinMax;
  const coinW = ico + 3 * b + pxTextWidth(String(k.coins), d);
  pxPanel(ctx, coinX, top, coinW + 4 * b, plateH, { dot: b, fill: PAL.navy, hi: full ? PAL.yellow : PAL.steel });
  drawIcon(ctx, 'coin', coinX + 2 * b, top + (plateH - ico) / 2, ico, Math.floor(time * 6));
  num(ctx, String(k.coins), coinX + 2 * b + ico + b, top + plateH / 2, d, full ? PAL.yellow : PAL.white);

  const boxY = top + plateH + 2 * b;
  const box = ico + 4 * b;
  const rolling = !k.item && k.rolling;
  const shown = k.item ?? (rolling ? ITEM_IDS[beat % ITEM_IDS.length] : null);
  if (shown) {
    const flash = rolling && beat % 2 === 0;
    pxPanel(ctx, left, boxY, box, box, {
      dot: b,
      fill: rolling ? PAL.navy2 : PAL.navy,
      border: rolling ? (flash ? PAL.white : PAL.violet) : PAL.yellow,
      hi: rolling ? PAL.violet : '#fff0a8',
      lo: PAL.ink,
    });
    drawIcon(ctx, ITEMS[shown].icon, left + 2 * b, boxY + 2 * b + (rolling && flash ? -b : 0), ico, beat >> 1);
    if (k.item && k.count > 1) num(ctx, `×${k.count}`, left + box - 2 * b, boxY + box - 2 * b, Math.max(2, Math.round(d / 2)), PAL.yellow, 'right', 'bottom');
  }
  // 備用道具放在右邊的小框
  const spare = k.spare ? ITEMS[k.spare].icon : k.item && k.rolling ? 'question' : '';
  if (spare) {
    const si = Math.max(16, ico - 16);
    const sb = si + 4 * b;
    pxPanel(ctx, left + box + 2 * b, boxY + box - sb, sb, sb, { dot: b, fill: PAL.navy, hi: PAL.steel });
    drawIcon(ctx, spare, left + box + 4 * b, boxY + box - sb + 2 * b, si);
  }

  // 右上：圈數；跑最後一圈時外框閃爍
  const lapStr = `${Math.min(k.lap, race.cfg.laps)}/${race.cfg.laps}`;
  const ld = Math.max(2, Math.round(d * 1.4));
  const lapW = ico + 3 * b + pxTextWidth(lapStr, ld);
  const lapH = Math.round((7 * ld + 4 * b) / b) * b;
  const flashing = final && slow === 0;
  pxPanel(ctx, right - lapW - 4 * b, top, lapW + 4 * b, lapH, {
    dot: b,
    fill: PAL.navy,
    border: flashing ? PAL.coral : PAL.ink,
    hi: final ? PAL.yellow : PAL.steel,
  });
  drawIcon(ctx, 'flag', right - lapW - 2 * b, top + (lapH - ico) / 2, ico, Math.floor(time * 3));
  num(ctx, lapStr, right - 2 * b, top + lapH / 2, ld, final ? PAL.yellow : PAL.white, 'right');
  let nextY = top + lapH + 2 * b;
  const sd0 = Math.max(2, d - 1);
  if (final) {
    const fw = labelWidth(ctx, '最後一圈！', S) + 4 * b;
    const fh = Math.round((S * 1.3 + 2 * b) / b) * b;
    pxPanel(ctx, right - fw, nextY, fw, fh, { dot: b, fill: flashing ? PAL.coral : PAL.navy2, hi: PAL.yellow });
    cjk(ctx, '最後一圈！', right - fw / 2, nextY + fh / 2, S, PAL.white, 'center');
    nextY += fh + 2 * b;
  }
  num(ctx, `${race.cc}CC`, right, nextY + 3.5 * sd0, sd0, race.cc === 300 ? PAL.orange : PAL.mist, 'right');

  // 右下：名次（大）、總台數；上面是速度表
  const D = d * 2;
  const sd = Math.max(1, d - 1); // 名次後面的 st、/4 小一點，兩行才不會黏在一起
  const rankStr = String(rank);
  const sufW = pxTextWidth(ordinal(rank), sd);
  const totStr = `/${total}`;
  const infoW = Math.max(sufW, pxTextWidth(totStr, sd));
  const rankW = pxTextWidth(rankStr, D) + 2 * d + infoW;
  const rankH = Math.round((7 * D + 5 * b) / b) * b;
  const rx = right - rankW - 4 * b;
  const ry = bottom - rankH;
  pxPanel(ctx, rx, ry, rankW + 4 * b, rankH, { dot: b, fill: PAL.navy, hi: rank === 1 ? PAL.yellow : PAL.steel });
  const rankColor = rank === 1 ? PAL.yellow : PAL.white;
  num(ctx, rankStr, rx + 2 * b, ry + 2.5 * b, D, rankColor, 'left', 'top');
  num(ctx, ordinal(rank), right - 2 * b, ry + 2.5 * b, sd, rankColor, 'right', 'top');
  num(ctx, totStr, right - 2 * b, ry + rankH - 2.5 * b - 7 * sd, sd, PAL.mist, 'right', 'top');

  const segs = 12;
  const sw = Math.max(3, d * 2);
  const sh = d * 3;
  const gap = Math.max(1, Math.floor(d / 2));
  const meterW = segs * (sw + gap) - gap;
  const my = ry - 2 * b - sh - 4 * b;
  const frac = clamp(Math.abs(k.speed) / (k.cfg.maxSpeed * 1.3), 0, 1);
  const lit = Math.round(frac * segs);
  pxPanel(ctx, right - meterW - 4 * b, my, meterW + 4 * b, sh + 4 * b, { dot: b, fill: PAL.ink, hi: PAL.steel, lo: PAL.navy });
  for (let i = 0; i < segs; i++) {
    const boost = k.boostTime > 0;
    const on = i < lit;
    const color = boost ? (beat % 2 ? PAL.yellow : PAL.orange) : i < segs * 0.5 ? PAL.cyan : i < segs * 0.8 ? PAL.mint : PAL.yellow;
    ctx.fillStyle = on ? color : PAL.navy2;
    ctx.fillRect(right - meterW - 2 * b + i * (sw + gap), my + 2 * b, sw, sh);
  }

  // 中央：倒數燈號、GO、完賽、被打中
  if (race.phase === 'countdown') {
    const n = Math.ceil(race.countdown);
    const L = d * 6;
    lamps(ctx, cx, cell.y + cell.h * 0.2, L, clamp(4 - n, 0, 3), false);
    num(ctx, String(n), cx, cell.y + cell.h * 0.2 + L + 4 * b + 12 * d, d * 3, PAL.yellow, 'center');
  } else if (race.phase === 'race' && race.time < 1) {
    const L = d * 6;
    lamps(ctx, cx, cell.y + cell.h * 0.2, L, 3, true);
    if (Math.floor(race.time * 8) % 2 === 0) num(ctx, 'GO!', cx, cell.y + cell.h * 0.2 + L + 4 * b + 12 * d, d * 3, PAL.mint, 'center');
  }
  if (k.finished) {
    const big = Math.round(S * 1.3);
    const text = `${k.place}${ordinal(k.place)}`;
    const w = ico + 2 * b + pxTextWidth(text, d * 2) + 3 * b + labelWidth(ctx, '完賽！', big);
    const h = Math.round((Math.max(ico, 14 * d, big) + 4 * b) / b) * b;
    pxPanel(ctx, cx - w / 2 - 2 * b, cy - cell.h * 0.12 - h / 2, w + 4 * b, h, { dot: b, fill: PAL.navy, border: PAL.yellow, hi: '#fff0a8' });
    drawIcon(ctx, 'trophy', cx - w / 2, cy - cell.h * 0.12 - ico / 2, ico, beat >> 2);
    num(ctx, text, cx - w / 2 + ico + 2 * b, cy - cell.h * 0.12, d * 2, PAL.yellow);
    cjk(ctx, '完賽！', cx + w / 2, cy - cell.h * 0.12, big, PAL.white, 'right');
  } else if (k.spinTime > 0) {
    cjk(ctx, '被打中了！', cx, cy - cell.h * 0.15, Math.round(S * 1.3), slow ? PAL.coral : PAL.white, 'center');
  }
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} race
 * @param {{cells:Array<{x:number,y:number,w:number,h:number}>, spare:any}} layout
 * @param {number[]} humanIds 依照格子順序
 */
export function drawSplitHud(ctx, race, layout, humanIds, view, time, toasts, layer) {
  const { w, h } = view;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const order = standings(race);
  const rankOf = new Map(order.map((k, i) => [k.id, i + 1]));
  const humans = new Set(humanIds);

  layout.cells.forEach((cell, i) => {
    const k = getKart(race, humanIds[i]);
    if (!k) return;
    drawCell(ctx, race, cell, k, k.finished ? k.place : rankOf.get(k.id), order.length, time);
  });

  if (layout.spare) drawSpare(ctx, race, layer, layout.spare, humans, time);
  else if (layout.cells.length <= 2) {
    // 1～2 人時左下角放小地圖；4 人以上格子塞滿就不放，免得擋到資訊
    const mw = Math.min(280, w * 0.18);
    const mh = mw * (WORLD.h / WORLD.w);
    drawMinimap(ctx, race, layer, { x: 24, y: h - mh - 24, w: mw, h: mh }, humans, time);
  }

  const d = clamp(Math.round(Math.min(w, h * 1.6) / 460), 2, 5);
  const S = d * 4 + 6;
  const b = Math.max(2, Math.floor(d / 1.5));
  if (race.firstFinishAt !== null && race.phase === 'race') {
    const left = Math.ceil(race.cfg.finishGrace - (race.time - race.firstFinishAt));
    const ico = 16 * Math.max(1, Math.round(d / 2));
    const tw = labelWidth(ctx, '剩下  秒', S) + pxTextWidth(String(left), d * 2) + ico + 4 * b;
    const ph = Math.round((Math.max(ico, 14 * d) + 4 * b) / b) * b;
    const y = h * 0.5 + (layout.cells.length >= 4 ? -h * 0.12 : 0);
    pxPanel(ctx, w / 2 - tw / 2 - 2 * b, y - ph / 2, tw + 4 * b, ph, { dot: b, fill: PAL.navy, hi: PAL.coral });
    drawIcon(ctx, 'hourglass', w / 2 - tw / 2, y - ico / 2, ico, Math.floor(time * 2));
    cjk(ctx, '剩下', w / 2 - tw / 2 + ico + 2 * b, y, S, PAL.white);
    const nx = w / 2 - tw / 2 + ico + 4 * b + labelWidth(ctx, '剩下', S);
    num(ctx, String(left), nx, y, d * 2, PAL.coral);
    cjk(ctx, '秒', nx + pxTextWidth(String(left), d * 2) + 2 * b, y, S, PAL.white);
  }
  toasts.forEach((t, i) => {
    ctx.globalAlpha = Math.min(1, t.life);
    const TS = Math.round(S * 1.2);
    const tw = labelWidth(ctx, t.text, TS) + 6 * b;
    const th = Math.round((TS * 1.3 + 3 * b) / b) * b;
    const y = Math.max(h * 0.12, 90) + i * (th + 2 * b);
    pxPanel(ctx, w / 2 - tw / 2, y - th / 2, tw, th, { dot: b, fill: PAL.navy, hi: t.color || PAL.steel });
    cjk(ctx, t.text, w / 2, y, TS, t.color || PAL.white, 'center');
  });
  ctx.globalAlpha = 1;
}
