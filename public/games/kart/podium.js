// 頒獎畫面：比賽結束後，在當場的地圖上（同一個場景、同樣的天光與後製）播一段約 11 秒的 3D 頒獎，
// 前三名的人偶站上 Blender 做的頒獎台（tools/blender/podium.py → models/podium.bin），鏡頭分四段運鏡，最後彩帶落下。
// 名次、站位、運鏡路徑都是純函式（不需要 THREE），單元測試直接檢查；createPodium 才真的建 3D 物件。
import { buildPilot, pilotAction, PILOT_ACTIONS } from './kart-models.js';
import { sceneryKit } from './scenery-models.js';
import { PODIUM_SITES } from './sites.js';
import { surfaceHeight } from './terrain.js';

/** 整段頒獎的長度（秒），播完自動換名次表 */
export const PODIUM_TIME = 11;

/**
 * 頒獎台的尺寸，和 tools/blender/podium.py 的 PODIUM 一樣（改一邊要改另一邊）。
 * 座標：原點在地面圓台中心的地面，正面（觀眾與鏡頭）朝 +z，y 向上。
 * steps 依名次排：第一名在中間，第二名在觀眾的左邊（-x），第三名在右邊（+x）；h 是從圓台面算起的高度
 */
export const PODIUM_SIZE = Object.freeze({
  base: 2.4,
  radius: 60,
  width: 24,
  depth: 20,
  steps: Object.freeze([Object.freeze({ x: 0, h: 16 }), Object.freeze({ x: -25, h: 11.5 }), Object.freeze({ x: 25, h: 8 })]),
  pillarX: 44,
  pillarZ: -24,
  archTop: 72,
});

/** 彩帶砲砲口與朝向（podium.py 的 cannon()：砲管從 (±49, 10.3, 13) 往 (∓0.35, 1, -0.15) 伸出 7） */
export const CANNONS = Object.freeze([-1, 1].map((sx) => {
  const d = [-sx * 0.35, 1, -0.15];
  const len = Math.hypot(...d);
  const dir = d.map((v) => v / len);
  return Object.freeze({ mouth: Object.freeze([sx * 49 + dir[0] * 7, 10.3 + dir[1] * 7, 13 + dir[2] * 7]), dir: Object.freeze(dir) });
}));

/** 人偶站上台時放大的倍數（車上的人偶縮小過才坐得進座艙，站著時放大到約 24 高） */
export const PILOT_SCALE = 1.25;
/**
 * 站好之後臉（兩眼中間）離腳底多高、往前多少（頒獎台座標，已乘上 PILOT_SCALE）；
 * 單元測試會從真的模型算一次，對不上就會失敗
 */
export const FACE = Object.freeze({ up: 19.2, forward: 4.3 });
/** 人偶站在台面的哪個 z（台面深 20，站在正中間略前） */
export const STAND_Z = 1;

// 每張地圖的頒獎台位置寫在 sites.js（種樹時要把那塊地留空）
export { PODIUM_SITES };

/** 頒獎台放在哪：PODIUM_SITES 有就用，沒有（新地圖）就放在起點旁邊離路 200 的地方 */
export function podiumSite(track) {
  const s = PODIUM_SITES[track.id];
  if (s) return s;
  const p = track.pts[0];
  const off = track.width / 2 + 200;
  return { x: p.x + p.nx * off, z: p.y + p.ny * off, yaw: Math.atan2(-p.nx, -p.ny), side: 1 };
}

/** 頒獎台座標 → 世界座標 */
export function toWorld(site, [x, y, z], ground = 0) {
  const c = Math.cos(site.yaw);
  const s = Math.sin(site.yaw);
  return [site.x + x * c + z * s, ground + y, site.z - x * s + z * c];
}

/**
 * 地面高度：取圓台範圍內最高的一點，圓台的外牆往下埋 10，低的那邊不會露出縫
 * @returns {number}
 */
export function podiumGround(track, site) {
  let top = -Infinity;
  for (let a = 0; a < 24; a++) {
    for (const r of [0, 20, 40, PODIUM_SIZE.radius]) {
      const [x, , z] = toWorld(site, [Math.cos((a / 24) * Math.PI * 2) * r, 0, Math.sin((a / 24) * Math.PI * 2) * r]);
      top = Math.max(top, surfaceHeight(track, x, z));
    }
  }
  return top;
}

/**
 * 上台的人：前三名而且有完賽的（電腦車也算），依名次排；不足三人就只有這幾個
 * @param {Array<{id:number,name:string,color:string,place:number,finished:boolean,bot?:boolean}>} results engine.results()
 * @returns {Array<{id:number,name:string,color:string,place:number,bot:boolean,slot:number}>} slot 是站第幾個台（0 第一名）
 */
export function podiumLineup(results) {
  return (results ?? [])
    .filter((r) => r && r.finished && r.place >= 1 && r.place <= 3)
    .sort((a, b) => a.place - b.place)
    .map((r) => ({ id: r.id, name: r.name, color: r.color, place: r.place, bot: !!r.bot, slot: r.place - 1 }));
}

/** 站在第 slot 個台上的人，臉在頒獎台座標的哪裡 */
export function faceAt(slot) {
  const st = PODIUM_SIZE.steps[slot];
  return [st.x, PODIUM_SIZE.base + st.h + FACE.up, STAND_Z + FACE.forward];
}

/**
 * 運鏡的關鍵影格（頒獎台座標）：每格 { t 秒, pos 鏡頭位置, look 注視點, fov 視角, hold 停在這格（速度為 0）, focus 正在拍誰 }
 * (a) 0～2.6 秒高處遠景帶進場地 → (b) 由低往高推近第三名，再帶到第二名 → (c) 繞到冠軍正面特寫，停 1.7 秒 → (d) 拉遠拍三人全景、彩帶落下，停住接名次表。
 * 沒有第三名就只推第二名；只有冠軍時 (b) 改成從冠軍側面由低往高推，不會拍空的台
 * @param {number[]} slots 有人站的台（0 第一名、1 第二名、2 第三名），一定要有 0
 * @param {1|-1} [side] 開場遠景從右邊（1）或左邊（-1）帶進來
 */
export function podiumKeys(slots, side = 1) {
  const has = (s) => slots.includes(s);
  const keys = [];
  const key = (t, pos, look, fov, extra = {}) => keys.push({ t, pos, look, fov, hold: false, focus: null, ...extra });
  const low = PODIUM_SIZE.base + 4.5;
  const champ = faceAt(0);
  // 全景的中心：只有一、二名時往第二名那邊偏一點，畫面中間不會是空的第三名台
  const xs = slots.map((s) => PODIUM_SIZE.steps[s].x);
  const mid = ((Math.min(...xs) + Math.max(...xs)) / 2) * 0.7;
  // (a) 高處遠景：從側前方高處往下、往前帶進場地
  key(0, [side * 175, 140, 255], [mid * 0.5, 24, 0], 44, { hold: true });
  key(1.5, [side * 72, 74, 172], [mid * 0.6, 21, 0], 40);
  // (b) 由低往高推近：先第三名、再第二名（沒有的就跳過）；只有冠軍時推冠軍
  const others = [2, 1].filter(has);
  if (others.length) {
    const first = others[0];
    const f = faceAt(first);
    const dir = Math.sign(PODIUM_SIZE.steps[first].x);
    key(3.0, [f[0] + dir * 20, low, 58], [f[0], f[1] - 3, f[2]], 34, { focus: first });
    key(4.15, [f[0] + dir * 9, f[1] + 2.5, 40], f, 30, { focus: first });
    if (others.length > 1) {
      const g = faceAt(others[1]);
      key(5.2, [g[0] - 4, g[1] + 2.5, 40], g, 30, { focus: others[1] });
      key(5.85, [-13, champ[1] + 2.5, 35], [champ[0] - 5, champ[1], champ[2]], 30, { focus: 0 });
    } else {
      key(5.1, [f[0] * 0.55, champ[1] + 2.5, 36], [champ[0] + f[0] * 0.2, champ[1], champ[2]], 30, { focus: 0 });
    }
  } else {
    key(3.0, [22, low, 58], [0, champ[1] - 4, champ[2]], 36, { focus: 0 });
    key(4.3, [16, champ[1] + 3, 42], champ, 32, { focus: 0 });
    key(5.5, [8, champ[1] + 2, 35], champ, 31, { focus: 0 });
  }
  // (c) 冠軍正面特寫：臉在畫面正中間，停 1.7 秒（只往前推一點點，畫面不會死板）
  key(6.5, [0, champ[1] + 1.4, champ[2] + 29], champ, 30, { hold: true, focus: 0 });
  key(8.2, [0, champ[1] + 1.2, champ[2] + 27.5], champ, 30, { hold: true, focus: 0 });
  // (d) 拉遠拍全景，彩帶落下，最後停住
  key(9.6, [mid, 40, 100], [mid, 27, 0], 42);
  key(10.6, [mid, 42, 128], [mid, 25, 0], 44, { hold: true });
  key(PODIUM_TIME, [mid, 42, 128], [mid, 25, 0], 44, { hold: true });
  return keys;
}

/**
 * 單一數列的保單調三次 Hermite 曲線（Fritsch–Butland）：通過每一格、速度連續、兩格之間不會衝過頭，
 * hold 的格子速度是 0（緩進緩出）；頭尾也是 0
 */
function tangents(ts, ys, holds) {
  const n = ts.length;
  const m = new Array(n).fill(0);
  for (let k = 1; k < n - 1; k++) {
    if (holds[k]) continue;
    const h0 = ts[k] - ts[k - 1];
    const h1 = ts[k + 1] - ts[k];
    const d0 = (ys[k] - ys[k - 1]) / h0;
    const d1 = (ys[k + 1] - ys[k]) / h1;
    if (d0 * d1 <= 0) continue;
    const w1 = 2 * h1 + h0;
    const w2 = h1 + 2 * h0;
    m[k] = (w1 + w2) / (w1 / d0 + w2 / d1);
  }
  return m;
}

const curveCache = new Map();
function curvesFor(slots, side) {
  const id = `${[...slots].sort().join(',')}|${side}`;
  if (curveCache.has(id)) return curveCache.get(id);
  const keys = podiumKeys(slots, side);
  const ts = keys.map((k) => k.t);
  const holds = keys.map((k) => k.hold);
  const channels = [0, 1, 2].map((i) => keys.map((k) => k.pos[i])).concat([0, 1, 2].map((i) => keys.map((k) => k.look[i])), [keys.map((k) => k.fov)]);
  const out = { keys, ts, channels: channels.map((ys) => ({ ys, ms: tangents(ts, ys, holds) })) };
  curveCache.set(id, out);
  return out;
}

/**
 * 鏡頭在第 t 秒的位置、注視點、視角（頒獎台座標）。鏡頭的上方永遠是 +y，畫面不會歪
 * @param {number} t 秒（超出範圍就停在頭尾）
 * @param {number[]} slots 有人站的台
 * @param {1|-1} [side]
 * @returns {{pos:number[], look:number[], fov:number, focus:number|null}}
 */
export function podiumCamera(t, slots, side = 1) {
  const { keys, ts, channels } = curvesFor(slots, side);
  const x = Math.max(0, Math.min(PODIUM_TIME, t));
  let i = 0;
  while (i < ts.length - 2 && ts[i + 1] <= x) i++;
  const h = ts[i + 1] - ts[i];
  const u = (x - ts[i]) / h;
  const h00 = 2 * u ** 3 - 3 * u ** 2 + 1;
  const h10 = u ** 3 - 2 * u ** 2 + u;
  const h01 = -2 * u ** 3 + 3 * u ** 2;
  const h11 = u ** 3 - u ** 2;
  const v = channels.map(({ ys, ms }) => h00 * ys[i] + h10 * h * ms[i] + h01 * ys[i + 1] + h11 * h * ms[i + 1]);
  // 正在拍誰：取最近的一格有標的
  const near = u < 0.5 ? keys[i] : keys[i + 1];
  return { pos: v.slice(0, 3), look: v.slice(3, 6), fov: v[6], focus: near.focus ?? keys[i].focus ?? keys[i + 1].focus };
}

/** 彩帶砲在第幾秒發射（(d) 拉遠剛開始） */
export const CONFETTI_AT = 8.3;

/** 名次的代表色（彩帶、名牌）：金、銀、銅 */
export const PLACE_COLORS = Object.freeze(['#f2c033', '#d9e0e8', '#d0874a']);

/**
 * 每個名次做的動作（PILOT_ACTIONS 的名稱），一輪一輪重複，三個人錯開開始時間；
 * 冠軍動作最大：右手一直把獎盃高舉在頭的右上方，左手做鏡像的歡呼（mirror）、每揮一次就跳一下
 */
export const CELEBRATE = Object.freeze([
  Object.freeze({ actions: Object.freeze(['cheer', 'shield']), delay: 0.2, rest: 0.2, boost: 1.15, hop: 2.6, mirror: true }),
  Object.freeze({ actions: Object.freeze(['cheer']), delay: 0.65, rest: 0.6, boost: 1, hop: 0 }),
  Object.freeze({ actions: Object.freeze(['got', 'cheer']), delay: 1.1, rest: 0.8, boost: 0.9, hop: 0 }),
]);

/**
 * 第 t 秒時這個名次正在做哪個動作、做到第幾秒（純函式，測試用來確認三個人錯開）
 * @returns {{name:string, t:number}|null}
 */
export function celebrateAt(slot, t) {
  const plan = CELEBRATE[slot];
  let at = t - plan.delay;
  if (at < 0) return null;
  for (let guard = 0; guard < 200; guard++) {
    for (const name of plan.actions) {
      const len = PILOT_ACTIONS[name].time;
      if (at < len) return { name, t: at };
      at -= len;
      if (at < plan.rest) return null;
      at -= plan.rest;
    }
  }
  return null;
}

// ---------------- 以下要 THREE ----------------

/** 站著的手臂（疊在握方向盤的姿勢上）：冠軍右手把獎盃捧在胸前，其他人雙手自然垂在身旁 */
const STAND_ARMS = [
  { armR: [0.85, -0.35, 0.75, 0.2], armL: [-0.3, 0, -1.15] },
  { armR: [0.3, 0, -1.2], armL: [-0.3, 0, -1.2] },
  { armR: [0.3, 0, -1.2], armL: [-0.3, 0, -1.2] },
];
/**
 * 坐姿改站姿的三個樞紐（sitter 座標，pilots.py 的 RIG）：髖、膝、踝；
 * 腿和身體合在同一個零件裡，這裡依頂點位置算每段的比例，兩腿一起轉，所以褲襠與袍子不會撕開
 */
const HIP = [-2.2, 9.0];
const KNEE = [2.0, 9.2];
const ANKLE = [4.4, 4.7];
const KNEE_BAND = 0.8;
const ANKLE_BAND = 0.55;
/** 站姿的角度（繞 z，弧度）：大腿往下轉、小腿轉直、腳掌放平；back 是腿往後收多少（sitter 單位） */
export const LEG_POSE = Object.freeze({ thigh: -1.62, shin: 1.12, foot: 0.5, back: -1.8 });

const smooth01 = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * 一個 sitter 座標的點，屬於大腿、小腿、腳的權重（其餘歸身體）。
 * 大腿從髖部前方開始，膝蓋與腳踝用「兩段骨頭夾角的分角面」分界，彎折處才不會凹陷
 * @returns {{thigh:number, shin:number, foot:number}}
 */
export function legWeights(x, y, z) {
  if (Math.abs(z) > 7) return { thigh: 0, shin: 0, foot: 0 };
  const leg = smooth01(HIP[0] - 0.9, HIP[0] + 1.6, x) * (1 - smooth01(11.2, 12.6, y));
  if (leg <= 0) return { thigh: 0, shin: 0, foot: 0 };
  // 膝：大腿方向 (1, 0)、小腿方向往前下 → 分角面法線
  const n = [0.858, -0.514];
  // 分界帶要寬：膝蓋前面的袍子下襬和裡面的褲子、靴筒和裡面的褲管前後差一點點，分界太窄時兩層轉的角度差很多，裡層就穿出來
  const knee = smooth01(-KNEE_BAND, KNEE_BAND, (x - KNEE[0]) * n[0] + (y - KNEE[1]) * n[1]);
  const ankle = smooth01(-ANKLE_BAND, ANKLE_BAND, (x - ANKLE[0]) * n[0] + (y - ANKLE[1]) * n[1]);
  return { thigh: leg * (1 - knee), shin: leg * knee * (1 - ankle), foot: leg * knee * ankle };
}

/**
 * 坐姿的一個點（sitter 座標 x, y）轉成站姿：腳踝、膝蓋、髖部各自繞 z 轉，轉的角度乘上這個點屬於那一段的比例。
 * 用「角度」混合而不是把幾個骨頭矩陣加權平均：矩陣平均在彎折處會把表面往樞紐縮（袍子縮進去、裡面的褲子就穿出來），
 * 角度混合時同一個位置的裡外兩層轉的角度一樣，厚度不變，不會互相穿過
 * @returns {{x:number, y:number, turn:number}} turn 是這個點總共轉了幾度（弧度），法線照轉
 */
export function standPoint(x, y, z, legs = LEG_POSE) {
  const w = legWeights(x, y, z);
  const leg = w.thigh + w.shin + w.foot;
  if (leg <= 0) return { x, y, turn: 0 };
  const knee = (w.shin + w.foot) / leg;
  const ankle = w.shin + w.foot > 0 ? w.foot / (w.shin + w.foot) : 0;
  const rot = (px, py, [cx, cy], a) => {
    const c = Math.cos(a);
    const s = Math.sin(a);
    return [cx + (px - cx) * c - (py - cy) * s, cy + (px - cx) * s + (py - cy) * c];
  };
  // 由末端往上：先在腳踝轉腳掌、再在膝蓋轉小腿、最後在髖部轉整條腿並往後收
  let [px, py] = rot(x, y, ANKLE, legs.foot * ankle * knee);
  [px, py] = rot(px, py, KNEE, legs.shin * knee);
  [px, py] = rot(px, py, HIP, legs.thigh);
  // 髖部附近只轉一部分：用 leg 比例在坐姿與轉好的位置之間沿圓弧內插（不是直線，所以不會往樞紐縮）
  const full = Math.atan2(py - HIP[1], px - HIP[0]) - Math.atan2(y - HIP[1], x - HIP[0]);
  if (leg < 1) {
    const r0 = Math.hypot(x - HIP[0], y - HIP[1]);
    const r1 = Math.hypot(px - HIP[0], py - HIP[1]);
    let d = full;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const a = Math.atan2(y - HIP[1], x - HIP[0]) + d * leg;
    const r = r0 + (r1 - r0) * leg;
    px = HIP[0] + Math.cos(a) * r;
    py = HIP[1] + Math.sin(a) * r;
  }
  return { x: px + legs.back * leg, y: py, turn: (legs.thigh + legs.shin * knee + legs.foot * ankle * knee) * leg };
}

/** 裡層要往內縮多少（sitter 單位）、往外多近碰到別的面才算被蓋住 */
const INSET = 1.0;
const COVER = 2.4;

/**
 * 找出腿部被外層衣服蓋住的頂點（坐姿時沿法線往外射，很近就碰到身體零件的另一層面），回傳 頂點編號 → 內縮量。
 * 只看腿的範圍與身體零件，三角形先用格子分桶，一個人偶只算一次
 */
function innerLayer(THREE, geo, toSit) {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const si = geo.attributes.skinIndex;
  const idx = geo.index.array;
  const sit = new Float32Array(pos.count * 3);
  const leg = new Uint8Array(pos.count);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(toSit);
    sit.set([v.x, v.y, v.z], i * 3);
    // 金色的細紋（田相紋、滾邊）本身就貼在袍子外面，不可以縮（縮了會一條條斷開）
    if (si.getX(i) === 0 && !(geo.attributes.surface && geo.attributes.surface.getY(i) > 0.5)) {
      // 1 = 髖部到大腿：被蓋住的都縮；2 = 小腿以下：有綁腿細繩這種貼得很近的薄片，縮了會翹出來，
      // 所以只縮被黑色靴筒蓋住的淺色褲管（站起來腳踝打直後會從靴子穿出來）
      const w = legWeights(v.x, v.y, v.z);
      const all = w.thigh + w.shin + w.foot;
      leg[i] = all <= 0.02 ? 0 : w.thigh / all > 0.5 ? 1 : 2;
    }
  }
  // 腿附近（多留一點邊）的身體三角形
  const tris = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t];
    const b = idx[t + 1];
    const c = idx[t + 2];
    if (si.getX(a) !== 0) continue;
    if (sit[a * 3] < HIP[0] - 2.5 && sit[b * 3] < HIP[0] - 2.5 && sit[c * 3] < HIP[0] - 2.5) continue;
    if (sit[a * 3 + 1] > 14 && sit[b * 3 + 1] > 14 && sit[c * 3 + 1] > 14) continue;
    tris.push(a, b, c);
  }
  const p = new THREE.Vector3();
  const d = new THREE.Vector3();
  const A = new THREE.Vector3();
  const B = new THREE.Vector3();
  const C = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const h = new THREE.Vector3();
  const q = new THREE.Vector3();
  const col = geo.attributes.color;
  // 灰白、米色、灰褐（含烘進去的陰影變暗的）：袍子的紅、皮膚的粉紅（紅比綠多很多）、虎皮裙的橘黃（幾乎沒有藍）、藍色的褲子都不算
  const pale = (i) => {
    const r = col.getX(i);
    const g = col.getY(i);
    const b = col.getZ(i);
    return !(g < 0.12 || b < 0.3 * r || b > r || r - g > 0.2);
  };
  const black = (i) => Math.max(col.getX(i), col.getY(i), col.getZ(i)) < 0.1;
  const out = new Map();
  for (let i = 0; i < pos.count; i++) {
    if (!leg[i] || (leg[i] === 2 && !pale(i))) continue;
    p.fromArray(sit, i * 3);
    d.fromBufferAttribute(nor, i).normalize();
    for (let t = 0; t < tris.length; t += 3) {
      const a = tris[t];
      const b = tris[t + 1];
      const c = tris[t + 2];
      if (a === i || b === i || c === i) continue;
      A.fromArray(sit, a * 3);
      // 太遠的三角形直接跳過
      if (Math.abs(A.x - p.x) > COVER + 2 || Math.abs(A.y - p.y) > COVER + 2 || Math.abs(A.z - p.z) > COVER + 2) continue;
      B.fromArray(sit, b * 3);
      C.fromArray(sit, c * 3);
      e1.subVectors(B, A);
      e2.subVectors(C, A);
      h.crossVectors(d, e2);
      const det = e1.dot(h);
      if (Math.abs(det) < 1e-8) continue;
      const f = 1 / det;
      q.subVectors(p, A);
      const u = f * q.dot(h);
      if (u < 0 || u > 1) continue;
      q.cross(e1);
      const w = f * d.dot(q);
      if (w < 0 || u + w > 1) continue;
      const dist = f * e2.dot(q);
      if (dist > 0.02 && dist < COVER && (leg[i] === 1 || black(a))) {
        out.set(i, leg[i] === 1 ? INSET : INSET * 0.6);
        break;
      }
    }
  }
  // 大腿到膝蓋這段的淺色頂點（褲子、內袍）本來就該被外面的袍子蓋住，也一起往內縮：
  // 下襬邊緣的褲子坐著時沒被蓋住（射線找不到），站起來膝蓋打直後才會從袍子邊露出灰白色的一塊。
  // 小腿以下（露在下襬外面的褲管）和靴子不動
  for (let i = 0; i < pos.count; i++) {
    if (leg[i] !== 1 || out.has(i) || !pale(i)) continue;
    const x = sit[i * 3];
    const y = sit[i * 3 + 1];
    const w = legWeights(x, y, sit[i * 3 + 2]);
    const all = w.thigh + w.shin + w.foot;
    if (all > 0.3 && w.thigh / all > 0.5) out.set(i, INSET);
  }
  return out;
}

/**
 * 把一個人偶改成站姿：複製一份幾何（車上的人偶共用原本那份，不能改），身體零件裡腿的頂點直接改成站姿的位置
 * （standPoint），骨架不變，頭、手、眼睛照常能動。回傳的 root 臉朝 +x、腳底在 y=0、頭在腳的正上方。
 */
export function standUp(THREE, built, legs = LEG_POSE) {
  const { root, pilot, shared, matrix } = built;
  const mesh = pilot.mesh;
  const geo = shared.geometry.clone();
  geo.userData = { podium: true };
  const toSit = matrix.clone().invert();
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const si = geo.attributes.skinIndex;
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const inset = INSET ? innerLayer(THREE, geo, toSit) : null;
  for (let i = 0; i < pos.count; i++) {
    if (si.getX(i) !== 0) continue; // 只有身體零件（骨頭 0）有腿
    v.fromBufferAttribute(pos, i).applyMatrix4(toSit);
    // 被外層衣服蓋住的裡層（褲子、內袍）先往內縮一點，站起來彎折處才不會從袍子裡穿出來
    const k = INSET && inset.get(i);
    if (k) {
      n.fromBufferAttribute(nor, i);
      v.addScaledVector(n, -k);
    }
    const st = standPoint(v.x, v.y, v.z, legs);
    if (!st.turn && st.x === v.x) continue;
    v.set(st.x, st.y, v.z).applyMatrix4(matrix);
    pos.setXYZ(i, v.x, v.y, v.z);
    n.fromBufferAttribute(nor, i);
    const c = Math.cos(st.turn);
    const s = Math.sin(st.turn);
    nor.setXYZ(i, n.x * c - n.y * s, n.x * s + n.y * c, n.z);
  }
  pos.needsUpdate = true;
  nor.needsUpdate = true;
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  mesh.geometry = geo;
  mesh.frustumCulled = false; // 站起來的腿超出原本坐姿的外框
  // 腳底放到 y=0；前後以脖子為中心（頭在腳的正上方），左右不動（人偶本來就左右對稱，背上的道具不算）
  root.updateWorldMatrix(true, true);
  mesh.computeBoundingBox();
  const box = mesh.boundingBox;
  const headX = pilot.head.getWorldPosition(new THREE.Vector3()).x;
  mesh.position.set(-headX, -box.min.y, 0);
  pilot.feet = box.min.y;
  return built;
}

/** 頒獎台的材質：每種材質鍵一個（顏色在頂點色），整段頒獎共用，結束時一起丟掉 */
function podiumMaterials(THREE, pbr) {
  // 粗糙度不可以太低、環境反射要壓：霓虹的夜景月光和天空照片裡的路燈，在平滑的烤漆和金屬上會反射成一大片高光，
  // 被夜景較強的泛光暈開後整個台座過曝（實際拍圖確認過，粗糙度拉高就沒事）
  const looks = {
    paint: { roughness: 0.64, metalness: 0.02, envMapIntensity: 0.5 },
    metal: { roughness: 0.5, metalness: 0.7, envMapIntensity: 0.6 },
    chrome: { roughness: 0.32, metalness: 0.9, envMapIntensity: 0.6 },
    rubber: { roughness: 0.92, metalness: 0, envMapIntensity: 0.3 },
    gold: { roughness: 0.42, metalness: 0.9, envMapIntensity: 0.6 },
    fabric: { roughness: 0.95, metalness: 0, envMapIntensity: 0.3 },
  };
  const out = {};
  for (const [key, look] of Object.entries(looks)) {
    out[key] = pbr ? new THREE.MeshStandardMaterial({ vertexColors: true, ...look }) : new THREE.MeshLambertMaterial({ vertexColors: true });
    out[key].name = `podium-${key}`;
  }
  out.glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  out.glow.name = 'podium-glow';
  return out;
}

function modelGroup(THREE, name, mats) {
  const kit = sceneryKit(THREE, name);
  if (!kit) return null;
  const g = new THREE.Group();
  g.name = name;
  for (const [key, geo] of Object.entries(kit.geometries())) {
    const m = new THREE.Mesh(geo, mats[key] ?? mats.paint);
    m.castShadow = key !== 'glow';
    m.receiveShadow = key !== 'glow';
    g.add(m);
  }
  return g;
}

/** 頭上的名牌：名次、名字，底下一條玩家自己的顏色 */
function nameTag(THREE, entry) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const g = c.getContext('2d');
  const font = '"Noto Sans TC", "Microsoft JhengHei", sans-serif';
  g.font = `bold 58px ${font}`;
  const label = `${entry.place}`;
  const nameW = Math.min(360, g.measureText(entry.name).width);
  const w = Math.min(500, nameW + 150);
  const x0 = (512 - w) / 2;
  g.fillStyle = 'rgba(10, 14, 26, 0.78)';
  g.beginPath();
  g.roundRect(x0, 14, w, 100, 22);
  g.fill();
  g.fillStyle = PLACE_COLORS[entry.slot];
  g.beginPath();
  g.arc(x0 + 54, 64, 38, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#141a2c';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, x0 + 54, 67);
  g.fillStyle = '#fff';
  g.textAlign = 'left';
  g.fillText(entry.name, x0 + 106, 66, 360);
  g.fillStyle = entry.color || '#ffffff';
  g.fillRect(x0 + 22, 104, w - 44, 8);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, fog: false, toneMapped: false, transparent: true }));
  sprite.scale.set(28, 7, 1);
  sprite.renderOrder = 6;
  return sprite;
}

/** 舞台燈的光束：從燈口往下的半透明圓錐（加亮混色，越往下越淡、邊緣越淡），不加真的光源（加光源會讓整個場景重新編譯著色器） */
function beamMaterial(THREE) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(1, 0.93, 0.78) }, uPower: { value: 0.12 } },
    vertexShader: `varying float vAlong; varying float vDist; varying vec3 vN; varying vec3 vView;
      void main() { vAlong = uv.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDist = -mv.z; vN = normalize(normalMatrix * normal); vView = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    // 靠近鏡頭的部分淡掉（特寫時光束不會變成一團霧擋在臉前）
    fragmentShader: `uniform vec3 uColor; uniform float uPower; varying float vAlong; varying float vDist; varying vec3 vN; varying vec3 vView;
      void main() { float edge = pow(abs(dot(normalize(vN), normalize(vView))), 2.0); float near = smoothstep(40.0, 90.0, vDist);
        gl_FragColor = vec4(uColor * uPower * edge * vAlong * vAlong * near, 1.0); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
  });
}

const BEAMS = [-30, -10, 10, 30];
const UP = Object.freeze({ x: 0, y: 1, z: 0, isVector3: true });
/** 獎盃在冠軍手上的大小，與拳頭握住的位置（獎盃模型座標裡杯腳中段的高度，podium.py 的 trophy()） */
export const TROPHY_SCALE = 0.62;
export const TROPHY_GRIP = 3.4;
/** 這段時間誰都不眨眼（冠軍特寫，眼睛壓扁時眼窩露出灰影） */
export const BLINK_OFF = Object.freeze([5.5, 8.8]);
/** 第 slot 名在第 t 秒是不是閉眼（大約每 3.7 秒眨一次，三個人錯開） */
export function blinking(slot, t) {
  if (t >= BLINK_OFF[0] && t <= BLINK_OFF[1]) return false;
  return (t + slot * 1.3) % 3.7 < 0.12;
}

/**
 * 彩帶：InstancedMesh 的小紙片，從兩支彩帶砲噴出、再從上方飄落，一邊翻轉一邊左右飄；顏色是金銀銅加白
 * @returns {{mesh:any, update:(t:number)=>void, dispose:()=>void}}
 */
function confetti(THREE, count, pbr) {
  const geo = new THREE.PlaneGeometry(1.5, 0.85);
  const mat = pbr
    ? new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.45, metalness: 0.35, emissive: 0x222222 })
    : new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, emissive: 0x222222 });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.name = 'podium-confetti';
  mesh.frustumCulled = false;
  const palette = ['#f2c033', '#ffd860', '#d9e0e8', '#ffffff', '#d0874a', '#f2c033', '#ffffff'].map((c) => new THREE.Color(c));
  let seed = 12345;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const parts = [];
  for (let i = 0; i < count; i++) {
    const fromCannon = i < count * 0.55;
    const cannon = CANNONS[i % 2];
    const p = {
      born: CONFETTI_AT + (fromCannon ? rnd() * 0.25 : 0.15 + rnd() * 1.4),
      cannon: fromCannon,
      o: fromCannon ? [...cannon.mouth] : [(rnd() - 0.5) * 130, 70 + rnd() * 45, -18 + rnd() * 62],
      v: fromCannon
        ? cannon.dir.map((d, k) => d * (58 + rnd() * 34) + (rnd() - 0.5) * (k === 1 ? 10 : 26))
        : [0, -(8 + rnd() * 5), 0],
      axis: new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(),
      spin: 5 + rnd() * 9,
      phase: rnd() * 6.3,
      sway: 1.5 + rnd() * 2.5,
    };
    parts.push(p);
    mesh.setColorAt(i, palette[Math.floor(rnd() * palette.length)]);
  }
  mesh.instanceColor.needsUpdate = true;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const at = new THREE.Vector3();
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  return {
    mesh,
    update(t) {
      for (let i = 0; i < count; i++) {
        const p = parts[i];
        const a = t - p.born;
        if (a < 0) {
          mesh.setMatrixAt(i, zero);
          continue;
        }
        if (p.cannon) {
          // 噴出去之後空氣阻力很快讓它慢下來，接著像落葉一樣飄
          const k = 2.2;
          const e = (1 - Math.exp(-k * a)) / k;
          at.set(p.o[0] + p.v[0] * e, p.o[1] + p.v[1] * e - 9 * (a - e), p.o[2] + p.v[2] * e);
        } else {
          at.set(p.o[0], p.o[1] + p.v[1] * a, p.o[2]);
        }
        at.x += Math.sin(a * 2.1 + p.phase) * p.sway;
        at.z += Math.cos(a * 1.7 + p.phase) * p.sway * 0.6;
        if (at.y < PODIUM_SIZE.base + 0.3) at.y = PODIUM_SIZE.base + 0.3; // 落在台上就停住
        q.setFromAxisAngle(p.axis, a * p.spin + p.phase);
        s.setScalar(Math.min(1, a * 6));
        m.compose(at, q, s);
        mesh.setMatrixAt(i, m);
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
      mesh.dispose();
    },
  };
}

/** 可以暫時藏起來的矮植物（場景裡 InstancedMesh 的名稱）：小草、野花、灌木、蕨類、龍舌蘭、鼠尾草、乾草叢、九重葛 */
export const VEGETATION = /^(grass|wildflowers|flowers|bushes|bushes-stems|bougainvillea|bougainvillea-stems|bougainvillea-bloom|agave|coast-scrub|coast-scrub-stems|dune-grass|dune-grass-stems|ferns|toadstools|sage|dry-shrubs|dry-shrubs-stems)$/;

/**
 * 頒獎台四周、鏡頭路徑旁邊的小草、花、灌木先藏起來（會從圓台裡長出來、或擋在鏡頭前面）；
 * 只動 VEGETATION 列出的矮植物；樹、房子、輪胎牆、石頭這些本來就不在場地與鏡頭路徑上（測試會檢查）。spots 是 {x, z, r 半徑}
 * @returns {number} 藏了幾株
 */
function clearGround(THREE, scene, spots) {
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  let hidden = 0;
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (!o.isInstancedMesh || !VEGETATION.test(o.name || o.parent?.name || '')) return;
    let changed = false;
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m);
      m.premultiply(o.matrixWorld);
      p.setFromMatrixPosition(m);
      if (!spots.some((c) => Math.hypot(p.x - c.x, p.z - c.z) < c.r)) continue;
      o.setMatrixAt(i, zero);
      changed = true;
      hidden++;
    }
    if (changed) o.instanceMatrix.needsUpdate = true;
  });
  return hidden;
}

/**
 * 在比賽場景裡搭好頒獎台與上台的人偶
 * @param {any} THREE
 * @param {object} o
 * @param {any} o.world createKartScene 的結果（同一個場景，天光與後製照舊）
 * @param {any} o.track
 * @param {Array<ReturnType<typeof podiumLineup>[number] & {char:string}>} o.lineup 上台的人（char 是角色 id）
 * @param {'high'|'mid'|'low'} [o.quality] low 用 -low 頒獎台、彩帶減量
 * @param {{x:number,z:number,yaw:number,side?:number}} [o.site] 換位置試看（看圖工具用）；平常用 PODIUM_SITES
 * @returns {{group:any, camera:any, site:object, ground:number, slots:number[], update:(t:number, aspect:number)=>void, caption:(t:number)=>object|null, dispose:()=>void}}
 */
export function createPodium(THREE, { world, track, lineup, quality = 'high', site: at = null }) {
  const low = quality === 'low';
  const scene = world.scene;
  const site = at ?? podiumSite(track);
  const ground = podiumGround(track, site);
  const slots = lineup.map((e) => e.slot);
  const group = new THREE.Group();
  group.name = 'podium';
  group.position.set(site.x, ground, site.z);
  group.rotation.y = site.yaw;
  scene.add(group);
  const mats = podiumMaterials(THREE, !low);
  // 夜景（霓虹）：泛光比白天強很多，燈條與金屬面板的反光要壓下來，名次數字才看得清楚；白天與黃昏的地圖完全不變
  const night = smooth01(0.6, 1, world.daylight?.mood?.night ?? 0);
  const glowK = 1 - 0.6 * night;
  // 月光的高光也要打散：夜裡烤漆、鋁、金色面板都改得更粗糙（實際拍圖確認過，粗糙度拉高、金屬度降低數字才不會被高光洗白）
  const rough = { paint: 0.86, metal: 0.72, chrome: 0.55, gold: 0.72 };
  for (const key of Object.keys(rough)) {
    const m = mats[key];
    if (m.envMapIntensity === undefined) continue;
    m.envMapIntensity *= 1 - 0.55 * night;
    m.roughness += (rough[key] - m.roughness) * night;
    if (key === 'gold') m.metalness += (0.5 - m.metalness) * night;
  }
  const set = modelGroup(THREE, low ? 'podium-set-low' : 'podium-set', mats);
  if (set) group.add(set);
  // 鏡頭路徑上（遠景以後）前方 24 以內的矮樹叢也藏起來，才不會一團葉子擋在鏡頭前
  const spots = [{ x: group.position.x, z: group.position.z, r: PODIUM_SIZE.radius + 8 }];
  for (let t = 2.2; t <= PODIUM_TIME; t += 0.25) {
    const [x, , z] = toWorld(site, podiumCamera(t, slots, site.side ?? 1).pos, ground);
    spots.push({ x, z, r: 24 });
  }
  clearGround(THREE, scene, spots);
  // 比賽的車藏起來；把它們搬到頒獎台這裡，影子的取景（跟著車子）就會對準頒獎台
  for (const mesh of world.karts?.values?.() ?? []) {
    mesh.visible = false;
    mesh.position.copy(group.position);
  }
  world.daylight?.refresh?.();

  // 上台的人偶
  const owned = [];
  const people = [];
  for (const entry of lineup) {
    const built = buildPilot(THREE, entry.char, 'high');
    const stand = new THREE.Group();
    stand.name = `podium-${entry.slot + 1}`;
    const st = PODIUM_SIZE.steps[entry.slot];
    stand.position.set(st.x, PODIUM_SIZE.base + st.h, STAND_Z);
    group.add(stand);
    let pilot = null;
    if (built) {
      standUp(THREE, built);
      pilot = built.pilot;
      built.root.rotation.y = -Math.PI / 2; // 臉從 +x 轉向頒獎台的 +z（觀眾）
      built.root.scale.setScalar(PILOT_SCALE);
      pilot.mesh.castShadow = true;
      stand.add(built.root);
      owned.push(pilot.mesh.geometry);
    }
    const tag = nameTag(THREE, entry);
    if (tag) {
      tag.position.set(0, FACE.up + 12, 0);
      stand.add(tag);
      owned.push(tag.material.map, tag.material);
    }
    people.push({ entry, stand, pilot, tag, root: built?.root ?? null, yaw: 0, baseY: stand.position.y });
  }
  // 冠軍手上的獎盃（另外放在頒獎台群組裡，每幀移到右手拳頭上方，永遠直立）
  const champ = people.find((p) => p.entry.slot === 0);
  const trophy = modelGroup(THREE, low ? 'podium-trophy-low' : 'podium-trophy', mats);
  if (trophy) {
    trophy.scale.setScalar(TROPHY_SCALE);
    group.add(trophy);
  }
  // 舞台燈的光束
  const beamGeo = new THREE.ConeGeometry(8, 44, 20, 1, true);
  beamGeo.translate(0, -22, 0);
  const beamMat = beamMaterial(THREE);
  const beams = BEAMS.map((x) => {
    const b = new THREE.Mesh(beamGeo, beamMat);
    b.position.set(x, 54.6, PODIUM_SIZE.pillarZ + 5.2);
    b.renderOrder = 5;
    b.frustumCulled = false;
    group.add(b);
    return b;
  });
  // 彩帶
  const paper = confetti(THREE, low ? 220 : quality === 'mid' ? 480 : 700, !low);
  group.add(paper.mesh);
  // 砲口的閃光
  const flashMat = new THREE.SpriteMaterial({ color: 0xfff1c4, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const flashes = CANNONS.map((c) => {
    const f = new THREE.Sprite(flashMat);
    f.position.set(...c.mouth);
    f.scale.setScalar(10);
    group.add(f);
    return f;
  });

  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 1, 12000);
  camera.name = 'podium-camera';
  const tmp = new THREE.Vector3();
  const tmpQ = new THREE.Quaternion();
  const inv = new THREE.Matrix4();
  const side = site.side ?? 1;
  const toW = (p) => toWorld(site, p, ground);

  /** 一個人這一幀的姿勢：站姿疊上慶祝動作（動作做到一半時站姿退掉，手才舉得起來） */
  function pose(person, t, camPos) {
    const p = person.pilot;
    if (!p) return;
    const slot = person.entry.slot;
    const plan = CELEBRATE[slot];
    const act = celebrateAt(slot, t);
    const len = act ? PILOT_ACTIONS[act.name].time : 1;
    const env = act ? smooth01(0, 0.12, act.t) * (1 - smooth01(len - 0.16, len, act.t)) : 0;
    const a = act ? pilotAction(act.name, act.t) : null;
    const k = plan.boost;
    const breathe = Math.sin(t * 2.4 + slot * 1.7);
    const arms = STAND_ARMS[slot];
    const set = (bone, base, add, keep = 1 - env) => {
      bone.rotation.set(base[0] * keep + (add?.[0] ?? 0) * k, base[1] * keep + (add?.[1] ?? 0) * k, base[2] * keep + (add?.[2] ?? 0) * k);
      if (bone !== p.bones.body) bone.scale.x = 1 + (base[3] ?? 0) * keep + (add?.[3] ?? 0) * k;
    };
    if (plan.mirror) {
      // 冠軍：右手舉著獎盃不動（只隨呼吸微微晃），左手做右手動作的鏡像
      const r = a?.armR;
      set(p.armR, arms.armR, [0, 0, 0.05 * breathe], 1);
      set(p.armL, arms.armL, r ? [-r[0], -r[1], r[2], r[3] ?? 0] : null);
    } else {
      set(p.armR, arms.armR, a?.armR);
      set(p.armL, arms.armL, a?.armL);
    }
    set(p.bones.body, [0, 0, 0.02 * breathe], a?.body);
    // 冠軍舉起手時跟著跳（先設好高度，下面算世界座標時才是這一幀的位置）
    const hop = plan.hop && act ? Math.max(0, Math.sin((act.t / len) * Math.PI)) * plan.hop * env : 0;
    person.stand.position.y = person.baseY + hop;
    // 頭微微轉向鏡頭（只轉一點，看得到正臉）；updateWorldMatrix 會連外層的 stand（跳的高度）一起更新
    tmp.copy(camPos);
    p.mesh.updateWorldMatrix(true, false);
    p.mesh.worldToLocal(tmp);
    // 鏡頭本身是平滑移動的，直接跟著轉也是平滑的（不用逐幀追，任何時間點算出來都一樣）
    person.yaw = Math.max(-0.55, Math.min(0.55, Math.atan2(-tmp.z, tmp.x)));
    const head = a?.head ?? [0, 0, 0];
    p.head.rotation.set(head[0] * k, head[1] * k * 0.5 + person.yaw, head[2] * k + 0.04 * breathe);
    // 眨眼、尾巴：冠軍特寫那段（BLINK_OFF）誰都不眨眼，眼睛壓扁時眼窩會露出灰影
    p.eyes.scale.set(1, blinking(slot, t) ? 0.12 : 1, 1);
    if (p.tail) p.tail.rotation.set(Math.sin(t * 2.3) * 0.14, 0, 0);
  }

  let fired = false;
  let lastT = -1;
  return {
    group,
    camera,
    site,
    ground,
    slots,
    people,
    trophy,
    /** 第 t 秒的畫面：鏡頭、人偶、彩帶、燈 */
    update(t, aspect = 16 / 9) {
      const cam = podiumCamera(t, slots, side);
      camera.position.set(...toW(cam.pos));
      camera.up.set(0, 1, 0);
      camera.lookAt(...toW(cam.look));
      camera.fov = cam.fov;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      for (const person of people) pose(person, t, camera.position);
      // 獎盃：冠軍右手拳頭握著杯腳，永遠直立、正面朝觀眾。每一幀都用這一幀的手（含跳的高度）算，
      // updateWorldMatrix(true) 會從頒獎台一路更新到手臂骨頭，不會拿到上一幀的位置
      if (trophy && champ?.pilot) {
        const p = champ.pilot;
        p.armR.updateWorldMatrix(true, false);
        tmp.copy(p.handR).applyMatrix4(p.armR.matrixWorld);
        group.updateWorldMatrix(true, false);
        group.worldToLocal(tmp);
        trophy.position.copy(tmp).addScaledVector(UP, -TROPHY_GRIP * TROPHY_SCALE);
        trophy.visible = true;
      } else if (trophy) {
        // 沒有人偶模型時，獎盃放在第一名台上
        trophy.position.set(0, PODIUM_SIZE.base + PODIUM_SIZE.steps[0].h, STAND_Z);
      }
      // 名牌：鏡頭太近時淡出（特寫時不擋臉）
      for (const person of people) {
        if (!person.tag) continue;
        person.tag.getWorldPosition(tmp);
        person.tag.material.opacity = smooth01(48, 70, tmp.distanceTo(camera.position));
        person.tag.visible = person.tag.material.opacity > 0.01;
      }
      // 燈：光束左右掃、冠軍特寫與彩帶時變亮；燈條與燈珠跟著呼吸
      const bright = glowK * (0.05 + 0.03 * smooth01(5.6, 6.6, t) + 0.05 * smooth01(CONFETTI_AT - 0.2, CONFETTI_AT + 0.4, t) * (1 - 0.5 * smooth01(9.5, 11, t)));
      beamMat.uniforms.uPower.value = bright;
      beams.forEach((b, i) => {
        const swing = Math.sin(t * 0.9 + i * 1.3) * 0.32;
        b.rotation.set(0.42 + Math.sin(t * 0.7 + i) * 0.08, 0, swing - BEAMS[i] * 0.006);
      });
      mats.glow.color.setScalar(glowK * (1.05 + 0.45 * Math.max(0, Math.sin(t * 3.1)) + 0.9 * smooth01(CONFETTI_AT, CONFETTI_AT + 0.2, t) * (1 - smooth01(CONFETTI_AT + 0.2, CONFETTI_AT + 1.2, t))));
      // 彩帶砲
      if (t >= CONFETTI_AT && lastT < CONFETTI_AT) fired = true;
      const since = t - CONFETTI_AT;
      flashMat.opacity = since >= 0 ? Math.max(0, 1 - since / 0.35) : 0;
      for (const f of flashes) f.scale.setScalar(6 + Math.max(0, since) * 30);
      paper.update(t);
      lastT = t;
    },
    /** 剛發射彩帶砲（每段頒獎只有一次 true，給音效用） */
    takeFired() {
      const f = fired;
      fired = false;
      return f;
    },
    /** 畫面下方的字幕：正在拍誰（名次、名字、玩家顏色）；全景時寫「頒獎典禮」 */
    caption(t) {
      const focus = podiumCamera(t, slots, side).focus;
      const who = people.find((p) => p.entry.slot === focus);
      if (t > 2.4 && t < 8.6 && who) return { place: who.entry.place, name: who.entry.name, color: who.entry.color, bot: who.entry.bot };
      return null;
    },
    dispose() {
      scene.remove(group);
      for (const g of owned) g.dispose?.();
      for (const person of people) person.pilot?.mesh.skeleton?.dispose();
      for (const m of Object.values(mats)) m.dispose();
      beamGeo.dispose();
      beamMat.dispose();
      flashMat.dispose();
      paper.dispose();
    },
  };
}

const FONT = '"Noto Sans TC", "Microsoft JhengHei", sans-serif';

/**
 * 頒獎時畫在 2D 畫布上的字：上下一點點電影黑邊、開場標題「頒獎典禮」、拍到誰時左下角的名次字幕、右下角的略過提示
 * @param {CanvasRenderingContext2D} ctx 座標是 CSS 像素（screen-game 包過 setTransform）
 * @param {{w:number,h:number}} view
 * @param {{place:number,name:string,color:string}|null} caption
 * @param {number} t 頒獎第幾秒
 */
export function drawPodiumHud(ctx, view, caption, t) {
  const { w, h } = view;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  // 黑邊在開頭滑進來、最後收回去
  const bar = Math.round(h * 0.055 * smooth01(0, 0.6, t) * (1 - smooth01(PODIUM_TIME - 0.5, PODIUM_TIME, t)));
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, bar);
  ctx.fillRect(0, h - bar, w, bar);
  const s = Math.max(0.6, Math.min(1.6, h / 720));
  // 開場標題
  const title = smooth01(0.2, 0.7, t) * (1 - smooth01(2.0, 2.5, t));
  if (title > 0.01) {
    ctx.globalAlpha = title;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${Math.round(54 * s)}px ${FONT}`;
    ctx.lineWidth = 8 * s;
    ctx.strokeStyle = 'rgba(10, 14, 26, 0.75)';
    ctx.strokeText('頒獎典禮', w / 2, h * 0.2);
    ctx.fillStyle = '#ffe08a';
    ctx.fillText('頒獎典禮', w / 2, h * 0.2);
    ctx.globalAlpha = 1;
  }
  // 名次字幕
  if (caption) {
    const x = 36 * s;
    const y = h - bar - 118 * s;
    ctx.font = `900 ${Math.round(40 * s)}px ${FONT}`;
    const nameW = Math.min(w * 0.5, ctx.measureText(caption.name).width);
    const boxW = nameW + 190 * s;
    ctx.fillStyle = 'rgba(10, 14, 26, 0.72)';
    ctx.beginPath();
    ctx.roundRect(x, y, boxW, 86 * s, 14 * s);
    ctx.fill();
    ctx.fillStyle = PLACE_COLORS[caption.place - 1] ?? '#fff';
    ctx.fillRect(x, y, 10 * s, 86 * s);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${Math.round(30 * s)}px ${FONT}`;
    ctx.fillText(`第 ${caption.place} 名`, x + 28 * s, y + 43 * s);
    ctx.fillStyle = '#fff';
    ctx.font = `900 ${Math.round(40 * s)}px ${FONT}`;
    ctx.fillText(caption.name, x + 150 * s, y + 45 * s, w * 0.5);
    ctx.fillStyle = caption.color || '#fff';
    ctx.fillRect(x + 150 * s, y + 70 * s, nameW, 5 * s);
  }
  // 略過提示
  ctx.globalAlpha = 0.75;
  ctx.font = `600 ${Math.round(18 * s)}px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = '#fff';
  ctx.fillText('按 Enter 或空白鍵略過', w - 24 * s, h - bar - 14 * s);
  ctx.globalAlpha = 1;
}
