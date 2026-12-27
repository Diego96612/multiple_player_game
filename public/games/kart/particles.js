// 粒子模擬：型別陣列存放，速度、阻力、重力、浮力、帶陣風的 curl 風場、地面彈跳與車子高速經過的氣流

const NAMES = [
  'x', 'y', 'z', 'vx', 'vy', 'vz', 'age', 'life', 's0', 's1', 'rot', 'spin',
  'r0', 'g0', 'b0', 'r1', 'g1', 'b1', 'alpha', 'drag', 'grav', 'buoy', 'wind',
  'floor', 'bounce', 'stretch', 'seed', 'heat', 'kind', 'aspect',
];

/** 平均風（世界單位 / 秒） */
const WIND = { x: 16, z: 7 };

/**
 * 風場：平均風乘上陣風，再加兩層沒有散度的 curl 渦流（流函數 ψ 的偏微分）
 * @param {number} x
 * @param {number} z
 * @param {number} t 秒
 * @param {number[]|Float32Array} out 放入 [vx, vz]
 */
export function windAt(x, z, t, out) {
  const gust = 1 + 0.55 * Math.sin(t * 0.37 + x * 0.0011) * Math.sin(t * 0.91 - z * 0.0009);
  const a = x * 0.011 + t * 0.6;
  const b = z * 0.0143 - t * 0.45;
  const c = x * 0.07 - t * 1.3;
  const d = z * 0.09 + t * 1.1;
  // ψ1 = 700·sin(a)·sin(b)、ψ2 = 120·sin(c)·sin(d)；速度 = (∂ψ/∂z, -∂ψ/∂x)
  out[0] = WIND.x * gust + 700 * 0.0143 * Math.sin(a) * Math.cos(b) + 120 * 0.09 * Math.sin(c) * Math.cos(d);
  out[1] = WIND.z * gust - 700 * 0.011 * Math.cos(a) * Math.sin(b) - 120 * 0.07 * Math.cos(c) * Math.sin(d);
}

/**
 * 一池粒子，每個欄位一條 Float32Array；死掉的用最後一顆補位，所以順序不固定
 * @param {number} max 上限
 */
export function createPool(max) {
  const pool = { max, count: 0 };
  for (const n of NAMES) pool[n] = new Float32Array(max);
  const wind = [0, 0];

  /**
   * @param {{at:number[], vel:number[], color:number[], end?:number[], size:number, grow?:number, life:number, alpha?:number, drag?:number, grav?:number, buoy?:number, wind?:number, floor?:number, bounce?:number, stretch?:number, heat?:number, kind?:number, aspect?:number, spin?:number}} p
   * @returns {boolean} 池子滿了就丟掉
   */
  pool.add = (p) => {
    if (pool.count >= max) return false;
    const i = pool.count++;
    pool.x[i] = p.at[0];
    pool.y[i] = p.at[1];
    pool.z[i] = p.at[2];
    pool.vx[i] = p.vel[0];
    pool.vy[i] = p.vel[1];
    pool.vz[i] = p.vel[2];
    pool.age[i] = 0;
    pool.life[i] = p.life;
    pool.s0[i] = p.size;
    pool.s1[i] = p.grow ?? p.size;
    pool.rot[i] = Math.random() * 6.283;
    pool.spin[i] = p.spin ?? (Math.random() - 0.5) * 2;
    const end = p.end ?? p.color;
    [pool.r0[i], pool.g0[i], pool.b0[i]] = p.color;
    [pool.r1[i], pool.g1[i], pool.b1[i]] = end;
    pool.alpha[i] = p.alpha ?? 1;
    pool.drag[i] = p.drag ?? 0;
    pool.grav[i] = p.grav ?? 0;
    pool.buoy[i] = p.buoy ?? 0;
    pool.wind[i] = p.wind ?? 0;
    pool.floor[i] = p.floor ?? -1e9;
    pool.bounce[i] = p.bounce ?? 0;
    pool.stretch[i] = p.stretch ?? 0;
    pool.seed[i] = Math.random();
    pool.heat[i] = p.heat ?? 0;
    pool.kind[i] = p.kind ?? 0;
    pool.aspect[i] = p.aspect ?? 1;
    return true;
  };

  const remove = (i) => {
    const last = --pool.count;
    if (i !== last) for (const n of NAMES) pool[n][i] = pool[n][last];
  };

  /** 目前的大小：煙一開始膨脹很快，之後變慢 */
  pool.sizeAt = (i, f) => {
    const e = pool.kind[i] === 0 ? 1 - (1 - f) * (1 - f) : f;
    return pool.s0[i] + (pool.s1[i] - pool.s0[i]) * e;
  };

  /**
   * 往前推一步
   * @param {number} dt 秒
   * @param {number} time 風場用的時間（秒）
   * @param {Float32Array} wakes 每台車 [x, z, vx, vz]，高速經過的車會帶動附近的煙
   * @param {number} cars 車數
   * @param {((x:number, z:number, y:number) => number)|null} groundAt 查路面高度；有給就每隔幾幀更新粒子下方的地面，上下坡、橋上都不會陷進去
   */
  let frame = 0;
  pool.step = (dt, time, wakes, cars, groundAt = null) => {
    frame++;
    const { x, y, z, vx, vy, vz, age, life, drag, grav, buoy, floor, bounce } = pool;
    for (let i = 0; i < pool.count;) {
      age[i] += dt;
      if (age[i] >= life[i]) {
        remove(i);
        continue;
      }
      const f = age[i] / life[i];
      if (groundAt && (i + frame) % 3 === 0) floor[i] = groundAt(x[i], z[i], y[i]) + 0.8;
      let wx = 0;
      let wz = 0;
      if (pool.wind[i] > 0) {
        windAt(x[i], z[i], time, wind);
        wx = wind[0] * pool.wind[i];
        wz = wind[1] * pool.wind[i];
        // 車子高速經過：把附近的煙往車子前進的方向帶，並向兩側推開
        for (let c = 0; c < cars; c++) {
          const dx = x[i] - wakes[c * 4];
          const dz = z[i] - wakes[c * 4 + 1];
          if (dx > 80 || dx < -80 || dz > 80 || dz < -80) continue;
          const d2 = dx * dx + dz * dz;
          if (d2 > 6400) continue;
          const k = (1 - Math.sqrt(d2) / 80) ** 2;
          wx += (wakes[c * 4 + 2] * 0.5 + dx * 1.2) * k;
          wz += (wakes[c * 4 + 3] * 0.5 + dz * 1.2) * k;
        }
      }
      const slow = Math.exp(-drag[i] * dt);
      vx[i] = wx + (vx[i] - wx) * slow;
      vz[i] = wz + (vz[i] - wz) * slow;
      vy[i] = vy[i] * slow - grav[i] * dt + buoy[i] * (1 - f) * dt;
      x[i] += vx[i] * dt;
      y[i] += vy[i] * dt;
      z[i] += vz[i] * dt;
      // 煙的中心離地一點，才不會有一半陷進路面
      const low = floor[i] + (pool.kind[i] === 0 && pool.wind[i] > 0 ? pool.sizeAt(i, f) * 0.3 : 0);
      if (y[i] < low) {
        y[i] = low;
        if (vy[i] < 0) {
          if (bounce[i] > 0 && vy[i] < -14) {
            vy[i] *= -bounce[i];
            vx[i] *= 0.78;
            vz[i] *= 0.78;
          } else {
            // 貼地散開
            vy[i] = 0;
            const rub = Math.exp(-3 * dt);
            vx[i] *= rub;
            vz[i] *= rub;
          }
        }
      }
      i++;
    }
  };
  return pool;
}
