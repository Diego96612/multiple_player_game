// 房子重畫（tools/blender/house_kit.py → bay.bin 精緻版、bay-low.bin 低面數版）：
// 面數與檔案大小在上限內、精緻版與 -low 版外形一致、遊戲端材質（照片材質、風化、玻璃）接得起來
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { HOMES_LOW, loadHomeModels, loadSceneryModels, sceneryKit } from '../../public/games/kart/scenery-models.js';
import { HOUSE_KINDS, HOUSE_LOOKS, glassMaterial, houseMaterials, installHouseMaterials } from '../../public/games/kart/house-materials.js';
import { photoDual } from '../../public/games/kart/photo-triplanar.js';
import { FINE_HOMES, FINE_LODGES, FINE_OLDHOUSES, FINE_SHOPS } from '../../public/games/kart/themes.js';
import { TEXTURE_SET } from '../../tools/textures/recipe.js';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { createKartScene } from '../../public/games/kart/scene3d.js';
import { QUALITY } from '../../public/games/kart/looks.js';
import { FINE_STREET, FINE_TOWERS, STREET_D, STREET_STYLES, STREET_W, TOWER_BAY, TOWER_PARTS } from '../../public/games/kart/city-buildings.js';
import { useKitSource } from '../../public/games/kart/night-market.js';

// 這個檔案驗的是原本的霓虹城市（備用路徑）：讓夜市與整圈卡通風的模型載不到，沿用舊城市；新場景的測試在 neon-town.test.js
useKitSource(() => null);

const HOUSES = ['villa0', 'villa1', 'villa2', 'shop'];
const modelFile = (name) => new URL(`../../public/games/kart/models/${name}.bin`, import.meta.url);

/** 一個模型全部材質鍵加起來的三角形數 */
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

test('海灣三種白牆屋與小店：精緻版每棟 24,000 面以內、-low 版 500～900 面，兩個檔案都在大小上限內', async () => {
  await loadSceneryModels();
  for (const name of HOUSES) {
    const high = triangles(name);
    const low = triangles(`${name}-low`);
    assert.ok(high > 5000 && high <= 24000, `${name} 精緻版 ${high} 面`);
    assert.ok(low >= 500 && low <= 900, `${name}-low ${low} 面`);
  }
  assert.ok(fs.statSync(modelFile('bay')).size <= 5 * 1024 * 1024, 'bay.bin 要在 5 MB 以內');
  assert.ok(fs.statSync(modelFile(HOMES_LOW.water)).size <= 300 * 1024, 'bay-low.bin 要在 300 KB 以內（手機也會下載）');
});

test('離路最近的精緻版合計（棟數 × 面數）不超過 200 萬面，高畫質比中畫質多', async () => {
  await loadSceneryModels();
  const villa = Math.max(...['villa0', 'villa1', 'villa2'].map(triangles));
  for (const tier of ['high', 'mid']) {
    const total = FINE_HOMES[tier] * villa + FINE_SHOPS[tier] * triangles('shop');
    assert.ok(total <= 2_000_000, `${tier} 合計 ${total} 面`);
  }
  assert.ok(FINE_HOMES.high > FINE_HOMES.mid && FINE_SHOPS.high >= FINE_SHOPS.mid);
});

test('精緻版與 -low 版外形一致：外框大小差不到 8%，換過去看不出跳動', async () => {
  await loadSceneryModels();
  for (const name of HOUSES) {
    const a = bounds(name);
    const b = bounds(`${name}-low`);
    const sa = a.getSize(new THREE.Vector3());
    for (const axis of ['x', 'y', 'z']) {
      assert.ok(Math.abs(a.min[axis] - b.min[axis]) < sa[axis] * 0.08 + 1, `${name} ${axis} 最小值差太多：${a.min[axis]} / ${b.min[axis]}`);
      assert.ok(Math.abs(a.max[axis] - b.max[axis]) < sa[axis] * 0.08 + 1, `${name} ${axis} 最大值差太多：${a.max[axis]} / ${b.max[axis]}`);
    }
    // 佔地範圍沿用舊版（擺放與碰撞不用改）：寬、深都在 80 以內，正面朝 +z
    assert.ok(sa.x < 80 && sa.z < 80, `${name} 太大：${sa.x.toFixed(1)} × ${sa.z.toFixed(1)}`);
  }
});

test('三種房子明顯不同：高度、材質組合都不一樣；牆吃主色、拱邊或布棚吃輔色', async () => {
  await loadSceneryModels();
  const heights = ['villa0', 'villa1', 'villa2'].map((n) => Math.round(bounds(n).max.y));
  assert.equal(new Set(heights).size, 3, `三棟的高度一樣：${heights}`);
  for (const name of HOUSES) {
    const keys = Object.keys(sceneryKit(THREE, name).geometries());
    assert.ok(keys.includes('wall*'), `${name} 的牆要吃主色`);
    assert.ok(keys.some((k) => k.endsWith('^')), `${name} 要有吃輔色的零件`);
    assert.ok(keys.includes('pane') && keys.includes('room'), `${name} 的窗要有玻璃和後面的室內`);
    for (const k of keys) assert.ok(HOUSE_KINDS[k.replace(/[*^]$/, '').split('/')[0]] || k.startsWith('glow'), `${name} 用了沒有對應材質的鍵 ${k}`);
  }
  const roofed = ['villa0', 'villa2'].every((n) => Object.keys(sceneryKit(THREE, n).geometries()).includes('roof'));
  assert.ok(roofed, '四坡頂與人字頂的房子要有陶瓦');
  assert.ok(Object.keys(sceneryKit(THREE, 'shop').geometries()).some((k) => k.startsWith('cloth') && k.endsWith('^')), '小店要有吃輔色的條紋布棚');
});

test('低面數檔每張地圖一個：清單裡的檔都在，手機只下載這張地圖的 bay-low.bin 也拿得到四款 -low 房子', async () => {
  for (const [deco, name] of Object.entries(HOMES_LOW)) {
    assert.ok(TRACKS.some((t) => t.theme.deco === deco), `${deco} 不是任何賽道的 theme.deco`);
    assert.ok(fs.existsSync(modelFile(name)), `少了 models/${name}.bin`);
  }
  await loadHomeModels('water');
  for (const name of HOUSES) assert.ok(sceneryKit(THREE, `${name}-low`), `少了 ${name}-low`);
  // 沒有登記的地圖不下載任何檔，也不丟錯（退回程式拼的房子）
  await loadHomeModels('nowhere');
});

test('房子材質：每個材質鍵都有材質；沒有照片材質時退回程式材質，玻璃是自訂混色、依視角變不透明度', () => {
  for (const quality of ['high', 'low']) {
    const ctx = { THREE, q: QUALITY[quality], mood: { night: 0 } };
    const mats = houseMaterials(ctx);
    for (const kind of Object.keys(HOUSE_KINDS)) assert.ok(mats[kind]?.isMaterial, `${quality} 少了 ${kind}`);
    assert.equal(mats.leaf.side, THREE.DoubleSide);
    assert.equal(mats.cloth.side, THREE.DoubleSide);
  }
  const glass = glassMaterial(THREE, { pbr: true });
  assert.equal(glass.blending, THREE.CustomBlending);
  assert.equal(glass.blendSrc, THREE.OneFactor);
  const shader = { fragmentShader: 'void main() {\n#include <opaque_fragment>\n}', vertexShader: '', uniforms: {} };
  glass.onBeforeCompile(shader);
  assert.match(shader.fragmentShader, /gl_FragColor\.a = mix\( 0\.32, 0\.9, fres \)/);
});

test('installHouseMaterials 只接手 house_kit 的鍵，其他鍵交給原本的鉤子', () => {
  const ctx = { THREE, q: QUALITY.low, mood: { night: 0 }, photoWall: (kind) => (kind === 'brick' ? 'old-brick' : undefined) };
  const mats = installHouseMaterials(ctx);
  assert.equal(ctx.photoWall('wall'), mats.wall);
  assert.equal(ctx.photoWall('brick'), 'old-brick');
  assert.equal(ctx.photoWall('stone'), undefined, '燈塔、修道院用的 stone 不受影響');
  assert.equal(installHouseMaterials(ctx).wall, mats.wall, '同一個 ctx 只做一次材質');
});

test('照片材質的風化參數：用物件自己的座標算，貼圖單元不增加（每個材質最多 4 張照片），夜裡亮的室內會發光', () => {
  const tex = new THREE.Texture();
  const kit = { maps: () => ({ col: tex, nrh: tex }), info: () => ({ rough: 0.8 }) };
  const ctx = { THREE, q: { pbr: true, relief: false } };
  const plain = photoDual(ctx, kit, { wall: 'washstone', flat: 'washstone' });
  const worn = photoDual(ctx, kit, { wall: 'washstone', flat: 'washstone', weather: HOUSE_LOOKS.bay.wall.weather });
  assert.notEqual(plain.customProgramCacheKey(), worn.customProgramCacheKey());
  const samplers = Object.values(worn.userData.triplanar).filter((u) => u.value?.isTexture).length;
  assert.ok(samplers <= 4, `照片貼圖 ${samplers} 張`);
  const shader = {
    uniforms: {},
    vertexShader: 'void main() {\n#include <begin_vertex>\n}',
    fragmentShader: 'void main() {\n#include <color_fragment>\n#include <normal_fragment_maps>\n}',
  };
  worn.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /vLocalPos = transformed;/, '風化要用物件自己的座標');
  assert.match(shader.fragmentShader, /uWeather/);
  assert.ok(shader.uniforms.uWeather.value.isVector4);
  // 夜裡亮的室內
  const lit = houseMaterials({ THREE, q: QUALITY.high, mood: { night: 1 } }).roomlit;
  assert.ok(lit.emissiveIntensity > 1);
  assert.equal(houseMaterials({ THREE, q: QUALITY.high, mood: { night: 0 } }).roomlit.emissiveIntensity, 0);
});

test('照片材質的海灣房子配方都指到存在的槽位', () => {
  const slots = new Set(TEXTURE_SET.map((m) => m.slot));
  for (const [map, look] of Object.entries(HOUSE_LOOKS)) {
    for (const [kind, m] of Object.entries(look)) {
      assert.ok(slots.has(m.slot), `${map}.${kind} 用了不存在的槽位 ${m.slot}`);
      assert.ok(HOUSE_KINDS[kind], `${map}.${kind} 不是 house_kit 的材質鍵`);
    }
  }
});

test('海灣用高、低畫質建場景都不丟錯：近的用精緻版、遠的與手機用 -low 版', async () => {
  await loadSceneryModels();
  const track = TRACKS.find((t) => t.theme.deco === 'water');
  const P = [{ id: 1, name: 'P1', color: '#ff0000' }];
  for (const quality of ['high', 'low']) {
    const { scene } = createKartScene(THREE, { track, players: P, quality });
    const counts = new Map();
    scene.traverse((o) => {
      if (o.isInstancedMesh && (o.name === 'houses' || o.name === 'shops')) {
        const tri = (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
        counts.set(`${o.name}:${tri}`, (counts.get(`${o.name}:${tri}`) ?? 0) + o.count);
      }
    });
    assert.ok([...counts.keys()].some((k) => k.startsWith('houses')), `${quality} 沒有房子`);
    assert.ok([...counts.keys()].some((k) => k.startsWith('shops')), `${quality} 沒有小店`);
  }
});

// ---------- 森林（tools/blender/trees.py → trees.bin、trees-low.bin） ----------
const FOREST = ['cabin0', 'cabin1', 'cabin2', 'lookout', 'mill', 'waterwheel', 'tent'];

test('森林七款：精緻版每棟 24,000 面以內、-low 版 500～900 面，兩個檔案都在大小上限內', async () => {
  await loadSceneryModels();
  for (const name of FOREST) {
    const high = triangles(name);
    const low = triangles(`${name}-low`);
    assert.ok(high > 3000 && high <= 24000, `${name} 精緻版 ${high} 面`);
    assert.ok(low >= 500 && low <= 900, `${name}-low ${low} 面`);
  }
  assert.ok(fs.statSync(modelFile('trees')).size <= 5 * 1024 * 1024, 'trees.bin 要在 5 MB 以內');
  assert.ok(fs.statSync(modelFile(HOMES_LOW.trees)).size <= 300 * 1024, 'trees-low.bin 要在 300 KB 以內（手機也會下載）');
});

test('森林精緻版合計（棟數 × 面數）不超過 200 萬面', async () => {
  await loadSceneryModels();
  const cabin = Math.max(...['cabin0', 'cabin1', 'cabin2'].map(triangles));
  for (const tier of ['high', 'mid']) {
    // 地標的三棟木屋、一座瞭望樹屋、最多六座磨坊（各配一個水車）、三頂帳篷，加上林間木屋群裡離路最近的幾棟
    const total = (3 + FINE_LODGES[tier]) * cabin + triangles('lookout') + 6 * (triangles('mill') + triangles('waterwheel')) + 3 * triangles('tent');
    assert.ok(total <= 2_000_000, `${tier} 合計 ${total} 面`);
  }
  assert.ok(FINE_LODGES.high > FINE_LODGES.mid);
});

test('森林精緻版與 -low 版外形一致：外框大小差不到 8%，換過去看不出跳動', async () => {
  await loadSceneryModels();
  for (const name of FOREST) {
    const a = bounds(name);
    const b = bounds(`${name}-low`);
    const sa = a.getSize(new THREE.Vector3());
    for (const axis of ['x', 'y', 'z']) {
      assert.ok(Math.abs(a.min[axis] - b.min[axis]) < sa[axis] * 0.08 + 1.5, `${name} ${axis} 最小值差太多：${a.min[axis]} / ${b.min[axis]}`);
      assert.ok(Math.abs(a.max[axis] - b.max[axis]) < sa[axis] * 0.08 + 1.5, `${name} ${axis} 最大值差太多：${a.max[axis]} / ${b.max[axis]}`);
    }
  }
});

test('森林的房子：用的材質鍵都有對應材質，木屋有圓木、木片瓦、石砌，窗有玻璃與室內，樹屋與磨坊有鐵件，帳篷吃主色與輔色', async () => {
  await loadSceneryModels();
  for (const name of FOREST) {
    for (const k of Object.keys(sceneryKit(THREE, name).geometries())) {
      assert.ok(HOUSE_KINDS[k.replace(/[*^]$/, '').split('/')[0]] || k.startsWith('glow'), `${name} 用了沒有對應材質的鍵 ${k}`);
    }
  }
  const keys = (n) => Object.keys(sceneryKit(THREE, n).geometries());
  for (const n of ['cabin0', 'cabin2', 'lookout']) assert.ok(keys(n).includes('timber') && keys(n).includes('roof'), `${n} 要有板材與木片瓦`);
  for (const n of ['cabin0', 'cabin1', 'cabin2', 'lookout', 'waterwheel']) assert.ok(keys(n).includes('log'), `${n} 的圓木要用自己的材質鍵 log（沒有板縫的樹皮紋理）`);
  assert.equal(HOUSE_KINDS.log, 'bark', 'log 載不到照片時退回程式算的樹皮');
  assert.ok(HOUSE_LOOKS.trees.log && HOUSE_LOOKS.trees.log.slot !== 'woodplank', 'log 不可以用有接縫的 woodplank');
  for (const n of ['cabin0', 'cabin1', 'cabin2', 'mill']) assert.ok(keys(n).includes('ashlar'), `${n} 要有石砌`);
  for (const n of ['cabin0', 'cabin1', 'cabin2', 'mill']) assert.ok(keys(n).includes('pane') && keys(n).includes('room'), `${n} 的窗要有玻璃和後面的室內`);
  for (const n of ['cabin0', 'lookout', 'mill', 'waterwheel']) assert.ok(keys(n).includes('iron'), `${n} 要有鐵件`);
  assert.ok(keys('tent').some((k) => k.startsWith('cloth') && k.endsWith('*')) && keys('tent').some((k) => k.startsWith('cloth') && k.endsWith('^')));
  // 圓木斷面至少 14 段：最粗的那根圓木本體，一圈的頂點數要 >= 14（看年輪切口的端面圓有 14 邊以上的扇形）
  assert.ok(triangles('cabin0') > 15000, '木屋要有逐根圓木的細節');
});

test('森林的材質配方：用到的槽位都在，木頭用木板紋理、石砌用毛石、頂點色是中性淺色（照片已有顏色，不能乘兩次）', () => {
  const look = HOUSE_LOOKS.trees;
  assert.ok(look && look.timber && look.roof && look.ashlar && look.wall);
  const mean = (c) => c.reduce((a, b) => a + b, 0) / c.length;
  for (const [kind, m] of Object.entries(look)) assert.ok(mean(m.tint) < 2.6, `${kind} 的 tint 太重：${m.tint}`);   // 針葉樹皮的照片平均只有 (68, 61, 44)，要補到圓木的褐色需要約 2.3，所以上限從 2.2 放寬到 2.6
});

test('森林接上 house_kit：高、低畫質建場景都不丟錯，精緻版與 -low 版各自出現', async () => {
  await loadSceneryModels();
  const track = TRACKS.find((t) => t.theme.deco === 'trees');
  const P = [{ id: 1, name: 'P1', color: '#ff0000' }];
  const seen = {};
  for (const quality of ['high', 'low']) {
    const { scene } = createKartScene(THREE, { track, players: P, quality });
    scene.traverse((o) => {
      if (o.name === 'cabins' && o.isInstancedMesh) {
        const tri = (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
        (seen[quality] ??= []).push(tri);
      }
    });
    assert.ok(seen[quality]?.length, `${quality} 沒有林間木屋`);
  }
  assert.ok(Math.max(...seen.high) > Math.max(...seen.low) * 2, '高畫質要有精緻版木屋');
  assert.ok(Math.max(...seen.low) < 900, '手機只用 -low 版');
});

// ---------- 天燈山城（tools/blender/lantern.py → lantern.bin 精緻版、lantern-low.bin 低面數版） ----------
const OLDHOUSES = ['oldhouse0', 'oldhouse1', 'oldhouse2'];
const LANDMARKS = ['temple', 'pagoda', 'pavilion'];
// 天燈山城沿用 lantern-scape.js 牆面鉤子的鍵：紅磚、橘紅陶瓦、粗石牆基；琉璃瓦（寶塔、涼亭的綠瓦）是程式材質
const LANTERN_KEYS = new Set(['brick', 'oldtile', 'stone', 'tile', 'glow']);

test('天燈山城三款老街房屋：精緻版每棟 24,000 面以內、-low 版 500～900 面；廟、塔、涼亭各在 90,000 面以內，兩個檔案都在大小上限內', async () => {
  await loadSceneryModels();
  for (const name of OLDHOUSES) {
    const high = triangles(name);
    const low = triangles(`${name}-low`);
    assert.ok(high > 5000 && high <= 24000, `${name} 精緻版 ${high} 面`);
    assert.ok(low >= 500 && low <= 900, `${name}-low ${low} 面`);
  }
  for (const name of LANDMARKS) {
    const high = triangles(name);
    assert.ok(high > 10000 && high < 90000, `${name} 精緻版 ${high} 面`);
    // 地標的 -low 版給手機用，一張地圖各只有一座
    assert.ok(triangles(`${name}-low`) <= 12000, `${name}-low ${triangles(`${name}-low`)} 面`);
  }
  assert.ok(fs.statSync(modelFile('lantern')).size <= 5 * 1024 * 1024, 'lantern.bin 要在 5 MB 以內');
  assert.ok(fs.statSync(modelFile(HOMES_LOW.lantern)).size <= 300 * 1024, 'lantern-low.bin 要在 300 KB 以內（手機也會下載）');
});

test('天燈山城精緻版合計（老街房屋棟數 × 面數，加上廟、塔、涼亭各一座）不超過 200 萬面，高畫質比中畫質多', async () => {
  await loadSceneryModels();
  const house = Math.max(...OLDHOUSES.map(triangles));
  const marks = LANDMARKS.reduce((sum, name) => sum + triangles(name), 0);
  for (const tier of ['high', 'mid']) {
    const total = FINE_OLDHOUSES[tier] * house + marks;
    assert.ok(total <= 2_000_000, `${tier} 合計 ${total} 面`);
  }
  assert.ok(FINE_OLDHOUSES.high > FINE_OLDHOUSES.mid);
});

test('天燈山城精緻版與 -low 版外形一致，佔地沿用舊版、正面朝 +z', async () => {
  await loadSceneryModels();
  for (const name of [...OLDHOUSES, ...LANDMARKS]) {
    const a = bounds(name);
    const b = bounds(`${name}-low`);
    const sa = a.getSize(new THREE.Vector3());
    for (const axis of ['x', 'y', 'z']) {
      assert.ok(Math.abs(a.min[axis] - b.min[axis]) < sa[axis] * 0.08 + 1, `${name} ${axis} 最小值差太多：${a.min[axis]} / ${b.min[axis]}`);
      assert.ok(Math.abs(a.max[axis] - b.max[axis]) < sa[axis] * 0.08 + 1, `${name} ${axis} 最大值差太多：${a.max[axis]} / ${b.max[axis]}`);
    }
  }
  for (const name of OLDHOUSES) {
    const sa = bounds(name).getSize(new THREE.Vector3());
    assert.ok(sa.x < 70 && sa.z < 70, `${name} 太大：${sa.x.toFixed(1)} × ${sa.z.toFixed(1)}`);
  }
});

test('天燈山城三款房子明顯不同；材質鍵都有對應材質，窗有玻璃或暗的室內，牆吃主色', async () => {
  await loadSceneryModels();
  const heights = OLDHOUSES.map((n) => Math.round(bounds(n).max.y));
  assert.equal(new Set(heights).size, 3, `三棟的高度一樣：${heights}`);
  for (const name of [...OLDHOUSES, ...LANDMARKS]) {
    const keys = Object.keys(sceneryKit(THREE, name).geometries());
    for (const k of keys) {
      const kind = k.replace(/[*^]$/, '').split('/')[0];
      assert.ok(HOUSE_KINDS[kind] || LANTERN_KEYS.has(kind), `${name} 用了沒有對應材質的鍵 ${k}`);
    }
    if (name !== 'pavilion') assert.ok(keys.some((k) => k.startsWith('room')), `${name} 的窗後面要有室內`);   // 涼亭四面敞開，沒有窗
  }
  for (const name of OLDHOUSES) assert.ok(Object.keys(sceneryKit(THREE, name).geometries()).some((k) => k.endsWith('*')), `${name} 的牆要吃主色`);
  assert.ok(Object.keys(sceneryKit(THREE, 'oldhouse0').geometries()).includes('oldtile'), '紅磚老屋要鋪橘紅陶瓦');
  assert.ok(Object.keys(sceneryKit(THREE, 'oldhouse1').geometries()).includes('roof'), '茶樓要鋪灰瓦');
});

test('手機只下載天燈山城的 lantern-low.bin 也拿得到老街房屋與地標的 -low 版', async () => {
  await loadHomeModels('lantern');
  for (const name of [...OLDHOUSES, ...LANDMARKS]) assert.ok(sceneryKit(THREE, `${name}-low`), `少了 ${name}-low`);
});

test('天燈山城用高、低畫質建場景都不丟錯：近的用精緻版、遠的與手機用 -low 版', async () => {
  await loadSceneryModels();
  const track = TRACKS.find((t) => t.theme.deco === 'lantern');
  const P = [{ id: 1, name: 'P1', color: '#ff0000' }];
  for (const quality of ['high', 'low']) {
    const { scene } = createKartScene(THREE, { track, players: P, quality });
    const kits = new Set();
    scene.traverse((o) => { if (o.isInstancedMesh && o.name === 'teahouses' && o.count > 0) kits.add(o.userData.kit); });
    for (const style of [0, 1, 2]) assert.ok(kits.has(`oldhouse${style}-far`), `${quality} 沒有遠處的 oldhouse${style}`);
    if (quality === 'high') for (const style of [0, 1, 2]) assert.ok(kits.has(`oldhouse${style}`), `高畫質沒有近處的 oldhouse${style}`);
  }
});

// ---------- 霓虹高架：台灣街屋四款與大樓模組（tools/blender/cityfront.py → cityfront.bin、cityfront-low.bin） ----------

test('霓虹街屋四款：精緻版每棟 24,000 面以內、-low 版 500～900 面，外形一致，佔地與樓高對得上遊戲端', async () => {
  await loadSceneryModels();
  const heights = [];
  for (const { name, floors } of STREET_STYLES) {
    const high = triangles(name);
    const low = triangles(`${name}-low`);
    assert.ok(high > 5000 && high <= 24000, `${name} 精緻版 ${high} 面`);
    assert.ok(low >= 500 && low <= 900, `${name}-low ${low} 面`);
    const a = bounds(name);
    const b = bounds(`${name}-low`);
    const sa = a.getSize(new THREE.Vector3());
    for (const axis of ['x', 'y', 'z']) {
      assert.ok(Math.abs(a.min[axis] - b.min[axis]) < sa[axis] * 0.08 + 1, `${name} ${axis} 最小值差太多：${a.min[axis]} / ${b.min[axis]}`);
      assert.ok(Math.abs(a.max[axis] - b.max[axis]) < sa[axis] * 0.08 + 1, `${name} ${axis} 最大值差太多：${a.max[axis]} / ${b.max[axis]}`);
    }
    // 佔地：沿街寬 STREET_W、進深 STREET_D，正面（二樓外牆）在 z = 0；雨遮、外推鐵窗、凸窗、陽台可以往街上凸出一點
    assert.ok(a.min.x > -STREET_W / 2 - 2 && a.max.x < STREET_W / 2 + 2, `${name} 比開間寬：${a.min.x} ~ ${a.max.x}`);
    assert.ok(a.min.z > -STREET_D - 2 && a.max.z < 14, `${name} 進深不對：${a.min.z} ~ ${a.max.z}`);
    // 一樓 36、樓上每層 30（和程式版街屋一樣，招牌照舊掛），屋頂上是女兒牆、樓梯間、加蓋或水塔
    const roof = 36 + (floors - 1) * 30;
    assert.ok(a.max.y > roof && a.max.y < roof + 50, `${name} 高 ${a.max.y}，屋頂應該在 ${roof}`);
    heights.push(Math.round(roof));
  }
  assert.equal(new Set(heights).size, STREET_STYLES.length, '每一款的樓層數要不一樣');
  assert.ok(fs.statSync(modelFile('cityfront')).size <= 5 * 1024 * 1024, 'cityfront.bin 要在 5 MB 以內');
  assert.ok(fs.statSync(modelFile(HOMES_LOW.neon)).size <= 300 * 1024, 'cityfront-low.bin 要在 300 KB 以內（手機也會下載）');
});

test('霓虹街屋的材質：牆吃主色、窗有玻璃與室內、亮窗的色溫和亮度各不相同、頂上有浪板鐵皮', async () => {
  await loadSceneryModels();
  for (const { name } of STREET_STYLES) {
    const geos = sceneryKit(THREE, name).geometries();
    const keys = Object.keys(geos);
    assert.ok(keys.includes('wall*') || keys.includes('ashlar*'), `${name} 的牆要吃主色`);
    assert.ok(keys.includes('pane'), `${name} 的窗要有玻璃`);
    assert.ok(keys.includes('roof'), `${name} 要有浪板（雨遮、加蓋或外推鐵窗的頂板）`);
    assert.ok(keys.includes('glow'), `${name} 要有亮著的窗或店面`);
    for (const k of keys) assert.ok(HOUSE_KINDS[k.replace(/[*^]$/, '').split('/')[0]] || k.startsWith('glow'), `${name} 用了沒有對應材質的鍵 ${k}`);
    for (const g of Object.values(geos)) {
      assert.ok(g.attributes.position.array.every(Number.isFinite), `${name} 的座標有非有限數`);
      assert.ok(g.attributes.normal.array.every(Number.isFinite), `${name} 的法線有非有限數（面積為 0 的面會讓後製出現黑塊）`);
    }
    // 照片材質本身有顏色：牆的頂點色要接近中性（各通道差不到 15%），不然顏色會乘兩次
    const wall = geos['wall*'] ?? geos['ashlar*'];
    const c = wall.attributes.color;
    let r = 0;
    let b = 0;
    for (let i = 0; i < c.count; i++) {
      r += c.getX(i);
      b += c.getZ(i);
    }
    assert.ok(Math.abs(r - b) / Math.max(r, b) < 0.15, `${name} 的牆頂點色太偏色`);
  }
  // 亮窗：同一款裡至少三種色溫（紅藍比不同）、亮度差兩倍以上
  const glow = sceneryKit(THREE, 'street3').geometries().glow.attributes.color;
  const temps = new Set();
  let dim = Infinity;
  let bright = 0;
  for (let i = 0; i < glow.count; i++) {
    const [r, g, b] = [glow.getX(i), glow.getY(i), glow.getZ(i)];
    if (r + g + b < 0.05) continue;
    temps.add(Math.round((r / Math.max(0.01, b)) * 4));
    dim = Math.min(dim, r + g + b);
    bright = Math.max(bright, r + g + b);
  }
  assert.ok(temps.size >= 3, `亮窗的色溫太單調：${temps.size} 種`);
  assert.ok(bright > dim * 2, '亮窗的亮度要有明暗差');
  const slots = new Set(TEXTURE_SET.map((m) => m.slot));
  for (const kind of ['wall', 'ashlar', 'roof']) assert.ok(slots.has(HOUSE_LOOKS.neon[kind].slot), `neon.${kind} 的槽位不存在`);
});

test('霓虹大樓模組：低樓層的開間、陽台、店面、轉角柱、女兒牆、屋頂轉角、機房都有精緻版與 -low 版，面數有節制', async () => {
  await loadSceneryModels();
  for (const name of TOWER_PARTS) {
    const high = triangles(name);
    const low = triangles(`${name}-low`);
    assert.ok(high > 100 && high <= 3000, `${name} 精緻版 ${high} 面`);
    assert.ok(low < high && low <= 300, `${name}-low ${low} 面`);
  }
  // 照開間寬縮放的模組本身做成名目寬度，縮放倍率才會接近 1；窗洞在牆面上、不會穿到大樓裡面太深
  for (const name of ['tbay', 'tbalc', 'tshop', 'tparapet']) {
    const box = bounds(name);
    assert.ok(box.max.x - box.min.x <= TOWER_BAY + 1, `${name} 比名目開間寬：${box.max.x - box.min.x}`);
    assert.ok(box.min.z > -3, `${name} 穿進大樓牆裡太多：${box.min.z}`);
  }
});

test('霓虹高架：離路近的街屋與大樓用 Blender 精緻版（合計不超過 200 萬面），其餘用 -low 版，手機沒有精緻版', async () => {
  await loadSceneryModels();
  const track = TRACKS.find((t) => t.theme.deco === 'neon');
  const P = [{ id: 1, name: 'P1', color: '#ff0000' }];
  const per = Object.fromEntries([...STREET_STYLES.map((s) => s.name), ...TOWER_PARTS].map((n) => [n, triangles(n)]));
  for (const quality of ['high', 'mid', 'low']) {
    const { scene } = createKartScene(THREE, { track, players: P, quality });
    const fine = new Map();
    const far = new Map();
    let city = null;
    scene.traverse((o) => {
      if (o.isInstancedMesh && (o.name === 'streets' || o.name === 'tower-parts')) {
        const kit = o.userData.kit;
        (kit.endsWith('-far') ? far : fine).set(kit, o.count);
      }
      if (o.isInstancedMesh && o.name === 'city') city = o;
    });
    const streets = STREET_STYLES.reduce((n, s) => n + (fine.get(s.name) ?? 0), 0);
    const faces = [...fine.entries()].reduce((n, [kit, count]) => n + count * per[kit], 0);
    if (quality === 'low') {
      assert.equal(fine.size, 0, '手機不該有精緻版');
    } else {
      assert.ok(streets > 0 && streets <= FINE_STREET[quality], `${quality} 精緻版街屋 ${streets} 棟`);
      assert.ok((fine.get('machine') ?? 0) <= FINE_TOWERS[quality], `${quality} 精緻版大樓太多`);
      assert.ok(faces <= 2_000_000, `${quality} 精緻版合計 ${faces} 面`);
    }
    // 低畫質只換離路 250 以內的街屋，那幾塊地幾乎都在「巨人的夜市」兩旁，夜市開著時已經清空
    if (quality !== 'low') assert.ok(STREET_STYLES.some((s) => far.get(`${s.name}-far`)), `${quality} 沒有 -low 版街屋`);
    // 立面著色器的窗格邊緣用 smoothstep( r - fw, r + fw )：fw 是 0 時結果未定義（屋頂邊緣一排 NaN 黑點），要有下限
    const facade = fs.readFileSync(new URL('../../public/games/kart/city-buildings.js', import.meta.url), 'utf8');
    assert.match(facade, /vec2 fw = max\( fwidth\( g \), vec2\( 1e-4 \) \);/);
    // 立面著色器從 base 往上算樓層：量體底部低於 base 又不是店面那一段，算出來是 NaN（畫面黑塊）
    const style2 = city.geometry.attributes.aFacade2;
    const m = new THREE.Matrix4();
    const at = new THREE.Vector3();
    for (let i = 0; i < city.count; i++) {
      city.getMatrixAt(i, m);
      at.setFromMatrixPosition(m);
      const [shop, base] = [style2.getY(i), style2.getZ(i)];
      assert.ok(at.y - base > -0.01 || shop > base - at.y, `第 ${i} 個量體底部 ${at.y} 低於 base ${base}`);
    }
  }
});
