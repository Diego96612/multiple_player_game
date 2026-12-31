// Blender 建好的場景模型：霓虹高架的四個地標（摩天輪、音樂廳、電視塔、捷運）、立體招牌與名牌、裂谷峭壁與森林的建築、海灣的八個模型、天燈山城的八個模型（老街房屋、廟、塔、涼亭、石燈籠、燈籠柱）、五條賽道的大門／龍門架／看板架與立體字都載得到，尺寸合理；高畫質場景會用到立體字，低畫質仍用畫布字
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { MODEL_BUILT_WIDTH, SCENE_LOW, loadHomeModels, loadPilotModels, loadSceneryModels, lowFiles, pilotModelsError, sceneryKit } from '../../public/games/kart/scenery-models.js';
import { AD_TEXT, GATE_TEXT, LONG, UPRIGHT, signChars } from '../../public/games/kart/sign-text.js';
import { STROKES } from '../../public/games/kart/strokes-data.js';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { trackDistance } from '../../public/games/kart/terrain.js';
import { createKartScene } from '../../public/games/kart/scene3d.js';
import { useKitSource } from '../../public/games/kart/night-market.js';

test('海灣的八個模型都載得到，房子面數有節制', async () => {
  await loadSceneryModels();
  for (const name of ['villa0', 'villa1', 'villa2', 'shop', 'parasol', 'pier', 'lighthouse', 'monastery']) {
    const kit = sceneryKit(THREE, name);
    assert.ok(kit, `少了 ${name}`);
    let triangles = 0;
    for (const g of Object.values(kit.geometries())) {
      triangles += g.index.count / 3;
      assert.ok(g.attributes.position.array.every(Number.isFinite));
      assert.equal(g.attributes.color.count, g.attributes.position.count);
    }
    assert.ok(triangles > 500, `${name} 太少：${triangles}`);
    // 房子重畫後改用 house_kit 的擬真版：需求方同意大量複製的房子上限從 7,000 提高到每棟 24,000 面，
    // 只給離路最近的幾棟用（themes.js 的 FINE_HOMES），其餘用 -low 版；合計上限另外在 house-materials.test.js 檢查
    if (name.startsWith('villa')) assert.ok(triangles <= 24000, `${name} 會大量複製，太多：${triangles}`);
  }
});

test('零件庫外層每次給新的、幾何共用；沒有的名稱回傳 null', () => {
  const a = sceneryKit(THREE, 'villa0');
  const b = sceneryKit(THREE, 'villa0');
  assert.notEqual(a, b);
  assert.equal(a.geometries(), b.geometries());
  assert.equal(sceneryKit(THREE, '不存在'), null);
});

test('五條賽道的大門、龍門架、看板架都有，大門與龍門架的梁不擋車、柱子在路面外', async () => {
  await loadSceneryModels();
  for (const track of TRACKS) {
    const theme = track.theme.deco;
    const half = track.width / 2;
    for (const part of ['gate', 'gantry', 'board']) assert.ok(sceneryKit(THREE, `${part}-${theme}`), `少了 ${part}-${theme}`);
    // 遊戲端把整座門等比放大到新路寬（themes.js、scenery.js），這裡驗放大後的尺寸
    const old = MODEL_BUILT_WIDTH[theme] / 2;
    for (const [part, k] of [['gate', (half + 36) / (old + 36)], ['gantry', (half + 37) / (old + 37)]]) {
      for (const g of Object.values(sceneryKit(THREE, `${part}-${theme}`).geometries())) {
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
          // 整個路面寬（兩根柱子以內）不可以有低於 130 的東西
          if (Math.abs(p.getZ(i) * k) < half) assert.ok(p.getY(i) * k > 130, `${part}-${theme} 在路面上方 ${(p.getY(i) * k).toFixed(0)} 有東西`);
        }
      }
    }
  }
});

test('天燈山城的牌樓：近看版 5 萬面以內、遠處省面版 1 萬以內，石雕柱座在柱子中心 -12～+14 之內，路中間 |z| < 90 沒有低於 80 的零件', async () => {
  await loadSceneryModels();
  const track = TRACKS.find((t) => t.theme.deco === 'lantern');
  const foot = MODEL_BUILT_WIDTH[track.theme.deco] / 2 + 36; // 模型照舊路寬做，themes.js buildGates 再整座等比放大
  for (const [name, limit] of [['gate-lantern', 50000], ['gate-lantern-far', 10000]]) {
    let triangles = 0;
    for (const g of Object.values(sceneryKit(THREE, name).geometries())) {
      triangles += g.index.count / 3;
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i);
        const z = Math.abs(p.getZ(i));
        if (z < 90) assert.ok(y > 80, `${name} 路中間 ${y.toFixed(0)} 有零件`);
        if (y < 24) assert.ok(z >= foot - 12 && z <= foot + 14, `${name} 柱座超出範圍：${z.toFixed(1)}`);
      }
    }
    assert.ok(triangles > limit / 10 && triangles <= limit, `${name} 面數 ${triangles}`);
  }
  // 遠處省面版只用兩種材質（少畫幾次）
  assert.deepEqual(Object.keys(sceneryKit(THREE, 'gate-lantern-far').geometries()).sort(), ['painted', 'tile']);
});

test('牌樓浮雕圖集：遊戲端的區塊表和產生圖集的腳本一致，貼片不擋路、雀替讓開梁下燈籠', async () => {
  const tool = await import('../../tools/textures/relief.mjs');
  const look = await import('../../public/games/kart/gate-look.js');
  assert.deepEqual(look.RELIEF_SIZE, [tool.W, tool.H]);
  for (const [k, r] of Object.entries(look.RELIEF)) {
    const t = tool.RELIEF[k];
    assert.deepEqual([r.x, r.y, r.w, r.h], [t.x, t.y, t.w, t.h], k);
  }
  const foot = TRACKS.find((t) => t.theme.deco === 'lantern').width / 2 + 36;
  for (const q of look.reliefQuads(foot)) {
    if (Math.min(Math.abs(q.z0), Math.abs(q.z1)) < 90 || Math.sign(q.z0) !== Math.sign(q.z1)) assert.ok(q.y0 > 80, `${q.region} 擋到路面`);
    // 梁下燈籠兩端在 ±(foot - 34)，半徑約 4.7
    if (q.region === 'queti') assert.ok(Math.min(Math.abs(q.z0), Math.abs(q.z1)) > foot - 34 + 4.7);
  }
});

test('每個大門名稱、每個廣告都有立體字模型，字都在路面上方 80 以上', async () => {
  await loadSceneryModels();
  for (const deco of ['water', 'trees', 'neon', 'lantern', 'valley']) {
    const names = [
      ...GATE_TEXT[deco].map((_, i) => `gatetext-${deco}-${i}`),
      ...AD_TEXT[deco].map((_, k) => `ad-${deco}-${k}`),
    ];
    for (const name of names) assert.ok(sceneryKit(THREE, name), `少了 ${name}`);
    for (let i = 0; i < GATE_TEXT[deco].length; i++) {
      const name = `gatetext-${deco}-${i}`;
      for (const g of Object.values(sceneryKit(THREE, name).geometries())) {
        const p = g.attributes.position;
        for (let v = 0; v < p.count; v++) assert.ok(p.getY(v) > 80, `${name} 在 ${p.getY(v).toFixed(0)}`);
      }
    }
  }
});

test('高、中畫質場景的大門用立體字，低畫質（手機）仍用畫布字', async (t) => {
  // 驗的是舊場景：這項測試期間讓夜市與海盜港模型載不到（卡通風不生效），測完還原，不影響同檔案的其他測試
  useKitSource(() => null);
  t.after(() => useKitSource(null));
  await loadSceneryModels();
  const P = [{ id: 1, name: 'P1', color: '#ff0000' }];
  const track = TRACKS[0];
  const count = (quality) => {
    const { scene } = createKartScene(THREE, { track, players: P, quality });
    let gates = 0;
    let letters = 0;
    scene.traverse((o) => {
      if (o.name === 'gate') {
        gates++;
        if (o.children.some((c) => c.name === 'gate-text')) letters++;
      }
    });
    return { gates, letters };
  };
  for (const quality of ['high', 'mid']) {
    const { gates, letters } = count(quality);
    assert.ok(gates > 0);
    assert.equal(letters, gates, quality);
  }
  assert.equal(count('low').letters, 0);
});

test('天燈山城的八個模型都載得到，老街房屋面數有節制', async () => {
  await loadSceneryModels();
  for (const name of ['oldhouse0', 'oldhouse1', 'oldhouse2', 'temple', 'pagoda', 'pavilion', 'stone-lantern', 'lantern-pole']) {
    const kit = sceneryKit(THREE, name);
    assert.ok(kit, `少了 ${name}`);
    let triangles = 0;
    for (const g of Object.values(kit.geometries())) {
      triangles += g.index.count / 3;
      assert.ok(g.attributes.position.array.every(Number.isFinite));
    }
    // 老街房屋重畫成 house_kit 擬真版後，上限照「房子重新畫」的規格改成每棟 24,000 面（和海灣一樣），
    // 精緻版只給離路最近的 FINE_OLDHOUSES 棟用，其餘是 500～900 面的 -low 版（house-materials.test.js 會檢查合計）
    if (name.startsWith('oldhouse')) {
      assert.ok(triangles > 1500, `${name} 太少：${triangles}`);
      assert.ok(triangles <= 24000, `${name} 會大量複製，太多：${triangles}`);
    }
  }
});

test('天燈山城用高畫質建場景不丟錯，廟、塔、涼亭、老街房屋、石燈籠、燈籠柱都在', async () => {
  await loadSceneryModels();
  useKitSource(() => null); // 驗的是原本的天燈山城（備用路徑）：讓元宵燈會的模型載不到
  const P = [{ id: 1, name: 'P1', color: '#ff0000' }];
  const track = TRACKS.find((t) => t.theme.deco === 'lantern');
  assert.ok(track);
  const { scene } = createKartScene(THREE, { track, players: P, quality: 'high' });
  useKitSource(null);
  const names = new Set();
  scene.traverse((o) => names.add(o.name));
  for (const name of ['temple', 'pagoda', 'pavilion', 'teahouses', 'stone-lanterns', 'poles']) assert.ok(names.has(name), `場景裡少了 ${name}`);
});

test('裂谷峭壁的模組都載得到，沿路複製的模組面數有節制，石拱不超過地標上限', async () => {
  await loadSceneryModels();
  const repeated = ['track-span', 'trestle-top', 'trestle-bay', 'footbridge-plank0', 'footbridge-plank1', 'footbridge-plank2'];
  const all = [...repeated, 'mine-portal', 'tipple', 'headframe', 'ore-cart', 'ore-cart-full', 'camp-tent', 'campfire-ring', 'log-bench', 'canoe', 'camp-gear', 'footbridge-tower', 'rock-arch'];
  for (const name of all) {
    const kit = sceneryKit(THREE, name);
    assert.ok(kit, `少了 ${name}`);
    let triangles = 0;
    for (const g of Object.values(kit.geometries())) {
      triangles += g.index.count / 3;
      assert.ok(g.attributes.position.array.every(Number.isFinite));
    }
    assert.ok(triangles > 90, `${name} 太少：${triangles}`);
    assert.ok(triangles < (repeated.includes(name) ? 14000 : 90000), `${name} 太多：${triangles}`);
  }
  // 帳篷布吃主色、獨木舟船身吃主色
  assert.ok(Object.keys(sceneryKit(THREE, 'camp-tent').geometries()).some((k) => k.endsWith('*')));
  assert.ok(Object.keys(sceneryKit(THREE, 'canoe').geometries()).some((k) => k.endsWith('*')));
  // 木架每節高 12、從頂面往下長，才能一節節疊起來不變形
  for (const g of Object.values(sceneryKit(THREE, 'trestle-bay').geometries())) {
    g.computeBoundingBox();
    assert.ok(g.boundingBox.max.y <= 0.5 && g.boundingBox.min.y >= -12.5, `木架一節的高度不對：${g.boundingBox.min.y}～${g.boundingBox.max.y}`);
  }
});

test('裂谷峭壁高、低畫質都用 Blender 模組（低畫質是 -low 版，面數少很多），兩種都不丟錯', async (t) => {
  // 驗的是舊裂谷：這項測試期間讓礦車遊樂園（與夜市、海盜港）模型載不到（卡通風不生效），測完還原，不影響同檔案的其他測試
  useKitSource(() => null);
  t.after(() => useKitSource(null));
  await loadSceneryModels();
  const P = [{ id: 1, name: 'P1', color: '#ff0000' }];
  const track = TRACKS.find((t) => t.theme.deco === 'valley');
  assert.ok(track);
  const build = (quality) => {
    const { scene } = createKartScene(THREE, { track, players: P, quality });
    const out = new Map();
    scene.traverse((o) => {
      if (o.name) out.set(o.name, out.get(o.name) ?? 0);
      if (!o.geometry) return;
      // 單獨擺的建築是一個群組（名稱在群組上、網格沒有名稱），大量複製的是有名稱的實例網格
      const key = o.name || o.parent?.name;
      const tri = (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
      if (key) out.set(key, (out.get(key) ?? 0) + tri);
    });
    return out;
  };
  const high = build('high');
  for (const name of ['mine-portal', 'tipple', 'headframe', 'rails', 'trestle', 'ore-carts', 'camp', 'canoes', 'campfire', 'footbridge', 'footbridge-planks', 'footbridge-ropes', 'rock-arch', 'waterfall', 'eagles']) assert.ok(high.has(name), `高畫質少了 ${name}`);
  const low = build('low');
  for (const name of ['mine-portal', 'headframe', 'trestle', 'rails', 'camp', 'footbridge', 'rock-arch', 'campfire']) assert.ok(low.has(name), `低畫質少了 ${name}`);
  assert.ok(low.get('mine-portal') < high.get('mine-portal') / 5, '低畫質的坑口要用 -low 版');
});

test('裂谷峭壁的草木避讓：鐵軌、營火、吊橋頭在範圍內，其他賽道一律不避讓', async () => {
  const { valleyKeepOut } = await import('../../public/games/kart/valley.js');
  const { trackInfo } = await import('../../public/games/kart/terrain.js');
  const track = TRACKS.find((t) => t.theme.deco === 'valley');
  const marks = trackInfo(track).landmarks;
  const mine = marks.find((m) => m.type === 'mine');
  const camp = marks.find((m) => m.type === 'camp');
  assert.ok(valleyKeepOut(track, mine.x + 130, mine.y + 24), '鐵軌上應該空出來');
  assert.ok(valleyKeepOut(track, camp.x + 2, camp.y + 10), '營火應該空出來');
  assert.ok(valleyKeepOut(track, 3800, 2200), '吊橋頭應該空出來');
  assert.ok(!valleyKeepOut(track, mine.x + 130, mine.y + 200), '離鐵軌遠的地方照常長草');
  for (const other of TRACKS.filter((t) => t.theme.deco !== 'valley')) assert.ok(!valleyKeepOut(other, mine.x + 130, mine.y + 24));
});

test('峽谷的岩體模組（遠景台地、崖壁段、岩柱）都載得到，面數有節制，崖壁段的原點與尺寸對得上', async () => {
  await loadSceneryModels();
  const mesas = ['mesa-a', 'mesa-b', 'mesa-c', 'mesa-d'];
  const cliffs = ['cliff-a', 'cliff-b', 'cliff-c'];
  const pillars = ['pillar-a', 'pillar-b', 'pillar-c'];
  for (const name of [...mesas, ...cliffs, ...pillars]) {
    const kit = sceneryKit(THREE, name);
    assert.ok(kit, `少了 ${name}`);
    let triangles = 0;
    for (const g of Object.values(kit.geometries())) {
      triangles += g.index.count / 3;
      assert.ok(g.attributes.position.array.every(Number.isFinite));
      assert.equal(g.attributes.color.count, g.attributes.position.count);
    }
    assert.ok(triangles > 200, `${name} 太少：${triangles}`);
    assert.ok(triangles < 14000, `${name} 會沿路大量複製，太多：${triangles}`);
  }
  // 崖壁段分成斷崖、岩階、碎石坡三種材質，遊戲端各貼各的照片材質
  for (const name of cliffs) {
    const keys = Object.keys(sceneryKit(THREE, name).geometries());
    for (const key of ['rock', 'ledge', 'scree']) assert.ok(keys.includes(key), `${name} 少了 ${key}`);
    // 沿本地 x 延伸（名目長 150）、原點在崖腳、高到名目的 200
    for (const g of Object.values(sceneryKit(THREE, name).geometries())) {
      g.computeBoundingBox();
      const b = g.boundingBox;
      assert.ok(b.min.x >= -76 && b.max.x <= 76, `${name} 的長度不對：${b.min.x}～${b.max.x}`);
      assert.ok(b.min.y >= -8 && b.max.y <= 201, `${name} 的高度不對：${b.min.y}～${b.max.y}`);
    }
    // 岩階是破碎不規則的：每一階的厚薄深淺沿著崖壁一直在變，不是一層層等高的方塊疊起來，
    // 所以岩階那一段的頂點高度會散在很多個數值上，而不是集中在十幾條水平線上
    const ledge = sceneryKit(THREE, name).geometries().ledge.attributes.position;
    const levels = new Set();
    for (let i = 0; i < ledge.count; i++) levels.add(Math.round(ledge.getY(i)));
    assert.ok(levels.size > 50, `${name} 的岩階太規則，只有 ${levels.size} 種高度`);
  }
  // 遠景台地的頂面是水平的：最高的一圈頂點高度幾乎一樣
  const top = sceneryKit(THREE, 'mesa-a').geometries().rock.attributes.position;
  let highest = -Infinity;
  for (let i = 0; i < top.count; i++) highest = Math.max(highest, top.getY(i));
  let flat = 0;
  for (let i = 0; i < top.count; i++) if (top.getY(i) > highest - 0.5) flat++;
  assert.ok(flat >= 20, `平頂台地的頂面要水平，只有 ${flat} 個點在頂`);
});

test('峽谷的岩景放進場景：高畫質有遠景台地、崖壁段與岩柱，崖壁段不會擋到路；低畫質不放崖壁段', async (t) => {
  // 驗的是舊裂谷：這項測試期間讓礦車遊樂園（與夜市、海盜港）模型載不到（卡通風不生效），測完還原，不影響同檔案的其他測試
  useKitSource(() => null);
  t.after(() => useKitSource(null));
  await loadSceneryModels();
  const { SHOULDER, trackDistance, trackInfo } = await import('../../public/games/kart/terrain.js');
  const track = TRACKS.find((t) => t.theme.deco === 'valley');
  const build = (quality) => {
    const { scene } = createKartScene(THREE, { track, players: [{ id: 1, name: 'P1', color: '#ff0000' }], quality });
    const found = new Map();
    scene.traverse((o) => o.isInstancedMesh && found.has(o.name) === false && found.set(o.name, o));
    return found;
  };
  const high = build('high');
  for (const name of ['mesas', 'cliff-wall', 'rock-pillar']) assert.ok(high.has(name), `高畫質少了 ${name}`);
  // 崖壁段的原點都在護欄外面，碎石坡才不會鋪到路上
  const { half } = trackInfo(track);
  const m = new THREE.Matrix4();
  const at = new THREE.Vector3();
  const wall = high.get('cliff-wall');
  for (let i = 0; i < wall.count; i++) {
    wall.getMatrixAt(i, m);
    at.setFromMatrixPosition(m);
    assert.ok(trackDistance(track, at.x, at.z).d > half + SHOULDER + 40, `第 ${i} 段崖壁離路太近`);
  }
  assert.ok(!build('low').has('cliff-wall'), '低畫質不放崖壁段');
});

test('峽谷的河：寬到路上看得到，有露出水面的沙洲，水色是藍綠色', async () => {
  const { WATER_LEVEL, naturalHeight, waterLine } = await import('../../public/games/kart/terrain.js');
  const track = TRACKS.find((t) => t.theme.deco === 'valley');
  // 河心往兩側量，半寬要有 180 以上（地圖放大 2 倍後的尺度）
  let width = 0;
  for (let d = 0; d < 800; d += 4) if (waterLine(track, 3920, 2444 + d) > 0) width = d;
  assert.ok(width > 180, `河太窄：半寬 ${width}`);
  // 河面上有一塊塊高過水面的沙洲
  let bars = 0;
  let wet = 0;
  for (let x = 2600; x < 5800; x += 40) {
    for (let y = 2240; y < 2640; y += 20) {
      if (waterLine(track, x, y) < 20) continue;
      if (naturalHeight(track, x, y) > WATER_LEVEL) bars++;
      else wet++;
    }
  }
  assert.ok(bars > 20, `沙洲太少：${bars}`);
  assert.ok(wet > bars * 2, `沙洲太多，河都沒水了：${bars} 對 ${wet}`);
});

test('海灣的海岸模組（海岬、小島、礁石、漂流木）都載得到，面數有節制，名目尺寸對得上', async () => {
  await loadSceneryModels();
  const headlands = ['headland-a', 'headland-b', 'headland-c'];
  const islets = ['islet-a', 'islet-b', 'islet-c'];
  const reefs = ['reef-a', 'reef-b', 'reef-c'];
  const woods = ['driftwood-a', 'driftwood-b'];
  for (const name of [...headlands, ...islets, ...reefs, ...woods]) {
    const kit = sceneryKit(THREE, name);
    assert.ok(kit, `少了 ${name}`);
    let triangles = 0;
    for (const g of Object.values(kit.geometries())) {
      triangles += g.index.count / 3;
      assert.ok(g.attributes.position.array.every(Number.isFinite));
      assert.equal(g.attributes.color.count, g.attributes.position.count);
    }
    assert.ok(triangles > 150, `${name} 太少：${triangles}`);
    assert.ok(triangles < 14000, `${name} 會沿岸大量複製，太多：${triangles}`);
  }
  // 海岬與小島：岩岸貼照片材質（rock）、土坡本體用頂點色（canopy，樹冠改由遊戲端種卡片樹，
  // 這裡不再放任何樹冠或棕櫚幾何，見 bay-scape.js 的 buildIslandCanopy／buildFarCanopy），
  // 名目半徑 100、水面以上高 100
  for (const name of [...headlands, ...islets]) {
    const geos = sceneryKit(THREE, name).geometries();
    for (const key of ['rock', 'canopy']) assert.ok(geos[key], `${name} 少了 ${key}`);
    assert.ok(!geos.wood, `${name} 不該再有 Blender 棕櫚幾何，樹冠改由遊戲端種卡片樹`);
    for (const g of Object.values(geos)) {
      g.computeBoundingBox();
      const b = g.boundingBox;
      assert.ok(b.min.x >= -190 && b.max.x <= 190, `${name} 的半徑不對：${b.min.x}～${b.max.x}`);
      assert.ok(b.min.y >= -46 && b.max.y <= 152, `${name} 的高度不對：${b.min.y}～${b.max.y}`);
    }
    // 水面以下要有一圈礁盤，島才不會浮在水上
    const rock = geos.rock.attributes.position;
    let under = 0;
    for (let i = 0; i < rock.count; i++) if (rock.getY(i) < -2) under++;
    assert.ok(under > 10, `${name} 水面下沒有礁盤：${under}`);
  }
  for (const name of reefs) assert.ok(sceneryKit(THREE, name).geometries().rock, `${name} 少了岩石`);
  for (const name of woods) assert.ok(sceneryKit(THREE, name).geometries().wood, `${name} 少了木頭`);
});

test('海灣的海岸地景放進場景：海岬在水裡、礁石與漂流木在沙灘上、都不擋路；手機用省面的小島模型', async (t) => {
  // 驗的是舊海灣：這項測試期間讓夜市與海盜港模型載不到（卡通風不生效），測完還原，不影響同檔案的其他測試
  useKitSource(() => null);
  t.after(() => useKitSource(null));
  await loadSceneryModels();
  const { SHOULDER, bayIsles, trackDistance, trackInfo, waterLine } = await import('../../public/games/kart/terrain.js');
  const track = TRACKS.find((t) => t.theme.deco === 'water');
  const build = (quality) => {
    const { scene } = createKartScene(THREE, { track, players: [{ id: 1, name: 'P1', color: '#ff0000' }], quality });
    const found = new Map();
    scene.traverse((o) => o.isInstancedMesh && !found.has(o.name) && found.set(o.name, o));
    return found;
  };
  const high = build('high');
  for (const name of ['headland-a', 'islet-a', 'reef-a', 'driftwood-a']) assert.ok(high.has(name), `高畫質少了 ${name}`);
  // 樹冠改用 plants.js 的卡片式植物種在海岬／小島的土坡上（island-canopy 是葉子、island-trunks 是樹幹），
  // 遠處小島則是卡片數少的十字面片 billboard（far-isle-canopy），不再是 Blender 的多面體
  for (const name of ['island-canopy', 'island-trunks', 'far-isle-canopy']) assert.ok(high.has(name), `高畫質少了 ${name}`);
  const { half } = trackInfo(track);
  const m = new THREE.Matrix4();
  const at = new THREE.Vector3();
  // 礁石與漂流木在水線附近，而且都在護欄外面
  for (const name of ['reef-a', 'reef-b', 'reef-c', 'driftwood-a', 'driftwood-b']) {
    const mesh = high.get(name);
    if (!mesh) continue;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      at.setFromMatrixPosition(m);
      assert.ok(trackDistance(track, at.x, at.z).d > half + SHOULDER, `${name} 第 ${i} 個離路太近`);
      const s = waterLine(track, at.x, at.z);
      assert.ok(s > -170 && s < 60, `${name} 第 ${i} 個不在水線附近：${s}`);
    }
  }
  // 海岬都在水裡、離路夠遠，而且和地形算出來的那一份是同一組位置
  const isles = bayIsles(track);
  assert.ok(isles.length >= 4, `海岬太少：${isles.length}`);
  for (const m2 of isles) {
    assert.ok(waterLine(track, m2.x, m2.y) > m2.r, '海岬要整座在水裡');
    assert.ok(trackDistance(track, m2.x, m2.y).d > half + 400, '海岬離路太近');
  }
  assert.equal(bayIsles(track), isles, '同一條賽道要回傳同一份（有快取）');
  // 樹冠（island-canopy）要黏在海岬／小島本體附近的上空，不是散落在水面上
  const canopy = high.get('island-canopy');
  for (let i = 0; i < canopy.count; i++) {
    canopy.getMatrixAt(i, m);
    at.setFromMatrixPosition(m);
    const near = isles.some((m2) => Math.hypot(m2.x - at.x, m2.y - at.z) < m2.r * 1.05);
    assert.ok(near, `island-canopy 第 ${i} 個不在任何海岬附近`);
  }
  // 手機改用面數只有三分之一的小島模型當海岬
  const low = build('low');
  assert.ok(!low.has('headland-a'), '手機不該用精緻海岬');
  assert.ok(low.has('islet-a'), '手機仍要有島');
  assert.ok(low.has('island-canopy'), '手機仍要有樹冠，只是比較稀疏簡化');
});

test('海灣的海與沙灘：水色由淺到深分三段、岸邊翻白浪，沙灘有一條濕沙帶', async (t) => {
  // 驗的是舊海灣：這項測試期間讓夜市與海盜港模型載不到（卡通風不生效），測完還原，不影響同檔案的其他測試
  useKitSource(() => null);
  t.after(() => useKitSource(null));
  const { GROUND_RECIPES } = await import('../../public/games/kart/photo-materials.js');
  const track = TRACKS.find((t) => t.theme.deco === 'water');
  const { scene } = createKartScene(THREE, { track, players: [{ id: 1, name: 'P1', color: '#ff0000' }], quality: 'high' });
  let water = null;
  scene.traverse((o) => { if (o.name === 'water') water = o; });
  assert.ok(water, '少了水面');
  const u = water.material.uniforms;
  // 淺灘偏綠、深海偏藍，而且越深越暗
  const [sh, mid, deep] = [u.uShallow.value, u.uMid.value, u.uDeep.value];
  assert.ok(sh.g > sh.b && deep.b > deep.g, '淺灘要偏綠、深海要偏藍');
  assert.ok(sh.g > mid.g && mid.g > deep.g, '三段要由亮到暗');
  assert.match(water.material.fragmentShader, /外海的白浪線/, '海灣要有岸邊的白浪線');
  // 濕沙帶：配方裡有第六層，而且範圍在水面上
  const wet = GROUND_RECIPES.water.wet;
  assert.ok(wet, '海灣的配方要有濕沙帶');
  assert.ok(wet.span[0] < wet.span[1] && wet.span[1] <= 0);
});

test('森林S彎的建築模型都載得到，小木屋面數有節制，吊橋塔不擋路中間', async () => {
  await loadSceneryModels();
  const names = ['cabin0', 'cabin1', 'cabin2', 'lookout', 'tent', 'mill', 'waterwheel', 'boardwalk', 'boardwalk-b', 'bridgetower-trees'];
  for (const name of names) {
    const kit = sceneryKit(THREE, name);
    assert.ok(kit, `少了 ${name}`);
    let triangles = 0;
    for (const g of Object.values(kit.geometries())) {
      triangles += g.index.count / 3;
      assert.ok(g.attributes.position.array.every(Number.isFinite));
    }
    assert.ok(triangles > 500, `${name} 太少：${triangles}`);
    if (name.startsWith('cabin')) assert.ok(triangles <= 24000, `${name} 會大量複製，太多：${triangles}`);
    assert.ok(triangles < 90000, `${name} 單一地標太多：${triangles}`);
  }
  // 吊橋塔：橋面（y = 0）以上，整個路面寬（|z| 小於半寬）高 80 以下不可以有零件，高度也不超過原本的塔太多
  const half = TRACKS.find((t) => t.theme.deco === 'trees').width / 2;
  for (const g of Object.values(sceneryKit(THREE, 'bridgetower-trees').geometries())) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) if (Math.abs(p.getZ(i)) < half) assert.ok(p.getY(i) > 80, `塔在路面上方 y = ${p.getY(i).toFixed(0)}`);
  }
});

test('森林S彎用高畫質建場景不丟錯，小木屋、瞭望樹屋、帳篷、磨坊、水車、木棧道、吊橋塔都在', async (t) => {
  // 驗的是舊森林：這項測試期間讓夜市、海盜港與精靈村模型載不到（卡通風不生效），測完還原，不影響同檔案的其他測試
  useKitSource(() => null);
  t.after(() => useKitSource(null));
  await loadSceneryModels();
  const P = [{ id: 1, name: 'P1', color: '#ff0000' }];
  const track = TRACKS.find((t) => t.theme.deco === 'trees');
  assert.ok(track);
  const { scene } = createKartScene(THREE, { track, players: P, quality: 'high' });
  const names = new Set();
  scene.traverse((o) => names.add(o.name));
  for (const name of ['cabin', 'cabins', 'tent', 'lookout', 'watermill', 'waterwheel', 'boardwalk', 'bridge-tower', 'suspension']) assert.ok(names.has(name), `場景裡少了 ${name}`);
  // 低畫質（手機）仍用程式版：沒有橋塔模型
  const low = new Set();
  createKartScene(THREE, { track, players: P, quality: 'low' }).scene.traverse((o) => low.add(o.name));
  assert.ok(!low.has('bridge-tower'));
  assert.ok(low.has('boardwalk') && low.has('watermill'));
});

test('霓虹高架每個直式、橫式招牌和停車場、音樂廳、車站名牌都有立體模型，面數有節制', async () => {
  await loadSceneryModels();
  const names = [...UPRIGHT.map((_, i) => `sign-u${i}`), ...LONG.map((_, i) => `sign-l${i}`), 'sign-park'];
  assert.equal(UPRIGHT.length, 16);
  assert.equal(LONG.length, 32);
  for (const name of [...names, 'hall-name', 'station-name']) {
    const kit = sceneryKit(THREE, name);
    assert.ok(kit, `少了 ${name}`);
    let triangles = 0;
    for (const g of Object.values(kit.geometries())) {
      triangles += g.index.count / 3;
      assert.ok(g.attributes.position.array.every(Number.isFinite));
    }
    assert.ok(triangles > 150, `${name} 太少：${triangles}`);
    assert.ok(triangles <= (names.includes(name) ? 3000 : 90000), `${name} 太多：${triangles}`);
  }
});

test('招牌用到的每個字都有筆畫，strokes-data.js 涵蓋所有用字，而且每一筆都在 0～200 的格子裡', () => {
  const chars = signChars();
  assert.ok(chars.length > 200);
  for (const ch of chars) {
    assert.ok(STROKES[ch], `strokes-data.js 少了「${ch}」，請跑 node tools/blender/stroke-data.js`);
    for (const line of STROKES[ch].split('|')) {
      const pts = line.split(' ').map((p) => p.split(',').map(Number));
      assert.ok(pts.length >= 2, `「${ch}」有一筆只有一個點`);
      for (const [x, y] of pts) assert.ok(x >= 0 && x <= 200 && y >= 0 && y <= 200, `「${ch}」超出格子`);
    }
  }
});

test('霓虹高架高、中畫質用立體招牌（合併成少數幾個網格，中畫質範圍較小）、音樂廳與車站用立體名牌', async (t) => {
  // 驗的是舊城市：這項測試期間讓夜市載不到（整圈卡通風不生效），測完還原，不影響同檔案的夜市測試
  useKitSource(() => null);
  t.after(() => useKitSource(null));
  await loadSceneryModels();
  const P = [{ id: 1, name: 'P1', color: '#ff0000' }];
  const track = TRACKS.find((t) => t.theme.deco === 'neon');
  const look = (quality) => {
    const { scene } = createKartScene(THREE, { track, players: P, quality });
    const found = { signs: 0, triangles: 0, hall: 0, station: 0 };
    scene.traverse((o) => {
      if (o.name === 'hall-name') found.hall++;
      if (o.name === 'station-name') found.station++;
      if (o.isMesh && o.parent?.name === 'shop-signs-3d') {
        found.signs++;
        found.triangles += o.geometry.index.count / 3;
      }
    });
    return found;
  };
  const high = look('high');
  assert.ok(high.signs > 0 && high.signs <= 8, `立體招牌的繪製次數：${high.signs}`);
  // 「巨人的夜市」（取樣點 950～1300）兩旁的房子連同 88 塊招牌都拿掉了，剩 41 塊、約 47,000 面
  assert.ok(high.triangles > 40000 && high.triangles < 350000, `立體招牌的三角形：${high.triangles}`);
  assert.equal(high.hall, 1);
  assert.equal(high.station, 2);
  const mid = look('mid');
  assert.ok(mid.signs > 0 && mid.triangles < high.triangles, `中畫質的立體招牌：${mid.triangles}`);
});

test('霓虹高架的四個地標（摩天輪、音樂廳、電視塔、捷運）都有 Blender 模型，面數在上限內', async () => {
  await loadSceneryModels();
  const limits = {
    wheel: 90000, 'wheel-legs': 90000, gondola: 1500, hall: 90000, tower: 90000,
    'metro-station': 90000, 'metro-pier': 3500, 'metro-beam': 3500, 'metro-car-head': 3500, 'metro-car': 3500,
  };
  for (const [name, max] of Object.entries(limits)) {
    const kit = sceneryKit(THREE, name);
    assert.ok(kit, `少了 ${name}`);
    let triangles = 0;
    for (const g of Object.values(kit.geometries())) {
      triangles += g.index.count / 3;
      assert.ok(g.attributes.position.array.every(Number.isFinite));
    }
    assert.ok(triangles > 150, `${name} 太少：${triangles}`);
    assert.ok(triangles <= max, `${name} 太多：${triangles}`);
  }
  // 吊艙的色帶吃主色，摩天輪有燈條（發光的部分會換色）
  assert.ok(sceneryKit(THREE, 'gondola').geometries()['painted*']);
  assert.ok(sceneryKit(THREE, 'wheel').geometries().glow);
  // 電視塔的天線頂到 844 左右，障礙燈才掛得上去
  let top = 0;
  for (const g of Object.values(sceneryKit(THREE, 'tower').geometries())) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) top = Math.max(top, p.getY(i));
  }
  assert.ok(top > 830 && top < 860, `天線頂 ${top}`);
});

test('霓虹高架高畫質用 Blender 地標，摩天輪會轉、吊艙保持水平；低畫質仍用程式版', async (t) => {
  // 驗的是舊城市：這項測試期間讓夜市載不到（整圈卡通風不生效），測完還原，不影響同檔案的夜市測試
  useKitSource(() => null);
  t.after(() => useKitSource(null));
  await loadSceneryModels();
  const P = [{ id: 1, name: 'P1', color: '#ff0000' }];
  const track = TRACKS.find((t) => t.theme.deco === 'neon');
  const names = (quality) => {
    const world = createKartScene(THREE, { track, players: P, quality });
    const found = new Set();
    world.scene.traverse((o) => found.add(o.name));
    return { found, world };
  };
  const { found, world } = names('high');
  for (const name of ['wheel', 'wheel-frame', 'wheel-legs', 'gondolas', 'concert-hall', 'tower', 'metro-station', 'metro-piers', 'metro-car', 'hall-name', 'station-name']) assert.ok(found.has(name), `場景裡少了 ${name}`);
  let wheel = null;
  world.scene.traverse((o) => {
    if (o.name === 'wheel') wheel = o;
  });
  const cabins = wheel.children.filter((o) => o.name === 'gondolas');
  assert.ok(cabins.length > 0);
  // 建場景時已經跑過一次動畫：吊艙掛在半徑 165 的輪圈上，只有輕微擺動（保持水平）
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const at = new THREE.Vector3();
  for (const i of [0, 5, 13, 27]) {
    cabins[0].getMatrixAt(i, m);
    m.decompose(at, q, new THREE.Vector3());
    assert.ok(Math.abs(new THREE.Euler().setFromQuaternion(q).z) <= 0.041, '吊艙要保持水平');
    assert.ok(Math.abs(Math.hypot(at.x, at.y) - 165) < 0.01);
  }
  const low = names('low').found;
  assert.ok(!low.has('wheel-frame') && !low.has('metro-station') && !low.has('wheel-legs'), '低畫質要用程式版');
  assert.ok(low.has('wheel'));
});

test('大門的字從兩個行車方向讀起來順序都一樣（背面等於正面繞著大門轉半圈）', async () => {
  await loadSceneryModels();
  for (const [name, key] of [['gatetext-neon-0', 'glow'], ['gatetext-trees-0', 'painted'], ['gatetext-lantern-0', 'painted']]) {
    const p = sceneryKit(THREE, name).geometries()[key].attributes.position;
    const cell = (x, y, z) => `${Math.round(x)},${Math.round(y)},${Math.round(z)}`;
    const seen = new Set();
    for (let i = 0; i < p.count; i++) seen.add(cell(p.getX(i), p.getY(i), p.getZ(i)));
    let hit = 0;
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [-p.getX(i), p.getY(i), -p.getZ(i)];
      hit += [-0.3, 0.3].some((a) => [-0.3, 0.3].some((b) => [-0.3, 0.3].some((c) => seen.has(cell(x + a, y + b, z + c))))) ? 1 : 0;
    }
    assert.ok(hit / p.count > 0.97, `${name} 背面的字順序不對：只有 ${Math.round((hit / p.count) * 100)}% 對得上`);
  }
});

test('霓虹高架的外牆細部（陽台、鐵窗、冷氣、曬衣架、水塔）都有 Blender 模型，面數有節制，貼牆的方位對得上', async () => {
  await loadSceneryModels();
  // 這五樣會沿著街整排複製，每個都要壓在 1,500 面以內
  const nominal = { balcony: 30, grille: 30, aircon: 0, laundry: 21, watertank: 0 };
  for (const [name, wide] of Object.entries(nominal)) {
    const kit = sceneryKit(THREE, name);
    assert.ok(kit, `少了 ${name}`);
    let triangles = 0;
    const box = new THREE.Box3();
    for (const g of Object.values(kit.geometries())) {
      triangles += g.index.count / 3;
      assert.ok(g.attributes.position.array.every(Number.isFinite));
      assert.equal(g.attributes.color.count, g.attributes.position.count);
      g.computeBoundingBox();
      box.union(g.boundingBox);
    }
    assert.ok(triangles > 300, `${name} 太少：${triangles}`);
    assert.ok(triangles <= 1500, `${name} 會大量複製，太多：${triangles}`);
    // 牆面在 z = 0、+z 朝街：構件不可以整個穿到牆後面去
    assert.ok(box.max.z > 3, `${name} 沒有往街上長出來`);
    assert.ok(box.min.z > -7, `${name} 有零件穿進牆裡太多：${box.min.z}`);
    // 會照開間寬縮放的，本身要先做成名目寬度，縮放倍率才會接近 1
    if (wide) assert.ok(Math.max(-box.min.x, box.max.x) <= wide * 0.55, `${name} 比名目寬度 ${wide} 還寬：${box.max.x}`);
  }
  // 陽台有混凝土也有金屬（樓板與欄杆分開給材質），曬衣架的衣服是布
  assert.ok(sceneryKit(THREE, 'balcony').geometries().concrete && sceneryKit(THREE, 'balcony').geometries().metal);
  assert.ok(sceneryKit(THREE, 'laundry').geometries().smooth);
});

test('霓虹高架：離賽道近的大樓用 Blender 外牆細部，遠的用程式版，手機完全不用', async (t) => {
  // 驗的是舊城市：這項測試期間讓夜市載不到（整圈卡通風不生效），測完還原，不影響同檔案的夜市測試
  useKitSource(() => null);
  t.after(() => useKitSource(null));
  await loadSceneryModels();
  const P = [{ id: 1, name: 'P1', color: '#ff0000' }];
  const track = TRACKS.find((t) => t.theme.deco === 'neon');
  const meshes = (quality) => {
    const world = createKartScene(THREE, { track, players: P, quality });
    const found = new Map();
    world.scene.traverse((o) => o.name && found.set(o.name, o));
    return found;
  };
  const high = meshes('high');
  for (const name of ['balconies-3d', 'grilles-3d', 'aircon-3d', 'laundry-3d', 'water-tanks-3d']) assert.ok(high.has(name), `高畫質少了 ${name}`);
  // 程式版還留著給遠處用
  for (const name of ['balconies', 'aircon', 'laundry', 'water-tanks']) assert.ok(high.has(name), `高畫質少了程式版的 ${name}`);
  // Blender 版只放最近的那幾個，而且每一個都比最遠的程式版近
  const far = high.get('balconies');
  const near = high.get('balconies-3d');
  assert.ok(near.count <= 180 && near.count > 20, `立體陽台數量不對：${near.count}`);
  assert.ok(far.count > near.count, '遠處的程式版陽台應該比較多');
  const m = new THREE.Matrix4();
  const at = new THREE.Vector3();
  const dist = (mesh, i) => {
    mesh.getMatrixAt(i, m);
    at.setFromMatrixPosition(m);
    return trackDistance(track, at.x, at.z).d;
  };
  let worstNear = 0;
  for (let i = 0; i < near.count; i++) worstNear = Math.max(worstNear, dist(near, i));
  let bestFar = Infinity;
  for (let i = 0; i < far.count; i++) bestFar = Math.min(bestFar, dist(far, i));
  assert.ok(worstNear <= bestFar + 1, `挑近的沒挑對：立體版最遠 ${Math.round(worstNear)}、程式版最近 ${Math.round(bestFar)}`);
  const low = meshes('low');
  for (const name of ['balconies-3d', 'grilles-3d', 'aircon-3d']) assert.ok(!low.has(name), `手機不該有 ${name}`);
  assert.ok(low.has('balconies'));
});

test('道具改版的 Blender 模型：六種道具、能量晶片、道具箱都有精細版與手機版，面數在上限內，座標都是有限數', async () => {
  await loadSceneryModels();
  const fs = await import('node:fs');
  // 精細版的面數上限（道具箱是玻璃體加邊框問號合計）；手機版約精細版的四分之一，金幣與龜殼另有硬上限
  const LIMIT = {
    rocket: 3500, magnet: 3500, turtle: 3000, drum: 3500, drumsticks: 3500, banana: 1500, shield: 3500, coin: 600, star: 600,
    'flytrap-leaves': 2000, 'flytrap-stem': 1000, 'flytrap-head': 600, 'flytrap-top': 3000, 'flytrap-bottom': 3000,
  };
  const LOW = { coin: 120, turtle: 400 };
  const count = (name) => {
    const kit = sceneryKit(THREE, name);
    assert.ok(kit, `少了 ${name}`);
    let triangles = 0;
    for (const g of Object.values(kit.geometries())) {
      triangles += g.index.count / 3;
      assert.ok(g.attributes.position.array.every(Number.isFinite), `${name} 的座標有非有限數`);
      assert.ok(g.attributes.normal.array.every(Number.isFinite), `${name} 的法線有非有限數`);
      assert.equal(g.attributes.color.count, g.attributes.position.count);
    }
    return triangles;
  };
  for (const [part, max] of Object.entries(LIMIT)) {
    const hi = count(`item-${part}`);
    const lo = count(`item-${part}-low`);
    assert.ok(hi > 50 && hi <= max, `item-${part} 面數 ${hi}，上限 ${max}`);
    assert.ok(lo <= Math.max(hi * 0.3, 80), `item-${part}-low 面數 ${lo}，應約為精細版 ${hi} 的四分之一`);
    if (LOW[part]) assert.ok(lo <= LOW[part], `item-${part}-low 面數 ${lo}，上限 ${LOW[part]}`);
  }
  // 食人花整株（底葉、莖、頭座、兩片捕蟲葉）：精細版 9,000、手機版 2,000 面以內
  const plant = (suffix) => ['leaves', 'stem', 'head', 'top', 'bottom'].reduce((sum, p) => sum + count(`item-flytrap-${p}${suffix}`), 0);
  assert.ok(plant('') <= 9000, `食人花 ${plant('')} 面`);
  assert.ok(plant('-low') <= 2000, `食人花手機版 ${plant('-low')} 面`);
  const box = count('item-box') + count('item-box-trim');
  assert.ok(box <= 2500, `道具箱合計 ${box}，上限 2500`);
  assert.ok(count('item-box-low') + count('item-box-trim-low') <= box * 0.3);
  // 玻璃體獨立一個零件、只有 glass 材質，問號和邊框不混進去
  assert.deepEqual(Object.keys(sceneryKit(THREE, 'item-box').geometries()), ['glass']);
  assert.ok(!Object.keys(sceneryKit(THREE, 'item-box-trim').geometries()).includes('glass'));
  const size = fs.statSync(new URL('../../public/games/kart/models/items.bin', import.meta.url)).size;
  assert.ok(size <= 1024 * 1024, `items.bin ${size} 位元組，超過 1 MB`);
});

test('道具模型的大小與原點：金幣直立面朝 ±z、道具箱以中心為原點、其他放在地上', async () => {
  await loadSceneryModels();
  const bounds = (name) => {
    const b = new THREE.Box3();
    for (const g of Object.values(sceneryKit(THREE, name).geometries())) {
      g.computeBoundingBox();
      b.union(g.boundingBox);
    }
    return b;
  };
  for (const suffix of ['', '-low']) {
    const coin = bounds(`item-coin${suffix}`);
    assert.ok(Math.abs(coin.max.y - 8.5) < 0.6 && Math.abs(coin.min.y + 8.5) < 0.6, `item-coin${suffix} 直徑不對`);
    assert.ok(coin.max.z < 2 && coin.min.z > -2, `item-coin${suffix} 應該是薄的、面朝 ±z`);
    const box = bounds(`item-box-trim${suffix}`).union(bounds(`item-box${suffix}`));
    for (const k of ['x', 'y', 'z']) assert.ok(Math.abs(box.max[k] + box.min[k]) < 0.5 && box.max[k] > 12 && box.max[k] < 14, `道具箱${suffix} 的 ${k} 不對`);
    for (const part of ['magnet', 'turtle', 'drum', 'banana', 'shield']) {
      const b = bounds(`item-${part}${suffix}`);
      assert.ok(Math.abs(b.min.y) < 0.5, `item-${part}${suffix} 的底部應該在 y = 0，現在是 ${b.min.y.toFixed(2)}`);
    }
    const turtle = bounds(`item-turtle${suffix}`);
    assert.ok(Math.abs(turtle.max.x - 10) < 1 && Math.abs(turtle.max.z - 8.5) < 1, `item-turtle${suffix} 大小不對`);
    const rocket = bounds(`item-rocket${suffix}`);
    assert.ok(rocket.max.x - rocket.min.x > 24 && rocket.max.x - rocket.min.x < 28, `item-rocket${suffix} 長度不對`);
    // 食人花：莖是沿 +y 的直管（遊戲裡依高度沿曲線變形），捕蟲葉的樞紐在原點、往 +x 長，上片在 y=0 以上、下片在以下（閉合時邊緣在 y=0）
    const stem = bounds(`item-flytrap-stem${suffix}`);
    // 莖沿 +y 長，橫向只有莖本身和兩片小托葉
    assert.ok(Math.abs(stem.min.y) < 0.01 && stem.max.y > 15 && Math.max(stem.max.x, -stem.min.x, stem.max.z, -stem.min.z) < 5, `item-flytrap-stem${suffix} 要是沿 +y 的細長莖`);
    const top = bounds(`item-flytrap-top${suffix}`);
    const bottom = bounds(`item-flytrap-bottom${suffix}`);
    assert.ok(top.min.x > -1 && top.max.x > 10 && top.max.x < 14, `item-flytrap-top${suffix} 往 +x 長`);
    assert.ok(top.max.y > 3 && top.min.y > -2.5 && bottom.min.y < -3 && bottom.max.y < 2.5, '上片朝上、下片朝下（睫毛刺會跨過 y=0 交錯）');
    assert.ok(Math.abs(bounds(`item-flytrap-leaves${suffix}`).min.y) < 0.5, '底葉放在 y = 0');
  }
});

// 師徒四人（models/pilots.bin，tools/blender/pilots.py）：座標和 kart-models.js 的 sitter 一樣（臉朝 +x、頭心約 y=21）
// 樞紐點照 pilots.py 檔頭的零件表；零件存成組裝好的位置，做動畫時繞這些點轉
const SHARED_PIVOTS = {
  body: [-4.2, 9.0, 0],
  head: [-3.1, 16.6, 0],
  'arm-l': [-3.7, 16.0, -4.3],
  'arm-r': [-3.7, 16.0, 4.3],
  eyes: [2.8, 21.2, 0],
  'eyes-dizzy': [2.8, 21.2, 0],
};
// 每個角色的零件、背後的道具（樞紐點是道具的外框中心）、頭往後與往前的範圍（悟空的毛比較長，人臉比豬鼻、雷公嘴平）
const PILOTS = {
  monkey: { name: '孫悟空', pivots: { ...SHARED_PIVOTS, tail: [-7.2, 9.6, 0], staff: [-9.4, 18.0, 0.25] }, prop: 'staff', headBack: -9, headFront: 3.5 },
  pig: { name: '豬八戒', pivots: { ...SHARED_PIVOTS, rake: [-10.03, 20.15, 2.52] }, prop: 'rake', headBack: -8, headFront: 3.5 },
  friar: { name: '沙悟淨', pivots: { ...SHARED_PIVOTS, spade: [-9.7, 18.0, 0.25] }, prop: 'spade', headBack: -8, headFront: 3.0, eyesFront: 1.3 },
  monk: { name: '唐三藏', pivots: { ...SHARED_PIVOTS, khakkhara: [-9.7, 20.0, 2.15] }, prop: 'khakkhara', headBack: -8, headFront: 2.8, eyesFront: 1.3 },
};
const PILOT_KEYS = ['skin', 'fur', 'cloth', 'lacquer', 'gold', 'eye', 'glow'];

function pilotPart(name) {
  const kit = sceneryKit(THREE, name);
  assert.ok(kit, `少了 ${name}`);
  const box = new THREE.Box3();
  const pts = [];
  let triangles = 0;
  for (const [key, g] of Object.entries(kit.geometries())) {
    assert.ok(PILOT_KEYS.includes(key), `${name} 有不認得的材質鍵 ${key}`);
    assert.ok(g.attributes.position.array.every(Number.isFinite), `${name} 的座標有非有限數`);
    assert.ok(g.attributes.normal.array.every(Number.isFinite), `${name} 的法線有非有限數`);
    assert.equal(g.attributes.color.count, g.attributes.position.count);
    triangles += g.index.count / 3;
    g.computeBoundingBox();
    box.union(g.boundingBox);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) pts.push(new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i)));
  }
  return { triangles, box, pts, keys: Object.keys(kit.geometries()) };
}

test('賽車手：零件齊全（精細版與手機版），可以單獨下載', async () => {
  await loadPilotModels();
  assert.equal(pilotModelsError(), null);
  for (const [who, spec] of Object.entries(PILOTS)) {
    for (const part of Object.keys(spec.pivots)) {
      for (const suffix of ['', '-low']) pilotPart(`pilot-${who}-${part}${suffix}`);
    }
    assert.ok(pilotPart(`pilot-${who}-eyes`).keys.includes('glow'), `${spec.name}的眼睛要有高光`);
  }
  // 悟空：頭有金箍，金箍棒有金箍與紅漆
  assert.ok(pilotPart('pilot-monkey-head').keys.includes('gold'));
  assert.deepEqual(pilotPart('pilot-monkey-staff').keys.sort(), ['gold', 'lacquer']);
  // 八戒：頭是粉色皮膚加僧帽，釘耙是木柄加鐵耙頭，身上有念珠
  assert.deepEqual(pilotPart('pilot-pig-head').keys.sort(), ['cloth', 'fur', 'skin']);
  assert.deepEqual(pilotPart('pilot-pig-rake').keys.sort(), ['cloth', 'gold']);
  assert.ok(pilotPart('pilot-pig-body').keys.includes('lacquer'));
  // 悟淨：有鬍子（毛）和念珠，寶杖是紅漆杖身加鐵頭；三藏：毗盧帽有金邊、袈裟有金色格線，錫杖是金色杖頭
  assert.ok(pilotPart('pilot-friar-head').keys.includes('fur'));
  assert.ok(pilotPart('pilot-friar-body').keys.includes('lacquer'));
  assert.deepEqual(pilotPart('pilot-friar-spade').keys.sort(), ['gold', 'lacquer']);
  assert.ok(pilotPart('pilot-monk-head').keys.includes('gold'));
  assert.ok(pilotPart('pilot-monk-body').keys.includes('gold'));
  assert.deepEqual(pilotPart('pilot-monk-khakkhara').keys.sort(), ['gold', 'lacquer']);
});

test('賽車手：每個角色面數在上限內（精細版全身 14,000、手機版 1,600，兩組眼睛都算），檔案 1.5 MB 以內', async () => {
  await loadPilotModels();
  const fs = await import('node:fs');
  for (const [who, spec] of Object.entries(PILOTS)) {
    let high = 0;
    let low = 0;
    for (const part of Object.keys(spec.pivots)) {
      const hi = pilotPart(`pilot-${who}-${part}`).triangles;
      const lo = pilotPart(`pilot-${who}-${part}-low`).triangles;
      assert.ok(hi > 100, `pilot-${who}-${part} 面數太少：${hi}`);
      assert.ok(lo < hi * 0.4, `pilot-${who}-${part}-low 面數 ${lo}，應明顯少於精細版 ${hi}`);
      high += hi;
      low += lo;
    }
    assert.ok(high <= 14000, `${spec.name}精細版合計 ${high}，上限 14,000`);
    assert.ok(low <= 1600, `${spec.name}手機版合計 ${low}，上限 1,600`);
  }
  const size = fs.statSync(new URL('../../public/games/kart/models/pilots.bin', import.meta.url)).size;
  assert.ok(size <= 1.5 * 1024 * 1024, `pilots.bin ${size} 位元組，超過 1.5 MB`);
});

test('賽車手：樞紐點合理、手握方向盤、背後的道具在背後、大小坐得進座艙', async () => {
  await loadPilotModels();
  const near = (pts, p) => Math.min(...pts.map((q) => q.distanceTo(p)));
  for (const [who, spec] of Object.entries(PILOTS)) {
    for (const suffix of ['', '-low']) {
      const tag = `${spec.name}${suffix}`;
      const part = (n) => pilotPart(`pilot-${who}-${n}${suffix}`);
      const pivot = (n) => new THREE.Vector3(...spec.pivots[n]);
      // 頭：脖子的樞紐在頭的下緣附近，頭心約在 y=21.6，臉朝 +x
      const head = part('head');
      assert.ok(Math.abs(head.box.min.y - pivot('head').y) < 1.5, `${tag}頭的下緣 ${head.box.min.y.toFixed(1)} 離脖子樞紐太遠`);
      assert.ok(head.box.max.x > spec.headFront && head.box.min.x < spec.headBack, `${tag}頭前後範圍不對`);
      assert.ok(head.box.max.y > 27 && head.box.max.y < 32, `${tag}頭高度不對：${head.box.max.y.toFixed(1)}`);
      // 身體：骨盆樞紐在身體裡，坐面不低於座椅（y≈7）太多
      const body = part('body');
      assert.ok(body.box.containsPoint(pivot('body')), `${tag}骨盆樞紐不在身體範圍裡`);
      assert.ok(body.box.max.z < 7.5 && body.box.min.z > -7.5, `${tag}身體太寬，座艙放不下`);
      // 手臂：肩膀樞紐貼著手臂，拳頭包住方向盤上的握點 [3.9, 14.6, ±2.9]
      for (const [n, s] of [['arm-l', -1], ['arm-r', 1]]) {
        const arm = part(n);
        assert.ok(near(arm.pts, pivot(n)) < 2.2, `${tag} ${n} 的肩膀樞紐離手臂太遠`);
        const grip = new THREE.Vector3(3.9, 14.6, 2.9 * s);
        assert.ok(arm.box.containsPoint(grip), `${tag} ${n} 的拳頭沒有握在方向盤上`);
        assert.ok(arm.box.max.z * s > 0 && arm.box.min.z * s > 0, `${tag} ${n} 跑到另一邊去了`);
      }
      // 背後的道具（金箍棒、釘耙）：斜揹在背後，外框中心就是樞紐，從椅背上露出來
      const prop = part(spec.prop);
      const mid = prop.box.getCenter(new THREE.Vector3());
      assert.ok(mid.distanceTo(pivot(spec.prop)) < 1, `${tag} ${spec.prop} 的中心 (${mid.x.toFixed(2)}, ${mid.y.toFixed(2)}, ${mid.z.toFixed(2)}) 不在樞紐`);
      assert.ok(prop.box.max.x < -7.5, `${tag} ${spec.prop} 應該在背後`);
      assert.ok(prop.box.max.y - prop.box.min.y > 20, `${tag} ${spec.prop} 太短`);
      // 眼睛：兩隻左右對稱、在臉的正面，睜眼和暈眩眼在同一個位置
      for (const n of ['eyes', 'eyes-dizzy']) {
        const eyes = part(n);
        const c = eyes.box.getCenter(new THREE.Vector3());
        assert.ok(Math.abs(c.z) < 0.3, `${tag} ${n} 左右不對稱`);
        assert.ok(c.distanceTo(pivot(n)) < 1.2, `${tag} ${n} 的中心 (${c.x.toFixed(1)}, ${c.y.toFixed(1)}) 離樞紐太遠`);
        assert.ok(eyes.box.min.x > (spec.eyesFront ?? 1.5), `${tag} ${n} 應該在臉的正面（最後面在 x=${eyes.box.min.x.toFixed(2)}）`);
      }
    }
  }
  // 悟空的尾巴：根部貼著樞紐，往後翹過椅背（座椅背在 x≈-7、頂端 y≈17）
  for (const suffix of ['', '-low']) {
    const tail = pilotPart(`pilot-monkey-tail${suffix}`);
    assert.ok(near(tail.pts, new THREE.Vector3(...PILOTS.monkey.pivots.tail)) < 1.5, `尾巴${suffix}的根部離樞紐太遠`);
    assert.ok(tail.box.max.y > 25 && tail.box.min.x < -11, `尾巴${suffix}沒有從椅背後翹起`);
    // 從車後看，尾巴在頭的高度要擺到頭的旁邊，不可以正好擋在後腦中間（頭心 z=0、半寬約 5.6）
    const high = tail.pts.filter((p) => p.y > 19 && p.y < 25);
    assert.ok(high.length > 0 && high.every((p) => Math.abs(p.z) > 4), `尾巴${suffix}在頭的高度擋在後腦中間`);
  }
  // 拳頭要做得出手指：精細版握點附近的頂點夠多（只有一團拳頭時是 73 到 133 個，做出四指與拇指後是 227 到 280 個），手機版維持很少
  for (const [who] of Object.entries(PILOTS)) {
    for (const [n, s] of [['arm-l', -1], ['arm-r', 1]]) {
      const grip = new THREE.Vector3(3.9, 14.6, 2.9 * s);
      const count = (suffix) => pilotPart(`pilot-${who}-${n}${suffix}`).pts.filter((p) => p.distanceTo(grip) < 1.8).length;
      assert.ok(count('') > 200, `${PILOTS[who].name} ${n} 的拳頭太粗糙（握點附近只有 ${count('')} 個頂點），看不出手指`);
      assert.ok(count('-low') < count('') / 4, `${PILOTS[who].name} ${n}-low 的拳頭應明顯比精細版簡單`);
    }
  }
  // 八戒的釘耙、悟淨的月牙、三藏的錫杖頭都要高過頭頂（三藏是帽頂），從車後看得到
  for (const suffix of ['', '-low']) {
    for (const [who, prop] of [['pig', 'rake'], ['friar', 'spade'], ['monk', 'khakkhara']]) {
      const top = pilotPart(`pilot-${who}-${prop}${suffix}`).box.max.y;
      const head = pilotPart(`pilot-${who}-head${suffix}`).box.max.y;
      assert.ok(top > head + 1.5, `${PILOTS[who].name}${suffix}的${prop}要高過頭頂（${top.toFixed(1)}，頭 ${head.toFixed(1)}）`);
    }
  }
});

// 巨人的夜市（tools/blender/nightmarket.py → models/nightmarket.bin）：八個巨型物件與手機版
test('巨人的夜市：八個物件都有精細版與手機版，只用 paint、glow 兩種材質，面數、檔案大小在上限內', async () => {
  await loadSceneryModels();
  const fs = await import('node:fs');
  const names = ['nm-sign', 'nm-boba', 'nm-goldfish', 'nm-scoop', 'nm-candy', 'nm-ringtoss', 'nm-cart', 'nm-arrow'];
  for (const name of names) {
    for (const [suffix, max] of [['', name === 'nm-sign' ? 25000 : 12000], ['-low', name === 'nm-sign' ? 2500 : 1200]]) {
      const kit = sceneryKit(THREE, name + suffix);
      assert.ok(kit, `少了 ${name}${suffix}`);
      let triangles = 0;
      for (const [key, g] of Object.entries(kit.geometries())) {
        assert.ok(key === 'paint' || key === 'glow', `${name}${suffix} 有不該出現的材質鍵 ${key}`);
        assert.ok(g.attributes.position.array.every(Number.isFinite), `${name}${suffix} 的座標有非有限數`);
        assert.ok(g.attributes.normal.array.every(Number.isFinite), `${name}${suffix} 的法線有非有限數`);
        triangles += g.index.count / 3;
      }
      assert.ok(triangles > 300 && triangles <= max, `${name}${suffix} 面數 ${triangles}，上限 ${max}`);
    }
  }
  const size = fs.statSync(new URL('../../public/games/kart/models/nightmarket.bin', import.meta.url)).size;
  // 主檔只放精細版（八個巨型物件加霓虹高架其餘路段的建築），-low 都在 nightmarket-low.bin
  assert.ok(size <= 1024 * 1024, `nightmarket.bin ${size} 位元組，超過 1 MB`);
});

test('巨人的夜市：大小與原點照規格；招牌下緣在 150 以上、柱子內側淨寬 620；顏色只有六種（加遮蔽變暗）', async () => {
  await loadSceneryModels();
  const box = (name) => {
    const b = new THREE.Box3();
    for (const g of Object.values(sceneryKit(THREE, name).geometries())) {
      g.computeBoundingBox();
      b.union(g.boundingBox);
    }
    return b;
  };
  const near = (v, want, tol, what) => assert.ok(Math.abs(v - want) <= tol, `${what}：${v.toFixed(1)}，應約 ${want}`);
  for (const suffix of ['', '-low']) {
    const boba = box(`nm-boba${suffix}`);
    near(boba.max.y - boba.min.y, 230, 4, '奶茶高度');
    near(boba.min.y, 0, 1, '奶茶底部');
    const fish = box(`nm-goldfish${suffix}`);
    near(fish.max.x - fish.min.x, 190, 8, '金魚長度');
    assert.ok(fish.max.x > 0 && fish.min.x < 0 && Math.abs(fish.min.y + fish.max.y) < 30, '金魚原點在身體中心');
    const scoop = box(`nm-scoop${suffix}`);
    near(scoop.max.x - scoop.min.x, 120, 8, '撈金魚攤直徑');
    near(box(`nm-candy${suffix}`).max.y, 220, 4, '糖葫蘆高度');
    near(box(`nm-ringtoss${suffix}`).max.x - box(`nm-ringtoss${suffix}`).min.x, 130, 4, '套圈圈寬度');
    near(box(`nm-cart${suffix}`).max.x - box(`nm-cart${suffix}`).min.x, 150, 6, '攤車寬度');
    const arrow = box(`nm-arrow${suffix}`);
    near(arrow.max.y - arrow.min.y, 90, 2, '箭頭高度');
    assert.ok(arrow.max.x > 40 && arrow.min.x < -40 && Math.abs(arrow.min.y + arrow.max.y) < 1, '箭頭指向 +x、原點在中心');
    // 招牌（跑道加寬一倍，路寬 480）：柱子之間內側淨寬 620，|x| < 310 沒有低於 150 的東西；柱子往下到 y=-40
    let postInner = Infinity;
    for (const g of Object.values(sceneryKit(THREE, `nm-sign${suffix}`).geometries())) {
      const p = g.attributes.position.array;
      for (let i = 0; i < p.length; i += 3) {
        if (Math.abs(p[i]) < 310) assert.ok(p[i + 1] >= 150, `nm-sign${suffix} 有零件擋到路：(${p[i].toFixed(1)}, ${p[i + 1].toFixed(1)})`);
        if (p[i + 1] < 100) postInner = Math.min(postInner, Math.abs(p[i]));
      }
    }
    assert.ok(postInner >= 310 && postInner <= 316, `nm-sign${suffix} 柱子內側離中央 ${postInner.toFixed(1)}，應約 310`);
    const sign = box(`nm-sign${suffix}`);
    near(sign.max.y, 387, 4, '招牌總高（等比放大 1.6 倍）');
    near(sign.min.y, -40, 2.5, '招牌柱子下端');
    // 箭頭本體是白色發光（遊戲端用 instanceColor 染色）
    const glow = sceneryKit(THREE, `nm-arrow${suffix}`).geometries().glow;
    assert.ok(glow && glow.attributes.color.array.every((v) => v > 0.99), '箭頭本體應該是純白的 glow');
  }
  // 顏色：每個頂點都是六種顏色之一乘上 0.6～1 的遮蔽
  const PALETTE = [0x2a1458, 0x4a22a0, 0xffd21f, 0xff3fa4, 0x25dcff, 0xffffff].map((h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255]);
  const c = new THREE.Color();
  for (const name of ['nm-sign', 'nm-boba', 'nm-goldfish', 'nm-scoop', 'nm-candy', 'nm-ringtoss', 'nm-cart', 'nm-arrow']) {
    for (const g of Object.values(sceneryKit(THREE, name).geometries())) {
      const col = g.attributes.color.array;
      for (let i = 0; i < col.length; i += 3) {
        c.setRGB(col[i], col[i + 1], col[i + 2]);
        c.convertLinearToSRGB();
        const v = [c.r * 255, c.g * 255, c.b * 255];
        const ok = PALETTE.some((p) => {
          const k = Math.max(...v) / Math.max(...p);
          return k >= 0.6 && k <= 1.01 && p.every((x, j) => Math.abs(x * k - v[j]) <= 4);
        });
        assert.ok(ok, `${name} 有調色盤以外的顏色：${v.map((x) => x.toFixed(0)).join(',')}`);
      }
    }
  }
});

// 霓虹高架其餘路段（tools/blender/nightmarket.py）：大樓、小店、拱門、路燈、遠景剪影；-low 另外輸出成 nightmarket-low.bin 給手機
const NEON_REST = {
  // 名稱: [精細版上限, 手機版上限, 寬, 高]
  'nm-steamer': [6000, 700, 200, 375], 'nm-gacha': [6000, 700, 190, 435], 'nm-tv': [6000, 700, 240, 366],
  'nm-shop-a': [4000, 500, 130, 152], 'nm-shop-b': [4000, 500, 132, 172],
  'nm-arch': [3000, 500, 836, 392], 'nm-lamp': [800, 200, 30, 85],
  'nm-sky-a': [400, 400, 176, 454], 'nm-sky-b': [400, 400, 224, 654], 'nm-sky-c': [400, 400, 168, 853],
};
const neonBox = (name) => {
  const b = new THREE.Box3();
  for (const g of Object.values(sceneryKit(THREE, name).geometries())) {
    g.computeBoundingBox();
    b.union(g.boundingBox);
  }
  return b;
};

test('霓虹高架其餘路段：十個零件都有精細版與 -low，只用 paint、glow，面數、大小、原點照介面', async () => {
  await loadSceneryModels();
  for (const [name, [hi, lo, w, h]] of Object.entries(NEON_REST)) {
    for (const [suffix, max] of [['', hi], ['-low', lo]]) {
      const kit = sceneryKit(THREE, name + suffix);
      assert.ok(kit, `少了 ${name}${suffix}`);
      let triangles = 0;
      for (const [key, g] of Object.entries(kit.geometries())) {
        assert.ok(key === 'paint' || key === 'glow', `${name}${suffix} 有不該出現的材質鍵 ${key}`);
        assert.ok(g.attributes.position.array.every(Number.isFinite) && g.attributes.normal.array.every(Number.isFinite), `${name}${suffix} 有非有限數`);
        triangles += g.index.count / 3;
      }
      assert.ok(triangles > 100 && triangles <= max, `${name}${suffix} 面數 ${triangles}，上限 ${max}`);
      const b = neonBox(name + suffix);
      assert.ok(Math.abs(b.max.x - b.min.x - w) <= 12, `${name}${suffix} 寬 ${(b.max.x - b.min.x).toFixed(1)}，應約 ${w}`);
      assert.ok(Math.abs(b.max.y - h) <= 8, `${name}${suffix} 高 ${b.max.y.toFixed(1)}，應約 ${h}`);
      assert.ok(Math.abs(b.max.x + b.min.x) <= 4, `${name}${suffix} 原點要在寬度中央`);
      if (name !== 'nm-arch') assert.ok(Math.abs(b.min.y) <= 2.5, `${name}${suffix} 原點要在底部（${b.min.y.toFixed(1)}）`);
    }
  }
  // 拱門（跑道加寬一倍）：腳往下到 y=-30，沿 z 不厚；內側半寬 300、半圓頂內高至少 200，路面上方沒有東西擋路
  for (const suffix of ['', '-low']) {
    const b = neonBox(`nm-arch${suffix}`);
    assert.ok(Math.abs(b.min.y + 30) <= 2.5 && b.max.z - b.min.z <= 50, `nm-arch${suffix} 腳底 ${b.min.y.toFixed(1)}、厚 ${(b.max.z - b.min.z).toFixed(1)}`);
    for (const g of Object.values(sceneryKit(THREE, `nm-arch${suffix}`).geometries())) {
      const p = g.attributes.position.array;
      for (let i = 0; i < p.length; i += 3) {
        const x = p[i], y = p[i + 1];
        if (y < 0) continue;
        assert.ok(Math.hypot(x, Math.max(y - 22, 0)) >= 299, `nm-arch${suffix} 有東西伸進路面上方：(${x.toFixed(1)}, ${y.toFixed(1)})`);
      }
    }
  }
  // 遠景剪影的 -low 就是同一個
  for (const n of ['nm-sky-a', 'nm-sky-b', 'nm-sky-c']) {
    const a = sceneryKit(THREE, n).geometries(), b = sceneryKit(THREE, `${n}-low`).geometries();
    for (const k of Object.keys(a)) assert.equal(a[k].attributes.position.count, b[k].attributes.position.count, `${n}-low 應該和 ${n} 一樣`);
  }
});

test('霓虹高架其餘路段：顏色只有六種（加遮蔽變暗）', async () => {
  await loadSceneryModels();
  const PALETTE = [0x2a1458, 0x4a22a0, 0xffd21f, 0xff3fa4, 0x25dcff, 0xffffff].map((h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255]);
  const c = new THREE.Color();
  for (const name of Object.keys(NEON_REST)) {
    for (const suffix of ['', '-low']) {
      for (const g of Object.values(sceneryKit(THREE, name + suffix).geometries())) {
        const col = g.attributes.color.array;
        for (let i = 0; i < col.length; i += 3) {
          c.setRGB(col[i], col[i + 1], col[i + 2]);
          c.convertLinearToSRGB();
          const v = [c.r * 255, c.g * 255, c.b * 255];
          const ok = PALETTE.some((p) => {
            const k = Math.max(...v) / Math.max(...p);
            return k >= 0.6 && k <= 1.01 && p.every((x, j) => Math.abs(x * k - v[j]) <= 4);
          });
          assert.ok(ok, `${name}${suffix} 有調色盤以外的顏色：${v.map((x) => x.toFixed(0)).join(',')}`);
        }
      }
    }
  }
});

test('巨人的夜市手機檔：nm-*-low 全在 nightmarket-low.bin（小檔），主檔沒有 -low；手機在霓虹高架會下載它', async () => {
  const fs = await import('node:fs');
  const { gunzipSync } = await import('node:zlib');
  const { parseForged } = await import('../../public/games/kart/forged.js');
  const read = (n) => {
    const b = gunzipSync(fs.readFileSync(new URL(`../../public/games/kart/models/${n}.bin`, import.meta.url)));
    return Object.keys(parseForged(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))).map((k) => k.split('|')[0]);
  };
  const main = new Set(read('nightmarket')), low = new Set(read('nightmarket-low'));
  const all = ['nm-sign', 'nm-boba', 'nm-goldfish', 'nm-scoop', 'nm-candy', 'nm-ringtoss', 'nm-cart', 'nm-arrow', ...Object.keys(NEON_REST)];
  for (const n of all) {
    assert.ok(main.has(n) && !main.has(`${n}-low`), `nightmarket.bin 要有 ${n}、不要有 ${n}-low`);
    assert.ok(low.has(`${n}-low`), `nightmarket-low.bin 少了 ${n}-low`);
  }
  assert.ok([...low].every((n) => n.endsWith('-low')), 'nightmarket-low.bin 只放 -low');
  const size = fs.statSync(new URL('../../public/games/kart/models/nightmarket-low.bin', import.meta.url)).size;
  assert.ok(size <= 200 * 1024, `nightmarket-low.bin ${size} 位元組，手機檔要在 200 KB 以內`);
  // 下載清單：霓虹高架是城市街景的房子加夜市；其他地圖不下載夜市檔
  assert.deepEqual(SCENE_LOW.neon, ['nightmarket-low']);
  assert.deepEqual(lowFiles('neon'), ['cityfront-low', 'nightmarket-low']);
  for (const deco of ['water', 'trees', 'valley', 'lantern', 'nowhere']) assert.ok(!lowFiles(deco).includes('nightmarket-low'), `${deco} 不該下載夜市檔`);
  assert.ok(lowFiles().includes('nightmarket-low'), '電腦版（全部下載）也要有夜市的 -low，低畫質才找得到');
  await loadHomeModels('neon');
  for (const n of all) assert.ok(sceneryKit(THREE, `${n}-low`), `手機在霓虹高架找不到 ${n}-low`);
  const phone = fs.readFileSync(new URL('../../public/games/kart/phone-view.js', import.meta.url), 'utf8');
  assert.match(phone, /loadHomeModels\(track\.theme\.deco\)/, '手機畫面要依這張地圖下載低面數檔');
});

// 熱鬧的海盜港（tools/blender/pirate.py → models/pirate.bin 與 pirate-low.bin）：海灣環道的招牌、拱門、船、小屋、燈塔與碼頭小物
const PIRATE = {
  // 名稱: [精細版上限, 手機版上限, 寬, 高, 原點要不要在寬度中央]
  'pr-sign': [20000, 2400, 828, 401, true], 'pr-wheel-arch': [6000, 800, 718, 480, true], 'pr-ship': [14000, 1400, 450, 426, false],
  'pr-house-a': [5000, 650, 156, 170, true], 'pr-house-b': [5000, 650, 150, 227, true], 'pr-house-c': [5000, 650, 170, 213, true],
  'pr-tower': [6000, 800, 148, 418, true], 'pr-chest': [5000, 650, 119, 113, true], 'pr-barrels': [2500, 350, 116, 84, true],
  'pr-crane': [5000, 650, 207, 255, false], 'pr-dock': [900, 180, 120, 11, true], 'pr-palm': [1800, 280, 159, 182, false],
  'pr-bush': [900, 180, 54, 44, true], 'pr-lamp': [900, 180, 22, 93, true], 'pr-boat': [900, 180, 91, 23, true],
  'pr-buoy': [900, 180, 40, 52, true], 'pr-fish': [900, 180, 68, 21, false], 'pr-isle': [400, 400, 500, 154, true],
};
const PIRATE_PALETTE = [0x1e8fe0, 0x123a7a, 0x2fd0c0, 0xff5a4d, 0xffd23a, 0xffffff, 0xf6d99a, 0xc98345, 0x6e4226, 0x3fbf5a];
const pirateVerts = function* (name) {
  for (const g of Object.values(sceneryKit(THREE, name).geometries())) {
    const p = g.attributes.position.array;
    for (let i = 0; i < p.length; i += 3) yield [p[i], p[i + 1], p[i + 2]];
  }
};

test('海盜港：十八個零件都有精細版與 -low，只用 paint、glow，面數、大小、原點照介面', async () => {
  await loadSceneryModels();
  for (const [name, [hi, lo, w, h, centered]] of Object.entries(PIRATE)) {
    for (const [suffix, max] of [['', hi], ['-low', lo]]) {
      const kit = sceneryKit(THREE, name + suffix);
      assert.ok(kit, `少了 ${name}${suffix}`);
      let triangles = 0;
      for (const [key, g] of Object.entries(kit.geometries())) {
        assert.ok(key === 'paint' || key === 'glow', `${name}${suffix} 有不該出現的材質鍵 ${key}`);
        assert.ok(g.attributes.position.array.every(Number.isFinite) && g.attributes.normal.array.every(Number.isFinite), `${name}${suffix} 有非有限數`);
        triangles += g.index.count / 3;
      }
      assert.ok(triangles > 100 && triangles <= max, `${name}${suffix} 面數 ${triangles}，上限 ${max}`);
      const b = neonBox(name + suffix);
      assert.ok(Math.abs(b.max.x - b.min.x - w) <= 15, `${name}${suffix} 寬 ${(b.max.x - b.min.x).toFixed(1)}，應約 ${w}`);
      assert.ok(Math.abs(b.max.y - h) <= 10, `${name}${suffix} 高 ${b.max.y.toFixed(1)}，應約 ${h}`);
      if (centered) assert.ok(Math.abs(b.max.x + b.min.x) <= 12, `${name}${suffix} 原點要在寬度中央`);
    }
  }
  // 原點：一般零件在底部；招牌柱腳到 y=-40、拱門腳到 y=-30、棧道樁腳到 y=-60、船在水線（水面下去掉）
  const floor = { 'pr-sign': -40, 'pr-wheel-arch': -30, 'pr-dock': -60, 'pr-ship': -15, 'pr-fish': -17 };
  for (const name of Object.keys(PIRATE)) {
    for (const suffix of ['', '-low']) {
      const y = neonBox(name + suffix).min.y;
      assert.ok(Math.abs(y - (floor[name] ?? 0)) <= 10, `${name}${suffix} 最低點 ${y.toFixed(1)}，應約 ${floor[name] ?? 0}`);
    }
  }
  // 棧道面高 y=0（木板頂面），沿 z 長 120 可以接續排
  const dock = neonBox('pr-dock');
  assert.ok(dock.max.z - dock.min.z <= 122, `pr-dock 長 ${(dock.max.z - dock.min.z).toFixed(1)}`);
  // 遠景小島的 -low 就是同一個
  const a = sceneryKit(THREE, 'pr-isle').geometries(), b = sceneryKit(THREE, 'pr-isle-low').geometries();
  for (const k of Object.keys(a)) assert.equal(a[k].attributes.position.count, b[k].attributes.position.count, 'pr-isle-low 應該和 pr-isle 一樣');
});

test('海盜港：跨路的招牌與船舵拱門內側淨寬夠（路寬 510，跑道加寬一倍）', async () => {
  await loadSceneryModels();
  for (const suffix of ['', '-low']) {
    // 招牌：x 在 ±315 以內的東西都要在路面上方 160 以上；柱子內側離中央約 315
    let postInner = Infinity;
    for (const [x, y] of pirateVerts(`pr-sign${suffix}`)) {
      if (Math.abs(x) < 315) assert.ok(y >= 160, `pr-sign${suffix} 有零件擋到路：(${x.toFixed(1)}, ${y.toFixed(1)})`);
      if (y < 150) postInner = Math.min(postInner, Math.abs(x));
    }
    assert.ok(postInner >= 315 && postInner <= 326, `pr-sign${suffix} 柱子內側離中央 ${postInner.toFixed(1)}，應約 315`);
    assert.ok(neonBox(`pr-sign${suffix}`).max.z - neonBox(`pr-sign${suffix}`).min.z <= 64, `pr-sign${suffix} 太厚`);
    // 拱門：內側半寬 300（地面以上離中心 300 以內沒有東西），頂上內高至少 200，沿 z 厚約 40
    let innerTop = Infinity;
    for (const [x, y] of pirateVerts(`pr-wheel-arch${suffix}`)) {
      if (y >= 0) assert.ok(Math.hypot(x, y) >= 298, `pr-wheel-arch${suffix} 有東西伸進路面上方：(${x.toFixed(1)}, ${y.toFixed(1)})`);
      if (Math.abs(x) < 40) innerTop = Math.min(innerTop, y);
    }
    assert.ok(innerTop >= 200, `pr-wheel-arch${suffix} 內高 ${innerTop.toFixed(1)}，至少 200`);
    const ab = neonBox(`pr-wheel-arch${suffix}`);
    assert.ok(ab.max.z - ab.min.z <= 60, `pr-wheel-arch${suffix} 厚 ${(ab.max.z - ab.min.z).toFixed(1)}`);
  }
});

test('海盜港：顏色只在海盜港的十色調色盤內（加遮蔽變暗）', async () => {
  await loadSceneryModels();
  const PALETTE = PIRATE_PALETTE.map((h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255]);
  const c = new THREE.Color();
  for (const name of Object.keys(PIRATE)) {
    for (const suffix of ['', '-low']) {
      for (const g of Object.values(sceneryKit(THREE, name + suffix).geometries())) {
        const col = g.attributes.color.array;
        for (let i = 0; i < col.length; i += 3) {
          c.setRGB(col[i], col[i + 1], col[i + 2]);
          c.convertLinearToSRGB();
          const v = [c.r * 255, c.g * 255, c.b * 255];
          const ok = PALETTE.some((p) => {
            const k = Math.max(...v) / Math.max(...p);
            return k >= 0.6 && k <= 1.01 && p.every((x, j) => Math.abs(x * k - v[j]) <= 4);
          });
          assert.ok(ok, `${name}${suffix} 有調色盤以外的顏色：${v.map((x) => x.toFixed(0)).join(',')}`);
        }
      }
    }
  }
});

test('海盜港手機檔：pr-*-low 全在 pirate-low.bin（小檔），主檔只放精細版；手機在海灣會下載它', async () => {
  const fs = await import('node:fs');
  const { gunzipSync } = await import('node:zlib');
  const { parseForged } = await import('../../public/games/kart/forged.js');
  const read = (n) => {
    const b = gunzipSync(fs.readFileSync(new URL(`../../public/games/kart/models/${n}.bin`, import.meta.url)));
    return Object.keys(parseForged(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))).map((k) => k.split('|')[0]);
  };
  const main = new Set(read('pirate')), low = new Set(read('pirate-low'));
  for (const n of Object.keys(PIRATE)) {
    assert.ok(main.has(n) && !main.has(`${n}-low`), `pirate.bin 要有 ${n}、不要有 ${n}-low`);
    assert.ok(low.has(`${n}-low`) && !low.has(n), `pirate-low.bin 要有 ${n}-low、不要有 ${n}`);
  }
  assert.ok([...main].every((n) => n.startsWith('pr-') && !n.endsWith('-low')), 'pirate.bin 只放 pr-* 精細版');
  assert.ok([...low].every((n) => n.startsWith('pr-') && n.endsWith('-low')), 'pirate-low.bin 只放 pr-*-low');
  const size = (n) => fs.statSync(new URL(`../../public/games/kart/models/${n}.bin`, import.meta.url)).size;
  assert.ok(size('pirate') <= 1.3 * 1024 * 1024, `pirate.bin ${size('pirate')} 位元組，超過 1.3 MB`);
  assert.ok(size('pirate-low') <= 160 * 1024, `pirate-low.bin ${size('pirate-low')} 位元組，手機檔要在 160 KB 以內`);
  // 下載清單：海灣是原本的房子加海盜港；其他地圖不下載海盜港的檔
  assert.deepEqual(SCENE_LOW.water, ['pirate-low']);
  assert.deepEqual(lowFiles('water'), ['bay-low', 'pirate-low']);
  for (const deco of ['neon', 'trees', 'valley', 'lantern', 'nowhere']) assert.ok(!lowFiles(deco).includes('pirate-low'), `${deco} 不該下載海盜港的檔`);
  assert.ok(lowFiles().includes('pirate-low'), '電腦版（全部下載）也要有海盜港的 -low，低畫質才找得到');
  await loadHomeModels('water');
  for (const n of Object.keys(PIRATE)) assert.ok(sceneryKit(THREE, `${n}-low`), `手機在海灣找不到 ${n}-low`);
});

// 會發光的蘑菇精靈村（tools/blender/fairy.py → models/fairy.bin 與 fairy-low.bin）：森林 S 彎的招牌、蘑菇拱門、小屋、樹屋、磨坊、發光蘑菇與林間小物
const FAIRY = {
  // 名稱: [精細版上限, 手機版上限, 寬, 高, 原點要不要在寬度中央]
  'fv-sign': [20000, 2400, 752, 418, true], 'fv-arch': [6000, 800, 784, 400, true], 'fv-tree-house': [12000, 1400, 274, 430, true],
  'fv-house-a': [5000, 650, 177, 160, true], 'fv-house-b': [5000, 650, 150, 212, true], 'fv-house-c': [5000, 650, 178, 195, true],
  'fv-mill': [6000, 800, 148, 277, true], 'fv-mill-blades': [6000, 800, 208, 108, true],
  'fv-shroom-a': [3000, 400, 281, 256, true], 'fv-shroom-b': [1800, 280, 175, 146, true], 'fv-shroom-c': [1800, 280, 84, 70, true],
  'fv-shroom-group': [900, 180, 76, 35, false], 'fv-tree-a': [1800, 280, 196, 241, true], 'fv-tree-b': [1800, 280, 138, 170, true],
  'fv-pine': [1800, 280, 139, 228, true], 'fv-flower': [900, 180, 50, 91, true], 'fv-bush': [900, 180, 58, 44, true],
  'fv-stump': [900, 180, 78, 30, true], 'fv-lamp': [900, 180, 35, 97, true], 'fv-bridge-tower': [6000, 800, 664, 270, true],
  'fv-hill': [400, 400, 650, 183, true],
};
const FAIRY_PALETTE = [0x2fd0b0, 0x46b85a, 0x1f6b52, 0x8a5cf0, 0x3a2470, 0xff8ac0, 0xff9a3c, 0xfff0c8, 0xb9793f, 0x5e3a26, 0xffe66b];
const fairyTris = (name) => Object.values(sceneryKit(THREE, name).geometries()).reduce((n, g) => n + g.index.count / 3, 0);

test('精靈村：二十一個零件都有精細版與 -low，只用 paint、glow，面數、大小、原點照介面', async () => {
  await loadSceneryModels();
  for (const [name, [hi, lo, w, h, centered]] of Object.entries(FAIRY)) {
    for (const [suffix, max] of [['', hi], ['-low', lo]]) {
      const kit = sceneryKit(THREE, name + suffix);
      assert.ok(kit, `少了 ${name}${suffix}`);
      for (const [key, g] of Object.entries(kit.geometries())) {
        assert.ok(key === 'paint' || key === 'glow', `${name}${suffix} 有不該出現的材質鍵 ${key}`);
        assert.ok(g.attributes.position.array.every(Number.isFinite) && g.attributes.normal.array.every(Number.isFinite), `${name}${suffix} 有非有限數`);
      }
      const triangles = fairyTris(name + suffix);
      assert.ok(triangles > 100 && triangles <= max, `${name}${suffix} 面數 ${triangles}，上限 ${max}`);
      const b = neonBox(name + suffix);
      assert.ok(Math.abs(b.max.x - b.min.x - w) <= 15, `${name}${suffix} 寬 ${(b.max.x - b.min.x).toFixed(1)}，應約 ${w}`);
      assert.ok(Math.abs(b.max.y - h) <= 10, `${name}${suffix} 高 ${b.max.y.toFixed(1)}，應約 ${h}`);
      if (centered) assert.ok(Math.abs(b.max.x + b.min.x) <= 12, `${name}${suffix} 原點要在寬度中央`);
    }
  }
  // 磨坊的塔身加葉片合計在 6,000／800 以內
  assert.ok(fairyTris('fv-mill') + fairyTris('fv-mill-blades') <= 6000, '磨坊加葉片超過 6,000 面');
  assert.ok(fairyTris('fv-mill-low') + fairyTris('fv-mill-blades-low') <= 800, '磨坊手機版加葉片超過 800 面');
  // 原點：一般零件在底部；招牌柱腳到 y=-40、拱門腳到 y=-30、吊橋塔腳到 y=-120；磨坊葉片的原點在轉軸中心
  const floor = { 'fv-sign': -40, 'fv-arch': -30, 'fv-bridge-tower': -120 };
  for (const name of Object.keys(FAIRY).filter((n) => n !== 'fv-mill-blades')) {
    for (const suffix of ['', '-low']) {
      const y = neonBox(name + suffix).min.y;
      assert.ok(Math.abs(y - (floor[name] ?? 0)) <= 10, `${name}${suffix} 最低點 ${y.toFixed(1)}，應約 ${floor[name] ?? 0}`);
    }
  }
  for (const suffix of ['', '-low']) {
    const b = neonBox(`fv-mill-blades${suffix}`);
    assert.ok(Math.abs(b.max.y + b.min.y) <= 24 && b.max.z - b.min.z <= 50, `fv-mill-blades${suffix} 原點要在轉軸中心、葉片要薄`);
  }
  // 遠景圓丘的 -low 就是同一個
  const a = sceneryKit(THREE, 'fv-hill').geometries(), b = sceneryKit(THREE, 'fv-hill-low').geometries();
  for (const k of Object.keys(a)) assert.equal(a[k].attributes.position.count, b[k].attributes.position.count, 'fv-hill-low 應該和 fv-hill 一樣');
});

test('精靈村：跨路的招牌、蘑菇拱門與吊橋塔內側淨寬夠（路寬 440、半寬 220）', async () => {
  await loadSceneryModels();
  const verts = function* (name) {
    for (const g of Object.values(sceneryKit(THREE, name).geometries())) {
      const p = g.attributes.position.array;
      for (let i = 0; i < p.length; i += 3) yield [p[i], p[i + 1], p[i + 2]];
    }
  };
  for (const suffix of ['', '-low']) {
    // 招牌：x 在 ±280 以內的東西都在路面上方 160 以上；樹幹柱子內側離中央約 280（內側淨寬 560）
    let inner = Infinity;
    for (const [x, y] of verts(`fv-sign${suffix}`)) {
      if (Math.abs(x) < 280) assert.ok(y >= 160, `fv-sign${suffix} 有零件擋到路：(${x.toFixed(1)}, ${y.toFixed(1)})`);
      if (y < 150) inner = Math.min(inner, Math.abs(x));
    }
    assert.ok(inner >= 280 && inner <= 292, `fv-sign${suffix} 柱子內側離中央 ${inner.toFixed(1)}，應約 280`);
    // 拱門：內側半寬 262、內高至少 190（x 在 ±262 以內的東西都在 190 以上），沿 z 厚約 60
    let archInner = Infinity;
    for (const [x, y] of verts(`fv-arch${suffix}`)) {
      if (Math.abs(x) < 262) assert.ok(y >= 190, `fv-arch${suffix} 有東西伸進路面上方：(${x.toFixed(1)}, ${y.toFixed(1)})`);
      if (y < 150) archInner = Math.min(archInner, Math.abs(x));
    }
    assert.ok(archInner >= 262 && archInner <= 272, `fv-arch${suffix} 柄內側離中央 ${archInner.toFixed(1)}，應約 262`);
    const ab = neonBox(`fv-arch${suffix}`);
    assert.ok(ab.max.z - ab.min.z <= 72, `fv-arch${suffix} 厚 ${(ab.max.z - ab.min.z).toFixed(1)}`);
    // 吊橋塔：兩根樹幹內側離中央 256，橋面以上 x 在 ±256 以內的東西都在 180 以上（掛燈與橫梁）
    let towerInner = Infinity;
    for (const [x, y] of verts(`fv-bridge-tower${suffix}`)) {
      if (Math.abs(x) < 256) assert.ok(y >= 180, `fv-bridge-tower${suffix} 有東西擋到橋面：(${x.toFixed(1)}, ${y.toFixed(1)})`);
      if (y < 150) towerInner = Math.min(towerInner, Math.abs(x));
    }
    assert.ok(towerInner >= 256 && towerInner <= 266, `fv-bridge-tower${suffix} 樹幹內側離中央 ${towerInner.toFixed(1)}，應約 256`);
  }
});

test('精靈村：顏色只在精靈村的十一色調色盤內（加遮蔽變暗）', async () => {
  await loadSceneryModels();
  const PALETTE = FAIRY_PALETTE.map((h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255]);
  const c = new THREE.Color();
  for (const name of Object.keys(FAIRY)) {
    for (const suffix of ['', '-low']) {
      for (const g of Object.values(sceneryKit(THREE, name + suffix).geometries())) {
        const col = g.attributes.color.array;
        for (let i = 0; i < col.length; i += 3) {
          c.setRGB(col[i], col[i + 1], col[i + 2]);
          c.convertLinearToSRGB();
          const v = [c.r * 255, c.g * 255, c.b * 255];
          const ok = PALETTE.some((p) => {
            const k = Math.max(...v) / Math.max(...p);
            return k >= 0.6 && k <= 1.01 && p.every((x, j) => Math.abs(x * k - v[j]) <= 4);
          });
          assert.ok(ok, `${name}${suffix} 有調色盤以外的顏色：${v.map((x) => x.toFixed(0)).join(',')}`);
        }
      }
    }
  }
});

test('精靈村手機檔：fv-*-low 全在 fairy-low.bin（小檔），主檔只放精細版；手機在森林會下載它', async () => {
  const fs = await import('node:fs');
  const { gunzipSync } = await import('node:zlib');
  const { parseForged } = await import('../../public/games/kart/forged.js');
  const read = (n) => {
    const b = gunzipSync(fs.readFileSync(new URL(`../../public/games/kart/models/${n}.bin`, import.meta.url)));
    return Object.keys(parseForged(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))).map((k) => k.split('|')[0]);
  };
  const main = new Set(read('fairy')), low = new Set(read('fairy-low'));
  for (const n of Object.keys(FAIRY)) {
    assert.ok(main.has(n) && !main.has(`${n}-low`), `fairy.bin 要有 ${n}、不要有 ${n}-low`);
    assert.ok(low.has(`${n}-low`) && !low.has(n), `fairy-low.bin 要有 ${n}-low、不要有 ${n}`);
  }
  assert.ok([...main].every((n) => n.startsWith('fv-') && !n.endsWith('-low')), 'fairy.bin 只放 fv-* 精細版');
  assert.ok([...low].every((n) => n.startsWith('fv-') && n.endsWith('-low')), 'fairy-low.bin 只放 fv-*-low');
  const size = (n) => fs.statSync(new URL(`../../public/games/kart/models/${n}.bin`, import.meta.url)).size;
  assert.ok(size('fairy') <= 1.3 * 1024 * 1024, `fairy.bin ${size('fairy')} 位元組，超過 1.3 MB`);
  assert.ok(size('fairy-low') <= 160 * 1024, `fairy-low.bin ${size('fairy-low')} 位元組，手機檔要在 160 KB 以內`);
  // 下載清單：森林是原本的房子加精靈村；其他地圖不下載精靈村的檔
  assert.deepEqual(SCENE_LOW.trees, ['fairy-low']);
  assert.deepEqual(lowFiles('trees'), ['trees-low', 'fairy-low']);
  for (const deco of ['neon', 'water', 'valley', 'lantern', 'nowhere']) assert.ok(!lowFiles(deco).includes('fairy-low'), `${deco} 不該下載精靈村的檔`);
  assert.ok(lowFiles().includes('fairy-low'), '電腦版（全部下載）也要有精靈村的 -low，低畫質才找得到');
  await loadHomeModels('trees');
  for (const n of Object.keys(FAIRY)) assert.ok(sceneryKit(THREE, `${n}-low`), `手機在森林找不到 ${n}-low`);
});

// 礦車遊樂園（tools/blender/mine.py → models/mine.bin 與 mine-low.bin）：裂谷峭壁的跨路大招牌、山洞口拱門、礦車、高架軌道、車站、井架、礦斗摩天輪、小屋、大寶石、岩柱與路邊小物
const MINE = {
  // 名稱: [精細版上限, 手機版上限, 寬, 高, 原點要不要在寬度中央]
  'mn-sign': [20000, 2400, 744, 440, true], 'mn-arch': [5000, 650, 1027, 648, true], 'mn-cart': [2500, 350, 98, 80, true],
  'mn-rail': [700, 140, 120, 0, true], 'mn-trestle': [700, 140, 69, 0, true], 'mn-station': [9000, 1100, 281, 220, true],
  'mn-tower': [9000, 1100, 168, 342, true], 'mn-tower-wheel': [9000, 1100, 101, 51, true],
  'mn-wheel': [9000, 1100, 304, 254, true], 'mn-wheel-ring': [9000, 1100, 360, 180, true], 'mn-wheel-bucket': [700, 140, 62, 5, true],
  'mn-shop-a': [5000, 650, 152, 159, true], 'mn-shop-b': [5000, 650, 160, 194, true],
  'mn-gem-a': [900, 160, 215, 221, true], 'mn-gem-b': [900, 160, 134, 129, true], 'mn-gem-c': [900, 160, 75, 70, true],
  'mn-rock-a': [1800, 260, 300, 420, true], 'mn-rock-b': [1800, 260, 262, 230, true], 'mn-rock-c': [900, 180, 148, 80, true],
  'mn-cactus-a': [900, 180, 107, 151, true], 'mn-cactus-b': [900, 180, 68, 76, true], 'mn-crate': [900, 180, 89, 76, true],
  'mn-lamp': [900, 180, 19, 92, true], 'mn-balloon': [1500, 240, 136, 220, true], 'mn-mesa': [400, 400, 714, 322, true],
};
const MINE_PALETTE = [0xf08a4b, 0xd9583b, 0xffd98a, 0xfff2d0, 0x27b4e8, 0x20386e, 0x35e0d0, 0xa45cf5, 0xff6fae, 0xffcf2e, 0xb8773c, 0x5f3a24, 0x4fb35a];
const mineTris = (name) => Object.values(sceneryKit(THREE, name).geometries()).reduce((n, g) => n + g.index.count / 3, 0);

test('礦車遊樂園：二十五個零件都有精細版與 -low，只用 paint、glow，面數、大小、原點照介面', async () => {
  await loadSceneryModels();
  for (const [name, [hi, lo, w, h, centered]] of Object.entries(MINE)) {
    for (const [suffix, max] of [['', hi], ['-low', lo]]) {
      const kit = sceneryKit(THREE, name + suffix);
      assert.ok(kit, `少了 ${name}${suffix}`);
      for (const [key, g] of Object.entries(kit.geometries())) {
        assert.ok(key === 'paint' || key === 'glow', `${name}${suffix} 有不該出現的材質鍵 ${key}`);
        assert.ok(g.attributes.position.array.every(Number.isFinite) && g.attributes.normal.array.every(Number.isFinite), `${name}${suffix} 有非有限數`);
      }
      const triangles = mineTris(name + suffix);
      assert.ok(triangles > 100 && triangles <= max, `${name}${suffix} 面數 ${triangles}，上限 ${max}`);
      const b = neonBox(name + suffix);
      assert.ok(Math.abs(b.max.x - b.min.x - w) <= 15, `${name}${suffix} 寬 ${(b.max.x - b.min.x).toFixed(1)}，應約 ${w}`);
      assert.ok(Math.abs(b.max.y - h) <= 10, `${name}${suffix} 高 ${b.max.y.toFixed(1)}，應約 ${h}`);
      if (centered) assert.ok(Math.abs(b.max.x + b.min.x) <= 12, `${name}${suffix} 原點要在寬度中央`);
    }
  }
  // 井架加轉輪、摩天輪支架加輪圈各自合計在 9,000／1,100 以內
  for (const [a, b] of [['mn-tower', 'mn-tower-wheel'], ['mn-wheel', 'mn-wheel-ring']]) {
    assert.ok(mineTris(a) + mineTris(b) <= 9000, `${a} 加 ${b} 超過 9,000 面`);
    assert.ok(mineTris(`${a}-low`) + mineTris(`${b}-low`) <= 1100, `${a}-low 加 ${b}-low 超過 1,100 面`);
  }
  // 原點：一般零件在底部；招牌柱腳到 y=-40、拱門腳到 y=-90、遠景平頂山到 y=-60；軌道頂面 y=0、枕木底 -14；支架頂面 0、腳到 -120
  const floor = { 'mn-sign': -40, 'mn-arch': -90, 'mn-mesa': -60, 'mn-rail': -14, 'mn-trestle': -120 };
  for (const name of Object.keys(MINE).filter((n) => !['mn-tower-wheel', 'mn-wheel-ring', 'mn-wheel-bucket'].includes(n))) {
    for (const suffix of ['', '-low']) {
      const y = neonBox(name + suffix).min.y;
      assert.ok(Math.abs(y - (floor[name] ?? 0)) <= 10, `${name}${suffix} 最低點 ${y.toFixed(1)}，應約 ${floor[name] ?? 0}`);
    }
  }
  for (const suffix of ['', '-low']) {
    // 轉輪與輪圈：原點在轉軸中心，在 x、y 平面上
    for (const [name, r, thick] of [['mn-tower-wheel', 51, 20], ['mn-wheel-ring', 180, 100]]) {
      const b = neonBox(name + suffix);
      assert.ok(Math.abs(b.max.y + b.min.y) <= 4 && Math.abs(b.max.x + b.min.x) <= 4, `${name}${suffix} 原點要在轉軸中心`);
      assert.ok(Math.abs(b.max.y - r) <= 6 && b.max.z - b.min.z <= thick, `${name}${suffix} 半徑 ${b.max.y.toFixed(1)}、厚 ${(b.max.z - b.min.z).toFixed(1)}`);
    }
    // 礦斗：原點在掛點，往下垂（約 60 高），夾在輪圈前後兩圈之間（|z| 在 26 以內）
    const k = neonBox(`mn-wheel-bucket${suffix}`);
    assert.ok(k.max.y <= 8 && Math.abs(k.min.y + 64) <= 6, `mn-wheel-bucket${suffix} 要從掛點往下垂：y ${k.min.y.toFixed(1)}～${k.max.y.toFixed(1)}`);
    assert.ok(Math.max(-k.min.z, k.max.z) <= 26, `mn-wheel-bucket${suffix} 太厚，會撞到輪圈`);
  }
  // 遠景平頂山的 -low 就是同一個
  const a = sceneryKit(THREE, 'mn-mesa').geometries(), b = sceneryKit(THREE, 'mn-mesa-low').geometries();
  for (const k of Object.keys(a)) assert.equal(a[k].attributes.position.count, b[k].attributes.position.count, 'mn-mesa-low 應該和 mn-mesa 一樣');
});

test('礦車遊樂園：跨路的招牌與山洞口拱門內側淨寬夠（路寬 476、半寬 238）', async () => {
  await loadSceneryModels();
  const verts = function* (name) {
    for (const g of Object.values(sceneryKit(THREE, name).geometries())) {
      const p = g.attributes.position.array;
      for (let i = 0; i < p.length; i += 3) yield [p[i], p[i + 1], p[i + 2]];
    }
  };
  for (const suffix of ['', '-low']) {
    // 招牌：x 在 ±300 以內的東西都在路面上方 160 以上；木架塔柱內側離中央約 300（內側淨寬 600）
    let inner = Infinity;
    for (const [x, y] of verts(`mn-sign${suffix}`)) {
      if (Math.abs(x) < 300) assert.ok(y >= 160, `mn-sign${suffix} 有零件擋到路：(${x.toFixed(1)}, ${y.toFixed(1)})`);
      if (y < 150) inner = Math.min(inner, Math.abs(x));
    }
    assert.ok(inner >= 300 && inner <= 312, `mn-sign${suffix} 柱子內側離中央 ${inner.toFixed(1)}，應約 300`);
    // 拱門：內側半寬 282、內高至少 200（x 在 ±282 以內的東西都在 200 以上）；岩頂（開口上方）至少厚 130、岩腳至少寬 110
    let archInner = Infinity, top = -Infinity, outer = 0;
    for (const [x, y] of verts(`mn-arch${suffix}`)) {
      if (Math.abs(x) < 282) assert.ok(y >= 200, `mn-arch${suffix} 有東西伸進路面上方：(${x.toFixed(1)}, ${y.toFixed(1)})`);
      if (y < 150) {
        archInner = Math.min(archInner, Math.abs(x));
        outer = Math.max(outer, Math.abs(x));
      }
      if (Math.abs(x) < 40) top = Math.max(top, y);
    }
    assert.ok(archInner >= 282 && archInner <= 292, `mn-arch${suffix} 內側離中央 ${archInner.toFixed(1)}，應約 282`);
    assert.ok(outer - archInner >= 110, `mn-arch${suffix} 岩腳寬 ${(outer - archInner).toFixed(1)}，至少 110`);
    assert.ok(top - 224 >= 130, `mn-arch${suffix} 岩頂厚 ${(top - 224).toFixed(1)}，至少 130`);
    const ab = neonBox(`mn-arch${suffix}`);
    assert.ok(ab.max.z - ab.min.z <= 120, `mn-arch${suffix} 厚 ${(ab.max.z - ab.min.z).toFixed(1)}`);
  }
});

test('礦車遊樂園：顏色只在礦車遊樂園的十三色調色盤內（加遮蔽變暗）；礦斗主體是白色，給遊戲端染色', async () => {
  await loadSceneryModels();
  const toRGB = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
  const c = new THREE.Color();
  for (const name of Object.keys(MINE)) {
    const PALETTE = (name === 'mn-wheel-bucket' ? [...MINE_PALETTE, 0xffffff] : MINE_PALETTE).map(toRGB);
    for (const suffix of ['', '-low']) {
      let white = 0;
      for (const g of Object.values(sceneryKit(THREE, name + suffix).geometries())) {
        const col = g.attributes.color.array;
        for (let i = 0; i < col.length; i += 3) {
          c.setRGB(col[i], col[i + 1], col[i + 2]);
          c.convertLinearToSRGB();
          const v = [c.r * 255, c.g * 255, c.b * 255];
          const ok = PALETTE.some((p) => {
            const k = Math.max(...v) / Math.max(...p);
            return k >= 0.6 && k <= 1.01 && p.every((x, j) => Math.abs(x * k - v[j]) <= 4);
          });
          assert.ok(ok, `${name}${suffix} 有調色盤以外的顏色：${v.map((x) => x.toFixed(0)).join(',')}`);
          if (Math.min(...v) >= 150 && Math.max(...v) - Math.min(...v) <= 4) white++;
        }
      }
      if (name === 'mn-wheel-bucket') assert.ok(white > 30, `mn-wheel-bucket${suffix} 主體要是白色`);
    }
  }
});

test('礦車遊樂園手機檔：mn-*-low 全在 mine-low.bin（小檔），主檔只放精細版；手機在裂谷會下載它', async () => {
  const fs = await import('node:fs');
  const { gunzipSync } = await import('node:zlib');
  const { parseForged } = await import('../../public/games/kart/forged.js');
  const read = (n) => {
    const b = gunzipSync(fs.readFileSync(new URL(`../../public/games/kart/models/${n}.bin`, import.meta.url)));
    return Object.keys(parseForged(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))).map((k) => k.split('|')[0]);
  };
  const main = new Set(read('mine')), low = new Set(read('mine-low'));
  for (const n of Object.keys(MINE)) {
    assert.ok(main.has(n) && !main.has(`${n}-low`), `mine.bin 要有 ${n}、不要有 ${n}-low`);
    assert.ok(low.has(`${n}-low`) && !low.has(n), `mine-low.bin 要有 ${n}-low、不要有 ${n}`);
  }
  assert.ok([...main].every((n) => n.startsWith('mn-') && !n.endsWith('-low')), 'mine.bin 只放 mn-* 精細版');
  assert.ok([...low].every((n) => n.startsWith('mn-') && n.endsWith('-low')), 'mine-low.bin 只放 mn-*-low');
  const size = (n) => fs.statSync(new URL(`../../public/games/kart/models/${n}.bin`, import.meta.url)).size;
  assert.ok(size('mine') <= 1.3 * 1024 * 1024, `mine.bin ${size('mine')} 位元組，超過 1.3 MB`);
  assert.ok(size('mine-low') <= 160 * 1024, `mine-low.bin ${size('mine-low')} 位元組，手機檔要在 160 KB 以內`);
  // 下載清單：裂谷是原本的房子加礦車遊樂園；其他地圖不下載礦車遊樂園的檔
  assert.deepEqual(SCENE_LOW.valley, ['mine-low']);
  assert.deepEqual(lowFiles('valley'), ['valley-low', 'mine-low']);
  for (const deco of ['neon', 'water', 'trees', 'lantern', 'nowhere']) assert.ok(!lowFiles(deco).includes('mine-low'), `${deco} 不該下載礦車遊樂園的檔`);
  assert.ok(lowFiles().includes('mine-low'), '電腦版（全部下載）也要有礦車遊樂園的 -low，低畫質才找得到');
  await loadHomeModels('valley');
  for (const n of Object.keys(MINE)) assert.ok(sceneryKit(THREE, `${n}-low`), `手機在裂谷找不到 ${n}-low`);
});

// 元宵燈會（tools/blender/festival.py → models/festival.bin 與 festival-low.bin）：天燈山城的跨路大招牌、花燈拱門、山城老屋、小廟、五層圓塔、
// 動物花燈（兔子、鯉魚、盤起來的胖龍）、大燈籠、燈籠串、蓮花燈、天燈、燈會小攤、大鼓、樹、灌木、路燈籠柱、矮圍牆、遠景圓山
const FESTIVAL = {
  // 名稱: [精細版上限, 手機版上限, 寬, 高, 原點要不要在寬度中央]
  'lf-sign': [20000, 2400, 842, 486, true], 'lf-arch': [6000, 950, 664, 399, true],
  'lf-house-a': [6000, 650, 180, 201, true], 'lf-house-b': [6000, 650, 205, 265, true], 'lf-house-c': [6000, 650, 173, 285, true],
  'lf-temple': [9000, 1100, 333, 273, true], 'lf-pagoda': [9000, 1100, 191, 449, true],
  'lf-beast-rabbit': [6000, 950, 132, 217, true], 'lf-beast-fish': [6000, 950, 267, 200, false], 'lf-beast-dragon': [9000, 1100, 314, 296, true],
  'lf-lantern-big': [1700, 260, 143, 196, true], 'lf-lantern-string': [1700, 260, 162, 1, true], 'lf-lotus': [1700, 260, 106, 55, true],
  'lf-sky': [400, 120, 47, 56, true], 'lf-stall': [3000, 450, 132, 155, true], 'lf-drum': [1700, 260, 128, 121, true],
  'lf-tree-a': [1500, 240, 143, 190, true], 'lf-tree-b': [1500, 240, 136, 171, true], 'lf-bush': [900, 180, 95, 58, true],
  'lf-lamp': [900, 180, 30, 106, true], 'lf-wall': [900, 180, 120, 75, true], 'lf-hill': [500, 500, 756, 300, true],
};
const FESTIVAL_PALETTE = [0xe23b3b, 0xa82436, 0xffc533, 0xfff2d0, 0xff6fa3, 0xffffff, 0x1f3a7a, 0x2f62c9, 0x2bb5a0, 0xff9a3c, 0xa8683a, 0x5b3626, 0x4fae5a];

test('元宵燈會：二十二個零件都有精細版與 -low，只用 paint、glow，面數、大小、原點照介面', async () => {
  await loadSceneryModels();
  await loadHomeModels('lantern');
  for (const [name, [hi, lo, w, h, centered]] of Object.entries(FESTIVAL)) {
    for (const [suffix, max] of [['', hi], ['-low', lo]]) {
      const kit = sceneryKit(THREE, name + suffix);
      assert.ok(kit, `少了 ${name}${suffix}`);
      for (const [key, g] of Object.entries(kit.geometries())) {
        assert.ok(key === 'paint' || key === 'glow', `${name}${suffix} 有不該出現的材質鍵 ${key}`);
        assert.ok(g.attributes.position.array.every(Number.isFinite) && g.attributes.normal.array.every(Number.isFinite), `${name}${suffix} 有非有限數`);
      }
      const triangles = mineTris(name + suffix);
      assert.ok(triangles > 80 && triangles <= max, `${name}${suffix} 面數 ${triangles}，上限 ${max}`);
      const b = neonBox(name + suffix);
      assert.ok(Math.abs(b.max.x - b.min.x - w) <= 15, `${name}${suffix} 寬 ${(b.max.x - b.min.x).toFixed(1)}，應約 ${w}`);
      assert.ok(Math.abs(b.max.y - h) <= 10, `${name}${suffix} 高 ${b.max.y.toFixed(1)}，應約 ${h}`);
      if (centered) assert.ok(Math.abs(b.max.x + b.min.x) <= 24, `${name}${suffix} 原點要在寬度中央`);
    }
  }
  // 原點：一般零件在底部；招牌柱腳到 y=-40、拱門腳到 y=-60；燈籠串掛點在 y=0，燈籠往下垂到約 -54
  const floor = { 'lf-sign': -40, 'lf-arch': -60, 'lf-lantern-string': -54 };
  for (const name of Object.keys(FESTIVAL)) {
    for (const suffix of ['', '-low']) {
      const y = neonBox(name + suffix).min.y;
      assert.ok(Math.abs(y - (floor[name] ?? 0)) <= 10, `${name}${suffix} 最低點 ${y.toFixed(1)}，應約 ${floor[name] ?? 0}`);
    }
  }
  for (const suffix of ['', '-low']) {
    // 燈籠串沿 x 長 160、兩端掛點 y=0 可以接續；矮圍牆沿 x 長 120、兩端切平
    const s = neonBox(`lf-lantern-string${suffix}`);
    assert.ok(Math.abs(s.max.y) <= 2 && Math.abs(s.max.x - 80) <= 3 && Math.abs(s.min.x + 80) <= 3, `lf-lantern-string${suffix} 兩端要在 x=±80、y=0`);
    const wl = neonBox(`lf-wall${suffix}`);
    assert.ok(Math.abs(wl.max.x - 60) <= 0.5 && Math.abs(wl.min.x + 60) <= 0.5, `lf-wall${suffix} 兩端要切在 x=±60`);
    // 盤起來的胖龍：總寬 320 以內、高約 290
    const d = neonBox(`lf-beast-dragon${suffix}`);
    assert.ok(d.max.x - d.min.x <= 320 && Math.abs(d.max.y - 290) <= 12, `lf-beast-dragon${suffix} 寬 ${(d.max.x - d.min.x).toFixed(1)}、高 ${d.max.y.toFixed(1)}`);
  }
  // 遠景圓山的 -low 就是同一個
  const a = sceneryKit(THREE, 'lf-hill').geometries(), b = sceneryKit(THREE, 'lf-hill-low').geometries();
  for (const k of Object.keys(a)) assert.equal(a[k].attributes.position.count, b[k].attributes.position.count, 'lf-hill-low 應該和 lf-hill 一樣');
});

test('元宵燈會：跨路的大招牌與花燈拱門內側淨寬夠（路寬 464、半寬 232，柱子內側離中央至少 268）', async () => {
  await loadSceneryModels();
  await loadHomeModels('lantern');
  const verts = function* (name) {
    for (const g of Object.values(sceneryKit(THREE, name).geometries())) {
      const p = g.attributes.position.array;
      for (let i = 0; i < p.length; i += 3) yield [p[i], p[i + 1], p[i + 2]];
    }
  };
  for (const suffix of ['', '-low']) {
    // 大招牌：x 在 ±300 以內的東西都在路面上方 160 以上；紅柱內側離中央約 304（內側淨寬 600 以上）
    let inner = Infinity;
    for (const [x, y] of verts(`lf-sign${suffix}`)) {
      if (Math.abs(x) < 300) assert.ok(y >= 160, `lf-sign${suffix} 有零件擋到路：(${x.toFixed(1)}, ${y.toFixed(1)})`);
      if (y < 150) inner = Math.min(inner, Math.abs(x));
    }
    assert.ok(inner >= 300 && inner <= 316, `lf-sign${suffix} 柱子內側離中央 ${inner.toFixed(1)}，應約 304`);
    // 花燈拱門：內側半寬約 276（柱腳的座最寬處也在 268 以外）、內高至少 200：路面以上、x 在 ±268 以內的東西都在 200 以上（埋在地下的柱腳不算），
    // 圓拱本身在 ±276 以內也要在 200 以上；沿 z 厚約 60
    let archInner = Infinity;
    for (const [x, y] of verts(`lf-arch${suffix}`)) {
      if ((Math.abs(x) < 268 && y > 0) || (Math.abs(x) < 276 && y > 60)) assert.ok(y >= 200, `lf-arch${suffix} 有東西伸進路面上方：(${x.toFixed(1)}, ${y.toFixed(1)})`);
      if (y > 0 && y < 150) archInner = Math.min(archInner, Math.abs(x));
    }
    assert.ok(archInner >= 268 && archInner <= 290, `lf-arch${suffix} 內側離中央 ${archInner.toFixed(1)}，應約 276`);
    const ab = neonBox(`lf-arch${suffix}`);
    assert.ok(Math.abs(ab.max.z - ab.min.z - 60) <= 16, `lf-arch${suffix} 厚 ${(ab.max.z - ab.min.z).toFixed(1)}，應約 60`);
  }
});

test('元宵燈會：顏色只在元宵燈會的十三色調色盤內（加遮蔽、發光明暗變暗）', async () => {
  await loadSceneryModels();
  await loadHomeModels('lantern');
  const toRGB = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
  const PALETTE = FESTIVAL_PALETTE.map(toRGB);
  const c = new THREE.Color();
  for (const name of Object.keys(FESTIVAL)) {
    for (const suffix of ['', '-low']) {
      for (const g of Object.values(sceneryKit(THREE, name + suffix).geometries())) {
        const col = g.attributes.color.array;
        for (let i = 0; i < col.length; i += 3) {
          c.setRGB(col[i], col[i + 1], col[i + 2]);
          c.convertLinearToSRGB();
          const v = [c.r * 255, c.g * 255, c.b * 255];
          const ok = PALETTE.some((p) => {
            const k = Math.max(...v) / Math.max(...p);
            return k >= 0.5 && k <= 1.01 && p.every((x, j) => Math.abs(x * k - v[j]) <= 4);
          });
          assert.ok(ok, `${name}${suffix} 有調色盤以外的顏色：${v.map((x) => x.toFixed(0)).join(',')}`);
        }
      }
    }
  }
});

test('元宵燈會手機檔：lf-*-low 全在 festival-low.bin（小檔），主檔只放精細版；手機在天燈山城會下載它', async () => {
  const fs = await import('node:fs');
  const { gunzipSync } = await import('node:zlib');
  const { parseForged } = await import('../../public/games/kart/forged.js');
  const read = (n) => {
    const b = gunzipSync(fs.readFileSync(new URL(`../../public/games/kart/models/${n}.bin`, import.meta.url)));
    return Object.keys(parseForged(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))).map((k) => k.split('|')[0]);
  };
  const main = new Set(read('festival')), low = new Set(read('festival-low'));
  for (const n of Object.keys(FESTIVAL)) {
    assert.ok(main.has(n) && !main.has(`${n}-low`), `festival.bin 要有 ${n}、不要有 ${n}-low`);
    assert.ok(low.has(`${n}-low`) && !low.has(n), `festival-low.bin 要有 ${n}-low、不要有 ${n}`);
  }
  assert.ok([...main].every((n) => n.startsWith('lf-') && !n.endsWith('-low')), 'festival.bin 只放 lf-* 精細版');
  assert.ok([...low].every((n) => n.startsWith('lf-') && n.endsWith('-low')), 'festival-low.bin 只放 lf-*-low');
  const size = (n) => fs.statSync(new URL(`../../public/games/kart/models/${n}.bin`, import.meta.url)).size;
  assert.ok(size('festival') <= 1.3 * 1024 * 1024, `festival.bin ${size('festival')} 位元組，超過 1.3 MB`);
  assert.ok(size('festival-low') <= 160 * 1024, `festival-low.bin ${size('festival-low')} 位元組，手機檔要在 160 KB 以內`);
  // 下載清單：天燈山城是原本的房子加元宵燈會；其他地圖不下載元宵燈會的檔
  assert.deepEqual(SCENE_LOW.lantern, ['festival-low']);
  assert.deepEqual(lowFiles('lantern'), ['lantern-low', 'festival-low']);
  for (const deco of ['neon', 'water', 'trees', 'valley', 'nowhere']) assert.ok(!lowFiles(deco).includes('festival-low'), `${deco} 不該下載元宵燈會的檔`);
  assert.ok(lowFiles().includes('festival-low'), '電腦版（全部下載）也要有元宵燈會的 -low，低畫質才找得到');
  await loadHomeModels('lantern');
  for (const n of Object.keys(FESTIVAL)) assert.ok(sceneryKit(THREE, `${n}-low`), `手機在天燈山城找不到 ${n}-low`);
});
