// 第三人稱 3D 場景：用 Three.js 把同一套 2D 物理畫成立體畫面
// THREE 由呼叫端傳入，瀏覽器用 /vendor/three/three.module.js，測試用 node_modules 的 three
import { rampLift, surfaceHeight } from './terrain.js';
import { buildScenery, MOOD } from './scenery.js';
import { createDaylight } from './daylight.js';
import { markReflective } from './post.js';
import { softSpot } from './textures.js';
import { fadeNear } from './parts.js';
import {
  animateFlame, animatePilot, BANANA_RELEASE, buildKart, DRUM_HIT, DRUM_HITS, PILOT_ACTIONS, pilotActionTime, rollWheels, startPilotAction, TURTLE_RELEASE,
} from './kart-models.js';
import { createFlytrap, flytrapPose, FLYTRAP_LOOK } from './flytrap.js';
import { BOOST_POWER, createKartFx } from './kart-fx.js';
import { cleanLoadout } from './loadout.js';
import { itemMesh, itemSet, artUrl } from './item-models.js';
import { CONFIG } from './engine.js';
import { hdriKit } from './hdri.js';
import { ease, gpuKind, gpuName } from './frame-pace.js';
import { useHdriSky } from './sky.js';

/** 名字標籤依鏡頭距離的大小（寬:高 = 4:1） */
export function labelScale(dist) {
  if (dist < 124) return { x: 0.0001, y: 0.0001, z: 1 };
  const w = Math.max(22, Math.min(110, dist * 0.09));
  return { x: w, y: w / 4, z: 1 };
}


const TAU_ = Math.PI * 2;
// 道具箱邊長約 32（模型外緣 26.6），比原本的 24 大 1.35 倍，遠處才看得出來；碰撞半徑不變。
// 離地高度跟著放大（原本 17）：轉成斜的、又浮到最低時，外框最低的角離路面約 1，箱頂約 45，比跟車鏡頭（56）低，不擋視線
const BOX_SCALE = (24 / 26.6) * 1.35;
const BOX_LIFT = 24;
/** 用道具時人偶做的動作（磁力繩是一直舉著，另外處理） */
const ITEM_ACTIONS = new Set(['turtle', 'banana', 'drum', 'rocket', 'shield']);
/**
 * 人偶敲的鼓：放在擋風玻璃前面的引擎蓋上（車子座標 [x, 鼓底高度]），縮放與鼓面高度（items.bin 的鼓高 14.1）。
 * 擋風玻璃底邊在 x≈8.8～10、上緣在 x≈3～4.4、高度 15.2，鼓半徑約 4.4，所以鼓放在 x=14.5 才不會插進玻璃；
 * 鼓面高度 16.0 比玻璃上緣高，雙手舉到下巴旁（DRUM_HIT）時，鼓棒從玻璃上方斜斜敲下來，不會穿過去
 */
const DRUM_AT = [14.5, 10.4];
const DRUM_SCALE = 0.4;
const DRUM_TOP = 14.1;
/** 鼓棒握在拳心：棒尾往手後面多露出的長度，看起來是握住而不是黏在手上 */
const STICK_GRIP = 1.3;
/** 鼓棒落點：鼓面上離人偶近的一側，左右手各偏一邊（離鼓心的 z） */
const DRUM_HIT_AT = [DRUM_AT[0] - 1.6, 3.4];
/** 棒頭落點的高度：鼓面落下那一刻會被壓扁約一成，所以落在鼓面高度的 95%，看起來是壓進去而不是浮在上面 */
const DRUM_HIT_Y = DRUM_AT[1] + DRUM_TOP * DRUM_SCALE * 0.95;
/** 手放在方向盤時鼓棒的朝向（車子座標，z 是右手的符號，左手相反）：往上、朝前朝外各偏一些（離垂直約 40 度），才不會穿過下巴與臉 */
const STICK_UP = [0.6, 0.8, 0.3];
/** 鼓棒在動作最前面與最後面淡入淡出（由細變粗）的秒數 */
const STICK_FADE = 0.06;
const TURTLE_SCALE = 1.2; // 烏龜殼放大到直徑約 24，平放在路上才看得清楚
/**
 * 丟道具的畫面（秒、遊戲單位；只有畫面，規則照 engine.js）：
 * 龜殼從手上甩出去，走 turtleFly 秒、最高 turtleArc 的弧線落到路面再旋轉滑行；不見的時候翻滾彈開、縮小 shellGone 秒；
 * 香蕉皮從手上往後拋，走弧線（最高 bananaArc）落到車後，落地時間就是 CONFIG.trapLand，再輕輕彈一下（bananaBounce 秒）；
 * 道具出場彈出來 popIn 秒、結束時縮小 popOut 秒；震波鼓每敲一下擴散一圈光，到震波畫面結束（CONFIG.waveTime）時擴到最大並淡掉
 */
const THROW = Object.freeze({ turtleFly: 0.25, turtleArc: 9, shellGone: 0.4, bananaArc: 16, bananaBounce: 0.28, popIn: 0.15, popOut: 0.35, dust: 18 });
/** 食人花種在車上的位置（車子座標：車尾左側的車身上，不擋前方、也不碰背上的火箭與手上的磁力繩）與大小 */
const FLYTRAP_AT = [-22, 10.5, -10.5];
const FLYTRAP_SCALE = 0.9;
/** 道具出場彈出來（衝過頭一點再回來）、結束時縮小：age 是出現後幾秒，out 是還剩多少（1 以上是還沒開始收） */
const popScale = (age, out = 1) => {
  const x = Math.min(1, Math.max(0, age / THROW.popIn)) - 1;
  return Math.max(0, 1 + 1.7 * x ** 3 + 0.7 * x * x) * Math.max(0, Math.min(1, out));
};
/** 從 a 飛到 b 的拋物線（f 是 0～1，最高點比兩端連線高 arc） */
const arcTo = (out, a, b, f, arc) => out.lerpVectors(a, b, f).setY(out.y + 4 * arc * f * (1 - f));

/**
 * 一種道具的大量複製：每個材質鍵一個 InstancedMesh，數量不夠就加倍重建。
 * 模型沒載到時改用說明圖的點精靈（一個繪圖呼叫），不退回程式拼的形狀。
 */
function itemLayer(THREE, scene, items, parts, name, { art = null, size = 20, shadow = false, dummy }) {
  const group = new THREE.Group();
  group.name = name;
  group.visible = false;
  scene.add(group);
  let meshes = [];
  let cap = 0;
  let points = null;
  const list = items ? parts.flatMap((p) => items[p]) : [];
  function grow(n) {
    cap = Math.max(8, 2 ** Math.ceil(Math.log2(n)));
    for (const m of meshes) {
      group.remove(m);
      m.dispose();
    }
    if (!items) {
      if (!art) return;
      if (points) {
        group.remove(points);
        points.geometry.dispose();
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cap * 3), 3));
      const map = typeof document === 'undefined' ? null : new THREE.TextureLoader().load(artUrl(art));
      if (map) map.colorSpace = THREE.SRGBColorSpace;
      points ??= new THREE.Points(geo, new THREE.PointsMaterial({ map, size, sizeAttenuation: true, transparent: true, alphaTest: 0.4, color: map ? 0xffffff : 0xffd23a }));
      points.geometry = geo;
      points.frustumCulled = false;
      group.add(points);
      return;
    }
    meshes = list.map(({ geo, mat }) => {
      const m = new THREE.InstancedMesh(geo, mat, cap);
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = shadow && !mat.transparent;
      m.receiveShadow = !mat.transparent;
      if (mat.transparent) m.renderOrder = 2;
      group.add(m);
      return m;
    });
  }
  return {
    group,
    /** fill(物件, 第幾個) 設定 dummy 的位置、角度、大小；回傳 false 代表這個不畫 */
    set(objs, fill) {
      if (objs.length > cap) grow(objs.length);
      let n = 0;
      const pos = points?.geometry.attributes.position;
      for (let i = 0; i < objs.length; i++) {
        if (fill(objs[i], i) === false) continue;
        if (pos) pos.setXYZ(n, dummy.position.x, dummy.position.y, dummy.position.z);
        else {
          dummy.updateMatrix();
          for (const m of meshes) m.setMatrixAt(n, dummy.matrix);
        }
        n++;
      }
      for (const m of meshes) {
        m.count = n;
        m.instanceMatrix.needsUpdate = true;
      }
      if (pos) {
        points.geometry.setDrawRange(0, n);
        pos.needsUpdate = true;
      }
      group.visible = n > 0;
      return n;
    },
    /** 第 i 個複製品的位置（測試用） */
    at(i, out = new THREE.Vector3()) {
      if (points) return out.fromBufferAttribute(points.geometry.attributes.position, i);
      const m = new THREE.Matrix4();
      meshes[0].getMatrixAt(i, m);
      return out.setFromMatrixPosition(m);
    },
    count: () => (points ? points.geometry.drawRange.count : meshes[0]?.count ?? 0),
  };
}

/** 護盾大泡泡：中間幾乎透明，邊緣亮、帶一點彩虹色，像肥皂泡 */
function bubbleMaterial(THREE) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { time: { value: 0 }, fade: { value: 1 } },
    vertexShader: `varying vec3 vN; varying vec3 vV;
void main() { vec4 p = modelViewMatrix * vec4( position, 1.0 ); vN = normalize( normalMatrix * normal ); vV = normalize( -p.xyz ); gl_Position = projectionMatrix * p; }`,
    fragmentShader: `uniform float time; uniform float fade; varying vec3 vN; varying vec3 vV;
void main() {
  float f = pow( 1.0 - abs( dot( normalize( vN ), normalize( vV ) ) ), 2.0 );
  vec3 film = 0.6 + 0.4 * cos( 6.2831 * ( vec3( 0.0, 0.33, 0.67 ) + f * 1.4 + time * 0.15 ) );
  vec3 c = mix( vec3( 0.62, 0.88, 1.0 ), film, 0.55 ) + f * 0.35;
  gl_FragColor = vec4( c, ( 0.07 + 0.62 * f ) * fade );
}`,
  });
}

/** 把 2D 世界座標換成 3D：x 不變，2D 的 y 變成 3D 的 z */
export function to3d(x, y, h = 0) {
  return { x, y: h, z: y };
}

function makeLabel(THREE, text, color) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.font = 'bold 34px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
  const w = Math.min(248, ctx.measureText(text).width + 24);
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.beginPath();
  ctx.roundRect((256 - w) / 2, 8, w, 48, 12);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.fillRect((256 - w) / 2, 50, w, 6);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, fog: false, toneMapped: false }));
  sprite.scale.set(48, 12, 1);
  sprite.position.y = 34;
  // 每個鏡頭畫之前依距離調整大小：太近的不顯示（才不會擋住畫面），遠的維持看得清楚
  const world = new THREE.Vector3();
  sprite.onBeforeRender = (_r, _s, camera) => {
    sprite.getWorldPosition(world);
    sprite.scale.copy(labelScale(world.distanceTo(camera.position)));
  };
  return sprite;
}

/** 設定色調與陰影；電視跟手機共用 */
export function setupRenderer(THREE, renderer, track, quality = 'high') {
  const mood = MOOD[track.theme.deco] ?? MOOD.water;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = mood.exposure;
  // 會投影的東西都不會動，所以陰影只在第一幀算一次
  renderer.shadowMap.enabled = true;
  // three 0.188 已經把 PCFSoftShadowMap 拿掉了（設下去只會印一行警告然後退回 PCF），
  // 所以這裡就直接用 PCF。影子的邊緣改由 fitShadow 把取景縮小來處理
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
}

/** 這台電腦是不是沒有顯示卡（瀏覽器用 CPU 模擬），是的話全特效會慢到不能玩 */
export function isSoftwareRenderer(renderer) {
  return gpuKind(gpuName(renderer?.getContext?.())) === 'software';
}

/**
 * 自動降級的階梯：0 全開；1 關 SSR（連同角落陰影）；2 光束取樣和雲的步數減少；3 反鋸齒倍數減半；
 * 4 以後每一級解析度 ×0.85，最低 min
 * @param {number} level 等級
 * @param {number} max 最高解析度倍率
 * @param {number} [min] 最低解析度倍率
 */
export function effectLevel(level, max, min = 0.6) {
  const low = Math.min(min, max);
  return { ssr: level < 1, rays: level < 2 ? 1 : 0.5, clouds: level < 2 ? 1 : 0.6, msaa: level < 3 ? 1 : 0.5, ratio: Math.max(low, max * 0.85 ** Math.max(0, level - 3)) };
}

/** 最多可以降到第幾級（再降解析度也不會變） */
export function lowestLevel(max, min = 0.6) {
  let level = 3;
  while (effectLevel(level, max, min).ratio > Math.min(min, max) + 1e-9) level++;
  return level;
}

/** 為了 120 幀最多降到第幾級：解析度不低於螢幕的 1 倍、也不低於上限的六成；再往下降只為了守住 60 幀 */
export function softLevel(max, min = 0.6) {
  let level = 3;
  while (level < lowestLevel(max, min) && effectLevel(level + 1, max, min).ratio >= Math.max(1, max * 0.6)) level++;
  return level;
}

/** 開賽從哪一級開始：獨立顯示卡從最高開始；其他先關 SSR、降光束和反鋸齒，解析度不超過螢幕本身，避免開頭幾秒很卡 */
export function startLevel(kind, max, min = 0.6) {
  if (kind === 'discrete') return 0;
  let level = 3;
  while (effectLevel(level, max, min).ratio > 1 + 1e-9) level++;
  return level;
}

/**
 * 依最近一段時間的幀數決定等級（門檻跟著目標幀數走）：
 * 低於目標 92%（60 → 55 幀、120 → 110 幀）馬上降一級，慢得離譜（不到目標的 3.5 分之一）一次降三級；
 * 連續兩次都達到目標 97% 以上、而且離上次變動夠久才升一級。
 * 垂直同步時幀數只會是 60、30 這種跳階，達到目標時看不出還有沒有餘裕，所以升級是「試試看」：
 * 剛升級沒多久又變慢就退回，下次要等加倍的時間（最多 2 分鐘）才再試，不會來回跳
 * @param {{level:number, calm:number, since:number, wait:number, rose:boolean}} s 目前狀態
 * @param {number} ms 這段時間平均一幀幾毫秒
 * @param {number} top 最多降到第幾級
 * @param {number} [span] 這段時間幾秒
 * @param {number} [target] 目標幀數
 * @param {number} [soft] 降到這一級以後目標只剩 60 幀，畫面不會為了追 120 幀變糊
 */
export function tuneLevel(s, ms, top, span = 1.5, target = 60, soft = top) {
  const fps = 1000 / ms;
  const want = (level) => (level >= soft ? Math.min(60, target) : target);
  const next = { ...s, since: s.since + span };
  if (fps < want(s.level) * 0.92 && s.level < top) {
    if (s.rose && next.since <= 8) next.wait = Math.min(120, s.wait * 2);
    return { ...next, level: Math.min(top, s.level + (fps < want(s.level) / 3.5 ? 3 : 1)), since: 0, calm: 0, rose: false };
  }
  if (fps < want(Math.max(0, s.level - 1)) * 0.97) return { ...next, calm: 0 };
  next.calm = s.calm + 1;
  if (next.calm >= 2 && next.since >= s.wait && s.level > 0) return { ...next, level: s.level - 1, since: 0, calm: 0, rose: true };
  return next;
}

/**
 * 畫面最多畫到螢幕像素的幾倍。
 * 一般桌機的 devicePixelRatio 是 1，照著它畫就永遠只有 1 倍，鋸齒全靠 MSAA 撐。
 * 高畫質（有顯示卡、最多兩個人）改成至少 1.5 倍再縮到螢幕上（超取樣），
 * MSAA 處理不到的地方（高光、貼圖、樹葉的半透明邊）也會跟著乾淨；視網膜螢幕最多 2 倍。
 * 中、低畫質維持原本的做法，不超過螢幕本身的像素。
 * @param {'high'|'mid'|'low'} quality
 * @param {number} dpr window.devicePixelRatio
 */
export function maxPixelRatio(quality, dpr = 1) {
  const d = dpr > 0 ? dpr : 1;
  return quality === 'high' ? Math.min(2, Math.max(1.5, d)) : Math.min(1.5, d);
}

/**
 * 每 1.5 秒看一次幀數，等級變了就呼叫 apply(解析度倍率, 特效設定)
 * effects = false（手機）時只調解析度；true（電視後製）時照 effectLevel 的順序降
 * @param {number} max 最高解析度倍率
 * @param {(ratio:number, fx:object)=>void} apply
 * @param {{effects?:boolean, min?:number, start?:number, target?:number|(()=>number)}} [o]
 *   min 最低解析度倍率、start 開始的等級、target 目標幀數（可以給函式，螢幕更新率量出來以後會變）
 */
export function createResolutionTuner(max, apply, { effects = false, min = 0.6, start = 0, target = 60 } = {}) {
  const skip = effects ? 0 : 3;
  const top = lowestLevel(max, min) - skip;
  const soft = softLevel(max, min) - skip;
  let state = { level: Math.min(top, start), calm: 0, since: 0, wait: 6, rose: false };
  let time = 0;
  let frames = 0;
  let last = 0;
  const now = () => effectLevel(state.level + skip, max, min);
  return {
    get ratio() {
      return now().ratio;
    },
    get level() {
      return state.level;
    },
    /** 最多可以降到第幾級 */
    top,
    /** 目前的特效設定（同 apply 的第二個參數） */
    get fx() {
      return now();
    },
    get target() {
      return typeof target === 'function' ? target() : target;
    },
    /** dt 是真正經過的秒數（不要截斷，不然越慢反而降得越慢） */
    frame(dt) {
      // 切換分頁回來那種單獨一次的停頓不算慢
      const pause = dt > 0.5 && last < 0.25;
      last = dt;
      if (pause) return;
      time += dt;
      frames++;
      if (time < 1.5) return;
      const before = state.level;
      state = tuneLevel(state, (time / frames) * 1000, top, time, this.target, soft);
      time = 0;
      frames = 0;
      if (state.level !== before) apply(now().ratio, now());
    },
  };
}

/**
 * 建立整個賽道場景
 * @param {any} THREE
 * @param {object} o
 * @param {any} o.track
 * @param {Array<{id:number,name:string,color:string}>} o.players 所有車（含電腦）
 * @param {'high'|'mid'|'low'} [o.quality] 見 scenery.js 的 QUALITY
 */
export function createKartScene(THREE, { track, players, quality = 'high', items = itemSet(THREE, quality) }) {
  const scene = new THREE.Scene();
  const map = buildScenery(THREE, track, quality);
  const { mood } = map;
  scene.background = new THREE.Color(mood.horizon);
  scene.environment = map.environment;
  scene.environmentIntensity = 0.45;
  scene.fog = new THREE.Fog(mood.horizon, ...mood.fog);
  scene.add(map.sky, map.hemi, map.sunLight, map.sunLight.target, map.group);
  map.update(0);
  // 比賽中太陽慢慢移動，天色、霧、影子跟著變
  // focus 是每一台車的位置，給影子取景用。karts 一定要宣告在 createDaylight 之前，
  // 因為 createDaylight 建構時就會跑一次 apply(0)，那時就會讀到它
  const karts = new Map();
  const daylight = createDaylight(THREE, { scene, map, deco: track.theme.deco, quality, focus: () => [...karts.values()].map((m) => m.position) });
  // 霓虹城市的路面是夜晚微濕的柏油：標記成會反射（只有 high 的後製看得到）
  // 照片柏油版會自己逐像素決定反射強度（積水最強），只有退回程式貼圖時才用固定值
  const road = track.theme.deco === 'neon' && scene.getObjectByName('asphalt');
  if (road && !road.material.userData.wetRoad) markReflective(road.material, 0.38);
  const kartShadow = softSpot(THREE, 64, true);
  const groundAt = (x, y, z) => surfaceHeight(track, x, y, z);
  /** 沒有附高度的東西就用地面高度 */
  const heightOf = (o) => o.z ?? groundAt(o.x, o.y);

  // 道具：道具箱、能量晶片、香蕉皮、烏龜殼、暈眩星星都用 InstancedMesh，一種材質一個繪圖呼叫
  const dummy = new THREE.Object3D();
  const tmp = new THREE.Vector3();
  const X_AXIS = new THREE.Vector3(1, 0, 0);
  if (!items) console.error('道具模型（models/items.bin）沒載到：道具改畫成平面圖示，比賽照常進行');
  const layers = {
    // 道具箱的光暈另外一層，排在道具箱前面：同樣是半透明，先畫才會在玻璃後面
    boxHalo: itemLayer(THREE, scene, items, ['box-halo'], 'item-box-halo', { dummy }),
    boxes: itemLayer(THREE, scene, items, ['box-trim', 'box'], 'item-boxes', { art: 'box', size: 35, shadow: true, dummy }),
    coins: itemLayer(THREE, scene, items, ['coin'], 'coins', { art: 'coin', size: 17, dummy }),
    flyCoins: itemLayer(THREE, scene, items, ['coin'], 'fly-coin', { art: 'coin', size: 17, dummy }),
    banana: itemLayer(THREE, scene, items, ['banana'], 'trap-banana', { art: 'banana', size: 26, shadow: true, dummy }),
    turtle: itemLayer(THREE, scene, items, ['turtle'], 'fly-turtle', { art: 'turtle', size: 26, shadow: true, dummy }),
    stars: itemLayer(THREE, scene, items, ['star'], 'dizzy-stars', { size: 7, dummy }),
  };
  const baseCache = new Map();
  /** 道具箱、晶片的地面高度只算一次（手機每個快照都是新物件，用座標當鍵） */
  const baseOf = (o) => {
    const key = `${o.x}|${o.y}|${o.z ?? ''}`;
    if (!baseCache.has(key)) baseCache.set(key, heightOf(o));
    return baseCache.get(key);
  };
  // 震波鼓的光圈：每圈自己一份材質，才能各自淡出；半徑最後等於真正的作用範圍 drumRange
  const ringGeo = new THREE.RingGeometry(0.9, 1, 64);
  const rings = [];
  const waveStart = new Map();
  // 磁力繩：晶片被吸過來時，從晶片到磁鐵拉一條淡藍色的光線（全部一個繪圖呼叫）
  const pullMax = 64;
  const pullGeo = new THREE.BufferGeometry();
  pullGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pullMax * 6), 3));
  const pullLines = new THREE.LineSegments(pullGeo, new THREE.LineBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.65, depthWrite: false }));
  pullLines.name = 'magnet-pull';
  pullLines.frustumCulled = false;
  scene.add(pullLines);
  const holders = new Map();
  const usedAt = new Map();
  const shieldAt = new Map();
  const bubbleMat = bubbleMaterial(THREE);
  // 丟出去的東西各自從什麼時候開始算（手機的快照只送整數格，用這個接成連續的動畫）；不見的龜殼另外留一份畫完翻滾彈開
  const born = new Map();
  const bornSeen = new Set();
  let shellsBefore = [];
  let ghosts = [];
  let lastTime = null;
  // 食人花：一台車一株，用到才建；記下出現、收起來的時間與正在咬的那一口從什麼時候開始
  const plants = new Map();
  // 人偶手上的鼓棒：沿 +x 長 1（依手到鼓面的距離拉長），前端較粗的鼓槌；所有車共用
  const stickGeo = new THREE.CylinderGeometry(0.42, 0.2, 1, 7).translate(0, 0.5, 0).rotateZ(-Math.PI / 2);
  const stickMat = new THREE.MeshStandardMaterial({ color: 0x9c3424, roughness: 0.4 });

  // 卡丁車
  for (const p of players) {
    const mesh = buildKart(THREE, { color: p.color, loadout: cleanLoadout(p.loadout), quality, shadowMap: kartShadow });
    const label = makeLabel(THREE, p.name, p.color);
    if (label) {
      label.position.y = (mesh.userData.height ?? 26) + 9;
      mesh.add(label);
    }
    mesh.userData.label = label;
    scene.add(mesh);
    karts.set(p.id, mesh);
  }

  const kartFx = createKartFx(THREE, {
    quality, deco: track.theme.deco, players, sun: map.sun, sunColor: mood.sunColor, ambient: mood.skyLight, sunPower: mood.sunPower, ambientPower: mood.ambient, groundAt,
  });
  scene.add(kartFx.group);
  const placeOf = (id) => karts.get(id)?.position;

  /**
   * 把鼓棒的兩個朝向算好（都記在 arm 骨頭的座標裡，手臂怎麼轉棒子就跟著轉）：
   * up 是手放在方向盤時棒子往上微微朝前、朝外豎著（不穿過頭），aim 是手擺成 DRUM_HIT 時從拳頭指到鼓面上的落點；
   * 長度固定是拳頭到落點的距離加上握在手裡的那一截，之後 fitSticks 依手舉起的程度在兩個朝向之間轉
   */
  function aimSticks(mesh, pilot, sticks) {
    const arms = [pilot.armR, pilot.armL];
    const parts = [...arms, pilot.bones.body];
    const saved = parts.map((b) => b.rotation.clone());
    const inv = new THREE.Matrix4();
    const toArm = (arm, world) => world.transformDirection(inv.copy(arm.matrixWorld).invert());
    // 放在方向盤的休息姿勢：算 up
    parts.forEach((b) => b.rotation.set(0, 0, 0));
    mesh.updateWorldMatrix(true, true);
    sticks.forEach((stick, i) => {
      const up = new THREE.Vector3(STICK_UP[0], STICK_UP[1], STICK_UP[2] * (i ? -1 : 1)).transformDirection(mesh.matrixWorld);
      stick.userData.up = new THREE.Quaternion().setFromUnitVectors(X_AXIS, toArm(arms[i], up));
    });
    // DRUM_HIT 姿勢：算 aim 與長度
    pilot.bones.body.rotation.set(...DRUM_HIT.body.slice(0, 3));
    arms.forEach((arm, i) => arm.rotation.set(...DRUM_HIT[i ? 'armL' : 'armR'].slice(0, 3))); // 第四個數字是拉長，不是 Euler 的順序
    mesh.updateWorldMatrix(true, true);
    sticks.forEach((stick, i) => {
      const arm = arms[i];
      const hand = i ? pilot.handL : pilot.handR;
      const aim = new THREE.Vector3(DRUM_HIT_AT[0], DRUM_HIT_Y, DRUM_HIT_AT[1] * (i ? -1 : 1));
      const dir = arm.worldToLocal(mesh.localToWorld(aim)).sub(hand);
      const len = dir.length();
      dir.divideScalar(len);
      stick.userData.aim = new THREE.Quaternion().setFromUnitVectors(X_AXIS, dir);
      stick.userData.hand = hand.clone();
      stick.userData.full = len + STICK_GRIP;
      stick.quaternion.copy(stick.userData.aim);
      stick.position.copy(hand).addScaledVector(dir, -STICK_GRIP);
      stick.scale.set(stick.userData.full, 1, 1);
    });
    parts.forEach((b, i) => b.rotation.copy(saved[i]));
    mesh.updateWorldMatrix(true, true);
  }

  /**
   * 鼓棒每一幀的樣子（要在 animatePilot 之後呼叫，才吃得到這一幀的手臂角度）：鼓棒的顯示與否、朝向、粗細都歸這裡管，
   * heldItems 只管鼓（h.drum）。棒子保持原長：手放低時朝上豎著，手舉起來（手臂繞 z 從 0 到 DRUM_HIT 的角度）慢慢轉向前，
   * 舉到 DRUM_HIT 時剛好指到鼓面；只有人偶正在做敲鼓動作時才有，動作最前面與最後面 STICK_FADE 秒內由細變粗、由粗變細
   */
  function fitSticks(k, mesh, u, time) {
    const h = holders.get(k.id);
    if (!h || !u.pilot) return;
    const act = pilotActionTime(mesh, time);
    const on = h.drum.visible && act?.name === 'drum';
    const fade = on ? Math.max(0, Math.min(1, act.t / STICK_FADE, (PILOT_ACTIONS.drum.time - act.t) / STICK_FADE)) : 0;
    h.hands.forEach((stick, i) => {
      stick.visible = fade > 0.01;
      if (!stick.visible) return;
      const raise = Math.max(0, Math.min(1, (i ? u.pilot.armL : u.pilot.armR).rotation.z / DRUM_HIT.armR[2]));
      const { up, aim, hand, full } = stick.userData;
      stick.quaternion.slerpQuaternions(up, aim, raise * raise * (3 - 2 * raise));
      stick.position.copy(hand).addScaledVector(tmp.copy(X_AXIS).applyQuaternion(stick.quaternion), -STICK_GRIP);
      stick.scale.set(full, fade, fade);
    });
  }

  /** 拿在角色手邊的道具（一台車一份，用到才建）：火箭、磁力繩、震波鼓加鼓棒、泡泡瓶 */
  function holderOf(mesh, id) {
    if (holders.has(id)) return holders.get(id);
    const add = (part, name, at, scale) => {
      const g = itemMesh(THREE, items[part], name);
      g.position.set(...at);
      g.scale.setScalar(scale);
      g.visible = false;
      mesh.add(g);
      return g;
    };
    // 火箭綁在車尾上方，鼻錐朝前，噴口朝後噴火
    const rocket = add('rocket', 'held-rocket', [-27, 22, 0], 0.85);
    const fire = new THREE.Group();
    fire.name = 'rocket-fire';
    for (const [r, l, color] of [[3.4, 16, 0xff7a1a], [2, 10, 0xfff0a0]]) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(r, l, 12, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      cone.rotation.z = Math.PI / 2;
      cone.position.x = -13.7 - l / 2;
      fire.add(cone);
    }
    rocket.add(fire);
    // 磁力繩舉在頭上、開口朝車頭；前面有一圈圈往外擴的吸力波
    const magnet = add('magnet', 'held-magnet', [13, 25, 0], 0.6);
    magnet.userData.size = 0.6;
    const pulses = [0, 1, 2].map(() => {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 32), new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
      ring.rotation.y = Math.PI / 2;
      ring.position.set(18, 10, 0);
      magnet.add(ring);
      return ring;
    });
    // 震波鼓在車頭上方，鼓棒另外一組，敲的時候上下擺
    const drum = add('drum', 'held-drum', [10, 20, 0], 0.72);
    // Blender 人偶：磁力繩握在右手拳頭上（手舉起來時跟著走），鼓放在方向盤前、車頭上，不擋臉也不擋路
    const pilot = mesh.userData.pilot;
    if (pilot) {
      pilot.armR.add(magnet);
      magnet.position.copy(pilot.handR).add(new THREE.Vector3(0.6, 2.4, 0));
      magnet.userData.size = 0.34;
      drum.position.set(DRUM_AT[0], DRUM_AT[1], 0);
      drum.scale.setScalar(DRUM_SCALE);
    }
    const sticks = itemMesh(THREE, items.drumsticks, 'held-drumsticks');
    drum.add(sticks);
    // 人偶雙手各握一根鼓棒（掛在手臂骨頭上跟著揮），鼓上那一組就不畫；
    // 鼓棒方向是「手擺成 DRUM_HIT 姿勢時，棒頭剛好落在鼓面上」，所以動作演到敲下去的那一格，棒頭就真的碰到鼓
    const hands = pilot ? [[pilot.armR, pilot.handR, 1], [pilot.armL, pilot.handL, -1]].map(([arm, hand, side]) => {
      const stick = new THREE.Mesh(stickGeo, stickMat);
      stick.name = side > 0 ? 'held-stick-r' : 'held-stick-l';
      stick.visible = false;
      arm.add(stick);
      return stick;
    }) : [];
    if (pilot) aimSticks(mesh, pilot, hands);
    if (pilot) sticks.visible = false;
    // 泡泡瓶：開護盾那一下在手邊冒出來
    const bottle = add('shield', 'held-shield', [4, 26, 13], 0.8);
    const h = { rocket, fire, magnet, pulses, drum, sticks, hands, bottle };
    holders.set(id, h);
    return h;
  }

  function heldItems(k, mesh, u, time) {
    // 護盾：車子外罩一個半透明大泡泡（每台自己一份材質，才能各自淡入淡出）；一開始脹開，最後 0.7 秒閃爍提示，最後 popOut 秒變大淡出
    if (!u.shield.material.uniforms) {
      u.shield.material = bubbleMat.clone();
      u.shield.renderOrder = 3;
    }
    if (k.shield && !shieldAt.has(k.id)) shieldAt.set(k.id, time);
    if (!k.shield) shieldAt.delete(k.id);
    const shieldAge = k.shield ? time - shieldAt.get(k.id) : 0;
    const left = CONFIG.shieldTime - shieldAge;
    const fadeOut = Math.max(0, Math.min(1, left / THROW.popOut));
    const blink = left < 0.7 && left > THROW.popOut ? 0.6 + 0.4 * Math.cos(time * 22) : 1;
    u.shield.visible = !!k.shield && fadeOut > 0;
    const grow = Math.min(1, shieldAge / THROW.popIn);
    const swell = 0.6 + 0.4 * (1 - (1 - grow) ** 3) + (1 - fadeOut) * 0.15;
    u.shield.scale.set(1.3 * swell, 0.95 * swell, 1.05 * swell);
    u.shield.material.uniforms.time.value = time;
    u.shield.material.uniforms.fade.value = fadeOut * blink * Math.min(1, grow * 2);
    if (k.wave && !waveStart.has(k.id)) waveStart.set(k.id, time);
    if (!items) return;
    const use = usedAt.get(k.id);
    if (use && use.at == null) use.at = time;
    // 火箭：用了之後一直到衝刺結束（剛用的 0.3 秒內快照可能還沒有加速旗標）
    if (use && (use.item !== 'rocket' || (!k.boost && time - use.at > 0.3))) usedAt.delete(k.id);
    const rocketOn = usedAt.get(k.id)?.item === 'rocket' || !!k.rocket; // 手機靠快照裡的火箭旗標
    const act = pilotActionTime(mesh, time);
    const drumOn = !!k.wave || act?.name === 'drum';
    const bottleOn = !!k.shield && shieldAge < 0.9;
    if (!rocketOn && !k.magnet && !drumOn && !bottleOn && !holders.has(k.id)) return;
    const h = holderOf(mesh, k.id);
    // 火箭：綁上去時彈出來，衝刺結束後火焰變小、火箭縮小 popOut 秒才收掉
    if (rocketOn && h.rocketOn == null) h.rocketOn = time;
    if (rocketOn) h.rocketOff = null;
    else if (h.rocketOn != null) {
      h.rocketOff ??= time;
      if (time - h.rocketOff >= THROW.popOut) h.rocketOn = h.rocketOff = null;
    }
    h.rocket.visible = h.rocketOn != null;
    if (h.rocket.visible) {
      const out = h.rocketOff == null ? 1 : 1 - (time - h.rocketOff) / THROW.popOut;
      h.rocket.scale.setScalar(0.85 * popScale(time - h.rocketOn, out));
      h.fire.scale.set((0.8 + Math.sin(time * 47) * 0.2 + Math.sin(time * 29) * 0.1) * out * out, out, out);
    }
    // 磁力繩：拿出來時彈出來，最後 popOut 秒縮小收起來（剩下的時間快照裡有，手機也一樣）
    h.magnet.visible = !!k.magnet;
    if (k.magnet) h.magnet.scale.setScalar(h.magnet.userData.size * popScale(CONFIG.magnetTime - k.magnetTime, k.magnetTime / THROW.popOut));
    const pilot = u.pilot;
    if (pilot) pilot.pose = k.magnet ? 'magnet' : drumOn ? 'drum' : null;
    if (k.magnet) {
      // 握在舉起的手上時抵銷手臂的角度，開口一樣朝車頭
      h.magnet.rotation.z = Math.sin(time * 5) * 0.08 - (pilot && h.magnet.parent === pilot.armR ? pilot.lift : 0);
      h.pulses.forEach((ring, i) => {
        const p = (time * 1.6 + i / 3) % 1;
        ring.position.x = 16 + p * 26;
        ring.scale.setScalar(4 + p * 14);
        ring.material.opacity = 0.65 * (1 - p);
      });
    }
    h.drum.visible = drumOn;
    // 鼓棒的顯示、朝向與粗細等人偶動作算完再由 fitSticks 決定（這裡只管鼓）
    if (drumOn && u.pilot) {
      // 鼓棒落下的那一刻鼓面往下一沉再彈回來；鼓拿出來時彈出來，震波快結束時縮小收起來
      const since = act?.name === 'drum' ? Math.min(...DRUM_HITS.map((t) => (act.t >= t ? act.t - t : Infinity))) : Infinity;
      const shake = Number.isFinite(since) ? Math.exp(-since * 16) * Math.cos(since * 60) : 0;
      const waveAge = time - (waveStart.get(k.id) ?? time);
      const size = DRUM_SCALE * popScale(act?.name === 'drum' ? act.t : waveAge, k.wave ? (CONFIG.waveTime - waveAge) / THROW.popOut : 1);
      h.drum.scale.set(size * (1 + shake * 0.06), size * (1 - shake * 0.1), size * (1 + shake * 0.06));
    } else if (drumOn) {
      // 一次震波敲兩下：鼓棒抬起、落下
      const hit = Math.abs(Math.sin(time * 13));
      h.sticks.position.y = hit * 4;
      h.sticks.rotation.z = -0.25 + hit * 0.35;
      h.drum.scale.setScalar((u.pilot ? 0.4 : 0.72) * (1 + (1 - hit) * 0.05));
    }
    h.bottle.visible = bottleOn;
    if (bottleOn) {
      const pop = Math.min(1, shieldAge / 0.15) * (shieldAge > 0.7 ? Math.max(0, (0.9 - shieldAge) / 0.2) : 1);
      h.bottle.scale.setScalar(0.8 * pop);
      h.bottle.rotation.y = shieldAge * 4;
    }
  }

  /**
   * 食人花（一台車一株，用到才建）：出場長出來、搖擺開合、頭轉向最近的對手、咬人時脖子伸到對方車上；
   * 收起來（時間到、被打暈）時枯萎縮小。手機靠快照裡的食人花資料，咬的那一口從收到的秒數接著往下數
   */
  function plantOn(k, mesh, time, all) {
    let pl = plants.get(k.id);
    if (!items || (!k.flytrap && !pl?.state)) return;
    if (!pl) {
      const fx = createFlytrap(THREE, items);
      const holder = new THREE.Group();
      holder.name = 'flytrap-holder';
      holder.position.set(...FLYTRAP_AT);
      holder.scale.setScalar(FLYTRAP_SCALE);
      holder.add(fx.group);
      mesh.add(holder);
      pl = { fx, state: null, biteStart: 0, popped: null };
      plants.set(k.id, pl);
    }
    if (k.flytrap && (!pl.state || pl.state.end != null)) pl.state = { start: time, end: null, bite: null };
    if (!k.flytrap && pl.state.end == null) pl.state.end = time;
    if (pl.state.end != null && time - pl.state.end > FLYTRAP_LOOK.wilt) {
      pl.state = null;
      pl.fx.group.visible = false;
      return;
    }
    const b = k.flytrap?.bite;
    if (b && (!pl.state.bite || pl.state.bite.target !== b.target || Math.abs(time - b.t - pl.biteStart) > 0.25)) pl.biteStart = time - b.t;
    pl.state.bite = b ? { target: b.target, t: time - pl.biteStart, result: b.result } : null;
    const pose = flytrapPose(pl.state, time);
    const g = pl.fx.group;
    g.updateWorldMatrix(true, false);
    const victim = b && karts.get(b.target);
    const target = victim ? g.worldToLocal(tmp.copy(victim.position).setY(victim.position.y + 13)).clone() : null;
    // 咬到的那一刻在對方車上冒小火花與葉屑（每一口只冒一次）
    if (b?.result === 'bite' && pl.popped !== pl.biteStart && victim) {
      pl.popped = pl.biteStart;
      kartFx.pop('bite', [victim.position.x, victim.position.y + 14, victim.position.z]);
    }
    // 頭轉向最近的對手（沒完賽的別台車，三倍咬人範圍內）
    let look = null;
    let best = (CONFIG.flytrapRange * 3) ** 2;
    for (const o of all) {
      const m = karts.get(o.id);
      if (o.id === k.id || o.finished || !m) continue;
      const d = (o.x - k.x) ** 2 + (o.y - k.y) ** 2;
      if (d < best) {
        best = d;
        look = m.position;
      }
    }
    pl.fx.pose(pose, time, { target, look: look && g.worldToLocal(tmp.copy(look)) });
  }

  return {
    scene,
    karts,
    /** 把影子取景縮到這些世界座標附近（截圖工具用；比賽中由 daylight 自己呼叫） */
    fitShadow: (points) => map.fitShadow(points),
    sky: map.sky,
    daylight,
    fx: kartFx,
    groundAt,
    /** 標籤顯示在哪些 layer：分割畫面時，自己畫面裡不顯示自己的名字 */
    setLabelLayers(slotOf) {
      for (const [id, mesh] of karts) {
        const label = mesh.userData.label;
        if (!label) continue;
        label.layers.disableAll();
        for (let s = 0; s < 31; s++) {
          if (slotOf.get(id) !== s) label.layers.enable(s + 1);
        }
      }
    },
    /** 手機省效能：離自己太遠的車不畫名牌和影子 */
    hideFar(x, y, range) {
      for (const mesh of karts.values()) {
        const near = Math.hypot(mesh.position.x - x, mesh.position.z - y) < range;
        mesh.userData.shadow.visible = near;
        if (mesh.userData.label && !mesh.userData.label.userData.off) mesh.userData.label.visible = near;
      }
    },
    /** 有人用了道具（主畫面由比賽事件呼叫；手機只靠快照，看不到火箭） */
    used(id, item) {
      usedAt.set(id, { item, at: null }); // 時間在下一次 update 用場景時間補上
      if (ITEM_ACTIONS.has(item)) startPilotAction(karts.get(id), item);
    },
    /** 讓人偶做一個動作（例如拿到道具時 'got'）；沒有人偶或暈眩中就不做 */
    act(id, name) {
      return startPilotAction(karts.get(id), name);
    },
    /** 道具模型沒載到時是 true（改畫平面圖示） */
    itemsMissing: !items,
    /** 各種道具的複製層（測試與截圖工具用） */
    itemLayers: layers,
    hideLabel(id) {
      const label = karts.get(id)?.userData.label;
      if (!label) return;
      label.visible = false;
      label.userData.off = true;
    },
    /** 依照目前狀態更新所有物件位置 */
    update(view, time) {
      map.update(time);
      daylight.update(time);
      // 道具箱：浮在路面上方慢慢轉，看得到六面的問號；被吃掉的不畫
      const boxAt = (b, i) => {
        if (!b.active) return false;
        dummy.position.set(b.x, baseOf(b) + BOX_LIFT + Math.sin(time * 2 + i) * 1.5, b.y);
        dummy.rotation.set(Math.sin(time * 0.7 + i) * 0.16, time * 0.55 + i * 0.9, Math.cos(time * 0.6 + i) * 0.16);
        dummy.scale.setScalar(BOX_SCALE);
        return true;
      };
      layers.boxHalo.set(view.boxes, boxAt);
      layers.boxes.set(view.boxes, boxAt);
      // 能量晶片：直立旋轉
      layers.coins.set(view.coins ?? [], (c, i) => {
        if (!c.active) return false;
        dummy.position.set(c.x, baseOf(c) + 12 + Math.sin(time * 3 + i) * 1.5, c.y);
        dummy.rotation.set(0, time * 2.6 + i * 0.4, 0);
        dummy.scale.setScalar(1);
        return true;
      });
      // 被磁力繩吸過去的晶片：用飛行中的位置畫，轉得比較快
      const flying = view.flyCoins ?? [];
      layers.flyCoins.set(flying, (c, i) => {
        dummy.position.set(c.x, heightOf(c) + 12, c.y);
        dummy.rotation.set(0, time * 9 + i, 0);
        dummy.scale.setScalar(0.9);
        return true;
      });
      const dt = lastTime == null ? 0 : Math.max(0, Math.min(0.1, time - lastTime));
      lastTime = time;
      /** 丟出去的東西從什麼時候開始算：主畫面每幀都有 age；手機的 age 只在快照裡、一秒 30 次，所以記下出手的時間自己往下數 */
      const ageOf = (key, age) => {
        bornSeen.add(key);
        const b = born.get(key);
        if (b == null || (age != null && Math.abs(time - age - b) > 0.25)) born.set(key, age == null ? -Infinity : time - age);
        return time - born.get(key);
      };
      /** 人偶的拳頭（有在做這個丟的動作才算），沒有就從車尾上方丟出去 */
      const handOf = (owner, action, out) => {
        const mesh = karts.get(owner);
        const p = mesh?.userData.pilot;
        if (p && pilotActionTime(mesh, time)?.name === action) return out.copy(p.handR).applyMatrix4(p.armR.matrixWorld);
        return mesh ? mesh.localToWorld(out.set(-14, 20, 0)) : null;
      };
      const from = new THREE.Vector3();
      const to = new THREE.Vector3();
      // 香蕉皮：人偶往後拋時從手上飛出去，走弧線落到路面（落地時間是 trapLand），輕輕彈一下再停好；方向依位置固定
      const traps = view.traps.filter((t) => (t.kind ?? 'banana') === 'banana');
      layers.banana.set(traps, (t) => {
        const yaw = (t.x * 12.9898 + t.y * 78.233) % TAU_;
        const age = ageOf(`b${t.x}|${t.y}`, t.age);
        to.set(t.x, heightOf(t) + 0.3, t.y);
        dummy.position.copy(to);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.setScalar(1);
        if (age < BANANA_RELEASE) return false;
        // 不知道是誰丟的（手機剛好在落地那一刻才收到）就直接畫在落點
        if (age < CONFIG.trapLand && handOf(t.owner, 'banana', from)) {
          const f = (age - BANANA_RELEASE) / (CONFIG.trapLand - BANANA_RELEASE);
          arcTo(dummy.position, from, to, f, THROW.bananaArc);
          dummy.rotation.set((1 - f) * 7, yaw + (1 - f) * 4, (1 - f) * 3);
          dummy.scale.setScalar(0.5 + 0.5 * f);
        } else {
          const g = Math.max(0, age - CONFIG.trapLand) / THROW.bananaBounce;
          if (g < 1) {
            dummy.position.y += Math.sin(Math.PI * g) * 2.4 * (1 - g);
            dummy.scale.set(1 + 0.12 * Math.sin(Math.PI * g * 2) * (1 - g), 1 - 0.18 * Math.sin(Math.PI * g * 2) * (1 - g), 1);
          }
        }
        return true;
      });
      // 烏龜殼：從人偶手上甩出去，短短一段弧線落到路面，再一邊轉一邊滑行（後面揚起小塵）；
      // 不見的時候（打中人、過了第一名）在最後的位置翻滾彈開、縮小 shellGone 秒（只是畫面，規則裡早就沒了）
      const shells = view.orbs.filter((o) => (o.kind ?? 'turtle') === 'turtle');
      const now = shells.map((o) => ({ x: o.x, y: o.y, z: heightOf(o) + 0.5, knock: o.knock != null }));
      for (const b of shellsBefore) {
        if (b.knock || now.some((o) => (o.x - b.x) ** 2 + (o.y - b.y) ** 2 < 70 * 70)) continue;
        ghosts.push({ ...b, ghost: time, spin: Math.random() * TAU_ });
      }
      shellsBefore = now;
      ghosts = ghosts.filter((g) => time - g.ghost < THROW.shellGone);
      layers.turtle.set([...shells, ...ghosts], (o, i) => {
        if (o.ghost != null) {
          const f = (time - o.ghost) / THROW.shellGone;
          dummy.position.set(o.x + Math.cos(o.spin) * 14 * f, o.z + 26 * f - 22 * f * f, o.y + Math.sin(o.spin) * 14 * f);
          dummy.rotation.set(f * 9, o.spin + f * 6, f * 5);
          dummy.scale.setScalar(TURTLE_SCALE * (1 - f * f));
          return true;
        }
        dummy.position.set(o.x, heightOf(o) + 0.5, o.y);
        if (o.knock != null) {
          // 被震波鼓彈開：規則裡已經往外飛、往上拋（高度在 z 裡），這裡加上翻滾，越飛越小直到消失
          const f = Math.min(1, o.knock / CONFIG.knockTime);
          dummy.rotation.set(o.knock * 15, time * 11 + i * 2.1, o.knock * 9);
          dummy.scale.setScalar(TURTLE_SCALE * (1 - f * f));
          return true;
        }
        dummy.rotation.set(0, time * 11 + i * 2.1, 0);
        dummy.scale.setScalar(TURTLE_SCALE);
        const age = o.age == null ? Infinity : ageOf(`t${o.owner}`, o.age);
        if (age < TURTLE_RELEASE + THROW.turtleFly) {
          // 剛丟出：等人偶的手甩過身體前方才出現，從拳頭飛一段弧線到真正的位置（拿在手上時小小的，落地變成路上的大小）
          if (age < TURTLE_RELEASE) return false;
          if (handOf(o.owner, 'turtle', from)) {
            const f = (age - TURTLE_RELEASE) / THROW.turtleFly;
            arcTo(dummy.position, from, to.copy(dummy.position), f * f * (3 - 2 * f), THROW.turtleArc);
            dummy.scale.setScalar(TURTLE_SCALE * (0.3 + 0.7 * f));
          }
        } else if (Math.random() < dt * THROW.dust) kartFx.pop('dust', [o.x, dummy.position.y, o.y]);
        return true;
      });
      for (const key of born.keys()) if (!bornSeen.has(key)) born.delete(key);
      bornSeen.clear();

      const waves = [];
      for (const k of view.karts) {
        const mesh = karts.get(k.id);
        if (!mesh) continue;
        const u = mesh.userData;
        const base = heightOf(k);
        // 這一幀跟上一幀隔了多久（傾斜、抬頭的平滑要跟著真正的時間走，幀數變高也不會變快）
        const step = Math.max(1 / 240, Math.min(0.1, time - (u.time ?? time - 1 / 60)));
        const lift = rampLift(track, k.x, k.y, base);
        const cos = Math.cos(k.angle);
        const sin = Math.sin(k.angle);
        // 車頭跟著坡度抬起；飛在空中時保持水平
        const rise = k.hop > 0 ? 0 : groundAt(k.x + cos * 14, k.y + sin * 14, base) - groundAt(k.x - cos * 14, k.y - sin * 14, base) + (lift > 0 ? 5 : 0);
        const pitch = Math.atan2(Math.max(-16, Math.min(16, rise)), 28);
        u.pitch = (u.pitch ?? pitch) + (pitch - (u.pitch ?? pitch)) * ease(17, step);
        mesh.position.set(k.x, base + lift + (k.hop || 0), k.y);
        mesh.rotation.set(0, -k.angle, u.pitch, 'YXZ');
        u.shadow.position.y = 1 - (k.hop || 0);
        u.body.rotation.y = -(k.spinAngle || 0);
        u.body.position.y = k.spinAngle ? Math.abs(Math.sin(k.spinAngle * 0.5)) * 6 : 0;
        animateFlame(mesh, !!k.boost, BOOST_POWER[k.boostKind] ?? 1, time);
        // 轉彎時車身往外傾，甩尾更明顯
        let swing = k.angle - (u.angle ?? k.angle);
        swing = Math.atan2(Math.sin(swing), Math.cos(swing)) / step;
        u.angle = k.angle;
        u.time = time;
        const tilt = Math.max(-0.2, Math.min(0.2, swing * (k.drift >= 0 ? 0.075 : 0.05)));
        u.tilt = (u.tilt ?? 0) + (tilt - (u.tilt ?? 0)) * ease(9.75, step);
        u.body.rotation.x = k.spinAngle ? 0 : u.tilt;
        // 快照裡看得出來的事：完賽歡呼、開護盾、敲鼓、火箭（主畫面另外由 used() 觸發，重複的不會重來）
        if (u.pilot) {
          const was = u.flags ?? {};
          if (k.finished && !was.finished) startPilotAction(mesh, 'cheer', time);
          else if (k.shield && !was.shield) startPilotAction(mesh, 'shield', time);
          else if (k.wave && !was.wave) startPilotAction(mesh, 'drum', time);
          else if (k.rocket && !was.rocket) startPilotAction(mesh, 'rocket', time);
          else if (k.act && k.act !== was.act) startPilotAction(mesh, k.act, time); // 手機快照的丟龜殼、丟香蕉皮、拿到道具
          u.flags = { finished: !!k.finished, shield: !!k.shield, wave: !!k.wave, rocket: !!k.rocket, act: k.act ?? null };
        }
        heldItems(k, mesh, u, time);
        plantOn(k, mesh, time, view.karts);
        // 四輪滾動、前輪轉向：有方向盤角度就用，手機快照沒有就用轉向速度推估
        rollWheels(mesh, k.speed || 0, k.wheel ?? swing * 0.4, time);
        // 人偶：頭跟著方向盤轉、暈眩時換螺旋眼並搖頭（沒有 Blender 人偶的角色不做事）
        animatePilot(mesh, !!(k.stun || k.spinAngle), time);
        fitSticks(k, mesh, u, time);
        if (k.wave) waves.push([mesh, k.id, 0], [mesh, k.id, 1]); // 敲兩下，一下一圈
        u.paint.transparent = !k.connected;
        u.paint.opacity = k.connected ? 1 : 0.45;
      }

      kartFx.setLight(daylight.mood);
      kartFx.update(view.karts, placeOf, time);

      // 暈眩：頭上繞一圈星星（不跟著車身打轉）
      const dizzy = view.karts.filter((k) => (k.stun || k.spinAngle) && karts.has(k.id));
      const starList = dizzy.flatMap((k) => [0, 1, 2, 3, 4].map((j) => [k, j]));
      layers.stars.set(starList, ([k, j]) => {
        const at = karts.get(k.id).position;
        const a = time * 4.2 + (j / 5) * Math.PI * 2;
        dummy.position.set(at.x + Math.cos(a) * 12, at.y + 42 + Math.sin(a * 2 + j) * 1.6, at.z + Math.sin(a) * 12);
        dummy.rotation.set(0, -a, Math.sin(time * 6 + j) * 0.4);
        dummy.scale.setScalar(1.1);
        return true;
      });
      // 磁力繩的光線：飛行中的晶片 → 吸它的那台車的磁鐵
      const pos = pullGeo.attributes.position;
      let pulls = 0;
      for (const c of flying) {
        const h = holders.get(c.to);
        if (pulls >= pullMax || !h?.magnet.visible) continue;
        h.magnet.getWorldPosition(tmp);
        pos.setXYZ(pulls * 2, c.x, heightOf(c) + 12, c.y);
        pos.setXYZ(pulls * 2 + 1, tmp.x, tmp.y, tmp.z);
        pulls++;
      }
      pullGeo.setDrawRange(0, pulls * 2);
      pos.needsUpdate = true;
      pullLines.visible = pulls > 0;
      pullLines.material.opacity = 0.45 + Math.sin(time * 18) * 0.2;

      // 震波：從車子往外擴散的光圈，最後的半徑就是震波鼓真正打得到的範圍
      const seen = new Set(waves.map(([, id]) => id));
      for (const id of waveStart.keys()) if (!seen.has(id)) waveStart.delete(id);
      while (rings.length < waves.length) {
        const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xfff09a, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false }));
        ring.rotation.x = -Math.PI / 2;
        ring.name = 'wave';
        scene.add(ring);
        rings.push(ring);
      }
      rings.forEach((ring, i) => {
        ring.visible = i < waves.length;
        if (!ring.visible) return;
        const [mesh, id, hit] = waves[i];
        if (!waveStart.has(id)) waveStart.set(id, time);
        // 鼓棒每落下一次（沒有人偶就照固定的節奏）擴散一圈，到震波畫面結束時剛好擴到真正的範圍，一路慢慢變淡
        const delay = mesh.userData.pilot ? DRUM_HITS[hit] : hit * 0.3;
        const p = Math.min(1, (time - waveStart.get(id) - delay) / (CONFIG.waveTime - delay));
        ring.visible = p >= 0;
        ring.position.copy(mesh.position).y += 6;
        ring.scale.setScalar(20 + (1 - (1 - p) ** 2) * (CONFIG.drumRange - 20));
        ring.material.opacity = 0.85 * (1 - p) ** 0.6 * (hit ? 0.7 : 1);
      });
    },
    /**
     * 設定 HDRI 環境圖（需要在有 renderer 以後呼叫）
     * @param {any} renderer WebGLRenderer
     * @returns {boolean} 是否成功設定
     */
    setupHdri(renderer) {
      const hdri = hdriKit(THREE, renderer, map.deco, map.q);
      if (!hdri) return false;

      // 有 HDRI 環境圖時用它取代程式版
      if (hdri.envMap) {
        // 先釋放舊的環境圖
        scene.environment?.dispose?.();
        scene.environment = hdri.envMap;
        // 強度由 hdriKit 依這張 HDRI 的平均亮度算出來，不能寫死：
        // 五張圖的絕對亮度差好幾個數量級，寫死會讓某些地圖爆掉、某些全黑
        scene.environmentIntensity = hdri.intensity;
      }

      // 把 sky.jpg 設給天空球
      if (hdri.skyMap) {
        useHdriSky(map.sky, hdri.skyMap, map.mood.sun, hdri.fade);
      }

      return true;
    },
    dispose() {
      for (const pl of plants.values()) pl.fx.dispose();
      scene.environment?.dispose();
      scene.traverse((o) => {
        if (!o.geometry?.userData?.shared) o.geometry?.dispose?.(); // 人偶幾何各車、各場比賽共用，不丟
        o.skeleton?.dispose?.();
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of mats) {
          m.map?.dispose?.();
          m.emissiveMap?.dispose?.();
          m.roughnessMap?.dispose?.();
          m.bumpMap?.dispose?.();
          m.userData?.detail?.dispose?.();
          for (const u of Object.values(m.uniforms ?? {})) if (u.value?.isTexture) u.value.dispose();
          m.dispose?.();
        }
        o.shadow?.dispose?.();
        if (o.isInstancedMesh) o.dispose();
      });
    },
  };
}

const lerpTo = (a, b, t) => a + (b - a) * t;

/** 速度越快，鏡頭拉越遠、看越廣，才來得及反應 */
export function cameraFor(cc) {
  return cc === 300 ? { fov: 3, view: { dist: 108, height: 58, look: 74, follow: 4.8 } } : { fov: 0, view: {} };
}

/** 跟在車子後面的鏡頭 */
export function createChaseCamera(THREE, fov = 70) {
  const cam = new THREE.PerspectiveCamera(fov, 16 / 9, 3, 9000);
  cam.userData.yaw = null;
  cam.userData.fov = fov;
  return cam;
}

/**
 * 更新跟車鏡頭：鏡頭方向慢慢轉向車頭方向，甩尾時看得到車身側面
 * @param {any} cam
 * @param {{x:number,y:number,angle:number,speed:number}} kart
 * @param {number} dt
 */
export function updateChaseCamera(cam, kart, dt, { dist = 100, height = 56, look = 62, follow = 4, groundAt = null } = {}) {
  const ud = cam.userData;
  if (ud.yaw == null) ud.yaw = kart.angle;
  let d = kart.angle - ud.yaw;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  ud.yaw += d * ease(follow, dt);
  // 加速時視野瞬間拉寬，衝刺感更強
  const rush = kart.boost || kart.boostTime > 0 ? 1 : 0;
  ud.rush = (ud.rush ?? 0) + (rush - (ud.rush ?? 0)) * ease(rush ? 9 : 3.5, dt);
  if (ud.fov) {
    cam.fov = ud.fov + ud.rush * 9;
    cam.updateProjectionMatrix();
  }
  const back = dist + Math.min(25, Math.max(0, kart.speed) * 0.05);
  const cx = Math.cos(ud.yaw);
  const cz = Math.sin(ud.yaw);
  const x = kart.x - cx * back;
  const z = kart.y - cz * back;
  const base = kart.z ?? 0;
  const hop = kart.hop ?? 0;
  const at = (px, pz) => (groundAt ? groundAt(px, pz, base) : base);
  const tx = kart.x + cx * look;
  const tz = kart.y + cz * look;
  // 高度慢慢跟上，過坡頂和跳台時畫面才不會跳
  const wantLift = Math.max(base, at(x, z)) + hop * 0.45;
  const wantLook = lerpTo(base, Math.max(base - 14, Math.min(base + 14, at(tx, tz))), 0.8) + hop * 0.7;
  const k = ud.lift == null || Math.abs(wantLift - ud.lift) > 60 ? 1 : ease(9, dt);
  ud.lift = (ud.lift ?? 0) + (wantLift - (ud.lift ?? 0)) * k;
  ud.look = (ud.look ?? 0) + (wantLook - (ud.look ?? 0)) * k;
  // 不管怎麼平滑，鏡頭都不可以鑽進地底
  cam.position.set(x, Math.max(height + ud.lift, at(x, z) + 9), z);
  // 加速時極輕微的震動（固定的波形疊加，不用亂數）
  ud.clock = (ud.clock ?? 0) + dt;
  const shake = ud.rush * 0.32;
  if (shake > 0.002) {
    const c = ud.clock;
    cam.position.x += (Math.sin(c * 37.3) + Math.sin(c * 23.1 + 1.7) * 0.6) * shake;
    cam.position.y += (Math.sin(c * 41.9 + 0.6) + Math.sin(c * 29.3) * 0.5) * shake * 0.7;
    cam.position.z += Math.sin(c * 33.7 + 2.3) * shake;
  }
  cam.lookAt(tx, 8 + ud.look, tz);
  return cam;
}
