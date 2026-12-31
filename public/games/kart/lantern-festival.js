// 天燈山城整圈的卡通風「元宵燈會」（docs/CARTOON-STYLE.md，和夜市、海盜港、精靈村、礦車遊樂園同一款遊戲，但是亮亮的元宵夜晚）：
// 路面分五區，每區一個底色（見 FESTIVAL_ZONES），乾淨的色塊加粗邊線與稀疏的大箭頭，交界一排格子色塊；
// 護欄是紅色圓木柱加金色圓頂與金色橫桿、斜條編成的帶狀網格；兩座橋是紅色圓拱欄杆的拱橋，底下是深藍帶亮青的卡通河，水上漂蓮花燈；
// 隧道是深藍與暗紅相間的花燈隧道，金色拱肋，頂上掛滿燈籠串，洞口是有厚度、圓潤的山丘；
// 坡頂（LF.crest）立「元宵燈會」大招牌，衝過招牌往下看就是滿山的花燈（胖龍、寶塔、老屋群、大紅燈籠），天上是滿天天燈與一輪大圓月；
// 路旁只有少而大、成組的物件，組與組之間留白，遠景是圓山。
// 模型（models/festival.bin 與 festival-low.bin，tools/blender/festival.py）沒載到時，festivalReady 回傳 false，整張地圖維持原本的天燈山城；
// 這裡沒有任何程式拼的備用造型（欄杆、橋身、洞壁、跨路的燈柱是路面的一部分，不是模型的備用品）。
// 模型來源和夜市、海盜港、精靈村、礦車遊樂園共用同一個掛鉤（night-market.js 的 useKitSource）。
import { WATER_LEVEL, barriers, getFlats, groundDistance, groundHeight, lerp, naturalHeight, rand, setFlats, smooth, trackInfo, waterLine } from './terrain.js';
import { LANTERN_LOOK } from './looks.js';
import { PODIUM_CLEAR, PODIUM_SITES } from './sites.js';
import { glowing } from './parts.js';
import { mergeParts } from './models.js';
import { sceneryKit } from './scenery-models.js';
import { Mesh, joined, kitSource, spawn } from './night-market.js';
import { nearestTrackDistance, paletteSurfaceHook } from './neon-town.js';
import { at, mixHex, ring, signFeet, zoneRoad } from './pirate-bay.js';
import { CAVE_TOP, arch, findSpot } from './fairy-forest.js';
import { WORLD } from './tracks.js';
import { caveHill, lowestGround, relax } from './mine-valley.js';

/** 調色盤：只有這十三個顏色（工作單規定） */
export const FESTIVAL_COLOR = Object.freeze({
  red: 0xe23b3b, darkRed: 0xa82436, gold: 0xffc533, cream: 0xfff2d0, pink: 0xff6fa3, white: 0xffffff, navy: 0x1f3a7a, indigo: 0x2f62c9, teal: 0x2bb5a0, orange: 0xff9a3c, wood: 0xa8683a, darkWood: 0x5b3626, leaf: 0x4fae5a,
});
const { red, darkRed, gold, cream, pink, navy, indigo, teal, orange, wood, darkWood } = FESTIVAL_COLOR;
const white = 0xffffff;

/** 場景的關鍵取樣點：坡頂（大招牌），過了招牌就是大下坡 */
export const LF = Object.freeze({ crest: 864 });

/** 招牌的高度壓成幾成（寬度、厚度不變）：離隧道出口 90 個取樣點，招牌再高一點，來車的鏡頭就會切到字的上緣 */
export const SIGN_SQUASH = 0.74;

/** 路旁到護欄之間的地面色：偏暖的奶油，夜裡也看得清楚 */
const SHOULDER = mixHex(cream, wood, 0.3);

/**
 * 整圈天燈山城的五個區域（取樣點，頭尾相接）：每區一個底色 road（每 80 長換一階同色系深淺），deep 是同色相暗一階（橋底、格子色塊用），
 * edge 是外側粗亮色邊線（內側固定一條粗白線）、arrow 是大箭頭顏色、shoulder 是路緣到護欄之間的地面色。所有底色都只放在這裡。
 * 路面一律是藍、青綠、金黃、桃紅、亮橘，不用燈籠紅，才不會和紅車、紅燈籠混在一起。
 */
export const FESTIVAL_ZONES = Object.freeze([
  Object.freeze({ id: 'street', name: '燈會大街', from: 0, to: 360, road: 0x2a70ff, deep: 0x1a52e0, edge: gold, arrow: cream, shoulder: SHOULDER }),
  Object.freeze({ id: 'trail', name: '上山步道', from: 360, to: 640, road: 0x2bb5a0, deep: 0x1c8a78, edge: gold, arrow: cream, shoulder: SHOULDER }),
  Object.freeze({ id: 'temple', name: '山頂廟埕', from: 640, to: 860, road: 0xffc533, deep: 0xe0961c, edge: navy, arrow: navy, shoulder: SHOULDER }),
  Object.freeze({ id: 'slope', name: '天燈大下坡', from: 860, to: 1200, road: 0xc95be0, deep: 0x9a3fb0, edge: gold, arrow: cream, shoulder: SHOULDER }),
  Object.freeze({ id: 'lotus', name: '蓮花水岸', from: 1200, to: 1533, road: 0xff9a3c, deep: 0xd8701c, edge: indigo, arrow: cream, shoulder: SHOULDER }),
]);

/** 取樣點 i 屬於哪一區（i 可以超出範圍，會繞回來） */
export function festivalZoneOf(track, i) {
  const k = ((i % track.n) + track.n) % track.n;
  return FESTIVAL_ZONES.find((z) => k >= z.from && k < z.to) ?? FESTIVAL_ZONES[FESTIVAL_ZONES.length - 1];
}

/** 一定要有的模型零件（每個還有 -low 手機版） */
export const FESTIVAL_PARTS = Object.freeze([
  'lf-sign', 'lf-arch', 'lf-house-a', 'lf-house-b', 'lf-house-c', 'lf-temple', 'lf-pagoda', 'lf-stall', 'lf-drum',
  'lf-beast-rabbit', 'lf-beast-fish', 'lf-beast-dragon', 'lf-lantern-big', 'lf-lantern-string', 'lf-lotus', 'lf-sky',
  'lf-tree-a', 'lf-tree-b', 'lf-bush', 'lf-lamp', 'lf-wall', 'lf-hill',
]);

/** 模型來源：沒換就讀 scenery-models.js；測試與截圖腳本用 night-market.js 的 useKitSource 換成自己的 */
export const festivalKit = (THREE, fine, name) => {
  const source = kitSource();
  return source ? source(THREE, fine, name) : (fine && sceneryKit(THREE, name)) || sceneryKit(THREE, `${name}-low`) || null;
};

/** 元宵燈會模型有沒有齊：少一個零件就整張地圖維持原本的天燈山城 */
export function festivalReady(THREE, track, fine) {
  return track.theme.deco === 'lantern' && FESTIVAL_PARTS.every((name) => !!festivalKit(THREE, fine, name));
}

/**
 * 材質（每個場景一份）：body 是乾淨的頂點色材質（電腦版標準材質、手機 Lambert，沒有任何貼圖），
 * glow 不受光，prop 是模型用的：同一個零件的 paint 與 glow 併在一個幾何裡，glow 的頂點（aGlow = 1）不吃光、直接發亮。
 */
export function festivalMaterials(ctx) {
  const { THREE, q } = ctx;
  if (ctx.lfMat) return ctx.lfMat;
  const solid = (extra = {}) => (q.pbr
    ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, envMapIntensity: 0.35, ...extra })
    : new THREE.MeshLambertMaterial({ vertexColors: true, ...extra }));
  const body = solid({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const prop = solid({ roughness: 0.6 });
  prop.onBeforeCompile = (shader) => {
    shader.vertexShader = `attribute float aGlow;\nvarying float vGlow;\n${shader.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vGlow = aGlow;');
    shader.fragmentShader = `varying float vGlow;\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', '#include <color_fragment>\n  vec3 glowColor = diffuseColor.rgb * vGlow;\n  diffuseColor.rgb *= 1.0 - vGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += glowColor * 1.5;');
  };
  prop.customProgramCacheKey = () => 'lf-prop';
  ctx.lfMat = {
    body,
    prop,
    glow: glowing(THREE, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
  };
  return ctx.lfMat;
}

/** 大門、起點橫幅用的材質：頂點色一律吸附到調色盤（kit.js 的 surface() 會呼叫它，ctx.surfaceHook） */
export const festivalSurfaceHook = (ctx) => paletteSurfaceHook(ctx, [...Object.values(FESTIVAL_COLOR), white], [gold, 0.16], 'festival-snap');

// ---- 路面、護欄、橋、隧道 ----

/** 沿兩個世界座標點之間的圓柱，端點是 [x, 高, y] */
function beam(THREE, a, b, r, color) {
  const [va, vb] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
  const dir = vb.clone().sub(va);
  const turn = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()));
  return { geo: new THREE.CylinderGeometry(r, r, dir.length() + 1, 8), at: va.add(vb).multiplyScalar(0.5).toArray(), rot: [turn.x, turn.y, turn.z], color };
}

/** 護欄：兩道金色圓橫桿加中間交叉的金色斜條編成的帶狀網格，紅色圓木柱撐著；位置照 barriers()，和引擎的碰撞一致。回傳圓木柱的位置 */
function fence(ctx, acc) {
  const { track } = ctx;
  const wall = barriers(track);
  const posts = [];
  const n = track.n;
  [-1, 1].forEach((side, ai) => {
    const w = (i) => wall[ai][((i % n) + n) % n] + 2;
    for (const [h, r] of [[7, 3.2], [27, 3.2]]) acc.body.strip(0, n, (i) => ring(side * w(i), h, r, gold));
    for (let i = 0; i < n; i += 2) {
      if (track.pts[i].tunnel) continue;
      const [a, b] = [w(i), w(i + 2)];
      const pt = (k, lat, h) => [...at(track, k, side * lat, h), gold];
      acc.body.quad(pt(i, a, 8), pt(i + 2, b, 24), pt(i + 2, b, 27), pt(i, a, 11));
      acc.body.quad(pt(i, a, 24), pt(i + 2, b, 8), pt(i + 2, b, 11), pt(i, a, 27));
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

/** 紅色圓木柱：粗圓柱加頂上一顆金色圓頂 */
function postGeometry(THREE) {
  return mergeParts(THREE, [
    { geo: new THREE.CylinderGeometry(5.4, 6.4, 30, 12), at: [0, 9, 0], color: red },
    { geo: new THREE.SphereGeometry(7, 12, 8), at: [0, 25, 0], color: gold },
  ]);
}

/** 拱橋的欄杆高度：兩端 44、中間拱起到 84（圓拱欄杆，車子在橋面上看得到整排紅色圓拱） */
export const BRIDGE_RAIL = Object.freeze({ end: 44, crown: 84 });
const arcAt = (i, range) => {
  const k = (i - range.from) / Math.max(1, range.to - range.from);
  return BRIDGE_RAIL.end + (BRIDGE_RAIL.crown - BRIDGE_RAIL.end) * Math.sin(Math.PI * Math.min(1, Math.max(0, k)));
};

/** 紅色拱橋：橋面兩側與橋底（頂面由路面畫）、拱起的紅色圓欄杆加金色圓欄柱、下垂的紅色弧梁、橋墩；底下的河由 ground.js 畫成深藍帶亮青 */
function bridge(ctx, acc, range) {
  const { THREE, track } = ctx;
  const { half } = trackInfo(track);
  const zone = festivalZoneOf(track, range.from + 4);
  const e = half + 9;
  const { body } = acc;
  body.strip(range.from, range.to, () => [[-half, 0.1, zone.deep], [-e, 0.1, zone.deep], [-e, -9, zone.deep], [-e * 0.6, -15, zone.deep], [e * 0.6, -15, zone.deep], [e, -9, zone.deep], [e, 0.1, zone.deep], [half, 0.1, zone.deep]]);
  for (const side of [-1, 1]) {
    // 欄杆的扶手：圓拱形，兩根圓管（上面粗、下面細）
    body.strip(range.from, range.to, (i) => ring(side * (half + 7), arcAt(i, range), 6.5, red, 8));
    body.strip(range.from, range.to, (i) => ring(side * (half + 7), arcAt(i, range) * 0.45, 4.2, red, 8));
    // 橋身下垂的弧梁：中間最低，像拱橋的肚子
    body.strip(range.from, range.to, (i) => ring(side * (half + 7), -4 - 30 * Math.sin(Math.PI * ((i - range.from) / Math.max(1, range.to - range.from))), 9, red, 8));
    // 金色圓欄柱：每 4 個取樣點一根，從橋面立到扶手
    for (let i = range.from + 2; i < range.to - 1; i += 4) {
      const p = track.pts[i];
      const lat = side * (half + 7);
      const h = arcAt(i, range);
      acc.parts.push({ geo: new THREE.CylinderGeometry(3.2, 3.2, h, 8), at: [p.x + p.nx * lat, p.z + h / 2, p.y + p.ny * lat], color: gold });
    }
    // 橋墩：每 8 個取樣點一根紅色粗圓柱落到河谷的地面
    for (let i = range.from + 4; i < range.to - 2; i += 8) {
      const p = track.pts[i];
      const x = p.x + p.nx * side * (half - 40);
      const y = p.y + p.ny * side * (half - 40);
      const ground = groundHeight(track, x, y) - 6;
      const h = p.z - 14 - ground;
      if (h > 6) acc.parts.push({ geo: new THREE.CylinderGeometry(12, 15, h, 12), at: [x, ground + h / 2, y], color: red });
    }
  }
  // 橋面中間幾根橫梁撐住兩邊的弧梁
  for (let i = range.from + 4; i < range.to - 2; i += 8) {
    const p = track.pts[i];
    const y = -4 - 30 * Math.sin(Math.PI * ((i - range.from) / Math.max(1, range.to - range.from)));
    acc.parts.push(beam(THREE, [p.x - p.nx * (half + 7), p.z + y, p.y - p.ny * (half + 7)], [p.x + p.nx * (half + 7), p.z + y, p.y + p.ny * (half + 7)], 5, red));
  }
}

/** 隧道的洞壁、金色拱肋、洞口的圓潤山丘；回傳隧道的範圍 */
function tunnelShell(ctx, acc) {
  const { THREE, track, q } = ctx;
  const { half } = trackInfo(track);
  const w = half + 7;
  const shape = arch(w + 4, 28, CAVE_TOP + 4, 14);
  const wide = half + 150;
  const ranges = track.tunnels;
  for (const range of ranges) {
    // 洞壁：深藍與暗紅，每 4 個取樣點換一色
    acc.body.strip(range.from, range.to, (i) => shape.map(([x, y]) => [x, y, Math.floor(i / 4) % 2 ? mixHex(indigo, white, 0.32) : mixHex(indigo, white, 0.16)]));
    // 圓潤的山丘：頂比拱頂高 34～110，往外接回地面，頂點共用、法線平滑
    const hill = (i, off) => {
      const p = track.pts[i];
      const dome = CAVE_TOP + 34 + 76 * Math.sqrt(Math.max(0, 1 - (off / (half + 110)) ** 2));
      return lerp(dome, naturalHeight(track, p.x + p.nx * off, p.y + p.ny * off) - 2 - p.z, smooth(half + 60, wide, Math.abs(off)));
    };
    const geo = caveHill(THREE, track, range, hill, wide, w);
    const color = geo.attributes.color;
    const [a, b] = [new THREE.Color(0x1f8f86), new THREE.Color(0x2f62c9)];
    const pos = geo.attributes.position;
    for (let v = 0; v < color.count; v++) {
      const c = a.clone().lerp(b, smooth(0.35, 0.65, 0.5 + 0.5 * Math.sin(pos.getX(v) / 380 + Math.sin(pos.getZ(v) / 290) * 1.6)));
      color.setXYZ(v, c.r, c.g, c.b);
    }
    geo.deleteAttribute('aRock');
    const mesh = new THREE.Mesh(geo, q.pbr ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, envMapIntensity: 0.15, side: THREE.DoubleSide }) : new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    mesh.name = `lf-tunnel-hill-${range.from}`;
    mesh.receiveShadow = true;
    ctx.group.add(mesh);
  }
  return { ranges, w };
}

/** 隧道的金色拱肋：每 12 個取樣點一座，洞口外圈更粗；用 instanceColor 輪流染金色與奶油色 */
function tunnelRibs(ctx, mats, ranges, w) {
  const { THREE, track, group } = ctx;
  const curve = (r) => new THREE.CatmullRomCurve3(arch(r, 28, CAVE_TOP - 4, 14).map(([x, y]) => new THREE.Vector3(0, y, x)));
  const geo = mergeParts(THREE, [{ geo: new THREE.TubeGeometry(curve(w + 1), 48, 6, 6), color: white }]);
  const list = ranges.flatMap((r) => Array.from({ length: Math.floor((r.to - r.from) / 12) }, (_, k) => r.from + 6 + k * 12));
  const dummy = new THREE.Object3D();
  const mesh = new THREE.InstancedMesh(geo, mats.glow, list.length);
  mesh.name = 'lf-tunnel-ribs';
  mesh.frustumCulled = false;
  list.forEach((i, k) => {
    const p = track.pts[i];
    dummy.position.set(p.x, p.z, p.y);
    dummy.rotation.set(0, -p.angle, 0);
    dummy.updateMatrix();
    mesh.setMatrixAt(k, dummy.matrix);
    mesh.setColorAt(k, new THREE.Color(k % 2 ? cream : gold));
  });
  group.add(mesh);
  const frame = mergeParts(THREE, [{ geo: new THREE.TubeGeometry(curve(w + 5), 48, 12, 8), color: white }]);
  const ends = ranges.flatMap((r) => [[r.from, -1], [r.to, 1]]);
  const portal = new THREE.InstancedMesh(frame, mats.body, ends.length);
  portal.name = 'lf-tunnel-portal';
  portal.frustumCulled = false;
  ends.forEach(([i, out], k) => {
    const p = track.pts[i];
    dummy.position.set(p.x + Math.cos(p.angle) * out * 7, p.z, p.y + Math.sin(p.angle) * out * 7);
    dummy.rotation.set(0, -p.angle, 0);
    dummy.updateMatrix();
    portal.setMatrixAt(k, dummy.matrix);
    portal.setColorAt(k, new THREE.Color(gold));
  });
  group.add(portal);
}

/**
 * 隧道裡的燈籠串：lf-lantern-string（沿 x 長 160、最低的燈籠在掛點下 55）縮成一半大，順著隧道一段接一段，兩排貼在洞頂的圓拱下（路中間留空，跟車鏡頭才看得到前面）。
 * 掛點離路面 83、最低的燈籠離路面 55 以上，比車身高，不會看起來撞到車；掛點在洞頂圓拱以內。回傳每一串的世界矩陣
 */
export const TUNNEL_STRING = Object.freeze({ rows: [[-105, 83], [105, 83]], step: 80, size: 0.5, hang: 55 });
export function tunnelStrings(track) {
  const out = [];
  for (const range of track.tunnels) {
    const length = (range.to - range.from) * track.spacing;
    const count = Math.max(1, Math.round(length / TUNNEL_STRING.step));
    const scale = (length / count / TUNNEL_STRING.step) * TUNNEL_STRING.size;
    TUNNEL_STRING.rows.forEach(([lat, h], row) => {
      for (let k = 0; k < count; k++) {
        const i = Math.round(range.from + ((k + 0.5) * length) / count / track.spacing);
        const p = track.pts[i];
        out.push({ x: p.x + p.nx * lat, y: p.y + p.ny * lat, h: p.z + h, rot: -p.angle, scale, row, i });
      }
    });
  }
  return out;
}

// ---- 跨路的燈籠串（成對燈柱撐著） ----

/** 跨路燈籠串：取樣點、燈柱中心離路中心的距離（內側 ≥ 268）、燈柱高、串的掛點高度（最低的燈籠離路面至少 190） */
export const SPAN = Object.freeze({ samples: [62, 196, 316, 470, 590, 1236, 1330, 1460], reach: 276, pole: 290, hang: 272 });

// ---- 路旁的物件 ----

/** 各零件擺放用的半徑（世界單位），用來找不擋路、不重疊的位置 */
export const RADIUS = Object.freeze({
  'lf-house-a': 100, 'lf-house-b': 100, 'lf-house-c': 96, 'lf-temple': 175, 'lf-pagoda': 110,
  'lf-beast-rabbit': 90, 'lf-beast-fish': 140, 'lf-beast-dragon': 170, 'lf-lantern-big': 52, 'lf-stall': 72, 'lf-drum': 70,
  'lf-tree-a': 72, 'lf-tree-b': 66, 'lf-bush': 48, 'lf-lamp': 20, 'lf-wall': 62, 'lf-lotus': 58, 'lf-hill': 330,
});

/**
 * 路旁成組的規劃：[起點取樣點, 側邊（1 或 -1，這一側放不下的成員就略過）, [[零件, 順路偏移（取樣點）, 往外多留（世界單位）, 縮放（可省略）]...]]。
 * 過了招牌的大下坡（約 862～1200）兩側近處最熱鬧（胖龍花燈、寶塔、老屋群、大紅燈籠），其他區少而大，組與組之間留白。
 */
export const GROUPS = Object.freeze([
  // 燈會大街：疏落的老屋、小攤、大鼓與花燈
  [28, 1, [['lf-house-a', 0, 20], ['lf-lantern-big', 8, 0], ['lf-tree-b', -8, 0]]],
  [72, -1, [['lf-house-b', 0, 20], ['lf-stall', 8, 0], ['lf-drum', -8, 0]]],
  [118, 1, [['lf-pagoda', 0, 30], ['lf-bush', 9, 0]]],
  [165, -1, [['lf-beast-rabbit', 0, 30], ['lf-lantern-big', 8, 0], ['lf-tree-a', -9, 0]]],
  [215, 1, [['lf-house-c', 0, 20], ['lf-stall', 9, 0], ['lf-wall', -6, 0], ['lf-wall', -18, 0]]],
  [262, -1, [['lf-temple', 0, 30], ['lf-lantern-big', 14, 0]]],
  [310, 1, [['lf-house-a', 0, 20], ['lf-house-b', 14, 20], ['lf-tree-b', -8, 0]]],
  [345, -1, [['lf-beast-fish', 0, 30], ['lf-bush', 9, 0]]],
  // 上山步道：茶樓與花樹，橋頭兩側各一盞大燈籠
  [372, -1, [['lf-lantern-big', 0, 20], ['lf-tree-a', 9, 0]]],
  [455, 1, [['lf-lantern-big', 0, 20], ['lf-tree-b', 9, 0]]],
  [480, -1, [['lf-house-b', 0, 30], ['lf-drum', 9, 0], ['lf-bush', -7, 0]]],
  [510, 1, [['lf-pagoda', 0, 40], ['lf-tree-a', 9, 0]]],
  [548, -1, [['lf-house-c', 0, 20], ['lf-stall', 9, 0]]],
  [585, 1, [['lf-beast-rabbit', 0, 30], ['lf-tree-b', 8, 0], ['lf-lantern-big', -8, 0]]],
  [620, -1, [['lf-house-a', 0, 20], ['lf-lantern-big', 8, 0]]],
  // 山頂廟埕：廟與大燈籠在隧道前後，招牌前面讓開
  [668, 1, [['lf-temple', 0, 40], ['lf-lantern-big', 16, 0], ['lf-tree-a', -9, 0]]],
  [722, -1, [['lf-house-b', 0, 30], ['lf-tree-b', 9, 0]]],
  [780, 1, [['lf-pagoda', 0, 30], ['lf-bush', 9, 0]]],
  [790, -1, [['lf-beast-dragon', 0, 0, 1, 0, 1]]],
  [822, -1, [['lf-house-c', 0, 10], ['lf-stall', 12, 0], ['lf-drum', -10, 0]]],
  [835, 1, [['lf-house-c', 0, 30], ['lf-tree-a', 9, 0]]],
  [650, -1, [['lf-house-c', 0, 20], ['lf-bush', 9, 0]]],
  [690, 1, [['lf-house-a', 0, 20], ['lf-tree-b', 9, 0]]],
  [760, -1, [['lf-house-a', 0, 20], ['lf-drum', 10, 0]]],
  [815, -1, [['lf-house-b', 0, 20], ['lf-tree-a', 9, 0]]],
  [848, -1, [['lf-stall', 0, 20], ['lf-tree-b', 8, 0]]],
  [850, 1, [['lf-house-b', 0, 30], ['lf-bush', 9, 0]]],
  // 衝過招牌往下：兩側近處是胖龍花燈、寶塔、老屋群與大紅燈籠
  [868, -1, [['lf-lantern-big', 14, 0], ['lf-tree-b', -8, 0]]],
  [880, 1, [['lf-pagoda', 0, 0], ['lf-lantern-big', 14, 0]]],
  [915, -1, [['lf-house-a', 0, 0], ['lf-house-b', 12, 0], ['lf-lantern-big', -8, 0]]],
  [950, 1, [['lf-house-c', 0, 0], ['lf-bush', -8, 0]]],
  [985, -1, [['lf-beast-dragon', 0, 0, 1, 0, 1]]],
  [975, -1, [['lf-pagoda', 0, 0], ['lf-house-c', 14, 0], ['lf-tree-a', -8, 0]]],
  [1000, 1, [['lf-house-b', 0, 0], ['lf-lantern-big', 12, 0], ['lf-house-a', -14, 0]]],
  [1030, -1, [['lf-beast-rabbit', 0, 0], ['lf-house-b', 14, 0], ['lf-lantern-big', -8, 0]]],
  [1055, 1, [['lf-house-a', 0, 0], ['lf-lantern-big', 14, 0]]],
  [1085, -1, [['lf-temple', 0, 0], ['lf-lantern-big', 16, 0], ['lf-bush', -9, 0]]],
  [1110, 1, [['lf-pagoda', 0, 0], ['lf-house-a', 14, 0], ['lf-tree-b', -8, 0]]],
  [1140, -1, [['lf-house-c', 0, 0], ['lf-house-a', 13, 0], ['lf-stall', -8, 0]]],
  [1170, 1, [['lf-beast-fish', 0, 20], ['lf-lantern-big', 12, 0]]],
  // 蓮花水岸：池塘邊的花燈與小攤
  [1215, -1, [['lf-beast-rabbit', 0, 30], ['lf-tree-b', 8, 0], ['lf-lantern-big', -8, 0]]],
  [1262, 1, [['lf-house-b', 0, 30], ['lf-stall', 9, 0], ['lf-drum', -8, 0]]],
  [1310, -1, [['lf-pagoda', 0, 30], ['lf-bush', 9, 0]]],
  [1360, 1, [['lf-temple', 0, 40], ['lf-lantern-big', 15, 0]]],
  [1405, -1, [['lf-house-a', 0, 20], ['lf-tree-a', 9, 0], ['lf-wall', -6, 0], ['lf-wall', -18, 0]]],
  [1450, 1, [['lf-house-b', 0, 30], ['lf-bush', 12, 0]]],
  [1495, -1, [['lf-house-c', 0, 20], ['lf-lantern-big', 8, 0]]],
]);

/** 路燈：每隔幾個取樣點一盞（稀疏），左右交錯，立在護欄外面 */
export const LAMP_EVERY = 76;

/** 路旁的小東西每隔幾個取樣點試放一個 */
export const FILL_EVERY = 15;

/** 招牌前面這一段不放東西（取樣點）：避免擋住來車看大招牌的視線；招牌後面幾個取樣點也空著 */
export const SIGN_CLEAR = Object.freeze({ before: 30, after: 4 });
const nearSign = (i, n) => {
  const d = (((i - LF.crest) % n) + n) % n;
  return d < SIGN_CLEAR.after || d > n - SIGN_CLEAR.before;
};

/** 大門換成花燈拱門：取樣點（全圖 3～4 座，和原本大門、招牌、跳台錯開，不在橋上、隧道裡，彼此離得遠） */
export const ARCH_SAMPLES = Object.freeze([150, 540, 1120, 1390]);

/**
 * 路旁補位：GROUPS 之外，沿路每隔 FILL_STEP 個取樣點、左右各試放一小組（依區域輪流換組合），讓兩側近處（離路緣 60～250）不留空白。
 * 山頂廟埕（640～860）用廟、寶塔、老屋、小攤、大燈籠的熱鬧組合；放不下的成員（地形太陡、出界、撞到別的）直接略過。
 * 格式同 GROUPS 的成員：[零件, 順路偏移（取樣點）, 往外多留（世界單位）]
 */
export const FILL_STEP = 16;
export const FILL_SETS = Object.freeze({
  town: [
    [['lf-house-a', 0, 0], ['lf-stall', 11, 0], ['lf-lantern-big', -10, 0]],
    [['lf-house-b', 0, 0], ['lf-drum', 10, 0], ['lf-tree-b', -9, 0]],
    [['lf-stall', 0, 0], ['lf-wall', 7, 0], ['lf-wall', 13, 0], ['lf-tree-a', -9, 0]],
    [['lf-house-c', 0, 0], ['lf-lantern-big', 10, 0], ['lf-bush', -9, 0]],
    [['lf-tree-b', 0, 0], ['lf-drum', 9, 0], ['lf-stall', -9, 0], ['lf-bush', 16, 0]],
  ],
  court: [
    [['lf-temple', 0, 0], ['lf-lantern-big', 15, 0], ['lf-stall', -14, 0]],
    [['lf-pagoda', 0, 0], ['lf-house-b', 12, 0], ['lf-lantern-big', -9, 0]],
    [['lf-house-a', 0, 0], ['lf-stall', 10, 0], ['lf-drum', -9, 0], ['lf-lantern-big', 18, 0]],
    [['lf-house-c', 0, 0], ['lf-lantern-big', 10, 0], ['lf-stall', -10, 0]],
  ],
});

/** 隧道裡不放路旁物件；平頂的遠景圓山底面的半寬（模型寬約 700） */
export const HILL_HALF = 350;

/** 遠景圓山離路緣的最小距離（底面最近的邊）：太近的話整片深藍會擋住畫面 */
export const HILL_FAR = 900;

/**
 * 一塊整平圓放不放得下：圓內取平均高度 h，圓外用 blend 的寬度慢慢接回原地形（坡度不超過約 1：1.3（平滑曲線的最陡處））；
 * 接回的範圍不能碰到路基（離路緣至少留 28），水邊、坡太陡的地方回傳 null。要在整平圓還沒登記時呼叫（看的是原地形）。
 * @returns {{h:number, blend:number}|null}
 */
export function padFit(track, x, y, r, lift = 0) {
  const { half } = trackInfo(track);
  if (waterLine(track, x, y) > -26) return null;
  const reach = r * 0.85;
  const around = [];
  // 圓內八個方向，外加圓外 45、90、135 三圈：圓外的地形落差也算進來（懸崖邊不整平）
  for (const out of [0, 45, 90, 135]) {
    for (let k = 0; k < 8; k++) {
      const [qx, qy] = [x + Math.cos((k * Math.PI) / 4) * (reach + out), y + Math.sin((k * Math.PI) / 4) * (reach + out)];
      if (waterLine(track, qx, qy) > -10) return null;
      around.push(groundHeight(track, qx, qy));
    }
  }
  const inside = [groundHeight(track, x, y), ...around.slice(0, 8)];
  const h = inside.reduce((a, b) => a + b, 0) / inside.length + lift;
  const diff = Math.max(...[...inside, ...around].map((v) => Math.abs(v - h)));
  const avail = nearestTrackDistance(track, x, y) - half - 28 - reach;
  const blend = Math.min(170, avail, Math.max(40, diff * 2.6));
  if (blend < diff * 2) return null;
  return { h, blend };
}

/** 一個物件的落腳點：在取樣點 i 附近、路的 side 側，離路緣往外找一塊整得平、放得下半徑 r 的空地，不出世界邊界，也不壓到已經放好的東西 */
export function landSpot(track, i, side, r, taken, { extra = 0, offsets = [0, 4, -4, 8, -8, 14, -14, 22, -22, 34, -34], pads = [20, 60, 120, 220], lift = 0 } = {}) {
  const { half } = trackInfo(track);
  const { pts, n } = track;
  for (const di of offsets) {
    const k = (((i + di) % n) + n) % n;
    const p = pts[k];
    for (const pad of pads) {
      const lat = half + r + extra + pad;
      const x = p.x + p.nx * side * lat;
      const y = p.y + p.ny * side * lat;
      if (x < r + 20 || y < r + 20 || x > WORLD.w - r - 20 || y > WORLD.h - r - 20) continue;
      if (nearestTrackDistance(track, x, y) < half + r + 40) continue;
      if (taken.some((t) => Math.hypot(t.x - x, t.y - y) < t.r + r + 24)) continue;
      const fit = r >= 36 ? padFit(track, x, y, r, lift) : { h: groundHeight(track, x, y), blend: 0 };
      if (!fit) continue;
      return { x, y, i: k, r, fit };
    }
  }
  return null;
}

/** 老屋換色與大燈籠減半時的替代品（輪流用） */
export const HOUSE_SWAP = Object.freeze(['lf-house-b', 'lf-house-c']);
export const LANTERN_SWAP = Object.freeze(['lf-tree-b', 'lf-stall', 'lf-lotus', 'lf-drum', 'lf-house-c', 'lf-lotus', 'lf-tree-b', 'lf-house-b', 'lf-stall', 'lf-lotus']);

const ANIMALS = ['lf-beast-rabbit', 'lf-beast-fish', 'lf-beast-dragon'];
const cache = new WeakMap();

/** 所有要擺的東西（同一份規劃給繪製與測試用）：{ name, x, y, h, rot, r, scale, kind, zone, i, side }；h 已經是整平之後的高度 */
export function festivalSites(track) {
  const hit = cache.get(track);
  if (hit && hit.toon === LANTERN_LOOK.toon) return hit.out;
  // 擺放用的是還沒整平的地形，算完才登記整平圓（避免上一次登記的結果影響這一次）
  const flats = getFlats(track);
  setFlats(track, null);
  const { half } = trackInfo(track);
  const { pts, n } = track;
  const podium = PODIUM_SITES[track.id];
  const taken = podium ? [{ x: podium.x, y: podium.z, r: PODIUM_CLEAR * 2.2 }] : [];
  // 跨路燈籠串的燈柱不放東西
  for (const i of SPAN.samples) for (const s of [-1, 1]) taken.push({ x: pts[i].x + pts[i].nx * s * SPAN.reach, y: pts[i].y + pts[i].ny * s * SPAN.reach, r: 40 });
  const out = [];
  const faceRoad = (p, side, jitter) => Math.atan2(-p.nx * side * 0.8 - Math.cos(p.angle) * 0.55, -p.ny * side * 0.8 - Math.sin(p.angle) * 0.55) + jitter;
  const add = (name, spot, side, o = {}) => {
    const p = pts[spot.i];
    taken.push(spot);
    out.push({ name, x: spot.x, y: spot.y, h: o.h ?? spot.fit.h - 1, pad: spot.fit?.blend ? spot.fit : null, rot: o.rot ?? faceRoad(p, side, o.turn ?? 0), r: spot.r, scale: o.scale ?? 1, kind: o.kind ?? 'land', zone: festivalZoneOf(track, spot.i).id, i: spot.i, side });
  };
  // 紅色只留給廟與寶塔：紅磚老屋（a）輪流換成白牆綠瓦的茶樓（b）與白牆藍瓦的高樓（c）；大紅燈籠只留一半，空出來的位置換成花樹、小攤、鼓、蓮花燈與老屋
  let [houses, bigs, swaps] = [0, 0, 0];
  const place = (name, i, side, extra, o = {}) => {
    if (name === 'lf-house-a') name = HOUSE_SWAP[houses++ % HOUSE_SWAP.length];
    if (name === 'lf-lantern-big' && bigs++ % 2) name = LANTERN_SWAP[swaps++ % LANTERN_SWAP.length];
    if (ANIMALS.includes(name) && out.filter((s) => s.name === name).length >= 2) return false; // 同一種動物花燈全圖最多 2 座
    if (name === 'lf-lantern-big') { o = { scale: 0.75, ...o }; extra += 40; }
    const sc = o.scale ?? 1;
    const r = RADIUS[name] * sc;
    if (nearSign(i, n)) return false;
    const spot = landSpot(track, i, side, r, taken, { extra, lift: o.lift ?? 0, ...(o.find ?? {}) });
    if (!spot || nearSign(spot.i, n)) return false;
    add(name, spot, side, o);
    return true;
  };
  for (const [i0, side, members] of GROUPS) for (const [name, di, extra, scale, lift, near] of members) place(name, i0 + di, side, extra, { ...(scale ? { scale } : {}), ...(lift ? { lift } : {}), ...(near ? { find: { pads: [90, 120, 150], offsets: [0, 3, -3, 6, -6, 10, -10, 16, -16, 24, -24] } } : {}) });
  // 路旁補位：沿路每隔一段、左右各試放一小組，山頂廟埕用熱鬧的組合
  for (let i = 8, k = 0; i < n; i += FILL_STEP, k++) {
    for (const side of [-1, 1]) {
      const at = i + (side > 0 ? FILL_STEP / 2 : 0);
      if (pts[at % n].wall) continue;
      const sets = (at >= 640 && at < 862) ? FILL_SETS.court : FILL_SETS.town;
      for (const [name, di, extra] of sets[Math.floor(rand(at, 131 + side) * sets.length)]) place(name, at + di, side, extra, { turn: rand(at + di, 113) * 2 - 1 });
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
    out.push({ name: 'lf-lamp', x, y, h: groundHeight(track, x, y) - 1, rot: 0, r: 12, scale: 1, kind: 'land', zone: festivalZoneOf(track, i).id, i, side });
  }
  // 路旁的小東西：樹、灌木、大燈籠，左右交錯，離路緣一段距離
  const small = ['lf-tree-a', 'lf-bush', 'lf-tree-b', 'lf-bush', 'lf-tree-b', 'lf-tree-a'];
  for (let i = 9, k = 0; i < n; i += FILL_EVERY, k++) {
    if (pts[i].wall) continue;
    const name = small[Math.floor(rand(i, 111) * small.length)];
    place(name, i, k % 2 ? 1 : -1, 30 + rand(i, 112) * 150, { turn: rand(i, 113) * 6 - 3, find: { pads: [30, 90, 170, 280], offsets: [0, 3, -3, 6, -6] } });
  }
  // 水面上的蓮花燈：每座橋底下的河與池塘，漂在水面上
  const lotusAt = (x, y) => {
    if (waterLine(track, x, y) < 40 || taken.some((t) => Math.hypot(t.x - x, t.y - y) < t.r + 90)) return;
    if (pts.some((q) => !q.bridge && Math.hypot(q.x - x, q.y - y) < half + 80)) return;
    taken.push({ x, y, r: 36 });
    out.push({ name: 'lf-lotus', x, y, h: WATER_LEVEL + 0.5, rot: rand(Math.round(x), 121) * 6.28, r: 36, scale: 1, kind: 'lotus', zone: festivalZoneOf(track, groundDistance(track, x, y).index).id, i: groundDistance(track, x, y).index, side: 0 });
  };
  for (const b of track.bridges) {
    const m = pts[Math.floor((b.from + b.to) / 2)];
    for (let u = -560, k = 0; u <= 560; u += 110, k++) lotusAt(m.x + m.nx * u + m.nx * 0 + Math.cos(m.angle) * (rand(k, 122) - 0.5) * 140, m.y + m.ny * u + Math.sin(m.angle) * (rand(k, 122) - 0.5) * 140);
  }
  for (let k = 0; k < 10; k++) lotusAt(1280 + Math.cos(k * 0.63) * (90 + rand(k, 123) * 150), 2440 + Math.sin(k * 0.63) * (70 + rand(k, 124) * 110));
  // 遠景圓山：離路緣至少 HILL_FAR（底面最近的邊也要這麼遠），繞著場地一圈，找不到位置的就拿掉
  for (let i = 40, k = 0; i < n; i += 130, k++) {
    const sc = 1.0 + rand(i, 93) * 0.5;
    const side = k % 2 ? 1 : -1;
    const foot = HILL_HALF * sc;
    const spot = findSpot(track, i, side, foot, taken, { extra: HILL_FAR + rand(i, 91) * 350, pads: [0, 250, 500, 800], offsets: [0, 20, -20, 45, -45, 80, -80], tol: 400, outside: true });
    if (spot && nearestTrackDistance(track, spot.x, spot.y) >= half + HILL_FAR + foot) {
      const rot = rand(i, 92) * 6;
      add('lf-hill', spot, side, { h: lowestGround(track, spot, rot, foot, foot * 0.6) - 40, rot, scale: sc, kind: 'hill' });
    }
  }
  // 整平圓：每個落地的大物件腳下一塊，物件的底貼在整平的地面上，坡面平滑接回原地形
  const pads = [];
  for (const s of out) {
    if (!s.pad) continue;
    pads.push({ x: s.x, y: s.y, r: s.r * 0.85, h: s.pad.h, blend: s.pad.blend });
  }
  setFlats(track, flats);
  cache.set(track, { toon: LANTERN_LOOK.toon, out, pads });
  return out;
}

/** 登記整平圓：buildScenery 在建地形之前呼叫，之後 groundHeight 在物件腳下就是平的（模型沒齊就不呼叫，地形維持原樣） */
export function placeFestivalFlats(track) {
  festivalSites(track);
  const hit = cache.get(track);
  setFlats(track, hit.pads);
  // 沒有整平圓的小東西（路燈）也貼回整平之後的地面
  for (const s of hit.out) if (s.kind === 'land' && !s.pad) s.h = groundHeight(track, s.x, s.y) - 1;
}

// ---- 地面 ----

/** 水面的三層色（淺、中、深）：亮青到深藍的卡通河水（ground.js 的 buildWater 用） */
export const FESTIVAL_WATER = Object.freeze([0x6ff0e8, 0x2a8ae0, 0x143a8a]);

/**
 * 地面：頂點色的大片乾淨的深青綠與靛青色塊（低頻的格子，交界很窄）；山坡圓潤，陡的地方偏靛青；水邊是淺青的淺灘，水底轉深藍。
 * depth 是每個頂點的水深（陸地為負），terrain 是 buildTerrain 做好的網格，換掉它的材質與顏色。
 * 地形的格子很粗，陡坡的法線會一條條忽明忽暗，像揉過的紙：把法線和相鄰的平均幾次，看起來就是大塊圓潤的面。
 */
export function festivalGround(THREE, terrain, depth, q, track) {
  const base = { vertexColors: true, color: 0xffffff };
  terrain.material = q.pbr
    ? new THREE.MeshStandardMaterial({ ...base, roughness: 0.95, metalness: 0, envMapIntensity: 0.15 })
    : new THREE.MeshLambertMaterial(base);
  const pos = terrain.geometry.attributes.position;
  const nor = terrain.geometry.attributes.normal;
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const { half } = trackInfo(track);
  const deepTeal = new THREE.Color(0x1d7f78);
  const midTeal = new THREE.Color(0x23977f);
  const blue = new THREE.Color(0x2c55b8);
  const hill = new THREE.Color(0x2848a8);
  const beach = new THREE.Color(0x5fd6c0);
  const shallow = new THREE.Color(0x6ff0e8);
  const deepWater = new THREE.Color(0x2a8ae0);
  const seabed = new THREE.Color(FESTIVAL_WATER[2]);
  const rock = new Float32Array(pos.count);
  for (let v = 0; v < pos.count; v++) {
    const [x, , z] = [pos.getX(v), pos.getY(v), pos.getZ(v)];
    const d = depth[v];
    const near = groundDistance(track, x, z);
    const patch = 0.5 + 0.5 * Math.sin(x / 520 + Math.sin(z / 410) * 1.6);
    c.copy(deepTeal).lerp(midTeal, smooth(0.3, 0.36, patch)).lerp(blue, smooth(0.64, 0.7, patch));
    const slope = 1 - Math.max(0.05, nor.getY(v));
    const steep = Math.max(smooth(0.05, 0.22, slope), smooth(half + 330, half + 700, near.d));
    rock[v] = d > 0 ? 0 : steep;
    c.lerp(hill, steep * 0.7);
    if (d > -26) c.lerp(beach, smooth(-26, 0, d) * (1 - steep));
    if (d > 0) c.copy(beach).lerp(shallow, smooth(2, 14, d)).lerp(deepWater, smooth(20, 60, d)).lerp(seabed, smooth(1000, 1500, near.d));
    col.set([c.r, c.g, c.b], v * 3);
  }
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
  terrain.name = 'terrain';
  return terrain;
}

/**
 * 遠海不畫水：離路 SEA_FAR 以外，水深慢慢往陸地的值收（水面的透明度跟著淡出，海面的白色波紋也不會在地平線糊成一條紫白帶），
 * 淡出之後露出來的海底，顏色和水一樣深（festivalGround 照深水上色）。回傳新的水深陣列，不動原本的。
 */
export const SEA_FAR = Object.freeze([1400, 2100]);
export function festivalWaterDepth(track, terrain, depth) {
  const pos = terrain.geometry.attributes.position;
  const out = new Float32Array(depth);
  for (let v = 0; v < out.length; v++) {
    if (out[v] <= -10) continue;
    const fade = smooth(SEA_FAR[0], SEA_FAR[1], groundDistance(track, pos.getX(v), pos.getZ(v)).d);
    if (fade > 0) out[v] = lerp(out[v], -10, fade);
  }
  return out;
}

// ---- 組裝 ----

/**
 * 蓋整圈元宵燈會（road.js 的 buildRoad 呼叫）。模型沒齊就什麼都不做並回傳 null，整張地圖維持原本的天燈山城。
 * 路面、護欄、橋身、洞壁併成兩三個網格，同種模型一個 InstancedMesh，繪圖呼叫才少。
 */
export function buildLanternFestival(ctx) {
  const { THREE, track, group, tick, q } = ctx;
  const fine = q.crowd === 1;
  if (!festivalReady(THREE, track, fine)) return null;
  const kit = (name) => festivalKit(THREE, fine, name);
  const mats = festivalMaterials(ctx);
  const acc = { body: new Mesh(THREE, track), glow: new Mesh(THREE, track), parts: [], paintGeos: [], glowGeos: [] };
  const { half } = trackInfo(track);

  for (const zone of FESTIVAL_ZONES) zoneRoad(ctx, acc, zone, 40);
  const posts = fence(ctx, acc);
  for (const range of track.bridges) bridge(ctx, acc, range);
  const { ranges, w } = tunnelShell(ctx, acc);
  tunnelRibs(ctx, mats, ranges, w);

  const dummy = new THREE.Object3D();
  const matrix = (x, h, y, rot, scale = 1, sx = scale) => {
    dummy.position.set(x, h, y);
    dummy.rotation.set(0, rot, 0);
    dummy.scale.set(sx, scale, scale);
    dummy.updateMatrix();
    return dummy.matrix.clone();
  };

  // 紅色圓木柱
  const postMesh = new THREE.InstancedMesh(postGeometry(THREE), mats.body, posts.length);
  postMesh.name = 'lf-posts';
  postMesh.receiveShadow = true;
  posts.forEach((s, i) => postMesh.setMatrixAt(i, matrix(s.x, s.h, s.y, 0)));
  group.add(postMesh);

  // 路旁物件：同一種模型一個 InstancedMesh（水上的蓮花燈留給手機一半）
  const byName = new Map();
  const push = (name, m) => {
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(m);
  };
  for (const s of festivalSites(track)) {
    if (!fine && s.kind === 'land' && s.name === 'lf-bush' && s.i % 2) continue; // 手機的灌木少一半
    push(s.name, matrix(s.x, s.h, s.y, s.rot, s.scale));
  }
  for (const [name, list] of byName) spawn(ctx, mats, kit(name), list, name, { frustum: name !== 'lf-hill' });

  const across = (i) => Math.atan2(-Math.cos(track.pts[i].angle), -Math.sin(track.pts[i].angle));
  // 坡頂的大招牌：原點在路面中央，來車看到的是 +z 面
  const crest = track.pts[LF.crest];
  // 只把高度壓低一些（腳底維持在路面下 40，和柱腳接得上）：從隧道出口（769）一路到 790 的來車視角，才看得到完整的「元宵燈會」四個字
  const signMatrix = matrix(crest.x, crest.z - 40 * (1 - SIGN_SQUASH), crest.y, across(LF.crest));
  signMatrix.multiply(new THREE.Matrix4().makeScale(1, SIGN_SQUASH, 1));
  spawn(ctx, mats, kit('lf-sign'), [signMatrix], 'lf-sign', { frustum: false });
  signFeet(ctx, acc, kit('lf-sign'), LF.crest, red);

  // 花燈拱門：跨在路上，取代原本的大門
  spawn(ctx, mats, kit('lf-arch'), ARCH_SAMPLES.map((i) => matrix(track.pts[i].x, track.pts[i].z, track.pts[i].y, across(i))), 'lf-arch', { frustum: false });

  // 跨路的燈籠串：成對的紅色圓柱撐著，每串之間一段接一段，x 方向縮放剛好接滿兩柱之間
  const strings = [];
  for (const i of SPAN.samples) {
    const p = track.pts[i];
    const span = SPAN.reach * 2;
    const count = Math.round(span / 160);
    for (const s of [-1, 1]) {
      const [x, y] = [p.x + p.nx * s * SPAN.reach, p.y + p.ny * s * SPAN.reach];
      const ground = groundHeight(track, x, y) - 6;
      const h = p.z + SPAN.pole - ground;
      acc.parts.push({ geo: new THREE.CylinderGeometry(6, 7.5, h, 12), at: [x, ground + h / 2, y], color: red });
      acc.parts.push({ geo: new THREE.SphereGeometry(10, 12, 8), at: [x, p.z + SPAN.pole + 6, y], color: gold });
    }
    for (let k = 0; k < count; k++) {
      const lat = -SPAN.reach + ((k + 0.5) * span) / count;
      strings.push(matrix(p.x + p.nx * lat, p.z + SPAN.hang, p.y + p.ny * lat, -p.angle, 1, span / count / 160));
    }
  }
  spawn(ctx, mats, kit('lf-lantern-string'), strings, 'lf-lantern-string', { frustum: false });

  // 隧道裡的燈籠串
  const tunnel = tunnelStrings(track);
  if (tunnel.length) spawn(ctx, mats, kit('lf-lantern-string'), tunnel.map((s) => matrix(s.x, s.h, s.y, s.rot, s.scale)), 'lf-tunnel-strings', { frustum: false });

  skyLanterns(ctx, mats, kit('lf-sky'));

  const bodyGeo = joined(THREE, [acc.body.geometry(), acc.parts.length ? mergeParts(THREE, acc.parts) : null, ...acc.paintGeos]);
  const body = new THREE.Mesh(bodyGeo, mats.body);
  body.name = 'lf-body';
  body.receiveShadow = true;
  body.castShadow = false;
  const glow = new THREE.Mesh(joined(THREE, [acc.glow.geometry(), ...acc.glowGeos]), mats.glow);
  glow.name = 'lf-glow';
  group.add(body, glow);
  return { body, glow, half };
}

/** 滿天天燈：一個 InstancedMesh，高低大小錯落，慢慢往上飄；路的正上方（離路中心 half + 120 以內）永遠不低於路面上 200 */
export const SKY = Object.freeze({ high: 170, low: 90, clearance: 200 });

/** 招牌前面這一段（取樣點）、路的兩側這麼寬以內（離路中心）不放天燈 */
export const SKY_CLEAR = Object.freeze({ from: 760, to: 862, lateral: 470 });

/** 每顆天燈的起點與飄動範圍（同一份給繪製與測試用）：{ x, y, base, rise, size, phase, tone }，base 是最低高度（世界高度），rise 是一輪往上飄多高 */
export function skyPlan(track, count) {
  const { half } = trackInfo(track);
  const { pts, n } = track;
  const out = [];
  for (let k = 0; k < count; k++) {
    // 一半集中在大下坡（860～1250）的前方與兩側，一半散在整張圖
    const dense = k % 2 === 0;
    const i = dense ? Math.floor(860 + rand(k, 201) * 400) : Math.floor(rand(k, 202) * n);
    const p = pts[i % n];
    const side = rand(k, 203) < 0.5 ? -1 : 1;
    // 招牌前面（來車從隧道出口看過去的那一段）路的正上方留空，天燈才不會擋住「元宵燈會」四個字；彎道上要看實際離路多遠，不是只看側向的距離
    let off = side * (60 + rand(k, 204) * (dense ? 1500 : 2400));
    let [x, y] = [p.x + p.nx * off, p.y + p.ny * off];
    let near = groundDistance(track, x, y);
    for (let tries = 0; tries < 4 && near.index >= SKY_CLEAR.from && near.index <= SKY_CLEAR.to && near.d < SKY_CLEAR.lateral; tries++) {
      off += side * (SKY_CLEAR.lateral + 20 - near.d);
      [x, y] = [p.x + p.nx * off, p.y + p.ny * off];
      near = groundDistance(track, x, y);
    }
    const over = Math.abs(off) < half + 120;
    const roadTop = Math.max(p.z, track.pts[near.index].z);
    const ground = groundHeight(track, x, y);
    const base = Math.max(over || near.d < half + 160 ? roadTop + SKY.clearance + 20 : 0, ground + 120) + rand(k, 205) * (dense ? 500 : 700);
    out.push({ x, y, base, rise: 260 + rand(k, 206) * 240, size: 1.1 + rand(k, 207) * 1.8, phase: rand(k, 208), tone: Math.floor(rand(k, 209) * 5) });
  }
  return out;
}

function skyLanterns(ctx, mats, skyKit) {
  const { THREE, track, tick, q } = ctx;
  const plan = skyPlan(track, q.crowd === 1 ? SKY.high : SKY.low);
  const mesh = spawn(ctx, mats, skyKit, plan.map(() => new THREE.Matrix4()), 'lf-sky', { frustum: false });
  const tones = [gold, cream, orange, pink, gold].map((hex) => new THREE.Color(hex));
  plan.forEach((s, i) => mesh.setColorAt(i, tones[s.tone]));
  mesh.instanceColor.needsUpdate = true;
  const dummy = new THREE.Object3D();
  const place = (t) => {
    plan.forEach((s, i) => {
      const f = (t * 0.012 + s.phase) % 1;
      dummy.position.set(s.x + Math.sin(t * 0.07 + i) * 24, s.base + f * s.rise, s.y + Math.cos(t * 0.05 + i * 1.3) * 24);
      dummy.rotation.set(0, t * 0.03 + i, Math.sin(t * 0.2 + i) * 0.04);
      dummy.scale.setScalar(s.size * smooth(0, 0.08, f) * smooth(1, 0.92, f));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  place(0);
  tick.push(place);
}
