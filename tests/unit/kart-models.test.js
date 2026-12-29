// 超跑模型在 Node 裡建（沒有 document），檢查面數、繪圖呼叫、外觀差異、輪子、燈和快取
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  animateFlame, animatePilot, buildKart, cacheSize, CACHE_LIMIT, DRUM_HIT, DRUM_HITS, DRUM_LEFT_LAG, PILOT_ACTIONS, PILOTS, pilotAction, pilotGeometry, rollWheels, startPilotAction, TURTLE_RELEASE,
} from '../../public/games/kart/kart-models.js';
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
  // 人偶另計（下一個測試），這裡只算車子本身
  const rest = (root, visible) => total(root, visible) - triangles(named(root, 'kart-paint')) - (named(root, 'kart-pilot') ? triangles(named(root, 'kart-pilot')) : 0);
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

test('人偶面數（兩組眼睛都算）：精細版每個角色 14,000、手機 1,500 以內', () => {
  for (const char of optionsOf('char').map((o) => o.id)) {
    const high = named(kart({ char }), 'kart-pilot');
    const low = named(kart({ char }, 'low'), 'kart-pilot');
    if (!high) continue; // 零件還沒進檔的角色用拼貼造型，面數算在零件裡
    assert.ok(triangles(high) <= 14000, `${char} 精細 ${triangles(high)}`);
    assert.ok(triangles(low) <= 1500, `${char} 手機 ${triangles(low)}`);
  }
});

test('繪圖呼叫：手機平常 4 個（車身色、零件、四輪、影子），Blender 人偶多 1 個；精細版多一個半透明玻璃、不超過 9 個', () => {
  const visible = (root) => meshes(root).filter((m) => m.visible).length;
  assert.equal(visible(kart({ char: 'pig' }, 'low')), 5, '八戒是 Blender 人偶，整個人一個網格');
  assert.equal(visible(kart({ char: 'monkey' }, 'low')), 5);
  assert.ok(visible(kart()) <= 9);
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
    // 有 Blender 人偶的角色零件網格一樣，所以用車身、引擎、輪胎區分組合
    const KEEP = { char: 'sand', body: 'nsx', engine: 'v6', tyre: 'rain' };
    const OLD = { char: 'monk', body: 'r8', engine: 'turbo', tyre: 'aero' };
    const keep = geometryOf(kart(KEEP, quality));
    const old = geometryOf(kart(OLD, quality));
    let disposed = 0;
    old.addEventListener('dispose', () => disposed++);
    for (let i = 0; i < CACHE_LIMIT[kind] * 3; i++) {
      buildKart(THREE, { loadout: randomLoadout(rng), quality });
      assert.equal(geometryOf(kart(KEEP, quality)), keep, '一直在用的不可以被丟掉');
    }
    assert.equal(cacheSize()[kind], CACHE_LIMIT[kind]);
    assert.equal(disposed, 1);
    assert.notEqual(geometryOf(kart(OLD, quality)), old);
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

// ---------- Blender 人偶（pilots.bin） ----------
const pilotOf = (root) => root.userData.pilot;

test('悟空、八戒的零件齊全：改用 pilots.bin 的人偶（一個蒙皮網格、八個樞紐群組），不再拼舊造型', () => {
  for (const quality of ['high', 'low']) {
    for (const char of ['monkey', 'pig']) {
      const root = kart({ char }, quality);
      const p = pilotOf(root);
      assert.ok(p, `${char} ${quality} 有人偶`);
      assert.ok(p.mesh.isSkinnedMesh && p.mesh.name === 'kart-pilot');
      assert.equal(p.mesh.skeleton.bones.length, 8);
      for (const key of ['head', 'armL', 'armR', 'prop', 'eyes', 'eyesDizzy']) assert.ok(p[key]?.isBone, `${char} ${key}`);
      assert.equal(!!p.tail, char === 'monkey', '只有悟空有尾巴');
      // 頭的群組放在脖子根部（樞紐），不是原點
      assert.ok(p.head.getWorldPosition(new THREE.Vector3()).y > 10);
      assert.equal(p.mesh.geometry.name, `pilot-${char}${quality === 'low' ? '-low' : ''}`, '高畫質用精細零件、手機用 -low');
      // 質感照材質鍵寫在頂點：金箍、釘耙的金屬度高，布、皮膚不是金屬
      if (quality === 'high') {
        const surf = p.mesh.geometry.attributes.surface;
        const metal = Array.from({ length: surf.count }, (_, i) => surf.getY(i));
        assert.ok(metal.some((m) => m > 0.85) && metal.some((m) => m === 0), `${char} 有金屬也有非金屬`);
        assert.equal(p.mesh.material, named(root, 'kart-detail').material, '跟車子零件共用同一個材質');
      } else assert.ok(p.mesh.geometry.attributes.glow && p.mesh.material.isMeshLambertMaterial);
      // 舊的拼貼角色不再畫：零件網格裡跟其他角色一樣
      assert.equal(named(root, 'kart-detail').geometry, named(kart({ char: char === 'pig' ? 'monkey' : 'pig' }, quality), 'kart-detail').geometry);
    }
  }
});

test('人偶坐得進座艙：拳頭在方向盤上、頭頂不會高出擋風玻璃太多、道具不會伸到車頭前面', () => {
  for (const char of optionsOf('char').map((o) => o.id)) {
    const root = kart({ char });
    if (!pilotOf(root)) continue; // 還沒進檔的角色
    root.updateMatrixWorld(true);
    const p = pilotOf(root);
    const fist = p.handR.clone().applyMatrix4(p.armR.matrixWorld);
    // 方向盤圈在 (3.6, 12.6, 0)，半徑 2.2
    assert.ok(Math.abs(fist.x - 3.6) < 1.5 && Math.abs(fist.y - 12.6) < 1.5 && Math.abs(Math.abs(fist.z) - 2.2) < 1, `${char} 拳頭 ${fist.toArray().map((v) => v.toFixed(1))}`);
    const box = p.mesh.geometry.boundingBox;
    assert.ok(box.max.y < 26, `${char} 頂 ${box.max.y.toFixed(1)}`);
    assert.ok(box.max.x < 10, `${char} 前緣 ${box.max.x.toFixed(1)}`);
    assert.ok(Math.abs(box.max.z) < 9 && Math.abs(box.min.z) < 9, `${char} 寬度在車內`);
  }
});

test('悟淨、三藏的零件還沒進檔時用拼貼造型；零件一進檔就自動改用人偶', () => {
  for (const char of ['sand', 'monk']) {
    const root = kart({ char });
    const ready = !!pilotGeometry(THREE, char, false);
    assert.equal(!!pilotOf(root), ready, char);
    assert.equal(!!named(root, 'kart-pilot'), ready, char);
  }
});

test('缺零件（或少了道具）時退回拼貼造型，補齊後馬上換回人偶，不用改程式', () => {
  const saved = PILOTS.monkey;
  const lowTris = (root) => triangles(named(root, 'kart-detail'));
  const base = lowTris(kart({ char: 'pig' }));
  try {
    for (const spec of [{ prefix: 'nobody', prop: 'staff' }, { prefix: 'monkey', prop: 'nothing' }]) {
      PILOTS.monkey = spec;
      const root = kart({ char: 'monkey' });
      assert.equal(pilotOf(root), null, JSON.stringify(spec));
      assert.ok(!named(root, 'kart-pilot'));
      assert.ok(lowTris(root) > base, '零件網格裡有舊的拼貼角色');
    }
  } finally {
    PILOTS.monkey = saved;
  }
  assert.ok(pilotOf(kart({ char: 'monkey' })));
});

test('暈眩時換成螺旋眼、頭搖晃打圈；恢復後換回睜眼；轉彎時頭轉向前輪的方向', () => {
  const root = kart({ char: 'monkey' });
  const p = pilotOf(root);
  assert.equal(p.eyes.scale.x, 1);
  assert.equal(p.eyesDizzy.scale.x, 0, '平常不顯示螺旋眼');
  const heads = [0.1, 0.3, 0.5].map((t) => {
    animatePilot(root, true, t);
    assert.equal(p.eyes.scale.x, 0);
    assert.equal(p.eyesDizzy.scale.x, 1);
    return p.head.rotation.clone();
  });
  assert.ok(heads.some((r) => Math.abs(r.x) > 0.05) && heads.some((r) => Math.abs(r.z) > 0.05), '頭在打圈');
  assert.notDeepEqual(heads[0].toArray(), heads[1].toArray());
  animatePilot(root, false, 1);
  assert.equal(p.eyes.scale.x, 1);
  assert.equal(p.eyesDizzy.scale.x, 0);
  // 轉彎：方向盤打到底一陣子，頭跟前輪朝同一邊轉
  for (let i = 0; i < 30; i++) rollWheels(root, 100, 1, 2 + i / 60);
  animatePilot(root, false, 2.6);
  assert.ok(p.head.rotation.y < -0.2, `頭轉 ${p.head.rotation.y}`);
  for (let i = 0; i < 30; i++) rollWheels(root, 100, -1, 3 + i / 60);
  animatePilot(root, false, 3.6);
  assert.ok(p.head.rotation.y > 0.2);
  // 拿磁力繩：右手慢慢舉起
  p.pose = 'magnet';
  for (let i = 0; i < 30; i++) animatePilot(root, false, 4 + i / 60);
  assert.ok(p.armR.rotation.z > 0.8 && Math.abs(p.armL.rotation.z) < 0.01);
});

test('人偶幾何各車共用（骨頭各車自己一份）；丟掉一台車時不會把共用的幾何 dispose 掉', () => {
  const a = kart({ char: 'pig' });
  const b = kart({ char: 'pig', body: 'r8' });
  const geo = pilotOf(a).mesh.geometry;
  assert.equal(pilotOf(b).mesh.geometry, geo);
  assert.notEqual(pilotOf(a).head, pilotOf(b).head);
  assert.ok(geo.userData.shared, '標記成共用，丟車的程式會跳過');
  let disposed = 0;
  geo.addEventListener('dispose', () => disposed++);
  // 跟選車預覽、比賽結束一樣的丟法
  a.traverse((o) => {
    if (!o.geometry?.userData.shared) o.geometry?.dispose();
    o.skeleton?.dispose();
  });
  assert.equal(disposed, 0);
  // 快取被擠掉也不會影響人偶
  for (let i = 0; i < CACHE_LIMIT.high + 2; i++) buildKart(THREE, { loadout: randomLoadout(() => (i * 0.137) % 1), quality: 'high' });
  assert.equal(pilotOf(kart({ char: 'pig' })).mesh.geometry, geo);
  assert.equal(disposed, 0);
});

// ---------- 道具動作 ----------
test('道具動作曲線：每個道具都有動作，長度 0.4～0.9 秒，開始與結束都在原位，中間真的有動', () => {
  for (const item of ['turtle', 'banana', 'drum', 'rocket', 'shield']) assert.ok(PILOT_ACTIONS[item], `${item} 有動作`);
  for (const name of ['got', 'cheer']) assert.ok(PILOT_ACTIONS[name], name);
  const size = (pose) => Object.values(pose).flat().reduce((s, v) => s + Math.abs(v), 0);
  for (const [name, a] of Object.entries(PILOT_ACTIONS)) {
    assert.ok(a.time >= 0.4 && a.time <= 0.9, `${name} ${a.time} 秒`);
    assert.ok(size(pilotAction(name, 0)) < 1e-9, `${name} 從原位開始`);
    assert.ok(size(pilotAction(name, a.time - 1e-4)) < 0.01, `${name} 回到原位`);
    assert.equal(pilotAction(name, a.time), null, `${name} 時間到就結束`);
    let most = 0;
    let last = pilotAction(name, 0);
    for (let t = 0; t < a.time; t += 0.005) {
      const pose = pilotAction(name, t);
      most = Math.max(most, size(pose));
      // 曲線連續：每 5 毫秒不會跳超過 0.2 弧度（甩出去那一下最快）
      for (const b of Object.keys(pose)) pose[b].forEach((v, j) => assert.ok(Math.abs(v - last[b][j]) < 0.2, `${name} ${b} 在 ${t.toFixed(3)} 秒跳動`));
      last = pose;
    }
    assert.ok(most > 0.3, `${name} 動作太小`);
  }
  assert.equal(pilotAction('nothing', 0.1), null);
});

test('動作有預備與回彈：丟龜殼先收到左肩再甩到右前方、香蕉皮舉過肩膀頭回頭看、敲鼓兩下落在鼓面', () => {
  const arm = (name, t) => pilotAction(name, t).armR;
  const turtle = PILOT_ACTIONS.turtle.time;
  assert.ok(arm('turtle', turtle * 0.32)[1] > 1, '收到左肩');
  assert.ok(arm('turtle', turtle * 0.62)[1] < -0.5, '甩到右前方');
  assert.ok(arm('turtle', TURTLE_RELEASE - 0.02)[1] > 0 && arm('turtle', TURTLE_RELEASE + 0.02)[1] < 0, '出手時手正好甩過身體前方');
  const banana = PILOT_ACTIONS.banana.time;
  assert.ok(arm('banana', banana * 0.14)[2] < 0, '先往下沉（預備動作）');
  assert.ok(arm('banana', banana * 0.55)[2] > 2.4, '舉過肩膀往後拋');
  assert.ok(pilotAction('banana', banana * 0.55).head[1] < -0.4, '頭回頭看');
  assert.ok(arm('banana', banana * 0.9)[2] < 0, '回彈');
  // 兩下都落在 DRUM_HIT 姿勢（手在擋風玻璃上緣上方，鼓棒才不會穿玻璃），落下前先舉得比它更高，兩下之間彈起來
  for (const t of DRUM_HITS) {
    assert.ok(Math.abs(arm('drum', t)[2] - DRUM_HIT.armR[2]) < 0.02 && Math.abs(pilotAction('drum', t + DRUM_LEFT_LAG).armL[2] - DRUM_HIT.armL[2]) < 0.02, `${t} 秒右手、${t + DRUM_LEFT_LAG} 秒左手落下（左手慢一點點）`);
    assert.ok(arm('drum', t - 0.08)[2] > DRUM_HIT.armR[2] + 0.3, `${t} 秒前先舉高（預備）`);
    assert.ok(Math.abs(arm('drum', t + 0.05)[2] - DRUM_HIT.armR[2]) > 0.1, `${t} 秒後從鼓面彈開（回彈）`);
  }
  // 敲下去是加速撞進去的：落下前一瞬間的速度比整段平均快
  const fall = (arm('drum', DRUM_HITS[0] - 0.02)[2] - arm('drum', DRUM_HITS[0])[2]) / 0.02;
  const mean = (arm('drum', DRUM_HITS[0] - 0.1)[2] - DRUM_HIT.armR[2]) / 0.1;
  assert.ok(fall > mean * 1.3, `敲下去有加速：${fall.toFixed(1)} 對 ${mean.toFixed(1)} 弧度/秒`);
  assert.ok(arm('drum', 0.12)[2] > 1.5, '先舉高');
  assert.ok(pilotAction('rocket', 0.3).body[2] > 0.25, '火箭身體往後仰');
  assert.ok(arm('shield', 0.3)[2] > 1.2, '護盾右手舉起');
  assert.ok(arm('cheer', 0.3)[2] > 1.4, '歡呼舉手');
});

test('動作幅度：火箭、護盾、拿到道具的手都舉過擋風玻璃上緣，歡呼舉得最高（手臂還會拉長）', () => {
  // 肩膀在 (-2.2, 13.3)、拳頭離肩膀約 5：手臂繞 z 舉 0.6 以上，拳頭才高過玻璃上緣（高度 15.2）
  const peak = (name, bone = 'armR') => {
    let most = [0, 0, 0, 0];
    for (let t = 0; t < PILOT_ACTIONS[name].time; t += 0.005) {
      const a = pilotAction(name, t)[bone];
      if (a[2] > most[2]) most = a;
    }
    return most;
  };
  for (const name of ['rocket', 'shield', 'got', 'cheer']) assert.ok(peak(name)[2] >= 0.6, `${name} 手舉過玻璃上緣：${peak(name)[2].toFixed(2)}`);
  for (const name of ['shield', 'got', 'cheer']) assert.ok(peak(name)[2] >= 1.2, `${name} 舉得夠高：${peak(name)[2].toFixed(2)}`);
  assert.ok(peak('cheer')[3] >= 0.3 && peak('cheer')[2] > peak('got')[2], '歡呼比拿到道具舉得高，手臂拉長');
  // 護盾雙手一起舉；火箭、護盾的頭與身體也要動，從車前看得出來
  assert.ok(peak('shield', 'armL')[2] >= 1.2, '護盾左手也舉');
  for (const name of ['rocket', 'shield', 'got']) {
    let head = 0;
    let body = 0;
    for (let t = 0; t < PILOT_ACTIONS[name].time; t += 0.005) {
      const pose = pilotAction(name, t);
      head = Math.max(head, Math.abs(pose.head[2]));
      body = Math.max(body, Math.abs(pose.body[2]));
    }
    assert.ok(head >= 0.1 && body >= 0.1, `${name} 頭 ${head.toFixed(2)}、身體 ${body.toFixed(2)} 幅度不夠`);
  }
});

test('人偶做動作：疊在平常姿勢上，做完平順回到方向盤；暈眩立刻打斷；暈眩中不會開始新動作', () => {
  const root = kart({ char: 'monkey' });
  const p = pilotOf(root);
  animatePilot(root, false, 10);
  const rest = p.armR.rotation.toArray().slice(0, 3);
  assert.ok(startPilotAction(root, 'turtle'));
  assert.equal(startPilotAction(root, 'turtle'), false, '同一個動作剛開始時不重來');
  animatePilot(root, false, 10.1);
  animatePilot(root, false, 10.3);
  assert.ok(p.armR.rotation.y > 0.5, '右手收到左肩');
  for (let t = 10.2; t < 11; t += 1 / 60) animatePilot(root, false, t);
  assert.equal(p.action, null, '做完了');
  p.armR.rotation.toArray().slice(0, 3).forEach((v, i) => assert.ok(Math.abs(v - rest[i]) < 1e-6, '回到方向盤'));
  // 暈眩打斷
  startPilotAction(root, 'cheer');
  animatePilot(root, false, 12);
  animatePilot(root, false, 12.3);
  assert.ok(p.armR.rotation.z > 1.2);
  animatePilot(root, true, 12.32);
  assert.equal(p.action, null);
  assert.ok(Math.abs(p.armR.rotation.z) < 0.01, '暈眩的那一幀手就回來');
  assert.equal(startPilotAction(root, 'shield'), false, '暈眩中不做');
  assert.equal(startPilotAction(kart({ char: 'monkey' }), 'nothing'), false);
});
