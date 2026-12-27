// 主畫面繪圖：全部用 Canvas 畫，沒有外部圖檔
import { WORLD } from './tracks.js';
import { ITEMS, standings } from './engine.js';
import { drawIcon } from '../../pixel.js';
import {
  groundColor, groundDistance, groundHeight, lerp, safeOffset, smooth, trackInfo, treePositions, waterDepth, barriers,
} from './terrain.js';


function strokePath(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.stroke();
}

/** 地面底圖：依照 3D 用的同一套地形上色，再加上山坡陰影 */
function drawGround(track, w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const neon = track.theme.deco === 'neon';
  const sx = WORLD.w / w;
  const sy = WORLD.h / h;
  const heights = new Float32Array((w + 1) * (h + 1));
  const nears = new Array((w + 1) * (h + 1));
  for (let j = 0; j <= h; j++) {
    for (let i = 0; i <= w; i++) {
      const q = j * (w + 1) + i;
      nears[q] = groundDistance(track, i * sx, j * sy);
      heights[q] = groundHeight(track, i * sx, j * sy, nears[q]);
    }
  }
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const q = j * (w + 1) + i;
      const z = heights[q];
      let [r, g, b] = groundColor(track, i * sx, j * sy, z, nears[q]);
      const wet = neon ? -1 : waterDepth(track, i * sx, j * sy);
      if (wet > 0) {
        const deep = smooth(0, 14, wet);
        const night = track.theme.deco === 'lantern' ? 0.5 : 1;
        r = lerp(96, 22, deep) * night;
        g = lerp(190, 98, deep) * night;
        b = lerp(196, 146, deep) * night;
        const foam = smooth(5, 0.5, wet) * 0.8; // 岸邊的浪花
        r = lerp(r, 240 * night, foam);
        g = lerp(g, 240 * night, foam);
        b = lerp(b, 236 * night, foam);
      } else {
        const light = 1 + ((heights[q + 1] - z) / sx + (heights[q + w + 1] - z) / sy) * 1.1;
        const k = neon ? 0.42 : track.theme.deco === 'lantern' ? light * 0.72 : Math.max(0.45, Math.min(1.5, light)); // 夜晚的地面壓暗，霓虹線條才明顯
        r *= k;
        g *= k;
        b *= k;
      }
      img.data.set([r, g, b, 255], (j * w + i) * 4);
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** 兩側彎道的紅白路緣 */
function drawKerbs(ctx, track) {
  const { corner } = trackInfo(track);
  const { pts, width, theme } = track;
  ctx.lineCap = 'butt';
  ctx.lineWidth = 9;
  for (const side of [-1, 1]) {
    for (let i = 0; i < pts.length; i++) {
      if (Math.abs(corner[i]) < 0.3) continue;
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const off = side * (width / 2 + 3);
      ctx.strokeStyle = Math.floor(i / 2) % 2 ? theme.edge : theme.curb;
      ctx.beginPath();
      const oa = safeOffset(track, i, off);
      const ob = safeOffset(track, (i + 1) % pts.length, off);
      ctx.moveTo(a.x + a.nx * oa, a.y + a.ny * oa);
      ctx.lineTo(b.x + b.nx * ob, b.y + b.ny * ob);
      ctx.stroke();
    }
  }
}

/** 兩側護欄 */
function drawBarriers(ctx, track) {
  ctx.lineJoin = 'round';
  barriers(track).forEach((wall, at) => {
    const side = at ? 1 : -1;
    for (const [w, color] of [[7, 'rgba(0,0,0,0.45)'], [4, track.theme.deco === 'neon' ? (at ? '#ff3df5' : '#30f2ff') : DECKS[track.theme.deco]]]) {
      ctx.lineWidth = w;
      ctx.strokeStyle = color;
      ctx.beginPath();
      track.pts.forEach((p, i) => ctx.lineTo(p.x + p.nx * side * wall[i], p.y + p.ny * side * wall[i]));
      ctx.closePath();
      ctx.stroke();
    }
  });
}

function drawTreeTop(ctx, t) {
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.arc(t.x + 6, t.y + 7, t.r, 0, Math.PI * 2);
  ctx.fill();
  const g = ctx.createRadialGradient(t.x - t.r * 0.35, t.y - t.r * 0.35, 1, t.x, t.y, t.r);
  const [light, dark] = t.kind === 'pine' ? ['#4f8248', '#1c4428'] : t.kind === 'cherry' ? ['#ffc2d8', '#b8597c'] : ['#93b04f', '#42672a'];
  g.addColorStop(0, light);
  g.addColorStop(1, dark);
  ctx.fillStyle = g;
  ctx.beginPath();
  for (let a = 0; a < 16; a++) {
    const r = t.r * (a % 2 ? 0.82 : 1);
    ctx.lineTo(t.x + Math.cos((a / 16) * Math.PI * 2) * r, t.y + Math.sin((a / 16) * Math.PI * 2) * r);
  }
  ctx.closePath();
  ctx.fill();
}

/** 沿著某一段路畫線 */
function strokeRange(ctx, pts, { from, to }) {
  ctx.beginPath();
  for (let i = from; i <= to; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.stroke();
}

const DECKS = { water: '#d84a35', trees: '#8d6238', neon: '#30f2ff', lantern: '#c8372a', valley: '#a8927a' };
const TUBES = { glass: 'rgba(120, 220, 255, 0.55)', cave: 'rgba(92, 90, 114, 0.92)', brick: 'rgba(120, 62, 48, 0.92)', light: 'rgba(150, 70, 230, 0.6)' };

/** 橋（蓋在下面的路上）、隧道、加速帶、跳台 */
function drawStructures(ctx, track) {
  const { pts, width, theme } = track;
  const deck = theme.deco === 'neon' ? '#2c2e4c' : '#5a5b60';
  ctx.lineCap = 'butt';
  for (const b of track.bridges) {
    for (const [w, color] of [[width + 34, 'rgba(0,0,0,0.28)'], [width + 18, DECKS[theme.deco]], [width, deck]]) {
      ctx.lineWidth = w;
      ctx.strokeStyle = color;
      strokeRange(ctx, pts, b);
    }
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.setLineDash([30, 40]);
    strokeRange(ctx, pts, b);
    ctx.setLineDash([]);
  }
  for (const t of track.tunnels) {
    ctx.lineWidth = width + 16;
    ctx.strokeStyle = TUBES[t.kind];
    strokeRange(ctx, pts, t);
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.setLineDash([12, 26]);
    strokeRange(ctx, pts, t);
    ctx.setLineDash([]);
  }
  for (const { seg, lane } of track.pads) {
    const p = pts[seg];
    ctx.save();
    ctx.translate(p.x + p.nx * lane, p.y + p.ny * lane);
    ctx.rotate(p.angle);
    ctx.fillStyle = '#ff8a1f';
    ctx.scale(1.26, 1.28);
    ctx.fillRect(-27, -25, 54, 50);
    ctx.fillStyle = '#ffec6e';
    for (const x of [-18, 2]) {
      ctx.beginPath();
      ctx.moveTo(x, -20);
      ctx.lineTo(x + 18, 0);
      ctx.lineTo(x, 20);
      ctx.fill();
    }
    ctx.restore();
  }
  for (const { seg } of track.jumps) {
    const p = pts[seg];
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle);
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = i % 2 ? '#2b2b30' : '#ffcf3a';
      ctx.fillRect(-46, -width * 0.46 + (i * width * 0.92) / 12, 46, (width * 0.92) / 12);
    }
    ctx.restore();
  }
}

const LANDMARK_ART = {
  lighthouse: [8, 28, '#f9f5ea', '#d2412f', '#f0c765'], palace: [6, 92, '#d9c7a4', '#fff4e0', '#2a9d9a'],
  cabin: [4, 38, '#9a4632', '#b35a3c', '#3f7a6a'], tent: [12, 20, '#e2872f', '#fff3dc', '#e2872f'], greattree: [9, 100, '#c9682c', '#e8a83c', '#f5cf78'],
  wheel: [16, 62, '#30f2ff', '#1f2140', '#ff3df5'], tower: [10, 50, '#ff3df5', '#1f2140', '#30f2ff'], opera: [14, 90, '#ff3df5', '#ff9ae6', '#8d6bff'],
  temple: [4, 96, '#35786a', '#2d6b5c', '#f0c765'], pavilion: [6, 34, '#35786a', '#2d6b5c', '#f0c765'], pagoda: [8, 52, '#35786a', '#b03a2a', '#f0c765'],
  camp: [6, 40, '#c9762f', '#efd9a8', '#ff8a2a'], arch: [5, 58, '#a85a3a', '#c98a5a', '#7a3e28'], mine: [4, 38, '#6a4a30', '#8a6a48', '#2a2420'],
};

function drawLandmark(ctx, m, neon) {
  ctx.save();
  ctx.translate(m.x, m.y);
  ctx.rotate(m.angle);
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetX = 5;
  ctx.shadowOffsetY = 6;
  if (m.type === 'stand') {
    ctx.fillStyle = neon ? '#2a2c48' : '#d5dae3';
    ctx.fillRect(-95, -24, 190, 48);
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = neon ? '#ff3df5' : '#c8403a';
    for (let i = 0; i < 10; i += 2) ctx.fillRect(-95 + i * 19, -24, 19, 48);
  } else {
    // 一圈一圈的花瓣形屋頂：[花瓣數, 半徑, 外圈色, 內圈色, 中心色]
    const [petals, size, outer, inner, dot] = LANDMARK_ART[m.type];
    [[size, outer], [size * 0.62, inner], [size * 0.22, dot]].forEach(([r, color], k) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let i = 0; i <= petals * 8; i++) {
        const a = (i / (petals * 8)) * Math.PI * 2;
        const far = r * (0.86 + Math.abs(Math.sin((a * petals) / 2 + k)) * 0.24);
        ctx.lineTo(Math.cos(a) * far, Math.sin(a) * far);
      }
      ctx.fill();
      ctx.shadowColor = 'transparent';
    });
  }
  ctx.restore();
}

/** 預先畫好不會動的賽道俯視圖（大廳縮圖、小地圖、全場畫面） */
export function drawTrackLayer(track, scale = 1) {
  const c = document.createElement('canvas');
  c.width = Math.round(WORLD.w * scale);
  c.height = Math.round(WORLD.h * scale);
  const ctx = c.getContext('2d');
  ctx.scale(scale, scale);
  const th = track.theme;
  const { pts, width } = track;
  const neon = th.deco === 'neon';

  const gw = Math.round(Math.min(480, WORLD.w * scale * 0.4)); // 底圖用低解析度再放大，差別不明顯但快很多
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(drawGround(track, gw, Math.round((gw * WORLD.h) / WORLD.w)), 0, 0, WORLD.w, WORLD.h);

  // 路面：先畫邊線，再畫柏油，最後是彎道路緣
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (neon) {
    ctx.shadowColor = th.edge;
    ctx.shadowBlur = 18 * scale;
  }
  ctx.strokeStyle = th.edge;
  ctx.lineWidth = width;
  strokePath(ctx, pts);
  ctx.shadowBlur = 0;
  ctx.strokeStyle = neon ? '#23243a' : '#4c4d52';
  ctx.lineWidth = width - 14;
  strokePath(ctx, pts);
  ctx.strokeStyle = 'rgba(0,0,0,0.12)';
  ctx.lineWidth = width * 0.5;
  strokePath(ctx, pts);
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 6;
  ctx.setLineDash([60, 80]);
  strokePath(ctx, pts);
  ctx.setLineDash([]);
  drawKerbs(ctx, track);
  drawBarriers(ctx, track);
  drawStructures(ctx, track);

  for (const m of trackInfo(track).landmarks) drawLandmark(ctx, m, neon);
  for (const t of treePositions(track)) drawTreeTop(ctx, t);

  // 起終點棋盤格
  const s = pts[0];
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.rotate(s.angle);
  const cells = 8;
  const cell = width / cells;
  for (let r = 0; r < 2; r++) {
    for (let c2 = 0; c2 < cells; c2++) {
      ctx.fillStyle = (r + c2) % 2 ? '#111' : '#fff';
      ctx.fillRect(-cell + r * cell, -width / 2 + c2 * cell, cell, cell);
    }
  }
  ctx.restore();
  return c;
}

// 賽道比畫面大很多，車子和道具畫大一點才看得清楚
const ZOOM = 4;

function drawKart(ctx, k, time) {
  ctx.save();
  ctx.translate(k.x, k.y);
  ctx.scale(ZOOM, ZOOM);
  const spin = k.spinTime > 0 ? k.spinAngle : 0;
  ctx.rotate(k.angle + spin);
  if (!k.connected && !k.bot) ctx.globalAlpha = 0.45;

  // 噴射火焰
  if (k.boostTime > 0) {
    const flick = 0.7 + Math.sin(time * 60) * 0.3;
    ctx.fillStyle = '#ffb11a';
    ctx.beginPath();
    ctx.moveTo(-14, -5);
    ctx.lineTo(-14 - 20 * flick, 0);
    ctx.lineTo(-14, 5);
    ctx.fill();
    ctx.fillStyle = '#fff3a0';
    ctx.beginPath();
    ctx.moveTo(-14, -3);
    ctx.lineTo(-14 - 10 * flick, 0);
    ctx.lineTo(-14, 3);
    ctx.fill();
  }
  // 甩尾火花：藍色 → 橘色
  if (k.drifting) {
    const lvl = k.driftTime >= k.cfg.driftLevel2 ? '#ff8a1a' : k.driftTime >= k.cfg.driftLevel1 ? '#3dc8ff' : 'rgba(255,255,255,0.6)';
    ctx.fillStyle = lvl;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const r = 2 + Math.random() * 3;
        ctx.beginPath();
        ctx.arc(-14 - Math.random() * 8, side * (9 + Math.random() * 3), r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  // 影子
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(-12, -8, 28, 20);
  // 輪胎
  ctx.fillStyle = '#151515';
  ctx.fillRect(-12, -11, 8, 4);
  ctx.fillRect(-12, 7, 8, 4);
  ctx.fillRect(6, -11, 7, 4);
  ctx.fillRect(6, 7, 7, 4);
  // 車身
  ctx.fillStyle = k.color;
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-13, -8);
  ctx.lineTo(10, -8);
  ctx.quadraticCurveTo(17, 0, 10, 8);
  ctx.lineTo(-13, 8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // 駕駛安全帽
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(-2, 0, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#222';
  ctx.fillRect(0, -3, 3, 6);
  ctx.restore();

  if (k.stormTime > 0) {
    ctx.font = '44px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🌧️', k.x, k.y);
  }
  if (k.shieldTime > 0 || k.cloakTime > 0 || k.pilotTime > 0) {
    ctx.save();
    const hue = k.shieldTime > 0 ? 195 : 200 + Math.sin(time * 2.4) * 60;
    ctx.strokeStyle = `hsla(${hue}, 100%, 72%, 0.9)`;
    ctx.fillStyle = `hsla(${hue}, 100%, 72%, 0.2)`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(k.x, k.y, (22 + Math.sin(time * 8) * 1.5) * ZOOM, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

function drawLabel(ctx, k, place) {
  const text = `${place} ${k.name}`;
  ctx.save();
  ctx.translate(k.x, k.y - 72);
  ctx.scale(ZOOM, ZOOM);
  ctx.font = 'bold 15px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
  const w = ctx.measureText(text).width + 12;
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.beginPath();
  ctx.roundRect(-w / 2, 0, w, 20, 6);
  ctx.fill();
  ctx.fillStyle = k.color;
  ctx.fillRect(-w / 2, 17, w, 3);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 0, 9);
  ctx.restore();
}

function drawBox(ctx, b, time) {
  if (!b.active) return;
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.scale(1.6, 1.6);
  ctx.rotate(time * 1.6);
  const hue = (time * 120) % 360;
  ctx.fillStyle = `hsla(${hue}, 90%, 60%, 0.85)`;
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const r = 12;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.rotate(-time * 1.6);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 14px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('★', 0, 1);
  ctx.restore();
}

const ORB_LOOK = { orb: ['#d9b3ff', '#b46bff', 11], marble: ['#5b8bff', '#9a5bff', 11], disc: ['#ffb02e', '#ff5a3c', 13], comet: ['#ffd166', '#ff3d3d', 18] };

/**
 * 每一幀的繪製
 * @param {CanvasRenderingContext2D} ctx
 */
export function drawFrame(ctx, race, trackLayer, view, time, toasts = []) {
  const { w, h } = view;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#0d0f1a';
  ctx.fillRect(0, 0, w, h);

  // 右側留給排行榜
  const panelW = Math.min(300, Math.max(220, w * 0.18));
  const avail = w - panelW;
  const scale = Math.min(avail / WORLD.w, h / WORLD.h);
  const ox = (avail - WORLD.w * scale) / 2;
  const oy = (h - WORLD.h * scale) / 2;
  ctx.setTransform(scale, 0, 0, scale, ox, oy);
  ctx.drawImage(trackLayer, 0, 0, WORLD.w, WORLD.h);

  for (const c of race.coins) {
    if (!c.active) continue;
    ctx.fillStyle = '#35f0c0';
    ctx.strokeStyle = '#123a52';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(c.x, c.y, 4 + 7 * Math.abs(Math.cos(time * 3 + c.x)), 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  for (const b of race.boxes) drawBox(ctx, b, time);
  for (const tr of race.traps) {
    if (tr.kind === 'frost') {
      ctx.fillStyle = 'rgba(170,235,255,0.85)';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(tr.x, tr.y, 28, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      continue;
    }
    ctx.fillStyle = '#ff6fcf';
    ctx.strokeStyle = '#b8338f';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(tr.x, tr.y, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath();
    ctx.arc(tr.x - 4, tr.y - 4, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const o of race.orbs) {
    ctx.save();
    const [fill, glow, size] = ORB_LOOK[o.kind ?? 'orb'];
    ctx.shadowColor = glow;
    ctx.shadowBlur = 16;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(o.x, o.y, size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.lineWidth = 7;
  for (const k of race.karts) {
    const rival = k.pull && race.karts.find((o) => o.id === k.pull.id);
    if (rival) {
      ctx.strokeStyle = 'rgba(255,90,90,0.8)';
      ctx.beginPath();
      ctx.moveTo(k.x, k.y);
      ctx.lineTo(rival.x, rival.y);
      ctx.stroke();
    }
    if (k.waveTime > 0) {
      ctx.strokeStyle = 'rgba(255,240,154,0.85)';
      ctx.beginPath();
      ctx.arc(k.x, k.y, 30 + (1 - k.waveTime / race.cfg.waveTime) * race.cfg.drumRange, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  const order = standings(race);
  const placeOf = new Map(order.map((k, i) => [k.id, i + 1]));
  for (const k of race.karts) drawKart(ctx, k, time);
  for (const k of race.karts) drawLabel(ctx, k, placeOf.get(k.id));

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  drawStandings(ctx, order, race, w - panelW, panelW, h);

  // 倒數
  if (race.phase === 'countdown') {
    const n = Math.ceil(race.countdown);
    bigText(ctx, String(n), avail / 2, h / 2, Math.min(avail, h) * 0.3, '#ffd23f');
  } else if (race.phase === 'race' && race.time < 1) {
    ctx.globalAlpha = 1 - race.time;
    bigText(ctx, 'GO!', avail / 2, h / 2, Math.min(avail, h) * 0.25, '#2ecc71');
    ctx.globalAlpha = 1;
  }
  if (race.firstFinishAt !== null && race.phase === 'race') {
    const left = Math.ceil(race.cfg.finishGrace - (race.time - race.firstFinishAt));
    bigText(ctx, `剩下 ${left} 秒`, avail / 2, 40, 34, '#ffffff');
  }
  // 事件提示
  toasts.forEach((t, i) => {
    ctx.globalAlpha = Math.min(1, t.life);
    bigText(ctx, t.text, avail / 2, 90 + i * 40, 26, t.color || '#fff');
  });
  ctx.globalAlpha = 1;
}

function bigText(ctx, text, x, y, size, color) {
  ctx.font = `900 ${Math.round(size)}px "Noto Sans TC", "Microsoft JhengHei", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(4, size / 10);
  ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function drawStandings(ctx, order, race, x, w, h) {
  ctx.fillStyle = 'rgba(12,14,28,0.92)';
  ctx.fillRect(x, 0, w, h);
  ctx.fillStyle = '#fff';
  ctx.font = '900 24px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(race.track.name, x + 16, 16);
  ctx.font = '500 15px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
  ctx.fillStyle = '#9aa3c7';
  ctx.fillText(`${race.cc}cc・共 ${race.cfg.laps} 圈・${order.length} 台車`, x + 16, 48);

  const rowH = Math.max(22, Math.min(40, (h - 90) / Math.max(1, order.length)));
  const font = Math.round(Math.min(18, rowH * 0.5));
  order.forEach((k, i) => {
    const y = 80 + i * rowH;
    if (y > h - rowH) return;
    ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.07)';
    ctx.fillRect(x + 8, y, w - 16, rowH - 3);
    ctx.fillStyle = k.color;
    ctx.fillRect(x + 8, y, 6, rowH - 3);
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${font}px "Noto Sans TC", "Microsoft JhengHei", sans-serif`;
    ctx.fillStyle = i === 0 ? '#ffd23f' : '#fff';
    ctx.textAlign = 'left';
    ctx.fillText(String(i + 1), x + 20, y + rowH / 2);
    ctx.font = `600 ${font}px "Noto Sans TC", "Microsoft JhengHei", sans-serif`;
    ctx.fillStyle = !k.connected && !k.bot ? '#777' : '#fff';
    ctx.fillText(k.name, x + 50, y + rowH / 2);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#9aa3c7';
    const status = k.finished ? '完賽' : `${k.lap}/${race.cfg.laps}`;
    ctx.fillText(status, x + w - 16, y + rowH / 2);
    const item = k.item ? ITEMS[k.item].icon : k.rolling ? 'question' : '';
    if (item) drawIcon(ctx, item, x + w - 16 - ctx.measureText(status).width - 24, y + rowH / 2 - 8, 16);
  });
}
