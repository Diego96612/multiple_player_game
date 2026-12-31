// 裂谷峭壁整圈的卡通風「礦車遊樂園」（docs/CARTOON-STYLE.md，和夜市、海盜港、精靈村同一款遊戲，但是陽光燦爛的上午沙漠峽谷）：
// 路面分五區，每區一個底色（見 MINE_ZONES），乾淨的色塊加粗邊線與稀疏的大箭頭，交界一排格子色塊；
// 護欄是粗木樁加鐵軌感的橫桿與木斜撐編成的帶狀網格；礦坑橋改成粗木桁架橋，底下是青藍色的卡通河；
// 最高點（MV.crest）立一塊「礦車樂園」大招牌，衝過招牌往下看就是整個遊樂園（摩天輪、車站、井架、大寶石、商店）；
// 賽尾直線有一圈高架的礦車軌道（雲霄飛車），兩次從路面上方跨過去，幾列礦車慢慢繞圈；
// 兩個洞穴是深藍紫的礦坑，木支撐框加成組發亮的大寶石與礦燈；山壁是大塊圓潤、水平大色帶的橘紅岩壁（地形在 terrain.js，顏色在這裡的 mineGround）；
// 路旁只有少而大、成組的物件，遠景是平頂山，天上有慢慢飄的熱氣球。
// 模型（models/mine.bin 與 mine-low.bin，tools/blender/mine.py）沒載到時，mineReady 回傳 false，整張地圖維持原本的裂谷；
// 這裡沒有任何程式拼的備用造型（木桁架、護欄、岩壁是路面與地形的一部分，不是模型的備用品）。
// 模型來源和夜市、海盜港、精靈村共用同一個掛鉤（night-market.js 的 useKitSource）。
import { barriers, fbm, getFlats, groundDistance, groundHeight, lerp, naturalHeight, rand, setFlats, smooth, trackInfo, waterLine } from './terrain.js';
import { MINE_LOOK } from './looks.js';
import { PODIUM_CLEAR, PODIUM_SITES } from './sites.js';
import { glowing } from './parts.js';
import { mergeParts } from './models.js';
import { sceneryKit } from './scenery-models.js';
import { Mesh, joined, kitSource, spawn } from './night-market.js';
import { nearestTrackDistance, paletteSurfaceHook } from './neon-town.js';
import { at, mixHex, ring, signFeet, zoneRoad } from './pirate-bay.js';
import { CAVE_TOP, arch, findSpot } from './fairy-forest.js';

/** 調色盤：只有這十三個顏色（工作單規定） */
export const MINE_COLOR = Object.freeze({
  orange: 0xf08a4b, red: 0xd9583b, sand: 0xffd98a, cream: 0xfff2d0, cyan: 0x27b4e8, navy: 0x20386e, teal: 0x35e0d0, violet: 0xa45cf5, pink: 0xff6fae, yellow: 0xffcf2e, wood: 0xb8773c, darkWood: 0x5f3a24, cactus: 0x4fb35a,
});
const { orange, red, sand, cream, cyan, navy, teal, violet, pink, yellow, wood, darkWood } = MINE_COLOR;
const white = 0xffffff;

/** 場景的關鍵取樣點：坡頂（大招牌），過了招牌就是大下坡 */
export const MV = Object.freeze({ crest: 958 });

/**
 * 整圈裂谷的五個區域（取樣點，頭尾相接）：每區一個底色 road（每 80 長換一階同色系深淺），deep 是同色相暗一階（橋底、格子色塊用），
 * edge 是外側粗亮色邊線（內側固定一條粗白線）、arrow 是大箭頭顏色、shoulder 是路緣到護欄之間的地面色。所有底色都只放在這裡。
 * 路面一律是藍、沙黃、紫、青綠，不用岩橘岩紅，才不會和岩壁、紅車混在一起。
 */
export const MINE_ZONES = Object.freeze([
  Object.freeze({ id: 'gate', name: '樂園大門大道', from: 0, to: 480, road: 0x27b4e8, deep: 0x1a86b8, edge: yellow, arrow: cream, shoulder: sand }),
  Object.freeze({ id: 'bridge', name: '礦坑橋與第一洞穴', from: 480, to: 760, road: 0x3366d6, deep: navy, edge: teal, arrow: cream, shoulder: sand }),
  Object.freeze({ id: 'station', name: '山頂車站', from: 760, to: 1000, road: 0xffc533, deep: 0xe0961c, edge: navy, arrow: navy, shoulder: orange }),
  Object.freeze({ id: 'coaster', name: '礦車大下坡', from: 1000, to: 1320, road: 0xa45cf5, deep: 0x6a38b8, edge: yellow, arrow: cream, shoulder: sand }),
  Object.freeze({ id: 'plaza', name: '寶石廣場', from: 1320, to: 1608, road: 0x2bd9a8, deep: 0x1a9a84, edge: pink, arrow: cream, shoulder: sand }),
]);

/** 取樣點 i 屬於哪一區（i 可以超出範圍，會繞回來） */
export function mineZoneOf(track, i) {
  const k = ((i % track.n) + track.n) % track.n;
  return MINE_ZONES.find((z) => k >= z.from && k < z.to) ?? MINE_ZONES[MINE_ZONES.length - 1];
}

/** 一定要有的模型零件（每個還有 -low 手機版）；mn-wheel-bucket 晚到，有了才畫礦斗（見 buildMineValley） */
export const MINE_PARTS = Object.freeze([
  'mn-sign', 'mn-arch', 'mn-cart', 'mn-rail', 'mn-trestle', 'mn-station', 'mn-tower', 'mn-tower-wheel', 'mn-wheel', 'mn-wheel-ring',
  'mn-shop-a', 'mn-shop-b', 'mn-gem-a', 'mn-gem-b', 'mn-gem-c', 'mn-rock-a', 'mn-rock-b', 'mn-rock-c', 'mn-cactus-a', 'mn-cactus-b',
  'mn-crate', 'mn-lamp', 'mn-balloon', 'mn-mesa',
]);

/** 轉輪的轉軸中心離模型原點的高度（tools/blender/mine.py 的 TOWER_HUB、WHEEL_HUB，測試會對照）與礦斗的掛點半徑 */
export const HUB = Object.freeze({ tower: 330, wheel: 240, bucketRadius: 176 });

/** 模型來源：沒換就讀 scenery-models.js；測試與截圖腳本用 night-market.js 的 useKitSource 換成自己的 */
export const mineKit = (THREE, fine, name) => {
  const source = kitSource();
  return source ? source(THREE, fine, name) : (fine && sceneryKit(THREE, name)) || sceneryKit(THREE, `${name}-low`) || null;
};

/** 礦車遊樂園模型有沒有齊：少一個零件就整張地圖維持原本的裂谷 */
export function mineReady(THREE, track, fine) {
  return track.theme.deco === 'valley' && MINE_PARTS.every((name) => !!mineKit(THREE, fine, name));
}

/**
 * 材質（每個場景一份）：body 是乾淨的頂點色材質（電腦版標準材質、手機 Lambert，沒有任何貼圖），
 * glow 不受光，prop 是模型用的：同一個零件的 paint 與 glow 併在一個幾何裡，glow 的頂點（aGlow = 1）不吃光、直接發亮。
 */
export function mineMaterials(ctx) {
  const { THREE, q } = ctx;
  if (ctx.mnMat) return ctx.mnMat;
  const solid = (extra = {}) => (q.pbr
    ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, envMapIntensity: 0.35, ...extra })
    : new THREE.MeshLambertMaterial({ vertexColors: true, ...extra }));
  const body = solid({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const prop = solid({ roughness: 0.6 });
  prop.onBeforeCompile = (shader) => {
    shader.vertexShader = `attribute float aGlow;\nvarying float vGlow;\n${shader.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vGlow = aGlow;');
    shader.fragmentShader = `varying float vGlow;\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', '#include <color_fragment>\n  vec3 glowColor = diffuseColor.rgb * vGlow;\n  diffuseColor.rgb *= 1.0 - vGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += glowColor * 1.2;');
  };
  prop.customProgramCacheKey = () => 'mn-prop';
  ctx.mnMat = {
    body,
    prop,
    glow: glowing(THREE, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
  };
  return ctx.mnMat;
}

/** 大門、起點橫幅用的材質：頂點色一律吸附到調色盤（kit.js 的 surface() 會呼叫它，ctx.surfaceHook） */
export const mineSurfaceHook = (ctx) => paletteSurfaceHook(ctx, [...Object.values(MINE_COLOR), white], [cream, 0.14], 'mine-snap');

/** 岩壁的水平大色帶：每條 62 厚，岩橘、淺橘、岩紅、岩橘輪流，色帶之間只有一小段漸層 */
const BANDS = Object.freeze([orange, mixHex(orange, sand, 0.4), red, orange]);
export function rockBand(h) {
  const k = h / 62;
  const i = Math.floor(k);
  const n = BANDS.length;
  return mixHex(BANDS[((i % n) + n) % n], BANDS[(((i + 1) % n) + n) % n], smooth(0.9, 1, k - i));
}

/**
 * 岩石材質：aRock 超過一半的地方，在著色器裡逐點照絕對高度上水平大色帶（和 rockBand 同一組顏色與厚度）。
 * 不塗在頂點上，因為地形的格子很粗，頂點之間混色會變成髒斑塊；逐點算的分界永遠是乾淨的水平線，只加一點很緩的起伏。
 */
export function rockMaterial(THREE, q, extra = {}) {
  const base = { vertexColors: true, color: 0xffffff, ...extra };
  const mat = q.pbr
    ? new THREE.MeshStandardMaterial({ ...base, roughness: 0.95, metalness: 0, envMapIntensity: 0.15 })
    : new THREE.MeshLambertMaterial(base);
  const colors = BANDS.map((hex) => new THREE.Color(hex)).map((c) => `vec3(${[c.r, c.g, c.b].map((v) => v.toFixed(5)).join(', ')})`);
  const pick = colors.map((c, i) => `if (k < ${i + 0.5}) return ${c};`).join('\n  ');
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = `attribute float aRock;\nvarying float vRock;\nvarying vec3 vRockPos;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vRock = aRock;\n  vRockPos = (modelMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = `varying float vRock;\nvarying vec3 vRockPos;\nvec3 rockTone(float i) {\n  float k = mod(i, ${BANDS.length.toFixed(1)});\n  ${pick}\n  return ${colors[0]};\n}\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>
  float rockH = (vRockPos.y + sin(vRockPos.x / 210.0) * 6.0 + sin(vRockPos.z / 170.0) * 6.0) / 62.0;
  float rockSoft = max(fwidth(rockH), 0.02);
  vec3 rockColor = mix(rockTone(floor(rockH)), rockTone(floor(rockH) + 1.0), smoothstep(1.0 - rockSoft, 1.0, fract(rockH)));
  float rockEdge = max(fwidth(vRock), 0.02);
  diffuseColor.rgb = mix(diffuseColor.rgb, rockColor, smoothstep(0.5 - rockEdge, 0.5 + rockEdge, vRock));`);
  };
  mat.customProgramCacheKey = () => 'mn-rock';
  return mat;
}

/** 把每個頂點的值和相鄰頂點平均，重複 times 次：values 是每頂點 size 個數字的陣列，直接改寫；keep(v) 為 true 的頂點不動 */
export function relax(index, values, size, times, keep) {
  const count = values.length / size;
  for (let t = 0; t < times; t++) {
    const sum = new Float32Array(values);
    const hits = new Float32Array(count).fill(1);
    for (let k = 0; k < index.count; k += 3) {
      for (let e = 0; e < 3; e++) {
        const [a, b] = [index.getX(k + e), index.getX(k + ((e + 1) % 3))];
        for (let j = 0; j < size; j++) {
          sum[a * size + j] += values[b * size + j];
          sum[b * size + j] += values[a * size + j];
        }
        hits[a]++;
        hits[b]++;
      }
    }
    for (let v = 0; v < count; v++) if (!keep?.(v)) for (let j = 0; j < size; j++) values[v * size + j] = sum[v * size + j] / hits[v];
  }
}

// ---- 路面、護欄、橋、洞穴 ----

/** 護欄：下面一根木橫桿、上面一根深藍鐵軌感的橫桿，中間是交叉的木斜撐編成的帶狀網格；位置照 barriers()，和引擎的碰撞一致。回傳粗木樁的位置 */
function fence(ctx, acc) {
  const { track } = ctx;
  const wall = barriers(track);
  const posts = [];
  const n = track.n;
  [-1, 1].forEach((side, ai) => {
    const w = (i) => wall[ai][((i % n) + n) % n] + 2;
    acc.body.strip(0, n, (i) => ring(side * w(i), 7, 3.2, wood));
    acc.body.strip(0, n, (i) => ring(side * w(i), 26, 3, navy));
    for (let i = 0; i < n; i += 2) {
      if (track.pts[i].tunnel) continue;
      const [a, b] = [w(i), w(i + 2)];
      const pt = (k, lat, h) => [...at(track, k, lat, h), wood];
      acc.body.quad(pt(i, a, 8), pt(i + 2, b, 23), pt(i + 2, b, 26), pt(i, a, 11));
      acc.body.quad(pt(i, a, 23), pt(i + 2, b, 8), pt(i + 2, b, 11), pt(i, a, 26));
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

/** 粗木樁：粗圓柱加頂上一顆奶油色的圓帽 */
function postGeometry(THREE) {
  return mergeParts(THREE, [
    { geo: new THREE.CylinderGeometry(5.6, 6.6, 28, 10), at: [0, 8, 0], color: darkWood },
    { geo: new THREE.CylinderGeometry(6.6, 6.6, 5, 10), at: [0, 24, 0], color: cream },
  ]);
}

/** 沿兩個世界座標點之間的圓柱（桁架的斜桿用），端點是 [x, 高, y] */
function beam(THREE, a, b, r, color) {
  const [va, vb] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
  const dir = vb.clone().sub(va);
  const turn = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()));
  return { geo: new THREE.CylinderGeometry(r, r, dir.length() + 1, 8), at: va.add(vb).multiplyScalar(0.5).toArray(), rot: [turn.x, turn.y, turn.z], color };
}

/** 礦坑橋：橋面兩側與橋底（頂面由路面畫）、粗木桁架（上弦梁、立柱、交叉斜桿）、橋墩；底下的河由 ground.js 畫成青藍色 */
function bridge(ctx, acc, range) {
  const { THREE, track } = ctx;
  const { half } = trackInfo(track);
  const zone = mineZoneOf(track, range.from + 4);
  const e = half + 9;
  const { body } = acc;
  body.strip(range.from, range.to, () => [[-half, 0.1, zone.deep], [-e, 0.1, zone.deep], [-e, -9, zone.deep], [-e * 0.6, -15, zone.deep], [e * 0.6, -15, zone.deep], [e, -9, zone.deep], [e, 0.1, zone.deep], [half, 0.1, zone.deep]]);
  for (const side of [-1, 1]) {
    // 下弦梁與上弦梁：兩根粗圓木
    body.strip(range.from, range.to, () => ring(side * (half + 7), -3, 9, wood, 8));
    body.strip(range.from, range.to, () => ring(side * (half + 7), 74, 7.5, wood, 8));
    for (let i = range.from + 2; i + 6 <= range.to - 1; i += 6) {
      const p = track.pts[i];
      const q = track.pts[i + 6];
      const lat = side * (half + 7);
      const foot = (pt) => [pt.x + pt.nx * lat, pt.z - 3, pt.y + pt.ny * lat];
      const head = (pt) => [pt.x + pt.nx * lat, pt.z + 74, pt.y + pt.ny * lat];
      acc.parts.push({ geo: new THREE.CylinderGeometry(5.5, 5.5, 77, 8), at: [foot(p)[0], p.z + 35.5, foot(p)[2]], color: darkWood });
      // 交叉斜桿：每一格兩根
      acc.parts.push(beam(THREE, foot(p), head(q), 3.2, wood), beam(THREE, head(p), foot(q), 3.2, wood));
    }
    // 橋墩：每 8 個取樣點一對粗木柱落到河谷的地面，中間一道斜撐
    for (let i = range.from + 4; i < range.to - 2; i += 8) {
      const p = track.pts[i];
      const x = p.x + p.nx * side * (half - 40);
      const y = p.y + p.ny * side * (half - 40);
      const ground = groundHeight(track, x, y) - 6;
      const h = p.z - 14 - ground;
      if (h > 6) acc.parts.push({ geo: new THREE.CylinderGeometry(11, 14, h, 10), at: [x, ground + h / 2, y], color: darkWood });
    }
  }
}

/** 岩丘的橫向取樣：洞口邊緣（±rim）一定有一條線，正面和頂面用同一組，接起來才沒有縫 */
const hillOffsets = (wide, rim) => {
  const list = Array.from({ length: 49 }, (_, k) => -wide + (k / 48) * wide * 2).filter((o) => Math.abs(Math.abs(o) - rim) > 6);
  return [...list, -rim, rim].sort((a, b) => a - b);
};

/**
 * 洞穴的岩山（一整個平滑的網格）：頂面沿路往前，兩端是往外鼓的正面，下緣接洞口圓拱、兩側落到地面以下。
 * 頂點全部共用，法線才是平滑的；顏色由 rockMaterial 逐點上水平色帶
 */
export function caveHill(THREE, track, range, hill, wide, w) {
  const rim = w + 4;
  const mouth = arch(rim, 28, CAVE_TOP + 4, 28);
  const lip = (o) => {
    if (Math.abs(o) > rim) return -40;
    let best = 28;
    for (let k = 1; k < mouth.length; k++) {
      const [a, b] = [mouth[k - 1], mouth[k]];
      const [lo, hi] = a[0] < b[0] ? [a, b] : [b, a];
      if (o >= lo[0] && o <= hi[0] && hi[0] - lo[0] > 1e-3) best = Math.max(best, lerp(lo[1], hi[1], (o - lo[0]) / (hi[0] - lo[0])));
    }
    return best;
  };
  const offs = hillOffsets(wide, rim);
  const rows = [];
  const STEPS = 12;
  const point = (i, o, y, out) => {
    const p = track.pts[i];
    return [p.x + p.nx * o + Math.cos(p.angle) * out, p.z + y, p.y + p.ny * o + Math.sin(p.angle) * out];
  };
  const face = (i, dir, t) => offs.map((o) => point(i, o, lerp(lip(o), Math.max(hill(i, o), lip(o)), t), dir * (4 * (1 - t) + 34 * Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.08)))));
  for (let k = 0; k < STEPS; k++) rows.push(face(range.from, -1, k / STEPS));
  for (let i = range.from; i <= range.to; i += 2) rows.push(offs.map((o) => point(i, o, hill(i, o), 0)));
  for (let k = STEPS - 1; k >= 0; k--) rows.push(face(range.to, 1, k / STEPS));
  const geo = new THREE.BufferGeometry();
  const index = [];
  const cols = offs.length;
  for (let a = 0; a + 1 < rows.length; a++) {
    for (let b = 0; b + 1 < cols; b++) {
      const v = a * cols + b;
      index.push(v, v + 1, v + cols, v + 1, v + cols + 1, v + cols);
    }
  }
  const count = rows.length * cols;
  geo.setAttribute('position', new THREE.Float32BufferAttribute(rows.flat(2), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3).fill(1), 3));
  geo.setAttribute('aRock', new THREE.BufferAttribute(new Float32Array(count).fill(1), 1));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

/** 洞穴的外殼、洞口與山丘（世界座標的網格）：回傳洞穴的範圍 */
function caveShell(ctx, acc) {
  const { THREE, track } = ctx;
  const { half } = trackInfo(track);
  const w = half + 7;
  const shape = arch(w + 4, 28, CAVE_TOP + 4, 14);
  const wide = half + 150;
  const ranges = track.tunnels.filter((t) => t.kind === 'cave');
  for (const range of ranges) {
    // 洞壁：深藍紫，每 4 個取樣點換一階同色系的深淺
    acc.body.strip(range.from, range.to, (i) => shape.map(([x, y]) => [x, y, Math.floor(i / 4) % 2 ? mixHex(navy, violet, 0.3) : mixHex(navy, violet, 0.14)]));
    // 岩丘：圓拱形的山，頂比拱頂高 34～110，往外接回地面，顏色是水平的岩橘大色帶
    const hill = (i, off) => {
      const p = track.pts[i];
      const dome = CAVE_TOP + 34 + 76 * Math.sqrt(Math.max(0, 1 - (off / (half + 110)) ** 2));
      return lerp(dome, naturalHeight(track, p.x + p.nx * off, p.y + p.ny * off) - 2 - p.z, smooth(half + 60, wide, Math.abs(off)));
    };
    const mesh = new THREE.Mesh(caveHill(THREE, track, range, hill, wide, w), rockMaterial(THREE, ctx.q, { side: THREE.DoubleSide }));
    mesh.name = `mn-cave-hill-${range.from}`;
    mesh.receiveShadow = true;
    ctx.group.add(mesh);
  }
  return { ranges, shape, w };
}

/** 洞穴的木支撐框：沿洞壁圓拱的粗圓木，每 12 個取樣點一座，用 instanceColor 輪流染木色與深木色 */
function caveFrames(ctx, mats, ranges, w) {
  const { THREE, track, group } = ctx;
  const points = arch(w + 1, 28, CAVE_TOP - 4, 14).map(([x, y]) => new THREE.Vector3(0, y, x));
  const geo = mergeParts(THREE, [{ geo: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 48, 6, 6), color: white }]);
  const list = ranges.flatMap((r) => Array.from({ length: Math.floor((r.to - r.from) / 12) }, (_, k) => r.from + 6 + k * 12));
  const dummy = new THREE.Object3D();
  const mesh = new THREE.InstancedMesh(geo, mats.body, list.length);
  mesh.name = 'mn-cave-frames';
  mesh.frustumCulled = false;
  list.forEach((i, k) => {
    const p = track.pts[i];
    dummy.position.set(p.x, p.z, p.y);
    dummy.rotation.set(0, -p.angle, 0);
    dummy.updateMatrix();
    mesh.setMatrixAt(k, dummy.matrix);
    mesh.setColorAt(k, new THREE.Color(k % 2 ? darkWood : wood));
  });
  group.add(mesh);
  // 洞口外圈的粗木框：比支撐框粗，立在岩山正面往外一點
  const frame = mergeParts(THREE, [{ geo: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arch(w + 5, 28, CAVE_TOP + 5, 14).map(([x, y]) => new THREE.Vector3(0, y, x))), 48, 12, 8), color: white }]);
  const ends = ranges.flatMap((r) => [[r.from, -1], [r.to, 1]]);
  const portal = new THREE.InstancedMesh(frame, mats.body, ends.length);
  portal.name = 'mn-cave-portal';
  portal.frustumCulled = false;
  ends.forEach(([i, out], k) => {
    const p = track.pts[i];
    dummy.position.set(p.x + Math.cos(p.angle) * out * 7, p.z, p.y + Math.sin(p.angle) * out * 7);
    dummy.rotation.set(0, -p.angle, 0);
    dummy.updateMatrix();
    portal.setMatrixAt(k, dummy.matrix);
    portal.setColorAt(k, new THREE.Color(wood));
  });
  group.add(portal);
}

// ---- 高架礦車軌道（雲霄飛車） ----

/**
 * 賽尾直線（寶石廣場）旁的一圈高架軌道：在路的座標（u 是沿路的距離，v 是離中心線的側向）裡是一個圓角長方形，
 * 兩條長邊在離中心線 reach 外，兩條短邊橫跨在路面上方（兩次跨路，柱子都在 supportMin 以外）；高度會起伏，跨路時抬到最高。
 */
export const COASTER = Object.freeze({ from: 1380, to: 1530, reach: 450, corner: 170, supportMin: 320, spanClear: 215, speed: 58 });

const coasterCache = new WeakMap();

/** 軌道的每一個節點與每一段、柱子的位置（同一份給繪製與測試用）；節點是 {x, y, z, u, v, s}，z 是世界高度，y 是世界的 z 座標 */
export function coasterPath(track) {
  const cached = coasterCache.get(track);
  if (cached && cached.toon === MINE_LOOK.toon) return cached;
  const { from, to, reach, corner: rc, supportMin } = COASTER;
  const [u0, u1] = [from * track.spacing, to * track.spacing];
  // 一圈的基本線段：直線 [起點, 終點] 與圓角 [圓心, 起始角, 終止角]，逆時針
  const prims = [
    ['line', [u0 + rc, -reach], [u1 - rc, -reach]],
    ['arc', [u1 - rc, -reach + rc], -Math.PI / 2, 0],
    ['line', [u1, -reach + rc], [u1, reach - rc]],
    ['arc', [u1 - rc, reach - rc], 0, Math.PI / 2],
    ['line', [u1 - rc, reach], [u0 + rc, reach]],
    ['arc', [u0 + rc, reach - rc], Math.PI / 2, Math.PI],
    ['line', [u0, reach - rc], [u0, -reach + rc]],
    ['arc', [u0 + rc, -reach + rc], Math.PI, Math.PI * 1.5],
  ];
  const knots = [];
  for (const [kind, a, b, c] of prims) {
    if (kind === 'line') {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const count = Math.ceil(len / 60);
      for (let k = 0; k < count; k++) knots.push({ u: lerp(a[0], b[0], k / count), v: lerp(a[1], b[1], k / count) });
    } else {
      const count = Math.ceil((rc * Math.abs(c - b)) / 24);
      for (let k = 0; k < count; k++) {
        const ang = lerp(b, c, k / count);
        knots.push({ u: a[0] + Math.cos(ang) * rc, v: a[1] + Math.sin(ang) * rc });
      }
    }
  }
  // 沿路累計的長度與高度：高度是路面加上起伏（跨路的那一段再抬高，淨空至少 spanClear）
  let s = 0;
  knots.forEach((k, i) => {
    if (i) s += Math.hypot(k.u - knots[i - 1].u, k.v - knots[i - 1].v);
    k.s = s;
  });
  const length = s + Math.hypot(knots[0].u - knots.at(-1).u, knots[0].v - knots.at(-1).v);
  for (const k of knots) {
    const hills = 170 + 38 * Math.sin((k.s / length) * Math.PI * 2 * 3 + 0.6) + 24 * Math.sin((k.s / length) * Math.PI * 2 * 7 + 2.1);
    const over = 1 - smooth(160, 450, Math.abs(k.v));
    const [x, h, y] = at(track, k.u / track.spacing, k.v, hills + 112 * over);
    // 離地至少 60：地形比路面高的地方（山邊）軌道跟著抬起來
    Object.assign(k, { x, y, z: Math.max(h, groundHeight(track, x, y) + 60) });
  }
  // 柱子：離中心線 supportMin 以外，大約每 105 一根，每一段在路外的軌道頭尾各一根
  const supports = [];
  let last = -1e9;
  knots.forEach((k, i) => {
    if (Math.abs(k.v) < supportMin) return;
    const [prev, next] = [knots.at(i - 1), knots[(i + 1) % knots.length]];
    const edge = Math.abs(prev.v) < supportMin || Math.abs(next.v) < supportMin;
    if (edge || k.s - last >= 105) {
      supports.push(i);
      last = k.s;
    }
  });
  const out = { knots, length, supports, toon: MINE_LOOK.toon };
  coasterCache.set(track, out);
  return out;
}

/** 軌道在路面正上方的最低淨空（軌面往下 14 是枕木底），測試用 */
export function coasterClearance(track) {
  const { half } = trackInfo(track);
  const { knots } = coasterPath(track);
  let low = Infinity;
  const steps = 8;
  knots.forEach((k, i) => {
    const next = knots[(i + 1) % knots.length];
    for (let f = 0; f < steps; f++) {
      const [u, v, z] = [lerp(k.u, next.u, f / steps), lerp(k.v, next.v, f / steps), lerp(k.z, next.z, f / steps)];
      if (Math.abs(v) > half + 30) continue;
      const [, roadZ] = at(track, u / track.spacing, 0, 0);
      low = Math.min(low, z - 14 - roadZ);
    }
  });
  return low;
}

/** 世界座標的 (x, 高, y) 沿軌道走 s（0～length）的位置與前進方向，載具用 */
export function coasterAt(track, s) {
  const { knots, length } = coasterPath(track);
  const d = ((s % length) + length) % length;
  let i = knots.findIndex((k) => k.s > d) - 1;
  if (i < 0) i = knots.length - 1;
  const a = knots[i];
  const b = knots[(i + 1) % knots.length];
  const span = ((b.s - a.s) + length) % length || 1;
  const t = (d - a.s) / span;
  return { x: lerp(a.x, b.x, t), h: lerp(a.z, b.z, t), y: lerp(a.y, b.y, t), dir: [b.x - a.x, b.z - a.z, b.y - a.y] };
}

/** 一個零件放在世界座標，x 軸沿 dir（水平加坡度）、y 軸盡量朝上：給軌道段與礦車用 */
function alongMatrix(THREE, pos, dir, scaleX = 1, lift = 0) {
  const f = new THREE.Vector3(...dir).normalize();
  const up = new THREE.Vector3(0, 1, 0).addScaledVector(f, -f.y).normalize();
  const m = new THREE.Matrix4().makeBasis(f.clone().multiplyScalar(scaleX), up, f.clone().cross(up));
  m.setPosition(pos[0], pos[1] + lift, pos[2]);
  return m;
}

/** 蓋軌道：每一段 mn-rail 兩端各多伸出一點蓋住轉彎的縫，柱子用 mn-trestle 往下疊到地面，礦車繞圈 */
function coaster(ctx, mats, kit) {
  const { THREE, track, tick } = ctx;
  const { knots, length, supports } = coasterPath(track);
  const rails = [];
  const count = knots.length;
  const yaw = (i) => {
    const [a, b] = [knots[((i % count) + count) % count], knots[(((i + 1) % count) + count) % count]];
    return Math.atan2(b.y - a.y, b.x - a.x);
  };
  const turn = (i) => Math.abs(Math.atan2(Math.sin(yaw(i) - yaw(i - 1)), Math.cos(yaw(i) - yaw(i - 1))));
  knots.forEach((a, i) => {
    const b = knots[(i + 1) % count];
    const dir = [b.x - a.x, b.z - a.z, b.y - a.y];
    // 轉彎處兩段之間外側會張開一個楔形的縫，每段兩端各多伸出一點把縫蓋住
    const extra = 32 * (Math.tan(turn(i) / 2) + Math.tan(turn(i + 1) / 2)) + 0.6;
    rails.push(alongMatrix(THREE, [(a.x + b.x) / 2, (a.z + b.z) / 2, (a.y + b.y) / 2], dir, (Math.hypot(...dir) + extra) / 120));
  });
  spawn(ctx, mats, kit('mn-rail'), rails, 'mn-rail', { frustum: false });
  // 柱子
  const stacks = [];
  for (const i of supports) {
    const k = knots[i];
    const ground = groundHeight(track, k.x, k.y);
    const rot = yaw(i);
    for (let top = k.z - 14; top > ground + 2; top -= 120) {
      const m = new THREE.Matrix4().makeRotationY(-rot);
      m.setPosition(k.x, top, k.y);
      stacks.push(m);
    }
  }
  spawn(ctx, mats, kit('mn-trestle'), stacks, 'mn-trestle', { frustum: false });
  // 礦車：三列（4、3、3 台），慢慢繞圈
  const trains = [4, 3, 3].map((count, t) => ({ count, start: (length / 3) * t }));
  const carts = trains.flatMap((t) => Array.from({ length: t.count }, (_, k) => ({ lead: t.start - k * 108 })));
  const mesh = spawn(ctx, mats, kit('mn-cart'), carts.map(() => new THREE.Matrix4()), 'mn-cart', { frustum: false });
  const place = (time) => {
    carts.forEach((c, i) => {
      const s = c.lead + time * COASTER.speed;
      const p = coasterAt(track, s);
      mesh.setMatrixAt(i, alongMatrix(THREE, [p.x, p.h, p.y], p.dir, 1, 2));
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  place(0);
  tick.push(place);
}

// ---- 路旁的物件 ----

/** 各零件擺放用的半徑（世界單位），用來找不擋路、不重疊的位置 */
export const RADIUS = Object.freeze({
  'mn-station': 150, 'mn-wheel': 200, 'mn-tower': 95, 'mn-shop-a': 88, 'mn-shop-b': 90,
  'mn-gem-a': 112, 'mn-gem-b': 74, 'mn-gem-c': 42, 'mn-rock-a': 104, 'mn-rock-b': 76, 'mn-rock-c': 80,
  'mn-cactus-a': 56, 'mn-cactus-b': 38, 'mn-crate': 50, 'mn-lamp': 20, 'mn-mesa': 360,
});

/**
 * 路旁成組的規劃：[起點取樣點, 側邊（1 或 -1，這一側放不下的成員就略過）, [[零件, 順路偏移（取樣點）, 往外多留（世界單位）]...]]。
 * 過了招牌的大下坡（約 960～1100）兩側近處最熱鬧（摩天輪、車站、井架、大寶石、商店），其他區少而大，組與組之間留白。
 */
export const GROUPS = Object.freeze([
  // 樂園大門大道：疏落的商店、仙人掌、寶石與木箱
  [30, 1, [['mn-shop-a', 0, 20], ['mn-cactus-a', 8, 0], ['mn-crate', -6, 0]]],
  [75, -1, [['mn-gem-b', 0, 20], ['mn-cactus-b', 7, 0], ['mn-rock-c', -8, 20]]],
  [118, 1, [['mn-station', 0, 30], ['mn-cactus-b', 9, 0]]],
  [160, -1, [['mn-tower', 0, 60], ['mn-cactus-a', 8, 0], ['mn-crate', -6, 0]]],
  [215, 1, [['mn-shop-b', 0, 20], ['mn-cactus-b', 8, 0]]],
  [270, -1, [['mn-rock-b', 0, 40], ['mn-gem-c', 8, 0], ['mn-cactus-a', -8, 0]]],
  [330, 1, [['mn-station', 0, 40], ['mn-cactus-b', 9, 0]]],
  [395, -1, [['mn-shop-a', 0, 20], ['mn-crate', 7, 0], ['mn-gem-b', -9, 30]]],
  [450, 1, [['mn-rock-a', 0, 60], ['mn-cactus-b', -8, 0]]],
  // 礦坑橋與第一洞穴：洞口兩邊各一叢大寶石
  [500, -1, [['mn-gem-a', 0, 30], ['mn-cactus-a', 9, 0]]],
  [525, 1, [['mn-rock-b', 0, 40], ['mn-gem-c', 8, 0]]],
  [575, -1, [['mn-gem-b', 0, 30], ['mn-crate', 6, 0]]],
  [575, 1, [['mn-rock-a', 0, 50], ['mn-cactus-b', 8, 0]]],
  [700, -1, [['mn-gem-a', 0, 30], ['mn-cactus-b', 8, 0]]],
  [715, 1, [['mn-shop-b', 0, 30], ['mn-crate', 7, 0], ['mn-gem-c', -8, 0]]],
  [745, -1, [['mn-tower', 0, 50], ['mn-cactus-a', 8, 0]]],
  // 山頂車站：車站與商店在洞穴後面，招牌前面讓開
  [800, 1, [['mn-rock-b', 0, 50], ['mn-cactus-a', 8, 0]]],
  [850, -1, [['mn-station', 0, 30], ['mn-gem-c', 9, 0], ['mn-cactus-b', -8, 0]]],
  [870, 1, [['mn-shop-a', 0, 30], ['mn-crate', 7, 0]]],
  // 衝過招牌往下：兩側近處是摩天輪、車站、井架、大寶石與商店
  [1040, -1, [['mn-wheel', 0, 30], ['mn-gem-c', 22, 0], ['mn-cactus-b', -8, 0]]],
  [968, 1, [['mn-station', 0, 0], ['mn-gem-b', 14, 0], ['mn-crate', -8, 0]]],
  [1000, 1, [['mn-tower', 0, 0], ['mn-shop-a', 14, 0], ['mn-cactus-a', -8, 0]]],
  [1012, -1, [['mn-gem-b', 0, 0], ['mn-shop-b', 14, 0], ['mn-gem-c', -8, 0]]],
  [1030, 1, [['mn-gem-b', 0, 0], ['mn-cactus-a', 12, 0], ['mn-rock-c', -8, 0]]],
  [1050, -1, [['mn-gem-a', 0, 0], ['mn-crate', 12, 0]]],
  [1075, 1, [['mn-shop-b', 0, 0], ['mn-gem-b', 13, 0], ['mn-cactus-b', -7, 0]]],
  [1085, -1, [['mn-station', 0, 0], ['mn-cactus-a', 14, 0]]],
  // 礦車大下坡
  [1120, 1, [['mn-wheel', 0, 20], ['mn-gem-c', 14, 0], ['mn-crate', -7, 0]]],
  [1150, -1, [['mn-shop-a', 0, 20], ['mn-gem-b', 10, 0], ['mn-cactus-b', -8, 0]]],
  [1190, 1, [['mn-rock-a', 0, 40], ['mn-cactus-a', 9, 0]]],
  [1220, -1, [['mn-tower', 0, 40], ['mn-crate', 9, 0], ['mn-cactus-b', -8, 0]]],
  [1260, 1, [['mn-gem-a', 0, 30], ['mn-shop-b', 14, 20]]],
  [1300, -1, [['mn-rock-b', 0, 50], ['mn-gem-c', 9, 0]]],
  // 寶石廣場：一圈高架軌道在 1380～1530，兩側成排的大寶石與商店
  [1335, 1, [['mn-station', 0, 40], ['mn-cactus-b', 10, 0]]],
  [1345, -1, [['mn-shop-a', 0, 20], ['mn-gem-b', 10, 0], ['mn-crate', -7, 0]]],
  [1565, 1, [['mn-gem-a', 0, 30], ['mn-cactus-a', 12, 0]]],
  [1575, -1, [['mn-wheel', 0, 120], ['mn-gem-c', 14, 0]]],
  [1595, 1, [['mn-shop-b', 0, 20], ['mn-cactus-b', 8, 0]]],
]);

/** 路燈：每隔幾個取樣點一盞（稀疏），左右交錯，立在護欄外面 */
export const LAMP_EVERY = 76;

/** 路旁的小東西每隔幾個取樣點試放一個 */
export const FILL_EVERY = 13;

/** 招牌前面這一段不放東西（取樣點）：避免擋住來車看大招牌的視線；招牌後面幾個取樣點也空著 */
export const SIGN_CLEAR = Object.freeze({ before: 55, after: 4 });
const nearSign = (i, n) => {
  const d = (((i - MV.crest) % n) + n) % n;
  return d < SIGN_CLEAR.after || d > n - SIGN_CLEAR.before;
};

/** 大門換成礦坑拱門：取樣點（全圖 3～4 座，和原本大門的取樣點錯開，不在橋上、洞穴裡，也避開軌道的跨路處） */
export const ARCH_SAMPLES = Object.freeze([400, 1130, 1250]);

/** 洞穴裡的寶石與礦燈：貼著洞壁，縮小 */
const CAVE_SCALE = Object.freeze({ 'mn-gem-b': 0.5, 'mn-gem-c': 0.9, 'mn-lamp': 0.9 });

/** 平頂山底面的半寬與半深（模型 x ±350、z ±150），落地用 */
export const MESA_HALF = Object.freeze([350, 150]);

/** 底面範圍內（含轉向）多點取最低的地面高度，平頂山再往下埋，底邊就不會懸在天上 */
export function lowestGround(track, spot, rot, hx, hz) {
  let low = Infinity;
  const [c, s] = [Math.cos(rot), Math.sin(rot)];
  for (const fx of [-1, -0.5, 0, 0.5, 1]) {
    for (const fz of [-1, 0, 1]) {
      const [lx, lz] = [fx * hx * 1.1, fz * hz * 1.1];
      low = Math.min(low, groundHeight(track, spot.x + lx * c + lz * s, spot.y - lx * s + lz * c));
    }
  }
  return low;
}

const cache = new WeakMap();

/** 所有要擺的東西（同一份規劃給繪製與測試用）：{ name, x, y, h, rot, r, scale, kind, zone, i, side }；h 已經是整平之後的高度 */
export function mineSites(track) {
  const hit = cache.get(track);
  if (hit && hit.toon === MINE_LOOK.toon) return hit.out;
  // 擺放用的是還沒整平的地形，算完才登記整平圓（避免上一次登記的結果影響這一次）
  const flats = getFlats(track);
  setFlats(track, null);
  const { half } = trackInfo(track);
  const { pts, n } = track;
  const podium = PODIUM_SITES[track.id];
  const taken = podium ? [{ x: podium.x, y: podium.z, r: PODIUM_CLEAR * 2.2 }] : [];
  // 高架軌道的柱子與長邊、橫跨的短邊兩端都不放東西
  const { knots, supports } = coasterPath(track);
  for (const i of supports) taken.push({ x: knots[i].x, y: knots[i].y, r: 70 });
  knots.forEach((k, i) => { if (i % 2 === 0 && Math.abs(k.v) >= 250) taken.push({ x: k.x, y: k.y, r: 48 }); });
  const out = [];
  const faceRoad = (p, side, jitter) => Math.atan2(-p.nx * side * 0.8 - Math.cos(p.angle) * 0.55, -p.ny * side * 0.8 - Math.sin(p.angle) * 0.55) + jitter;
  const add = (name, spot, side, o = {}) => {
    const p = pts[spot.i];
    taken.push(spot);
    out.push({ name, x: spot.x, y: spot.y, h: o.h ?? groundHeight(track, spot.x, spot.y) - 1, rot: o.rot ?? faceRoad(p, side, o.turn ?? 0), r: spot.r, scale: o.scale ?? 1, kind: o.kind ?? 'land', zone: mineZoneOf(track, spot.i).id, i: spot.i, side });
  };
  const place = (name, i, side, extra, o = {}) => {
    const sc = o.scale ?? 1;
    const r = RADIUS[name] * sc;
    if (nearSign(i, n)) return false;
    const big = r >= 60;
    const spot = findSpot(track, i, side, r, taken, { extra, tol: big ? 90 : 40, ...(o.find ?? {}) });
    if (!spot || nearSign(spot.i, n)) return false;
    add(name, spot, side, o);
    return true;
  };
  for (const [i0, side, members] of GROUPS) for (const [name, di, extra] of members) place(name, i0 + di, side, extra);
  // 洞穴裡兩側的寶石與礦燈：貼著洞壁，路面中央空著
  for (const range of track.tunnels.filter((t) => t.kind === 'cave')) {
    for (let i = range.from + 8, k = 0; i < range.to - 4; i += 16, k++) {
      const p = pts[i];
      const side = k % 2 ? -1 : 1;
      const name = k % 3 === 2 ? 'mn-lamp' : k % 3 === 0 ? 'mn-gem-b' : 'mn-gem-c';
      const lat = side * (half + (name === 'mn-lamp' ? 10 : 14));
      out.push({ name, x: p.x + p.nx * lat, y: p.y + p.ny * lat, h: p.z - 2, rot: -p.angle + (side > 0 ? Math.PI : 0) + Math.PI / 2, r: 24, scale: CAVE_SCALE[name], kind: 'cave', zone: mineZoneOf(track, i).id, i, side });
    }
  }
  // 路燈（稀疏）
  const wall = barriers(track);
  for (let i = 18, k = 0; i < n; i += LAMP_EVERY, k++) {
    const p = pts[i];
    const side = k % 2 ? 1 : -1;
    if (p.wall || nearSign(i, n)) continue;
    const lat = (wall[side > 0 ? 1 : 0][i] + 30) * side;
    const [x, y] = [p.x + p.nx * lat, p.y + p.ny * lat];
    if (Math.abs(groundHeight(track, x, y) - p.z) > 60 || waterLine(track, x, y) > -26 || nearestTrackDistance(track, x, y) < half + 18 || taken.some((t) => Math.hypot(t.x - x, t.y - y) < t.r + 24)) continue;
    taken.push({ x, y, r: 12 });
    out.push({ name: 'mn-lamp', x, y, h: groundHeight(track, x, y) - 1, rot: 0, r: 12, scale: 1, kind: 'land', zone: mineZoneOf(track, i).id, i, side });
  }
  // 路旁的小東西：仙人掌、矮岩、小寶石、木箱，左右交錯，離路緣一段距離
  const small = ['mn-cactus-a', 'mn-rock-c', 'mn-gem-c', 'mn-cactus-b', 'mn-crate', 'mn-rock-b'];
  for (let i = 9, k = 0; i < n; i += FILL_EVERY, k++) {
    if (pts[i].wall) continue;
    const name = small[Math.floor(rand(i, 111) * small.length)];
    place(name, i, k % 2 ? 1 : -1, 30 + rand(i, 112) * 150, { turn: rand(i, 113) * 6 - 3, find: { pads: [30, 90, 170, 280], offsets: [0, 3, -3, 6, -6] } });
  }
  // 遠景平頂山：離路很遠，繞著場地一圈
  for (let i = 40, k = 0; i < n; i += 120, k++) {
    const sc = 1.5 + rand(i, 93) * 0.8;
    const side = k % 2 ? 1 : -1;
    const r = RADIUS['mn-mesa'] * sc * 0.6;
    const spot = findSpot(track, i, side, r, taken, { extra: 600 + rand(i, 91) * 350, pads: [0, 250, 500, 800], offsets: [0, 20, -20, 45, -45, 80, -80], tol: 400, outside: true });
    if (spot) {
      const rot = rand(i, 92) * 6;
      add('mn-mesa', spot, side, { h: lowestGround(track, spot, rot, MESA_HALF[0] * sc, MESA_HALF[1] * sc) - 40, rot, scale: sc, kind: 'mesa' });
    }
  }
  // 整平圓：每個大一點的物件腳下一塊，h 取圓內平均，物件貼在上面
  const pads = [];
  for (const s of out) {
    if (s.kind !== 'land' || s.r < 36) continue;
    const reach = s.r * 0.7;
    const around = [[0, 0], [reach, 0], [-reach, 0], [0, reach], [0, -reach]].map(([dx, dy]) => groundHeight(track, s.x + dx, s.y + dy));
    const h = around.reduce((a, b) => a + b, 0) / around.length;
    pads.push({ x: s.x, y: s.y, r: s.r * 0.85, h });
    s.h = h - 1;
  }
  setFlats(track, flats);
  cache.set(track, { toon: MINE_LOOK.toon, out, pads });
  return out;
}

/** 登記整平圓：buildScenery 在建地形之前呼叫，之後 groundHeight 在物件腳下就是平的（模型沒齊就不呼叫，地形維持原樣） */
export function placeMineFlats(track) {
  mineSites(track);
  const hit = cache.get(track);
  setFlats(track, hit.pads);
  // 沒有整平圓的小東西（路燈、小仙人掌）也貼回整平之後的地面
  for (const s of hit.out) if (s.kind === 'land' && s.r < 36) s.h = groundHeight(track, s.x, s.y) - 1;
}

// ---- 地面 ----

/**
 * 地面：頂點色的大片乾淨的沙黃與岩橘色塊；山壁（離路緣 260 以外或坡度大）照高度上水平的岩橘、淺橘、岩紅大色帶；
 * 水邊是奶油色的淺灘，水底轉青藍。depth 是每個頂點的水深（陸地為負），terrain 是 buildTerrain 做好的網格，換掉它的材質與顏色
 */
export function mineGround(THREE, terrain, depth, q, track) {
  terrain.material = rockMaterial(THREE, q);
  const pos = terrain.geometry.attributes.position;
  const nor = terrain.geometry.attributes.normal;
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const { half } = trackInfo(track);
  const floorA = new THREE.Color(sand);
  const floorB = new THREE.Color(mixHex(sand, orange, 0.42));
  const floorC = new THREE.Color(mixHex(orange, sand, 0.2));
  const beach = new THREE.Color(cream);
  const shallow = new THREE.Color(0x7ff0ee);
  const deepWater = new THREE.Color(cyan);
  const rock = new Float32Array(pos.count);
  for (let v = 0; v < pos.count; v++) {
    const [x, h, z] = [pos.getX(v), pos.getY(v), pos.getZ(v)];
    const d = depth[v];
    const near = groundDistance(track, x, z);
    // 很低頻的格子：沙黃、淺橘、橘三階的大色塊，交界很窄；山頂車站那一區的地面偏橘，沙黃的路才不會和地面混在一起
    const patch = 0.5 + 0.5 * Math.sin(x / 520 + Math.sin(z / 410) * 1.6);
    c.copy(floorA).lerp(floorB, smooth(0.34, 0.4, patch)).lerp(floorC, smooth(0.66, 0.72, patch));
    const station = near.index >= 760 && near.index < 1000 ? 1 : 0;
    if (station) c.lerp(floorC, 0.6);
    // 山壁：離路緣很遠或坡度大的地方，照絕對高度上水平的大色帶
    const slope = 1 - Math.max(0.05, nor.getY(v));
    const cliff = Math.max(smooth(0.06, 0.26, slope), smooth(half + 250, half + 400, near.d));
    rock[v] = d > 0 ? 0 : cliff;
    // 靠水的地方是奶油色的淺灘
    if (d > -26) c.lerp(beach, smooth(-26, 0, d) * (1 - smooth(0.2, 0.5, cliff)));
    if (d > 0) c.copy(beach).lerp(shallow, smooth(2, 16, d)).lerp(deepWater, smooth(22, 70, d));
    col.set([c.r, c.g, c.b], v * 3);
  }
  // 地形的格子很粗，陡坡的法線會一條條忽明忽暗，像揉過的紙：把岩壁的法線和相鄰的平均幾次，看起來就是大塊圓潤的面
  const { index } = terrain.geometry;
  if (index) {
    relax(index, rock, 1, 2);
    relax(index, nor.array, 3, 6, (v) => rock[v] < 0.2);
    for (let v = 0; v < pos.count; v++) {
      const len = Math.hypot(nor.getX(v), nor.getY(v), nor.getZ(v)) || 1;
      nor.setXYZ(v, nor.getX(v) / len, nor.getY(v) / len, nor.getZ(v) / len);
    }
    nor.needsUpdate = true;
  }
  terrain.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
  terrain.geometry.setAttribute('aRock', new THREE.BufferAttribute(rock, 1));
  terrain.name = 'terrain';
  return terrain;
}

/** 水面的三層色（淺、中、深）：青藍色的卡通河水（ground.js 的 buildWater 用） */
export const MINE_WATER = Object.freeze([0x7ff0ee, 0x27b4e8, 0x1a86c8]);

// ---- 組裝 ----

/**
 * 蓋整圈礦車遊樂園（road.js 的 buildRoad 呼叫）。模型沒齊就什麼都不做並回傳 null，整張地圖維持原本的裂谷。
 * 路面、護欄、橋身、洞壁併成兩三個網格，同種模型一個 InstancedMesh，繪圖呼叫才少。
 */
export function buildMineValley(ctx) {
  const { THREE, track, group, tick, q } = ctx;
  const fine = q.crowd === 1;
  if (!mineReady(THREE, track, fine)) return null;
  const kit = (name) => mineKit(THREE, fine, name);
  const mats = mineMaterials(ctx);
  const acc = { body: new Mesh(THREE, track), glow: new Mesh(THREE, track), parts: [], paintGeos: [], glowGeos: [] };

  for (const zone of MINE_ZONES) zoneRoad(ctx, acc, zone, 40);
  const posts = fence(ctx, acc);
  for (const range of track.bridges) bridge(ctx, acc, range);
  const { ranges, w } = caveShell(ctx, acc);
  caveFrames(ctx, mats, ranges, w);

  const dummy = new THREE.Object3D();
  const matrix = (x, h, y, rot, scale = 1) => {
    dummy.position.set(x, h, y);
    dummy.rotation.set(0, rot, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    return dummy.matrix.clone();
  };

  // 粗木樁
  const postMesh = new THREE.InstancedMesh(postGeometry(THREE), mats.body, posts.length);
  postMesh.name = 'mn-posts';
  postMesh.receiveShadow = true;
  posts.forEach((s, i) => postMesh.setMatrixAt(i, matrix(s.x, s.h, s.y, 0)));
  group.add(postMesh);

  // 路旁物件：同一種模型一個 InstancedMesh
  const byName = new Map();
  const push = (name, m) => {
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(m);
  };
  const stations = [];
  const towers = [];
  const wheels = [];
  for (const s of mineSites(track)) {
    if (!fine && s.kind === 'land' && s.name.startsWith('mn-rock-c') && s.i % 2) continue; // 手機的矮岩少一半
    const m = matrix(s.x, s.h, s.y, s.rot, s.scale);
    push(s.name, m);
    if (s.name === 'mn-tower') towers.push(m);
    if (s.name === 'mn-wheel') wheels.push(m);
    if (s.name === 'mn-station') stations.push(m);
  }
  for (const [name, list] of byName) spawn(ctx, mats, kit(name), list, name, { frustum: name !== 'mn-mesa' });

  // 井架的大轉輪、摩天輪的輪圈與礦斗：繞轉軸慢慢轉，礦斗保持朝下
  const rotZ = new THREE.Matrix4();
  const hubOf = (y) => new THREE.Matrix4().makeTranslation(0, y, 0);
  if (towers.length) {
    const spin = spawn(ctx, mats, kit('mn-tower-wheel'), towers.map((m) => m.clone()), 'mn-tower-wheel');
    const base = towers.map((m) => m.clone().multiply(hubOf(HUB.tower)));
    const place = (t) => {
      base.forEach((m, i) => spin.setMatrixAt(i, m.clone().multiply(rotZ.makeRotationZ(-t * 0.5 + i))));
      spin.instanceMatrix.needsUpdate = true;
    };
    place(0);
    tick.push(place);
  }
  if (wheels.length) {
    const ringMesh = spawn(ctx, mats, kit('mn-wheel-ring'), wheels.map((m) => m.clone()), 'mn-wheel-ring');
    const base = wheels.map((m) => m.clone().multiply(hubOf(HUB.wheel)));
    const bucket = kit('mn-wheel-bucket');
    const buckets = bucket ? spawn(ctx, mats, bucket, Array.from({ length: wheels.length * 8 }, () => new THREE.Matrix4()), 'mn-wheel-bucket', { frustum: false }) : null;
    const tones = [cyan, yellow, pink, violet, teal, orange, cream, red];
    if (buckets) {
      for (let k = 0; k < wheels.length * 8; k++) buckets.setColorAt(k, new THREE.Color(tones[k % 8]));
      buckets.instanceColor.needsUpdate = true;
    }
    const hang = new THREE.Matrix4();
    const place = (t) => {
      base.forEach((m, i) => {
        const angle = t * 0.12 + i * 0.9;
        ringMesh.setMatrixAt(i, m.clone().multiply(rotZ.makeRotationZ(angle)));
        if (!buckets) return;
        for (let k = 0; k < 8; k++) {
          const a = angle + (k / 8) * Math.PI * 2;
          buckets.setMatrixAt(i * 8 + k, m.clone().multiply(hang.makeTranslation(Math.cos(a) * HUB.bucketRadius, Math.sin(a) * HUB.bucketRadius, 0)));
        }
      });
      ringMesh.instanceMatrix.needsUpdate = true;
      if (buckets) buckets.instanceMatrix.needsUpdate = true;
    };
    place(0);
    tick.push(place);
  }

  // 坡頂的大招牌：原點在路面中央，來車看到的是 +z 面
  const across = (i) => Math.atan2(-Math.cos(track.pts[i].angle), -Math.sin(track.pts[i].angle));
  const crest = track.pts[MV.crest];
  spawn(ctx, mats, kit('mn-sign'), [matrix(crest.x, crest.z, crest.y, across(MV.crest))], 'mn-sign', { frustum: false });
  signFeet(ctx, acc, kit('mn-sign'), MV.crest, darkWood);

  // 礦坑拱門：跨在路上，取代原本的大門
  spawn(ctx, mats, kit('mn-arch'), ARCH_SAMPLES.map((i) => matrix(track.pts[i].x, track.pts[i].z, track.pts[i].y, across(i))), 'mn-arch', { frustum: false });

  coaster(ctx, mats, kit);
  balloons(ctx, mats, kit('mn-balloon'));

  const bodyGeo = joined(THREE, [acc.body.geometry(), acc.parts.length ? mergeParts(THREE, acc.parts) : null, ...acc.paintGeos]);
  const body = new THREE.Mesh(bodyGeo, mats.body);
  body.name = 'mn-body';
  body.receiveShadow = true;
  body.castShadow = false;
  const glow = new THREE.Mesh(joined(THREE, [acc.glow.geometry(), ...acc.glowGeos]), mats.glow);
  glow.name = 'mn-glow';
  group.add(body, glow);
  return { body, glow };
}

/** 天上的熱氣球：三顆，慢慢飄，離地很高，不在路正上方 */
export const BALLOONS = Object.freeze([[1010, 1, 420, 420], [260, -1, 380, 400], [1460, 1, 520, 440]]);
function balloons(ctx, mats, balloonKit) {
  const { THREE, track, tick } = ctx;
  const mesh = spawn(ctx, mats, balloonKit, BALLOONS.map(() => new THREE.Matrix4()), 'mn-balloon', { frustum: false });
  const base = BALLOONS.map(([i, side, off, up]) => {
    const p = track.pts[i];
    return [p.x + p.nx * side * off, p.z + up, p.y + p.ny * side * off];
  });
  const dummy = new THREE.Object3D();
  const place = (t) => {
    base.forEach(([x, h, y], k) => {
      dummy.position.set(x + Math.sin(t * 0.05 + k * 2) * 60, h + Math.sin(t * 0.09 + k) * 14, y + Math.cos(t * 0.04 + k * 2) * 60);
      dummy.rotation.set(0, t * 0.03 + k, Math.sin(t * 0.2 + k) * 0.03);
      dummy.updateMatrix();
      mesh.setMatrixAt(k, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  place(0);
  tick.push(place);
}
