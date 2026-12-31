// 植物：樹的三級細緻度、地被、城市用的行道樹與谷地資料
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { SHOULDER, trackDistance, trackInfo } from '../../public/games/kart/terrain.js';
import { QUALITY } from '../../public/games/kart/looks.js';
import { buildFoliage, streetTrees, hedges, planters } from '../../public/games/kart/foliage.js';
import * as plant from '../../public/games/kart/plants.js';
import * as tex from '../../public/games/kart/textures.js';
import { useKitSource } from '../../public/games/kart/night-market.js';

// 這個檔案驗的是原本的森林（備用路徑）：讓蘑菇精靈村的模型載不到，沿用舊森林；新場景的測試在 fairy-forest.test.js
useKitSource(() => null);

const tris = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;
const ctxOf = (track, quality = 'low') => ({ THREE, track, q: QUALITY[quality], neon: track.theme.deco === 'neon', clock: { value: 0 }, group: new THREE.Group(), tick: [] });
const named = (group) => {
  const found = new Map();
  group.traverse((o) => o.name && found.set(o.name, [...(found.get(o.name) ?? []), o]));
  return found;
};

test('每種樹每個變化都能長出來，近景在 2500 三角形以內，中景比近景簡單', () => {
  for (const kind of plant.TREE_KINDS) {
    for (let v = 0; v < plant.VARIANTS[kind]; v++) {
      const near = plant.tree(THREE, kind, v, 0, 2);
      const mid = plant.tree(THREE, kind, v, 1, 2);
      const count = (m) => (m.wood ? tris(m.wood) : 0) + (m.leaf ? tris(m.leaf) : 0);
      assert.ok(count(near) > 0 && count(near) < 2500, `${kind}${v} 近景 ${count(near)}`);
      assert.ok(count(mid) < count(near), `${kind}${v} 中景沒有比較簡單`);
      for (const g of [near.wood, near.leaf, mid.wood, mid.leaf]) {
        if (g) for (const x of g.attributes.position.array) assert.ok(Number.isFinite(x));
      }
    }
  }
  assert.ok(tris(plant.farTree(THREE, 'pine')) <= 8);
});

test('同一種樹的不同變化形狀不一樣', () => {
  const a = plant.tree(THREE, 'broad', 0, 0, 1).wood.attributes.position.array;
  const b = plant.tree(THREE, 'broad', 1, 0, 1).wood.attributes.position.array;
  assert.notDeepEqual(Array.from(a.slice(0, 60)), Array.from(b.slice(0, 60)));
});

test('鏤空貼圖每一層 mipmap 都保有葉子的覆蓋率', () => {
  const t = tex.leaves(THREE, 128);
  const cover = (m) => {
    let n = 0;
    for (let i = 3; i < m.data.length; i += 4) if (m.data[i] >= 128) n++;
    return n / (m.data.length / 4);
  };
  const base = cover(t.mipmaps[0]);
  assert.ok(base > 0.1);
  for (const m of t.mipmaps.slice(1, 5)) assert.ok(Math.abs(cover(m) - base) < base * 0.35, `${m.width} ${cover(m)} vs ${base}`);
  assert.equal(t.mipmaps.at(-1).width, 1);
});

test('各地圖種出草、灌木、石頭，城市不種', () => {
  for (const track of TRACKS) {
    const ctx = ctxOf(track);
    buildFoliage(ctx);
    const found = named(ctx.group);
    if (track.theme.deco === 'neon') {
      assert.equal(found.size, 0);
      continue;
    }
    for (const name of ['grass', 'bushes', 'rocks']) assert.ok(found.has(name), `${track.id} 少了 ${name}`);
  }
  const forest = named((() => { const c = ctxOf(TRACKS[1]); buildFoliage(c); return c.group; })());
  for (const name of ['logs', 'stumps', 'toadstools', 'ferns', 'pine-trunks', 'leaf-trunks']) assert.ok(forest.has(name), name);
  const lantern = named((() => { const c = ctxOf(TRACKS[3]); buildFoliage(c); return c.group; })());
  for (const name of ['bamboo', 'petals', 'cherry-trunks']) assert.ok(lantern.has(name), name);
});

test('路邊的石頭不會壓在護欄上', () => {
  for (const track of TRACKS.filter((t) => t.theme.deco !== 'neon')) {
    const { half } = trackInfo(track);
    const ctx = ctxOf(track, 'high');
    buildFoliage(ctx);
    const { group } = ctx;
    let count = 0;
    const m = new THREE.Matrix4();
    const v = new THREE.Vector3();
    group.traverse((o) => {
      if (o.name !== 'rocks') return;
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < o.count; i++, count++) {
        o.getMatrixAt(i, m);
        v.setFromMatrixPosition(m);
        if (trackDistance(track, v.x, v.z).d > half + 100) continue;
        for (let j = 0; j < pos.count; j++) {
          v.fromBufferAttribute(pos, j).applyMatrix4(m);
          const gap = trackDistance(track, v.x, v.z).d - half;
          assert.ok(gap > SHOULDER, `${track.id} 第 ${i} 顆石頭離路緣只有 ${gap.toFixed(1)}`);
        }
      }
    });
    assert.ok(count > 20, `${track.id} 只剩 ${count} 顆石頭`);
  }
});

test('峽谷用的矮松、鼠尾草與乾灌木模型可用（賽道加入後由 buildFoliage 的 valley 設定使用）', () => {
  for (let v = 0; v < 3; v++) assert.ok(plant.tree(THREE, 'scrub', v, 0, 1).leaf);
  for (const kind of ['sage', 'dry']) assert.ok(plant.shrub(THREE, kind, 0, 1).leaf, kind);
  for (let v = 0; v < 3; v++) assert.ok(tris(plant.rockModel(THREE, v, 1)) > 50);
});

test('行道樹、樹籬、植栽箱可以在城市裡種', () => {
  const ctx = ctxOf(TRACKS[2], 'high');
  const list = [{ x: 400, y: 300, h: 0, size: 50 }, { x: 440, y: 300, h: 0, size: 40 }, { x: 480, y: 300, h: 0, size: 60 }];
  const trees = streetTrees(ctx, list);
  assert.ok(trees.length >= 2);
  assert.equal(trees.reduce((n, m) => n + (m.name === 'street-trunks' ? m.count : 0), 0), 3);
  assert.ok(hedges(ctx, list).length === 2);
  assert.ok(planters(ctx, list).length === 2);
});

// ---- 天燈山城的老街植栽（照實景參考圖排）

const tri = (g) => g.index.count / 3;
const lanternTrack = TRACKS.find((t) => t.theme.deco === 'lantern');
const lanternHigh = (() => { const c = ctxOf(lanternTrack, 'high'); buildFoliage(c); return named(c.group); })();
/** 每個實例的每個頂點（世界座標）交給 visit */
const eachVertex = (mesh, visit) => {
  const m = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const pos = mesh.geometry.attributes.position;
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    for (let j = 0; j < pos.count; j++) visit(v.fromBufferAttribute(pos, j).applyMatrix4(m), i);
  }
};
const rootsOf = (meshes) => meshes.flatMap((mesh) => Array.from({ length: mesh.count }, (_, i) => {
  const m = new THREE.Matrix4();
  mesh.getMatrixAt(i, m);
  return { x: m.elements[12], y: m.elements[14] };
}));

test('老街植栽（櫻花、老松、矮灌木）每個變化都長得出來，中畫質比高畫質簡單，樹皮和葉子同一個網格', () => {
  for (const [kind, n] of Object.entries(plant.STREET_PLANTS)) {
    for (let v = 0; v < n; v++) {
      const high = plant.streetPlant(THREE, kind, v, 2);
      const mid = plant.streetPlant(THREE, kind, v, 1);
      assert.ok(tri(high) > 0 && tri(high) < 3000, `${kind}${v} ${tri(high)}`);
      assert.ok(tri(mid) < tri(high), `${kind}${v} 中畫質沒有比較簡單`);
      for (const x of high.attributes.position.array) assert.ok(Number.isFinite(x));
      for (const u of high.attributes.uv.array) assert.ok(u >= 0 && u <= 1, `${kind}${v} 的 uv 超出圖集`);
    }
  }
  const t = tex.streetFlora(THREE, 256);
  assert.equal(t.image.width, 256);
  assert.equal(t.image.height, 192);
});

test('老街：櫻花、老松、矮灌木只在高、中畫質的天燈山城出現，手機和其他地圖不變', () => {
  for (const name of ['sakura', 'old-pines', 'street-shrubs']) assert.ok(lanternHigh.has(name), `少了 ${name}`);
  const low = ctxOf(lanternTrack, 'low');
  buildFoliage(low);
  for (const name of ['sakura', 'old-pines', 'street-shrubs']) assert.ok(!named(low.group).has(name), `手機不應該有 ${name}`);
  for (const track of TRACKS.filter((t) => t !== lanternTrack && t.theme.deco !== 'neon')) {
    const ctx = ctxOf(track, 'high');
    buildFoliage(ctx);
    assert.ok(!named(ctx.group).has('sakura'), track.id);
  }
});

test('老街的櫻花樹冠不伸到路面上，欄杆以內的部分離地 45 以上；灌木不碰到燈柱', () => {
  const { half } = trackInfo(lanternTrack);
  let n = 0;
  for (const mesh of lanternHigh.get('sakura')) {
    eachVertex(mesh, (v) => {
      const near = trackDistance(lanternTrack, v.x, v.z, v.y);
      assert.ok(near.d > half + 3, `櫻花伸進路面，離路緣 ${(near.d - half).toFixed(1)}`);
      if (near.d < half + SHOULDER) assert.ok(v.y - near.z > 45, `欄杆以內的櫻花只離地 ${(v.y - near.z).toFixed(1)}`);
      n++;
    });
  }
  assert.ok(n > 1000);
  for (const mesh of lanternHigh.get('street-shrubs')) {
    eachVertex(mesh, (v) => assert.ok(trackDistance(lanternTrack, v.x, v.z).d > half + 33, '灌木碰到燈柱'));
  }
});

test('老街的櫻花左右各一排、間距 70～130 不等，牌樓前後 60 以內不放樹', () => {
  const { half } = trackInfo(lanternTrack);
  const gate = lanternTrack.pts[lanternTrack.gates[0]];
  const trees = [...rootsOf(lanternHigh.get('sakura')), ...rootsOf(lanternHigh.get('old-pines'))];
  for (const t of trees) {
    const along = Math.abs((t.x - gate.x) * gate.ny - (t.y - gate.y) * gate.nx);
    assert.ok(along > 60, `牌樓前後 ${along.toFixed(0)} 有樹`);
  }
  const sakura = rootsOf(lanternHigh.get('sakura')).map((t) => {
    const near = trackDistance(lanternTrack, t.x, t.y);
    const p = lanternTrack.pts[near.index];
    return { ...t, near, side: Math.sign((t.x - p.x) * p.nx + (t.y - p.y) * p.ny) };
  });
  for (const t of sakura) assert.ok(t.near.d > half + 50 && t.near.d < half + 86, `櫻花離路緣 ${(t.near.d - half).toFixed(0)}`);
  for (const side of [-1, 1]) {
    const row = sakura.filter((t) => t.side === side).sort((a, b) => a.near.index - b.near.index);
    assert.ok(row.length >= 8, `這一側只有 ${row.length} 棵櫻花`);
    const gaps = row.slice(1).map((t, i) => Math.hypot(t.x - row[i].x, t.y - row[i].y)).filter((g) => g < 150);
    for (const g of gaps) assert.ok(g > 60 && g < 140, `櫻花間距 ${g.toFixed(0)}`);
    assert.ok(Math.max(...gaps) - Math.min(...gaps) > 20, '櫻花間距要有變化');
  }
});
