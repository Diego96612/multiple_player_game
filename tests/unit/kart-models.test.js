// 超跑模型在 Node 裡建（沒有 document），檢查面數、繪圖呼叫、外觀差異、輪子、燈和快取
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { animateFlame, buildKart, cacheSize, CACHE_LIMIT, rollWheels } from '../../public/games/kart/kart-models.js';
import { SLOTS, DEFAULT_LOADOUT, optionsOf, randomLoadout } from '../../public/games/kart/loadout.js';
import { BODIES, WHEEL } from '../../public/games/kart/car-bodies.js';
import fs from 'node:fs';
import { FORGE_FILES, FORGE_MATERIALS, MAT, loadForged, parseForged } from '../../public/games/kart/forged.js';

const meshes = (root) => {
  const out = [];
  root.traverse((o) => o.isMesh && out.push(o));
  return out;
};
const triangles = (mesh) => ((mesh.geometry.index ?? mesh.geometry.attributes.position).count / 3) * (mesh.isInstancedMesh ? mesh.count : 1);
const total = (root, visible = false) => meshes(root).filter((m) => !visible || m.visible).reduce((s, m) => s + triangles(m), 0);
const kart = (change = {}, quality = 'high') => buildKart(THREE, { color: '#ff0000', loadout: { ...DEFAULT_LOADOUT, ...change }, quality });
const named = (root, name) => meshes(root).find((m) => m.name === name);

/** 面數最多的組合：每一欄各挑最貴的那件（各欄互不影響，可以直接相加） */
function heaviest(quality) {
  const pick = {};
  for (const slot of SLOTS) {
    pick[slot] = optionsOf(slot).map((o) => [o.id, total(kart({ [slot]: o.id }, quality))]).sort((a, b) => b[1] - a[1])[0][0];
  }
  return kart(pick, quality);
}

/** 第 i 個輪子在車上的外框 */
function wheelBox(root, i) {
  const w = root.userData.wheels;
  w.geometry.computeBoundingBox();
  const m = new THREE.Matrix4();
  w.getMatrixAt(i, m);
  return w.geometry.boundingBox.clone().applyMatrix4(m);
}

test('userData 有車身、輪子、排氣口、火焰、護盾、名牌高度；沒有滑翔翼', () => {
  const root = kart();
  const u = root.userData;
  for (const key of ['shadow', 'body', 'flame', 'shield', 'paint', 'wheels', 'exhaust']) assert.ok(u[key], key);
  assert.ok(u.height > 30);
  for (const o of [u.flame, u.shield]) assert.equal(o.visible, false);
  // 車漆是玩家顏色，色相不變，只是深一點，陽光下才不會泛白
  assert.match(u.paint.color.getHexString(), /^[c-f][0-9a-f]0000$/);
  assert.equal(u.glider, undefined);
  assert.ok(!meshes(root).some((m) => /glider/.test(m.name)), '不可以有滑翔翼網格');
  assert.ok(buildKart(THREE).userData.body, '沒給參數也能建');
});

test('面數：鑄造車身精細版 26,000、手機 1,100 以內；其他零件手機 1,700、精細版（輪圈與引擎另計）24,000 以內（含隱藏的特效）', () => {
  const rest = (root, visible) => total(root, visible) - triangles(named(root, 'kart-paint'));
  for (const option of optionsOf('body')) {
    assert.ok(triangles(named(kart({ body: option.id }), 'kart-paint')) <= 26000, `${option.id} 精細車身`);
    assert.ok(triangles(named(kart({ body: option.id }, 'low'), 'kart-paint')) <= 1100, `${option.id} 手機車身`);
  }
  const low = heaviest('low');
  const high = heaviest('high');
  assert.ok(rest(low, true) <= 1700, `low ${rest(low, true)}`);
  // 輪圈和引擎有自己的上限（每顆輪子 9,000、引擎 16,000，見最後一個測試），這裡只算其他零件
  const others = rest(high) - triangles(named(high, 'kart-glass')) - triangles(named(high, 'kart-rims')) - triangles(named(high, 'kart-engine'));
  assert.ok(others <= 24000, `high ${others}`);
  assert.ok(total(kart({}, 'low')) < total(kart()));
});

test('鑄造模型檔：存在、精細版 ≤ 4.5 MB、手機版 ≤ 300 KB，五台車都有車身與玻璃，材質編號都在表裡', async () => {
  const url = (tier) => new URL(`../../public/games/kart/models/${FORGE_FILES[tier]}`, import.meta.url);
  assert.ok(fs.statSync(url('high')).size <= 4.5 * 1024 * 1024);
  assert.ok(fs.statSync(url('low')).size <= 300 * 1024);
  const high = await loadForged('high');
  const low = await loadForged('low');
  for (const option of optionsOf('body')) {
    for (const [tier, all] of [['high', high], ['low', low]]) {
      const m = all[option.id];
      assert.ok(m && m.index.length > 300, `${tier} ${option.id}`);
      const mats = new Set();
      for (let i = 0; i < m.count; i++) mats.add(m.surf[i * 4]);
      assert.ok([...mats].every((id) => id < FORGE_MATERIALS.length), `${tier} ${option.id} 材質編號`);
      assert.ok(mats.has(MAT.paint), `${tier} ${option.id} 有烤漆`);
      if (tier === 'high') {
        for (const id of [MAT.lamp, MAT.tail, MAT.cast, MAT.gap]) assert.ok(mats.has(id), `${option.id} 有材質 ${id}`);
      }
      assert.ok(m.index.every((v) => v < m.count));
    }
    assert.ok(high[`${option.id}-glass`].index.length > 30, `${option.id} 玻璃`);
  }
  assert.throws(() => parseForged(new ArrayBuffer(16)), /KFRG/);
});

test('繪圖呼叫：手機平常 4 個（車身色、零件、四輪、影子），精細版多一個半透明玻璃、不超過 8 個', () => {
  const visible = (root) => meshes(root).filter((m) => m.visible).length;
  assert.equal(visible(kart({}, 'low')), 4);
  assert.ok(visible(kart()) <= 8);
  const glass = named(kart(), 'kart-glass');
  assert.ok(glass.material.transparent && glass.material.opacity < 0.6 && !glass.material.depthWrite, '玻璃半透明、不寫深度');
  assert.ok(!named(kart({}, 'low'), 'kart-glass'), '手機省略玻璃');
  assert.ok(named(kart(), 'kart-wheels').isInstancedMesh);
});

test('建一台車夠快：精細版 40 ms、手機 8 ms 以內（沒有快取的組合）', () => {
  const chars = optionsOf('char').map((o) => o.id);
  for (const [quality, limit] of [['high', 40], ['low', 8]]) {
    const times = optionsOf('body').map((b, i) => {
      const t = performance.now();
      kart({ body: b.id, char: chars[(i + 3) % chars.length], engine: 'flat', tyre: 'drift' }, quality);
      return performance.now() - t;
    }).sort((a, b) => a - b);
    assert.ok(times[2] <= limit, `${quality} ${times[2].toFixed(1)} ms`);
  }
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

test('五台車外形互不相同，比例像超跑：長 54～58、寬 31 以內（含後視鏡）、車身（含駝峰）不高於 15', () => {
  const shapes = new Set();
  for (const option of optionsOf('body')) {
    const paint = named(kart({ body: option.id }), 'kart-paint').geometry;
    // 只量烤漆的部分（鑄造車身連座艙框、車牌、擴散器都在同一個網格裡）
    const surf = paint.attributes.surf;
    const pos = paint.attributes.position;
    const box = new THREE.Box3();
    for (let i = 0; i < surf.count; i++) if (Math.round(surf.getX(i) * 255) === MAT.paint) box.expandByPoint(new THREE.Vector3().fromBufferAttribute(pos, i));
    assert.ok(box.max.x - box.min.x > 54 && box.max.x - box.min.x < 58.5, `${option.id} 長 ${box.min.x}..${box.max.x}`);
    assert.ok(box.max.x > 20, `${option.id} 車頭朝 +x`);
    assert.ok(box.max.z < 15.5 && box.min.z > -15.5, `${option.id} 寬 ${box.max.z}`);
    assert.ok(box.min.y > 1 && box.max.y < 15, `${option.id} 高 ${box.min.y}..${box.max.y}`);
    shapes.add(Array.from(paint.attributes.position.array.slice(0, 600), (v) => v.toFixed(1)).join());
  }
  assert.equal(shapes.size, 5);
  assert.ok(WHEEL.front - WHEEL.rear > 30 && WHEEL.r * 2 > 8.8 && WHEEL.r * 2 < 9.4, '軸距約 32、輪胎直徑約 9');
});

test('車門腰線不可以凹下去：車門中段的腰線高度 ≥ 前葉子板頂 − 1', () => {
  /** x 範圍內、車身外側（|z| > 10）車身色的最高點 */
  const topOf = (geo, x0, x1) => {
    const pos = geo.attributes.position;
    let top = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      if (x >= x0 && x <= x1 && Math.abs(pos.getZ(i)) > 10) top = Math.max(top, pos.getY(i));
    }
    return top;
  };
  for (const option of optionsOf('body')) {
    const geo = named(kart({ body: option.id }), 'kart-paint').geometry;
    const fender = topOf(geo, WHEEL.front - 2, WHEEL.front + 2);
    const door = topOf(geo, -4, 2);
    assert.ok(door >= fender - 1, `${option.id} 腰線 ${door.toFixed(2)}、葉子板 ${fender.toFixed(2)}`);
    assert.ok(fender > 10 && fender < 11.6, `${option.id} 前葉子板頂 ${fender.toFixed(2)}`);
  }
});

test('角色縮小坐進座艙：頭頂不會高出車身太多，名牌高度跟著變', () => {
  for (const char of optionsOf('char').map((o) => o.id)) {
    const geo = named(kart({ char }), 'kart-detail').geometry;
    geo.computeBoundingBox();
    assert.ok(geo.boundingBox.max.y < 36, `${char} 頂 ${geo.boundingBox.max.y}`);
  }
  assert.ok(kart().userData.height < 36);
});

test('四個輪子貼地、在車身兩側；前輪會轉向，四輪都會滾動', () => {
  const root = kart();
  for (let i = 0; i < 4; i++) {
    const box = wheelBox(root, i);
    assert.ok(Math.abs(box.min.y) < 0.35, `輪子 ${i} 底部 ${box.min.y}`);
    assert.ok(Math.abs(box.max.z) > 8 || Math.abs(box.min.z) > 8, `輪子 ${i} 在兩側`);
  }
  const matrix = (i) => {
    const m = new THREE.Matrix4();
    root.userData.wheels.getMatrixAt(i, m);
    return m.elements.slice();
  };
  const before = [0, 1, 2, 3].map(matrix);
  rollWheels(root, 300, 0, 0);
  rollWheels(root, 300, 0, 1 / 30);
  const rolled = [0, 1, 2, 3].map(matrix);
  for (let i = 0; i < 4; i++) assert.notDeepEqual(rolled[i], before[i], `輪子 ${i} 要滾動`);
  // 只轉方向、不前進：前輪轉向，後輪不動
  for (let t = 1; t < 40; t++) rollWheels(root, 0, 1, 1 / 30 + t / 60);
  const steered = [0, 1, 2, 3].map(matrix);
  const yaw = (e) => Math.atan2(e[8], e[10]);
  assert.ok(Math.abs(yaw(steered[0]) - yaw(rolled[0])) > 0.3, '前輪會轉向');
  assert.deepEqual(steered[2], rolled[2], '後輪不轉向');
});

test('尾燈和頭燈自己會發光（精細版與手機都是），位置在車尾和車頭', () => {
  for (const quality of ['high', 'low']) {
    for (const option of optionsOf('body')) {
      const geo = named(kart({ body: option.id }, quality), 'kart-paint').geometry;
      const pos = geo.attributes.position;
      const surf = geo.attributes.surf;
      let rear = 0;
      let front = 0;
      for (let i = 0; i < pos.count; i++) {
        const id = Math.round(surf.getX(i) * 255);
        if (FORGE_MATERIALS[id][3] <= 0) continue;
        if (pos.getX(i) < -20 && id === MAT.tail) rear++;
        if (pos.getX(i) > 15 && id === MAT.lamp) front++;
      }
      assert.ok(rear > 0, `${quality} ${option.id} 紅色尾燈`);
      if (quality === 'high') assert.ok(front > 0, `${quality} ${option.id} 頭燈`);
    }
  }
});

test('火焰對準排氣口：中央三管一道火、左右排氣分兩道', () => {
  for (const option of optionsOf('body')) {
    const root = kart({ body: option.id });
    const { flame, exhaust } = root.userData;
    assert.deepEqual(exhaust.map((e) => [e.x, e.y, e.z]), BODIES[option.id].exhaust.tips);
    assert.ok(Math.abs(flame.position.x - Math.min(...exhaust.map((e) => e.x))) < 1.5, option.id);
    flame.geometry.computeBoundingBox();
    const { min, max } = flame.geometry.boundingBox;
    if (option.id === 'f458') assert.ok(max.z < 6 && min.z > -6, '中央排氣只有一道');
    else assert.ok(max.z > 6 && min.z < -6, `${option.id} 左右兩道`);
  }
  assert.ok(WHEEL.r > 4 && WHEEL.z > 9);
});

test('同一組配備共用幾何；車身色材質各自獨立；dispose 後還能繼續用', () => {
  const a = kart();
  const b = kart();
  for (const name of ['kart-paint', 'kart-wheels']) assert.equal(named(a, name).geometry, named(b, name).geometry);
  assert.notEqual(a.userData.paint, b.userData.paint);
  for (const m of meshes(a)) {
    m.geometry.dispose();
    m.material.dispose();
  }
  const c = kart();
  assert.ok(meshes(c).every((m) => m.geometry.attributes.position.count > 0));
});

test('幾何快取有上限，丟掉的會 dispose，常用的留著', () => {
  const geometryOf = (root) => named(root, 'kart-detail').geometry;
  let n = 0;
  const rng = () => {
    n = (n * 1103515245 + 12345) % 2147483648;
    return n / 2147483648;
  };
  for (const quality of ['low', 'high']) {
    const kind = quality === 'low' ? 'low' : 'high';
    const keep = geometryOf(kart({ char: 'sand' }, quality));
    const old = geometryOf(kart({ char: 'monk' }, quality));
    let disposed = 0;
    old.addEventListener('dispose', () => disposed++);
    for (let i = 0; i < CACHE_LIMIT[kind] * 3; i++) {
      buildKart(THREE, { loadout: randomLoadout(rng), quality });
      assert.equal(geometryOf(kart({ char: 'sand' }, quality)), keep, '一直在用的不可以被丟掉');
    }
    assert.equal(cacheSize()[kind], CACHE_LIMIT[kind]);
    assert.equal(disposed, 1);
    assert.notEqual(geometryOf(kart({ char: 'monk' }, quality)), old);
  }
  assert.ok(CACHE_LIMIT.low >= 50, '50 台車的比賽要放得下');
});

test('精細版車身是金屬烤漆（高金屬度＋透明漆層），零件依頂點區分材質；手機維持便宜材質', () => {
  const high = kart({}, 'high');
  const low = kart({}, 'low');
  assert.ok(high.userData.paint.isMeshPhysicalMaterial && high.userData.paint.clearcoat > 0.5);
  assert.ok(high.userData.paint.metalness >= 0.9 && FORGE_MATERIALS[MAT.paint][1] >= 0.25 && FORGE_MATERIALS[MAT.paint][1] <= 0.35);
  assert.ok(low.userData.paint.isMeshLambertMaterial);
  const detail = named(high, 'kart-detail');
  const surface = detail.geometry.attributes.surface;
  assert.equal(surface.count, detail.geometry.attributes.position.count);
  const rough = new Set(Array.from({ length: surface.count }, (_, i) => surface.getX(i).toFixed(2)));
  assert.ok(rough.size >= 3, '塑膠、布料、金屬的粗糙度不同');
  // 輪圈和引擎是鑄造網格：金屬材質、依頂點分材質
  for (const name of ['kart-rims', 'kart-engine']) {
    const m = named(high, name);
    assert.ok(m.material.isMeshPhysicalMaterial && m.geometry.attributes.surf, name);
    assert.ok(!named(low, name), `手機沒有 ${name}`);
  }
  const lowDetail = named(low, 'kart-detail');
  assert.ok(!lowDetail.geometry.attributes.surface);
  assert.ok(lowDetail.material.isMeshLambertMaterial);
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

test('六種輪圈、六種引擎都是各自不同的鑄造網格，輪圈跟著輪子轉；每顆輪子（胎＋圈＋碟）≤ 9,000、引擎 ≤ 16,000', async () => {
  const high = await loadForged('high');
  for (const [slot, name, limit] of [['tyre', 'kart-rims', 9000], ['engine', 'kart-engine', 16000]]) {
    const seen = new Set();
    for (const option of optionsOf(slot)) {
      const m = named(kart({ [slot]: option.id }), name);
      // 輪圈是四輪共用的 InstancedMesh，換算成一顆；再加上模型檔裡同款的鍛造輪胎
      const one = slot === 'tyre' ? triangles(m) / 4 + high[`tyre-${option.id}`].index.length / 3 : triangles(m);
      assert.ok(one <= limit, `${option.id} ${one} 面`);
      seen.add(m.geometry);
    }
    assert.equal(seen.size, optionsOf(slot).length);
  }
  // 引擎代表色是縐紋烤漆，不是車身亮面烤漆；材質表有這一格
  assert.ok(FORGE_MATERIALS.length > MAT.wrinkle);
  const v8 = high['eng-v8'];
  assert.ok(Array.from({ length: v8.count }, (_, i) => v8.surf[i * 4]).includes(MAT.wrinkle), 'V8 頭蓋是縐紋烤漆');
  for (const option of optionsOf('tyre')) {
    const t = high[`tyre-${option.id}`];
    assert.ok(t.index.length / 3 > 2000 && Array.from({ length: t.count }, (_, i) => t.surf[i * 4]).every((id) => id === MAT.rubber), `${option.id} 鍛造輪胎`);
  }
  const root = kart();
  const at = (i) => {
    const m = new THREE.Matrix4();
    named(root, 'kart-rims').getMatrixAt(i, m);
    return m.elements.slice();
  };
  const before = at(0);
  for (let t = 1; t < 10; t++) rollWheels(root, 30, 1, t / 60);
  assert.notDeepEqual(at(0), before);
  const tyres = new THREE.Matrix4();
  root.userData.wheels.getMatrixAt(0, tyres);
  assert.deepEqual(at(0), tyres.elements.slice(), '輪圈和輪胎同一個姿勢');
});
