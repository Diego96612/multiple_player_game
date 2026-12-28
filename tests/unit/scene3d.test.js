// 3D 場景在 Node 裡只建場景樹，不需要顯示卡
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { createRace, makeRng, step, CONFIG } from '../../public/games/kart/engine.js';
import { viewFromRace } from '../../public/games/kart/net.js';
import { randomLoadout } from '../../public/games/kart/loadout.js';
import { surfaceHeight } from '../../public/games/kart/terrain.js';
import {
  cameraFor, createKartScene, createChaseCamera, updateChaseCamera, labelScale, to3d,
  tuneLevel, effectLevel, lowestLevel, isSoftwareRenderer, createResolutionTuner, maxPixelRatio, setupRenderer,
} from '../../public/games/kart/scene3d.js';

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
  race.traps.push({ x: 50, y: 60 });
  race.orbs.push({ x: 70, y: 80 });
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

  const traps = world.scene.children.filter((c) => c.name === 'trap-gum' && c.visible && c.position.x === 50);
  assert.equal(traps.length, 1);
  assert.equal(traps[0].position.z, 60);

  // 道具箱數量對、被吃掉的看不到
  const boxGroup = world.scene.children.find((c) => c.isGroup && c.children.length === race.boxes.length);
  assert.ok(boxGroup);
  assert.equal(boxGroup.children[0].visible, false);
  assert.equal(boxGroup.children[1].visible, true);

  // 陷阱消失後物件會隱藏、不會一直增加
  race.traps.length = 0;
  race.orbs.length = 0;
  k.drifting = 0;
  world.update(viewFromRace(race), 2);
  const visibleTraps = world.scene.children.filter((c) => c.isMesh && c.visible && c.position.x === 50 && c.position.z === 60);
  assert.equal(visibleTraps.length, 0);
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
  const [a, b, c, d, e, f] = race.karts;
  for (const kind of ['gum', 'frost']) race.traps.push({ kind, x: 50, y: 60, z: 0 });
  for (const kind of ['orb', 'marble', 'disc', 'comet']) race.orbs.push({ kind, x: 70, y: 80, z: 0 });
  a.waveTime = 0.4;
  b.pull = { id: 1, time: 1 };
  c.stormTime = 1;
  d.pilotTime = 1;
  e.cloakTime = 1;
  f.hop = 40;
  for (let i = 0; i < 20; i++) world.update(viewFromRace(race), i / 60);
  const on = shown();
  const all = ['trap-gum', 'trap-frost', 'fly-orb', 'fly-marble', 'fly-disc', 'fly-comet', 'wave', 'rope', 'cloud', 'drone'];
  for (const name of [...all, 'coins']) assert.ok(on.has(name), `沒畫出 ${name}`);
  assert.equal(world.karts.get(5).userData.shield.visible, true, '極光');

  race.traps = [];
  race.orbs = [];
  Object.assign(a, { waveTime: 0 });
  b.pull = null;
  c.stormTime = d.pilotTime = e.cloakTime = 0;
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
  const s0 = { level: 3, calm: 1, since: 10, wait: 6, rose: false };
  const top = lowestLevel(1.5);
  assert.ok(effectLevel(tuneLevel(s0, 40, top).level, 1.5).ratio < effectLevel(3, 1.5).ratio, '太慢就降');
  assert.equal(effectLevel(tuneLevel({ ...s0, level: top }, 90, top).level, 1.5).ratio, 0.6, '最低 0.6');
  assert.ok(effectLevel(tuneLevel(s0, 10, top).level, 1.5).ratio > effectLevel(3, 1.5).ratio, '有餘裕就升');
  assert.equal(tuneLevel({ ...s0, level: 0 }, 10, top).level, 0, '最高不超過');
  assert.equal(tuneLevel(s0, 20, top).level, 3, '普通速度不變');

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
