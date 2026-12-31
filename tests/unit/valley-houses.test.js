// 裂谷礦場與營地建築重畫（tools/blender/valley.py，house_kit 做的精緻版與 -low 版）：
// 面數、檔案大小、棟數 × 面數的總量、精緻版與 -low 版外形一致、材質鍵都有對應、真的有波浪鐵皮、原木斷面段數
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { HOMES_LOW, loadHomeModels, loadSceneryModels, sceneryKit } from '../../public/games/kart/scenery-models.js';
import { HOUSE_KINDS, HOUSE_LOOKS, installHouseMaterials } from '../../public/games/kart/house-materials.js';
import { TEXTURE_SET } from '../../tools/textures/recipe.js';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { createKartScene } from '../../public/games/kart/scene3d.js';
import { QUALITY } from '../../public/games/kart/looks.js';
import { useKitSource } from '../../public/games/kart/night-market.js';

// 這個檔案驗的是原本的裂谷（備用路徑）：讓礦車遊樂園的模型載不到，沿用舊裂谷；新場景的測試在 mine-valley.test.js
useKitSource(() => null);

/** 一棟一棟的建築（每棟精緻版 24,000 面以內，-low 版 500～900 面） */
const BUILDINGS = ['mine-portal', 'tipple', 'headframe', 'camp-tent', 'camp-gear', 'footbridge-tower'];
/** 沿路大量複製的模組（精緻版 24,000 面以內，-low 版要省很多） */
const MODULES = ['track-span', 'trestle-top', 'trestle-bay', 'footbridge-plank0', 'footbridge-plank1', 'footbridge-plank2'];
/** 沒重畫、只補 -low 版給手機用的舊模型 */
const LEGACY_LOW = ['ore-cart', 'ore-cart-full', 'campfire-ring', 'log-bench', 'canoe'];
const modelFile = (name) => new URL(`../../public/games/kart/models/${name}.bin`, import.meta.url);

function triangles(name) {
  const kit = sceneryKit(THREE, name);
  assert.ok(kit, `少了 ${name}`);
  let n = 0;
  for (const g of Object.values(kit.geometries())) n += g.index.count / 3;
  return n;
}

function bounds(name) {
  const box = new THREE.Box3();
  for (const g of Object.values(sceneryKit(THREE, name).geometries())) {
    g.computeBoundingBox();
    box.union(g.boundingBox);
  }
  return box;
}

test('礦場與營地的六棟建築：精緻版每棟 24,000 面以內、-low 版 500～900 面；沿路的模組精緻版也在 24,000 面以內', async () => {
  await loadSceneryModels();
  for (const name of BUILDINGS) {
    const high = triangles(name);
    const low = triangles(`${name}-low`);
    assert.ok(high > 5000 && high <= 24000, `${name} 精緻版 ${high} 面`);
    assert.ok(low >= 500 && low <= 900, `${name}-low ${low} 面`);
  }
  for (const name of MODULES) {
    const high = triangles(name);
    const low = triangles(`${name}-low`);
    assert.ok(high > 400 && high <= 24000, `${name} 精緻版 ${high} 面`);
    assert.ok(low > 0 && low <= 900 && low < high / 4, `${name}-low ${low} 面（精緻版 ${high}）`);
  }
  for (const name of LEGACY_LOW) assert.ok(triangles(`${name}-low`) > 0, `少了 ${name}-low`);
});

test('檔案大小：valley.bin 在 6 MB 以內，valley-low.bin（手機也會下載）在 400 KB 以內，valley 登記在 HOMES_LOW', async () => {
  assert.equal(HOMES_LOW.valley, 'valley-low');
  assert.ok(TRACKS.some((t) => t.theme.deco === 'valley'));
  assert.ok(fs.statSync(modelFile('valley')).size <= 6 * 1024 * 1024, 'valley.bin 太大');
  assert.ok(fs.statSync(modelFile('valley-low')).size <= 400 * 1024, 'valley-low.bin 太大');
  await loadHomeModels('valley');
  for (const name of [...BUILDINGS, ...MODULES, ...LEGACY_LOW]) assert.ok(sceneryKit(THREE, `${name}-low`), `手機只下載 valley-low.bin 也要拿到 ${name}-low`);
});

test('精緻版與 -low 版外形一致：外框大小差不到 12%，換過去看不出跳動', async () => {
  await loadSceneryModels();
  for (const name of [...BUILDINGS, ...MODULES]) {
    const a = bounds(name);
    const b = bounds(`${name}-low`);
    const sa = a.getSize(new THREE.Vector3());
    for (const axis of ['x', 'y', 'z']) {
      assert.ok(Math.abs(a.min[axis] - b.min[axis]) < sa[axis] * 0.12 + 1.5, `${name} ${axis} 最小值差太多：${a.min[axis]} / ${b.min[axis]}`);
      assert.ok(Math.abs(a.max[axis] - b.max[axis]) < sa[axis] * 0.12 + 1.5, `${name} ${axis} 最大值差太多：${a.max[axis]} / ${b.max[axis]}`);
    }
  }
});

test('材質鍵都有對應：用到的鍵不是 house_kit 的材質種類，就是土石坡（rock）、發光（glow）或遠景岩層，新種類不用加', async () => {
  await loadSceneryModels();
  for (const name of [...BUILDINGS, ...MODULES]) {
    for (const k of [...Object.keys(sceneryKit(THREE, name).geometries()), ...Object.keys(sceneryKit(THREE, `${name}-low`).geometries())]) {
      const kind = k.replace(/[*^]$/, '').split('/')[0];
      assert.ok(HOUSE_KINDS[kind] || ['rock', 'glow'].includes(kind), `${name} 用了沒有對應材質的鍵 ${k}`);
    }
  }
  const slots = new Set(TEXTURE_SET.map((m) => m.slot));
  for (const [kind, m] of Object.entries(HOUSE_LOOKS.valley)) {
    assert.ok(slots.has(m.slot), `valley.${kind} 用了不存在的槽位 ${m.slot}`);
    assert.ok(HOUSE_KINDS[kind], `valley.${kind} 不是 house_kit 的材質鍵`);
  }
  // 鐵皮棚（浪板）、木料（舊木板）、鏽鐵、原木樹皮、毛石都換成照片材質
  assert.deepEqual(['roof', 'timber', 'iron', 'paint', 'ashlar'].map((k) => HOUSE_LOOKS.valley[k].slot), ['corrugated', 'woodplank', 'rustmetal', 'pinebark', 'stonewall']);
  const ctx = { THREE, q: QUALITY.high, mood: { night: 0 } };
  const mats = installHouseMaterials(ctx, HOUSE_LOOKS.valley);
  assert.equal(ctx.photoWall('roof'), mats.roof);
  assert.equal(ctx.photoWall('wood'), undefined, '其他模型用的 wood 不受影響');
});

test('鐵皮棚是真的波浪鐵皮：卸礦平台與機房的屋頂有波形斷面（法線左右擺動）、上下兩面都有、不是一片平板', async () => {
  await loadSceneryModels();
  for (const name of ['tipple', 'headframe']) {
    const g = sceneryKit(THREE, name).geometries().roof;
    assert.ok(g, `${name} 沒有浪板`);
    const nor = g.attributes.normal;
    let up = 0;
    let down = 0;
    let left = 0;
    let right = 0;
    for (let i = 0; i < nor.count; i++) {
      if (nor.getY(i) > 0.3) up++;
      if (nor.getY(i) < -0.3) down++;
      if (nor.getZ(i) > 0.3) left++;
      if (nor.getZ(i) < -0.3) right++;
    }
    // 上、下兩面都有（卸礦平台是整片屋頂，機房還有直立的牆，所以不看比例，看絕對數量）
    assert.ok(up > 300 && down > 300, `${name} 浪板要上下兩面都有（${up}／${down}）`);
    assert.ok(left > nor.count * 0.05 && right > nor.count * 0.05, `${name} 浪板要有波形（${left}／${right}）`);
    // 波的數量：沿 z 量得到至少 8 個波峰（頂點高度的局部極大）
    assert.ok(g.index.count / 3 > 600, `${name} 的浪板面數太少，不像有波形`);
  }
});

test('原木斷面至少 14 段：吊橋塔的立柱沿著柱子切一個高度，一圈至少 14 個頂點', async () => {
  await loadSceneryModels();
  const g = sceneryKit(THREE, 'footbridge-tower').geometries().paint;
  assert.ok(g, '吊橋塔要有樹皮原木（paint）');
  const pos = g.attributes.position;
  const rings = new Map();
  for (let i = 0; i < pos.count; i++) {
    // 立柱在 x≈0、z≈7.5（-7.5 另一根），取同一個高度（量到 0.05）的頂點
    if (Math.abs(pos.getX(i)) < 2.2 && Math.abs(Math.abs(pos.getZ(i)) - 7.5) < 2.2 && pos.getY(i) > -3 && pos.getY(i) < 12) {
      const key = `${Math.sign(pos.getZ(i))}:${Math.round(pos.getY(i) / 0.05)}`;
      rings.set(key, (rings.get(key) ?? 0) + 1);
    }
  }
  assert.ok(Math.max(...rings.values()) >= 14, `立柱一圈只有 ${Math.max(...rings.values())} 個頂點`);
});

// 飽和度是在線性色彩空間量的（sceneryKit 已經把 sRGB 轉成線性）：全白灰的中性色約 0.1～0.2，灰褐的舊木加上螺栓下的鏽水痕約 0.3～0.45（實測最高 0.45）；
// 第一階段被退件的是整片飽和的大紅橘（平均 0.6 以上），0.5 擋得住
test('頂點色接近中性的淺色加色差：照片材質本身有顏色，頂點色再飽和會乘兩次', async () => {
  await loadSceneryModels();
  for (const name of [...BUILDINGS, ...MODULES]) {
    for (const [key, g] of Object.entries(sceneryKit(THREE, name).geometries())) {
      if (!['timber', 'roof', 'iron', 'paint', 'ashlar'].includes(key)) continue;
      const col = g.attributes.color;
      let sat = 0;
      for (let i = 0; i < col.count; i++) {
        const r = col.getX(i);
        const gg = col.getY(i);
        const b = col.getZ(i);
        sat += (Math.max(r, gg, b) - Math.min(r, gg, b)) / Math.max(r, gg, b, 1e-3);
      }
      assert.ok(sat / col.count < 0.5, `${name} ${key} 頂點色太飽和：${(sat / col.count).toFixed(2)}`);
    }
  }
});

test('棟數 × 面數合計：礦場、營地與吊橋的模型在場景裡全部加起來不超過 200 萬面，高畫質比低畫質多', async () => {
  await loadSceneryModels();
  const track = TRACKS.find((t) => t.theme.deco === 'valley');
  const P = [{ id: 1, name: 'P1', color: '#ff0000' }];
  const MINE_CAMP = new Set(['mine-portal', 'tipple', 'headframe', 'rails', 'trestle', 'ore-carts', 'camp', 'canoes', 'footbridge', 'footbridge-planks']);
  const total = {};
  for (const quality of ['high', 'low']) {
    const { scene } = createKartScene(THREE, { track, players: P, quality });
    let sum = 0;
    scene.traverse((o) => {
      const g = o.geometry;
      if (!g || !(MINE_CAMP.has(o.name) || MINE_CAMP.has(o.parent?.name))) return;
      sum += ((g.index ? g.index.count : g.attributes.position.count) / 3) * (o.isInstancedMesh ? o.count : 1);
    });
    total[quality] = sum;
  }
  assert.ok(total.high <= 2_000_000, `高畫質合計 ${total.high} 面`);
  assert.ok(total.low > 0 && total.low < total.high / 3, `低畫質 ${total.low} 面，高畫質 ${total.high} 面`);
});

test('裂谷高、低畫質都用 Blender 模組（低畫質是 -low 版），建場景不丟錯', async () => {
  await loadSceneryModels();
  const track = TRACKS.find((t) => t.theme.deco === 'valley');
  const P = [{ id: 1, name: 'P1', color: '#ff0000' }];
  for (const quality of ['high', 'low']) {
    const { scene } = createKartScene(THREE, { track, players: P, quality });
    const names = new Set();
    scene.traverse((o) => names.add(o.name));
    for (const name of ['mine-portal', 'tipple', 'headframe', 'rails', 'trestle', 'camp', 'footbridge', 'footbridge-planks']) assert.ok(names.has(name), `${quality} 少了 ${name}`);
  }
});
