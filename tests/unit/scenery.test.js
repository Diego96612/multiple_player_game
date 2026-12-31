// 每條賽道的場景：東西有沒有齊、會不會擋路、手機跑不跑得動
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { trackDistance, treePositions } from '../../public/games/kart/terrain.js';
import { createKartScene } from '../../public/games/kart/scene3d.js';
import { QUALITY } from '../../public/games/kart/looks.js';
import { FAR_SHADOW_TURN, patchFarShadow } from '../../public/games/kart/scenery.js';
import { useKitSource } from '../../public/games/kart/night-market.js';

// 這個檔案驗的是原本的霓虹城市（備用路徑）：讓夜市與整圈卡通風的模型載不到，沿用舊城市；新場景的測試在 neon-town.test.js
useKitSource(() => null);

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

// 路寬加倍之後再檢查一次：場景裡所有路旁的東西（只扣掉路面、護欄、橋、隧道、跨路大門這些本來就在路上的設施）
// 中心都不在路面上；和路面不同高度的（橋墩、高架上層、隧道頂上的山）不算
test('路旁的東西（房子、樹、看板、岩石、造景）中心都不在路面上', () => {
  const allow = /^(sky|terrain|water|asphalt|road|undersea|barrier|barrier-posts|bridge.*|suspension|seawall|tunnel.*|portal.*|gantry|gate.*|pads|jump|chevrons|piers|rail|rails|trestle|fx-.*|magnet-pull|gull|balloon|liner|dolphin|fish|coral|eagles|sky-lanterns|lanterns|temple-lanterns|festoons|festoon-lights|street-lanterns|pools|fallen-petals|grass|wildflowers|ferns|stalactites|ore-glow|light-shafts|roof-cracks|light-pools|streets|sidewalks|lawn|medians|hedges|metro.*|traffic|signals|pedestrians|nm-.*|\?)$/;
  const m = new THREE.Matrix4();
  for (const track of TRACKS) {
    const world = worldOf(track);
    world.scene.updateMatrixWorld(true);
    const half = track.width / 2;
    const bad = new Map();
    world.scene.traverse((o) => {
      if (!(o.isMesh || o.isInstancedMesh) || !o.geometry) return;
      const name = o.name || o.parent?.name || '?';
      if (allow.test(name) || allow.test(o.parent?.name ?? '')) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const gb = o.geometry.boundingBox;
      if (!Number.isFinite(gb.min.x)) return;
      const box = new THREE.Box3();
      for (let i = 0; i < (o.isInstancedMesh ? o.count : 1); i++) {
        if (o.isInstancedMesh) {
          o.getMatrixAt(i, m);
          m.premultiply(o.matrixWorld);
        } else m.copy(o.matrixWorld);
        box.copy(gb).applyMatrix4(m);
        if (box.max.x - box.min.x > 700 || box.max.z - box.min.z > 700) continue; // 整片的網格不算
        // 用物件自己的原點（立在地上的位置），不用外框中心：路燈的橫臂會伸過護欄
        const [cx, cz] = o.isInstancedMesh ? [m.elements[12], m.elements[14]] : [(box.min.x + box.max.x) / 2, (box.min.z + box.max.z) / 2];
        const onRoad = track.pts.some((p, k) => k % 2 === 0 && box.min.y <= p.z + 140 && box.max.y >= p.z - 2 && Math.hypot(cx - p.x, cz - p.y) < half - 2);
        if (onRoad) bad.set(name, (bad.get(name) ?? 0) + 1);
      }
    });
    assert.deepEqual([...bad], [], `${track.id} 有東西的中心在路面上`);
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

// 車身含跳起來的高度約 25：大門、龍門架、隧道與洞口、橋的護欄與橋塔在這個高度以內都要在路面外面，
// 開口才包得住整個路面（路加寬時這些都要跟著路寬走，不可以留在舊的寬度）
const SPANS = /^(gate|gantry|portal|tunnel|bridge|suspension|rail)/;
const CAR_CLEAR = 25;

test('大門、龍門架、隧道、橋的開口都比路面寬：車身高度以內沒有東西伸進路面', () => {
  const m = new THREE.Matrix4();
  const v = new THREE.Vector3();
  for (const track of TRACKS) {
    const world = worldOf(track);
    world.scene.updateMatrixWorld(true);
    const half = track.width / 2;
    const seen = new Set();
    world.scene.traverse((o) => {
      if (!o.isMesh || !o.geometry?.attributes.position) return;
      let owner = o;
      while (owner && !SPANS.test(owner.name ?? '')) owner = owner.parent;
      if (!owner) return;
      seen.add(owner.name.split('-')[0]);
      const p = o.geometry.attributes.position;
      for (let k = 0; k < (o.isInstancedMesh ? o.count : 1); k++) {
        if (o.isInstancedMesh) {
          o.getMatrixAt(k, m);
          m.premultiply(o.matrixWorld);
        } else m.copy(o.matrixWorld);
        for (let i = 0; i < p.count; i++) {
          v.fromBufferAttribute(p, i).applyMatrix4(m);
          const near = trackDistance(track, v.x, v.z, v.y);
          const up = v.y - near.z;
          if (up > 1.5 && up < CAR_CLEAR) assert.ok(near.d > half, `${track.id} 的 ${owner.name} 伸進路面 ${(half - near.d).toFixed(1)}（離路面高 ${up.toFixed(1)}）`);
        }
      }
    });
    // 每張地圖都有大門、龍門架、隧道和橋，確定真的有檢查到
    for (const kinds of [['gate'], ['gantry'], ['tunnel', 'portal'], ['bridge', 'rail', 'suspension']]) assert.ok(kinds.some((k) => seen.has(k)), `${track.id} 沒找到 ${kinds[0]}`);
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

// 分段陰影：一張 4096 的影子圖攤在 7360 單位寬的全圖上，一個 texel 要管 1.8 個單位，
// 近處的影子邊緣因此很粗。取景縮到玩家附近之後 texel 密度會差好幾倍。
test('影子取景會縮到玩家附近，玩家散開時自己長回全圖', () => {
  const world = createKartScene(THREE, { track: TRACKS[0], players: P(1), quality: 'high' });
  let light = null;
  world.scene.traverse((o) => { if (o.isDirectionalLight && o.castShadow && o.name !== 'farShadow') light = o; });
  assert.ok(light, '找不到會投影的太陽光源');
  const cam = light.shadow.camera;
  const full = cam.right;
  assert.ok(full > 3000, `一開始應該照全圖，現在是 ${full}`);
  const fullBias = light.shadow.normalBias;
  const dirBefore = light.position.clone().sub(light.target.position).normalize();

  // 一台車：縮到這台車周圍
  world.fitShadow([{ x: 1000, z: 900 }]);
  assert.ok(cam.right < full / 1.5, `一台車時取景應該明顯縮小，現在是 ${cam.right}`);
  assert.equal(cam.right, -cam.left, '取景要是正方形，太陽轉向才不會缺角');
  assert.equal(cam.top, cam.right);
  assert.equal(light.target.position.x, 1000);
  assert.equal(light.target.position.z, 900);
  // bias 要跟著縮，否則影子會離開投影的物體
  assert.ok(light.shadow.normalBias < fullBias, 'normalBias 沒跟著取景縮');
  // 光源位置要跟著 target 重算，不然光的方向會跑掉、影子會打到別的地方
  const dirAfter = light.position.clone().sub(light.target.position).normalize();
  assert.ok(dirAfter.angleTo(dirBefore) < 1e-6, '取景移動後光的方向變了，影子會打錯位置');

  // 玩家散到地圖兩端：取景長回全圖，不會比以前差
  world.fitShadow([{ x: 0, z: 0 }, { x: 6400, z: 3600 }]);
  assert.equal(cam.right, full, '玩家散開時應該回到全圖大小');
  assert.equal(light.shadow.normalBias, fullBias, 'bias 也要回到全圖的值');
});

test('低畫質（手機）不縮影子取景，因為影子十秒才重算一次，車會跑出範圍', () => {
  const world = createKartScene(THREE, { track: TRACKS[0], players: P(1), quality: 'low' });
  let light = null;
  world.scene.traverse((o) => { if (o.isDirectionalLight && o.castShadow && o.name !== 'farShadow') light = o; });
  assert.ok(light);
  const before = light.shadow.camera.right;
  world.daylight.seek(30); // 跑過好幾次影子更新的時機
  assert.equal(light.shadow.camera.right, before, '低畫質的取景不該被縮');
});

// 遠處粗影子：另一張照全圖的粗影子圖，只在太陽明顯轉動時重畫，近處影子範圍外改讀它
test('高、中畫質有遠處粗影子，而且不發光、排在太陽後面；低畫質沒有', () => {
  for (const quality of ['high', 'mid']) {
    const world = createKartScene(THREE, { track: TRACKS[0], players: P(1), quality });
    const lights = [];
    world.scene.traverse((o) => o.isDirectionalLight && o.castShadow && lights.push(o));
    assert.equal(lights.length, 2, `${quality} 應該有太陽和粗影子兩盞`);
    const [sunLight, far] = lights;
    assert.equal(far.name, 'farShadow', '粗影子要排在太陽後面，著色器才會把它當第 1 盞');
    assert.equal(far.intensity, 0, '粗影子的光不可以讓場景變亮');
    assert.equal(far.color.getHex(), 0);
    assert.equal(far.shadow.mapSize.x, QUALITY[quality].farShadow);
    assert.ok(far.shadow.camera.right > 3000, '粗影子要照全圖');
    assert.equal(far.shadow.autoUpdate, false, '粗影子不可以跟著每次影子重畫');
    assert.ok(far.shadow.normalBias >= sunLight.shadow.normalBias, '粗影子的 texel 比較大，偏移不可以比較小');
    world.dispose();
  }
  const low = createKartScene(THREE, { track: TRACKS[0], players: P(1), quality: 'low' });
  let n = 0;
  low.scene.traverse((o) => o.isDirectionalLight && o.castShadow && n++);
  assert.equal(n, 1, '低畫質（手機）維持一盞');
  low.dispose();
});

test('粗影子只在太陽明顯轉動時重畫，光的方向跟著太陽', () => {
  const world = createKartScene(THREE, { track: TRACKS[0], players: P(1), quality: 'high' });
  let far = null;
  world.scene.traverse((o) => { if (o.name === 'farShadow') far = o; });
  const dir = () => far.position.clone().sub(far.target.position).normalize();
  // 開賽時先畫一次
  assert.equal(far.shadow.needsUpdate, true);
  far.shadow.needsUpdate = false;
  const d0 = dir();
  // 跳到很久以後，太陽轉了，粗影子的光也要跟著轉（seek 會重設，所以一定重畫）
  world.daylight.seek(200);
  assert.equal(far.shadow.needsUpdate, true);
  // 用 update 照正常比賽的節奏跑，量兩種影子各重畫幾次
  world.dispose();
  const w2 = createKartScene(THREE, { track: TRACKS[0], players: P(1), quality: 'high' });
  let f2 = null;
  w2.scene.traverse((o) => { if (o.name === 'farShadow') f2 = o; });
  let sunRedraws = 0;
  let farRedraws = 0;
  const renderer = { shadowMap: { needsUpdate: false }, toneMappingExposure: 1 };
  for (let s = 0; s <= 200; s += 0.25) {
    w2.update({ karts: [], boxes: [], traps: [], orbs: [] }, 50 + s);
    if (f2.shadow.needsUpdate) farRedraws++;
    f2.shadow.needsUpdate = false;
    w2.sky.onBeforeRender(renderer);
    if (renderer.shadowMap.needsUpdate) sunRedraws++;
    renderer.shadowMap.needsUpdate = false;
  }
  assert.ok(farRedraws >= 1, '至少要畫一次');
  assert.ok(farRedraws < sunRedraws / 3, `粗影子重畫 ${farRedraws} 次，應該遠少於近處影子的 ${sunRedraws} 次`);
  w2.dispose();
});

test('著色器補丁：兩盞投影平行光時第 0 盞混合粗影子，第 1 盞跳過，一盞時和原本一樣', () => {
  assert.equal(patchFarShadow(THREE), true, '找不到 three 的平行光影子那一行，three 升級後要重新對');
  assert.equal(patchFarShadow(THREE), true, '重複呼叫不可以出錯');
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  assert.equal(chunk.split('KART_FAR_SHADOW').length, 2, '只能補一次');
  assert.ok(chunk.includes('NUM_DIR_LIGHT_SHADOWS > 1 && UNROLLED_LOOP_INDEX == 0'));
  assert.ok(chunk.includes('directionalShadowMap[ 1 ]'));
  assert.ok(chunk.includes('#else'), '一盞的時候要保留原本那一行');
});

// 真凹凸（視差）只開在高畫質：中、低畫質和手機每個像素要多跑六次取樣，划不來
test('只有高畫質會開真凹凸，中低畫質不開', () => {
  assert.equal(QUALITY.high.relief, true);
  assert.equal(QUALITY.mid.relief, false);
  assert.equal(QUALITY.low.relief, false);
});
