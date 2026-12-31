// 天空：漸層、太陽與月亮、星星和雲（手機用便宜的 2D 雲，電視走後製時改成有厚度的體積雲）

/** 雲層高度（世界單位，一層樓約 30）與水平尺度；後製的雲影也用同一組數字 */
const CLOUD = { low: 1800, high: 3300, scale: 7600, wind: [0.0019, 0.0008] };

/** 體積雲的密度函式：天空和後製的雲影共用，雲影才會跟天上的雲對得起來 */
export const CLOUD_GLSL = `
  uniform sampler3D uVolume;
  uniform vec2 uCover;
  const float CLOUD_LOW = ${CLOUD.low.toFixed(1)};
  const float CLOUD_HIGH = ${CLOUD.high.toFixed(1)};
  vec3 cloudCoord( vec3 p ) {
    return vec3( p.xz / ${CLOUD.scale.toFixed(1)} + uTime * vec2( ${CLOUD.wind[0]}, ${CLOUD.wind[1]} ), p.y / 5200.0 );
  }
  // 雲的大形狀：0 沒有雲、1 很濃；h 是在雲層裡的高度 0～1
  float cloudShape( vec3 p, float h, float lod ) {
    float n = textureLod( uVolume, cloudCoord( p ), lod ).r;
    // 底部平、頂部圓：越往上要越濃的地方才長得出雲
    n -= smoothstep( 0.15, 1.0, h ) * 0.2 + ( 1.0 - smoothstep( 0.0, 0.12, h ) ) * 0.16;
    return smoothstep( uCover.x, uCover.y, n );
  }
  // 加上小細節：邊緣被侵蝕成一團一團
  float cloudDensity( vec3 p, float h, float lod ) {
    float d = cloudShape( p, h, lod );
    if ( d <= 0.0 ) return 0.0;
    float fine = textureLod( uVolume, cloudCoord( p ) * 4.0 + vec3( 0.37, 0.11, 0.0 ), lod ).g;
    return clamp( d - ( 1.0 - fine ) * 0.5 * ( 1.0 - d * 0.6 ), 0.0, 1.0 );
  }`;

const hash = (i, j, k, seed) => {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 1440662683) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const wrap = (v, n) => ((v % n) + n) % n;
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

const gradients = new Map();
/** 每個格點的亂數梯度（單位球上），同一組 period、seed 只算一次 */
function gradientTable(period, seed) {
  const key = `${period}:${seed}`;
  if (gradients.has(key)) return gradients.get(key);
  const g = new Float32Array(period ** 3 * 3);
  for (let k = 0; k < period; k++) {
    for (let j = 0; j < period; j++) {
      for (let i = 0; i < period; i++) {
        const a = hash(i, j, k, seed) * Math.PI * 2;
        const b = hash(i, j, k, seed + 1) * 2 - 1;
        const r = Math.sqrt(1 - b * b);
        g.set([Math.cos(a) * r, Math.sin(a) * r, b], ((k * period + j) * period + i) * 3);
      }
    }
  }
  gradients.set(key, g);
  return g;
}

/** 可無縫重複的 3D 梯度雜訊（period 個格子一循環），回傳約 0～1 */
export function tileNoise(x, y, z, period, seed) {
  const g = gradientTable(period, seed);
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const z0 = Math.floor(z);
  const fx = x - x0;
  const fy = y - y0;
  const fz = z - z0;
  const ux = fade(fx);
  const uy = fade(fy);
  const uz = fade(fz);
  let sum = 0;
  for (let c = 0; c < 8; c++) {
    const dx = c & 1;
    const dy = (c >> 1) & 1;
    const dz = c >> 2;
    const id = ((wrap(z0 + dz, period) * period + wrap(y0 + dy, period)) * period + wrap(x0 + dx, period)) * 3;
    const dot = g[id] * (fx - dx) + g[id + 1] * (fy - dy) + g[id + 2] * (fz - dz);
    sum += dot * (dx ? ux : 1 - ux) * (dy ? uy : 1 - uy) * (dz ? uz : 1 - uz);
  }
  return sum * 0.9 + 0.5;
}

/** 可無縫重複的 Worley 雜訊：到最近特徵點的距離，反過來（1 = 在點上）變成一團一團 */
function worleyField(size, cells, seed) {
  // 特徵點多存一圈（周圍 1 格），查鄰居時就不用取餘數
  const side = cells + 2;
  const pts = new Float32Array(side ** 3 * 3);
  for (let k = 0; k < side; k++) {
    for (let j = 0; j < side; j++) {
      for (let i = 0; i < side; i++) {
        const id = (wrap(k - 1, cells) * cells + wrap(j - 1, cells)) * cells + wrap(i - 1, cells);
        const o = ((k * side + j) * side + i) * 3;
        pts[o] = i - 1 + hash(id, 0, cells, seed);
        pts[o + 1] = j - 1 + hash(id, 1, cells, seed);
        pts[o + 2] = k - 1 + hash(id, 2, cells, seed);
      }
    }
  }
  const out = new Float32Array(size ** 3);
  const step = cells / size;
  let q = 0;
  for (let z = 0; z < size; z++) {
    const pz = (z + 0.5) * step;
    const cz = Math.floor(pz) + 1;
    for (let y = 0; y < size; y++) {
      const py = (y + 0.5) * step;
      const cy = Math.floor(py) + 1;
      for (let x = 0; x < size; x++) {
        const px = (x + 0.5) * step;
        const cx = Math.floor(px) + 1;
        let best = 9;
        for (let k = cz - 1; k <= cz + 1; k++) {
          for (let j = cy - 1; j <= cy + 1; j++) {
            let o = ((k * side + j) * side + cx - 1) * 3;
            for (let i = 0; i < 3; i++, o += 3) {
              const dx = pts[o] - px;
              const dy = pts[o + 1] - py;
              const dz = pts[o + 2] - pz;
              const d = dx * dx + dy * dy + dz * dz;
              if (d < best) best = d;
            }
          }
        }
        out[q++] = 1 - Math.min(1, Math.sqrt(best));
      }
    }
  }
  return out;
}

const volumes = new Map();

/**
 * 體積雲用的 3D 雜訊（size³，RG 兩個通道，三個方向都能無縫重複；同樣大小只算一次）
 * R：大形狀（梯度雜訊乘上 Worley，平均約 0.5）；G：小細節（Worley）
 */
export function cloudVolume(size = 48) {
  if (volumes.has(size)) return volumes.get(size);
  const n = size ** 3;
  const [w4, w8, w16, d6, d12] = [[4, 31], [8, 32], [16, 33], [6, 41], [12, 42]].map(([c, s]) => worleyField(size, c, s));
  const shape = new Float32Array(n);
  let q = 0;
  let mean = 0;
  for (let z = 0; z < size; z++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let perlin = 0;
        let amp = 0.5;
        for (let o = 0; o < 4; o++) {
          const f = 4 << o;
          perlin += tileNoise((x / size) * f, (y / size) * f, (z / size) * f, f, 20 + o) * amp;
          amp *= 0.5;
        }
        perlin /= 0.9375;
        const billow = w4[q] * 0.625 + w8[q] * 0.25 + w16[q] * 0.125;
        shape[q] = perlin * (0.45 + billow * 0.85);
        mean += shape[q];
        q++;
      }
    }
  }
  mean /= n;
  let dev = 0;
  for (let i = 0; i < n; i++) dev += (shape[i] - mean) ** 2;
  dev = Math.sqrt(dev / n);
  const data = new Uint8Array(n * 2);
  for (let i = 0; i < n; i++) {
    // 調成跟 2D 雲雜訊差不多的分布（平均 0.5、標準差約 0.12），地圖的雲量設定才能共用
    data[i * 2] = Math.max(0, Math.min(255, (0.5 + ((shape[i] - mean) / dev) * 0.12) * 255));
    data[i * 2 + 1] = Math.max(0, Math.min(1, d6[i] * 0.65 + d12[i] * 0.35)) * 255;
  }
  volumes.set(size, data);
  return data;
}

/** 把 3D 雜訊包成貼圖 */
export function volumeTexture(THREE, size = 48) {
  const t = new THREE.Data3DTexture(cloudVolume(size), size, size, size);
  t.format = THREE.RGFormat;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

/**
 * 建立天空球；顏色、太陽、月亮由 daylight.js 每幀更新
 * @param {any} THREE
 * @param {any} mood 開賽時的天色（looks.js 的 MOOD）
 * @param {any} clouds 2D 雲雜訊貼圖
 * @param {{value:number}} clock
 * @param {any} sun 主光方向（和水面、daylight 共用同一個 Vector3）
 * @param {{toon?:boolean|'day'|'dusk'|'festival'}} [o] toon 為 'festival' 時是天燈山城的元宵夜（深藍到靛青、地平線暖橘紫、一輪正圓的大月亮加柔和光暈）；為 'dusk' 時是蘑菇精靈村的黃昏（紫藍到暖粉的漸層、淡紫粉的圓胖雲、少量大顆星星）；為 'day' 時是海盜港的卡通白天（藍色漸層加圓胖的白雲）；為 true 時（整圈卡通風的霓虹高架）只畫乾淨的漸層加大小星星，沒有雲、照片、太陽月亮
 */
export function buildSky(THREE, mood, clouds, clock, sun, { toon = false } = {}) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    fog: false,
    uniforms: {
      uTime: clock,
      uZenith: { value: new THREE.Color(mood.zenith) },
      uHorizon: { value: new THREE.Color(mood.horizon) },
      uHaze: { value: new THREE.Color().setRGB(...[16, 8, 0].map((s) => ((mood.horizon >> s) & 255) / 255)) },
      uSun: { value: sun },
      uDay: { value: new THREE.Vector3(...mood.sun).normalize() },
      uMoon: { value: new THREE.Vector3(...(mood.moon ?? mood.sun)).normalize() },
      uSunColor: { value: new THREE.Color(mood.sunColor) },
      uClouds: { value: clouds },
      uCover: { value: new THREE.Vector2(...mood.clouds) },
      uNight: { value: mood.night },
      uToon: { value: toon === 'festival' ? 4 : toon === 'dusk' ? 3 : toon === 'day' ? 2 : toon ? 1 : 0 },
      uGlare: { value: mood.glare ?? 0 }, // 城市光害：星星變少變暗，地平線一圈暖色的天空輝光
      uVolume: { value: null },
      uSteps: { value: 32 },
      // HDRI 天空背景相關
      uHdriSky: { value: null },     // HDRI 天空圖
      uHdriRot: { value: 0 },        // HDRI 旋轉角（讓太陽方向對得上）
      uHdriTint: { value: new THREE.Color(1, 1, 1) }, // HDRI 調色（白天到黃昏的變化）
      uHdriFade: { value: new THREE.Vector2(0, 0.22) }, // 照片從程式漸層淡入的高度（dir.y 的起點與終點）
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * mat4( mat3( viewMatrix ) ) * vec4( position, 1.0 );
        gl_Position = p.xyww;
      }`,
    fragmentShader: `
      uniform float uTime, uNight, uSteps, uGlare, uToon;
      uniform vec3 uZenith, uHorizon, uHaze, uSun, uDay, uMoon, uSunColor;
      uniform sampler2D uClouds;
      #ifndef VOLUME
      uniform vec2 uCover;
      #endif
      #ifdef HDRI_SKY
      uniform sampler2D uHdriSky;
      uniform float uHdriRot;
      uniform vec3 uHdriTint;
      uniform vec2 uHdriFade;
      #endif
      varying vec3 vDir;
      float hash( vec3 p ) { return fract( sin( dot( p, vec3( 12.99, 78.23, 37.72 ) ) ) * 43758.55 ); }
      // 等距柱狀投影取樣（equirectangular）
      #ifdef HDRI_SKY
      vec3 sampleHdri( vec3 d, float rot ) {
        // 旋轉方向，讓 HDRI 的太陽對準遊戲的光源方向
        float c = cos( rot );
        float s = sin( rot );
        vec3 rd = vec3( d.x * c - d.z * s, d.y, d.x * s + d.z * c );
        // 等距柱狀投影 UV：u = atan2(z, x) / 2π + 0.5, v = asin(y) / π + 0.5
        float u = atan( rd.z, rd.x ) * 0.15915494 + 0.5;
        // 貼圖是 flipY = false，所以圖片第 0 列（天頂那一側）落在 v = 0，
        // 往上看要對到 v = 0，往下看對到 v = 1
        float v = 0.5 - asin( clamp( rd.y, -1.0, 1.0 ) ) * 0.31830988;
        return texture2D( uHdriSky, vec2( u, v ) ).rgb;
      }
      #endif
      #ifdef VOLUME
      ${CLOUD_GLSL}
      float phaseHG( float c, float g ) {
        float g2 = g * g;
        return ( 1.0 - g2 ) / ( 12.566 * pow( 1.0 + g2 - 2.0 * g * c, 1.5 ) );
      }
      // 沿視線穿過雲層：回傳 rgb = 雲本身的光、a = 後面天空還剩多少透過來
      vec4 marchClouds( vec3 ro, vec3 rd, vec3 amb, vec3 lit ) {
        if ( rd.y < 0.012 ) return vec4( 0.0, 0.0, 0.0, 1.0 );
        float t0 = max( 0.0, ( CLOUD_LOW - ro.y ) / rd.y );
        float t1 = min( ( CLOUD_HIGH - ro.y ) / rd.y, t0 + 9000.0 );
        float dt = ( t1 - t0 ) / uSteps;
        // 每個像素起點錯開一點，步數少也不會有一圈一圈的條紋
        float jitter = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
        float t = t0 + dt * jitter;
        float c = dot( rd, uSun );
        float phase = mix( phaseHG( c, 0.62 ), phaseHG( c, -0.18 ), 0.4 ) * 12.566;
        vec3 trans = vec3( 0.0 );
        float T = 1.0;
        for ( int i = 0; i < 64; i++ ) {
          if ( float( i ) >= uSteps || T < 0.02 ) break;
          vec3 p = ro + rd * t;
          float h = ( p.y - CLOUD_LOW ) / ( CLOUD_HIGH - CLOUD_LOW );
          float d = cloudDensity( p, h, 0.0 );
          if ( d > 0.003 ) {
            // 往光的方向取三點，估計被自己擋住多少（自陰影）
            float shade = 0.0;
            for ( int j = 1; j <= 3; j++ ) {
              vec3 q = p + uSun * ( 110.0 * float( j * j ) );
              shade += cloudShape( q, ( q.y - CLOUD_LOW ) / ( CLOUD_HIGH - CLOUD_LOW ), 1.0 ) * float( j );
            }
            float beer = max( exp( - shade * 1.15 ), exp( - shade * 0.3 ) * 0.35 );
            float powder = 1.0 - exp( - d * 6.0 );
            vec3 S = lit * beer * phase * mix( 0.55, 1.0, powder ) + amb * mix( 0.55, 1.15, h );
            float a = exp( - d * dt * 0.0105 );
            trans += T * ( 1.0 - a ) * S;
            T *= a;
          }
          t += dt;
        }
        // 很遠的雲淡進天色裡
        float far = exp( - pow( t0 / 26000.0, 2.0 ) );
        return vec4( trans * far, mix( 1.0, T, far ) );
      }
      #endif
      void main() {
        vec3 dir = normalize( vDir );
        float up = max( dir.y, 0.0 );
        // 卡通風的夜空：深紫到藍的乾淨漸層，加上大小兩種圓圓的星星（黃、桃紅、青、白），不畫雲、照片、太陽與月亮
        if ( uToon > 1.5 ) {
          // 卡通風的白天：乾淨的藍色漸層加圓胖的白雲（每朵由幾個圓疊成，底部平平的），慢慢飄
          vec3 day = mix( uHorizon, uZenith, pow( up, 0.6 ) );
          // 黃昏版：三段漸層，地平線暖粉橘、中段紫、上方紫藍
          if ( uToon > 2.5 ) {
            float gt = pow( up, 0.5 );
            vec3 mid = vec3( 0.6, 0.32, 0.86 );
            day = gt < 0.42 ? mix( uHorizon, mid, gt / 0.42 ) : mix( mid, uZenith, ( gt - 0.42 ) / 0.58 );
          }
          // 元宵夜版：地平線暖橘紫、中段靛青、上方深藍的乾淨三段漸層
          if ( uToon > 3.5 ) {
            float gt = pow( up, 0.5 );
            vec3 mid = vec3( 0.03, 0.07, 0.4 );
            day = gt < 0.2 ? mix( uHorizon, mid, smoothstep( 0.0, 1.0, gt / 0.2 ) ) : mix( mid, uZenith, ( gt - 0.2 ) / 0.8 );
          }
          if ( dir.y > 0.1 ) {
            // 用方位角與仰角當座標（雲不會被拉歪）：每格最多一朵，三到五個圓球疊成、底部平平的胖雲，水平擺放、數量少而大
            float el = asin( clamp( dir.y, -1.0, 1.0 ) );
            vec2 g = vec2( atan( dir.z, dir.x ) * cos( el ) * 2.2 + uTime * 0.004, ( el - 0.12 ) * 4.2 );
            vec2 cell = floor( g );
            vec2 f = fract( g ) - 0.5;
            float seed = hash( vec3( cell, 3.0 ) );
            if ( seed > 0.62 && cell.y < 2.0 ) {
              vec2 c0 = vec2( ( hash( vec3( cell, 7.0 ) ) - 0.5 ) * 0.12, -0.12 + ( hash( vec3( cell, 9.0 ) ) - 0.5 ) * 0.1 );
              vec2 q = f - c0;
              float k = 0.5 + hash( vec3( cell, 5.0 ) ) * 0.5;
              float d = 1e3;
              d = min( d, length( q - vec2( -0.27, 0.0 ) * k ) - 0.13 * k );
              d = min( d, length( q - vec2( -0.1, 0.07 ) * k ) - 0.19 * k );
              d = min( d, length( q - vec2( 0.1, 0.09 ) * k ) - 0.21 * k );
              d = min( d, length( q - vec2( 0.28, 0.0 ) * k ) - 0.14 * k );
              float bottom = smoothstep( -0.13 * k, -0.125 * k, q.y );
              float body = ( 1.0 - smoothstep( 0.0, 0.012, d ) ) * bottom;
              float fade = smoothstep( 0.1, 0.25, dir.y );
              vec3 cloud = mix( vec3( 0.88, 0.94, 1.0 ), vec3( 1.0 ), smoothstep( -0.1, 0.12, q.y ) );
              // 黃昏版：淡紫粉的雲，底部偏紫、頂部偏粉白
              if ( uToon > 2.5 ) cloud = mix( vec3( 0.8, 0.66, 0.96 ), vec3( 1.0, 0.86, 0.96 ), smoothstep( -0.1, 0.12, q.y ) );
              // 元宵夜版：底部是暗靛紫，頂部被月光染成暖粉白
              if ( uToon > 3.5 ) cloud = mix( vec3( 0.2, 0.16, 0.5 ), vec3( 0.95, 0.72, 0.5 ), smoothstep( -0.1, 0.12, q.y ) );
              day = mix( day, cloud, body * fade );
            }
          }
          // 黃昏版：少量大顆的星星（淡黃、粉白、青白），只在高處，慢慢閃
          if ( uToon > 2.5 ) {
            vec3 sp = dir * 30.0;
            vec3 sc = floor( sp );
            float ss = hash( sc + 31.0 );
            if ( ss > 0.945 ) {
              vec3 sat = sc + vec3( 0.5 ) + ( vec3( hash( sc + 5.0 ), hash( sc + 9.0 ), hash( sc + 13.0 ) ) - 0.5 ) * 0.4;
              float glow = smoothstep( 0.46, 0.26, length( sp - sat ) );
              float pk = hash( sc + 21.0 );
              vec3 tint = pk < 0.5 ? vec3( 1.0, 0.95, 0.6 ) : pk < 0.8 ? vec3( 1.0, 0.9, 0.96 ) : vec3( 0.8, 1.0, 0.96 );
              float tw = 0.8 + 0.2 * sin( uTime * 1.3 + ss * 90.0 );
              day = mix( day, tint, glow * smoothstep( 0.18, 0.4, dir.y ) * tw );
            }
          }
          // 元宵夜版：一輪又大又圓的月亮（正圓、乾淨的奶油色，沒有任何紋路），外面一圈柔和的光暈
          if ( uToon > 3.5 ) {
            float ang = acos( clamp( dot( dir, uMoon ), -1.0, 1.0 ) );
            day += vec3( 1.0, 0.78, 0.5 ) * ( exp( - ang * ang / 0.03 ) * 0.34 + exp( - ang * ang / 0.2 ) * 0.1 );
            float disc = 1.0 - smoothstep( 0.115, 0.123, ang );
            day = mix( day, vec3( 1.0, 0.95, 0.74 ), disc );
          }
          gl_FragColor = vec4( day, 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor.rgb = mix( uHaze, gl_FragColor.rgb, smoothstep( 0.0, 0.17, dir.y ) );
          return;
        }
        if ( uToon > 0.5 ) {
          vec3 toon = mix( uHorizon, uZenith, pow( up, 0.55 ) );
          float fadeUp = smoothstep( 0.04, 0.3, dir.y );
          for ( int layer = 0; layer < 2; layer++ ) {
            float scale = layer == 0 ? 150.0 : 42.0;
            float radius = layer == 0 ? 0.26 : 0.3;
            float rate = layer == 0 ? 0.993 : 0.972;
            vec3 p = dir * scale;
            vec3 cell = floor( p );
            float seed = hash( cell + float( layer ) * 17.0 );
            if ( seed > rate ) {
              vec3 at = cell + vec3( 0.5 ) + ( vec3( hash( cell + 5.0 ), hash( cell + 9.0 ), hash( cell + 13.0 ) ) - 0.5 ) * 0.4;
              float d = length( p - at );
              float glow = smoothstep( radius, radius * 0.55, d );
              float pick = hash( cell + 21.0 );
              vec3 tint = pick < 0.5 ? vec3( 1.0 ) : pick < 0.7 ? vec3( 1.0, 0.82, 0.12 ) : pick < 0.85 ? vec3( 1.0, 0.25, 0.64 ) : vec3( 0.15, 0.86, 1.0 );
              float twinkle = 0.75 + 0.25 * sin( uTime * 1.6 + seed * 90.0 );
              toon = mix( toon, tint, glow * fadeUp * twinkle );
            }
          }
          gl_FragColor = vec4( toon, 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor.rgb = mix( uHaze, gl_FragColor.rgb, smoothstep( 0.0, 0.17, dir.y ) );
          return;
        }
        // 程式版天空漸層
        vec3 gradSky = mix( uHorizon, uZenith, pow( up, 0.5 ) );
        #ifdef HDRI_SKY
        // 有 HDRI 時：用 HDRI 圖當底，乘上天色調變
        vec3 hdriCol = sampleHdri( dir, uHdriRot ) * uHdriTint;
        // 混合：HDRI 當底，程式版天空的漸層作為調色參考
        vec3 hdriSky = hdriCol * ( 0.5 + gradSky * 0.5 );
        // 全景照片的下半部是拍攝當下的地面（沙灘、樹叢、岩石），絕對不能讓它出現在天空球上。
        // 越接近地平線就越淡回程式算的漸層天空，交界才不會看到一圈深色的地景
        vec3 col = mix( gradSky, hdriSky, smoothstep( uHdriFade.x, uHdriFade.y, dir.y ) );
        #else
        vec3 col = gradSky;
        #endif
        // 太陽：天黑後看不到；接近地平線時旁邊有一大片暖色
        float sunVis = ( 1.0 - smoothstep( 0.55, 0.9, uNight ) ) * smoothstep( -0.035, 0.015, uDay.y );
        float s = max( dot( dir, uDay ), 0.0 );
        float low = 1.0 - smoothstep( 0.0, 0.35, uDay.y );
        col += uSunColor * sunVis * ( pow( s, 1400.0 ) * 14.0 + pow( s, 90.0 ) * 0.35 + pow( s, 7.0 ) * 0.16 + pow( s, 3.0 ) * low * 0.3 * ( 1.0 - up ) );
        // 星星與月亮
        float dark = smoothstep( 0.3, 0.9, uNight );
        vec3 cell = floor( dir * 210.0 );
        // 光害越重，看得到的星星越少、越暗，而且只剩天頂附近看得到
        float star = step( 0.9965 + uGlare * 0.0031, hash( cell ) ) * smoothstep( 0.05 + uGlare * 0.42, 0.4 + uGlare * 0.42, up ) * dark * ( 1.0 - uGlare * 0.8 );
        col += star * ( 0.35 + 0.65 * abs( sin( uTime * 1.4 + hash( cell + 3.0 ) * 40.0 ) ) );
        // 市區燈火把地平線一帶的天空打亮（暖橘偏洋紅），越往天頂越淡
        col += uGlare * dark * vec3( 0.17, 0.085, 0.13 ) * pow( 1.0 - min( up, 1.0 ), 10.0 );
        float moonVis = smoothstep( 0.15, 0.7, uNight ) * smoothstep( -0.02, 0.03, uMoon.y );
        float m = max( dot( dir, uMoon ), 0.0 );
        vec3 moonColor = mix( vec3( 0.92, 0.94, 1.0 ), uSunColor, 0.4 );
        float disc = smoothstep( 0.9982, 0.9986, m ) * moonVis;
        col = mix( col, moonColor * ( 1.1 - 0.35 * texture2D( uClouds, dir.xz * 5.0 ).g ), disc );
        col += moonColor * moonVis * ( pow( m, 260.0 ) * 0.35 + pow( m, 18.0 ) * 0.05 );
        // 光害重的夜空：雲不是被月亮照白的，是被底下的城市燈火映成暖紫，頂上反而更暗
        float lightUp = mix( 1.25, 0.16, uNight ) * ( 1.0 - uGlare * 0.5 );
        #ifdef VOLUME
        // 雲底的環境光：白天是天空色，夜晚被城市或燈火從下面照亮一點
        vec3 amb = mix( mix( uHorizon, uZenith, 0.5 ) * 0.5, uHorizon * 0.55, uNight ) + uGlare * vec3( 0.085, 0.04, 0.065 );
        vec4 cloud = marchClouds( cameraPosition, dir, amb, mix( uSunColor, vec3( 1.0 ), 0.25 ) * lightUp );
        col = col * cloud.a + cloud.rgb;
        #else
        if ( up > 0.005 ) {
          vec2 uv = dir.xz / ( up + 0.16 ) * 0.115 + uTime * vec2( 0.0009, 0.0004 );
          float n = texture2D( uClouds, uv ).r * 0.68 + texture2D( uClouds, uv * 3.1 ).g * 0.32;
          float cover = smoothstep( uCover.x, uCover.y, n ) * smoothstep( 0.0, 0.16, up );
          float toward = texture2D( uClouds, uv + uSun.xz * 0.018 ).r * 0.68 + texture2D( uClouds, ( uv + uSun.xz * 0.018 ) * 3.1 ).g * 0.32;
          float lit = clamp( 0.62 + ( n - toward ) * 4.5 - ( n - uCover.x ) * 0.7, 0.0, 1.0 );
          vec3 bright = mix( uSunColor, vec3( 1.0 ), 0.5 ) * lightUp;
          vec3 shadow = mix( uHorizon, uZenith, 0.35 ) * mix( 0.72, 0.6, uNight );
          col = mix( col, mix( shadow, bright, lit ), cover * 0.94 );
        }
        #endif
        gl_FragColor = vec4( col, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        // 地平線附近換成霧色：uHaze 和場景的霧用同一個值（直接畫到畫布時是色調映射後的 sRGB，走 HDR 時是線性色）
        gl_FragColor.rgb = mix( uHaze, gl_FragColor.rgb, smoothstep( 0.0, 0.17, dir.y ) );
        // 極輕微的抖動（約半個色階的三角分佈雜訊），把漸層的色階斷層打散
        float dn = fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
        float dn2 = fract( sin( dot( gl_FragCoord.xy + 17.0, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
        gl_FragColor.rgb += ( dn + dn2 - 1.0 ) / 255.0;
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 20), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  sky.name = 'sky';
  return sky;
}

/**
 * 改用體積雲（後製管線呼叫；手機不用）
 * 天空改成最後才畫，被房子、山擋住的像素就不用算雲
 * @param {number} steps 每條視線最多走幾步（上限 64）
 */
export function useVolumeClouds(THREE, sky, steps, size = 48) {
  const u = sky.material.uniforms;
  u.uVolume.value ??= volumeTexture(THREE, size);
  u.uSteps.value = Math.max(4, Math.min(64, Math.round(steps)));
  if (!sky.material.defines?.VOLUME) {
    sky.material.defines = { ...sky.material.defines, VOLUME: 1 };
    sky.material.needsUpdate = true;
  }
  sky.renderOrder = 1e6;
}

/**
 * 啟用 HDRI 天空背景（高畫質電腦用；手機不用）
 * @param {any} sky 天空球 mesh
 * @param {any} texture HDRI 天空貼圖
 * @param {[number,number,number]} sunDir 遊戲的太陽方向（mood.sun）
 * @param {[number,number]|null} [fade] 照片淡入的高度 [起, 終]，每張地圖各自設定，沒給就用預設
 */
export function useHdriSky(sky, texture, sunDir, fade) {
  const u = sky.material.uniforms;
  u.uHdriSky.value = texture;
  u.uHdriFade.value.set(fade?.[0] ?? 0, fade?.[1] ?? 0.22);
  // 計算旋轉角：讓 HDRI 的亮處大致對準遊戲的太陽方向
  // HDRI 的太陽通常在 +X 附近（經度 0），遊戲的太陽方向是 sunDir
  // 旋轉角 = atan2(sunDir.z, sunDir.x)
  u.uHdriRot.value = Math.atan2(sunDir[2], sunDir[0]);
  if (!sky.material.defines?.HDRI_SKY) {
    sky.material.defines = { ...sky.material.defines, HDRI_SKY: 1 };
    sky.material.needsUpdate = true;
  }
}

/**
 * 更新 HDRI 的天色調變（白天到黃昏的變化）
 * @param {any} sky 天空球 mesh
 * @param {[number,number,number]} tint RGB 調色（1,1,1 = 無變化）
 */
export function updateHdriTint(sky, tint) {
  const u = sky.material.uniforms;
  if (u.uHdriTint) {
    u.uHdriTint.value.setRGB(tint[0], tint[1], tint[2]);
  }
}
