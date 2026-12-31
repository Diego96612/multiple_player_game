// 老街（lantern-scape.js 的 inOldStreet 範圍）路面外緣的石板路緣、石板人行道與落在上面的櫻花花瓣。
// 純外觀：車子的碰撞、護欄位置都不變，路緣用斜面收邊，車輪壓上去只埋進去一點點。
// 截面（離中心線的距離，half 是路面半寬）：half～half+4 路緣、half+4～half+27 人行道（護欄在 half+26）
import { fbm, lerp, rand, smooth, trackInfo } from './terrain.js';
import { SCREEN_BUMP, chain } from './materials.js';
import { photoKit } from './photo-materials.js';
import { inOldStreet } from './lantern-scape.js';
import { ribbon } from './parts.js';
import * as tex from './textures.js';

/** 路緣的截面 [離路面邊緣多遠, 高出路面中心線多少, 貼圖 u]；路面本身在 0.35 */
const CURB = [[0, 0.35, 0], [0.8, 1.75, 0.28], [1.2, 1.85, 0.33], [3.4, 1.85, 0.78], [3.9, 1.3, 0.9], [4, 1.25, 1]];
/** 人行道高度、寬度（從路緣外側算起）、石板一格多大（沿路與橫向的世界單位，貼圖是 6×6 塊石板） */
const WALK = { h: 1.25, width: 23.5, tile: 40 };

const lay = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };

/** 某個離路面邊緣的距離上，地面比路面中心線高多少（落花貼在這個高度上） */
function surfaceAt(out) {
  if (out <= 0) return 0.35;
  if (out >= CURB.at(-1)[0]) return WALK.h;
  const k = CURB.findIndex(([o]) => o >= out);
  const [o0, h0] = CURB[k - 1];
  const [o1, h1] = CURB[k];
  return lerp(h0, h1, (out - o0) / (o1 - o0));
}

/** 老街範圍的取樣點編號區間（第一個與最後一個），沒有就回傳 null */
function streetRange(track) {
  let from = -1;
  let to = -1;
  for (let i = 0; i < track.n; i++) {
    if (!inOldStreet(track, i) || track.pts[i].wall) continue;
    if (from < 0) from = i;
    to = i;
  }
  return from < 0 ? null : { from, to };
}

/** 把兩條帶子接成一個幾何（左右各一條，只畫一次） */
function joinGeometries(THREE, list) {
  const geo = new THREE.BufferGeometry();
  const names = Object.keys(list[0].attributes);
  for (const name of names) {
    const size = list[0].attributes[name].itemSize;
    geo.setAttribute(name, new THREE.Float32BufferAttribute(list.flatMap((g) => Array.from(g.attributes[name].array)), size));
  }
  let base = 0;
  const index = [];
  for (const g of list) {
    for (const i of g.index.array) index.push(i + base);
    base += g.attributes.position.count;
  }
  geo.setIndex(index);
  return geo;
}

/** 人行道：照片石板，花紋跟著路走（排得整齊），細凹凸用螢幕導數；手機沒有照片就用單色 */
function walkMaterial(ctx) {
  const { THREE, q } = ctx;
  const kit = photoKit(THREE, q);
  if (!kit || !q.pbr) return new THREE.MeshLambertMaterial({ color: 0x9a9082, vertexColors: true, ...lay });
  const photo = kit.maps('citywalk');
  const mat = new THREE.MeshStandardMaterial({ map: photo.col, vertexColors: true, roughness: 0.92, metalness: 0, envMapIntensity: 0.4, ...lay });
  mat.color.setRGB(1.35, 1.3, 1.22);
  mat.uniforms = { uWalkNrh: { value: photo.nrh } }; // 場景釋放時會一起釋放貼圖
  return chain(mat, 'old-walk', (shader) => {
    shader.uniforms.uWalkNrh = mat.uniforms.uWalkNrh;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D uWalkNrh;\n${SCREEN_BUMP}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = roadBump( normal, texture2D( uWalkNrh, vMapUv ).b * 1.4 / ( 1.0 + length( vViewPosition ) * 0.01 ), faceDirection );`);
  });
}

function curbMaterial(ctx) {
  const { THREE, q } = ctx;
  const map = tex.curbSlabs(THREE, q.aniso);
  return q.pbr ? new THREE.MeshStandardMaterial({ map, roughness: 0.86, metalness: 0, envMapIntensity: 0.4, ...lay }) : new THREE.MeshLambertMaterial({ map, ...lay });
}

/** 兩側各一條的帶子接成一個網格 */
function bothSides(THREE, track, profile, opts) {
  return joinGeometries(THREE, [-1, 1].map((side) => ribbon(THREE, track, (i) => profile(i, side), opts)));
}

/** 落花：薄薄的小花瓣貼在路緣與人行道上，靠邊多、路中間零星幾片；用實例繪製，一次畫完 */
function buildPetals(ctx, range) {
  const { THREE, track, q, group } = ctx;
  const { half } = trackInfo(track);
  const { pts } = track;
  // 花瓣：一片圓潤的橢圓，平貼地面
  const rim = q.crowd === 1
    ? Array.from({ length: 6 }, (_, i) => [Math.cos((i * Math.PI) / 3) * 0.5, Math.sin((i * Math.PI) / 3) * 0.8])
    : [[0.5, 0], [0, 0.8], [-0.5, 0], [0, -0.8]]; // 手機：菱形
  const pos = [[0, 0.1, 0], ...rim.map(([x, z]) => [x, 0.1, z])].flat();
  const index = rim.flatMap((_, i) => [0, 1 + i, 1 + ((i + 1) % rim.length)]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  const tones = [0xffd6e2, 0xffc2d4, 0xf6a9c2, 0xfde4ec];
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide, ...lay, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  const length = (range.to - range.from) * track.spacing;
  const tries = Math.round(length * (q.crowd === 1 ? 4.4 : 0.8));
  const list = [];
  for (let k = 0; k < tries; k++) {
    const s = range.from + rand(k, 810) * (range.to - range.from);
    // 沿路一團一團（樹下多、樹間少）
    if (rand(k, 811) > 0.08 + 1.3 * smooth(0.4, 0.65, fbm(s * 0.07, 1.7, 3, 812, 0))) continue;
    // 離路面邊緣多遠（負的在路面上）：堆在路緣溝（路面邊緣）三成、路緣後面兩成半、靠欄杆三成，
    // 人行道中間一成，路中間只有零星幾片
    const pick = rand(k, 813);
    const r = rand(k, 814);
    const out = pick < 0.3 ? -(r ** 2) * 5 : pick < 0.55 ? 1.2 + r ** 2 * 4 : pick < 0.85 ? 26 - r ** 2 * 5 : pick < 0.95 ? 5 + r * 17 : -5 - r * (half * 2 - 10);
    const side = rand(k, 815) < 0.5 ? -1 : 1;
    const i = Math.min(Math.floor(s), range.to - 1);
    const a = pts[i];
    const b = pts[i + 1];
    const f = s - i;
    const lat = side * (half + out);
    list.push({
      x: lerp(a.x, b.x, f) + lerp(a.nx, b.nx, f) * lat,
      y: lerp(a.y, b.y, f) + lerp(a.ny, b.ny, f) * lat,
      z: lerp(a.z, b.z, f) + surfaceAt(out) + 0.07,
      size: 0.6 + rand(k, 816) * 0.5,
      tone: tones[Math.floor(rand(k, 820) * tones.length)],
      k,
    });
  }
  const mesh = new THREE.InstancedMesh(geo, mat, list.length);
  const m = new THREE.Matrix4();
  const spin = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const color = new THREE.Color();
  list.forEach((p, n) => {
    euler.set(0, rand(p.k, 818) * 6.283, 0, 'YXZ');
    mesh.setMatrixAt(n, m.compose(new THREE.Vector3(p.x, p.z, p.y), spin.setFromEuler(euler), new THREE.Vector3(p.size, p.size, p.size)));
    mesh.setColorAt(n, color.set(p.tone));
  });
  mesh.name = 'fallen-petals';
  mesh.receiveShadow = true;
  group.add(mesh);
}

/** 老街範圍的石板路緣、人行道、落花；其他地圖和老街以外的路段不畫 */
export function buildStreetWalk(ctx) {
  const { THREE, track, q, group } = ctx;
  const range = streetRange(track);
  if (!range) return;
  const { half } = trackInfo(track);
  const fine = q.crowd === 1;
  const opts = { range: { from: range.from, to: range.to } };

  const section = fine ? CURB : CURB.filter((__, k) => k % 2 === 0 || k === 5);
  const curbRepeat = Math.round(track.length / tex.CURB_SLABS.period);
  const curb = new THREE.Mesh(bothSides(THREE, track, (_, side) => section.map(([o, h, u]) => [side * (half + o), h, u]), { ...opts, repeat: curbRepeat }), curbMaterial(ctx));
  curb.name = 'old-curb';
  curb.receiveShadow = true;

  // 人行道：u 與 v 都換成「一格石板」為單位，花紋才不會被拉長
  const repeat = Math.round(track.length / WALK.tile);
  const tile = track.length / repeat;
  const cols = fine ? 6 : 2;
  const out0 = CURB.at(-1)[0];
  const walkGeo = bothSides(THREE, track, (_, side) => Array.from({ length: cols + 1 }, (__, k) => {
    const off = half + out0 + (WALK.width * k) / cols;
    return [side * off, k === cols ? 0.3 : WALK.h, off / tile];
  }), {
    ...opts,
    repeat,
    // 一塊一塊不同深淺，靠路緣與靠護欄的地方較髒
    color: (i, k) => {
      const v = (0.82 + fbm(i * 0.09, k * 0.9, 3, 830, 0) * 0.34) * (1 - 0.14 * smooth(cols - 2, cols, k) - 0.08 * smooth(1, 0, k));
      return new THREE.Color(v, v, v);
    },
  });
  const walk = new THREE.Mesh(walkGeo, walkMaterial(ctx));
  walk.name = 'old-walk';
  walk.receiveShadow = true;
  group.add(curb, walk);
  buildPetals(ctx, range);
}
