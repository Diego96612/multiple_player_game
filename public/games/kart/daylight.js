// 比賽中的光影變化：太陽（或月亮）沿弧線慢慢移動，天色、霧、環境光、影子跟著平順變化
import { MOOD, MOOD_END } from './looks.js';
import { FAR_SHADOW_TURN, SUN_DISTANCE } from './scenery.js';
import { updateHdriTint } from './sky.js';

/** 從起點走到終點要幾秒，之後原路折返 */
export const DAY_SPAN = 240;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, x) => {
  const k = clamp((x - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};
const mix = (a, b, k) => a + (b - a) * k;
const rgb = (hex) => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
const mixColor = (a, b, k) => rgb(a).map((v, i) => mix(v, rgb(b)[i], k));
const unit = (v) => {
  const l = Math.hypot(...v) || 1;
  return v.map((x) => x / l);
};

/**
 * 光影進度：0 = 起點、1 = 終點。三角波再用 smoothstep 修圓，折返前後速度慢慢降到 0，不會跳
 * @param {number} t 開賽後幾秒
 */
export function dayPhase(t, span = DAY_SPAN) {
  const u = (((t / span) % 2) + 2) % 2;
  const k = u < 1 ? u : 2 - u;
  return k * k * (3 - 2 * k);
}

/** 兩個方向之間沿大圓弧內插，太陽才會走弧線而不是直線 */
export function arc(a, b, k) {
  const p = unit(a);
  const q = unit(b);
  const ang = Math.acos(clamp(p[0] * q[0] + p[1] * q[1] + p[2] * q[2], -1, 1));
  if (ang < 1e-5) return p;
  const s = Math.sin(ang);
  const wa = Math.sin((1 - k) * ang) / s;
  const wb = Math.sin(k * ang) / s;
  return unit(p.map((v, i) => v * wa + q[i] * wb));
}

/**
 * 某一刻的天色與光線
 * 顏色是 sRGB 0～1 的陣列；sun 太陽方向、moon 月亮方向、light 平行光方向（日落後換成月亮，換的時候光最弱）
 * @param {string} deco 地圖代號
 * @param {number} t 開賽後幾秒
 */
export function moodAt(deco, t) {
  const a = MOOD[deco] ?? MOOD.water;
  const b = { ...a, ...MOOD_END[deco] };
  const k = dayPhase(t);
  const night = mix(a.night, b.night, k);
  const sun = arc(a.sun, b.sun, k);
  const moon = arc(a.moon ?? a.sun, b.moon ?? b.sun, k);
  // 太陽和月亮交班：交班中途平行光最弱，方向換過去也看不出來
  const w = smooth(0.3, 0.9, night);
  const light = w <= 0 ? sun : w >= 1 ? moon : arc(sun, moon, w);
  const power = mix(a.sunPower, b.sunPower, k) * (1 - 3.6 * w * (1 - w)) * smooth(-0.06, 0.05, light[1]);
  const num = (key) => mix(a[key], b[key], k);
  return {
    phase: k,
    night,
    sun,
    moon,
    light,
    power,
    zenith: mixColor(a.zenith, b.zenith, k),
    horizon: mixColor(a.horizon, b.horizon, k),
    sunColor: mixColor(a.sunColor, b.sunColor, k),
    skyLight: mixColor(a.skyLight, b.skyLight, k),
    groundLight: mixColor(a.groundLight, b.groundLight, k),
    ambient: num('ambient'),
    exposure: num('exposure'),
    rays: num('rays'),
    shade: num('shade'),
    bloom: num('bloom'),
    clouds: [mix(a.clouds[0], b.clouds[0], k), mix(a.clouds[1], b.clouds[1], k)],
    fog: [mix(a.fog[0], b.fog[0], k), mix(a.fog[1], b.fog[1], k)],
  };
}

/** 影子多久重算一次（秒）：步距小到看不出跳動；手機久一點 */
export const SHADOW_EVERY = { high: 1.5, mid: 2, low: 10 };

/**
 * 把 moodAt 的結果套到場景上
 * @param {any} THREE
 * @param {object} o
 * @param {any} o.scene 有 fog 的場景
 * @param {any} o.map buildScenery 的結果（sky、sun、sunLight、hemi）
 * @param {string} o.deco
 * @param {'high'|'mid'|'low'} [o.quality]
 */
export function createDaylight(THREE, { scene, map, deco, quality = 'high', focus = null }) {
  const { sky, sun, sunLight, farLight, hemi } = map;
  const u = sky.material.uniforms;
  // 低畫質的影子十秒才重算一次，車子在這段時間可以跑三千單位，
  // 取景縮小就會跑出範圍，所以只有高、中畫質才跟著玩家縮
  const fitsShadow = quality !== 'low';
  const mood0 = MOOD[deco] ?? MOOD.water;
  const ambient0 = mood0.envAmbient ?? mood0.ambient;
  const env0 = scene.environmentIntensity ?? 1;
  const every = SHADOW_EVERY[quality] ?? SHADOW_EVERY.high;
  const waters = [];
  scene.traverse((o) => o.name === 'water' && o.material?.uniforms?.uZenith && waters.push(o.material.uniforms));
  let start = null;
  let last = 0;
  let shadowAt = -Infinity;
  let shadowDir = null;
  // 遠處粗影子上次重畫時的太陽方向
  let farDir = null;
  let dirty = false;
  let now = moodAt(deco, 0);

  // 曝光和影子要動到 renderer：天空每次都會畫（不做視錐剔除），就在畫天空前順便設定（下一次 render 生效）
  sky.onBeforeRender = (renderer) => {
    renderer.toneMappingExposure = now.exposure;
    if (dirty) {
      renderer.shadowMap.needsUpdate = true;
      dirty = false;
    }
  };

  function apply(local) {
    now = moodAt(deco, local);
    sky.userData.mood = now;
    const srgb = THREE.SRGBColorSpace;
    sun.set(...now.light);
    u.uDay.value.set(...now.sun);
    u.uMoon.value.set(...now.moon);
    u.uNight.value = now.night;
    u.uZenith.value.setRGB(...now.zenith, srgb);
    u.uHorizon.value.setRGB(...now.horizon, srgb);
    u.uSunColor.value.setRGB(...now.sunColor, srgb);
    u.uCover.value.set(...now.clouds);
    // 有 HDRI 天空時更新調色（白天到黃昏的變化）
    if (u.uHdriTint) {
      // 用天空漸層的變化當調色：混合 zenith 和 horizon，讓 HDRI 跟著天色變化
      const tint = [
        (now.zenith[0] + now.horizon[0]) * 0.5 + 0.5,
        (now.zenith[1] + now.horizon[1]) * 0.5 + 0.5,
        (now.zenith[2] + now.horizon[2]) * 0.5 + 0.5,
      ];
      updateHdriTint(sky, tint);
    }
    // 霧色：走後製（HDR）時用線性色；直接畫到畫布時霧在色調映射之後才混合，要直接給 sRGB 數值，天空底部也用同一個顏色才接得起來
    if (sky.userData.hdr) scene.fog.color.setRGB(...now.horizon, srgb);
    else scene.fog.color.setRGB(...now.horizon);
    u.uHaze.value.copy(scene.fog.color);
    scene.fog.near = now.fog[0];
    scene.fog.far = now.fog[1];
    scene.background?.copy?.(scene.fog.color);
    sunLight.color.setRGB(...now.sunColor, srgb);
    sunLight.intensity = now.power;
    // target 會被 fitShadow 移到玩家中心，所以這裡要讀現在的值，不能用一開始的
    sunLight.position.copy(sun).multiplyScalar(SUN_DISTANCE).add(sunLight.target.position);
    // 粗影子的光跟著太陽轉；它的影子矩陣只在重畫時才更新，所以沒重畫前影子圖和矩陣還是對得上
    farLight?.position.copy(sun).multiplyScalar(SUN_DISTANCE).add(farLight.target.position);
    hemi.color.setRGB(...now.skyLight, srgb);
    hemi.groundColor.setRGB(...now.groundLight, srgb);
    hemi.intensity = now.ambient;
    scene.environmentIntensity = env0 * (now.ambient / ambient0);
    for (const w of waters) {
      w.uZenith.value.copy(u.uZenith.value);
      w.uHorizon.value.copy(u.uHorizon.value);
      w.uSunColor.value.copy(u.uSunColor.value);
    }
    // 影子隔一小段時間才重算，而且光真的有移動才算
    const moved = !shadowDir || shadowDir.angleTo(sun) > 1e-4;
    if (moved && (local - shadowAt >= every || local < shadowAt)) {
      shadowAt = local;
      shadowDir = (shadowDir ?? new THREE.Vector3()).copy(sun);
      // 趁這次要重畫影子，順便把取景範圍縮到玩家附近
      if (fitsShadow) map.fitShadow?.(focus?.());
      // 粗影子照全圖，跟玩家位置無關，太陽明顯轉了才搭這次一起重畫
      if (farLight && (!farDir || farDir.angleTo(sun) > FAR_SHADOW_TURN)) {
        farDir = (farDir ?? new THREE.Vector3()).copy(sun);
        farLight.shadow.needsUpdate = true;
      }
      dirty = true;
    }
  }
  apply(0);

  return {
    /** 目前的天色（moodAt 的結果） */
    get mood() {
      return now;
    },
    /** 每幀呼叫；第一次呼叫的時間當作開賽 */
    update(time) {
      start ??= time;
      last = time;
      apply(time - start);
    },
    /** 下一次 update 立刻重算影子的取景（頒獎畫面換到頒獎台時用，天色不變） */
    refresh() {
      shadowAt = -Infinity;
      shadowDir = null;
    },
    /** 直接跳到開賽後第幾秒（截圖、測試用） */
    seek(seconds) {
      start = last - seconds;
      shadowAt = -Infinity;
      farDir = null;
      apply(seconds);
    },
  };
}
