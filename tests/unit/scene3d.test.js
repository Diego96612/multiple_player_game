// 3D 場景在 Node 裡只建場景樹，不需要顯示卡
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { createRace, makeRng, step, CONFIG, useItem } from '../../public/games/kart/engine.js';
import { viewFromRace } from '../../public/games/kart/net.js';
import { randomLoadout, PARTS, CHARACTERS } from '../../public/games/kart/loadout.js';
import { forgedGeometry } from '../../public/games/kart/forged.js';
import { DRUM_HITS, DRUM_LEFT_LAG } from '../../public/games/kart/kart-models.js';
import { surfaceHeight } from '../../public/games/kart/terrain.js';
import {
  cameraFor, createKartScene, createChaseCamera, updateChaseCamera, labelScale, to3d,
  tuneLevel, effectLevel, lowestLevel, isSoftwareRenderer, createResolutionTuner, maxPixelRatio, setupRenderer,
} from '../../public/games/kart/scene3d.js';

/** 一台車的擋風玻璃範圍（車子座標）：玻璃網格裡 x 在 1.5～11、高度 8.5 以上的頂點，取 x-y 平面的凸包再乘上左右寬度；網格裡其他的玻璃是引擎蓋、燈罩，不算 */
function windshieldOf(body) {
  const pos = forgedGeometry(THREE, 'high', `${body}-glass`).attributes.position;
  const pts = [];
  let halfWidth = 0;
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    if (x < 1.5 || x > 11 || y < 8.5) continue;
    pts.push([x, y]);
    halfWidth = Math.max(halfWidth, Math.abs(z));
  }
  assert.ok(pts.length > 8 && halfWidth > 5, `${body} 找得到擋風玻璃`);
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const out = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out.at(-2), out.at(-1), p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  const hull = [...half(pts), ...half([...pts].reverse())];
  return {
    halfWidth,
    hull,
    /** 點 (x, y, z) 在不在玻璃裡（凸包邊上也算） */
    has: (x, y, z) => Math.abs(z) <= halfWidth && hull.every((a, i) => cross(a, hull[(i + 1) % hull.length], [x, y]) >= -1e-9),
  };
}

const P = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `P${i + 1}`, color: '#ff0000' }));

test('座標轉換：2D 的 y 變成 3D 的 z', () => {
  assert.deepEqual(to3d(10, 20, 3), { x: 10, y: 3, z: 20 });
  assert.deepEqual(to3d(1, 2), { x: 1, y: 0, z: 2 });
});

test('update 會把車、道具箱、陷阱、電球放到正確位置', () => {
  const track = TRACKS[0];
  const race = createRace({ track, players: P(2), seed: 1 });
  for (let i = 0; i < CONFIG.countdown * 60 + 20; i++) step(race);
  const world = createKartScene(THREE, { track, players: P(2) });
  const k = race.karts[0];
  k.boostTime = 1;
  k.shieldTime = 1;
  k.drifting = 1;
  k.driftTime = 2;
  race.karts[1].spinTime = 0.5;
  race.karts[1].spinAngle = 2;
  race.karts[1].connected = false;
  race.boxes[0].active = false;
  race.traps.push({ kind: 'banana', x: 50, y: 60 });
  race.orbs.push({ kind: 'turtle', x: 70, y: 80 });
  world.update(viewFromRace(race), 1.5);

  const mesh = world.karts.get(1);
  assert.equal(mesh.position.x, k.x);
  assert.equal(mesh.position.z, k.y);
  assert.ok(Math.abs(mesh.rotation.y + k.angle) < 1e-9);
  assert.equal(mesh.userData.flame.visible, true);
  assert.equal(mesh.userData.shield.visible, true);
  const m2 = world.karts.get(2);
  assert.ok(Math.abs(m2.userData.body.rotation.y + 2) < 1e-9);
  assert.equal(m2.userData.paint.opacity, 0.45);

  // 香蕉皮平放在路面（InstancedMesh），位置對
  const { banana, boxes, turtle } = world.itemLayers;
  assert.equal(banana.count(), 1);
  const at = banana.at(0);
  assert.equal(at.x, 50);
  assert.equal(at.z, 60);
  assert.ok(Math.abs(at.y - surfaceHeight(track, 50, 60)) < 1, '香蕉皮要貼著路面');
  assert.equal(turtle.count(), 1);

  // 道具箱：被吃掉的不畫，其餘都畫
  assert.equal(boxes.count(), race.boxes.length - 1);
  assert.ok(boxes.group.visible);

  // 陷阱消失後就不畫，也不會一直增加
  race.traps.length = 0;
  race.orbs.length = 0;
  k.drifting = 0;
  world.update(viewFromRace(race), 2);
  assert.equal(banana.count(), 0);
  assert.equal(banana.group.visible, false);
  // 龜殼不會瞬間不見：在最後的位置翻滾彈開、縮小 0.4 秒才收掉
  assert.equal(turtle.count(), 1);
  world.update(viewFromRace(race), 2.5);
  assert.equal(turtle.count(), 0);
});

test('找不到的車 id 不會出錯', () => {
  const world = createKartScene(THREE, { track: TRACKS[2], players: P(1) });
  world.update({ karts: [{ id: 99, x: 0, y: 0, angle: 0 }], boxes: [], traps: [], orbs: [] }, 0);
  world.hideLabel(99);
  world.setLabelLayers(new Map([[1, 0]]));
});

test('每種道具和特效都畫得出來，結束後會收起來', () => {
  const track = TRACKS[1];
  const race = createRace({ track, players: P(6), seed: 1 });
  race.phase = 'race';
  const world = createKartScene(THREE, { track, players: P(6), quality: 'low' });
  const shown = () => {
    const seen = new Set();
    world.scene.traverse((o) => o.name && o.visible && seen.add(o.name));
    return seen;
  };
  const [a, b, c, , , f] = race.karts;
  race.traps.push({ kind: 'banana', x: 50, y: 60, z: 0 });
  race.orbs.push({ kind: 'turtle', x: 70, y: 80, z: 0 });
  race.coins[0].active = false;
  race.coins[0].fly = { id: 2, x: 90, y: 100, z: 0 };
  a.waveTime = 0.4;
  b.magnetTime = 2;
  c.shieldTime = 1;
  f.hop = 40;
  for (let i = 0; i < 20; i++) world.update(viewFromRace(race), i / 60);
  const on = shown();
  const all = ['trap-banana', 'fly-turtle', 'fly-coin', 'wave'];
  for (const name of [...all, 'coins']) assert.ok(on.has(name), `沒畫出 ${name}`);
  assert.equal(world.karts.get(3).userData.shield.visible, true, '護盾');

  race.traps = [];
  race.orbs = [];
  race.coins[0].fly = null;
  Object.assign(a, { waveTime: 0, magnetTime: 0 });
  b.magnetTime = 0;
  c.shieldTime = 0;
  f.hop = 0;
  for (let i = 0; i < 40; i++) world.update(viewFromRace(race), 1 + i / 60);
  const off = shown();
  for (const name of all) assert.ok(!off.has(name), `${name} 沒收起來`);
});

// 同上：賽道兩倍長之後上限從 52 萬放寬到 70 萬（森林S彎手機畫質實測約 60 萬）
test('50 台車加上角色和配備，手機畫質整個場景仍在 70 萬三角形以內', () => {
  const players = P(50).map((p, i) => ({ ...p, loadout: randomLoadout(makeRng(i + 1)) }));
  const world = createKartScene(THREE, { track: TRACKS[1], players, quality: 'low' });
  let sum = 0;
  world.scene.traverse((o) => {
    if (!o.geometry || o.isPoints || o.isLine) return;
    for (let q = o; q; q = q.parent) if (!q.visible) return;
    const g = o.geometry;
    sum += ((g.index ? g.index.count : g.attributes.position.count) / 3) * (o.isInstancedMesh ? o.count : 1);
  });
  assert.ok(sum < 700_000, `${sum}`);
});

test('手機上離太遠的車不畫名牌和影子，自己的名牌一直不顯示', () => {
  const world = createKartScene(THREE, { track: TRACKS[2], players: P(3), quality: 'low' });
  const label = () => ({ visible: true, userData: {} });
  [100, 400, 2000].forEach((x, i) => {
    const mesh = world.karts.get(i + 1);
    mesh.position.x = x;
    mesh.userData.label = label();
  });
  world.hideLabel(1);
  world.hideFar(0, 0, 900);
  const on = [1, 2, 3].map((id) => world.karts.get(id).userData);
  assert.deepEqual(on.map((u) => u.shadow.visible), [true, true, false]);
  assert.deepEqual(on.map((u) => u.label.visible), [false, true, false]);
});

test('300cc 的鏡頭拉得比較遠、看得比較廣', () => {
  assert.deepEqual(cameraFor(150), { fov: 0, view: {} });
  const fast = cameraFor(300);
  assert.ok(fast.fov > 0 && fast.view.dist > 66 && fast.view.follow > 4);
});

test('跟車鏡頭在車子後上方、看向車子前方，轉向時慢慢跟上', () => {
  const cam = createChaseCamera(THREE, 70);
  const kart = { x: 500, y: 300, angle: 0, speed: 0 };
  updateChaseCamera(cam, kart, 1 / 60);
  assert.ok(cam.position.x < kart.x - 50);
  assert.ok(Math.abs(cam.position.z - kart.y) < 1e-6);
  assert.ok(cam.position.y > 20);
  const dir = new THREE.Vector3();
  cam.getWorldDirection(dir);
  assert.ok(dir.x > 0.8);

  // 車子突然轉 90 度：鏡頭不會瞬間轉過去
  kart.angle = Math.PI / 2;
  updateChaseCamera(cam, kart, 1 / 60);
  assert.ok(cam.userData.yaw > 0 && cam.userData.yaw < 0.3);
  for (let i = 0; i < 120; i++) updateChaseCamera(cam, kart, 1 / 60);
  assert.ok(Math.abs(cam.userData.yaw - Math.PI / 2) < 0.01);
  // 跨過 ±π 也走最短路線
  cam.userData.yaw = 3.1;
  kart.angle = -3.1;
  updateChaseCamera(cam, kart, 1 / 60);
  assert.ok(cam.userData.yaw > 3.1);
  cam.userData.yaw = -3.1;
  kart.angle = 3.1;
  updateChaseCamera(cam, kart, 1 / 60);
  assert.ok(cam.userData.yaw < -3.1);
  // 速度越快鏡頭拉越遠
  const slow = createChaseCamera(THREE);
  const fast = createChaseCamera(THREE);
  updateChaseCamera(slow, { x: 0, y: 0, angle: 0, speed: 0 }, 0.016);
  updateChaseCamera(fast, { x: 0, y: 0, angle: 0, speed: 400 }, 0.016);
  assert.ok(fast.position.x < slow.position.x);
});

test('名字標籤：太近隱藏、遠的維持可讀大小', () => {
  assert.ok(labelScale(110).x < 0.01);
  assert.equal(labelScale(130).x, 22);
  assert.equal(labelScale(600).x, 54);
  assert.equal(labelScale(5000).x, 110);
  assert.equal(labelScale(600).y, 54 / 4);
});

test('車子和鏡頭會跟著地形高低', () => {
  const track = TRACKS[0];
  const world = createKartScene(THREE, { track, players: P(1) });
  const at = (k) => {
    world.update({ karts: [{ id: 1, angle: 0, ...k }], boxes: [], traps: [], orbs: [] }, 0);
    return world.karts.get(1).position.y;
  };
  const p = track.pts[40];
  assert.ok(Math.abs(at({ x: p.x, y: p.y }) - p.z) < 0.5, '沒給高度就貼著路面');
  assert.equal(at({ x: p.x, y: p.y, z: 30, hop: 12 }), 42, '跳起來時離地');
  assert.ok(at({ x: 2600, y: 1440 }) < -3, '湖裡會沉下去一點');
  assert.ok(at({ x: 2600, y: 1440 }) > -8, '但不會整台沉沒');
  assert.equal(world.groundAt(2600, 1440), surfaceHeight(track, 2600, 1440));

  // 上坡時車頭抬起
  // 場地放大後同樣的高度差拉長成兩倍，要往前看兩倍的取樣點才是同一段坡
  const up = track.pts.findIndex((q, i) => !q.wall && track.pts[(i + 8) % track.n].z - q.z > 5);
  const q = track.pts[up];
  for (let i = 0; i < 30; i++) at({ x: q.x, y: q.y, z: q.z, angle: q.angle });
  assert.ok(world.karts.get(1).rotation.z > 0.05);

  const cam = createChaseCamera(THREE);
  updateChaseCamera(cam, { x: 0, y: 0, angle: 0, speed: 0 }, 0.016, { groundAt: () => 12 });
  assert.equal(cam.position.y, 68);
  assert.ok(cam.position.x <= -95, '鏡頭離車子夠遠');
  // 地面突然變高也不會鑽進去
  updateChaseCamera(cam, { x: 0, y: 0, angle: 0, speed: 0 }, 0.016, { groundAt: () => 60 });
  assert.ok(cam.position.y >= 69);
});

test('自動解析度：太慢就降、有餘裕就升，不超過上下限', () => {
  // 第 3 級是反鋸齒減半，第 4 級起才降解析度
  const s0 = { level: 4, calm: 1, since: 10, wait: 6, rose: false };
  const top = lowestLevel(1.5);
  assert.ok(effectLevel(tuneLevel(s0, 40, top).level, 1.5).ratio < effectLevel(4, 1.5).ratio, '太慢就降');
  assert.equal(effectLevel(tuneLevel({ ...s0, level: top }, 90, top).level, 1.5).ratio, 0.6, '最低 0.6');
  assert.ok(effectLevel(tuneLevel(s0, 10, top).level, 1.5).ratio > effectLevel(4, 1.5).ratio, '有餘裕就升');
  assert.equal(tuneLevel({ ...s0, level: 0 }, 10, top).level, 0, '最高不超過');
  assert.equal(tuneLevel(s0, 17.5, top).level, 4, '差一點點到目標（60 幀的 92%～97%）不變');

  const applied = [];
  const tuner = createResolutionTuner(1.5, (r) => applied.push(r));
  for (let i = 0; i < 80; i++) tuner.frame(0.05);
  assert.ok(applied.length >= 1);
  assert.equal(tuner.ratio, applied.at(-1));
  assert.ok(tuner.ratio < 1.5);
});

test('慢得離譜時很快就降級，切分頁回來的單次停頓不算', () => {
  const top = lowestLevel(1.5);
  assert.equal(tuneLevel({ level: 0, calm: 0, since: 0, wait: 6, rose: false }, 500, top).level, 3);
  const slow = createResolutionTuner(1.5, () => {}, { effects: true });
  for (let i = 0; i < 6; i++) slow.frame(2);
  assert.equal(slow.ratio, 0.6, '每幀 2 秒，十幾秒內就要降到底');
  const tab = createResolutionTuner(1.5, () => assert.fail('不該降級'), { effects: true });
  for (let i = 0; i < 300; i++) tab.frame(i === 90 ? 40 : 1 / 60);
  assert.equal(tab.level, 0);
});

test('認得出沒有顯示卡的電腦', () => {
  const as = (name, ext = true) => ({ getContext: () => ({ RENDERER: 1, getExtension: () => (ext ? { UNMASKED_RENDERER_WEBGL: 2 } : null), getParameter: (k) => (k === (ext ? 2 : 1) ? name : '') }) });
  assert.equal(isSoftwareRenderer(as('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))')), true);
  assert.equal(isSoftwareRenderer(as('ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11)')), true);
  assert.equal(isSoftwareRenderer(as('llvmpipe (LLVM 15)', false)), true);
  assert.equal(isSoftwareRenderer(as('ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Direct3D11)')), false);
  assert.equal(isSoftwareRenderer({}), false);
});

test('陰影只算一次，不會每一幀重算', () => {
  const renderer = { shadowMap: {} };
  setupRenderer(THREE, renderer, TRACKS[1]);
  assert.equal(renderer.shadowMap.enabled, true);
  assert.equal(renderer.shadowMap.autoUpdate, false);
  assert.equal(renderer.shadowMap.needsUpdate, true);
  assert.equal(renderer.toneMapping, THREE.ACESFilmicToneMapping);
});

// 一般桌機的 devicePixelRatio 是 1，照著它畫永遠只有 1 倍，鋸齒全靠 MSAA 撐。
// 高畫質改成至少畫 1.5 倍再縮到螢幕上，MSAA 處理不到的地方才會乾淨。
test('解析度上限：高畫質至少超取樣 1.5 倍，中低畫質不超過螢幕像素', () => {
  assert.equal(maxPixelRatio('high', 1), 1.5, '一般螢幕的高畫質要超取樣');
  assert.equal(maxPixelRatio('high', 1.25), 1.5);
  assert.equal(maxPixelRatio('high', 2), 2, '視網膜螢幕最多兩倍');
  assert.equal(maxPixelRatio('high', 3), 2, '再高也只到兩倍，不然畫不動');
  assert.equal(maxPixelRatio('mid', 1), 1, '中畫質不超取樣');
  assert.equal(maxPixelRatio('mid', 3), 1.5, '中畫質最多 1.5 倍');
  assert.equal(maxPixelRatio('low', 2), 1.5);
  assert.equal(maxPixelRatio('high', 0), 1.5, '拿不到 devicePixelRatio 時當作 1');
  assert.equal(maxPixelRatio('mid', undefined), 1);
});

test('道具都用 Blender 的 items.bin：高畫質用精細版、低畫質用 -low，數量多也只用固定幾個 InstancedMesh', async () => {
  const { sceneryKit } = await import('../../public/games/kart/scenery-models.js');
  const track = TRACKS[0];
  const race = createRace({ track, players: P(2), seed: 1 });
  for (let i = 0; i < 30; i++) {
    race.traps.push({ kind: 'banana', x: 40 + i * 30, y: 60 });
    race.orbs.push({ kind: 'turtle', x: 40 + i * 30, y: 90 });
  }
  for (const [quality, suffix] of [['high', ''], ['mid', ''], ['low', '-low']]) {
    const world = createKartScene(THREE, { track, players: P(2), quality });
    assert.equal(world.itemsMissing, false);
    world.update(viewFromRace(race), 1);
    const geos = (name) => new Set(Object.values(sceneryKit(THREE, name).geometries()));
    const used = (group) => group.children.map((m) => m.geometry);
    const { boxes, coins, banana, turtle } = world.itemLayers;
    for (const [layer, part] of [[coins, 'coin'], [banana, 'banana'], [turtle, 'turtle']]) {
      for (const g of used(layer.group)) assert.ok(geos(`item-${part}${suffix}`).has(g), `${quality} 的 ${part} 用錯模型`);
      assert.ok(layer.group.children.every((m) => m.isInstancedMesh));
    }
    const boxGeos = new Set([...geos(`item-box${suffix}`), ...geos(`item-box-trim${suffix}`)]);
    for (const g of used(boxes.group)) assert.ok(boxGeos.has(g), `${quality} 的道具箱用錯模型`);
    assert.equal(banana.count(), 30);
    assert.equal(turtle.count(), 30);
    // 30 個香蕉皮、30 顆龜殼的繪圖呼叫數和 1 個一樣（每個材質鍵一個）
    assert.equal(banana.group.children.length, Object.keys(sceneryKit(THREE, `item-banana${suffix}`).geometries()).length);
    // 道具箱的玻璃：高透明、不寫深度、畫在問號後面
    const glass = boxes.group.children.find((m) => m.material.transparent);
    assert.ok(glass && glass.material.opacity >= 0.18 && glass.material.opacity <= 0.28);
    assert.equal(glass.material.depthWrite, false);
    assert.ok(glass.renderOrder > 0);
  }
});

test('items.bin 載不到時比賽照常：道具改畫平面圖示，不會丟錯', () => {
  const track = TRACKS[0];
  const race = createRace({ track, players: P(2), seed: 1 });
  race.phase = 'race';
  race.traps.push({ kind: 'banana', x: 50, y: 60 });
  race.orbs.push({ kind: 'turtle', x: 70, y: 80 });
  const [a, b] = race.karts;
  a.magnetTime = 2;
  a.waveTime = 0.4;
  b.shieldTime = 2;
  b.spinTime = 1;
  b.spinAngle = 1;
  const error = console.error;
  const said = [];
  console.error = (m) => said.push(m);
  try {
    const world = createKartScene(THREE, { track, players: P(2), quality: 'low', items: null });
    world.used(1, 'rocket');
    for (let i = 0; i < 5; i++) world.update(viewFromRace(race), i / 60);
    assert.equal(world.itemsMissing, true);
    assert.equal(world.itemLayers.banana.count(), 1);
    assert.ok(world.itemLayers.boxes.group.children.every((o) => o.isPoints), '改用點精靈，不是程式拼的形狀');
    assert.equal(world.karts.get(2).userData.shield.visible, true, '護盾泡泡照樣有');
  } finally {
    console.error = error;
  }
  assert.ok(said.some((m) => String(m).includes('items.bin')), '要寫清楚是道具模型沒載到');
});

test('用道具時角色手邊出現道具模型：火箭噴到衝刺結束、磁力繩整段都在、鼓配震波、護盾泡泡最後 0.7 秒閃再淡出、暈眩繞星星', () => {
  const track = TRACKS[0];
  const race = createRace({ track, players: P(3), seed: 1 });
  race.phase = 'race';
  const world = createKartScene(THREE, { track, players: P(3), quality: 'high' });
  const [a, b, c] = race.karts;
  const held = (id, name) => {
    let found = null;
    world.karts.get(id).traverse((o) => { if (o.name === name) found = o; });
    return found;
  };
  // 火箭：主畫面收到用道具事件，加速期間一直在
  a.boostTime = 1;
  world.used(1, 'rocket');
  b.magnetTime = CONFIG.magnetTime;
  c.waveTime = CONFIG.waveTime;
  world.update(viewFromRace(race), 10);
  assert.equal(held(1, 'held-rocket').visible, true);
  assert.equal(held(2, 'held-magnet').visible, true);
  assert.equal(held(3, 'held-drum').visible, true);
  assert.ok(held(3, 'held-drumsticks'), '鼓棒是獨立的零件');
  // 震波圈最後的半徑等於震波鼓真正的範圍
  world.update(viewFromRace(race), 10 + CONFIG.waveTime);
  const ring = [];
  world.scene.traverse((o) => o.name === 'wave' && o.visible && ring.push(o));
  // 鼓敲兩下、一下一圈，震波畫面結束時兩圈都剛好擴到範圍
  assert.equal(ring.length, 2);
  for (const r of ring) assert.ok(Math.abs(r.scale.x - CONFIG.drumRange) < 1e-6, `震波圈半徑 ${r.scale.x}`);
  // 磁力繩期間都在；衝刺結束火箭就收起來
  a.boostTime = 0;
  c.waveTime = 0;
  world.update(viewFromRace(race), 12);
  world.update(viewFromRace(race), 12.5);
  assert.equal(held(1, 'held-rocket').visible, false);
  assert.equal(held(2, 'held-magnet').visible, true);
  assert.equal(held(3, 'held-drum').visible, false);
  b.magnetTime = 0;
  // 護盾：剛開時泡泡瓶冒出來，最後 0.7 秒閃爍
  a.shieldTime = CONFIG.shieldTime;
  world.update(viewFromRace(race), 20);
  world.update(viewFromRace(race), 20.3);
  assert.equal(held(1, 'held-shield').visible, true);
  assert.equal(held(2, 'held-magnet').visible, false);
  const shield = world.karts.get(1).userData.shield;
  const fade = [];
  for (let t = 20 + CONFIG.shieldTime - 0.65; t < 20 + CONFIG.shieldTime - 0.01; t += 0.02) {
    world.update(viewFromRace(race), t);
    fade.push(shield.visible ? shield.material.uniforms.fade.value : 0);
  }
  // 最後 0.7 秒忽明忽暗（不是整個消失），最後一點時間淡到幾乎看不見，不會突然不見
  const warn = fade.slice(0, 10);
  assert.ok(Math.max(...warn) > 0.9 && Math.min(...warn) < 0.4 && Math.min(...warn) > 0.05, `閃爍 ${warn.map((v) => v.toFixed(2))}`);
  assert.ok(fade.at(-1) < 0.1, `最後淡出 ${fade.at(-1)}`);
  assert.ok(fade.slice(-8).every((v, i, a) => i === 0 || v <= a[i - 1] + 1e-9), '最後一段一路變淡');
  world.update(viewFromRace(race), 21);
  assert.equal(held(1, 'held-shield').visible, false, '泡泡瓶只出現一下');
  // 暈眩：頭上繞五顆星星，結束就收
  b.spinTime = 1;
  b.spinAngle = 0.5;
  world.update(viewFromRace(race), 30);
  assert.equal(world.itemLayers.stars.count(), 5);
  b.spinTime = 0;
  world.update(viewFromRace(race), 31);
  assert.equal(world.itemLayers.stars.count(), 0);
});

test('Blender 人偶進比賽：磁力繩握在右手（手舉起來）、鼓在車頭前，暈眩換螺旋眼；比賽結束 dispose 不丟共用的人偶幾何', () => {
  const track = TRACKS[0];
  const players = P(3).map((p, i) => ({ ...p, loadout: { char: ['monkey', 'pig', 'monkey'][i], body: 'f458', engine: 'v8', tyre: 'drift' } }));
  const race = createRace({ track, players, seed: 1 });
  race.phase = 'race';
  const [a, b, c] = race.karts;
  a.magnetTime = 2;
  b.waveTime = 0.4;
  c.spinTime = 1;
  c.spinAngle = 1;
  const world = createKartScene(THREE, { track, players, quality: 'high' });
  world.used(1, 'magnet');
  for (let i = 0; i < 30; i++) world.update(viewFromRace(race), i / 60);
  const pilot = (id) => world.karts.get(id).userData.pilot;
  for (const id of [1, 2, 3]) assert.ok(pilot(id)?.mesh.isSkinnedMesh, `車 ${id} 是 Blender 人偶`);
  const magnet = world.karts.get(1).getObjectByName('held-magnet');
  assert.equal(magnet.parent, pilot(1).armR, '磁力繩跟著右手');
  assert.ok(magnet.visible && pilot(1).armR.rotation.z > 0.5, '右手舉起來');
  // 磁力繩在頭旁邊，不會飄到頭頂上方老遠
  const at = magnet.getWorldPosition(new THREE.Vector3()).sub(world.karts.get(1).position);
  assert.ok(at.y < 30 && Math.hypot(at.x, at.z) < 16, `磁力繩位置 ${at.toArray().map((v) => v.toFixed(1))}`);
  const drum = world.karts.get(2).getObjectByName('held-drum');
  // 鼓放在擋風玻璃前面的引擎蓋上，鼓面比玻璃上緣高，鼓身（整個外框）不會插進任何一台車的擋風玻璃
  const drumTop = drum.position.y + 14.1 * drum.scale.y;
  assert.ok(drum.visible && drum.position.x > 12 && drumTop > 15.2, `鼓放在擋風玻璃前面、鼓面高過玻璃上緣：x ${drum.position.x}、鼓面 ${drumTop.toFixed(1)}`);
  for (const body of PARTS.body) {
    const glass = windshieldOf(body.id);
    const r = 11.11 * drum.scale.x;
    for (let x = drum.position.x - r; x <= drum.position.x + r; x += 0.25) {
      for (let y = drum.position.y + 0.6 * drum.scale.y; y <= drumTop; y += 0.25) assert.ok(!glass.has(x, y, 0), `${body.id}：鼓身插進擋風玻璃 (${x.toFixed(1)}, ${y.toFixed(1)})`);
    }
  }
  assert.equal(pilot(3).eyesDizzy.scale.x, 1, '暈眩換螺旋眼');
  assert.equal(pilot(3).eyes.scale.x, 0);
  assert.equal(pilot(1).eyesDizzy.scale.x, 0);
  const geo = pilot(1).mesh.geometry;
  assert.equal(pilot(3).mesh.geometry, geo, '同角色共用幾何');
  let disposed = 0;
  geo.addEventListener('dispose', () => disposed++);
  world.dispose();
  assert.equal(disposed, 0, '共用的人偶幾何不可以 dispose');
  const again = createKartScene(THREE, { track, players, quality: 'high' });
  assert.equal(again.karts.get(1).userData.pilot.mesh.geometry, geo, '下一場比賽繼續共用');
  again.dispose();
});

/** 一個人偶的頭（頭部骨頭上所有頂點）在休息姿勢的外框，加上頭骨頭的休息位置；之後把任何點換算進頭的座標就能比，頭歪了、轉了也一樣 */
function headOf(kart) {
  const pilot = kart.userData.pilot;
  const geo = pilot.mesh.geometry;
  const pos = geo.attributes.position;
  const skin = geo.attributes.skinIndex;
  const index = pilot.mesh.skeleton.bones.indexOf(pilot.head);
  const box = new THREE.Box3();
  for (let i = 0; i < pos.count; i++) if (skin.getX(i) === index) box.expandByPoint(new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)));
  assert.ok(!box.isEmpty() && box.max.z > 3, '找得到頭部網格');
  const center = box.getCenter(new THREE.Vector3());
  const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  kart.updateMatrixWorld(true);
  const rest = kart.worldToLocal(pilot.head.getWorldPosition(new THREE.Vector3()));
  return {
    box,
    /**
     * 車子座標的點在不在頭的範圍裡（頭轉動時跟著轉）。範圍取頭部網格外框的 3 次方橢球（|dx/rx|³ + |dy/ry|³ + |dz/rz|³ ≤ 1）：
     * 比內接橢球大、比外框小，外框的四個角是空的（圓頭不會填滿）；耳朵、鬍子在外框邊緣，橢球在那裡剛好碰到，算近似
     */
    has(point) {
      const world = kart.localToWorld(point.clone());
      const d = pilot.head.worldToLocal(world).add(rest).sub(center);
      return Math.abs(d.x / half.x) ** 3 + Math.abs(d.y / half.y) ** 3 + Math.abs(d.z / half.z) ** 3 <= 1;
    },
  };
}

test('敲鼓整個動作期間：鼓棒不穿過五台車的擋風玻璃、拳頭與鼓棒不進四個角色的頭、兩下都敲在鼓面上', () => {
  const track = TRACKS[0];
  const bodies = PARTS.body.map((b) => b.id);
  // 五台車、角色輪流用，四個角色都至少有一台
  const players = bodies.map((body, i) => ({ id: i + 1, name: `P${i + 1}`, color: '#ff0000', loadout: { char: CHARACTERS[i % CHARACTERS.length].id, body, engine: 'v8', tyre: 'drift' } }));
  assert.ok(new Set(players.map((p) => p.loadout.char)).size === CHARACTERS.length, '四個角色都測到');
  const race = createRace({ track, players, seed: 1 });
  race.phase = 'race';
  for (const k of race.karts) k.waveTime = CONFIG.waveTime;
  const world = createKartScene(THREE, { track, players, quality: 'high' });
  const glass = bodies.map(windshieldOf);
  const heads = players.map((p) => headOf(world.karts.get(p.id)));
  const view = viewFromRace(race);
  world.update(view, 10);
  for (const p of players) world.used(p.id, 'drum');
  world.update(view, 10.001); // 動作從這一刻開始算
  const start = 10.001;
  const local = new THREE.Vector3();
  const along = (mesh, stick, f) => mesh.worldToLocal(local.set(f, 0, 0).applyMatrix4(stick.matrixWorld).clone());
  // 每 1/240 秒看一次，再加上兩下敲下去的那一刻：右手剛好是動作的關鍵影格，左手慢 DRUM_LEFT_LAG 秒
  const hits = [...DRUM_HITS.map((t) => ['held-stick-r', t]), ...DRUM_HITS.map((t) => ['held-stick-l', t + DRUM_LEFT_LAG])];
  const times = [...Array.from({ length: 0.9 * 240 + 1 }, (_, n) => n / 240), ...hits.map(([, t]) => t)].sort((a, b) => a - b);
  let seen = 0;
  let thin = 0;
  const tipped = new Set();
  for (const t of times) {
    world.update(view, start + t);
    players.forEach((p, i) => {
      const mesh = world.karts.get(p.id);
      const pilot = mesh.userData.pilot;
      mesh.updateMatrixWorld(true);
      for (const [name, arm, hand] of [['held-stick-r', pilot.armR, pilot.handR], ['held-stick-l', pilot.armL, pilot.handL]]) {
        // 拳頭中心：不管鼓棒有沒有露出來，全程在頭的外側
        const fist = mesh.worldToLocal(hand.clone().applyMatrix4(arm.matrixWorld));
        assert.ok(!heads[i].has(fist), `${bodies[i]}（${p.loadout.char}）${name} ${t.toFixed(3)} 秒拳頭進了頭：${fist.toArray().map((v) => v.toFixed(1))}`);
        const stick = mesh.getObjectByName(name);
        if (!stick.visible) continue;
        seen++;
        if (stick.scale.y < 0.99) thin++;
        assert.ok(Math.abs(stick.scale.x - stick.userData.full) < 1e-6, '鼓棒保持原長');
        // 棒身五個點（從握在手裡的尾端到棒頭）不在頭裡、也不在玻璃裡；玻璃另外看棒頭與中點、握柄
        for (const f of [0.2, 0.4, 0.6, 0.8, 1]) {
          const at = along(mesh, stick, f);
          assert.ok(!heads[i].has(at), `${bodies[i]}（${p.loadout.char}）${name} ${t.toFixed(3)} 秒棒身（${f}）進了頭：${at.toArray().map((v) => v.toFixed(1))}`);
        }
        for (const f of [0.02, 0.5, 1]) {
          const at = along(mesh, stick, f);
          assert.ok(!glass[i].has(at.x, at.y, at.z), `${bodies[i]} ${name} ${t.toFixed(3)} 秒（棒上 ${f}）鼓棒在玻璃裡：${at.toArray().map((v) => v.toFixed(1))}`);
        }
        // 敲下去那一格：棒頭落在鼓面上（鼓面高度的 95%，左右各偏一邊）
        if (hits.some(([n, h]) => n === name && h === t)) {
          const tip = along(mesh, stick, 1);
          const drum = mesh.getObjectByName('held-drum');
          const top = drum.position.y + 14.1 * 0.4 * 0.95;
          // 左手慢了 25 毫秒，身體已經開始回彈，棒頭會比右手高一點點，所以左手的誤差放寬到 1
          assert.ok(Math.abs(tip.y - top) < (name.endsWith('r') ? 0.3 : 1), `${bodies[i]} ${name} 棒頭高度 ${tip.y.toFixed(2)}，鼓面 ${top.toFixed(2)}`);
          assert.ok(Math.hypot(tip.x - drum.position.x, tip.z) < 11.11 * 0.4, `${bodies[i]} 棒頭在鼓面範圍內`);
          assert.ok(Math.sign(tip.z) === (name.endsWith('r') ? 1 : -1), '八字形：左右手落在鼓面左右兩邊');
          tipped.add(`${i}${name}${t}`);
        }
      }
    });
  }
  assert.equal(tipped.size, players.length * hits.length, '每台車左右手各敲兩下都檢查到');
  assert.ok(seen > 5 * 2 * 40, `鼓棒有露出來：${seen}`);
  assert.ok(thin > 0, '淡入淡出時鼓棒由細變粗');
  world.dispose();
});

test('鼓棒只在動作最前面與最後面的 0.06 秒淡入淡出，中間是完整粗細，棒子朝上豎著再慢慢轉向前', () => {
  const track = TRACKS[0];
  const players = P(1).map((p) => ({ ...p, loadout: { char: 'pig', body: 'f458', engine: 'v8', tyre: 'drift' } }));
  const race = createRace({ track, players, seed: 1 });
  race.phase = 'race';
  race.karts[0].waveTime = CONFIG.waveTime;
  const world = createKartScene(THREE, { track, players, quality: 'high' });
  const view = viewFromRace(race);
  const mesh = world.karts.get(1);
  world.update(view, 5);
  const dirAt = (t) => {
    world.update(view, 5.001 + t);
    mesh.updateMatrixWorld(true);
    const s = mesh.getObjectByName('held-stick-r');
    return { visible: s.visible, thick: s.scale.y, dir: new THREE.Vector3(1, 0, 0).transformDirection(s.matrixWorld) };
  };
  world.used(1, 'drum');
  world.update(view, 5.001);
  // 時間只能往前走，所以照先後順序量
  assert.equal(dirAt(0.0005).visible, true);
  assert.ok(dirAt(0.02).thick < 0.5, '剛開始是細的');
  assert.ok(dirAt(0.03).dir.y > 0.6, '手低的時候棒子朝上豎著');
  assert.ok(dirAt(0.07).thick > 0.99, '0.06 秒之後完整粗細');
  const hit = dirAt(DRUM_HITS[0]).dir;
  assert.ok(hit.x > 0.9 && Math.abs(hit.y) < 0.3, '敲下去時棒子指向前方的鼓面');
  assert.ok(dirAt(0.45).thick > 0.99, '中間完整粗細');
  assert.ok(dirAt(0.9 - 0.07).thick > 0.99, '最後 0.06 秒之前還是完整粗細');
  assert.ok(dirAt(0.9 - 0.02).thick < 0.5, '最後 0.06 秒變細');
  world.dispose();
});

test('道具動作進比賽：用道具人偶就動、龜殼等手甩出去才出現、鼓棒在手上、震波從鼓棒落下才擴散、完賽歡呼、手機看得到火箭', () => {
  const track = TRACKS[0];
  const players = P(3).map((p) => ({ ...p, loadout: { char: 'pig', body: 'f458', engine: 'v8', tyre: 'drift' } }));
  const race = createRace({ track, players, seed: 1 });
  race.phase = 'race';
  const [a, b, c] = race.karts;
  const world = createKartScene(THREE, { track, players, quality: 'high' });
  const pilot = (id) => world.karts.get(id).userData.pilot;
  let time = 0;
  const run = (n) => {
    for (let i = 0; i < n; i++) world.update(viewFromRace(race), (time += 1 / 60));
  };
  run(2);
  // 丟烏龜殼：畫面上龜殼等手甩出去才出現
  a.item = 'turtle';
  const ev = [];
  useItem(race, 1, ev);
  for (const e of ev) if (e.type === 'use') world.used(e.id, e.item);
  run(1);
  assert.equal(pilot(1).action, 'turtle');
  assert.equal(world.itemLayers.turtle.count(), 0, '剛丟出時手還在收');
  for (let i = 0; i < 20; i++) {
    for (const o of race.orbs) o.age += 1 / 60;
    run(1);
  }
  assert.equal(world.itemLayers.turtle.count(), CONFIG.turtleCount, '手甩出去後才出現');
  // 敲鼓：雙手各握一根鼓棒，震波在第一下落下之前不出現
  b.waveTime = CONFIG.waveTime;
  world.used(2, 'drum');
  run(1);
  const kb = world.karts.get(2);
  const stickR = kb.getObjectByName('held-stick-r');
  assert.equal(stickR.parent, pilot(2).armR, '鼓棒掛在右手');
  assert.equal(kb.getObjectByName('held-stick-l').parent, pilot(2).armL);
  assert.ok(!kb.getObjectByName('held-drumsticks').visible, '鼓上那一組不畫');
  assert.ok(!world.scene.children.some((o) => o.name === 'wave' && o.visible), '鼓棒還沒落下，震波還沒開始');
  run(14);
  assert.ok(stickR.visible && kb.getObjectByName('held-stick-l').visible, '手舉起來時鼓棒露出來');
  assert.ok(world.scene.children.some((o) => o.name === 'wave' && o.visible), '落下後震波擴散');
  // 棒頭落在鼓面上、整個動作不穿過玻璃：見上一個測試（逐格檢查五台車）
  // 被暈眩打斷
  c.spinTime = 1;
  c.spinAngle = 0.5;
  world.act(3, 'got');
  run(1);
  assert.equal(pilot(3).action, null, '暈眩中不做動作');
  c.spinTime = 0;
  c.spinAngle = 0;
  run(1);
  assert.ok(world.act(3, 'got'), '拿到道具舉一下手');
  run(5);
  c.spinTime = 1;
  c.spinAngle = 0.5;
  run(1);
  assert.equal(pilot(3).action, null, '暈眩立刻打斷');
  // 完賽歡呼
  c.spinTime = 0;
  c.spinAngle = 0;
  a.finished = true;
  run(1);
  assert.equal(pilot(1).action, 'cheer');
  // 手機：快照裡有火箭旗標就畫車尾的火箭
  const phone = createKartScene(THREE, { track, players, quality: 'low' });
  const view = viewFromRace(race);
  view.karts[2] = { ...view.karts[2], boost: true, rocket: true };
  phone.update(view, 1);
  assert.equal(phone.karts.get(3).getObjectByName('held-rocket').visible, true);
  assert.equal(phone.karts.get(3).userData.pilot.action, 'rocket');
  world.dispose();
  phone.dispose();
});

test('被震波鼓彈開的龜殼：電視和手機快照都畫成往上飛、翻滾、越來越小', async () => {
  const { encodeSnapshot, decodeSnapshot } = await import('../../public/games/kart/net.js');
  const track = TRACKS[0];
  const race = createRace({ track, players: P(2), seed: 1 });
  const p = track.pts[40];
  race.orbs.push({ kind: 'turtle', x: p.x, y: p.y, z: p.z }, { kind: 'turtle', x: p.x + 60, y: p.y, z: p.z + 25, knock: CONFIG.knockTime * 0.7 });
  const world = createKartScene(THREE, { track, players: P(2), quality: 'low' });
  for (const view of [viewFromRace(race), decodeSnapshot(JSON.parse(JSON.stringify(encodeSnapshot(race))), track)]) {
    world.update(view, 1);
    const mesh = world.itemLayers.turtle.group.children[0];
    const at = (i) => {
      const m = new THREE.Matrix4();
      mesh.getMatrixAt(i, m);
      const pos = new THREE.Vector3();
      const scale = new THREE.Vector3();
      m.decompose(pos, new THREE.Quaternion(), scale);
      return { pos, scale: scale.x };
    };
    const [still, flying] = [at(0), at(1)];
    assert.ok(flying.scale < still.scale * 0.7, `越飛越小 ${flying.scale}/${still.scale}`);
    assert.ok(flying.pos.y > still.pos.y + 20, '往上拋');
  }
});
