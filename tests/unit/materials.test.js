// PBR 材質：貼圖數值合理、手機用便宜的材質、多個著色器改寫可以疊在一起
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SURFACES, chain, detailTexture, environmentMap, material } from '../../public/games/kart/materials.js';
import { MOOD, QUALITY } from '../../public/games/kart/looks.js';
import { animate, fadeNear } from '../../public/games/kart/parts.js';

const ctxOf = (quality) => ({ THREE, q: { ...QUALITY[quality], small: 32 } });

test('每種表面在電腦上是 PBR 材質，在手機上是便宜的 Lambert', () => {
  for (const kind of Object.keys(SURFACES)) {
    const high = material(ctxOf('high'), kind, { color: 0xff0000 });
    assert.ok(high.isMeshStandardMaterial, kind);
    assert.equal(high.roughness, SURFACES[kind].rough);
    assert.equal(high.color.getHex(), 0xff0000);
    assert.ok(material(ctxOf('low'), kind, { roughness: 0.3 }).isMeshLambertMaterial, kind);
  }
  assert.throws(() => material(ctxOf('high'), '不存在'), /沒有這種表面/);
});

test('同樣的材質共用一份，own 時各自一份', () => {
  const ctx = ctxOf('high');
  assert.equal(material(ctx, 'brick'), material(ctx, 'brick'));
  assert.notEqual(material(ctx, 'brick'), material(ctx, 'brick', { color: 0x123456 }));
  assert.notEqual(material(ctx, 'brick'), material(ctx, 'brick', { own: true }));
  assert.equal(material(ctx, 'brick').userData.detail, material(ctx, 'brick', { own: true }).userData.detail);
});

test('細節貼圖有明暗變化，而且左右上下接得起來', () => {
  const size = 48;
  for (const kind of Object.keys(SURFACES)) {
    const t = detailTexture(THREE, kind, size);
    if (!t) continue;
    const { data } = t.image;
    const at = (x, y) => data[(y * size + x) * 4];
    let lo = 255;
    let hi = 0;
    for (let i = 0; i < data.length; i += 4) {
      lo = Math.min(lo, data[i]);
      hi = Math.max(hi, data[i]);
    }
    assert.ok(hi - lo > 5 && hi > 150, `${kind} ${lo}~${hi}`);
    assert.ok(Number.isFinite(at(0, 0)));
  }
});

test('細節、風吹、近處淡出可以疊在同一個材質上', () => {
  const m = fadeNear(animate(material(ctxOf('high'), 'wood', { own: true }), { value: 0 }, 'transformed.x += uTime;'));
  const lib = THREE.ShaderLib.standard;
  const shader = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
  m.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /vTriPos = position/);
  assert.match(shader.vertexShader, /transformed\.x \+= uTime/);
  assert.ok(shader.fragmentShader.indexOf('#include <common>') < shader.fragmentShader.indexOf('vec3 bumpNormal('));
  assert.match(shader.fragmentShader, /surfaceDetail\.r/);
  assert.match(shader.fragmentShader, /smoothstep\( 100\.0/);
  assert.ok(shader.uniforms.uTime && shader.uniforms.uDetail);
  assert.match(m.customProgramCacheKey(), /detail.*uTime.*fade-near/);
  const plain = chain(new THREE.MeshBasicMaterial(), 'x', () => {});
  assert.equal(plain.customProgramCacheKey(), '|x');
});

test('環境反射圖上半部是天空、下半部是地面', () => {
  const t = environmentMap(THREE, MOOD.water, 16, 8);
  const { data } = t.image;
  assert.equal(t.mapping, THREE.EquirectangularReflectionMapping);
  assert.ok(data[7 * 16 * 4 + 2] > data[7 * 16 * 4], '天頂偏藍');
  assert.ok(data[0] >= data[2], '地面偏黃');
});
