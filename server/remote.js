// 外網（通道）進來的連線用的防護：限流、錯誤代碼鎖定、連線數上限、記錄去識別化
// 全部是純邏輯，時間由外面傳進來，方便測試

/** 預設上限；正常操作量過，見 README「手機用行動網路加入」 */
export const REMOTE_LIMITS = {
  codeLength: 6, // 外網開啟時的房間代碼長度（區網維持 4 碼）
  failWindowMs: 10 * 60_000, // 錯誤代碼的計算區間，也是鎖定時間
  failPerSource: 8, // 同一個來源在區間內最多錯幾次
  failGlobal: 60, // 全部來源加起來最多錯幾次（單一來源可以換 IP）
  connPerSource: 8, // 同一個來源同時幾條手機連線（同一個行動網路出口可能有好幾支手機）
  connTotal: 64, // 通道總共同時幾條連線
  // 每條連線每秒可以送幾則訊息（長時間平均）：兩手極端連打（每 60 毫秒全部放開再按）量到每秒最多 41 則，留五成餘裕
  msgRate: 60,
  msgBurst: 120, // 一下子最多可以連送幾則
  msgDropClose: 400, // 被丟掉的訊息累積到這麼多就斷線
  msgMaxBytes: 4096, // 單則訊息大小上限，超過就斷線
  httpRate: 40, // 每個來源每秒幾個 HTTP 請求（長時間平均）
  httpBurst: 1000, // 每個來源一下子最多幾個（手機畫面模式第一次載入約 140 個檔案）
  httpGlobalRate: 200,
  httpGlobalBurst: 4000,
  headersTimeoutMs: 10_000, // 慢速連線：標頭 10 秒內要送完
  requestTimeoutMs: 30_000, // 整個請求 30 秒內要送完
  keepAliveTimeoutMs: 5_000,
  checkIntervalMs: 2_000, // 多久檢查一次有沒有逾時的連線
};

/** 令牌桶：容量 burst，每秒補 rate 個 */
export class TokenBucket {
  constructor(rate, burst, now = Date.now()) {
    this.rate = rate;
    this.burst = burst;
    this.tokens = burst;
    this.at = now;
  }

  take(now = Date.now(), n = 1) {
    // 時間倒退（換時鐘）時當作沒經過
    this.tokens = Math.min(this.burst, this.tokens + (Math.max(0, now - this.at) / 1000) * this.rate);
    this.at = Math.max(this.at, now);
    if (this.tokens < n) return false;
    this.tokens -= n;
    return true;
  }

  /** 已經補滿，可以從記憶體丟掉 */
  full(now = Date.now()) {
    return this.tokens + ((now - this.at) / 1000) * this.rate >= this.burst;
  }
}

/** 每個來源一個令牌桶，再加一個全域的桶 */
export class RateLimiter {
  constructor({ rate, burst, globalRate = Infinity, globalBurst = Infinity }) {
    this.rate = rate;
    this.burst = burst;
    this.buckets = new Map();
    this.global = Number.isFinite(globalRate) ? new TokenBucket(globalRate, globalBurst) : null;
  }

  allow(key, now = Date.now()) {
    let b = this.buckets.get(key);
    if (!b) {
      if (this.buckets.size > 10_000) this.sweep(now);
      b = new TokenBucket(this.rate, this.burst, now);
      this.buckets.set(key, b);
    }
    if (!b.take(now)) return false;
    if (this.global && !this.global.take(now)) return false;
    return true;
  }

  sweep(now = Date.now()) {
    for (const [k, b] of this.buckets) if (b.full(now)) this.buckets.delete(k);
  }
}

/** 錯誤代碼的次數：每個來源各自算，再加一個全域上限；過了區間自動解鎖 */
export class FailureGuard {
  constructor({ windowMs, perSource, global }) {
    this.windowMs = windowMs;
    this.perSource = perSource;
    this.globalMax = global;
    this.bySource = new Map(); // key -> 時間戳陣列
    this.all = [];
  }

  prune(now) {
    const cut = now - this.windowMs;
    while (this.all.length && this.all[0] <= cut) this.all.shift();
    for (const [k, list] of this.bySource) {
      while (list.length && list[0] <= cut) list.shift();
      if (!list.length) this.bySource.delete(k);
    }
  }

  record(key, now = Date.now()) {
    this.prune(now);
    const list = this.bySource.get(key) || [];
    list.push(now);
    this.bySource.set(key, list);
    this.all.push(now);
  }

  sourceLocked(key, now = Date.now()) {
    this.prune(now);
    return (this.bySource.get(key)?.length || 0) >= this.perSource;
  }

  globalLocked(now = Date.now()) {
    this.prune(now);
    return this.all.length >= this.globalMax;
  }

  /** 還要等幾毫秒才解鎖（沒鎖就是 0） */
  retryAfter(key, now = Date.now()) {
    this.prune(now);
    const list = this.bySource.get(key) || [];
    let wait = 0;
    if (list.length >= this.perSource) wait = list[list.length - this.perSource] + this.windowMs - now;
    if (this.all.length >= this.globalMax) wait = Math.max(wait, this.all[this.all.length - this.globalMax] + this.windowMs - now);
    return Math.max(0, wait);
  }
}

/** 同時連線數：每個來源與總數 */
export class ConnectionCounter {
  constructor({ perSource, total }) {
    this.perSource = perSource;
    this.total = total;
    this.count = 0;
    this.bySource = new Map();
  }

  /** 拿得到名額就回傳釋放用的函式，拿不到回傳 null */
  acquire(key) {
    const n = this.bySource.get(key) || 0;
    if (n >= this.perSource || this.count >= this.total) return null;
    this.bySource.set(key, n + 1);
    this.count++;
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.count--;
      const m = (this.bySource.get(key) || 1) - 1;
      if (m > 0) this.bySource.set(key, m);
      else this.bySource.delete(key);
    };
  }
}

/** 通道進來的請求是誰：只信任通道連接埠上的 CF-Connecting-IP，IPv6 用前 64 位元當同一個來源 */
export function sourceKey(req) {
  const raw = String(req.headers['cf-connecting-ip'] || '').trim() || 'unknown';
  if (raw.includes(':')) {
    const groups = expandIpv6(raw);
    return groups ? groups.slice(0, 4).join(':') + '::/64' : 'unknown';
  }
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(raw) ? raw : 'unknown';
}

function expandIpv6(ip) {
  if (!/^[0-9a-fA-F:]+$/.test(ip)) return null;
  const [head, tail] = ip.split('::');
  const h = head ? head.split(':') : [];
  const t = tail !== undefined ? (tail ? tail.split(':') : []) : [];
  const fill = ip.includes('::') ? 8 - h.length - t.length : 0;
  const all = [...h, ...Array(Math.max(0, fill)).fill('0'), ...t];
  return all.length === 8 ? all.map((g) => g.toLowerCase().replace(/^0+(?=.)/, '')) : null;
}

/** 記錄用：IP 只留前半段 */
export function maskIp(key) {
  if (key.includes('/64')) return key.split(':').slice(0, 2).join(':') + ':…';
  const parts = key.split('.');
  return parts.length === 4 ? `${parts[0]}.${parts[1]}.*.*` : key;
}

/** 記錄用：房間代碼只留第一個字 */
export function maskCode(code) {
  const s = String(code || '');
  return s ? s[0] + '*'.repeat(Math.max(0, s.length - 1)) : '';
}

/** WebSocket 的 Origin 要是公開網址，或跟請求的 Host 相同（擋掉別的網站偷開連線） */
export function originAllowed(req, publicUrl = '') {
  const origin = req.headers.origin;
  if (!origin) return false;
  let o;
  try {
    o = new URL(origin);
  } catch {
    return false;
  }
  if (publicUrl) {
    try {
      if (new URL(publicUrl).origin === o.origin) return true;
    } catch {
      // 公開網址格式錯就只看 Host
    }
  }
  return !!req.headers.host && o.host === req.headers.host;
}

/** 通道連接埠只開手機頁面要用到的檔案 */
const TUNNEL_FILES = new Set([
  '/play', '/p', '/play.html', '/controller.js', '/controller.css', '/pixel.css', '/pixel.js',
  '/pixel-icons.js', '/flow.js', '/gear.js', '/net-quality.js', '/awake.js', '/awake-media.js', '/icon.svg',
]);

export function tunnelPathAllowed(pathname) {
  let p;
  try {
    p = decodeURIComponent(pathname);
  } catch {
    return false;
  }
  if (TUNNEL_FILES.has(p)) return true;
  // 遊戲模組、模型、材質與 Three.js：手機畫面模式要畫 3D
  return (p.startsWith('/games/') || p.startsWith('/vendor/three/')) && !p.includes('..');
}
