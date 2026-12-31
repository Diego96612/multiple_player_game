// 森林 S 彎整圈的卡通風「會發光的蘑菇精靈村」（docs/CARTOON-STYLE.md，和夜市、海盜港同一款遊戲，但是黃昏剛入夜的魔法森林）：
// 路面分五區，每區一個底色（見 FAIRY_ZONES），乾淨的色塊加粗邊線與稀疏的大箭頭，交界一排格子色塊；
// 護欄是圓胖木樁加粗繩與藤蔓編成的帶狀網格；吊橋改成兩組圓胖樹幹塔柱加粗圓吊索，吊橋前的最高點（FV.crest）立一塊「精靈村」大招牌，
// 衝過招牌往下看就是整個發光的村子；洞穴隧道是深紫的洞壁加大顆圓潤發亮的水晶與小蘑菇；
// 路旁只有少而大、成組的小屋、樹屋、磨坊、發光蘑菇、樹與花草，遠景是圓丘，天上有慢慢飄的螢火蟲。
// 模型（models/fairy.bin 與 fairy-low.bin，tools/blender）沒載到時，fairyReady 回傳 false，整張地圖維持原本的森林；
// 這裡沒有任何程式拼的備用造型（水晶是洞穴的程式幾何，不是模型的備用品）。模型來源和夜市、海盜港共用同一個掛鉤（night-market.js 的 useKitSource）。
import { barriers, groundHeight, lerp, naturalHeight, rand, smooth, trackInfo, waterLine } from './terrain.js';
import { WORLD } from './tracks.js';
import { PODIUM_CLEAR, PODIUM_SITES } from './sites.js';
import { glowing } from './parts.js';
import { mergeParts } from './models.js';
import { sceneryKit } from './scenery-models.js';
import * as tex from './textures.js';
import { Mesh, joined, kitSource, spawn } from './night-market.js';
import { nearestTrackDistance, paletteSurfaceHook } from './neon-town.js';
import { at, mixHex, ring, signFeet, zoneRoad } from './pirate-bay.js';

/** 調色盤：只有這十一個顏色（工作單規定） */
export const FAIRY_COLOR = Object.freeze({
  teal: 0x2fd0b0, leaf: 0x46b85a, deepGreen: 0x1f6b52, violet: 0x8a5cf0, deepViolet: 0x3a2470, pink: 0xff8ac0, orange: 0xff9a3c, cream: 0xfff0c8, wood: 0xb9793f, darkWood: 0x5e3a26, glowYellow: 0xffe66b,
});
const { teal, leaf, deepGreen, violet, deepViolet, pink, orange, cream, wood, darkWood, glowYellow } = FAIRY_COLOR;
const white = 0xffffff;

/** 場景的關鍵取樣點：坡頂（大招牌）、吊橋的兩座塔 */
export const FV = Object.freeze({ crest: 858, towers: [914, 942] });

/**
 * 整圈森林的五個區域（取樣點，頭尾相接）：每區一個底色 road（蘑菇大 S 從 road 漸變到 road2），deep 是同色相暗一階（橋底、格子色塊用），
 * edge 是外側粗亮色邊線（內側固定一條粗白線）、arrow 是大箭頭顏色、shoulder 是路緣到護欄之間的地面色。所有底色都只放在這裡。
 */
export const FAIRY_ZONES = Object.freeze([
  Object.freeze({ id: 'gate', name: '村口大道', from: 0, to: 480, road: 0x2fd0b0, deep: 0x1a9a86, edge: glowYellow, arrow: cream, shoulder: cream }),
  Object.freeze({ id: 'cave', name: '發光洞穴與爬坡', from: 480, to: 760, road: 0x9a68ff, deep: 0x5a3aa8, edge: glowYellow, arrow: cream, shoulder: cream }),
  Object.freeze({ id: 'canopy', name: '樹頂吊橋與大下坡', from: 760, to: 1080, road: 0xff7fb8, deep: 0xc4508a, edge: 0x2fd0e0, arrow: cream, shoulder: cream }),
  Object.freeze({ id: 'shroom', name: '蘑菇大 S', from: 1080, to: 1440, road: 0xffb43a, road2: 0xff7a1e, deep: 0xc8501a, edge: violet, edgeW: 34, arrow: white, shoulder: 0xe6d8ff }),
  Object.freeze({ id: 'village', name: '精靈村', from: 1440, to: 1820, road: 0x7be858, deep: 0x3aa83a, edge: orange, arrow: cream, shoulder: 0xe4f8b0 }),
]);

/** 取樣點 i 屬於哪一區（i 可以超出範圍，會繞回來） */
export function fairyZoneOf(track, i) {
  const k = ((i % track.n) + track.n) % track.n;
  return FAIRY_ZONES.find((z) => k >= z.from && k < z.to) ?? FAIRY_ZONES[FAIRY_ZONES.length - 1];
}

/** 區內的底色：有 road2 的區從 road 慢慢漸變到 road2 */
export const fairyRoadColor = (zone, i) => (zone.road2 ? mixHex(zone.road, zone.road2, Math.min(1, Math.max(0, (i - zone.from) / (zone.to - zone.from)))) : zone.road);

/** 一定要有的模型零件（每個還有 -low 手機版） */
export const FAIRY_PARTS = Object.freeze([
  'fv-sign', 'fv-arch', 'fv-house-a', 'fv-house-b', 'fv-house-c', 'fv-tree-house', 'fv-mill', 'fv-mill-blades', 'fv-shroom-a', 'fv-shroom-b', 'fv-shroom-c',
  'fv-shroom-group', 'fv-tree-a', 'fv-tree-b', 'fv-pine', 'fv-flower', 'fv-bush', 'fv-stump', 'fv-lamp', 'fv-bridge-tower', 'fv-hill',
]);

/** 模型來源：沒換就讀 scenery-models.js；測試與截圖腳本用 night-market.js 的 useKitSource 換成自己的 */
export const fairyKit = (THREE, fine, name) => {
  const source = kitSource();
  return source ? source(THREE, fine, name) : (fine && sceneryKit(THREE, name)) || sceneryKit(THREE, `${name}-low`) || null;
};

/** 精靈村模型有沒有齊：少一個零件就整張地圖維持原本的森林 */
export function fairyReady(THREE, track, fine) {
  return track.theme.deco === 'trees' && FAIRY_PARTS.every((name) => !!fairyKit(THREE, fine, name));
}

/** 場地大小的世界座標範圍（遠景圓丘的邊界） */
const BOUNDS = Object.freeze({ x0: -1500, x1: WORLD.w + 1500, y0: -1500, y1: WORLD.h + 1500 });

/**
 * 材質（每個場景一份）：body 是乾淨的頂點色材質（電腦版標準材質、手機 Lambert，沒有任何貼圖），
 * glow 不受光，prop 是模型用的：同一個零件的 paint 與 glow 併在一個幾何裡，glow 的頂點（aGlow = 1）不吃光、直接發亮。
 */
export function fairyMaterials(ctx) {
  const { THREE, q } = ctx;
  if (ctx.fvMat) return ctx.fvMat;
  const solid = (extra = {}) => (q.pbr
    ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, envMapIntensity: 0.35, ...extra })
    : new THREE.MeshLambertMaterial({ vertexColors: true, ...extra }));
  const body = solid({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const prop = solid({ roughness: 0.6 });
  prop.onBeforeCompile = (shader) => {
    shader.vertexShader = `attribute float aGlow;\nvarying float vGlow;\n${shader.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vGlow = aGlow;');
    shader.fragmentShader = `varying float vGlow;\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', '#include <color_fragment>\n  vec3 glowColor = diffuseColor.rgb * vGlow;\n  diffuseColor.rgb *= 1.0 - vGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += glowColor * 1.4;');
  };
  prop.customProgramCacheKey = () => 'fv-prop';
  ctx.fvMat = {
    body,
    prop,
    glow: glowing(THREE, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
  };
  return ctx.fvMat;
}

/** 大門、起點橫幅用的材質：頂點色一律吸附到調色盤（kit.js 的 surface() 會呼叫它，ctx.surfaceHook） */
export const fairySurfaceHook = (ctx) => paletteSurfaceHook(ctx, [...Object.values(FAIRY_COLOR), white], [violet, 0.18], 'fairy-snap');

// ---- 路面、護欄、橋、洞穴 ----

/** 護欄：兩道粗繩加中間一條藤蔓編成的帶狀網格（交叉的斜條）；位置照 barriers()，和引擎的碰撞一致。回傳圓胖木樁的位置 */
function vines(ctx, acc) {
  const { track } = ctx;
  const wall = barriers(track);
  const posts = [];
  const n = track.n;
  [-1, 1].forEach((side, ai) => {
    const w = (i) => wall[ai][((i % n) + n) % n] + 2;
    for (const [h, r] of [[6, 2.8], [23, 2.8]]) acc.body.strip(0, n, (i) => ring(side * w(i), h, r, wood));
    // 藤蔓網格：每兩個取樣點一組交叉的斜條，粗 3.2
    for (let i = 0; i < n; i += 2) {
      if (track.pts[i].tunnel) continue;
      const [a, b] = [w(i), w(i + 2)];
      const pt = (k, lat, h) => [...at(track, k, side * lat, h), leaf];
      acc.body.quad(pt(i, a, 7), pt(i + 2, b, 21), pt(i + 2, b, 24.2), pt(i, a, 10.2));
      acc.body.quad(pt(i, a, 21), pt(i + 2, b, 7), pt(i + 2, b, 10.2), pt(i, a, 24.2));
    }
    for (let i = 0; i < n; i += 6) {
      const p = track.pts[i];
      if (p.tunnel) continue;
      const lat = side * w(i);
      posts.push({ x: p.x + p.nx * lat, y: p.y + p.ny * lat, h: p.z - 6 });
    }
  });
  return posts;
}

/** 圓胖木樁：粗圓柱加頂上一顆奶油色的球 */
function postGeometry(THREE) {
  return mergeParts(THREE, [
    { geo: new THREE.CylinderGeometry(4.6, 5.6, 26, 10), at: [0, 7, 0], color: wood },
    { geo: new THREE.SphereGeometry(6.2, 10, 8), at: [0, 21, 0], color: cream },
  ]);
}

/** 吊橋塔柱的位置（取樣點，兩座）：模型沿 x 橫跨路面，內側半寬 256 */
export const BRIDGE_REACH = 256;

/** 吊橋：橋面兩側與橋底、粗圓吊索與吊桿；塔柱用模型 fv-bridge-tower（原點在路面中央，腳到 y=-120，高約 260） */
function bridge(ctx, acc, range) {
  const { THREE, track } = ctx;
  const { half } = trackInfo(track);
  const zone = fairyZoneOf(track, range.from + 4);
  const e = half + 9;
  const { body } = acc;
  body.strip(range.from, range.to, () => [[-half, 0.1, zone.deep], [-e, 0.1, zone.deep], [-e, -9, zone.deep], [-e * 0.6, -15, zone.deep], [e * 0.6, -15, zone.deep], [e, -9, zone.deep], [e, 0.1, zone.deep], [half, 0.1, zone.deep]]);
  // 圓胖的木色邊梁
  for (const side of [-1, 1]) body.strip(range.from, range.to, () => ring(side * (half + 7), -3, 9, wood, 8));
  // 主纜：兩塔之間垂下一道弧，塔外往橋頭收；粗 6.5 的圓管，每兩側一條，掛在塔柱內側
  const top = 118;
  const [t0, t1] = FV.towers;
  const sag = (i) => {
    const k = (i - t0) / (t1 - t0);
    if (k >= 0 && k <= 1) return 30 + (top - 30) * (2 * k - 1) ** 2;
    const out = k < 0 ? (i - range.from) / Math.max(1, t0 - range.from) : (range.to - i) / Math.max(1, range.to - t1);
    return lerp(10, top, Math.max(0, out));
  };
  for (const side of [-1, 1]) {
    body.strip(range.from, range.to, (i) => ring(side * BRIDGE_REACH, sag(i), 6.5, cream, 8));
    for (let i = range.from + 2; i < range.to - 1; i += 3) {
      const h = sag(i) - 6;
      if (h < 8) continue;
      const p = track.pts[i];
      acc.parts.push({ geo: new THREE.CylinderGeometry(2.4, 2.4, h, 8), at: [p.x + p.nx * side * BRIDGE_REACH, p.z + h / 2, p.y + p.ny * side * BRIDGE_REACH], color: pink });
    }
  }
}

/** 洞穴的尺寸：拱頂高度、洞壁往外的寬度（和原本的洞穴一樣，判定不變） */
export const CAVE_TOP = 88;
export const arch = (w, wall, top, segs = 12) => {
  const out = [[-w, -1]];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI;
    out.push([-Math.cos(a) * w, wall + Math.sin(a) * (top - wall)]);
  }
  out.push([w, -1]);
  return out;
};

/** 洞口的牆面：一整面山壁挖出拱形的洞（世界座標、頂點色），併進洞穴的外殼 */
export function caveFace(THREE, track, i, hill, wide, w, color) {
  const p = track.pts[i];
  const face = new THREE.Shape();
  face.moveTo(-wide, -40);
  for (let k = 0; k <= 14; k++) {
    const o = -wide + (k / 14) * wide * 2;
    face.lineTo(o, hill(i, o));
  }
  face.lineTo(wide, -40);
  face.closePath();
  const hole = new THREE.Path();
  arch(w + 2, 28, CAVE_TOP + 2).forEach(([x, y], k) => (k ? hole.lineTo(x, y) : hole.moveTo(x, y)));
  hole.closePath();
  face.holes.push(hole);
  const geo = new THREE.ShapeGeometry(face);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color(color);
  for (let v = 0; v < pos.count; v++) {
    const [lat, h] = [pos.getX(v), pos.getY(v)];
    pos.setXYZ(v, p.x + p.nx * lat, p.z + h, p.y + p.ny * lat);
    col.set([c.r, c.g, c.b], v * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

/** 洞穴一組水晶：幾根六角切面的粗晶柱加尖頂，面與面之間明暗分明（平整的切面），顏色由 instanceColor 染，底下埋進地面 */
function crystalGeometry(THREE) {
  const shaft = (r, len) => new THREE.CylinderGeometry(r * 0.82, r, len, 6, 1);
  const cap = (r, len) => new THREE.ConeGeometry(r * 0.82, len, 6, 1);
  const one = (r, len, tip, at, rot) => {
    const c = Math.cos(rot[2]);
    const s = Math.sin(rot[2]);
    // 柱身與尖頂一起繞底部傾斜
    const up = (h) => [at[0] - s * h, at[1] + c * h, at[2]];
    return [
      { geo: shaft(r, len), at: up(len / 2 - 4), rot, color: white },
      { geo: cap(r, tip), at: up(len - 4 + tip / 2), rot, color: white },
    ];
  };
  const geo = mergeParts(THREE, [
    ...one(10, 40, 24, [0, 0, 0], [0, 0, 0]),
    ...one(7, 28, 17, [-15, 0, 6], [0, 0, 0.42]),
    ...one(6, 22, 14, [14, 0, -5], [0, 0, -0.46]),
    ...one(5, 16, 11, [4, 0, 14], [0, 0, 0.2]),
  ]);
  // 平整切面：每個三角形各算法線，再依面向上色（朝光的面亮、背光的面暗，不會洗成一片白）
  geo.computeVertexNormals();
  const n = geo.attributes.normal;
  const col = geo.attributes.color;
  for (let v = 0; v < col.count; v++) {
    const lit = 0.66 + 0.34 * Math.max(0, n.getX(v) * 0.4 + n.getY(v) * 0.8 + n.getZ(v) * 0.45);
    col.setXYZ(v, lit, lit, lit);
  }
  return geo;
}

/**
 * 洞穴隧道：深紫的洞壁、上面蓋一座圓緩的草丘、兩端的洞口牆，加大顆發亮的水晶與幾圈發光的圓環。
 * 洞壁寬度與高度和原本一樣（half + 11、拱頂 88），引擎的判定不動。
 */
function cave(ctx, acc, mats) {
  const { THREE, track, group } = ctx;
  const { half } = trackInfo(track);
  const range = track.tunnels.find((t) => t.kind === 'cave');
  if (!range) return;
  const w = half + 7;
  const shape = arch(w + 4, 28, CAVE_TOP + 4, 14);
  // 洞壁：每 4 個取樣點換一階同色系的深淺
  acc.body.strip(range.from, range.to, (i) => shape.map(([x, y]) => [x, y, Math.floor(i / 4) % 2 ? mixHex(deepViolet, violet, 0.22) : deepViolet]));
  // 草丘：頂比拱頂高 30，往外接回地面
  const wide = half + 150;
  const hill = (i, off) => {
    const p = track.pts[i];
    const x = p.x + p.nx * off;
    const y = p.y + p.ny * off;
    const crest = CAVE_TOP + 30;
    return lerp(crest, naturalHeight(track, x, y) - 2 - p.z, smooth(half + 24, wide, Math.abs(off)));
  };
  const offs = Array.from({ length: 15 }, (_, k) => -wide + (k / 14) * wide * 2);
  acc.body.strip(range.from, range.to, (i) => offs.map((o) => [o, hill(i, o), Math.floor(i / 6) % 2 ? 0x54c862 : leaf]));
  for (const i of [range.from, range.to]) acc.paintGeos.push(caveFace(THREE, track, i, hill, wide, w, mixHex(deepViolet, violet, 0.5)));

  // 發光的圓環：洞口兩圈加洞裡每 16 個取樣點一圈，用 instanceColor 輪流染青綠、粉、發光黃
  const points = [];
  for (let k = 0; k <= 18; k++) {
    const a = (k / 18) * Math.PI;
    points.push(new THREE.Vector3(0, 28 + Math.sin(a) * (CAVE_TOP - 28), -Math.cos(a) * (w + 2)));
  }
  const hoop = mergeParts(THREE, [{ geo: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 36, 6, 8), color: white }]);
  const hoops = [range.from + 1, ...Array.from({ length: 4 }, (_, k) => range.from + 16 * (k + 1)), range.to - 1];
  const ribs = new THREE.InstancedMesh(hoop, mats.glow, hoops.length);
  ribs.name = 'fv-cave-rings';
  ribs.frustumCulled = false;
  const dummy = new THREE.Object3D();
  const tints = [teal, pink, glowYellow];
  hoops.forEach((i, k) => {
    const p = track.pts[i];
    dummy.position.set(p.x, p.z, p.y);
    dummy.rotation.set(0, -p.angle, 0);
    dummy.updateMatrix();
    ribs.setMatrixAt(k, dummy.matrix);
    ribs.setColorAt(k, new THREE.Color(tints[k % 3]));
  });
  group.add(ribs);

  // 水晶：成組長在兩側洞壁腳邊（左右交錯、不太密，每 9 個取樣點一組），洞頂再倒掛幾組
  const roofY = (lat) => {
    const k = shape.findIndex(([x]) => x >= lat);
    return k > 0 ? lerp(shape[k - 1][1], shape[k][1], (lat - shape[k - 1][0]) / (shape[k][0] - shape[k - 1][0] || 1)) : CAVE_TOP;
  };
  const tone = (t) => new THREE.Color(t).multiplyScalar(t === glowYellow ? 0.82 : 0.95);
  const gems = [];
  for (let i = range.from + 5, k = 0; i < range.to - 2; i += 9, k++) {
    const p = track.pts[i];
    const side = k % 2 ? 1 : -1;
    gems.push({ x: p.x + p.nx * side * (w - 4), y: p.y + p.ny * side * (w - 4), h: p.z - 2, yaw: -p.angle, flip: false, scale: 1 + rand(i, 62) * 0.3, tint: tone([teal, pink, glowYellow][k % 3]) });
  }
  for (let i = range.from + 14, k = 0; i < range.to - 8; i += 24, k++) {
    const p = track.pts[i];
    const lat = (k % 2 ? 1 : -1) * 105;
    gems.push({ x: p.x + p.nx * lat, y: p.y + p.ny * lat, h: p.z + roofY(Math.abs(lat)) + 3, yaw: -p.angle, flip: true, scale: 0.6, tint: tone([pink, teal, glowYellow][k % 3]) });
  }
  const crystals = new THREE.InstancedMesh(crystalGeometry(THREE), mats.glow, gems.length);
  crystals.name = 'fv-crystals';
  crystals.frustumCulled = false;
  gems.forEach((g, k) => {
    dummy.position.set(g.x, g.h, g.y);
    dummy.rotation.set(g.flip ? Math.PI : 0, g.yaw, 0);
    dummy.scale.setScalar(g.scale);
    dummy.updateMatrix();
    crystals.setMatrixAt(k, dummy.matrix);
    crystals.setColorAt(k, g.tint);
  });
  group.add(crystals);
}

// ---- 路旁的物件 ----

/** 各零件擺放用的半徑（世界單位），用來找不擋路、不重疊的位置 */
export const RADIUS = Object.freeze({
  'fv-house-a': 95, 'fv-house-b': 95, 'fv-house-c': 100, 'fv-tree-house': 150, 'fv-mill': 120,
  'fv-shroom-a': 100, 'fv-shroom-b': 80, 'fv-shroom-c': 42, 'fv-shroom-group': 46,
  'fv-tree-a': 78, 'fv-tree-b': 62, 'fv-pine': 62, 'fv-flower': 40, 'fv-bush': 36, 'fv-stump': 42, 'fv-lamp': 20, 'fv-hill': 300,
});

/**
 * 路旁成組的規劃：[起點取樣點, 側邊（1 或 -1，這一側放不下的成員就略過）, [[零件, 順路偏移（取樣點）, 往外多留（世界單位）]...]]。
 * 精靈村（1440～1820）最密，吊橋後的大下坡（約 960～1080）兩側近處有樹屋、大蘑菇與小屋；少而大，組與組之間留白。
 */
export const GROUPS = Object.freeze([
  // 村口大道：疏落的樹、小花與一兩間小屋
  [40, 1, [['fv-tree-a', 0, 20], ['fv-flower', 6, 0], ['fv-bush', -5, 10]]],
  [90, -1, [['fv-pine', 0, 20], ['fv-shroom-group', 7, 0], ['fv-flower', -6, 0]]],
  [150, 1, [['fv-house-a', 0, 20], ['fv-tree-b', 10, 30], ['fv-bush', -6, 0]]],
  [215, -1, [['fv-shroom-b', 0, 20], ['fv-flower', 7, 0], ['fv-stump', -7, 10]]],
  [275, 1, [['fv-tree-a', 0, 20], ['fv-pine', 9, 60], ['fv-shroom-group', -5, 0]]],
  [335, -1, [['fv-house-b', 0, 20], ['fv-flower', 8, 0], ['fv-pine', -8, 50]]],
  [395, 1, [['fv-shroom-a', 0, 30], ['fv-bush', 8, 0], ['fv-flower', -6, 0]]],
  [445, -1, [['fv-tree-b', 0, 20], ['fv-stump', 7, 0], ['fv-shroom-group', -7, 20]]],
  // 發光洞穴與爬坡：洞口兩邊各一朵大蘑菇
  [520, 1, [['fv-shroom-a', 0, 20], ['fv-shroom-group', 8, 0], ['fv-flower', -6, 0]]],
  [535, -1, [['fv-shroom-b', 0, 30], ['fv-bush', 7, 0]]],
  [650, 1, [['fv-shroom-b', 0, 30], ['fv-shroom-group', 8, 0], ['fv-stump', -6, 0]]],
  [665, -1, [['fv-shroom-a', 0, 20], ['fv-flower', 8, 0]]],
  [710, 1, [['fv-tree-a', 0, 20], ['fv-pine', 9, 40], ['fv-bush', -5, 0]]],
  [745, -1, [['fv-house-c', 0, 30], ['fv-shroom-group', 8, 0]]],
  // 樹頂吊橋與大下坡：衝過招牌往下，兩側近處是樹屋、大蘑菇與小屋
  [790, 1, [['fv-pine', 0, 30], ['fv-flower', 8, 0]]],
  [800, -1, [['fv-tree-b', 0, 30], ['fv-bush', 8, 0]]],
  // 吊橋左邊是湖、橋頭右邊是峽谷，近處的大物件從吊橋後面的平地開始：右手邊樹屋、大蘑菇、小屋，左手邊過了湖也接著放
  [905, -1, [['fv-shroom-a', 0, 20], ['fv-flower', 8, 0]]],
  [962, 1, [['fv-tree-house', 0, 0], ['fv-shroom-c', 12, 0], ['fv-flower', -6, 0]]],
  [1008, 1, [['fv-shroom-a', 0, 0], ['fv-shroom-group', 10, 0], ['fv-bush', -7, 0]]],
  [1040, 1, [['fv-house-a', 0, 0], ['fv-house-c', 12, 10], ['fv-flower', -6, 0]]],
  [976, 1, [['fv-house-b', 0, 0], ['fv-shroom-b', 14, 0], ['fv-flower', -6, 0]]],
  [990, 1, [['fv-house-c', 0, 40], ['fv-shroom-group', 10, 30], ['fv-bush', -6, 0]]],
  [1024, 1, [['fv-house-a', 0, 20], ['fv-shroom-c', 10, 0], ['fv-flower', -6, 0]]],
  [1060, 1, [['fv-tree-house', 0, 40], ['fv-house-b', 14, 0]]],
  [1064, -1, [['fv-house-c', 0, 10], ['fv-shroom-c', 10, 0]]],
  [1052, -1, [['fv-house-b', 0, 0], ['fv-shroom-b', 12, 10], ['fv-bush', -6, 0]]],
  [1078, 1, [['fv-shroom-b', 0, 10], ['fv-pine', 10, 40]]],
  [1070, -1, [['fv-shroom-a', 0, 0], ['fv-flower', 10, 0]]],
  // 蘑菇大 S：大蘑菇一朵接一朵，紅車與金幣的底色是奶油到橘
  [1100, -1, [['fv-shroom-a', 0, 20], ['fv-shroom-c', 9, 0], ['fv-flower', -6, 0]]],
  [1135, 1, [['fv-shroom-b', 0, 20], ['fv-shroom-group', 9, 0], ['fv-tree-b', -8, 60]]],
  [1175, -1, [['fv-shroom-a', 0, 20], ['fv-flower', 8, 0], ['fv-stump', -6, 10]]],
  [1215, 1, [['fv-shroom-b', 0, 30], ['fv-shroom-c', 8, 0], ['fv-bush', -6, 0]]],
  [1255, -1, [['fv-mill', 0, 30], ['fv-flower', 10, 0], ['fv-shroom-group', -8, 0]]],
  [1295, 1, [['fv-shroom-a', 0, 30], ['fv-shroom-group', 9, 0], ['fv-pine', -8, 60]]],
  [1335, -1, [['fv-shroom-b', 0, 20], ['fv-flower', 8, 0], ['fv-tree-a', -9, 50]]],
  [1375, 1, [['fv-shroom-a', 0, 30], ['fv-bush', 8, 0], ['fv-stump', -6, 0]]],
  [1415, -1, [['fv-shroom-b', 0, 30], ['fv-shroom-group', 8, 0]]],
  // 精靈村：最密，小屋、樹屋、磨坊成排
  [1450, 1, [['fv-house-a', 0, 10], ['fv-house-c', 9, 20], ['fv-flower', 4, 0]]],
  [1460, -1, [['fv-house-b', 0, 10], ['fv-tree-a', 10, 40], ['fv-bush', 4, 0]]],
  [1490, 1, [['fv-tree-house', 0, 0], ['fv-shroom-group', 12, 0], ['fv-flower', -6, 0]]],
  [1500, -1, [['fv-house-c', 0, 10], ['fv-house-a', 10, 20], ['fv-stump', 5, 0]]],
  [1535, 1, [['fv-house-b', 0, 10], ['fv-house-a', 10, 20], ['fv-bush', 5, 0]]],
  [1545, -1, [['fv-mill', 0, 10], ['fv-flower', 10, 0], ['fv-shroom-c', -7, 0]]],
  [1580, 1, [['fv-house-c', 0, 10], ['fv-shroom-b', 11, 20], ['fv-flower', 5, 0]]],
  [1590, -1, [['fv-house-a', 0, 10], ['fv-house-b', 10, 20], ['fv-bush', 5, 0]]],
  [1625, 1, [['fv-tree-house', 0, 0], ['fv-house-b', 12, 20], ['fv-flower', -6, 0]]],
  [1635, -1, [['fv-house-c', 0, 10], ['fv-shroom-group', 9, 0], ['fv-stump', 5, 0]]],
  [1670, 1, [['fv-house-a', 0, 10], ['fv-house-c', 10, 20], ['fv-bush', 5, 0]]],
  [1680, -1, [['fv-house-b', 0, 10], ['fv-house-a', 10, 20], ['fv-flower', 5, 0]]],
  [1715, 1, [['fv-mill', 0, 10], ['fv-shroom-c', 10, 0], ['fv-flower', -6, 0]]],
  [1725, -1, [['fv-house-c', 0, 10], ['fv-house-b', 10, 20], ['fv-bush', 5, 0]]],
  [1765, 1, [['fv-house-b', 0, 10], ['fv-shroom-b', 11, 20], ['fv-flower', 5, 0]]],
  [1775, -1, [['fv-house-a', 0, 10], ['fv-tree-b', 10, 40], ['fv-stump', 5, 0]]],
  [1805, 1, [['fv-shroom-group', 0, 10], ['fv-tree-a', 9, 40], ['fv-flower', -5, 0]]],
]);

/** 路燈：每隔幾個取樣點一盞，左右交錯，立在護欄外面，和對面的樹交錯 */
export const LAMP_EVERY = 38;

/** 林間的樹每隔幾個取樣點試放一棵 */
export const RING_EVERY = 7;

/** 招牌前面這一段不放東西（取樣點）：避免擋住來車看大招牌的視線；招牌後面沒有限制（衝過去往下看就是村子） */
export const SIGN_CLEAR = Object.freeze({ before: 70, after: 8 });
const nearSign = (i, n) => {
  const d = (((i - FV.crest) % n) + n) % n;
  return d < SIGN_CLEAR.after || d > n - SIGN_CLEAR.before;
};

/** 找不到位置時回傳 null。落腳點要是乾地（不在水裡），四周的高低差不超過 tol */
function landOk(track, x, y, r, tol = 22) {
  const h = groundHeight(track, x, y);
  if (waterLine(track, x, y) > -26) return false;
  for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r]]) {
    const [qx, qy] = [x + dx * 0.7, y + dy * 0.7];
    if (Math.abs(groundHeight(track, qx, qy) - h) > tol || waterLine(track, qx, qy) > -10) return false;
  }
  return true;
}

/**
 * 一個物件的落腳點：在取樣點 i 附近、路的 side 側，離路緣往外找一塊放得下半徑 r 的空地；
 * 離所有路段（不分高低）至少 half + r + 40，不出邊界，也不壓到已經放好的東西。
 * @returns {{x:number,y:number,i:number,r:number}|null}
 */
export function findSpot(track, i, side, r, taken, { extra = 0, offsets = [0, 4, -4, 8, -8, 14, -14, 22, -22, 34, -34], pads = [20, 60, 120, 220], tol = 22, outside = false } = {}) {
  const { half } = trackInfo(track);
  const { pts, n } = track;
  for (const di of offsets) {
    const k = (((i + di) % n) + n) % n;
    const p = pts[k];
    for (const pad of pads) {
      const lat = half + r + extra + pad;
      const x = p.x + p.nx * side * lat;
      const y = p.y + p.ny * side * lat;
      const box = outside ? BOUNDS : { x0: 0, y0: 0, x1: WORLD.w, y1: WORLD.h };
      if (x < box.x0 + r + 20 || y < box.y0 + r + 20 || x > box.x1 - r - 20 || y > box.y1 - r - 20) continue;
      if (!landOk(track, x, y, r, tol)) continue;
      if (nearestTrackDistance(track, x, y) < half + r + 40) continue;
      if (taken.some((t) => Math.hypot(t.x - x, t.y - y) < t.r + r + 24)) continue;
      return { x, y, i: k, r };
    }
  }
  return null;
}

/** 磨坊葉片的轉軸中心離磨坊原點的位置（模型 fv-mill-blades 的原點在轉軸中心） */
export const MILL_HUB = Object.freeze({ y: 206, z: 86 });

/** 洞穴裡的小蘑菇：縮小，貼著洞壁 */
const CAVE_SHROOM = 0.55;

const cache = new WeakMap();

/** 所有要擺的東西（同一份規劃給繪製與測試用）：{ name, x, y, h, rot, r, scale, kind, zone, i, side } */
export function fairySites(track) {
  if (cache.has(track)) return cache.get(track);
  const { half } = trackInfo(track);
  const { pts, n } = track;
  // 頒獎台那塊地要留空，比完賽才不會有東西長在台上
  const podium = PODIUM_SITES[track.id];
  const taken = podium ? [{ x: podium.x, y: podium.z, r: PODIUM_CLEAR * 2.2 }] : [];
  const out = [];
  const faceRoad = (p, side, jitter) => Math.atan2(-p.nx * side * 0.8 - Math.cos(p.angle) * 0.55, -p.ny * side * 0.8 - Math.sin(p.angle) * 0.55) + jitter;
  const add = (name, spot, side, o = {}) => {
    const p = pts[spot.i];
    taken.push(spot);
    out.push({ name, x: spot.x, y: spot.y, h: o.h ?? groundHeight(track, spot.x, spot.y) - 2, rot: o.rot ?? faceRoad(p, side, o.turn ?? 0), r: spot.r, scale: o.scale ?? 1, ring: o.ring ?? null, kind: o.kind ?? 'land', zone: fairyZoneOf(track, spot.i).id, i: spot.i, side });
  };
  // 成組的物件
  for (const [i0, side, members] of GROUPS) {
    for (const [name, di, extra] of members) {
      const r = RADIUS[name];
      if (nearSign(i0 + di, n)) continue;
      const spot = findSpot(track, i0 + di, side, r, taken, { extra, tol: name === 'fv-tree-house' || name === 'fv-shroom-a' ? 30 : 22 });
      if (spot && !nearSign(spot.i, n)) add(name, spot, side);
    }
  }
  // 洞穴裡兩側的發光小蘑菇：縮小貼著洞壁（半個身體嵌進洞壁，路面上看不到擋路）
  const range = track.tunnels.find((t) => t.kind === 'cave');
  if (range) {
    for (let i = range.from + 10, k = 0; i < range.to - 6; i += 18, k++) {
      const p = pts[i];
      const side = k % 2 ? -1 : 1;
      const lat = side * (half + 24);
      const [x, y] = [p.x + p.nx * lat, p.y + p.ny * lat];
      out.push({ name: k % 3 === 0 ? 'fv-shroom-group' : 'fv-shroom-c', x, y, h: p.z - 2, rot: rand(i, 71) * 6, r: 24, scale: CAVE_SHROOM, kind: 'cave', zone: 'cave', i, side });
    }
  }
  // 路燈與對面的樹，左右交錯
  const wall = barriers(track);
  const trees = ['fv-tree-a', 'fv-tree-b', 'fv-pine'];
  for (let i = 12, k = 0; i < n; i += LAMP_EVERY, k++) {
    const p = pts[i];
    const side = k % 2 ? 1 : -1;
    if (!p.wall && !nearSign(i, n)) {
      const lat = (wall[side > 0 ? 1 : 0][i] + 28) * side;
      const [x, y] = [p.x + p.nx * lat, p.y + p.ny * lat];
      if (landOk(track, x, y, 16, 30) && nearestTrackDistance(track, x, y) > half + 16 && !taken.some((t) => Math.hypot(t.x - x, t.y - y) < t.r + 22)) {
        taken.push({ x, y, r: 12 });
        out.push({ name: 'fv-lamp', x, y, h: groundHeight(track, x, y) - 1, rot: 0, r: 12, scale: 1, kind: 'land', zone: fairyZoneOf(track, i).id, i, side });
      }
    }
    const j = (i + LAMP_EVERY / 2) % n;
    const name = trees[Math.floor(rand(j, 81) * 3)];
    if (pts[j].wall || nearSign(j, n)) continue;
    const spot = findSpot(track, j, -side, RADIUS[name], taken, { extra: 20 + rand(j, 82) * 80, pads: [40, 100, 200, 320], offsets: [0, 5, -5, 10, -10] });
    if (spot && !nearSign(spot.i, n)) add(name, spot, -side, { turn: rand(j, 83) * 6 - 3 });
  }
  // 林間的樹：沿路兩側交錯，離路緣一段距離，讓整張圖有被樹林包圍的感覺，但不密到看不清彎道（手機只取偶數編號的）
  const woods = ['fv-tree-a', 'fv-tree-b', 'fv-pine', 'fv-pine', 'fv-tree-b'];
  for (let i = 5, k = 0; i < n; i += RING_EVERY, k++) {
    if (pts[i].wall || nearSign(i, n)) continue;
    const name = woods[Math.floor(rand(i, 111) * woods.length)];
    const side = k % 2 ? 1 : -1;
    const spot = findSpot(track, i, side, RADIUS[name], taken, { extra: 20 + rand(i, 112) * 140, pads: [30, 90, 170, 280], offsets: [0, 3, -3, 6, -6] });
    if (spot && !nearSign(spot.i, n)) add(name, spot, side, { turn: rand(i, 113) * 6 - 3, ring: k });
  }
  // 遠景圓丘：離路比較遠，繞著場地一圈，擺在場地內外都可以
  for (let i = 40, k = 0; i < n; i += 120, k++) {
    const sc = 0.9 + rand(i, 93) * 0.3;
    const side = k % 2 ? 1 : -1;
    const spot = findSpot(track, i, side, RADIUS['fv-hill'] * sc, taken, { extra: 500 + rand(i, 91) * 300, pads: [0, 250, 500, 800], offsets: [0, 20, -20, 45, -45, 80, -80], tol: 140, outside: true });
    if (spot) add('fv-hill', spot, side, { h: groundHeight(track, spot.x, spot.y) - 24, rot: rand(i, 92) * 6, scale: sc, kind: 'hill' });
  }
  cache.set(track, out);
  return out;
}

/** 大門換成蘑菇拱門：取樣點（全圖 3～4 座，和原本大門的取樣點錯開，不在橋上、洞穴裡） */
export const ARCH_SAMPLES = Object.freeze([150, 730, 1210, 1560]);

// ---- 地面 ----

/**
 * 地面：頂點色的大片乾淨的深淺綠色塊（三階），水邊是奶油色的淺灘，水底轉青綠；只有精靈村用。
 * depth 是每個頂點的水深（陸地為負），terrain 是 buildTerrain 做好的網格，換掉它的材質與顏色
 */
export function fairyGround(THREE, terrain, depth, q) {
  const base = { vertexColors: true, color: 0xffffff };
  terrain.material = q.pbr
    ? new THREE.MeshStandardMaterial({ ...base, roughness: 0.95, metalness: 0, envMapIntensity: 0.15 })
    : new THREE.MeshLambertMaterial(base);
  const pos = terrain.geometry.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const deep = new THREE.Color(0x24935a);
  const mid = new THREE.Color(0x3fb862);
  const light = new THREE.Color(0x72dc78);
  const village = new THREE.Color(0x1d8452);
  const sand = new THREE.Color(cream);
  const floor = new THREE.Color(0x6ee0c8);
  const deepWater = new THREE.Color(0x2aa8b8);
  for (let v = 0; v < pos.count; v++) {
    const [x, h, z] = [pos.getX(v), pos.getY(v), pos.getZ(v)];
    const d = depth[v];
    // 很低頻的格子：深、中、淺三階的大色塊，交界很窄
    const patch = 0.5 + 0.5 * Math.sin(x / 520 + Math.sin(z / 410) * 1.6);
    c.copy(deep).lerp(mid, smooth(0.3, 0.36, patch)).lerp(light, smooth(0.64, 0.7, patch));
    // 精靈村那一帶（賽道西側）地面再深一點，亮綠色的路才不會和草地混在一起
    c.lerp(village, smooth(1800, 1250, x) * 0.7);
    // 靠水的地方是奶油色的淺灘
    const beach = smooth(-70, -26, d) * smooth(40, 14, h);
    c.lerp(sand, beach);
    if (d > -26) c.lerp(sand, smooth(-26, 0, d));
    if (d > 0) c.copy(sand).lerp(floor, smooth(2, 16, d)).lerp(deepWater, smooth(22, 70, d));
    col.set([c.r, c.g, c.b], v * 3);
  }
  terrain.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
  terrain.name = 'terrain';
  return terrain;
}

/** 水面的三層色（淺、中、深）：青綠色的卡通水（ground.js 的 buildWater 用） */
export const FAIRY_WATER = Object.freeze([0x5ff0d0, 0x2fd0b0, 0x1f9fb8]);

// ---- 組裝 ----

/**
 * 蓋整圈蘑菇精靈村（road.js 的 buildRoad 呼叫）。模型沒齊就什麼都不做並回傳 null，整張地圖維持原本的森林。
 * 路面、護欄、橋身、洞壁併成兩三個網格，同種模型一個 InstancedMesh，繪圖呼叫才少。
 */
export function buildFairyForest(ctx) {
  const { THREE, track, group, tick, q } = ctx;
  const fine = q.crowd === 1;
  if (!fairyReady(THREE, track, fine)) return null;
  const kit = (name) => fairyKit(THREE, fine, name);
  const mats = fairyMaterials(ctx);
  const acc = { body: new Mesh(THREE, track), glow: new Mesh(THREE, track), parts: [], paintGeos: [], glowGeos: [] };

  for (const zone of FAIRY_ZONES) zoneRoad(ctx, acc, zone, 40, fairyRoadColor);
  const posts = vines(ctx, acc);
  for (const range of track.bridges) bridge(ctx, acc, range);
  cave(ctx, acc, mats);

  const dummy = new THREE.Object3D();
  const matrix = (x, h, y, rot, scale = 1) => {
    dummy.position.set(x, h, y);
    dummy.rotation.set(0, rot, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    return dummy.matrix.clone();
  };

  // 圓胖木樁
  const postMesh = new THREE.InstancedMesh(postGeometry(THREE), mats.body, posts.length);
  postMesh.name = 'fv-posts';
  postMesh.receiveShadow = true;
  posts.forEach((s, i) => postMesh.setMatrixAt(i, matrix(s.x, s.h, s.y, 0)));
  group.add(postMesh);

  // 路旁物件：同一種模型一個 InstancedMesh
  const byName = new Map();
  const push = (name, m) => {
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(m);
  };
  const mills = [];
  for (const s of fairySites(track)) {
    if (!fine && s.ring !== null && s.ring % 2) continue; // 手機的林間樹少一半
    push(s.name, matrix(s.x, s.h, s.y, s.rot, s.scale));
    if (s.name === 'fv-mill') mills.push(s);
  }
  for (const [name, list] of byName) spawn(ctx, mats, kit(name), list, name, { frustum: name === 'fv-hill' ? false : true });

  // 磨坊的葉片：繞轉軸慢慢轉
  if (mills.length) {
    const blades = spawn(ctx, mats, kit('fv-mill-blades'), mills.map((s) => matrix(s.x, s.h, s.y, s.rot)), 'fv-mill-blades');
    const hub = new THREE.Matrix4().makeTranslation(0, MILL_HUB.y, MILL_HUB.z);
    const spin = new THREE.Matrix4();
    const base = mills.map((s) => matrix(s.x, s.h, s.y, s.rot, s.scale).multiply(hub));
    const place = (t) => {
      base.forEach((m, i) => {
        spin.makeRotationZ(t * 0.35 + i * 1.3);
        blades.setMatrixAt(i, m.clone().multiply(spin));
      });
      blades.instanceMatrix.needsUpdate = true;
    };
    place(0);
    tick.push(place);
  }

  // 坡頂的大招牌：原點在路面中央，來車看到的是 +z 面
  const across = (i) => Math.atan2(-Math.cos(track.pts[i].angle), -Math.sin(track.pts[i].angle));
  const crest = track.pts[FV.crest];
  spawn(ctx, mats, kit('fv-sign'), [matrix(crest.x, crest.z, crest.y, across(FV.crest))], 'fv-sign', { frustum: false });
  signFeet(ctx, acc, kit('fv-sign'), FV.crest, darkWood);

  // 蘑菇拱門：跨在路上，取代原本的大門
  spawn(ctx, mats, kit('fv-arch'), ARCH_SAMPLES.map((i) => matrix(track.pts[i].x, track.pts[i].z, track.pts[i].y, across(i))), 'fv-arch', { frustum: false });
  // 吊橋塔柱
  if (track.bridges.length) spawn(ctx, mats, kit('fv-bridge-tower'), FV.towers.map((i) => matrix(track.pts[i].x, track.pts[i].z, track.pts[i].y, across(i))), 'fv-bridge-tower', { frustum: false });

  fireflies(ctx);

  const bodyGeo = joined(THREE, [acc.body.geometry(), acc.parts.length ? mergeParts(THREE, acc.parts) : null, ...acc.paintGeos]);
  const body = new THREE.Mesh(bodyGeo, mats.body);
  body.name = 'fv-body';
  body.receiveShadow = true;
  body.castShadow = false;
  const glow = new THREE.Mesh(joined(THREE, [acc.glow.geometry(), ...acc.glowGeos]), mats.glow);
  glow.name = 'fv-glow';
  group.add(body, glow);
  return { body, glow };
}

/** 螢火蟲：少量發光的小光點，沿著賽道兩側慢慢飄（一次繪圖呼叫） */
function fireflies(ctx) {
  const { THREE, track, group, tick, q } = ctx;
  const count = q.crowd < 1 ? 36 : 72;
  const { half } = trackInfo(track);
  const pos = new Float32Array(count * 3);
  const base = Array.from({ length: count }, (_, i) => {
    const p = track.pts[Math.floor(rand(i, 501) * track.n)];
    const off = (rand(i, 502) < 0.5 ? -1 : 1) * (half + 40 + rand(i, 503) * 360);
    return [p.x + p.nx * off, p.z + 30 + rand(i, 504) * 110, p.y + p.ny * off];
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const flies = new THREE.Points(geo, new THREE.PointsMaterial({ color: glowYellow, map: tex.softSpot(THREE, 32), size: 16, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  flies.frustumCulled = false;
  flies.name = 'fv-fireflies';
  group.add(flies);
  const drift = (t) => {
    base.forEach(([x, y, z], i) => pos.set([x + Math.sin(t * 0.18 + i) * 22, y + Math.sin(t * 0.25 + i * 1.7) * 10, z + Math.cos(t * 0.15 + i) * 22], i * 3));
    geo.attributes.position.needsUpdate = true;
  };
  drift(0);
  tick.push(drift);
}
