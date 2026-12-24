// 場景裡的模型：樹、岩石、房子、看台……全部用基本形狀拼出來，合併成一個幾何後大量複製
import { fbm, lerp, rand } from './terrain.js';

/**
 * 把好幾個幾何合併成一個，並把顏色寫進頂點
 * @param {Array<{geo:any, color?:number|string, at?:number[], rot?:number[], scale?:number[]|number, shade?:(x:number,y:number,z:number)=>number}>} parts
 */
export function mergeParts(THREE, parts) {
  const pos = [];
  const nor = [];
  const uv = [];
  const col = [];
  const m = new THREE.Matrix4();
  const nm = new THREE.Matrix3();
  const v = new THREE.Vector3();
  const color = new THREE.Color();
  for (const part of parts) {
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo;
    const s = part.scale ?? 1;
    m.compose(
      new THREE.Vector3(...(part.at ?? [0, 0, 0])),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(part.rot ?? [0, 0, 0]))),
      Array.isArray(s) ? new THREE.Vector3(...s) : new THREE.Vector3(s, s, s),
    );
    nm.getNormalMatrix(m);
    color.set(part.color ?? 0xffffff);
    const own = part.color == null ? g.attributes.color : null; // 已經上好色的幾何就用它自己的顏色
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      pos.push(v.x, v.y, v.z);
      if (own) color.fromBufferAttribute(own, i);
      const shade = part.shade ? part.shade(v.x, v.y, v.z) : 1;
      col.push(color.r * shade, color.g * shade, color.b * shade);
      v.fromBufferAttribute(g.attributes.normal, i).applyMatrix3(nm).normalize();
      nor.push(v.x, v.y, v.z);
      if (g.attributes.uv) uv.push(g.attributes.uv.getX(i), g.attributes.uv.getY(i));
      else uv.push(0, 0);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}

const box = (THREE, x, y, z) => new THREE.BoxGeometry(x, y, z);
const tube = (THREE, a, b, h, n = 8) => new THREE.CylinderGeometry(a, b, h, n);

/** 圓角的牆體，底部在 y = 0 */
export function block(THREE, w, h, d, r = 5) {
  const x = w / 2;
  const y = d / 2;
  const s = new THREE.Shape();
  s.moveTo(-x + r, -y);
  s.lineTo(x - r, -y);
  s.quadraticCurveTo(x, -y, x, -y + r);
  s.lineTo(x, y - r);
  s.quadraticCurveTo(x, y, x - r, y);
  s.lineTo(-x + r, y);
  s.quadraticCurveTo(-x, y, -x, y - r);
  s.lineTo(-x, -y + r);
  s.quadraticCurveTo(-x, -y, -x + r, -y);
  return new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 3 }).rotateX(-Math.PI / 2);
}

/** 把球面弄得凹凸不平，用在樹冠和岩石 */
function lumpy(THREE, radius, detail, amount, seed, faceted = false) {
  const g = new THREE.IcosahedronGeometry(radius, detail);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 1 + (fbm(v.x / radius * 1.4 + 9, v.y / radius * 1.4 + v.z / radius * 1.4 + 9, 3, seed) - 0.5) * amount;
    p.setXYZ(i, v.x * k, v.y * k, v.z * k);
  }
  g.computeVertexNormals();
  if (!faceted) {
    // 樹冠用平滑的法線，貼圖重複幾次讓葉子大小合理
    const { normal, uv } = g.attributes;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize();
      normal.setXYZ(i, v.x, v.y, v.z);
      uv.setXY(i, uv.getX(i) * 4, uv.getY(i) * 2);
    }
  }
  return g;
}

/** 針葉樹：高度約 1，回傳樹幹與枝葉兩個幾何 */
export function pine(THREE, layers = 6) {
  const trunk = mergeParts(THREE, [{ geo: tube(THREE, 0.012, 0.034, 0.9, 6), at: [0, 0.45, 0], color: 0x5a4330 }]);
  const parts = [];
  for (let i = 0; i < layers; i++) {
    const k = i / (layers - 1);
    const r = lerp(0.25, 0.07, k);
    const h = lerp(0.3, 0.2, k);
    const y = lerp(0.24, 0.88, k);
    const cone = new THREE.ConeGeometry(r, h, 9, 1, true);
    // 每一層底部上下錯開，看起來像垂下來的枝條
    const p = cone.attributes.position;
    for (let j = 0; j < p.count; j++) {
      if (p.getY(j) < 0) {
        const a = Math.atan2(p.getZ(j), p.getX(j));
        const w = 1 + Math.sin(a * 3 + i * 2) * 0.13;
        p.setXYZ(j, p.getX(j) * w, p.getY(j) - Math.sin(a * 4 + i) * 0.018, p.getZ(j) * w);
      }
    }
    parts.push({
      geo: cone, at: [0, y, 0], rot: [0, i * 1.1, 0], color: 0xffffff,
      shade: (x, yy, z) => (0.5 + Math.min(1, Math.hypot(x, z) / r) * 0.5) * (0.72 + k * 0.4),
    });
  }
  return { trunk, crown: mergeParts(THREE, parts) };
}

/** 闊葉樹：高度約 1，solid 是裡面的實心，crown 是外層有洞的葉子 */
export function broadleaf(THREE, detail = 2) {
  const trunk = mergeParts(THREE, [
    { geo: tube(THREE, 0.026, 0.05, 0.5, 7), at: [0, 0.25, 0], color: 0x6a5038 },
    { geo: tube(THREE, 0.012, 0.022, 0.3, 5), at: [0.07, 0.48, 0.02], rot: [0, 0, -0.6], color: 0x6a5038 },
    { geo: tube(THREE, 0.012, 0.022, 0.3, 5), at: [-0.07, 0.5, -0.03], rot: [0.2, 0, 0.6], color: 0x6a5038 },
  ]);
  // 一片片扁平的雲層往上疊，越高越小，輪廓才不會像一顆球
  const blobs = [[0.02, 0.96, 0, 0.13], [-0.07, 0.83, 0.05, 0.19], [0.13, 0.72, -0.05, 0.21], [-0.17, 0.62, -0.06, 0.21], [0.1, 0.55, 0.16, 0.19], [0.05, 0.56, -0.19, 0.17]];
  if (detail < 2) blobs.splice(4, 1);
  const flat = [1.25, 0.62, 1.25];
  const shade = (x, y) => 0.5 + Math.max(0, Math.min(1, (y - 0.4) / 0.5)) * 0.6;
  const crown = [];
  for (const [i, [x, y, z, r]] of blobs.entries()) {
    crown.push({ geo: lumpy(THREE, r, detail, 0.75, i), at: [x, y, z], scale: flat, color: 0x8c8c8c, shade });
  }
  const shell = [];
  for (const [i, [x, y, z, r]] of blobs.entries()) {
    shell.push({ geo: lumpy(THREE, r * 1.17, detail, 0.75, i), at: [x, y, z], scale: flat, color: 0xffffff, shade });
  }
  return { trunk, solid: mergeParts(THREE, crown), crown: mergeParts(THREE, shell) };
}

/** 灌木 */
export function bush(THREE, detail = 1) {
  const shade = (x, y) => 0.45 + Math.max(0, y) * 0.75;
  return mergeParts(THREE, [
    { geo: lumpy(THREE, 0.5, detail, 0.5, 21), at: [0, 0.3, 0], shade },
    { geo: lumpy(THREE, 0.36, detail, 0.5, 22), at: [0.42, 0.22, 0.12], shade },
    { geo: lumpy(THREE, 0.34, detail, 0.5, 23), at: [-0.38, 0.2, -0.16], shade },
  ]);
}

export function rock(THREE, detail = 2) {
  return mergeParts(THREE, [{
    geo: lumpy(THREE, 1, detail, 1.3, 31, true), scale: [1.15, 0.72, 1], at: [0, 0.25, 0], shade: (x, y) => 0.62 + Math.max(0, y) * 0.45,
  }]);
}

/** 棕櫚樹：高度約 1，樹幹微彎 */
export function palm(THREE, fronds = 9) {
  const parts = [];
  const lean = (y) => y * y * 0.16;
  const steps = 6;
  for (let i = 0; i < steps; i++) {
    const y = ((i + 0.5) / steps) * 0.86;
    parts.push({ geo: tube(THREE, 0.021 - i * 0.001, 0.029 - i * 0.0015, 0.86 / steps + 0.012, 7), at: [lean(y), y, 0], rot: [0, 0, -y * 0.32], color: i % 2 ? 0x8f7657 : 0x7d6549 });
  }
  for (let i = 0; i < 4; i++) {
    parts.push({ geo: new THREE.IcosahedronGeometry(0.024, 0), at: [lean(0.86) + Math.cos(i * 1.6) * 0.035, 0.83, Math.sin(i * 1.6) * 0.035], color: 0x6b4a26 });
  }
  const leaves = [];
  for (let i = 0; i < fronds; i++) {
    const len = 0.4 + rand(i, 51) * 0.07;
    const g = new THREE.PlaneGeometry(len, 0.15, 6, 2);
    const p = g.attributes.position;
    const up = 0.1 + rand(i, 52) * 0.1;
    for (let j = 0; j < p.count; j++) {
      const t = p.getX(j) / len + 0.5;
      const side = p.getY(j);
      p.setXYZ(j, t * len, Math.sin(t * 2.6) * up - t * t * 0.22 - Math.abs(side) * 0.45, side);
    }
    g.computeVertexNormals();
    leaves.push({ geo: g, at: [lean(0.86), 0.86, 0], rot: [0, (i / fronds) * Math.PI * 2 + rand(i, 53) * 0.3, 0], shade: (x, y) => 0.65 + Math.max(0, Math.min(1, (y - 0.7) * 2.4)) * 0.45 });
  }
  return { trunk: mergeParts(THREE, parts), crown: mergeParts(THREE, leaves) };
}

/** 兩片交叉的草；正反面各做一片，光影才會一致 */
export function tuft(THREE) {
  const parts = [];
  for (const r of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    parts.push({ geo: new THREE.PlaneGeometry(1, 1), at: [0, 0.5, 0], rot: [0, r, 0], shade: (x, y) => 0.75 + y * 0.45 });
  }
  const g = mergeParts(THREE, parts);
  // 法線朝上，草的明暗才會跟地面一致
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return g;
}

export function sailboat(THREE) {
  const hull = new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
  const sail = (w, h) => {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.lineTo(w, 0);
    s.quadraticCurveTo(w * 0.55, h * 0.45, 0, h);
    return new THREE.ExtrudeGeometry(s, { depth: 0.5, bevelEnabled: false });
  };
  return mergeParts(THREE, [
    { geo: hull, scale: [26, 8, 8], at: [0, 6, 0], color: 0xf4f1ea },
    { geo: tube(THREE, 1, 1, 1, 14), scale: [25, 1, 7.6], at: [0, 6, 0], color: 0xa9774a },
    { geo: box(THREE, 14, 5, 7), at: [-4, 9, 0], color: 0xe8e4dc },
    { geo: tube(THREE, 0.7, 0.9, 66, 6), at: [3, 39, 0], color: 0xded8cc },
    { geo: sail(-25, 56), at: [1.5, 13, 0], color: 0xffffff },
    { geo: sail(19, 48), at: [5, 11, 0], color: 0xff7a4d },
  ]);
}

/** 看台：長 190、面向 -z；回傳座位位置讓觀眾坐 */
export function grandstand(THREE, neon, canopy = () => []) {
  const steps = 6;
  const parts = [];
  const seats = [];
  const frame = neon ? 0x4a4d6e : 0xc9ced6;
  for (let i = 0; i < steps; i++) {
    const y = 8 + i * 7;
    const z = -20 + i * 9;
    parts.push({ geo: box(THREE, 190, y, 9), at: [0, y / 2, z], color: i % 2 ? 0x9aa2ae : 0xaab2bd });
    parts.push({ geo: box(THREE, 186, 1.6, 4), at: [0, y + 1, z + 1.5], color: neon ? 0x6a3dd6 : 0x2f6fc4 });
    for (let x = -88; x <= 88; x += 8) {
      const id = i * 40 + Math.round(x / 8) + 20;
      if (rand(id, 61) < 0.84) seats.push({ x: x + (rand(id, 62) - 0.5) * 2, y: y + 1.5, z: z + 1, id });
    }
  }
  const top = 8 + steps * 7;
  parts.push(...canopy(top + 34));
  for (const x of [-94, -47, 0, 47, 94]) parts.push({ geo: tube(THREE, 1.6, 1.6, top + 34, 7), at: [x, (top + 34) / 2, 29], color: frame });
  parts.push({ geo: box(THREE, 192, 9, 1), at: [0, 6, -26], color: neon ? 0x1a1c30 : 0xffffff });
  return { geo: mergeParts(THREE, parts), seats };
}

/** 坐著的觀眾，衣服是白色，靠 instance 顏色變化 */
export function spectator(THREE) {
  return mergeParts(THREE, [
    { geo: tube(THREE, 1.5, 2.1, 6, 6), at: [0, 3, 0], color: 0xffffff },
    { geo: new THREE.IcosahedronGeometry(1.6, 1), at: [0, 7.6, 0], color: 0xd9a27e },
  ]);
}

/** 起終點的桁架拱門，橫跨 z 方向 */
export function gantry(THREE, span, neon, extra = []) {
  const parts = [...extra];
  const steel = neon ? 0x5a5f8a : 0xb8bfc9;
  for (const z of [-span / 2, span / 2]) {
    for (const [dx, dz] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) parts.push({ geo: tube(THREE, 0.9, 0.9, 62, 5), at: [dx, 31, z + dz], color: steel });
    for (let i = 0; i < 6; i++) {
      for (const dz of [-4, 4]) parts.push({ geo: tube(THREE, 0.5, 0.5, 13, 4), at: [0, 6 + i * 10, z + dz], rot: [0, 0, i % 2 ? 0.67 : -0.67], color: steel });
      for (const dx of [-4, 4]) parts.push({ geo: tube(THREE, 0.5, 0.5, 13, 4), at: [dx, 6 + i * 10, z], rot: [i % 2 ? 0.67 : -0.67, 0, 0], color: steel });
    }
    parts.push({ geo: box(THREE, 15, 5, 15), at: [0, 2.5, z], color: neon ? 0x23253c : 0x8a8f98 });
  }
  for (const [dx, y] of [[-4, 50], [4, 50], [-4, 64], [4, 64]]) parts.push({ geo: box(THREE, 1.6, 1.6, span + 8), at: [dx, y, 0], color: steel });
  return mergeParts(THREE, parts);
}

export function tyreStack(THREE, fine = true) {
  const parts = [];
  for (let i = 0; i < 3; i++) {
    parts.push({ geo: new THREE.TorusGeometry(4.2, 2.3, fine ? 6 : 4, fine ? 10 : 7), at: [0, 2.3 + i * 4.2, 0], rot: [Math.PI / 2, 0, 0], color: 0xffffff });
  }
  return mergeParts(THREE, parts);
}

/** 熱氣球，直徑約 1 */
export function balloon(THREE, a, b) {
  const parts = [];
  for (let i = 0; i < 10; i++) {
    const g = new THREE.SphereGeometry(0.5, 2, 14, (i / 10) * Math.PI * 2, Math.PI / 5);
    const p = g.attributes.position;
    for (let j = 0; j < p.count; j++) {
      const y = p.getY(j);
      if (y < 0) {
        const k = 1 - (y / 0.5) ** 2 * 0.25;
        p.setXYZ(j, p.getX(j) * k, y * 1.35, p.getZ(j) * k);
      }
    }
    g.computeVertexNormals();
    parts.push({ geo: g, color: i % 2 ? a : b });
  }
  parts.push({ geo: box(THREE, 0.13, 0.1, 0.13), at: [0, -0.95, 0], color: 0x7a5232 });
  for (const [x, z] of [[-0.06, -0.06], [0.06, -0.06], [-0.06, 0.06], [0.06, 0.06]]) {
    parts.push({ geo: box(THREE, 0.006, 0.28, 0.006), at: [x, -0.78, z], color: 0x40372c });
  }
  return mergeParts(THREE, parts);
}

/** 紅燈籠，高約 14，中心在原點 */
export function lantern(THREE, fine = true) {
  return mergeParts(THREE, [
    { geo: new THREE.SphereGeometry(6, fine ? 9 : 7, fine ? 6 : 4), scale: [1, 0.85, 1], color: 0xff4a2a, shade: (x, y) => 1.05 - Math.abs(y) * 0.07 },
    { geo: tube(THREE, 3, 3, 1.6, fine ? 6 : 4), at: [0, 5.2, 0], color: 0xffc94a },
    { geo: tube(THREE, 3, 3, 1.6, fine ? 6 : 4), at: [0, -5.2, 0], color: 0xffc94a },
    { geo: tube(THREE, 0.5, 0.9, 5, 3), at: [0, -8.4, 0], color: 0xffb03a },
  ]);
}

/** 天燈：下面開口的紙燈，高約 22 */
export function skyLantern(THREE) {
  return mergeParts(THREE, [
    { geo: tube(THREE, 9, 6.5, 18, 8), at: [0, 11, 0], color: 0xffa640, shade: (x, y) => 1.25 - y * 0.032 },
    { geo: new THREE.SphereGeometry(9, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), at: [0, 20, 0], scale: [1, 0.45, 1], color: 0xe0702a },
  ]);
}

/** 翹屋簷：四個角往上彎的屋頂 */
export function sweptRoof(THREE, w, d, h, lift = 6) {
  const g = new THREE.PlaneGeometry(1, 1, 12, 8);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) * 2;
    const z = p.getZ(i) * 2;
    const edge = Math.abs(z);
    p.setXYZ(i, (x * w) / 2, h * (1 - edge) ** 1.35 + lift * Math.abs(x) ** 4 * edge ** 2, (z * d) / 2);
  }
  g.computeVertexNormals();
  return g;
}

/** 三層的廟 */
export function temple(THREE) {
  const parts = [
    { geo: box(THREE, 190, 10, 150), at: [0, 3, 0], color: 0x9a9286 },
    { geo: box(THREE, 160, 8, 122), at: [0, 11, 0], color: 0xb0a89a },
    { geo: box(THREE, 46, 6, 24), at: [0, 6, 80], color: 0xa89f90 },
  ];
  for (let i = 0; i < 3; i++) {
    const w = 116 - i * 28;
    const d = 84 - i * 20;
    const y = 15 + i * 46;
    parts.push(
      { geo: box(THREE, w, 34, d), at: [0, y + 17, 0], color: 0xa83226 },
      { geo: sweptRoof(THREE, w + 46, d + 44, 17, 13), at: [0, y + 32, 0], color: i % 2 ? 0x2d6b5c : 0x35786a },
      { geo: box(THREE, w + 4, 3, d + 4), at: [0, y + 31, 0], color: 0xe8b84a },
    );
    for (const x of [-0.5, -0.25, 0.25, 0.5]) for (const z of [-1, 1]) parts.push({ geo: tube(THREE, 2.4, 2.4, 34, 8), at: [x * (w + 14), y + 17, z * (d / 2 + 7)], color: 0xd8442e });
  }
  parts.push({ geo: tube(THREE, 0.6, 5, 26, 8), at: [0, 172, 0], color: 0xf0c765 });
  return mergeParts(THREE, parts);
}

/** 海鷗 */
export function gull(THREE) {
  const wing = (s) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([3, 0, 0, -3, 0, 0, 0, 3, 7 * s, -3, 0, 0, -4, 1.5, 15 * s, 0, 3, 7 * s], 3));
    g.computeVertexNormals();
    return { geo: g, color: 0xffffff };
  };
  return mergeParts(THREE, [
    { geo: new THREE.SphereGeometry(2, 6, 5), scale: [2.6, 0.8, 0.8], color: 0xffffff }, wing(1), wing(-1),
    { geo: new THREE.ConeGeometry(0.7, 2.4, 5), at: [6, 0, 0], rot: [0, 0, -Math.PI / 2], color: 0xffa030 },
  ]);
}

/** 海豚，頭朝 +x */
export function dolphin(THREE) {
  return mergeParts(THREE, [
    { geo: new THREE.SphereGeometry(5, 12, 8), scale: [3, 0.95, 0.9], color: 0x5b7f9e, shade: (x, y) => (y < -1 ? 1.5 : 0.95) },
    { geo: new THREE.ConeGeometry(1.8, 8, 7), at: [16, -0.6, 0], rot: [0, 0, -Math.PI / 2], color: 0x6b8fae },
    { geo: new THREE.ConeGeometry(2.6, 7, 4), at: [-2, 6, 0], rot: [0, 0, 0.5], scale: [1, 1, 0.3], color: 0x4c6d8a },
    { geo: box(THREE, 5, 1, 13), at: [-16, 0, 0], color: 0x4c6d8a },
  ]);
}

/** 遊輪：尖船頭、圓弧的甲板層 */
export function liner(THREE) {
  const s = new THREE.Shape();
  s.moveTo(-160, -20);
  s.quadraticCurveTo(-172, 0, -160, 20);
  s.quadraticCurveTo(60, 34, 190, 0);
  s.quadraticCurveTo(60, -34, -160, -20);
  const hull = (h) => new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 10 }).rotateX(-Math.PI / 2);
  const parts = [{ geo: hull(27), color: 0x24476e }, { geo: hull(4), at: [0, 27, 0], color: 0xffffff }];
  for (let i = 0; i < 5; i++) {
    parts.push({ geo: block(THREE, 230 - i * 36, 12, 40 - i * 5, 14 - i * 2), at: [-22 - i * 5, 31 + i * 13, 0], color: 0xf7f5ee });
    parts.push({ geo: block(THREE, 231 - i * 36, 3.6, 41 - i * 5, 14 - i * 2), at: [-22 - i * 5, 35 + i * 13, 0], color: 0x3c5468 });
  }
  for (const x of [-78, -30]) parts.push({ geo: tube(THREE, 11, 9, 36, 14), at: [x, 110, 0], rot: [0, 0, 0.16], scale: [1.4, 1, 0.8], color: 0xd84a35 });
  return mergeParts(THREE, parts);
}
