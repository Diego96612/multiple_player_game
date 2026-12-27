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
