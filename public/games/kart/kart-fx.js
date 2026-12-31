// 車子的特效：會演變的煙霧、物理粒子（火花、碎屑、水珠）、噴射、速度感、光帶、底盤燈光
// 繪圖呼叫共 4 個：煙與碎屑、發光粒子、光帶、底盤燈；數量依畫質限制，50 台車也不會拖垮手機
import { createPool } from './particles.js';
import { createSmoke } from './smoke.js';
import { BAY_LOOK, FOREST_LOOK, LANTERN_LOOK, MINE_LOOK } from './looks.js';

/** 粒子總數上限（煙佔 55%，其餘是火花與發光粒子） */
export const LIMITS = { high: 3000, mid: 1600, low: 400 };
const TRAIL = { high: 20, mid: 16, low: 9 }; // 光帶有幾節
const TRAIL_STEP = 0.028; // 每隔幾秒留下一節
// 後輪接地點（往後、往右）與排氣口（往後、高、左右）：對準超跑車身（kart-models.js 的 WHEEL 與各車排氣口的平均）
const REAR = { x: -16, z: 11.8 };
const PIPE = { x: -28.4, y: 5, z: 6.4 };
const FAST = 235; // 超過這個速度才有空氣流線與捲起的細塵（引擎最高速約 300）

/** 甩尾三個階段的顏色：剛開始、小加速、大加速 */
export const DRIFT_COLORS = [[0xffffff, 0xffe9a8], [0x3dc8ff, 0x8ff2ff], [0xff8a1a, 0xff4fd0]];
const FIRE = [0xfff6c8, 0xffc23a, 0xff7a1a, 0xff3d2e];
/** 噴射強弱：迷你加速、香菇類大加速、加速帶、300cc */
export const BOOST_POWER = { mini: 0.65, big: 1.15 };

/** 每種地圖的地面：dust 塵土、chunks 碎屑、wet 有水花、glints 夜城從後輪飄出的少量彩色小光點（青、桃紅，沒有水霧、水珠與水花） */
const GROUND = {
  water: { dust: 0xd9c89c, chunks: [0xcdb98a, 0xe6d8ae, 0xb8a275], wet: true },
  // 海盜港：淡色的小泡泡與沙塵，量少（rate 是煙塵的出量比例），沒有水花
  bubbles: { dust: 0xe6f6ff, chunks: [0xf6d99a, 0xffffff], wet: false, rate: 0.4 },
  // 蘑菇精靈村：淡粉淡紫的小光點與泡泡，量少，沒有葉片碎屑
  sparkle: { dust: 0xfff0c8, chunks: [0xffe66b, 0xff8ac0, 0xcfe8ff], wet: false, rate: 0.35 },
  // 礦車遊樂園：淡沙色的小圓團，量少，沒有碎屑
  sand: { dust: 0xf2d9a0, chunks: [0xffe8b8, 0xffd98a], wet: false, rate: 0.3 },
  // 天燈山城的元宵燈會：淡金色的小圓團，量少，沒有碎屑
  gold: { dust: 0xffe3a0, chunks: [0xfff2d0, 0xffd98a], wet: false, rate: 0.3 },
  trees: { dust: 0x8f7a52, chunks: [0x4f8f3a, 0x78b04a, 0xc98a3a, 0x6b4a2a], blade: true },
  neon: { dust: 0x8e96c0, chunks: [0x6a6f86, 0x8a8fa8], glints: [0x25dcff, 0xff3fa4] },
  lantern: { dust: 0xa8895f, chunks: [0x8a6a45, 0xb09068, 0x6d5535] },
  valley: { dust: 0xb85a34, chunks: [0x9a4a2c, 0xc87a4a, 0x7a3a22] },
};

const VERTEX = `
attribute vec3 aPos;
attribute vec3 aVel;
attribute vec4 aColor;
attribute vec4 aInfo;   // 大小、拖尾長度、年齡 0~1、熱度
varying vec2 vUv;
varying vec4 vColor;
varying float vAge;
varying float vHeat;
void main() {
  vec4 c = viewMatrix * vec4( aPos, 1.0 );
  vec3 v = ( viewMatrix * vec4( aVel, 0.0 ) ).xyz;
  float len = length( v.xy );
  vec2 dir = len > 0.001 ? v.xy / len : vec2( 1.0, 0.0 );
  c.xy += dir * position.x * ( aInfo.x + len * aInfo.y ) + vec2( -dir.y, dir.x ) * position.y * aInfo.x * ( aInfo.y > 0.0 ? 0.24 : 1.0 );
  vUv = position.xy;
  vColor = vec4( aColor.rgb, aColor.a * smoothstep( 14.0, 48.0, -c.z ) );
  vAge = aInfo.z;
  vHeat = aInfo.w;
  gl_Position = projectionMatrix * c;
}`;

// 加色混合：alpha 輸出 0，亮度可以超過 1；熱度大的火花由白熱變橘再變暗紅
const FRAGMENT = `
varying vec2 vUv;
varying vec4 vColor;
varying float vAge;
varying float vHeat;
void main() {
  float g = max( 0.0, 1.0 - dot( vUv, vUv ) );
  g *= g;
  float w = vColor.a * g;
  if ( w < 0.004 ) discard;
  vec3 base = vColor.rgb;
  if ( vHeat > 0.5 ) {
    base = mix( vec3( 1.0, 0.92, 0.6 ), vec3( 1.0, 0.4, 0.07 ), smoothstep( 0.0, 0.5, vAge ) );
    base = mix( base, vec3( 0.32, 0.05, 0.01 ), smoothstep( 0.45, 1.0, vAge ) ) * ( 1.0 + 2.2 * ( 1.0 - vAge ) );
  }
  vec3 c = mix( base, vec3( 1.0 ), g * g * 0.6 * ( 1.0 - step( 0.5, vHeat ) ) );
  gl_FragColor = vec4( c, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4( gl_FragColor.rgb * w, 0.0 );
}`;

function glowTexture(THREE) {
  const n = 32;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const d = Math.hypot((x - 15.5) / 15.5, (y - 15.5) / 15.5);
      data.set([255, 255, 255, Math.round(255 * Math.max(0, 1 - d) ** 1.6)], (y * n + x) * 4);
    }
  }
  const tex = new THREE.DataTexture(data, n, n);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * @param {any} THREE
 * @param {{quality: 'high'|'mid'|'low', deco: string, players: {id:number, color:string}[], sun?: any, sunColor?: number, ambient?: number, sunPower?: number, ambientPower?: number, groundAt?: (x:number, z:number, y:number) => number}} o
 *   sun 是指向太陽的方向（Vector3 參考，會隨時間改變）；sunColor、ambient 是十六進位色；兩個 Power 是光線強度；groundAt(x, z, y) 查路面高度
 */
export function createKartFx(THREE, { quality, deco, players, sun, sunColor = 0xffffff, ambient = 0xbfd8ff, sunPower = 3, ambientPower = 2.7, groundAt = null }) {
  const total = LIMITS[quality];
  const segments = TRAIL[quality];
  const ground = deco === 'water' && BAY_LOOK.toon ? GROUND.bubbles : deco === 'trees' && FOREST_LOOK.toon ? GROUND.sparkle : deco === 'valley' && MINE_LOOK.toon ? GROUND.sand : deco === 'lantern' && LANTERN_LOOK.toon ? GROUND.gold : GROUND[deco] ?? GROUND.trees;
  // 車越多，每台分到的粒子越少
  const share = Math.min(1, (quality === 'low' ? 5 : 10) / Math.max(1, players.length));
  const group = new THREE.Group();
  group.name = 'kart-fx';

  const tmp = new THREE.Color();
  /** 十六進位色轉成線性 RGB（著色器最後才編碼回畫面色彩空間） */
  const rgb = (hex, scale = 1) => {
    tmp.setHex(hex);
    return [tmp.r * scale, tmp.g * scale, tmp.b * scale];
  };

  // ---------- 煙與碎屑：有光照的面片 ----------
  const smokePool = createPool(Math.round(total * 0.55));
  const sunRef = sun ?? new THREE.Vector3(0.5, 0.6, -0.5);
  const smoke = createSmoke(THREE, {
    max: smokePool.max,
    quality,
    sun: sunRef.clone().normalize(),
    sunColor: new THREE.Color(sunColor).multiplyScalar((sunPower / Math.PI) * 0.8),
    ambient: new THREE.Color(ambient).multiplyScalar((ambientPower / Math.PI) * 0.8),
  });
  smoke.bind(smokePool);
  group.add(smoke.mesh);

  // ---------- 發光粒子：火花、火星、光球、水珠、氣流線 ----------
  const sparkPool = createPool(total - smokePool.max);
  const quad = new THREE.InstancedBufferGeometry();
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  const buffer = (name, size) => {
    const attr = new THREE.InstancedBufferAttribute(new Float32Array(sparkPool.max * size), size);
    attr.setUsage(THREE.DynamicDrawUsage);
    quad.setAttribute(name, attr);
    return attr;
  };
  const aPos = buffer('aPos', 3);
  const aVel = buffer('aVel', 3);
  const aColor = buffer('aColor', 4);
  const aInfo = buffer('aInfo', 4);
  quad.instanceCount = 0;
  const sparks = new THREE.Mesh(quad, new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  }));
  sparks.name = 'fx-particles';
  sparks.frustumCulled = false;
  sparks.renderOrder = 7;
  group.add(sparks);

  function flushSparks() {
    const p = sparkPool;
    for (let i = 0; i < p.count; i++) {
      const f = p.age[i] / p.life[i];
      aPos.setXYZ(i, p.x[i], p.y[i], p.z[i]);
      aVel.setXYZ(i, p.vx[i], p.vy[i], p.vz[i]);
      aColor.setXYZW(i, p.r0[i] + (p.r1[i] - p.r0[i]) * f, p.g0[i] + (p.g1[i] - p.g0[i]) * f, p.b0[i] + (p.b1[i] - p.b0[i]) * f, p.alpha[i] * (1 - f * f));
      aInfo.setXYZW(i, p.sizeAt(i, f), p.stretch[i], f, p.heat[i]);
    }
    quad.instanceCount = p.count;
    for (const a of [aPos, aVel, aColor, aInfo]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, p.count * a.itemSize);
      a.needsUpdate = true;
    }
  }

  // ---------- 光帶：後輪兩道，加速、甩尾、飛行時出現 ----------
  const strips = players.length * 2;
  const perStrip = segments * 2;
  const trailGeo = new THREE.BufferGeometry();
  const trailPos = new THREE.BufferAttribute(new Float32Array(strips * perStrip * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const trailCol = new THREE.BufferAttribute(new Float32Array(strips * perStrip * 4), 4).setUsage(THREE.DynamicDrawUsage);
  trailGeo.setAttribute('position', trailPos);
  trailGeo.setAttribute('color', trailCol);
  const index = [];
  for (let s = 0; s < strips; s++) {
    for (let i = 0; i < segments - 1; i++) {
      const a = s * perStrip + i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  trailGeo.setIndex(index);
  const trails = new THREE.Mesh(trailGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, fog: false }));
  trails.name = 'fx-trails';
  trails.frustumCulled = false;
  trails.renderOrder = 5;
  group.add(trails);

  // ---------- 底盤燈光（加速時往後拉長，像噴口的光映在地上） ----------
  const glow = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: glowTexture(THREE), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false }),
    players.length,
  );
  glow.name = 'fx-glow';
  glow.frustumCulled = false;
  glow.renderOrder = 4;
  group.add(glow);

  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  const cars = new Map(players.map((p, slot) => [p.id, {
    slot, paint: new THREE.Color(p.color), hex: new THREE.Color(p.color).getHex(), debt: {}, points: [], wait: 0, power: 0, drift: -1, boost: false, hop: 0, spin: false, glow: 0, burn: 0, speed: 0, accel: 0, draft: 0,
  }]));
  const wakes = new Float32Array(players.length * 4);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const any = (list) => list[Math.floor(Math.random() * list.length)];

  /** 子幀補償：一幀裡噴的粒子，沿著車子走過的路平均分布，煙才會連成一條 */
  let back = 0;

  /** 每秒固定噴幾顆；不足一顆的先記著，下一幀再補 */
  function stream(car, key, rate, dt, make) {
    car.debt[key] = Math.min(6, (car.debt[key] ?? 0) + rate * share * dt);
    const n = Math.floor(car.debt[key]);
    for (let i = 0; i < n; i++) {
      back = ((i + Math.random()) / n) * dt;
      make();
    }
    back = 0;
    car.debt[key] -= n;
  }

  function burst(count, make) {
    const n = Math.max(4, Math.round(count * Math.max(0.35, share)));
    for (let i = 0; i < n; i++) make((i / n) * Math.PI * 2);
  }

  /** 發光粒子 */
  const spark = (p) => sparkPool.add({ ...p, color: rgb(p.color, p.bright), end: p.end != null ? rgb(p.end) : undefined });
  /** 煙：會膨脹、被風帶走、往上飄、貼地散開 */
  const puff = (p) => smokePool.add({ drag: 1.4, wind: 1, buoy: 8, ...p, color: rgb(p.color), end: p.end != null ? rgb(p.end) : undefined });
  /** 碎屑：碎石、草屑、落葉，會彈跳 */
  const chunk = (p) => smokePool.add({ kind: 1, grav: 420, bounce: 0.38, drag: 0.4, ...p, color: rgb(p.color), spin: rnd(-9, 9) });

  function emit(car, k, pos, dt, draft) {
    const heading = k.moveAngle ?? k.angle;
    const speed = k.speed || 0;
    const c = Math.cos(k.angle);
    const s = Math.sin(k.angle);
    const run = [Math.cos(heading) * speed, Math.sin(heading) * speed];
    /** 車上的位置（往前、往上、往右）換成世界座標 */
    const spot = (f, up, r) => [pos.x + c * f - s * r - run[0] * back, pos.y + up, pos.z + s * f + c * r - run[1] * back];
    /** 跟著車子跑的速度，再加上相對車子的方向 */
    const push = (f, up, r, keep = 0) => [run[0] * keep + c * f - s * r, up, run[1] * keep + s * f + c * r];
    const onRoad = !(k.hop > 0);
    const floor = pos.y + 0.8;
    const power = BOOST_POWER[k.boostKind] ?? 1;
    const colors = DRIFT_COLORS[Math.max(0, k.drift)];
    const smokeTint = [0xf6f6f8, 0xe6f4fc, 0xfdeee0];
    const fast = Math.max(0, Math.min(1, (speed - FAST) / 65));

    // 撞牆或被撞：速度一下掉很多，揚起一團塵、碎屑和火星
    if (car.speed - speed > 45 && car.speed > 110 && !k.spinAngle) {
      burst(8, (a) => puff({ at: spot(14, 5, Math.sin(a) * 10), vel: push(rnd(-20, 40), rnd(10, 40), Math.cos(a) * 60, 0.3), color: ground.dust, end: 0xc9c4b8, size: 5, grow: rnd(22, 32), life: rnd(0.9, 1.5), alpha: 0.5, floor }));
      burst(16, (a) => spark({ at: spot(14, 6, 0), vel: [Math.cos(a) * 120 + run[0] * 0.3, rnd(30, 120), Math.sin(a) * 120 + run[1] * 0.3], color: 0xffffff, size: 1.6, life: rnd(0.3, 0.6), grav: 330, bounce: 0.45, stretch: 0.04, heat: 1, floor }));
      burst(10, () => chunk({ at: spot(12, 4, rnd(-10, 10)), vel: push(rnd(-60, 30), rnd(60, 150), rnd(-70, 70), 0.3), color: any(ground.chunks), size: rnd(1, 2), life: rnd(0.8, 1.3), aspect: rnd(1, 1.8), floor }));
    }

    // 起步燒胎：低速而且加速得很快，輪胎白煙又厚又密
    if (onRoad && speed < 150 && car.accel > 190 && !k.boost) {
      for (const side of [-1, 1]) {
        stream(car, `burn${side}`, 46, dt, () => puff({ at: spot(REAR.x - 2, 3, side * REAR.z), vel: push(rnd(-40, -5), rnd(4, 14), side * rnd(0, 18), 0.25), color: 0xf4f4f6, end: 0xdcdce2, size: 5, grow: rnd(16, 24), life: rnd(1.2, 1.8), alpha: 0.85, drag: 2.2, floor }));
      }
    }

    if (k.drift >= 0 && onRoad) {
      for (const side of [-1, 1]) {
        stream(car, `spark${side}`, [30, 48, 68][k.drift], dt, () => spark({
          at: spot(REAR.x, 2.5, side * REAR.z), vel: push(rnd(-150, -50), rnd(25, 125), side * rnd(5, 80), 0.55), color: any(colors), heat: k.drift === 1 ? 0 : 1,
          size: rnd(1.1, 2), life: rnd(0.25, 0.55), grav: 330, bounce: 0.5, stretch: 0.045, floor,
        }));
        // 輪胎白煙：厚、連續，隨階段帶一點顏色，越往後越被風吹散
        stream(car, `smoke${side}`, [56, 62, 68][k.drift], dt, () => puff({
          at: spot(REAR.x - 3, 3.5, side * REAR.z), vel: push(rnd(-30, 0), rnd(6, 20), side * rnd(0, 22), 0.25), color: smokeTint[k.drift],
          end: 0xd4d6de, size: 4.5, grow: rnd(15, 22), life: rnd(1.1, 1.7), alpha: 0.8, drag: 1.8, floor,
        }));
        // 輪胎上的光球，越後面的階段越大
        stream(car, `core${side}`, 30, dt, () => spark({ at: spot(REAR.x, 4, side * REAR.z), vel: push(0, 0, 0, 1), color: colors[0], size: 5 + k.drift * 3, grow: 2, life: 0.08, alpha: 0.7 }));
      }
      // 升一級：一圈往外噴的火花
      if (k.drift > car.drift && k.drift > 0) {
        burst(30, (a) => spark({ at: spot(-12, 4, 0), vel: [Math.cos(a) * 130 + c * speed * 0.7, rnd(30, 90), Math.sin(a) * 130 + s * speed * 0.7], color: any(colors), size: 2.2, life: 0.5, grav: 220, bounce: 0.4, stretch: 0.05, floor }));
      }
    }

    if (k.boost) {
      for (const side of [-1, 1]) {
        // 噴口的火星與亮光；火焰本體是車上的著色器模型
        stream(car, `fire${side}`, 46 * power, dt, () => spark({
          at: spot(PIPE.x - 1, PIPE.y, side * PIPE.z), vel: push(rnd(-170, -90) * power, rnd(-8, 22), rnd(-16, 16), 0.8), color: any(FIRE),
          size: rnd(3.5, 6) * (0.6 + power * 0.4), grow: 1, life: rnd(0.14, 0.3), stretch: 0.012, alpha: 0.8,
        }));
        // 排氣管冒出的煙：一開始又黑又熱，過一會兒轉白散掉
        stream(car, `soot${side}`, 22 * power, dt, () => puff({
          at: spot(PIPE.x - 3, PIPE.y, side * PIPE.z), vel: push(rnd(-90, -40), rnd(2, 14), rnd(-8, 8), 0.7), color: 0x2a2a30, end: 0xeef0f4,
          size: 2.5, grow: rnd(12, 18), life: rnd(0.8, 1.3), alpha: 0.5, buoy: 16, drag: 2.4, floor,
        }));
      }
      stream(car, 'ember', 38 * power, dt, () => spark({ at: spot(PIPE.x - 2, PIPE.y, rnd(-PIPE.z - 2, PIPE.z + 2)), vel: push(rnd(-120, -40) * power, rnd(20, 90), rnd(-60, 60), 0.4), color: 0xffffff, heat: 1, size: 1.4, life: rnd(0.4, 0.8), grav: 120, bounce: 0.45, stretch: 0.05, floor }));
      if (!car.boost) {
        burst(26, (a) => spark({ at: spot(PIPE.x, PIPE.y + Math.sin(a) * 4, Math.cos(a) * 4), vel: push(-60, Math.sin(a) * 110, Math.cos(a) * 110, 0.6), color: any(FIRE), size: 3.4, grow: 0.5, life: 0.38, stretch: 0.05 }));
      }
    } else if (onRoad && speed > 5 && speed < 170) {
      // 起步時排氣管冒一點煙
      stream(car, 'puff', 9, dt, () => puff({ at: spot(PIPE.x - 1, PIPE.y, PIPE.z), vel: push(-30, rnd(6, 16), rnd(-6, 6), 0.4), color: 0xd0d2da, end: 0xe8e9ee, size: 2.5, grow: 10, life: 0.8, alpha: 0.3, drag: 1.5, floor }));
    }

    // 壓到草地或砂地：塵土加上碎屑，海灘還有水花
    if (k.offroad && onRoad && Math.abs(speed) > 40) {
      stream(car, 'dirt', 40 * (ground.rate ?? 1), dt, () => puff({ at: spot(REAR.x - 1, 2, any([-REAR.z, REAR.z]) + rnd(-3, 3)), vel: push(rnd(-60, -10), rnd(20, 60), rnd(-25, 25), 0.35), color: ground.dust, end: 0xd8d2c4, size: 3.5, grow: rnd(18, 26), life: rnd(0.8, 1.5), alpha: 0.5, drag: 1.5, buoy: 6, floor }));
      stream(car, 'bits', 30, dt, () => chunk({ at: spot(REAR.x - 1, 2, any([-REAR.z, REAR.z]) + rnd(-3, 3)), vel: push(rnd(-80, -10), rnd(60, 130), rnd(-60, 60), 0.35), color: any(ground.chunks), size: rnd(0.9, 1.9), life: rnd(0.9, 1.4), aspect: ground.blade ? rnd(1.8, 3) : rnd(1, 1.6), floor }));
      if (ground.wet) stream(car, 'splash', 44, dt, () => spark({ at: spot(REAR.x, 2, any([-REAR.z, REAR.z])), vel: push(rnd(-70, -10), rnd(50, 130), rnd(-50, 50), 0.4), color: 0xd4eeff, size: 1.1, life: rnd(0.5, 0.9), grav: 380, bounce: 0.15, stretch: 0.03, alpha: 0.8, floor }));
    }

    // 夜城：高速時後輪飄出少量彩色小光點（青、桃紅），沒有水霧與水珠
    if (ground.glints && onRoad && speed > 110 && !k.offroad) {
      for (const side of [-1, 1]) {
        stream(car, `glint${side}`, 4 + fast * 6, dt, () => spark({ at: spot(REAR.x - 1, 2, side * REAR.z), vel: push(rnd(-50, -15), rnd(15, 50), side * rnd(0, 20), 0.3), color: any(ground.glints), size: rnd(1.2, 1.8), life: rnd(0.7, 1.1), grav: -20, bounce: 0, stretch: 0.01, alpha: 0.9, floor }));
      }
    }

    // 速度感：高速時身邊有空氣流線，輪胎捲起細塵，路面小碎屑往後飛
    if (fast > 0 && onRoad) {
      const boosted = k.boost ? 1.8 : 1;
      stream(car, 'air', 24 * fast * boosted, dt, () => spark({
        at: spot(rnd(-10, 22), rnd(5, 28), any([-1, 1]) * rnd(16, 30)), vel: push(0, rnd(-4, 6), 0, rnd(0.45, 0.7)),
        color: any(ground.glints ?? [0xffffff, 0xd8efff]), size: rnd(0.45, 0.8), life: rnd(0.28, 0.45), stretch: 0.075, alpha: 0.42,
      }));
      for (const side of [-1, 1]) {
        stream(car, `fine${side}`, 12 * fast * (ground.rate ?? 1), dt, () => puff({ at: spot(REAR.x - 1, 1.5, side * (REAR.z + 1)), vel: push(rnd(-50, -15), rnd(8, 24), side * rnd(5, 24), 0.3), color: ground.dust, end: 0xd8d4cc, size: 2, grow: rnd(10, 16), life: rnd(0.5, 0.9), alpha: 0.15, drag: 2, floor }));
      }
      stream(car, 'pebble', 4 * fast, dt, () => chunk({ at: spot(rnd(-18, -10), 1.5, rnd(-14, 14)), vel: push(rnd(-70, -25), rnd(40, 90), rnd(-24, 24), 0.4), color: any(ground.chunks), size: rnd(0.5, 0.9), life: rnd(0.7, 1.1), floor }));
    }

    // 尾流：跟在別人車後面，車頭兩側繞出渦流線
    if (draft > 0.05 && onRoad) {
      stream(car, 'draft', 40 * draft, dt, () => {
        // 繞著車身軸心的一圈，往切線方向帶一點速度，就成了螺旋的渦流線
        const a = rnd(0, Math.PI * 2);
        return spark({
          at: spot(rnd(8, 24), 12 + Math.sin(a) * 15, Math.cos(a) * 17), vel: push(0, Math.cos(a) * 45, -Math.sin(a) * 45, 0.75),
          color: any([0xffffff, 0xcfe9ff]), size: 0.55, life: rnd(0.3, 0.5), stretch: 0.07, alpha: 0.55 * draft,
        });
      });
    }

    if (k.hop > 6) stream(car, 'wind', 26, dt, () => spark({ at: spot(rnd(-15, 10), rnd(6, 26), any([-20, 20])), vel: push(-40, 0, 0, 0.2), color: any([0xffffff, 0xbfe9ff, car.hex]), size: 1.6, grow: 0.4, life: 0.5, stretch: 0.1, alpha: 0.8 }));
    if (car.hop > 6 && onRoad) {
      // 落地：一圈塵土、碎屑加上亮點
      burst(18, (a) => puff({ at: spot(0, 2, 0), vel: [Math.cos(a) * 120 + c * speed * 0.6, rnd(8, 26), Math.sin(a) * 120 + s * speed * 0.6], color: ground.dust, end: 0xe8e2d2, size: 4, grow: rnd(20, 30), life: rnd(0.9, 1.4), alpha: 0.5, drag: 3, floor }));
      burst(10, () => chunk({ at: spot(0, 3, 0), vel: [rnd(-90, 90) + c * speed * 0.5, rnd(70, 140), rnd(-90, 90) + s * speed * 0.5], color: any(ground.chunks), size: rnd(1, 2), life: rnd(0.9, 1.3), floor }));
      burst(14, (a) => spark({ at: spot(0, 3, 0), vel: [Math.cos(a) * 90 + c * speed * 0.6, rnd(60, 130), Math.sin(a) * 90 + s * speed * 0.6], color: any([0xffe66b, car.hex]), size: 1.8, life: 0.5, grav: 260, bounce: 0.4, stretch: 0.05, floor }));
    }

    const spin = !!k.spinAngle;
    if (spin && !car.spin) burst(26, (a) => spark({ at: spot(0, 14, 0), vel: [Math.cos(a) * 110, rnd(40, 130), Math.sin(a) * 110], color: any([0xffe66b, 0xffffff, 0xff7a5a]), size: 2.6, life: 0.65, grav: 240, bounce: 0.4, stretch: 0.04, floor }));
    if (spin) stream(car, 'dizzy', 22, dt, () => puff({ at: spot(rnd(-14, 14), 3, rnd(-14, 14)), vel: push(0, rnd(10, 30), 0, 0.4), color: 0xeeeef4, end: 0xd6d8e0, size: 4, grow: 14, life: 0.9, alpha: 0.4, floor }));
    Object.assign(car, { drift: k.drift, boost: !!k.boost, hop: k.hop || 0, spin });
  }

  function drawTrail(car, k, pos, dt) {
    const want = k.connected !== false && (k.boost || k.drift > 0 || k.hop > 14) ? 1 : 0;
    car.power += (want - car.power) * Math.min(1, dt * (want ? 14 : 5));
    const c = Math.cos(k.angle);
    const s = Math.sin(k.angle);
    const head = { x: pos.x - c * 17, y: pos.y + 4.5, z: pos.z - s * 17, nx: -s, nz: c, p: car.power };
    const last = car.points[0];
    // 被放回賽道這種瞬間移動，光帶要重來，才不會拉出一條橫過地圖的線
    if (last && Math.hypot(last.x - head.x, last.z - head.z) > 160) car.points.length = 0;
    car.wait -= dt;
    if (!car.points.length || car.wait <= 0) {
      car.points.unshift(head);
      car.wait = TRAIL_STEP;
      if (car.points.length > segments) car.points.length = segments;
    } else car.points[0] = head;

    if (k.boost) tint.setHex(0xff9a2e);
    else if (k.drift > 0) tint.setHex(DRIFT_COLORS[k.drift][0]);
    else tint.copy(car.paint);
    [-1, 1].forEach((side, which) => {
      const start = (car.slot * 2 + which) * perStrip;
      for (let i = 0; i < segments; i++) {
        const p = car.points[Math.min(i, car.points.length - 1)];
        const fade = 1 - i / (segments - 1);
        const wide = 0.6 + 2.2 * fade;
        [-wide, wide].forEach((w, edge) => {
          const off = side * REAR.z + w;
          trailPos.setXYZ(start + i * 2 + edge, p.x + p.nx * off, p.y, p.z + p.nz * off);
          trailCol.setXYZW(start + i * 2 + edge, tint.r, tint.g, tint.b, p.p * fade * fade * 0.75);
        });
      }
    });
  }

  function drawGlow(car, k, pos, time, dt) {
    const strong = k.boost || k.drift > 0;
    car.glow += ((strong ? 1 : 0.34) - car.glow) * (1 - Math.exp(-9.75 * dt)); // 60 幀時每幀 0.15，幀數變高也一樣快
    // 噴口的亮光往後映在地上；熄火時慢慢縮回來
    const want = k.boost ? BOOST_POWER[k.boostKind] ?? 1 : 0;
    car.burn += (want - car.burn) * Math.min(1, dt * (want > car.burn ? 12 : 5));
    if (k.boost) tint.setHex(0xff8a2a);
    else if (k.drift > 0) tint.setHex(DRIFT_COLORS[k.drift][0]);
    else tint.copy(car.paint);
    tint.multiplyScalar(car.glow * (strong ? 0.85 + Math.sin(time * 26) * 0.15 : 1) * (1 + car.burn * 0.5) * (k.connected === false ? 0 : 1));
    glow.setColorAt(car.slot, tint);
    const shift = car.burn * 16;
    dummy.position.set(pos.x - Math.cos(k.angle) * shift, pos.y + 3 - (k.hop || 0), pos.z - Math.sin(k.angle) * shift);
    dummy.rotation.set(0, -k.angle, 0);
    dummy.scale.set((strong ? 96 : 78) + car.burn * 36, 1, strong ? 76 : 60);
    dummy.updateMatrix();
    glow.setMatrixAt(car.slot, dummy.matrix);
  }

  /** 前面 30～220 的地方、差不到一車寬的另一台車，會替我擋風 */
  function draftOf(k, karts) {
    if (typeof k.draft === 'number') return k.draft;
    if ((k.speed || 0) < 200) return 0;
    const c = Math.cos(k.angle);
    const s = Math.sin(k.angle);
    let best = 0;
    for (const o of karts) {
      if (o === k || o.hop > 0) continue;
      const dx = o.x - k.x;
      const dy = o.y - k.y;
      const ahead = dx * c + dy * s;
      if (ahead < 30 || ahead > 220) continue;
      const side = Math.abs(-dx * s + dy * c);
      if (side < 28) best = Math.max(best, (1 - (ahead - 30) / 190) * (1 - side / 28));
    }
    return best;
  }

  let before = null;
  return {
    group,
    /**
     * 道具的小效果（scene3d 呼叫），at 是世界座標 [x, y, z]：
     * 'dust' 龜殼在路面滑行揚起的一小團塵；'bite' 食人花咬到時的小火花與葉屑
     */
    pop(kind, at) {
      const floor = at[1] - 1;
      if (kind === 'dust') {
        puff({ at: [at[0] + rnd(-3, 3), at[1] + 1, at[2] + rnd(-3, 3)], vel: [rnd(-12, 12), rnd(6, 16), rnd(-12, 12)], color: ground.dust, end: 0xd8d2c4, size: 2.2, grow: rnd(8, 12), life: rnd(0.35, 0.6), alpha: 0.42, drag: 2, buoy: 4, floor });
      } else if (kind === 'bite') {
        burst(10, (a) => spark({ at, vel: [Math.cos(a) * 70, rnd(20, 70), Math.sin(a) * 70], color: any([0xfff2a0, 0xffffff, 0xb8f06a]), size: 1.8, life: 0.35, grav: 200, stretch: 0.04, floor }));
        burst(6, () => chunk({ at, vel: [rnd(-50, 50), rnd(40, 90), rnd(-50, 50)], color: any([0x5fa53a, 0x9dbe45]), size: rnd(0.9, 1.5), life: rnd(0.5, 0.8), aspect: 1.6, floor }));
      }
    },
    get count() {
      return smokePool.count + sparkPool.count;
    },
    /** 煙跟著目前的天色受光（daylight.js 的 moodAt 結果） */
    setLight(mood) {
      smoke.uniforms.uSunColor.value.setRGB(...mood.sunColor, THREE.SRGBColorSpace).multiplyScalar((mood.power / Math.PI) * 0.8);
      smoke.uniforms.uAmbient.value.setRGB(...mood.skyLight, THREE.SRGBColorSpace).multiplyScalar((mood.ambient / Math.PI) * 0.8);
    },
    /**
     * @param {any[]} karts net.js 的畫面格式（boostKind、draft 有給就用）
     * @param {(id:number) => {x:number,y:number,z:number}|undefined} placeOf 車子在 3D 裡的位置
     * @param {number} time 秒
     */
    update(karts, placeOf, time) {
      const dt = before == null ? 0 : Math.max(0, Math.min(0.1, time - before));
      before = time;
      smoke.uniforms.uSun.value.copy(sunRef).normalize();
      let n = 0;
      for (const k of karts) {
        const car = cars.get(k.id);
        const pos = placeOf(k.id);
        if (!car || !pos) continue;
        const heading = k.moveAngle ?? k.angle;
        wakes.set([pos.x, pos.z, Math.cos(heading) * (k.speed || 0), Math.sin(heading) * (k.speed || 0)], n++ * 4);
        if (dt > 0) {
          car.accel += (((k.speed || 0) - car.speed) / dt - car.accel) * Math.min(1, dt * 8);
          emit(car, k, pos, dt, draftOf(k, karts));
          car.speed = k.speed || 0;
        }
        drawTrail(car, k, pos, dt);
        drawGlow(car, k, pos, time, dt);
      }
      smokePool.step(dt, time, wakes, n, groundAt);
      sparkPool.step(dt, time, wakes, 0, groundAt);
      flushSparks();
      smoke.flush();
      trailPos.needsUpdate = trailCol.needsUpdate = true;
      glow.instanceMatrix.needsUpdate = true;
      if (glow.instanceColor) glow.instanceColor.needsUpdate = true;
    },
  };
}
