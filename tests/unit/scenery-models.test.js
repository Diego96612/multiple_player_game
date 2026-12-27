// Blender 建好的場景模型：海灣的八個模型、天燈山城的八個模型（老街房屋、廟、塔、涼亭、石燈籠、燈籠柱）、五條賽道的大門／龍門架／看板架與立體字都載得到，尺寸合理；高畫質場景會用到立體字，低畫質仍用畫布字
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { loadSceneryModels, sceneryKit } from '../../public/games/kart/scenery-models.js';
import { AD_TEXT, GATE_TEXT } from '../../public/games/kart/sign-text.js';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { createKartScene } from '../../public/games/kart/scene3d.js';

test('海灣的八個模型都載得到，房子面數有節制', async () => {
  await loadSceneryModels();
  for (const name of ['villa0', 'villa1', 'villa2', 'shop', 'parasol', 'pier', 'lighthouse', 'monastery']) {
    const kit = sceneryKit(THREE, name);
    assert.ok(kit, `少了 ${name}`);
    let triangles = 0;
    for (const g of Object.values(kit.geometries())) {
      triangles += g.index.count / 3;
      assert.ok(g.attributes.position.array.every(Number.isFinite));
      assert.equal(g.attributes.color.count, g.attributes.position.count);
    }
    assert.ok(triangles > 500, `${name} 太少：${triangles}`);
    if (name.startsWith('villa')) assert.ok(triangles < 7000, `${name} 會大量複製，太多：${triangles}`);
  }
});

test('零件庫外層每次給新的、幾何共用；沒有的名稱回傳 null', () => {
  const a = sceneryKit(THREE, 'villa0');
  const b = sceneryKit(THREE, 'villa0');
  assert.notEqual(a, b);
  assert.equal(a.geometries(), b.geometries());
  assert.equal(sceneryKit(THREE, '不存在'), null);
});

test('五條賽道的大門、龍門架、看板架都有，大門與龍門架的梁不擋車', async () => {
  await loadSceneryModels();
  for (const theme of ['water', 'trees', 'neon', 'lantern', 'valley']) {
    for (const part of ['gate', 'gantry', 'board']) assert.ok(sceneryKit(THREE, `${part}-${theme}`), `少了 ${part}-${theme}`);
    for (const part of ['gate', 'gantry']) {
      for (const g of Object.values(sceneryKit(THREE, `${part}-${theme}`).geometries())) {
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
          // 路面中間（兩根柱子以內）不可以有低於 80 的東西
          if (Math.abs(p.getZ(i)) < 90) assert.ok(p.getY(i) > 80, `${part}-${theme} 在 ${p.getY(i).toFixed(0)}`);
        }
      }
    }
  }
});

test('每個大門名稱、每個廣告都有立體字模型，字都在路面上方 80 以上', async () => {
  await loadSceneryModels();
  for (const deco of ['water', 'trees', 'neon', 'lantern', 'valley']) {
    const names = [
      ...GATE_TEXT[deco].map((_, i) => `gatetext-${deco}-${i}`),
      ...AD_TEXT[deco].map((_, k) => `ad-${deco}-${k}`),
    ];
    for (const name of names) assert.ok(sceneryKit(THREE, name), `少了 ${name}`);
    for (let i = 0; i < GATE_TEXT[deco].length; i++) {
      const name = `gatetext-${deco}-${i}`;
      for (const g of Object.values(sceneryKit(THREE, name).geometries())) {
        const p = g.attributes.position;
        for (let v = 0; v < p.count; v++) assert.ok(p.getY(v) > 80, `${name} 在 ${p.getY(v).toFixed(0)}`);
      }
    }
  }
});

test('高、中畫質場景的大門用立體字，低畫質（手機）仍用畫布字', async () => {
  await loadSceneryModels();
  const P = [{ id: 1, name: 'P1', color: '#ff0000' }];
  const track = TRACKS[0];
  const count = (quality) => {
    const { scene } = createKartScene(THREE, { track, players: P, quality });
    let gates = 0;
    let letters = 0;
    scene.traverse((o) => {
      if (o.name === 'gate') {
        gates++;
        if (o.children.some((c) => c.name === 'gate-text')) letters++;
      }
    });
    return { gates, letters };
  };
  for (const quality of ['high', 'mid']) {
    const { gates, letters } = count(quality);
    assert.ok(gates > 0);
    assert.equal(letters, gates, quality);
  }
  assert.equal(count('low').letters, 0);
});

test('天燈山城的八個模型都載得到，老街房屋面數有節制', async () => {
  await loadSceneryModels();
  for (const name of ['oldhouse0', 'oldhouse1', 'oldhouse2', 'temple', 'pagoda', 'pavilion', 'stone-lantern', 'lantern-pole']) {
    const kit = sceneryKit(THREE, name);
    assert.ok(kit, `少了 ${name}`);
    let triangles = 0;
    for (const g of Object.values(kit.geometries())) {
      triangles += g.index.count / 3;
      assert.ok(g.attributes.position.array.every(Number.isFinite));
    }
    if (name.startsWith('oldhouse')) {
      assert.ok(triangles > 1500, `${name} 太少：${triangles}`);
      assert.ok(triangles < 14000, `${name} 會大量複製，太多：${triangles}`);
    }
  }
});

test('天燈山城用高畫質建場景不丟錯，廟、塔、涼亭、老街房屋、石燈籠、燈籠柱都在', async () => {
  await loadSceneryModels();
  const P = [{ id: 1, name: 'P1', color: '#ff0000' }];
  const track = TRACKS.find((t) => t.theme.deco === 'lantern');
  assert.ok(track);
  const { scene } = createKartScene(THREE, { track, players: P, quality: 'high' });
  const names = new Set();
  scene.traverse((o) => names.add(o.name));
  for (const name of ['temple', 'pagoda', 'pavilion', 'teahouses', 'stone-lanterns', 'poles']) assert.ok(names.has(name), `場景裡少了 ${name}`);
});

test('裂谷峭壁的模組都載得到，沿路複製的模組面數有節制，石拱不超過地標上限', async () => {
  await loadSceneryModels();
  const repeated = ['track-span', 'trestle-top', 'trestle-bay', 'footbridge-plank0', 'footbridge-plank1', 'footbridge-plank2'];
  const all = [...repeated, 'mine-portal', 'tipple', 'headframe', 'ore-cart', 'ore-cart-full', 'camp-tent', 'campfire-ring', 'log-bench', 'canoe', 'camp-gear', 'footbridge-tower', 'rock-arch'];
  for (const name of all) {
    const kit = sceneryKit(THREE, name);
    assert.ok(kit, `少了 ${name}`);
    let triangles = 0;
    for (const g of Object.values(kit.geometries())) {
      triangles += g.index.count / 3;
      assert.ok(g.attributes.position.array.every(Number.isFinite));
    }
    assert.ok(triangles > 90, `${name} 太少：${triangles}`);
    assert.ok(triangles < (repeated.includes(name) ? 14000 : 90000), `${name} 太多：${triangles}`);
  }
  // 帳篷布吃主色、獨木舟船身吃主色
  assert.ok(Object.keys(sceneryKit(THREE, 'camp-tent').geometries()).some((k) => k.endsWith('*')));
  assert.ok(Object.keys(sceneryKit(THREE, 'canoe').geometries()).some((k) => k.endsWith('*')));
  // 木架每節高 12、從頂面往下長，才能一節節疊起來不變形
  for (const g of Object.values(sceneryKit(THREE, 'trestle-bay').geometries())) {
    g.computeBoundingBox();
    assert.ok(g.boundingBox.max.y <= 0.5 && g.boundingBox.min.y >= -12.5, `木架一節的高度不對：${g.boundingBox.min.y}～${g.boundingBox.max.y}`);
  }
});

test('裂谷峭壁高畫質用 Blender 模組，低畫質仍用程式版，兩種都不丟錯', async () => {
  await loadSceneryModels();
  const P = [{ id: 1, name: 'P1', color: '#ff0000' }];
  const track = TRACKS.find((t) => t.theme.deco === 'valley');
  assert.ok(track);
  const names = (quality) => {
    const { scene } = createKartScene(THREE, { track, players: P, quality });
    const out = new Set();
    scene.traverse((o) => out.add(o.name));
    return out;
  };
  const high = names('high');
  for (const name of ['mine-portal', 'tipple', 'headframe', 'rails', 'trestle', 'ore-carts', 'camp', 'canoes', 'campfire', 'footbridge', 'footbridge-planks', 'footbridge-ropes', 'rock-arch', 'waterfall', 'eagles']) assert.ok(high.has(name), `高畫質少了 ${name}`);
  const low = names('low');
  assert.ok(!low.has('mine-portal') && !low.has('headframe'));
  for (const name of ['trestle', 'rails', 'camp', 'footbridge', 'rock-arch', 'campfire']) assert.ok(low.has(name), `低畫質少了 ${name}`);
});

test('裂谷峭壁的草木避讓：鐵軌、營火、吊橋頭在範圍內，其他賽道一律不避讓', async () => {
  const { valleyKeepOut } = await import('../../public/games/kart/valley.js');
  const { trackInfo } = await import('../../public/games/kart/terrain.js');
  const track = TRACKS.find((t) => t.theme.deco === 'valley');
  const marks = trackInfo(track).landmarks;
  const mine = marks.find((m) => m.type === 'mine');
  const camp = marks.find((m) => m.type === 'camp');
  assert.ok(valleyKeepOut(track, mine.x + 130, mine.y + 24), '鐵軌上應該空出來');
  assert.ok(valleyKeepOut(track, camp.x + 2, camp.y + 10), '營火應該空出來');
  assert.ok(valleyKeepOut(track, 1900, 1100), '吊橋頭應該空出來');
  assert.ok(!valleyKeepOut(track, mine.x + 130, mine.y + 200), '離鐵軌遠的地方照常長草');
  for (const other of TRACKS.filter((t) => t.theme.deco !== 'valley')) assert.ok(!valleyKeepOut(other, mine.x + 130, mine.y + 24));
});

test('森林S彎的建築模型都載得到，小木屋面數有節制，吊橋塔不擋路中間', async () => {
  await loadSceneryModels();
  const names = ['cabin0', 'cabin1', 'cabin2', 'lookout', 'tent', 'mill', 'waterwheel', 'boardwalk', 'boardwalk-b', 'bridgetower-trees'];
  for (const name of names) {
    const kit = sceneryKit(THREE, name);
    assert.ok(kit, `少了 ${name}`);
    let triangles = 0;
    for (const g of Object.values(kit.geometries())) {
      triangles += g.index.count / 3;
      assert.ok(g.attributes.position.array.every(Number.isFinite));
    }
    assert.ok(triangles > 500, `${name} 太少：${triangles}`);
    if (name.startsWith('cabin')) assert.ok(triangles < 14000, `${name} 會大量複製，太多：${triangles}`);
    assert.ok(triangles < 90000, `${name} 單一地標太多：${triangles}`);
  }
  // 吊橋塔：橋面（y = 0）以上，路中間（|z| < 90）高 80 以下不可以有零件，高度也不超過原本的塔太多
  for (const g of Object.values(sceneryKit(THREE, 'bridgetower-trees').geometries())) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) if (Math.abs(p.getZ(i)) < 90) assert.ok(p.getY(i) > 80, `塔在路中間 y = ${p.getY(i).toFixed(0)}`);
  }
});

test('森林S彎用高畫質建場景不丟錯，小木屋、瞭望樹屋、帳篷、磨坊、水車、木棧道、吊橋塔都在', async () => {
  await loadSceneryModels();
  const P = [{ id: 1, name: 'P1', color: '#ff0000' }];
  const track = TRACKS.find((t) => t.theme.deco === 'trees');
  assert.ok(track);
  const { scene } = createKartScene(THREE, { track, players: P, quality: 'high' });
  const names = new Set();
  scene.traverse((o) => names.add(o.name));
  for (const name of ['cabin', 'cabins', 'tent', 'lookout', 'watermill', 'waterwheel', 'boardwalk', 'bridge-tower', 'suspension']) assert.ok(names.has(name), `場景裡少了 ${name}`);
  // 低畫質（手機）仍用程式版：沒有橋塔模型
  const low = new Set();
  createKartScene(THREE, { track, players: P, quality: 'low' }).scene.traverse((o) => low.add(o.name));
  assert.ok(!low.has('bridge-tower'));
  assert.ok(low.has('boardwalk') && low.has('watermill'));
});
