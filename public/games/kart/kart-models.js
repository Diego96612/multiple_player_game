// 超跑、引擎、輪子和角色的 3D 模型：車身、精細版輪圈和引擎是 Blender 建好的網格（models/*.bin），其他用程式產生的形狀合併
// 車頭朝 +x，y 向上。一台車平常 4 個繪圖呼叫：鑄造車身、其他零件、四個輪子（同一個 InstancedMesh）、影子；精細版多一個玻璃
import { cleanLoadout } from './loadout.js';
import { BODIES, WHEEL } from './car-bodies.js';
import { calipers, TYRES, wheelParts } from './car-wheels.js';
import { ENGINES, exhaust } from './car-engines.js';
import { forgedGeometry } from './forged.js';
import { metalLowMaterial, metalMaterial } from './car-metal.js';
import { pilotModelsError, sceneryKit } from './scenery-models.js';

// 同一組配備和畫質共用幾何；dispose 只會釋放顯示卡上的副本，下次畫會自動重傳
// 快取有上限（最久沒用的先丟），選車時怎麼換記憶體都不會一直長；輪子只有 6 種，另外快取
/** low 要放得下 50 台車的比賽；精細版一組約 1 MB，只留常用的 */
export const CACHE_LIMIT = Object.freeze({ low: 64, high: 24 });
const cache = { low: new Map(), high: new Map() };
const wheelCache = new Map();
const effects = new Map(); // 特效幾何依畫質與排氣口間距，種類很少
export const cacheSize = () => ({ low: cache.low.size, high: cache.high.size });

/** 材質類別：[粗糙度, 金屬度, 自發光]；寫進頂點，精細版的一個網格就能有金屬、橡膠、玻璃、燈的差別 */
const SURFACES = {
  metal: [0.3, 0.9, 0],
  chrome: [0.08, 1, 0],
  rubber: [0.9, 0, 0],
  plastic: [0.45, 0, 0],
  carbon: [0.22, 0.35, 0],
  fabric: [0.9, 0, 0],
  skin: [0.6, 0, 0],
  glass: [0.03, 0.85, 0],
  light: [0.2, 0, 0.5],
  lamp: [0.15, 0, 0.9], // 頭燈燈條：冷白、比尾燈亮一點
};
const GLASS = 0x3fe0ff;

/** 收集零件，最後合併成一個幾何。color 給 null 表示用玩家顏色（不寫頂點顏色） */
export function builder(THREE, low) {
  const parts = [];
  const matrix = (pos, rot, scale) => new THREE.Matrix4().compose(
    new THREE.Vector3(...pos),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
    new THREE.Vector3(...scale),
  );
  function add(geo, color, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (!g.attributes.normal) g.computeVertexNormals();
    g.applyMatrix4(matrix(pos, rot, scale));
    if (api.xf) g.applyMatrix4(api.xf);
    parts.push({ g, color, kind: api.kind });
  }
  /** 這件零件的材質：金屬、玻璃看顏色，其他照目前設定的類別 */
  const surfaceOf = ({ color, kind }) => SURFACES[color === METAL ? 'metal' : color === CHROME ? 'chrome' : color === GLASS ? 'glass' : kind];
  const seg = (lo, hi) => (low ? lo : hi);
  const up = new THREE.Vector3(0, 1, 0);
  const api = {
    THREE,
    low,
    /** 之後加的零件預設是什麼材質 */
    kind: 'plastic',
    /** 之後加的零件整組再套一次的變換（角色縮小坐進座艙） */
    xf: null,
    /** 精細版的透明玻璃收集器（車身用） */
    glass: null,
    /** 暫時換材質類別加幾個零件 */
    as(kind, build) {
      const before = api.kind;
      api.kind = kind;
      build();
      api.kind = before;
    },
    box: (c, size, pos, rot) => add(new THREE.BoxGeometry(...size), c, pos, rot),
    /** 圓柱（上半徑、下半徑、高），預設直立 */
    cyl: (c, rt, rb, h, pos, rot, sides, scale) => add(new THREE.CylinderGeometry(rt, rb, h, sides ?? seg(7, 14)), c, pos, rot, scale),
    cone: (c, r, h, pos, rot, sides) => add(new THREE.ConeGeometry(r, h, sides ?? seg(5, 12)), c, pos, rot),
    ball: (c, r, pos, scale, rot) => add(new THREE.SphereGeometry(r, seg(7, 12), seg(4, 9)), c, pos, rot, scale),
    /** 小圓球：眼睛、斑點這類細節，面數更少 */
    dot: (c, r, pos, scale) => add(new THREE.SphereGeometry(r, seg(4, 8), seg(3, 6)), c, pos, undefined, scale),
    ring: (c, r, tube, pos, rot, arc) => add(new THREE.TorusGeometry(r, tube, seg(3, 6), seg(6, 16), arc), c, pos, rot),
    /** 兩點之間的桿子：給 thick 是扁平的板條（寬 w、厚 thick，厚度方向盡量朝 z），否則是半徑 w 的圓管 */
    bar(c, a, b, w, thick) {
      const from = new THREE.Vector3(...a);
      const dir = new THREE.Vector3(...b).sub(from);
      const len = dir.length();
      const mid = from.addScaledVector(dir, 0.5);
      dir.normalize();
      let g;
      if (thick) {
        const z = new THREE.Vector3(0, 0, 1);
        if (Math.abs(dir.z) > 0.95) z.set(0, 1, 0);
        z.addScaledVector(dir, -z.dot(dir)).normalize();
        const y = new THREE.Vector3().crossVectors(z, dir);
        g = new THREE.BoxGeometry(len, w, thick).toNonIndexed();
        g.applyMatrix4(new THREE.Matrix4().makeBasis(dir, y, z));
      } else {
        g = new THREE.CylinderGeometry(w, w, len, seg(4, 8), 1, true).toNonIndexed();
        g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir)));
      }
      add(g, c, mid.toArray());
    },
    /** 沿 x 的管狀曲面：每個切面 [x, y, z, 半寬z, 半高y] 的橢圓，法線照橢圓算才會平滑 */
    tube(c, secs, sides) {
      const pos = [];
      const nor = [];
      const at = (i, j) => {
        const [x, y, z, rz, ry] = secs[i];
        const t = (j / sides) * Math.PI * 2;
        const [cy, cz] = [Math.sin(t), Math.cos(t)];
        const l = Math.hypot(cy / (ry || 1), cz / (rz || 1)) || 1;
        pos.push(x, y + cy * ry, z + cz * rz);
        nor.push(0, cy / (ry || 1) / l, cz / (rz || 1) / l);
      };
      for (let i = 0; i < secs.length - 1; i++) {
        for (let j = 0; j < sides; j++) {
          for (const [ii, jj] of [[i, j], [i + 1, j + 1], [i + 1, j], [i, j], [i, j + 1], [i + 1, j + 1]]) at(ii, jj);
        }
      }
      api.raw(c, pos, nor);
    },
    /** 沿 z 的管狀曲面（尾翼）：每個切面 [x, y, z, 半寬x, 半高y] 的橢圓 */
    sweepZ(c, secs, sides) {
      const pos = [];
      const nor = [];
      const at = (i, j) => {
        const [x, y, z, rx, ry] = secs[i];
        const t = (j / sides) * Math.PI * 2;
        const [cy, cx] = [Math.sin(t), Math.cos(t)];
        const l = Math.hypot(cy / ry, cx / rx) || 1;
        pos.push(x + cx * rx, y + cy * ry, z);
        nor.push(cx / rx / l, cy / ry / l, 0);
      };
      for (let i = 0; i < secs.length - 1; i++) {
        for (let j = 0; j < sides; j++) {
          for (const [ii, jj] of [[i, j], [i + 1, j], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i, j + 1]]) at(ii, jj);
        }
      }
      api.raw(c, pos, nor);
    },
    /** 繞 z 軸旋轉的曲面：pts 是 [半徑, z] */
    lathe(c, pts, sides) {
      const g = new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), sides);
      add(g, c, [0, 0, 0], [Math.PI / 2, 0, 0]);
    },
    /** 平面外形擠出薄片：pts 是 [u, v]，往本地 +z 擠出 depth；bevel 是圓角大小（精細版才有） */
    shape(c, pts, depth, pos, rot, bevel = 0) {
      const s = new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(u, v)));
      if (!low) {
        const opt = bevel ? { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 4 } : { depth, bevelEnabled: false, curveSegments: 4 };
        const g = new THREE.ExtrudeGeometry(s, opt);
        if (bevel) g.translate(0, 0, bevel);
        return add(g, c, pos, rot);
      }
      // 手機只畫正面一片，不要側邊
      const g = new THREE.ShapeGeometry(s, 1).toNonIndexed();
      g.translate(0, 0, depth);
      return add(g, c, pos, rot);
    },
    /** 已經算好的三角形（位置、法線） */
    raw(c, pos, nor) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      add(g, c);
    },
    /** 薄片（兩面都看得到）：tris 是三角形頂點清單 */
    sheet(c, tris) {
      const data = [];
      for (const [p, q, r] of tris) data.push(...p, ...q, ...r, ...p, ...r, ...q);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(data, 3));
      g.computeVertexNormals();
      add(g, c);
    },
    build() {
      let count = 0;
      for (const { g } of parts) count += g.attributes.position.count;
      const pos = new Float32Array(count * 3);
      const normal = new Float32Array(count * 3);
      const colored = parts.some((p) => p.color != null);
      const col = colored ? new Float32Array(count * 3) : null;
      // 精細版：粗糙度、金屬度、自發光；手機只留自發光
      const surface = new Float32Array(count * (low ? 1 : 3));
      const tint = new THREE.Color();
      let at = 0;
      for (const { g, color, kind } of parts) {
        const n = g.attributes.position.count;
        pos.set(g.attributes.position.array, at * 3);
        normal.set(g.attributes.normal.array, at * 3);
        if (colored) {
          tint.set(color ?? 0xffffff);
          for (let i = at * 3; i < (at + n) * 3; i += 3) {
            col[i] = tint.r;
            col[i + 1] = tint.g;
            col[i + 2] = tint.b;
          }
        }
        const [rough, metal, glow] = color === null ? [0.3, 0.5, 0] : surfaceOf({ color, kind });
        for (let i = 0; i < n; i++) {
          if (low) surface[at + i] = glow;
          else {
            surface[(at + i) * 3] = rough;
            surface[(at + i) * 3 + 1] = metal;
            surface[(at + i) * 3 + 2] = glow;
          }
        }
        at += n;
        g.dispose();
      }
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      out.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
      if (colored) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
      if (low) out.setAttribute('glow', new THREE.BufferAttribute(surface, 1));
      else out.setAttribute('surface', new THREE.BufferAttribute(surface, 3));
      return out;
    },
  };
  return api;
}

const DARK = 0x23232b;
const BLACK = 0x0c0c10;
const WHITE = 0xf4f4f0;
const METAL = 0x9aa3ad;
const CHROME = 0xd8dde3;
const RED = 0xd8342a;
const YELLOW = 0xffc93c;

const FLAT = [Math.PI / 2, 0, 0]; // 圓柱橫放（軸朝 z）
const ALONG = [0, 0, Math.PI / 2]; // 圓柱軸朝 x

// ---------- 角色 ----------
/** 坐在座艙裡的身體和頭（座椅、方向盤在車身那邊），各角色再加自己的特徵 */
function sitter(d, suit, skin, { head = true, headR = 5.6 } = {}) {
  d.ball(suit, 5, [-4, 13, 0], [0.9, 1.1, 1.05]);
  d.as('skin', () => {
    if (head) d.ball(skin, headR, [-3, 21, 0]);
    if (!d.low) for (const s of [-1, 1]) d.dot(skin, 1.5, [3.9, 14.6, 2.9 * s]); // 雙手握著方向盤（手機看不到）
  });
}
const eyes = (d, y = 22, z = 2.2, x = 2.2) => {
  for (const s of [-1, 1]) d.dot(BLACK, 0.9, [x, y, z * s]);
};

// 角色：西遊記師徒四人。造型都是照小說裡的描述自己設計的，沒有參考任何既有遊戲的美術
const CHARS = {
  monk(d) {
    const robe = 0xd9842f; // 赭黃僧袍
    const skin = 0xf0c9a0;
    sitter(d, robe, skin, { headR: 5.4 });
    // 袈裟：左肩往下斜披一條深紅色的布
    d.box(0x9e2b22, [1.3, 11, 2.8], [-6.2, 16.6, 2.6], [0.5, 0, 0.26]);
    d.box(0x9e2b22, [1.3, 2.4, 8.2], [-6.4, 11.8, 0]);
    if (!d.low) {
      // 光頭頂上的三點戒疤
      for (const z of [-1.8, 0, 1.8]) d.dot(0xc1825f, 0.55, [0.6, 25.4, z]);
      // 胸前的念珠
      for (let i = 0; i < 7; i++) {
        const t = (i / 6 - 0.5) * 2.2;
        d.dot(0x6b4a2f, 0.8, [1.6 + Math.cos(t) * 1.1, 17.8 - Math.abs(Math.sin(t)) * 2.4, Math.sin(t) * 4.4]);
      }
    }
    eyes(d, 21.6);
  },
  monkey(d) {
    const fur = 0xb8763f;
    const face = 0xf2d2a8;
    sitter(d, 0xe0c45e, fur, { headR: 5.2 });
    d.as('skin', () => {
      d.ball(face, 3.5, [1.4, 20.6, 0], [1, 0.9, 1]); // 淺色臉盤
      d.ball(face, 1.9, [4, 19.4, 0], [1.1, 0.8, 1]); // 往前凸的嘴吻
    });
    for (const s of [-1, 1]) {
      d.dot(fur, 2.3, [-3.2, 23.8, 4.9 * s], [0.45, 1, 1]); // 招風耳
      if (!d.low) d.dot(face, 1.1, [-2.5, 23.8, 5.3 * s], [0.4, 1, 1]);
    }
    d.ring(YELLOW, 4.9, 0.5, [-3, 22.9, 0], FLAT); // 金箍：貼著額頭繞一圈，不是浮在頭頂
    // 背在身後的棒子：金箍棒，兩頭箍著金環
    d.bar(0xb08a3a, [-11, 8, -6.5], [-11, 26, 6.5], 1.1);
    d.cyl(YELLOW, 1.5, 1.5, 1.6, [-11, 25.2, 6.1], [0.62, 0, 0]);
    d.cyl(YELLOW, 1.5, 1.5, 1.6, [-11, 8.8, -6.1], [0.62, 0, 0]);
    eyes(d, 21.8, 1.8, 4.2); // 眼睛要在淺色臉盤的表面上，太靠後會被臉埋住
  },
  pig(d) {
    const hide = 0xe2a2a6;
    sitter(d, 0x4f6b8a, hide, { headR: 6 });
    d.as('skin', () => d.ball(hide, 2.9, [3.6, 19.8, 0], [0.85, 0.8, 1])); // 豬鼻
    if (!d.low) for (const s of [-1, 1]) d.dot(0x8a5558, 0.65, [5.6, 20, 1.1 * s]);
    for (const s of [-1, 1]) d.box(hide, [1.1, 6.6, 4.8], [-2.4, 23.6, 5.6 * s], [0.26 * s, 0, 0.52]); // 兩片大耳往前垂
    d.box(0x3a5068, [1.3, 2.3, 10.4], [-8, 13.6, 0]); // 腰帶
    // 背在身後的釘耙：一根柄加一排耙齒
    d.bar(0x7a5230, [-11, 9, 6], [-11, 25, -5], 1);
    d.box(METAL, [1.2, 1.4, 9], [-11.4, 25.4, -4.4], [0.2, 0, 0]);
    // 耙齒朝上，才不會被耙頭自己擋住看不見
    if (!d.low) for (let i = 0; i < 5; i++) d.cone(CHROME, 0.8, 2.8, [-11.5, 27.2 - i * 0.38, -8.2 + i * 1.9], [0.2, 0, 0]);
    eyes(d, 22.4, 2.4);
  },
  sand(d) {
    const skin = 0xcfa07a;
    const hair = 0x2e2a2c;
    sitter(d, 0x5a6b55, skin, { headR: 5.6 });
    d.ball(hair, 5.9, [-3.8, 21.2, 0]); // 頭髮
    d.as('skin', () => d.ball(skin, 4.4, [0.3, 21.6, 0], [0.9, 1, 0.95])); // 臉
    d.ball(hair, 3.1, [1.4, 17.8, 0], [0.9, 0.75, 1]); // 絡腮鬍：從下巴往兩頰包上去
    for (const s of [-1, 1]) d.dot(hair, 2.1, [-0.4, 19.8, 3.3 * s], [0.8, 1.15, 0.7]);
    if (!d.low) {
      // 胸前一圈大念珠
      for (let i = 0; i < 9; i++) {
        const t = (i / 8 - 0.5) * Math.PI * 1.15;
        d.dot(0xead9c0, 1.1, [1.2 + Math.cos(t) * 2.1, 15.4, Math.sin(t) * 5.1]);
      }
    }
    eyes(d, 22.3, 1.9, 4.0); // 眼睛要在臉的表面上，太靠後會被臉埋住
  },
};


// ---------- Blender 人偶（models/pilots.bin，tools/blender/pilots.py） ----------
/**
 * 角色 id → pilots.bin 的零件前綴與道具零件；零件還沒進檔的角色自動改畫上面 CHARS 的拼貼造型
 * （不凍結：測試會暫時換成不存在的前綴，檢查缺零件時會退回）
 */
export const PILOTS = {
  monkey: { prefix: 'monkey', prop: 'staff' },
  pig: { prefix: 'pig', prop: 'rake' },
  sand: { prefix: 'friar', prop: 'spade' },
  monk: { prefix: 'monk', prop: 'khakkhara' },
};
/** 骨頭（樞紐群組）的順序與上一層；tail 只有悟空有，沒有的角色這根骨頭不帶任何頂點 */
const BONES = ['body', 'head', 'arm-l', 'arm-r', 'prop', 'tail', 'eyes', 'eyes-dizzy'];
const PARENT = { head: 'body', 'arm-l': 'body', 'arm-r': 'body', prop: 'body', tail: 'body', eyes: 'head', 'eyes-dizzy': 'head' };
/** 樞紐點（pilots.py 檔頭，sitter 座標）；道具與眼睛各角色不同，用零件外框中心 */
const PIVOT = {
  body: [-4.2, 9, 0], head: [-3.1, 16.6, 0], 'arm-l': [-3.7, 16, -4.3], 'arm-r': [-3.7, 16, 4.3], tail: [-7.2, 9.6, 0],
};
/** 材質鍵的質感：[粗糙度, 金屬度, 自發光]，跟車子零件一樣寫在頂點上，整個人偶一個網格、一次畫完 */
const PILOT_SURFACES = {
  skin: [0.55, 0, 0], fur: [0.8, 0, 0], cloth: [0.85, 0, 0], lacquer: [0.35, 0.05, 0],
  gold: [0.3, 0.9, 0], eye: [0.15, 0, 0], glow: [1, 0, 1],
};
/**
 * 人偶坐進座艙：先照 sitter 的 seated()，再以握方向盤的拳心為中心縮小（手還是握在方向盤上），
 * Blender 人偶的頭比拼貼版大，不縮的話頭會高出擋風玻璃太多
 */
export const PILOT_FIT = Object.freeze({ scale: 0.84, about: [3.9, 14.6, 0], shift: [0, 0, 0] });
const pilotCache = new Map();
/** 拿磁力繩時右手舉起的角度（繞 z，弧度） */
export const PILOT_RAISE = 1.05;

function pilotMatrix(THREE) {
  const [ax, ay, az] = PILOT_FIT.about;
  const [sx, sy, sz] = PILOT_FIT.shift;
  return seated(THREE)
    .multiply(new THREE.Matrix4().makeTranslation(ax + sx, ay + sy, az + sz))
    .multiply(new THREE.Matrix4().makeScale(PILOT_FIT.scale, PILOT_FIT.scale, PILOT_FIT.scale))
    .multiply(new THREE.Matrix4().makeTranslation(-ax, -ay, -az));
}

/**
 * 一個角色的人偶幾何（同角色、同畫質的每台車共用）：全部零件合成一個蒙皮網格，每個頂點只綁一根骨頭，
 * 頭、手、道具、尾巴、眼睛就能各自繞樞紐轉，繪圖呼叫只有一個。零件不齊或檔案沒載到回傳 null。
 */
export function pilotGeometry(THREE, char, low) {
  const spec = PILOTS[char];
  if (!spec || pilotModelsError()) return null;
  const id = `${spec.prefix}|${spec.prop}|${low}`;
  if (pilotCache.has(id)) return pilotCache.get(id);
  const kits = {};
  for (const bone of BONES) {
    const part = bone === 'prop' ? spec.prop : bone;
    const kit = sceneryKit(THREE, `pilot-${spec.prefix}-${part}${low ? '-low' : ''}`);
    if (!kit && bone !== 'tail') return null; // 還沒做好的角色：先不快取，零件一進檔下次建車就會用到
    if (kit) kits[bone] = kit.geometries();
  }
  const xf = pilotMatrix(THREE);
  const box = new THREE.Box3();
  const pivots = {};
  for (const bone of BONES) {
    let at = PIVOT[bone];
    if (!at && kits[bone]) {
      box.makeEmpty();
      for (const g of Object.values(kits[bone])) {
        if (!g.boundingBox) g.computeBoundingBox();
        box.union(g.boundingBox);
      }
      const c = box.getCenter(new THREE.Vector3());
      at = [c.x, c.y, bone.startsWith('eyes') ? 0 : c.z];
    }
    pivots[bone] = new THREE.Vector3(...(at ?? PIVOT.body)).applyMatrix4(xf);
  }
  // 兩組眼睛共用同一個樞紐，換眼睛時位置才不會跳
  pivots['eyes-dizzy'].copy(pivots.eyes);
  let count = 0;
  let tris = 0;
  for (const parts of Object.values(kits)) {
    for (const g of Object.values(parts)) {
      count += g.attributes.position.count;
      tris += g.index.count;
    }
  }
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const surface = new Float32Array(count * (low ? 1 : 3));
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  const index = new Uint32Array(tris);
  const v = new THREE.Vector3();
  let at = 0;
  let ia = 0;
  BONES.forEach((bone, b) => {
    for (const [key, g] of Object.entries(kits[bone] ?? {})) {
      const n = g.attributes.position.count;
      const [rough, metal, glow] = PILOT_SURFACES[key] ?? PILOT_SURFACES.cloth;
      const p = g.attributes.position;
      for (let i = 0; i < n; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(xf);
        pos.set([v.x, v.y, v.z], (at + i) * 3);
        if (low) surface[at + i] = glow;
        else surface.set([rough, metal, glow], (at + i) * 3);
        skinIndex[(at + i) * 4] = b;
        skinWeight[(at + i) * 4] = 1;
      }
      nor.set(g.attributes.normal.array, at * 3); // 只有平移與等比縮放，法線不用轉
      col.set(g.attributes.color.array, at * 3);
      const src = g.index.array;
      for (let i = 0; i < src.length; i++) index[ia + i] = src[i] + at;
      ia += src.length;
      at += n;
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (low) geo.setAttribute('glow', new THREE.BufferAttribute(surface, 1));
  else geo.setAttribute('surface', new THREE.BufferAttribute(surface, 3));
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  geo.name = `pilot-${spec.prefix}${low ? '-low' : ''}`;
  geo.userData.shared = true; // 各車共用：丟掉一台車時不可以 dispose
  // 骨頭的反矩陣（各車共用，唯讀）：休息姿勢沒有旋轉，就是往回平移樞紐點
  const inverses = BONES.map((bone) => new THREE.Matrix4().makeTranslation(-pivots[bone].x, -pivots[bone].y, -pivots[bone].z));
  // 右手拳心（拿磁力繩的位置），換算成 arm-r 骨頭裡的座標
  const handR = new THREE.Vector3(3.9, 14.6, 2.9).applyMatrix4(xf).sub(pivots['arm-r']);
  const handL = new THREE.Vector3(3.9, 14.6, -2.9).applyMatrix4(xf).sub(pivots['arm-l']);
  const found = { geometry: geo, pivots, inverses, handR, handL, hasTail: !!kits.tail };
  pilotCache.set(id, found);
  return found;
}

/** 一台車的人偶：共用幾何＋自己的骨頭（樞紐群組），放在 userData.pilot 給動畫用 */
function pilotMesh(THREE, shared, material) {
  const bones = {};
  for (const name of BONES) {
    const bone = new THREE.Bone();
    bone.name = `pilot-${name}`;
    bones[name] = bone;
  }
  for (const name of BONES) {
    const up = PARENT[name];
    const at = shared.pivots[name].clone();
    if (up) {
      at.sub(shared.pivots[up]);
      bones[up].add(bones[name]);
    }
    bones[name].position.copy(at);
    bones[name].userData.rest = at.clone();
  }
  bones['eyes-dizzy'].scale.setScalar(0); // 平常是睜眼，暈眩時才換螺旋眼
  const mesh = new THREE.SkinnedMesh(shared.geometry, material);
  mesh.name = 'kart-pilot';
  mesh.add(bones.body);
  mesh.bind(new THREE.Skeleton(BONES.map((n) => bones[n]), shared.inverses), new THREE.Matrix4());
  // 外框用休息姿勢的外框放大一點（頭擺動、道具揮動都還在裡面），不用每台車逐點算蒙皮
  mesh.boundingSphere = shared.geometry.boundingSphere.clone();
  mesh.boundingSphere.radius += 3;
  mesh.boundingBox = shared.geometry.boundingBox.clone().expandByScalar(3);
  return {
    mesh, bones, head: bones.head, armL: bones['arm-l'], armR: bones['arm-r'], prop: bones.prop, tail: shared.hasTail ? bones.tail : null, eyes: bones.eyes, eyesDizzy: bones['eyes-dizzy'],
    handR: shared.handR.clone(), handL: shared.handL.clone(), dizzy: false, pose: null, lift: 0, blink: Math.random() * 4,
    action: null, actionAt: null,
  };
}


// ---------- 人偶的道具動作（純函式，方便測試） ----------
/** 左右手對稱：x、y 的正負相反，z 與拉長一樣 */
const mirror = (a) => Object.freeze([-a[0], -a[1], a[2], a[3] ?? 0]);
/**
 * 敲鼓的手臂姿勢：拳頭一路都在頭的外側（臉頰兩旁、離臉中線 7 左右，八戒的大耳朵也碰不到），
 * 手臂往外翻（x、y）才不會被頭擋住或穿進頭裡。OPEN 是剛開始往兩旁張開、WIND 預備舉到最高、HIT 是敲下去、REBOUND 彈起來
 */
const DRUM_ARM = Object.freeze({
  open: Object.freeze([0.3, -1.1, 0.4, 0]),
  wind: Object.freeze([1.0, -0.4, 1.9, 0]),
  hit: Object.freeze([1.0, -0.6, 1.5, 0]),
  rebound: Object.freeze([1.0, -0.5, 1.7, 0]),
  settle: Object.freeze([0.6, -0.9, 0.9, 0]),
});
const drumPose = (arm, body, head) => ({ armR: arm, armL: mirror(arm), body, head });
/** 敲鼓敲下去那一刻的姿勢：雙手在臉頰兩旁、拳頭高過擋風玻璃上緣（高度 15.2），身體微微往前壓；scene3d 依這個姿勢算鼓棒的方向 */
export const DRUM_HIT = Object.freeze(drumPose(DRUM_ARM.hit, Object.freeze([0, 0, -0.06]), Object.freeze([0, 0, 0.1])));
/** 左手比右手慢這麼多秒（敲鼓時左右手錯開一點點，才不會像機器） */
export const DRUM_LEFT_LAG = 0.025;
/**
 * 每個動作的長度（秒）與關鍵影格：[時間比例 0～1, { armR, armL, head, body: 各骨頭的 [x, y, z, 拉長] 旋轉（弧度，疊在平常姿勢上）；手臂的第四個數字是沿著自己軸向多拉長幾倍（預設 0，卡通式拉長才搆得到更高）}, 到這一格的快慢]
 * 手臂骨頭：繞 z 正的是往上舉、繞 y 正的是往左（-z）掃、繞 x 正的是往外翻；身體繞 z 正的是往後仰、繞 y 是扭腰
 * 肩膀離拳頭只有約 5，所以手臂繞 z 舉 0.6 拳頭才過擋風玻璃上緣（高度 15.2）、舉 1.0 到下巴旁、最高約 1.6（高度 18.2），再高要靠拉長
 * 第三個值：'in' 是加速撞進這一格（出力、敲下去），'out' 是從上一格彈開（回彈），不寫是慢進慢出；
 * 第一格與最後一格都是 0（從方向盤出發、回到方向盤）；中間先有反方向的預備動作，最後有一點回彈
 */
export const PILOT_ACTIONS = Object.freeze({
  // 丟烏龜殼：右手收到左肩，再往右前方甩出去（像丟手裡劍），扭腰跟著甩；出手時手先舉過玻璃上緣，龜殼才不會擋到臉
  turtle: { time: 0.62, keys: [
    [0.14, { armR: [0, -0.15, 0.12], body: [0, -0.06, 0.04] }],
    [0.32, { armR: [-0.3, 1.25, 1.2], body: [0, 0.3, 0], head: [0, 0.16, 0] }],
    [0.46, { armR: [0.45, -0.55, 1.1, 0.1], body: [0, -0.22, 0], head: [0, -0.1, 0] }],
    [0.62, { armR: [0.55, -0.85, 0.85, 0.1], body: [0, -0.28, 0], head: [0, -0.12, 0] }],
    [0.82, { armR: [0, 0.08, -0.05], body: [0, 0.05, 0] }],
  ] },
  // 丟香蕉皮：右手往下沉一下，再舉過肩膀往後拋，頭跟著回頭看
  banana: { time: 0.7, keys: [
    [0.14, { armR: [0, 0, -0.15], body: [0, 0, -0.05] }],
    [0.4, { armR: [0.55, -0.75, 2.2, 0.2], head: [0.04, -0.8, 0.04], body: [0.04, -0.28, 0.06] }, 'in'],
    [0.55, { armR: [0.6, -0.85, 2.7, 0.25], head: [0.05, -0.95, 0.06], body: [0.05, -0.34, 0.08] }],
    [0.76, { armR: [0.2, -0.2, 0.45], head: [0, -0.4, 0], body: [0, -0.1, 0] }],
    [0.9, { armR: [0, 0, -0.08], head: [0, 0.05, 0] }, 'out'],
  ] },
  // 敲鼓：雙手先往兩旁張開（鼓棒從手裡豎起來）、舉到頭旁（預備），用力敲下去落在鼓面（出力），彈起來再敲第二下，最後鬆手回彈；
  // 拳頭全程在頭的外側，敲下去那一刻的姿勢是 DRUM_HIT：手舉過玻璃上緣，鼓棒才不會穿過擋風玻璃；左手慢 DRUM_LEFT_LAG 秒
  drum: { time: 0.9, lag: { armL: DRUM_LEFT_LAG }, keys: [
    [0.05, drumPose(DRUM_ARM.open, [0, 0, 0.04], [0, 0, 0])],
    [0.12, drumPose(DRUM_ARM.wind, [0, 0, 0.14], [0, 0, -0.08])],
    [0.22, DRUM_HIT, 'in'],
    [0.34, drumPose(DRUM_ARM.rebound, [0, 0, 0.04], [0, 0, -0.03]), 'out'],
    [0.44, drumPose(DRUM_ARM.wind, [0, 0, 0.12], [0, 0, -0.07])],
    [0.55, DRUM_HIT, 'in'],
    [0.7, drumPose(DRUM_ARM.settle, [0, 0, 0.02], [0, 0, 0]), 'out'],
    [0.8, drumPose(DRUM_ARM.open, [0, 0, 0], [0, 0, 0])],
    [0.92, {}],
  ] },
  // 火箭：先往前一縮，雙手抓緊方向盤，再整個人猛往後仰、雙手往上抓，頭往後甩，最後往前回彈
  rocket: { time: 0.9, keys: [
    [0.12, { body: [0, 0, -0.14], head: [0, 0, -0.1], armR: [0, 0, -0.1], armL: [0, 0, -0.1] }],
    [0.3, { body: [0, 0, 0.55], head: [0, 0, -0.32], armR: [0.4, -0.3, 1.0, 0.1], armL: [-0.4, 0.3, 1.0, 0.1] }, 'in'],
    [0.7, { body: [0, 0, 0.46], head: [0, 0, -0.26], armR: [0.35, -0.3, 0.9, 0.1], armL: [-0.35, 0.3, 0.9, 0.1] }],
    [0.86, { body: [0, 0, -0.1], head: [0, 0, 0.07], armR: [0, 0, -0.06], armL: [0, 0, -0.06] }, 'out'],
  ] },
  // 護盾：雙手先往下沉蓄力，再往兩旁高舉過玻璃上緣（像撐開一個大泡泡），頭抬起來，最後回彈；
  // 手臂往外翻（x、y）才不會被大頭擋住，左右手的 x、y 正負相反
  shield: { time: 0.7, keys: [
    [0.14, { armR: [0, 0, -0.2], armL: [0, 0, -0.2], body: [0, 0, -0.08], head: [0, 0, -0.1] }],
    [0.42, { armR: [0.6, -0.55, 1.45, 0.2], armL: [-0.6, 0.55, 1.45, 0.2], body: [0, 0, 0.14], head: [0, 0, 0.22] }, 'in'],
    [0.62, { armR: [0.6, -0.55, 1.35, 0.2], armL: [-0.6, 0.55, 1.35, 0.2], body: [0, 0, 0.1], head: [0, 0, 0.18] }],
    [0.86, { armR: [0, 0, -0.08], armL: [0, 0, -0.08], body: [0, 0, -0.03] }, 'out'],
  ] },
  // 拿到道具（輪盤停下）：右手往下一沉，往右上方高舉過玻璃上緣，身體跟著抬起來
  got: { time: 0.55, keys: [
    [0.14, { armR: [0, 0, -0.16], body: [0, 0, -0.06], head: [0, 0, -0.08] }],
    [0.42, { armR: [0.7, -0.5, 1.45, 0.3], body: [0, 0, 0.14], head: [0, 0, 0.2] }, 'in'],
    [0.64, { armR: [0.7, -0.5, 1.35, 0.3], body: [0, 0, 0.12], head: [0, 0, 0.16] }],
    [0.86, { armR: [0, 0, -0.06], body: [0, 0, -0.02] }, 'out'],
  ] },
  // 完賽歡呼：身體先蹲一下，右手拉長舉到最高（往外翻、不被頭擋住），左右揮兩下
  cheer: { time: 0.9, keys: [
    [0.12, { armR: [0, 0, -0.2], body: [0, 0, -0.1], head: [0, 0, -0.1] }],
    [0.3, { armR: [0.8, -0.5, 1.5, 0.4], head: [0.08, -0.2, 0.18], body: [0, 0, 0.12] }, 'in'],
    [0.44, { armR: [0.3, -0.5, 1.55, 0.4], head: [0.08, -0.2, 0.18], body: [0, 0, 0.12] }],
    [0.58, { armR: [0.8, -0.5, 1.5, 0.4], head: [0.08, -0.2, 0.18], body: [0, 0, 0.12] }],
    [0.72, { armR: [0.35, -0.5, 1.5, 0.35], head: [0.05, -0.12, 0.12], body: [0, 0, 0.06] }],
    [0.88, { armR: [0, 0, -0.08], body: [0, 0, -0.03] }, 'out'],
  ] },
});
/** 龜殼出手（手甩過身體正前方）的時間；這之前畫面上先不畫剛丟出的龜殼 */
export const TURTLE_RELEASE = 0.62 * 0.41;
/** 香蕉皮出手（手舉過肩膀快到最高、往後拋）的時間；之後飛到落地，落地時間是 engine.js 的 trapLand */
export const BANANA_RELEASE = 0.7 * 0.5;
/** 鼓棒落在鼓面上的時間（秒，從動作開始算）：鼓面在這時候震動、震波從這時候開始擴散 */
export const DRUM_HITS = Object.freeze([0.9 * 0.22, 0.9 * 0.55]);
const POSE_BONES = ['armR', 'armL', 'head', 'body'];
const EASES = { in: (x) => x * x * x, out: (x) => 1 - (1 - x) ** 3 };
const ZERO = [0, 0, 0, 0];
const ease = (x) => x * x * (3 - 2 * x);

/**
 * 動作開始 t 秒時各骨頭的旋轉（疊在平常姿勢上）；動作結束（或不認得的動作）回傳 null
 * @param {string} name PILOT_ACTIONS 的名稱
 * @param {number} t 秒
 * @returns {{armR:number[], armL:number[], head:number[], body:number[]}|null} 每個都是 [x, y, z, 拉長]
 */
export function pilotAction(name, t) {
  const a = PILOT_ACTIONS[name];
  if (!a || !(t >= 0) || t >= a.time) return null;
  const keys = [[0, {}], ...a.keys, [1, {}]];
  const out = {};
  for (const b of POSE_BONES) {
    // 有 lag 的骨頭慢幾秒開始（最後停在最後一格的 0，不會超過動作長度）
    const x = Math.min(0.9999, Math.max(0, (t - (a.lag?.[b] ?? 0)) / a.time));
    let i = 0;
    while (keys[i + 1][0] < x) i++;
    const [t0, p0] = keys[i];
    const [t1, p1, how] = keys[i + 1];
    const k = (EASES[how] ?? ease)((x - t0) / (t1 - t0));
    const from = p0[b] ?? ZERO;
    const to = p1[b] ?? ZERO;
    out[b] = ZERO.map((_, j) => (from[j] ?? 0) + ((to[j] ?? 0) - (from[j] ?? 0)) * k);
  }
  return out;
}

/**
 * 讓人偶做一個道具動作（下一次 animatePilot 開始算時間）；暈眩中不做，同一個動作剛開始時重複呼叫不會重來
 * @returns {boolean} 有沒有開始
 */
export function startPilotAction(root, name, time = null) {
  const p = root?.userData.pilot;
  if (!p || p.dizzy || !PILOT_ACTIONS[name]) return false;
  if (p.action === name && (p.actionAt == null || time == null || time - p.actionAt < 0.5)) return false;
  p.action = name;
  p.actionAt = time;
  return true;
}

/** 人偶目前的動作與已經做了幾秒；沒有動作回傳 null */
export function pilotActionTime(root, time) {
  const p = root?.userData.pilot;
  if (!p?.action) return null;
  return { name: p.action, t: p.actionAt == null ? 0 : time - p.actionAt }; // 剛開始、還沒動過的算 0 秒
}

/**
 * 人偶的動作（每幀呼叫）：轉彎時頭轉向彎心、身體往彎內靠（跟前輪的 steer 同步），偶爾眨眼；
 * 暈眩時換成螺旋眼、頭搖晃打圈（打斷道具動作）；pilot.pose 是 'magnet' 時右手舉高拿磁力繩；
 * startPilotAction 開始的道具動作疊在最上面
 * @param {any} root buildKart 回傳的車
 * @param {boolean} dizzy 是否暈眩中
 * @param {number} time 秒
 */
export function animatePilot(root, dizzy, time) {
  const p = root.userData.pilot;
  if (!p) return;
  const s = root.userData.steer || 0;
  p.dizzy = !!dizzy;
  p.eyes.scale.setScalar(dizzy ? 0 : 1);
  p.eyesDizzy.scale.setScalar(dizzy ? 1 : 0);
  if (dizzy) {
    const a = time * 9;
    p.head.rotation.set(Math.sin(a) * 0.17, Math.sin(time * 4.5) * 0.22, Math.cos(a) * 0.13);
    p.bones.body.rotation.set(Math.sin(a) * 0.04, 0, 0);
  } else {
    // 前輪的轉向是繞 y 轉 -steer，頭跟著同方向看、身體往同一邊靠
    p.head.rotation.set(s * 0.06, -s * 0.34, 0);
    p.bones.body.rotation.set(s * 0.07, 0, 0);
    // 眨眼：每 4 秒左右一次，眼睛沿 y 壓扁 0.12 秒
    const t = (time + p.blink) % 4.1;
    if (t < 0.12) p.eyes.scale.set(1, 0.12, 1);
  }
  // 手臂抵銷身體的傾斜，拳頭留在方向盤上；拿磁力繩時右手繞肩膀往上舉（慢慢舉起、慢慢放下）
  const dt = Math.max(0, Math.min(0.1, time - (p.time ?? time)));
  p.time = time;
  p.lift += ((p.pose === 'magnet' ? PILOT_RAISE : 0) - p.lift) * Math.min(1, dt * 10);
  p.armL.rotation.set(-p.bones.body.rotation.x, 0, 0);
  p.armR.rotation.set(-p.bones.body.rotation.x, 0, p.lift);
  // 道具動作疊在上面；暈眩會立刻打斷
  if (dizzy) p.action = null;
  p.armR.scale.x = p.armL.scale.x = 1;
  if (p.action) {
    p.actionAt ??= time;
    const pose = pilotAction(p.action, time - p.actionAt);
    if (!pose) p.action = null;
    else {
      for (const [bone, name] of [[p.armR, 'armR'], [p.armL, 'armL'], [p.head, 'head'], [p.bones.body, 'body']]) {
        const [x, y, z] = pose[name];
        bone.rotation.x += x;
        bone.rotation.y += y;
        bone.rotation.z += z;
      }
      p.armR.scale.x = 1 + pose.armR[3];
      p.armL.scale.x = 1 + pose.armL[3];
    }
  }
  if (p.tail) p.tail.rotation.set(Math.sin(time * 2.3) * 0.12, 0, 0);
}

/** 引擎的代表色（模型裡「烤漆」材質的部分用這個顏色） */
const ENGINE_ACCENT = { v8: 0xd02a20, v10: 0xc43a2a, turbo: 0xb9753a, hybrid: 0x1f4fa8 };

/** 零件的幾何：排氣＋卡鉗＋角色，手機版再加引擎（車身是鑄造的，另外一個網格） */
function geometriesFor(THREE, loadout, low, pilot) {
  const kind = low ? 'low' : 'high';
  const store = cache[kind];
  const key = `${pilot ? 'pilot' : loadout.char}|${loadout.body}|${loadout.engine}|${loadout.tyre}`;
  let found = store.get(key);
  if (found) {
    store.delete(key); // 移到最後面，代表最近用過
    store.set(key, found);
    return found;
  }
  const car = BODIES[loadout.body];
  const detail = builder(THREE, low);
  if (low) ENGINES[loadout.engine](detail, car.bay); // 精細版引擎是鑄造網格，另外一個 mesh
  exhaust(detail, car.exhaust, loadout.engine);
  calipers(detail, loadout.tyre);
  detail.kind = 'fabric';
  detail.xf = seated(THREE);
  if (!pilot) CHARS[loadout.char](detail); // 有 Blender 人偶就不拼舊造型
  found = detail.build();
  store.set(key, found);
  while (store.size > CACHE_LIMIT[kind]) {
    const [oldest, geo] = store.entries().next().value;
    store.delete(oldest);
    geo.dispose(); // 還在畫面上的車會自動重傳
  }
  return found;
}

/** 角色縮到 0.78 倍、往下坐進座艙：肩膀在車門腰線附近，頭從擋風玻璃上緣露出一半（原本的胸口 (-3, 13) 移到 (-2.6, 11.1)） */
const SEAT_SCALE = 0.78;
const seated = (THREE) => new THREE.Matrix4().makeTranslation(-2.6, 11.1, 0)
  .multiply(new THREE.Matrix4().makeScale(SEAT_SCALE, SEAT_SCALE, SEAT_SCALE))
  .multiply(new THREE.Matrix4().makeTranslation(3, -13, 0));

/** 一個輪子的幾何（6 種 × 2 種畫質，不會長大） */
function wheelFor(THREE, tyre, low) {
  const key = `${tyre}|${low}`;
  if (!wheelCache.has(key)) {
    const w = builder(THREE, low);
    wheelParts(w, tyre);
    wheelCache.set(key, w.build());
  }
  return wheelCache.get(key);
}

/** 四個輪子在車上的位置：[x, z, 是否前輪] */
const WHEEL_AT = [[WHEEL.front, 1, true], [WHEEL.front, -1, true], [WHEEL.rear, 1, false], [WHEEL.rear, -1, false]];
const STEER = 0.42; // 方向盤打到底時前輪轉幾度（弧度）

/** 輪子滾動與前輪轉向：spin 是輪子轉過的角度，steer -1～1（正的是往左轉，跟 k.wheel 同向） */
function placeWheels(root) {
  const u = root.userData;
  const { THREE } = u;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const one = new THREE.Vector3(1, 1, 1);
  WHEEL_AT.forEach(([x, s, front], i) => {
    // 外側朝 +z 的幾何，左邊的輪子轉半圈；滾動方向跟著反過來
    e.set(0, (s > 0 ? 0 : Math.PI) - (front ? u.steer * STEER : 0), s > 0 ? -u.spin : u.spin, 'YXZ');
    m.compose(new THREE.Vector3(x, WHEEL.r, s * WHEEL.z), q.setFromEuler(e), one);
    u.wheels.setMatrixAt(i, m);
    u.rims?.setMatrixAt(i, m);
  });
  u.wheels.instanceMatrix.needsUpdate = true;
  if (u.rims) u.rims.instanceMatrix.needsUpdate = true;
}

/**
 * 每幀轉輪子：速度換成滾動角度，前輪轉向慢慢跟上
 * @param {any} root buildKart 回傳的車
 * @param {number} speed 車速（每秒）
 * @param {number} steer 轉向 -1～1
 * @param {number} time 秒
 */
export function rollWheels(root, speed, steer, time) {
  const u = root.userData;
  const dt = u.wheelTime == null ? 1 / 60 : Math.max(0, Math.min(0.1, time - u.wheelTime));
  u.wheelTime = time;
  u.spin = (u.spin + (speed * dt) / WHEEL.r) % (Math.PI * 2);
  u.steer += (Math.max(-1, Math.min(1, steer || 0)) - u.steer) * Math.min(1, dt * 12);
  placeWheels(root);
}

/**
 * 排氣管的火焰（zs 是每一道火焰的左右位置）：外焰、藍白核心（有馬赫環）、淡淡的熱浪，各是一層錐形，尖端朝後（-x）
 * aLayer 是層別，uv.x 是沿著火焰 0（噴口）到 1（尖端）
 */
function flameGeometry(THREE, low, zs) {
  const [sides, rings] = low ? [4, 2] : [10, 4];
  const pos = [];
  const nor = [];
  const uv = [];
  const layer = [];
  const index = [];
  for (const z of zs) {
    for (const [which, radius, length] of [[0, 4.8, 30], [1, 2.6, 19], [2, 7, 38]].slice(0, low ? 2 : 3)) {
      const base = pos.length / 3;
      for (let r = 0; r <= rings; r++) {
        const u = r / rings;
        // 噴口處略收，很快鼓起，之後一路收成一點
        const rad = radius * (0.6 + 0.4 * Math.sin(Math.min(1, u / 0.25) * Math.PI / 2)) * (1 - u) ** 0.7;
        for (let i = 0; i <= sides; i++) {
          const a = (i / sides) * Math.PI * 2;
          const [cy, sz] = [Math.cos(a), Math.sin(a)];
          pos.push(-u * length, cy * rad * (r === rings ? 0.05 : 1), z + sz * rad * (r === rings ? 0.05 : 1));
          nor.push(0, cy, sz);
          uv.push(u, i / sides);
          layer.push(which);
        }
      }
      for (let r = 0; r < rings; r++) {
        for (let i = 0; i < sides; i++) {
          const q = base + r * (sides + 1) + i;
          index.push(q, q + 1, q + sides + 1, q + 1, q + sides + 2, q + sides + 1);
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aLayer', new THREE.Float32BufferAttribute(layer, 1));
  geo.setIndex(index);
  return geo;
}

const FLAME_VERTEX = `
attribute float aLayer;
uniform float uTime;
varying float vU;
varying float vLayer;
varying float vFacing;
void main() {
  vec3 p = position;
  float u = uv.x;
  // 火焰抖動：越靠近尖端晃得越兇，粗細也跟著忽大忽小
  float wob = sin( uTime * 53.0 + u * 19.0 + p.z * 3.0 ) * 0.5 + sin( uTime * 31.0 - u * 11.0 ) * 0.5;
  p.yz += normal.yz * wob * 0.35 * u + vec2( wob, -wob ) * 0.5 * u * u;
  vec4 mv = modelViewMatrix * vec4( p, 1.0 );
  vec3 n = normalize( normalMatrix * normal );
  vFacing = abs( dot( n, normalize( -mv.xyz ) ) );
  vU = u;
  vLayer = aLayer;
  gl_Position = projectionMatrix * mv;
}`;

// 加色混合：rgb 在 tonemapping 之前可以超過 1，alpha 由著色器自己決定
const FLAME_FRAGMENT = `
uniform float uTime;
uniform float uPower;
uniform float uBurn;
varying float vU;
varying float vLayer;
varying float vFacing;
void main() {
  float u = vU;
  float f = pow( vFacing, 1.8 );
  float flick = 0.85 + 0.15 * sin( uTime * 47.0 + u * 13.0 );
  vec3 col;
  float a;
  if ( vLayer < 0.5 ) {
    // 外焰：橙黃到紅，尖端消失
    col = mix( vec3( 1.0, 0.5, 0.1 ), vec3( 0.9, 0.12, 0.02 ), smoothstep( 0.1, 1.0, u ) );
    a = mix( 0.85, 0.3, f ) * pow( f, 0.4 ) * ( 1.0 - smoothstep( 0.45, 1.0, u ) );
  } else if ( vLayer < 1.5 ) {
    // 核心：噴口是藍白，往後變暖白；馬赫環是沿著火焰一節一節的亮點
    col = mix( vec3( 0.4, 0.65, 1.0 ), vec3( 1.0, 0.8, 0.5 ), smoothstep( 0.1, 0.9, u ) );
    float ring = pow( max( 0.0, sin( u * 30.0 - 0.6 ) ), 4.0 ) * ( 1.0 - u ) * smoothstep( 0.05, 0.2, u );
    col += vec3( 0.4, 0.7, 1.0 ) * ring * 1.2;
    a = f * ( 1.0 - smoothstep( 0.3, 0.95, u ) ) * 0.8 + ring * f * 0.6;
  } else {
    // 熱浪：很淡的一圈，跟著抖動
    col = vec3( 1.0, 0.5, 0.2 ) * 0.5;
    a = f * ( 1.0 - u ) * ( 0.1 + 0.05 * sin( uTime * 23.0 + u * 7.0 ) );
  }
  a *= smoothstep( 0.0, 0.08, u );
  col = pow( col, vec3( 2.0 ) ) * ( 0.9 + 0.35 * uPower ) * flick; // 顏色以畫面上看到的色調來寫，先轉回線性
  a *= uBurn;
  gl_FragColor = vec4( col, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.a = clamp( a, 0.0, 1.0 );
}`;

/**
 * 噴射火焰每幀的動作：點火時伸出來，熄火時慢慢縮回去而不是突然消失
 * @param {any} root buildKart 回傳的車
 * @param {boolean} boost 有沒有在加速
 * @param {number} power 強弱：迷你 0.55、大加速 1、300cc 1.4
 * @param {number} time 秒
 */
export function animateFlame(root, boost, power, time) {
  const u = root.userData;
  const dt = u.flameTime == null ? 1 / 60 : Math.max(0, Math.min(0.1, time - u.flameTime));
  u.flameTime = time;
  const want = boost ? power : 0;
  u.burn = (u.burn ?? 0) + (want - (u.burn ?? 0)) * Math.min(1, dt * (want > (u.burn ?? 0) ? 14 : 6));
  const { flame } = u;
  flame.visible = u.burn > 0.015;
  if (!flame.visible) return;
  const { uniforms } = flame.material;
  uniforms.uTime.value = time;
  uniforms.uPower.value = power;
  uniforms.uBurn.value = Math.min(1, u.burn / Math.max(0.4, power) * 1.2);
  const size = 0.35 + 0.65 * u.burn;
  flame.scale.set(size * (1 + Math.sin(time * 61) * 0.1 + Math.sin(time * 37) * 0.06), 0.55 + 0.45 * Math.min(1, u.burn), 0.55 + 0.45 * Math.min(1, u.burn));
}

/** 特效用的幾何（同畫質、同排氣口間距的車共用） */
function effectsFor(THREE, low, zs) {
  const key = `fx|${low}|${zs}`;
  let found = effects.get(key);
  if (found) return found;
  found = {
    shadow: new THREE.PlaneGeometry(60, 32),
    flame: flameGeometry(THREE, low, zs),
    shield: low ? new THREE.IcosahedronGeometry(27, 1) : new THREE.SphereGeometry(27, 18, 14),
  };
  effects.set(key, found);
  return found;
}

let partsMaterial = null;
let lowMaterial = null;
/** 零件共用的物理材質：頂點上的 surface 是 [粗糙度, 金屬度, 自發光]，著色器改用它（每台車共用同一個） */
function surfaceMaterial(THREE) {
  if (partsMaterial) return partsMaterial;
  partsMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  partsMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 surface;\nvarying vec3 vSurface;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurface = surface;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSurface;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vSurface.x;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vSurface.y;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vSurface.z;');
  };
  partsMaterial.customProgramCacheKey = () => 'kart-surface';
  return partsMaterial;
}

let windowMaterial = null;
/** 玻璃：所有車共用，深色半透明、反射環境 */
function glassMaterial(THREE) {
  windowMaterial ??= new THREE.MeshPhysicalMaterial({
    color: 0x1a222c, transparent: true, opacity: 0.38, roughness: 0.03, metalness: 0.1,
    envMapIntensity: 1.8, side: THREE.DoubleSide, depthWrite: false,
  });
  return windowMaterial;
}

/** 手機的零件材質：Lambert，只多一個自發光（尾燈、頭燈晚上看得清楚） */
function glowMaterial(THREE) {
  if (lowMaterial) return lowMaterial;
  lowMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
  lowMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vGlow;');
  };
  lowMaterial.customProgramCacheKey = () => 'kart-glow';
  return lowMaterial;
}

/**
 * 單獨一個人偶（不在車上，頒獎台用）：幾何、材質、骨頭和車上的一樣，所以 animatePilot、startPilotAction 都能用。
 * matrix 是 pilots.py 的 sitter 座標換到人偶網格座標的矩陣；人偶模型沒載到回傳 null
 * @param {any} THREE
 * @param {string} char 角色 id
 * @param {'high'|'low'} [tier] 手機版沒有腿，要站著就用 high
 */
export function buildPilot(THREE, char, tier = 'high') {
  const low = tier === 'low';
  const shared = pilotGeometry(THREE, char, low);
  if (!shared) return null;
  const pilot = pilotMesh(THREE, shared, low ? glowMaterial(THREE) : surfaceMaterial(THREE));
  const root = new THREE.Group();
  root.add(pilot.mesh);
  root.userData = { pilot, steer: 0 };
  return { root, pilot, shared, matrix: pilotMatrix(THREE) };
}

/**
 * 組一台車
 * @param {any} THREE
 * @param {{color:string|number, loadout?:object, quality?:'high'|'mid'|'low', shadowMap?:any}} [o]
 */
export function buildKart(THREE, { color = '#ffffff', loadout, quality = 'high', shadowMap = null } = {}) {
  const low = quality === 'low';
  const clean = cleanLoadout(loadout);
  const car = BODIES[clean.body];
  const pilotGeo = pilotGeometry(THREE, clean.char, low);
  const detailGeo = geometriesFor(THREE, clean, low, !!pilotGeo);
  // 火焰對準排氣口：中央排氣一道、左右排氣各一道（成對的尾管取中間）
  const tips = car.exhaust.tips;
  const zs = car.exhaust.center ? [0] : [-1, 1].map((s) => {
    const side = tips.filter((t) => t[2] * s > 0);
    return Math.round((side.reduce((a, t) => a + t[2], 0) / side.length) * 10) / 10;
  });
  const fx = effectsFor(THREE, low, zs);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // 車身：鑄造網格＋依材質編號分色的金屬材質，每台獨立（玩家顏色、斷線時要變半透明）
  // 玩家顏色偏亮，金屬烤漆在陽光下會泛白，用深一點、飽和一點的同色
  const deep = new THREE.Color(color);
  const { h, s, l } = deep.getHSL({}, THREE.SRGBColorSpace);
  if (s > 0.15) deep.setHSL(h, Math.min(1, s * 1.1), l * 0.82, THREE.SRGBColorSpace);
  const paint = low ? metalLowMaterial(THREE, deep) : metalMaterial(THREE, deep);
  const solid = low ? glowMaterial(THREE) : surfaceMaterial(THREE);
  const paintMesh = new THREE.Mesh(forgedGeometry(THREE, quality, clean.body), paint);
  paintMesh.name = 'kart-paint';
  const detailMesh = new THREE.Mesh(detailGeo, solid);
  detailMesh.name = 'kart-detail';
  // 四個輪子共用一個幾何、一次畫完；位置每幀由 rollWheels 更新
  // 精細版：模型檔裡的鍛造輪胎（胎面花紋是真的溝，半徑跟 WHEEL.r 一樣）；手機版維持 car-wheels.js 的簡化輪子
  const wheels = low
    ? new THREE.InstancedMesh(wheelFor(THREE, clean.tyre, low), solid, 4)
    : new THREE.InstancedMesh(forgedGeometry(THREE, quality, `tyre-${clean.tyre}`), metalMaterial(THREE, 0x1c1c1f), 4);
  wheels.name = 'kart-wheels';
  body.add(paintMesh, detailMesh, wheels);
  // 人偶：一個蒙皮網格（幾何各車共用），頭、手、道具、尾巴、眼睛是骨頭，放在 userData.pilot
  const pilot = pilotGeo ? pilotMesh(THREE, pilotGeo, solid) : null;
  if (pilot) body.add(pilot.mesh);
  // 精細版：一體鍛造的輪圈（四輪共用、跟著輪胎轉）和鑄鐵鑄鋁引擎
  let rims = null;
  if (!low) {
    rims = new THREE.InstancedMesh(forgedGeometry(THREE, quality, `rim-${clean.tyre}`), metalMaterial(THREE, new THREE.Color(TYRES[clean.tyre].color)), 4);
    rims.name = 'kart-rims';
    const engine = new THREE.Mesh(forgedGeometry(THREE, quality, `eng-${clean.engine}`), metalMaterial(THREE, new THREE.Color(ENGINE_ACCENT[clean.engine] ?? 0x8b929c)));
    engine.name = 'kart-engine';
    // 引擎是照標準引擎室（長 10.8、半寬 7.2）建的，搬到這台車的引擎室
    const { x0, x1, w, y } = car.bay;
    engine.position.set((x0 + x1) / 2, y, 0);
    engine.scale.set((x1 - x0) / 10.8, 1, w / 7.2);
    body.add(rims, engine);
  }
  // 精細版：擋風玻璃、引擎室玻璃蓋、燈罩合成一個半透明網格（深色、高反射、不寫深度）
  if (!low) {
    const glass = new THREE.Mesh(forgedGeometry(THREE, quality, `${clean.body}-glass`), glassMaterial(THREE));
    glass.name = 'kart-glass';
    glass.renderOrder = 2;
    body.add(glass);
  }

  const shadow = new THREE.Mesh(fx.shadow, new THREE.MeshBasicMaterial({ color: 0x000000, map: shadowMap, transparent: true, opacity: 0.5, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 1;
  shadow.renderOrder = 3;
  root.add(shadow);

  const flame = new THREE.Mesh(fx.flame, new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPower: { value: 1 }, uBurn: { value: 0 } },
    vertexShader: FLAME_VERTEX, fragmentShader: FLAME_FRAGMENT,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  const back = Math.min(...tips.map((t) => t[0]));
  flame.position.set(back - 0.4, tips.reduce((a, t) => a + t[1], 0) / tips.length, 0);
  flame.renderOrder = 8;
  flame.visible = false;
  body.add(flame);

  const shield = new THREE.Mesh(fx.shield, new THREE.MeshBasicMaterial({ color: 0x78dcff, transparent: true, opacity: 0.22, depthWrite: false }));
  shield.position.y = 14;
  shield.visible = false;
  root.add(shield);

  root.userData = {
    THREE, shadow, body, flame, shield, paint, wheels, rims, pilot, tyre: clean.tyre, spin: 0, steer: 0, height: 34,
    exhaust: tips.map(([x, y, z]) => ({ x, y, z })),
  };
  placeWheels(root);
  return root;
}
