// 把地形、路面、天空、水和各種裝飾組成一張完整的地圖
import { WORLD } from './tracks.js';
import {
  WATER_LEVEL, clamp01, fbm, groundColor, groundHeight, lerp, outside, rand, safeOffset, scatter, smooth,
  trackDistance, trackInfo, treePositions, waterDepthLine,
} from './terrain.js';
import * as tex from './textures.js';
import * as model from './models.js';

/** 畫質：電視 1～2 格用 high，3 格以上用 mid，手機用 low */
export const QUALITY = {
  high: { fine: 12.5, tex: 512, small: 256, aniso: 8, shadow: 4096, farTrees: 900, tufts: 4200, detail: 2, layers: 6, crowd: 1 },
  mid: { fine: 12.5, tex: 512, small: 256, aniso: 4, shadow: 4096, farTrees: 480, tufts: 1800, detail: 1, layers: 5, crowd: 1 },
  low: { fine: 20, tex: 256, small: 128, aniso: 2, shadow: 2048, farTrees: 260, tufts: 900, detail: 1, layers: 4, crowd: 0.5 },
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
};

/** 在頂點程式插入一小段動作（風吹、觀眾跳動） */
function animate(material, clock, code) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = clock;
    shader.vertexShader = `uniform float uTime;\n${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>\n${code}`);
  };
  material.customProgramCacheKey = () => code;
  return material;
}

const SWAY = `
  vec3 root = vec3( instanceMatrix[3] );
  float bend = position.y * position.y * 0.018;
  transformed.x += sin( uTime * 1.3 + root.x * 0.013 + root.z * 0.009 ) * bend;
  transformed.z += cos( uTime * 1.1 + root.z * 0.015 ) * bend * 0.7;`;

const CHEER = `
  float who = float( gl_InstanceID );
  transformed.y += max( 0.0, sin( uTime * ( 4.0 + mod( who, 3.0 ) ) + who * 1.7 ) ) * 1.8 * step( 0.45, fract( who * 0.377 ) );`;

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
    const near = trackDistance(track, x, z);
    nears.push(near);
    return groundHeight(track, x, z, near.d);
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
    depth[i] = WATER_LEVEL - p.getY(i);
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

function buildWater(THREE, terrain, depth, mood, q, clock, sun) {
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
  const lake = mood === MOOD.trees;
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uShallow: { value: new THREE.Color(lake ? 0x5f8f78 : 0x4fd0c4) },
      uDeep: { value: new THREE.Color(lake ? 0x12404a : 0x0b4f86) },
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
        col = mix( col, vec3( 0.95 ), foam );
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

/**
 * 沿著中心線拉出一條帶子
 * @param {(i:number)=>Array<[number,number]|[number,number,number]>} profile 第 i 點的橫切面：[左右位移, 高度, u]
 * @param {{skip?:(i:number)=>boolean, repeat?:number, worldUv?:number}} [o]
 */
export function ribbon(THREE, track, profile, { skip = () => false, repeat = 1, worldUv = 0 } = {}) {
  const { pts } = track;
  const n = pts.length;
  const pos = [];
  const uv = [];
  const idx = [];
  let width = 0;
  for (let i = 0; i <= n; i++) {
    const p = pts[i % n];
    const row = profile(i % n);
    width = row.length;
    row.forEach(([want, h, u], k) => {
      const off = safeOffset(track, i % n, want);
      const x = p.x + p.nx * off;
      const z = p.y + p.ny * off;
      pos.push(x, h, z);
      if (worldUv) uv.push(x / worldUv, z / worldUv);
      else uv.push(u ?? k / (width - 1), (i / n) * repeat);
    });
  }
  for (let i = 0; i < n; i++) {
    if (skip(i)) continue;
    for (let k = 0; k < width - 1; k++) {
      const a = i * width + k;
      idx.push(a, a + 1, a + width, a + 1, a + width + 1, a + width);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // 位移由負到正時面會朝下，翻過來讓路面朝上
  const ny = geo.attributes.normal;
  let sum = 0;
  for (let i = 0; i < ny.count; i++) sum += ny.getY(i);
  if (sum < 0) {
    for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
    geo.setIndex(idx);
    geo.computeVertexNormals();
  }
  return geo;
}

function buildRoad(THREE, track, q, neon) {
  const { half, corner, crossing } = trackInfo(track);
  const n = track.pts.length;
  const group = new THREE.Group();
  group.name = 'road';
  const flat = () => [-1, -0.5, 0, 0.5, 1].map((k) => [k * half, 0.35, (k + 1) / 2]);
  const cut = (i) => crossing[i] && crossing[(i + 1) % n];
  const lines = neon ? { edge: [120, 250, 255], center: [255, 120, 245], glow: [20, 120, 135], tint: [0.5, 0.52, 0.72] }
    : track.theme.deco === 'trees' ? { edge: [238, 234, 222], center: [240, 196, 70], tint: [1.02, 1, 0.97] }
      : { edge: [244, 244, 240], center: [244, 244, 240], tint: [1, 1.01, 1.05] };
  const lay = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  const surface = new THREE.MeshLambertMaterial({ map: tex.roadSurface(THREE, q.tex, q.aniso, lines), ...lay });
  const road = new THREE.Mesh(ribbon(THREE, track, flat, { skip: cut, repeat: Math.round(track.length / track.width) }), surface);
  road.name = 'asphalt';
  group.add(road);
  if (crossing.some(Boolean)) {
    // 交叉口：兩段路用同一塊世界座標貼圖，重疊的地方才會一模一樣
    const plain = new THREE.MeshLambertMaterial({ map: tex.asphalt(THREE, q.small, q.aniso, lines.tint), ...lay });
    const patch = new THREE.Mesh(ribbon(THREE, track, flat, { skip: (i) => !cut(i), worldUv: 128 }), plain);
    patch.name = 'crossing';
    group.add(patch);
  }

  // 彎道路緣：微微隆起的兩色水泥
  const kerbTex = neon ? tex.kerbStripes(THREE, [255, 70, 240], [36, 38, 70], q.aniso)
    : track.theme.deco === 'trees' ? tex.kerbStripes(THREE, [236, 176, 52], [240, 238, 230], q.aniso)
      : tex.kerbStripes(THREE, [206, 52, 44], [244, 242, 236], q.aniso);
  const kerbMat = new THREE.MeshLambertMaterial({ map: kerbTex });
  const grow = corner.map((c) => smooth(0.12, 0.45, Math.abs(c)));
  for (const side of [-1, 1]) {
    const geo = ribbon(THREE, track, (i) => {
      const k = grow[i];
      return [[side * (half - 2), 0.42, 0], [side * (half - 2 + 7 * k), 0.42 + 1.5 * k, 0.5], [side * (half - 2 + 13 * k), 0.2 * k, 1]];
    }, { skip: (i) => crossing[i] || crossing[(i + 1) % n] || (grow[i] < 0.03 && grow[(i + 1) % n] < 0.03), repeat: Math.round(n / 3) });
    group.add(new THREE.Mesh(geo, kerbMat));
  }

  // 起跑線與發車格
  const s = track.pts[0];
  const start = new THREE.Mesh(new THREE.PlaneGeometry(track.width / 4, track.width), new THREE.MeshLambertMaterial({ map: tex.checker(THREE, 2, 8), ...lay, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  start.rotation.set(-Math.PI / 2, 0, -s.angle);
  start.position.set(s.x, 0.6, s.y);
  group.add(start);
  group.traverse((o) => {
    o.receiveShadow = true;
  });
  return group;
}

/** 依照清單大量複製同一個模型 */
function instances(THREE, geo, mat, list, { color, shadow = true, name } = {}) {
  const mesh = new THREE.InstancedMesh(geo, mat, list.length);
  const m = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const rot = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const size = new THREE.Vector3();
  const c = new THREE.Color();
  list.forEach((p, i) => {
    euler.set(p.tiltX ?? 0, p.rot ?? 0, p.tilt ?? 0, 'YXZ');
    const s = p.size ?? 1;
    m.compose(pos.set(p.x, p.h ?? 0, p.y), rot.setFromEuler(euler), size.set(s * (p.wide ?? 1), s, s * (p.wide ?? 1)));
    mesh.setMatrixAt(i, m);
    if (color) mesh.setColorAt(i, c.set(color(p, i)));
  });
  mesh.castShadow = shadow;
  mesh.receiveShadow = shadow;
  mesh.name = name ?? '';
  return mesh;
}

const pick = (list, k) => list[Math.min(list.length - 1, Math.floor(k * list.length))];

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
  const palms = all.filter((t) => t.kind === 'palm').map((t) => ({ ...t, size: t.r * 4.4, wide: 1 }));
  if (palms.length) {
    const { trunk, crown } = model.palm(THREE);
    group.add(instances(THREE, trunk, wood, palms, { name: 'palm-trunks' }));
    group.add(instances(THREE, crown, cards(tex.frond(THREE, 128)), palms, { color: (t) => pick([0x7fa844, 0x93b04a, 0x6b9a40], t.k), name: 'palm-crowns' }));
  }
}

function buildUndergrowth(ctx) {
  const { THREE, track, q, clock, group } = ctx;
  const { half, corner, crossing } = trackInfo(track);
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
    if (crossing[at]) continue;
    const p = track.pts[at];
    const side = rand(i, 502) < 0.5 ? -1 : 1;
    const off = half + 15 + rand(i, 503) ** 1.7 * 130;
    if (side === -Math.sign(corner[at]) && Math.abs(corner[at]) > 0.35 && off < half + 88) continue;
    const x = p.x + p.nx * off * side + (rand(i, 504) - 0.5) * 10;
    const y = p.y + p.ny * off * side + (rand(i, 505) - 0.5) * 10;
    const near = trackDistance(track, x, y);
    if (near.d < half + 13 || waterDepthLine(track, x, y, near.d) > -30) continue;
    tufts.push({ x, y, h: groundHeight(track, x, y, near.d) - 0.4, d: near.d, index: near.index, k: rand(i, 506), rot: rand(i, 507) * 3, size: 3.5 + rand(i, 508) * 5.5, wide: 1.7 });
  }
  const grassMat = animate(new THREE.MeshLambertMaterial({ map: tex.grassBlades(THREE, 64), vertexColors: true, alphaTest: 0.4 }), clock, SWAY.replace('0.018', '0.09'));
  const grass = instances(THREE, model.tuft(THREE), grassMat, tufts, { color: tint, shadow: false, name: 'grass' });
  grass.receiveShadow = true;
  group.add(grass);

  // 灌木與石頭
  const forest = track.theme.deco === 'trees';
  const spots = scatter(track, { seed: 520, count: forest ? 420 : 240, clear: 24, box: [-260, -260, WORLD.w + 260, WORLD.h + 260] })
    .map((p) => ({ ...p, h: groundHeight(track, p.x, p.y, p.d) - 0.5, rot: p.k * 6.28 }));
  const bushes = spots.filter((_, i) => i % 3 !== 0).map((p) => ({ ...p, size: 11 + p.k * 13 }));
  const rocks = spots.filter((_, i) => i % 3 === 0).map((p) => ({ ...p, size: 3 + p.k ** 3 * 17, h: p.h - 1 }));
  group.add(instances(THREE, model.bush(THREE), animate(new THREE.MeshLambertMaterial({ map: ctx.leafMap, vertexColors: true, side: THREE.DoubleSide }), clock, SWAY.replace('0.018', '0.05')), bushes, { color: (p) => pick(forest ? [0x7d9a48, 0x97a04a, 0x6a8a44] : [0x86ad4e, 0x74a047, 0x9ab85a], p.k), name: 'bushes' }));
  group.add(instances(THREE, model.rock(THREE), new THREE.MeshLambertMaterial({ vertexColors: true }), rocks, { color: (p) => pick([0x9a958a, 0x847f76, 0xaaa496], p.k), name: 'rocks' }));
}

/** 文字看板；沒有 canvas 的環境（測試）回傳 null */
function signTexture(THREE, w, h, draw) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const FONT = '"Noto Sans TC", "Microsoft JhengHei", sans-serif';
const ADS = [
  ['旋風輪胎', '#f7c521', '#1a1a1a'], ['泡泡汽水', '#e0503c', '#ffffff'], ['電球電池', '#5a3fc0', '#fff3a0'], ['火箭機油', '#1d6fb8', '#ffffff'],
];
const NEON_ADS = [
  ['旋風', '#12041f', '#ff4df0'], ['夜市', '#1d0808', '#ffb13d'], ['TURBO', '#04141f', '#3df2ff'], ['拉麵', '#1f0909', '#ff5a4d'], ['電波', '#0b0626', '#a58bff'],
];

function adTexture(THREE, [text, back, front], neon) {
  return signTexture(THREE, 512, neon ? 256 : 112, (ctx, w, h) => {
    ctx.fillStyle = back;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = front;
    ctx.lineWidth = neon ? 10 : 5;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = front;
    if (neon) {
      ctx.shadowColor = front;
      ctx.shadowBlur = 26;
    }
    ctx.font = `900 ${neon ? 150 : 74}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2 + 4, w - 60);
  });
}

function buildTrackside(ctx) {
  const { THREE, track, q, clock, group, neon } = ctx;
  const { half, corner, crossing, landmarks } = trackInfo(track);
  const { pts } = track;
  const n = pts.length;
  const solid = new THREE.MeshLambertMaterial({ vertexColors: true });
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
      && waterDepthLine(track, x, y, near.d) < -8 && !landmarks.some((m) => Math.hypot(m.x - x, m.y - y) < m.r);
  };

  // 起終點拱門
  const s = pts[0];
  const span = track.width + 44;
  const arch = new THREE.Group();
  arch.name = 'gantry';
  const frame = new THREE.Mesh(model.gantry(THREE, span, neon), solid);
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
  arch.position.set(s.x, 0, s.y);
  arch.rotation.y = -s.angle;
  group.add(arch);

  // 看台與觀眾
  const stand = landmarks.find((m) => m.type === 'stand');
  const { geo, seats } = model.grandstand(THREE, neon);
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
  seat.position.set(stand.x, 0, stand.y);
  // 模型面向 -z，轉到面向賽道
  seat.rotation.y = -stand.angle + (stand.side > 0 ? 0 : Math.PI);
  group.add(seat);

  // 急彎外側：箭頭牌與輪胎牆
  const boards = [];
  const tyres = [];
  for (let i = 0; i < n; i++) {
    const bend = corner[i];
    if (Math.abs(bend) < 0.55 || crossing[i]) continue;
    const side = -Math.sign(bend);
    const p = pts[i];
    const at = (off) => [p.x + p.nx * off * side, p.y + p.ny * off * side];
    const facing = -p.angle + (side > 0 ? Math.PI : 0);
    if (i % 4 === 0) {
      const [x, y] = at(half + 74);
      if (isFree(x, y, 40)) boards.push({ x, y, h: groundHeight(track, x, y), rot: facing, flip: side > 0 });
    }
    for (const step of [0, 0.5]) {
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
    group.add(instances(THREE, model.tyreStack(THREE), new THREE.MeshLambertMaterial({ vertexColors: true }), tyres, {
      color: (t) => (neon ? pick([0x26283a, 0xd63fc4], (t.id % 6) / 6) : pick([0x2a2a2c, 0xe9e6df, 0xc23a30], (Math.floor(t.id / 2) % 3) / 3)), name: 'tyres',
    }));
  }

  // 直線路段的廣告看板
  const ads = (neon ? NEON_ADS : ADS).map((a) => adTexture(THREE, a, neon));
  const gap = Math.floor(n / 11);
  for (let i = Math.floor(gap / 2), k = 0; i < n; i += gap) {
    if (crossing[i] || Math.abs(corner[i]) > 0.3) continue;
    const p = pts[i];
    for (const side of [1, -1]) {
      const x = p.x + p.nx * (half + 42) * side;
      const y = p.y + p.ny * (half + 42) * side;
      if (!isFree(x, y, 36)) continue;
      const mat = neon ? new THREE.MeshBasicMaterial({ map: ads[k % ads.length], side: THREE.DoubleSide, toneMapped: false })
        : new THREE.MeshLambertMaterial({ map: ads[k % ads.length], side: THREE.DoubleSide });
      const sign = put(new THREE.PlaneGeometry(74, neon ? 37 : 16), x, y, -p.angle + (side > 0 ? Math.PI : 0), groundHeight(track, x, y) + (neon ? 36 : 11), mat);
      sign.name = 'ad';
      if (neon) for (const dx of [-26, 26]) put(new THREE.CylinderGeometry(1, 1, 22, 6), x + Math.cos(p.angle) * dx, y + Math.sin(p.angle) * dx, 0, 9, new THREE.MeshLambertMaterial({ color: 0x3a3d55 }));
      k++;
      break;
    }
  }

  // 世界邊界的圍欄（場地到這裡為止）；水面上改用浮球
  const posts = [];
  const buoys = [];
  const edge = (x, y, rot) => {
    const h = groundHeight(track, x, y);
    if (trackDistance(track, x, y).d < half + 6) return;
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
  group.add(instances(THREE, model.fence(THREE, neon ? 0x4a4e74 : track.theme.deco === 'trees' ? 0x8a6a48 : 0xf1ede2), solid, posts, { name: 'fence' }));
  if (buoys.length) {
    group.add(instances(THREE, new THREE.SphereGeometry(1, 12, 8), new THREE.MeshLambertMaterial({ color: 0xffffff }), buoys, { color: (_, i) => (i % 2 ? 0xffffff : 0xf0562f), shadow: false, name: 'buoys' }));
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

function buildBay(ctx) {
  const { THREE, track, group, put, tick } = ctx;
  put(model.lighthouse(THREE), 800, 400, 0, 8).name = 'lighthouse';

  // 沙灘傘
  const beach = scatter(track, { seed: 600, count: 900, clear: 34, test: (p) => p.s > -40 && p.s < -18 }).slice(0, 26)
    .map((p) => ({ ...p, h: groundHeight(track, p.x, p.y, p.d), rot: p.k * 6 }));
  const kinds = [[0xe8503a, 0xfdf6e8], [0x2d8fc4, 0xfdf6e8], [0xf2b632, 0xfdf6e8]];
  kinds.forEach(([a, b], i) => {
    const list = beach.filter((_, k) => k % 3 === i);
    if (list.length) group.add(instances(THREE, model.parasol(THREE, a, b), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), list, { name: 'parasols' }));
  });

  // 帆船：湖裡幾艘、外海幾艘，隨波搖晃
  const boatGeo = model.sailboat(THREE);
  const boatMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const boats = [[560, 380, 0.4, 0.8], [1010, 470, 2.4, 0.8], [980, 335, 0.2, 0.7], [420, 1130, 0.3, 1.4], [980, 1260, 2.8, 1.5], [1480, 1080, 0.6, 1.3], [1950, 1040, 2.2, 1.6], [150, 1420, 1.0, 1.7]]
    .map(([x, z, rot, size], i) => {
      const b = put(boatGeo, x, z, rot, WATER_LEVEL - 2, boatMat);
      b.scale.setScalar(size);
      b.castShadow = i < 3;
      return b;
    });
  tick.push((t) => boats.forEach((b, i) => {
    b.position.y = WATER_LEVEL - 2 + Math.sin(t * 1.1 + i * 2) * 0.8;
    b.rotation.z = Math.sin(t * 0.8 + i) * 0.05;
    b.rotation.x = Math.sin(t * 0.9 + i * 1.7) * 0.04;
  }));

  // 山坡上的小鎮
  const homes = scatter(track, {
    seed: 620, count: 700, clear: 60, box: [-420, -520, WORLD.w + 420, WORLD.h - 150],
    test: (p) => outside(p.x, p.y) > 46 && outside(p.x, p.y) < 430 && p.s < -90,
  }).filter((p, i, all) => !all.slice(0, i).some((o) => Math.hypot(o.x - p.x, o.y - p.y) < 74)).slice(0, 90)
    .map((p) => ({ ...p, h: groundHeight(track, p.x, p.y, p.d) - 4, rot: Math.round(p.k * 4) * 0.4 + (p.y < 0 ? 0 : Math.PI / 2), size: 0.95 + p.k * 0.5 }));
  group.add(instances(THREE, model.house(THREE), new THREE.MeshLambertMaterial({ vertexColors: true }), homes, { color: (p) => pick([0xffffff, 0xf6e6c4, 0xf3d2bd, 0xd9e6ee], rand(Math.round(p.x), 3)), name: 'houses' }));
}

function buildForest(ctx) {
  const { THREE, track, put } = ctx;
  for (const m of trackInfo(track).landmarks) {
    if (m.type === 'cabin') put(model.cabin(THREE), m.x, m.y, -m.angle).name = 'cabin';
    if (m.type === 'tent') put(model.tent(THREE, m.angle > 1 ? 0x3f86a8 : 0xe2872f), m.x, m.y, -m.angle).name = 'tent';
  }
}

function buildBalloons(ctx, colors, spots) {
  const { THREE, group, tick } = ctx;
  const list = spots.map(([x, z, h, size], i) => {
    const m = new THREE.Mesh(model.balloon(THREE, ...colors[i % colors.length]), new THREE.MeshLambertMaterial({ vertexColors: true }));
    m.scale.setScalar(size);
    m.name = 'balloon';
    group.add(m);
    return { m, x, z, h };
  });
  tick.push((t) => list.forEach(({ m, x, z, h }, i) => {
    m.position.set(x + Math.sin(t * 0.03 + i) * 90, h + Math.sin(t * 0.25 + i * 2) * 9, z + Math.cos(t * 0.024 + i) * 60);
    m.rotation.y = t * 0.05 + i;
  }));
}

function buildCity(ctx) {
  const { THREE, track, q, group, put, tick, clock } = ctx;
  const { half, crossing, landmarks } = trackInfo(track);
  const { pts } = track;
  const n = pts.length;

  // 街區大樓：離賽場越遠越高，形成天際線
  const list = [];
  let id = 0;
  for (let x = -1500; x <= WORLD.w + 1500; x += 128) {
    for (let z = -1500; z <= WORLD.h + 1500; z += 128) {
      id++;
      const bx = x + (rand(id, 701) - 0.5) * 24;
      const bz = z + (rand(id, 702) - 0.5) * 24;
      const out = outside(bx, bz);
      if (out < 92 || rand(id, 703) < 0.14 || (out > 700 && rand(id, 704) < 0.45)) continue;
      const tall = rand(id, 705) ** 2.4;
      const h = Math.round((60 + smooth(60, 900, out) * 150 + tall * lerp(110, 430, smooth(60, 800, out))) / 13) * 13;
      list.push({ id, x: bx, z: bz, w: 66 + rand(id, 706) * 34, d: 66 + rand(id, 707) * 34, h, color: pick([0x59608a, 0x6a5f8c, 0x4c5a78, 0x70667e], rand(id, 708)) });
      if (tall > 0.4) list.push({ id: id + 9000, x: bx, z: bz, w: 40, d: 40, h: h + 52, color: 0x4c5a78 });
    }
  }
  const walls = tex.facade(THREE, q.small);
  const city = new THREE.Mesh(model.buildings(THREE, list), new THREE.MeshLambertMaterial({ map: walls.map, emissiveMap: walls.glow, emissive: 0xffffff, emissiveIntensity: 0.95, vertexColors: true }));
  city.name = 'city';
  group.add(city);

  // 樓頂的霓虹燈條
  const colors = [0xff3df5, 0x30f2ff, 0xffa63d, 0x8d6bff];
  const trims = list.filter((b) => b.id < 9000 && rand(b.id, 710) < 0.5).flatMap((b) => {
    const color = pick(colors, rand(b.id, 711));
    const y = b.h - 3;
    return [
      { geo: new THREE.BoxGeometry(b.w + 2, 2.2, 1.4), at: [b.x, y, b.z - b.d / 2 - 0.6], color },
      { geo: new THREE.BoxGeometry(b.w + 2, 2.2, 1.4), at: [b.x, y, b.z + b.d / 2 + 0.6], color },
      { geo: new THREE.BoxGeometry(1.4, 2.2, b.d + 2), at: [b.x - b.w / 2 - 0.6, y, b.z], color },
      { geo: new THREE.BoxGeometry(1.4, 2.2, b.d + 2), at: [b.x + b.w / 2 + 0.6, y, b.z], color },
    ];
  });
  const lightMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  group.add(new THREE.Mesh(model.mergeParts(THREE, trims), lightMat));

  // 牆面大招牌
  const faces = list.filter((b) => b.id < 9000 && outside(b.x, b.z) < 260 && b.h > 90);
  const ads = NEON_ADS.map((a) => adTexture(THREE, a, true));
  faces.filter((_, i) => i % 3 === 0).forEach((b, i) => {
    const toX = WORLD.w / 2 - b.x;
    const toZ = WORLD.h / 2 - b.z;
    const alongX = Math.abs(toX / WORLD.w) > Math.abs(toZ / WORLD.h);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(64, 32), new THREE.MeshBasicMaterial({ map: ads[i % ads.length], toneMapped: false }));
    if (alongX) {
      sign.position.set(b.x + Math.sign(toX) * (b.w / 2 + 1.5), b.h * 0.66, b.z);
      sign.rotation.y = (Math.sign(toX) * Math.PI) / 2;
    } else {
      sign.position.set(b.x, b.h * 0.66, b.z + Math.sign(toZ) * (b.d / 2 + 1.5));
      sign.rotation.y = toZ > 0 ? 0 : Math.PI;
    }
    group.add(sign);
  });

  // 賽道兩側的發光護欄，交叉口斷開
  const cut = (i) => crossing[i] || crossing[(i + 1) % n];
  for (const [side, color] of [[-1, 0x30f2ff], [1, 0xff3df5]]) {
    const off = side * (half + 14);
    const rail = new THREE.Mesh(ribbon(THREE, track, () => [[off, 5.4], [off + side * 1.2, 6.8]], { skip: cut }), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, toneMapped: false }));
    rail.name = 'rail';
    const wall = new THREE.Mesh(ribbon(THREE, track, () => [[off, 0], [off, 5.4]], { skip: cut }), new THREE.MeshLambertMaterial({ color: 0x33365a, side: THREE.DoubleSide }));
    const spill = new THREE.Mesh(
      ribbon(THREE, track, () => [[off - side * 34, 0.8, 0], [off, 0.8, 0.5], [off + side * 34, 0.5, 1]], { skip: cut }),
      new THREE.MeshBasicMaterial({ color, map: tex.softSpot(THREE, 64, true), transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
    );
    // 光暈只沿橫向變化
    const uv = spill.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 0.5);
    spill.renderOrder = 2;
    group.add(rail, wall, spill);
  }

  // 路燈、地上的光圈與燈頭光暈
  const lamps = [];
  for (let i = 0, k = 0; i < n; i += 14, k++) {
    const side = k % 2 ? 1 : -1;
    const p = pts[i];
    const x = p.x + p.nx * side * (half + 24);
    const y = p.y + p.ny * side * (half + 24);
    if (trackDistance(track, x, y).d < half + 18) continue;
    lamps.push({ x, y, rot: -Math.atan2(-p.ny * side, -p.nx * side), tx: x - p.nx * side * 24, ty: y - p.ny * side * 24, color: k % 4 < 2 ? 0xffc98a : 0xaad8ff });
  }
  group.add(instances(THREE, model.lampPost(THREE), new THREE.MeshLambertMaterial({ vertexColors: true }), lamps, { name: 'lamps' }));
  const spot = tex.softSpot(THREE, 64);
  const pool = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const glow = { map: spot, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false };
  const discs = instances(THREE, pool, new THREE.MeshBasicMaterial({ ...glow, opacity: 0.4 }), lamps.map((l) => ({ ...l, x: l.tx, y: l.ty, h: 1, size: 190 })), { color: (l) => l.color, shadow: false, name: 'pools' });
  discs.renderOrder = 2;
  group.add(discs);
  const halo = new THREE.BufferGeometry();
  halo.setAttribute('position', new THREE.Float32BufferAttribute(lamps.flatMap((l) => [l.tx, 71, l.ty]), 3));
  halo.setAttribute('color', new THREE.Float32BufferAttribute(lamps.flatMap((l) => new THREE.Color(l.color).toArray()), 3));
  group.add(new THREE.Points(halo, new THREE.PointsMaterial({ ...glow, size: 40, vertexColors: true, sizeAttenuation: true })));

  // 摩天輪
  const wheelAt = landmarks.find((m) => m.type === 'wheel');
  const wheel = new THREE.Group();
  wheel.name = 'wheel';
  const R = 92;
  const ring = [];
  const cabins = [];
  for (const z of [-7, 7]) {
    ring.push({ geo: new THREE.TorusGeometry(R, 1.4, 6, 56), at: [0, 0, z], color: 0x30f2ff });
    ring.push({ geo: new THREE.TorusGeometry(R * 0.62, 0.9, 5, 44), at: [0, 0, z], color: 0xff3df5 });
    for (let i = 0; i < 16; i++) ring.push({ geo: new THREE.BoxGeometry(R * 2, 0.8, 0.8), at: [0, 0, z], rot: [0, 0, (i / 16) * Math.PI], color: i % 2 ? 0x8d6bff : 0x30f2ff, shade: () => 0.55 });
  }
  wheel.add(new THREE.Mesh(model.mergeParts(THREE, ring), lightMat));
  const cabinGeo = model.mergeParts(THREE, [
    { geo: new THREE.CylinderGeometry(6, 5, 9, 10), at: [0, -8, 0], color: 0xffffff },
    { geo: new THREE.ConeGeometry(7, 4, 10), at: [0, -1.5, 0], color: 0xffffff },
  ]);
  for (let i = 0; i < 16; i++) {
    const c = new THREE.Mesh(cabinGeo, new THREE.MeshLambertMaterial({ vertexColors: true, color: pick(colors, (i % 4) / 4), emissive: pick(colors, (i % 4) / 4), emissiveIntensity: 0.35 }));
    wheel.add(c);
    cabins.push(c);
  }
  wheel.position.set(wheelAt.x, R + 24, wheelAt.y);
  group.add(wheel);
  const legs = [];
  for (const z of [-16, 16]) for (const d of [-1, 1]) legs.push({ geo: new THREE.CylinderGeometry(2.4, 3.4, 128, 8), at: [d * 27, 58, z], rot: [0, 0, d * 0.45], color: 0x5a5f8a });
  legs.push({ geo: new THREE.CylinderGeometry(5, 5, 40, 12), at: [0, R + 24, 0], rot: [Math.PI / 2, 0, 0], color: 0x5a5f8a });
  put(model.mergeParts(THREE, legs), wheelAt.x, wheelAt.y, 0, 0);
  tick.push((t) => {
    wheel.rotation.z = t * 0.12;
    cabins.forEach((c, i) => {
      const a = (i / 16) * Math.PI * 2;
      c.position.set(Math.cos(a) * R, Math.sin(a) * R, 0);
      c.rotation.z = -wheel.rotation.z;
    });
  });

  // 全像投影塔
  const towerAt = landmarks.find((m) => m.type === 'tower');
  put(model.mergeParts(THREE, [
    { geo: new THREE.CylinderGeometry(34, 44, 9, 28), at: [0, 4.5, 0], color: 0x3a3d62 },
    { geo: new THREE.CylinderGeometry(5, 9, 130, 14), at: [0, 65, 0], color: 0x55598a },
    { geo: new THREE.SphereGeometry(13, 18, 12), at: [0, 136, 0], color: 0x7a7fc0 },
  ]), towerAt.x, towerAt.y, 0, 0).name = 'tower';
  const rings = [0, 1, 2, 3].map((i) => {
    const r = new THREE.Mesh(new THREE.TorusGeometry(24 + i * 8, 1.1, 6, 48), new THREE.MeshBasicMaterial({ color: colors[i], toneMapped: false }));
    r.position.set(towerAt.x, 136 - i * 26, towerAt.y);
    group.add(r);
    return r;
  });
  tick.push((t) => rings.forEach((r, i) => {
    r.rotation.set(Math.PI / 2 + Math.sin(t * 0.7 + i) * 0.3, Math.cos(t * 0.6 + i * 1.3) * 0.3, 0);
    r.position.y = 136 - i * 26 + Math.sin(t * 0.9 + i) * 5;
  }));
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
  const ctx = { THREE, track, q, neon, mood, clock, group, tick, leafMap: tex.leaves(THREE, q.small) };

  const sky = buildSky(THREE, mood, tex.cloudNoise(THREE, q.small), clock, sun);
  const { mesh: terrain, depth } = buildTerrain(THREE, track, q);
  group.add(terrain, buildRoad(THREE, track, q, neon));
  if (!neon) group.add(buildWater(THREE, terrain, depth, mood, q, clock, sun));

  buildTrackside(ctx);
  const far = scatter(track, {
    seed: 410, count: neon ? 0 : q.farTrees * 4, clear: 60, box: [-1100, -1100, WORLD.w + 1100, WORLD.h + 1100],
    test: (p) => {
      const out = outside(p.x, p.y);
      return out > 24 && out < 1100 && p.s < -60 && (deco === 'trees' || fbm(p.x / 200, p.y / 200, 2, 8) > 0.5);
    },
  }).slice(0, deco === 'trees' ? q.farTrees : Math.round(q.farTrees * 0.6)).map((p, i) => ({
    x: p.x, y: p.y, r: 15 + p.k * 13, kind: deco === 'trees' ? (rand(i, 411) < 0.78 ? 'pine' : 'leaf') : (p.s > -190 && p.y > 500 ? 'palm' : 'leaf'),
  }));
  const inner = treePositions(track);
  if (inner.length || far.length) buildTrees(ctx, inner, far);
  if (!neon) buildUndergrowth(ctx);
  if (deco === 'water') {
    buildBay(ctx);
    buildBalloons(ctx, [[0xe8503a, 0xfff3dc], [0x2d8fc4, 0xf6d34a]], [[500, -700, 430, 150], [1500, -420, 340, 120], [-500, 250, 390, 130]]);
  } else if (deco === 'trees') {
    buildForest(ctx);
    buildBalloons(ctx, [[0xd9482f, 0xf5c542], [0x4a8f6a, 0xf4ead2]], [[2100, -350, 520, 150], [300, -900, 560, 140], [900, 1700, 480, 150]]);
  } else buildCity(ctx);

  const hemi = new THREE.HemisphereLight(mood.skyLight, mood.groundLight, mood.ambient);
  const sunLight = new THREE.DirectionalLight(mood.sunColor, mood.sunPower);
  sunLight.position.copy(sun).multiplyScalar(1700).add(new THREE.Vector3(WORLD.w / 2, 0, WORLD.h / 2));
  sunLight.target.position.set(WORLD.w / 2, 0, WORLD.h / 2);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(q.shadow, q.shadow);
  Object.assign(sunLight.shadow.camera, { left: -980, right: 980, top: 760, bottom: -760, near: 200, far: 3200 });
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
