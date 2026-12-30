// 天空、光影變化、後製：純計算的部分（太陽路徑、降級順序、雲雜訊無縫）與 Node 裡建得起來的部分
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { MOOD, MOOD_END } from '../../public/games/kart/looks.js';
import { DAY_SPAN, SHADOW_EVERY, arc, dayPhase, moodAt } from '../../public/games/kart/daylight.js';
import { cloudVolume, tileNoise, useVolumeClouds } from '../../public/games/kart/sky.js';
import { createPost, markReflective } from '../../public/games/kart/post.js';
import { createKartScene, createResolutionTuner, effectLevel, lowestLevel, tuneLevel } from '../../public/games/kart/scene3d.js';

const DECOS = ['water', 'trees', 'valley', 'neon', 'lantern'];
const angle = (a, b) => Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));

test('每種地圖（含峽谷）都有起點和終點的天色', () => {
  for (const deco of DECOS) {
    assert.ok(MOOD[deco], deco);
    assert.ok(MOOD_END[deco], deco);
    for (const key of ['zenith', 'horizon', 'sun', 'sunColor', 'sunPower', 'ambient', 'clouds', 'exposure', 'night', 'rays', 'shade', 'bloom']) {
      assert.ok(MOOD[deco][key] !== undefined, `${deco}.${key}`);
    }
  }
});

test('光影進度：約 4 分鐘走完一段再平順折返，不會跳', () => {
  assert.equal(dayPhase(0), 0);
  assert.ok(Math.abs(dayPhase(DAY_SPAN) - 1) < 1e-9);
  assert.ok(Math.abs(dayPhase(DAY_SPAN * 2)) < 1e-9);
  let max = 0;
  for (let t = 0; t < DAY_SPAN * 5; t += 0.05) max = Math.max(max, Math.abs(dayPhase(t + 0.05) - dayPhase(t)));
  // smoothstep 的最大斜率是 1.5 / 段長
  assert.ok(max < (1.5 / DAY_SPAN) * 0.05 * 1.01, `${max}`);
  // 折返點前後速度趨近 0
  assert.ok(Math.abs(dayPhase(DAY_SPAN + 1) - dayPhase(DAY_SPAN - 1)) < 1e-4);
});

test('大圓弧內插：兩端正確、中途維持單位長度', () => {
  const a = [1, 0, 0];
  const b = [0, 1, 0];
  assert.deepEqual(arc(a, b, 0).map((v) => +v.toFixed(9)), [1, 0, 0]);
  assert.deepEqual(arc(a, b, 1).map((v) => +v.toFixed(9)), [0, 1, 0]);
  const mid = arc(a, b, 0.5);
  assert.ok(Math.abs(Math.hypot(...mid) - 1) < 1e-9);
  assert.ok(Math.abs(mid[0] - mid[1]) < 1e-9);
});

test('太陽路徑連續：每一小步光的方向、顏色、強度都只變一點點', () => {
  for (const deco of DECOS) {
    let prev = moodAt(deco, 0);
    for (let t = 0.1; t < DAY_SPAN * 2.2; t += 0.1) {
      const now = moodAt(deco, t);
      // 太陽和月亮交班時方向轉得比較快，但那時候光很弱，影子幾乎看不到
      const weak = now.power < MOOD[deco].sunPower * 0.35;
      assert.ok(angle(prev.light, now.light) < (weak ? 0.006 : 0.002), `${deco} 光的方向在 ${t} 秒跳了`);
      assert.ok(angle(prev.sun, now.sun) < 0.002, `${deco} 太陽在 ${t} 秒跳了`);
      assert.ok(Math.abs(prev.power - now.power) < 0.01, `${deco} 光的強度在 ${t} 秒跳了`);
      for (const key of ['zenith', 'horizon', 'sunColor']) {
        assert.ok(now[key].every((v, i) => Math.abs(v - prev[key][i]) < 0.002), `${deco}.${key}`);
      }
      assert.ok(now.power >= 0);
      prev = now;
    }
  }
});

test('白天圖往午後走、太陽變低；山城從黃昏到夜；城市一直是夜', () => {
  for (const deco of ['water', 'trees', 'valley']) {
    const a = moodAt(deco, 0);
    const b = moodAt(deco, DAY_SPAN);
    assert.ok(b.sun[1] < a.sun[1], `${deco} 太陽變低`);
    assert.equal(b.night, 0);
  }
  const dusk = moodAt('lantern', 0);
  const night = moodAt('lantern', DAY_SPAN);
  assert.ok(dusk.night < 0.5 && night.night === 1);
  assert.ok(night.sun[1] < 0, '太陽下山');
  assert.ok(night.moon[1] > 0.3, '月亮升起');
  assert.ok(angle(night.light, night.moon) < 1e-6, '入夜後平行光來自月亮');
  for (const t of [0, 100, DAY_SPAN]) assert.equal(moodAt('neon', t).night, 1);
});

test('可重複的梯度雜訊：差一個循環的值完全一樣', () => {
  for (const [x, y, z] of [[0.3, 1.7, 2.2], [3.9, 0.1, 1.5]]) {
    const v = tileNoise(x, y, z, 4, 7);
    assert.ok(Math.abs(v - tileNoise(x + 4, y, z, 4, 7)) < 1e-9);
    assert.ok(Math.abs(v - tileNoise(x, y - 4, z + 8, 4, 7)) < 1e-9);
  }
});

test('體積雲的 3D 雜訊三個方向都無縫：接縫兩邊的差跟一般相鄰格子差不多', () => {
  const size = 24;
  const data = cloudVolume(size);
  assert.equal(data.length, size ** 3 * 2);
  assert.equal(cloudVolume(size), data, '同樣大小只算一次');
  const at = (x, y, z, c) => data[((z * size + y) * size + x) * 2 + c];
  for (const c of [0, 1]) {
    for (const axis of [0, 1, 2]) {
      let seam = 0;
      let inside = 0;
      let count = 0;
      for (let i = 0; i < size; i++) {
        for (let j = 0; j < size; j++) {
          const p = (k) => (axis === 0 ? [k, i, j] : axis === 1 ? [i, k, j] : [i, j, k]);
          seam += Math.abs(at(...p(size - 1), c) - at(...p(0), c));
          inside += Math.abs(at(...p(size / 2 - 1), c) - at(...p(size / 2), c));
          count++;
        }
      }
      assert.ok(seam / count < (inside / count) * 1.6 + 2, `通道 ${c} 方向 ${axis}：接縫 ${seam / count}、內部 ${inside / count}`);
    }
  }
  // 大形狀平均約 0.5，地圖的雲量設定才能沿用
  let sum = 0;
  for (let i = 0; i < data.length; i += 2) sum += data[i];
  assert.ok(Math.abs(sum / (data.length / 2) / 255 - 0.5) < 0.05);
});

test('降級順序：先關 SSR，再降光束和雲，再減反鋸齒，最後才降解析度，最低 0.6', () => {
  const max = 1.5;
  const l0 = effectLevel(0, max);
  assert.deepEqual(l0, { ssr: true, rays: 1, clouds: 1, msaa: 1, ratio: max });
  const l1 = effectLevel(1, max);
  assert.deepEqual(l1, { ssr: false, rays: 1, clouds: 1, msaa: 1, ratio: max });
  const l2 = effectLevel(2, max);
  assert.ok(!l2.ssr && l2.rays < 1 && l2.clouds < 1 && l2.msaa === 1 && l2.ratio === max);
  const l3 = effectLevel(3, max);
  assert.ok(!l3.ssr && l3.rays < 1 && l3.msaa < 1 && l3.ratio === max);
  let last = max;
  for (let level = 4; level <= lowestLevel(max); level++) {
    const r = effectLevel(level, max).ratio;
    assert.ok(r < last);
    last = r;
  }
  assert.equal(last, 0.6);
  assert.equal(effectLevel(lowestLevel(max, 0.5), max, 0.5).ratio, 0.5, '電視可以放寬到 0.5');
});

test('自動降級不會來回跳：剛升級又變慢，下次要等更久才再升', () => {
  const top = lowestLevel(1.5);
  let s = { level: 0, calm: 0, since: 0, wait: 6, rose: false };
  s = tuneLevel(s, 30, top);
  assert.equal(s.level, 1, '慢就馬上降');
  // 很順也要連續兩次、而且離上次變動夠久才升
  s = tuneLevel(s, 10, top);
  assert.equal(s.level, 1);
  for (let i = 0; i < 4; i++) s = tuneLevel(s, 10, top);
  assert.equal(s.level, 0, '順了一段時間才升回來');
  s = tuneLevel(s, 30, top);
  assert.equal(s.level, 1);
  assert.equal(s.wait, 12, '剛升級就變慢：等待加倍');
  // 一直在順和慢之間交替，變動次數有限
  let changes = 0;
  let before = s.level;
  for (let i = 0; i < 200; i++) {
    s = tuneLevel(s, i % 6 < 4 ? 10 : 30, top);
    if (s.level !== before) changes++;
    before = s.level;
  }
  assert.ok(changes < 40, `${changes}`);
});

test('電視的自動降級：第一次太慢先關 SSR，解析度不變', () => {
  const calls = [];
  const tuner = createResolutionTuner(1.5, (ratio, fx) => calls.push({ ratio, fx }), { effects: true });
  for (let i = 0; i < 31; i++) tuner.frame(0.05);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].ratio, 1.5);
  assert.equal(calls[0].fx.ssr, false);
  assert.equal(tuner.level, 1);
});

test('光影套到場景：太陽、霧、光線會跟著時間變，影子隔一段時間才重算', () => {
  const world = createKartScene(THREE, { track: TRACKS[0], players: [{ id: 1, name: 'A', color: '#f00' }], quality: 'low' });
  const sky = world.sky;
  const light = world.scene.children.find((o) => o.isDirectionalLight);
  const renderer = { shadowMap: { needsUpdate: false }, toneMappingExposure: 1 };
  world.update({ karts: [], boxes: [], traps: [], orbs: [] }, 50);
  sky.onBeforeRender(renderer);
  assert.equal(renderer.shadowMap.needsUpdate, true, '開賽先算一次影子');
  const fog0 = world.scene.fog.color.clone();
  const pos0 = light.position.clone();
  renderer.shadowMap.needsUpdate = false;
  world.update({ karts: [], boxes: [], traps: [], orbs: [] }, 52);
  sky.onBeforeRender(renderer);
  assert.equal(renderer.shadowMap.needsUpdate, false, '手機不會每幾秒就重算');
  world.update({ karts: [], boxes: [], traps: [], orbs: [] }, 50 + SHADOW_EVERY.low + 0.1);
  sky.onBeforeRender(renderer);
  assert.equal(renderer.shadowMap.needsUpdate, true);
  world.daylight.seek(DAY_SPAN);
  assert.ok(light.position.distanceTo(pos0) > 100, '太陽移動');
  assert.ok(!world.scene.fog.color.equals(fog0), '霧色改變');
  assert.equal(sky.material.uniforms.uHaze.value.getHex(), world.scene.fog.color.getHex(), '天空底部和霧同色');
  sky.onBeforeRender(renderer);
  assert.equal(renderer.toneMappingExposure, MOOD_END.water.exposure);
  world.dispose();
});

test('標記反射：不透明材質把 1 - 強度寫進 alpha', () => {
  const mat = markReflective(new THREE.MeshLambertMaterial(), 0.4);
  const shader = { fragmentShader: 'x\n#include <opaque_fragment>\ny', vertexShader: '', uniforms: {} };
  mat.onBeforeCompile(shader);
  assert.ok(shader.fragmentShader.includes('gl_FragColor.a = 0.600;'));
  assert.ok(mat.customProgramCacheKey().includes('reflect0.600'));
});

test('體積雲：開啟後天空最後才畫，步數有上下限', () => {
  const world = createKartScene(THREE, { track: TRACKS[0], players: [], quality: 'low' });
  useVolumeClouds(THREE, world.sky, 200, 16);
  assert.equal(world.sky.material.defines.VOLUME, 1);
  assert.equal(world.sky.material.uniforms.uSteps.value, 64);
  assert.ok(world.sky.renderOrder > 1000);
  useVolumeClouds(THREE, world.sky, 1, 16);
  assert.equal(world.sky.material.uniforms.uSteps.value, 4);
  world.dispose();
});

test('不支援半浮點畫面時，後製直接畫到畫布的那一格', () => {
  const calls = [];
  const renderer = {
    capabilities: { isWebGL2: false },
    getSize: (v) => v.set(800, 600),
    setRenderTarget: (t) => calls.push(['target', t]),
    setViewport: (...a) => calls.push(['viewport', ...a]),
    setScissor: (...a) => calls.push(['scissor', ...a]),
    render: () => calls.push(['render']),
  };
  const world = createKartScene(THREE, { track: TRACKS[0], players: [], quality: 'low' });
  const post = createPost(THREE, renderer, { quality: 'mid', track: TRACKS[0], scene: world.scene, sky: world.sky });
  assert.equal(post.enabled, false);
  post.render(world.scene, new THREE.PerspectiveCamera(), { x: 400, y: 0, w: 400, h: 300, speed: 0.5 });
  // 左上角為原點的 y = 0 換成 WebGL 左下角為原點的 300
  assert.deepEqual(calls.find((c) => c[0] === 'viewport'), ['viewport', 400, 300, 400, 300]);
  assert.ok(calls.some((c) => c[0] === 'render'));
  assert.ok(!world.sky.material.defines?.VOLUME, '沒走後製就維持 2D 雲');
  post.dispose();
  world.dispose();
});

test('濕路面倒影（SSR）取到無效像素（NaN、負值、無限大）時當作沒找到，不會被垂直模糊拉成一排黑直條', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../../public/games/kart/post.js', import.meta.url), 'utf8');
  const ssr = src.slice(src.indexOf('const SSR = `'), src.indexOf('const GRADE = `'));
  assert.ok(ssr.length > 100, '找不到 SSR 著色器');
  // 交點的顏色要先檢查再用：NaN 的比較一律是 false，所以用「不是 (>= 0 且 < 上限)」就能同時擋掉 NaN、負值和無限大
  const guard = ssr.match(/if \( !\( (col\.[rgb] >= 0\.0 && ){1,3}col\.[rgb] >= 0\.0 && col\.r < [\d.]+ && col\.g < [\d.]+ && col\.b < [\d.]+ \) \) return vec4\( 0\.0 \);/);
  assert.ok(guard, 'SSR 沒有擋掉無效的交點顏色');
  assert.ok(ssr.indexOf(guard[0]) < ssr.indexOf('return vec4( col, edge'), '要先檢查再回傳顏色');
});
