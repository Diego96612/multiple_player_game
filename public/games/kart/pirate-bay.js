// 海灣環道整圈的卡通風「熱鬧的海盜港」（docs/CARTOON-STYLE.md，和霓虹夜市同一款遊戲，但是晴朗的白天）：
// 路面分五區，每區一個底色（見 PIRATE_ZONES），乾淨的色塊加粗邊線與稀疏的大箭頭，交界一排格子色塊；
// 護欄是粗繩加圓胖白木樁；吊橋改成圓胖的紅橋，坡頂（取樣點約 984）立一塊「海盜港」大招牌，過了坡頂往下衝就看到整個港口；
// 海底隧道是深藍的半透明殼加發亮的圓環肋條，外面有魚游來游去、海底有藏寶箱；
// 路旁只有少而大、成組的小屋、燈塔、碼頭、吊臂、木桶、棕櫚，海上有海盜船、小艇、浮標與遠景小島。
// 模型（models/pirate.bin 與 pirate-low.bin，tools/blender）沒載到時，pirateReady 回傳 false，整張地圖維持原本的海灣；
// 這裡沒有任何程式拼的備用造型。模型來源和夜市共用同一個掛鉤（night-market.js 的 useKitSource），測試讓模型載不到時兩張圖一起退回。
import { WATER_LEVEL, barriers, bayIsles, groundHeight, lerp, rand, smooth, trackInfo, waterDepth, waterLine } from './terrain.js';
import { WORLD } from './tracks.js';
import { PODIUM_CLEAR, PODIUM_SITES } from './sites.js';
import { fadeNear, glowing } from './parts.js';
import { mergeParts } from './models.js';
import { sceneryKit } from './scenery-models.js';
import { Mesh, joined, kitSource, spawn } from './night-market.js';
import { nearestTrackDistance, paletteSurfaceHook } from './neon-town.js';

/** 調色盤：只有這十個顏色（工作單規定） */
export const PIRATE_COLOR = Object.freeze({
  sea: 0x1e8fe0, navy: 0x123a7a, teal: 0x2fd0c0, coral: 0xff5a4d, yellow: 0xffd23a, white: 0xffffff, sand: 0xf6d99a, wood: 0xc98345, darkWood: 0x6e4226, leaf: 0x3fbf5a,
});
const { sea, navy, teal, coral, yellow, white, sand, wood, darkWood, leaf } = PIRATE_COLOR;

/** 場景的關鍵取樣點：坡頂（招牌）、橋的兩座塔 */
export const PB = Object.freeze({ crest: 984, towers: [892, 922] });

/**
 * 整圈海灣的五個區域（取樣點，頭尾相接）：每區一個底色 road，deep 是同色相暗一階（橋底、牆腳用），
 * edge 是外側粗亮色邊線（內側固定一條粗白線）、arrow 是大箭頭顏色、shoulder 是路緣到護欄之間的地面色。所有底色都只放在這裡。
 * 寶藏灣的底色比調色盤的沙再深一點的暖沙黃，金幣（黃）才看得清楚。
 */
export const PIRATE_ZONES = Object.freeze([
  Object.freeze({ id: 'beach', name: '海灘大道', from: 0, to: 480, road: 0x24d2c0, deep: 0x16a094, edge: yellow, arrow: yellow, shoulder: sand, ground: leaf }),
  Object.freeze({ id: 'town', name: '海盜鎮', from: 480, to: 880, road: 0xe3943f, deep: 0x9a5a22, edge: yellow, arrow: white, shoulder: sand, ground: leaf }),
  Object.freeze({ id: 'bridge', name: '大吊橋與下坡', from: 880, to: 1240, road: 0x1b86e8, deep: 0x0f5fb0, edge: coral, arrow: yellow, shoulder: sand, ground: leaf }),
  Object.freeze({ id: 'harbor', name: '碼頭與海底隧道', from: 1240, to: 1720, road: 0x1f55b0, deep: navy, edge: yellow, arrow: yellow, shoulder: sand, ground: leaf }),
  Object.freeze({ id: 'treasure', name: '寶藏灣', from: 1720, to: 2398, road: 0xffc24a, deep: 0xc78a20, edge: navy, arrow: coral, shoulder: sand, ground: leaf }),
]);

/** 取樣點 i 屬於哪一區（i 可以超出範圍，會繞回來） */
export function pirateZoneOf(track, i) {
  const k = ((i % track.n) + track.n) % track.n;
  return PIRATE_ZONES.find((z) => k >= z.from && k < z.to) ?? PIRATE_ZONES[PIRATE_ZONES.length - 1];
}

/** 一定要有的模型零件（每個還有 -low 手機版） */
export const PIRATE_PARTS = Object.freeze([
  'pr-sign', 'pr-wheel-arch', 'pr-ship', 'pr-house-a', 'pr-house-b', 'pr-house-c', 'pr-tower', 'pr-chest', 'pr-barrels', 'pr-crane', 'pr-dock',
  'pr-palm', 'pr-bush', 'pr-lamp', 'pr-boat', 'pr-buoy', 'pr-fish', 'pr-isle',
]);

/** 模型來源：沒換就讀 scenery-models.js；測試與截圖腳本用 night-market.js 的 useKitSource 換成自己的 */
export const pirateKit = (THREE, fine, name) => {
  const source = kitSource();
  return source ? source(THREE, fine, name) : (fine && sceneryKit(THREE, name)) || sceneryKit(THREE, `${name}-low`) || null;
};

/** 海盜港模型有沒有齊：少一個零件就整張地圖維持原本的海灣 */
export function pirateReady(THREE, track, fine) {
  return track.theme.deco === 'water' && PIRATE_PARTS.every((name) => !!pirateKit(THREE, fine, name));
}

/** 場地大小的世界座標範圍（遠景小島與海上物件的邊界） */
const BOUNDS = Object.freeze({ x0: -1800, x1: WORLD.w + 1800, y0: -1800, y1: WORLD.h + 1800 });

/**
 * 材質（每個場景一份）：body 是乾淨的頂點色材質（電腦版標準材質、手機 Lambert，沒有任何貼圖），
 * glow 不受光，prop 是模型用的：同一個零件的 paint 與 glow 併在一個幾何裡，glow 的頂點（aGlow = 1）不吃光、直接發亮。
 */
export function pirateMaterials(ctx) {
  const { THREE, q } = ctx;
  if (ctx.prMat) return ctx.prMat;
  const solid = (extra = {}) => (q.pbr
    ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, envMapIntensity: 0.35, ...extra })
    : new THREE.MeshLambertMaterial({ vertexColors: true, ...extra }));
  const body = solid({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const prop = solid({ roughness: 0.6 });
  prop.onBeforeCompile = (shader) => {
    shader.vertexShader = `attribute float aGlow;\nvarying float vGlow;\n${shader.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vGlow = aGlow;');
    shader.fragmentShader = `varying float vGlow;\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', '#include <color_fragment>\n  vec3 glowColor = diffuseColor.rgb * vGlow;\n  diffuseColor.rgb *= 1.0 - vGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += glowColor * 0.8;');
  };
  prop.customProgramCacheKey = () => 'pr-prop';
  ctx.prMat = {
    body,
    prop,
    glow: glowing(THREE, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    shell: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
    dome: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false, toneMapped: false }),
  };
  return ctx.prMat;
}

/** 大門、起點橫幅用的材質：頂點色一律吸附到調色盤（kit.js 的 surface() 會呼叫它，ctx.surfaceHook） */
export const pirateSurfaceHook = (ctx) => paletteSurfaceHook(ctx, Object.values(PIRATE_COLOR), [white, 0.12], 'pirate-snap');

// ---- 路面、護欄、橋、隧道（都是沿路掃出來的帶子，併成少數幾個網格） ----

/** 小數取樣點 k 上，離中心線 lat、比路面高 h 的世界座標 [x, 高, z] */
export const at = (track, k, lat, h) => {
  const { pts, n } = track;
  const i = Math.floor(k);
  const f = k - i;
  const a = pts[((i % n) + n) % n];
  const b = pts[(((i + 1) % n) + n) % n];
  return [lerp(a.x, b.x, f) + lerp(a.nx, b.nx, f) * lat, lerp(a.z, b.z, f) + h, lerp(a.y, b.y, f) + lerp(a.ny, b.ny, f) * lat];
};

/** 一圈截面的點：中心 (lat, h)，半徑 r，sides 個頂點（頭尾相接），給 strip 掃成管子（繩子、橋的圓梁） */
export const ring = (lat, h, r, color, sides = 6) => Array.from({ length: sides + 1 }, (_, k) => {
  const a = (k / sides) * Math.PI * 2;
  return [lat + Math.cos(a) * r, h + Math.sin(a) * r, color];
});

/** 兩個顏色按比例混合（0xRRGGBB） */
export const mixHex = (a, b, t) => [16, 8, 0].reduce((out, sh) => out | (Math.round(((a >> sh) & 255) * (1 - t) + ((b >> sh) & 255) * t) << sh), 0);

/**
 * 一區的路面：底色、兩條粗邊線、稀疏的大箭頭，頭尾各兩排交錯的格子色塊；
 * colorAt(zone, i) 可以讓底色在區內漸變（森林的蘑菇大 S 用），沒給就是 zone.road（海盜港）
 */
export function zoneRoad(ctx, acc, zone, arrowEvery = 40, colorAt = null) {
  const { track } = ctx;
  const { half } = trackInfo(track);
  const { from, to } = zone;
  // 每 8 個取樣點（約 80）換一階同色系的深淺，差異柔和
  for (let i = from, k = 0; i < to; i += 8, k++) {
    const base = colorAt ? colorAt(zone, i) : zone.road;
    const c = k % 2 ? mixHex(base, white, 0.11) : base;
    acc.body.strip(i, Math.min(i + 8, to), () => [[-half, 0.35, c], [0, 0.35, c], [half, 0.35, c]]);
  }
  const lines = acc.glow;
  // 粗白＋粗亮色雙線：內側白、外側該區的亮色
  for (const side of [-1, 1]) {
    const w = zone.edgeW ?? 20;
    lines.strip(from, to, () => [[side * (half - 30 - w), 0.6, white], [side * (half - 10 - w), 0.6, white]]);
    lines.strip(from, to, () => [[side * (half - 6 - w), 0.6, zone.edge], [side * (half - 6), 0.6, zone.edge]]);
  }
  // 格子色塊：一格 20 寬、10 長，白色與該區的暗色
  const blocks = Math.round(track.width / 20);
  const checker = (shift) => () => Array.from({ length: blocks * 2 }, (_, k) => [-half + ((k >> 1) + (k & 1)) * 20, 0.7, ((k >> 1) + shift) % 2 ? white : zone.deep]);
  for (const [a, shift] of [[from, 0], [from + 1, 1], [to - 2, 0], [to - 1, 1]]) lines.strip(a, a + 1, checker(shift));
  // 有折角的粗箭頭：三角形箭頭加一截粗箭桿，長 56、頭寬 80、桿寬 28，順著路面起伏貼上去，避開加速板
  const [L, HW, SW] = [5.6, 40, 14];
  for (let i = from + 14; i <= to - 14; i += arrowEvery) {
    if (track.pads.some((pad) => Math.abs(pad.seg - (i % track.n)) < 10)) continue;
    const pt = (k, lat) => [...at(track, i + k, lat, 0.65), zone.arrow];
    const neck = L * 0.1;
    lines.quad(pt(L / 2, 0), pt(neck, HW), pt(neck, -HW), pt(neck, -HW));
    lines.quad(pt(neck, SW), pt(-L / 2, SW), pt(-L / 2, -SW), pt(neck, -SW));
  }
  // 路緣到護欄之間的地面：沙色（橋與隧道沒有）
  const wall = barriers(track);
  [-1, 1].forEach((side, ai) => {
    acc.body.strip(from, to, (i) => {
      const k = ((i % track.n) + track.n) % track.n;
      const out = track.pts[k].wall ? half : wall[ai][k];
      return [[side * half, 0.25, zone.shoulder], [side * out, 0.25, zone.shoulder]];
    });
  });
}

/** 護欄：兩道粗繩（六角管子）；位置照 barriers()，和引擎的碰撞一致。回傳白木樁的位置 */
function ropes(ctx, acc) {
  const { track } = ctx;
  const wall = barriers(track);
  const posts = [];
  const n = track.n;
  [-1, 1].forEach((side, ai) => {
    const w = (i) => wall[ai][((i % n) + n) % n] + 2;
    for (const [h, r] of [[7, 2.6], [14, 2.6]]) acc.body.strip(0, n, (i) => ring(side * w(i), h, r, wood));
    for (let i = 0; i < n; i += 6) {
      const p = track.pts[i];
      if (p.tunnel) continue;
      const lat = side * w(i);
      posts.push({ x: p.x + p.nx * lat, y: p.y + p.ny * lat, h: p.z - 6 });
    }
  });
  return posts;
}

/** 圓胖白木樁：圓柱加頂上一顆球 */
function postGeometry(THREE) {
  return mergeParts(THREE, [
    { geo: new THREE.CylinderGeometry(4.2, 5, 24, 10), at: [0, 6, 0], color: white },
    { geo: new THREE.SphereGeometry(5.6, 10, 8), at: [0, 18.5, 0], color: white },
  ]);
}

/** 吊橋與兩側護欄之外的橋身：圓胖的紅梁、深色橋底、兩座紅塔、粗纜與吊索；回傳要併進主網格的零件 */
function bridge(ctx, acc, range) {
  const { THREE, track } = ctx;
  const { half } = trackInfo(track);
  const zone = pirateZoneOf(track, range.from + 4);
  const e = half + 9;
  const { body } = acc;
  // 橋面兩側邊緣與橋底（頂面由路面畫）
  body.strip(range.from, range.to, () => [[-half, 0.1, zone.deep], [-e, 0.1, zone.deep], [-e, -9, zone.deep], [-e * 0.6, -15, zone.deep], [e * 0.6, -15, zone.deep], [e, -9, zone.deep], [e, 0.1, zone.deep], [half, 0.1, zone.deep]]);
  // 圓胖的紅色邊梁
  for (const side of [-1, 1]) body.strip(range.from, range.to, () => ring(side * (half + 7), -3, 9, coral, 8));

  const parts = [];
  const high = 118;
  const reach = half + 16;
  for (const i of PB.towers) {
    const p = track.pts[i];
    const base = Math.min(...[-1, 1].map((s) => groundHeight(track, p.x + p.nx * s * reach, p.y + p.ny * s * reach))) - 6;
    const rot = [0, -p.angle, 0];
    for (const s of [-1, 1]) {
      const h = p.z + high - base;
      parts.push({ geo: new THREE.CylinderGeometry(15, 20, h, 14), at: [0, 0, 0], rot, color: coral, place: [p.x + p.nx * s * reach, base + h / 2, p.y + p.ny * s * reach] });
      parts.push({ geo: new THREE.SphereGeometry(19, 14, 10), color: coral, place: [p.x + p.nx * s * reach, p.z + high, p.y + p.ny * s * reach] });
    }
    // 兩根橫梁：上面一根，下面一根（車子從下面穿過去，離路面至少 80）
    for (const y of [high - 16, high * 0.58]) parts.push({ geo: new THREE.CylinderGeometry(9, 9, reach * 2, 12).rotateX(Math.PI / 2), color: coral, place: [p.x, p.z + y, p.y], rot });
  }
  // 主纜：兩塔之間垂下一道弧，塔外往橋頭收；每個取樣點一小段
  const [t0, t1] = PB.towers;
  const sag = (i) => {
    const k = (i - t0) / (t1 - t0);
    if (k >= 0 && k <= 1) return 24 + (high - 20 - 24) * (2 * k - 1) ** 2;
    const out = k < 0 ? (i - range.from) / Math.max(1, t0 - range.from) : (range.to - i) / Math.max(1, range.to - t1);
    return lerp(8, high - 10, Math.max(0, out));
  };
  for (const side of [-1, 1]) {
    const pt = (i) => {
      const p = track.pts[i % track.n];
      return new THREE.Vector3(p.x + p.nx * side * reach, p.z + sag(i), p.y + p.ny * side * reach);
    };
    for (let i = range.from; i < range.to; i++) {
      const [a, b] = [pt(i), pt(i + 1)];
      const dir = b.clone().sub(a);
      const turn = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()));
      parts.push({ geo: new THREE.CylinderGeometry(3.4, 3.4, dir.length() + 0.8, 8), color: coral, place: a.clone().add(b).multiplyScalar(0.5).toArray(), rot: [turn.x, turn.y, turn.z] });
      const p = track.pts[i % track.n];
      const h = a.y - p.z - 6;
      if (i % 3 === 0 && h > 6) parts.push({ geo: new THREE.CylinderGeometry(1.6, 1.6, h, 6), color: white, place: [a.x, p.z + 6 + h / 2, a.z] });
    }
  }
  for (const part of parts) {
    const { place, ...rest } = part;
    acc.parts.push({ ...rest, at: place ?? rest.at });
  }
}

/** 招牌的柱腳：模型的柱子只做到路面下 40，吊橋在空中，柱腳往下接粗木柱到地面（柱腳位置與粗細取自模型本身） */
export function signFeet(ctx, acc, kit, k, color = darkWood) {
  const { THREE, track } = ctx;
  const geo = kit.geometries().paint ?? Object.values(kit.geometries())[0];
  const p = geo.attributes.position;
  const feet = [-1, 1].map(() => ({ x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity }));
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > -30) continue;
    const f = feet[p.getX(i) < 0 ? 0 : 1];
    f.x0 = Math.min(f.x0, p.getX(i));
    f.x1 = Math.max(f.x1, p.getX(i));
    f.z0 = Math.min(f.z0, p.getZ(i));
    f.z1 = Math.max(f.z1, p.getZ(i));
  }
  const pt = track.pts[k];
  const rot = Math.atan2(-Math.cos(pt.angle), -Math.sin(pt.angle));
  for (const f of feet) {
    if (!Number.isFinite(f.x0)) continue;
    const lat = (f.x0 + f.x1) / 2;
    const dz = (f.z0 + f.z1) / 2;
    const r = Math.max(f.x1 - f.x0, f.z1 - f.z0) / 2;
    const x = pt.x + Math.sin(rot) * dz + Math.cos(rot) * lat;
    const y = pt.y + Math.cos(rot) * dz - Math.sin(rot) * lat;
    const ground = groundHeight(track, x, y) - 4;
    const h = pt.z - 38 - ground;
    if (h > 4) acc.parts.push({ geo: new THREE.CylinderGeometry(r * 1.1, r * 1.5, h, 14), at: [x, ground + h / 2, y], color });
  }
}

/** 海底隧道：入口引道的擋水牆、半透明的深藍殼、深色的遠景穹頂（只在最深那段） */
function tunnel(ctx, acc, mats) {
  const { THREE, track } = ctx;
  const { half } = trackInfo(track);
  const { pts } = track;
  const wet = pts.map((p) => !p.bridge && p.z < -1.5);
  const deep = (i) => pts[i].z < -98;
  // 引道的擋水牆：白牆深藍頂
  for (const side of [-1, 1]) {
    acc.body.strip(0, track.n, (i) => {
      const k = i % track.n;
      if (!wet[k] || deep(k)) return [[side * (half + 9), -3, sand], [side * (half + 9), -3, sand], [side * (half + 9), -3, sand], [side * (half + 9), -3, sand]];
      const top = 6 - pts[k].z;
      return [[side * (half + 9), -3, white], [side * (half + 9), top, white], [side * (half + 18), top, navy], [side * (half + 18), -10, navy]];
    });
  }
  const range = track.tunnels.find((t) => t.kind === 'glass');
  if (!range) return;
  const w = half + 7;
  const arch = (width, wall, top, segs) => {
    const out = [[-width, -1]];
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI;
      out.push([-Math.cos(a) * width, wall + Math.sin(a) * (top - wall)]);
    }
    out.push([width, -1]);
    return out;
  };
  // 半透明的殼
  const shell = arch(w, 28, 84, 14);
  acc.shell.strip(range.from, range.to, () => shell.map(([x, y], k) => [x, y, k % 2 ? 0x2a74d8 : 0x1a4a9a]));
  // 遠景穹頂：從深藍到海藍的漸層，在最深那段包住隧道
  const first = pts.findIndex((_, i) => deep(i));
  let last = first;
  while (first >= 0 && deep(last + 1)) last++;
  if (first >= 0) {
    const dome = arch(half + 190, 6, 100, 14).map(([x, y]) => [x, Math.min(y, 100)]);
    const [low, high] = [new THREE.Color(navy), new THREE.Color(sea)];
    acc.dome.strip(first, last, () => dome.map(([x, y]) => [x, y, new THREE.Color().copy(low).lerp(high, smooth(0, 100, y)).getHex()]));
  }
}

/** 隧道的圓環肋條：發亮的粗圓環，每 12 個取樣點一圈，用 instanceColor 輪流染成白、青綠、黃 */
function tunnelRibs(ctx, mats) {
  const { THREE, track, group } = ctx;
  const range = track.tunnels.find((t) => t.kind === 'glass');
  if (!range) return;
  const { half } = trackInfo(track);
  const w = half + 7;
  const points = [];
  for (let i = 0; i <= 18; i++) {
    const a = (i / 18) * Math.PI;
    points.push(new THREE.Vector3(0, 28 + Math.sin(a) * 54, -Math.cos(a) * w));
  }
  const geo = mergeParts(THREE, [{ geo: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 36, 6, 8), color: white }]);
  const list = [];
  for (let i = range.from; i <= range.to; i += 12) list.push(i);
  const mesh = new THREE.InstancedMesh(geo, mats.glow, list.length);
  mesh.name = 'pr-ribs';
  mesh.frustumCulled = false;
  const dummy = new THREE.Object3D();
  const tints = [white, teal, yellow];
  list.forEach((i, k) => {
    const p = track.pts[i];
    dummy.position.set(p.x, p.z, p.y);
    dummy.rotation.set(0, -p.angle, 0);
    dummy.updateMatrix();
    mesh.setMatrixAt(k, dummy.matrix);
    mesh.setColorAt(k, new THREE.Color(tints[k % 3]));
  });
  group.add(mesh);
}

// ---- 路旁的物件 ----

/** 各零件擺放用的半徑（世界單位），用來找不擋路、不重疊的位置 */
export const RADIUS = Object.freeze({
  'pr-house-a': 95, 'pr-house-b': 95, 'pr-house-c': 100, 'pr-tower': 90, 'pr-crane': 105, 'pr-barrels': 70, 'pr-chest': 75,
  'pr-palm': 55, 'pr-bush': 34, 'pr-lamp': 20, 'pr-dock': 70, 'pr-ship': 270, 'pr-boat': 60, 'pr-buoy': 30, 'pr-isle': 280,
});

/**
 * 路旁成組的規劃：[起點取樣點, 側邊（1 或 -1，沒有水的那側自動找）, [[零件, 順路偏移（取樣點）, 往外多留（世界單位）]...]]。
 * 海盜鎮（480～880）最密，其他區稀疏；少而大，組與組之間留白。
 */
export const GROUPS = Object.freeze([
  // 海灘大道：稀疏
  [70, -1, [['pr-palm', 0, 20], ['pr-palm', 5, 70], ['pr-bush', 2, 0]]],
  [170, -1, [['pr-house-a', 0, 20], ['pr-palm', 7, 0], ['pr-bush', -4, 10]]],
  [262, -1, [['pr-tower', 0, 60], ['pr-bush', 6, 0], ['pr-palm', -6, 30]]],
  [350, -1, [['pr-barrels', 0, 0], ['pr-chest', 5, 0], ['pr-palm', 10, 50]]],
  [430, -1, [['pr-house-b', 0, 30], ['pr-bush', 6, 0], ['pr-palm', -6, 10]]],
  // 海盜鎮：最密
  [500, 0, [['pr-house-a', 0, 10], ['pr-house-c', 9, 20], ['pr-bush', 4, 0]]],
  [540, 0, [['pr-house-b', 0, 10], ['pr-house-a', 9, 40], ['pr-palm', 4, 30]]],
  [580, 0, [['pr-house-c', 0, 10], ['pr-barrels', 8, 0], ['pr-house-b', 14, 30]]],
  [625, 0, [['pr-crane', 0, 30], ['pr-barrels', 8, 0], ['pr-chest', 12, 10]]],
  [670, 0, [['pr-house-a', 0, 10], ['pr-house-b', 9, 10], ['pr-house-c', 18, 50], ['pr-bush', 4, 0]]],
  [720, 0, [['pr-tower', 0, 40], ['pr-house-c', 10, 20], ['pr-palm', 5, 0]]],
  [770, 0, [['pr-house-b', 0, 10], ['pr-house-a', 9, 10], ['pr-bush', 5, 0]]],
  [825, 0, [['pr-house-c', 0, 20], ['pr-barrels', 9, 0], ['pr-palm', 5, 40]]],
  // 大吊橋與下坡（海面為主，岸邊的小屋與碼頭）
  [1050, 0, [['pr-house-a', 0, 30], ['pr-house-c', 9, 30], ['pr-palm', 4, 0]]],
  [1110, 0, [['pr-house-b', 0, 20], ['pr-barrels', 8, 0], ['pr-bush', 4, 0]]],
  [1170, 0, [['pr-crane', 0, 40], ['pr-chest', 8, 0], ['pr-house-a', 15, 50]]],
  [1225, 0, [['pr-house-c', 0, 40], ['pr-palm', 6, 10], ['pr-bush', 3, 0]]],
  // 碼頭與海底隧道
  [1280, 0, [['pr-house-b', 0, 30], ['pr-crane', 10, 30], ['pr-barrels', 5, 0]]],
  [1350, 0, [['pr-house-a', 0, 20], ['pr-house-c', 9, 30], ['pr-bush', 5, 0]]],
  [1400, 0, [['pr-tower', 0, 60], ['pr-barrels', 8, 0]]],
  [1760, 0, [['pr-house-b', 0, 30], ['pr-palm', 8, 20], ['pr-bush', 4, 0]]],
  // 寶藏灣
  [1800, 0, [['pr-chest', 0, 20], ['pr-palm', 6, 40], ['pr-bush', 3, 0]]],
  [1890, 0, [['pr-house-a', 0, 30], ['pr-barrels', 8, 0], ['pr-palm', 4, 30]]],
  [1990, 0, [['pr-tower', 0, 60], ['pr-bush', 7, 0], ['pr-palm', -5, 30]]],
  [2090, 0, [['pr-house-c', 0, 40], ['pr-chest', 9, 0], ['pr-bush', 5, 0]]],
  [2190, 0, [['pr-crane', 0, 40], ['pr-barrels', 9, 0], ['pr-palm', 15, 30]]],
  [2290, 0, [['pr-house-b', 0, 40], ['pr-palm', 7, 20], ['pr-bush', 4, 0]]],
  [2350, 0, [['pr-chest', 0, 30], ['pr-palm', 6, 50], ['pr-bush', 3, 0]]],
]);

/** 路燈：每隔幾個取樣點一盞，左右交錯，立在護欄外面 */
export const LAMP_EVERY = 28;

/** 坡頂後面近處的兩艘船的取樣點 */
const NEAR_SHIPS = Object.freeze([1010, 1066]);
const wrapDist = (a, b, n = 2398) => Math.min(Math.abs(a - b), n - Math.abs(a - b));

/** 海上：[零件, x, y, 轉向, 大小]，位置照取樣點與側邊算（見 seaSites），這裡是規劃 [取樣點, 側, 往外多留, 零件, 轉向偏移] */
export const SEA_PLAN = Object.freeze([
  [930, 1, 100, 'pr-ship', 0.2],
  [150, 1, 480, 'pr-ship', 1.7], [2000, 1, 120, 'pr-ship', 1.2], [330, 1, 160, 'pr-ship', 1.9], [2200, 1, 100, 'pr-ship', 0.9],
  [100, 1, 140, 'pr-boat', 0.5], [230, 1, 190, 'pr-boat', 2.0], [330, 1, 120, 'pr-boat', 1.0], [1000, 1, 140, 'pr-boat', 0.3],
  [1040, 1, 120, 'pr-boat', 2.4], [1520, 1, 130, 'pr-boat', 1.5], [2000, 1, 130, 'pr-boat', 0.6],
]);

/** 找不到位置時回傳 null。用 landOk / seaOk 判斷腳下是陸地還是夠深的海 */
function landOk(track, x, y, r) {
  const h = groundHeight(track, x, y);
  if (h < 1 || waterLine(track, x, y) > -14) return false;
  for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r]]) {
    const [qx, qy] = [x + dx * 0.7, y + dy * 0.7];
    if (Math.abs(groundHeight(track, qx, qy) - h) > 16 || waterLine(track, qx, qy) > -6) return false;
  }
  return true;
}
function seaOk(track, x, y, r, depth = 30) {
  if (waterDepth(track, x, y) < depth) return false;
  return [[r, 0], [-r, 0], [0, r], [0, -r]].every(([dx, dy]) => waterDepth(track, x + dx * 0.7, y + dy * 0.7) > depth * 0.6);
}

/** 招牌前面這一段不放東西（取樣點，往來車方向 80 點以內），也不放在橋上方 */
const SIGN_CLEAR = 90;

/**
 * 一個物件的落腳點：在取樣點 i 附近、路的 side 側，離路緣往外找一塊放得下半徑 r 的空地；
 * 離所有路段（不分高低）至少 half + r + 40，不出邊界，也不壓到已經放好的東西。
 * @returns {{x:number,y:number,i:number,r:number}|null}
 */
export function findSpot(track, i, side, r, taken, { sea = false, extra = 0, offsets = [0, 4, -4, 8, -8, 14, -14, 22, -22, 34, -34], pads = [20, 70, 140, 240] } = {}) {
  const { half } = trackInfo(track);
  const { pts, n } = track;
  for (const di of offsets) {
    const k = (((i + di) % n) + n) % n;
    const p = pts[k];
    for (const pad of pads) {
      const lat = half + r + extra + pad;
      const x = p.x + p.nx * side * lat;
      const y = p.y + p.ny * side * lat;
      const box = sea ? BOUNDS : { x0: 0, y0: 0, x1: WORLD.w, y1: WORLD.h };
      if (x < box.x0 + r + 20 || y < box.y0 + r + 20 || x > box.x1 - r - 20 || y > box.y1 - r - 20) continue;
      if (sea ? !seaOk(track, x, y, r) : !landOk(track, x, y, r)) continue;
      if (nearestTrackDistance(track, x, y) < half + r + 40) continue;
      if (taken.some((t) => Math.hypot(t.x - x, t.y - y) < t.r + r + 24)) continue;
      return { x, y, i: k, r };
    }
  }
  return null;
}

const cache = new WeakMap();

/** 所有要擺的東西（同一份規劃給繪製與測試用）：{ name, x, y, h, rot, r, kind: 'land' | 'sea' } */
export function pirateSites(track) {
  if (cache.has(track)) return cache.get(track);
  const { half } = trackInfo(track);
  // 頒獎台那塊地要留空，比完賽才不會有東西長在台上
  const podium = PODIUM_SITES[track.id];
  const taken = podium ? [{ x: podium.x, y: podium.z, r: PODIUM_CLEAR * 2.2 }] : [];
  const out = [];
  const faceRoad = (p, side, jitter) => Math.atan2(-p.nx * side * 0.8 - Math.cos(p.angle) * 0.55, -p.ny * side * 0.8 - Math.sin(p.angle) * 0.55) + jitter;
  const add = (name, spot, side, o = {}) => {
    const p = track.pts[spot.i];
    taken.push(spot);
    out.push({ name, x: spot.x, y: spot.y, h: o.h ?? groundHeight(track, spot.x, spot.y) - 2, rot: o.rot ?? faceRoad(p, side, 0), r: spot.r, kind: o.kind ?? 'land', zone: pirateZoneOf(track, spot.i).id, i: spot.i, side });
  };
  // 招牌前後各 90 個取樣點不放東西（以免擋住視線）
  const clearNearSign = (spot) => Math.min(Math.abs(spot.i - PB.crest), track.n - Math.abs(spot.i - PB.crest)) < SIGN_CLEAR;
  GROUPS.forEach(([i0, wantSide, members]) => {
    const order = wantSide ? [wantSide] : [1, -1];
    // 整組放在同一側：先試第一個成員在哪一側找得到
    for (const side of order) {
      const placed = [];
      for (const [name, di, extra] of members) {
        const r = RADIUS[name];
        const spot = findSpot(track, i0 + di, side, r, [...taken, ...placed], { extra });
        if (spot && !clearNearSign(spot)) placed.push({ ...spot, name });
      }
      if (placed.length >= Math.ceil(members.length / 2)) {
        for (const s of placed) add(s.name, s, side);
        break;
      }
    }
  });
  // 路燈
  const wall = barriers(track);
  const { pts, n } = track;
  for (let i = 10, k = 0; i < n; i += LAMP_EVERY, k++) {
    const p = pts[i];
    if (p.wall || Math.min(Math.abs(i - PB.crest), n - Math.abs(i - PB.crest)) < SIGN_CLEAR) continue;
    const side = k % 2 ? 1 : -1;
    const lat = (wall[side > 0 ? 1 : 0][i] + 26) * side;
    const x = p.x + p.nx * lat;
    const y = p.y + p.ny * lat;
    if (!landOk(track, x, y, 16) || nearestTrackDistance(track, x, y) < half + 16) continue;
    if (taken.some((t) => Math.hypot(t.x - x, t.y - y) < t.r + 22)) continue;
    taken.push({ x, y, r: 12 });
    out.push({ name: 'pr-lamp', x, y, h: groundHeight(track, x, y) - 1, rot: 0, r: 12, kind: 'land', zone: pirateZoneOf(track, i).id, i, side });
    // 兩盞路燈中間（對面）種一棵椰子樹，和路燈交錯
    const j = i + LAMP_EVERY / 2;
    const q = pts[j % n];
    if (q.wall || wrapDist(j, PB.crest) < SIGN_CLEAR) continue;
    const lat2 = -side * (wall[side > 0 ? 0 : 1][j % n] + 62);
    const [px, py] = [q.x + q.nx * lat2, q.y + q.ny * lat2];
    if (!landOk(track, px, py, 30) || nearestTrackDistance(track, px, py) < half + 75) continue;
    if (taken.some((t) => Math.hypot(t.x - px, t.y - py) < t.r + 36)) continue;
    taken.push({ x: px, y: py, r: 30 });
    out.push({ name: 'pr-palm', x: px, y: py, h: groundHeight(track, px, py) - 2, rot: rand(j, 31) * 6, r: 30, kind: 'land', zone: pirateZoneOf(track, j).id, i: j % n, side: -side });
  }
  // 坡頂後面右手邊的海面：兩艘大船平行停在離護欄 120 左右的地方，衝過招牌就看得到
  for (const i0 of NEAR_SHIPS) {
    for (const di of [0, 6, -6, 12, -12, 20, -20]) {
      const k = i0 + di;
      const p = pts[k];
      const lat = wall[1][k] + 205;
      const [x, y] = [p.x + p.nx * lat, p.y + p.ny * lat];
      if (!seaOk(track, x, y, 60, 12) || nearestTrackDistance(track, x, y) < half + 195 || taken.some((t) => Math.hypot(t.x - x, t.y - y) < t.r + 150)) continue;
      add('pr-ship', { x, y, i: k, r: 150 }, 1, { h: WATER_LEVEL, rot: -p.angle, kind: 'sea' });
      break;
    }
  }
  // 海上
  for (const [i, side, extra, name, turn] of SEA_PLAN) {
    const r = RADIUS[name];
    const spot = findSpot(track, i, side, r, taken, { sea: true, extra, pads: [0, 60, 140, 260, 420], offsets: [0, 10, -10, 22, -22, 40, -40, 70, -70] });
    if (spot) add(name, spot, side, { h: WATER_LEVEL, rot: faceRoad(track.pts[spot.i], side, turn) + turn, kind: 'sea' });
  }
  // 吊橋左邊的海灣小水道（窄窄的一條，南北向）：放一艘順著水道停的船，讓坡頂往下衝時左右兩側的海面都有船
  const inlet = { x: 3330, y: 960, r: 150 };
  const ii = track.pts.reduce((best, p, k) => (Math.hypot(p.x - inlet.x, p.y - inlet.y) < Math.hypot(track.pts[best].x - inlet.x, track.pts[best].y - inlet.y) ? k : best), 0);
  if (seaOk(track, inlet.x, inlet.y, 60, 26) && nearestTrackDistance(track, inlet.x, inlet.y) > half + inlet.r + 40 && !taken.some((t) => Math.hypot(t.x - inlet.x, t.y - inlet.y) < t.r + inlet.r)) {
    add('pr-ship', { x: inlet.x, y: inlet.y, i: ii, r: inlet.r }, -1, { h: WATER_LEVEL, rot: Math.PI / 2, kind: 'sea' });
  }
  cache.set(track, out);
  return out;
}

/** 浮標：沿著靠海的路邊排成一條線（取樣點、側邊），在水裡、離護欄外面一點 */
export function buoySites(track) {
  const { half } = trackInfo(track);
  const out = [];
  const wall = barriers(track);
  for (let i = 20; i < track.n; i += 38) {
    const p = track.pts[i];
    for (const side of [-1, 1]) {
      if (p.wall) continue;
      const lat = side * (wall[side > 0 ? 1 : 0][i] + 70);
      const x = p.x + p.nx * lat;
      const y = p.y + p.ny * lat;
      if (waterDepth(track, x, y) < 12 || waterDepth(track, x + 14, y) < 8 || nearestTrackDistance(track, x, y) < half + 40) continue;
      out.push({ x, y, h: WATER_LEVEL, i, side });
    }
  }
  return out;
}

/** 遠景小島：放在地形的海岬位置（terrain.js 的 bayIsles，島腳下已經有淺灘），整座縮放成海岬的大小 */
export function isleSites(isles) {
  return isles.map((m, k) => ({ x: m.x, y: m.y, h: WATER_LEVEL - 8, rot: m.rot, scale: (m.r * 2.4) / 500, r: m.r, k }));
}

/** 碼頭：從岸邊往水裡延伸的一排 pr-dock（每段 120 長），回傳每段的位置與轉向 */
export function dockSites(track) {
  const { half } = trackInfo(track);
  const out = [];
  const taken = pirateSites(track);
  for (const [i, side, count] of [[1450, 1, 4], [1530, -1, 3], [330, 1, 4], [60, 1, 3], [2200, 1, 3], [1985, 1, 3]]) {
    const p = track.pts[i];
    const wallPos = barriers(track)[side > 0 ? 1 : 0][i];
    for (const start of [wallPos + 40, wallPos + 90]) {
      const x0 = p.x + p.nx * side * start;
      const y0 = p.y + p.ny * side * start;
      if (nearestTrackDistance(track, x0, y0) < half + 14) continue;
      const rot = Math.atan2(p.nx * side, p.ny * side);
      const segs = [];
      for (let s = 0; s < count; s++) {
        const x = x0 + p.nx * side * (60 + s * 120);
        const y = y0 + p.ny * side * (60 + s * 120);
        if (taken.some((t) => Math.hypot(t.x - x, t.y - y) < t.r + 50) || waterDepth(track, x, y) > 70 || nearestTrackDistance(track, x, y) < half + 60) break;
        segs.push({ x, y, h: p.z > 20 ? 4 : WATER_LEVEL + 5, rot, r: 60 });
      }
      if (segs.length >= 2) {
        out.push(...segs);
        break;
      }
    }
  }
  return out;
}

/** 大門換成船舵拱門：取樣點（全圖 3～4 座，和原本大門的取樣點錯開，不在橋上、隧道裡） */
export const ARCH_SAMPLES = Object.freeze([190, 600, 1300, 1950]);

// ---- 組裝 ----

/**
 * 蓋整圈海盜港（road.js 的 buildRoad 呼叫）。模型沒齊就什麼都不做並回傳 null，整張地圖維持原本的海灣。
 * 路面、護欄、橋身、隧道殼併成兩三個網格，同種模型一個 InstancedMesh，繪圖呼叫才少。
 */
export function buildPirateBay(ctx) {
  const { THREE, track, group, tick, q } = ctx;
  const fine = q.crowd === 1;
  if (!pirateReady(THREE, track, fine)) return null;
  const kit = (name) => pirateKit(THREE, fine, name);
  const mats = pirateMaterials(ctx);
  const acc = { body: new Mesh(THREE, track), glow: new Mesh(THREE, track), shell: new Mesh(THREE, track), dome: new Mesh(THREE, track), parts: [], paintGeos: [], glowGeos: [] };

  for (const zone of PIRATE_ZONES) zoneRoad(ctx, acc, zone);
  const posts = ropes(ctx, acc);
  for (const range of track.bridges) bridge(ctx, acc, range);
  tunnel(ctx, acc, mats);

  const dummy = new THREE.Object3D();
  const matrix = (x, h, y, rot, scale = 1) => {
    dummy.position.set(x, h, y);
    dummy.rotation.set(0, rot, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    return dummy.matrix.clone();
  };

  // 白木樁
  const postMesh = new THREE.InstancedMesh(postGeometry(THREE), mats.body, posts.length);
  postMesh.name = 'pr-posts';
  postMesh.receiveShadow = true;
  posts.forEach((s, i) => postMesh.setMatrixAt(i, matrix(s.x, s.h, s.y, 0)));
  group.add(postMesh);

  // 路旁物件、碼頭與海上：同一種模型一個 InstancedMesh
  const byName = new Map();
  const push = (name, m) => {
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(m);
  };
  for (const s of pirateSites(track)) push(s.name, matrix(s.x, s.h, s.y, s.rot));
  for (const d of dockSites(track)) push('pr-dock', matrix(d.x, d.h, d.y, d.rot));
  for (const b of buoySites(track)) push('pr-buoy', matrix(b.x, b.h, b.y, rand(b.i, 5) * 6));
  const isles = isleSites(bayIsles(track));
  for (const s of isles) push('pr-isle', matrix(s.x, s.h, s.y, s.rot, s.scale));
  // 燈塔小島：地標的燈塔位置換成 pr-tower
  const lighthouse = trackInfo(track).landmarks.find((m) => m.type === 'lighthouse');
  if (lighthouse) push('pr-tower', matrix(lighthouse.x, lighthouse.z - 1, lighthouse.y, 0.4, 1.1));
  const bobbing = [];
  for (const [name, list] of byName) {
    const mesh = spawn(ctx, mats, kit(name), list, name, { frustum: name === 'pr-isle' ? false : true });
    if (name === 'pr-ship' || name === 'pr-boat' || name === 'pr-buoy') bobbing.push({ mesh, base: list.map((m) => new THREE.Matrix4().copy(m)) });
  }
  // 海上的船與浮標慢慢上下搖
  if (q.pbr && bobbing.length) {
    const lift = new THREE.Matrix4();
    tick.push((t) => {
      for (const { mesh, base } of bobbing) {
        base.forEach((m, i) => {
          lift.makeTranslation(0, Math.sin(t * 1.1 + i * 2.3) * 1.6, 0);
          mesh.setMatrixAt(i, lift.clone().multiply(m));
        });
        mesh.instanceMatrix.needsUpdate = true;
      }
    });
  }

  // 坡頂的大招牌：原點在路面中央，來車看到的是 +z 面
  const crest = track.pts[PB.crest];
  const signRot = Math.atan2(-Math.cos(crest.angle), -Math.sin(crest.angle));
  spawn(ctx, mats, kit('pr-sign'), [matrix(crest.x, crest.z, crest.y, signRot)], 'pr-sign', { frustum: false });
  signFeet(ctx, acc, kit('pr-sign'), PB.crest);

  // 船舵拱門：跨在路上，取代原本的大門
  const arches = ARCH_SAMPLES.map((i) => {
    const p = track.pts[i];
    return matrix(p.x, p.z, p.y, Math.atan2(-Math.cos(p.angle), -Math.sin(p.angle)));
  });
  spawn(ctx, mats, kit('pr-wheel-arch'), arches, 'pr-wheel-arch', { frustum: false });

  tunnelRibs(ctx, mats);
  underwater(ctx, mats, kit, acc);

  const bodyGeo = joined(THREE, [acc.body.geometry(), acc.parts.length ? mergeParts(THREE, acc.parts) : null, ...acc.paintGeos]);
  const body = new THREE.Mesh(bodyGeo, mats.body);
  body.name = 'pr-body';
  body.receiveShadow = true;
  body.castShadow = false;
  const glow = new THREE.Mesh(joined(THREE, [acc.glow.geometry(), ...acc.glowGeos]), mats.glow);
  glow.name = 'pr-glow';
  group.add(body, glow);
  const rangeGlass = track.tunnels.find((t) => t.kind === 'glass');
  if (rangeGlass) {
    const shell = new THREE.Mesh(acc.shell.geometry(), mats.shell);
    shell.name = 'pr-tunnel';
    shell.renderOrder = 4;
    const dome = new THREE.Mesh(acc.dome.geometry(), mats.dome);
    dome.name = 'pr-undersea';
    group.add(shell, dome);
  }
  return { body, glow };
}

/** 海底：外面游來游去的魚（pr-fish，instanceColor 染兩種顏色）與海底的藏寶箱 */
function underwater(ctx, mats, kit, acc) {
  const { THREE, track, group, tick, q } = ctx;
  const { half } = trackInfo(track);
  const range = track.tunnels.find((t) => t.kind === 'glass');
  if (!range) return;
  const { pts, n } = track;
  const first = pts.findIndex((p) => p.z < -98);
  let last = first;
  while (first >= 0 && pts[last + 1].z < -98) last++;
  if (first < 0) return;
  const dummy = new THREE.Object3D();
  const matrix = (x, h, y, rot, scale = 1) => {
    dummy.position.set(x, h, y);
    dummy.rotation.set(0, rot, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    return dummy.matrix.clone();
  };
  // 藏寶箱與海草：放在隧道兩側的沙丘上（沙丘從海底堆到路面高度，從隧道裡隔著玻璃才看得到），箱子旁邊各一叢海草（綠色灌木模型）
  const chests = [];
  const weeds = [];
  const want = q.crowd < 1 ? 5 : 9;
  for (let k = 0; chests.length < want && k < 160; k++) {
    const i = first + 6 + Math.floor(rand(k, 201) * (last - first - 12));
    const side = k % 2 ? 1 : -1;
    const lat = side * (half + 30 + rand(k, 202) * 12);
    const p = pts[i % n];
    const x = p.x + p.nx * lat;
    const y = p.y + p.ny * lat;
    const bottom = groundHeight(track, x, y);
    if (bottom > p.z + 14 || chests.some((c) => Math.hypot(c.x - x, c.y - y) < 120)) continue;
    chests.push({ x, y, h: bottom - 2, rot: -p.angle + (side > 0 ? Math.PI : 0) + (rand(k, 203) - 0.5) * 0.6 });
    for (const along of [-1, 1]) {
      const wx = x + Math.cos(p.angle) * along * 46;
      const wy = y + Math.sin(p.angle) * along * 46;
      weeds.push({ x: wx, y: wy, h: groundHeight(track, wx, wy) - 2, rot: rand(k * 2 + along, 204) * 6 });
    }
  }
  if (chests.length) spawn(ctx, mats, kit('pr-chest'), chests.map((c) => matrix(c.x, c.h, c.y, c.rot, 0.8)), 'pr-chest-sea');
  if (weeds.length) spawn(ctx, mats, kit('pr-bush'), weeds.map((c) => matrix(c.x, c.h, c.y, c.rot, 1.1)), 'pr-weed');
  // 魚：成群沿著隧道游，兩種顏色
  const total = q.crowd < 1 ? 15 : 30;
  const fish = spawn(ctx, mats, kit('pr-fish'), Array.from({ length: total }, () => new THREE.Matrix4()), 'pr-fish', { frustum: false });
  const dyes = [coral, yellow, teal];
  for (let i = 0; i < total; i++) fish.setColorAt(i, new THREE.Color(dyes[Math.floor(i / 3) % 3]));
  fish.instanceColor.needsUpdate = true;
  const place = (t) => {
    for (let i = 0; i < total; i++) {
      const school = Math.floor(i / 5);
      const dir = school % 2 ? 1 : -1;
      const pos = (((rand(school, 101) + dir * t * (0.014 + rand(school, 102) * 0.012)) % 1) + 1) % 1;
      const p = pts[(first + Math.floor(pos * (last - first))) % n];
      const side = school % 3 === 0 ? -1 : 1;
      const lat = side * (half + 12 + rand(school, 103) * 14 + (i % 3) * 4);
      const back = ((i % 5) - 2) * 26;
      const x = p.x + p.nx * lat + Math.cos(p.angle) * back;
      const y = p.y + p.ny * lat + Math.sin(p.angle) * back;
      fish.setMatrixAt(i, matrix(x, p.z + 28 + rand(school, 104) * 34 + Math.sin(t * 1.3 + i) * 4, y, -p.angle + (dir > 0 ? 0 : Math.PI) + Math.sin(t * 4 + i) * 0.1, 1.6));
    }
    fish.instanceMatrix.needsUpdate = true;
  };
  place(0);
  if (q.pbr) tick.push(place);
}

/**
 * 地面：頂點色的大片柔和綠、乾淨的沙灘、淺海底；只有海灣用。
 * depth 是每個頂點的水深（陸地為負），terrain 是 buildTerrain 做好的網格，換掉它的材質與顏色
 */
export function pirateGround(THREE, terrain, depth, q) {
  const base = { vertexColors: true, color: 0xffffff };
  terrain.material = q.pbr
    ? new THREE.MeshStandardMaterial({ ...base, roughness: 0.95, metalness: 0, envMapIntensity: 0.15 })
    : new THREE.MeshLambertMaterial(base);
  const pos = terrain.geometry.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const grassA = new THREE.Color(0x58cf62);
  const grassB = new THREE.Color(leaf);
  const sandC = new THREE.Color(sand);
  const floor = new THREE.Color(0xa6e3c8);
  const deepC = new THREE.Color(teal);
  for (let v = 0; v < pos.count; v++) {
    const [x, h, z] = [pos.getX(v), pos.getY(v), pos.getZ(v)];
    const d = depth[v];
    // 大片的柔和綠：兩種綠用很低頻的格子慢慢換
    const patch = smooth(0.35, 0.65, 0.5 + 0.5 * Math.sin(x / 520 + Math.sin(z / 410) * 1.6));
    c.copy(grassA).lerp(grassB, patch);
    // 靠水的地方是沙灘（水位以上 18 以內、離水 60 以內）
    const beach = smooth(-70, -30, d) * smooth(36, 14, h);
    c.lerp(sandC, beach);
    // 水裡：淺處沙、慢慢轉青綠
    if (d > -30) c.lerp(sandC, smooth(-30, 0, d));
    if (d > 0) c.copy(sandC).lerp(floor, smooth(2, 18, d)).lerp(deepC, smooth(24, 80, d));
    col.set([c.r, c.g, c.b], v * 3);
  }
  terrain.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
  terrain.name = 'terrain';
  return terrain;
}
