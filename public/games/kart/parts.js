// 場景共用的小工具：帶狀網格、大量複製、會動的材質、文字看板
import { safeOffset } from './terrain.js';

/** 在頂點程式插入一小段動作（風吹、觀眾跳動） */
export function animate(material, clock, code) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = clock;
    shader.vertexShader = `uniform float uTime;\n${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>\n${code}`);
  };
  material.customProgramCacheKey = () => code;
  return material;
}

export const SWAY = `
  vec3 root = vec3( instanceMatrix[3] );
  float bend = position.y * position.y * 0.018;
  transformed.x += sin( uTime * 1.3 + root.x * 0.013 + root.z * 0.009 ) * bend;
  transformed.z += cos( uTime * 1.1 + root.z * 0.015 ) * bend * 0.7;`;

export const CHEER = `
  float who = float( gl_InstanceID );
  transformed.y += max( 0.0, sin( uTime * ( 4.0 + mod( who, 3.0 ) ) + who * 1.7 ) ) * 1.8 * step( 0.45, fract( who * 0.377 ) );`;

/**
 * 沿著中心線拉出一條帶子，高度以路面為基準
 * @param {(i:number)=>Array<[number,number]|[number,number,number]>} profile 第 i 點的橫切面：[左右位移, 比路面高多少, u]
 * @param {{range?:{from:number,to:number}, skip?:(i:number)=>boolean, repeat?:number, color?:(i:number,k:number)=>any}} [o]
 *   range 只做其中一段；color 回傳每個頂點的顏色
 */
export function ribbon(THREE, track, profile, { range, skip = () => false, repeat = 1, color } = {}) {
  const { pts } = track;
  const n = pts.length;
  const from = range?.from ?? 0;
  const steps = range ? range.to - range.from : n;
  const pos = [];
  const uv = [];
  const idx = [];
  const col = [];
  const c = new THREE.Color();
  let width = 0;
  for (let s = 0; s <= steps; s++) {
    const i = (from + s) % n;
    const p = pts[i];
    const row = profile(i);
    width = row.length;
    row.forEach(([want, h, u], k) => {
      const off = safeOffset(track, i, want);
      pos.push(p.x + p.nx * off, p.z + h, p.y + p.ny * off);
      uv.push(u ?? k / (width - 1), ((from + s) / n) * repeat);
      if (color) {
        c.set(color(i, k));
        col.push(c.r, c.g, c.b);
      }
    });
  }
  for (let s = 0; s < steps; s++) {
    if (skip((from + s) % n)) continue;
    for (let k = 0; k < width - 1; k++) {
      const a = s * width + k;
      idx.push(a, a + 1, a + width, a + 1, a + width + 1, a + width);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (color) geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // 位移由負到正時面會朝下，翻過來讓路面朝上
  const ny = geo.attributes.normal;
  let sum = 0;
  for (let i = 0; i < ny.count; i++) sum += ny.getY(i);
  if (sum < 0) {
    for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
    geo.setIndex(idx);
    geo.computeVertexNormals();
  }
  return geo;
}

/** 用函式算出每個像素的小貼圖，Node 裡也能跑 */
export function paint(THREE, w, h, at) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a = 255] = at(x, y);
      data.set([r, g, b, a], (y * w + x) * 4);
    }
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** 會發光的東西：不受光線影響 */
/** 離鏡頭太近的東西變透明，才不會擋住前面的路（每個分割畫面各自計算） */
export function fadeNear(material) {
  material.transparent = true;
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\n  gl_FragColor.a *= mix( 0.12, 1.0, smoothstep( 100.0, 165.0, 1.0 / gl_FragCoord.w ) );');
  };
  material.customProgramCacheKey = () => 'fade-near';
  return material;
}

export const glowing = (THREE, o = {}) => new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, ...o });

/** 依照清單大量複製同一個模型 */
export function instances(THREE, geo, mat, list, { color, shadow = true, name } = {}) {
  const mesh = new THREE.InstancedMesh(geo, mat, list.length);
  const m = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const rot = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const size = new THREE.Vector3();
  const c = new THREE.Color();
  list.forEach((p, i) => {
    euler.set(p.tiltX ?? 0, p.rot ?? 0, p.tilt ?? 0, 'YXZ');
    const s = p.size ?? 1;
    m.compose(pos.set(p.x, p.h ?? 0, p.y), rot.setFromEuler(euler), size.set(s * (p.wide ?? 1), s, s * (p.wide ?? 1)));
    mesh.setMatrixAt(i, m);
    if (color) mesh.setColorAt(i, c.set(color(p, i)));
  });
  mesh.castShadow = shadow;
  mesh.receiveShadow = shadow;
  mesh.name = name ?? '';
  return mesh;
}

export const pick = (list, k) => list[Math.min(list.length - 1, Math.floor(k * list.length))];

/** 文字看板；沒有 canvas 的環境（測試）回傳 null */
export function signTexture(THREE, w, h, draw) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export const FONT = '"Noto Sans TC", "Microsoft JhengHei", sans-serif';

/** 把一塊看板畫成單行大字 */
export function wordTexture(THREE, w, h, text, { back, front, border = front, size = h * 0.6, glow = false }) {
  return signTexture(THREE, w, h, (ctx) => {
    ctx.fillStyle = back;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = border;
    ctx.lineWidth = Math.max(4, h * 0.045);
    ctx.strokeRect(6, 6, w - 12, h - 12);
    ctx.fillStyle = front;
    if (glow) {
      ctx.shadowColor = front;
      ctx.shadowBlur = 24;
    }
    ctx.font = `900 ${Math.round(size)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2 + 3, w - 50);
  });
}
