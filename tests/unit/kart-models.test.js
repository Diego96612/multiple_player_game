// 車子模型在 Node 裡建（沒有 document），檢查面數、繪圖呼叫、外觀差異和快取
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { animateFlame, buildKart, cacheSize, CACHE_LIMIT } from '../../public/games/kart/kart-models.js';
import { SLOTS, DEFAULT_LOADOUT, optionsOf, randomLoadout } from '../../public/games/kart/loadout.js';

const meshes = (root) => {
  const out = [];
  root.traverse((o) => o.isMesh && out.push(o));
  return out;
};
const triangles = (mesh) => (mesh.geometry.index ?? mesh.geometry.attributes.position).count / 3;
const total = (root) => meshes(root).reduce((s, m) => s + triangles(m), 0);
const kart = (change = {}, quality = 'high') => buildKart(THREE, { color: '#ff0000', loadout: { ...DEFAULT_LOADOUT, ...change }, quality });

/** 面數最多的組合：每一欄各挑最貴的那件（各欄互不影響，可以直接相加） */
function heaviest(quality) {
  const pick = {};
  for (const slot of SLOTS) {
    pick[slot] = optionsOf(slot).map((o) => [o.id, total(kart({ [slot]: o.id }, quality))]).sort((a, b) => b[1] - a[1])[0][0];
  }
  return kart(pick, quality);
}

test('userData 和原本的車一樣，另外有滑翔翼、輪子、名牌高度', () => {
  const root = kart();
  const u = root.userData;
  for (const key of ['shadow', 'body', 'flame', 'shield', 'paint', 'glider']) assert.ok(u[key], key);
  assert.deepEqual(u.wheels, []);
  assert.ok(u.height > 30);
  for (const o of [u.flame, u.shield, u.glider]) assert.equal(o.visible, false);
  assert.equal(u.paint.color.getHexString(), 'ff0000');
  assert.ok(buildKart(THREE).userData.body, '沒給參數也能建');
});

test('低畫質每台 1,200 三角形以內、高畫質 6,000 以內（含隱藏的特效）', () => {
  const low = total(heaviest('low'));
  const high = total(heaviest('high'));
  assert.ok(low <= 1200, `low ${low}`);
  assert.ok(high <= 6000, `high ${high}`);
  assert.ok(total(kart({}, 'low')) < total(kart()));
});

test('平常看得到 3 個繪圖呼叫，滑翔時 4 個', () => {
  const root = kart({}, 'low');
  const visible = () => meshes(root).filter((m) => m.visible).length;
  assert.equal(visible(), 3);
  root.userData.glider.visible = true;
  assert.equal(visible(), 4);
});

test('每一件角色和配備的造型都不一樣，座標都是正常數字', () => {
  for (const slot of SLOTS) {
    const seen = new Set();
    for (const option of optionsOf(slot)) {
      for (const quality of ['high', 'low']) {
        const root = kart({ [slot]: option.id }, quality);
        const parts = meshes(root).filter((m) => m.name.startsWith('kart-'));
        const signature = parts.map((m) => {
          const all = [...m.geometry.attributes.position.array, ...(m.geometry.attributes.color?.array ?? [])];
          assert.ok(all.every(Number.isFinite), option.id);
          return `${all.length}:${all.reduce((s, v, i) => s + v * ((i % 97) + 1), 0).toFixed(2)}`;
        }).join('|');
        if (quality === 'high') seen.add(signature);
      }
    }
    assert.equal(seen.size, optionsOf(slot).length, slot);
  }
});

test('車身大小跟碰撞半徑相稱，車頭朝 +x', () => {
  for (const option of optionsOf('body')) {
    const root = kart({ body: option.id });
    const box = new THREE.Box3();
    for (const m of meshes(root).filter((o) => o.name === 'kart-paint' || o.name === 'kart-detail')) {
      m.geometry.computeBoundingBox();
      box.union(m.geometry.boundingBox);
    }
    assert.ok(box.max.x > 13 && box.max.x < 32 && box.min.x > -32, `${option.id} x ${box.min.x}..${box.max.x}`);
    assert.ok(box.max.z < 23 && box.min.z > -23, `${option.id} z`);
    assert.ok(box.min.y > -2, `${option.id} y`);
  }
});

test('同一組配備共用幾何；車身色材質各自獨立；dispose 後還能繼續用', () => {
  const a = kart();
  const b = kart();
  const [pa, pb] = [a, b].map((r) => meshes(r).find((m) => m.name === 'kart-paint'));
  assert.equal(pa.geometry, pb.geometry);
  assert.notEqual(a.userData.paint, b.userData.paint);
  for (const m of meshes(a)) {
    m.geometry.dispose();
    m.material.dispose();
  }
  const c = kart();
  assert.ok(meshes(c).every((m) => m.geometry.attributes.position.count > 0));
});

test('幾何快取有上限，丟掉的會 dispose，常用的留著', () => {
  const geometryOf = (root) => meshes(root).find((m) => m.name === 'kart-detail').geometry;
  let n = 0;
  const rng = () => {
    n = (n * 1103515245 + 12345) % 2147483648;
    return n / 2147483648;
  };
  for (const quality of ['low', 'high']) {
    const kind = quality === 'low' ? 'low' : 'high';
    const keep = geometryOf(kart({ char: 'owl' }, quality));
    const old = geometryOf(kart({ char: 'chef' }, quality));
    let disposed = 0;
    old.addEventListener('dispose', () => disposed++);
    for (let i = 0; i < CACHE_LIMIT[kind] * 3; i++) {
      buildKart(THREE, { loadout: randomLoadout(rng), quality });
      assert.equal(geometryOf(kart({ char: 'owl' }, quality)), keep, '一直在用的不可以被丟掉');
    }
    assert.equal(cacheSize()[kind], CACHE_LIMIT[kind]);
    assert.equal(disposed, 1);
    assert.notEqual(geometryOf(kart({ char: 'chef' }, quality)), old);
  }
  assert.ok(CACHE_LIMIT.low >= 50, '50 台車的比賽要放得下');
});

test('精細版車漆有透明漆層、零件依頂點區分金屬和橡膠；手機維持便宜材質', () => {
  const high = kart({}, 'high');
  const low = kart({}, 'low');
  assert.ok(high.userData.paint.isMeshPhysicalMaterial && high.userData.paint.clearcoat > 0.5);
  assert.ok(low.userData.paint.isMeshLambertMaterial);
  const detail = meshes(high).find((m) => m.name === 'kart-detail');
  const surface = detail.geometry.attributes.surface;
  assert.equal(surface.count, detail.geometry.attributes.position.count);
  const rough = new Set(Array.from({ length: surface.count }, (_, i) => surface.getX(i).toFixed(2)));
  assert.ok(rough.size >= 4, '金屬、橡膠、塑膠、布料的粗糙度不同');
  assert.ok(!meshes(low).find((m) => m.name === 'kart-detail').geometry.attributes.surface);
});

test('噴射火焰：點火伸出來，熄火時慢慢縮回去再消失', () => {
  const root = kart();
  const { flame } = root.userData;
  let time = 0;
  const step = (boost, seconds, power = 1) => {
    for (let i = 0; i < seconds * 60; i++) animateFlame(root, boost, power, (time += 1 / 60));
  };
  step(false, 0.2);
  assert.equal(flame.visible, false);
  step(true, 0.5);
  assert.ok(flame.visible);
  const full = flame.scale.x;
  step(false, 0.1);
  assert.ok(flame.visible && flame.scale.x < full, '縮回中還看得到');
  step(false, 1.5);
  assert.equal(flame.visible, false);
  step(true, 0.5, 0.55);
  assert.ok(flame.scale.x < full, '迷你加速比較短');
});
