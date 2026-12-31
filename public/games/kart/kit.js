// 建築零件庫：用基本形狀拼出有厚度、有凹槽的牆體與屋頂，同材質合併成一個幾何後大量複製
import { mergeParts } from './models.js';
import { fadeNear, glowing, instances } from './parts.js';
import { material } from './materials.js';

export const TAU = Math.PI * 2;

/** 會投影的材質；其餘（玻璃、發光、細小金屬）不投影，省下陰影的繪製次數。
 * oldtile 是天燈山城老街房屋的瓦頂（見 lantern-scape.js），跟 tile 一樣要投影 */
const CAST = new Set(['plaster', 'brick', 'stone', 'tile', 'oldtile', 'concrete', 'wood', 'rock',
  // house_kit（tools/blender/house_kit.py）做的房子：牆、石作、陶瓦、木頭、油漆木作（百葉、門）、布棚、葉子
  'wall', 'ashlar', 'roof', 'timber', 'log', 'paint', 'cloth', 'leaf']);

/**
 * 零件收集器：每個零件指定表面材質（plaster、brick、tile、glass、metal、glow……），
 * 同一種材質的零件合併成一個幾何。tint 為 '*' 的零件吃實例的主色，'^' 吃輔色。
 * 材質名稱後面加 '/double' 代表雙面（布料、薄片）。
 */
export class Kit {
  constructor(THREE) {
    this.THREE = THREE;
    this.bins = new Map();
  }

  add(kind, geo, { tint = '', ...part } = {}) {
    const key = kind + tint;
    if (!this.bins.has(key)) this.bins.set(key, []);
    this.bins.get(key).push({ geo, ...part });
    return this;
  }

  /** 底面中心在 (x, y, z) 的方塊 */
  box(kind, [w, h, d], [x, y, z], color, o) {
    return this.add(kind, new this.THREE.BoxGeometry(w, h, d), { at: [x, y + h / 2, z], color, ...o });
  }

  /** 底面中心在 (x, y, z) 的圓柱或圓錐台 */
  cyl(kind, rTop, rBottom, h, seg, [x, y, z], color, o) {
    return this.add(kind, new this.THREE.CylinderGeometry(rTop, rBottom, h, seg), { at: [x, y + h / 2, z], color, ...o });
  }

  /** 從 a 到 b 的方柱，t 是粗細 */
  bar(kind, a, b, t, color, o) {
    const { THREE } = this;
    const from = new THREE.Vector3(...a);
    const to = new THREE.Vector3(...b);
    const len = from.distanceTo(to);
    const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()));
    return this.add(kind, new THREE.BoxGeometry(t, len, t), { at: from.add(to).multiplyScalar(0.5).toArray(), rot: [e.x, e.y, e.z], color, ...o });
  }

  /** 把另一組零件整個搬進來，位置平移 [x, y, z] */
  include(other, [x, y, z] = [0, 0, 0]) {
    for (const [key, parts] of other.bins) {
      if (!this.bins.has(key)) this.bins.set(key, []);
      for (const p of parts) {
        const at = p.at ?? [0, 0, 0];
        this.bins.get(key).push({ ...p, at: [at[0] + x, at[1] + y, at[2] + z] });
      }
    }
    return this;
  }

  /** 合併後的幾何：{ 材質名: geometry } */
  geometries() {
    const out = {};
    for (const [key, parts] of this.bins) out[key] = mergeParts(this.THREE, parts);
    return out;
  }
}

/** 解開 'tile/double*' 這種名稱 */
function parse(key) {
  const tint = /[*^]$/.test(key) ? key.slice(-1) : '';
  const [kind, side] = key.slice(0, key.length - tint.length).split('/');
  return { kind, tint, double: side === 'double' };
}

/**
 * 材質；fade 時每組零件各用自己的材質（跨在路上的東西，靠近鏡頭會變透明）。
 * `ctx.photoWall`（天燈山城的牆見 lantern-scape.js，house_kit 做的房子見 house-materials.js）可以把某種材質換成照片材質，
 * 只有這個 ctx（單一場景）才會生效，其他地圖沒有設這個鉤子就完全不受影響；
 * 照片材質目前只支援 fade=false（牆面、屋瓦、石作本來就不會跨路淡出）。
 */
const surface = (ctx, key, fade) => {
  const { THREE } = ctx;
  const { kind, double } = parse(key);
  const side = double ? { side: THREE.DoubleSide } : {};
  const hooked = ctx.surfaceHook?.(kind, fade); // 單一物件專用的材質（天燈牌樓見 gate-look.js）
  if (hooked) return hooked;
  if (kind === 'glow') return fade ? fadeNear(glowing(THREE)) : (ctx.glowMat ??= glowing(THREE));
  if (!fade) {
    const photo = ctx.photoWall?.(kind);
    if (photo) {
      if (double) photo.side = THREE.DoubleSide;
      return photo;
    }
  }
  return fade ? fadeNear(material(ctx, kind, { own: true, ...side })) : material(ctx, kind, side);
};

/** 每種材質的幾何與材質，只做一次 */
function built(ctx, kit, fade) {
  const store = (kit.cache ??= new Map());
  const id = fade ? 'fade' : 'plain';
  if (!store.has(id)) store.set(id, Object.entries(kit.geometries()).map(([key, geo]) => ({ key, geo, mat: surface(ctx, key, fade), ...parse(key) })));
  return store.get(id);
}

/**
 * 把一組零件大量複製到 list（每個 {x, y, h, rot, size}）
 * @param {{tint?:(p:any,i:number)=>number, accent?:(p:any,i:number)=>number, name?:string, fade?:boolean}} o
 */
export function place(ctx, kit, list, { tint, accent, name, fade = false } = {}) {
  const { THREE, group } = ctx;
  const meshes = [];
  if (!list.length) return meshes;
  for (const { geo, mat, kind, tint: t } of built(ctx, kit, fade)) {
    const color = t === '*' ? tint : t === '^' ? accent : undefined;
    const mesh = instances(THREE, geo, mat, list, { color, shadow: CAST.has(kind) && !fade, name });
    group.add(mesh);
    meshes.push(mesh);
  }
  return meshes;
}

/** 放一個獨立的物件（燈塔、修道院這類只有一座的東西），回傳群組；同一組零件可以重複呼叫，幾何共用 */
export function object(ctx, kit, name, { fade = false } = {}) {
  const { THREE } = ctx;
  const g = new THREE.Group();
  g.name = name;
  for (const { geo, mat, kind } of built(ctx, kit, fade)) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = CAST.has(kind) && !fade;
    m.receiveShadow = kind !== 'glow';
    g.add(m);
  }
  ctx.group.add(g);
  return g;
}

/** 旋轉體：[半徑, 高度] 的曲線由下往上，繞一圈 */
export function lathe(THREE, line, seg = 12, from = 0, sweep = TAU) {
  return new THREE.LatheGeometry(line.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.001), y)), seg, from, sweep);
}

/** 有圓弧或平頂的洞口路徑 */
function opening(THREE, shape, x, y, w, h, arch) {
  const r = arch ? w / 2 : 0;
  shape.moveTo(x - w / 2, y);
  shape.lineTo(x + w / 2, y);
  shape.lineTo(x + w / 2, y + h - r);
  if (arch) shape.absarc(x, y + h - r, r, 0, Math.PI, false);
  else {
    shape.lineTo(x + w / 2, y + h);
    shape.lineTo(x - w / 2, y + h);
  }
  return shape;
}

/** 洞口的薄片（玻璃、窗框後板、門板），面朝 +z */
export function pane(THREE, x, y, w, h, arch, segs = 5) {
  return new THREE.ShapeGeometry(opening(THREE, new THREE.Shape(), x, y, w, h, arch), segs);
}

/**
 * 有厚度、挖了窗洞的牆片：寬 w、高 h、厚 t，正面在 z = 0，往 -z 長厚度
 * @param {{holes?:Array<{x:number,y:number,w:number,h:number,arch?:boolean}>, door?:{x:number,w:number,h:number,arch?:boolean}, peak?:number}} o
 *   door 是從地面缺進去的門洞；peak 是上緣的山牆尖
 */
export function slab(THREE, w, h, t, { holes = [], door, peak = 0, segs = 5 } = {}) {
  if (!holes.length && !door && !peak) return new THREE.BoxGeometry(w, h, t).translate(0, h / 2, -t / 2);
  const x = w / 2;
  const s = new THREE.Shape();
  s.moveTo(-x, 0);
  if (door) {
    const r = door.arch ? door.w / 2 : 0;
    s.lineTo(door.x - door.w / 2, 0);
    s.lineTo(door.x - door.w / 2, door.h - r);
    if (door.arch) s.absarc(door.x, door.h - r, r, Math.PI, 0, true);
    else {
      s.lineTo(door.x - door.w / 2, door.h);
      s.lineTo(door.x + door.w / 2, door.h);
    }
    s.lineTo(door.x + door.w / 2, 0);
  }
  s.lineTo(x, 0);
  s.lineTo(x, h);
  if (peak) s.lineTo(0, h + peak);
  s.lineTo(-x, h);
  for (const o of holes) s.holes.push(opening(THREE, new THREE.Path(), o.x, o.y, o.w, o.h, o.arch));
  return new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: segs }).translate(0, 0, -t);
}

/**
 * 人字屋頂（兩面坡），屋脊沿 x；span 是屋簷到屋簷的寬、rise 是屋脊高出簷口多少。
 * 簷口的牆頂在 y = 0；山牆請用 slab 的 peak（= rise）補齊
 */
export function gable(THREE, { len, span, rise, over = 4, rake = 3, th = 1.8 }) {
  const s = span / 2;
  const E = s + over;
  const slope = rise / s;
  const yE = th - slope * over;
  const ti = th * Math.hypot(1, slope);
  const shape = new THREE.Shape([[-E, yE], [0, th + rise], [E, yE], [E, yE - ti], [0, th + rise - ti], [-E, yE - ti]].map(([a, b]) => new THREE.Vector2(a, b)));
  return new THREE.ExtrudeGeometry(shape, { depth: len + rake * 2, bevelEnabled: false }).translate(0, 0, -(len / 2 + rake)).rotateY(-Math.PI / 2);
}

/** 矩形四坡頂每一圈的四個角；rl 是屋脊長度 */
export const rectRing = (W, D, rl = 0) => (t) => {
  const hx = W / 2 + (rl / 2 - W / 2) * t;
  const hz = (D / 2) * (1 - t);
  return [[-hx, hz], [hx, hz], [hx, -hz], [-hx, -hz]];
};

/** 正多邊形每一圈的角；top 是屋頂最上面收到多小 */
export const polyRing = (sides, r, top = 0.05, turn = 0) => (t) => Array.from({ length: sides }, (_, i) => {
  const a = (i / sides) * TAU + turn;
  const k = r * (1 + (top - 1) * t);
  return [Math.cos(a) * k, Math.sin(a) * k];
});

/**
 * 屋面：下緣 t = 0、屋脊 t = 1，斜面往內凹（pw > 1）、四個角往上翹（lift）；回傳屋面與簷口那一圈厚度
 * @param {(t:number)=>Array<[number,number]>} ring
 */
export function roofShell(THREE, ring, { rise, lift = 0, rows = 4, cut = 4, pw = 1.3, skirt = 2.2 }) {
  const top = [];
  const eave = [];
  const at = (s, row, c, n) => {
    const t = row / rows;
    const f = c / cut;
    const a = ring(t)[s];
    const b = ring(t)[(s + 1) % n];
    const edge = Math.abs(f * 2 - 1) ** 3;
    const flare = 1 + edge * 0.05 * (1 - t) ** 2;
    return [(a[0] + (b[0] - a[0]) * f) * flare, rise * t ** pw + lift * edge * (1 - t) ** 2, (a[1] + (b[1] - a[1]) * f) * flare];
  };
  const n = ring(0).length;
  const flat = (list, a, b, c, up) => {
    const nrm = new THREE.Vector3().subVectors(new THREE.Vector3(...b), new THREE.Vector3(...a)).cross(new THREE.Vector3().subVectors(new THREE.Vector3(...c), new THREE.Vector3(...a)));
    if (nrm.lengthSq() < 1e-9) return;
    const flip = up ? nrm.y < 0 : nrm.x * (a[0] + b[0] + c[0]) + nrm.z * (a[2] + b[2] + c[2]) < 0;
    list.push(...(flip ? [a, c, b] : [a, b, c]).flat());
  };
  for (let s = 0; s < n; s++) {
    for (let row = 0; row < rows; row++) {
      for (let c = 0; c < cut; c++) {
        const [p, q, r, u] = [at(s, row, c, n), at(s, row, c + 1, n), at(s, row + 1, c, n), at(s, row + 1, c + 1, n)];
        flat(top, p, q, r, true);
        flat(top, q, u, r, true);
      }
    }
    for (let c = 0; c < cut; c++) {
      const p = at(s, 0, c, n);
      const q = at(s, 0, c + 1, n);
      const [p2, q2] = [[p[0], p[1] - skirt, p[2]], [q[0], q[1] - skirt, q[2]]];
      flat(eave, p, q, p2, false);
      flat(eave, q, q2, p2, false);
    }
  }
  const build = (list) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
    g.computeVertexNormals();
    return g;
  };
  return { top: build(top), skirt: build(eave) };
}

/** 沿著折線拉一條細管（欄杆、纜繩、屋脊飾） */
export function tubeAlong(THREE, points, r, seg = 12, sides = 4) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), seg, r, sides);
}
