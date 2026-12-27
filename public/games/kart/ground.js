// 地面網格與水面（電腦用 PBR：草地、泥土、岩石、砂依坡度和地點混合；手機用 Lambert）
import { WORLD } from './tracks.js';
import { STRATA, WATER_LEVEL, clamp01, fbm, groundColor, groundDistance, groundSample, rand, rockColor, smooth, trackInfo, waterLine } from './terrain.js';
import { addDetail, chain, detailTexture } from './materials.js';
import * as tex from './textures.js';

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

/** 一張可以無縫重複的細節圖：R 明暗、G 高低、B 粗糙，都是 0~1 */
function layerTexture(THREE, size, aniso, at) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [a, h, r] = at(x / size, y / size, x, y);
      const q = (y * size + x) * 4;
      data[q] = clamp01(a) * 255;
      data[q + 1] = clamp01(h) * 255;
      data[q + 2] = clamp01(r) * 255;
      data[q + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

/** 圓形的小石子：每格一顆，回傳 [高度 0~1, 這顆的編號] */
function pebbles(u, v, cells, seed) {
  const cx = Math.floor(u * cells);
  const cy = Math.floor(v * cells);
  let best = [0, 0];
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const gx = (((cx + i) % cells) + cells) % cells;
      const gy = (((cy + j) % cells) + cells) % cells;
      const id = gx + gy * cells;
      const px = (cx + i + rand(id, seed)) / cells;
      const py = (cy + j + rand(id, seed + 1)) / cells;
      const r = (0.25 + rand(id, seed + 2) * 0.3) / cells;
      const d = Math.hypot(u - px, v - py) / r;
      if (d < 1 && Math.sqrt(1 - d * d) > best[0]) best = [Math.sqrt(1 - d * d), id];
    }
  }
  return best;
}

/** 四種地面的細節圖 */
function groundLayers(THREE, size, aniso) {
  // 草：底下一層土，上面一根一根交錯的草葉
  const blades = new Float32Array(size * size);
  for (let i = 0; i < (size * size) / 9; i++) {
    let x = rand(i, 43) * size;
    let y = rand(i, 44) * size;
    const lean = (rand(i, 45) - 0.5) * 1.6;
    const len = 4 + rand(i, 47) * 8;
    for (let k = 0; k < len; k++) {
      const q = (Math.floor(y) % size) * size + (Math.floor(x) % size);
      blades[q] = Math.max(blades[q], 0.35 + (k / len) * 0.65);
      x = (x + lean + size) % size;
      y = (y + 1) % size;
    }
  }
  const grass = layerTexture(THREE, size, aniso, (u, v, x, y) => {
    const b = blades[y * size + x];
    const f = fbm(u * 8, v * 8, 4, 401, 8);
    return [0.62 + b * 0.36 + (f - 0.5) * 0.2, b * 0.8 + f * 0.2, 0.86 + (1 - b) * 0.14];
  });
  // 泥土：小石子、乾裂的土塊
  const dirt = layerTexture(THREE, size, aniso, (u, v) => {
    const [stone, id] = pebbles(u, v, 22, 411);
    const f = fbm(u * 10, v * 10, 4, 412, 10);
    const crack = smooth(0.012, 0, Math.abs(fbm(u * 6, v * 6, 3, 413, 6) - 0.5));
    const tone = stone > 0 ? 0.78 + rand(id, 414) * 0.3 : 0.74 + f * 0.24;
    return [tone - crack * 0.25, Math.max(stone * 0.8, f * 0.35) - crack * 0.3 + 0.1, stone > 0 ? 0.72 : 0.95];
  });
  // 岩石：脊狀的裂紋和風化的斑塊
  const rock = layerTexture(THREE, size, aniso, (u, v) => {
    const a = 1 - Math.abs(fbm(u * 4, v * 4, 5, 421, 4) * 2 - 1);
    const b = 1 - Math.abs(fbm(u * 13, v * 13, 4, 422, 13) * 2 - 1);
    const pit = fbm(u * 30, v * 30, 2, 423, 30);
    return [0.58 + a * 0.26 + b * 0.16 - smooth(0.85, 1, b) * 0.1, a * 0.6 + b * 0.3 + pit * 0.1, 0.8 + pit * 0.2];
  });
  // 砂：被風和水吹出來的細波紋
  const sand = layerTexture(THREE, size, aniso, (u, v) => {
    const f = fbm(u * 5, v * 5, 3, 431, 5);
    const ripple = 0.5 + 0.5 * Math.sin((v * 22 + f * 3) * Math.PI * 2);
    const grain = rand(Math.floor(u * size) + Math.floor(v * size) * size, 432);
    return [0.86 + grain * 0.12 + ripple * 0.04, ripple * 0.6 + grain * 0.4, 0.9 + grain * 0.1];
  });
  return { grass, dirt, rock, sand };
}

/** PBR 地面的著色器改寫：四層細節依權重和高度混合，岩石用三面投影，峽谷的岩壁畫上一層層的砂岩 */
const TERRAIN_FRAGMENT = `
  uniform sampler2D uGrass, uDirt, uRock, uSand;
  uniform vec3 uRockColor;
  uniform vec3 uStrata[ 8 ];
  uniform float uStrataOn;
  varying vec3 vSurf;
  varying vec3 vWorldPos;
  varying vec3 vWorldNor;
  vec3 twoScale( sampler2D map, vec2 p, float size ) {
    return mix( texture2D( map, p / size ).rgb, texture2D( map, p.yx / ( size * 3.7 ) + 0.37 ).rgb, 0.4 );
  }
  vec3 triplanar( sampler2D map, vec3 p, vec3 n, float size ) {
    vec3 w = pow( abs( n ), vec3( 4.0 ) );
    w /= w.x + w.y + w.z;
    return twoScale( map, p.zy, size ) * w.x + twoScale( map, p.xz, size ) * w.y + twoScale( map, p.xy, size ) * w.z;
  }
  vec3 strata( vec3 p, float warp ) {
    float k = ( p.y + warp ) / 15.0 + sin( p.y * 0.061 ) * 0.35;
    float i = floor( k );
    vec3 c = mix( uStrata[ int( mod( i, 8.0 ) ) ], uStrata[ int( mod( i + 1.0, 8.0 ) ) ], smoothstep( 0.72, 1.0, k - i ) );
    // 每一層裡面還有細細的層理
    c *= 1.0 - 0.07 * smoothstep( 0.4, 0.5, abs( fract( k * 4.0 ) - 0.5 ) );
    // 雨水沿著岩壁流下來留下的深色岩漆
    float streak = texture2D( uRock, vec2( ( p.x + p.z ) / 70.0, p.y / 900.0 ) ).r;
    return c * mix( 1.0, 0.68, smoothstep( 0.62, 0.86, streak ) );
  }
  vec3 terrainBump( vec3 n, float h, float face ) {
    vec3 sx = dFdx( - vViewPosition );
    vec3 sy = dFdy( - vViewPosition );
    vec3 r1 = cross( sy, n );
    vec3 r2 = cross( n, sx );
    float det = dot( sx, r1 ) * face;
    vec3 grad = sign( det ) * ( dFdx( h ) * r1 + dFdy( h ) * r2 );
    return normalize( abs( det ) * n - grad );
  }
`;
const TERRAIN_BLEND = `
  vec3 tn = normalize( vWorldNor );
  float slope = sqrt( max( 0.0, 1.0 - tn.y * tn.y ) ) / max( tn.y, 0.05 );
  vec2 xz = vWorldPos.xz;
  vec3 g = twoScale( uGrass, xz, 34.0 );
  vec3 d = twoScale( uDirt, xz, 41.0 );
  vec3 s = twoScale( uSand, xz, 47.0 );
  vec3 r = triplanar( uRock, vWorldPos, tn, 96.0 );
  // 高度混合：石子和草葉從交界處冒出來，交界不會是模糊的一片
  float wd = vSurf.x;
  float ws = vSurf.y;
  float wg = max( 0.0, 1.0 - wd - ws );
  vec3 hw = vec3( g.g * 0.6 + wg, d.g * 0.6 + wd, s.g * 0.6 + ws );
  vec3 bw = max( hw - max( max( hw.x, hw.y ), hw.z ) + 0.28, 0.0 );
  bw /= bw.x + bw.y + bw.z;
  float wr = smoothstep( 0.4, 0.62, smoothstep( 0.5, 0.95, slope ) + ( r.g - 0.5 ) * 0.4 );
  vec3 soft = g * bw.x + d * bw.y + s * bw.z;
  vec3 rockTone = uStrataOn > 0.5 ? strata( vWorldPos, ( texture2D( uRock, xz / 1300.0 ).g - 0.5 ) * 60.0 ) : uRockColor;
  diffuseColor.rgb *= soft.r * 1.22;
  diffuseColor.rgb = mix( diffuseColor.rgb, rockTone * r.r * 1.3, wr );
  diffuseColor.rgb *= mix( 1.0, 0.72, vSurf.z );
  float groundBump = mix( soft.g * ( bw.x * 0.7 + bw.y * 1.1 + bw.z * 0.4 ), r.g * 3.2, wr );
  float groundRough = mix( soft.b * mix( 0.95, 0.5, vSurf.z ), r.b * 0.92, wr );
`;

export function buildTerrain(THREE, track, q) {
  const xs = axis(WORLD.w, q.fine);
  const zs = axis(WORLD.h, q.fine);
  const nears = [];
  const wet = [];
  const geo = gridMesh(THREE, xs, zs, (x, z) => {
    const near = groundDistance(track, x, z);
    const [h, depth] = groundSample(track, x, z, near);
    nears.push(near);
    wet.push(depth);
    return h;
  });
  geo.computeVertexNormals();
  const deco = track.theme.deco;
  const paved = deco === 'neon';
  const pbr = q.pbr && !paved;
  const { half } = trackInfo(track);
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const uv = q.pbr ? null : new Float32Array(p.count * 2);
  const col = new Float32Array(p.count * 3);
  const surf = pbr ? new Float32Array(p.count * 3) : null;
  const depth = new Float32Array(p.count);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    const h = p.getY(i);
    const ny = Math.max(0.05, n.getY(i));
    // PBR 的岩壁在著色器裡依每個像素的坡度上色，頂點色只給底色
    const [r, g, b] = groundColor(track, x, z, h, nears[i], pbr ? 0 : Math.sqrt(1 - ny * ny) / ny);
    c.setRGB(clamp01(r / 255), clamp01(g / 255), clamp01(b / 255), THREE.SRGBColorSpace);
    col.set([c.r, c.g, c.b], i * 3);
    if (uv) uv.set([x / 150, z / 150], i * 2);
    depth[i] = paved ? -9 : wet[i];
    if (surf) {
      // 泥土：路邊被壓過的地、谷底的乾地；砂：水邊；濕：快碰到水的地方
      const d = nears[i].d;
      const shore = waterLine(track, x, z);
      const dry = deco === 'valley' ? smooth(0.45, 0.7, fbm(x / 210, z / 210, 3, 441)) * 0.75 : smooth(0.62, 0.8, fbm(x / 260, z / 260, 3, 441)) * 0.5;
      const sand = deco === 'water' ? smooth(-120, -70, shore) * smooth(30, 16, h) : smooth(-50, -20, shore) * smooth(24, 12, h);
      const dirt = Math.max(smooth(half + 46, half + 8, d), dry) * (1 - sand);
      surf.set([dirt, sand, smooth(-6, -0.5, depth[i])], i * 3);
    }
  }
  if (uv) geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  let mat;
  if (pbr) {
    geo.setAttribute('surf', new THREE.BufferAttribute(surf, 3));
    const layers = groundLayers(THREE, q.small, q.aniso);
    const linear = ([r, g, b]) => new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
    const uniforms = {
      uGrass: { value: layers.grass }, uDirt: { value: layers.dirt }, uRock: { value: layers.rock }, uSand: { value: layers.sand },
      uRockColor: { value: linear(rockColor(track)) }, uStrata: { value: STRATA.map(linear) }, uStrataOn: { value: deco === 'valley' ? 1 : 0 },
    };
    mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, envMapIntensity: 0.5 });
    mat.uniforms = uniforms; // 場景釋放時會一起釋放這些貼圖
    chain(mat, 'terrain-pbr', (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = `attribute vec3 surf;\nvarying vec3 vSurf;\nvarying vec3 vWorldPos;\nvarying vec3 vWorldNor;\n${shader.vertexShader}`
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vSurf = surf;\n  vWorldPos = position;\n  vWorldNor = normal;');
      // 輔助函式要放在 vViewPosition 宣告之後，所以插在 main 前面
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', `${TERRAIN_FRAGMENT}\nvoid main() {`)
        .replace('#include <color_fragment>', `#include <color_fragment>\n${TERRAIN_BLEND}`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = groundRough;')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  normal = terrainBump( normal, groundBump, faceDirection );');
    });
  } else if (paved && q.pbr) {
    // 霓虹城的人行地面：平實的地磚
    mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, envMapIntensity: 0.8 });
    addDetail(THREE, mat, detailTexture(THREE, 'paving', q.small, q.aniso), 48, 0.5);
  } else {
    mat = new THREE.MeshLambertMaterial({ map: tex.groundDetail(THREE, q.tex, q.aniso, paved), vertexColors: true });
    // 同一張細節圖用兩種大小相乘，遠看才不會有重複的格子
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
        vec3 fineDetail = texture2D( map, vMapUv ).rgb;
        vec3 wideDetail = texture2D( map, vMapUv * 0.137 + 0.31 ).rgb;
        diffuseColor.rgb *= fineDetail * wideDetail * ${paved ? '3.4' : '3.0'};`);
    };
    mat.customProgramCacheKey = () => `terrain${paved}`;
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return { mesh, depth };
}

const WATERS = { water: [0x4fd0c4, 0x0b4f86], trees: [0x5f8f78, 0x12404a], valley: [0x6aa898, 0x1a4a58], lantern: [0x4a6a8a, 0x101c3c] };

export function buildWater(THREE, track, terrain, depth, mood, q, clock, sun) {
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
  // 走後製時畫面的 alpha 記錄「1 - 反射強度」（見 post.js 的 markReflective）：
  // 顏色照一般半透明混合，alpha 改成乘上 (1 - 水的不透明度)，水越深越不透明、反射越強
  mat.blending = THREE.CustomBlending;
  mat.blendSrc = THREE.SrcAlphaFactor;
  mat.blendDst = THREE.OneMinusSrcAlphaFactor;
  mat.blendSrcAlpha = THREE.ZeroFactor;
  mat.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  mat.uniforms.uTime = clock;
  mat.uniforms.uSun = { value: sun };
  mat.uniforms.uWaves = { value: tex.waveNormals(THREE, q.small) };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'water';
  mesh.renderOrder = 1;
  return mesh;
}
