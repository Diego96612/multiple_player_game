// 頒獎台在五張地圖的位置：不壓路、不泡水、不撞房子和樹與路邊物件，地面夠平；整段運鏡不鑽進地形、不穿過東西、看得到人
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PODIUM_SITES, PODIUM_SIZE, PODIUM_TIME, VEGETATION, podiumCamera, podiumGround, podiumSite, toWorld } from '../../public/games/kart/podium.js';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { createKartScene } from '../../public/games/kart/scene3d.js';
import { loadSceneryModels } from '../../public/games/kart/scenery-models.js';
import { SHOULDER, WATER_LEVEL, groundHeight, surfaceHeight, trackDistance } from '../../public/games/kart/terrain.js';
import { WORLD } from '../../public/games/kart/tracks.js';

/** 天空、地形、水面、路面這種整張地圖一大片的東西，和天上飛的、水裡游的，不算障礙 */
const SKIP = new Set(['sky', 'terrain', 'water', 'asphalt', 'undersea', 'magnet-pull', 'fx-smoke', 'fx-particles', 'fx-trails', 'fx-glow', 'gull', 'balloon', 'liner', 'dolphin', 'fish', 'coral', 'eagles', 'sky-lanterns']);

/** 場景裡每個東西（複製的每一份）的世界外框；跨好幾百單位的路面類網格另外用離路距離檢查 */
function obstacles(scene) {
  scene.updateMatrixWorld(true);
  const out = [];
  const m = new THREE.Matrix4();
  const box = new THREE.Box3();
  const size = new THREE.Vector3();
  scene.traverse((o) => {
    if (!(o.isMesh || o.isInstancedMesh) || !o.geometry) return;
    const name = o.name || o.parent?.name || '?';
    if (SKIP.has(name) || SKIP.has(o.parent?.name) || VEGETATION.test(name)) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    const gb = o.geometry.boundingBox;
    if (!Number.isFinite(gb.min.x)) return;
    const n = o.isInstancedMesh ? o.count : 1;
    for (let i = 0; i < n; i++) {
      if (o.isInstancedMesh) {
        o.getMatrixAt(i, m);
        m.premultiply(o.matrixWorld);
      } else m.copy(o.matrixWorld);
      if (Math.abs(m.determinant()) < 1e-9) continue;
      box.copy(gb).applyMatrix4(m);
      box.getSize(size);
      if (Math.max(size.x, size.z) > 700) continue;
      out.push({ name, min: box.min.clone(), max: box.max.clone() });
    }
  });
  return out;
}

test('五張地圖都有指定的頒獎台位置，換算出來的地點和 PODIUM_SITES 一樣', () => {
  for (const t of TRACKS) {
    assert.ok(PODIUM_SITES[t.id], `${t.id} 要指定頒獎台位置`);
    assert.equal(podiumSite(t), PODIUM_SITES[t.id]);
  }
});

for (const track of TRACKS) {
  test(`${track.name}：頒獎台不壓路、不泡水、不撞東西，運鏡整段不穿過地形、房子、樹`, async () => {
    await loadSceneryModels();
    const site = podiumSite(track);
    const ground = podiumGround(track, site);
    const R = PODIUM_SIZE.radius + 6;
    assert.ok(site.x > R && site.z > R && site.x < WORLD.w - R && site.z < WORLD.h - R, '在地圖範圍內');
    // 圓台範圍：離路夠遠（路肩護欄外面）、不在水裡、地面夠平（外牆往下埋 10）
    let lo = Infinity;
    for (let a = 0; a < 32; a++) {
      for (const r of [0, PODIUM_SIZE.radius / 2, PODIUM_SIZE.radius, R]) {
        const x = site.x + Math.cos((a / 32) * Math.PI * 2) * r;
        const z = site.z + Math.sin((a / 32) * Math.PI * 2) * r;
        assert.ok(trackDistance(track, x, z).d > track.width / 2 + SHOULDER + 8, `${track.id} 圓台壓到路或護欄`);
        assert.ok(groundHeight(track, x, z) > WATER_LEVEL + 1.5, `${track.id} 圓台泡在水裡`);
        if (r <= PODIUM_SIZE.radius) lo = Math.min(lo, surfaceHeight(track, x, z));
      }
    }
    assert.ok(ground - lo < 8, `${track.id} 地面高低差 ${(ground - lo).toFixed(1)}`);
    const world = createKartScene(THREE, { track, players: [], quality: 'high' });
    const obs = obstacles(world.scene);
    world.dispose();
    // 圓台和拱門範圍裡沒有房子、樹、輪胎牆、看板這些東西（矮草叢頒獎時會藏起來）
    for (const o of obs) {
      const cx = Math.max(o.min.x, Math.min(site.x, o.max.x));
      const cz = Math.max(o.min.z, Math.min(site.z, o.max.z));
      assert.ok(Math.hypot(cx - site.x, cz - site.z) > R || o.max.y < ground - 10, `${track.id} 圓台撞到 ${o.name}`);
    }
    // 鏡頭：一到三人的路徑都檢查，每 1/30 秒一格
    const near = (p, margin) => obs.find((o) => p[0] > o.min.x - margin && p[0] < o.max.x + margin && p[1] > o.min.y - margin && p[1] < o.max.y + margin && p[2] > o.min.z - margin && p[2] < o.max.z + margin);
    for (const slots of [[0, 1, 2], [0, 1], [0]]) {
      for (let f = 0; f <= PODIUM_TIME * 30; f++) {
        const t = f / 30;
        const c = podiumCamera(t, slots, site.side);
        const p = toWorld(site, c.pos, ground);
        const tag = `${track.id} ${slots} 第 ${t.toFixed(2)} 秒`;
        assert.ok(p[1] > surfaceHeight(track, p[0], p[2]) + 4, `${tag} 鏡頭鑽進地形`);
        const hit = near(p, 3);
        assert.ok(!hit, `${tag} 鏡頭穿過 ${hit?.name}`);
        // 視線：鏡頭到注視點之間（最後兩成是頒獎台自己）不被房子、樹、地形擋住
        if (t > 2.2) {
          const q = toWorld(site, c.look, ground);
          for (let k = 0.05; k < 0.8; k += 0.05) {
            const m = p.map((v, i) => v + (q[i] - v) * k);
            const block = near(m, 0);
            assert.ok(!block, `${tag} 視線被 ${block?.name} 擋住`);
            assert.ok(m[1] > surfaceHeight(track, m[0], m[2]), `${tag} 視線被地形擋住`);
          }
        }
      }
    }
  });
}
