// 城市地圖：程式產生的現代都市夜景，街廓與建築在 streets.js、city-buildings.js，這裡組裝並加上地標
import { barriers, lerp, rand, trackDistance, trackInfo } from './terrain.js';
import * as tex from './textures.js';
import { glowing, instances, ribbon, wordTexture } from './parts.js';
import { buildFireworks } from './themes.js';
import { CURB, GRID, Mesher, NIGHT, buildStreets, cityPlan, surface, toGrid, toWorld } from './streets.js';
import { buildBuildings } from './city-buildings.js';

/** 高架捷運：沿著 v = 1015 的大道，車站在起跑線南邊 */
const METRO = { v: 1015, from: -900, to: 3900, deck: 70, station: 1760, speed: 120, dwell: 7 };

/** 現代路燈：細桿、伸向路中央的燈臂與扁平 LED 燈頭；本地 +x 朝路中央 */
function lampGeo(THREE) {
  const m = new Mesher(THREE, NIGHT);
  m.cylinder(0, 0, 0, 1.5, 0.9, 78, 6, 0x5a5e64, false);
  m.box(11, 74, 0, 22, 1.4, 1.4, 0x5a5e64, 1, 0);
  m.box(24, 72.6, 0, 13, 2.2, 5, 0x3a3c40, 1, 0, true);
  return m.geometry();
}
function lampHeadGeo(THREE) {
  const m = new Mesher(THREE);
  m.quad([18.5, 72.5, -2.2], [29.5, 72.5, -2.2], [29.5, 72.5, 2.2], [18.5, 72.5, 2.2], 0xffffff);
  return m.geometry();
}

/** 摩天輪：兩圈鋼構輪框（內外圈加斜撐）、鋼索輻條、A 字腳架與 32 個吊艙 */
function buildWheel(ctx, at) {
  const { THREE, group, tick, q } = ctx;
  const R = 165;
  const hub = R + 32;
  const side = 11;
  const n = 48;
  const frame = new Mesher(THREE, 0.7);
  const lights = new Mesher(THREE);
  const P = (a, r, z) => [Math.cos(a) * r, Math.sin(a) * r, z];
  for (const z of [-side, side]) {
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2;
      const a1 = ((k + 1) / n) * Math.PI * 2;
      frame.beam(P(a0, R, z), P(a1, R, z), 2.6, 0xe8ecf0);
      frame.beam(P(a0, R - 11, z), P(a1, R - 11, z), 2, 0xe8ecf0);
      frame.beam(P(a0, R, z), P(a1, R - 11, z), 1.2, 0xd0d6dc);
      lights.beam(P(a0, R + 1.6, z), P(a1, R + 1.6, z), 1, 0xffffff);
      if (k % 2 === 0) frame.beam([0, 0, z * 0.6], P(a0, R - 11, z), 0.7, 0xc0c6cc);
    }
  }
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    frame.beam(P(a, R - 5, -side), P(a, R - 5, side), 1.4, 0xd0d6dc);
  }
  // 輪轂
  for (let k = 0; k < 12; k++) {
    const a0 = (k / 12) * Math.PI * 2;
    frame.beam(P(a0, 7, -side - 4), P(a0, 7, side + 4), 4, 0xb8bec4);
  }
  const wheel = new THREE.Group();
  wheel.name = 'wheel';
  const spin = new THREE.Group();
  spin.add(new THREE.Mesh(frame.geometry(), surface(ctx, 'metal')));
  const rim = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, color: 0xbfe6ff });
  spin.add(new THREE.Mesh(lights.geometry(), rim));
  wheel.add(spin);
  // 吊艙：半透明玻璃加亮燈的地板，吊在外圈下方
  const cab = new Mesher(THREE);
  cab.cylinder(0, -15, 0, 5.5, 6.5, 10, 10, 0x9ab4c8);
  cab.cylinder(0, -5, 0, 6.5, 2, 3, 10, 0xe0e4e8);
  cab.box(0, -5, 0, 1, 5, 1, 0x888888, 1, 0);
  const cabins = new THREE.InstancedMesh(cab.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x6a5a40 }), 32);
  const tones = [0xffffff, 0xffe0b0, 0xc8e4ff, 0xffd0e0];
  const c = new THREE.Color();
  for (let i = 0; i < 32; i++) cabins.setColorAt(i, c.set(tones[i % 4]));
  cabins.frustumCulled = false;
  wheel.add(cabins);
  const ang = 0.38; // 輪面朝向：沿著這個方向左右最空
  wheel.position.set(at.x, hub, at.y);
  wheel.rotation.y = -ang;
  group.add(wheel);
  // 腳架與基座
  const legs = new Mesher(THREE, 0.6);
  const [ax, az] = [Math.cos(ang), Math.sin(ang)];
  const [bx, bz] = [-az, ax];
  const W = (u, y, w) => [at.x + ax * u + bx * w, y, at.y + az * u + bz * w];
  for (const w of [-1, 1]) {
    for (const u of [-1, 1]) legs.beam(W(u * 70, 0, w * 34), W(0, hub, w * (side + 6)), 5, 0xdfe3e8);
    legs.beam(W(-48, 70, w * 26), W(48, 70, w * 26), 3, 0xdfe3e8);
  }
  legs.beam(W(0, hub, -side - 8), W(0, hub, side + 8), 9, 0xb8bec4);
  legs.cylinder(at.x, 0, at.y, at.r + 8, at.r + 8, CURB + 1, 36, 0xb8b2a6);
  legs.box(at.x, 0, at.y, 180, CURB + 3, 90, 0xa8a49c, ax, az);
  legs.box(at.x + bx * 60, 0, at.y + bz * 60, 60, 26, 30, 0x2c3a48, ax, az);
  const base = new THREE.Mesh(legs.geometry(), surface(ctx, 'metal'));
  base.castShadow = true;
  group.add(base);
  const m = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const rot = new THREE.Quaternion();
  const z = new THREE.Vector3(0, 0, 1);
  tick.push((t) => {
    const turn = t * 0.05;
    spin.rotation.z = turn;
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2 + turn;
      // 吊艙一直保持直立，輕輕擺動
      rot.setFromAxisAngle(z, Math.sin(t * 0.8 + i) * 0.04);
      m.compose(pos.set(Math.cos(a) * R, Math.sin(a) * R, 0), rot, one);
      cabins.setMatrixAt(i, m);
    }
    cabins.instanceMatrix.needsUpdate = true;
    // 輪框燈光慢慢換色
    rim.color.setHSL((t * 0.02) % 1, q.pbr ? 0.55 : 0.45, 0.7);
  });
}

/** 現代音樂廳：橢圓玻璃廳體加上起伏的白色屋頂，前面是階梯廣場 */
function buildHall(ctx, site, at) {
  const { THREE, group } = ctx;
  const [u, v] = toGrid(at.x, at.y);
  site.mass(u, v, 210, 140, 0, 64, 'cyl', 0, { floor: 32, bay: 16, seed: 0.37, lit: 0.95, shop: 0, tint: 2, color: 0xd8dde2 });
  // 廣場與階梯
  site.concrete.cylinder(at.x, 0, at.y, at.r + 8, at.r + 8, CURB + 1.2, 40, 0xb7b0a4);
  site.concrete.cylinder(at.x, 0, at.y, at.r - 4, at.r - 4, CURB + 2.6, 40, 0xc2bbae);
  // 屋頂：極座標網格，越往外越薄，邊緣像波浪一樣起伏
  const roof = new Mesher(THREE, 0.75);
  const A = 150;
  const B = 112;
  const rings = 8;
  const seg = 48;
  const top = (r, a) => 84 + 14 * (1 - r * r) + 20 * r * r * Math.sin(a * 2 + 0.7);
  const P = (r, a, y) => {
    const [gx, gz] = [Math.cos(a) * A * r, Math.sin(a) * B * r];
    const [x, z] = toWorld(u + gx, v + gz);
    return [x, y, z];
  };
  for (let i = 0; i < rings; i++) {
    for (let k = 0; k < seg; k++) {
      const [r0, r1] = [i / rings, (i + 1) / rings];
      const [a0, a1] = [(k / seg) * Math.PI * 2, ((k + 1) / seg) * Math.PI * 2];
      const t = (r, a) => P(r, a, top(r, a));
      const b = (r, a) => P(r, a, top(r, a) - 2 - 6 * (1 - r));
      roof.quad(t(r0, a1), t(r1, a1), t(r1, a0), t(r0, a0), 0xf2f2ee);
      roof.quad(b(r0, a0), b(r1, a0), b(r1, a1), b(r0, a1), 0xb8b0a0);
      if (i === rings - 1) roof.quad(b(1, a1), b(1, a0), t(1, a0), t(1, a1), 0xe8e8e4);
    }
  }
  roof.mesh(group, surface(ctx, 'painted', { side: THREE.DoubleSide }), 'concert-hall', true);
  // 撐住屋簷的細柱與往上打的燈
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2 + 0.3;
    const [x, , z] = P(0.86, a, 0);
    site.metal.cylinder(x, CURB, z, 1.6, 1.6, top(0.86, a) - 8, 8, 0xe0e4e8);
    site.glow.box(x, CURB + 2.6, z, 3, 1, 3, 0xffe8c0);
  }
  site.pools.push({ x: at.x, z: at.y, size: 380, color: 0xffd8a0, y: CURB + 2.8 });
  // 廣場前的名牌
  const name = wordTexture(THREE, 1024, 160, '城市音樂廳　CITY CONCERT HALL', { back: '#14161c', front: '#ffe2b0', size: 70 });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(120, 19), name ? new THREE.MeshBasicMaterial({ map: name, toneMapped: false }) : glowing(THREE, { color: 0x664422 }));
  const [sx, sz] = toWorld(u, v - 150);
  sign.position.set(sx, CURB + 14, sz);
  sign.rotation.y = -GRID.angle + Math.PI;
  group.add(sign);
  site.dark.box(sx, CURB, sz, 124, 4, 3, 0x22252a);
}

/** 現代電視塔：三腳基座、收細的混凝土塔身、玻璃觀景台、鋼構天線 */
function buildTower(ctx, site, at) {
  const { THREE, group } = ctx;
  const shaft = 560;
  const parts = new THREE.Group();
  parts.name = 'tower';
  const lathe = (line, segs = 32) => new THREE.LatheGeometry(line.map(([r, y]) => new THREE.Vector2(r, y)), segs);
  const add = (geo, mat, y = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.y = y;
    m.castShadow = true;
    m.receiveShadow = true;
    parts.add(m);
  };
  const concrete = surface(ctx, 'concrete', { color: 0xa8a49c });
  add(lathe([[0, 0], [46, 0], [40, 30], [22, 90], [15, 220], [11.5, shaft], [0, shaft]]), concrete);
  // 觀景台：上下兩層圓盤，中間一圈亮著的玻璃
  add(lathe([[0, 0], [30, 0], [48, 14], [52, 22], [0, 22]], 40), concrete, shaft - 90);
  add(lathe([[0, 0], [52, 0], [52, 26], [0, 26]], 40), new THREE.MeshBasicMaterial({ color: 0xffd9a0, toneMapped: false }), shaft - 68);
  add(lathe([[0, 0], [54, 0], [50, 10], [36, 18], [0, 18]], 40), concrete, shaft - 42);
  add(lathe([[0, 0], [26, 0], [26, 18], [0, 18]], 24), new THREE.MeshBasicMaterial({ color: 0xbfe0ff, toneMapped: false }), shaft - 18);
  add(lathe([[0, 0], [30, 0], [22, 12], [0, 12]], 24), concrete, shaft);
  // 天線
  const mast = new Mesher(THREE, 0.6);
  mast.cylinder(0, shaft + 12, 0, 7, 4, 120, 12, 0xd8dce0);
  mast.cylinder(0, shaft + 132, 0, 4, 1.4, 150, 8, 0xe8eaee);
  for (let k = 0; k < 6; k++) mast.cylinder(0, shaft + 40 + k * 40, 0, 5.5 - k * 0.6, 5.5 - k * 0.6, 3, 12, k % 2 ? 0xd8dce0 : 0xc8302a);
  add(mast.geometry(), surface(ctx, 'metal'));
  // 塔身三條往上的燈線
  const strip = new Mesher(THREE);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    const r = (y) => lerp(22, 11.5, Math.min(1, (y - 90) / (shaft - 90))) + 0.6;
    for (let y = 90; y < shaft - 92; y += 40) strip.beam([Math.cos(a) * r(y), y, Math.sin(a) * r(y)], [Math.cos(a) * r(y + 40), y + 40, Math.sin(a) * r(y + 40)], 1.2, 0xcfe4ff);
  }
  add(strip.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
  parts.position.set(at.x, 0, at.y);
  group.add(parts);
  for (const y of [shaft + 134, shaft + 284]) site.beacons.push(at.x, y, at.y);
  for (let k = 0; k < 4; k++) site.beacons.push(at.x + Math.cos(k * 1.57) * 54, shaft - 40, at.y + Math.sin(k * 1.57) * 54);
  // 塔下的遊客中心與廣場
  site.concrete.cylinder(at.x, 0, at.y, at.r + 8, at.r + 8, CURB + 1, 36, 0xb8b2a6);
  const [u, v] = toGrid(at.x, at.y);
  site.mass(u + 62, v, 50, 90, 0, 34, 'box', 0, { floor: 34, bay: 18, seed: 0.81, lit: 0.9, tint: 1, color: 0xc8ccd0 });
  site.pools.push({ x: at.x, z: at.y, size: 260, color: 0xcfe0ff, y: CURB + 1.2 });
}

/** 高架捷運：箱型軌道梁、T 形墩柱、玻璃車站，兩列車來回 */
function buildMetro(ctx, site) {
  const { THREE, group, tick, track } = ctx;
  const { half } = trackInfo(track);
  const { v, from, to, deck, station } = METRO;
  const W = 34;
  const at = (u, dv = 0) => toWorld(u, v + dv);
  const [cx, cz] = at((from + to) / 2);
  const beam = new Mesher(THREE, NIGHT);
  // 箱型梁與兩側矮牆
  beam.box(cx, deck - 7, cz, to - from, 7, W, 0xc4c0b8, Math.cos(GRID.angle), Math.sin(GRID.angle), true);
  for (const s of [-1, 1]) {
    const [x, z] = at((from + to) / 2, s * (W / 2 - 1));
    beam.box(x, deck, z, to - from, 6, 2, 0xb8b4ac, Math.cos(GRID.angle), Math.sin(GRID.angle));
  }
  for (const s of [-7, 7]) {
    for (const r of [-2.4, 2.4]) {
      const [x, z] = at((from + to) / 2, s + r);
      site.metal.box(x, deck, z, to - from, 1, 0.8, 0x6a6e74);
    }
  }
  // 墩柱：每 110 一支，站在大道分隔島上
  for (let u = from + 40; u < to; u += 110) {
    const [x, z] = at(u);
    if (trackDistance(track, x, z).d < half + 40) continue;
    beam.box(x, 0, z, 9, deck - 14, 9, 0xbcb8b0);
    beam.box(x, deck - 14, z, 14, 7, W - 6, 0xbcb8b0, Math.cos(GRID.angle), Math.sin(GRID.angle));
  }
  // 梁下緣一條淡藍色的燈
  for (const s of [-1, 1]) {
    const [x, z] = at((from + to) / 2, s * (W / 2 + 0.3));
    site.glow.box(x, deck - 7.5, z, to - from, 0.8, 0.6, 0x7ab8ff);
  }
  // 車站：架在梁上的玻璃量體與弧形頂棚，兩端樓梯下到人行道
  const [su, sv] = [station, v];
  site.mass(su, sv, 260, 64, deck - 16, 44, 'box', 0, { floor: 22, bay: 12, seed: 0.55, lit: 0.95, tint: 3, base: deck - 16, color: 0xd0d4d8 });
  site.mass(su, sv, 270, 72, deck + 28, 16, 'vault', 0, { floor: 30, bay: 14, seed: 0.2, lit: 0.1, tint: 3, color: 0xe0e4e8 });
  for (const e of [-1, 1]) {
    for (const s of [-1, 1]) {
      const [x, z] = toWorld(su + e * 150, sv + s * 52);
      site.concrete.box(x, 0, z, 40, deck - 16, 14, 0xb8b4ac, Math.cos(GRID.angle), Math.sin(GRID.angle));
    }
  }
  const sign = wordTexture(ctx.THREE, 512, 128, '城心站 City Center', { back: '#0b3a6a', front: '#ffffff', size: 54 });
  if (sign) {
    for (const s of [-1, 1]) {
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(64, 16), new THREE.MeshBasicMaterial({ map: sign, toneMapped: false }));
      const [x, z] = toWorld(su, sv + s * 33);
      plate.position.set(x, deck + 20, z);
      plate.rotation.y = -GRID.angle + (s > 0 ? 0 : Math.PI);
      group.add(plate);
    }
  }
  const rail = beam.mesh(group, surface(ctx, 'concrete'), 'metro', true);
  rail.receiveShadow = true;

  // 列車：4 節，白色車身、藍色腰帶、亮著的車窗
  const body = new Mesher(THREE, 0.6);
  const lit = new Mesher(THREE);
  for (let k = 0; k < 4; k++) {
    const x = -k * 62;
    body.box(x, 0, 0, 60, 17, 14, 0xe8eaec, 1, 0, true);
    body.box(x, 4, 0, 60.2, 1.6, 14.2, 0x2a6ac8, 1, 0);
    for (const s of [-1, 1]) lit.box(x, 8, s * 7.05, 54, 6, 0.2, 0xfff4dc, 1, 0);
  }
  lit.box(29, 3, -4, 2.2, 2, 3, 0xffffff, 1, 0);
  lit.box(29, 3, 4, 2.2, 2, 3, 0xffffff, 1, 0);
  const trainBody = body.geometry();
  const trainLit = lit.geometry();
  const len = to - from;
  const cycle = len / METRO.speed + METRO.dwell;
  const stopAt = station - from;
  const along = (t) => {
    const k = ((t % cycle) + cycle) % cycle;
    const arrive = stopAt / METRO.speed;
    if (k < arrive) return k * METRO.speed;
    if (k < arrive + METRO.dwell) return stopAt;
    return stopAt + (k - arrive - METRO.dwell) * METRO.speed;
  };
  const trains = [1, -1].map((dir) => {
    const g = new THREE.Group();
    g.name = 'metro-trains';
    g.add(new THREE.Mesh(trainBody, surface(ctx, 'painted')));
    g.add(new THREE.Mesh(trainLit, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })));
    group.add(g);
    return { g, dir };
  });
  tick.push((t) => {
    for (const { g, dir } of trains) {
      const s = along(t + (dir > 0 ? 0 : cycle * 0.5));
      const u = dir > 0 ? from + s : to - s;
      const [x, z] = at(u, dir * -7);
      g.position.set(x, deck + 0.5, z);
      g.rotation.y = -GRID.angle + (dir > 0 ? 0 : Math.PI);
    }
  });
}

/** 公園的水池：深色水面倒映天光，石砌池緣 */
function buildPond(ctx, site) {
  const { THREE, group, q } = ctx;
  const [x0, z0] = [520, 850];
  const [u, v] = toGrid(x0, z0);
  const n = 40;
  const pos = [];
  const idx = [];
  const A = 96;
  const B = 64;
  pos.push(x0, CURB + 0.5, z0);
  for (let k = 0; k <= n; k++) {
    const a = (k / n) * Math.PI * 2;
    const [x, z] = toWorld(u + Math.cos(a) * A, v + Math.sin(a) * B);
    pos.push(x, CURB + 0.5, z);
    if (k) idx.push(0, k + 1, k);
    site.concrete.box(x, 0, z, 16, CURB + 1.4, 8, 0x9a948a, Math.cos(a + Math.PI / 2 + GRID.angle), Math.sin(a + Math.PI / 2 + GRID.angle));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  if (geo.attributes.normal.getY(0) < 0) {
    for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
    geo.setIndex(idx);
    geo.computeVertexNormals();
  }
  const water = q.pbr ? new THREE.MeshStandardMaterial({ color: 0x0c1a2a, roughness: 0.06, metalness: 0.3 }) : new THREE.MeshLambertMaterial({ color: 0x14243a });
  const pond = new THREE.Mesh(geo, water);
  pond.name = 'pond';
  pond.receiveShadow = true;
  group.add(pond);
}

export function buildCity(ctx) {
  const { THREE, track, q, group } = ctx;
  const { half, landmarks } = trackInfo(track);
  const { pts } = track;
  const n = pts.length;
  ctx.spot = tex.softSpot(THREE, 64);
  const plan = cityPlan(track);
  const built = buildBuildings(ctx, plan, (site) => {
    buildHall(ctx, site, landmarks.find((m) => m.type === 'opera'));
    buildTower(ctx, site, landmarks.find((m) => m.type === 'tower'));
    buildMetro(ctx, site);
    buildPond(ctx, site);
  });
  const { lamps } = buildStreets(ctx, plan, built);
  buildWheel(ctx, landmarks.find((m) => m.type === 'wheel'));

  // 護欄在路面上灑出的淡淡光暈（護欄本身在 road.js）
  const cut = (i) => pts[i].wall && pts[(i + 1) % n].wall;
  barriers(track).forEach((wall, at) => {
    const side = at ? 1 : -1;
    const geo = ribbon(THREE, track, (i) => [[side * (wall[i] - 40), 0.8, 0], [side * wall[i], 0.8, 0.5]], { skip: cut });
    const { uv } = geo.attributes;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 0.5);
    const spill = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: at ? 0xffc890 : 0x9fd4ff, map: tex.softSpot(THREE, 64, true), transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    spill.renderOrder = 2;
    group.add(spill);
  });

  // 賽道旁的路燈（高架上的裝在護牆上）＋街道的路燈，用同一組模型
  const all = lamps.map((l) => ({ ...l, color: rand(Math.round(l.x * 7 + l.z), 901) < 0.6 ? 0xdfe8ff : 0xffc98a }));
  for (let i = 0, k = 0; i < n; i += 14, k++) {
    const side = k % 2 ? 1 : -1;
    const p = pts[i];
    const x = p.x + p.nx * side * (half + 33);
    const y = p.y + p.ny * side * (half + 33);
    if (p.tunnel || (!p.bridge && trackDistance(track, x, y).d < half + 31)) continue;
    const reach = p.bridge ? half + 5 : half + 33;
    all.push({ x: p.x + p.nx * side * reach, z: p.y + p.ny * side * reach, y: p.z, rot: Math.atan2(p.ny * side, -p.nx * side), color: 0xdfe8ff });
    // 高架有坡度：光池跟著路面傾斜，才不會一半插進柏油
    const [a, b] = [pts[(i - 2 + n) % n], pts[(i + 2) % n]];
    if (p.bridge) all[all.length - 1].road = { x: p.x + p.nx * side * (half - 62), y: p.y + p.ny * side * (half - 62), h: p.z + 1.6, rot: -p.angle, tilt: Math.atan2(b.z - a.z, Math.hypot(b.x - a.x, b.y - a.y)) };
  }
  const list = all.map((l) => ({ x: l.x, y: l.z, h: l.y, rot: l.rot, color: l.color, road: l.road }));
  group.add(instances(THREE, lampGeo(THREE), surface(ctx, 'metal'), list, { name: 'lamps' }));
  group.add(instances(THREE, lampHeadGeo(THREE), glowing(THREE, { color: 0xffffff }), list, { color: (l) => l.color, shadow: false, name: 'lamp-heads' }));
  // 燈下的光池（含騎樓、工地、地標的燈）
  const head = (l) => [l.x + Math.cos(l.rot) * 24, l.y - Math.sin(l.rot) * 24];
  const pools = [
    ...list.map((l) => {
      if (l.road) return { ...l.road, size: 124, color: l.color };
      const [x, z] = head(l);
      return { x, y: z, h: l.h + 2, size: 150, color: l.color };
    }),
    ...built.pools.map((p) => ({ x: p.x, y: p.z, h: p.y ?? CURB + 0.4, size: p.size, color: p.color })),
  ];
  const glow = { map: ctx.spot, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false };
  const discs = instances(THREE, new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ ...glow, opacity: 0.32 }), pools, { color: (l) => l.color, shadow: false, name: 'pools' });
  discs.renderOrder = 2;
  group.add(discs);
  const halo = new THREE.BufferGeometry();
  halo.setAttribute('position', new THREE.Float32BufferAttribute(list.flatMap((l) => {
    const [x, z] = head(l);
    return [x, l.h + 71, z];
  }), 3));
  halo.setAttribute('color', new THREE.Float32BufferAttribute(list.flatMap((l) => new THREE.Color(l.color).multiplyScalar(0.6).toArray()), 3));
  group.add(new THREE.Points(halo, new THREE.PointsMaterial({ ...glow, size: q.pbr ? 30 : 24, vertexColors: true, sizeAttenuation: true })));

  buildFireworks(ctx, [[600, -260, 520], [1700, -340, 560], [2700, -240, 520], [3560, 700, 540], [-320, 900, 520], [1500, 2120, 540]]);
}
