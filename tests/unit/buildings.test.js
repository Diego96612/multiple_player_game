// 程式化建築與賽道設施：座標正常、材質分類合理、手機版比較省、跨路的東西夠高又不擋路
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as B from '../../public/games/kart/buildings.js';
import * as S from '../../public/games/kart/structures.js';
import { slab } from '../../public/games/kart/kit.js';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { trackDistance, trackInfo } from '../../public/games/kart/terrain.js';
import { createKartScene } from '../../public/games/kart/scene3d.js';
import { useKitSource } from '../../public/games/kart/night-market.js';

// 這個檔案驗的是原本的霓虹城市（備用路徑）：讓夜市與整圈卡通風的模型載不到，沿用舊城市；新場景的測試在 neon-town.test.js
useKitSource(() => null);

const triangles = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;
const total = (kit) => Object.values(kit.geometries()).reduce((a, g) => a + triangles(g), 0);
const bounds = (kit) => {
  const box = new THREE.Box3();
  for (const g of Object.values(kit.geometries())) box.union(new THREE.Box3().setFromBufferAttribute(g.attributes.position));
  return box;
};

const kits = {
  'villa 0': () => B.villaKit(THREE, 0), 'villa 1': () => B.villaKit(THREE, 1), 'villa 2': () => B.villaKit(THREE, 2),
  shop: () => B.beachShopKit(THREE), parasol: () => B.parasolKit(THREE), pier: () => B.pierKit(THREE), lighthouse: () => B.lighthouseKit(THREE), monastery: () => B.monasteryKit(THREE),
  'cabin 0': () => B.cabinKit(THREE, 0), 'cabin 1': () => B.cabinKit(THREE, 1), 'cabin 2': () => B.cabinKit(THREE, 2), lookout: () => B.lookoutKit(THREE), mill: () => B.millKit(THREE), wheel: () => B.waterWheelKit(THREE), tent: () => B.tentKit(THREE),
  'old 0': () => B.oldHouseKit(THREE, 0), 'old 1': () => B.oldHouseKit(THREE, 1), 'old 2': () => B.oldHouseKit(THREE, 2), temple: () => B.templeKit(THREE), pagoda: () => B.pagodaKit(THREE), pavilion: () => B.pavilionKit(THREE), stoneLantern: () => B.stoneLanternKit(THREE), pole: () => B.lanternPoleKit(THREE),
  tyre: () => S.tyreKit(THREE), grandstand: () => S.grandstandKit(THREE, 'water').kit, signFrame: () => S.signFrameKit(THREE, 74, 16, 26, 'water'),
};
for (const deco of ['water', 'trees', 'neon', 'lantern', 'valley']) {
  kits[`gate ${deco}`] = () => S.gateKit(THREE, deco, 130);
  kits[`gantry ${deco}`] = () => S.gantryKit(THREE, 260, deco);
  kits[`fence ${deco}`] = () => S.fenceKit(THREE, deco);
  kits[`festoon ${deco}`] = () => S.festoonKits(THREE, deco, 140).solid;
}

test('每種建築零件都有正常的座標、法線和顏色，大小合理', () => {
  for (const [name, make] of Object.entries(kits)) {
    const kit = make();
    for (const [key, g] of Object.entries(kit.geometries())) {
      for (const attr of ['position', 'normal', 'color']) {
        assert.ok(g.attributes[attr], `${name} ${key} 沒有 ${attr}`);
        assert.ok(g.attributes[attr].array.every(Number.isFinite), `${name} ${key} 的 ${attr} 壞掉`);
      }
    }
    assert.ok(total(kit) > 10 && total(kit) < 9000, `${name} ${total(kit)} 個三角形`);
    assert.ok(bounds(kit).getSize(new THREE.Vector3()).length() < 700, `${name} 太大`);
  }
});

test('牆有厚度、窗戶凹進去：有窗洞的牆片比同尺寸的實心牆多出內壁，玻璃在牆內', () => {
  const solid = slab(THREE, 40, 30, 3);
  const holed = slab(THREE, 40, 30, 3, { holes: [{ x: 0, y: 8, w: 9, h: 14, arch: true }] });
  assert.ok(triangles(holed) > triangles(solid));
  const box = new THREE.Box3().setFromBufferAttribute(holed.attributes.position);
  assert.ok(Math.abs(box.min.z + 3) < 1e-6 && Math.abs(box.max.z) < 1e-6, '牆厚 3');
  const kit = B.villaKit(THREE, 0);
  assert.ok(kit.geometries().glass, '窗戶要有玻璃材質');
});

test('每種房子至少三種變化，用的材質分類合理，主色可以隨實例變化', () => {
  const sizes = new Set([0, 1, 2].map((s) => total(B.villaKit(THREE, s))));
  assert.equal(sizes.size, 3);
  for (const s of [0, 1, 2]) {
    const keys = Object.keys(B.villaKit(THREE, s).geometries());
    assert.ok(keys.includes('plaster*') && keys.includes('glass'), `villa ${s} ${keys}`);
  }
  assert.ok(Object.keys(B.oldHouseKit(THREE, 0).geometries()).includes('brick*'), '老街磚房用磚');
  assert.ok(Object.keys(B.oldHouseKit(THREE, 0).geometries()).includes('glow'), '夜裡的窗要透光');
});

test('手機版（fine = false）比較省', () => {
  assert.ok(total(B.villaKit(THREE, 0, { fine: false })) < total(B.villaKit(THREE, 0, { fine: true })) * 0.8);
  assert.ok(total(S.tyreKit(THREE, false)) < total(S.tyreKit(THREE, true)) * 0.7);
  assert.ok(total(S.gateKit(THREE, 'neon', 130, false)) < total(S.gateKit(THREE, 'neon', 130, true)));
});

test('跨在路上的龍門梁底離路面至少 96，掛旗的最低處也是', () => {
  for (const deco of ['water', 'trees', 'neon', 'lantern', 'valley']) {
    for (const [name, kit] of [['gate', S.gateKit(THREE, deco, 130)], ['gantry', S.gantryKit(THREE, 260, deco)]]) {
      // 路寬以內（|z| < 100）的零件，最低點都要在 96 以上
      let low = Infinity;
      for (const g of Object.values(kit.geometries())) {
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) if (Math.abs(p.getZ(i)) < 95) low = Math.min(low, p.getY(i));
      }
      assert.ok(low >= 96, `${deco} ${name} 路上最低 ${low}`);
    }
    const { solid, light } = S.festoonKits(THREE, deco, 140);
    for (const kit of [solid, light]) {
      let low = Infinity;
      for (const g of Object.values(kit.geometries())) {
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) if (Math.abs(p.getZ(i)) < 95) low = Math.min(low, p.getY(i));
      }
      assert.ok(low >= 96, `${deco} 掛旗路上最低 ${low}`);
    }
  }
});

test('彩旗的柱子在路外，山城與峽谷沒有彩旗也沒有巨龍', () => {
  const m = new THREE.Matrix4();
  for (const track of TRACKS) {
    const { half } = trackInfo(track);
    const world = createKartScene(THREE, { track, players: [], quality: 'low' });
    const found = new Map();
    world.scene.traverse((o) => o.name && found.set(o.name, [...(found.get(o.name) ?? []), o]));
    assert.ok(!found.has('dragon') && !found.has('dragon-head'));
    const lights = found.get('festoon-lights');
    if (['lantern', 'valley'].includes(track.theme.deco)) {
      assert.equal(lights, undefined);
      continue;
    }
    const first = lights[0];
    assert.ok(first.count >= 4, `${track.id} 只有 ${first.count} 道彩旗`);
    for (let i = 0; i < first.count; i++) {
      first.getMatrixAt(i, m);
      for (const side of [-1, 1]) {
        const at = new THREE.Vector3(0, 0, side * (half + 50)).applyMatrix4(m);
        assert.ok(trackDistance(track, at.x, at.z).d > half + 26, `${track.id} 第 ${i} 道彩旗的柱子在路上`);
      }
    }
  }
});
