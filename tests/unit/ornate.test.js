// 華麗版建築與裝飾：座標正常、面朝外、大小合理，手機版比較省
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as ornate from '../../public/games/kart/ornate.js';
import { mergeParts } from '../../public/games/kart/models.js';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { trackDistance, trackInfo } from '../../public/games/kart/terrain.js';
import { createKartScene } from '../../public/games/kart/scene3d.js';

const triangles = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;
const box = (g) => new THREE.Box3().setFromBufferAttribute(g.attributes.position);

const single = {
  'villa 0': () => ornate.villa(THREE, 0), 'villa 1': () => ornate.villa(THREE, 1), 'villa 2': () => ornate.villa(THREE, 2),
  shellShop: () => ornate.shellShop(THREE), frillParasol: () => ornate.frillParasol(THREE, 0xff0000, 0xffffff),
  spiralLighthouse: () => ornate.spiralLighthouse(THREE), palace: () => ornate.palace(THREE), storyCabin: () => ornate.storyCabin(THREE),
  festivalTent: () => ornate.festivalTent(THREE, 0xff8800), bellMushroom: () => ornate.bellMushroom(THREE), greatTree: () => ornate.greatTree(THREE),
  streamCar: () => ornate.streamCar(THREE), curvedTeahouse: () => ornate.curvedTeahouse(THREE, 3), pagoda: () => ornate.pagoda(THREE),
  lotusPavilion: () => ornate.lotusPavilion(THREE), templeWings: () => ornate.templeWings(THREE), signFrame: () => ornate.signFrame(THREE, 74, 16, 0x2f8f96),
  balustrade: () => ornate.balustrade(THREE, 0xffffff), scrollLamp: () => ornate.scrollLamp(THREE),
  standCanopy: () => mergeParts(THREE, ornate.standCanopy(THREE, 60, true)), gantryCrown: () => mergeParts(THREE, ornate.gantryCrown(THREE, 200, false)),
  bridgeTower: () => mergeParts(THREE, ornate.bridgeTower(THREE, 90, 100, 60, 0xc8372a)),
};

test('每個模型都有正常的座標、法線和顏色，三角形數不誇張', () => {
  for (const [name, make] of Object.entries(single)) {
    const g = make();
    for (const key of ['position', 'normal', 'color']) {
      assert.ok(g.attributes[key], `${name} 沒有 ${key}`);
      assert.ok(g.attributes[key].array.every(Number.isFinite), `${name} 的 ${key} 壞掉`);
    }
    assert.ok(triangles(g) > 20 && triangles(g) < 6000, `${name} ${triangles(g)}`);
    const size = box(g).getSize(new THREE.Vector3());
    assert.ok(size.length() > 10 && size.length() < 700, `${name} 大小 ${size.length()}`);
  }
});

test('旋轉體的面朝外，屋頂朝上', () => {
  const g = ornate.lathe(THREE, [[10, 0], [10, 20]], 12);
  const { position: p } = g.attributes;
  const at = (i) => new THREE.Vector3().fromBufferAttribute(p, g.index ? g.index.getX(i) : i);
  const count = g.index ? g.index.count : p.count;
  for (let i = 0; i < count; i += 3) {
    const [a, b, c] = [at(i), at(i + 1), at(i + 2)];
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    if (n.length() < 1e-6) continue;
    assert.ok(n.dot(a.add(b).add(c).setY(0)) > 0, '有一面朝內');
  }
  const roof = ornate.polyRoof(THREE, 6, 20, 14);
  const { normal } = roof.attributes;
  let up = 0;
  for (let i = 0; i < normal.count; i++) up += normal.getY(i);
  assert.ok(up / normal.count > 0.2, '屋頂的面要朝上');
});

test('燈塔的螺旋條紋用的是幾何自己的顏色', () => {
  const { color } = ornate.spiralLighthouse(THREE).attributes;
  let red = 0;
  let white = 0;
  for (let i = 0; i < color.count; i++) {
    if (color.getX(i) > 0.5 && color.getY(i) < 0.2) red++;
    if (Math.min(color.getX(i), color.getY(i), color.getZ(i)) > 0.6) white++;
  }
  assert.ok(red > 60 && white > 60, `紅 ${red} 白 ${white}`);
});

test('城市的塔樓：手機遠景版比較省，樓越高塔越高', () => {
  const list = [0, 1, 2, 3].map((id) => ({ id, x: id * 200, z: 0, w: 60, d: 60, h: 200, color: 0x334466 }));
  const colors = [0xff00ff, 0x00ffff];
  const full = ornate.towers(THREE, list, colors);
  const plain = ornate.towers(THREE, list.map((b) => ({ ...b, plain: true })), colors);
  assert.ok(triangles(plain.walls) < triangles(full.walls) * 0.6);
  assert.ok(box(full.walls).max.y >= 200);
});

test('手機版的千年樹、欄杆和彩飾比較省', () => {
  assert.ok(triangles(ornate.greatTree(THREE, false)) < triangles(ornate.greatTree(THREE, true)));
  assert.ok(triangles(ornate.balustrade(THREE, 0, false)) < triangles(ornate.balustrade(THREE, 0, true)));
  assert.ok(triangles(ornate.festoon(THREE, 'trees', 90, false).solid) < triangles(ornate.festoon(THREE, 'trees', 90, true).solid));
});

test('彩飾和龍燈不會擋到路：柱子在路外，龍飛在車子上方', () => {
  const m = new THREE.Matrix4();
  for (const track of TRACKS) {
    const { half } = trackInfo(track);
    const world = createKartScene(THREE, { track, players: [], quality: 'low' });
    const found = new Map();
    world.scene.traverse((o) => o.name && found.set(o.name, o));
    const lights = found.get('festoon-lights');
    if (track.theme.deco === 'lantern') {
      assert.equal(lights, undefined);
      const dragon = found.get('dragon');
      const seen = new Set();
      for (const t of [1, 12, 31, 55, 78]) {
        world.update({ boxes: [], traps: [], orbs: [], karts: [] }, t);
        const { x: hx, z: hz } = found.get('dragon-head').position;
        seen.add(`${Math.round(hx)},${Math.round(hz)}`);
        for (let i = 0; i < dragon.count; i++) {
          dragon.getMatrixAt(i, m);
          const [x, y, z] = [m.elements[12], m.elements[13], m.elements[14]];
          const road = track.pts.filter((p) => Math.hypot(p.x - x, p.y - z) < half).map((p) => p.z);
          if (road.length) assert.ok(y - Math.max(...road) > 60, `t=${t} 第 ${i} 節離路面只有 ${Math.round(y - Math.max(...road))}`);
        }
      }
      assert.equal(seen.size, 5, '龍要會飛');
      continue;
    }
    assert.ok(lights.count >= 4, `${track.id} 只有 ${lights.count} 道彩飾`);
    for (let i = 0; i < lights.count; i++) {
      lights.getMatrixAt(i, m);
      for (const side of [-1, 1]) {
        const at = new THREE.Vector3(0, 0, side * (half + 35)).applyMatrix4(m);
        assert.ok(trackDistance(track, at.x, at.z).d > half + 26, `${track.id} 第 ${i} 道彩飾的柱子在路上`);
      }
    }
  }
});
