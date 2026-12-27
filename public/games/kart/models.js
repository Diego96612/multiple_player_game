// 場景裡的模型：樹、岩石、房子、看台……全部用基本形狀拼出來，合併成一個幾何後大量複製
import { lerp, rand } from './terrain.js';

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

/** 熱氣球，直徑約 1：多片布幅、中間一圈色帶、裙襬、繩索與藤編吊籃 */
export function balloon(THREE, a, b, band = 0xfaf3df) {
  const profile = [[0.1, -0.62], [0.26, -0.53], [0.4, -0.36], [0.485, -0.12], [0.5, 0.08], [0.45, 0.3], [0.31, 0.48], [0.13, 0.6], [0, 0.64]];
  const wedge = (k, n, scale = 1) => new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r * scale, y)), 2, (k / n) * Math.PI * 2, (Math.PI * 2) / n);
  const parts = [];
  const gores = 12;
  for (let i = 0; i < gores; i++) parts.push({ geo: wedge(i, gores), color: i % 2 ? a : b });
  // 中間一圈色帶：把中段的曲線放大一點點貼在外面
  const mid = profile.slice(3, 6);
  for (let i = 0; i < gores; i++) {
    parts.push({ geo: new THREE.LatheGeometry(mid.map(([r, y]) => new THREE.Vector2(r * 1.006, y)), 2, (i / gores) * Math.PI * 2, (Math.PI * 2) / gores), color: band });
  }
  parts.push({ geo: tube(THREE, 0.1, 0.12, 0.09, 8), at: [0, -0.665, 0], color: 0x3a3028 });
  parts.push({ geo: tube(THREE, 0.025, 0.025, 0.07, 6), at: [0, -0.76, 0], color: 0x9a9ea4 });
  // 吊籃：藤編的籃身、深色邊框、四條繩
  parts.push({ geo: box(THREE, 0.15, 0.1, 0.15), at: [0, -0.98, 0], color: 0x9a6a3c });
  parts.push({ geo: box(THREE, 0.17, 0.014, 0.17), at: [0, -0.925, 0], color: 0x4a3420 });
  for (const [x, z] of [[-0.07, -0.07], [0.07, -0.07], [-0.07, 0.07], [0.07, 0.07]]) {
    parts.push({ geo: box(THREE, 0.004, 0.27, 0.004), at: [x * 0.85, -0.79, z * 0.85], rot: [z * 0.9, 0, -x * 0.9], color: 0x3a3028 });
  }
  return mergeParts(THREE, parts);
}

/** 紅燈籠，高約 14，中心在原點：絹面、肋條、黑漆上下蓋、金邊、流蘇 */
export function lantern(THREE, fine = true) {
  const seg = fine ? 10 : 6;
  const body = fine ? [[0.6, -5.2], [3, -5], [5, -3.4], [5.9, -1], [5.9, 1], [5, 3.4], [3, 5], [0.6, 5.2]] : [[0.6, -5.2], [4.6, -3.4], [5.9, 0], [4.6, 3.4], [0.6, 5.2]];
  const parts = [
    { geo: new THREE.LatheGeometry(body.map(([r, y]) => new THREE.Vector2(r, y)), seg), color: 0xff4a2a, shade: (x, y) => 1.08 - Math.abs(y) * 0.05 },
    { geo: tube(THREE, 3.2, 3.6, 1.8, seg), at: [0, 5.6, 0], color: 0x2a1a12 },
    { geo: tube(THREE, 3.6, 3.2, 1.8, seg), at: [0, -5.6, 0], color: 0x2a1a12 },
    { geo: tube(THREE, 3.7, 3.7, 0.4, seg), at: [0, 4.6, 0], color: 0xe6b84a },
    { geo: tube(THREE, 3.7, 3.7, 0.4, seg), at: [0, -4.6, 0], color: 0xe6b84a },
    { geo: tube(THREE, 0.35, 0.35, 2.2, 3), at: [0, 7.4, 0], color: 0x2a1a12 },
  ];
  if (fine) {
    parts.push({ geo: new THREE.TorusGeometry(6, 0.24, 3, seg), rot: [Math.PI / 2, 0, 0], color: 0xe9bc4e });
    parts.push({ geo: tube(THREE, 0.5, 0.2, 4.6, 4), at: [0, -9.2, 0], color: 0xd8301e }, { geo: tube(THREE, 0.9, 0.9, 0.9, 4), at: [0, -6.4, 0], color: 0xe6b84a });
  } else {
    parts.push({ geo: tube(THREE, 0.5, 0.2, 4, 3), at: [0, -8.6, 0], color: 0xd8301e });
  }
  return mergeParts(THREE, parts);
}

/** 天燈：四方形的薄紙燈，上窄下寬，底下有竹框和火光，高約 22 */
export function skyLantern(THREE) {
  return mergeParts(THREE, [
    { geo: new THREE.CylinderGeometry(7.6, 9.4, 18, 4, 1, true), at: [0, 11, 0], rot: [0, Math.PI / 4, 0], color: 0xffa640, shade: (x, y) => 1.3 - y * 0.034 },
    { geo: new THREE.CylinderGeometry(0.1, 7.6, 3, 4), at: [0, 21.5, 0], rot: [0, Math.PI / 4, 0], color: 0xe0702a },
    { geo: box(THREE, 12.2, 0.7, 0.7), at: [0, 2, 0], rot: [0, 0, 0], color: 0x6a4a28 },
    { geo: box(THREE, 0.7, 0.7, 12.2), at: [0, 2, 0], color: 0x6a4a28 },
    { geo: new THREE.SphereGeometry(1.6, 5, 4), at: [0, 3.6, 0], color: 0xfff3b0 },
  ]);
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

/**
 * 船殼：沿船長放樣，船頭尖、船尾是平的，兩舷往上翹；顏色依高度分成水下、水線帶和船舷三段
 * 船頭朝 +x，水線在 y = 0，船底中心 z = 0
 */
function hullGeo(THREE, { L, B, depth, free, bottom, stripe, side, deckColor, rows = 10, cols = 5 }) {
  const grid = (u, v) => {
    const t = u * 2 - 1;
    const w = t >= 0 ? (1 - t ** 2.2) ** 0.6 : lerp(0.62, 1, 1 - (-t) ** 2.4);
    const keel = -depth * (1 - 0.55 * Math.abs(t) ** 2.2);
    const sheer = free * (1 + (t > 0 ? 0.55 : 0.2) * t * t);
    const phi = (v * Math.PI) / 2;
    return [t * L / 2, keel + (sheer - keel) * (1 - Math.cos(phi)), (B / 2) * w * Math.sin(phi) ** 0.8];
  };
  const pos = [];
  const col = [];
  const c = new THREE.Color();
  const tri = (a, b, d, color, out = true) => {
    const n = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)).cross(new THREE.Vector3(...d).sub(new THREE.Vector3(...a)));
    const mid = [(a[0] + b[0] + d[0]) / 3, (a[1] + b[1] + d[1]) / 3, (a[2] + b[2] + d[2]) / 3];
    const dir = out ? new THREE.Vector3(0, mid[1] + depth * 0.2, mid[2]) : new THREE.Vector3(0, 1, 0);
    const flip = n.dot(dir) < 0;
    for (const p of flip ? [a, d, b] : [a, b, d]) {
      pos.push(...p);
      c.set(color);
      col.push(c.r, c.g, c.b);
    }
  };
  for (const sd of [-1, 1]) {
    const at = (i, j) => { const p = grid(i / rows, j / cols); return [p[0], p[1], p[2] * sd]; };
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        const [p, q, r, u] = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)];
        const y = (p[1] + u[1]) / 2;
        const color = y < -0.5 ? bottom : y < 2.4 ? stripe : side;
        tri(p, q, r, color);
        tri(q, u, r, color);
      }
    }
  }
  // 甲板
  for (let i = 0; i < rows; i++) {
    const a = grid(i / rows, 1);
    const b = grid((i + 1) / rows, 1);
    tri([a[0], a[1], a[2]], [b[0], b[1], b[2]], [a[0], a[1], -a[2]], deckColor, false);
    tri([b[0], b[1], b[2]], [b[0], b[1], -b[2]], [a[0], a[1], -a[2]], deckColor, false);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** 弧形的帆：後緣（leech）鼓出去，吃風處有弧度；底邊在 y = 0，桅桿在 x = 0 */
function sailGeo(THREE, foot, height, camber) {
  const rows = 8;
  const cols = 5;
  const pos = [];
  for (let i = 0; i <= rows; i++) {
    const v = i / rows;
    const len = foot * (1 - v) * (1 + 0.16 * Math.sin(v * Math.PI));
    for (let j = 0; j <= cols; j++) {
      const u = j / cols;
      pos.push(-u * len, v * height, Math.sin(u * Math.PI) * camber * (1 - v * 0.6));
    }
  }
  const idx = [];
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const a = i * (cols + 1) + j;
    idx.push(a, a + 1, a + cols + 1, a + 1, a + cols + 2, a + cols + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** 單桅帆船：白色船殼、藍色水線帶、柚木甲板、主帆與前帆；長約 46、桅高約 64 */
export function sailboat(THREE) {
  const hull = hullGeo(THREE, { L: 46, B: 13, depth: 5, free: 3.4, bottom: 0x8a2c26, stripe: 0x2a4d78, side: 0xf6f3ec, deckColor: 0xb08a58 });
  const parts = [
    { geo: hull },
    { geo: box(THREE, 15, 3.2, 7), at: [-3, 5.4, 0], color: 0xf1ede2 },
    { geo: box(THREE, 13, 0.9, 7.4), at: [-3, 5.5, 0], color: 0x24384a },
    { geo: box(THREE, 12, 0.5, 5), at: [-3, 7.1, 0], color: 0xd9d4c6 },
    { geo: box(THREE, 8, 0.5, 6), at: [-17, 3.5, 0], color: 0x2a2d31 },
    { geo: tube(THREE, 0.55, 0.8, 62, 6), at: [4, 34, 0], color: 0xd9d6cc },
    { geo: box(THREE, 0.5, 0.5, 9), at: [4, 36, 0], color: 0xd9d6cc },
    { geo: box(THREE, 0.5, 0.5, 6), at: [4, 56, 0], color: 0xd9d6cc },
    { geo: box(THREE, 20, 0.8, 0.8), at: [-6, 10, 0], color: 0xd9d6cc },
    { geo: sailGeo(THREE, 20, 52, 2.4), at: [3.4, 10.6, 0], color: 0xf7f3e8 },
    { geo: sailGeo(THREE, 22, 46, 1.6).scale(-1, 1, 1), at: [4.6, 8.4, 0], rot: [0, 0, 0], color: 0xe8e2d2 },
    { geo: box(THREE, 0.3, 0.3, 0.3), at: [4, 66, 0], color: 0xd65a3a },
  ];
  for (const [x, y] of [[23, 3.6], [-22, 3]]) parts.push({ geo: box(THREE, 0.25, 0.25, 0.25), at: [x, y, 0], color: 0x2a2d31 });
  return mergeParts(THREE, parts);
}

/** 漁船：高船頭、駕駛室、桅桿吊桿、舷側的輪胎護舷、甲板上的漁網與魚箱；長約 40 */
export function fishingBoat(THREE, color = 0x2f6f9a) {
  const hull = hullGeo(THREE, { L: 40, B: 13, depth: 5, free: 4.6, bottom: 0x3a2a24, stripe: 0xf4f1ea, side: color, deckColor: 0x8a8d90 });
  const parts = [
    { geo: hull },
    { geo: box(THREE, 12, 10, 9), at: [-5, 4.6, 0], color: 0xf4f1ea },
    { geo: box(THREE, 12.8, 1, 9.8), at: [-5, 14.6, 0], color: 0x3a3d42 },
    { geo: box(THREE, 0.5, 3.4, 8.2), at: [1.1, 9.6, 0], color: 0x1d2a36 },
    { geo: box(THREE, 10, 3.2, 0.5), at: [-5, 9.6, 4.6], color: 0x1d2a36 },
    { geo: box(THREE, 10, 3.2, 0.5), at: [-5, 9.6, -4.6], color: 0x1d2a36 },
    { geo: tube(THREE, 0.5, 0.6, 26, 5), at: [8, 17, 0], color: 0xe9e4d8 },
    { geo: tube(THREE, 0.3, 0.3, 22, 4), at: [8, 25, 0], rot: [0, 0, -1.0], color: 0xe9e4d8 },
    { geo: tube(THREE, 0.5, 0.5, 6, 5), at: [-6, 20, 0], color: 0x2a2d31 },
    { geo: box(THREE, 6, 2.4, 5), at: [12, 4.6, 0], color: 0xe0a53a },
    { geo: box(THREE, 4, 2, 4), at: [-14, 4.6, 2], color: 0xc8c2b4 },
  ];
  for (const z of [-1, 1]) for (let i = 0; i < 4; i++) parts.push({ geo: new THREE.TorusGeometry(1.4, 0.7, 4, 7), at: [-12 + i * 6, 1.2, z * 5.9], rot: [0, Math.PI / 2, 0], color: 0x1d1d1f });
  parts.push({ geo: new THREE.IcosahedronGeometry(2.6, 0), at: [-15, 6.4, -2.6], scale: [1.4, 0.5, 1], color: 0x9a8a62 });
  return mergeParts(THREE, parts);
}
