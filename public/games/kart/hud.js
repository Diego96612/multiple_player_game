// 分割畫面上的 2D 資訊層：名次、圈數、道具、倒數、小地圖
import { WORLD } from './tracks.js';
import { standings, getKart } from './engine.js';
import { ITEMS, ITEM_IDS } from './items.js';

const FONT = '"Noto Sans TC", "Microsoft JhengHei", sans-serif';

function text(ctx, str, x, y, size, color, align = 'left', weight = 900) {
  ctx.font = `${weight} ${Math.round(size)}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(3, size / 9);
  ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  ctx.strokeText(str, x, y);
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

/** 小地圖：賽道縮圖加上每台車的位置 */
export function drawMinimap(ctx, race, layer, rect, highlight = new Set()) {
  const scale = Math.min(rect.w / WORLD.w, rect.h / WORLD.h);
  const w = WORLD.w * scale;
  const h = WORLD.h * scale;
  const ox = rect.x + (rect.w - w) / 2;
  const oy = rect.y + (rect.h - h) / 2;
  ctx.save();
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(ox - 4, oy - 4, w + 8, h + 8);
  if (layer) ctx.drawImage(layer, ox, oy, w, h);
  ctx.globalAlpha = 1;
  for (const k of race.karts) {
    const big = highlight.has(k.id);
    ctx.fillStyle = k.color;
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(ox + k.x * scale, oy + k.y * scale, big ? 7 : 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/** 3 人時多出來的那一格：小地圖 + 排行 */
function drawSpare(ctx, race, layer, rect, humans) {
  ctx.fillStyle = '#0d0f1a';
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  const mapH = rect.h * 0.62;
  drawMinimap(ctx, race, layer, { x: rect.x + 12, y: rect.y + 12, w: rect.w - 24, h: mapH - 12 }, humans);
  const order = standings(race);
  const rowH = Math.min(28, (rect.h - mapH - 10) / Math.max(1, order.length));
  order.forEach((k, i) => {
    const y = rect.y + mapH + 10 + i * rowH + rowH / 2;
    if (y > rect.y + rect.h - 4) return;
    ctx.fillStyle = k.color;
    ctx.fillRect(rect.x + 16, y - rowH / 2 + 3, 6, rowH - 6);
    text(ctx, `${i + 1}  ${k.name}`, rect.x + 30, y, Math.min(18, rowH * 0.7), '#fff', 'left', 700);
    text(ctx, k.finished ? '🏁' : `${k.lap}/${race.cfg.laps}`, rect.x + rect.w - 16, y, Math.min(16, rowH * 0.6), '#9aa3c7', 'right', 600);
  });
}

/** 加速時畫面四周的速度線；中間留空，不擋視線 */
function speedLines(ctx, cell, time) {
  const cx = cell.x + cell.w / 2;
  const cy = cell.y + cell.h * 0.46;
  const beat = Math.floor(time * 24);
  ctx.save();
  ctx.beginPath();
  ctx.rect(cell.x, cell.y, cell.w, cell.h);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.42)';
  for (let i = 0; i < 34; i++) {
    const seed = Math.abs(Math.sin((i + 1) * 127.1 + beat * 311.7) * 43758.5453) % 1;
    const a = ((i + seed) / 34) * Math.PI * 2;
    const near = 0.56 + seed * 0.24; // 從多靠近中心的地方開始
    const w = 0.01 + seed * 0.016;
    const at = (r, t) => [cx + Math.cos(t) * r * cell.w * 0.62, cy + Math.sin(t) * r * cell.h * 0.72];
    ctx.beginPath();
    ctx.moveTo(...at(near, a));
    ctx.lineTo(...at(1.5, a - w));
    ctx.lineTo(...at(1.5, a + w));
    ctx.fill();
  }
  ctx.restore();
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
    const s = Math.min(cell.w, cell.h * 1.6) / 600; // 依格子大小縮放字體
    const pad = 14 * s + 6;
    // 外框用玩家顏色
    ctx.strokeStyle = k.color;
    ctx.lineWidth = 4;
    ctx.strokeRect(cell.x + 2, cell.y + 2, cell.w - 4, cell.h - 4);

    if (k.boostTime > 0) speedLines(ctx, cell, time);

    // 左上：名字
    ctx.font = `900 ${Math.round(26 * s + 6)}px ${FONT}`;
    const nameW = ctx.measureText(k.name).width + 24;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.beginPath();
    ctx.roundRect(cell.x + pad, cell.y + pad, nameW, 40 * s + 10, 10);
    ctx.fill();
    ctx.fillStyle = k.color;
    ctx.fillRect(cell.x + pad, cell.y + pad, 8, 40 * s + 10);
    text(ctx, k.name, cell.x + pad + 14, cell.y + pad + (40 * s + 10) / 2, 26 * s + 6, '#fff');

    // 右上：圈數
    text(ctx, `圈 ${k.lap}/${race.cfg.laps}`, cell.x + cell.w - pad, cell.y + pad + 22 * s + 6, 30 * s + 8, '#fff', 'right');
    text(ctx, `${race.cc}cc`, cell.x + cell.w - pad, cell.y + pad + 60 * s + 12, 18 * s + 6, race.cc === 300 ? '#ff9f6b' : '#c8cde6', 'right', 700);

    // 名字右邊：道具框。放在角落，正前方的路才不會被擋住
    const box = 54 * s + 20;
    const bx = cell.x + pad + nameW + 12;
    const by = cell.y + pad;
    const frame = (x, size, stroke) => {
      ctx.fillStyle = 'rgba(20,16,40,0.5)';
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(x, by, size, size, 10);
      ctx.fill();
      ctx.stroke();
    };
    const glyph = (icon, x, size) => {
      ctx.font = `${Math.round(size * 0.6)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff';
      ctx.fillText(icon, x + size / 2, by + size / 2 + 2);
    };
    // 手上沒有道具時不畫空框
    const icon = k.item ? ITEMS[k.item].icon : k.rolling ? ITEMS[ITEM_IDS[Math.floor(time * 12) % ITEM_IDS.length]].icon : '';
    if (icon) {
      frame(bx, box, k.item ? '#d9b3ff' : 'rgba(255,255,255,0.5)');
      glyph(icon, bx, box);
    }
    if (k.item && k.count > 1) text(ctx, `×${k.count}`, bx + box - 4, by + box - 10 * s - 4, 20 * s + 8, '#ffd23f', 'right');
    // 備用道具放在右邊的小框
    const small = box * 0.62;
    const next = k.spare ? ITEMS[k.spare].icon : k.item && k.rolling ? '🎲' : '';
    if (next) {
      frame(bx + box + 8, small, 'rgba(255,255,255,0.35)');
      glyph(next, bx + box + 8, small);
    }
    // 名字下方：能量晶片
    text(ctx, `🔋 ${k.coins}`, cell.x + pad + 2, cell.y + pad + 66 * s + 22, 20 * s + 7, k.coins >= race.cfg.coinMax ? '#ffd23f' : '#fff', 'left', 700);

    // 右下：名次
    const rank = k.finished ? k.place : rankOf.get(k.id);
    const rankY = cell.y + cell.h - pad - 26 * s - 12;
    text(ctx, `/ ${order.length}`, cell.x + cell.w - pad, rankY, 24 * s + 8, '#c8cde6', 'right', 700);
    ctx.font = `700 ${Math.round(24 * s + 8)}px ${FONT}`;
    const totalW = ctx.measureText(`/ ${order.length}`).width + 8;
    text(ctx, `第${rank}名`, cell.x + cell.w - pad - totalW, rankY - 8 * s, 60 * s + 12, rank === 1 ? '#ffd23f' : '#fff', 'right');

    const cx = cell.x + cell.w / 2;
    const cy = cell.y + cell.h / 2;
    if (race.phase === 'countdown') {
      text(ctx, String(Math.ceil(race.countdown)), cx, cy, Math.min(cell.w, cell.h) * 0.35, '#ffd23f', 'center');
    } else if (race.phase === 'race' && race.time < 1) {
      ctx.globalAlpha = 1 - race.time;
      text(ctx, 'GO!', cx, cy, Math.min(cell.w, cell.h) * 0.3, '#2ecc71', 'center');
      ctx.globalAlpha = 1;
    }
    if (k.finished) {
      text(ctx, `🏁 第 ${k.place} 名完賽！`, cx, cy, Math.min(cell.w / 9, cell.h / 5), '#ffd23f', 'center');
    } else if (k.spinTime > 0) {
      text(ctx, '被打中了！', cx, cy - cell.h * 0.15, Math.min(cell.w / 12, cell.h / 7), '#ff7a7a', 'center');
    }
  });

  if (layout.spare) drawSpare(ctx, race, layer, layout.spare, humans);
  else if (layout.cells.length <= 2) {
    // 1～2 人時左下角放小地圖；4 人以上格子塞滿就不放，免得擋到資訊
    const mw = Math.min(260, w * 0.18);
    const mh = mw * (WORLD.h / WORLD.w);
    drawMinimap(ctx, race, layer, { x: 16, y: h - mh - 16, w: mw, h: mh }, humans);
  }

  if (race.firstFinishAt !== null && race.phase === 'race') {
    const left = Math.ceil(race.cfg.finishGrace - (race.time - race.firstFinishAt));
    text(ctx, `剩下 ${left} 秒`, w / 2, h * 0.5 + (layout.cells.length >= 4 ? -h * 0.12 : 0), 34, '#fff', 'center');
  }
  toasts.forEach((t, i) => {
    ctx.globalAlpha = Math.min(1, t.life);
    text(ctx, t.text, w / 2, 120 + i * 40, 26, t.color || '#fff', 'center');
  });
  ctx.globalAlpha = 1;
}
