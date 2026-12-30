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
