// 車子的特效：甩尾火花與輪胎煙、噴射火焰、光帶、落地塵土、震開的光圈、底盤燈光
// 全部粒子共用一個繪圖呼叫，光帶一個，底盤燈一個；數量依畫質限制，50 台車也不會拖垮手機

const LIMITS = { high: 1500, mid: 900, low: 320 };
const TRAIL = { high: 20, mid: 16, low: 9 }; // 光帶有幾節
const TRAIL_STEP = 0.028; // 每隔幾秒留下一節

const rgb = (hex) => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];

/** 甩尾三個階段的顏色：剛開始、小加速、大加速 */
export const DRIFT_COLORS = [[0xffffff, 0xffe9a8], [0x3dc8ff, 0x8ff2ff], [0xff8a1a, 0xff4fd0]];
const FIRE = [0xfff6c8, 0xffc23a, 0xff7a1a, 0xff3d2e];
const RAINBOW = [0x5dffb0, 0x59c8ff, 0xa57bff, 0xff7be0, 0xffe66b];
const DUST = { water: 0xcdb98a, trees: 0x9a8258, neon: 0x7f7ad0, lantern: 0xa8895f };

const VERTEX = `
attribute vec3 aPos;
attribute vec3 aVel;
attribute vec4 aColor;
attribute vec3 aInfo;
varying vec2 vUv;
varying vec4 vColor;
varying float vSolid;
void main() {
  vec4 c = viewMatrix * vec4( aPos, 1.0 );
  vec3 v = ( viewMatrix * vec4( aVel, 0.0 ) ).xyz;
  float len = length( v.xy );
  vec2 dir = len > 0.001 ? v.xy / len : vec2( 1.0, 0.0 );
  c.xy += dir * position.x * ( aInfo.x + len * aInfo.y ) + vec2( -dir.y, dir.x ) * position.y * aInfo.x;
  vUv = position.xy;
  vColor = vec4( aColor.rgb, aColor.a * smoothstep( 14.0, 48.0, -c.z ) );
  vSolid = aInfo.z;
  gl_Position = projectionMatrix * c;
}`;

// 顏色先乘上透明度：vSolid 是 0 就是發光（疊上去變亮），是 1 就是一般的煙
const FRAGMENT = `
varying vec2 vUv;
varying vec4 vColor;
varying float vSolid;
void main() {
  float g = max( 0.0, 1.0 - dot( vUv, vUv ) );
  g *= g;
  if ( g * vColor.a < 0.004 ) discard;
  vec3 c = mix( vColor.rgb, vec3( 1.0 ), g * g * 0.75 * ( 1.0 - vSolid ) );
  gl_FragColor = vec4( c * vColor.a * g, vColor.a * g * vSolid );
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
 * @param {{quality: 'high'|'mid'|'low', deco: string, players: {id:number, color:string}[]}} o
 */
export function createKartFx(THREE, { quality, deco, players }) {
  const max = LIMITS[quality];
  const segments = TRAIL[quality];
  // 車越多，每台分到的粒子越少
  const share = Math.min(1, (quality === 'low' ? 5 : 10) / Math.max(1, players.length));
  const group = new THREE.Group();
  group.name = 'kart-fx';

  // ---------- 粒子 ----------
  const live = [];
  const quad = new THREE.InstancedBufferGeometry();
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  const buffer = (name, size) => {
    const attr = new THREE.InstancedBufferAttribute(new Float32Array(max * size), size);
    attr.setUsage(THREE.DynamicDrawUsage);
    quad.setAttribute(name, attr);
    return attr;
  };
  const aPos = buffer('aPos', 3);
  const aVel = buffer('aVel', 3);
  const aColor = buffer('aColor', 4);
  const aInfo = buffer('aInfo', 3);
  quad.instanceCount = 0;
  const sparks = new THREE.Mesh(quad, new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  }));
  sparks.name = 'fx-particles';
  sparks.frustumCulled = false;
  sparks.renderOrder = 6;
  group.add(sparks);

  /** @param {{at:number[], vel:number[], color:number, size:number, end?:number, life:number, alpha?:number, solid?:number, fall?:number, drag?:number, stretch?:number}} p */
  function spawn(p) {
    if (live.length >= max) return;
    live.push({ x: p.at[0], y: p.at[1], z: p.at[2], vx: p.vel[0], vy: p.vel[1], vz: p.vel[2], c: rgb(p.color), size: p.size, end: p.end ?? 0, life: p.life, age: 0, alpha: p.alpha ?? 1, solid: p.solid ?? 0, fall: p.fall ?? 0, drag: p.drag ?? 0, stretch: p.stretch ?? 0, floor: p.floor ?? -1e9 });
  }

  function moveParticles(dt) {
    let n = 0;
    for (const p of live) {
      p.age += dt;
      if (p.age >= p.life) continue;
      const slow = Math.exp(-p.drag * dt);
      p.vx *= slow;
      p.vz *= slow;
      p.vy = p.vy * slow - p.fall * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < p.floor && p.vy < 0) {
        // 火花掉到路面會彈一下
        p.y = p.floor;
        p.vy *= -0.45;
      }
      live[n++] = p;
    }
    live.length = n;
    live.forEach((p, i) => {
      const f = p.age / p.life;
      aPos.setXYZ(i, p.x, p.y, p.z);
      aVel.setXYZ(i, p.vx, p.vy, p.vz);
      aColor.setXYZW(i, p.c[0], p.c[1], p.c[2], p.alpha * (1 - f * f));
      aInfo.setXYZ(i, p.size + (p.end - p.size) * f, p.stretch, p.solid);
    });
    quad.instanceCount = n;
    for (const a of [aPos, aVel, aColor, aInfo]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * a.itemSize);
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

  // ---------- 底盤燈光 ----------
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
    slot, paint: new THREE.Color(p.color), hex: new THREE.Color(p.color).getHex(), debt: {}, points: [], wait: 0, power: 0, drift: -1, boost: false, hop: 0, spin: false, glow: 0,
  }]));
  const rnd = (a, b) => a + Math.random() * (b - a);
  const any = (list) => list[Math.floor(Math.random() * list.length)];

  /** 每秒固定噴幾顆；不足一顆的先記著，下一幀再補 */
  function stream(car, key, rate, dt, make) {
    car.debt[key] = Math.min(4, (car.debt[key] ?? 0) + rate * share * dt);
    while (car.debt[key] >= 1) {
      car.debt[key] -= 1;
      spawn(make());
    }
  }

  function burst(count, make) {
    const n = Math.max(4, Math.round(count * Math.max(0.35, share)));
    for (let i = 0; i < n; i++) spawn(make((i / n) * Math.PI * 2));
  }

  function emit(car, k, pos, dt) {
    const c = Math.cos(k.angle);
    const s = Math.sin(k.angle);
    /** 車上的位置（往前、往上、往右）換成世界座標 */
    const spot = (f, up, r) => [pos.x + c * f - s * r, pos.y + up, pos.z + s * f + c * r];
    /** 跟著車子跑的速度，再加上相對車子的方向 */
    const push = (f, up, r, keep = 0) => {
      const v = (k.speed || 0) * keep;
      return [Math.cos(k.moveAngle ?? k.angle) * v + c * f - s * r, up, Math.sin(k.moveAngle ?? k.angle) * v + s * f + c * r];
    };
    const onRoad = !(k.hop > 0);
    const floor = pos.y + 0.8;

    if (k.drift >= 0 && onRoad) {
      const colors = DRIFT_COLORS[k.drift];
      for (const side of [-1, 1]) {
        stream(car, `spark${side}`, [46, 80, 115][k.drift], dt, () => ({
          at: spot(-14, 2.5, side * 13), vel: push(rnd(-150, -50), rnd(25, 125), side * rnd(5, 80), 0.55), color: any(colors),
          size: rnd(1, 2.1), end: 0.3, life: rnd(0.25, 0.55), fall: 330, stretch: 0.045, floor,
        }));
        stream(car, `smoke${side}`, 16, dt, () => ({
          at: spot(-17, 4, side * 13), vel: push(rnd(-30, 0), rnd(8, 24), side * rnd(0, 20), 0.25), color: k.drift > 0 ? any([0xffffff, colors[1]]) : 0xf2f2f6,
          size: 4, end: rnd(13, 19), life: rnd(0.5, 0.9), alpha: 0.32, solid: 1, drag: 2,
        }));
        // 輪胎上的光球，越後面的階段越大
        stream(car, `core${side}`, 30, dt, () => ({ at: spot(-14, 4, side * 13), vel: push(0, 0, 0, 1), color: colors[0], size: 5 + k.drift * 3, end: 2, life: 0.08, alpha: 0.7 }));
      }
      // 升一級：一圈往外噴的火花
      if (k.drift > car.drift && k.drift > 0) {
        burst(30, (a) => ({ at: spot(-12, 4, 0), vel: [Math.cos(a) * 130 + c * k.speed * 0.7, rnd(30, 90), Math.sin(a) * 130 + s * k.speed * 0.7], color: any(colors), size: 2.2, end: 0.4, life: 0.5, fall: 220, stretch: 0.05, floor }));
      }
    }

    if (k.boost) {
      for (const side of [-1, 1]) {
        stream(car, `fire${side}`, 75, dt, () => ({
          at: spot(-25, 9, side * 5), vel: push(rnd(-170, -90), rnd(-8, 22), rnd(-16, 16), 0.8), color: any(FIRE),
          size: rnd(4.5, 7.5), end: 1, life: rnd(0.16, 0.34), stretch: 0.012,
        }));
      }
      stream(car, 'ember', 34, dt, () => ({ at: spot(-26, 9, rnd(-7, 7)), vel: push(rnd(-120, -40), rnd(20, 90), rnd(-60, 60), 0.4), color: any(FIRE), size: 1.4, end: 0.3, life: rnd(0.4, 0.8), fall: 120, stretch: 0.05, floor }));
      if (!car.boost) {
        burst(26, (a) => ({ at: spot(-24, 9 + Math.sin(a) * 4, Math.cos(a) * 4), vel: push(-60, Math.sin(a) * 110, Math.cos(a) * 110, 0.6), color: any(FIRE), size: 3.4, end: 0.5, life: 0.38, stretch: 0.05 }));
      }
    } else if (onRoad && k.speed > 5 && k.speed < 170) {
      // 起步時排氣管冒煙
      stream(car, 'puff', 9, dt, () => ({ at: spot(-25, 9, 5), vel: push(-30, rnd(6, 16), rnd(-6, 6), 0.4), color: 0xd8dbe6, size: 2.5, end: 9, life: 0.7, alpha: 0.28, solid: 1, drag: 1.5 }));
    }

    if (k.offroad && onRoad && Math.abs(k.speed) > 40) {
      stream(car, 'dirt', 34, dt, () => ({ at: spot(-15, 2, any([-13, 13]) + rnd(-3, 3)), vel: push(rnd(-60, -10), rnd(20, 60), rnd(-25, 25), 0.35), color: DUST[deco] ?? DUST.trees, size: 3.5, end: rnd(9, 14), life: rnd(0.4, 0.8), alpha: 0.45, solid: 1, fall: 40, drag: 1.5 }));
    }

    if (k.hop > 6) stream(car, 'wind', 26, dt, () => ({ at: spot(rnd(-15, 10), rnd(6, 26), any([-20, 20])), vel: push(-40, 0, 0, 0.2), color: any([0xffffff, 0xbfe9ff, car.hex]), size: 1.6, end: 0.4, life: 0.5, stretch: 0.1, alpha: 0.8 }));
    if (car.hop > 6 && onRoad) {
      // 落地：一圈塵土加上亮點
      burst(20, (a) => ({ at: spot(0, 2, 0), vel: [Math.cos(a) * 120 + c * k.speed * 0.6, rnd(8, 26), Math.sin(a) * 120 + s * k.speed * 0.6], color: 0xf0ead8, size: 4, end: 14, life: 0.55, alpha: 0.42, solid: 1, drag: 3 }));
      burst(14, (a) => ({ at: spot(0, 3, 0), vel: [Math.cos(a) * 90 + c * k.speed * 0.6, rnd(60, 130), Math.sin(a) * 90 + s * k.speed * 0.6], color: any([0xffe66b, car.hex]), size: 1.8, end: 0.4, life: 0.5, fall: 260, stretch: 0.05, floor }));
    }

    if (k.cloak || k.pilot) {
      stream(car, 'magic', 60, dt, () => ({ at: spot(rnd(-20, 16), rnd(2, 32), rnd(-18, 18)), vel: push(rnd(-50, -10), rnd(10, 45), rnd(-20, 20), 0.5), color: k.cloak ? any(RAINBOW) : any([0x7af0ff, 0xffffff]), size: rnd(1.5, 3), end: 0.3, life: rnd(0.4, 0.8) }));
    }

    const spin = !!k.spinAngle;
    if (spin && !car.spin) burst(26, (a) => ({ at: spot(0, 14, 0), vel: [Math.cos(a) * 110, rnd(40, 130), Math.sin(a) * 110], color: any([0xffe66b, 0xffffff, 0xff7a5a]), size: 2.6, end: 0.5, life: 0.65, fall: 240, stretch: 0.04, floor }));
    if (spin) stream(car, 'dizzy', 22, dt, () => ({ at: spot(rnd(-14, 14), 3, rnd(-14, 14)), vel: push(0, rnd(10, 30), 0, 0.4), color: 0xeeeef4, size: 4, end: 13, life: 0.6, alpha: 0.35, solid: 1 }));
    Object.assign(car, { drift: k.drift, boost: !!k.boost, hop: k.hop || 0, spin });
  }

  function drawTrail(car, k, pos, dt) {
    const want = k.connected !== false && (k.boost || k.drift > 0 || k.hop > 14 || k.cloak || k.pilot) ? 1 : 0;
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
    else if (k.cloak) tint.setHSL((performance.now() / 1400) % 1, 0.9, 0.6);
    else if (k.pilot) tint.setHex(0x7af0ff);
    else tint.copy(car.paint);
    [-1, 1].forEach((side, which) => {
      const start = (car.slot * 2 + which) * perStrip;
      for (let i = 0; i < segments; i++) {
        const p = car.points[Math.min(i, car.points.length - 1)];
        const fade = 1 - i / (segments - 1);
        const wide = 0.6 + 2.2 * fade;
        [-wide, wide].forEach((w, edge) => {
          const off = side * 13 + w;
          trailPos.setXYZ(start + i * 2 + edge, p.x + p.nx * off, p.y, p.z + p.nz * off);
          trailCol.setXYZW(start + i * 2 + edge, tint.r, tint.g, tint.b, p.p * fade * fade * 0.75);
        });
      }
    });
  }

  function drawGlow(car, k, pos, time) {
    const strong = k.boost || k.drift > 0 || k.cloak || k.pilot;
    car.glow += ((strong ? 1 : 0.34) - car.glow) * 0.15;
    if (k.boost) tint.setHex(0xff8a2a);
    else if (k.drift > 0) tint.setHex(DRIFT_COLORS[k.drift][0]);
    else if (k.cloak) tint.setHSL((time * 0.7) % 1, 0.9, 0.55);
    else tint.copy(car.paint);
    tint.multiplyScalar(car.glow * (strong ? 0.85 + Math.sin(time * 26) * 0.15 : 1) * (k.connected === false ? 0 : 1));
    glow.setColorAt(car.slot, tint);
    dummy.position.set(pos.x, pos.y + 1.6 - (k.hop || 0), pos.z);
    dummy.rotation.set(0, -k.angle, 0);
    dummy.scale.set(strong ? 96 : 78, 1, strong ? 76 : 60);
    dummy.updateMatrix();
    glow.setMatrixAt(car.slot, dummy.matrix);
  }

  let before = null;
  return {
    group,
    get count() {
      return live.length;
    },
    /**
     * @param {any[]} karts net.js 的畫面格式
     * @param {(id:number) => {x:number,y:number,z:number}|undefined} placeOf 車子在 3D 裡的位置
     * @param {number} time 秒
     */
    update(karts, placeOf, time) {
      const dt = before == null ? 0 : Math.max(0, Math.min(0.1, time - before));
      before = time;
      for (const k of karts) {
        const car = cars.get(k.id);
        const pos = placeOf(k.id);
        if (!car || !pos) continue;
        if (dt > 0) emit(car, k, pos, dt);
        drawTrail(car, k, pos, dt);
        drawGlow(car, k, pos, time);
      }
      moveParticles(dt);
      trailPos.needsUpdate = trailCol.needsUpdate = true;
      glow.instanceMatrix.needsUpdate = true;
      if (glow.instanceColor) glow.instanceColor.needsUpdate = true;
    },
  };
}
