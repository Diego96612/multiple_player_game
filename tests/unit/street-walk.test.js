// 老街的路緣、人行道與落花：只畫在老街範圍、高度合理、花瓣貼在地上；黃昏的光線偏暖、有影子
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { createKartScene } from '../../public/games/kart/scene3d.js';
import { loadPhotoTextures } from '../../public/games/kart/photo-materials.js';
import { inOldStreet } from '../../public/games/kart/lantern-scape.js';
import { MOOD } from '../../public/games/kart/looks.js';
import { trackDistance, trackInfo } from '../../public/games/kart/terrain.js';
import { CURB_SLABS, curbSlabs } from '../../public/games/kart/textures.js';
import { useKitSource } from '../../public/games/kart/night-market.js';

// 場景模型（元宵燈會、礦車遊樂園）載不到時維持原本的樣子，這個檔案驗的是舊場景
useKitSource(() => null);

await loadPhotoTextures('high', { decode: async (name) => ({ name, width: 8, height: 8 }) });

const scenes = new Map();
function sceneOf(track, quality = 'high') {
  const key = `${track.id}-${quality}`;
  if (!scenes.has(key)) scenes.set(key, createKartScene(THREE, { track, players: [{ id: 1, name: 'P1', color: '#ff0000' }], quality }).scene);
  return scenes.get(key);
}
const find = (scene, name) => {
  let found = null;
  scene.traverse((o) => { if (o.name === name) found = o; });
  return found;
};
const lantern = TRACKS.find((t) => t.theme.deco === 'lantern');
const NAMES = ['old-curb', 'old-walk', 'fallen-petals'];

test('只有天燈山城畫路緣、人行道與落花，其他地圖都沒有', () => {
  for (const track of TRACKS) {
    for (const name of NAMES) {
      const mesh = find(sceneOf(track), name);
      assert.equal(Boolean(mesh), track === lantern, `${track.id} 的 ${name}`);
    }
  }
});

test('路緣與人行道只在老街範圍，而且路緣高出路面約 1.5', () => {
  const scene = sceneOf(lantern);
  const { half } = trackInfo(lantern);
  const from = lantern.pts.findIndex((_, i) => inOldStreet(lantern, i));
  const to = lantern.pts.findLastIndex((_, i) => inOldStreet(lantern, i));
  for (const name of ['old-curb', 'old-walk']) {
    const pos = find(scene, name).geometry.attributes.position;
    let top = 0;
    for (let i = 0; i < pos.count; i++) {
      const near = trackDistance(lantern, pos.getX(i), pos.getZ(i));
      assert.ok(near.index >= from - 1 && near.index <= to + 1, `${name} 的頂點跑到老街外（取樣點 ${near.index}）`);
      assert.ok(near.d >= half - 0.5, `${name} 蓋到路面上`);
      top = Math.max(top, pos.getY(i) - lantern.pts[near.index].z);
    }
    // 路面本身在中心線上 0.35 的地方
    if (name === 'old-curb') assert.ok(top - 0.35 > 1.2 && top - 0.35 < 1.8, `路緣高出路面 ${(top - 0.35).toFixed(2)}`);
    else assert.ok(top < 1.6, `人行道比路緣還高：${top.toFixed(2)}`);
  }
});

test('落花貼在路面、路緣或人行道上，不會浮空也不會埋進去，而且靠邊比路中間多', () => {
  const mesh = find(sceneOf(lantern), 'fallen-petals');
  const { half } = trackInfo(lantern);
  assert.ok(mesh.count > 500, `落花只有 ${mesh.count} 片`);
  const m = new THREE.Matrix4();
  const at = new THREE.Vector3();
  let edge = 0;
  let middle = 0;
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    at.setFromMatrixPosition(m);
    const near = trackDistance(lantern, at.x, at.z);
    const lift = at.y - lantern.pts[near.index].z;
    assert.ok(lift > 0.35 && lift < 2.1, `第 ${i} 片離路面中心線 ${lift.toFixed(2)}`);
    assert.ok(near.d < half + 28, `第 ${i} 片落在護欄外`);
    if (near.d < half - 22) middle++;
    else edge++;
  }
  assert.ok(middle < edge * 0.1, `路中間 ${middle} 片、靠邊 ${edge} 片`);
  assert.ok(middle > 0, '路中間一片也沒有');
});

test('手機版的路緣、人行道、落花都比電腦版輕', () => {
  const tris = (scene) => NAMES.reduce((sum, name) => {
    const mesh = find(scene, name);
    return sum + (mesh.geometry.index.count / 3) * (mesh.count ?? 1);
  }, 0);
  const high = tris(sceneOf(lantern));
  const low = tris(sceneOf(lantern, 'low'));
  assert.ok(low < high * 0.4, `手機 ${low} 面、電腦 ${high} 面`);
});

test('路緣貼圖沿路頭尾接得起來，接縫比石板本身暗', () => {
  const map = curbSlabs(THREE);
  const { data, width, height } = map.image;
  const lum = (y) => {
    let sum = 0;
    for (let x = 0; x < width; x++) sum += data[(y * width + x) * 4];
    return sum / width;
  };
  assert.ok(Math.abs(lum(0) - lum(height - 1)) < 12, '頭尾亮度差太多，會出現一條線');
  const rows = Array.from({ length: height }, (_, y) => lum(y)).sort((a, b) => a - b);
  assert.ok(rows[Math.floor(height * 0.005)] < rows[Math.floor(height * 0.5)] * 0.7, '看不出板與板之間的接縫');
  assert.ok(CURB_SLABS.period / CURB_SLABS.max >= 3, '一張貼圖裡要有好幾塊板');
});

test('老街路面：中線是短虛線（一張貼圖四段），沒有路中央的施工縫，邊線很細', () => {
  const data = find(sceneOf(lantern), 'asphalt').material.roughnessMap.image;
  const size = data.width;
  const mask = (x, y) => data.data[(y * size + x) * 4 + 2];
  const mid = size >> 1;
  let changes = 0;
  for (let y = 0; y < size; y++) if ((mask(mid, y) > 30) !== (mask(mid, (y + 1) % size) > 30)) changes++;
  assert.equal(changes, 8, '中線的起訖次數');
  let edgeWidth = 0;
  for (let x = 0; x < size / 2; x++) if (mask(x, 5) > 30) edgeWidth++;
  assert.ok(edgeWidth > 0 && edgeWidth <= 8, `邊線寬 ${edgeWidth} 個像素`);
});

test('黃昏的光：太陽比環境光強、從側面斜斜照來，整體偏暖不偏紫', () => {
  const { sun, sunPower, ambient, skyLight, sunColor } = MOOD.lantern;
  assert.ok(sunPower > ambient * 1.5, `太陽 ${sunPower}、環境光 ${ambient}`);
  const len = Math.hypot(...sun);
  assert.ok(sun[1] / len > 0.2 && sun[1] / len < 0.5, `太陽仰角 ${(Math.asin(sun[1] / len) * 57.3).toFixed(0)} 度，影子要落在路上又不能太短`);
  assert.ok(Math.abs(sun[0]) > Math.abs(sun[2]) * 0.8, '太陽要從側邊來');
  const warm = (hex) => ((hex >> 16) & 255) - (hex & 255);
  assert.ok(warm(sunColor) > 40, '太陽光要偏暖');
  assert.ok(((skyLight >> 16) & 255) >= (skyLight & 255), '天光不能偏紫藍');
});
