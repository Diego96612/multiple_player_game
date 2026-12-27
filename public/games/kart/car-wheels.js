// 六種輪胎、打孔碟盤和立體卡鉗（精細版輪圈在模型檔裡；手機版輪圈在這裡用平面拼）（軸朝 z，外側朝 +z）
import { WHEEL } from './car-bodies.js';

const DISC = 0x9aa0a8;
const DISC_DARK = 0x2a2c32;
const BARREL = 0x8d939c;
const TYRE = 0x2b2c32;
const HOLE = 0x0b0b0e;
const STEEL = 0xc7ccd3;

/** w 胎寬、rim 輪圈半徑比例、tread 胎紋、spoke 輻條款式、color 輻條色、lip 輪圈外緣、caliper 卡鉗色 */
export const TYRES = {
  forged: { w: 5.6, rim: 0.74, tread: 'street', spoke: 'y', color: 0xdde2e9, lip: 0xf6f8fb, caliper: 0xe0352b },
  slick: { w: 6.2, rim: 0.72, tread: 'slick', spoke: 'lock', color: 0xe8c77c, lip: 0xf5dfa4, band: 0xffe14a, caliper: 0xffc93c },
  aero: { w: 5.4, rim: 0.74, tread: 'street', spoke: 'aero', color: 0x4b5260, lip: 0x37c8ff, caliper: 0x3fa0ff },
  rain: { w: 5.6, rim: 0.72, tread: 'rain', spoke: 'cross', color: 0xcdd3db, lip: 0xe6eaef, caliper: 0x3d8bff },
  rally: { w: 6.4, rim: 0.62, tread: 'knob', spoke: 'six', color: 0xf7f7f2, lip: 0xe4e4de, caliper: 0xff7a1a },
  drift: { w: 6, rim: 0.78, tread: 'street', spoke: 'dish', color: 0xc78aff, lip: 0xf7f9fc, caliper: 0xa24cf0 },
};

/** 碟盤在輪子裡的 z（從外側面往內算），卡鉗也用同一個 */
const DISC_IN = 3.3;

// ---------- 通用造型工具（引擎那邊也用） ----------

/**
 * 沿路徑放樣的曲面：st 每站 { p, u, v, a, b }，截面是半軸 a（沿 u）、b（沿 v）的圓角橢圓，e 越大越方
 * @param {any} d 零件收集器
 * @param {number} color 頂點色
 * @param {{p:number[],u:number[],v:number[],a:number,b:number}[]} st 各站
 * @param {number} sides 截面邊數
 * @param {{cap?:boolean,e?:number}} opt cap 封住兩端
 */
export function sweep(d, color, st, sides = 6, { cap = false, e = 2 } = {}) {
  const { THREE } = d;
  const V = (a) => new THREE.Vector3(...a);
  const rings = st.map(({ p, u, v, a, b }) => {
    const [pu, pv, c] = [V(u), V(v), V(p)];
    return Array.from({ length: sides + 1 }, (_, j) => {
      const t = ((j % sides) / sides) * Math.PI * 2;
      const [cs, sn] = [Math.cos(t), Math.sin(t)];
      const [x, y] = [Math.sign(cs) * Math.abs(cs) ** (2 / e), Math.sign(sn) * Math.abs(sn) ** (2 / e)];
      const pos = c.clone().addScaledVector(pu, x * a).addScaledVector(pv, y * b);
      const nu = Math.sign(x) * Math.abs(x) ** (e - 1) / a;
      const nv = Math.sign(y) * Math.abs(y) ** (e - 1) / b;
      const nor = pu.clone().multiplyScalar(nu).addScaledVector(pv, nv).normalize();
      return { pos, nor };
    });
  });
  const P = [];
  const N = [];
  /** 三角形：用頂點法線的方向決定繞向，才不會被背面剔除掉 */
  const tri = (A, B, C) => {
    const cross = B.pos.clone().sub(A.pos).cross(C.pos.clone().sub(A.pos));
    const flip = cross.dot(A.nor.clone().add(B.nor).add(C.nor)) < 0;
    for (const q of flip ? [A, C, B] : [A, B, C]) {
      P.push(q.pos.x, q.pos.y, q.pos.z);
      N.push(q.nor.x, q.nor.y, q.nor.z);
    }
  };
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < sides; j++) {
      const [A, B, C, D] = [rings[i][j], rings[i + 1][j], rings[i + 1][j + 1], rings[i][j + 1]];
      tri(A, B, C);
      tri(A, C, D);
    }
  }
  if (cap) {
    for (const k of [0, rings.length - 1]) {
      const other = st[k === 0 ? 1 : k - 1].p;
      const n = V(st[k].p).sub(V(other)).normalize();
      const centre = { pos: V(st[k].p), nor: n };
      for (let j = 0; j < sides; j++) tri(centre, { pos: rings[k][j].pos, nor: n }, { pos: rings[k][j + 1].pos, nor: n });
    }
  }
  d.raw(color, P, N);
}

/**
 * 沿一串點放樣的圓管（Catmull-Rom 平滑），半徑可以隨位置變化
 * @param {any} d 零件收集器
 * @param {number} color 頂點色
 * @param {number[][]} pts 路徑控制點
 * @param {number|((t:number)=>number)} radius 半徑，或 0～1 的函式
 * @param {number} sides 截面邊數
 * @param {number} segs 沿路徑切幾段
 * @param {boolean} cap 是否封口
 */
export function pipe(d, color, pts, radius, sides = 6, segs = 6, cap = false) {
  const { THREE } = d;
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
  const rad = typeof radius === 'function' ? radius : () => radius;
  const st = [];
  let u = null;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = curve.getPoint(t);
    const T = curve.getTangent(t);
    if (!u) u = Math.abs(T.y) < 0.9 ? new THREE.Vector3(0, 1, 0).cross(T).normalize() : new THREE.Vector3(1, 0, 0).cross(T).normalize();
    u = u.clone().addScaledVector(T, -u.dot(T)).normalize();
    const v = T.clone().cross(u);
    const r = rad(t);
    st.push({ p: p.toArray(), u: u.toArray(), v: v.toArray(), a: r, b: r });
  }
  sweep(d, color, st, sides, { cap });
}

/** 繞 y 軸的旋轉體（引擎的進氣喇叭、渦輪用）：pts 是 [半徑, 高度]，高度往上增加時法線朝外 */
export function revolve(d, color, pts, sides, pos = [0, 0, 0], rot = [0, 0, 0]) {
  const { THREE } = d;
  const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), sides).toNonIndexed();
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(1, 1, 1)));
  d.raw(color, Array.from(g.attributes.position.array), Array.from(g.attributes.normal.array));
}

/** 平貼的多邊形（單面）：pts 是 3D 頂點，normal 是朝向，貼在表面上當孔洞、溝槽、標線 */
export function decal(d, color, pts, normal) {
  const { THREE } = d;
  const n = new THREE.Vector3(...normal).normalize();
  const P = [];
  const N = [];
  const V = pts.map((p) => new THREE.Vector3(...p));
  for (let i = 1; i < V.length - 1; i++) {
    let tri = [V[0], V[i], V[i + 1]];
    if (tri[1].clone().sub(tri[0]).cross(tri[2].clone().sub(tri[0])).dot(n) < 0) tri = [tri[0], tri[2], tri[1]];
    for (const q of tri) {
      P.push(q.x, q.y, q.z);
      N.push(n.x, n.y, n.z);
    }
  }
  d.raw(color, P, N);
}

// ---------- 輪胎 ----------

/** 輪胎斷面（半徑, 寬度位置）：內側胎唇 → 胎側 → 圓角胎肩 → 胎面 → 外側 */
function tyreProfile(t) {
  const R = WHEEL.r;
  const r = R * t.rim;
  const h = t.w / 2;
  const sh = t.tread === 'slick' ? 0.5 : 0.75; // 胎肩圓角
  const bulge = t.tread === 'knob' ? 0.2 : 0;
  const side = [[r - 0.05, h - 0.45], [r + 0.15, h - 0.02 + bulge], [R - sh * 1.1, h + bulge], [R - sh * 0.3, h - sh * 0.55], [R, h - sh * 1.3]];
  const out = side.map(([a, z]) => [a, -z]);
  if (t.tread === 'street') out.push([R, -0.25], [R - 0.2, 0], [R, 0.25]);
  if (t.tread === 'rain') out.push([R, -0.5], [R - 0.3, 0], [R, 0.5]);
  out.push(...side.reverse());
  return out;
}

/** 雨胎的 V 形排水溝：每一個切面貼一組人字紋，從胎面中線往兩側斜向後掃 */
function chevrons(d, t, n) {
  const R = WHEEL.r;
  const h = t.w / 2;
  const dist = R * Math.cos(Math.PI / n) + 0.03;
  const half = R * Math.sin(Math.PI / n) * 0.78;
  for (let k = 0; k < n; k++) {
    const a = ((k + 0.5) / n) * Math.PI * 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const at = (u, z) => [c * dist - s * u, s * dist + c * u, z];
    for (const z of [-1, 1]) {
      const [z0, z1] = [0.55 * z, (h - 1.2) * z];
      decal(d, HOLE, [at(half, z0), at(half - 0.34, z0), at(-half - 0.34, z1), at(-half, z1)], [c, s, 0]);
    }
  }
}

/** 越野胎的大牙塊：兩排交錯，均勻排在胎面上 */
function knobs(d, t, n) {
  const R = WHEEL.r;
  const h = t.w / 2;
  d.as('rubber', () => {
    for (let i = 0; i < n; i++) {
      for (const row of [-1, 1]) {
        const a = ((i + (row > 0 ? 0.5 : 0)) / n) * Math.PI * 2;
        d.box(0x3a3b42, [1.4, 0.8, h * 0.78], [Math.cos(a) * (R + 0.15), Math.sin(a) * (R + 0.15), row * h * 0.46], [0, 0, a + Math.PI / 2]);
      }
    }
  });
}

/** 煞車碟盤：外緣厚度、摩擦面、中間的鐘罩，面上有通風溝和一圈鑽孔（z 是碟盤中心） */
function disc(d, r, zd, holes) {
  const rd = r - 0.55;
  d.as('metal', () => {
    d.lathe(DISC, [[rd, zd - 0.25], [rd, zd + 0.2], [2.3, zd + 0.2], [1.9, zd + 0.7]], 18);
    d.lathe(DISC_DARK, [[rd * 0.62, zd + 0.215], [rd * 0.62 - 0.35, zd + 0.215]], 20);
  });
  if (!holes) return;
  const n = 12;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.1;
    const rr = (rd + 2.4) / 2 + 0.25 + (i % 2) * 0.3;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const q = (k, m) => [c * (rr + k) - s * m, s * (rr + k) + c * m, zd + 0.23];
    decal(d, HOLE, [q(-0.22, -0.22), q(0.22, -0.22), q(0.22, 0.22), q(-0.22, 0.22)], [0, 0, 1]);
  }
}

/** 一個輪子：輪胎＋輪圈＋煞車碟（卡鉗不跟著轉，放在車身那邊） */
export function wheelParts(d, id) {
  const t = TYRES[id];
  const R = WHEEL.r;
  const r = R * t.rim;
  const h = t.w / 2;
  if (d.low) return lowWheel(d, t, r, h);
  const n = 24;
  d.as('rubber', () => d.lathe(TYRE, tyreProfile(t), n));
  if (t.tread === 'knob') knobs(d, t, 10);
  if (t.tread === 'rain') chevrons(d, t, n);
  if (t.band) {
    // 胎側一圈彩色標線，不寫字
    const rb = (r + R) / 2;
    d.as('plastic', () => d.lathe(t.band, [[rb + 0.1, h + 0.02], [rb - 0.2, h + 0.02]], n));
  }
  // 精細版的輪圈（桶身、輻條、輪轂）是 Blender 做的一體鍛造網格，這裡只做輪胎和碟盤
  disc(d, r, h - DISC_IN, true);
}

/** 手機版：一顆輪 ≤ 90 三角形，靠顏色和輻條數分款：輪胎、一片輪圈面、每支輻條一片平面 */
function lowWheel(d, t, r, h) {
  const R = WHEEL.r;
  // 內側朝車底看不到，只做胎面和外側胎壁，省下來的三角形拿去把輪子做圓
  d.as('rubber', () => d.lathe(TYRE, [[R, -h + 0.4], [R, h - 0.8], [r, h - 0.3]], 12));
  const n = { y: 5, lock: 5, aero: 6, cross: 6, six: 6, dish: 8 }[t.spoke];
  const wide = { lock: 0.3, six: 0.27, dish: 0.14, y: 0.2, aero: 0.4, cross: 0.1 }[t.spoke];
  d.as('carbon', () => {
    d.lathe(t.spoke === 'aero' || t.spoke === 'dish' ? t.lip : DISC_DARK, [[r, h - 0.35], [0, h - 0.35]], 12);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const o = [[Math.cos(a - wide) * (r - 0.5), Math.sin(a - wide) * (r - 0.5)], [Math.cos(a + wide) * (r - 0.5), Math.sin(a + wide) * (r - 0.5)], [Math.cos(a + 0.1) * 1.2, Math.sin(a + 0.1) * 1.2], [Math.cos(a - 0.1) * 1.2, Math.sin(a - 0.1) * 1.2]];
      d.shape(t.color, o, h - 0.25, [0, 0, 0], [0, 0, 0]);
    }
  });
}

/** 卡鉗：固定在車身上（不跟著輪子轉），沿碟盤外緣的弧形本體、兩道補強肋、外側三顆活塞凸起（對側也三顆，共六活塞）、一條油管
 * 外側面在 h-2.1 以內，不會和輪轂、輻條重疊 */
export function calipers(d, id) {
  const t = TYRES[id];
  if (d.low) return;
  const r = WHEEL.r * t.rim;
  const zc = t.w / 2 - DISC_IN;
  const a = Math.PI * 0.72;
  const k = r - 0.95; // 本體中心離輪軸多遠：跨在碟盤外緣
  for (const x of [WHEEL.front, WHEEL.rear]) {
    for (const side of [-1, 1]) {
      const at = (ang, rad, dz) => [x + Math.cos(ang) * rad, WHEEL.r + Math.sin(ang) * rad, side * (WHEEL.z + zc + dz)];
      const radial = (ang) => [Math.cos(ang), Math.sin(ang), 0];
      const arc = (span, n, rad, dz, ha, hb) => Array.from({ length: n + 1 }, (_, j) => {
        const ang = a - span + (2 * span * j) / n;
        return { p: at(ang, rad, dz), u: radial(ang), v: [0, 0, 1], a: ha, b: hb };
      });
      d.as('plastic', () => {
        sweep(d, t.caliper, arc(0.4, 6, k, 0, 0.32, 0.9), 10, { cap: true, e: 4 }); // 弧形本體
        for (const dr of [-0.2, 0.2]) sweep(d, t.caliper, arc(0.34, 6, k + dr, 0.9, 0.06, 0.12), 6, { cap: true, e: 2 }); // 兩道補強肋
        for (const off of [-0.22, 0, 0.22]) d.cyl(t.caliper, 0.2, 0.22, 0.24, at(a + off, k, 0.95), [Math.PI / 2, 0, 0], 12); // 活塞凸起
        d.cyl(0x2a2c31, 0.1, 0.1, 0.4, at(a - 0.36, k + 0.22, 0.6), [Math.PI / 2, 0, 0], 8); // 排氣螺絲
      });
      // 油管：從卡鉗上緣接出來，往車內走
      d.as('rubber', () => pipe(d, 0x1d1e22, [at(a + 0.4, k + 0.1, -0.2), at(a + 0.55, k + 0.35, -1.0), at(a + 0.6, k + 0.25, -2.2)], 0.09, 8, 8));
    }
  }
}
