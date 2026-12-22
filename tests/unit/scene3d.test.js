// 3D 場景在 Node 裡只建場景樹，不需要顯示卡
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { createRace, step, CONFIG } from '../../public/games/kart/engine.js';
import { viewFromRace } from '../../public/games/kart/net.js';
import { treePositions, rideHeight } from '../../public/games/kart/terrain.js';
import {
  createKartScene, makeKartMesh, createChaseCamera, updateChaseCamera, labelScale, to3d,
  tuneResolution, createResolutionTuner, setupRenderer,
} from '../../public/games/kart/scene3d.js';

const P = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `P${i + 1}`, color: '#ff0000' }));

test('座標轉換：2D 的 y 變成 3D 的 z', () => {
  assert.deepEqual(to3d(10, 20, 3), { x: 10, y: 3, z: 20 });
  assert.deepEqual(to3d(1, 2), { x: 1, y: 0, z: 2 });
});

const names = (world) => {
  const found = new Map();
  world.scene.traverse((o) => o.name && found.set(o.name, [...(found.get(o.name) ?? []), o]));
  return found;
};

test('三條賽道、三種畫質都能建出完整場景，每台車一個模型', () => {
  const special = { bay: ['water', 'lighthouse', 'palm-crowns', 'houses', 'parasols', 'buoys'], forest: ['water', 'pine-crowns', 'cabin', 'tent', 'rocks'], neon: ['city', 'wheel', 'tower', 'lamps', 'rail', 'crossing'] };
  for (const track of TRACKS) {
    for (const quality of ['high', 'mid', 'low']) {
      const world = createKartScene(THREE, { track, players: P(6), quality });
      const found = names(world);
      assert.equal(world.karts.size, 6);
      assert.ok(world.scene.fog);
      for (const name of ['sky', 'terrain', 'asphalt', 'gantry', 'grandstand', 'crowd', 'chevrons', 'tyres', 'fence', ...special[track.id]]) {
        assert.ok(found.has(name), `${track.id} ${quality} 少了 ${name}`);
      }
      // 所有座標都是正常數字
      world.scene.traverse((o) => {
        const p = o.geometry?.attributes.position;
        if (p) for (let i = 0; i < p.array.length; i++) if (!Number.isFinite(p.array[i])) assert.fail(`${track.id} ${o.name} 有壞掉的座標`);
      });
      world.dispose();
    }
  }
});

test('畫質越低三角形越少', () => {
  const count = (quality) => {
    let sum = 0;
    const world = createKartScene(THREE, { track: TRACKS[0], players: [], quality });
    world.scene.traverse((o) => {
      if (!o.geometry) return;
      const g = o.geometry;
      sum += ((g.index ? g.index.count : g.attributes.position.count) / 3) * (o.isInstancedMesh ? o.count : 1);
    });
    return sum;
  };
  const low = count('low');
  assert.ok(low < 500_000, `手機 ${low}`);
  const mid = count('mid');
  assert.ok(low < mid && mid < count('high') * 0.7);
});

test('路面朝上，而且沒有東西蓋在路面上', () => {
  for (const track of TRACKS) {
    const found = names(createKartScene(THREE, { track, players: [] }));
    // 急彎內側不可以翻面（翻面的地方會變成破洞）
    const { attributes: { position: p }, index } = found.get('asphalt')[0].geometry;
    let up = 0;
    let down = 0;
    for (let i = 0; i < index.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => index.getX(i + k));
      const area = (p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) - (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a));
      if (area > 0) up += area;
      else down -= area;
    }
    assert.ok(down / up < 0.0002, `${track.id} 有 ${down} 面積翻面`);
    // 樹、岩石、輪胎牆、路燈的底部都在路面之外
    const m = new THREE.Matrix4();
    for (const name of ['pine-trunks', 'leaf-trunks', 'palm-trunks', 'rocks', 'bushes', 'tyres', 'lamps', 'chevrons', 'grass', 'parasols', 'fence']) {
      for (const inst of found.get(name) ?? []) {
        for (let i = 0; i < inst.count; i++) {
          inst.getMatrixAt(i, m);
          const x = m.elements[12];
          const z = m.elements[14];
          const near = Math.min(...track.pts.map((q) => Math.hypot(q.x - x, q.y - z)));
          assert.ok(near > track.width / 2, `${track.id} 的 ${name} 擋在路上`);
        }
      }
    }
  }
});

test('場內的樹 2D 與 3D 位置一致', () => {
  for (const track of TRACKS.slice(0, 2)) {
    const trees = treePositions(track);
    assert.ok(trees.length > 30);
    const found = names(createKartScene(THREE, { track, players: [] }));
    const spots = new Set();
    const m = new THREE.Matrix4();
    for (const name of ['pine-trunks', 'leaf-trunks', 'palm-trunks']) {
      for (const inst of found.get(name) ?? []) {
        for (let i = 0; i < inst.count; i++) {
          inst.getMatrixAt(i, m);
          spots.add(`${m.elements[12].toFixed(1)},${m.elements[14].toFixed(1)}`);
        }
      }
    }
    for (const t of trees) assert.ok(spots.has(`${Math.fround(t.x).toFixed(1)},${Math.fround(t.y).toFixed(1)}`));
  }
  assert.deepEqual(treePositions(TRACKS[2]), []);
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

test('車子和鏡頭會跟著地形高低', () => {
  const track = TRACKS[0];
  const world = createKartScene(THREE, { track, players: P(1) });
  const at = (x, y) => {
    world.update({ karts: [{ id: 1, x, y, angle: 0 }], boxes: [], traps: [], orbs: [] }, 0);
    return world.karts.get(1).position.y;
  };
  assert.equal(at(track.pts[40].x, track.pts[40].y), 0, '路面是平的');
  assert.ok(at(560, 400) < -3, '湖裡會沉下去一點');
  assert.ok(at(560, 400) > -8, '但不會整台沉沒');
  assert.equal(world.groundAt(560, 400), rideHeight(track, 560, 400));

  const cam = createChaseCamera(THREE);
  updateChaseCamera(cam, { x: 0, y: 0, angle: 0, speed: 0 }, 0.016, { groundAt: () => 12 });
  assert.equal(cam.position.y, 42);
});

test('自動解析度：太慢就降、有餘裕就升，不超過上下限', () => {
  assert.ok(tuneResolution(1.5, 40, 1.5) < 1.5);
  assert.equal(tuneResolution(0.6, 90, 1.5), 0.6);
  assert.ok(tuneResolution(1, 10, 1.5) > 1);
  assert.equal(tuneResolution(1.5, 10, 1.5), 1.5);
  assert.equal(tuneResolution(1, 20, 1.5), 1);

  const applied = [];
  const tuner = createResolutionTuner(1.5, (r) => applied.push(r));
  for (let i = 0; i < 80; i++) tuner.frame(0.05);
  assert.ok(applied.length >= 1);
  assert.equal(tuner.ratio, applied.at(-1));
  assert.ok(tuner.ratio < 1.5);
});

test('陰影只算一次，不會每一幀重算', () => {
  const renderer = { shadowMap: {} };
  setupRenderer(THREE, renderer, TRACKS[1]);
  assert.equal(renderer.shadowMap.enabled, true);
  assert.equal(renderer.shadowMap.autoUpdate, false);
  assert.equal(renderer.shadowMap.needsUpdate, true);
  assert.equal(renderer.toneMapping, THREE.ACESFilmicToneMapping);
});
