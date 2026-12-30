// 手機版房子的底色、天空照片的淡入高度
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { photoTone } from '../../public/games/kart/photo-triplanar.js';
import { HDRI_SET } from '../../tools/textures/hdri-list.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../../public/games/kart/textures/${name}`, import.meta.url), 'utf8'));

test('手機不貼照片時，底色是照片平均色乘 tint，不會是白的', () => {
  const { materials } = read('textures.json');
  const kit = { info: (slot) => materials[slot] };
  const wood = photoTone(THREE, kit, 'woodplank');
  const [r, g, b] = materials.woodplank.avg.map((v) => new THREE.Color().setRGB(v / 255, 0, 0, THREE.SRGBColorSpace).r);
  assert.ok(Math.abs(wood.r - r) < 1e-6 && Math.abs(wood.g - g) < 1e-6 && Math.abs(wood.b - b) < 1e-6);
  assert.ok(Math.max(wood.r, wood.g, wood.b) < 0.5, '木板底色應該是深的');
  const tinted = photoTone(THREE, kit, 'woodplank', [2, 1, 100]);
  assert.ok(Math.abs(tinted.r - r * 2) < 1e-6);
  assert.equal(tinted.b, 1, '乘完不可以超過 1');
});

test('沒有照片清單就回傳 null，退回原本的材質', () => {
  assert.equal(photoTone(THREE, null, 'woodplank'), null);
  assert.equal(photoTone(THREE, { info: () => undefined }, 'woodplank'), null);
});

test('森林天空的淡入起點高過照片裡的大樹（高到 0.57）', () => {
  const list = HDRI_SET.find((h) => h.deco === 'trees');
  assert.deepEqual(list.fade, read('hdri.json').sets.trees.fade, '清單和輸出檔要一致');
  assert.ok(read('hdri.json').sets.trees.fade[0] >= 0.58);
});
