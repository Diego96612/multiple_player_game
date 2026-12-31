// 地面網格與水面
// 電腦（PBR）優先用照片材質：依坡度、高度、離河與離路的距離混合五層，陡的地方三向投影；
// 載不到照片材質時退回原本程式算出來的四層細節圖，手機用 Lambert
import { WORLD } from './tracks.js';
import { STRATA, WATER_LEVEL, clamp01, fbm, groundColor, groundDistance, groundSample, rand, rockColor, smooth, trackInfo, waterLine } from './terrain.js';
import { addDetail, chain, detailTexture } from './materials.js';
import { groundRecipe, photoKit } from './photo-materials.js';
import * as tex from './textures.js';

/** 一塊有幾格；整張網格的格數會補到剛好是它的倍數 */
const CHUNK = 8;
/** 格子最粗不超過這麼大，遠處的山才不會變成一根根尖角 */
const MAX_CELL = 56;
/** 離賽道這麼近的地方一律用最細的格子（含路肩、護欄與碎石區） */
const LOD_NEAR = 220;
/** 這個距離以外再粗一級 */
const LOD_MID = 700;

/** 中間密、外面疏的格線座標；格數補到 CHUNK 的倍數，分塊才切得整齊 */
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
  // 補到 CHUNK 的倍數（只補外側，補的那幾圈更遠更疏）
  while ((out.length - 1) % CHUNK !== 0) {
    gap *= 1.13;
    hi += gap;
    out.push(hi);
  }
  return out;
}

/**
 * 每一塊的細緻度：0 是原本的格子，每加 1 級格子邊長變兩倍。
 * 離賽道越遠越粗，但格子本身已經很大的遠景不再變粗；相鄰兩塊最多差一級。
 */
function chunkLevels(track, xs, zs, cu, cv) {
  const level = new Int8Array(cu * cv);
  for (let cj = 0; cj < cv; cj++) {
    for (let ci = 0; ci < cu; ci++) {
      const i0 = ci * CHUNK;
      const j0 = cj * CHUNK;
      const x = (xs[i0] + xs[i0 + CHUNK]) / 2;
      const z = (zs[j0] + zs[j0 + CHUNK]) / 2;
      const reach = Math.hypot(xs[i0 + CHUNK] - xs[i0], zs[j0 + CHUNK] - zs[j0]) / 2;
      const d = Math.max(0, groundDistance(track, x, z).d - reach);
      const cell = Math.max(xs[i0 + CHUNK] - xs[i0], zs[j0 + CHUNK] - zs[j0]) / CHUNK;
      const room = Math.floor(Math.log2(Math.max(1, MAX_CELL / cell)));
      level[cj * cu + ci] = Math.min(d < LOD_NEAR ? 0 : d < LOD_MID ? 1 : 2, room, Math.log2(CHUNK));
    }
  }
  // 相鄰兩塊最多差一級，接縫才只要補中點
  for (let pass = 0; pass < 3; pass++) {
    for (let cj = 0; cj < cv; cj++) {
      for (let ci = 0; ci < cu; ci++) {
        const k = cj * cu + ci;
        let low = 9;
        if (ci > 0) low = Math.min(low, level[k - 1]);
        if (ci + 1 < cu) low = Math.min(low, level[k + 1]);
        if (cj > 0) low = Math.min(low, level[k - cu]);
        if (cj + 1 < cv) low = Math.min(low, level[k + cu]);
        level[k] = Math.min(level[k], low + 1);
      }
    }
  }
  return level;
}

/**
 * 依分塊細緻度拼出地面網格：每塊自己的格距，交界處把細的那一側多出來的頂點
 * 壓到粗的那一側的邊線上（取兩端的平均），接縫就不會裂開
 */
function gridMesh(THREE, xs, zs, level, cu, cv, vertex) {
  const w = xs.length;
  const pos = [];
  const seen = new Map();
  const at = (i, j) => {
    const key = j * w + i;
    let v = seen.get(key);
    if (v === undefined) {
      v = pos.length / 3;
      seen.set(key, v);
      pos.push(xs[i], vertex(xs[i], zs[j], v), zs[j]);
    }
    return v;
  };
  const idx = [];
  for (let cj = 0; cj < cv; cj++) {
    for (let ci = 0; ci < cu; ci++) {
      const step = 1 << level[cj * cu + ci];
      const i0 = ci * CHUNK;
      const j0 = cj * CHUNK;
      for (let j = j0; j < j0 + CHUNK; j += step) {
        for (let i = i0; i < i0 + CHUNK; i += step) {
          const a = at(i, j);
          const b = at(i, j + step);
          const c = at(i + step, j);
          const d = at(i + step, j + step);
          idx.push(a, b, c, c, b, d);
        }
      }
    }
  }
  // 交界：補中點高度
  const mend = (i, j, di, dj, step) => {
    const lo = pos[at(i, j) * 3 + 1];
    const hi = pos[at(i + di * step * 2, j + dj * step * 2) * 3 + 1];
    pos[at(i + di * step, j + dj * step) * 3 + 1] = (lo + hi) / 2;
  };
  for (let cj = 0; cj < cv; cj++) {
    for (let ci = 0; ci < cu; ci++) {
      const k = cj * cu + ci;
      const step = 1 << level[k];
      const i0 = ci * CHUNK;
      const j0 = cj * CHUNK;
      if (ci > 0 && level[k - 1] > level[k]) for (let j = j0; j < j0 + CHUNK; j += step * 2) mend(i0, j, 0, 1, step);
      if (ci + 1 < cu && level[k + 1] > level[k]) for (let j = j0; j < j0 + CHUNK; j += step * 2) mend(i0 + CHUNK, j, 0, 1, step);
      if (cj > 0 && level[k - cu] > level[k]) for (let i = i0; i < i0 + CHUNK; i += step * 2) mend(i, j0, 1, 0, step);
      if (cj + 1 < cv && level[k + cu] > level[k]) for (let i = i0; i < i0 + CHUNK; i += step * 2) mend(i, j0 + CHUNK, 1, 0, step);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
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
    // 側面看過去的窄面 det 會是 0 或溢位，normalize 零向量、Inf 都是 NaN，就退回原本的法線
    vec3 b = abs( det ) * n - grad;
    float l = dot( b, b );
    return l > 1e-24 && l < 1e30 ? b * inversesqrt( l ) : n;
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

/** 照片材質的地面著色器：五層（主地面、次地面、水邊、岩壁、岩階），
 *  每層兩種尺度、各自旋轉，權重用低頻雜訊打散，所以看不出重複的格子；
 *  陡的地方用三向投影，垂直面貼岩壁、水平面貼岩階 */
const PHOTO_FRAGMENT = (wet) => `
  uniform sampler2D uColA, uNrhA, uColB, uNrhB, uColC, uNrhC, uColR, uNrhR, uColL, uNrhL;
  uniform float uRelief;
  ${wet ? 'uniform sampler2D uColW, uNrhW;\n  uniform vec3 uWetTint;\n  uniform vec3 uWet; // x 一張圖蓋多大 y 旋轉 z 粗糙度' : ''}
  uniform vec3 uTint[ 5 ];
  uniform float uSize[ 5 ];
  uniform float uAngle[ 5 ];
  uniform float uRough[ 5 ];
  uniform vec2 uSlope;
  uniform vec3 uStrataLow, uStrataHigh;
  uniform vec4 uStrata; // x 低 y 高 z 細層強度 w 開關
  uniform float uStreak, uGain, uBump;
  varying vec3 vSurf;
  varying vec3 vWorldPos;
  varying vec3 vWorldNor;
  vec2 spin( vec2 p, float a ) {
    float s = sin( a );
    float c = cos( a );
    return vec2( c * p.x - s * p.y, s * p.x + c * p.y );
  }

  // 地面的真凹凸：整片地面用同一個高度場推一次，不逐層算。
  // 逐層算要多跑三十次取樣，太貴；地面各層的起伏尺度本來就差不多，
  // 共用一個高度場近看已經夠有深度（石子、草根的交界會錯開）
  vec2 reliefXz( sampler2D nrh, vec2 xz0, float size, float angle, vec2 dir ) {
    const int STEPS = 6;
    float layer = 1.0 / float( STEPS );
    vec2 stepXz = dir * layer;
    float cur = 1.0;
    vec2 p = xz0;
    float h = texture2D( nrh, spin( p, angle ) / size ).b;
    for ( int i = 0; i < STEPS; i++ ) {
      if ( h >= cur ) break;
      p -= stepXz;
      cur -= layer;
      h = texture2D( nrh, spin( p, angle ) / size ).b;
    }
    vec2 prev = p + stepXz;
    float after = h - cur;
    float before = texture2D( nrh, spin( prev, angle ) / size ).b - cur - layer;
    return mix( p, prev, clamp( after / max( after - before, 1e-4 ), 0.0, 1.0 ) );
  }
  /** 一層的取樣：回傳 rgb 顏色、a 高度，法線的 xy（已轉到世界的 x、z）用 out 帶回來 */
  vec4 photoLayer( sampler2D col, sampler2D nrh, vec2 p, float size, float ang, float mw, out vec2 nxy ) {
    vec2 u0 = spin( p, ang ) / size;
    vec2 u1 = spin( p, ang + 2.4 ) / ( size * 2.9 ) + 0.37;
    vec3 c = mix( texture2D( col, u0 ).rgb, texture2D( col, u1 ).rgb, mw );
    vec3 n = texture2D( nrh, u0 ).rgb;
    vec2 t = n.xy * 2.0 - 1.0;
    nxy = spin( vec2( t.x, - t.y ), - ang );
    return vec4( c, n.b );
  }
  /** 用高度在世界座標裡算凹凸（三向投影沒有切線，只能這樣算） */
  vec3 worldBump( vec3 n, float h, vec3 p ) {
    vec3 sx = dFdx( p );
    vec3 sy = dFdy( p );
    vec3 r1 = cross( sy, n );
    vec3 r2 = cross( n, sx );
    float det = dot( sx, r1 );
    vec3 grad = sign( det ) * ( dFdx( h ) * r1 + dFdy( h ) * r2 );
    // 側面看過去的窄面 det 會是 0 或溢位，normalize 零向量、Inf 都是 NaN，就退回原本的法線
    vec3 b = abs( det ) * n - grad;
    float l = dot( b, b );
    return l > 1e-24 && l < 1e30 ? b * inversesqrt( l ) : n;
  }
`;
const PHOTO_BLEND = (wet) => `
  vec3 tn = normalize( vWorldNor );
  float slope = sqrt( max( 0.0, 1.0 - tn.y * tn.y ) ) / max( tn.y, 0.05 );
  vec2 xz = vWorldPos.xz;
  #ifdef GROUND_RELIEF
    // 近處才算：遠看看不出來，而且每個像素要多跑六次取樣。
    // 地面幾乎是水平的，所以視線往地面裡推的方向就是 xz 除以 y 分量；
    // 掠角（順著賽道看出去）時 y 很小，要夾住不然會推到天邊
    vec3 gView = normalize( cameraPosition - vWorldPos );
    float gDepth = uRelief / ( 1.0 + length( vWorldPos - cameraPosition ) * 0.01 );
    xz = reliefXz( uNrhA, xz, uSize[ 0 ], uAngle[ 0 ], gView.xz / clamp( abs( gView.y ), 0.3, 1.0 ) * gDepth );
  #endif
  // 低頻雜訊：兩種尺度的比重一直變，遠看才不會出現重複的方格
  float mw = 0.26 + texture2D( uNrhB, xz / 1900.0 ).b * 0.46;
  vec2 nA, nB, nC, nL;
  vec4 lA = photoLayer( uColA, uNrhA, xz, uSize[ 0 ], uAngle[ 0 ], mw, nA );
  vec4 lB = photoLayer( uColB, uNrhB, xz, uSize[ 1 ], uAngle[ 1 ], mw, nB );
  vec4 lC = photoLayer( uColC, uNrhC, xz, uSize[ 2 ], uAngle[ 2 ], mw, nC );
  vec4 lL = photoLayer( uColL, uNrhL, xz, uSize[ 4 ], uAngle[ 4 ], mw, nL );
  // 高度混合：石子和草葉從交界處冒出來，交界不會是模糊的一片
  float wC = vSurf.y;
  float wB = vSurf.x;
  float wA = max( 0.0, 1.0 - wB - wC );
  vec3 hw = vec3( lA.a * 0.6 + wA, lB.a * 0.6 + wB, lC.a * 0.6 + wC );
  vec3 bw = max( hw - max( max( hw.x, hw.y ), hw.z ) + 0.26, 0.0 );
  bw /= bw.x + bw.y + bw.z;
  vec3 softCol = lA.rgb * uTint[ 0 ] * bw.x + lB.rgb * uTint[ 1 ] * bw.y + lC.rgb * uTint[ 2 ] * bw.z;
  vec2 softNor = nA * bw.x + nB * bw.y + nC * bw.z;
  float softRough = uRough[ 0 ] * bw.x + uRough[ 1 ] * bw.y + uRough[ 2 ] * bw.z;
${wet ? `  // 濕沙帶：潮水剛退的那一條，換成濕沙的照片、顏色壓暗、表面比較平滑
  vec2 nW;
  vec4 lW = photoLayer( uColW, uNrhW, xz, uWet.x, uWet.y, mw, nW );
  softCol = mix( softCol, lW.rgb * uWetTint, vSurf.z );
  softNor = mix( softNor, nW, vSurf.z );
  softRough = mix( softRough, uWet.z, vSurf.z );
` : ''}  // 岩石：三向投影，兩個垂直面貼岩壁、水平面貼岩階
  vec3 w3 = pow( abs( tn ), vec3( 4.0 ) );
  w3 /= w3.x + w3.y + w3.z;
  vec2 uzy = spin( vWorldPos.zy, uAngle[ 3 ] ) / uSize[ 3 ];
  vec2 uxy = spin( vWorldPos.xy, uAngle[ 3 ] + 1.7 ) / uSize[ 3 ];
  vec3 cliffCol = texture2D( uColR, uzy ).rgb * w3.x + texture2D( uColR, uxy ).rgb * w3.z;
  vec3 cliffNrh = texture2D( uNrhR, uzy ).rgb * w3.x + texture2D( uNrhR, uxy ).rgb * w3.z;
  vec3 rockCol = cliffCol * uTint[ 3 ] + lL.rgb * uTint[ 4 ] * w3.y;
  float rockH = cliffNrh.b + lL.a * w3.y;
  float rockRough = mix( uRough[ 3 ], uRough[ 4 ], w3.y );
  if ( uStrata.w > 0.5 ) {
    // 砂岩的層色：低處黃褐、高處紅褐，層與層之間有點起伏
    float k = smoothstep( uStrata.x, uStrata.y, vWorldPos.y + ( cliffNrh.b - 0.5 ) * 46.0 );
    rockCol *= mix( uStrataLow, uStrataHigh, k ) * ( 1.0 - uStrata.z * smoothstep( 0.35, 0.5, abs( fract( vWorldPos.y / 26.0 ) - 0.5 ) ) );
  }
  // 雨水沿著岩壁流下來留下的深色岩漆
  float streak = texture2D( uNrhR, vec2( ( vWorldPos.x + vWorldPos.z ) / 110.0, vWorldPos.y / 420.0 ) ).b;
  rockCol *= mix( 1.0, 1.0 - uStreak, smoothstep( 0.55, 0.85, streak ) );
  float wr = smoothstep( 0.4, 0.62, smoothstep( uSlope.x, uSlope.y, slope ) + ( rockH - 0.5 ) * 0.4 );
  diffuseColor.rgb *= mix( softCol, rockCol, wr ) * uGain * mix( 1.0, ${wet ? '0.94' : '0.72'}, vSurf.z );
  // 近看要有法線細節，遠看要淡掉才不會閃爍（加上 mipmap 與各向異性）
  float near = 1.0 / ( 1.0 + length( vWorldPos - cameraPosition ) * 0.0055 );
  vec3 flatNor = normalize( tn + vec3( softNor.x, 0.0, softNor.y ) * uBump * near );
  vec3 rockNor = worldBump( tn, rockH * 2.6 * near, vWorldPos );
  vec3 worldNor = normalize( mix( flatNor, rockNor, wr ) );
  float photoRough = mix( softRough, rockRough, wr ) * mix( 1.0, ${wet ? '0.8' : '0.45'}, vSurf.z );
`;

/** 照片材質的地面材質：把配方的五層貼圖和數值接到 MeshStandardMaterial 上 */
function photoTerrainMaterial(THREE, kit, recipe, relief = 0) {
  const slots = [recipe.a, recipe.b, recipe.c, recipe.rock, recipe.ledge];
  const maps = slots.map((s) => kit.maps(s.slot));
  const info = slots.map((s) => kit.info(s.slot));
  const vec3 = ([r, g, b]) => new THREE.Vector3(r, g, b);
  const st = recipe.strata;
  const uniforms = {
    uColA: { value: maps[0].col }, uNrhA: { value: maps[0].nrh },
    uColB: { value: maps[1].col }, uNrhB: { value: maps[1].nrh },
    uColC: { value: maps[2].col }, uNrhC: { value: maps[2].nrh },
    uColR: { value: maps[3].col }, uNrhR: { value: maps[3].nrh },
    uColL: { value: maps[4].col }, uNrhL: { value: maps[4].nrh },
    uTint: { value: slots.map((s) => vec3(s.tint)) },
    uSize: { value: slots.map((s) => s.size) },
    uAngle: { value: slots.map((s) => s.angle) },
    uRough: { value: info.map((m) => Math.min(1, Math.max(0.3, m.rough))) },
    uSlope: { value: new THREE.Vector2(...recipe.slope) },
    uStrataLow: { value: vec3(st ? st.low : [1, 1, 1]) },
    uStrataHigh: { value: vec3(st ? st.high : [1, 1, 1]) },
    uStrata: { value: new THREE.Vector4(st ? st.from : 0, st ? st.to : 1, st ? st.bands : 0, st ? 1 : 0) },
    uStreak: { value: recipe.streak },
    uGain: { value: recipe.gain ?? 1.22 },
    uBump: { value: recipe.bump ?? 1.5 },
    uRelief: { value: relief },
  };
  const wet = recipe.wet;
  if (wet) {
    const w = kit.maps(wet.slot);
    Object.assign(uniforms, {
      uColW: { value: w.col }, uNrhW: { value: w.nrh },
      uWetTint: { value: vec3(wet.tint) },
      uWet: { value: new THREE.Vector3(wet.size, wet.angle, wet.rough ?? 0.5) },
    });
  }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, envMapIntensity: 0.5 });
  mat.uniforms = uniforms; // 場景釋放時會一起釋放這些貼圖
  // 真凹凸只開在高畫質（looks.js 的 relief）
  const relieved = relief > 0;
  chain(mat, `terrain-photo${wet ? '-wet' : ''}${relieved ? '-relief' : ''}`, (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `attribute vec3 surf;\nvarying vec3 vSurf;\nvarying vec3 vWorldPos;\nvarying vec3 vWorldNor;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vSurf = surf;\n  vWorldPos = position;\n  vWorldNor = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${relieved ? '#define GROUND_RELIEF\n' : ''}${PHOTO_FRAGMENT(wet)}\nvoid main() {`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${PHOTO_BLEND(wet)}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = photoRough;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  normal = normalize( ( viewMatrix * vec4( worldNor, 0.0 ) ).xyz );');
  });
  return mat;
}

/** 照片顏色圖的亮度平均（線性），拿來正規化，疊上去才不會整片變暗 */
function photoGain(THREE, kit, slot) {
  const c = new THREE.Color().setRGB(...kit.info(slot).avg.map((v) => v / 255), THREE.SRGBColorSpace);
  return 1 / Math.max(0.05, c.r * 0.299 + c.g * 0.587 + c.b * 0.114);
}

/** 霓虹城的鋪面：在程式畫的地磚上再乘一層柏油照片的顆粒 */
function addPavedPhoto(THREE, mat, kit, recipe) {
  const uniforms = { uPaved: { value: kit.maps(recipe.a.slot).col }, uPavedSize: { value: 1 / recipe.a.size }, uPavedGain: { value: photoGain(THREE, kit, recipe.a.slot) } };
  Object.assign((mat.uniforms ??= {}), uniforms);
  chain(mat, 'paved-photo', (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n  uniform sampler2D uPaved;\n  uniform float uPavedSize, uPavedGain;')
      .replace('#include <roughnessmap_fragment>', `
        vec2 pavedUv = vTriPos.xz * uPavedSize;
        vec3 pavedCol = mix( texture2D( uPaved, pavedUv ).rgb, texture2D( uPaved, pavedUv * 0.33 + 0.21 ).rgb, 0.45 );
        diffuseColor.rgb *= pavedCol * uPavedGain;
        #include <roughnessmap_fragment>`);
  });
}

/** 手機（Lambert）版的地面：照片顏色圖兩種大小混合，頂點色負責這一區的色調 */
function photoLambertTerrain(THREE, kit, recipe, paved) {
  const slot = recipe.a.slot;
  const mat = new THREE.MeshLambertMaterial({ map: kit.maps(slot).col, vertexColors: true });
  const gain = photoGain(THREE, kit, slot);
  const scale = 150 / recipe.a.size; // 頂點的 uv 是世界座標除以 150
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      vec3 fineDetail = texture2D( map, vMapUv * ${scale.toFixed(4)} ).rgb;
      vec3 wideDetail = texture2D( map, vMapUv * ${(scale * 0.31).toFixed(4)} + 0.21 ).rgb;
      diffuseColor.rgb *= mix( fineDetail, wideDetail, 0.45 ) * ${gain.toFixed(3)};`);
  };
  mat.customProgramCacheKey = () => `terrain-photo-low${paved}`;
  return mat;
}

export function buildTerrain(THREE, track, q) {
  const xs = axis(WORLD.w, q.fine);
  const zs = axis(WORLD.h, q.fine);
  const cu = (xs.length - 1) / CHUNK;
  const cv = (zs.length - 1) / CHUNK;
  const nears = [];
  const wet = [];
  const geo = gridMesh(THREE, xs, zs, chunkLevels(track, xs, zs, cu, cv), cu, cv, (x, z) => {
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
  const kit = photoKit(THREE, q);
  const recipe = groundRecipe(deco);
  const photo = kit && pbr;
  const { half } = trackInfo(track);
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const uv = q.pbr ? null : new Float32Array(p.count * 2);
  const col = new Float32Array(p.count * 3);
  const surf = pbr ? new Float32Array(p.count * 3) : null;
  const depth = new Float32Array(p.count);
  const c = new THREE.Color();
  // 照片材質的層權重照配方算：shore 是「離河多近、而且夠低」，dry 是「低頻雜訊畫出來的乾燥地帶」
  const layerWeight = (w, x, z, h, shore) => (w.by === 'shore'
    ? smooth(w.near, w.far, shore) * smooth(w.high, w.high * 0.5, h)
    : smooth(w.at - 0.17, w.at + 0.13, fbm(x / w.scale, z / w.scale, 3, 441)) * w.max);
  const mean = [0, 0, 0];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    const h = p.getY(i);
    const ny = Math.max(0.05, n.getY(i));
    // PBR 的岩壁在著色器裡依每個像素的坡度上色，頂點色只給底色
    const [r, g, b] = groundColor(track, x, z, h, nears[i], pbr ? 0 : Math.sqrt(1 - ny * ny) / ny);
    c.setRGB(clamp01(r / 255), clamp01(g / 255), clamp01(b / 255), THREE.SRGBColorSpace);
    col.set([c.r, c.g, c.b], i * 3);
    mean[0] += c.r;
    mean[1] += c.g;
    mean[2] += c.b;
    if (uv) uv.set([x / 150, z / 150], i * 2);
    depth[i] = paved ? -9 : wet[i];
    if (surf) {
      const d = nears[i].d;
      const shore = waterLine(track, x, z);
      let dirt;
      let sand;
      if (photo) {
        // 配方版：c 是水邊那一層，b 是次地面（河邊綠帶或乾燥高地），兩層不重疊
        sand = layerWeight(recipe.c.weight, x, z, h, shore);
        dirt = layerWeight(recipe.b.weight, x, z, h, shore);
        if (recipe.roadDust) dirt = Math.max(dirt, smooth(half + recipe.roadDust, half + 8, d));
        dirt *= 1 - sand;
      } else {
        // 泥土：路邊被壓過的地、谷底的乾地；砂：水邊；濕：快碰到水的地方
        const dry = deco === 'valley' ? smooth(0.45, 0.7, fbm(x / 210, z / 210, 3, 441)) * 0.75 : smooth(0.62, 0.8, fbm(x / 260, z / 260, 3, 441)) * 0.5;
        sand = deco === 'water' ? smooth(-300, -170, shore) * smooth(34, 18, h) : smooth(-100, -40, shore) * smooth(24, 12, h);
        dirt = Math.max(smooth(half + 46, half + 8, d), dry) * (1 - sand);
      }
      // 濕度：配方有濕沙帶時用它的範圍（海灣的潮間帶比較寬），否則只有快碰到水的地方才算濕
      const [dryAt, wetAt] = (photo && recipe.wet?.span) || [-6, -0.5];
      surf.set([dirt, sand, smooth(dryAt, wetAt, depth[i])], i * 3);
    }
  }
  // 照片材質接手顏色以後，頂點色只留「這一區偏哪個色調」，所以除掉整張圖的平均
  if (photo) {
    for (let k = 0; k < 3; k++) mean[k] = Math.max(0.02, mean[k] / p.count);
    for (let i = 0; i < col.length; i++) col[i] = Math.min(1.8, Math.max(0.5, col[i] / mean[i % 3]));
  }
  if (uv) geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  let mat;
  if (photo) {
    geo.setAttribute('surf', new THREE.BufferAttribute(surf, 3));
    // 地面的凹凸深度用世界單位：一層貼圖蓋幾十個單位，起伏抓不到一個單位
    mat = photoTerrainMaterial(THREE, kit, recipe, q.relief ? 0.8 : 0);
  } else if (pbr) {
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
    // 霓虹城的人行地面：平實的地磚，載得到照片材質就再疊一層柏油的顆粒
    mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, envMapIntensity: 0.8 });
    addDetail(THREE, mat, detailTexture(THREE, 'paving', q.small, q.aniso), 48, 0.5);
    if (kit) addPavedPhoto(THREE, mat, kit, recipe);
  } else if (kit) {
    // 手機：一張照片顏色圖當細節，兩種大小混合，頂點色負責這一區的色調
    mat = photoLambertTerrain(THREE, kit, recipe, paved);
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

// [淺處, 深處] 或 [淺處, 中段, 深處]；峽谷照參考照片用藍綠色（約 #3FB8B0～#2A8C8A）
// 海灣照實景照片分三段：淺灘碧綠 → 外海藍綠 → 深海藍，壓低飽和度，不是整片一樣的亮藍
const WATERS = {
  water: [0x5aa294, 0x35707e, 0x163c58], trees: [0x5f8f78, 0x12404a], valley: [0x55c6b8, 0x1f7e7c], lantern: [0x4a6a8a, 0x101c3c],
};
/** 岸邊成排捲上來的白浪（只有海灣這種外海才有） */
const SURF = { water: 1 };

export function buildWater(THREE, track, terrain, depth, mood, q, clock, sun, toon = false) {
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
  // toon 為 true 是海盜港的海，給三個顏色的陣列（淺、中、深）則是別張卡通地圖的水（森林用青綠色）
  const tones = Array.isArray(toon) ? toon : toon ? [0x2fd0c0, 0x22aadd, 0x1e8fe0] : WATERS[track.theme.deco];
  const [shallow, middle, deepest] = tones.length > 2 ? tones : [tones[0], tones[0], tones[1]];
  const rapids = track.theme.deco === 'valley' ? 1 : 0; // 只有峽谷的河有淺灘白浪
  const surf = SURF[track.theme.deco] ?? 0;
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uShallow: { value: new THREE.Color(shallow) },
      uMid: { value: new THREE.Color(middle) },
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
    fragmentShader: toon ? `
      #include <fog_pars_fragment>
      uniform float uTime;
      uniform sampler2D uWaves;
      uniform vec3 uShallow, uMid, uDeep;
      varying float vDepth;
      varying vec3 vWorld;
      // 卡通海：青綠、淺藍、海藍三層色塊，加上少量慢慢動的白色波紋帶與岸邊的白邊，沒有反射與高光
      void main() {
        vec2 p = vWorld.xz;
        float a = texture2D( uWaves, p / 300.0 + uTime * vec2( 0.006, 0.003 ) ).x;
        float wade = vDepth + ( a - 0.5 ) * 4.0;
        vec3 col = wade < 11.0 ? uShallow : wade < 44.0 ? uMid : uDeep;
        float band = sin( vDepth * 0.3 - uTime * 0.45 + a * 1.5 );
        float foam = smoothstep( 0.94, 0.985, band ) * smoothstep( 4.0, 12.0, vDepth ) * ( 1.0 - smoothstep( 70.0, 110.0, vDepth ) );
        foam += smoothstep( 3.6, 0.9, vDepth );
        // 少量白色短波紋：用低頻的亮度圖，只取最亮的一小撮
        float rip = texture2D( uWaves, p / 640.0 + vec2( uTime * 0.01, uTime * 0.005 ) ).x;
        foam += smoothstep( 0.64, 0.7, rip ) * smoothstep( 0.0, 0.3, sin( p.x / 37.0 + p.y / 53.0 + uTime * 0.3 ) ) * 0.7 * smoothstep( 10.0, 24.0, vDepth );
        col = mix( col, vec3( 1.0 ), clamp( foam, 0.0, 1.0 ) );
        float alpha = max( smoothstep( 0.0, 6.0, vDepth ) * 0.96, clamp( foam, 0.0, 1.0 ) );
        gl_FragColor = vec4( col, alpha * smoothstep( -0.35, 0.05, vDepth ) );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }` : `
      #include <fog_pars_fragment>
      uniform float uTime;
      uniform sampler2D uWaves;
      uniform vec3 uShallow, uMid, uDeep, uZenith, uHorizon, uSun, uSunColor;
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
        // 水色由淺到深分兩段內插：淺灘先轉到中段的藍綠，再慢慢沉成深海藍
        float wade = vDepth + slope.x * 3.0;
        vec3 body = mix( mix( uShallow, uMid, smoothstep( 0.4, 9.0, wade ) ), uDeep, smoothstep( 9.0, 52.0, wade ) );
        vec3 col = mix( body * 0.85, sky, min( fresnel, 0.85 ) );
        float spark = pow( max( dot( bounce, uSun ), 0.0 ), 420.0 );
        col += uSunColor * spark * 2.2;
        float lap = sin( vDepth * 3.2 - uTime * 1.5 + a.x * 3.0 ) * 0.5 + 0.5;
        float foam = smoothstep( 1.0, 0.1, vDepth ) + smoothstep( 3.4, 0.4, vDepth ) * lap * 0.55;
        // 淺灘的白浪：水淺的地方成片翻起白花，沙洲邊緣最明顯
        float rip = texture2D( uWaves, p / 88.0 + uTime * vec2( 0.05, 0.021 ) ).z;
        foam += ${rapids.toFixed(2)} * smoothstep( 6.5, 0.6, vDepth ) * smoothstep( 0.42, 0.82, rip ) * 1.1;
        // 外海的白浪線：成排的浪順著等深線（也就是順著海岸）往岸上捲，最靠岸的那一條最白
        float roll = sin( vDepth * 0.78 - uTime * 2.1 + a.y * 1.6 + b.x * 0.8 );
        foam += ${surf.toFixed(2)} * ( smoothstep( 11.0, 1.0, vDepth ) * smoothstep( 0.3, 0.96, roll ) * 0.85
          + smoothstep( 2.2, 0.15, vDepth ) * 0.55 );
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
