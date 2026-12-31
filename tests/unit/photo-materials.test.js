// 照片材質（Poly Haven，CC0）：圖檔齊全且不超過上限、來源清單每一筆都是 CC0、
// 載入器拿得到貼圖、載不到時地面與路面退回原本的程式貼圖
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GROUND_RECIPES, PHOTO_SIZES, ROAD_RECIPES, groundRecipe, loadPhotoTextures, photoKit, photoManifest, resetPhotoTextures, roadRecipe } from '../../public/games/kart/photo-materials.js';
import { pickSize } from '../../public/games/kart/photo-materials.js';
import { TEXTURE_LIMIT_MB, TEXTURE_SET, sizesFor } from '../../tools/textures/recipe.js';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { createKartScene } from '../../public/games/kart/scene3d.js';
import { HOUSE_LOOKS } from '../../public/games/kart/house-materials.js';
import { useKitSource } from '../../public/games/kart/night-market.js';

// 這個檔案驗的是原本的霓虹城市（備用路徑）：讓夜市與整圈卡通風的模型載不到，沿用舊城市；新場景的測試在 neon-town.test.js
useKitSource(() => null);

const DIR = fileURLToPath(new URL('../../public/games/kart/textures/', import.meta.url));
const manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'textures.json'), 'utf8'));
const SLOTS = ['rockwall', 'rockstep', 'scree', 'riversand', 'drygrass', 'grass', 'asphalt', 'forestfloor', 'shoulder', 'mossrock', 'beachsand', 'coastrock', 'coastgrass', 'bark', 'pinebark', 'mossgreen', 'cityasphalt', 'cityconcrete', 'citywalk', 'cobblestone', 'stonewall', 'soil', 'teasoil', 'redbrick', 'washstone', 'rooftile', 'woodplank', 'greytile', 'corrugated', 'rustmetal', 'facadetile'];
// bark、pinebark、mossgreen 不透過地面配方（GROUND_RECIPES／ROAD_RECIPES）混合，是森林S彎的樹幹與溪邊岩石
// 直接在 forest-scape.js／foliage.js 用三向投影貼上去的；redbrick、washstone、rooftile 同樣不透過地面配方，
// 是天燈山城老街房屋的牆面與屋瓦（kit.js 用三向投影貼上去）；teasoil 是茶園梯田裸露的土條（lantern-scape.js
// 直接貼上去，不是地面配方的一層），所以下面「每組材質都要有地圖用到」那條要另外放行
// 房子重畫（house-materials.js 的 HOUSE_LOOKS）用到的槽位也是直接貼的；recipe.js 標了 reserved 的是
// 這次一起加好、留給之後森林／天燈山城／峽谷／霓虹房子重畫的槽位，現在還沒有地圖用到
const DIRECT_USE = new Set(['bark', 'pinebark', 'mossgreen', 'redbrick', 'washstone', 'rooftile', 'teasoil',
  ...Object.values(HOUSE_LOOKS).flatMap((look) => Object.values(look).map((m) => m.slot)),
  ...TEXTURE_SET.filter((m) => m.reserved).map((m) => m.slot)]);
// 上限原本 40 MB，房子重畫加了五組材質後提高到 48 MB（理由寫在 recipe.js 的 TEXTURE_LIMIT_MB）
const LIMIT = TEXTURE_LIMIT_MB * 1024 * 1024;

/** 測試用的假解圖：不用真的解 jpg，只要有個物件讓 Three.js 包成貼圖 */
const fakeDecode = async (name) => ({ name, width: 8, height: 8 });

function terrainOf(track, quality) {
  const { scene } = createKartScene(THREE, { track, players: [{ id: 1, name: 'P1', color: '#ff0000' }], quality });
  let terrain = null;
  let road = null;
  scene.traverse((o) => {
    if (o.name === 'terrain') terrain = o;
    if (o.name === 'asphalt') road = o;
  });
  return { terrain, road };
}

test('三十一組材質（岩壁、岩階、碎石坡、河岸沙、乾草地、草地、柏油、林下腐植土、碎石路肩、溪床卵石、沙灘細沙、海岸岩石、海岸草地、城市柏油、橋樑混凝土、人行道鋪面、闊葉樹皮、針葉樹皮、苔蘚、石板鋪面、粗石砌牆、裸土、茶園紅土、紅磚牆、洗石子牆面、瓦屋頂、風化木板、灰瓦、浪板鐵皮、生鏽鐵板、外牆小磁磚）都有兩種尺寸的顏色與法線高度圖', () => {
  assert.deepEqual(Object.keys(manifest.materials).sort(), [...SLOTS].sort());
  for (const slot of SLOTS) {
    // 每一組的尺寸不一定一樣：路面、崖壁、岩階、碎石坡這幾組電腦版是 2048，
    // 其他是 1024，手機和分割畫面一律 512（見 tools/textures/recipe.js 的 sizesFor）
    const want = sizesFor(TEXTURE_SET.find((m) => m.slot === slot));
    assert.deepEqual(Object.keys(manifest.materials[slot].files).map(Number).sort((a, b) => b - a), [...want],
      `${slot} 的尺寸和 recipe.js 寫的對不起來`);
    for (const size of want) {
      const files = manifest.materials[slot].files[size];
      assert.ok(files, `${slot} 少了 ${size}`);
      for (const kind of ['col', 'nrh']) {
        const file = path.join(DIR, files[kind]);
        assert.ok(fs.existsSync(file), `少了檔案 ${files[kind]}`);
        assert.ok(fs.statSync(file).size > 10_000, `${files[kind]} 太小`);
      }
    }
    const m = manifest.materials[slot];
    assert.ok(m.rough > 0 && m.rough <= 1, `${slot} 的粗糙度不合理：${m.rough}`);
    assert.equal(m.avg.length, 3);
  }
  // 清單記的是所有可能出現的尺寸，每一組實際有哪幾種看自己的 files
  assert.deepEqual(manifest.sizes, [2048, 1024, 512]);
});

test(`全部圖檔合計不超過 ${TEXTURE_LIMIT_MB} MB，而且清單記的大小和實際一致`, () => {
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.jpg'));
  let total = 0;
  for (const f of files) total += fs.statSync(path.join(DIR, f)).size;
  assert.ok(total <= LIMIT, `圖檔合計 ${(total / 1024 / 1024).toFixed(2)} MB，超過 ${TEXTURE_LIMIT_MB} MB`);
  assert.equal(files.length, SLOTS.length * 4);
  const listed = new Map(manifest.files);
  for (const f of files) assert.equal(listed.get(f), fs.statSync(path.join(DIR, f)).size, `${f} 的大小和 textures.json 對不起來`);
});

test('來源清單每一筆都是 CC0、有作者、網址指向 Poly Haven，SOURCES.md 也逐筆列出來', () => {
  const md = fs.readFileSync(path.join(DIR, 'SOURCES.md'), 'utf8');
  assert.ok(md.includes('CC0'));
  for (const slot of SLOTS) {
    const m = manifest.materials[slot];
    assert.equal(m.license, 'CC0', `${slot} 不是 CC0`);
    assert.ok(Object.keys(m.authors).length > 0, `${slot} 沒有作者`);
    assert.match(m.url, /^https:\/\/polyhaven\.com\/a\/[a-z0-9_]+$/);
    assert.ok(md.includes(m.name), `SOURCES.md 少了 ${m.name}`);
    assert.ok(md.includes(m.url), `SOURCES.md 少了 ${m.url}`);
    for (const who of Object.keys(m.authors)) assert.ok(md.includes(who), `SOURCES.md 少了作者 ${who}`);
  }
  // 每一行材質都要寫 CC0。只看照片材質那一段，HDRI 段落（hdri.mjs 追加的）由 hdri.test.js 管
  const photoPart = md.split('<!-- HDRI-START')[0];
  const rows = photoPart.split('\n').filter((l) => l.startsWith('| ') && l.includes('polyhaven.com/a/'));
  assert.equal(rows.length, SLOTS.length);
  for (const row of rows) assert.ok(row.trimEnd().endsWith('| CC0 |'), `這一筆沒有標 CC0：${row}`);
});

test('五張地圖各有一份配方，用到的材質槽位都在清單裡', () => {
  assert.deepEqual(Object.keys(GROUND_RECIPES).sort(), ['lantern', 'neon', 'trees', 'valley', 'water']);
  assert.deepEqual(Object.keys(ROAD_RECIPES).sort(), ['lantern', 'neon', 'trees', 'valley', 'water']);
  for (const [deco, r] of Object.entries(GROUND_RECIPES)) {
    for (const key of ['a', 'b', 'c', 'rock', 'ledge']) {
      const layer = r[key];
      assert.ok(SLOTS.includes(layer.slot), `${deco}.${key} 用了不存在的材質 ${layer.slot}`);
      assert.ok(layer.size > 10 && layer.size < 400, `${deco}.${key} 的尺度不合理`);
      assert.equal(layer.tint.length, 3);
    }
    for (const key of ['b', 'c']) assert.ok(['shore', 'dry'].includes(r[key].weight.by), `${deco}.${key} 的權重算法不認得`);
    // wet 是選用的第六層（目前只有海灣有）：濕沙的範圍要在水面上、而且是由乾到濕
    if (r.wet) {
      assert.ok(SLOTS.includes(r.wet.slot), `${deco}.wet 用了不存在的材質 ${r.wet.slot}`);
      const [dryAt, wetAt] = r.wet.span;
      assert.ok(dryAt < wetAt && wetAt <= 0, `${deco}.wet 的範圍不合理`);
      assert.equal(r.wet.tint.length, 3);
    }
    assert.ok(SLOTS.includes(ROAD_RECIPES[deco].slot));
  }
  assert.equal(groundRecipe('valley').rock.slot, 'rockwall');
  assert.equal(groundRecipe('不存在'), GROUND_RECIPES.water);
  assert.equal(roadRecipe('不存在'), ROAD_RECIPES.water);
  // 每組材質都至少有一張地圖用到：地面配方直接列出來的（含海灣的濕沙層），或是標成「直接用」(森林的樹幹、溪邊岩石)
  const used = new Set(Object.values(GROUND_RECIPES).flatMap((r) => ['a', 'b', 'c', 'rock', 'ledge', 'wet'].map((k) => r[k]?.slot).filter(Boolean)));
  for (const slot of SLOTS) assert.ok(used.has(slot) || Object.values(ROAD_RECIPES).some((r) => r.slot === slot) || DIRECT_USE.has(slot), `沒有地圖用到 ${slot}`);
});

test('載入器：載好以後 photoKit 給得出兩張貼圖，同一個零件庫共用、不同次給新的', async () => {
  resetPhotoTextures();
  assert.equal(photoKit(THREE, { photo: 1024 }), null, '還沒載就要回傳 null');
  assert.equal(await loadPhotoTextures('high', { decode: fakeDecode }), true);
  assert.ok(photoManifest());
  const kit = photoKit(THREE, { photo: 1024, aniso: 8 });
  assert.ok(kit);
  assert.equal(kit.size, 1024);
  const maps = kit.maps('rockwall');
  assert.equal(maps, kit.maps('rockwall'), '同一個零件庫裡要共用');
  assert.equal(maps.col.colorSpace, THREE.SRGBColorSpace);
  assert.equal(maps.nrh.colorSpace, THREE.NoColorSpace);
  assert.equal(maps.col.anisotropy, 8);
  assert.equal(maps.col.minFilter, THREE.LinearMipmapLinearFilter);
  assert.ok(maps.col.generateMipmaps);
  assert.equal(maps.col.wrapS, THREE.RepeatWrapping);
  assert.notEqual(photoKit(THREE, { photo: 1024 }).maps('rockwall').col, maps.col, '每次要給新的貼圖物件');
  assert.equal(kit.info('rockwall').license, 'CC0');
  assert.throws(() => kit.maps('不存在'), /沒有這組照片材質/);
  // 大廳只下載一種尺寸，畫質要別的尺寸時用已經載好的那組
  assert.equal(photoKit(THREE, { photo: 512 }).size, 1024);
  resetPhotoTextures();
});

test('有照片材質時地面與路面改用照片，裂谷峭壁的岩壁、岩階、碎石坡都接上去了', async () => {
  resetPhotoTextures();
  await loadPhotoTextures('high', { decode: fakeDecode });
  const track = TRACKS.find((t) => t.theme.deco === 'valley');
  const { terrain, road } = terrainOf(track, 'high');
  const u = terrain.material.uniforms;
  assert.ok(u.uColA && u.uNrhA && u.uColR && u.uNrhR && u.uColL && u.uNrhL, '五層貼圖都要接上去');
  assert.ok(!u.uGrass, '不應該再用程式畫的細節圖');
  assert.equal(u.uStrata.value.w, 1, '裂谷峭壁要開砂岩層色');
  assert.deepEqual(u.uSize.value, [52, 40, 44, 120, 96]);
  // 兩種尺度的旋轉角不可以全部一樣，否則會看出重複
  assert.equal(new Set(u.uAngle.value).size, u.uAngle.value.length);
  for (const v of u.uRough.value) assert.ok(v > 0 && v <= 1);
  assert.ok(terrain.geometry.attributes.surf, '混合權重要帶進頂點');
  assert.ok(road.material.uniforms.uRoadCol, '路面要用照片柏油');
  assert.ok(road.material.map && road.material.bumpMap, '標線與路面細節仍然用程式貼圖');
  resetPhotoTextures();
});

test('載不到照片材質時：loadPhotoTextures 回傳 false，地面與路面退回原本的程式貼圖', async () => {
  resetPhotoTextures();
  const warned = [];
  const before = console.warn;
  console.warn = (m) => warned.push(m);
  try {
    assert.equal(await loadPhotoTextures('high', { decode: async () => { throw new Error('下載失敗'); } }), false);
  } finally {
    console.warn = before;
  }
  assert.equal(warned.length, 1);
  assert.equal(photoKit(THREE, { photo: 1024 }), null);
  const track = TRACKS.find((t) => t.theme.deco === 'valley');
  const { terrain, road } = terrainOf(track, 'high');
  assert.ok(terrain.material.uniforms.uGrass, '要退回程式畫的四層細節圖');
  assert.ok(!terrain.material.uniforms.uColA);
  assert.ok(!road.material.uniforms?.uRoadCol);
  assert.ok(road.material.map, '路面還是有貼圖，比賽照常能開');
  // 失敗以後可以重試
  assert.equal(await loadPhotoTextures('high', { decode: fakeDecode }), true);
  resetPhotoTextures();
});

test('手機（低畫質）用 512 的照片顏色圖，沒有照片時用原本的細節圖，兩種都不丟錯', async () => {
  resetPhotoTextures();
  const track = TRACKS.find((t) => t.theme.deco === 'valley');
  const plain = terrainOf(track, 'low').terrain;
  assert.ok(plain.material.isMeshLambertMaterial);
  const plainMap = plain.material.map;
  await loadPhotoTextures('low', { decode: fakeDecode });
  const { terrain } = terrainOf(track, 'low');
  assert.ok(terrain.material.isMeshLambertMaterial, '手機仍然用便宜的 Lambert');
  assert.notEqual(terrain.material.map, plainMap);
  assert.equal(terrain.material.map.image.name, manifest.materials[groundRecipe('valley').a.slot].files[512].col);
  resetPhotoTextures();
});

test('五張地圖用照片材質建場景都不丟錯，霓虹的鋪面也疊得上去', async () => {
  resetPhotoTextures();
  await loadPhotoTextures('high', { decode: fakeDecode });
  for (const track of TRACKS) {
    const { terrain, road } = terrainOf(track, 'high');
    assert.ok(terrain, `${track.name} 沒有地面`);
    assert.ok(road.material.uniforms.uRoadCol, `${track.name} 的路面沒有用照片`);
    if (track.theme.deco === 'neon') assert.ok(terrain.material.uniforms.uPaved, '霓虹的鋪面要疊柏油照片');
    else assert.ok(terrain.material.uniforms.uColA, `${track.name} 的地面沒有用照片`);
  }
  resetPhotoTextures();
});

test('霓虹高架的路面是夜雨濕柏油：深色底、積水處會反射，標線不會被蓋掉', async () => {
  resetPhotoTextures();
  // 配方本身：顏色壓暗、乾的地方粗糙，積水處粗糙度低、反射強
  const r = ROAD_RECIPES.neon;
  assert.equal(r.slot, 'cityasphalt');
  for (const v of r.tint) assert.ok(v > 0 && v < 0.8, `霓虹路面不可以是亮色：${r.tint}`);
  assert.ok(r.rough > 0 && r.rough <= 1);
  assert.ok(r.wet, '要有積水的設定');
  const [start, full] = r.wet.cover;
  assert.ok(start < full && full <= 1 && start > 0, `積水門檻不合理：${r.wet.cover}`);
  assert.ok(r.wet.rough < r.rough, '積水處要比乾柏油平滑');
  assert.ok(r.wet.dark < 1, '積水處要比乾柏油暗');
  assert.equal(r.wet.colors.length, 3, '倒影要有青、洋紅、暖黃三色');
  for (const c of r.wet.colors) assert.equal(c.length, 3);
  // 其他四張地圖都沒有積水，設定不會互相影響
  for (const [deco, other] of Object.entries(ROAD_RECIPES)) assert.equal(Boolean(other.wet), deco === 'neon');

  await loadPhotoTextures('high', { decode: fakeDecode });
  const track = TRACKS.find((t) => t.theme.deco === 'neon');
  const { road } = terrainOf(track, 'high');
  const u = road.material.uniforms;
  assert.ok(u.uRoadCol && u.uWetShape && u.uWetLook && u.uWetC, '路面要接上積水的參數');
  assert.equal(u.uWetLook.value.z, r.wet.dark);
  assert.ok(road.material.userData.wetRoad, '反射強度由著色器逐像素決定，不再用固定值');
  assert.ok(road.material.bumpMap, '標線遮罩仍然是程式貼圖，照片不會蓋掉標線');
  resetPhotoTextures();
});

// 高畫質要 1024 時，做到 2048 的那幾組要自動拿到 2048，手機要 512 時仍然拿 512
test('pickSize：沒有剛好的尺寸就取不小於它的最小一個', () => {
  const big = { 2048: { col: 'a_col_2048.jpg', nrh: 'a_nrh_2048.jpg' }, 512: { col: 'a_col_512.jpg', nrh: 'a_nrh_512.jpg' } };
  const normal = { 1024: { col: 'b_col_1024.jpg', nrh: 'b_nrh_1024.jpg' }, 512: { col: 'b_col_512.jpg', nrh: 'b_nrh_512.jpg' } };
  assert.equal(pickSize(big, 1024).col, 'a_col_2048.jpg', '高畫質應該拿到 2048');
  assert.equal(pickSize(big, 512).col, 'a_col_512.jpg', '手機應該拿到 512');
  assert.equal(pickSize(normal, 1024).col, 'b_col_1024.jpg');
  assert.equal(pickSize(normal, 512).col, 'b_col_512.jpg');
  // 想要的比所有尺寸都大時，退而取最大的
  assert.equal(pickSize(normal, 4096).col, 'b_col_1024.jpg');
  assert.equal(pickSize({}, 1024), null);
  assert.equal(pickSize(undefined, 1024), null);
});

// 遊戲端真的會載到 2048：五組大的槽位在高畫質下拿到的檔名要帶 2048
test('高畫質實際拿到的是 2048 的檔案', () => {
  for (const m of TEXTURE_SET.filter((x) => x.big)) {
    const files = pickSize(manifest.materials[m.slot].files, PHOTO_SIZES.high);
    assert.match(files.col, /_2048\.jpg$/, `${m.slot} 的高畫質不是 2048`);
    assert.match(files.nrh, /_2048\.jpg$/, `${m.slot} 的高畫質不是 2048`);
  }
});
