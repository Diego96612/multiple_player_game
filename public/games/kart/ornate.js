// 華麗的建築和裝飾：弧形屋頂、洋蔥頂、尖塔、拱窗、捲飾、花瓣
// 全部由旋轉曲線（lathe）和弧線輪廓組成，避免方盒子和圓球
import { block, mergeParts } from './models.js';
import { fbm, lerp, rand } from './terrain.js';

const GOLD = 0xf0c765;
const TAU = Math.PI * 2;

/** 把 [半徑, 高度] 的曲線繞一圈；由下往上寫，面才會朝外 */
export function lathe(THREE, line, seg = 12, from = 0, sweep = TAU) {
  return new THREE.LatheGeometry(line.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.001), y)), seg, from, sweep);
}

const ONION = [[0.8, 0], [0.98, 0.14], [1, 0.28], [0.8, 0.48], [0.42, 0.66], [0.14, 0.82], [0.05, 0.92], [0, 1]];
const SPIRE = [[1.24, 0], [0.84, 0.1], [0.5, 0.34], [0.22, 0.68], [0, 1]];
const FINIAL = [[0.1, 0], [0.1, 0.24], [0.34, 0.36], [0.1, 0.5], [0.2, 0.6], [0.05, 0.72], [0, 1]];
const sized = (line, r, h) => line.map(([a, b]) => [a * r, b * h]);

/** 屋頂加上金色頂飾 */
function crown(THREE, line, { r, h, y, x = 0, z = 0, color, seg = 10, tip = h * 0.34 }) {
  return [
    { geo: lathe(THREE, sized(line, r, h), seg), at: [x, y, z], color },
    { geo: lathe(THREE, sized(FINIAL, tip * 0.42, tip), 6), at: [x, y + h * 0.95, z], color: GOLD },
  ];
}

/** 尖拱形的薄片，底邊中點在原點，面朝 +z */
function archFace(THREE, w, h) {
  const x = w / 2;
  const s = new THREE.Shape();
  s.moveTo(-x, 0);
  s.lineTo(x, 0);
  s.lineTo(x, h * 0.55);
  s.quadraticCurveTo(x, h * 0.84, 0, h);
  s.quadraticCurveTo(-x, h * 0.84, -x, h * 0.55);
  return new THREE.ShapeGeometry(s, 3);
}

/** 有框的拱窗或拱門；turn 是面朝的方向，out 是離中心多遠 */
function opening(THREE, { w, h, y, out, turn = 0, side = 0, x = 0, z = 0, glass = 0x35566e, trim = 0xfff3d6 }) {
  const at = (d) => [x + Math.sin(turn) * (out + d) + Math.cos(turn) * side, y, z + Math.cos(turn) * (out + d) - Math.sin(turn) * side];
  return [
    { geo: archFace(THREE, w * 1.42, h * 1.2), at: [at(0.4)[0], y - h * 0.07, at(0.4)[2]], rot: [0, turn, 0], color: trim },
    { geo: archFace(THREE, w, h), at: at(0.9), rot: [0, turn, 0], color: glass },
  ];
}

/** 斜面往內凹、屋簷往外翹的屋頂，屋脊沿著 z */
function swoopRoof(THREE, w, h, d) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 3.4);
  s.quadraticCurveTo(-w * 0.17, h * 0.1, 0, h);
  s.quadraticCurveTo(w * 0.17, h * 0.1, w / 2, 3.4);
  s.lineTo(w * 0.42, 0);
  s.lineTo(-w * 0.42, 0);
  return new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 5 }).translate(0, 0, -d / 2);
}

/** 渦卷捲飾，從原點往外捲，躺在 xy 平面 */
export function scroll(THREE, size, thick = size * 0.1, seg = 14) {
  const line = Array.from({ length: seg + 1 }, (_, i) => {
    const k = i / seg;
    const a = k * TAU * 1.2;
    const r = size * (1 - k * 0.8) * 0.5;
    return new THREE.Vector3(size * 0.5 - Math.cos(a) * r, Math.sin(a) * r, 0);
  });
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line), seg, thick, 4);
}

/** 圓塔：塔身、腰線、拱窗、屋頂 */
function turret(THREE, { x = 0, z = 0, y = 0, r, h, wall, roof, onion = false, seg = 10, windows = 3, trim = 0xfff3d6, glass }) {
  const parts = [
    { geo: lathe(THREE, [[r * 1.14, 0], [r, h * 0.08], [r * 0.92, h * 0.5], [r * 0.95, h * 0.84], [r * 1.24, h * 0.96], [r * 1.24, h]], seg), at: [x, y, z], color: wall },
    { geo: lathe(THREE, [[r * 1.24, 0], [r * 1.34, 1.2], [r * 1.24, 2.4], [0, 2.4]], seg), at: [x, y + h, z], color: trim },
    ...crown(THREE, onion ? ONION : SPIRE, { r: r * (onion ? 1.24 : 1.2), h: r * (onion ? 2.5 : 3), y: y + h + 1.6, x, z, color: roof, seg }),
  ];
  for (let i = 0; i < windows; i++) parts.push(...opening(THREE, { w: r * 0.46, h: h * 0.26, y: y + h * 0.5, out: r * 0.96, turn: (i / windows) * TAU, x, z, trim, glass }));
  return parts;
}

/** 花瓣形薄片：寬 w、長 h，往外彎 curl */
function petal(THREE, w, h, curl = 0.3, [across, along] = [4, 6]) {
  const g = new THREE.PlaneGeometry(1, 1, across, along);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) + 0.5;
    const wide = Math.sin(Math.min(1, t * 0.94 + 0.06) ** 0.8 * Math.PI) * 0.94 + 0.02;
    const x = p.getX(i) * wide * w;
    p.setXYZ(i, x, t * h, t * t * h * curl - ((x / w) ** 2) * w * 0.5);
  }
  g.computeVertexNormals();
  return g;
}

/** 兩面都看得到的薄片 */
const bothSides = (part) => {
  const back = part.geo.clone();
  const { index } = back;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    index.setX(i, index.getX(i + 1));
    index.setX(i + 1, a);
  }
  back.computeVertexNormals();
  return [part, { ...part, geo: back }];
};

/** 每個角都往上翹的多角屋頂，底部在 y = 0 */
export function polyRoof(THREE, sides, r, h, lift = 5, top = 0.06, rows = 4) {
  const cut = 4;
  const pos = [];
  const idx = [];
  for (let s = 0; s < sides; s++) {
    const [a, b] = [s, s + 1].map((k) => ((k + 0.5) / sides) * TAU);
    for (let row = 0; row <= rows; row++) {
      const t = row / rows;
      const size = r * lerp(1, top, t);
      for (let c = 0; c <= cut; c++) {
        const f = c / cut;
        const edge = Math.abs(f * 2 - 1) ** 3;
        const flare = 1 + edge * 0.07 * (1 - t) ** 2;
        pos.push(lerp(Math.cos(a), Math.cos(b), f) * size * flare, h * t ** 1.55 + lift * edge * (1 - t) ** 2, lerp(Math.sin(a), Math.sin(b), f) * size * flare);
        if (row < rows && c < cut) {
          const i = s * (rows + 1) * (cut + 1) + row * (cut + 1) + c;
          idx.push(i, i + cut + 1, i + 1, i + 1, i + cut + 1, i + cut + 2);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---------- 海灣 ----------

/** 海邊別墅，三種樣式 */
export function villa(THREE, style = 0) {
  const wall = 0xffffff;
  const roof = [0xd9603f, 0x2f8f96, 0xe08a3a][style % 3];
  if (style % 3 === 1) {
    // 圓頂別墅，兩側有小塔
    const parts = [
      { geo: lathe(THREE, [[18, 0], [16.4, 3], [16, 22], [18.4, 25], [18.4, 27], [0, 27]], 14), color: wall },
      ...crown(THREE, ONION, { r: 16.4, h: 27, y: 26, color: roof, seg: 14 }),
      ...turret(THREE, { x: -17, z: -3, r: 6, h: 25, wall, roof, onion: true, seg: 8, windows: 2 }),
      ...turret(THREE, { x: 17, z: -3, r: 6, h: 25, wall, roof, onion: true, seg: 8, windows: 2 }),
      ...opening(THREE, { w: 7, h: 16, y: 1, out: 17, glass: 0x7a5030 }),
    ];
    for (const a of [-0.75, 0.75, 2.4, Math.PI, 3.9]) parts.push(...opening(THREE, { w: 5, h: 12, y: 9, out: 16.1, turn: a }));
    return mergeParts(THREE, parts);
  }
  const tall = style % 3 === 2;
  const parts = [
    { geo: block(THREE, 34, tall ? 38 : 26, 26), color: wall },
    { geo: block(THREE, 37, 2.4, 29), at: [0, tall ? 36 : 24, 0], color: 0xffe9b8 },
    { geo: swoopRoof(THREE, 48, 23, 32), at: [0, tall ? 38 : 26, 0], color: roof },
    ...turret(THREE, { x: 15, z: 11, r: 7.6, h: tall ? 34 : 42, wall, roof, seg: 9, onion: tall }),
    { geo: scroll(THREE, 9, 0.9), at: [-19, tall ? 41 : 29, 16.6], color: GOLD },
    { geo: scroll(THREE, 9, 0.9), at: [19, tall ? 41 : 29, 16.6], rot: [0, Math.PI, 0], color: GOLD },
    ...opening(THREE, { w: 7, h: 16, y: 0.6, out: 13, side: -3, glass: 0x7a5030 }),
    ...opening(THREE, { w: 6, h: 9, y: tall ? 40 : 28, out: 15.8 }),
  ];
  for (const f of tall ? [9, 24] : [9]) {
    parts.push(...opening(THREE, { w: 4.6, h: 10, y: f, out: 13, side: -12 }));
    for (const s of [-7, 7]) parts.push(...opening(THREE, { w: 5, h: 11, y: f, out: 13, turn: Math.PI, side: s }), ...opening(THREE, { w: 5, h: 11, y: f, out: 17, turn: -Math.PI / 2, side: s * 0.8 }));
  }
  return mergeParts(THREE, parts);
}

/** 有放射狀摺痕的扇貝 */
function shell(THREE, size, a, b) {
  const lobes = 9;
  const parts = [];
  for (let i = 0; i < lobes; i++) {
    const at = lerp(-1.25, 1.25, i / (lobes - 1));
    parts.push(...bothSides({ geo: petal(THREE, size * 0.34, size * (1 - Math.abs(at) * 0.22), 0.12, [2, 4]), rot: [0, 0, at], color: i % 2 ? a : b }));
  }
  return parts;
}

/** 海灘小店：扇貝招牌、波浪遮陽棚 */
export function shellShop(THREE) {
  const parts = [
    { geo: block(THREE, 38, 24, 26, 8), color: 0xffffff },
    { geo: block(THREE, 43, 3, 31, 10), at: [0, 23, 0], color: 0xffe9b8 },
    ...shell(THREE, 24, 0xff9a8a, 0xfff0e0).map((p) => ({ ...p, at: [0, 25, 9] })),
    { geo: archFace(THREE, 27, 14), at: [0, 9, 13.4], color: 0x33424c },
    { geo: block(THREE, 30, 2, 8, 3), at: [0, 7.6, 15], color: 0xb98a5a },
    ...turret(THREE, { x: -16, z: -8, r: 5, h: 31, wall: 0xffffff, roof: 0x2f8f96, onion: true, seg: 8, windows: 2 }),
    ...turret(THREE, { x: 16, z: -8, r: 5, h: 31, wall: 0xffffff, roof: 0x2f8f96, onion: true, seg: 8, windows: 2 }),
  ];
  // 每一格都是一片往下垂的圓弧
  for (let i = 0; i < 7; i++) parts.push({ geo: lathe(THREE, [[3.4, -4], [3.1, 0], [0, 7]], 4, -Math.PI / 2, Math.PI), at: [-17.4 + i * 5.8, 20, 13], scale: [1, 1, 3.4], color: i % 2 ? 0xe8503a : 0xfdf6e8 });
  return mergeParts(THREE, parts);
}

/** 沙灘傘：帳篷般的弧線、垂墜的花邊，旁邊有躺椅 */
export function frillParasol(THREE, a, b) {
  const parts = [{ geo: lathe(THREE, [[1.4, 0], [0.5, 2], [0.5, 26]], 5), color: 0xe9e4d8 }];
  for (let i = 0; i < 8; i++) {
    parts.push({ geo: lathe(THREE, [[14.6, -3.4], [15.6, 0], [8, 3.4], [2.4, 7.6], [0, 11]], 1, (i / 8) * TAU, TAU / 8), at: [0, 23, 0], color: i % 2 ? a : b });
  }
  parts.push({ geo: lathe(THREE, sized(FINIAL, 1.8, 5), 5), at: [0, 33, 0], color: GOLD });
  for (const z of [-10, 10]) {
    const g = new THREE.PlaneGeometry(20, 6, 7, 1).rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, 3.6 + Math.sin((p.getX(i) + 4) * 0.28) * 1.2 + Math.max(0, -p.getX(i) - 3) * 0.75);
    g.computeVertexNormals();
    parts.push(...bothSides({ geo: g, at: [0, 0, z], color: 0xf7f3ea }));
  }
  return mergeParts(THREE, parts);
}

/** 燈塔：螺旋條紋、雕花陽台、洋蔥頂 */
export function spiralLighthouse(THREE) {
  const rows = 26;
  const line = Array.from({ length: rows + 1 }, (_, i) => {
    const k = i / rows;
    return [lerp(17, 8.6, k ** 0.7) + Math.max(0, k - 0.93) * 60, k * 122];
  });
  const body = lathe(THREE, line, 20).toNonIndexed();
  const p = body.attributes.position;
  const col = [];
  const on = new THREE.Color(0xd2412f);
  const off = new THREE.Color(0xf9f5ea);
  for (let i = 0; i < p.count; i += 3) {
    const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3;
    const y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3;
    const z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
    const c = (((Math.atan2(z, x) / TAU) * 2 + y / 46) % 1 + 1) % 1 < 0.5 ? on : off;
    for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b);
  }
  body.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const parts = [
    { geo: lathe(THREE, [[27, 0], [25, 5], [20, 8], [18, 13], [0, 13]], 20), color: 0xe6dcc4 },
    { geo: body, at: [0, 10, 0] },
    { geo: lathe(THREE, [[12, 0], [17, 3], [17, 5], [0, 5]], 20), at: [0, 130, 0], color: 0x2c4a60 },
    { geo: lathe(THREE, [[7, 0], [8, 8], [7, 17]], 12), at: [0, 134, 0], color: 0xfff2b0 },
    ...crown(THREE, ONION, { r: 11, h: 21, y: 150, color: 0xd2412f, seg: 16 }),
    ...opening(THREE, { w: 9, h: 20, y: 11, out: 17, glass: 0x51361f, trim: GOLD }),
  ];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU;
    parts.push({ geo: lathe(THREE, [[0.8, 0], [1.3, 2.4], [0.5, 4.4], [0.9, 8]], 5), at: [Math.cos(a) * 15.6, 135, Math.sin(a) * 15.6], color: GOLD });
  }
  parts.push({ geo: new THREE.TorusGeometry(15.6, 0.7, 4, 24), at: [0, 143, 0], rot: [Math.PI / 2, 0, 0], color: GOLD });
  for (const [y, a] of [[44, 0.4], [76, 2.2], [104, 4]]) parts.push(...opening(THREE, { w: 4.4, h: 11, y, out: lerp(17, 8.6, ((y - 4) / 122) ** 0.7), turn: a, trim: GOLD }));
  return mergeParts(THREE, parts);
}

/** 懸崖上的海風宮殿 */
export function palace(THREE) {
  const wall = 0xfff4e0;
  const parts = [
    { geo: lathe(THREE, [[92, -40], [88, 0], [80, 5], [80, 9], [0, 9]], 24), color: 0xd9c7a4 },
    { geo: lathe(THREE, [[44, 0], [40, 5], [38, 46], [43, 52], [43, 56], [0, 56]], 24), at: [0, 9, 0], color: wall },
    { geo: lathe(THREE, [[30, 0], [28, 4], [27, 26], [31, 30], [0, 30]], 20), at: [0, 65, 0], color: wall },
    ...crown(THREE, ONION, { r: 28, h: 56, y: 94, color: 0x2a9d9a, seg: 22 }),
  ];
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) / 6) * TAU;
    parts.push(...turret(THREE, { x: Math.cos(a) * 60, z: Math.sin(a) * 60, y: 7, r: 10, h: i % 2 ? 62 : 82, wall, roof: i % 2 ? 0xe07a4a : 0x2a9d9a, onion: i % 2 === 0, seg: 12, windows: 4, trim: GOLD }));
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    parts.push(...opening(THREE, { w: 11, h: 34, y: 14, out: 39.4, turn: a, glass: 0x2f5f78, trim: GOLD }));
    parts.push(...opening(THREE, { w: 6, h: 17, y: 71, out: 27.6, turn: a + 0.26, glass: 0xffd98a, trim: GOLD }));
    parts.push({ geo: scroll(THREE, 12, 1.1, 10), at: [Math.cos(a) * 41, 60, Math.sin(a) * 41], rot: [0, -a, 0], color: GOLD });
  }
  return mergeParts(THREE, parts);
}

// ---------- 森林 ----------

/** 童話木屋：大弧度屋頂、圓塔、透光的拱窗 */
export function storyCabin(THREE) {
  const glass = 0xffd98a;
  const wood = 0x8a5a36;
  const parts = [
    { geo: block(THREE, 54, 5, 46, 10), at: [0, -2, 0], color: 0x8d8a84 },
    { geo: block(THREE, 44, 25, 34, 7), at: [0, 2, 0], color: 0xe9d3a8 },
    { geo: swoopRoof(THREE, 68, 40, 46), at: [0, 25, 0], color: 0x9a4632 },
    { geo: swoopRoof(THREE, 26, 19, 30), at: [-10, 31, 14], color: 0xb35a3c },
    ...turret(THREE, { x: 21, z: 13, r: 9.5, h: 48, wall: 0xe9d3a8, roof: 0x3f7a6a, seg: 11, windows: 4, trim: wood, glass }),
    ...opening(THREE, { w: 10, h: 20, y: 3, out: 17, side: 2, glass: 0x5a3820, trim: wood }),
    ...opening(THREE, { w: 7, h: 13, y: 9, out: 17, side: -13, glass, trim: wood }),
    ...opening(THREE, { w: 7, h: 12, y: 32, out: 29, side: -10, glass, trim: wood }),
    { geo: lathe(THREE, [[4.6, 0], [3.4, 6], [3.8, 24], [5.6, 28], [4.4, 32]], 8), at: [-17, 34, -9], color: 0x9a958a },
  ];
  for (const s of [-10, 10]) parts.push(...opening(THREE, { w: 7, h: 13, y: 9, out: 17, turn: Math.PI, side: s, glass, trim: wood }), ...opening(THREE, { w: 7, h: 13, y: 9, out: 22, turn: -Math.PI / 2, side: s * 0.7, glass, trim: wood }));
  for (const s of [-1, 1]) parts.push({ geo: scroll(THREE, 13, 1.4), at: [s * 33, 29.5, 23.4], rot: [0, s > 0 ? Math.PI : 0, 0], color: wood });
  return mergeParts(THREE, parts);
}

/** 節慶帳篷：條紋、花邊、三角旗 */
export function festivalTent(THREE, color) {
  const parts = [];
  for (let i = 0; i < 12; i++) {
    const wedge = [(i / 12) * TAU, TAU / 12];
    parts.push({ geo: lathe(THREE, [[17, 0], [16, 15]], 1, ...wedge), color: i % 2 ? color : 0xfff3dc });
    parts.push({ geo: lathe(THREE, [[18, -3.4], [20, 0], [10, 5], [3, 14], [0, 21]], 1, ...wedge), at: [0, 15, 0], color: i % 2 ? 0xfff3dc : color });
  }
  parts.push(
    { geo: lathe(THREE, sized(FINIAL, 2.2, 13), 6), at: [0, 35, 0], color: GOLD },
    ...bothSides({ geo: petal(THREE, 5, 13, 0.1), at: [0, 45, 0], rot: [0, 0, -Math.PI / 2], color }),
    { geo: archFace(THREE, 9, 14), at: [0, 0, 17.2], color: 0x33302c },
  );
  return mergeParts(THREE, parts);
}

/** 風車：收腰的塔身、洋蔥頂；葉片是四片花瓣 */
export function petalMill(THREE) {
  const body = mergeParts(THREE, [
    { geo: lathe(THREE, [[25, 0], [22, 6], [15, 34], [12.6, 60], [17, 68], [17, 71], [0, 71]], 14), color: 0xf6ecd8 },
    ...crown(THREE, ONION, { r: 15, h: 27, y: 70, color: 0xb0503a, seg: 14 }),
    { geo: lathe(THREE, [[2.6, 0], [1.8, 12], [3.4, 16], [0, 19]], 8), at: [0, 74, 9], rot: [Math.PI / 2, 0, 0], color: GOLD },
    ...opening(THREE, { w: 11, h: 21, y: 1, out: 23, glass: 0x6a4326, trim: 0xb0503a }),
    ...opening(THREE, { w: 6, h: 13, y: 38, out: 14.6, glass: 0xffd98a, trim: 0xb0503a }),
    { geo: lathe(THREE, [[24, 0], [28, 2], [27, 5], [18, 5]], 14), at: [0, 25, 0], color: 0x9a6a42 },
  ]);
  const parts = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU;
    const at = (r) => [-Math.sin(a) * r, Math.cos(a) * r, 0];
    parts.push({ geo: lathe(THREE, [[1.3, 0], [0.6, 56]], 5), rot: [0, 0, a], color: 0x6a4a30 });
    parts.push(...bothSides({ geo: petal(THREE, 20, 48, 0.08), at: at(9), rot: [0, 0, a], color: i % 2 ? 0xfdf6e8 : 0xf5c8a0 }));
    parts.push(...bothSides({ geo: petal(THREE, 9, 30, 0.08), at: [...at(16).slice(0, 2), 1], rot: [0, 0, a], color: 0xd9603f }));
  }
  return { body, sails: mergeParts(THREE, parts) };
}

/** 巨大蘑菇：鐘形、捲邊、有斑點，旁邊帶兩朵小的 */
export function bellMushroom(THREE, color = 0xff6b57) {
  const parts = [];
  const one = (x, z, s, lean) => {
    const at = (y) => [x + lean * y * s, y * s, z];
    parts.push(
      { geo: lathe(THREE, [[7.4, 0], [4.4, 7], [3.6, 20], [5, 33]], 8), at: [x, 0, z], rot: [0, 0, -lean], scale: s, color: 0xf6ead2 },
      { geo: lathe(THREE, [[4, 7], [15, 2.4], [22, -3], [25.6, 0], [23, 6], [14, 16], [6, 25], [0, 32]], 14), at: at(27), rot: [0, 0, -lean], scale: s, color },
    );
    for (let i = 0; i < 6; i++) {
      const a = i * 2.4;
      const k = i % 2;
      parts.push({ geo: lathe(THREE, [[2.6, 0], [1.8, 1.2], [0, 1.6]], 6), at: [at(27)[0] + Math.cos(a) * (k ? 11 : 19) * s, at(27)[1] + (k ? 19 : 10.4) * s, z + Math.sin(a) * (k ? 11 : 19) * s], rot: [Math.sin(a) * 0.8, 0, -Math.cos(a) * 0.8], scale: s, color: 0xfff8e2 });
    }
  };
  one(0, 0, 1, 0.05);
  one(20, 9, 0.46, 0.2);
  one(-17, 12, 0.34, -0.24);
  return mergeParts(THREE, parts);
}

/** 森林中央的千年樹屋：盤根、層層疊疊的樹冠 */
export function greatTree(THREE, fine = true) {
  const parts = [{ geo: lathe(THREE, [[34, 0], [21, 10], [15, 34], [13, 80], [16, 120], [23, 146]], 16), color: 0x7a5638, shade: (x, y, z) => 0.78 + Math.sin(Math.atan2(z, x) * 8 + y * 0.05) * 0.2 }];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU + rand(i, 902) * 0.4;
    const far = 52 + rand(i, 903) * 26;
    const root = new THREE.CatmullRomCurve3([[14, 30], [28, 9], [far * 0.75, 3], [far, -7]].map(([r, y], k) => new THREE.Vector3(Math.cos(a + k * 0.12) * r, y, Math.sin(a + k * 0.12) * r)));
    parts.push({ geo: new THREE.TubeGeometry(root, 9, 5, 5), color: 0x6d4c32 });
  }
  // 樹冠像一層層雲：邊緣起伏、中間隆起
  const tiers = [[0, 128, 0, 92], [-40, 150, 24, 60], [44, 156, -18, 62], [6, 172, 34, 56], [0, 190, -10, 62], [-8, 220, 4, 38]];
  tiers.forEach(([x, y, z, r], t) => {
    const g = lathe(THREE, [[r * 0.2, -r * 0.08], [r * 0.78, -r * 0.13], [r, 0], [r * 0.86, r * 0.19], [r * 0.5, r * 0.36], [0, r * 0.44]], fine ? 30 : 18);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const a = Math.atan2(p.getZ(i), p.getX(i));
      const k = 1 + Math.sin(a * 7 + t) * 0.08 + Math.sin(a * 3 + t * 2) * 0.07;
      p.setXYZ(i, p.getX(i) * k, p.getY(i) + Math.sin(a * 7 + t) * r * 0.03, p.getZ(i) * k);
    }
    g.computeVertexNormals();
    parts.push({ geo: g, at: [x, y, z], color: [0xd98a2f, 0xe8a83c, 0xc9682c][t % 3], shade: (px, py, pz) => 0.7 + fbm(px / 9 + 9, py / 9 + pz / 9 + 9, 2, 5) * 0.6 });
  });
  // 繞著樹幹往上的樹屋
  for (let i = 0; i < 4; i++) {
    const a = i * 1.7 + 0.4;
    parts.push(...turret(THREE, { x: Math.cos(a) * 24, z: Math.sin(a) * 24, y: 26 + i * 24, r: 9, h: 18, wall: 0xf0dcb2, roof: [0xb0503a, 0x3f7a6a, 0x7a5fa8, 0xb0503a][i], seg: 10, windows: 4, trim: 0x8a5a36, glass: 0xffd98a }));
    parts.push({ geo: lathe(THREE, [[2, -14], [13, -1.4], [13.6, 0.6], [0, 0.6]], 10), at: [Math.cos(a) * 24, 26 + i * 24, Math.sin(a) * 24], color: 0x7a5030 });
  }
  return mergeParts(THREE, parts);
}

/** 樹屋周圍的燈泡（用發光材質畫） */
export function greatTreeLights(THREE) {
  const parts = [];
  for (let i = 0; i < 90; i++) {
    const a = i * 0.36;
    const y = 12 + i * 1.3;
    const r = 20 + Math.max(0, 26 - y) * 0.7;
    parts.push({ geo: new THREE.OctahedronGeometry(1.7), at: [Math.cos(a) * r, y, Math.sin(a) * r], color: i % 3 ? 0xffe08a : 0xffb35a });
  }
  for (let i = 0; i < 40; i++) {
    const a = i * 2.4;
    const r = 34 + rand(i, 905) * 46;
    const drop = 12 + rand(i, 906) * 26;
    parts.push({ geo: lathe(THREE, [[0, -4], [2.6, 0], [1.6, 4], [0, 5]], 5), at: [Math.cos(a) * r, 116 - drop, Math.sin(a) * r], color: 0xffd070 });
    parts.push({ geo: new THREE.CylinderGeometry(0.25, 0.25, drop, 3), at: [Math.cos(a) * r, 120 - drop / 2, Math.sin(a) * r], color: 0x8a6a3a });
  }
  return mergeParts(THREE, parts);
}

// ---------- 霓虹 ----------

/** 一段大樓外牆：sides 邊形、可以上窄下寬和扭轉；窗戶貼圖依實際大小重複 */
function facadeRing(THREE, sides, r0, r1, h, twist, id) {
  const rows = twist ? 6 : 1;
  const g = new THREE.CylinderGeometry(r1, r0, h, sides, rows, true);
  const { position: p, uv } = g.attributes;
  const shift = [Math.floor(rand(id, 71) * 8) / 8, Math.floor(rand(id, 72) * 16) / 16];
  const wide = Math.max(sides, Math.round((TAU * r0) / 11 / sides) * sides);
  for (let i = 0; i < p.count; i++) {
    const a = twist * uv.getY(i) + Math.PI / sides;
    const x = p.getX(i);
    const z = p.getZ(i);
    p.setXYZ(i, x * Math.cos(a) - z * Math.sin(a), p.getY(i), x * Math.sin(a) + z * Math.cos(a));
    uv.setXY(i, (uv.getX(i) * wide) / 8 + shift[0], (uv.getY(i) * Math.max(1, Math.round(h / 12))) / 16 + shift[1]);
  }
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

const plain = (geo) => {
  geo.attributes.uv.array.fill(0.01);
  return geo;
};

/**
 * 夜城大樓：層層內縮、扭轉或收腰的塔樓，頂端有冠飾和尖針
 * @returns {{walls:any, trims:any}} 外牆（有窗戶貼圖）和霓虹線條（發光）
 */
export function towers(THREE, list, colors) {
  const walls = [];
  const trims = [];
  for (const b of list) {
    const base = b.w / 2 / Math.cos(Math.PI / 8);
    const kind = b.sign ? 0 : b.id % 4;
    if (b.plain) {
      // 手機上的遠景：只有一段收腰的外牆加尖頂
      const g = facadeRing(THREE, 6, base, base * 0.7, b.h, 0, b.id);
      walls.push({ geo: g, at: [b.x, b.h / 2, b.z], color: b.color }, { geo: plain(lathe(THREE, [[base * 0.74, 0], [base * 0.3, base * 0.5], [0, base * 1.5]], 6)), at: [b.x, b.h, b.z], color: b.color });
      continue;
    }
    const color = colors[Math.floor(rand(b.id, 711) * colors.length)];
    const add = (geo, y) => walls.push({ geo, at: [b.x, y, b.z], color: b.color });
    const band = (r, y, sides = 8) => trims.push({ geo: new THREE.CylinderGeometry(r, r, 2, sides, 1, true), at: [b.x, y, b.z], rot: [0, Math.PI / sides, 0], color });
    let r = base;
    let y = 0;
    if (kind === 1) {
      // 扭轉塔
      add(facadeRing(THREE, 6, base, base * 0.66, b.h, 1.3, b.id), b.h / 2);
      r = base * 0.66;
      y = b.h;
    } else {
      const steps = kind === 2 ? [[0.3, 1, 0.8], [0.45, 0.8, 0.86], [0.25, 0.86, 0.62]] : [[0.56, 1, 0.97], [0.28, 0.76, 0.73], [0.16, 0.54, 0.5]];
      for (const [part, lo, hi] of steps) {
        const h = b.h * part;
        add(facadeRing(THREE, 8, base * lo, base * hi, h, 0, b.id), y + h / 2);
        y += h;
        r = base * hi;
        add(plain(lathe(THREE, [[r * 1.05, -1.6], [r * 1.05, 0.6], [0, 0.6]], 8)), y);
        if (kind !== 2 && rand(b.id, 710) < 0.6) band(r * 1.07, y - 0.4);
      }
    }
    // 頂部：洋蔥頂、花冠或尖塔
    const top = kind === 1 || b.id % 3 === 0 ? ONION : SPIRE;
    add(plain(lathe(THREE, sized(top, r * 0.86, r * (top === ONION ? 1.5 : 1.9)), 8)), y);
    band(r * 0.98, y + 1, kind === 1 ? 6 : 8);
    trims.push({ geo: lathe(THREE, [[1.6, 0], [0.5, 8], [1.7, 11], [0.3, 14], [0, 30]], 4), at: [b.x, y + r * 1.42, b.z], color });
  }
  return { walls: mergeParts(THREE, walls), trims: mergeParts(THREE, trims) };
}

/** 蓮花劇院：三層會發光的花瓣包著圓頂 */
export function lotusHall(THREE) {
  const solid = [
    { geo: lathe(THREE, [[92, 0], [88, 6], [70, 8], [66, 14], [0, 14]], 32), color: 0x33375e },
    { geo: lathe(THREE, [[34, 0], [32, 30], [36, 34], [0, 34]], 20), at: [0, 14, 0], color: 0x4a4f86 },
    ...crown(THREE, ONION, { r: 30, h: 52, y: 47, color: 0x8d6bff, seg: 20 }),
  ];
  const glow = [];
  for (const [n, out, w, h, tilt, color] of [[14, 62, 32, 50, 0.95, 0xc23bd0], [11, 48, 30, 64, 0.62, 0xff5ad8], [8, 36, 28, 74, 0.32, 0xffa3e8]]) {
    for (let i = 0; i < n; i++) {
      const a = ((i + (n % 2) * 0.5) / n) * TAU;
      const g = petal(THREE, w, h, 0.16).rotateX(tilt).rotateY(a);
      glow.push(...bothSides({ geo: g, at: [Math.sin(a) * out, 12, Math.cos(a) * out], color, shade: (x, y) => 0.24 + Math.min(1, (y - 10) / h) * 0.72 }));
    }
  }
  for (const [r, y, c] of [[91, 6, 0x30f2ff], [69, 13, 0xffc24d], [34, 47, 0x30f2ff]]) glow.push({ geo: new THREE.TorusGeometry(r, 1.3, 5, 48), at: [0, y, 0], rot: [Math.PI / 2, 0, 0], color: c });
  return { solid: mergeParts(THREE, solid), glow: mergeParts(THREE, glow) };
}

/** 流線型電車，長 70，頭朝 +x */
export function streamCar(THREE) {
  const line = (r) => [[0, -35.6], [r * 0.5, -34], [r * 0.9, -30], [r, -22], [r, 22], [r * 0.9, 30], [r * 0.5, 34], [0, 35.6]];
  return mergeParts(THREE, [
    { geo: lathe(THREE, line(11), 14), at: [0, 14, 0], rot: [0, 0, -Math.PI / 2], color: 0xe8ecf8 },
    { geo: lathe(THREE, [[11.4, -24], [11.4, 24]], 14, Math.PI * 0.2, Math.PI * 0.26), at: [0, 14, 0], rot: [0, 0, -Math.PI / 2], color: 0x59f0ff },
    { geo: lathe(THREE, [[11.4, -24], [11.4, 24]], 14, -Math.PI * 0.46, Math.PI * 0.26), at: [0, 14, 0], rot: [0, 0, -Math.PI / 2], color: 0x59f0ff },
    ...bothSides({ geo: petal(THREE, 9, 60, 0), at: [-30, 25.6, 0], rot: [0, 0, -Math.PI / 2], color: 0xff3df5 }),
  ]);
}

// ---------- 山城 ----------

const ridgeHorns = (THREE, w, y, color = GOLD) => [-1, 1].map((s) => ({ geo: scroll(THREE, 9, 1.1, 10), at: [s * (w / 2 + 4), y, 0], rot: [0, s > 0 ? Math.PI : 0, 0], color }));

/** 茶樓：每層都是八角翹簷，有迴廊欄杆；stories 為樓層數 */
export function curvedTeahouse(THREE, stories = 2) {
  const parts = [{ geo: lathe(THREE, [[33, -6], [31, 3], [29, 4], [0, 4]], 8), rot: [0, Math.PI / 8, 0], color: 0x7a736a }];
  for (let i = 0; i < stories; i++) {
    const r = 24 - i * 4.4;
    const y = 4 + i * 29;
    parts.push(
      { geo: lathe(THREE, [[r, 0], [r * 0.96, 11], [r, 22]], 8), at: [0, y, 0], rot: [0, Math.PI / 8, 0], color: i % 2 ? 0x8a3626 : 0x9a4630 },
      { geo: polyRoof(THREE, 8, r + 13, 13, 8, 0.4, 3), at: [0, y + 19, 0], color: i % 2 ? 0x2d6b5c : 0x2f4a5a },
      { geo: lathe(THREE, [[r + 1.6, 0], [r + 3, 1.4], [r + 1.6, 3]], 8), at: [0, y + 17.6, 0], rot: [0, Math.PI / 8, 0], color: GOLD },
      { geo: new THREE.TorusGeometry(r + 4, 0.8, 4, 8), at: [0, y + 6, 0], rot: [Math.PI / 2, 0, Math.PI / 8], color: 0xd8442e },
    );
    for (let k = 0; k < 8; k++) {
      const a = ((k + 0.5) / 8) * TAU;
      parts.push({ geo: lathe(THREE, [[1.5, 0], [0.9, 2], [0.9, 18], [1.8, 20]], 5), at: [Math.cos(a) * (r + 4), y, Math.sin(a) * (r + 4)], color: 0xc8372a });
    }
  }
  const y = 4 + stories * 29;
  parts.push(...crown(THREE, ONION, { r: 8, h: 14, y: y + 1, color: 0x2d6b5c, seg: 8, tip: 11 }));
  return mergeParts(THREE, parts);
}

/** 茶樓透光的拱窗（發光材質） */
export function curvedTeahouseGlow(THREE, stories = 2) {
  const parts = [];
  for (let i = 0; i < stories; i++) {
    const r = (24 - i * 4.4) * Math.cos(Math.PI / 8);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU;
      parts.push({ geo: archFace(THREE, r * 0.46, 14), at: [Math.sin(a) * (r + 0.6), 7 + i * 29, Math.cos(a) * (r + 0.6)], rot: [0, a, 0], color: k % 2 ? 0xffb04a : 0xffcf7a });
    }
  }
  return mergeParts(THREE, parts);
}

/** 八角寶塔 */
export function pagoda(THREE, stories = 7) {
  const parts = [{ geo: lathe(THREE, [[54, -20], [50, 4], [44, 5], [42, 11], [0, 11]], 8), rot: [0, Math.PI / 8, 0], color: 0xa89f90 }];
  let y = 11;
  for (let i = 0; i < stories; i++) {
    const r = lerp(28, 13, i / (stories - 1));
    parts.push(
      { geo: lathe(THREE, [[r, 0], [r * 0.95, 24]], 8), at: [0, y, 0], rot: [0, Math.PI / 8, 0], color: 0xb03a2a },
      { geo: polyRoof(THREE, 8, r + 17, 12, 10, 0.5, 3), at: [0, y + 20, 0], color: i % 2 ? 0x2d6b5c : 0x35786a },
      { geo: lathe(THREE, [[r + 2, 0], [r + 5, 1.6], [r + 2, 3.2]], 8), at: [0, y + 17.6, 0], rot: [0, Math.PI / 8, 0], color: GOLD },
    );
    y += 29;
  }
  parts.push(...crown(THREE, ONION, { r: 11, h: 18, y: y - 1, color: 0x35786a, seg: 8, tip: 34 }));
  return mergeParts(THREE, parts);
}

export function pagodaGlow(THREE, stories = 7) {
  const parts = [];
  for (let i = 0; i < stories; i++) {
    const r = lerp(28, 13, i / (stories - 1)) * Math.cos(Math.PI / 8);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU;
      parts.push({ geo: archFace(THREE, r * 0.42, 14), at: [Math.sin(a) * (r + 0.5), 14 + i * 29, Math.cos(a) * (r + 0.5)], rot: [0, a, 0], color: 0xffc56a });
      const s = (k + 0.5) / 8;
      const far = lerp(28, 13, i / (stories - 1)) + 17;
      parts.push({ geo: lathe(THREE, [[0, -5], [2.6, -2], [2.6, 1], [0, 4]], 5), at: [Math.cos(s * TAU) * far, 33 + i * 29, Math.sin(s * TAU) * far], color: 0xff5a30 });
    }
  }
  return mergeParts(THREE, parts);
}

/** 池塘上的雙層涼亭 */
export function lotusPavilion(THREE) {
  const parts = [{ geo: lathe(THREE, [[30, -4], [28, 3], [26, 5], [0, 5]], 12), color: 0xa89f90 }];
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) / 6) * TAU;
    parts.push({ geo: lathe(THREE, [[2.8, 0], [1.6, 3], [1.5, 28], [3, 32]], 7), at: [Math.cos(a) * 19, 5, Math.sin(a) * 19], color: 0xc8372a });
  }
  parts.push(
    { geo: polyRoof(THREE, 6, 36, 15, 10, 0.34, 4), at: [0, 35, 0], color: 0x35786a },
    { geo: lathe(THREE, [[11, 0], [10, 9]], 6), at: [0, 47, 0], color: 0xb03a2a },
    { geo: polyRoof(THREE, 6, 22, 14, 7, 0.1, 4), at: [0, 55, 0], color: 0x2d6b5c },
    { geo: lathe(THREE, sized(FINIAL, 4.6, 14), 7), at: [0, 67, 0], color: GOLD },
  );
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    parts.push(...bothSides({ geo: petal(THREE, 15, 17, 0.2).rotateX(0.9).rotateY(a), at: [Math.sin(a) * 26, -1, Math.cos(a) * 26], color: i % 2 ? 0xffb3cf : 0xff8fb8 }));
  }
  return mergeParts(THREE, parts);
}

/** 大廟旁加建的鐘鼓樓、屋脊捲龍紋和台階石獅座 */
export function templeWings(THREE) {
  const parts = [];
  for (const s of [-1, 1]) {
    const x = s * 82;
    parts.push(
      { geo: lathe(THREE, [[19, 0], [17, 6], [16, 40]], 8), at: [x, 10, 34], rot: [0, Math.PI / 8, 0], color: 0xa83226 },
      { geo: polyRoof(THREE, 8, 30, 14, 11, 0.4, 4), at: [x, 47, 34], color: 0x35786a },
      { geo: lathe(THREE, [[11, 0], [10, 17]], 8), at: [x, 58, 34], rot: [0, Math.PI / 8, 0], color: 0xa83226 },
      { geo: polyRoof(THREE, 8, 22, 18, 9, 0.08, 4), at: [x, 73, 34], color: 0x2d6b5c },
      { geo: lathe(THREE, sized(FINIAL, 5, 16), 7), at: [x, 89, 34], color: GOLD },
    );
    for (const a of [0, 1, 2, 3]) parts.push(...opening(THREE, { w: 9, h: 22, y: 16, out: 15.6, turn: (a * Math.PI) / 2, x, z: 34, glass: 0xffc56a, trim: GOLD }));
    parts.push({ geo: lathe(THREE, [[7, 0], [5, 3], [5, 9], [7, 12], [4, 16], [5, 22], [0, 29]], 8), at: [s * 32, 6, 88], color: GOLD });
  }
  for (const [w, y] of [[96, 78], [72, 124], [44, 170]]) parts.push(...ridgeHorns(THREE, w, y));
  return mergeParts(THREE, parts);
}

/** 龍燈的一節身體（長度沿 +x）與龍頭 */
export function dragon(THREE) {
  const body = mergeParts(THREE, [
    { geo: lathe(THREE, [[6, -8], [9.4, -3], [9.4, 3], [6, 8]], 9), rot: [0, 0, -Math.PI / 2], color: 0xff5a2a, shade: (x, y) => 0.95 - y * 0.03 },
    { geo: lathe(THREE, [[9.7, -1.2], [10.4, 0], [9.7, 1.2]], 9), rot: [0, 0, -Math.PI / 2], color: 0xffd34d },
    ...bothSides({ geo: petal(THREE, 11, 13, 0), at: [-2, 7, 0], rot: [0, Math.PI / 2, 0.3], color: 0xffd34d }),
  ]);
  const horn = (s) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[2, 10, 5], [-8, 21, 9], [-22, 25, 12], [-30, 34, 15]].map(([x, y, z]) => new THREE.Vector3(x, y, z * s))), 8, 1.7, 5);
  const beard = (s) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[26, 1, 6], [36, 9, 14], [22, 4, 24], [2, -5, 31]].map(([x, y, z]) => new THREE.Vector3(x, y, z * s))), 10, 0.8, 4);
  const head = [
    { geo: lathe(THREE, [[9, -14], [14, -4], [12, 6], [8.4, 18], [9, 25], [4, 31], [0, 32]], 12), rot: [0, 0, -Math.PI / 2], color: 0xff5a2a },
    { geo: lathe(THREE, [[7, 0], [6, 14], [6.4, 20], [0, 25]], 9), at: [2, -9, 0], rot: [0, 0, -Math.PI / 2 - 0.3], color: 0xffb03a },
  ];
  for (const s of [-1, 1]) {
    head.push({ geo: horn(s), color: 0xffe9a8 }, { geo: beard(s), color: 0xffd34d });
    head.push({ geo: lathe(THREE, [[0, -4], [3.6, 0], [0, 4]], 8), at: [9, 9, 8 * s], color: 0xffffff }, { geo: lathe(THREE, [[0, -2.4], [2, 0], [0, 2.4]], 6), at: [11.4, 9.4, 9.4 * s], color: 0x20120c });
    for (let i = 0; i < 4; i++) head.push(...bothSides({ geo: petal(THREE, 9, 24, 0.2), at: [-6, 2 - i * 3, 9 * s], rot: [0, Math.PI / 2, 1.1 + i * 0.3], color: i % 2 ? 0xffd34d : 0xff8a3a }));
  }
  return { body, head: mergeParts(THREE, head) };
}

// ---------- 沿路的裝飾 ----------

/** 橫跨賽道的彩飾，長度沿 z，w 是半寬；light 用發光材質畫 */
export function festoon(THREE, deco, w, fine = true) {
  const solid = [];
  const light = [];
  if (deco === 'water') {
    for (const s of [-1, 1]) {
      solid.push(
        { geo: lathe(THREE, [[5, -8], [4.4, 3], [2, 6], [1.5, 40], [3, 44], [1.3, 48], [1.1, 76], [4, 80]], 7), at: [0, 0, s * w], color: 0xffffff },
        { geo: scroll(THREE, 17, 0.9), at: [0, 60, s * w], rot: [0, (s * Math.PI) / 2, 0], color: GOLD },
      );
      light.push({ geo: lathe(THREE, [[1, 0], [4.6, 4], [3.4, 9], [0, 13]], 7), at: [0, 80, s * w], color: 0xfff0b8 });
    }
    // 兩道垂墜的三角旗
    for (const [dx, dip] of [[-2, 16], [2, 25]]) {
      for (let i = 0; i < 16; i++) {
        const f = ((i + 0.5) / 16) * 2 - 1;
        solid.push(...bothSides({ geo: petal(THREE, w * 0.1, 13, 0, [2, 3]), at: [dx, 77 - dip * (1 - f * f), f * w], rot: [Math.PI, Math.PI / 2, 0], color: [0xe8503a, 0xffd166, 0x2d8fc4, 0xffffff][i % 4] }));
      }
    }
  } else if (deco === 'trees') {
    const curve = new THREE.CatmullRomCurve3(Array.from({ length: 13 }, (_, i) => {
      const a = (i / 12) * Math.PI;
      return new THREE.Vector3(Math.sin(i * 2.2) * 2.4, -6 + Math.sin(a) ** 0.7 * 92, -Math.cos(a) * w);
    }));
    solid.push({ geo: new THREE.TubeGeometry(curve, fine ? 30 : 18, 2.6, 5), color: 0x7a5638 });
    const leaves = fine ? 46 : 26;
    for (let i = 0; i < leaves; i++) {
      const p = curve.getPoint((i + 0.5) / leaves);
      const turn = i * 2.4;
      solid.push(...bothSides({ geo: petal(THREE, 8, 14, 0.3, [2, 3]), at: p.toArray(), rot: [turn, turn * 0.7, i], color: [0x5f9440, 0x86ad46, 0xd98a2f][i % 3] }));
      if (i % 3 === 0) for (let k = 0; k < 5; k++) solid.push({ geo: petal(THREE, 5, 6, 0.4, [2, 2]), at: [p.x + 3, p.y, p.z], rot: [(k / 5) * TAU, Math.PI / 2, 0, 'YXZ'], color: [0xff8fb8, 0xffffff, 0xffd84d][(i / 3) % 3] });
      if (i % 5 === 2 && i > leaves * 0.18 && i < leaves * 0.84) light.push({ geo: lathe(THREE, [[0, -5], [3.4, -1], [2.4, 4], [0, 6]], 6), at: [p.x, p.y - 12, p.z], color: 0xffe08a });
    }
  } else if (deco === 'neon') {
    for (const [k, color] of [[0, 0x30f2ff], [1, 0xff3df5], [2, 0xffc24d]]) {
      const r = w - k * 1.5;
      const top = 96 - k * 9;
      // 蔥形拱：兩側往內收，頂端收尖
      const half = [[0, 0], [1, 28], [0.97, 50], [0.7, 68], [0.3, 78], [0.08, 86], [0, 100]].slice(1).map(([f, y]) => [f * r, (y / 100) * top]);
      const line = [[r, -2], ...half];
      const pts = [...line.map(([z, y]) => new THREE.Vector3(k * 6, y, z)), ...line.slice(0, -1).reverse().map(([z, y]) => new THREE.Vector3(k * 6, y, -z))];
      light.push({ geo: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 44, 1.2, 4), color });
    }
    for (const s of [-1, 1]) {
      solid.push({ geo: lathe(THREE, [[8, -4], [7, 5], [4, 9], [5, 16], [0, 18]], 8), at: [6, 0, s * w], color: 0x3a3d62 });
      light.push({ geo: scroll(THREE, 22, 0.9), at: [6, 66, s * w * 0.94], rot: [0, (s * Math.PI) / 2, 0], color: 0x8d6bff });
    }
    light.push({ geo: lathe(THREE, [[0, -9], [4.6, 0], [0, 9]], 4), at: [6, 104, 0], color: 0xffffff });
  }
  return { solid: mergeParts(THREE, solid), light: mergeParts(THREE, light) };
}

/** 吊橋的塔：收腰的塔柱、洋蔥頂，中間是兩道弧形橫樑；沿 z 橫跨 */
export function bridgeTower(THREE, reach, high, deep, color) {
  const parts = [];
  for (const s of [-1, 1]) {
    parts.push(
      { geo: lathe(THREE, [[9, -deep], [7, -deep * 0.5], [6.4, 0], [8, 3], [5.4, 9], [4.4, high * 0.8], [7, high * 0.9], [7, high]], 10), at: [0, 0, s * reach], color },
      ...crown(THREE, ONION, { r: 7, h: 16, y: high, z: s * reach, color: GOLD, seg: 10 }),
      { geo: scroll(THREE, 22, 1.7), at: [0, high * 0.74, s * reach], rot: [0, (s * Math.PI) / 2, 0], color },
    );
  }
  for (const [y, rise, thick] of [[high * 0.78, 22, 3], [high * 0.66, 24, 1.8]]) {
    const beam = new THREE.CatmullRomCurve3([-1, -0.6, 0, 0.6, 1].map((f) => new THREE.Vector3(0, y + rise * (1 - f * f), f * reach)));
    parts.push({ geo: new THREE.TubeGeometry(beam, 18, thick, 6), color });
  }
  return parts;
}

/** 看板外框：上緣有捲飾的花框，中間挖空 */
export function signFrame(THREE, w, h, color) {
  const x = w / 2 + 5;
  const y = h / 2 + 4;
  const s = new THREE.Shape();
  s.moveTo(-x, -y);
  s.quadraticCurveTo(0, -y - 5, x, -y);
  s.quadraticCurveTo(x + 5, 0, x, y);
  s.quadraticCurveTo(x * 0.62, y + 1, x * 0.42, y + 5);
  s.quadraticCurveTo(x * 0.2, y + 6, 0, y + 12);
  s.quadraticCurveTo(-x * 0.2, y + 6, -x * 0.42, y + 5);
  s.quadraticCurveTo(-x * 0.62, y + 1, -x, y);
  s.quadraticCurveTo(-x - 5, 0, -x, -y);
  const hole = new THREE.Path();
  const [a, b] = [w / 2 - 0.5, h / 2 - 0.5];
  hole.moveTo(-a, -b);
  hole.lineTo(-a, b);
  hole.lineTo(a, b);
  hole.lineTo(a, -b);
  s.holes.push(hole);
  const parts = [{ geo: new THREE.ExtrudeGeometry(s, { depth: 2.4, bevelEnabled: false, curveSegments: 4 }).translate(0, 0, -1.2), color }];
  for (const k of [-1, 1]) {
    parts.push({ geo: scroll(THREE, 9, 0.9, 10), at: [k * x * 0.45, y + 6, 0], rot: [0, k > 0 ? 0 : Math.PI, 0], color: GOLD });
    parts.push({ geo: lathe(THREE, [[2.4, 0], [1.2, 2], [1.2, 9], [2.2, 12]], 6), at: [k * w * 0.36, -y - 10, 0], color });
  }
  return mergeParts(THREE, parts);
}

/** 圍欄一節，長 40，沿著 x：花瓶柱加上波浪扶手 */
export function balustrade(THREE, color, fine = true) {
  const parts = [{ geo: lathe(THREE, [[2.6, 0], [2, 2], [2.2, 15], [3, 17], [0, 22]], fine ? 6 : 4), at: [-20, 0, 0], color }];
  if (fine) for (const x of [-10, 0, 10]) parts.push({ geo: lathe(THREE, [[1, 0], [1.9, 5], [0.7, 9], [1.2, 13]], 5), at: [x, 0, 0], color });
  const rail = new THREE.CatmullRomCurve3([-20, -10, 0, 10, 20].map((x, i) => new THREE.Vector3(x, [15, 12.6, 11.8, 12.6, 15][i], 0)));
  parts.push({ geo: new THREE.TubeGeometry(rail, fine ? 8 : 4, 1.1, fine ? 4 : 3), color }, { geo: new THREE.CylinderGeometry(0.8, 0.8, 40, 4, 1, true), at: [0, 3, 0], rot: [0, 0, Math.PI / 2], color });
  return mergeParts(THREE, parts);
}

/** 雕花路燈，燈在 +x 方向 */
export function scrollLamp(THREE) {
  const arm = new THREE.CatmullRomCurve3([[0, 58], [3, 74], [13, 80], [22, 76], [23, 72]].map(([x, y]) => new THREE.Vector3(x, y, 0)));
  return mergeParts(THREE, [
    { geo: lathe(THREE, [[4, 0], [3.4, 5], [1.6, 9], [1.2, 40], [2, 43], [1, 46], [0.9, 62]], 7), color: 0x3a3d55 },
    { geo: new THREE.TubeGeometry(arm, 9, 0.9, 5), color: 0x3a3d55 },
    { geo: scroll(THREE, 12, 0.7), at: [1, 60, 0], color: 0x6a6fa8 },
    { geo: lathe(THREE, [[5.6, 0], [4.6, 2], [1, 6]], 8), at: [23, 69, 0], color: 0x4a4e78 },
  ]);
}

/** 看台頂棚：一排尖頂帳篷 */
export function standCanopy(THREE, y, neon) {
  const parts = [];
  const [a, b] = neon ? [0x2a2c58, 0xff3df5] : [0xffffff, 0xd8432f];
  for (let i = 0; i < 5; i++) {
    for (let k = 0; k < 8; k++) {
      parts.push(...bothSides({ geo: lathe(THREE, [[25, -4], [27, 0], [13, 5], [4, 15], [0, 25]], 1, (k / 8) * TAU, TAU / 8), at: [-80 + i * 40, y, 3], scale: [0.92, 1, 1.3], color: k % 2 ? a : b }));
    }
    parts.push({ geo: lathe(THREE, sized(FINIAL, 3, 14), 6), at: [-80 + i * 40, y + 22, 3], color: GOLD });
  }
  return parts;
}

/** 起點拱門的裝飾：兩座小塔、一道弧形桁架和中央冠飾 */
export function gantryCrown(THREE, span, neon) {
  const roof = neon ? 0x8d6bff : 0xd8432f;
  const curve = new THREE.CatmullRomCurve3([[-0.5, 66], [-0.3, 74], [-0.12, 80], [0, 96], [0.12, 80], [0.3, 74], [0.5, 66]].map(([z, y]) => new THREE.Vector3(0, y, z * span)));
  const parts = [{ geo: new THREE.TubeGeometry(curve, 26, 2, 5), color: neon ? 0x30f2ff : GOLD }];
  for (const s of [-1, 1]) {
    parts.push(...crown(THREE, ONION, { r: 9, h: 19, y: 64, z: (s * span) / 2, color: roof, seg: 10 }));
    parts.push({ geo: scroll(THREE, 20, 1.3), at: [0, 73, s * span * 0.42], rot: [0, (s * Math.PI) / 2, 0], color: GOLD });
  }
  parts.push({ geo: lathe(THREE, sized(FINIAL, 6, 18), 8), at: [0, 94, 0], color: GOLD });
  return parts;
}
