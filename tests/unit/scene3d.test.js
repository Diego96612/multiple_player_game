// 3D 場景在 Node 裡只建場景樹，不需要顯示卡
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { createRace, step, CONFIG } from '../../public/games/kart/engine.js';
import { viewFromRace } from '../../public/games/kart/net.js';
import { treePositions } from '../../public/games/kart/render.js';
import {
  createKartScene, makeKartMesh, createChaseCamera, updateChaseCamera, labelScale, to3d,
} from '../../public/games/kart/scene3d.js';

const P = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `P${i + 1}`, color: '#ff0000' }));

test('座標轉換：2D 的 y 變成 3D 的 z', () => {
  assert.deepEqual(to3d(10, 20, 3), { x: 10, y: 3, z: 20 });
  assert.deepEqual(to3d(1, 2), { x: 1, y: 0, z: 2 });
});

test('三條賽道都能建出 3D 場景，每台車一個模型', () => {
  for (const track of TRACKS) {
    const world = createKartScene(THREE, { track, players: P(6) });
    assert.equal(world.karts.size, 6);
    assert.ok(world.scene.children.length > 20);
    assert.ok(world.scene.fog);
    world.dispose();
  }
});

test('森林賽道有立體樹，數量跟 2D 一樣', () => {
  const track = TRACKS.find((t) => t.id === 'forest');
  const trees = treePositions(track);
  assert.ok(trees.length > 50);
  const world = createKartScene(THREE, { track, players: [] });
  const inst = world.scene.children.filter((c) => c.isInstancedMesh);
  assert.equal(inst.length, 2);
  assert.equal(inst[0].count, trees.length);
  assert.deepEqual(treePositions(TRACKS[0]), []);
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
  assert.ok(mesh.userData.sparks.every((s) => s.visible));
  assert.equal(mesh.userData.sparkMat.color.getHex(), 0xff8a1a);
  const m2 = world.karts.get(2);
  assert.ok(Math.abs(m2.userData.body.rotation.y + 2) < 1e-9);
  assert.equal(m2.userData.paint.opacity, 0.45);

  const traps = world.scene.children.filter((c) => c.isMesh && c.geometry.type === 'SphereGeometry' && c.visible && c.position.x === 50);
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
  assert.ok(mesh.userData.sparks.every((s) => !s.visible));
  const visibleTraps = world.scene.children.filter((c) => c.isMesh && c.visible && c.position.x === 50 && c.position.z === 60);
  assert.equal(visibleTraps.length, 0);
});

test('找不到的車 id 不會出錯', () => {
  const world = createKartScene(THREE, { track: TRACKS[2], players: P(1) });
  world.update({ karts: [{ id: 99, x: 0, y: 0, angle: 0 }], boxes: [], traps: [], orbs: [] }, 0);
  world.hideLabel(99);
  world.setLabelLayers(new Map([[1, 0]]));
});

test('卡丁車模型：車頭朝 +x、預設不顯示特效', () => {
  const mesh = makeKartMesh(THREE, '#00ff00');
  const [, nose, , head, visor, wing] = mesh.userData.body.children;
  assert.ok(nose.position.x > 0, '車頭在前面');
  assert.ok(visor.position.x > head.position.x, '面罩朝前');
  assert.ok(wing.position.x < 0, '尾翼在後面');
  assert.ok(mesh.userData.flame.position.x < 0, '噴火在車尾');
  assert.equal(mesh.userData.flame.visible, false);
  assert.equal(mesh.userData.shield.visible, false);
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
  assert.ok(labelScale(50).x < 0.01);
  assert.equal(labelScale(100).x, 22);
  assert.equal(labelScale(600).x, 54);
  assert.equal(labelScale(5000).x, 110);
  assert.equal(labelScale(600).y, 54 / 4);
});

test('有地面貼圖時使用貼圖材質', () => {
  const fakeCanvas = { width: 16, height: 9 };
  const world = createKartScene(THREE, { track: TRACKS[0], players: [], groundCanvas: fakeCanvas });
  const ground = world.scene.children.find((c) => c.isMesh && c.material.map);
  assert.ok(ground);
  assert.equal(ground.material.map.image, fakeCanvas);
});
