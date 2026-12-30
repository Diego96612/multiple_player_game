// HTTP 靜態檔案 + WebSocket 轉送伺服器
// 主畫面（screen）負責跑遊戲，手機（controller）只送按鍵，伺服器只做轉送與房間管理
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';
import { RoomManager, publicPlayer, normalizeCode } from './rooms.js';
import { createAssetCache } from './assets.js';
import {
  REMOTE_LIMITS, ConnectionCounter, FailureGuard, RateLimiter, TokenBucket,
  maskCode, maskIp, originAllowed, sourceKey, tunnelPathAllowed,
} from './remote.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PUBLIC_DIR = path.resolve(HERE, '..', 'public');
// Three.js 直接從 node_modules 提供，不用外部 CDN
export const THREE_DIR = path.resolve(HERE, '..', 'node_modules', 'three', 'build');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.bin': 'application/octet-stream',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

const ROUTES = { '/': '/index.html', '/play': '/play.html', '/p': '/play.html' };

/** 把網址路徑對應到 public 內的檔案，擋掉 ../ 之類的跳脫 */
export function resolveStatic(urlPath, root = PUBLIC_DIR) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  if (decoded.startsWith('/vendor/three/') && root === PUBLIC_DIR) {
    return resolveStatic(decoded.slice('/vendor/three'.length), THREE_DIR);
  }
  const mapped = root === PUBLIC_DIR ? ROUTES[decoded] ?? decoded : decoded;
  const full = path.resolve(root, '.' + path.posix.normalize('/' + mapped));
  if (full !== root && !full.startsWith(root + path.sep)) return null;
  return full;
}

/**
 * 安全地解析請求的網址：只接受以單一個「/」開頭的一般形式（例如 /play?room=ABCD）；
 * 「//」開頭（會被當成別的主機）、絕對網址、* 、解析不了的（例如 http://[）都回傳 null，由呼叫的人回 400。
 * 外網送得進來的網址都要先經過這裡，不可以直接 new URL(req.url)，解析錯誤會讓整個程式結束
 */
export function parseRequestUrl(raw) {
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//') || raw.length > 8192) return null;
  try {
    return new URL('http://localhost' + raw);
  } catch {
    return null;
  }
}

/** 找出本機的區網 IPv4，HOST_IP 放第一個 */
export function lanAddresses(hostIp, interfaces = os.networkInterfaces()) {
  const list = [];
  for (const addrs of Object.values(interfaces)) {
    for (const a of addrs || []) {
      if ((a.family === 'IPv4' || a.family === 4) && !a.internal) list.push(a.address);
    }
  }
  // 常見的私人網段排前面（家用路由器多半是 192.168.x.x）
  const score = (ip) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : ip.startsWith('172.') ? 2 : 3);
  list.sort((a, b) => score(a) - score(b));
  if (hostIp) return [hostIp, ...list.filter((ip) => ip !== hostIp)];
  return list;
}

function sendJson(ws, obj) {
  if (!ws || ws.readyState !== 1) return;
  try {
    ws.send(JSON.stringify(obj));
  } catch {
    // 送不出去（連線剛好斷掉）就算了，不可以讓程式結束
  }
}

/** 收到的 WebSocket 訊息轉成物件；不是 JSON、或 JSON 不是一般物件（null、陣列、數字、字串）都回傳 null */
export function parseMessage(raw) {
  try {
    const data = JSON.parse(Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw));
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

/**
 * @param {object} [opts]
 * @param {number} [opts.port]
 * @param {string} [opts.host]
 * @param {string} [opts.publicUrl]
 * @param {string} [opts.hostIp]
 * @param {number} [opts.maxPlayers]
 * @param {boolean} [opts.inDocker] 預設偵測 /.dockerenv
 * @param {number} [opts.screenGraceMs] 主畫面斷線後保留房間的時間
 * @param {number} [opts.heartbeatMs]
 * @param {(msg:string)=>void} [opts.log]
 * @param {number|null} [opts.tunnelPort] 只給通道用的連接埠；null（預設）代表外網關閉，這個連接埠不開
 * @param {Partial<typeof REMOTE_LIMITS>} [opts.limits] 外網的各種上限
 */
export function createApp(opts = {}) {
  const {
    port = 3000,
    host = '0.0.0.0',
    publicUrl = '',
    hostIp = '',
    maxPlayers = 0,
    inDocker = existsSync('/.dockerenv'),
    screenGraceMs = 60_000,
    heartbeatMs = 15_000,
    log = () => {},
    tunnelPort = null,
  } = opts;
  const remote = tunnelPort != null;
  const limits = { ...REMOTE_LIMITS, ...opts.limits };

  // 外網開啟時房間代碼加長，區網維持 4 碼
  const rooms = new RoomManager({ maxPlayers, codeLength: remote ? limits.codeLength : 4 });
  const assets = createAssetCache();
  const failures = new FailureGuard({ windowMs: limits.failWindowMs, perSource: limits.failPerSource, global: limits.failGlobal });
  const tunnelConns = new ConnectionCounter({ perSource: limits.connPerSource, total: limits.connTotal });
  const httpLimit = new RateLimiter({ rate: limits.httpRate, burst: limits.httpBurst, globalRate: limits.httpGlobalRate, globalBurst: limits.httpGlobalBurst });
  let stopping = false;
  /** code -> { screen: ws|null, controllers: Map<clientId, ws>, closeTimer } */
  const live = new Map();

  function liveFor(code) {
    let l = live.get(code);
    if (!l) {
      l = { screen: null, controllers: new Map(), closeTimer: null };
      live.set(code, l);
    }
    return l;
  }

  function closeRoom(code, reason = 'room-closed') {
    const l = live.get(code);
    if (l) {
      clearTimeout(l.closeTimer);
      for (const ws of l.controllers.values()) {
        sendJson(ws, { type: 'room-closed', reason });
        ws.close(4000, reason);
      }
      live.delete(code);
    }
    rooms.deleteRoom(code);
    log(`房間 ${maskCode(code)} 已關閉`);
  }

  /** 通道連接埠：先限流，只開手機頁面要用的檔案，其他一律擋掉 */
  function tunnelGate(req, res, p) {
    const key = sourceKey(req);
    if (!httpLimit.allow(key)) {
      res.writeHead(429, { 'content-type': 'text/plain; charset=utf-8', 'retry-after': '5' });
      res.end('請求太頻繁，請稍後再試');
      log(`外網請求太頻繁：${maskIp(key)}`);
      return false;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405);
      res.end();
      return false;
    }
    // 直接開公開網址的人帶到手機頁面，主畫面不對外
    if (p === '/' || p === '/index.html') {
      res.writeHead(302, { location: '/play' });
      res.end();
      return false;
    }
    if (!tunnelPathAllowed(p)) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('外網只開放手機頁面');
      return false;
    }
    return true;
  }

  async function handleHttp(req, res, via = 'lan') {
    try {
      const url = parseRequestUrl(req.url);
      if (!url) {
        res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' });
        return res.end('bad request');
      }
      const p = url.pathname;
      if (via === 'tunnel' && !tunnelGate(req, res, p)) return;
      if (p === '/healthz') {
        res.writeHead(200, { 'content-type': 'text/plain' });
        return res.end('ok');
      }
      if (p === '/api/info') {
        res.writeHead(200, { 'content-type': MIME['.json'], 'cache-control': 'no-store' });
        // 在 Docker 裡看到的是容器內部 IP，手機連不到，除非有指定 HOST_IP
        const lanIps = inDocker && !hostIp ? [] : lanAddresses(hostIp);
        return res.end(JSON.stringify({ publicUrl, lanIps, maxPlayers, inDocker, remote, codeLength: rooms.codeLength }));
      }
      if (p === '/api/rooms') {
        res.writeHead(200, { 'content-type': MIME['.json'], 'cache-control': 'no-store' });
        return res.end(JSON.stringify(rooms.listRooms()));
      }
      if (p === '/api/qr') {
        const text = (url.searchParams.get('text') || '').slice(0, 500);
        if (!text) {
          res.writeHead(400);
          return res.end('missing text');
        }
        const svg = await QRCode.toString(text, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
        res.writeHead(200, { 'content-type': MIME['.svg'], 'cache-control': 'no-store' });
        return res.end(svg);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405);
        return res.end();
      }
      const file = resolveStatic(p);
      if (!file) {
        res.writeHead(400);
        return res.end('bad path');
      }
      // 有 ETag，沒改過的檔案回 304；只有通道連接埠壓縮，區網照舊送原檔
      const sent = await assets.send(req, res, file, {
        type: MIME[path.extname(file)] || 'application/octet-stream',
        compress: via === 'tunnel',
      });
      if (!sent) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        return res.end('找不到檔案');
      }
      return;
    } catch (err) {
      log(`HTTP 錯誤：${err.message}`);
      if (!res.headersSent) res.writeHead(500);
      res.end('server error');
    }
  }

  /** 請求的處理函式：不管裡面出什麼錯都不可以變成未處理的 rejection */
  const onRequest = (via) => (req, res) => {
    handleHttp(req, res, via).catch((err) => {
      log(`HTTP 錯誤：${err.message}`);
      try {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      } catch {
        res.destroy();
      }
    });
  };
  const server = http.createServer(onRequest('lan'));
  // 主畫面每秒要送很多次全場狀態給手機，所以上限放寬；手機送來的訊息另外限制大小
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
  // 通道只會有手機，訊息很小，超過上限直接斷線
  const tunnelWss = new WebSocketServer({ noServer: true, maxPayload: limits.msgMaxBytes });
  // HTTP 伺服器的錯誤（例如連接埠被占用）由 start() 回報，這裡不要讓它變成未處理錯誤
  wss.on('error', () => {});
  tunnelWss.on('error', () => {});

  const reject = (socket, status, text) => {
    try {
      socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    } catch {
      socket.destroy();
    }
  };

  /** 升級請求的處理函式：出錯就回 400 並關掉，不會讓程式結束 */
  const onUpgrade = (handle) => (req, socket, head) => {
    socket.on('error', () => {});
    try {
      const url = parseRequestUrl(req.url);
      if (!url || url.pathname !== '/ws') return reject(socket, 400, 'Bad Request');
      handle(req, socket, head, url);
    } catch (err) {
      log(`WebSocket 升級錯誤：${err.message}`);
      reject(socket, 400, 'Bad Request');
    }
  };

  server.on('upgrade', onUpgrade((req, socket, head, url) => {
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req, { tunnel: false, url }));
  }));

  // 只有外網開啟時才開這個連接埠；來源一律用「從哪個連接埠進來」判斷，不看標頭
  const tunnelServer = remote
    ? http.createServer({ connectionsCheckingInterval: limits.checkIntervalMs }, onRequest('tunnel'))
    : null;
  if (tunnelServer) {
    tunnelServer.headersTimeout = limits.headersTimeoutMs;
    tunnelServer.requestTimeout = limits.requestTimeoutMs;
    tunnelServer.keepAliveTimeout = limits.keepAliveTimeoutMs;
    tunnelServer.on('upgrade', onUpgrade((req, socket, head, url) => {
      const key = sourceKey(req);
      if (!httpLimit.allow(key)) return reject(socket, 429, 'Too Many Requests');
      // 外網只能當手機，主畫面一律擋掉
      if (url.searchParams.get('role') !== 'controller') return reject(socket, 403, 'Forbidden');
      if (!originAllowed(req, publicUrl)) {
        log(`外網連線的來源網站不符，已拒絕：${maskIp(key)}`);
        return reject(socket, 403, 'Forbidden');
      }
      tunnelWss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req, { tunnel: true, key, url }));
    }));
  }

  function attachScreen(ws, url) {
    const wantCode = normalizeCode(url.searchParams.get('room'));
    const token = url.searchParams.get('token');
    let room = wantCode ? rooms.getRoom(wantCode) : null;
    if (!room || room.hostToken !== token) room = rooms.createRoom();
    const l = liveFor(room.code);
    clearTimeout(l.closeTimer);
    l.closeTimer = null;
    if (l.screen && l.screen !== ws) {
      sendJson(l.screen, { type: 'replaced' });
      l.screen.close(4001, 'replaced');
    }
    l.screen = ws;
    sendJson(ws, {
      type: 'room',
      code: room.code,
      token: room.hostToken,
      players: rooms.connectedPlayers(room).map(publicPlayer),
    });
    for (const c of l.controllers.values()) sendJson(c, { type: 'screen', online: true });
    log(`主畫面連上房間 ${maskCode(room.code)}`);

    ws.on('message', (raw) => {
      const msg = parseMessage(raw);
      if (msg?.type !== 'send') return;
      const payload = { type: 'msg', data: msg.data };
      if (msg.to === 'all') {
        for (const c of l.controllers.values()) sendJson(c, payload);
        return;
      }
      const targets = Array.isArray(msg.to) ? msg.to : [msg.to];
      for (const p of room.players.values()) {
        if (targets.includes(p.id)) sendJson(l.controllers.get(p.clientId), payload);
      }
    });

    ws.on('close', () => {
      if (l.screen !== ws || stopping) return;
      l.screen = null;
      for (const c of l.controllers.values()) sendJson(c, { type: 'screen', online: false });
      l.closeTimer = setTimeout(() => closeRoom(room.code, 'screen-gone'), screenGraceMs);
      l.closeTimer.unref?.();
      log(`主畫面離開房間 ${maskCode(room.code)}，${screenGraceMs / 1000} 秒內沒回來就關閉`);
    });
  }

  function refuse(ws, code, extra = {}) {
    sendJson(ws, { type: 'error', code, ...extra });
    ws.close(4002, code);
  }

  /**
   * 外網加入前的檢查：錯誤代碼試太多次就鎖住。
   * 已經在房間裡的手機（代碼對、身分是加入時隨機產生的）重連不受鎖定影響：
   * 斷線重連要拿回同一台車，同一個行動網路出口有別人猜錯也不會被連累
   */
  function tunnelJoinCheck(ws, src, code, cid) {
    const known = !!rooms.getRoom(code)?.players.has(String(cid || '').slice(0, 64));
    if (known) return true;
    if (failures.sourceLocked(src.key) || failures.globalLocked()) {
      refuse(ws, 'LOCKED', { retryAfter: Math.ceil(failures.retryAfter(src.key) / 1000) });
      return false;
    }
    if (code.length !== rooms.codeLength || !rooms.getRoom(code)) {
      failures.record(src.key);
      log(`外網輸入錯誤的房間代碼：${maskIp(src.key)}`);
      refuse(ws, 'NO_ROOM');
      return false;
    }
    return true;
  }

  function attachController(ws, url, src) {
    const code = normalizeCode(url.searchParams.get('room'));
    const cid = url.searchParams.get('cid');
    let release = null;
    if (src.tunnel) {
      release = tunnelConns.acquire(src.key);
      if (!release) {
        log(`外網連線數已達上限：${maskIp(src.key)}`);
        refuse(ws, 'BUSY');
        return;
      }
      ws.once('close', release);
      if (!tunnelJoinCheck(ws, src, code, cid)) return;
    }
    const result = rooms.join(code, {
      clientId: cid,
      name: url.searchParams.get('name'),
    });
    if ('error' in result) {
      refuse(ws, result.error);
      return;
    }
    const { player } = result;
    const l = liveFor(code);
    const old = l.controllers.get(player.clientId);
    if (old && old !== ws) {
      sendJson(old, { type: 'replaced' });
      old.close(4001, 'replaced');
    }
    l.controllers.set(player.clientId, ws);
    sendJson(ws, { type: 'joined', player: publicPlayer(player), code, screenOnline: !!l.screen });
    sendJson(l.screen, { type: 'join', player: publicPlayer(player) });
    log(`玩家 ${player.name} 加入 ${maskCode(code)}${src.tunnel ? '（外網）' : ''}`);

    // 外網：每條連線每秒訊息數上限，超過的丟掉（手機每秒會重送目前狀態，丟掉也會補上），一直超過就斷線
    const bucket = src.tunnel ? new TokenBucket(limits.msgRate, limits.msgBurst) : null;
    let dropped = 0;
    ws.on('message', (raw) => {
      if (raw.length > 4096) return;
      if (bucket && !bucket.take()) {
        if (++dropped >= limits.msgDropClose) {
          log(`外網手機送太多訊息，已斷線：${maskIp(src.key)}`);
          ws.close(4008, 'too-many-messages');
        }
        return;
      }
      // 只轉送一般物件；壞掉的 JSON、null、陣列、數字、二進位亂碼都丟掉（主畫面本來也不會處理）
      const data = parseMessage(raw);
      if (!data) return;
      sendJson(l.screen, { type: 'input', from: player.id, data });
    });

    ws.on('close', () => {
      if (l.controllers.get(player.clientId) !== ws) return;
      l.controllers.delete(player.clientId);
      rooms.disconnect(code, player.clientId);
      sendJson(l.screen, { type: 'leave', id: player.id });
      log(`玩家 ${player.name} 離開 ${maskCode(code)}`);
    });
  }

  wss.on('connection', (ws, req, src = { tunnel: false }) => {
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });
    ws.on('error', () => {});
    // 網址在升級時已經安全解析過，這裡不再解析
    const url = src.url || parseRequestUrl(req.url);
    try {
      const role = url?.searchParams.get('role');
      if (role === 'screen' && !src.tunnel) attachScreen(ws, url);
      else if (role === 'controller') attachController(ws, url, src);
      else ws.close(4003, 'unknown role');
    } catch (err) {
      log(`WebSocket 連線錯誤：${err.message}`);
      ws.terminate();
    }
  });

  const heartbeat = setInterval(() => {
    for (const ws of [...wss.clients, ...tunnelWss.clients]) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, heartbeatMs);
  heartbeat.unref?.();

  return {
    server,
    rooms,
    closeRoom,
    remote,
    assets,
    /** 通道連接埠實際的號碼（外網關閉時是 null） */
    tunnelPort: () => (tunnelServer?.listening ? tunnelServer.address().port : null),
    async start() {
      const listen = (srv, p) => new Promise((resolve, reject) => {
        srv.once('error', reject);
        srv.listen(p, host, () => resolve(srv.address().port));
      });
      const lanPort = await listen(server, port);
      if (tunnelServer) {
        try {
          await listen(tunnelServer, tunnelPort);
        } catch (err) {
          server.close();
          throw err;
        }
      }
      return lanPort;
    },
    stop() {
      stopping = true;
      clearInterval(heartbeat);
      for (const code of [...live.keys()]) closeRoom(code, 'server-stop');
      for (const ws of [...wss.clients, ...tunnelWss.clients]) ws.terminate();
      // 還在傳的連線（例如手機沒讀完的大檔）也一起切掉，不然關不起來
      const closeServer = (srv) => new Promise((resolve) => {
        if (!srv?.listening) return resolve();
        srv.close(() => resolve());
        srv.closeAllConnections();
      });
      return new Promise((resolve) => {
        wss.close(() => tunnelWss.close(() => Promise.all([closeServer(server), closeServer(tunnelServer)]).then(() => resolve())));
      });
    },
  };
}
