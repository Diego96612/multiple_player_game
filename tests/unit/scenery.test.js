// 每條賽道的場景：東西有沒有齊、會不會擋路、手機跑不跑得動
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { trackDistance, treePositions } from '../../public/games/kart/terrain.js';
import { createKartScene } from '../../public/games/kart/scene3d.js';

const P = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `P${i + 1}`, color: '#ff0000' }));

// 建一個場景要一秒多，同一條賽道、同一種畫質的測試共用同一份（測試只讀不改）
const cache = new Map();
const worldOf = (track, quality = 'high') => {
  const key = `${track.id}-${quality}`;
  if (!cache.has(key)) cache.set(key, createKartScene(THREE, { track, players: P(6), quality }));
  return cache.get(key);
};

const names = (world) => {
  const found = new Map();
  world.scene.traverse((o) => o.name && found.set(o.name, [...(found.get(o.name) ?? []), o]));
  return found;
};

test('五條賽道、三種畫質都能建出完整場景，每台車一個模型', () => {
  const special = {
    bay: ['water', 'lighthouse', 'monastery', 'festoons', 'festoon-lights', 'ad-frames', 'palm-crowns', 'houses', 'parasols', 'buoys', 'shops', 'pier', 'boat', 'liner', 'dolphin', 'gull', 'suspension', 'seawall', 'undersea', 'coral', 'fish', 'waterfall', 'balloon'],
    forest: ['water', 'pine-crowns', 'cabin', 'cabins', 'tent', 'lookout', 'festoons', 'festoon-lights', 'ad-frames', 'portal-trim', 'rocks', 'suspension', 'crystals', 'portal', 'tunnel-hill', 'flowers', 'watermill', 'waterwheel', 'boardwalk', 'fireflies', 'waterfall'],
    neon: ['city', 'concert-hall', 'festoon-lights', 'ad-frames', 'wheel', 'tower', 'lamps', 'rail', 'piers', 'metro', 'metro-trains', 'streets', 'sidewalks', 'traffic', 'pedestrians', 'signals', 'street-trunks', 'street-crowns', 'led-screens', 'shop-signs', 'pond', 'fireworks', 'tunnel-roof'],
    lantern: ['water', 'temple', 'temple-lanterns', 'pavilion', 'pagoda', 'ad-frames', 'portal-trim', 'teahouses', 'poles', 'lanterns', 'sky-lanterns', 'cherry-crowns', 'stone-lanterns', 'portal', 'tunnel-lanterns', 'waterfall'],
    valley: ['water', 'waterfall', 'trestle', 'rails', 'ore-carts', 'footbridge', 'rock-arch', 'camp', 'campfire', 'boulders', 'eagles', 'stalactites', 'ore', 'light-shafts', 'portal', 'tunnel-hill', 'portal-trim', 'ad-frames'],
  };
  for (const track of TRACKS) {
    for (const quality of ['high', 'mid', 'low']) {
      const world = worldOf(track, quality);
      const found = names(world);
      assert.equal(world.karts.size, 6);
      assert.ok(world.scene.fog);
      for (const name of ['sky', 'terrain', 'asphalt', 'gantry', 'grandstand', 'crowd', 'chevrons', 'tyres', 'barrier', 'barrier-posts', 'bridge', 'tunnel', 'pads', 'jump', 'gate', 'ad', ...(['neon', 'valley'].includes(track.id) ? [] : ['fence']), ...special[track.id]]) {
        assert.ok(found.has(name), `${track.id} ${quality} 少了 ${name}`);
      }
      // 所有座標都是正常數字
      world.scene.traverse((o) => {
        const p = o.geometry?.attributes.position;
        if (p) for (let i = 0; i < p.array.length; i++) if (!Number.isFinite(p.array[i])) assert.fail(`${track.id} ${o.name} 有壞掉的座標`);
      });
    }
  }
});

// 一圈拉長成兩倍後，路邊的東西（地面網格、路燈、輪胎牆、房子）本來就跟著變兩倍，
// 手機畫質的上限從 50 萬放寬到 80 萬（實測最多的是霓虹高架 73.1 萬）
test('畫質越低三角形越少，手機每條賽道都在 80 萬以內', () => {
  const count = (track, quality) => {
    let sum = 0;
    const world = worldOf(track, quality);
    world.scene.traverse((o) => {
      if (!o.geometry || o.isPoints || o.isLine) return;
      const g = o.geometry;
      sum += ((g.index ? g.index.count : g.attributes.position.count) / 3) * (o.isInstancedMesh ? o.count : 1);
    });
    return sum;
  };
  for (const track of TRACKS) {
    const low = count(track, 'low');
    assert.ok(low < 800_000, `${track.id} 手機 ${low}`);
  }
  const mid = count(TRACKS[0], 'mid');
  assert.ok(count(TRACKS[0], 'low') < mid && mid < count(TRACKS[0], 'high') * 0.8);
});

test('路面朝上，而且沒有東西蓋在路面上', () => {
  for (const track of TRACKS) {
    const found = names(worldOf(track));
    // 急彎內側不可以翻面（翻面的地方會變成破洞）
    const { attributes: { position: p }, index } = found.get('asphalt')[0].geometry;
    let up = 0;
    let down = 0;
    for (let i = 0; i < index.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => index.getX(i + k));
      const area = (p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) - (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a));
      if (area > 0) up += area;
      else down -= area;
    }
    assert.ok(down / up < 0.0002, `${track.id} 有 ${down} 面積翻面`);
    // 樹、岩石、輪胎牆、路燈的底部都在路面之外
    const m = new THREE.Matrix4();
    for (const name of ['pine-trunks', 'leaf-trunks', 'palm-trunks', 'rocks', 'bushes', 'tyres', 'lamps', 'chevrons', 'grass', 'parasols', 'fence', 'street-trunks', 'scooters', 'shops', 'houses', 'cabins', 'tent', 'teahouses', 'poles', 'stone-lanterns', 'cherry-trunks', 'ad-frames']) {
      for (const inst of found.get(name) ?? []) {
        for (let i = 0; i < inst.count; i++) {
          inst.getMatrixAt(i, m);
          const x = m.elements[12];
          const z = m.elements[14];
          const y = m.elements[13];
          // 橋墩下方和高架上層高度差很多，不算擋路
          const near = Math.min(...track.pts.filter((q) => Math.abs(q.z - y) < 60).map((q) => Math.hypot(q.x - x, q.y - z)));
          assert.ok(near > track.width / 2, `${track.id} 的 ${name} 擋在路上`);
        }
      }
    }
  }
});

test('路燈、燈籠柱、輪胎牆和房子都在護欄外面', () => {
  const m = new THREE.Matrix4();
  for (const track of TRACKS) {
    const found = names(worldOf(track));
    for (const name of ['pine-trunks', 'leaf-trunks', 'palm-trunks', 'tyres', 'lamps', 'shops', 'houses', 'cabins', 'tent', 'teahouses', 'poles', 'stone-lanterns', 'cherry-trunks', 'parasols', 'ad-frames']) {
      for (const inst of found.get(name) ?? []) {
        for (let i = 0; i < inst.count; i++) {
          inst.getMatrixAt(i, m);
          const [x, y, z] = [m.elements[12], m.elements[13], m.elements[14]];
          const near = trackDistance(track, x, z, y);
          if (track.pts[near.index].wall) continue;
          assert.ok(near.d > track.width / 2 + 26, `${track.id} 的 ${name} 卡在護欄裡 ${near.d}`);
        }
      }
    }
  }
});

test('場內的樹 2D 與 3D 位置一致', () => {
  for (const track of TRACKS.slice(0, 2)) {
    const trees = treePositions(track);
    assert.ok(trees.length > 30);
    const found = names(worldOf(track));
    const spots = new Set();
    const m = new THREE.Matrix4();
    // 離路 420 以外的樹用遠景的平面樹（沒有樹幹網格），位置一樣要對得上
    for (const name of ['pine-trunks', 'leaf-trunks', 'palm-trunks', 'pine-far', 'leaf-far', 'palm-far', 'cherry-far']) {
      for (const inst of found.get(name) ?? []) {
        for (let i = 0; i < inst.count; i++) {
          inst.getMatrixAt(i, m);
          spots.add(`${m.elements[12].toFixed(1)},${m.elements[14].toFixed(1)}`);
        }
      }
    }
    for (const t of trees) assert.ok(spots.has(`${Math.fround(t.x).toFixed(1)},${Math.fround(t.y).toFixed(1)}`));
  }
  assert.deepEqual(treePositions(TRACKS[2]), []);
});

test('場景可以整個釋放，釋放後還能再建新的', () => {
  worldOf(TRACKS[2], 'low').dispose();
  cache.delete('neon-low');
  assert.equal(worldOf(TRACKS[2], 'low').karts.size, 6);
});
