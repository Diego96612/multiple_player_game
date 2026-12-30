// 幀數：顯示卡判斷、螢幕更新率估計、物理步之間的畫面內插、全頁共用的幀數統計
import { angleDiff } from './engine.js';

/** 平滑跟隨的比例：每秒往目標靠近 rate 的速度，不管一秒畫幾幀結果都一樣 */
export const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

/** 從 WebGL 讀顯示卡名稱；拿不到就回傳空字串 */
export function gpuName(gl) {
  if (!gl?.getParameter) return '';
  const info = gl.getExtension?.('WEBGL_debug_renderer_info');
  return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
}

const SOFTWARE = /swiftshader|llvmpipe|softpipe|basic render|software/i;
// 名字裡有「Graphics」或型號後面帶 M 的 Radeon、Intel UHD／Iris、沒有型號的 Arc，都是處理器內建的
const BUILT_IN = /intel.*\b(uhd|hd graphics|iris)|\barc(\(tm\))? graphics|radeon(\(tm\))?( rx)?( vega \d+)? graphics|radeon(\(tm\))? \d{3,4}m\b|apple|mali|adreno|powervr/i;
const DISCRETE = /geforce(\(tm\))? (rtx|gtx)|nvidia.*\b(rtx|quadro|titan)\b|radeon(\(tm\))? (rx|pro|r9|r7)\s?(vega )?[a-z]?\d|\barc(\(tm\))? [ab]\d{3}/i;

/**
 * 顯示卡種類：software 沒有顯示卡（CPU 模擬）、discrete 獨立顯示卡、integrated 內建或認不出來。
 * GeForce MX、GT 這種入門獨顯跑不到 120，當成內建處理
 * @param {string} name gpuName() 的結果
 */
export function gpuKind(name) {
  const s = String(name ?? '');
  if (SOFTWARE.test(s)) return 'software';
  if (BUILT_IN.test(s)) return 'integrated';
  return DISCRETE.test(s) ? 'discrete' : 'integrated';
}

/** 目標幀數：獨立顯示卡 120，其他 60（實際還要再跟螢幕更新率取小的） */
export const targetFps = (kind) => (kind === 'discrete' ? 120 : 60);

/** 幀數顯示用的短名稱：拿掉 ANGLE 的外層、裝置代碼和驅動資訊 */
export function shortGpu(name) {
  let s = String(name ?? '');
  const angle = /^ANGLE \([^,]*, (.*)\)$/.exec(s);
  if (angle) s = angle[1].split(/ \(0x| Direct3D| OpenGL| Vulkan|, /)[0];
  // 「Vulkan 1.3.0 (SwiftShader Device (Subzero)」這種：取版本號後面括號裡的裝置名稱
  s = s.replace(/^(Vulkan|OpenGL)[^(]*\(/, '');
  return s.replace(/^ANGLE Metal Renderer: /, '').replace(/\((TM|R)\)/gi, '').replace(/\s+/g, ' ').trim();
}

// 常見的螢幕更新率；量到的數字靠近哪一個就當成哪一個
const RATES = [60, 72, 75, 85, 90, 100, 120, 144, 165, 180, 240, 360];

/**
 * 估螢幕更新率：每收滿一批 rAF 間隔，取最快那一群的中位數（畫不完而多等一次垂直同步的幀比較慢，不算進去）。
 * 量到比較快就馬上相信（要連續兩批）；量到比較慢要連續 20 秒都這樣才往下修，
 * 而且最低當成 60，慢的電腦不會把自己的慢誤認成螢幕只有 30Hz
 * @param {number} [batch] 一批幾個間隔
 */
export function createRefreshMeter(batch = 60) {
  const buf = new Float64Array(batch);
  let n = 0;
  let hz = 60;
  let first = true;
  let up = 0;
  let upHz = 0;
  let low = 0;
  let lowHz = 0;
  return {
    get hz() {
      return hz;
    },
    /** 一次 rAF 間隔（秒）；切換分頁那種停頓、太短的雜訊都不算 */
    add(dt) {
      if (!(dt > 0.002 && dt < 0.25)) return;
      buf[n++] = dt;
      if (n < batch) return;
      n = 0;
      buf.sort();
      let end = 0;
      while (end < batch && buf[end] < buf[Math.floor(batch * 0.1)] * 1.5) end++;
      const raw = 1 / buf[end >> 1];
      const near = RATES.reduce((a, b) => (Math.abs(b - raw) < Math.abs(a - raw) ? b : a));
      const seen = Math.max(60, Math.abs(near - raw) / near < 0.06 ? near : Math.round(raw));
      let span = 0;
      for (let i = 0; i < batch; i++) span += buf[i];
      if (first || seen === hz) {
        if (first) hz = seen;
        first = false;
        up = low = 0;
      } else if (seen > hz) {
        low = 0;
        upHz = up ? Math.min(upHz, seen) : seen;
        if (++up >= 2) [hz, up] = [upHz, 0];
      } else {
        up = 0;
        lowHz = low ? Math.max(lowHz, seen) : seen;
        low += span;
        if (low >= 20) [hz, low] = [lowHz, 0];
      }
    },
  };
}

// 一步之內走超過這個距離就是瞬移（掉出場外放回、起跑重置），直接跳過去，不拉出一條線
const JUMP = 40;
const lerp = (a, b, t) => a + (b - a) * t;

/**
 * 物理固定 1/60 秒一步，螢幕 120Hz 時兩步之間要內插，畫面才會每一幀都動。
 * remember 在每一步物理之前記下位置；blend 回傳一份畫面專用的比賽狀態（車子、龜殼、被吸走的晶片放在兩步之間），
 * 原本的 race 完全不動，規則、快照、測試都不受影響。副本會重複使用，不會每幀配置新物件
 */
export function createInterpolator() {
  const past = new WeakMap();
  const copies = new WeakMap();
  const shown = { karts: [], orbs: [], coins: [] };
  const keep = (o) => {
    let p = past.get(o);
    if (!p) past.set(o, (p = {}));
    p.x = o.x;
    p.y = o.y;
    p.z = o.z;
    p.hop = o.hop;
    p.angle = o.angle;
    p.moveAngle = o.moveAngle;
    p.speed = o.speed;
    p.spinAngle = o.spinAngle;
  };
  const mix = (o, t) => {
    let c = copies.get(o);
    if (!c) copies.set(o, (c = {}));
    Object.assign(c, o);
    const p = past.get(o);
    if (!p || t >= 1 || Math.hypot(o.x - p.x, o.y - p.y) > JUMP) return c;
    c.x = lerp(p.x, o.x, t);
    c.y = lerp(p.y, o.y, t);
    if (o.z != null && p.z != null) c.z = lerp(p.z, o.z, t);
    if (o.hop != null && p.hop != null) c.hop = lerp(p.hop, o.hop, t);
    if (o.speed != null && p.speed != null) c.speed = lerp(p.speed, o.speed, t);
    // 角度走短邊：從 179° 到 -179° 只轉 2°，不會整圈甩過去
    if (o.angle != null && p.angle != null) c.angle = p.angle + angleDiff(p.angle, o.angle) * t;
    if (o.moveAngle != null && p.moveAngle != null) c.moveAngle = p.moveAngle + angleDiff(p.moveAngle, o.moveAngle) * t;
    // 被打中的旋轉：剛開始或剛結束（其中一邊是 0）就直接用新的，不會倒轉一大圈
    if (o.spinAngle && p.spinAngle) c.spinAngle = lerp(p.spinAngle, o.spinAngle, t);
    return c;
  };
  return {
    /** 每一步物理之前呼叫 */
    remember(race) {
      for (const k of race.karts) keep(k);
      for (const o of race.orbs) keep(o);
      for (const c of race.coins) if (c.fly) keep(c.fly);
    },
    /**
     * @param {any} race
     * @param {number} t 0 是上一步、1 是最新一步
     */
    blend(race, t) {
      const a = Math.max(0, Math.min(1, t));
      Object.assign(shown, race, { karts: shown.karts, orbs: shown.orbs, coins: shown.coins });
      shown.karts.length = shown.orbs.length = shown.coins.length = 0;
      for (const k of race.karts) shown.karts.push(mix(k, a));
      for (const o of race.orbs) shown.orbs.push(mix(o, a));
      for (const c of race.coins) {
        if (!c.fly) {
          shown.coins.push(c);
          continue;
        }
        const s = mix(c, 1);
        s.fly = mix(c.fly, a);
        shown.coins.push(s);
      }
      return shown;
    },
  };
}

/**
 * 全頁共用的幀數統計：一直開著一個很輕的 rAF 迴圈（大廳很輕，量得到真正的螢幕更新率），
 * 每 0.5 秒算一次幀數並通知 listeners（幀數顯示）。比賽中由 screen-game 填入顯示卡、目標與畫質等級
 */
export const pace = {
  meter: createRefreshMeter(),
  fps: 0,
  gpu: '',
  target: 0,
  level: '',
  listeners: new Set(),
  get hz() {
    return this.meter.hz;
  },
};

let watching = false;
export function watchFrames() {
  if (watching || typeof requestAnimationFrame !== 'function') return;
  watching = true;
  let last = 0;
  let from = 0;
  let frames = 0;
  const tick = (now) => {
    if (last) pace.meter.add((now - last) / 1000);
    last = now;
    frames++;
    if (!from || now - from > 1500) [from, frames] = [now, 0];
    else if (now - from >= 500) {
      pace.fps = (frames * 1000) / (now - from);
      [from, frames] = [now, 0];
      for (const f of pace.listeners) f(pace);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
