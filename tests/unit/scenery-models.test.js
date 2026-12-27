// Blender 建好的海灣模型：八個模型都載得到、尺寸合理，每個場景拿到自己的零件庫
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { loadSceneryModels, sceneryKit } from '../../public/games/kart/scenery-models.js';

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
