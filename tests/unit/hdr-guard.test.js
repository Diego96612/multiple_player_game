// 霓虹地圖的白塊：著色器算出 NaN／Inf，泛光把它放大成白色方塊。這裡檢查源頭修好了、後製也有防護
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { createKartScene } from '../../public/games/kart/scene3d.js';
import { useKitSource } from '../../public/games/kart/night-market.js';

// 這個檔案驗的是原本的霓虹城市（備用路徑）：讓夜市與整圈卡通風的模型載不到，沿用舊城市；新場景的測試在 neon-town.test.js
useKitSource(() => null);

const KART = new URL('../../public/games/kart/', import.meta.url);
const read = (name) => fs.readFileSync(new URL(name, KART), 'utf8');
const between = (src, a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a) + a.length));
// 霓虹地圖每種畫質只建一次（建場景要幾秒）
const worlds = new Map();
const neonWorld = (quality) => {
  if (!worlds.has(quality)) worlds.set(quality, createKartScene(THREE, { track: TRACKS.find((t) => t.theme.deco === 'neon'), players: [], quality }));
  return worlds.get(quality);
};
after(() => { for (const w of worlds.values()) w.dispose(); });

test('後製：調色那一步最先清掉壞像素，判斷用位元和 isnan／isinf，不是只靠比較或 min', () => {
  const src = read('post.js');
  const sane = between(src, 'const SANE = `', '`;');
  // 指數 8 位全是 1 就是 NaN 或 Inf：整數運算，HLSL 編譯器不會把它最佳化掉
  assert.match(sane, /floatBitsToUint\( c \) & 0x7f800000u/);
  assert.match(sane, /isnan\( c \)/);
  assert.match(sane, /isinf\( c \)/);
  const grade = between(src, 'const GRADE = `', '`;\n');
  assert.ok(grade.includes('${SANE}'), '調色那一步要有壞像素判斷');
  const main = grade.slice(grade.indexOf('void main()'));
  assert.match(main, /^void main\(\) \{\s+vec4 c = cleanAt\( ivec2\( gl_FragCoord\.xy \) \);/, '一開始就要先清壞像素');
  assert.match(grade, /texelFetch\( tColor, p, 0 \)/, '用 texelFetch 讀原本的像素，線性過濾不會把 NaN 混進來');
  assert.match(main, /if \( badPixel\( vec4\( col, 1\.0 \) \) \) col = c\.rgb;/, 'SSR、角落陰影、雲影算壞了要退回');
  // SSR 在調色前面，讀場景時自己也要擋
  const ssr = between(src, 'const SSR = `', 'const GRADE');
  assert.ok(ssr.includes('${SANE}') && /if \( badPixel\( c \) \) return;/.test(ssr));
  assert.match(ssr, /if \( badPixel\( vec4\( col, 1\.0 \) \) \) return vec4\( 0\.0 \);/);
});

test('後製：只有 SSR 和調色讀未清理的場景畫面，泛光、光束、最後合成都讀調色的結果，而且調色每一格都會跑', () => {
  const src = read('post.js');
  const render = src.slice(src.indexOf('    render(scene, camera'));
  assert.equal(render.match(/t\.scene\.texture/g).length, 2, '只有 SSR 和調色可以讀原始畫面');
  assert.match(render, /const src = t\.grade\.texture;/);
  assert.match(render, /b\.tColor\.value = src;/);
  assert.match(render, /f\.tColor\.value = src;/);
  // 調色不可以包在條件裡（以前只有開 SSR 或雲影才跑，中畫質沒有雲影時壞像素會直接進泛光）
  const before = render.slice(0, render.indexOf('pass(grade, t.grade);'));
  const opened = (before.match(/\{/g) ?? []).length - (before.match(/\}/g) ?? []).length;
  assert.equal(opened, 1, '調色要在 render() 的最外層，不可以在 if 裡');
});

test('源頭：大樓底邊外插到地面以下不會被當成店面除以 0；室內視差的分母推開 0', () => {
  const src = read('city-buildings.js');
  assert.match(src, /float y = max\( vFacP\.y - vFacB\.z, 0\.0 \);/);
  assert.match(src, /d\.xy = \( step\( 0\.0, d\.xy \) \* 2\.0 - 1\.0 \) \* max\( abs\( d\.xy \), vec2\( 1e-5 \) \);/);
});

test('源頭：凹凸法線都不會 normalize 零向量（側面看過去的窄面）', () => {
  for (const name of fs.readdirSync(KART).filter((f) => f.endsWith('.js'))) {
    const src = read(name);
    assert.ok(!src.includes('return normalize( abs( det ) * n - grad );'), `${name} 還有沒防護的凹凸法線`);
    for (const m of src.matchAll(/vec3 b = abs\( det \) \* n - grad;\s+float l = dot\( b, b \);\s+return ([^;]+);/g)) {
      assert.equal(m[1], 'l > 1e-24 && l < 1e30 ? b * inversesqrt( l ) : n', name);
    }
  }
});

test('源頭：路面用了 three 內建的凹凸（bumpMap），套完要檢查法線，壞了退回沒有凹凸的法線', () => {
  for (const quality of ['high', 'mid']) {
    const road = neonWorld(quality).scene.getObjectByName('asphalt').material;
    assert.ok(road.bumpMap, '這個測試假設路面有 bumpMap');
    assert.ok(road.customProgramCacheKey().includes('safe-bump'), quality);
    const shader = { vertexShader: '#include <begin_vertex>', fragmentShader: '#include <common>\n#include <normal_fragment_maps>\n#include <opaque_fragment>', uniforms: {} };
    road.onBeforeCompile(shader);
    assert.match(shader.fragmentShader, /#include <normal_fragment_maps>\s+if \( any\( equal\( floatBitsToUint\( normal \) & 0x7f800000u, uvec3\( 0x7f800000u \) \) \) \) normal = nonPerturbedNormal;/);
  }
});

test('手機版霓虹的大樓牆面有補光，電腦版的立面著色器完全不變', () => {
  const facadeOf = (quality) => neonWorld(quality).scene.getObjectByName('city').material;
  const low = facadeOf('low');
  assert.ok(Number(low.defines.FAC_FILL) > 0, '手機要有牆面補光');
  for (const q of ['high', 'mid']) assert.equal(facadeOf(q).defines.FAC_FILL, undefined, `${q} 不可以有手機的補光`);
  // 補光只加在牆上（乘 1 - facGlass），窗戶不變
  assert.match(read('city-buildings.js'), /facEmit \+= diffuseColor\.rgb \* \( 1\.0 - facGlass \) \* FAC_FILL;/);
});
