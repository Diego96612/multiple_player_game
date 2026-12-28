// 真實感建築產生器：輸入樓層、開間、屋頂、材料與種子，產生有牆厚、窗框、屋簷與配件的房屋零件
import { Kit, TAU, gable, lathe, pane, polyRing, rectRing, roofShell, slab, tubeAlong } from './kit.js';
import { lerp, rand } from './terrain.js';

const SIDES = 4;
const WARM = [0xffd27a, 0xffc060, 0xffe3a0, 0xffb752];

/**
 * 外牆：每一層四面各一片有厚度、挖了窗洞的牆，裡面是實心的核
 * @param {object} s 規格：W、D 寬深；floors 樓層；fh 層高；wall、wallColor 牆材與顏色；kinds[f] 可指定某層的牆材
 */
function walls(kit, s, g) {
  const { THREE } = kit;
  const t = s.t ?? 3;
  const floorTop = s.floors * s.fh;
  for (let f = 0; f < s.floors; f++) {
    const tf = s.thick?.[f] ?? t;
    const kind = s.kinds?.[f] ?? s.wall;
    const color = s.colors?.[f] ?? s.wallColor;
    kit.box(kind, [s.W - tf * 2, s.fh, s.D - tf * 2], [0, f * s.fh, 0], color, { tint: s.tint ?? '*' });
    for (let side = 0; side < SIDES; side++) {
      const face = g.faces[side](f);
      const across = side % 2 ? s.D - tf * 2 : s.W;
      const out = side % 2 ? s.W / 2 : s.D / 2;
      const top = f === s.floors - 1;
      const geo = slab(THREE, across, s.fh, tf, { holes: face.holes, door: face.door, peak: top && face.peak ? face.peak : 0, segs: s.fine ? 5 : 2 });
      kit.add(kind, geo, { rot: [0, (side * Math.PI) / 2, 0], at: rot(0, f * s.fh, out, side), color, tint: s.tint ?? '*' });
    }
  }
  return floorTop;
}

/** 把 (x, z) 依面的方向轉到世界座標 */
function rot(x, y, z, side) {
  const a = (side * Math.PI) / 2;
  return [x * Math.cos(a) + z * Math.sin(a), y, -x * Math.sin(a) + z * Math.cos(a)];
}

/**
 * 一扇窗：凹進牆裡的玻璃（或夜裡的暖光）、窗框、窗台、百葉
 * @param {number} side 面（0 正面 +z、1 右 +x、2 後、3 左）
 */
function windowAt(kit, s, side, x, y, w, h, { arch = false, t = 3, lit = false, shutter = null, sill = true, grid = [2, 2] } = {}) {
  const { THREE } = kit;
  const out = side % 2 ? s.W / 2 : s.D / 2;
  const put = (kind, geo, dz, o = {}) => kit.add(kind, geo, { rot: [0, (side * Math.PI) / 2, 0], at: rot(0, 0, out - t + dz, side), ...o });
  put(s.frameKind ?? 'painted', pane(THREE, x, y, w, h, arch, s.fine ? 5 : 2), 0.5, { color: s.trim });
  const [nx, ny] = grid;
  const gap = 0.8;
  const inner = 0.9;
  const cw = (w - inner * 2 - gap * (nx - 1)) / nx;
  const ch = (h - inner * 2 - (arch ? w * 0.4 : 0) - gap * (ny - 1)) / ny;
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      const cx = x - w / 2 + inner + cw / 2 + i * (cw + gap);
      const cy = y + inner + j * (ch + gap);
      const glass = lit ? 'glow' : 'glass';
      const color = lit ? s.warm[(i + j) % s.warm.length] : s.glass;
      put(glass, pane(THREE, cx, cy, cw, ch, false), 0.8, { color });
    }
  }
  if (arch) put('glass', pane(THREE, x, y + h - w * 0.7, w - inner * 2, w * 0.62 + inner, true, s.fine ? 5 : 2), 0.8, { color: lit ? s.warm[0] : s.glass });
  if (sill && s.fine) kit.box(s.sillKind ?? 'stone', [w + 3, 1.2, 3], rot(x, y - 1.2, out + 0.6, side), s.sillColor ?? 0xe8e2d4, { rot: [0, (side * Math.PI) / 2, 0] });
  // 木窗框凸邊（只有設 frameBorder 的地圖會開，目前只有天燈山城用）：窗洞外圈加一圈凸出牆面的木條窗楣，
  // 近看才看得出「木窗框」而不是一片平貼牆上的玻璃
  if (s.frameBorder && s.fine) {
    const half = w / 2 + 1.1;
    const topY = y + h + (arch ? w * 0.5 : 0);
    put(s.frameKind ?? 'wood', new THREE.BoxGeometry(1.4, topY - y + 2.4, 1.1), 0.9, { at: rot(x - half, (y + topY) / 2, out - t + 0.9, side), color: s.trim });
    put(s.frameKind ?? 'wood', new THREE.BoxGeometry(1.4, topY - y + 2.4, 1.1), 0.9, { at: rot(x + half, (y + topY) / 2, out - t + 0.9, side), color: s.trim });
    put(s.frameKind ?? 'wood', new THREE.BoxGeometry(w + 2.8, 1.4, 1.1), 0.9, { at: rot(x, y - 1, out - t + 0.9, side), color: s.trim });
    put(s.frameKind ?? 'wood', new THREE.BoxGeometry(w + 2.8, 1.4, 1.1), 0.9, { at: rot(x, topY + 1, out - t + 0.9, side), color: s.trim });
  }
  if (shutter && s.fine) {
    for (const k of [-1, 1]) {
      kit.box('wood', [w / 2 - 0.2, h, 0.8], rot(x + k * (w / 2 + w / 4 + 0.4), y, out + 0.3, side), shutter, { rot: [0, (side * Math.PI) / 2, 0] });
    }
  }
}

/** 欄杆：從 a 到 b 的扶手、立柱與底座，沿著牆面 */
export function railing(kit, kind, x0, x1, y, z, h = 7, color = 0x2c2f33, post = 3.4) {
  const n = Math.max(1, Math.round(Math.abs(x1 - x0) / post));
  kit.box(kind, [Math.abs(x1 - x0), 0.9, 0.9], [(x0 + x1) / 2, y + h, z], color);
  kit.box(kind, [Math.abs(x1 - x0), 0.6, 0.6], [(x0 + x1) / 2, y + 0.8, z], color);
  for (let i = 0; i <= n; i++) kit.box(kind, [0.6, h, 0.6], [lerp(x0, x1, i / n), y, z], color);
}

/** 屋頂上的雜物：煙囪、冷氣、水塔、水管 */
function extras(kit, s, top) {
  if (s.chimney) {
    const [cx, cz] = s.chimney;
    const h = top + 6;
    kit.box(s.chimneyKind ?? 'stone', [5.4, h, 5.4], [cx, s.fh * (s.floors - 1) + (s.chimneyBase ?? 0), cz], s.chimneyColor ?? 0xa8553c);
    kit.box('stone', [7.4, 1.4, 7.4], [cx, s.fh * (s.floors - 1) + (s.chimneyBase ?? 0) + h, cz], 0xb9b3a6);
    kit.box('painted', [2, 1.6, 2], [cx, s.fh * (s.floors - 1) + (s.chimneyBase ?? 0) + h + 1.4, cz], 0x303338);
  }
  for (const a of s.fine ? s.ac ?? [] : []) {
    const [x, y, side] = a;
    const out = side % 2 ? s.W / 2 : s.D / 2;
    const at = rot(x, y, out + 1.6, side);
    kit.box('painted', [8, 5, 3.2], at, 0xe6e8ea, { rot: [0, (side * Math.PI) / 2, 0] });
    const fan = rot(x - 1.4, y + 2.5, out + 3.3, side);
    kit.add('painted', new kit.THREE.CircleGeometry(1.8, 8), { at: fan, rot: [0, (side * Math.PI) / 2, 0], color: 0x35383d });
  }
  if (s.pipe && s.fine) {
    const [px, side] = s.pipe;
    const out = side % 2 ? s.W / 2 : s.D / 2;
    kit.cyl('painted', 0.45, 0.45, top - 3, 5, rot(px, 0, out + 0.7, side), s.pipeColor ?? 0xc9c4b8);
  }
}

/** 依規格排出每一面的窗洞，回傳每面每層的洞口表 */
function layout(kit, s) {
  const rnd = (i) => rand(i + s.seed * 17, 5);
  const win = s.window ?? { w: 9, h: 14, sill: 9 };
  const faces = [];
  const decorate = [];
  for (let side = 0; side < SIDES; side++) {
    const wide = side % 2 ? s.D - 6 : s.W;
    const pitch = s.pitch ?? 18;
    const count = Math.max(1, Math.round(wide / pitch));
    const front = side === 0;
    const doorBay = s.doorBay ?? Math.floor(count / 2);
    const gableEnd = s.roof === 'gable' && (s.ridge === 'x' ? side % 2 === 1 : side % 2 === 0);
    faces.push((f) => {
      const holes = [];
      let door;
      for (let i = 0; i < count; i++) {
        const x = (i + 0.5) * (wide / count) - wide / 2;
        const spec = (s.skip?.(side, f, i, count)) ?? false;
        if (spec) continue;
        if (front && f === 0 && i === doorBay && !s.noDoor) {
          door = { x, w: s.door?.w ?? 10, h: s.door?.h ?? 21, arch: s.arch };
          continue;
        }
        if (!front && f === 0 && rnd(side * 31 + i) < 0.55) continue;
        if (!front && rnd(side * 13 + f * 5 + i) < 0.25) continue;
        const balcony = front && s.balcony?.includes(f) && i === doorBay;
        const w = balcony ? win.w : win.w;
        const h = balcony ? 21 : win.h;
        const y = balcony ? 1.5 : win.sill;
        const hole = { x, y, w, h, arch: s.arch && (s.archUpper || f === 0 || balcony) };
        holes.push(hole);
        decorate.push({ side, f, hole, balcony, i });
      }
      return { holes, door, peak: gableEnd ? s.rise : 0 };
    });
  }
  return { faces, decorate };
}

/**
 * 一棟房子
 * @param {Kit} kit 要加進去的零件庫
 * @param {object} s 規格
 *   W, D, floors, fh, wall（plaster/brick/stone）、wallColor、trim、roof（gable/hip/flat/shed）、ridge（x/z）、rise、over、
 *   roofKind、roofColor、arch、shutters、balcony（樓層陣列）、chimney、ac、pipe、seed、night、fine
 */
export function house(kit, s) {
  s = { fh: 30, t: 3, over: 5, rise: 16, roofKind: 'tile', roofColor: 0xb4552f, trim: 0xf1ede2, glass: 0x5c7a92, sillColor: 0xe8e2d4, warm: WARM, ridge: 'x', pitch: 18, ...s };
  const g = layout(kit, s);
  const top = walls(kit, s, g);
  const lit = (d) => s.night && rand(d.side * 7 + d.f * 3 + d.i + s.seed * 11, 9) < (s.lit ?? 0.6);
  for (const d of g.decorate) {
    const { hole } = d;
    windowAt(kit, s, d.side, hole.x, hole.y + (d.f * s.fh), hole.w, hole.h, {
      arch: hole.arch, t: s.thick?.[d.f] ?? s.t, lit: lit(d), shutter: s.shutters && d.side === 0 && !d.balcony ? s.shutters : null, sill: !d.balcony, grid: s.grid ?? (s.fine ? [2, 2] : [1, 1]),
    });
    if (d.balcony) balcony(kit, s, d.f, hole.x, s.balconyKind ?? 'painted');
  }
  // 大門
  const door = g.faces[0](0).door;
  if (door) entrance(kit, s, door);
  // 腰線與勒腳
  kit.box('stone', [s.W + 1.2, 16, s.D + 1.2], [0, -12, 0], s.base ?? 0xb7b0a2);
  kit.box('stone', [s.W + 1.2, 4, s.D + 1.2], [0, 0, 0], s.base ?? 0xb7b0a2);
  for (let f = 1; f < s.floors; f++) kit.box(s.bandKind ?? 'stone', [s.W + 1.4, 1.4, s.D + 1.4], [0, f * s.fh - 0.7, 0], s.band ?? s.trim);
  if (s.corners && s.fine) for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) kit.box('stone', [3.4, top, 3.4], [sx * (s.W / 2 - 0.9), 0, sz * (s.D / 2 - 0.9)], s.corners);
  roof(kit, s, top);
  extras(kit, s, top);
  return kit;
}

/** 大門：門板、門楣、台階 */
function entrance(kit, s, door) {
  const t = s.thick?.[0] ?? s.t;
  const z = s.D / 2;
  kit.box('wood', [door.w - 1.4, door.h - (door.arch ? door.w / 2 : 0) - 0.4, 0.9], [door.x, 0, z - t + 1.2], s.doorColor ?? 0x6a4128);
  if (door.arch) kit.add('wood', new kit.THREE.CircleGeometry(door.w / 2 - 0.7, 8, 0, Math.PI), { at: [door.x, door.h - door.w / 2 - 0.4, z - t + 1.7], color: s.doorColor ?? 0x6a4128 });
  kit.box('stone', [door.w + 4, 1.8, 3.4], [door.x, door.h - (door.arch ? door.w / 2 - 0.5 : 0), z + 0.2], s.sillColor);
  kit.box('stone', [door.w + 5, 1.6, 5], [door.x, 0, z + 2.5], 0xaaa396);
  if (s.fine) kit.box('stone', [door.w + 3, 3, 3.4], [door.x, 0, z + 5.6], 0xb4ad9f);
  kit.box('painted', [1, 1, 0.8], [door.x + door.w / 2 - 2, 10, z - t + 1.9], 0xc9a24a);
}

/** 陽台：樓板、欄杆、扶手 */
function balcony(kit, s, f, x, kind) {
  const z = s.D / 2 + 3.4;
  kit.box('stone', [s.pitch + 4, 1.6, 7], [x, f * s.fh - 0.2, s.D / 2 + 2.4], s.sillColor);
  railing(kit, kind, x - s.pitch / 2 - 1.5, x + s.pitch / 2 + 1.5, f * s.fh + 1.4, z + 1.2, 8, 0x2a2d31, s.fine ? 3.4 : 6);
  for (const k of [-1, 1]) kit.box(kind, [0.6, 8, 5.6], [x + k * (s.pitch / 2 + 1.5), f * s.fh + 1.4, z - 1.6], 0x2a2d31);
  if (s.corbels !== false && s.fine) for (const k of [-1, 1]) kit.box('stone', [1.6, 3, 4.6], [x + k * (s.pitch / 2 - 1), f * s.fh - 3, s.D / 2 + 2.2], s.sillColor);
}

/** 屋頂：兩面坡、四坡、平頂（女兒牆）或單坡 */
function roof(kit, s, top) {
  const { THREE } = kit;
  const tint = s.roofTint ?? '';
  const trimmed = (kind, geo, o) => kit.add(kind, geo, o);
  if (s.roof === 'gable') {
    const turn = s.ridge === 'z';
    const len = turn ? s.D : s.W;
    const span = turn ? s.W : s.D;
    trimmed(s.roofKind + (s.roofDouble ? '/double' : ''), gable(THREE, { len, span, rise: s.rise, over: s.over, rake: s.rake ?? 3, th: s.roofThick ?? 1.8 }), { at: [0, top, 0], rot: [0, turn ? Math.PI / 2 : 0, 0], color: s.roofColor, tint });
    kit.box('painted', [turn ? 1.6 : len + 4, 1.6, turn ? len + 4 : 1.6], [0, top + s.rise + 1.8, 0], s.ridgeColor ?? s.roofColor);
    for (const k of [-1, 1]) kit.box('wood', turn ? [span + s.over * 2, 1.2, 1.2] : [1.2, 1.2, span + s.over * 2], turn ? [0, top + 0.2, k * (len / 2 + (s.rake ?? 3))] : [k * (len / 2 + (s.rake ?? 3)), top + 0.2, 0], s.trim);
  } else if (s.roof === 'hip') {
    const rl = Math.max(0, s.W - s.D);
    const over = s.over;
    const ring = rectRing(s.W + over * 2, s.D + over * 2, Math.max(0, rl));
    const { top: shell, skirt } = roofShell(THREE, ring, { rise: s.rise, rows: 2, cut: 2, pw: 1, skirt: 2.2 });
    const drop = s.rise / (s.D / 2) * over;
    kit.add(s.roofKind, shell, { at: [0, top - drop + 1.6, 0], color: s.roofColor, tint });
    kit.add('painted', skirt, { at: [0, top - drop + 1.6, 0], color: s.trim });
    const y = top + s.rise + 1.6;
    if (rl > 1) kit.box('painted', [rl + 2, 1.6, 1.6], [0, y, 0], s.ridgeColor ?? s.roofColor);
  } else if (s.roof === 'flat') {
    const p = s.parapet ?? 5;
    for (const side of [0, 1, 2, 3]) {
      const w = side % 2 ? s.D : s.W;
      const at = rot(0, top, (side % 2 ? s.W : s.D) / 2 - 1, side);
      kit.box(s.parapetKind ?? 'plaster', [w, p, 2], at, s.wallColor, { rot: [0, (side * Math.PI) / 2, 0], tint: '*' });
    }
    kit.box('stone', [s.W + 2, 1, s.D + 2], [0, top + p, 0], s.trim);
    kit.box('stone', [s.W - 2, 0.6, s.D - 2], [0, top, 0], 0x9a9a96);
    if (s.roofExtras) s.roofExtras(kit, top);
  } else if (s.roof === 'curved') {
    curvedRoof(kit, rectRing(s.W + s.over * 2, s.D + s.over * 2, Math.max(0, s.W - s.D * 0.8)), { y: top, rise: s.rise, lift: s.lift ?? 9, color: s.roofColor, skirtColor: s.skirtColor, tint });
    if (s.roofExtras) s.roofExtras(kit, top);
  } else if (s.roof === 'shed') {
    const turn = s.ridge === 'z';
    const geo = new THREE.BoxGeometry(turn ? s.W + s.over * 2 : s.W + s.over * 2, 1.6, s.D + s.over * 2);
    kit.add(s.roofKind, geo, { at: [0, top + s.rise / 2 + 1, 0], rot: [-Math.atan2(s.rise, s.D) * 0.9, 0, 0], color: s.roofColor, tint });
  }
}

/** 平頂露台上的木棚架 */
export function pergola(kit, x, y, z, w, d, color = 0x7a5232) {
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) kit.box('wood', [1.2, 14, 1.2], [x + sx * (w / 2 - 1), y, z + sz * (d / 2 - 1)], color);
  for (let i = 0; i <= 6; i++) kit.box('wood', [0.9, 1, d], [x - w / 2 + (i / 6) * w, y + 14, z], color);
  for (const sz of [-1, 1]) kit.box('wood', [w + 2, 1.4, 1.4], [x, y + 13, z + sz * (d / 2 - 1)], color);
}

// ---------- 海灣：地中海式小鎮 ----------

const WHITE = 0xf6f1e6;

/**
 * 海邊小鎮的房子，三種樣式
 * @param {number} style 0 兩層四坡頂、1 三層平頂露台屋、2 人字屋頂帶低矮側翼
 */
export function villaKit(THREE, style, { fine = true, night = false } = {}) {
  const kit = new Kit(THREE);
  const base = { wall: 'plaster', wallColor: WHITE, fine, night, seed: style + 1, arch: true, shutters: [0x3f7f93, 0x4f7a58, 0x8a4a34][style], tint: '*' };
  if (style === 0) {
    house(kit, { ...base, W: 54, D: 42, floors: 2, roof: 'hip', rise: 17, over: 5, roofColor: 0xb4552f, balcony: [1], chimney: [-14, -6], chimneyBase: 0, ac: [[14, 20, 2]], pipe: [27, 2], corners: 0xe9e2d0, archUpper: true });
  } else if (style === 1) {
    house(kit, {
      ...base, W: 40, D: 36, floors: 3, roof: 'flat', pitch: 20, wall: 'plaster', balcony: [2], ac: [[9, 38, 0]], pipe: [-19, 3], parapet: 5, archUpper: false,
      roofExtras: (k, top) => {
        pergola(k, -6, top + 4.6, -2, 22, 18);
        k.cyl('painted', 4.2, 4.2, 9, 8, [11, top + 4.6, -10], 0x8d949a);
        k.box('painted', [7, 1, 6], [-8, top + 4.6 + 15, -2], 0x2d3540, { rot: [-0.5, 0, 0] });
      },
    });
  } else {
    house(kit, { ...base, W: 46, D: 38, floors: 2, roof: 'gable', ridge: 'x', rise: 15, over: 5, roofColor: 0xc45f36, chimney: [12, -8], balcony: [], skip: (side, f, i) => false, pipe: [-22, 1] });
    // 側翼：一層樓、平頂露台與矮石牆
    const wing = new Kit(THREE);
    house(wing, { ...base, W: 24, D: 24, floors: 1, roof: 'flat', parapet: 4, seed: 9, noDoor: true, pitch: 16 });
    kit.include(wing, [35, 0, 6]);
    kit.box('stone', [26, 5, 2.4], [35, 0, 20], 0xb9b09f);
  }
  return kit;
}

/** 沙灘傘：木桿、八片素色布面（單數片吃主色、雙數片吃輔色），旁邊兩張躺椅 */
export function parasolKit(THREE) {
  const kit = new Kit(THREE);
  kit.cyl('wood', 0.7, 0.9, 30, 6, [0, 0, 0], 0xc9b48a);
  for (let i = 0; i < 8; i++) {
    kit.add('smooth/double', lathe(THREE, [[15.4, -3.4], [15.8, 0], [8, 3.6], [2.4, 7.4], [0, 8.8]], 1, (i / 8) * TAU, TAU / 8), { at: [0, 23.4, 0], color: 0xffffff, tint: i % 2 ? '*' : '^' });
  }
  kit.cyl('painted', 0.5, 0.9, 3.4, 5, [0, 31.8, 0], 0xd9d4c8);
  for (const z of [-11, 11]) {
    // 躺椅：木框加帆布
    for (const x of [-3.4, 3.4]) kit.box('wood', [0.8, 0.8, 18], [x, 2.2, z], 0xb99a6a);
    kit.add('smooth/double', new THREE.PlaneGeometry(6.4, 17, 1, 1), { at: [0, 3, z], rot: [-Math.PI / 2 + 0.28, 0, 0], color: 0xf3efe6 });
    kit.box('wood', [6.8, 0.9, 5], [0, 2.4, z - 9.6], 0xb99a6a);
  }
  return kit;
}

/** 海灘小店：木造高腳屋，帆布遮陽棚、櫃台窗、招牌、衝浪板架；牆吃主色、屋頂和條紋吃輔色 */
export function beachShopKit(THREE, { fine = true } = {}) {
  const kit = new Kit(THREE);
  // 高腳地板與碼頭式木平台
  kit.box('wood', [46, 2, 34], [0, 4, 0], 0xa8855a);
  for (const x of [-20, -7, 7, 20]) for (const z of [-14, 14]) kit.cyl('wood', 1.3, 1.5, 12, 6, [x, -6, z], 0x7b5d3c);
  // 屋身：木板牆
  const cell = new Kit(THREE);
  house(cell, { W: 34, D: 24, floors: 1, fh: 27, wall: 'wood', wallColor: 0xffffff, tint: '*', t: 2.4, trim: 0xf6f2e6, glass: 0x27384a, sillColor: 0xf1eadc, seed: 4, fine, roof: 'gable', ridge: 'x', rise: 10, over: 5, roofKind: 'tile', roofColor: 0xffffff, roofTint: '^', pitch: 17, noDoor: true, skip: (side) => side === 0, base: 0xa8855a });
  kit.include(cell, [-2, 6, -2]);
  // 櫃台窗與帆布棚
  kit.box('wood', [20, 1.6, 6], [-2, 19, 14], 0x6c4a2c);
  kit.box('glass', [18, 11, 0.6], [-2, 20.6, 12.4], 0x32485a);
  const stripes = 7;
  for (let i = 0; i < stripes; i++) {
    kit.add('smooth/double', new THREE.PlaneGeometry(22 / stripes, 9, 1, 1), { at: [-13 + (i + 0.5) * (22 / stripes), 29.8, 17.6], rot: [-0.9, 0, 0], color: i % 2 ? 0xf4f1e8 : 0xffffff, tint: i % 2 ? '' : '^' });
  }
  for (const x of [-13.4, 9.4]) kit.cyl('wood', 0.7, 0.7, 18, 5, [x, 6, 21.2], 0x7b5d3c);
  // 招牌與衝浪板
  kit.box('wood', [20, 5.6, 1.2], [-2, 35, 13], 0xfaf6ea);
  kit.box('painted', [18, 1, 1.4], [-2, 37, 13.1], 0xffffff, { tint: '^' });
  if (fine) {
    for (let i = 0; i < 4; i++) {
      kit.add('painted', new THREE.CapsuleGeometry(1.7, 17, 2, 6), { at: [23.4 - i * 0.2, 17, -10 + i * 3.2], rot: [0, 0, 0.12], scale: [0.5, 1, 1.4], color: [0xf0c542, 0xe8604a, 0x4aa6c8, 0xf4f1e8][i] });
    }
    kit.box('wood', [1, 3, 14], [24.4, 6, -5], 0x6c4a2c);
  }
  return kit;
}

/** 碼頭：木棧橋（沿 +z 伸出去）、橋墩、繫船柱、木箱、油桶、路燈，岸邊有小倉庫 */
export function pierKit(THREE, { fine = true } = {}) {
  const kit = new Kit(THREE);
  const len = 100;
  kit.box('wood', [14, 1.6, len], [0, 6, len / 2], 0x9a7a52);
  for (let z = 4; z < len; z += 11) {
    for (const x of [-6, 6]) kit.cyl('wood', 1.2, 1.4, 16, 6, [x, -8, z], 0x6e5236);
    kit.box('wood', [15, 1.2, 1.6], [0, 4.6, z], 0x6e5236);
  }
  for (let z = 10; z < len; z += 30) {
    kit.cyl('painted', 1.1, 1.6, 3.4, 6, [-7.4, 7.6, z], 0x2a2d31);
    kit.cyl('painted', 1.1, 1.6, 3.4, 6, [7.4, 7.6, z], 0x2a2d31);
  }
  for (const z of [20, 62]) {
    kit.cyl('painted', 0.5, 0.6, 22, 5, [6.6, 7.6, z], 0x3a3d42);
    kit.box('painted', [3, 1.4, 2], [5.4, 29.6, z], 0x3a3d42);
    kit.add('glow', new THREE.PlaneGeometry(2.4, 1.4), { at: [5.4, 29, z], rot: [Math.PI / 2, 0, 0], color: 0xfff1c0 });
  }
  kit.box('wood', [6, 5, 6], [-2, 7.6, 42], 0xb08a58);
  kit.box('wood', [5, 4, 5], [2.4, 7.6, 46], 0xa07a4a);
  if (fine) for (const [x, z] of [[-4.6, 84], [-2.6, 86], [4, 74]]) kit.cyl('painted', 2, 2, 5, 8, [x, 7.6, z], 0x2f6f9a);
  const shed = new Kit(THREE);
  house(shed, { W: 30, D: 22, floors: 1, fh: 24, wall: 'wood', wallColor: 0xe9e4d6, trim: 0xf6f2e6, tint: '', t: 2.4, glass: 0x27384a, seed: 7, fine, roof: 'gable', ridge: 'z', rise: 9, over: 4, roofKind: 'tile', roofColor: 0x4a5a46, pitch: 17, noDoor: true, skip: (side) => side === 0 });
  kit.include(shed, [0, 4, -16]);
  kit.box('wood', [12, 18, 0.8], [0, 4, -4.6], 0x6a4a2c);
  return kit;
}

// ---------- 燈塔與修道院 ----------

/** 石造燈塔：收分的白色塔身、石砌塔基、迴廊、玻璃燈室、銅頂 */
export function lighthouseKit(THREE) {
  const kit = new Kit(THREE);
  const H = 118;
  const line = Array.from({ length: 21 }, (_, i) => [lerp(15.5, 9.4, (i / 20) ** 0.85), (i / 20) * H]);
  kit.add('plaster', lathe(THREE, line, 20), { at: [0, 10, 0], color: 0xf5f1e8 });
  kit.add('stone', lathe(THREE, [[26, -30], [24, 0], [20, 7], [17.5, 11], [0, 11]], 18), { color: 0xa8a396 });
  // 階梯的小窗
  for (let i = 0; i < 9; i++) {
    const y = 28 + i * 11;
    const a = i * 1.9;
    const r = lerp(15.5, 9.4, ((y - 10) / H) ** 0.85) - 0.25;
    kit.box('painted', [2.8, 6, 1.6], [Math.sin(a) * (r + 0.1), y - 3, Math.cos(a) * (r + 0.1)], 0x232b33, { rot: [0, a, 0] });
    kit.box('stone', [4.4, 1, 2.4], [Math.sin(a) * (r + 0.5), y - 4.2, Math.cos(a) * (r + 0.5)], 0xb4aea2, { rot: [0, a, 0] });
  }
  // 木門與門楣
  kit.box('wood', [7, 14, 1.2], [0, 11, 15.6], 0x5a3a24);
  kit.box('stone', [9.6, 1.6, 2.4], [0, 25.2, 15.6], 0xb4aea2);
  // 迴廊：石承梁、鋼欄杆
  const gy = 10 + H;
  kit.add('stone', lathe(THREE, [[9.4, -4], [15.4, -1], [16.6, 0], [16.6, 1.2], [0, 1.2]], 20), { at: [0, gy, 0], color: 0xb4aea2 });
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * TAU;
    kit.box('metal', [0.7, 8, 0.7], [Math.cos(a) * 15.8, gy + 1.2, Math.sin(a) * 15.8], 0x25282c);
    if (i % 2 === 0) kit.box('stone', [1.8, 4, 1.8], [Math.cos(a) * 11.8, gy - 4, Math.sin(a) * 11.8], 0xb4aea2);
  }
  kit.add('metal', new THREE.TorusGeometry(15.8, 0.5, 4, 24), { at: [0, gy + 9.2, 0], rot: [Math.PI / 2, 0, 0], color: 0x25282c });
  // 燈室
  kit.add('glass', new THREE.CylinderGeometry(7, 7, 13, 12, 1, true), { at: [0, gy + 7.7, 0], color: 0x9fc4d8 });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    kit.box('metal', [0.7, 13.4, 0.7], [Math.cos(a) * 7.1, gy + 1.2, Math.sin(a) * 7.1], 0x2b2e33);
  }
  kit.add('glow', new THREE.CylinderGeometry(2.6, 2.6, 6, 8), { at: [0, gy + 7.6, 0], color: 0xfff1b8 });
  kit.add('metal', lathe(THREE, [[8.2, 0], [7.6, 1.2], [5, 5], [2, 9], [0.6, 11], [0, 12]], 14), { at: [0, gy + 14.2, 0], color: 0x8a3a2c });
  kit.cyl('metal', 0.3, 0.3, 9, 4, [0, gy + 26, 0], 0x25282c);
  kit.add('metal', new THREE.SphereGeometry(1.1, 6, 4), { at: [0, gy + 23.4, 0], color: 0xc9a24a });
  return kit;
}

/** 老修道院：山崖上的石造建築群——教堂、鐘樓、迴廊、城牆與角塔；約 170 寬 */
export function monasteryKit(THREE, { fine = true } = {}) {
  const kit = new Kit(THREE);
  const stone = 0xcfc4ae;
  const warm = 0xe3d8c0;
  const rock = (w, d, h, x, z, c = stone, kind = 'stone') => kit.box(kind, [w, h, d], [x, 0, z], c);
  // 崖頂石台
  kit.add('rock', lathe(THREE, [[96, -60], [90, -8], [86, 4], [0, 4]], 20), { color: 0x9a8c78 });
  // 外牆與雉堞
  const wallRing = (hw, hd, h) => {
    for (const [x, z, w, d] of [[0, hd, hw * 2, 5], [0, -hd, hw * 2, 5], [hw, 0, 5, hd * 2], [-hw, 0, 5, hd * 2]]) {
      kit.box('stone', [w, h, d], [x, 4, z], 0xd2c7b0);
      const n = Math.round(Math.max(w, d) / 9);
      for (let i = 0; i <= n; i++) {
        const k = lerp(-0.5, 0.5, i / n);
        kit.box('stone', [w > d ? 4 : d, 5, w > d ? d : 4], [x + (w > d ? k * w : 0), 4 + h, z + (w > d ? 0 : k * d)], 0xd2c7b0);
      }
    }
  };
  wallRing(74, 56, 22);
  // 角塔：圓塔加錐形瓦頂
  for (const [x, z] of [[-74, -56], [74, -56], [74, 56], [-74, 56]]) {
    kit.add('stone', lathe(THREE, [[11, 0], [10, 6], [9.2, 36], [11.4, 38], [11.4, 42], [0, 42]], 14), { at: [x, 4, z], color: warm });
    kit.add('tile', lathe(THREE, [[12.6, 0], [10, 3], [0, 17]], 14), { at: [x, 46, z], color: 0xb4552f });
    if (fine) for (let k = 0; k < 4; k++) kit.add('glass', new THREE.PlaneGeometry(2.4, 5), { at: [x + Math.sin(k * 1.57) * 9.3, 30, z + Math.cos(k * 1.57) * 9.3], rot: [0, k * 1.57, 0], color: 0x1d2a36 });
  }
  // 大門樓
  kit.box('stone', [26, 36, 12], [0, 4, 56], 0xd8cdb5);
  kit.box('stone', [30, 3, 15], [0, 40, 56], 0xcfc4ae);
  kit.add('wood', new THREE.PlaneGeometry(10, 18), { at: [0, 13, 62.2], color: 0x4a3020 });
  // 長形修道院本館（兩層，人字瓦頂）
  const mainHall = new Kit(THREE);
  house(mainHall, { W: 92, D: 28, floors: 2, fh: 28, wall: 'stone', wallColor: warm, roof: 'gable', ridge: 'x', rise: 15, over: 5, roofColor: 0xb4552f, trim: 0xf3ecdc, arch: true, archUpper: true, seed: 3, fine, t: 3.4, pitch: 20, glass: 0x1d2a36, chimney: [-26, -4], tint: '', noDoor: true });
  kit.include(mainHall, [-6, 4, -26]);
  // 教堂：人字屋頂、半圓後殿、鐘樓
  const church = new Kit(THREE);
  house(church, { W: 38, D: 58, floors: 1, fh: 46, wall: 'stone', wallColor: 0xe9e0cb, roof: 'gable', ridge: 'z', rise: 18, over: 4, roofColor: 0xa8482a, trim: 0xf3ecdc, arch: true, seed: 5, fine, t: 3.6, pitch: 22, window: { w: 8, h: 20, sill: 16 }, door: { w: 14, h: 28 }, tint: '', skip: (side, f, i) => side === 0 && false });
  kit.include(church, [40, 4, 6]);
  kit.add('stone', lathe(THREE, [[19, 0], [19, 46]], 12, -Math.PI / 2, Math.PI), { at: [40, 4, -23], rot: [0, Math.PI, 0], color: 0xe9e0cb });
  kit.add('tile', lathe(THREE, [[21, 0], [18, 2], [0, 16]], 12, -Math.PI / 2, Math.PI), { at: [40, 50, -23], rot: [0, Math.PI, 0], color: 0xa8482a });
  const tower = (x, z) => {
    kit.box('stone', [20, 82, 20], [x, 4, z], 0xe2d8c2);
    for (let i = 0; i < 4; i++) kit.box('stone', [22, 1.4, 22], [x, 22 + i * 14, z], 0xcfc4ae);
    for (const k of [0, 1, 2, 3]) {
      const a = k * (Math.PI / 2);
      kit.add('glass', pane(THREE, 0, 0, 7, 16, true), { at: [Math.sin(a) * 10.2 + x, 66, Math.cos(a) * 10.2 + z], rot: [0, a, 0], color: 0x1d2a36 });
    }
    kit.add('tile', lathe(THREE, [[16, 0], [14, 1.6], [0, 26]], 4, Math.PI / 4), { at: [x, 86, z], color: 0xa8482a });
    kit.cyl('metal', 0.6, 0.6, 12, 4, [x, 110, z], 0x2a2d31);
    kit.box('metal', [5, 0.9, 0.9], [x, 107, z], 0x2a2d31);
  };
  tower(12, 28);
  // 迴廊：一排石拱
  for (let i = 0; i < 7; i++) {
    const x = -44 + i * 11;
    kit.add('stone', slab(THREE, 9.4, 16, 3, { door: { x: 0, w: 6.4, h: 12, arch: true } }), { at: [x, 4, -10] });
    kit.box('stone', [1.6, 16, 3], [x - 5.2, 4, -10], 0xd8cdb5);
  }
  kit.box('stone', [80, 1.6, 7], [-30, 20, -12], 0xd8cdb5);
  kit.add('tile', gable(THREE, { len: 80, span: 10, rise: 4, over: 2, rake: 1 }), { at: [-30, 21.6, -12], color: 0xb4552f });
  rock(20, 20, 5, -50, 30, 0xb9ad94);
  return kit;
}

// ---------- 森林：原木屋、林務站、瞭望塔、水車磨坊、登山帳篷 ----------

/** 貼在牆面外的窗：木框、十字窗格、玻璃、可選的百葉；(x, y, z) 是窗底中心，turn 是面朝的方向（0 = +z） */
function frameWindow(kit, x, y, z, turn, w, h, { frame = 0xf1ebdd, glass = 0x5c7a92, shutter = null } = {}) {
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const at = (dx, dy, dz) => [x + dx * c + dz * s, y + dy, z - dx * s + dz * c];
  const o = { rot: [0, turn, 0] };
  kit.box('wood', [w + 2.6, 1.2, 1.4], at(0, h, 0), frame, o);
  kit.box('wood', [w + 3.4, 1.2, 2.4], at(0, -1.2, 0.4), frame, o);
  for (const k of [-1, 1]) kit.box('wood', [1.2, h, 1.4], at(k * (w / 2 + 0.7), 0, 0), frame, o);
  kit.add('glass', new kit.THREE.PlaneGeometry(w, h), { at: at(0, h / 2, 0.1), rot: [0, turn, 0], color: glass });
  kit.box('wood', [w, 0.7, 0.9], at(0, h / 2 - 0.35, 0.3), frame, o);
  kit.box('wood', [0.7, h, 0.9], at(0, 0, 0.3), frame, o);
  if (shutter) for (const k of [-1, 1]) kit.box('wood', [w / 2, h, 0.8], at(k * (w / 2 + w / 4 + 1.4), 0, 0.2), shutter, o);
}

/** 一排排疊起來的原木牆（四面），邊角的圓木頭突出來；每一層高 r * 1.9 */
function logWalls(kit, W, D, rows, r, color, fine) {
  const seg = fine ? 7 : 5;
  const pitch = r * 1.86;
  for (let i = 0; i < rows; i++) {
    const y = r + i * pitch;
    const lean = i % 2 ? 1 : 0;
    const shade = i % 2 ? color : color + 0x070503;
    for (const sz of [-1, 1]) kit.add('wood', new kit.THREE.CylinderGeometry(r, r, W + 7 - lean * 2, seg), { at: [0, y, sz * (D / 2 - r * 0.2)], rot: [0, 0, Math.PI / 2], color: shade });
    for (const sx of [-1, 1]) kit.add('wood', new kit.THREE.CylinderGeometry(r, r, D + 7 - (1 - lean) * 2, seg), { at: [sx * (W / 2 - r * 0.2), y + pitch / 2, 0], rot: [Math.PI / 2, 0, 0], color: shade });
  }
}

/** 石砌的大煙囪，由寬到窄收上去，頂端有煙囪帽；貼在 +x 山牆 */
function stoneChimney(kit, x, top, depth = 14, color = 0x9a958a) {
  kit.box('stone', [11, top * 0.45, depth], [x, -6, 0], color);
  kit.box('stone', [8, top * 0.62, depth * 0.62], [x + 1.2, top * 0.45 - 6, 0], color);
  kit.box('stone', [6, top * 0.5, 7], [x + 1.8, top * 0.55, 0], color);
  kit.box('stone', [8, 1.6, 9], [x + 1.8, top * 1.05, 0], 0x6e6a62);
}

/** 森林裡的木屋，style 0 原木小屋、1 林務站、2 二層山莊 */
export function cabinKit(THREE, style = 0, { fine = true } = {}) {
  const kit = new Kit(THREE);
  const wood = [0xa8764a, 0x6f8a62, 0xb48a5c][style];
  const roofColor = [0x6e4a32, 0x4a7a58, 0x5a3a2a][style];
  if (style === 0) {
    const W = 54;
    const D = 40;
    const rows = 14;
    kit.box('stone', [W + 2, 5, D + 2], [0, -4, 0], 0x8f8a80);
    logWalls(kit, W, D, rows, 1.8, wood, fine);
    const top = 5 + rows * 3.35;
    // 屋頂（脊線沿 x）、山牆填實
    kit.add('tile', gable(THREE, { len: W, span: D, rise: 21, over: 9, rake: 5, th: 2.4 }), { at: [0, top, 0], color: roofColor });
    for (const sx of [-1, 1]) kit.add('wood', slab(THREE, D, 2, 3, { peak: 20 }), { at: [sx * (W / 2 - 1), top - 2, 0], rot: [0, sx * Math.PI / 2, 0], color: wood });
    kit.box('wood', [W + 12, 1.8, 1.8], [0, top + 21.4, 0], 0x5a3a24);
    // 門廊：木地板、粗木柱、單坡雨庇
    kit.box('wood', [W - 6, 1.6, 12], [0, 0, D / 2 + 6], 0x9a7a52);
    for (const x of [-W / 2 + 6, -8, 8, W / 2 - 6]) kit.cyl('wood', 1.6, 1.8, 30, 6, [x, 1.6, D / 2 + 10.4], 0x7a5230);
    kit.add('tile', new THREE.BoxGeometry(W - 2, 1.6, 15), { at: [0, 33.4, D / 2 + 6], rot: [0.17, 0, 0], color: roofColor });
    railing(kit, 'wood', -W / 2 + 6, -12, 1.6, D / 2 + 10.4, 7, 0x7a5230, 5);
    railing(kit, 'wood', 12, W / 2 - 6, 1.6, D / 2 + 10.4, 7, 0x7a5230, 5);
    kit.box('wood', [12, 2.4, 4], [0, 0, D / 2 + 14], 0xa0825a);
    kit.box('wood', [9, 20, 1.2], [0, 1.6, D / 2 + 0.4], 0x5a3a24);
    kit.box('wood', [5, 8, 0.5], [0, 12, D / 2 + 1.1], 0x2a3a46);
    for (const x of [-18, 18]) frameWindow(kit, x, 11, D / 2 + 1.8, 0, 9, 13, { shutter: 0x3f6f58 });
    for (const sx of [-1, 1]) for (const z of [-8, 8]) frameWindow(kit, sx * (W / 2 + 1.8), 11, z, sx * Math.PI / 2, 8, 12, { shutter: 0x3f6f58 });
    stoneChimney(kit, W / 2 + 5, top + 12, 14);
    // 柴堆
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4 - i; j++) kit.add('wood', new THREE.CylinderGeometry(1.5, 1.5, 12, 5), { at: [-W / 2 - 6 + j * 3.2 + i * 1.6, 1.6 + i * 2.8, -D / 2 + 2], rot: [Math.PI / 2, 0, 0], color: 0xb08a5a });
  } else if (style === 1) {
    // 林務站：綠色板牆、深綠鋼板屋頂、門廊、旗桿與無線電桅桿
    house(kit, { W: 50, D: 30, floors: 1, fh: 28, wall: 'wood', wallColor: 0xffffff, tint: '*', t: 2.6, trim: 0xf1ebdd, glass: 0x5c7a92, seed: 3, fine, roof: 'gable', ridge: 'x', rise: 14, over: 6, roofKind: 'metal', roofColor: roofColor, pitch: 18, base: 0x8f8a80, doorColor: 0x4a3220, chimney: [14, -4], chimneyColor: 0x9a8f80, shutters: 0xf1ebdd });
    kit.box('wood', [50, 1.6, 12], [0, 0, 21], 0x9a7a52);
    for (const x of [-22, 0, 22]) kit.cyl('wood', 1.3, 1.3, 26, 6, [x, 1.6, 26], 0x6a4a2c);
    kit.add('metal', new THREE.BoxGeometry(52, 1.2, 14), { at: [0, 28.4, 21], rot: [0.14, 0, 0], color: roofColor });
    // 旗桿與旗
    kit.cyl('painted', 0.6, 0.9, 62, 6, [-32, 0, 22], 0xe2e4e6);
    kit.add('smooth/double', new THREE.PlaneGeometry(14, 9, 3, 1), { at: [-24.6, 54, 22], rot: [0, 0, 0], color: 0xd6422e });
    // 無線電桅桿：三角桁架
    truss3(kit, [30, 0, -6], 64);
    kit.box('wood', [22, 9, 1.2], [-6, 12, 30.2], 0x5a3a24);
    kit.box('wood', [20, 7, 0.4], [-6, 13, 30.9], 0xe8dcc0);
  } else {
    const kind = ['stone', 'wood'];
    house(kit, { W: 58, D: 40, floors: 2, fh: 26, wall: 'stone', kinds: kind, wallColor: 0xffffff, colors: [0xaaa498, wood], tint: '', t: 3, trim: 0xf1ebdd, glass: 0x5c7a92, seed: 8, fine, roof: 'gable', ridge: 'x', rise: 20, over: 8, roofKind: 'tile', roofColor, pitch: 19, balcony: [1], balconyKind: 'wood', shutters: 0x7a3a2c, corners: 0x8f8a80, door: { w: 11, h: 22 }, sillColor: 0xd8d0c0, base: 0x8a857a });
    stoneChimney(kit, 29 + 6, 66, 14);
  }
  return kit;
}

/** 三角桁架的無線電桅桿，底面三角形邊長 8 */
function truss3(kit, [x, y, z], h) {
  const corners = [0, 1, 2].map((i) => [x + Math.cos(i * 2.094) * 4.6, z + Math.sin(i * 2.094) * 4.6]);
  const n = 7;
  for (const [cx, cz] of corners) kit.bar('painted', [cx, y, cz], [x + (cx - x) * 0.25, y + h, z + (cz - z) * 0.25], 0.9, 0x9a9ea4);
  for (let k = 0; k < n; k++) {
    const [a, b] = [k / n, (k + 1) / n];
    const at = (t, [cx, cz]) => [x + (cx - x) * (1 - t * 0.75), y + h * t, z + (cz - z) * (1 - t * 0.75)];
    for (let i = 0; i < 3; i++) kit.bar('painted', at(a, corners[i]), at(b, corners[(i + 1) % 3]), 0.5, 0x9a9ea4);
  }
  kit.add('painted', new kit.THREE.SphereGeometry(1.6, 5, 4), { at: [x, y + h + 1, z], color: 0xd6422e });
}

/** 山頂瞭望塔：四根斜立的木柱、交叉斜撐、之字形樓梯、頂上的木屋與環形走道；高約 122 */
export function lookoutKit(THREE, { fine = true } = {}) {
  const kit = new Kit(THREE);
  const H = 96;
  const base = 27;
  const top = 12;
  const at = (k, sx, sz) => [sx * lerp(base, top, k), k * H + 4, sz * lerp(base, top, k)];
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    kit.box('stone', [11, 6, 11], [sx * base, 0, sz * base], 0x8f8a80);
    kit.bar('wood', at(0, sx, sz), at(1, sx, sz), 3.6, 0x7a5436);
  }
  const levels = 4;
  for (let i = 0; i < levels; i++) {
    const [a, b] = [i / levels, (i + 1) / levels];
    for (const [sx, sz, tx, tz] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) {
      kit.bar('wood', at(a, sx, sz), at(b, tx, tz), 1.6, 0x6a4a2c);
      kit.bar('wood', at(a, tx, tz), at(b, sx, sz), 1.6, 0x6a4a2c);
      kit.bar('wood', at(b, sx, sz), at(b, tx, tz), 2, 0x6a4a2c);
    }
  }
  // 之字形樓梯：每一層一段斜梯加一個平台
  for (let i = 0; i < levels; i++) {
    const a = at(i / levels, 1, 1);
    const b = at((i + 1) / levels, 1, 1);
    const dir = i % 2 ? -1 : 1;
    const from = [dir * -lerp(base, top, i / levels) * 0.7, a[1], 0];
    const toX = dir * lerp(base, top, (i + 1) / levels) * 0.7;
    const wide = lerp(base, top, (i + 0.5) / levels);
    const z = wide + 2.4;
    const steps = fine ? 12 : 6;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      kit.box('wood', [(Math.abs(toX - from[0])) / steps + 0.4, 1, 6], [lerp(from[0], toX, t + 0.5 / steps), lerp(a[1], b[1], t) + 0.4, z], 0xa8845a);
    }
    for (const dz of [-3, 3]) kit.bar('wood', [from[0], a[1], z + dz], [toX, b[1], z + dz], 0.9, 0x6a4a2c);
    kit.box('wood', [18, 1.4, 12], [toX, b[1] - 0.6, z], 0x9a7a52);
  }
  // 頂上的小木屋與環形走道
  const cab = new Kit(THREE);
  house(cab, { W: 28, D: 28, floors: 1, fh: 24, wall: 'wood', wallColor: 0xc89a66, t: 2.4, trim: 0xf1ebdd, glass: 0x5c7a92, seed: 5, fine, roof: 'hip', rise: 12, over: 5, roofKind: 'metal', roofColor: 0x3f6b4c, pitch: 12, noDoor: true, window: { w: 10, h: 12, sill: 8 }, tint: '', base: 0x7a5436 });
  kit.include(cab, [0, H + 6, 0]);
  const deck = 40;
  kit.box('wood', [deck, 1.8, deck], [0, H + 3.6, 0], 0x9a7a52);
  for (const side of [0, 1, 2, 3]) {
    const a = (side * Math.PI) / 2;
    const [px, pz] = [Math.sin(a) * (deck / 2 - 0.6), Math.cos(a) * (deck / 2 - 0.6)];
    const o = { rot: [0, a, 0] };
    kit.box('wood', [deck, 1, 1], [px, H + 5.4 + 7, pz], 0x6a4a2c, o);
    kit.box('wood', [deck, 0.8, 0.8], [px, H + 5.4 + 2.6, pz], 0x6a4a2c, o);
    for (let i = 0; i <= 6; i++) kit.box('wood', [0.9, 7, 0.9], [px * 1 + Math.cos(a) * (-deck / 2 + (i / 6) * deck), H + 5.4, pz - Math.sin(a) * (-deck / 2 + (i / 6) * deck)], 0x6a4a2c);
  }
  kit.cyl('painted', 0.5, 0.6, 30, 5, [0, H + 40, 0], 0xb8bcc2);
  return kit;
}

/** 水車磨坊：石砌底層、木構樓層、瓦屋頂、旁邊的木水槽；水車另外給（會轉） */
export function millKit(THREE, { fine = true } = {}) {
  const kit = new Kit(THREE);
  house(kit, { W: 48, D: 36, floors: 2, fh: 26, wall: 'stone', kinds: ['stone', 'plaster'], colors: [0xb4ada0, 0xe9dfc8], wallColor: 0xffffff, tint: '', t: 3, trim: 0x6a4a2c, glass: 0x5c7a92, seed: 6, fine, roof: 'gable', ridge: 'x', rise: 20, over: 6, roofKind: 'tile', roofColor: 0x9a4a30, pitch: 22, chimney: [-12, -6], shutters: 0x5a7a52, door: { w: 11, h: 21 }, sillColor: 0xd8d0c0, base: 0x8a857a });
  // 外露的木樑（半木構）
  for (const x of [-22.6, -7.6, 7.6, 22.6]) kit.box('wood', [1.6, 26, 1], [x, 26, 18.4], 0x5a3a24);
  kit.box('wood', [48, 1.6, 1], [0, 26, 18.4], 0x5a3a24);
  kit.box('wood', [48, 1.6, 1], [0, 50.4, 18.4], 0x5a3a24);
  // 吊貨用的小山牆吊臂與麻袋
  kit.box('wood', [1.4, 1.4, 12], [0, 44, 22], 0x5a3a24);
  kit.bar('wood', [0, 44, 16], [0, 36, 22], 0.9, 0x5a3a24);
  for (let i = 0; i < 3; i++) kit.add('smooth', new THREE.CapsuleGeometry(2.4, 3.6, 2, 6), { at: [-18 + i * 4.4, 4.6, 22 - (i % 2) * 2], rot: [0, i, 0.2], color: 0xe2d4b0 });
  // 通到水車頂的木水槽（水槽靠在 +x 那一側）
  kit.box('wood', [26, 1, 5], [37, 45, 0], 0x7a5436);
  for (const z of [-2.5, 2.5]) kit.box('wood', [26, 3, 0.8], [37, 45, z], 0x6a4a2c);
  for (const x of [28, 40]) kit.box('wood', [2, 45, 2], [x, 0, 0], 0x6a4a2c);
  return kit;
}

/** 水車：輪圈、輻條、水斗，軸沿 z，半徑 22；轉動時繞 z */
export function waterWheelKit(THREE) {
  const kit = new Kit(THREE);
  const R = 22;
  for (const z of [-5.4, 5.4]) {
    kit.add('wood', new THREE.TorusGeometry(R, 1, 4, 16), { at: [0, 0, z], color: 0x6a4a2c });
    for (let i = 0; i < 8; i++) kit.bar('wood', [0, 0, z], [Math.cos((i / 8) * TAU) * R, Math.sin((i / 8) * TAU) * R, z], 1.2, 0x7a5436);
  }
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    kit.box('wood', [1, 5.6, 11], [Math.cos(a) * (R + 1.6), Math.sin(a) * (R + 1.6) - 2.8, 0], 0x8a6440, { rot: [0, 0, a - Math.PI / 2 + 0.3] });
  }
  kit.cyl('wood', 2, 2, 20, 6, [0, 0, 0], 0x4a3220, { rot: [Math.PI / 2, 0, 0], at: [0, 0, 0] });
  return kit;
}

/** 登山帳篷：半球形的外帳（兩色分區）、交叉營柱、前廳、地布與拉繩；吃主色與輔色 */
export function tentKit(THREE) {
  const kit = new Kit(THREE);
  const dome = (sx, sy, sz, phi0) => new THREE.SphereGeometry(1, 14, 8, phi0, Math.PI, 0, Math.PI / 2).scale(sx, sy, sz);
  kit.box('painted', [30, 0.4, 24], [0, 0, 0], 0x4a4d52);
  kit.add('smooth/double', dome(14, 11, 11, 0), { color: 0xffffff, tint: '*' });
  kit.add('smooth/double', dome(14, 11, 11, Math.PI), { color: 0xffffff, tint: '^' });
  kit.add('smooth/double', new THREE.SphereGeometry(1, 10, 6, 0, TAU, 0, Math.PI / 2).scale(8, 6, 7), { at: [0, 0, 12], color: 0xffffff, tint: '^' });
  kit.add('painted', new THREE.CircleGeometry(3.4, 8, 0, Math.PI), { at: [0, 0.4, 18.9], color: 0x2a2d31 });
  for (const rot of [0, Math.PI / 2]) kit.add('painted', new THREE.TorusGeometry(11, 0.35, 4, 18, Math.PI), { rot: [0, rot, 0], scale: [14 / 11, 1, rot ? 1 : 1], color: 0x3a3d42 });
  for (const [x, z] of [[-18, -12], [18, -12], [-18, 14], [18, 14], [0, -17]]) kit.bar('painted', [x * 0.5, 7, z * 0.5], [x, 0.4, z], 0.3, 0xd9d6cc);
  // 營地小物：折疊椅與背包
  kit.add('smooth/double', new THREE.PlaneGeometry(6, 6), { at: [-22, 4.4, 8], rot: [-Math.PI / 2 + 0.2, 0, 0], color: 0x3a5a7a });
  for (const [dx, dz] of [[-2.6, -2.6], [2.6, -2.6], [-2.6, 2.6], [2.6, 2.6]]) kit.bar('painted', [-22 + dx, 0.2, 8 + dz], [-22 + dx * 0.9, 4.2, 8 + dz * 0.9], 0.5, 0x9a9ea4);
  kit.add('smooth/double', new THREE.CapsuleGeometry(2.4, 4.4, 2, 6), { at: [22, 4.4, 8], rot: [0, 0.6, 0], color: 0xc4542f });
  return kit;
}

/** 翹角的瓦屋面加厚簷：ring 是屋頂每一圈的角（見 kit.js 的 rectRing、polyRing） */
export function curvedRoof(kit, ring, { y = 0, rise = 16, lift = 10, color = 0x2b2b30, skirtColor = 0x6a2a1c, tint = '', rows = 4, cut = 5, kind = 'tile/double', at = [0, 0] }) {
  const { top, skirt } = roofShell(kit.THREE, ring, { rise, lift, rows, cut, pw: 1.45, skirt: 2.8 });
  kit.add(kind, top, { at: [at[0], y - 1, at[1]], color, tint });
  kit.add('wood', skirt, { at: [at[0], y - 1, at[1]], color: skirtColor });
}

/** 屋脊：兩端上翹的燕尾，中間有小小的剪黏人物；長 len，沿 x，底在 y */
export function ridge(kit, len, y, color = 0xd9a93a, fine = true) {
  const { THREE } = kit;
  const pts = [[-len / 2 - 9, 11], [-len / 2 - 3, 4], [-len / 2, 1.2], [0, 0.6], [len / 2, 1.2], [len / 2 + 3, 4], [len / 2 + 9, 11]];
  kit.add('tile', tubeAlong(THREE, pts.map(([x, h]) => [x, y + h, 0]), 1.8, 14, 5), { color });
  for (const s of [-1, 1]) {
    kit.add('tile', tubeAlong(THREE, [[s * (len / 2 + 7), y + 8, 0], [s * (len / 2 + 11), y + 13, 0], [s * (len / 2 + 6), y + 16, 0]], 0.9, 6, 4), { color });
  }
  if (fine) {
    // 屋脊中央的寶珠與兩條小龍（縮成脊飾的尺寸）
    kit.add('tile', new THREE.SphereGeometry(2.6, 6, 4), { at: [0, y + 5, 0], color: 0xe8c04a });
    for (const s of [-1, 1]) {
      const curl = [[0, 2], [s * 3, 5], [s * 7, 4], [s * 10, 7], [s * 13, 5], [s * 16, 8]];
      kit.add('tile', tubeAlong(THREE, curl.map(([x, h]) => [x, y + h, 0]), 0.9, 10, 4), { color: 0x2f8a6a });
      kit.add('tile', new THREE.SphereGeometry(1.5, 5, 4), { at: [s * 16.4, y + 8.6, 0], color: 0x2f8a6a });
    }
  }
}

/** 斗栱：柱頭上疊的方塊與橫向挑出的栱，朝 turn 方向 */
function bracket(kit, x, y, z, turn, color = 0xb83a2a) {
  const o = { rot: [0, turn, 0] };
  kit.box('wood', [5.4, 2, 5.4], [x, y, z], color, o);
  kit.box('wood', [15, 1.7, 2.6], [x, y + 2, z], color, o);
  kit.box('wood', [3, 1.6, 3], [x, y + 3.7, z], 0xe6b84a, o);
  kit.box('wood', [10, 1.7, 2.6], [x, y + 5.3, z], color, { rot: [0, turn + Math.PI / 2, 0] });
}

// ---------- 山城：台灣老街的磚木老屋、寺廟、寶塔、涼亭 ----------

const RED = 0xa8321f;
const BLACK_TILE = 0x2b2a2e;

/**
 * 老街房屋：0 磚造雙層（山牆朝街、黑瓦）、1 三層茶樓（半木構、翹簷、紅燈籠）、2 騎樓街屋（磚柱拱廊、鐵皮與水塔）
 * 牆吃實例主色；夜裡窗格透出暖光
 */
export function oldHouseKit(THREE, style = 0, { fine = true, night = true } = {}) {
  const kit = new Kit(THREE);
  // frameBorder：窗框加一圈凸出牆面的木條，照參考照片的老街窗戶要看得出「木窗框」而不是貼在牆上的一片玻璃
  const base = { fine, night, lit: 0.85, grid: [3, 4], frameKind: 'wood', frameBorder: true, trim: 0x4a2c1c, sillKind: 'wood', sillColor: 0x4a2c1c, glass: 0x24303a, warm: WARM, tint: '*', band: 0x5a3a24, bandKind: 'wood', base: 0x8f8a80, doorColor: 0x7a2a1c, window: { w: 10, h: 14, sill: 9 } };
  const lantern = (x, y, z) => kit.add('glow', new THREE.SphereGeometry(2.2, 6, 4), { at: [x, y, z], scale: [1, 1.3, 1], color: 0xff4a2a });
  if (style === 0) {
    house(kit, { ...base, W: 46, D: 40, floors: 2, fh: 30, wall: 'brick', wallColor: 0xffffff, roof: 'gable', ridge: 'z', rise: 19, over: 7, roofKind: 'tile', roofColor: BLACK_TILE, ridgeColor: 0x3a3a40, balcony: [1], balconyKind: 'wood', seed: 2, pitch: 22, chimney: [-12, -10], chimneyColor: 0x8a5a44, door: { w: 11, h: 22 }, ac: [[12, 22, 0]], pipe: [-22, 3] });
    lantern(-8, 24, 24);
    lantern(8, 24, 24);
    kit.box('wood', [14, 5, 1], [0, 38, 21.4], 0x3a2418);
    kit.add('glow', new THREE.PlaneGeometry(12, 3.4), { at: [0, 40.4, 21.95], color: 0xffd98a });
  } else if (style === 1) {
    const top = 3 * 28;
    house(kit, { ...base, W: 48, D: 38, floors: 3, fh: 28, wall: 'plaster', kinds: ['stone', 'plaster', 'plaster'], colors: [0xb49c80, 0xffffff, 0xffffff], wallColor: 0xffffff, roof: 'curved', rise: 19, over: 10, lift: 11, roofColor: BLACK_TILE, skirtColor: 0x8a2a1c, balcony: [1, 2], balconyKind: 'wood', seed: 4, pitch: 16, window: { w: 11, h: 15, sill: 8 }, door: { w: 11, h: 22 }, doorBay: 1, ac: [], arch: false, roofExtras: (k, y) => ridge(k, 18, y + 18, 0xd9a93a, fine) });
    // 外露的柱與樑
    for (let f = 1; f < 3; f++) {
      for (const x of [-23.6, -8, 8, 23.6]) kit.box('wood', [1.8, 28, 1.2], [x, f * 28, 19.6], 0x4a2c1c);
      kit.box('wood', [48.6, 1.8, 1.4], [0, f * 28 + 26, 19.6], 0x4a2c1c);
    }
    for (const [x, y] of [[-20, 50], [20, 50], [-20, 78], [20, 78]]) lantern(x, y, 25);
    kit.box('wood', [3, 24, 1.2], [26, 34, 20.6], 0x7a2a1c);
    kit.add('glow', new THREE.PlaneGeometry(1.8, 14), { at: [26, 39, 21.3], color: 0xffd98a });
  } else {
    // 騎樓街屋：樓上一層帶鐵皮屋頂，樓下是磚柱拱廊與店面
    const up = new Kit(THREE);
    house(up, { ...base, W: 46, D: 38, floors: 1, fh: 28, wall: 'plaster', wallColor: 0xffffff, roof: 'flat', parapet: 5, noDoor: true, seed: 7, pitch: 16, window: { w: 10, h: 15, sill: 7 }, balcony: [], base: 0xb9b3a6, roofExtras: (k, y) => {
      k.add('metal', new THREE.BoxGeometry(32, 1, 20), { at: [-4, y + 16, -8], rot: [0.22, 0, 0], color: 0x8a7a6a });
      for (const x of [-18, 10]) k.box('wood', [1.4, 14, 1.4], [x, y, -16], 0x6a4a2c);
      k.cyl('metal', 5, 5, 11, 10, [14, y + 6, 8], 0xd5d9dc);
      k.cyl('painted', 0.8, 0.8, 6, 5, [14, y, 8], 0x6a6a6a);
    } });
    kit.include(up, [0, 28, 0]);
    for (const x of [-20.5, -7, 7, 20.5]) kit.box('brick', [5.4, 28, 5.4], [x, 0, 16], 0xffffff, { tint: '*' });
    kit.box('plaster', [46, 5, 6.4], [0, 23.4, 16], 0xffffff, { tint: '*' });
    for (const x of [-22.5, 22.5]) kit.box('brick', [3, 28, 38], [x, 0, 0], 0xffffff, { tint: '*' });
    kit.box('brick', [42, 28, 3], [0, 0, -17.5], 0xffffff, { tint: '*' });
    kit.box('brick', [42, 28, 3], [0, 0, 6.5], 0xffffff, { tint: '*' });
    kit.box('wood', [12, 21, 1], [-13, 0, 8.2], 0x5a3a24);
    for (let i = 0; i < 2; i++) kit.add(night ? 'glow' : 'glass', new THREE.PlaneGeometry(11, 13), { at: [8 + i * 0, 12, 8.2], color: night ? 0xffcf80 : 0x5c7a92 });
    kit.box('wood', [20, 2, 1.4], [8, 20, 8.4], 0x5a3a24);
    kit.box('wood', [2, 14, 1], [-24.6, 26, 17.4], 0x8a2a1c);
    kit.add('glow', new THREE.PlaneGeometry(1.2, 11), { at: [-24.6, 27.5, 17.95], color: 0xffd98a });
    lantern(-14, 30, 20);
    lantern(14, 30, 20);
  }
  return kit;
}

/** 石燈籠：基座、竿、火袋（四面透光）、六角笠、寶珠；高約 20 */
export function stoneLanternKit(THREE) {
  const kit = new Kit(THREE);
  kit.add('stone', lathe(THREE, [[4.4, 0], [4, 1.6], [2.4, 2.4], [1.6, 4], [1.6, 8.6], [3.6, 9.4], [3.6, 10.4], [0, 10.4]], 6), { color: 0x9a958a });
  kit.box('stone', [5.2, 5.6, 5.2], [0, 10.4, 0], 0xa8a398);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    kit.add('glow', new THREE.PlaneGeometry(2.6, 3), { at: [Math.sin(a) * 2.65, 13.2, Math.cos(a) * 2.65], rot: [0, a, 0], color: 0xffc56a });
  }
  const { top } = roofShell(THREE, polyRing(6, 6.6, 0.1), { rise: 3.6, lift: 1.4, rows: 2, cut: 2, pw: 1.2, skirt: 1 });
  kit.add('stone/double', top, { at: [0, 16, 0], color: 0x8d877c });
  kit.add('stone', new THREE.SphereGeometry(1.2, 6, 4), { at: [0, 20.6, 0], color: 0xa8a398 });
  return kit;
}

/** 路邊的燈籠柱：杉木電線桿一樣的細長木柱，頂端有橫木和掛鉤，高約 150 */
export function lanternPoleKit(THREE) {
  const kit = new Kit(THREE);
  kit.cyl('wood', 1.5, 2.3, 140, 6, [0, 0, 0], 0x6a4a30);
  kit.box('wood', [1.4, 1.4, 12], [0, 128, 0], 0x4a3220);
  kit.box('wood', [1.2, 1.2, 8], [0, 120, 0], 0x4a3220);
  kit.bar('wood', [0, 118, 0], [0, 128, -4.6], 0.9, 0x4a3220);
  kit.bar('wood', [0, 118, 0], [0, 128, 4.6], 0.9, 0x4a3220);
  kit.box('stone', [4.6, 3, 4.6], [0, 0, 0], 0x8f8a80);
  return kit;
}

/** 寺廟：三層石基座與台階、紅柱紅牆的大殿、重簷翹角的瓦屋頂、斗栱、兩側護龍與前埕；面朝 +z，約 190 寬 */
export function templeKit(THREE, { fine = true, night = true } = {}) {
  const kit = new Kit(THREE);
  const stone = 0xb4aea0;
  // 石基座與正面台階
  for (const [w, d, y] of [[190, 150, 0], [172, 132, 4], [154, 114, 8]]) kit.box('stone', [w, 4, d], [0, y, 0], stone);
  for (let i = 0; i < 6; i++) kit.box('stone', [46, 2, 6], [0, 2 * i, 78 - i * 3 - 3 + 6 * 0], 0xaaa498);
  railing(kit, 'stone', -95, -26, 4, 74, 6, 0xaaa498, 7);
  railing(kit, 'stone', 26, 95, 4, 74, 6, 0xaaa498, 7);
  // 前埕的金爐與石獅
  kit.box('stone', [12, 4, 12], [0, 0, 100], 0xaaa498);
  kit.cyl('stone', 4.6, 5.6, 12, 6, [0, 4, 100], 0x8d877c);
  kit.add('tile', roofShell(THREE, polyRing(6, 8, 0.1), { rise: 5, lift: 2, rows: 2, cut: 2, pw: 1.2, skirt: 1 }).top, { at: [0, 16, 100], color: 0x2f6f5c });
  for (const s of [-1, 1]) {
    kit.box('stone', [7, 3, 8], [s * 34, 0, 90], 0x9a958a);
    kit.box('stone', [5, 6, 6.4], [s * 34, 3, 90], 0xaaa498);
    kit.add('stone', new THREE.SphereGeometry(2.8, 6, 5), { at: [s * 34, 11, 91.4], color: 0xaaa498 });
  }
  // 大殿：紅牆、前廊紅柱與額枋
  const hall = new Kit(THREE);
  house(hall, { W: 112, D: 66, floors: 1, fh: 38, wall: 'plaster', wallColor: RED, tint: '', roof: 'none', noDoor: false, seed: 11, pitch: 24, fine, night, lit: 0.9, grid: [3, 4], frameKind: 'wood', trim: 0x4a2c1c, sillKind: 'wood', sillColor: 0x4a2c1c, glass: 0x24303a, warm: WARM, window: { w: 12, h: 16, sill: 14 }, door: { w: 26, h: 30 }, doorColor: 0x8a2a1c, doorBay: 2, base: stone, band: 0xd9a93a, t: 4, skip: (side, f, i) => side === 0 && (i === 1 || i === 3) });
  kit.include(hall, [0, 12, 0]);
  const front = 33 + 10;
  for (let i = 0; i < 6; i++) {
    const x = -50 + i * 20;
    kit.cyl('wood', 2.6, 2.9, 38, 8, [x, 12, front], 0xb83a2a);
    kit.box('stone', [6, 2, 6], [x, 12, front], 0x9a958a);
    bracket(kit, x, 50, front, 0);
    if (fine) bracket(kit, x, 50, -front, 0);
  }
  for (const s of [-1, 1]) for (let k = 1; k < 4; k++) {
    kit.cyl('wood', 2.6, 2.9, 38, 8, [s * 56, 12, front - k * 18], 0xb83a2a);
    bracket(kit, s * 56, 50, front - k * 18, Math.PI / 2);
  }
  kit.box('wood', [112, 5, 4], [0, 46, front], 0xb83a2a);
  kit.box('wood', [112, 1.2, 4.4], [0, 48.4, front], 0xe6b84a);
  kit.box('wood', [122, 1.4, 6], [0, 49.6, front], 0x6a2a1c);
  // 下簷、上層的小殿與上簷
  curvedRoof(kit, rectRing(112 + 34, 66 + 30, 76), { y: 52, rise: 16, lift: 15, color: 0xc4552f, skirtColor: 0x8a2a1c });
  kit.box('plaster', [76, 20, 40], [0, 66, 0], RED);
  for (const x of [-26, 0, 26]) kit.add(night ? 'glow' : 'glass', pane(THREE, x, 71, 12, 10, false), { at: [0, 0, 20.4], color: night ? 0xffc56a : 0x5c7a92 });
  for (const x of [-26, 0, 26]) kit.add(night ? 'glow' : 'glass', pane(THREE, x, 71, 12, 10, false), { at: [0, 0, -20.4], rot: [0, Math.PI, 0], color: night ? 0xffc56a : 0x5c7a92 });
  curvedRoof(kit, rectRing(76 + 26, 40 + 24, 40), { y: 86, rise: 18, lift: 13, color: 0xc4552f, skirtColor: 0x8a2a1c });
  ridge(kit, 40, 104, 0xd9a93a, fine);
  if (fine) for (const s of [-1, 1]) {
    // 下簷的垂脊
    kit.bar('tile', [s * 40, 70, 0], [s * 62, 56, 38], 2, 0xd9a93a);
    kit.bar('tile', [s * 40, 70, 0], [s * 62, 56, -38], 2, 0xd9a93a);
  }
  // 兩側護龍：紅牆人字瓦屋頂的長廂房
  for (const s of [-1, 1]) {
    const wing = new Kit(THREE);
    house(wing, { W: 26, D: 100, floors: 1, fh: 30, wall: 'plaster', wallColor: RED, tint: '', roof: 'gable', ridge: 'z', rise: 14, over: 8, roofKind: 'tile', roofColor: 0xc4552f, ridgeColor: 0xd9a93a, seed: 13 + s, pitch: 22, fine, night, lit: 0.8, grid: [2, 3], frameKind: 'wood', trim: 0x4a2c1c, sillKind: 'wood', sillColor: 0x4a2c1c, glass: 0x24303a, warm: WARM, window: { w: 10, h: 14, sill: 9 }, noDoor: true, base: stone });
    kit.include(wing, [s * 112, 12, 4]);
  }
  return kit;
}

/** 七層八角寶塔：石基座、紅牆、每層翹角瓦簷與斗栱、陽台欄杆、夜裡亮燈的拱窗與角燈 */
export function pagodaKit(THREE, { fine = true, night = true } = {}) {
  const kit = new Kit(THREE);
  const stories = 7;
  kit.add('stone', lathe(THREE, [[56, -22], [52, 4], [48, 5], [46, 11], [0, 11]], 8), { rot: [0, Math.PI / 8, 0], color: 0xa8a294 });
  kit.add('stone', lathe(THREE, [[50, 4], [48, 7], [0, 7]], 8), { rot: [0, Math.PI / 8, 0], color: 0xb4aea0 });
  let y = 11;
  for (let i = 0; i < stories; i++) {
    const r = lerp(28, 13, i / (stories - 1));
    const apothem = r * Math.cos(Math.PI / 8);
    kit.add('plaster', new THREE.CylinderGeometry(r, r, 22, 8), { at: [0, y + 11, 0], rot: [0, Math.PI / 8, 0], color: 0xa83a2a });
    kit.add('stone', new THREE.CylinderGeometry(r + 2.4, r + 2.4, 2.4, 8), { at: [0, y + 1.2, 0], rot: [0, Math.PI / 8, 0], color: 0xa8a294 });
    // 拱窗（四面亮燈）
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU;
      kit.add(night && k % 2 === 0 ? 'glow' : 'glass', pane(THREE, 0, 0, r * 0.4, 13, true), { at: [Math.sin(a) * (apothem + 0.3), y + 5, Math.cos(a) * (apothem + 0.3)], rot: [0, a, 0], color: night ? 0xffc56a : 0x5c7a92 });
      if (fine) bracket(kit, Math.sin(a + Math.PI / 8) * (r + 0.5), y + 21, Math.cos(a + Math.PI / 8) * (r + 0.5), a + Math.PI / 8, 0xb83a2a);
    }
    curvedRoof(kit, polyRing(8, r + 14, 0.5, Math.PI / 8), { y: y + 24, rise: 11, lift: 7, rows: 3, cut: 3, color: i % 2 ? 0x2f6f5c : 0x357a68, skirtColor: 0x8a2a1c });
    // 陽台欄杆與角燈
    for (let k = 0; k < 8; k++) {
      const a = ((k + 0.5) / 8) * TAU;
      const edge = r + 5;
      kit.box('wood', [1, 5, 1], [Math.sin(a) * edge, y + 2.4, Math.cos(a) * edge], 0xb83a2a);
      const far = r + 13;
      kit.add('glow', new THREE.OctahedronGeometry(1.9, 0), { at: [Math.sin(a - Math.PI / 8) * far, y + 25, Math.cos(a - Math.PI / 8) * far], color: 0xff5a30 });
    }
    y += 29;
  }
  // 塔剎：相輪與寶珠
  kit.cyl('wood', 1.6, 2, 12, 6, [0, y - 2, 0], 0x8a2a1c);
  for (let i = 0; i < 6; i++) kit.cyl('tile', 6 - i * 0.8, 6 - i * 0.8, 1.6, 8, [0, y + 8 + i * 3.4, 0], 0xd9a93a);
  kit.add('tile', new THREE.SphereGeometry(3, 7, 5), { at: [0, y + 30, 0], color: 0xe8c04a });
  kit.cyl('tile', 0.4, 0.8, 12, 4, [0, y + 31, 0], 0xd9a93a);
  return kit;
}

/** 池塘上的六角涼亭：石基座、六根紅柱、美人靠、額枋、翹角瓦頂與吊燈 */
export function pavilionKit(THREE, { fine = true } = {}) {
  const kit = new Kit(THREE);
  kit.add('stone', lathe(THREE, [[31, -6], [29, 0], [27, 5], [0, 5]], 6), { color: 0xaaa498 });
  kit.add('stone', lathe(THREE, [[27, 5], [26, 7], [0, 7]], 6), { color: 0xb4aea0 });
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) / 6) * TAU;
    const b = ((i + 1.5) / 6) * TAU;
    const [x, z] = [Math.cos(a) * 21, Math.sin(a) * 21];
    kit.cyl('wood', 1.7, 2, 30, 8, [x, 7, z], 0xb83a2a);
    const [x2, z2] = [Math.cos(b) * 21, Math.sin(b) * 21];
    const turn = Math.atan2(x2 - x, z2 - z);
    const len = Math.hypot(x2 - x, z2 - z);
    kit.box('wood', [2.6, 3.4, len], [(x + x2) / 2, 33, (z + z2) / 2], 0xb83a2a, { rot: [0, turn, 0] });
    kit.box('wood', [2.8, 0.8, len], [(x + x2) / 2, 36.4, (z + z2) / 2], 0xe6b84a, { rot: [0, turn, 0] });
    if (i !== 3) {
      // 美人靠：座板與外傾的靠背（正面的一段留作入口）
      kit.box('wood', [3.4, 1.2, len - 3], [(x + x2) / 2, 12, (z + z2) / 2], 0x8a2a1c, { rot: [0, turn, 0] });
      kit.box('wood', [1, 5, len - 3], [(x + x2) / 2 + Math.cos(turn) * -1.4 * 0, 14, (z + z2) / 2], 0x8a2a1c, { rot: [0, turn, 0.12] });
    }
    if (fine) bracket(kit, x, 36.4, z, turn + Math.PI / 2, 0xb83a2a);
  }
  curvedRoof(kit, polyRing(6, 38, 0.06, Math.PI / 6), { y: 38, rise: 15, lift: 9, rows: 3, cut: 4, color: 0x2f6f5c, skirtColor: 0x8a2a1c });
  kit.add('tile', lathe(THREE, [[0.6, 0], [2.4, 2], [1.2, 5], [2.6, 8], [0.4, 12], [0, 14]], 6), { at: [0, 52, 0], color: 0xd9a93a });
  kit.cyl('wood', 0.3, 0.3, 6, 3, [0, 31, 0], 0x4a2c1c);
  kit.add('glow', new THREE.SphereGeometry(3, 7, 5), { at: [0, 29, 0], scale: [1, 1.3, 1], color: 0xff4a2a });
  return kit;
}
