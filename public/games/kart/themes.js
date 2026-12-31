// 各種主題的地標、建築群與會動的東西
import { WORLD } from './tracks.js';
import { WATER_LEVEL, groundHeight, lerp, outside, rand, scatter, smooth, trackDistance, trackInfo, waterLine } from './terrain.js';
import * as tex from './textures.js';
import * as model from './models.js';
import { Kit, object, place } from './kit.js';
import { MODEL_BUILT_WIDTH, sceneryKit } from './scenery-models.js';
import { buildForestScape } from './forest-scape.js';
import { CABIN_SCALE, facing, lodgeSites, millSites, nearestFew, oncoming, plots } from './sites.js';
import { GATE_TEXT } from './sign-text.js';
import { buildBayScape } from './bay-scape.js';
import { buildLanternScape, clothLantern, inOldStreet, installLanternWalls, roundLantern } from './lantern-scape.js';
import { buildOldStreet } from './lantern-street.js';
import { inNightMarket, nightMarketReady } from './night-market.js';
import { HOUSE_LOOKS, installHouseMaterials } from './house-materials.js';
import { beachShopKit, cabinKit, lanternPoleKit, lighthouseKit, lookoutKit, millKit, monasteryKit, oldHouseKit, pagodaKit, parasolKit, pavilionKit, pierKit, stoneLanternKit, templeKit, tentKit, villaKit, waterWheelKit } from './buildings.js';
import { festoonKits, gateKit } from './structures.js';
import { GATE_FAR, installGateLook, reliefMesh } from './gate-look.js';
import { SWAY, animate, fadeNear, glowing, instances, paint, pick, wordTexture } from './parts.js';

/** 跨在路上的大門，車子從底下穿過去 */
export function buildGates(ctx) {
  if (ctx.pirateOn || ctx.fairyOn || ctx.mineOn || ctx.lanternOn) return; // 海盜港、蘑菇精靈村、礦車遊樂園的大門換成船舵拱門、蘑菇拱門、礦坑拱門（pirate-bay.js、fairy-forest.js、mine-valley.js）
  const { THREE, track, q } = ctx;
  const { half } = trackInfo(track);
  const deco = track.theme.deco;
  const foot = half + 36;
  const oldFoot = (MODEL_BUILT_WIDTH[deco] ?? 240) / 2 + 36;
  const model = q.crowd === 1 && sceneryKit(THREE, `gate-${deco}`);
  // Blender 大門是照舊路寬做的：整座三軸等比放大 k 倍（程式貼上去的字、浮雕、燈籠都用舊的柱軸算，跟著一起放大）
  const k = model ? foot / oldFoot : 1;
  const fm = model ? oldFoot : foot;
  const kit = model || gateKit(THREE, deco, foot, q.crowd === 1);
  // 天燈牌樓：專用材質、金色浮雕貼片，遠處換省面版
  const far = model && deco === 'lantern' && sceneryKit(THREE, `gate-${deco}-far`);
  if (model && deco === 'lantern') installGateLook(ctx, fm);
  const lit = deco === 'neon' || deco === 'lantern';
  const text = GATE_TEXT[deco] ?? ['入口'];
  const style = {
    water: [{ back: '#0f6f9a', front: '#fff6d8' }, { back: '#0f6f9a', front: '#fff6d8' }],
    trees: [{ back: '#4a3220', front: '#ffe2a0' }],
    neon: [{ back: '#0b0626', front: '#4df4ff', glow: true }, { back: '#0b0626', front: '#ff6df8', glow: true }, { back: '#0b0626', front: '#ffc04d', glow: true }],
    lantern: [{ back: '#7a1d18', front: '#ffe2a0' }],
    valley: [{ back: '#6a2f1e', front: '#ffe2b0' }],
  }[deco] ?? [{ back: '#333333', front: '#ffffff' }];
  // 立體字模型：同一個名稱重複出現時共用同一組零件，材質才會重用
  const solidText = new Map();
  const textKit = (name) => {
    if (!solidText.has(name)) solidText.set(name, (q.crowd === 1 && sceneryKit(THREE, name)) || null);
    return solidText.get(name);
  };
  track.gates.forEach((seg, at) => {
    const p = track.pts[seg];
    const gate = object(ctx, kit, 'gate', { fade: true });
    if (far) {
      const near = new THREE.Group();
      near.add(...gate.children);
      const low = object(ctx, far, 'gate-far', { fade: true });
      ctx.group.remove(low);
      const lod = new THREE.LOD();
      lod.addLevel(near, 0);
      lod.addLevel(low, GATE_FAR);
      gate.add(lod);
    }
    const relief = model && deco === 'lantern' && reliefMesh(ctx, fm);
    if (relief) gate.add(relief);
    gate.position.set(p.x, p.z, p.y);
    gate.rotation.y = -p.angle;
    gate.scale.setScalar(k);
    const solid = textKit(`gatetext-${deco}-${at % text.length}`);
    if (solid) {
      // object() 會先加進場景群組，這裡改掛到大門底下，位置與大門同一個原點
      const letters = object(ctx, solid, 'gate-text', { fade: true });
      ctx.group.remove(letters);
      gate.add(letters);
    } else {
      const w = Math.min(fm * 2 - 16, 120);
      const h = 22;
      const map = wordTexture(THREE, 512, Math.round((512 * h) / w), text[at % text.length], style[at % style.length]);
      const mat = fadeNear(lit ? new THREE.MeshBasicMaterial({ map, toneMapped: false }) : new THREE.MeshLambertMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.3 }));
      for (const dir of [-1, 1]) {
        const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
        face.position.set(dir * 5.4, deco === 'lantern' ? 118 : 112, 0);
        face.rotation.y = (dir * Math.PI) / 2;
        gate.add(face);
      }
    }
    if (deco === 'lantern') {
      // 梁下掛的燈籠：Blender 牌樓的額枋底在 96，掛鉤頂到梁底、流蘇最低離路面約 80，
      // 兩端讓開柱邊的雀替（垂花柱在 ±74，剛好在兩顆燈籠中間）；程式版的梁比較高，維持原樣
      const end = model ? fm - 34 : fm - 14;
      const hang = Array.from({ length: 9 }, (_, i) => ({ x: 0, y: lerp(-end, end, i / 8), h: model ? 89.5 : 98, size: 0.8 }));
      gate.add(instances(THREE, clothLantern(THREE, q.crowd === 1), fadeNear(glowing(THREE)), hang, { shadow: false }));
    }
  });
}

/** 沿著地形往下流的瀑布 */
function waterfall({ THREE, track, clock, group, mood }, [x0, y0], [x1, y1], width) {
  const steps = 18;
  const pos = [];
  const uv = [];
  const idx = [];
  const len = Math.hypot(x1 - x0, y1 - y0);
  const nx = -(y1 - y0) / len;
  const ny = (x1 - x0) / len;
  let drop = 0;
  let prev = null;
  for (let i = 0; i <= steps; i++) {
    const k = i / steps;
    const x = lerp(x0, x1, k);
    const y = lerp(y0, y1, k);
    const h = Math.max(WATER_LEVEL + 0.4, groundHeight(track, x, y) + 3);
    if (prev != null) drop += Math.hypot(len / steps, h - prev);
    prev = h;
    for (const side of [-1, 1]) {
      pos.push(x + nx * side * width * (0.5 + k * 0.2), h, y + ny * side * width * (0.5 + k * 0.2));
      uv.push((side + 1) / 2, drop / 60);
    }
    if (i < steps) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const map = paint(THREE, 64, 64, (x, y) => {
    const v = 0.62 + rand(x, 811) * 0.3 + rand(x * 64 + Math.floor(y / 5), 812) * 0.16;
    return mood.night ? [150 * v, 180 * v, 230 * v] : [200 * v, 232 * v, 246 * v];
  });
  const mat = new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, transparent: true, opacity: 0.92 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = clock;
    shader.fragmentShader = `uniform float uTime;\n${shader.fragmentShader}`.replace('#include <map_fragment>', 'diffuseColor *= texture2D( map, vec2( vMapUv.x * 2.0, vMapUv.y - uTime * 0.9 ) );');
  };
  mat.customProgramCacheKey = () => 'falls';
  const m = new THREE.Mesh(geo, mat);
  m.name = 'waterfall';
  m.renderOrder = 2;
  group.add(m);
  const foam = Array.from({ length: 10 }, (_, i) => ({ x: x1 + (rand(i, 813) - 0.5) * width, y: y1 + (rand(i, 814) - 0.5) * width, h: Math.max(WATER_LEVEL, prev - 3), size: 5 + rand(i, 815) * 6, wide: 1.4 }));
  group.add(instances(THREE, new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.75 }), foam, { shadow: false }));
}

/**
 * 海灣離路最近、用 Blender 精緻版（每棟上限 24,000 面）的房子與小店棟數；其餘與手機用 Blender 的 -low 版（500～900 面）。
 * 「棟數 × 每棟面數」合計要在 200 萬面以內（目標電腦是 RTX 5070 筆電版），單元測試會拿模型檔的實際面數檢查。
 */
export const FINE_HOMES = Object.freeze({ high: 64, mid: 28 });
export const FINE_SHOPS = Object.freeze({ high: 10, mid: 5 });
/** 森林林間木屋群裡用精緻版的棟數（其餘用 -low 版）；地標的三棟木屋、瞭望樹屋與磨坊一律精緻版 */
export const FINE_LODGES = Object.freeze({ high: 12, mid: 6 });

/**
 * 房子的三種版本：near 是精緻版（只有電視用），far 是 -low 版（遠處與手機），都沒載到時退回程式拼的 plain
 * @returns {{near:any, far:any}}
 */
function houseKits(THREE, fine, name, plain) {
  const low = sceneryKit(THREE, `${name}-low`);
  const near = (fine && sceneryKit(THREE, name)) || (fine && low) || plain(true);
  return { near, far: low || plain(false) };
}

/** 電視用 Blender 建好的模型，手機（fine 為 false）或模型沒載到時，沿用面數少的程式拼裝版 */
function builtKit(THREE, fine, name, make) {
  return (fine && sceneryKit(THREE, name)) || make();
}

export function buildBay(ctx) {
  if (ctx.pirateOn) return; // 整張換成海盜港（pirate-bay.js）
  const { THREE, track, q, group, put, tick, mood } = ctx;
  const fine = q.crowd === 1;
  const { half, landmarks: marks } = trackInfo(track);
  const paintMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const built = (name, make) => builtKit(THREE, fine, name, make);
  // house_kit 做的房子：牆、石作、陶瓦、木頭換照片材質，玻璃會反射（見 house-materials.js）
  installHouseMaterials(ctx);

  // 燈塔：塔頂有一道淡淡的旋轉光束
  const lightHouse = marks.find((m) => m.type === 'lighthouse');
  const tower = object(ctx, built('lighthouse', () => lighthouseKit(THREE)), 'lighthouse');
  tower.position.set(lightHouse.x, lightHouse.z - 1, lightHouse.y);
  const beams = new THREE.Group();
  beams.position.y = 146;
  const cone = new THREE.ConeGeometry(26, 340, 10, 1, true).translate(0, -170, 0).rotateZ(Math.PI / 2);
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xfff3c8, transparent: true, opacity: 0.06, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  for (const turn of [0, Math.PI]) {
    const b = new THREE.Mesh(cone, beamMat);
    b.rotation.y = turn;
    beams.add(b);
  }
  tower.add(beams);
  tick.push((t) => { beams.rotation.y = t * 0.5; });

  // 山崖上的老修道院
  const abbey = marks.find((m) => m.type === 'palace');
  const monastery = object(ctx, built('monastery', () => monasteryKit(THREE, { fine })), 'monastery');
  monastery.position.set(abbey.x, abbey.z, abbey.y);
  monastery.rotation.y = abbey.angle;

  // 沙灘傘：素色布面
  const beach = scatter(track, { seed: 600, count: 20000, clear: 46, test: (p) => p.s > -184 && p.s < -32 }).slice(0, fine ? 70 : 45)
    .map((p) => ({ ...p, h: groundHeight(track, p.x, p.y), rot: p.k * 6 }));
  const cloth = [0xe8503a, 0x2d8fc4, 0xf2b632, 0x3fa39a];
  place(ctx, built('parasol', () => parasolKit(THREE)), beach, { tint: (_, i) => cloth[i % cloth.length], accent: () => 0xf6f1e4, name: 'parasols' });

  // 海灘木造商店
  const shops = plots(track, { seed: 630, count: 6000, clear: 58, gap: 62, max: fine ? 24 : 12, test: (p) => p.y > 2080 && p.d < half + 68 && p.s < -80 })
    .map((p) => ({ ...p, h: groundHeight(track, p.x, p.y) - 1, rot: facing(track, p), size: 1.05 }));
  const shopPaint = { tint: (p) => pick([0xf1ede2, 0xbfe3e6, 0xf3dd9a, 0xf6c6b4], p.k), accent: (p) => pick([0x3f6f86, 0xb4552f, 0x4a7a5a, 0xc2833a], p.k), name: 'shops' };
  const shopKits = houseKits(THREE, fine, 'shop', (keen) => beachShopKit(THREE, { fine: keen }));
  const shopList = shops.map((p, i) => ({ ...p, i }));
  const nearShop = nearestFew(shopList, fine ? FINE_SHOPS[q.detail > 1 ? 'high' : 'mid'] : 0);
  for (const m of place(ctx, shopKits.near, shopList.filter(nearShop).sort((a, b) => a.d - b.d), shopPaint)) m.userData.kit = 'shop';
  for (const m of place(ctx, shopKits.far, shopList.filter((p) => !nearShop(p)), shopPaint)) m.userData.kit = 'shop-far';

  // 港口碼頭：木棧橋、倉庫、漁船
  const boatGeo = model.sailboat(THREE);
  const fishGeo = model.fishingBoat(THREE);
  const boats = [];
  const moor = (geo, x, z, rot, size, h = WATER_LEVEL - 1.5) => {
    const b = put(geo, x, z, rot, h, paintMat);
    b.scale.setScalar(size);
    b.castShadow = false;
    b.name = 'boat';
    boats.push(b);
    return b;
  };
  for (const [k, dock] of shoreSpots(track, { seed: 640, count: 6, gap: 840 }).entries()) {
    const pier = object(ctx, built('pier', () => pierKit(THREE, { fine })), 'pier');
    pier.position.set(dock.x, WATER_LEVEL, dock.y);
    pier.rotation.y = dock.turn;
    const [sx, sz] = [Math.sin(dock.turn), Math.cos(dock.turn)];
    for (const [along, side, kind] of [[58, 13, 0], [86, -13, 1], [34, -13, 0]]) {
      const x = dock.x + sx * along + sz * side;
      const z = dock.y + sz * along - sx * side;
      if (waterLine(track, x, z) < 14) continue;
      moor(kind ? boatGeo : fishGeo, x, z, dock.turn + Math.PI / 2 + (kind ? 0.1 : 0), kind ? 0.7 : 0.8);
    }
    if (k > 3) break;
  }

  // 帆船：潟湖裡幾艘、外海幾艘，隨波搖晃
  [[2360, 1440, 0.4, 0.9], [3920, 1660, 2.4, 1], [2680, 2140, 0.2, 0.8], [3320, 960, 1.4, 0.9], [1240, 3680, 0.3, 1.5], [2960, 3800, 2.8, 1.7], [4560, 3720, 0.6, 1.4], [5900, 3980, 2.2, 1.7], [320, 3920, 1.0, 1.8]]
    .filter(([x, z]) => waterLine(track, x, z) > 14 && trackDistance(track, x, z, 0).d > track.width / 2 + 40)
    .forEach(([x, z, rot, size], i) => moor(i % 3 === 2 ? fishGeo : boatGeo, x, z, rot, size, WATER_LEVEL - 2));
  const ship = put(model.liner(THREE), 3000, 5440, 0.12, WATER_LEVEL - 4);
  ship.name = 'liner';
  tick.push((t) => {
    boats.forEach((b, i) => {
      b.position.y = WATER_LEVEL - 2 + Math.sin(t * 1.1 + i * 2) * 0.8;
      b.rotation.z = Math.sin(t * 0.8 + i) * 0.05;
      b.rotation.x = Math.sin(t * 0.9 + i * 1.7) * 0.04;
    });
    ship.position.x = 3000 + Math.sin(t * 0.02) * 2800;
  });

  // 海豚跳出水面
  const dolphinGeo = model.dolphin(THREE);
  const pods = [[2000, 3920, 0], [3920, 3800, 2.1], [5120, 3760, 4], [2640, 1520, 1.2]].map(([x, z, at]) => {
    const m = put(dolphinGeo, x, z, 0, 0);
    m.castShadow = false;
    m.name = 'dolphin';
    return { m, x, z, at };
  });
  tick.push((t) => pods.forEach(({ m, x, z, at }) => {
    const k = ((t * 0.42 + at) % 2) - 0.5;
    m.visible = k > -0.1 && k < 1.1;
    const run = lerp(-60, 60, k);
    m.position.set(x + run, WATER_LEVEL - 6 + Math.sin(k * Math.PI) * 42, z);
    m.rotation.z = Math.cos(k * Math.PI) * 0.95;
  }));

  // 海鷗
  const gulls = Array.from({ length: 32 }, (_, i) => {
    const m = new THREE.Mesh(model.gull(THREE), paintMat);
    m.name = 'gull';
    group.add(m);
    return { m, x: 600 + rand(i, 640) * 5400, z: 800 + rand(i, 641) * 2600, r: 60 + rand(i, 642) * 120, h: 90 + rand(i, 643) * 90, w: 0.25 + rand(i, 644) * 0.25 };
  });
  tick.push((t) => gulls.forEach(({ m, x, z, r, h, w }, i) => {
    const a = t * w + i;
    m.position.set(x + Math.cos(a) * r, h + Math.sin(t * 0.7 + i) * 8, z + Math.sin(a) * r);
    m.rotation.set(0, -a - Math.PI / 2, 0.15);
    m.scale.y = 1 + Math.sin(t * 7 + i * 2) * 0.8;
  }));

  // 山坡上的地中海小鎮：三種房型，牆色與瓦色各有變化
  const homes = plots(track, {
    seed: 620, count: 10400, clear: 58, gap: 72, max: fine ? 240 : 80, box: [-840, -1040, WORLD.w + 840, WORLD.h - 300],
    test: (p) => p.s < -220 && outside(p.x, p.y) < 860,
  }).map((p) => ({ ...p, h: groundHeight(track, p.x, p.y) - 4, rot: facing(track, p), size: 0.94 + p.k * 0.2 }));
  // 離路最近的幾棟用 Blender 精緻版，其餘（和手機）用 Blender 的 -low 版，兩種外形、顏色、窗的位置一致
  const close = nearestFew(homes, fine ? FINE_HOMES[q.detail > 1 ? 'high' : 'mid'] : 0);
  for (const style of [0, 1, 2]) {
    const list = homes.filter((_, i) => i % 3 === style);
    const paint = {
      tint: (p) => pick([0xffffff, 0xfff0d2, 0xf6e4cc, 0xe8f0f2, 0xf8ecc4], rand(Math.round(p.x), 3)),
      accent: (p) => pick([0xffffff, 0xe6a48a, 0xd8825e, 0xf0b894], rand(Math.round(p.y), 4)),
      name: 'houses',
    };
    const kits = houseKits(THREE, fine, `villa${style}`, (keen) => villaKit(THREE, style, { fine: keen, night: mood.night }));
    // 近的依離路距離排序（第 0 棟是最近的，截圖工具用 houses:villa0 挑得到）
    for (const m of place(ctx, kits.near, list.filter(close).sort((a, b) => a.d - b.d), paint)) m.userData.kit = `villa${style}`;
    for (const m of place(ctx, kits.far, list.filter((p) => !close(p)), paint)) m.userData.kit = `villa${style}-far`;
  }

  // 海岸地景：海岬、遠處的島、礁石、漂流木（照實景照片做，見 bay-scape.js）
  buildBayScape(ctx);
  waterfall(ctx, [3000, 500], [3200, 500], 92);
  buildBalloons(ctx, [[0xe8503a, 0xfff3dc], [0x2d8fc4, 0xf6d34a], [0x7a5fc4, 0xffe9b8]], [[1800, -1000, 430, 150], [5000, -1040, 420, 130], [-800, 1400, 390, 130], [3000, 2260, 330, 90], [7000, 1800, 420, 140]]);
}

/** 沿岸找幾個可以蓋碼頭的地方：靠水邊、離賽道夠遠；turn 是往水裡的方向 */
function shoreSpots(track, { seed, count, gap }) {
  const { half } = trackInfo(track);
  const out = [];
  for (let i = 0; i < 24000 && out.length < count; i++) {
    const x = lerp(1000, 5400, rand(i, seed));
    const y = lerp(800, 2600, rand(i, seed + 1));
    const s = waterLine(track, x, y);
    if (s < -4 || s > 4) continue;
    if (trackDistance(track, x, y).d < half + 110) continue;
    if (out.some((o) => Math.hypot(o.x - x, o.y - y) < gap)) continue;
    const gx = waterLine(track, x + 8, y) - waterLine(track, x - 8, y);
    const gy = waterLine(track, x, y + 8) - waterLine(track, x, y - 8);
    const turn = Math.atan2(gx, gy);
    const end = [x + Math.sin(turn) * 200, y + Math.cos(turn) * 200];
    if (waterLine(track, ...end) < 16 || trackDistance(track, ...end).d < half + 40) continue;
    out.push({ x, y, turn });
  }
  return out;
}

/** 沿著池塘邊鋪一圈木棧道：木板、橋墩、立柱與扶手，座標直接是世界座標 */
function boardwalk(ctx, centre, fine) {
  const { THREE, track } = ctx;
  const models = fine && [sceneryKit(THREE, 'boardwalk'), sceneryKit(THREE, 'boardwalk-b')];
  const { half } = trackInfo(track);
  const kit = new Kit(THREE);
  const ring = [];
  const steps = 152;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    let [lo, hi] = [80, 640];
    for (let k = 0; k < 14; k++) {
      const mid = (lo + hi) / 2;
      if (waterLine(track, centre[0] + Math.cos(a) * mid, centre[1] + Math.sin(a) * mid) > -52) lo = mid;
      else hi = mid;
    }
    const x = centre[0] + Math.cos(a) * hi;
    const y = centre[1] + Math.sin(a) * hi;
    ring.push(trackDistance(track, x, y).d < half + 60 ? null : [x, y]);
  }
  if (models?.[0] && models[1]) return boardwalkModules(ctx, ring, models);
  for (let i = 0; i < steps; i++) {
    const [p, q2] = [ring[i], ring[(i + 1) % steps]];
    if (!p || !q2) continue;
    const [dx, dz] = [q2[0] - p[0], q2[1] - p[1]];
    const len = Math.hypot(dx, dz);
    if (len > 40) continue;
    const turn = Math.atan2(dx, dz);
    const h = Math.max(groundHeight(track, p[0], p[1]), WATER_LEVEL + 1) + 3.4;
    const mid = [(p[0] + q2[0]) / 2, (p[1] + q2[1]) / 2];
    kit.box('wood', [10, 1.2, len + 0.4], [mid[0], h, mid[1]], 0x9a7a52, { rot: [0, turn, 0] });
    for (const s of [-1, 1]) {
      const post = [p[0] + Math.cos(turn) * s * 5, p[1] - Math.sin(turn) * s * 5];
      kit.box('wood', [0.9, 6, 0.9], [post[0], h + 1.2, post[1]], 0x6a4a2c);
      const nxt = [q2[0] + Math.cos(turn) * s * 5, q2[1] - Math.sin(turn) * s * 5];
      kit.bar('wood', [post[0], h + 6.4, post[1]], [nxt[0], h + 6.4, nxt[1]], 0.8, 0x6a4a2c);
      if (fine) kit.bar('wood', [post[0], h + 3.4, post[1]], [nxt[0], h + 3.4, nxt[1]], 0.6, 0x6a4a2c);
    }
    kit.box('wood', [1.4, h + 4, 1.4], [mid[0], -4, mid[1]], 0x6a4a2c);
  }
  return object(ctx, kit, 'boardwalk');
}

/** 木棧道的 Blender 模組：沿同一條環線，每一段連續的路徑上每隔 20 擺一節（交錯兩款），高度照舊跟著地面和水面 */
const WALK_LEN = 20;
function boardwalkModules(ctx, ring, kits) {
  const { track } = ctx;
  const steps = ring.length;
  const lists = [[], []];
  // 把環線切成連續的路段（跳過的點、太長的線段會斷開）
  const runs = [];
  let run = [];
  for (let i = 0; i < steps; i++) {
    const [p, q2] = [ring[i], ring[(i + 1) % steps]];
    if (p && q2 && Math.hypot(q2[0] - p[0], q2[1] - p[1]) <= 40) {
      if (!run.length) run.push(p);
      run.push(q2);
    } else if (run.length) {
      runs.push(run);
      run = [];
    }
  }
  if (run.length) runs.push(run);
  let n = 0;
  for (const pts of runs) {
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = cum[cum.length - 1];
    const count = Math.max(1, Math.ceil(total / WALK_LEN));
    const step = total / count;
    const at = (s) => {
      let k = 1;
      while (k < cum.length - 1 && cum[k] < s) k++;
      const t = (s - cum[k - 1]) / Math.max(1e-6, cum[k] - cum[k - 1]);
      return [lerp(pts[k - 1][0], pts[k][0], t), lerp(pts[k - 1][1], pts[k][1], t)];
    };
    for (let m = 0; m < count; m++) {
      const [a, b, c] = [at(m * step), at(m * step + step / 2), at((m + 1) * step)];
      const h = Math.max(groundHeight(track, b[0], b[1]), WATER_LEVEL + 1) + 3.4;
      // 相鄰兩節在接縫處重疊時，高度差一點點，避免板面閃爍
      lists[n % 2].push({ x: b[0], y: b[1], h: h + (m % 2) * 0.04, rot: Math.atan2(c[0] - a[0], c[1] - a[1]) });
      n++;
    }
  }
  const out = [];
  lists.forEach((list, k) => out.push(...place(ctx, kits[k], list, { name: 'boardwalk' })));
  return out;
}

export function buildForest(ctx) {
  if (ctx.fairyOn) return; // 整張換成蘑菇精靈村（fairy-forest.js）
  const { THREE, track, q, group, put, tick } = ctx;
  const fine = q.crowd === 1;
  const { half, landmarks } = trackInfo(track);
  // house_kit 做的房子（圓木牆、木片瓦、石砌煙囪）：木頭與石頭換照片材質，玻璃會反射（見 house-materials.js 的 HOUSE_LOOKS.trees）
  installHouseMaterials(ctx, HOUSE_LOOKS.trees);
  const cabinKits = [0, 1, 2].map((style) => houseKits(THREE, fine, `cabin${style}`, (keen) => cabinKit(THREE, style, { fine: keen })));
  let nth = 0;
  const tents = [];
  for (const m of landmarks) {
    if (m.type === 'cabin') {
      // 高畫質用精緻版，手機用面數少的 -low 版
      const kit = cabinKits[nth++ % 3];
      const o = object(ctx, fine ? kit.near : kit.far, 'cabin');
      o.position.set(m.x, m.z, m.y);
      o.rotation.y = oncoming(track, m.x, m.y);
      o.scale.setScalar(CABIN_SCALE);
    }
    if (m.type === 'greattree') {
      const tower = houseKits(THREE, fine, 'lookout', (keen) => lookoutKit(THREE, { fine: keen }));
      const o = object(ctx, fine ? tower.near : tower.far, 'lookout');
      o.position.set(m.x, m.z, m.y);
      o.rotation.y = oncoming(track, m.x, m.y);
    }
    if (m.type === 'tent') tents.push({ x: m.x, y: m.y, h: m.z, rot: -m.angle, size: 1, angle: m.angle });
  }
  place(ctx, houseKits(THREE, fine, 'tent', () => tentKit(THREE)).near, tents, { tint: (p) => (p.angle > 1 ? 0x3f86a8 : 0xe2872f), accent: (p) => (p.angle > 1 ? 0x2a4a5a : 0x3a3d42), name: 'tent' });

  // 林間散落的小木屋與木屋群
  const lodges = lodgeSites(track, fine ? 18 : 8);
  // 離路最近的幾棟用精緻版，其餘（和手機）用 Blender 的 -low 版
  const closeLodges = nearestFew(lodges, fine ? FINE_LODGES[q.detail > 1 ? 'high' : 'mid'] : 0);
  for (const style of [0, 2]) {
    const list = lodges.filter((p) => p.style === style);
    for (const m of place(ctx, cabinKits[style].near, list.filter(closeLodges), { name: 'cabins' })) m.userData.kit = `cabin${style}`;
    for (const m of place(ctx, cabinKits[style].far, list.filter((p) => !closeLodges(p)), { name: 'cabins' })) m.userData.kit = `cabin${style}-far`;
  }

  // 吊橋下的峽谷瀑布
  waterfall(ctx, [3950, 660], [3770, 660], 120);
  waterfall(ctx, [3380, 240], [3600, 240], 88);

  // 池塘邊的木棧道
  boardwalk(ctx, [1220, 1760], fine);

  // 老水車磨坊：靠近水邊，水車面向水面
  const mills = [];
  const millKitA = houseKits(THREE, fine, 'mill', (keen) => millKit(THREE, { fine: keen })).near;
  const wheelKit = houseKits(THREE, fine, 'waterwheel', () => waterWheelKit(THREE)).near;
  for (const p of millSites(track, fine ? 6 : 4)) {
    const turn = p.turn;
    const mill = object(ctx, millKitA, 'watermill');
    mill.position.set(p.x, groundHeight(track, p.x, p.y) - 2, p.y);
    mill.rotation.y = turn;
    const wheel = object(ctx, wheelKit, 'waterwheel');
    mill.add(wheel);
    wheel.position.set(49, 22, 0);
    mills.push({ x: p.x, y: p.y, wheel });
  }
  tick.push((t) => mills.forEach((m, i) => { m.wheel.rotation.z = -t * 0.7 + i; }));

  // 花田
  const blooms = scatter(track, { seed: 670, count: 20800, clear: 31, test: (p) => p.d < half + 152 }).slice(0, fine ? 2600 : 1000)
    .map((p) => ({ ...p, h: groundHeight(track, p.x, p.y) - 0.3, size: 1.5 + p.k * 1.3, rot: p.k * 6 }));
  const petals = Array.from({ length: 5 }, (_, i) => ({ geo: new THREE.CircleGeometry(0.42, 4).rotateX(-Math.PI / 2 + 0.25), at: [Math.sin((i / 5) * Math.PI * 2) * 0.42, 1.95, Math.cos((i / 5) * Math.PI * 2) * 0.42], rot: [0, (i / 5) * Math.PI * 2, 0], color: 0xffffff }));
  const flower = model.mergeParts(THREE, [
    { geo: new THREE.CylinderGeometry(0.05, 0.06, 1.9, 3), at: [0, 0.95, 0], color: 0x5a8a3a },
    { geo: new THREE.CircleGeometry(0.2, 5).rotateX(-Math.PI / 2), at: [0, 2, 0], color: 0xf2c230 },
    ...petals,
  ]);
  const bloomMat = animate(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), ctx.clock, SWAY.replace('0.018', '0.05'));
  group.add(instances(THREE, flower, bloomMat, blooms, { color: (p) => pick([0xff7a9c, 0xffd84d, 0xb58bff, 0xffffff, 0xff9a4d], rand(p.index, 671)), shadow: false, name: 'flowers' }));

  // 螢火蟲
  const count = 480;
  const pos = new Float32Array(count * 3);
  const base = Array.from({ length: count }, (_, i) => {
    const p = track.pts[Math.floor(rand(i, 690) * track.n)];
    const off = (rand(i, 691) - 0.5) * 420;
    return [p.x + p.nx * off, p.z + 14 + rand(i, 692) * 50, p.y + p.ny * off];
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const flies = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xfff3a0, map: tex.softSpot(THREE, 32), size: 7, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  flies.frustumCulled = false;
  flies.name = 'fireflies';
  group.add(flies);
  tick.push((t) => {
    base.forEach(([x, y, z], i) => pos.set([x + Math.sin(t * 0.6 + i) * 14, y + Math.sin(t * 0.9 + i * 1.7) * 7, z + Math.cos(t * 0.5 + i) * 14], i * 3));
    geo.attributes.position.needsUpdate = true;
  });

  buildBalloons(ctx, [[0xd9482f, 0xf5c542], [0x4a8f6a, 0xf4ead2], [0x3f6fb0, 0xffffff]], [[5200, -600, 520, 150], [1400, -1000, 520, 140], [2600, 4200, 480, 150], [7000, 2400, 500, 140]]);

  // 照參考照片加的地被：林緣灌木與蕨類、倒木、長苔石頭、溪邊墊腳石（沒有模型就整段跳過）
  buildForestScape(ctx);
}

function buildBalloons(ctx, colors, spots) {
  const { THREE, group, tick } = ctx;
  const list = spots.map(([x, z, h, size], i) => {
    const m = new THREE.Mesh(model.balloon(THREE, ...colors[i % colors.length]), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    m.scale.setScalar(size);
    m.name = 'balloon';
    group.add(m);
    return { m, x, z, h };
  });
  tick.push((t) => list.forEach(({ m, x, z, h }, i) => {
    m.position.set(x + Math.sin(t * 0.03 + i) * 90, h + Math.sin(t * 0.25 + i * 2) * 9, z + Math.cos(t * 0.024 + i) * 60);
    m.rotation.y = t * 0.05 + i;
  }));
}

/** 一輪一輪綻放的煙火 */
export function buildFireworks({ THREE, group, tick, q }, spots) {
  const each = q.crowd < 1 ? 50 : 110;
  const dirs = Array.from({ length: each }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / each;
    const a = i * 2.39996;
    const r = Math.sqrt(1 - y * y);
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  });
  const colors = [0xff5ad8, 0x59f0ff, 0xffc24d, 0x9d7bff, 0x6dffa8, 0xff7a5a];
  spots.forEach(([x, z, h], k) => {
    const pos = new Float32Array(each * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ color: colors[k % colors.length], map: tex.softSpot(THREE, 32), size: 26, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false });
    const burst = new THREE.Points(geo, mat);
    burst.frustumCulled = false;
    burst.name = 'fireworks';
    group.add(burst);
    tick.push((t) => {
      const life = 3.4;
      const now = t + k * 1.3;
      const round = Math.floor(now / life);
      const age = (now % life) / life;
      const open = 1 - (1 - age) ** 3;
      const R = 190 * open;
      const ox = x + (rand(round, 820 + k) - 0.5) * 420;
      const oy = h + (rand(round, 830 + k) - 0.5) * 120;
      mat.color.set(colors[(round + k) % colors.length]);
      mat.opacity = Math.max(0, 1 - age * 1.05);
      dirs.forEach(([dx, dy, dz], i) => pos.set([ox + dx * R, oy + dy * R - age * age * 90, z + dz * R], i * 3));
      geo.attributes.position.needsUpdate = true;
    });
  });
}

/**
 * 天燈山城離路最近、用 Blender 精緻版（每棟上限 24,000 面）的老街房屋棟數；其餘與手機用 Blender 的 -low 版（500～900 面）。
 * 廟、塔、涼亭各一座也算進去，「棟數 × 每棟面數」合計要在 200 萬面以內，單元測試會拿模型檔的實際面數檢查。
 */
export const FINE_OLDHOUSES = Object.freeze({ high: 66, mid: 28 });

export function buildLantern(ctx) {
  const { THREE, track, q, group, tick } = ctx;
  // 燈籠串與廟前的燈籠用 24 段、有竹骨稜線的圓燈籠（近看不會是多邊形）
  const lanternGeo = roundLantern(THREE, q.crowd === 1);
  // 牆面、屋瓦照片材質的鉤子要在蓋任何房子之前先掛上去（見 lantern-scape.js），
  // kit.js 的材質是蓋的當下就決定、蓋好以後才掛鉤子來不及換；
  // house_kit 的材質鍵（白灰牆、石作、灰瓦、舊木、玻璃……）再疊上去，其他鍵（紅磚、陶瓦、粗石）交回老街的鉤子
  installLanternWalls(ctx);
  installHouseMaterials(ctx, HOUSE_LOOKS.lantern);
  const fine = q.crowd === 1;
  // 地標：電視用精緻版，手機用 Blender 的 -low 版，兩個都沒載到才退回程式拼的版本
  const built = (name, make) => (fine && sceneryKit(THREE, name)) || sceneryKit(THREE, `${name}-low`) || make();
  const { half, landmarks } = trackInfo(track);
  const { pts, n } = track;
  const glow = glowing(THREE);
  for (const m of landmarks) {
    if (m.type === 'temple') {
      const o = object(ctx, built('temple', () => templeKit(THREE, { fine })), 'temple');
      o.position.set(m.x, m.z, m.y);
      o.rotation.y = m.angle;
      // 前簷下一排紅燈籠（Blender 版的屋簷比較高也比較淺，精緻版與 -low 版的屋簷位置一樣）
      const solid = (fine && sceneryKit(THREE, 'temple') !== null) || sceneryKit(THREE, 'temple-low') !== null;
      const [c, s] = [Math.cos(m.angle), Math.sin(m.angle)];
      const lights = [];
      for (let i = 0; i < 9; i++) {
        if (solid && i === 4) continue; // 正中間留給匾額
        const lx = -50 + i * 12.5;
        const lz = solid ? 51 : 62;
        lights.push({ x: m.x + lx * c + lz * s, y: m.y - lx * s + lz * c, h: m.z + (solid ? 44 : 36), size: solid ? 0.9 : 1.1 });
      }
      group.add(instances(THREE, lanternGeo, glow, lights, { shadow: false, name: 'temple-lanterns' }));
    }
    if (m.type === 'pavilion') {
      const o = object(ctx, built('pavilion', () => pavilionKit(THREE, { fine })), 'pavilion');
      o.position.set(m.x, m.z, m.y);
    }
    if (m.type === 'pagoda') {
      const o = object(ctx, built('pagoda', () => pagodaKit(THREE, { fine })), 'pagoda');
      o.position.set(m.x, m.z, m.y);
      o.rotation.y = m.angle;
    }
  }

  // 第一座牌樓前後的紅燈籠老街：石欄杆、木燈柱與燈籠串、白牆黑瓦老屋（見 lantern-street.js）；模型沒載到時是 null，照舊蓋原本的
  const street = buildOldStreet(ctx, fadeNear(glowing(THREE)));
  const skip = (i) => street !== null && inOldStreet(track, i);

  // 沿路的老街房屋：紅磚老屋、灰瓦白牆茶樓、山腳窄高街屋（老街那段換成白牆黑瓦老屋，精緻版的名額照舊算，其他地方不變）
  const lots = plots(track, { seed: 850, count: 10400, clear: 58, gap: 78, max: fine ? 220 : 70, box: [-240, -240, WORLD.w + 240, WORLD.h + 240], test: (p) => p.d < half + 147 && !pts[p.index].wall })
    .map((p) => ({ ...p, h: groundHeight(track, p.x, p.y) - 4, rot: facing(track, p), size: 0.93 + p.k * 0.17 }));
  // 程式拼的備用版（模型檔載不到時）的主色
  const palettes = [[0x9a5440, 0x8a4a38, 0xa65e46, 0x7c4234], [0xe4d8bc, 0xd8ccae, 0xd2c6b0, 0xdcd0b6], [0xd4c9b0, 0xb4bea8, 0xc8bca2, 0xc2c2b2]];
  // Blender 版：紅磚、白灰牆都是照片材質，本身就有顏色，主色只給接近白的淺色做每棟的色差（不然顏色乘兩次會太飽和）；
  // 輔色是茶樓的深紅木窗扇、街屋的木陽台
  const modelPalettes = [[0xffffff, 0xf6ece4, 0xfff4ea, 0xece6e2], [0xffffff, 0xf8f4ea, 0xf2f0ea, 0xfaf2e2], [0xfff8ea, 0xf4f0e6, 0xf8ecd8, 0xeef0ec]];
  const accents = [[0xffffff], [0xffffff, 0xf0d8d0, 0xe8e0d8], [0xffffff, 0xf2e4d0, 0xe0d8cc]];
  // 離路最近的幾棟用 Blender 精緻版，其餘（和手機）用 Blender 的 -low 版，兩種外形、顏色、窗的位置一致
  const close = nearestFew(lots, fine ? FINE_OLDHOUSES[q.detail > 1 ? 'high' : 'mid'] : 0);
  for (const style of [0, 1, 2]) {
    const list = lots.filter((p, i) => i % 3 === style && !skip(p.index));
    const kits = houseKits(THREE, fine, `oldhouse${style}`, (keen) => oldHouseKit(THREE, style, { fine: keen, night: true }));
    const fromModel = sceneryKit(THREE, `oldhouse${style}-low`) !== null;
    const paint = fromModel
      ? { tint: (p) => pick(modelPalettes[style], p.k), accent: (p) => pick(accents[style], rand(Math.round(p.x), 7)), name: 'teahouses' }
      : { tint: (p) => pick(palettes[style], p.k), name: 'teahouses' };
    // 近的依離路距離排序（第 0 棟是最近的，截圖工具用 teahouses:oldhouse0 挑得到）
    for (const m of place(ctx, kits.near, list.filter(close).sort((a, b) => a.d - b.d), paint)) m.userData.kit = `oldhouse${style}`;
    for (const m of place(ctx, kits.far, list.filter((p) => !close(p)), paint)) m.userData.kit = `oldhouse${style}-far`;
  }

  // 橫跨老街的燈籠串：兩側木柱拉繩，燈籠最低處離路面 100 以上
  const strings = [];
  const ropes = [...(street?.ropes ?? [])];
  const poles = [];
  const pool = [...(street?.pools ?? [])];
  for (let i = 10; i < n; i += 11) {
    const p = pts[i];
    if (p.wall || skip(i) || track.gates.some((g) => Math.abs(g - i) < 5)) continue;
    const w = half + 33;
    for (const side of [-1, 1]) poles.push({ x: p.x + p.nx * side * w, y: p.y + p.ny * side * w, h: p.z - 3 });
    pool.push({ x: p.x, y: p.y, h: p.z + 1.1, rot: -p.angle, tilt: Math.atan2(pts[(i + 5) % n].z - pts[(i - 5 + n) % n].z, track.spacing * 10), size: 100 });
    const cable = (s) => p.z + 140 - 12 * (1 - s * s);
    for (let k = 0; k <= 8; k++) {
      const s = lerp(-1, 1, k / 8);
      if (k > 0 && k < 8 && (fine || k % 2)) strings.push({ x: p.x + p.nx * s * w, y: p.y + p.ny * s * w, h: cable(s) - 10, size: 0.85 });
      if (k < 8) {
        const s2 = lerp(-1, 1, (k + 1) / 8);
        ropes.push(new THREE.Vector3(p.x + p.nx * s * w, cable(s), p.y + p.ny * s * w), new THREE.Vector3(p.x + p.nx * s2 * w, cable(s2), p.y + p.ny * s2 * w));
      }
    }
  }
  place(ctx, built('lantern-pole', () => lanternPoleKit(THREE)), poles, { name: 'poles' });
  group.add(instances(THREE, lanternGeo, fadeNear(glowing(THREE)), strings, { shadow: false, name: 'lanterns' }));
  group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ropes), fadeNear(new THREE.LineBasicMaterial({ color: 0x3a1a14 }))));
  // 燈籠照在路上的暖光
  const pools = instances(THREE, new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tex.softSpot(THREE, 64), color: 0xff9a4a, transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 }),
    pool, { shadow: false, name: 'pools' });
  pools.renderOrder = 2;
  group.add(pools);

  // 滿天天燈，慢慢往上飄
  const total = q.crowd < 1 ? 240 : 600;
  const sky = instances(THREE, model.skyLantern(THREE), glow, Array.from({ length: total }, () => ({ x: 0, y: 0 })), { shadow: false, name: 'sky-lanterns' });
  sky.frustumCulled = false;
  group.add(sky);
  const m4 = new THREE.Matrix4();
  const rot = new THREE.Quaternion();
  const size = new THREE.Vector3();
  const at = new THREE.Vector3();
  tick.push((t) => {
    for (let i = 0; i < total; i++) {
      const k = (rand(i, 860) + t * (0.004 + rand(i, 861) * 0.005)) % 1;
      const s = (0.7 + rand(i, 862) * 0.8) * smooth(0, 0.05, k) * smooth(1, 0.9, k);
      at.set(lerp(-1800, WORLD.w + 1800, rand(i, 863)) + Math.sin(t * 0.2 + i) * 26 + k * 160, 130 + k * 760, lerp(-1800, WORLD.h + 1800, rand(i, 864)) + Math.cos(t * 0.17 + i) * 26);
      sky.setMatrixAt(i, m4.compose(at, rot, size.setScalar(s)));
    }
    sky.instanceMatrix.needsUpdate = true;
  });

  // 石燈籠
  const stones = [];
  for (let i = 4; i < n; i += 22) {
    if (pts[i].wall || skip(i)) continue;
    for (const side of [-1, 1]) {
      const x = pts[i].x + pts[i].nx * side * (half + 38);
      const y = pts[i].y + pts[i].ny * side * (half + 38);
      if (trackDistance(track, x, y).d < half + 35 || waterLine(track, x, y) > -8) continue;
      stones.push({ x, y, h: groundHeight(track, x, y) - 1, size: 1.1 });
    }
  }
  place(ctx, built('stone-lantern', () => stoneLanternKit(THREE)), stones, { name: 'stone-lanterns' });

  waterfall(ctx, [3920, 1720], [3760, 1520], 80);

  // 山城的地景：環繞半山腰的雲霧帶、茶園梯田的矮灌木列（見 lantern-scape.js）
  buildLanternScape(ctx);
}

/** 每隔一段路就有一道橫跨賽道的掛旗：兩根桅桿拉纜繩，掛三角旗和燈泡串（峽谷、森林用木桿，霓虹是鋼拱） */
export function buildFestoons(ctx) {
  const { THREE, track } = ctx;
  const deco = track.theme.deco;
  if (deco === 'lantern' || deco === 'valley') return; // 山城已經有燈籠串，峽谷保持荒野的樣子
  if (ctx.townOn || ctx.pirateOn || ctx.fairyOn || ctx.lanternOn) return; // 整圈卡通風（neon-town.js、pirate-bay.js、fairy-forest.js）不掛旗
  const { pts, n } = track;
  const w = trackInfo(track).half + 50;
  const busy = [...track.gates, ...track.jumps.map((j) => j.seg), 0];
  const market = nightMarketReady(THREE, track, ctx.q.crowd === 1); // 夜市那一段不掛旗
  const list = [];
  for (let i = 18; i < n - 12; i += 34) {
    const p = pts[i];
    if (p.wall || (market && inNightMarket(track, i)) || busy.some((g) => Math.min(Math.abs(g - i), n - Math.abs(g - i)) < 9)) continue;
    // 頭頂有橋的地方、柱子會踩到別段路的地方都不放
    if (pts.some((o) => o.bridge && Math.hypot(o.x - p.x, o.y - p.y) < w + 70)) continue;
    if ([-1, 1].some((s) => trackDistance(track, p.x + p.nx * s * w, p.y + p.ny * s * w).d < w - 20)) continue;
    list.push({ x: p.x, y: p.y, h: p.z, rot: -p.angle });
  }
  const { solid, light } = festoonKits(THREE, deco, w, ctx.q.crowd === 1);
  place(ctx, solid, list, { name: 'festoons', fade: true });
  place(ctx, light, list, { name: 'festoon-lights', fade: true });
}
