// 道具箱更顯眼：放大約 1.35 倍、離地跟著抬高、邊框與問號發光、外圍一圈光暈（手機也有），能量晶片不變
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { createRace } from '../../public/games/kart/engine.js';
import { viewFromRace } from '../../public/games/kart/net.js';
import { createKartScene } from '../../public/games/kart/scene3d.js';
import { sceneryKit } from '../../public/games/kart/scenery-models.js';

const track = TRACKS[0];
const race = createRace({ track, players: [{ id: 1, name: 'A', color: '#ff3333' }], seed: 1 });
const worlds = new Map();
const worldOf = (quality) => {
  if (!worlds.has(quality)) worlds.set(quality, createKartScene(THREE, { track, players: [], quality }));
  return worlds.get(quality);
};
after(() => { for (const w of worlds.values()) w.dispose(); });

/** 道具箱模型（邊框）的外框，模型座標 */
const trimBox = (suffix = '') => {
  const box = new THREE.Box3();
  for (const g of Object.values(sceneryKit(THREE, `item-box-trim${suffix}`).geometries())) box.union(new THREE.Box3().setFromBufferAttribute(g.attributes.position));
  return box;
};

test('道具箱放大約 1.35 倍（邊長約 32），轉動時最低的角不插進路面，箱頂比跟車鏡頭低', () => {
  const world = worldOf('high');
  const view = viewFromRace(race);
  const local = trimBox();
  const m = new THREE.Matrix4();
  let lowest = Infinity;
  for (let t = 0; t < 20; t += 0.37) {
    world.update(view, t);
    const mesh = world.itemLayers.boxes.group.children[0];
    assert.equal(mesh.count, view.boxes.filter((b) => b.active).length);
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      const edge = new THREE.Vector3().setFromMatrixColumn(m, 0).length() * (local.max.x - local.min.x);
      assert.ok(Math.abs(edge / 24 - 1.35) < 0.02, `邊長 ${edge.toFixed(1)}`);
      const world3 = local.clone().applyMatrix4(m);
      const b = view.boxes.filter((x) => x.active)[i];
      // 盒子轉成斜的時候外框比實際大，所以用外框檢查是偏保守的
      lowest = Math.min(lowest, world3.min.y - (b.z ?? 0));
      assert.ok(world3.max.y - (b.z ?? 0) < 50, '箱頂太高，會擋到跟車鏡頭（高 56）的視線');
    }
  }
  assert.ok(lowest > 0, `箱子最低的角插進路面 ${lowest.toFixed(2)}`);
});

test('道具箱的光暈：獨立一層、和道具箱一樣多，半透明不寫深度，手機也有', () => {
  for (const quality of ['high', 'low']) {
    const world = worldOf(quality);
    const view = viewFromRace(race);
    world.update(view, 1);
    const halo = world.itemLayers.boxHalo;
    assert.equal(halo.count(), world.itemLayers.boxes.count(), quality);
    const [mesh] = halo.group.children;
    assert.ok(mesh.isInstancedMesh && mesh.material.transparent && !mesh.material.depthWrite, quality);
    assert.equal(mesh.castShadow, false);
    // 光暈和道具箱的位置一樣，只是不跟著轉
    assert.ok(halo.at(0).distanceTo(world.itemLayers.boxes.at(0)) < 1e-6);
    // 光暈這一層要先加進場景，半透明的排序才會畫在玻璃前面（也就是玻璃後面那一層）
    const order = world.scene.children.indexOf(halo.group);
    assert.ok(order >= 0 && order < world.scene.children.indexOf(world.itemLayers.boxes.group));
  }
});

test('道具箱的邊框與問號照頂點色發光：黃色、白色亮起來，黑色外框維持黑', () => {
  for (const quality of ['high', 'low']) {
    const world = worldOf(quality);
    const trim = world.itemLayers.boxes.group.children.find((m) => m.material.name === 'item-box-trim');
    assert.ok(trim, `${quality} 的邊框要用自己的材質`);
    const shader = { vertexShader: '', fragmentShader: '#include <emissivemap_fragment>', uniforms: {} };
    trim.material.onBeforeCompile(shader);
    const glow = Number(shader.fragmentShader.match(/totalEmissiveRadiance \+= vColor\.rgb \* ([\d.]+);/)?.[1]);
    // 太亮會過曝成一團白、看不到問號；黑框（線性 0.0075）乘上去仍然接近 0
    assert.ok(glow > 0.2 && glow < 0.8, `發光倍數 ${glow}`);
    // 其他道具不受影響
    const coin = world.itemLayers.coins.group.children[0];
    if (coin) assert.notEqual(coin.material, trim.material);
  }
});

test('能量晶片維持原樣：大小還是 1', () => {
  const world = worldOf('high');
  const view = viewFromRace(race);
  world.update(view, 0);
  const coins = view.coins.filter((c) => c.active);
  assert.ok(coins.length > 0);
  const mesh = world.itemLayers.coins.group.children[0];
  const m = new THREE.Matrix4();
  mesh.getMatrixAt(0, m);
  assert.ok(Math.abs(new THREE.Vector3().setFromMatrixColumn(m, 0).length() - 1) < 1e-6);
});
