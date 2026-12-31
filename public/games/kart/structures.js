// 賽道旁的設施：鋼桁架龍門與大門、混凝土看台、輪胎牆、圍欄、看板架、掛旗
import { Kit, lathe, tubeAlong } from './kit.js';
import { railing } from './buildings.js';
import { lerp, rand } from './terrain.js';
import { mergeParts } from './models.js';

/**
 * 從 a 到 b 的桁架：四根弦桿加上斜撐；size 是斷面 [寬, 高]，faces 是要加斜撐的面（角編號兩兩一組）
 * @param {Kit} kit
 */
export function truss(kit, kind, a, b, size, panels, color, { chord = 1.3, web = 0.8, faces = [[0, 2], [1, 3]], rings = false } = {}) {
  const { THREE } = kit;
  const A = new THREE.Vector3(...a);
  const B = new THREE.Vector3(...b);
  const dir = B.clone().sub(A);
  const len = dir.length();
  dir.normalize();
  const up = Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const side = new THREE.Vector3().crossVectors(dir, up).normalize();
  const high = new THREE.Vector3().crossVectors(side, dir).normalize();
  const corner = (k, i) => A.clone().addScaledVector(dir, len * k).addScaledVector(side, ((i & 1) ? 1 : -1) * size[0] / 2).addScaledVector(high, ((i & 2) ? 1 : -1) * size[1] / 2).toArray();
  for (let i = 0; i < 4; i++) kit.bar(kind, corner(0, i), corner(1, i), chord, color);
  for (let p = 0; p < panels; p++) {
    const [k0, k1] = [p / panels, (p + 1) / panels];
    for (const [i, j] of faces) kit.bar(kind, corner(k0, p % 2 ? i : j), corner(k1, p % 2 ? j : i), web, color);
    if (rings) for (const [i, j] of [[0, 1], [1, 3], [3, 2], [2, 0]]) kit.bar(kind, corner(k0, i), corner(k0, j), web, color);
  }
}

// ---------- 起點龍門架與跨路大門 ----------

// pirate 是海盜港（pirate-bay.js）、fairy 是蘑菇精靈村（fairy-forest.js）、mine 是礦車遊樂園（mine-valley.js）的起點龍門架：粗木色與紫色的梁柱
const STEEL = { festival: 0xa8683a, mine: 0xb8773c, fairy: 0x8a5cf0, pirate: 0xc98345, water: 0xe9eef2, trees: 0x4f6b4a, neon: 0x2f3350, lantern: 0xb83a2c, valley: 0x7a6a58 };

/** 腳下的混凝土基座 */
const footing = (kit, z, w = 16) => {
  kit.box('stone', [w, 5, w], [0, 0, z], 0xa5a39d);
  kit.box('stone', [w - 5, 1.4, w - 5], [0, 5, z], 0x8f8d88);
};

/**
 * 起點的鋼桁架龍門架，橫跨 z，梁底離路面 104
 * @returns {Kit}
 */
export function gantryKit(THREE, span, deco, fine = true) {
  const kit = new Kit(THREE);
  const color = STEEL[deco] ?? STEEL.water;
  const half = span / 2;
  for (const s of [-1, 1]) {
    footing(kit, s * half);
    truss(kit, 'painted', [0, 6, s * half], [0, 112, s * half], [8, 8], fine ? 9 : 6, color, { chord: 1.6, web: 0.9, faces: fine ? [[0, 1], [2, 3], [0, 2], [1, 3]] : [[0, 1], [2, 3]], rings: fine });
  }
  truss(kit, 'painted', [0, 110, -half - 4], [0, 110, half + 4], [8, 12], Math.round(span / 12), color, { chord: 1.7, web: 0.9, faces: fine ? [[0, 2], [1, 3], [0, 1], [2, 3]] : [[0, 2], [1, 3]] });
  // 梁下的燈具與兩端的計時器
  const lamps = Math.round(span / 36);
  for (let i = 0; i < lamps; i++) {
    const z = lerp(-half + 16, half - 16, (i + 0.5) / lamps);
    kit.box('painted', [3, 2.4, 6], [0, 102, z], 0x2a2d31);
    kit.add('glow', new THREE.PlaneGeometry(2.4, 5), { at: [0, 101.7, z], rot: [Math.PI / 2, 0, 0], color: deco === 'neon' ? 0x8affff : 0xf6f1d8 });
  }
  if (deco === 'neon') for (const x of [-4.4, 4.4]) kit.box('glow', [0.4, 1, span + 4], [x, 104, 0], 0xff3df5);
  return kit;
}

/**
 * 跨在路上的大門，梁底離路面 100 以上；每張地圖各有造型
 * @returns {Kit}
 */
export function gateKit(THREE, deco, foot, fine = true) {
  const kit = new Kit(THREE);
  const color = STEEL[deco] ?? STEEL.water;
  const all = fine ? [[0, 1], [2, 3], [0, 2], [1, 3]] : [[0, 2], [1, 3]];
  if (deco === 'water') {
    // 海事風格：白色鋼桁架塔、藍色桁架梁、救生圈與信號旗
    for (const s of [-1, 1]) {
      footing(kit, s * foot);
      truss(kit, 'painted', [0, 6, s * foot], [0, 108, s * foot], [8, 8], fine ? 9 : 6, color, { chord: 1.6, web: 0.9, faces: all });
      for (const y of [30, 58]) kit.add('painted', new THREE.TorusGeometry(5.2, 1.5, 5, 10), { at: [5.6, y, s * foot], rot: [0, Math.PI / 2, 0], color: 0xe8503a });
    }
    truss(kit, 'painted', [0, 108, -foot - 4], [0, 108, foot + 4], [8, 12], Math.round(foot / 6), 0x1f6f8f, { chord: 1.7, web: 0.9, faces: all });
    bunting(kit, [-5.2, 118, -foot], [-5.2, 118, foot], 7, 18, [0xe8503a, 0xf2b632, 0x2d8fc4, 0xf6f1e6], 7);
  } else if (deco === 'trees') {
    // 木構：方木柱、斜撐、鋼板節點，梁是木桁架
    const wood = 0x8a6a46;
    for (const s of [-1, 1]) {
      footing(kit, s * foot, 14);
      kit.box('wood', [9, 104, 9], [0, 6, s * foot], wood);
      for (const k of [-1, 1]) kit.bar('wood', [0, 6 + 30, s * foot + k * 4.5], [0, 6 + 78, s * foot + k * 18 * -1], 3.2, 0x7a5a3a);
      for (const y of [40, 76]) kit.box('painted', [10, 3, 10], [0, y, s * foot], 0x4a4d52);
      kit.bar('wood', [0, 40, s * foot - s * 4.5], [0, 104, s * foot - s * 20], 3.2, 0x7a5a3a);
    }
    truss(kit, 'wood', [0, 108, -foot - 6], [0, 108, foot + 6], [8, 12], Math.round(foot / 8), wood, { chord: 2.2, web: 1.4, faces: all });
    for (let i = 0; i < 6; i++) kit.box('painted', [8.4, 12.8, 1.2], [0, 102, lerp(-foot, foot, i / 5) - 0.6], 0x4a4d52);
  } else if (deco === 'neon') {
    // 現代城市：深色鋼桁架，LED 燈帶
    for (const s of [-1, 1]) {
      footing(kit, s * foot);
      truss(kit, 'painted', [0, 6, s * foot], [0, 110, s * foot], [8, 8], fine ? 9 : 6, color, { chord: 1.6, web: 0.9, faces: all });
      kit.box('glow', [0.7, 100, 0.7], [4.3, 8, s * foot - 3], 0x30f2ff);
      kit.box('glow', [0.7, 100, 0.7], [4.3, 8, s * foot + 3], 0xff3df5);
    }
    truss(kit, 'painted', [0, 110, -foot - 4], [0, 110, foot + 4], [8, 12], Math.round(foot / 6), color, { chord: 1.8, web: 0.9, faces: all });
    for (const [y, c] of [[103.4, 0x30f2ff], [117, 0xff3df5]]) kit.box('glow', [9, 0.8, foot * 2 + 8], [0, y, 0], c);
  } else if (deco === 'lantern') {
    // 山城牌樓：紅漆鋼柱與抱鼓石，梁上疊三段小瓦簷
    for (const s of [-1, 1]) {
      footing(kit, s * foot, 18);
      truss(kit, 'painted', [0, 6, s * foot], [0, 114, s * foot], [8, 8], fine ? 9 : 6, color, { chord: 1.7, web: 1, faces: all });
      kit.add('stone', lathe(THREE, [[5, 0], [5.4, 3], [5, 7], [3, 9], [0, 9]], 8), { at: [8, 6, s * foot], rot: [0, 0, 0], color: 0xb8b2a4 });
    }
    truss(kit, 'painted', [0, 112, -foot - 5], [0, 112, foot + 5], [9, 12], Math.round(foot / 8), color, { chord: 1.9, web: 1, faces: all });
    kit.box('wood', [12, 2, foot * 2 + 22], [0, 120.5, 0], 0x7c2a22);
    for (const [k, h] of [[1, 9], [0.6, 7]]) kit.add('tile', roofEdge(THREE, foot * 2 * k + 40, 16 * k + 6, h), { at: [0, 122 + (k < 1 ? 12 : 0), 0], color: 0x2a2a2e });
  } else {
    // 峽谷：粗木與鋼纜，紅岩石塊基座
    const log = 0x8a5a3a;
    for (const s of [-1, 1]) {
      for (let k = 0; k < 6; k++) kit.box('stone', [18 - (k % 2) * 3, 5, 14], [(k % 2) * 2 - 1, k * 5, s * foot + (k % 3 - 1) * 2], [0xb4543a, 0xa04a32, 0xc4684a][k % 3]);
      for (const x of [-5, 5]) kit.cyl('wood', 3.2, 3.9, 112, 7, [x, 24, s * foot - s * (x > 0 ? 3 : 0)], log);
      kit.bar('wood', [-5, 40, s * foot], [5, 90, s * foot - s * 3], 2.6, 0x7a4a2a);
      kit.bar('wood', [5, 40, s * foot - s * 3], [-5, 90, s * foot], 2.6, 0x7a4a2a);
      kit.bar('painted', [0, 118, s * foot], [0, 0, s * (foot + 70)], 0.9, 0x3a3d42);
    }
    kit.cyl('wood', 3.4, 3.4, foot * 2 + 16, 7, [0, 104, 0], 0x8a5a3a, { rot: [Math.PI / 2, 0, 0], at: [0, 110, 0] });
    for (let i = 0; i < 5; i++) kit.cyl('wood', 1.6, 1.6, foot * 2 - 6, 6, [0, 0, 0], 0x7a4a2a, { at: [lerp(-4, 4, i / 4), 118, 0], rot: [Math.PI / 2, 0, 0] });
  }
  return kit;
}

/** 屋簷：一道兩邊往上翹的長條小瓦頂，沿 z */
function roofEdge(THREE, len, depth, h) {
  const g = new THREE.PlaneGeometry(len, depth, 12, 2).rotateX(-Math.PI / 2).rotateY(Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const side = Math.abs(p.getX(i)) / (depth / 2);
    const end = Math.abs(p.getZ(i)) / (len / 2);
    p.setY(i, h * Math.max(0, 1 - side) ** 1.2 + end ** 5 * 7 - 1);
  }
  g.computeVertexNormals();
  return g;
}

/** 一串三角旗，掛在 a 到 b 之間，中間下垂 sag */
export function bunting(kit, a, b, sag, count, colors, size) {
  const { THREE } = kit;
  const at = (f) => [lerp(a[0], b[0], f), lerp(a[1], b[1], f) - sag * (1 - (f * 2 - 1) ** 2), lerp(a[2], b[2], f)];
  kit.add('painted', tubeAlong(THREE, Array.from({ length: 9 }, (_, i) => at(i / 8)), 0.4, 16, 3), { color: 0x3a3d42 });
  for (let i = 0; i < count; i++) {
    const [x, y, z] = at((i + 0.5) / count);
    const w = size * 0.5;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -w, 0, 0, w, 0, -size * 1.2, 0], 3));
    g.computeVertexNormals();
    kit.add('smooth/double', g, { at: [x, y, z], color: colors[i % colors.length] });
  }
}

// ---------- 掛在路上的彩旗 ----------

/**
 * 橫跨賽道的一道掛旗：兩根桅桿拉一條纜繩，掛三角旗和燈泡串；長度沿 z，w 是半寬
 * @returns {{solid:Kit, light:Kit}}
 */
export function festoonKits(THREE, deco, w, fine = true) {
  const solid = new Kit(THREE);
  const light = new Kit(THREE);
  const flags = { water: [0xe8503a, 0xf6f1e6, 0x2d8fc4, 0xf2b632], trees: [0xd98a2f, 0x6f9a44, 0xf2e8c8, 0xb8472f], neon: [0x2f3350], valley: [0xc4543a, 0xf0dcb0, 0x7a4a2a], lantern: [0xc4543a] }[deco] ?? [0xffffff];
  if (deco === 'neon') {
    // 鋼拱加 LED 燈帶
    const pts = Array.from({ length: 15 }, (_, i) => {
      const f = (i / 14) * 2 - 1;
      return [0, 18 + 104 * Math.sqrt(Math.max(0, 1 - Math.abs(f) ** 5)), f * w];
    });
    solid.add('painted', tubeAlong(THREE, pts, 2, 28, 6), { color: 0x3a3e5e });
    for (const [x, c] of [[-2.4, 0x30f2ff], [2.4, 0xff3df5]]) light.add('glow', tubeAlong(THREE, pts.map(([, y, z]) => [x, y, z]), 0.8, 28, 4), { color: c });
    for (const s of [-1, 1]) solid.box('stone', [10, 18, 10], [0, 0, s * w], 0x3a3e5e);
    return { solid, light };
  }
  const mast = deco === 'trees' || deco === 'valley' ? 'wood' : 'painted';
  const mastColor = { water: 0xf1f4f6, trees: 0x7a5638, valley: 0x8a5a3a, lantern: 0xb83a2c }[deco] ?? 0xe8e8e8;
  for (const s of [-1, 1]) {
    solid.add(mast, lathe(THREE, [[3.8, 0], [3.2, 6], [2, 60], [1.3, 124]], fine ? 7 : 5), { at: [0, 0, s * w], color: mastColor });
    solid.box('stone', [8, 3, 8], [0, 0, s * w], 0xa5a39d);
  }
  bunting(solid, [0, 122, -w], [0, 122, w], 13, fine ? 22 : 13, flags, 5);
  const bulbs = fine ? 12 : 7;
  for (let i = 0; i < bulbs; i++) {
    const f = (i + 0.5) / bulbs;
    const y = 122 - 13 * (1 - (f * 2 - 1) ** 2) - 1.8;
    light.add('glow', new THREE.OctahedronGeometry(1.3, 0), { at: [0.8, y, lerp(-w, w, f)], color: 0xfff0b8 });
  }
  return { solid, light };
}

// ---------- 輪胎牆、圍欄、看板架 ----------

/** 輪胎牆的一格：三個輪胎疊起來，路側包著輸送帶護面，用兩道束帶綁住 */
export function tyreKit(THREE, fine = true) {
  const kit = new Kit(THREE);
  const seg = fine ? 10 : 6;
  const profile = fine ? [[2.1, -2.1], [4.6, -2.1], [6.3, -1.3], [6.5, 0], [6.3, 1.3], [4.6, 2.1], [2.1, 2.1]] : [[2.1, -2.1], [5.6, -2.1], [6.5, 0], [5.6, 2.1], [2.1, 2.1]];
  for (let i = 0; i < 3; i++) kit.add('asphalt', lathe(THREE, profile.map(([r, y]) => [r, y + 2.1 + i * 4.2]), seg), { tint: '*', color: 0xffffff });
  kit.add('painted', new THREE.CylinderGeometry(7.1, 7.1, 12.3, 9, 1, true, -Math.PI * 0.5, Math.PI), { at: [0, 6.3, 0], color: 0x232326 });
  for (const y of [3.4, 9.2]) kit.add('painted', new THREE.CylinderGeometry(7.3, 7.3, 1.2, 9, 1, true, -Math.PI * 0.5, Math.PI), { at: [0, y, 0], color: 0xe6c02c });
  return kit;
}

/** 世界邊界的圍欄，一節長 40、沿 x */
export function fenceKit(THREE, deco, fine = true) {
  const kit = new Kit(THREE);
  const post = (kind, h, color, x = -20) => kit.box(kind, [2.6, h, 2.6], [x, 0, 0], color);
  if (deco === 'water') {
    post('painted', 14, 0xf4f1e8);
    kit.box('painted', [3.4, 1.2, 3.4], [-20, 14, 0], 0xf4f1e8);
    for (const y of [5.6, 10.4]) kit.box('painted', [40, 1.6, 1.2], [0, y, 0], 0xf4f1e8);
    if (fine) post('painted', 14, 0xf4f1e8, 0);
  } else if (deco === 'trees') {
    kit.box('wood', [2.6, 15, 2.6], [-20, 0, 0], 0x6e4e32);
    for (const [y, tilt] of fine ? [[5, 0.04], [10, -0.04]] : [[8, 0.04]]) kit.box('wood', [41, 1.8, 1.8], [0, y, 0.9], 0x86634a, { rot: [0, 0, tilt] });
  } else if (deco === 'neon') {
    post('painted', 14, 0x3a3e5e);
    for (const y of fine ? [6, 11] : [9]) kit.box('painted', [40, 1.2, 1.2], [0, y, 0], 0x6a6f98);
    kit.box('glow', [38, 0.5, 0.5], [0, 14, 0], 0x30f2ff);
  } else if (deco === 'lantern') {
    kit.box('stone', [3.6, 12, 3.6], [-20, 0, 0], 0xa9a396);
    kit.box('stone', [4.6, 1.6, 4.6], [-20, 12, 0], 0xb8b2a4);
    for (const y of [4, 9]) kit.box('wood', [40, 1.8, 1.6], [0, y, 0], 0x9a2c22);
  } else {
    // 峽谷：紅岩石塊壘成的基座，上面拉鋼纜
    kit.box('stone', [6, 5, 4], [-20, 0, 0], 0xb4543a);
    kit.box('stone', [4, 4, 3.4], [-19, 5, 0], 0xa04a32);
    kit.cyl('wood', 1.4, 1.6, 15, 5, [-20, 5, 0], 0x7a5036);
    for (const y of [6, 11]) kit.box('painted', [40, 0.5, 0.5], [0, y, 0], 0x4a4d52);
  }
  return kit;
}

/** 廣告看板架：鋼管框、兩根立柱、背面斜撐和頂上的投射燈；board 中心離地 mid */
export function signFrameKit(THREE, w, h, mid, deco) {
  const kit = new Kit(THREE);
  const color = { water: 0xdfe4e8, trees: 0x6e5238, neon: 0x3a3e5e, lantern: 0x9a2c22, valley: 0x7a5a42 }[deco] ?? 0xdfe4e8;
  const kind = deco === 'trees' || deco === 'valley' ? 'wood' : 'painted';
  const x = w / 2 + 1.5;
  const y = h / 2 + 1.5;
  kit.box(kind, [w + 3, 1.8, 2.6], [0, mid + y - 1.8, 0], color);
  kit.box(kind, [w + 3, 1.8, 2.6], [0, mid - y, 0], color);
  for (const s of [-1, 1]) {
    kit.box(kind, [1.8, h + 3, 2.6], [s * x, mid - y, 0], color);
    kit.cyl(kind, 1.2, 1.4, mid - y, 6, [s * (w / 2 - 8), 0, -2], color);
    kit.bar('painted', [s * (w / 2 - 8), 2, -2.4], [s * (w / 2 - 8), mid + y * 0.5, -1], 0.8, 0x4a4d52);
  }
  kit.box('painted', [w - 4, 1, 1], [0, mid + y * 0.2, -2.4], 0x4a4d52);
  for (const s of [-1, 1]) {
    kit.bar('painted', [s * w * 0.3, mid + y, 0], [s * w * 0.3, mid + y + 4, 5], 0.8, 0x3a3d42);
    kit.box('painted', [4, 2.4, 3.4], [s * w * 0.3 - 2, mid + y + 3.6, 5], 0x2a2d31);
    kit.add('glow', new THREE.PlaneGeometry(3, 1.6), { at: [s * w * 0.3, mid + y + 3.2, 6.8], rot: [0.5, 0, 0], color: 0xfff6d8 });
  }
  return kit;
}

// ---------- 看台 ----------

/**
 * 混凝土階梯看台加鋼棚：長 190、面向 -z；回傳座位位置讓觀眾坐
 * @returns {{kit:Kit, seats:Array<{x:number,y:number,z:number,id:number}>}}
 */
export function grandstandKit(THREE, deco, fine = true) {
  const kit = new Kit(THREE);
  const neon = deco === 'neon';
  const steps = 6;
  const seats = [];
  const rows = [neon ? 0x5a5e7c : 0xb7babd, neon ? 0x666a88 : 0xc4c7ca];
  const seat = { water: 0x2d6fa8, trees: 0x3f7a4a, neon: 0x7a3dd6, lantern: 0xb83a2c, valley: 0xc4543a }[deco] ?? 0x2d6fa8;
  for (let i = 0; i < steps; i++) {
    const y = 8 + i * 7;
    const z = -20 + i * 9;
    kit.box('stone', [190, y, 9], [0, 0, z], rows[i % 2]);
    kit.box('painted', [186, 1.2, 3.6], [0, y, z + 1], seat);
    kit.box('painted', [186, 3, 0.7], [0, y + 1.2, z + 3.2], seat);
    for (let x = -88; x <= 88; x += 8) {
      const id = i * 40 + Math.round(x / 8) + 20;
      if (rand(id, 61) < 0.84) seats.push({ x: x + (rand(id, 62) - 0.5) * 2, y: y + 1.5, z: z + 1, id });
    }
  }
  const top = 8 + steps * 7;
  // 前緣的護欄、廣告面板
  kit.box('painted', [190, 8, 1], [0, 0, -26], neon ? 0x1a1c30 : 0xf6f6f2);
  kit.box('painted', [190, 2.4, 1.2], [0, 3, -26.4], seat);
  railing(kit, 'painted', -95, 95, 8, -25.6, 5, 0x2f3238, 6);
  // 通道的欄杆
  for (const x of [-47, 0, 47]) kit.box('painted', [0.8, 2, 56], [x, top - 1, 4], 0x2f3238);
  // 鋼棚：柱、背拉桿、懸臂桁架與波浪鋼板
  const H = top + 34;
  for (const x of [-94, -47, 0, 47, 94]) {
    kit.box('painted', [2.6, H, 2.6], [x, 0, 29], 0x6b7078);
    kit.bar('painted', [x, H - 2, 29], [x, 0, 46], 1, 0x6b7078);
    truss(kit, 'painted', [x, H, 30], [x, H - 5, -34], [2.2, 5], fine ? 7 : 4, 0x8a9098, { chord: 1, web: 0.6, faces: [[0, 2], [1, 3]] });
  }
  kit.box('metal', [198, 1.4, 70], [0, H + 1, -2], neon ? 0x4a4e74 : 0xd7dbe0, { rot: [0.1, 0, 0] });
  kit.box('painted', [198, 5, 1.2], [0, H - 5, -35.4], seat);
  kit.box('glow', [190, 0.8, 1.2], [0, H - 5.4, -34], neon ? 0xff9af5 : 0xe4eef8);
  return { kit, seats };
}

/** 坐著的觀眾：身體吃衣服的顏色、頭吃膚色 */
export function spectator(THREE) {
  const body = mergeParts(THREE, [
    { geo: new THREE.CylinderGeometry(1.9, 2.4, 5.6, 6), at: [0, 3, 0] },
    { geo: new THREE.CylinderGeometry(0.7, 0.7, 4.4, 4), at: [-2.5, 3.6, 0.4], rot: [0, 0, 0.18] },
    { geo: new THREE.CylinderGeometry(0.7, 0.7, 4.4, 4), at: [2.5, 3.6, 0.4], rot: [0, 0, -0.18] },
  ]);
  const head = mergeParts(THREE, [{ geo: new THREE.SphereGeometry(1.7, 6, 4), at: [0, 7.8, 0] }]);
  return { body, head };
}
