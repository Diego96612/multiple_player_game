// 六種輪胎輪圈：亮面輪圈唇、漸縮的輻條、打孔碟盤和立體卡鉗；一個輪子一組幾何，四輪共用（軸朝 z，外側朝 +z）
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

// ---------- 輪圈 ----------

/** 輻條：pts 每點 [x, y, z, 寬, 厚]，寬沿輪面內垂直路徑的方向，厚沿 z；末端要埋進輪圈 */
function spoke(d, color, pts, sides = 6) {
  const st = pts.map(([x, y, z, w, t], i) => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const l = Math.hypot(dx, dy) || 1;
    return { p: [x, y, z], u: [-dy / l, dx / l, 0], v: [0, 0, 1], a: w / 2, b: t / 2 };
  });
  sweep(d, color, st, sides, { e: 3 });
}

/** 極座標轉輻條的點：radius、角度、z、寬、厚 */
const at = (r, a, z, w, t) => [Math.cos(a) * r, Math.sin(a) * r, z, w, t];

/** 沿徑向的輻條（可帶斜向偏移）：從 r0 到 r1，寬、厚漸縮，z 從輪轂凹面平順升到輪圈 */
function radial(d, color, a, o) {
  const { r0, r1, z0, z1, w, t, twist = 0, steps = 3 } = o;
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const r = r0 + (r1 - r0) * f;
    const k = f ** 1.5;
    pts.push(at(r, a + twist * f, z0 + (z1 - z0) * k, w[0] + (w[1] - w[0]) * f, t[0] + (t[1] - t[0]) * f));
  }
  spoke(d, color, pts);
}

/** 輪圈外緣（亮面唇）：外圈往內捲的圓角面，deep 是唇往內的深度（甩尾圈深一些） */
function lipProfile(r, h, deep) {
  const pts = [[r + 0.12, h - 1.5], [r + 0.3, h - 0.7], [r + 0.15, h - 0.2], [r - 0.35, h - 0.1], [r - 0.7, h - 0.45]];
  if (deep) pts.push([r - 0.8, h - 1.4], [r - 0.85, h - deep]);
  else pts.push([r - 0.15, h - 0.9]);
  return pts;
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

/** 輪轂：中央凹面加螺絲（count 顆在 bolt 半徑上） */
function hub(d, t, zh, o = {}) {
  const { bolts = 5, bolt = 1.2, size = 1.9, cap = true } = o;
  d.as('metal', () => {
    d.lathe(t.spoke === 'aero' ? STEEL : t.color, [[size + 0.3, zh], [size, zh + 0.45], [size * 0.5, zh + 0.3]], 10);
    for (let i = 0; i < bolts; i++) {
      const a = (i / bolts) * Math.PI * 2 + Math.PI / 2;
      d.cone(STEEL, 0.34, 0.45, [Math.cos(a) * bolt, Math.sin(a) * bolt, zh + 0.55], [Math.PI / 2, 0, 0], 5);
    }
    if (cap) d.lathe(STEEL, [[0.7, zh + 0.18], [0.6, zh + 0.45], [0, zh + 0.5]], 8);
  });
}

/** 一個輪子：輪胎＋輪圈＋煞車碟（卡鉗不跟著轉，放在車身那邊） */
export function wheelParts(d, id) {
  const t = TYRES[id];
  const R = WHEEL.r;
  const r = R * t.rim;
  const h = t.w / 2;
  if (d.low) return lowWheel(d, t, r, h);
  const n = 24;
  const m = 20; // 輪圈的邊數
  const deep = t.spoke === 'dish' ? 2.3 : 0;
  d.as('rubber', () => d.lathe(TYRE, tyreProfile(t), n));
  if (t.tread === 'knob') knobs(d, t, 10);
  if (t.tread === 'rain') chevrons(d, t, n);
  if (t.band) {
    // 胎側一圈彩色標線，不寫字
    const rb = (r + R) / 2;
    d.as('plastic', () => d.lathe(t.band, [[rb + 0.1, h + 0.02], [rb - 0.2, h + 0.02]], n));
  }
  // 輪圈桶內壁和後面板：從輻條之間看進去有深度
  d.as('metal', () => d.lathe(BARREL, [[r - 0.15, h - 0.8], [r - 0.15, -h + 0.9], [1.1, -h + 1.1]], m));
  d.as('carbon', () => d.lathe(t.lip, lipProfile(r, h, deep), m));
  disc(d, r, h - DISC_IN, true);
  const zt = h - (deep ? deep + 0.2 : 0.95); // 輻條末端的 z：藏在輪圈唇後面
  // 輻條用反射適中的材質，遊戲裡不會一片黑
  d.as('carbon', () => spokes(d, t, r, h, zt));
}

/** 各款輻條與輪轂 */
function spokes(d, t, r, h, zt) {
  const c = t.color;
  const rt = r - 0.05; // 末端伸進輪圈
  if (t.spoke === 'y') {
    // 五組 Y 形：粗莖往外分成兩支，莖根連輪轂、兩支末端各碰輪圈
    const zh = h - 1.7;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      radial(d, c, a, { r0: 1.2, r1: 2.8, z0: zh, z1: zh + 0.5, w: [1.9, 1.3], t: [1.1, 0.9], steps: 1 });
      for (const s of [-1, 1]) radial(d, c, a, { r0: 2.5, r1: rt, z0: zh + 0.45, z1: zt, w: [1.0, 0.8], t: [0.8, 0.7], twist: s * 0.2, steps: 2 });
    }
    hub(d, t, zh + 0.2, { bolts: 5 });
  } else if (t.spoke === 'lock') {
    // 五輻＋中心鎖定螺帽
    const zh = h - 1.6;
    for (let i = 0; i < 5; i++) radial(d, c, (i / 5) * Math.PI * 2, { r0: 1.2, r1: rt, z0: zh, z1: zt, w: [2.0, 2.3], t: [1.2, 0.9], steps: 2 });
    d.as('metal', () => {
      d.lathe(0xe0352b, [[1.3, zh + 0.1], [1.35, zh + 0.8], [1.0, zh + 1.1], [0.4, zh + 1.1]], 6);
      d.lathe(STEEL, [[0.45, zh + 1.1], [0.45, zh + 1.3], [0, zh + 1.3]], 6);
    });
  } else if (t.spoke === 'aero') {
    // 碳纖維渦輪扇葉盤蓋：一片片斜葉片，片與片之間看得到縫隙
    const zb = h - 1.3;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const pts = [];
      for (let k = 0; k <= 3; k++) {
        const f = k / 3;
        const rr = 1.2 + (rt - 1.2) * f;
        pts.push(at(rr, a + 0.95 * f ** 0.9, zb + 0.35 * Math.sin(f * 2.2) - 0.1 * f, 0.4 * rr + 0.05, 0.42));
      }
      spoke(d, c, pts, 5);
    }
    hub(d, t, zb + 0.2, { bolts: 0, size: 1.5 });
  } else if (t.spoke === 'cross') {
    // 細十字網狀輻：每個輪轂點發出兩支反向斜的細輻，在中途交叉成網格
    const zh = h - 1.5;
    for (let i = 0; i < 5; i++) {
      for (const s of [-1, 1]) radial(d, c, (i / 5) * Math.PI * 2, { r0: 1.3, r1: rt, z0: zh, z1: zt, w: [0.85, 0.65], t: [0.6, 0.5], twist: s * 0.9, steps: 2 });
    }
    hub(d, t, zh + 0.1, { bolts: 5, bolt: 1.1, size: 1.7 });
  } else if (t.spoke === 'six') {
    // 厚實六輻：越往外越寬，輪圈上有一圈卡榫螺絲
    const zh = h - 1.5;
    for (let i = 0; i < 6; i++) radial(d, c, (i / 6) * Math.PI * 2, { r0: 1.2, r1: rt, z0: zh, z1: zt, w: [2.3, 2.7], t: [1.5, 1.1], steps: 2 });
    hub(d, t, zh + 0.3, { bolts: 6, bolt: 1.25, size: 1.9, cap: false });
    d.as('metal', () => {
      for (let i = 0; i < 9; i++) {
        const a = ((i + 0.5) / 9) * Math.PI * 2;
        d.cone(0x3a3d44, 0.26, 0.4, [Math.cos(a) * (r - 0.4), Math.sin(a) * (r - 0.4), h - 0.1], [Math.PI / 2, 0, 0], 5);
      }
    });
  } else {
    // 深唇甩尾圈：八支亮紫輻條從深凹的輪轂向外撐到深唇
    const zh = zt - 0.1;
    for (let i = 0; i < 8; i++) radial(d, c, (i / 8) * Math.PI * 2, { r0: 1.2, r1: rt, z0: zh, z1: zt + 0.4, w: [1.6, 1.3], t: [1.0, 0.7], steps: 2 });
    hub(d, t, zh + 0.1, { bolts: 5, bolt: 1.15 });
  }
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

/** 卡鉗：固定在車身上，跨在碟盤後上方；圓角的鉗身加一條橫跨碟盤的橋（車身 detail 幾何） */
export function calipers(d, id) {
  const t = TYRES[id];
  if (d.low) return;
  const r = WHEEL.r * t.rim;
  const zc = t.w / 2 - DISC_IN;
  const a = Math.PI * 0.72;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  for (const x of [WHEEL.front, WHEEL.rear]) {
    for (const side of [-1, 1]) {
      const centre = (k) => [x + c * k, WHEEL.r + s * k, side * (WHEEL.z + zc)];
      const body = [[r - 0.9, 2.0, 2.4], [r - 1.7, 2.5, 2.5], [r - 2.5, 2.3, 2.3]];
      const st = body.map(([k, w, b]) => ({ p: centre(k), u: [-s, c, 0], v: [0, 0, 1], a: w / 2, b }));
      d.as('plastic', () => {
        sweep(d, t.caliper, st, 8, { cap: true, e: 3 });
        // 鉗身外側的黑色排氣螺絲和一條銀色油管接頭
        d.cyl(0x2a2c31, 0.28, 0.28, 0.7, centre(r - 0.7).map((v, k) => (k === 2 ? v + side * 2.6 : v)), [Math.PI / 2, 0, 0], 6);
      });
    }
  }
}
