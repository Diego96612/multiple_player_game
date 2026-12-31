// 天燈山城的紅燈籠老街樣板段（lantern-street.js、lantern-scape.js 的 oldStreetHouses、tools/blender/lantern.py 的 street 模型）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { loadHomeModels, loadSceneryModels, sceneryKit } from '../../public/games/kart/scenery-models.js';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { trackDistance, trackInfo } from '../../public/games/kart/terrain.js';
import { createKartScene } from '../../public/games/kart/scene3d.js';
import { STREET_HOUSES, inOldStreet, oldStreetHouses } from '../../public/games/kart/lantern-scape.js';
import { useKitSource } from '../../public/games/kart/night-market.js';

// 場景模型（元宵燈會、礦車遊樂園）載不到時維持原本的樣子，這個檔案驗的是舊場景
useKitSource(() => null);

const lantern = TRACKS.find((t) => t.theme.deco === 'lantern');
const HOUSES = Object.keys(STREET_HOUSES);
const MODULES = ['street-wall', 'street-wallwin', 'street-rail', 'street-railend', 'street-post'];
const P = [{ id: 1, name: 'P1', color: '#ff0000' }];

function triangles(name) {
  const kit = sceneryKit(THREE, name);
  assert.ok(kit, `少了 ${name}`);
  return Object.values(kit.geometries()).reduce((n, g) => n + g.index.count / 3, 0);
}

function bounds(name) {
  const box = new THREE.Box3();
  for (const g of Object.values(sceneryKit(THREE, name).geometries())) {
    g.computeBoundingBox();
    box.union(g.boundingBox);
  }
  return box;
}

const segOf = (x, y) => trackDistance(lantern, x, y).index;

test('老街房子只在天燈山城那一段：牌樓前後 60 以內沒有房子，正面朝路、離路緣 84 以外（路寬加倍後照路緣算）、彼此不重疊、棟距 20～60', () => {
  for (const t of TRACKS) if (t !== lantern) assert.deepEqual(oldStreetHouses(t), [], t.id);
  const list = oldStreetHouses(lantern);
  assert.ok(list.length >= 16, `只有 ${list.length} 棟`);
  const { half } = trackInfo(lantern);
  for (const kind of HOUSES) assert.ok(list.some((p) => p.kind === kind), `沒有 ${kind}`);
  for (const p of list) {
    assert.ok(inOldStreet(lantern, segOf(p.x, p.y)), `${p.kind} 在老街範圍外`);
    assert.ok(Math.abs(p.u) - p.w / 2 >= 60, `${p.kind} 離牌樓太近：${p.u.toFixed(0)}`);
    const near = trackDistance(lantern, p.x, p.y);
    assert.ok(near.d - STREET_HOUSES[p.kind].d * p.size / 2 >= half + 84, `${p.kind} 太靠近路：${near.d.toFixed(0)}`);
    assert.ok(near.d - p.r > half + 26, `${p.kind} 的佔地壓到護欄`);
    // 模型的 +z 轉到世界是 (sin rot, cos rot)，要指向最近的路
    const q = lantern.pts[near.index];
    const to = [q.x - p.x, q.y - p.y];
    assert.ok((Math.sin(p.rot) * to[0] + Math.cos(p.rot) * to[1]) / Math.hypot(...to) > 0.95, `${p.kind} 沒有面朝路`);
  }
  for (const side of [1, -1]) {
    const row = list.filter((p) => p.side === side).sort((a, b) => a.u - b.u);
    for (let i = 0; i + 1 < row.length; i++) {
      const gap = row[i + 1].u - row[i + 1].w / 2 - (row[i].u + row[i].w / 2);
      assert.ok(gap >= 19.9, `第 ${i} 棟和下一棟擠在一起：${gap.toFixed(1)}`);
    }
  }
  assert.equal(list.filter((p) => p.kind === 'teahouse' && p.side === 1 && p.u > 0).length, 1, '牌樓過後右手邊要有一座茶亭');
});

test('老街模型：房子精緻版每棟 24,000 面以內、-low 版有，大小對得上 STREET_HOUSES；沿路的模組每個 14,000 面以內', async () => {
  await loadSceneryModels();
  for (const name of HOUSES) {
    const high = triangles(name);
    assert.ok(high > 3000 && high <= 24000, `${name} 精緻版 ${high} 面`);
    assert.ok(triangles(`${name}-low`) <= 2400, `${name}-low ${triangles(`${name}-low`)} 面`);
    const size = bounds(name).getSize(new THREE.Vector3());
    const { w, d } = STREET_HOUSES[name];
    assert.ok(Math.abs(size.x - w) < w * 0.12, `${name} 寬 ${size.x.toFixed(1)}，STREET_HOUSES 寫 ${w}`);
    assert.ok(Math.abs(size.z - d) < d * 0.15, `${name} 深 ${size.z.toFixed(1)}，STREET_HOUSES 寫 ${d}`);
  }
  for (const name of MODULES) {
    assert.ok(triangles(name) <= 14000, `${name} ${triangles(name)} 面`);
    assert.ok(triangles(`${name}-low`) < triangles(name), `${name}-low 要比精緻版少`);
  }
  // 石欄杆高約 11～13；木燈柱的橫臂高度要讓燈籠最低處離路面 100 以上
  const rail = bounds('street-rail');
  assert.ok(rail.max.y >= 11 && rail.max.y <= 13, `石欄杆高 ${rail.max.y.toFixed(1)}`);
  assert.ok(bounds('street-post').max.y > 140, '木燈柱太矮');
});

test('天燈山城高畫質實際放的精緻版合計：原本的老街房屋（老街那段已經拿掉）加上紅燈籠老街整段，仍在 200 萬面以內', async () => {
  await loadSceneryModels();
  const { scene } = createKartScene(THREE, { track: lantern, players: P, quality: 'high' });
  let total = 0;
  scene.traverse((o) => {
    if (o.isInstancedMesh && o.name === 'teahouses' && !o.userData.kit.endsWith('-far')) total += (o.geometry.index.count / 3) * o.count;
  });
  for (const m of scene.getObjectByName('old-street').children) total += m.geometry.index.count / 3;
  total += ['temple', 'pagoda', 'pavilion'].reduce((sum, name) => sum + triangles(name), 0);
  assert.ok(total <= 2_000_000, `合計 ${total} 面`);
});

test('天燈山城高畫質：老街合併成幾個網格、影子用低面數替身；這段沒有鋼板護欄立柱、原本的老街房屋與路邊看板', async () => {
  await loadSceneryModels();
  const { scene } = createKartScene(THREE, { track: lantern, players: P, quality: 'high' });
  const street = scene.getObjectByName('old-street');
  assert.ok(street, '少了 old-street');
  const meshes = street.children.filter((m) => m.name !== 'old-street-shadow');
  assert.ok(meshes.length <= 5, `老街分成 ${meshes.length} 個網格，繪圖呼叫太多`);
  assert.ok(meshes.every((m) => !m.castShadow), '精緻版不投影，影子交給替身');
  const proxy = street.getObjectByName('old-street-shadow');
  assert.ok(proxy?.castShadow && proxy.material.colorWrite === false, '影子替身要投影、不畫顏色');
  assert.ok(scene.getObjectByName('street-lanterns').count > 100, '燈籠串太少');
  const m = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const inside = (name) => {
    let n = 0;
    scene.traverse((o) => {
      if (!o.isInstancedMesh || o.name !== name) return;
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        v.setFromMatrixPosition(m);
        if (inOldStreet(lantern, segOf(v.x, v.z))) n++;
      }
    });
    return n;
  };
  assert.equal(inside('teahouses'), 0, '老街範圍裡還有原本的老街房屋');
  assert.equal(inside('barrier-posts'), 0, '老街範圍裡還有鋼板護欄的立柱');
  assert.equal(inside('poles'), 0, '老街範圍裡還有舊的燈籠柱');
  assert.ok(inside('teahouses') === 0 && scene.getObjectByName('teahouses'), '範圍外的老街房屋要照舊');
});

test('手機只載 lantern-low.bin：老街用 -low 版併成一個網格、不投影，其他地圖沒有老街', async () => {
  await loadHomeModels('lantern');
  const { scene } = createKartScene(THREE, { track: lantern, players: P, quality: 'low' });
  const street = scene.getObjectByName('old-street');
  assert.ok(street, '手機少了 old-street');
  assert.equal(street.children.length, 1);
  assert.ok(!street.children[0].castShadow);
  const bay = TRACKS.find((t) => t.theme.deco === 'water');
  assert.equal(createKartScene(THREE, { track: bay, players: P, quality: 'low' }).scene.getObjectByName('old-street'), undefined);
});
