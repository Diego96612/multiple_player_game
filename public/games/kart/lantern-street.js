// 紅燈籠老街（天燈山城第一座牌樓前後的樣板段）：石欄杆、深褐木燈柱與正紅燈籠串、白牆黑瓦老屋與矮圍牆。
// 模型在 tools/blender/lantern.py（streethouse、horsehouse、teahouse、street-*），這裡把每一件搬到世界座標、
// 欄杆和圍牆順著路與地面的高低彎過去，再依材質鍵合併成幾個網格：整段只多幾次繪圖呼叫，不會跟著棟數、段數變多。
// 模型沒載到（Node 測試沒載、載入失敗）時整段不做，路邊照舊是鋼板護欄、燈籠柱與原本的老街房屋。
import { barriers, groundHeight, lerp, rand, trackInfo } from './terrain.js';
import { object } from './kit.js';
import { sceneryKit } from './scenery-models.js';
import { clothLantern, inOldStreet, oldStreetHouses, streetPoint } from './lantern-scape.js';
import { instances } from './parts.js';
import { photoKit } from './photo-materials.js';
import { photoDual } from './photo-triplanar.js';

/** 合併時換掉的材質鍵：油漆木作（朱漆柱、掛落）、窗後的暗室內、玻璃、鐵件、布都併進舊木（顏色靠頂點色，木紋照片透出來像舊漆），
 * 整段只剩四種材質（白灰牆、瓦、舊木、石作），繪圖呼叫才少 */
const MERGE_KEY = { paint: 'timber', room: 'timber', roomlit: 'timber', pane: 'timber', glaze: 'timber', iron: 'timber', cloth: 'timber', 'cloth/double': 'timber' };
/** 白灰牆每棟的主色：舊的暖灰白（不是純白），每棟深淺不同 */
const WALL_TINTS = [0xe8e0d2, 0xe2d9ca, 0xece4d6, 0xddd4c4, 0xe6ddcc];
/** 白灰牆的風化（photo-triplanar.js 的 weather，attr 讀每棟自己的座標）：雨痕、下段返潮發灰、色調不均都比一般房子重，牆頂瓦簷下一圈陰影 */
const OLD_WALL = { slot: 'washstone', size: 40, tint: [0.98, 0.95, 0.9], bump: 1.2, weather: { streak: 0.8, dirt: 0.6, blotch: 0.34, dirtHeight: 18, top: 70, attr: true, eave: 0.4 } };
/** 老街的舊木（燈柱、門窗格扇）：天燈山城共用的舊木太暗，燈柱背光時是一根黑柱子，這段提亮成看得到木紋的深褐 */
const OLD_WOOD = { slot: 'woodplank', size: 22, tint: [1.7, 1.38, 1.08], bump: 1.0 };
/** 每款牆頂的高度（模型座標，算瓦簷下的陰影用）；馬頭牆有三階 */
const WALL_TOPS = { streethouse: [43.5], horsehouse: [35.5, 43.5, 51.5], 'street-wall': [13], 'street-wallwin': [13] };
const RAIL_STEP = 2;     // 一段石欄杆跨兩個取樣點（模型長 20）
const RAIL_GATE = 2;     // 牌樓柱座前後各空出幾個取樣點，欄杆在這裡收尾
const POST_STEP = 7.5;   // 木燈柱每隔幾個取樣點一根（原本整條路是 11）
const POST_ARM = 12;     // 橫臂伸向路面的長度，燈籠串掛在臂端
const POST_TOP = 139.6;  // 臂端鐵鉤離柱腳的高度
const WALL_LINE = 95;    // 矮圍牆中心線離路緣（原本路寬 232 時離路中心 211）
const WALL_LEN = 20;     // 一段圍牆的長度
const WALL_SCALE = 1.25; // 圍牆跟著放大的房子加高（只放大高度，長度照空隙算）

/** 門邊的小紅燈籠（模型座標）：和燈籠串同一組幾何，縮小掛在門兩側 */
const DOOR_LAMPS = {
  streethouse: [[-9.5, 19.5, 15.4], [9.5, 19.5, 15.4]],
  horsehouse: [[-7.5, 17.5, 24.6], [7.5, 17.5, 24.6]],
  teahouse: [[-8.4, 21.5, 19.5], [8.4, 21.5, 19.5], [-16.8, 21.5, 19.5], [16.8, 21.5, 19.5]],
};

/** 這張地圖有沒有老街模型可用（精緻版或 -low 版至少一種）；road.js 靠它決定要不要跳過這段的鋼板護欄 */
export function oldStreetReady(THREE, track, fine) {
  return track.theme.deco === 'lantern' && !!kitFor(THREE, fine, 'street-rail');
}

const kitFor = (THREE, fine, name) => (fine && sceneryKit(THREE, name)) || sceneryKit(THREE, `${name}-low`);

/**
 * 收集整段老街的幾何：put() 把一件模型的每個材質鍵搬進對應的桶，place(x, y, z) 回傳世界座標（可以彎），
 * turn 是模型轉到世界的角度（法線用），tint 給 '*' 鍵乘上的主色。
 * 精緻版另外把同一件的 -low 版收進 shadow 桶：影子只用低面數的外形算，精緻版本身不投影，陰影那一趟才不會把幾十萬面再畫一次
 */
class Street {
  constructor(THREE, fine) {
    Object.assign(this, { THREE, fine, bins: {}, shadow: fine ? {} : null });
  }

  /** local(x, y, z) 回傳白灰牆風化用的本地座標（離地、世界單位），沒給就用模型座標 */
  put(name, place, turn, tint = 0xffffff, local = (x, y, z) => [x, y, z]) {
    const { THREE, fine } = this;
    const tops = WALL_TOPS[name] ?? [];
    const k = local(0, 1, 0)[1]; // 本地座標的縮放，離牆頂的距離也照這個換成世界單位
    const weather = (x, y, z) => {
      const above = tops.filter((t) => t >= y - 0.3);
      return [...local(x, y, z), above.length ? (Math.min(...above) - y) * k : 99];
    };
    add(THREE, this.bins, kitFor(THREE, fine, name), place, turn, tint, undefined, weather);
    const low = this.shadow && sceneryKit(THREE, `${name}-low`);
    if (low) add(THREE, this.shadow, low, place, turn, tint, 'proxy');
  }
}

function add(THREE, bins, kit, place, turn, tint, only, weather) {
  const c = new THREE.Color(tint);
  const [cs, sn] = [Math.cos(turn), Math.sin(turn)];
  for (const [key0, geo] of Object.entries(kit.geometries())) {
    const star = key0.endsWith('*');
    const bare = key0.replace(/[*^]$/, '');
    if (bare === 'glow') continue;
    const key = only ?? MERGE_KEY[bare] ?? bare;
    const bin = (bins[key] ??= { pos: [], nor: [], col: [], idx: [], ...(key === 'wall' && weather ? { wp: [] } : {}) });
    const base = bin.pos.length / 3;
    const p = geo.attributes.position.array;
    const nm = geo.attributes.normal.array;
    const col = geo.attributes.color?.array;
    for (let i = 0; i < p.length; i += 3) {
      bin.pos.push(...place(p[i], p[i + 1], p[i + 2]));
      if (bin.wp) bin.wp.push(...weather(p[i], p[i + 1], p[i + 2]));
      bin.nor.push(nm[i] * cs + nm[i + 2] * sn, nm[i + 1], -nm[i] * sn + nm[i + 2] * cs);
      const [r, g, b] = col ? [col[i], col[i + 1], col[i + 2]] : [1, 1, 1];
      bin.col.push(star ? r * c.r : r, star ? g * c.g : g, star ? b * c.b : b);
    }
    const index = geo.index ? geo.index.array : Array.from({ length: p.length / 3 }, (_, i) => i);
    for (const i of index) bin.idx.push(base + i);
  }
}

/** 一個桶變成幾何 */
function geometry(THREE, b) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((b.pos.length / 3) * 2), 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  if (b.wp) geo.setAttribute('weatherPos', new THREE.Float32BufferAttribute(b.wp, 4));
  geo.setIndex(b.idx);
  geo.computeBoundingSphere();
  return geo;
}

/** 模型的 +z 朝向路面時的轉角（side 1 在路的右手邊） */
const faceRoad = (nx, ny, side) => Math.atan2(-nx * side, -ny * side);

/** 石欄杆：沿 barriers() 的護欄線一段段接，牌樓柱座前後空出來，每段斷開的地方立一根收尾石柱 */
function railings(track, out) {
  const { pts, n } = track;
  const gate = track.gates[0];
  const inside = (i) => inOldStreet(track, i) && Math.abs(i - gate) > RAIL_GATE;
  barriers(track).forEach((wall, at) => {
    const side = at ? 1 : -1;
    // 第 k 個取樣點（可以是小數）的欄杆中心：位置照 road.js 鋼板護欄的算法，高度貼著路肩
    const spot = (k, out) => {
      const i = Math.floor(k);
      const f = k - i;
      const [a, b] = [pts[i % n], pts[(i + 1) % n]];
      const off = side * (lerp(wall[i % n], wall[(i + 1) % n], f) + 1.3 - out);
      const nx = lerp(a.nx, b.nx, f);
      const ny = lerp(a.ny, b.ny, f);
      const x = lerp(a.x, b.x, f) + nx * off;
      const y = lerp(a.y, b.y, f) + ny * off;
      const z = lerp(a.z, b.z, f);
      return { x, y, h: Math.max(z, Math.min(z + 6, groundHeight(track, x, y))), turn: faceRoad(nx, ny, side) };
    };
    const runs = [];
    for (let i = 0; i < n; i++) {
      if (!inside(i)) continue;
      const last = runs.at(-1);
      if (last && last[1] === i - 1) last[1] = i;
      else runs.push([i, i]);
    }
    for (const [i0, i1] of runs) {
      // 模型沿本地 x 從 0 到 20，柱子在 x = 0；左右兩側都讓本地 +z 朝路，所以兩側走的方向相反
      for (let i = i0; i < i1; i += RAIL_STEP) {
        const span = Math.min(RAIL_STEP, i1 - i);
        const at0 = spot(i, 0);
        const map = (x, y, z) => {
          const k = side > 0 ? i + span * (1 - x / 20) : i + span * (x / 20);
          const s = spot(k, z);
          return [s.x, s.h + y, s.y];
        };
        out.put('street-rail', map, at0.turn);
      }
      for (const i of [i0, i1]) {
        const s = spot(i, 0);
        out.put('street-railend', (x, y, z) => {
          const [c, sn] = [Math.cos(s.turn), Math.sin(s.turn)];
          return [s.x + x * c + z * sn, s.h + y, s.y - x * sn + z * c];
        }, s.turn);
      }
    }
  });
}

/** 房子：照 oldStreetHouses() 的位置整棟搬過去，主色是每棟不同的淺白 */
function houses(track, out, lamps) {
  for (const p of oldStreetHouses(track)) {
    const [c, s] = [Math.cos(p.rot), Math.sin(p.rot)];
    const at = (x, y, z) => [p.x + (x * c + z * s) * p.size, p.h + y * p.size, p.y + (-x * s + z * c) * p.size];
    out.put(p.kind, at, p.rot, WALL_TINTS[Math.floor(rand(Math.round(p.u), 2110) * WALL_TINTS.length)], (x, y, z) => [x * p.size, y * p.size, z * p.size]);
    for (const [x, y, z] of DOOR_LAMPS[p.kind]) {
      const [wx, wy, wz] = at(x, y, z);
      lamps.push({ x: wx, y: wz, h: wy, size: 0.38 * p.size });
    }
  }
}

/** 矮圍牆：把同一側相鄰兩棟房子之間的空隙接起來（牌樓前後的空地不接），每四段開一個漏窗；地面有坡就跟著彎 */
function walls(track, out) {
  const wallLine = trackInfo(track).half + WALL_LINE;
  for (const side of [1, -1]) {
    const row = oldStreetHouses(track).filter((p) => p.side === side).sort((a, b) => a.u - b.u);
    for (let j = 0; j + 1 < row.length; j++) {
      const from = row[j].u + row[j].w / 2 - 6;
      const to = row[j + 1].u - row[j + 1].w / 2 + 6;
      if (to - from > 150 || (from < 60 && to > -60)) continue;
      const count = Math.max(1, Math.round((to - from) / WALL_LEN));
      const len = (to - from) / count;
      for (let k = 0; k < count; k++) {
        const mid = from + len * (k + 0.5);
        const ground = (u) => {
          const a = streetPoint(track, u, side, wallLine - 3);
          const b = streetPoint(track, u, side, wallLine + 3);
          return Math.min(groundHeight(track, a.x, a.y), groundHeight(track, b.x, b.y));
        };
        const [g0, g1] = [ground(mid - len / 2), ground(mid + len / 2)];
        const c = streetPoint(track, mid, side, wallLine);
        const map = (x, y, z) => {
          const t = x / WALL_LEN; // -0.5～0.5
          const u = mid - side * t * len;
          const q = streetPoint(track, u, side, wallLine - z);
          return [q.x, lerp(g0, g1, 0.5 - side * t) + y * WALL_SCALE, q.y];
        };
        out.put((j + k) % 4 === 1 ? 'street-wallwin' : 'street-wall', map, faceRoad(c.nx, c.ny, side), WALL_TINTS[(j + k) % WALL_TINTS.length], (x, y, z) => [x, y * WALL_SCALE, z]);
      }
    }
  }
}

/**
 * 木燈柱與燈籠串：每 7～8 個取樣點一對，柱頂橫臂伸向路面，燈籠串掛在兩支臂端之間，垂度照拋物線；
 * 回傳燈籠位置、繩子的線段端點、路面暖光的位置，由 themes.js 併進整條路共用的燈籠繩與暖光（不多開網格）
 */
function posts(track, out, lamps) {
  const { THREE, fine } = out;
  const { half } = trackInfo(track);
  const { pts, n } = track;
  const ropes = [];
  const pools = [];
  const w = half + 33;
  let start = track.gates[0];
  while (inOldStreet(track, start - 1)) start--;
  for (let k = 0, i = start + 3; inOldStreet(track, i); i = Math.round(start + 3 + ++k * POST_STEP)) {
    if (track.gates.some((g) => Math.abs(g - i) < 5)) continue;
    const p = pts[i % n];
    const arm = [];
    for (const side of [-1, 1]) {
      const x = p.x + p.nx * side * w;
      const y = p.y + p.ny * side * w;
      const h = groundHeight(track, x, y) - 0.5;
      const turn = faceRoad(p.nx, p.ny, side);
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      out.put('street-post', (lx, ly, lz) => [x + lx * c + lz * s, h + ly, y - lx * s + lz * c], turn);
      arm.push(h + POST_TOP);
    }
    const reach = w - POST_ARM;
    const sag = 12;
    const cable = (t) => lerp(arm[0], arm[1], (t + 1) / 2) - sag * (1 - t * t);
    for (let j = 0; j <= 8; j++) {
      const t = lerp(-1, 1, j / 8);
      if (j > 0 && j < 8 && (fine || j % 2)) lamps.push({ x: p.x + p.nx * t * reach, y: p.y + p.ny * t * reach, h: cable(t) - 10, size: 0.85 });
      if (j < 8) {
        const t2 = lerp(-1, 1, (j + 1) / 8);
        ropes.push(new THREE.Vector3(p.x + p.nx * t * reach, cable(t), p.y + p.ny * t * reach), new THREE.Vector3(p.x + p.nx * t2 * reach, cable(t2), p.y + p.ny * t2 * reach));
      }
    }
    pools.push({ x: p.x, y: p.y, h: p.z + 1.1, rot: -p.angle, tilt: Math.atan2(pts[(i + 5) % n].z - pts[(i - 5 + n) % n].z, track.spacing * 10), size: 150 });
  }
  return { ropes, pools };
}

/**
 * 手機版併成一個網格：手機不貼照片，每種材質只是一個底色（photoTone），把「這種材質的底色 ÷ 白灰牆的底色」乘進頂點色，
 * 全部用白灰牆的材質畫，顏色不變，四次繪圖呼叫變一次
 */
function onePiece(ctx, bins) {
  const tone = (key) => ctx.photoWall?.(key)?.color;
  const wall = tone('wall');
  if (!wall || !bins.wall) return;
  delete bins.wall.wp; // 手機不畫風化
  for (const [key, b] of Object.entries(bins)) {
    if (key === 'wall') continue;
    const c = tone(key);
    const k = c ? [c.r / wall.r, c.g / wall.g, c.b / wall.b] : [1, 1, 1];
    const base = bins.wall.pos.length / 3;
    for (let i = 0; i < b.col.length; i++) {
      bins.wall.pos.push(b.pos[i]);
      bins.wall.nor.push(b.nor[i]);
      bins.wall.col.push(b.col[i] * k[i % 3]);
    }
    for (const i of b.idx) bins.wall.idx.push(base + i);
    delete bins[key];
  }
}

/**
 * 蓋整段老街（themes.js 的 buildLantern 呼叫）。glow 是燈籠串用的發光材質；
 * 回傳 { ropes, pools }（併進整條路的燈籠繩與暖光），模型沒載到時回傳 null，呼叫的人照舊蓋原本的東西
 */
export function buildOldStreet(ctx, glow) {
  const { THREE, track, q, group } = ctx;
  const fine = q.crowd === 1;
  if (!oldStreetReady(THREE, track, fine)) return null;
  const out = new Street(THREE, fine);
  const lamps = [];
  const doors = [];
  railings(track, out);
  houses(track, out, doors);
  walls(track, out);
  const strings = posts(track, out, lamps);
  if (!fine) onePiece(ctx, out.bins);
  const built = Object.fromEntries(Object.entries(out.bins).map(([key, b]) => [key, geometry(THREE, b)]));
  const street = object(ctx, { geometries: () => built }, 'old-street');
  // 白灰牆換成讀每棟自己座標的風化材質、舊木換成亮一點的木紋（沒有照片材質時沿用原本的）
  const kit = photoKit(THREE, ctx.q);
  for (const [key, look] of [['wall', OLD_WALL], ['timber', OLD_WOOD]]) {
    const mat = fine && photoDual(ctx, kit, { wall: look.slot, flat: look.slot, wallSize: look.size, flatSize: look.size, tint: look.tint, bump: look.bump, weather: look.weather });
    if (mat) for (const m of street.children) if (m.geometry === built[key]) m.material = mat;
  }
  // 手機的三角形與繪圖呼叫預算很緊：整段不投影（陰影那一趟不用再畫一次），門邊的小燈籠也省掉
  if (!fine) for (const m of street.children) m.castShadow = false;
  if (out.shadow?.proxy) {
    // 影子替身：低面數外形，不寫顏色也不寫深度（畫面上看不到），只在陰影那一趟擋光
    for (const m of street.children) m.castShadow = false;
    const proxy = new THREE.Mesh(geometry(THREE, out.shadow.proxy), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    proxy.name = 'old-street-shadow';
    proxy.castShadow = true;
    street.add(proxy);
  }
  // 布面燈籠（clothLantern）：燈籠串用精緻版；門邊的小燈籠只有一半大，用面數少的版本
  group.add(instances(THREE, clothLantern(THREE, fine), glow, lamps, { shadow: false, name: 'street-lanterns' }));
  if (fine) group.add(instances(THREE, clothLantern(THREE, false), glow, doors, { shadow: false, name: 'street-door-lanterns' }));
  return strings;
}
