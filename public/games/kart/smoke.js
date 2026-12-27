// 體積感煙霧：面片用流動的雜訊侵蝕出形狀，依年齡由濃變淡，受太陽與環境光影響，由遠到近排序後混合
import { fbm } from './terrain.js';

const NOISE_SIZE = 128;
const cache = new WeakMap();

/** 可以無縫重複的雜訊貼圖：RGBA 是四層不同頻率的 fbm（形狀、細節、兩個扭曲方向） */
function noiseTexture(THREE) {
  if (cache.has(THREE)) return cache.get(THREE);
  const n = NOISE_SIZE;
  const data = new Uint8Array(n * n * 4);
  const cells = [[4, 940, 4], [10, 950, 3], [3, 960, 3], [3, 970, 3]];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      cells.forEach(([c, seed, oct], ch) => {
        data[(y * n + x) * 4 + ch] = Math.round(Math.min(1, fbm((x / n) * c, (y / n) * c, oct, seed, c) * 1.25) * 255);
      });
    }
  }
  const tex = new THREE.DataTexture(data, n, n);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  cache.set(THREE, tex);
  return tex;
}

const VERTEX = `
attribute vec3 aPos;
attribute vec4 aInfo;   // 大小、年齡 0~1、種子、旋轉
attribute vec4 aColor;  // 顏色（不含透明度）、透明度
attribute vec3 aExtra;  // 地面高度、種類（0 煙、1 碎屑）、長寬比
varying vec2 vUv;
varying vec4 vInfo;
varying vec4 vColor;
varying float vKind;
varying float vFloor;
varying float vHeight;
void main() {
  vec4 c = viewMatrix * vec4( aPos, 1.0 );
  vec2 q = position.xy;
  vUv = q;
  vec2 off = q * aInfo.x;
  if ( aExtra.y > 0.5 ) {
    // 碎屑：長條形，跟著旋轉翻滾
    float s = sin( aInfo.w );
    float k = cos( aInfo.w );
    off = vec2( off.x * aExtra.z * k - off.y * s, off.x * aExtra.z * s + off.y * k );
  }
  c.xy += off;
  // 這個點在世界裡的高度，煙碰到地面時用來淡出
  vHeight = aPos.y + viewMatrix[ 1 ].x * off.x + viewMatrix[ 1 ].y * off.y;
  vFloor = aExtra.x;
  vInfo = aInfo;
  vKind = aExtra.y;
  // 太靠近鏡頭就淡出，不會擋住畫面
  vColor = vec4( aColor.rgb, aColor.a * smoothstep( 14.0, 56.0, -c.z ) );
  gl_Position = projectionMatrix * c;
}`;

// 預乘透明度：colorspace / tonemapping 先處理顏色，最後才乘上透明度
const FRAGMENT = `
uniform sampler2D uNoise;
uniform vec3 uSun;
uniform vec3 uSunColor;
uniform vec3 uAmbient;
varying vec2 vUv;
varying vec4 vInfo;
varying vec4 vColor;
varying float vKind;
varying float vFloor;
varying float vHeight;

float body( vec2 p, float f, float seed ) {
  // 兩次取樣：先抓一個扭曲方向，再沿著扭曲後的座標讀形狀，等於雜訊在翻滾
  vec2 flow = vec2( seed * 7.31, seed * 3.17 ) + vec2( 0.0, -f * 0.55 );
  vec2 w = texture2D( uNoise, p * 0.32 + flow ).ba - 0.5;
  vec2 q = p * 0.5 + w * ( 0.35 + 1.1 * f ) + flow * 1.3;
  float a = texture2D( uNoise, q ).r;
  float b = texture2D( uNoise, q * 2.1 + 0.37 ).g;
  return a * 0.72 + b * 0.28;
}

void main() {
  float r2 = dot( vUv, vUv );
  if ( r2 > 1.0 ) discard;
  float f = vInfo.y;
  float seed = vInfo.z;
  vec3 up = viewMatrix[ 1 ].xyz;
  vec3 L = normalize( mat3( viewMatrix ) * uSun );
  float alpha;
  vec3 N;
  float thick;
  if ( vKind > 0.5 ) {
    // 碎屑：邊緣清楚的小塊，用粗糙的法線表現立體感
    float edge = 1.0 - smoothstep( 0.55, 1.0, r2 + ( texture2D( uNoise, vUv * 0.7 + seed ).g - 0.5 ) * 0.5 );
    alpha = edge * vColor.a;
    N = normalize( vec3( vUv * 0.9, sqrt( max( 0.0, 1.0 - r2 ) ) ) );
    thick = 0.0;
  } else {
    float cs = cos( vInfo.w );
    float sn = sin( vInfo.w );
    vec2 rp = vec2( vUv.x * cs - vUv.y * sn, vUv.x * sn + vUv.y * cs );
    float h = body( rp, f, seed );
    float r = sqrt( r2 );
    // 越老邊緣越破碎，核心先淡；剛噴出來時是密實的團
    float broken = mix( 0.35, 1.25, smoothstep( 0.0, 0.8, f ) );
    float d = ( 1.0 - r ) * 1.7 + ( h - 0.5 ) * broken * 1.6 - f * 0.55;
    float dens = smoothstep( 0.0, 0.85, d ) * ( 1.0 - smoothstep( 0.62, 1.0, r ) );
    alpha = dens * vColor.a;
    thick = dens * ( 1.0 - 0.5 * f );
#ifdef LOW
    N = normalize( vec3( vUv + ( h - 0.5 ) * 0.5, sqrt( max( 0.0, 1.0 - r2 ) ) + 0.2 ) );
#else
    // 球面加上雜訊高低的梯度，推得出翻捲的亮暗面
    float e = 0.045;
    float hx = body( rp + vec2( e, 0.0 ), f, seed );
    float hy = body( rp + vec2( 0.0, e ), f, seed );
    vec2 g = vec2( hx - h, hy - h ) / e;
    vec2 gv = vec2( g.x * cs + g.y * sn, -g.x * sn + g.y * cs );
    N = normalize( vec3( vUv - gv * 0.16, sqrt( max( 0.0, 1.0 - r2 ) ) * 0.9 + 0.12 ) );
#endif
  }
  if ( alpha < 0.004 ) discard;
  // 碰到地面柔邊
  alpha *= smoothstep( vFloor - 3.0, vFloor + 4.0 + vInfo.x * 0.6, vHeight );

  float nl = dot( N, L );
  float wrap = clamp( ( nl + 0.45 ) / 1.45, 0.0, 1.0 );
  float sky = 0.5 + 0.5 * dot( N, up );
  vec3 amb = uAmbient * mix( 0.42, 1.1, sky );
  // 逆光：太陽在煙的後面時，薄的地方會透亮
  float back = pow( clamp( -L.z * 0.8 + 0.2, 0.0, 1.0 ), 2.0 ) * ( 1.0 - thick * 0.75 );
  vec3 lit = amb + uSunColor * wrap * mix( 1.0, 0.55, thick * thick ) + uSunColor * back * 0.9;
  vec3 col = vColor.rgb * lit * mix( 1.0, 0.7, thick * f );
  gl_FragColor = vec4( col, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4( gl_FragColor.rgb * alpha, alpha );
}`;

/**
 * @param {any} THREE
 * @param {{max:number, quality:string, sun:any, sunColor:any, ambient:any}} o
 */
export function createSmoke(THREE, { max, quality, sun, sunColor, ambient }) {
  const quad = new THREE.InstancedBufferGeometry();
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  const buffer = (name, size) => {
    const attr = new THREE.InstancedBufferAttribute(new Float32Array(max * size), size);
    attr.setUsage(THREE.DynamicDrawUsage);
    quad.setAttribute(name, attr);
    return attr;
  };
  const attrs = { pos: buffer('aPos', 3), info: buffer('aInfo', 4), color: buffer('aColor', 4), extra: buffer('aExtra', 3) };
  quad.instanceCount = 0;
  const uniforms = {
    uNoise: { value: noiseTexture(THREE) },
    uSun: { value: sun.clone() },
    uSunColor: { value: sunColor.clone() },
    uAmbient: { value: ambient.clone() },
  };
  const mesh = new THREE.Mesh(quad, new THREE.ShaderMaterial({
    uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false,
    defines: quality === 'low' ? { LOW: '' } : {},
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  }));
  mesh.name = 'fx-smoke';
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;

  const keys = new Float32Array(max);
  const order = new Uint16Array(max);
  const view = new THREE.Matrix4();
  let seen = false;
  let pool = null;

  /** 煙的透明度：剛噴出時很快變濃，之後慢慢變薄；碎屑到最後才淡出 */
  const fade = (kind, f) => (kind > 0.5 ? 1 - Math.min(1, Math.max(0, (f - 0.8) / 0.2))
    : Math.min(1, f / 0.07) * (1 - f) ** 1.4);

  /** 把粒子池寫進顯示用的緩衝；畫過一次之後，依上一幀的鏡頭由遠到近排序 */
  function flush() {
    const n = pool.count;
    for (let i = 0; i < n; i++) order[i] = i;
    if (seen && n > 1) {
      const m = view.elements;
      for (let i = 0; i < n; i++) keys[i] = m[2] * pool.x[i] + m[6] * pool.y[i] + m[10] * pool.z[i];
      order.subarray(0, n).sort((a, b) => keys[a] - keys[b]);
    }
    const { pos, info, color, extra } = attrs;
    for (let s = 0; s < n; s++) {
      const i = order[s];
      const f = pool.age[i] / pool.life[i];
      const kind = pool.kind[i];
      pos.setXYZ(s, pool.x[i], pool.y[i], pool.z[i]);
      info.setXYZW(s, pool.sizeAt(i, f), f, pool.seed[i], pool.rot[i] + pool.spin[i] * pool.age[i]);
      color.setXYZW(
        s,
        pool.r0[i] + (pool.r1[i] - pool.r0[i]) * f,
        pool.g0[i] + (pool.g1[i] - pool.g0[i]) * f,
        pool.b0[i] + (pool.b1[i] - pool.b0[i]) * f,
        pool.alpha[i] * fade(kind, f),
      );
      extra.setXYZ(s, pool.floor[i], kind, pool.aspect[i]);
    }
    quad.instanceCount = n;
    for (const a of Object.values(attrs)) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * a.itemSize);
      a.needsUpdate = true;
    }
  }

  // Three.js 每幀只在繪圖前上傳一次緩衝，所以只記下鏡頭，下一幀更新時照它排序（分割畫面以最後一個鏡頭為準）
  mesh.onBeforeRender = (_r, _s, camera) => {
    view.copy(camera.matrixWorldInverse);
    seen = true;
  };

  return {
    mesh,
    uniforms,
    /** 綁定粒子池並寫入第一次資料 */
    bind(p) {
      pool = p;
    },
    flush,
  };
}
