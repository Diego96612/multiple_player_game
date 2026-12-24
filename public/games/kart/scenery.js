// 把地形、路面、天空、水和各種裝飾組成一張完整的地圖
import { WORLD } from './tracks.js';
import {
  WATER_LEVEL, clamp01, fbm, groundColor, groundDistance, groundHeight, outside, rand, scatter, smooth,
  trackDistance, trackInfo, treePositions, waterDepth, waterLine,
} from './terrain.js';
import * as tex from './textures.js';
import * as model from './models.js';
import * as ornate from './ornate.js';
import { CHEER, FONT, SWAY, animate, glowing, instances, paint, pick, ribbon, signTexture, wordTexture } from './parts.js';
import { buildRoad } from './road.js';
import { buildBay, buildCity, buildForest, buildGates, buildLantern, buildFestoons } from './themes.js';

export { ribbon };

/** 畫質：電視 1～2 格用 high，3 格以上用 mid，手機用 low */
export const QUALITY = {
  high: { fine: 12.5, tex: 512, small: 256, aniso: 8, shadow: 4096, farTrees: 900, tufts: 8000, detail: 2, layers: 6, crowd: 1 },
  mid: { fine: 12.5, tex: 512, small: 256, aniso: 4, shadow: 4096, farTrees: 480, tufts: 3400, detail: 1, layers: 5, crowd: 1 },
  low: { fine: 20, tex: 256, small: 128, aniso: 2, shadow: 2048, farTrees: 240, tufts: 1500, detail: 1, layers: 4, crowd: 0.5 },
};

/** 每種地圖的天色與光線 */
export const MOOD = {
  water: {
    zenith: 0x2f7fd0, horizon: 0xcfe4f2, fog: [900, 5200], sun: [0.55, 0.62, -0.56], sunColor: 0xfff1d6, sunPower: 3.2,
    skyLight: 0xbfe0ff, groundLight: 0xa8a27a, ambient: 2.7, clouds: [0.5, 0.74], exposure: 1.0, night: 0,
  },
  trees: {
    zenith: 0x3f78b8, horizon: 0xe6e3d2, fog: [500, 4600], sun: [-0.62, 0.5, 0.6], sunColor: 0xffe2b0, sunPower: 3.3,
    skyLight: 0xc4dcf2, groundLight: 0x98905e, ambient: 2.6, clouds: [0.46, 0.72], exposure: 1.0, night: 0,
  },
  neon: {
    zenith: 0x070a22, horizon: 0x3a2160, fog: [350, 3800], sun: [0.4, 0.62, -0.68], sunColor: 0xa9b8ff, sunPower: 1.5,
    skyLight: 0x9c98d6, groundLight: 0x8c5a92, ambient: 3.3, clouds: [0.52, 0.85], exposure: 1.15, night: 1,
  },
  lantern: {
    zenith: 0x101a48, horizon: 0x8a4a6a, fog: [600, 4600], sun: [-0.5, 0.5, -0.7], sunColor: 0xffe3b8, sunPower: 1.7,
    skyLight: 0xb6a6e0, groundLight: 0xa8603a, ambient: 3.1, clouds: [0.5, 0.8], exposure: 1.12, night: 1,
  },
};

function buildSky(THREE, mood, clouds, clock, sun) {
  const h = new THREE.Color(mood.horizon);
  const raw = [(mood.horizon >> 16) & 255, (mood.horizon >> 8) & 255, mood.horizon & 255].map((v) => v / 255);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    fog: false,
    uniforms: {
      uTime: clock,
      uZenith: { value: new THREE.Color(mood.zenith) },
      uHorizon: { value: h },
      uHaze: { value: new THREE.Vector3(...raw) },
      uSun: { value: sun },
      uSunColor: { value: new THREE.Color(mood.sunColor) },
      uClouds: { value: clouds },
      uCover: { value: new THREE.Vector2(...mood.clouds) },
      uNight: { value: mood.night },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * mat4( mat3( viewMatrix ) ) * vec4( position, 1.0 );
        gl_Position = p.xyww;
      }`,
    fragmentShader: `
      uniform float uTime, uNight;
      uniform vec3 uZenith, uHorizon, uHaze, uSun, uSunColor;
      uniform sampler2D uClouds;
      uniform vec2 uCover;
      varying vec3 vDir;
      float hash( vec3 p ) { return fract( sin( dot( p, vec3( 12.99, 78.23, 37.72 ) ) ) * 43758.55 ); }
      void main() {
        vec3 dir = normalize( vDir );
        float up = max( dir.y, 0.0 );
        vec3 col = mix( uHorizon, uZenith, pow( up, 0.5 ) );
        float s = max( dot( dir, uSun ), 0.0 );
        if ( uNight > 0.5 ) {
          vec3 cell = floor( dir * 210.0 );
          float star = step( 0.9965, hash( cell ) ) * smoothstep( 0.05, 0.4, up );
          col += star * ( 0.35 + 0.65 * abs( sin( uTime * 1.4 + hash( cell + 3.0 ) * 40.0 ) ) );
          float disc = smoothstep( 0.9982, 0.9986, s );
          col = mix( col, uSunColor * ( 1.1 - 0.35 * texture2D( uClouds, dir.xz * 5.0 ).g ), disc );
          col += uSunColor * ( pow( s, 260.0 ) * 0.35 + pow( s, 18.0 ) * 0.05 );
        } else {
          col += uSunColor * ( pow( s, 1400.0 ) * 14.0 + pow( s, 90.0 ) * 0.35 + pow( s, 7.0 ) * 0.16 );
        }
        if ( up > 0.005 ) {
          vec2 uv = dir.xz / ( up + 0.16 ) * 0.115 + uTime * vec2( 0.0009, 0.0004 );
          float n = texture2D( uClouds, uv ).r * 0.68 + texture2D( uClouds, uv * 3.1 ).g * 0.32;
          float cover = smoothstep( uCover.x, uCover.y, n ) * smoothstep( 0.0, 0.16, up );
          float toward = texture2D( uClouds, uv + uSun.xz * 0.018 ).r * 0.68 + texture2D( uClouds, ( uv + uSun.xz * 0.018 ) * 3.1 ).g * 0.32;
          float lit = clamp( 0.62 + ( n - toward ) * 4.5 - ( n - uCover.x ) * 0.7, 0.0, 1.0 );
          vec3 bright = mix( uSunColor, vec3( 1.0 ), 0.5 ) * ( uNight > 0.5 ? 0.16 : 1.25 );
          vec3 dark = mix( uHorizon, uZenith, 0.35 ) * ( uNight > 0.5 ? 0.6 : 0.72 );
          col = mix( col, mix( dark, bright, lit ), cover * 0.94 );
        }
        gl_FragColor = vec4( col, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb = mix( uHaze, gl_FragColor.rgb, smoothstep( 0.0, 0.17, dir.y ) );
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 20), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  sky.name = 'sky';
  return sky;
}

/** 中間密、外面疏的格線座標 */
function axis(size, fine) {
  const out = [];
  for (let v = -120; v <= size + 120 + 0.01; v += fine) out.push(v);
  let gap = fine;
  let lo = out[0];
  let hi = out[out.length - 1];
  while (hi < size + 4200) {
    gap *= 1.13;
    lo -= gap;
    hi += gap;
    out.unshift(lo);
    out.push(hi);
  }
  return out;
}

function gridMesh(THREE, xs, zs, vertex) {
  const w = xs.length;
  const pos = new Float32Array(w * zs.length * 3);
  let q = 0;
  for (const z of zs) {
    for (const x of xs) {
      pos.set([x, vertex(x, z, q), z], q * 3);
      q++;
    }
  }
  const idx = [];
  for (let j = 0; j < zs.length - 1; j++) {
    for (let i = 0; i < w - 1; i++) {
      const a = j * w + i;
      idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  return geo;
}

function buildTerrain(THREE, track, q) {
  const xs = axis(WORLD.w, q.fine);
  const zs = axis(WORLD.h, q.fine);
  const nears = [];
  const geo = gridMesh(THREE, xs, zs, (x, z) => {
    const near = groundDistance(track, x, z);
    nears.push(near);
    return groundHeight(track, x, z, near);
  });
  geo.computeVertexNormals();
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  const col = new Float32Array(p.count * 3);
  const depth = new Float32Array(p.count);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    const ny = Math.max(0.05, n.getY(i));
    const [r, g, b] = groundColor(track, x, z, p.getY(i), nears[i], Math.sqrt(1 - ny * ny) / ny);
    c.setRGB(clamp01(r / 255), clamp01(g / 255), clamp01(b / 255), THREE.SRGBColorSpace);
    col.set([c.r, c.g, c.b], i * 3);
    uv.set([x / 150, z / 150], i * 2);
    depth[i] = track.theme.deco === 'neon' ? -9 : waterDepth(track, x, z);
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const paved = track.theme.deco === 'neon';
  const mat = new THREE.MeshLambertMaterial({ map: tex.groundDetail(THREE, q.tex, q.aniso, paved), vertexColors: true });
  // 同一張細節圖用兩種大小相乘，遠看才不會有重複的格子
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      vec3 fineDetail = texture2D( map, vMapUv ).rgb;
      vec3 wideDetail = texture2D( map, vMapUv * 0.137 + 0.31 ).rgb;
      diffuseColor.rgb *= fineDetail * wideDetail * ${paved ? '3.4' : '3.0'};`);
  };
  mat.customProgramCacheKey = () => `terrain${paved}`;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return { mesh, depth };
}

const WATERS = { water: [0x4fd0c4, 0x0b4f86], trees: [0x5f8f78, 0x12404a], lantern: [0x4a6a8a, 0x101c3c] };

function buildWater(THREE, track, terrain, depth, mood, q, clock, sun) {
  const geo = new THREE.BufferGeometry();
  const src = terrain.geometry.attributes.position;
  const pos = new Float32Array(src.array);
  for (let i = 0; i < src.count; i++) pos[i * 3 + 1] = WATER_LEVEL;
  // 完全在陸地裡的三角形不用畫
  const all = terrain.geometry.index.array;
  const idx = [];
  for (let i = 0; i < all.length; i += 3) {
    if (depth[all[i]] > -2 || depth[all[i + 1]] > -2 || depth[all[i + 2]] > -2) idx.push(all[i], all[i + 1], all[i + 2]);
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('depth', new THREE.BufferAttribute(depth, 1));
  geo.setIndex(idx);
  const [shallow, deepest] = WATERS[track.theme.deco];
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uShallow: { value: new THREE.Color(shallow) },
      uDeep: { value: new THREE.Color(deepest) },
      uZenith: { value: new THREE.Color(mood.zenith) },
      uHorizon: { value: new THREE.Color(mood.horizon) },
      uSunColor: { value: new THREE.Color(mood.sunColor) },
    }]),
    vertexShader: `
      #include <fog_pars_vertex>
      attribute float depth;
      varying float vDepth;
      varying vec3 vWorld;
      void main() {
        vDepth = depth;
        vWorld = position;
        vec4 mvPosition = viewMatrix * vec4( position, 1.0 );
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform float uTime;
      uniform sampler2D uWaves;
      uniform vec3 uShallow, uDeep, uZenith, uHorizon, uSun, uSunColor;
      varying float vDepth;
      varying vec3 vWorld;
      void main() {
        vec2 p = vWorld.xz;
        vec3 a = texture2D( uWaves, p / 210.0 + uTime * vec2( 0.012, 0.007 ) ).xyz * 2.0 - 1.0;
        vec3 b = texture2D( uWaves, p.yx / 83.0 - uTime * vec2( 0.017, 0.011 ) ).xyz * 2.0 - 1.0;
        vec3 toEye = cameraPosition - vWorld;
        float dist = length( toEye );
        vec3 eye = toEye / dist;
        float calm = 1.0 / ( 1.0 + dist * 0.0012 );
        vec2 slope = ( a.xy + b.xy * 0.7 ) * 0.42 * calm;
        vec3 n = normalize( vec3( slope.x, 1.0, slope.y ) );
        float fresnel = 0.03 + 0.97 * pow( 1.0 - max( dot( n, eye ), 0.0 ), 5.0 );
        vec3 bounce = reflect( -eye, n );
        vec3 sky = mix( uHorizon, uZenith, pow( max( bounce.y, 0.0 ), 0.5 ) );
        vec3 body = mix( uShallow, uDeep, smoothstep( 0.5, 15.0, vDepth + slope.x * 3.0 ) );
        vec3 col = mix( body * 0.85, sky, min( fresnel, 0.85 ) );
        float spark = pow( max( dot( bounce, uSun ), 0.0 ), 420.0 );
        col += uSunColor * spark * 2.2;
        float lap = sin( vDepth * 3.2 - uTime * 1.5 + a.x * 3.0 ) * 0.5 + 0.5;
        float foam = smoothstep( 1.0, 0.1, vDepth ) + smoothstep( 3.4, 0.4, vDepth ) * lap * 0.55;
        foam *= 0.6 + b.y * 0.9 + 0.35;
        foam = clamp( foam, 0.0, 1.0 );
        col = mix( col, vec3( ${mood.night ? '0.45' : '0.95'} ), foam );
        float alpha = max( mix( 0.5, 0.97, smoothstep( 0.0, 8.0, vDepth ) ), foam );
        gl_FragColor = vec4( col, alpha * smoothstep( -0.35, 0.05, vDepth ) );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  mat.uniforms.uTime = clock;
  mat.uniforms.uSun = { value: sun };
  mat.uniforms.uWaves = { value: tex.waveNormals(THREE, q.small) };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'water';
  mesh.renderOrder = 1;
  return mesh;
}

function buildTrees(ctx, inner, far) {
  const { THREE, track, q, clock, group } = ctx;
  const place = (t, i, outer) => {
    const k = rand(i, outer ? 401 : 402);
    return { x: t.x, y: t.y, h: groundHeight(track, t.x, t.y) - 1, rot: k * 6.28, k, id: i, kind: t.kind, r: t.r, wide: 0.88 + rand(i, 403) * 0.34 };
  };
  const all = [...inner.map((t, i) => place(t, i, false)), ...far.map((t, i) => place(t, i + 5000, true))];
  const wood = new THREE.MeshLambertMaterial({ vertexColors: true });
  const cards = (map, cut = 0.45) => animate(new THREE.MeshLambertMaterial({ map, vertexColors: true, alphaTest: cut, side: THREE.DoubleSide }), clock, SWAY);

  const pines = all.filter((t) => t.kind === 'pine').map((t) => ({ ...t, size: t.r * 6.2 }));
  if (pines.length) {
    const { trunk, crown } = model.pine(THREE, q.layers);
    const tone = (t) => pick([0x4f7a3f, 0x3f6b3c, 0x5d8544, 0x476f4a], t.k);
    group.add(instances(THREE, trunk, wood, pines, { name: 'pine-trunks' }));
    group.add(instances(THREE, crown, cards(tex.needles(THREE, q.small)), pines, { color: tone, name: 'pine-crowns' }));
  }
  const tones = track.theme.deco === 'trees' ? [0x7f9a3c, 0x93a03c, 0xc49a35, 0x6d8c3a, 0xb8702c] : [0x7ba142, 0x68933c, 0x8fae4c, 0x5c8a3e];
  const leafTone = (t) => pick(tones, t.k);
  // 遠處的闊葉樹用面數較少的模型
  for (const outer of [false, true]) {
    const broad = all.filter((t) => t.kind === 'leaf' && t.id >= 5000 === outer).map((t) => ({ ...t, size: t.r * 3.9 }));
    if (!broad.length) continue;
    const { trunk, solid, crown } = model.broadleaf(THREE, outer ? q.detail - 1 : q.detail);
    group.add(instances(THREE, trunk, wood, broad, { name: 'leaf-trunks' }));
    group.add(instances(THREE, solid, animate(new THREE.MeshLambertMaterial({ vertexColors: true }), clock, SWAY), broad, { color: leafTone, name: 'leaf-solid' }));
    group.add(instances(THREE, crown, cards(ctx.leafMap), broad, { color: leafTone, name: 'leaf-crowns' }));
  }
  const cherries = all.filter((t) => t.kind === 'cherry').map((t) => ({ ...t, size: t.r * 3.6 }));
  if (cherries.length) {
    const { trunk, solid, crown } = model.broadleaf(THREE, Math.max(0, q.detail - 1));
    const pink = (t) => pick([0xffc2d8, 0xffa8c8, 0xffd6e4, 0xf78fb4], t.k);
    const lit = { emissive: 0x4a1c30 };
    group.add(instances(THREE, trunk, wood, cherries, { name: 'cherry-trunks' }));
    group.add(instances(THREE, solid, animate(new THREE.MeshLambertMaterial({ vertexColors: true, ...lit }), clock, SWAY), cherries, { color: pink, name: 'cherry-solid' }));
    const crownMat = cards(ctx.leafMap);
    crownMat.emissive.set(lit.emissive);
    group.add(instances(THREE, crown, crownMat, cherries, { color: pink, name: 'cherry-crowns' }));
  }
  const palms = all.filter((t) => t.kind === 'palm').map((t) => ({ ...t, size: t.r * 4.4, wide: 1 }));
  if (palms.length) {
    const { trunk, crown } = model.palm(THREE);
    group.add(instances(THREE, trunk, wood, palms, { name: 'palm-trunks' }));
    group.add(instances(THREE, crown, cards(tex.frond(THREE, 128)), palms, { color: (t) => pick([0x7fa844, 0x93b04a, 0x6b9a40], t.k), name: 'palm-crowns' }));
  }
}

function buildUndergrowth(ctx) {
  const { THREE, track, q, clock, group } = ctx;
  const { half, corner } = trackInfo(track);
  const n = track.pts.length;
  const c = new THREE.Color();
  const tint = (p) => {
    const near = { d: p.d, index: p.index };
    const [r, g, b] = groundColor(track, p.x, p.y, p.h + 1, near);
    const k = 0.95 + p.k * 0.4;
    return c.setRGB(clamp01((r / 255) * k), clamp01((g / 255) * k), clamp01((b / 255) * k), THREE.SRGBColorSpace).getHex();
  };
  // 路邊的草叢
  const tufts = [];
  for (let i = 0; i < q.tufts; i++) {
    const at = Math.floor(rand(i, 501) * n);
    if (track.pts[at].wall) continue;
    const p = track.pts[at];
    const side = rand(i, 502) < 0.5 ? -1 : 1;
    const off = half + 15 + rand(i, 503) ** 1.7 * 130;
    if (side === -Math.sign(corner[at]) && Math.abs(corner[at]) > 0.35 && off < half + 88) continue;
    const x = p.x + p.nx * off * side + (rand(i, 504) - 0.5) * 10;
    const y = p.y + p.ny * off * side + (rand(i, 505) - 0.5) * 10;
    const near = trackDistance(track, x, y);
    if (near.d < half + 13 || waterLine(track, x, y) > -14 || near.index !== undefined && track.pts[near.index].wall) continue;
    tufts.push({ x, y, h: groundHeight(track, x, y) - 0.4, d: near.d, index: near.index, k: rand(i, 506), rot: rand(i, 507) * 3, size: 3.5 + rand(i, 508) * 5.5, wide: 1.7 });
  }
  const grassMat = animate(new THREE.MeshLambertMaterial({ map: tex.grassBlades(THREE, 64), vertexColors: true, alphaTest: 0.4 }), clock, SWAY.replace('0.018', '0.09'));
  const grass = instances(THREE, model.tuft(THREE), grassMat, tufts, { color: tint, shadow: false, name: 'grass' });
  grass.receiveShadow = true;
  group.add(grass);

  // 灌木與石頭
  const forest = track.theme.deco === 'trees';
  const spots = scatter(track, { seed: 520, count: (forest ? 900 : 620) * q.crowd, clear: 40, box: [-260, -260, WORLD.w + 260, WORLD.h + 260] })
    .map((p) => ({ ...p, h: groundHeight(track, p.x, p.y) - 0.5, rot: p.k * 6.28 }));
  const bushes = spots.filter((_, i) => i % 3 !== 0).map((p) => ({ ...p, size: 11 + p.k * 13 }));
  const rocks = spots.filter((_, i) => i % 3 === 0).map((p) => ({ ...p, size: 3 + p.k ** 3 * 17, h: p.h - 1 }));
  group.add(instances(THREE, model.bush(THREE, q.crowd === 1 ? 1 : 0), animate(new THREE.MeshLambertMaterial({ map: ctx.leafMap, vertexColors: true, side: THREE.DoubleSide }), clock, SWAY.replace('0.018', '0.05')), bushes, { color: (p) => pick(forest ? [0x7d9a48, 0x97a04a, 0x6a8a44] : [0x86ad4e, 0x74a047, 0x9ab85a], p.k), name: 'bushes' }));
  group.add(instances(THREE, model.rock(THREE, q.crowd === 1 ? 2 : 1), new THREE.MeshLambertMaterial({ vertexColors: true }), rocks, { color: (p) => pick([0x9a958a, 0x847f76, 0xaaa496], p.k), name: 'rocks' }));
}

const ADS = [
  ['旋風輪胎', '#f7c521', '#1a1a1a'], ['泡泡汽水', '#e0503c', '#ffffff'], ['電球電池', '#5a3fc0', '#fff3a0'], ['火箭機油', '#1d6fb8', '#ffffff'],
];
const NEON_ADS = [
  ['旋風', '#12041f', '#ff4df0'], ['夜市', '#1d0808', '#ffb13d'], ['TURBO', '#04141f', '#3df2ff'], ['拉麵', '#1f0909', '#ff5a4d'], ['電波', '#0b0626', '#a58bff'],
];
const LANTERN_ADS = [['芋圓', '#7a1d18', '#ffe2a0'], ['茶坊', '#2c4a3a', '#ffe9b8'], ['天燈', '#8a2a1c', '#fff1c4'], ['山城小吃', '#5a2416', '#ffd98a']];

function buildTrackside(ctx) {
  const { THREE, track, q, clock, group, neon } = ctx;
  const { deco } = track.theme;
  const { half, corner, landmarks } = trackInfo(track);
  const { pts } = track;
  const n = pts.length;
  const { solid } = ctx;
  const put = (geo, x, z, rot = 0, h = groundHeight(track, x, z), mat = solid) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, h, z);
    m.rotation.y = rot;
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };
  const isFree = (x, y, clear) => {
    const near = trackDistance(track, x, y);
    return near.d >= half + clear && x > 8 && y > 8 && x < WORLD.w - 8 && y < WORLD.h - 8
      && !pts[near.index].wall && waterLine(track, x, y) < -8 && !landmarks.some((m) => Math.hypot(m.x - x, m.y - y) < m.r);
  };

  // 起終點拱門
  const s = pts[0];
  const span = track.width + 74;
  const arch = new THREE.Group();
  arch.name = 'gantry';
  const frame = new THREE.Mesh(model.gantry(THREE, span, neon, ornate.gantryCrown(THREE, span, neon)), solid);
  frame.castShadow = true;
  arch.add(frame);
  const banner = signTexture(THREE, 1024, 112, (c2, w, h) => {
    c2.fillStyle = neon ? '#130a2a' : '#c9302a';
    c2.fillRect(0, 0, w, h);
    for (let x = 0; x < 9; x++) {
      for (let y = 0; y < 4; y++) {
        for (const base of [0, w - 9 * 28]) {
          c2.fillStyle = (x + y) % 2 ? '#111' : '#fff';
          c2.fillRect(base + x * 28, y * 28, 28, 28);
        }
      }
    }
    c2.fillStyle = neon ? '#4df4ff' : '#fff';
    c2.font = `900 78px ${FONT}`;
    c2.textAlign = 'center';
    c2.textBaseline = 'middle';
    c2.fillText(`旋風卡丁　${track.name}`, w / 2, h / 2 + 4, w - 9 * 56 - 30);
  });
  const signMat = neon ? new THREE.MeshBasicMaterial({ map: banner, color: 0xffffff, toneMapped: false }) : new THREE.MeshLambertMaterial({ map: banner, emissive: 0xffffff, emissiveMap: banner, emissiveIntensity: 0.35 });
  for (const dir of [-1, 1]) {
    const face = new THREE.Mesh(new THREE.PlaneGeometry(span - 6, 15), signMat);
    face.position.set(dir * 5.2, 57, 0);
    face.rotation.y = (dir * Math.PI) / 2;
    arch.add(face);
  }
  arch.position.set(s.x, s.z, s.y);
  arch.rotation.y = -s.angle;
  group.add(arch);

  // 看台與觀眾
  const stand = landmarks.find((m) => m.type === 'stand');
  const { geo, seats } = model.grandstand(THREE, neon, (y) => ornate.standCanopy(THREE, y, neon));
  const seat = new THREE.Group();
  seat.name = 'grandstand';
  const building = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  building.castShadow = true;
  building.receiveShadow = true;
  seat.add(building);
  const crowd = seats.filter((p) => rand(p.id, 63) < q.crowd).map((p) => ({ x: p.x, y: p.z, h: p.y, rot: Math.PI, size: 0.9 + rand(p.id, 64) * 0.25 }));
  seat.add(instances(THREE, model.spectator(THREE), animate(new THREE.MeshLambertMaterial({ vertexColors: true }), clock, CHEER), crowd, {
    color: (p, i) => pick([0xe8473c, 0xf2b632, 0x3f7fd6, 0xffffff, 0x4aa65a, 0xe07bb0, 0x30343f, 0x7a5fc4], rand(i, 65)), shadow: false, name: 'crowd',
  }));
  seat.position.set(stand.x, stand.z, stand.y);
  // 模型面向 -z，轉到面向賽道
  seat.rotation.y = -stand.angle + (stand.side > 0 ? 0 : Math.PI);
  group.add(seat);

  // 急彎外側：箭頭牌與輪胎牆
  const boards = [];
  const tyres = [];
  for (let i = 0; i < n; i++) {
    const bend = corner[i];
    if (Math.abs(bend) < 0.55 || pts[i].wall) continue;
    const side = -Math.sign(bend);
    const p = pts[i];
    const at = (off) => [p.x + p.nx * off * side, p.y + p.ny * off * side];
    const facing = -p.angle + (side > 0 ? Math.PI : 0);
    if (i % 4 === 0) {
      const [x, y] = at(half + 74);
      if (isFree(x, y, 40)) boards.push({ x, y, h: groundHeight(track, x, y), rot: facing, flip: side > 0 });
    }
    for (const step of q.crowd === 1 ? [0, 0.5] : i % 2 ? [] : [0]) {
      const [x, y] = at(half + 62);
      const tx = x + Math.cos(p.angle) * step * track.spacing;
      const ty = y + Math.sin(p.angle) * step * track.spacing;
      if (isFree(tx, ty, 34)) tyres.push({ x: tx, y: ty, h: groundHeight(track, tx, ty), id: i });
    }
  }
  const chevron = new THREE.DataTexture(chevronData(neon), 64, 32, THREE.RGBAFormat);
  chevron.colorSpace = THREE.SRGBColorSpace;
  chevron.generateMipmaps = true;
  chevron.minFilter = THREE.LinearMipmapLinearFilter;
  chevron.magFilter = THREE.LinearFilter;
  chevron.needsUpdate = true;
  const boardGeo = new THREE.PlaneGeometry(32, 15);
  boardGeo.translate(0, 17, 0);
  const boardMat = neon ? new THREE.MeshBasicMaterial({ map: chevron, side: THREE.DoubleSide, toneMapped: false }) : new THREE.MeshLambertMaterial({ map: chevron, side: THREE.DoubleSide });
  for (const flip of [false, true]) {
    const list = boards.filter((b) => b.flip === flip);
    if (!list.length) continue;
    const g = boardGeo.clone();
    if (flip) g.attributes.uv.array.forEach((v, k, a) => { if (k % 2 === 0) a[k] = 1 - v; });
    group.add(instances(THREE, g, boardMat, list, { name: 'chevrons' }));
  }
  if (boards.length) group.add(instances(THREE, new THREE.CylinderGeometry(0.8, 0.8, 12, 6).translate(0, 5, 0), new THREE.MeshLambertMaterial({ color: 0x8d9299 }), boards, { shadow: false }));
  if (tyres.length) {
    group.add(instances(THREE, model.tyreStack(THREE, q.crowd === 1), new THREE.MeshLambertMaterial({ vertexColors: true }), tyres, {
      color: (t) => (neon ? pick([0x26283a, 0xd63fc4], (t.id % 6) / 6) : pick([0x2a2a2c, 0xe9e6df, 0xc23a30], (Math.floor(t.id / 2) % 3) / 3)), name: 'tyres',
    }));
  }

  // 直線路段的廣告看板
  const lantern = deco === 'lantern';
  const lit = neon || lantern;
  const ads = (neon ? NEON_ADS : lantern ? LANTERN_ADS : ADS).map(([text, back, front]) => wordTexture(THREE, 512, lit ? 256 : 112, text, { back, front, glow: neon, size: lit ? 150 : 74 }));
  const gap = Math.floor(n / 24);
  const frames = [];
  for (let i = Math.floor(gap / 2), k = 0; i < n; i += gap) {
    if (pts[i].wall || Math.abs(corner[i]) > 0.3) continue;
    const p = pts[i];
    for (const side of [1, -1]) {
      const x = p.x + p.nx * (half + 42) * side;
      const y = p.y + p.ny * (half + 42) * side;
      if (!isFree(x, y, 36)) continue;
      const mat = lit ? new THREE.MeshBasicMaterial({ map: ads[k % ads.length], toneMapped: false }) : new THREE.MeshLambertMaterial({ map: ads[k % ads.length] });
      const turn = -p.angle + (side > 0 ? Math.PI : 0);
      frames.push({ x, y, h: groundHeight(track, x, y) + (lit ? 36 : 14), rot: turn });
      // 兩面都貼，從背面看字才不會左右顛倒
      for (const back of [0, Math.PI]) {
        put(new THREE.PlaneGeometry(74, lit ? 37 : 16), x, y, turn + back, groundHeight(track, x, y) + (lit ? 36 : 14), mat).name = 'ad';
      }
      if (lit) for (const dx of [-26, 26]) put(new THREE.CylinderGeometry(1, 1, 22, 6), x + Math.cos(p.angle) * dx, y + Math.sin(p.angle) * dx, 0, groundHeight(track, x, y) + 9, new THREE.MeshLambertMaterial({ color: neon ? 0x3a3d55 : 0x5a2a20 }));
      k++;
      break;
    }
  }

  group.add(instances(THREE, ornate.signFrame(THREE, 74, lit ? 37 : 16, neon ? 0x5a4fc0 : lantern ? 0x9a2c22 : deco === 'trees' ? 0x7a5030 : 0x2f8f96), solid, frames, { name: 'ad-frames' }));

  // 世界邊界的圍欄（場地到這裡為止）；水面上改用浮球
  const posts = [];
  const buoys = [];
  const edge = (x, y, rot) => {
    const h = groundHeight(track, x, y);
    if (trackDistance(track, x, y).d < half + 32) return;
    if (landmarks.some((m) => m.type === 'stand' && Math.hypot(m.x - x, m.y - y) < m.r - 8)) return;
    if (h < WATER_LEVEL + 1) buoys.push({ x, y, h: WATER_LEVEL, rot, size: 5 });
    else posts.push({ x, y, h, rot });
  };
  for (let x = 0; x <= WORLD.w; x += 40) {
    edge(x, -5, 0);
    edge(x, WORLD.h + 5, 0);
  }
  for (let y = 20; y <= WORLD.h; y += 40) {
    edge(-5, y, Math.PI / 2);
    edge(WORLD.w + 5, y, Math.PI / 2);
  }
  group.add(instances(THREE, ornate.balustrade(THREE, neon ? 0x4a4e74 : deco === 'trees' ? 0x8a6a48 : deco === 'lantern' ? 0xa8382c : 0xf1ede2, q.crowd === 1), solid, posts, { name: 'fence' }));
  if (buoys.length) {
    group.add(instances(THREE, new THREE.SphereGeometry(1, 8, 5), new THREE.MeshLambertMaterial({ color: 0xffffff }), buoys, { color: (_, i) => (i % 2 ? 0xffffff : 0xf0562f), shadow: false, name: 'buoys' }));
  }
  ctx.put = put;
}

function chevronData(neon) {
  const [on, off] = neon ? [[255, 77, 240], [20, 10, 40]] : [[206, 44, 36], [246, 246, 240]];
  const data = new Uint8Array(64 * 32 * 4);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 64; x++) {
      const c = (x + Math.abs(y - 15.5)) % 32 < 16 ? on : off;
      data.set([...c, 255], (y * 64 + x) * 4);
    }
  }
  return data;
}

/**
 * 建立整張地圖
 * @returns {{group:any, sky:any, sun:any, sunLight:any, hemi:any, mood:any, update:(time:number)=>void}}
 */
export function buildScenery(THREE, track, quality = 'high') {
  const q = QUALITY[quality] ?? QUALITY.high;
  const deco = track.theme.deco;
  const mood = MOOD[deco] ?? MOOD.water;
  const neon = deco === 'neon';
  const clock = { value: 0 };
  const sun = new THREE.Vector3(...mood.sun).normalize();
  const group = new THREE.Group();
  group.name = 'scenery';
  const tick = [];
  const solid = new THREE.MeshLambertMaterial({ vertexColors: true });
  const ctx = { THREE, track, q, neon, mood, clock, group, tick, solid, leafMap: tex.leaves(THREE, q.small), lanternGeo: model.lantern(THREE, q.crowd === 1) };

  const sky = buildSky(THREE, mood, tex.cloudNoise(THREE, q.small), clock, sun);
  const { mesh: terrain, depth } = buildTerrain(THREE, track, q);
  group.add(terrain);
  buildRoad(ctx);
  if (!neon) group.add(buildWater(THREE, track, terrain, depth, mood, q, clock, sun));

  buildTrackside(ctx);
  buildGates(ctx);
  buildFestoons(ctx);
  const wild = deco === 'trees';
  const far = scatter(track, {
    seed: 410, count: neon ? 0 : q.farTrees * 5, clear: 60, box: [-1100, -1100, WORLD.w + 1100, WORLD.h + 1100],
    test: (p) => {
      const out = outside(p.x, p.y);
      return out > 24 && out < 1100 && p.s < -60 && (wild || fbm(p.x / 200, p.y / 200, 2, 8) > 0.5);
    },
  }).slice(0, wild ? q.farTrees : Math.round(q.farTrees * 0.6)).map((p, i) => {
    const k = rand(i, 411);
    const kind = wild ? (k < 0.78 ? 'pine' : 'leaf') : deco === 'lantern' ? (k < 0.6 ? 'pine' : 'cherry') : p.s > -190 && p.y > 500 ? 'palm' : 'leaf';
    return { x: p.x, y: p.y, r: 15 + p.k * 13, kind };
  });
  const inner = treePositions(track).filter((_, i) => q.crowd === 1 || i % 2 === 0);
  if (inner.length || far.length) buildTrees(ctx, inner, far);
  if (!neon) buildUndergrowth(ctx);
  ({ water: buildBay, trees: buildForest, neon: buildCity, lantern: buildLantern })[deco](ctx);

  const hemi = new THREE.HemisphereLight(mood.skyLight, mood.groundLight, mood.ambient);
  const sunLight = new THREE.DirectionalLight(mood.sunColor, mood.sunPower);
  sunLight.position.copy(sun).multiplyScalar(2900).add(new THREE.Vector3(WORLD.w / 2, 0, WORLD.h / 2));
  sunLight.target.position.set(WORLD.w / 2, 0, WORLD.h / 2);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(q.shadow, q.shadow);
  Object.assign(sunLight.shadow.camera, { left: -1840, right: 1840, top: 1400, bottom: -1400, near: 100, far: 6000 });
  sunLight.shadow.bias = -0.0006;
  sunLight.shadow.normalBias = 1.2;

  return {
    group, sky, sun, sunLight, hemi, mood,
    update(time) {
      clock.value = time;
      for (const f of tick) f(time);
    },
  };
}
