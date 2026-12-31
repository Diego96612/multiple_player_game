// 峽谷「裂谷峭壁」的地標與裝飾：瀑布、廢棄礦坑的軌道與木棧台、吊橋、岩拱、谷底營地、坡腳落石、盤旋的老鷹
import { WATER_LEVEL, fbm, groundHeight, lerp, rand, scatter, strataColor, trackInfo } from './terrain.js';
import * as tex from './textures.js';
import { mergeParts } from './models.js';
import { animate, glowing, instances, paint, pick } from './parts.js';
import { material } from './materials.js';
import { object, place } from './kit.js';
import { sceneryKit } from './scenery-models.js';
import { buildValleyScape } from './valley-scape.js';
import { HOUSE_LOOKS, installHouseMaterials } from './house-materials.js';

const sRGB = (THREE, [r, g, b]) => new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);

/** 加一個網格到場景，預設會投影也會接收陰影 */
function put(ctx, geo, mat, name, shadow = true) {
  const m = new ctx.THREE.Mesh(geo, mat);
  m.name = name;
  m.castShadow = shadow;
  m.receiveShadow = true;
  ctx.group.add(m);
  return m;
}

/** Blender 建好的模組（tools/blender/valley.py）：高畫質用精緻版，其餘用 -low 版；沒載到時回傳 null，呼叫端改用程式版 */
function models(ctx, names) {
  const suffix = ctx.q.crowd === 1 ? '' : '-low';
  const out = {};
  for (const name of names) {
    out[name] = sceneryKit(ctx.THREE, name + suffix);
    if (!out[name]) return null;
  }
  return out;
}

/** Blender 版的岩石只烘了遮蔽（白色）：依每個頂點的世界高度乘上岩層顏色，和旁邊岩壁用同一套 strataColor；其他材質原樣共用 */
function strataTinted(THREE, kit, [x0, h0, y0], angle) {
  const out = {};
  const v = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  for (const [key, g] of Object.entries(kit.geometries())) {
    if (key !== 'rock') {
      out[key] = g;
      continue;
    }
    const geo = g.clone();
    const p = geo.attributes.position;
    const col = geo.attributes.color;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyAxisAngle(up, -angle);
      const c = sRGB(THREE, strataColor(x0 + v.x, y0 + v.z, h0 + v.y));
      col.setXYZ(i, col.getX(i) * c.r, col.getY(i) * c.g, col.getZ(i) * c.b);
    }
    out[key] = geo;
  }
  return { geometries: () => out };
}

/** Blender 版坑口的位置：往外移到岩壁腳下（原本的 -58 在岩面裡面，地形會蓋住坑道），坑道內部在岩面前方，後面的土石坡接進岩壁 */
const PORTAL = -30;
/** 礦場軌道的折點（以礦場地標為原點，dy 朝外） */
// 終點原本在 [330, 22]，平台一角會插進坡面，往外移到 [320, 34]（四周地面都比板面低 24 以上）
const RAIL = [[0, -10], [40, 18], [130, 24], [250, 26], [320, 34]];
/** 營地各物件的位置（以營地地標為原點） */
// 帆布曬褪、洗舊的顏色：褪色的赭黃、灰藍綠、舊芥末黃（原本是飽和的橘、藍綠、黃，像塑膠）
const TENTS = [[-30, -14, 0.4, 0xc58a52], [4, -34, -0.3, 0x5f8890], [30, -6, 1.2, 0xb8a85a]];
const FIRE = [2, 10];
const BENCHES = [[-14, 16, 0.2], [16, 20, -0.5], [2, 30, 1.4]];
const CANOES = [[-40, -80, 0.3], [-24, -86, 0.5]];
const GEAR = [[-14, -36, 0.5], [20, -22, -1.1]];
const BRIDGE = [[3800, 2200], [3800, 2636]];
const HEADFRAME = [45, 0];

/** 點到線段的距離 */
function toSegment(x, y, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - ax - dx * t, y - ay - dy * t);
}

const keepCache = new WeakMap();
/**
 * 裂谷峭壁上要空出來、不長草木的地方：鐵軌沿線、坑口、卸礦平台、井架、帳篷、營火與長椅、獨木舟、吊橋兩頭。
 * 給 foliage.js 用，其他賽道一律回傳 false
 */
export function valleyKeepOut(track, x, y) {
  if (track.theme?.deco !== 'valley') return false;
  let zones = keepCache.get(track);
  if (!zones) {
    const marks = trackInfo(track).landmarks;
    const mine = marks.find((m) => m.type === 'mine');
    const camp = marks.find((m) => m.type === 'camp');
    const segs = [];
    const circles = [];
    if (mine) {
      const [c, s] = [Math.cos(mine.angle), Math.sin(mine.angle)];
      const at = (dx, dy) => [mine.x + c * dx - s * dy, mine.y + s * dx + c * dy];
      const rail = [[0, PORTAL + 2], ...RAIL].map(([dx, dy]) => at(dx, dy));
      for (let i = 0; i < rail.length - 1; i++) segs.push([rail[i], rail[i + 1], 14]);
      circles.push([...at(0, PORTAL), 46], [...rail[rail.length - 1], 36], [...at(...HEADFRAME), 26]);
    }
    if (camp) {
      const at = (dx, dy) => [camp.x + dx, camp.y + dy];
      for (const [dx, dy] of TENTS) circles.push([...at(dx, dy), 19]);
      circles.push([...at(...FIRE), 14]);
      for (const [dx, dy] of BENCHES) circles.push([...at(FIRE[0] + dx, FIRE[1] + dy), 12]);
      for (const [dx, dy] of CANOES) circles.push([...at(dx, dy), 18]);
      for (const [dx, dy] of GEAR) circles.push([...at(dx, dy), 10]);
    }
    for (const end of BRIDGE) circles.push([...end, 26]);
    segs.push([BRIDGE[0], BRIDGE[1], 12]);
    zones = { segs, circles };
    keepCache.set(track, zones);
  }
  return zones.circles.some(([cx, cy, r]) => Math.hypot(x - cx, y - cy) < r) || zones.segs.some(([a, b, r]) => toSegment(x, y, a, b) < r);
}

/** 一段鐵軌、一榀木架這類沿路重複的模組：鐵軌每段長 12，木架每節高 12 */
const SPAN = 12;
const BAY = 12;

/** 木棧台的一榀木架：帽樑放在 top，下面一節一節疊到地面以下 */
function bent(list, x, y, top, ground, rot) {
  list.top.push({ x, y, h: top, rot });
  for (let h = top - 5.2; h > ground - 2; h -= BAY) list.bay.push({ x, y, h, rot });
}

/** 平面上從 a 走到 b 的位置與方向 */
function walk([x0, y0], [x1, y1]) {
  const len = Math.hypot(x1 - x0, y1 - y0);
  return { len, dx: (x1 - x0) / len, dy: (y1 - y0) / len, at: (d) => [x0 + ((x1 - x0) * d) / len, y0 + ((y1 - y0) * d) / len] };
}

/**
 * 順著岩壁流下來的瀑布：一片貼著岩面的水幕，水紋往下流，底下有水花和水霧
 * top 是崖頂、foot 是落進河裡的地方
 */
function waterfall(ctx, top, foot, width) {
  const { THREE, track, clock, group, tick } = ctx;
  const path = walk(top, foot);
  const steps = Math.ceil(path.len / 8);
  const pos = [];
  const uv = [];
  const idx = [];
  let drop = 0;
  let prev = null;
  for (let i = 0; i <= steps; i++) {
    const [x, y] = path.at((i / steps) * path.len);
    const h = Math.max(WATER_LEVEL + 0.4, groundHeight(track, x, y) + 4);
    if (prev != null) drop += Math.hypot(path.len / steps, h - prev);
    prev = h;
    const spread = width * (0.5 + (i / steps) * 0.35);
    for (const side of [-1, 1]) {
      pos.push(x - path.dy * side * spread, h, y + path.dx * side * spread);
      uv.push((side + 1) / 2, drop / 70);
    }
    if (i < steps) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // 一條一條長短不一的水紋
  const map = paint(THREE, 64, 128, (x, y) => {
    const lane = rand(x, 821);
    const v = 0.6 + lane * 0.25 + rand(x * 128 + Math.floor(y / (3 + lane * 6)), 822) * 0.18;
    return [220 * v, 238 * v, 246 * v, 150 + lane * 105];
  });
  const mat = new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, transparent: true, depthWrite: false });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = clock;
    shader.fragmentShader = `uniform float uTime;\n${shader.fragmentShader}`.replace('#include <map_fragment>', `
      vec4 fall = texture2D( map, vec2( vMapUv.x * 1.6, vMapUv.y - uTime * 1.1 ) );
      fall *= texture2D( map, vec2( vMapUv.x * 0.7 + 0.3, vMapUv.y * 0.6 - uTime * 0.7 ) ) * 1.3;
      diffuseColor *= fall;
      diffuseColor.a *= smoothstep( 0.0, 0.18, vMapUv.x ) * smoothstep( 1.0, 0.82, vMapUv.x );`);
  };
  mat.customProgramCacheKey = () => 'canyon-falls';
  const sheet = put(ctx, geo, mat, 'waterfall', false);
  sheet.renderOrder = 2;
  // 落水處：白色水花和慢慢飄起的水霧
  const [fx, fy] = foot;
  const base = Math.max(WATER_LEVEL, prev - 3);
  const foam = Array.from({ length: 14 }, (_, i) => ({ x: fx + (rand(i, 823) - 0.5) * width * 1.6, y: fy + (rand(i, 824) - 0.3) * width, h: base, size: 4 + rand(i, 825) * 7, wide: 1.6 }));
  group.add(instances(THREE, new THREE.IcosahedronGeometry(1, 1).scale(1, 0.45, 1), new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 }), foam, { shadow: false, name: 'falls-foam' }));
  const count = 60;
  const mist = new Float32Array(count * 3);
  const seeds = Array.from({ length: count }, (_, i) => [fx + (rand(i, 826) - 0.5) * width * 1.8, fy + (rand(i, 827) - 0.5) * width, rand(i, 828)]);
  const cloud = new THREE.BufferGeometry();
  cloud.setAttribute('position', new THREE.BufferAttribute(mist, 3));
  const spray = new THREE.Points(cloud, new THREE.PointsMaterial({ color: 0xffffff, map: tex.softSpot(THREE, 32), size: 26, transparent: true, opacity: 0.32, depthWrite: false }));
  spray.frustumCulled = false;
  spray.name = 'falls-mist';
  group.add(spray);
  tick.push((t) => {
    seeds.forEach(([x, y, k], i) => {
      const life = (t * 0.25 + k) % 1;
      mist.set([x + Math.sin(t + i) * 4, base + life * 34, y + Math.cos(t * 0.7 + i) * 4], i * 3);
    });
    cloud.attributes.position.needsUpdate = true;
  });
}

/** 廢棄礦坑：岩壁上用原木撐住的坑口、一路延伸到木棧台上的軌道和翻倒的礦車 */
function buildMine(ctx, m) {
  const kits = models(ctx, ['mine-portal', 'trestle-top', 'trestle-bay', 'track-span', 'tipple', 'headframe', 'ore-cart', 'ore-cart-full']);
  if (kits) {
    mineModels(ctx, m, kits);
    return;
  }
  const { THREE, track } = ctx;
  const timber = [];
  const iron = [];
  // 坑口：兩根立柱、一根橫樑，頂上鋪木板，裡面是看不到底的黑洞
  const turn = [0, -m.angle, 0];
  const at = (dx, dy, h) => [m.x + Math.cos(m.angle) * dx - Math.sin(m.angle) * dy, m.z + h, m.y + Math.sin(m.angle) * dx + Math.cos(m.angle) * dy];
  const back = -58;
  for (const dx of [-17, 17]) timber.push({ geo: new THREE.BoxGeometry(4.2, 34, 4.2), at: at(dx, back, 17), rot: turn, color: 0x6b4c34 });
  timber.push({ geo: new THREE.BoxGeometry(46, 4.6, 5), at: at(0, back, 35), rot: turn, color: 0x5e422c });
  for (let k = 0; k < 6; k++) timber.push({ geo: new THREE.BoxGeometry(5.6, 1.4, 16), at: at(-14 + k * 5.6, back - 6, 38), rot: [0, -m.angle, (rand(k, 701) - 0.5) * 0.12], color: pick([0x7a5a3e, 0x6b4c34, 0x84644a], rand(k, 702)) });
  put(ctx, new THREE.BoxGeometry(32, 32, 30).translate(0, 16, -15), new THREE.MeshBasicMaterial({ color: 0x070504 }), 'mine-shaft', false).position.set(...at(0, back + 1, 0));
  // 軌道：從坑口往外，接上架在谷地上的木棧台
  const rail = [[0, back + 2], [0, -10], [40, 18], [130, 24], [250, 26], [330, 22]].map(([dx, dy]) => [m.x + Math.cos(m.angle) * dx - Math.sin(m.angle) * dy, m.y + Math.sin(m.angle) * dx + Math.cos(m.angle) * dy]);
  const deck = m.z + 2;
  const sleepers = [];
  for (let s = 0; s < rail.length - 1; s++) {
    const path = walk(rail[s], rail[s + 1]);
    const yaw = -Math.atan2(path.dy, path.dx);
    for (let d = 0; d < path.len; d += 6) {
      const [x, y] = path.at(d);
      const ground = groundHeight(track, x, y);
      sleepers.push({ x, y, h: deck, rot: yaw });
      // 地面低下去的地方用木架撐起來
      if (ground < deck - 4 && Math.round(d / 6) % 4 === 0) {
        const tall = deck - ground + 3;
        for (const side of [-7, 7]) timber.push({ geo: new THREE.BoxGeometry(2.4, tall, 2.4), at: [x - path.dy * side, ground + tall / 2 - 3, y + path.dx * side], rot: [0, yaw, 0], color: 0x5e422c });
        timber.push({ geo: new THREE.BoxGeometry(2, Math.hypot(tall, 14), 1.4), at: [x, ground + tall / 2 - 3, y], rot: [Math.atan2(14, tall), yaw, 0, 'YXZ'], color: 0x55402a });
        timber.push({ geo: new THREE.BoxGeometry(2.6, 2.4, 18), at: [x, deck - 2, y], rot: [0, yaw, 0], color: 0x5e422c });
      }
    }
    for (const side of [-3.2, 3.2]) {
      const [ax, ay] = rail[s];
      const [bx, by] = rail[s + 1];
      iron.push({ geo: new THREE.BoxGeometry(path.len + 0.6, 0.9, 0.7), at: [(ax + bx) / 2 - path.dy * side, deck + 1.3, (ay + by) / 2 + path.dx * side], rot: [0, yaw, 0], color: 0x6a4a3a });
    }
  }
  // 木棧台：軌道盡頭的卸礦平台
  const [ex, ey] = rail[rail.length - 1];
  const yawEnd = -Math.atan2(rail[rail.length - 1][1] - rail[rail.length - 2][1], rail[rail.length - 1][0] - rail[rail.length - 2][0]);
  const ground = groundHeight(track, ex, ey);
  for (let k = 0; k < 9; k++) timber.push({ geo: new THREE.BoxGeometry(36, 1.4, 4.2), at: [ex, deck + 0.7, ey + (k - 4) * 4.4], rot: [0, yawEnd, 0], color: pick([0x7a5a3e, 0x6b4c34, 0x84644a], rand(k, 703)) });
  for (const [dx, dz] of [[-16, -18], [16, -18], [-16, 18], [16, 18]]) {
    const tall = deck - ground + 14;
    timber.push({ geo: new THREE.BoxGeometry(3, tall, 3), at: [ex + dx, ground + tall / 2 - 3, ey + dz], color: 0x5e422c });
  }
  timber.push({ geo: new THREE.BoxGeometry(36, 1.6, 1.6), at: [ex, deck + 10, ey - 18], color: 0x6b4c34 }, { geo: new THREE.BoxGeometry(36, 1.6, 1.6), at: [ex, deck + 10, ey + 18], color: 0x6b4c34 });
  put(ctx, mergeParts(THREE, timber), material(ctx, 'wood'), 'trestle');
  put(ctx, mergeParts(THREE, iron), material(ctx, 'metal', { roughness: 0.75, metalness: 0.6 }), 'rails');
  ctx.group.add(instances(THREE, new THREE.BoxGeometry(2.4, 1.2, 11).translate(0, 0.6, 0), material(ctx, 'wood'), sleepers, { name: 'sleepers', color: (s, i) => pick([0xffffff, 0xd8c8b8, 0xb8a898], rand(i, 704)) }));
  // 生鏽的礦車：一台停在軌道上、一台翻倒在棧台邊
  const cart = mergeParts(THREE, [
    { geo: new THREE.CylinderGeometry(7, 5, 7, 4, 1, true).rotateY(Math.PI / 4).scale(1.3, 1, 0.9), at: [0, 7, 0], color: 0x8a4a2e },
    { geo: new THREE.BoxGeometry(12, 1, 8), at: [0, 3.6, 0], color: 0x5a3a28 },
    ...[-4.5, 4.5].flatMap((x) => [-3.4, 3.4].map((z) => ({ geo: new THREE.CylinderGeometry(1.8, 1.8, 0.8, 10).rotateX(Math.PI / 2), at: [x, 2, z], color: 0x3a302a }))),
  ]);
  const [cx, cy] = rail[2];
  ctx.group.add(instances(THREE, cart, material(ctx, 'metal', { roughness: 0.85, metalness: 0.4 }), [
    { x: cx, y: cy, h: deck + 1, rot: yawEnd },
    { x: ex + 6, y: ey + 24, h: ground, rot: 0.6, tiltX: 1.5 },
  ], { name: 'ore-carts' }));
}

/** 礦場的 Blender 版：坑口、沿線的鐵軌模組、地面低下去處的木架、卸礦平台、井架與礦車 */
function mineModels(ctx, m, kits) {
  const { track } = ctx;
  const [c, s] = [Math.cos(m.angle), Math.sin(m.angle)];
  const local = (dx, dy) => [m.x + c * dx - s * dy, m.y + s * dx + c * dy];
  const deck = m.z + 2;
  // 坑口：正面朝軌道出來的方向，土石坡依高度上岩層色
  const [px, py] = local(0, PORTAL);
  const portal = object(ctx, strataTinted(ctx.THREE, kits['mine-portal'], [px, m.z, py], m.angle), 'mine-portal');
  portal.position.set(px, m.z, py);
  portal.rotation.y = -m.angle;
  const rail = [[0, PORTAL + 2], ...RAIL].map(([dx, dy]) => local(dx, dy));
  const spans = [];
  const bents = { top: [], bay: [] };
  for (let k = 0; k < rail.length - 1; k++) {
    const path = walk(rail[k], rail[k + 1]);
    const yaw = -Math.atan2(path.dy, path.dx);
    const n = Math.ceil(path.len / SPAN);
    for (let i = 0; i < n; i++) {
      // 最後一段往回收，不超出折點
      const [x, y] = path.at(Math.min(i * SPAN + SPAN / 2, path.len - SPAN / 2));
      spans.push({ x, y, h: deck, rot: yaw });
    }
    for (let d = SPAN; d < path.len; d += SPAN * 2) {
      const [x, y] = path.at(d);
      const ground = groundHeight(track, x, y);
      if (ground < deck - 4) bent(bents, x, y, deck, ground, yaw);
    }
  }
  // 軌道盡頭的卸礦平台，四角各一榀木架撐到地面
  const [ex, ey] = rail[rail.length - 1];
  const yawEnd = -Math.atan2(ey - rail[rail.length - 2][1], ex - rail[rail.length - 2][0]);
  const tipple = object(ctx, kits.tipple, 'tipple');
  tipple.position.set(ex, deck, ey);
  tipple.rotation.y = yawEnd;
  const [ce, se] = [Math.cos(yawEnd), Math.sin(yawEnd)];
  for (const dx of [-16, 0, 16]) {
    const x = ex + ce * dx;
    const y = ey - se * dx;
    bent(bents, x, y, deck - 2.6, Math.min(groundHeight(track, x, y), ...[-12, 12].map((dz) => groundHeight(track, x + se * dz, y + ce * dz))), yawEnd);
  }
  place(ctx, kits['track-span'], spans, { name: 'rails' });
  place(ctx, kits['trestle-top'], bents.top, { name: 'trestle' });
  place(ctx, kits['trestle-bay'], bents.bay, { name: 'trestle' });
  // 井架：坑口東側、軌道和土石坡之間（位置用 groundHeight 與軌道距離查過，不碰軌道也不進岩壁）
  // 斜腿和捲揚機房朝岩壁那邊（本地 -x 轉到 -dy），立柱四角取最低的地面，不會有腳懸空
  const [hx, hy] = local(...HEADFRAME);
  const frame = object(ctx, kits.headframe, 'headframe');
  frame.position.set(hx, Math.min(...[[-7, -7], [7, -7], [-7, 7], [7, 7]].map(([a, b]) => groundHeight(track, hx + a, hy + b))) - 1, hy);
  frame.rotation.y = -m.angle - Math.PI / 2;
  // 礦車：一台滿載停在軌道上、一台空車停在坑口、一台翻倒在平台下
  const ground = groundHeight(track, ex, ey);
  const [cx, cy] = rail[2];
  const [ox, oy] = rail[1];
  place(ctx, kits['ore-cart-full'], [{ x: cx, y: cy, h: deck + 2.1, rot: -Math.atan2(rail[3][1] - cy, rail[3][0] - cx) }], { name: 'ore-carts' });
  place(ctx, kits['ore-cart'], [
    { x: ox, y: oy - 8, h: deck + 2.1, rot: Math.PI / 2 - m.angle },
    { x: ex + 6, y: ey + 30, h: ground + 3, rot: 0.6, tilt: 1.4 },
  ], { name: 'ore-carts' });
}

/** 跨河的人行吊橋：兩端原木塔、木板橋面垂成弧形、兩側繩索扶手 */
function buildFootbridge(ctx, a, b) {
  const { THREE, track } = ctx;
  const path = walk(a, b);
  const yaw = -Math.atan2(path.dy, path.dx);
  const ha = groundHeight(track, ...a) + 2;
  const hb = groundHeight(track, ...b) + 2;
  const sag = (d) => lerp(ha, hb, d / path.len) - Math.sin((d / path.len) * Math.PI) * 9;
  const kits = models(ctx, ['footbridge-tower', 'footbridge-plank0', 'footbridge-plank1', 'footbridge-plank2']);
  if (kits) {
    footbridgeModels(ctx, kits, path, yaw, ha, hb, sag);
    return;
  }
  const wood = [];
  const rope = [];
  for (let d = 0; d <= path.len; d += 3.2) {
    const [x, y] = path.at(d);
    wood.push({ geo: new THREE.BoxGeometry(2.6, 0.7, 12), at: [x, sag(d), y], rot: [0, yaw, (rand(Math.round(d), 711) - 0.5) * 0.06], color: pick([0x8a6a4a, 0x7a5a3e, 0x6b4c34], rand(Math.round(d), 712)) });
  }
  const segs = 24;
  for (const side of [-6.5, 6.5]) {
    for (const lift of [0, 9]) {
      for (let k = 0; k < segs; k++) {
        const d0 = (k / segs) * path.len;
        const d1 = ((k + 1) / segs) * path.len;
        const p0 = new THREE.Vector3(...path.at(d0).map((v, i) => v + (i ? path.dx : -path.dy) * side), 0);
        const p1 = new THREE.Vector3(...path.at(d1).map((v, i) => v + (i ? path.dx : -path.dy) * side), 0);
        const a3 = new THREE.Vector3(p0.x, sag(d0) + lift + (lift ? 2 : 0.4), p0.y);
        const b3 = new THREE.Vector3(p1.x, sag(d1) + lift + (lift ? 2 : 0.4), p1.y);
        const dir = b3.clone().sub(a3);
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
        const e = new THREE.Euler().setFromQuaternion(q);
        rope.push({ geo: new THREE.CylinderGeometry(0.35, 0.35, dir.length() + 0.3, 4), at: a3.clone().add(b3).multiplyScalar(0.5).toArray(), rot: [e.x, e.y, e.z], color: 0xb8a078 });
        if (lift && k % 2 === 0) rope.push({ geo: new THREE.CylinderGeometry(0.2, 0.2, 9, 3), at: [a3.x, a3.y - 5, a3.z], color: 0xb8a078 });
      }
    }
  }
  for (const [end, h] of [[a, ha], [b, hb]]) {
    for (const side of [-7.5, 7.5]) {
      const [x, y] = end;
      wood.push({ geo: new THREE.CylinderGeometry(1.3, 1.6, 22, 7), at: [x - path.dy * side, h + 8, y + path.dx * side], color: 0x5e422c });
    }
    wood.push({ geo: new THREE.CylinderGeometry(1, 1, 17, 6), at: [end[0], h + 18, end[1]], rot: [0, yaw, Math.PI / 2], color: 0x5e422c });
  }
  put(ctx, mergeParts(THREE, wood), material(ctx, 'wood'), 'footbridge');
  put(ctx, mergeParts(THREE, rope), material(ctx, 'smooth'), 'footbridge-ropes', false);
}

/**
 * 吊橋的 Blender 版：兩端原木門形塔、三款橋板輪流鋪；繩索照真的吊橋：
 * 主繩從塔頂垂下、扶手繩在主繩下方、底繩托住橋板兩端，中間用 V 形吊索把三條繩子連起來
 */
function footbridgeModels(ctx, kits, path, yaw, ha, hb, sag) {
  const { THREE } = ctx;
  const [ax, ay] = path.at(0);
  const [bx, by] = path.at(path.len);
  for (const [x, y, h, turn] of [[ax, ay, ha, 0], [bx, by, hb, Math.PI]]) {
    const t = object(ctx, kits['footbridge-tower'], 'footbridge');
    t.position.set(x, h - 2, y);
    t.rotation.y = yaw + turn;
  }
  const planks = [[], [], []];
  const start = 10;
  const steps = Math.floor((path.len - start * 2) / 3.2);
  for (let i = 0; i <= steps; i++) {
    const d = start + i * 3.2;
    const [x, y] = path.at(d);
    planks[Math.floor(rand(i, 713) * 2.6) % 3].push({ x, y, h: sag(d) - 0.35, rot: yaw, tilt: (rand(i, 711) - 0.5) * 0.04 });
  }
  planks.forEach((list, k) => place(ctx, kits[`footbridge-plank${k}`], list, { name: 'footbridge-planks' }));
  // 三條繩子的高度（d 是沿橋的距離）
  const t = path.len;
  const main = (d) => lerp(ha, hb, d / t) + 18.6 - Math.sin((d / t) * Math.PI) * 18;
  const rail = (d) => sag(d) + 8.5;
  const foot = (d) => sag(d) - 0.2;
  const rope = [];
  const pt = (d, side, h) => {
    const [x, y] = path.at(d);
    return new THREE.Vector3(x - path.dy * side, h, y + path.dx * side);
  };
  const line = (p, q, r) => {
    const dir = q.clone().sub(p);
    const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()));
    rope.push({ geo: new THREE.CylinderGeometry(r, r, dir.length() + r, 8), at: p.clone().add(q).multiplyScalar(0.5).toArray(), rot: [e.x, e.y, e.z], color: 0xb8a078 });
  };
  const segs = 28;
  for (const side of [-1, 1]) {
    for (let k = 0; k < segs; k++) {
      const d0 = (k / segs) * t;
      const d1 = ((k + 1) / segs) * t;
      const inset = (d) => Math.min(1, Math.min(d, t - d) / start);
      line(pt(d0, side * 7.4, main(d0)), pt(d1, side * 7.4, main(d1)), 0.5);
      line(pt(d0, side * lerp(7.2, 6.2, inset(d0)), rail(d0)), pt(d1, side * lerp(7.2, 6.2, inset(d1)), rail(d1)), 0.32);
      line(pt(d0, side * lerp(7, 5.4, inset(d0)), foot(d0)), pt(d1, side * lerp(7, 5.4, inset(d1)), foot(d1)), 0.36);
    }
    // V 形吊索：主繩上一點往下分成兩條，接到底繩上前後兩處，中途綁在扶手繩上
    for (let d = start + 6; d < t - start - 4; d += 9.6) {
      const top = pt(d, side * 7.4, main(d));
      for (const off of [-3.2, 3.2]) {
        const low = pt(d + off, side * 5.4, foot(d + off));
        line(top, low, 0.18);
      }
    }
  }
  put(ctx, mergeParts(THREE, rope), material(ctx, 'smooth'), 'footbridge-ropes', false);
}

/** 天然岩拱：被風和水蝕穿的砂岩，拱腳粗、拱頂細，表面凹凸不平 */
function buildArch(ctx, m) {
  const { THREE } = ctx;
  const kits = models(ctx, ['rock-arch']);
  if (kits) {
    // Blender 版只烘了遮蔽（白色），這裡乘上岩層顏色，和旁邊岩壁用同一套 strataColor
    const arch = object(ctx, strataTinted(THREE, kits['rock-arch'], [m.x, m.z - 10, m.y], m.angle), 'rock-arch');
    arch.position.set(m.x, m.z - 10, m.y);
    arch.rotation.y = -m.angle;
    return;
  }
  const geo = new THREE.TorusGeometry(58, 16, 14, 40, Math.PI);
  const p = geo.attributes.position;
  const col = [];
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i);
    let y = p.getY(i);
    let z = p.getZ(i);
    // 拱腳往兩邊撐開、拱頂變薄
    const foot = 1 - y / 74;
    x *= 1 + foot * 0.35;
    z *= 0.8 + foot * 0.9;
    const n = fbm(x / 18 + 3, y / 18, 3, 731) - 0.5;
    x += n * 9;
    z += (fbm(y / 14, x / 14, 3, 732) - 0.5) * 10;
    y = y * 1.45 + n * 6;
    p.setXYZ(i, x, y, z);
    const c = sRGB(THREE, strataColor(m.x + x, m.y + z, m.z + y));
    col.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const arch = put(ctx, geo, material(ctx, 'rock'), 'rock-arch');
  arch.position.set(m.x, m.z - 10, m.y);
  arch.rotation.y = -m.angle;
}

/** 谷底營地：三頂帳篷、營火、原木長椅、岸邊的獨木舟 */
function buildCamp(ctx, m) {
  const { THREE, track, group, tick, clock } = ctx;
  const kits = models(ctx, ['camp-tent', 'campfire-ring', 'log-bench', 'canoe', 'camp-gear']);
  const tents = TENTS;
  const fx = m.x + FIRE[0];
  const fy = m.y + FIRE[1];
  const fh = groundHeight(track, fx, fy);
  const benches = BENCHES;
  const canoes = CANOES;
  const ground = (dx, dy) => groundHeight(track, m.x + dx, m.y + dy);
  if (kits) {
    // Blender 版：帆布帳（主色）、石圈營火和吊鍋、原木長椅、拉上岸的木造獨木舟、木箱提燈水桶斧頭
    place(ctx, kits['camp-tent'], tents.map(([dx, dy, rot, color]) => ({ x: m.x + dx, y: m.y + dy, h: ground(dx, dy) - 0.3, rot, color })), { tint: (p) => p.color, name: 'camp' });
    place(ctx, kits['campfire-ring'], [{ x: fx, y: fy, h: fh }], { name: 'camp' });
    place(ctx, kits['log-bench'], benches.map(([dx, dy, rot]) => ({ x: fx + dx, y: fy + dy, h: groundHeight(track, fx + dx, fy + dy) - 0.3, rot })), { name: 'camp' });
    place(ctx, kits['camp-gear'], GEAR.map(([dx, dy, rot]) => ({ x: m.x + dx, y: m.y + dy, h: ground(dx, dy) - 0.2, rot })), { name: 'camp' });
    place(ctx, kits.canoe, canoes.map(([dx, dy, rot]) => ({ x: m.x + dx, y: m.y + dy, h: ground(dx, dy) - 0.6, rot, tilt: 0.06 })), { tint: (_, i) => [0xc0482c, 0x2f6f8a][i], name: 'canoes' });
  } else {
    const parts = [];
    for (const [dx, dy, yaw, color] of tents) {
      const shape = new THREE.Shape([new THREE.Vector2(-9, 0), new THREE.Vector2(9, 0), new THREE.Vector2(0, 13)]);
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 22, bevelEnabled: false }).translate(0, 0, -11);
      parts.push({ geo, at: [m.x + dx, ground(dx, dy), m.y + dy], rot: [0, yaw, 0], color });
    }
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      parts.push({ geo: new THREE.DodecahedronGeometry(2, 0), at: [fx + Math.cos(a) * 6, fh + 0.8, fy + Math.sin(a) * 6], rot: [k, k, 0], color: 0x8a8278 });
    }
    for (let k = 0; k < 4; k++) parts.push({ geo: new THREE.CylinderGeometry(0.8, 0.8, 8, 6), at: [fx, fh + 1.6, fy], rot: [Math.PI / 2 - 0.3, (k / 4) * Math.PI, 0, 'YXZ'], color: 0x4a3424 });
    for (const [dx, dy, yaw] of benches) parts.push({ geo: new THREE.CylinderGeometry(2.2, 2.4, 18, 8), at: [fx + dx, fh + 2.2, fy + dy], rot: [0, yaw, Math.PI / 2], color: 0x6b4c34 });
    put(ctx, mergeParts(THREE, parts), material(ctx, 'plaster'), 'camp');
    // 兩艘拉上岸的獨木舟
    const canoe = new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(15, 3.2, 3.4);
    group.add(instances(THREE, canoe, material(ctx, 'painted'), canoes.map(([dx, dy, yaw]) => ({ x: m.x + dx, y: m.y + dy, h: ground(dx, dy) + 3, rot: yaw, tilt: Math.PI })), {
      name: 'canoes', color: (_, i) => [0xc0482c, 0x2f6f8a][i],
    }));
  }
  // 營火：跳動的火焰和照亮地面的光
  const flame = mergeParts(THREE, [0, 1, 2].map((k) => ({ geo: new THREE.ConeGeometry(2.6 - k * 0.5, 9 - k * 1.5, 6), at: [Math.cos(k * 2.1) * 1.4, 4.5, Math.sin(k * 2.1) * 1.4], color: [0xffb030, 0xff7a1a, 0xffe08a][k] })));
  const fire = put(ctx, flame, animate(glowing(THREE), clock, 'transformed.y *= 1.0 + sin( uTime * 13.0 + position.x * 2.0 ) * 0.14;\n  transformed.x += sin( uTime * 9.0 + position.y ) * 0.25;'), 'campfire', false);
  fire.position.set(fx, fh + 1, fy);
  const glow = put(ctx, new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tex.softSpot(THREE, 64), color: 0xff9a4a, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }), 'campfire-glow', false);
  glow.position.set(fx, fh + 0.6, fy);
  tick.push((t) => { glow.material.opacity = 0.34 + Math.sin(t * 11) * 0.05 + Math.sin(t * 7.3) * 0.04; });
}

/** 坡腳的落石堆：大小石塊堆在岩壁底下，顏色跟著岩層 */
function buildBoulders(ctx) {
  const { THREE, track, q, group } = ctx;
  const { half } = trackInfo(track);
  const spots = scatter(track, { seed: 740, count: q.crowd < 1 ? 2400 : 6000, clear: 40, test: (p) => p.d < half + 260 })
    .map((p) => {
      const h = groundHeight(track, p.x, p.y);
      const lean = Math.hypot(groundHeight(track, p.x + 6, p.y) - groundHeight(track, p.x - 6, p.y), groundHeight(track, p.x, p.y + 6) - groundHeight(track, p.x, p.y - 6));
      return { ...p, h, lean };
    })
    .filter((p) => p.lean > 3 && p.lean < 28 && !valleyKeepOut(track, p.x, p.y))
    .map((p) => {
      const size = 2.5 + p.k ** 3 * 13;
      const wide = 0.8 + rand(p.index + Math.round(p.x), 741) * 0.5;
      // 石塊貼著坡面：量一圈石塊底下的地面，最低的那一點決定石塊能抬多高，
      // 這樣陡坡或崖邊的石塊不會只靠中心一點撐著、另一側浮在半空
      const r = size * wide * 0.9;
      let low = p.h;
      for (let a = 0; a < 8; a++) low = Math.min(low, groundHeight(track, p.x + Math.cos(a * 0.785) * r, p.y + Math.sin(a * 0.785) * r));
      return { x: p.x, y: p.y, h: Math.min(p.h, low + size * 0.2) - 1.5, rot: p.k * 6.28, tiltX: (p.k - 0.5) * 0.6, size, wide, tone: strataColor(p.x, p.y, p.h + 40) };
    });
  const stone = new THREE.DodecahedronGeometry(1, 1);
  const sp = stone.attributes.position;
  for (let i = 0; i < sp.count; i++) {
    const k = 0.78 + rand(Math.round((sp.getX(i) + 2) * 31 + (sp.getY(i) + 2) * 57 + (sp.getZ(i) + 2) * 13), 742) * 0.35;
    sp.setXYZ(i, sp.getX(i) * k, sp.getY(i) * k * 0.7, sp.getZ(i) * k);
  }
  stone.computeVertexNormals();
  group.add(instances(THREE, mergeParts(THREE, [{ geo: stone }]), material(ctx, 'rock'), spots, { name: 'boulders', color: (p) => sRGB(THREE, p.tone).multiplyScalar(0.9) }));
}

/** 在峽谷上空盤旋的老鷹：翅膀在頂點程式裡拍動 */
function buildEagles(ctx) {
  const { THREE, tick, group, clock } = ctx;
  const bird = mergeParts(THREE, [
    { geo: new THREE.SphereGeometry(1, 8, 6), scale: [5, 1.4, 1.5], color: 0x4a3626 },
    { geo: new THREE.SphereGeometry(1, 6, 5), at: [5, 0.6, 0], scale: [1.4, 1.1, 1.1], color: 0xf2efe6 },
    { geo: new THREE.ConeGeometry(0.6, 1.6, 4), at: [6.6, 0.3, 0], rot: [0, 0, -Math.PI / 2], color: 0xe8b83a },
    { geo: new THREE.BoxGeometry(4.5, 0.3, 30), at: [0.6, 0.4, 0], color: 0x3a2a1e },
    { geo: new THREE.BoxGeometry(3, 0.3, 6), at: [-5.5, 0, 0], color: 0x4a3626 },
  ]);
  // 翅膀（離身體越遠）上下拍動；每隻節奏不同，偶爾滑翔
  const flap = `
    float wing = abs( position.z );
    float who = float( gl_InstanceID );
    float beat = sin( uTime * 5.0 + who * 1.9 ) * smoothstep( -0.2, 0.4, sin( uTime * 0.6 + who ) );
    transformed.y += beat * wing * 0.32 + wing * wing * 0.004;`;
  const eagles = instances(THREE, bird, animate(material(ctx, 'smooth', { own: true }), clock, flap), Array.from({ length: 5 }, () => ({ x: 0, y: 0 })), { shadow: false, name: 'eagles' });
  eagles.frustumCulled = false;
  group.add(eagles);
  const rings = [[3200, 1400, 420, 520], [4600, 1200, 300, 580], [1800, 1800, 360, 600], [4000, 2400, 260, 480], [2600, 800, 340, 650]];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  tick.push((t) => {
    rings.forEach(([cx, cy, r, high], i) => {
      const a = t * (0.09 + i * 0.012) + i * 1.3;
      v.set(cx + Math.cos(a) * r, high + Math.sin(t * 0.3 + i) * 20, cy + Math.sin(a) * r);
      // 沿著圓周飛，身體往圓心傾斜
      e.set(-0.35, -a - Math.PI / 2, 0, 'YXZ');
      eagles.setMatrixAt(i, m.compose(v, q.setFromEuler(e), one));
    });
    eagles.instanceMatrix.needsUpdate = true;
  });
}

export function buildValley(ctx) {
  if (ctx.mineOn) return; // 整張換成礦車遊樂園（mine-valley.js）
  const { track } = ctx;
  installHouseMaterials(ctx, HOUSE_LOOKS.valley); // 礦場與營地建築的照片材質（木料、浪板鐵皮、鏽鐵、毛石）
  const marks = trackInfo(track).landmarks;
  const mark = (type) => marks.find((m) => m.type === type);
  waterfall(ctx, [4200, 1810], [4200, 2320], 60);
  waterfall(ctx, [5200, 1860], [5200, 2340], 44);
  waterfall(ctx, [2500, 1870], [2500, 2120], 52);
  buildMine(ctx, mark('mine'));
  buildFootbridge(ctx, ...BRIDGE);
  buildArch(ctx, mark('arch'));
  buildCamp(ctx, mark('camp'));
  buildBoulders(ctx);
  buildEagles(ctx);
  buildValleyScape(ctx); // 遠景平頂台地、沿路的崖壁段與路邊岩柱
}
