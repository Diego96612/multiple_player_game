// 主畫面（電腦／電視）：開房間、顯示 QR Code、管理玩家、啟動遊戲
import { TRACKS } from './games/kart/tracks.js';
import { drawTrackLayer } from './games/kart/render.js';
import { startKartRace } from './games/kart/screen-game.js';
import { chooseViewMode } from './games/kart/net.js';
import { CLASSES, cleanClass, cleanLoadout } from './games/kart/loadout.js';
import { applyGear } from './gear.js';
import { createGearScreen } from './gear-screen.js';
import { STEPS, STEP_NAMES, allReady, leaderNext, moveStep } from './flow.js';
import { itemCards } from './games/kart/items.js';
import { CONFIG } from './games/kart/engine.js';
import * as THREE from '/vendor/three/three.module.js';
import { sfx, unlockAudio, setSoundEnabled, isSoundEnabled } from './sound.js';
import { installTheme, pixelate, setIcon } from './pixel.js';
import { NET_LABELS, cleanQuality } from './net-quality.js';
import { installFpsPanel } from './fps-panel.js';
import { awake } from './awake.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const simSpeed = Math.max(1, Math.min(20, Number(params.get('simSpeed')) || 1));
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1', '[::1]'];

const state = {
  phase: 'connecting', // lobby | race | podium（頒獎） | results
  step: 'join', // 大廳裡的步驟，見 flow.js
  ready: new Set(), // 挑好角色和配備的玩家 id
  code: '',
  token: '',
  joinBase: '',
  players: new Map(), // id -> {id,name,color,order,connected}
  settings: { trackId: TRACKS[0].id, laps: 3, bots: 0, view: 'auto', cc: 150 },
  loadouts: new Map(), // 玩家 id -> 挑好的角色和配備
  gearAt: new Map(), // 玩家 id -> 正在選第幾項，見 gear.js
  reuse: new Set(), // 有上次搭配可以直接沿用的玩家 id
  game: null,
  results: null,
  racers: new Set(),
  net: new Map(), // 玩家 id -> {q, rtt}：手機回報的連線品質
  lastCtl: new Map(), // 玩家 id -> 最後一次收到操作的時間
};
window.__party = state;

const gearScreen = createGearScreen({ root: $('gearList'), THREE, onAct: gearAct });

let ws = null;
let retry = 0;
let info = { publicUrl: '', lanIps: [], remote: false };
let resultsTimer = null;

function send(to, data) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'send', to, data }));
}

function connectedPlayers() {
  return [...state.players.values()].filter((p) => p.connected).sort((a, b) => a.order - b.order);
}

function leaderId() {
  return connectedPlayers()[0]?.id ?? null;
}

function showStatus(text) {
  const el = $('status');
  el.textContent = text;
  el.hidden = !text;
}

/** 區網網址（外網開啟時也列在「掃不到？」裡，同一個 Wi-Fi 的人用這個比較快） */
function lanBase() {
  if (!info.lanIps.length) return '';
  return `http://${info.lanIps[0]}${location.port ? ':' + location.port : ''}`;
}

function chooseBase() {
  // 外網開啟時一律用公開網址：通道網址每次啟動都不同，上次手動存的網址不能蓋過它
  if (info.remote && info.publicUrl) return info.publicUrl;
  const saved = localStorage.getItem('party.joinBase');
  if (saved) return saved;
  if (info.publicUrl) return info.publicUrl;
  if (!LOCAL_HOSTS.includes(location.hostname)) return location.origin;
  if (info.lanIps.length) return `${location.protocol}//${info.lanIps[0]}${location.port ? ':' + location.port : ''}`;
  return location.origin;
}

function renderJoin() {
  const url = `${state.joinBase}/play?room=${state.code}`;
  $('qr').src = $('qrMini').src = `/api/qr?text=${encodeURIComponent(url)}`;
  $('joinUrl').textContent = url;
  $('roomCode').textContent = state.code;
  const lan = info.remote ? lanBase() : '';
  $('lanRow').hidden = !lan;
  $('lanUrl').textContent = lan ? `${lan}/play?room=${state.code}` : '';
  $('baseInput').value = state.joinBase;
  let host = '';
  try {
    host = new URL(state.joinBase).hostname;
  } catch {
    host = '';
  }
  $('localWarn').hidden = !LOCAL_HOSTS.includes(host);
}

// ---------- 大廳 ----------
function buildTrackButtons() {
  const list = $('trackList');
  list.innerHTML = '';
  for (const t of TRACKS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'track-btn tick';
    btn.dataset.track = t.id;
    const cv = document.createElement('canvas');
    cv.width = 640;
    cv.height = 360;
    const name = document.createElement('strong');
    name.textContent = t.name;
    const desc = document.createElement('small');
    desc.textContent = t.desc;
    btn.append(cv, name, desc);
    btn.addEventListener('click', () => updateSettings({ trackId: t.id }));
    list.append(btn);
  }
  for (const [cc, { name, desc }] of Object.entries(CLASSES)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cc-card tick';
    btn.dataset.cc = cc;
    const title = document.createElement('strong');
    title.className = 'px';
    title.textContent = name;
    const text = document.createElement('span');
    text.textContent = desc;
    btn.append(title, text);
    btn.addEventListener('click', () => updateSettings({ cc }));
    $('ccList').append(btn);
  }
  buildItemCards();
  for (const step of STEPS) {
    const li = document.createElement('li');
    li.dataset.step = step;
    li.textContent = STEP_NAMES[step];
    $('stepBar').append(li);
  }
  const bots = $('botsSelect');
  for (let i = 0; i <= 8; i++) {
    const o = document.createElement('option');
    o.value = String(i);
    o.textContent = i === 0 ? '不加' : `${i} 台`;
    bots.append(o);
  }
}

/** 道具說明頁：內容全部從 ITEMS 和 CONFIG 產生；圖載不到就改用像素圖示 */
function buildItemCards() {
  const { items, rules } = itemCards(CONFIG);
  const art = (c) => {
    const box = document.createElement('span');
    box.className = 'item-art';
    const img = document.createElement('img');
    img.alt = '';
    img.draggable = false;
    img.addEventListener('error', () => {
      const ico = document.createElement('i');
      ico.className = 'ico';
      setIcon(ico, c.icon);
      img.replaceWith(ico);
      box.classList.add('fallback');
    });
    img.src = c.art;
    box.append(img);
    return box;
  };
  const card = (c, tag) => {
    const el = document.createElement(tag);
    el.dataset.item = c.id;
    const name = document.createElement('strong');
    name.textContent = c.name;
    const desc = document.createElement('small');
    desc.textContent = c.desc;
    const text = document.createElement('span');
    text.className = 'item-text';
    text.append(name, desc);
    el.append(art(c), text);
    return el;
  };
  $('itemList').replaceChildren(...items.map((c) => card(c, 'article')));
  $('ruleList').replaceChildren(...rules.map((c) => card(c, 'p')));
}

/** 縮圖畫起來很花時間：一張一張畫，中間讓出主執行緒，才不會擋住連線和操作 */
function drawThumbnails(index = 0) {
  const t = TRACKS[index];
  if (!t) return;
  setTimeout(() => {
    const cv = document.querySelector(`.track-btn[data-track="${t.id}"] canvas`);
    if (cv) {
      // 縮圖壓成低解析再放大成方塊
      const g = cv.getContext('2d');
      g.imageSmoothingEnabled = false;
      g.drawImage(pixelate(drawTrackLayer(t, 0.1), 128, 72, 6), 0, 0, cv.width, cv.height);
    }
    drawThumbnails(index + 1);
  }, 30);
}

function enterStep(step) {
  state.step = step;
  state.ready.clear();
  state.gearAt.clear();
}

function goStep(step) {
  if (state.phase !== 'lobby' || step === state.step) return;
  enterStep(step);
  renderLobby();
}

const gearOf = (id) => ({
  at: state.gearAt.get(id) ?? 0,
  loadout: cleanLoadout(state.loadouts.get(id)),
  ready: state.ready.has(id),
  reuse: state.reuse.has(id),
});

/** 有人按了選角色、選配備的按鈕（手機遙控或滑鼠點電腦） */
function gearAct(id, input) {
  if (state.phase !== 'lobby' || state.step !== 'gear' || !state.players.get(id)?.connected) return;
  const now = gearOf(id);
  const next = applyGear(now, input);
  if (next === now) return;
  state.loadouts.set(id, next.loadout);
  state.gearAt.set(id, next.at);
  if (!next.reuse) state.reuse.delete(id);
  if (next.ready === now.ready) {
    renderGear(connectedPlayers());
    sendLobby(id);
    return;
  }
  if (next.ready) state.ready.add(id);
  else state.ready.delete(id);
  renderLobby();
  startIfReady();
}

function startIfReady() {
  if (state.phase === 'lobby' && state.step === 'gear' && allReady(connectedPlayers(), state.ready)) startRace();
}

/** 選角色與配備的步驟：每人一格，離開這一步就把 3D 放掉 */
function renderGear(players) {
  if (state.step !== 'gear') {
    gearScreen.stop();
    return;
  }
  const { settings: s } = state;
  const track = TRACKS.find((t) => t.id === s.trackId);
  $('raceSummary').textContent = `${CLASSES[s.cc].name}・${track.name}・${s.laps} 圈${s.bots ? `・電腦 ${s.bots} 台` : ''}`;
  gearScreen.sync(players.map((p) => ({ id: p.id, name: p.name, color: p.color, ...gearOf(p.id) })));
  state.gear3d = gearScreen.stats;
}

function updateSettings(patch) {
  const s = state.settings;
  if (patch.trackId && TRACKS.some((t) => t.id === patch.trackId)) s.trackId = patch.trackId;
  if (patch.laps != null) s.laps = Math.max(1, Math.min(9, Math.round(Number(patch.laps)) || 3));
  if (patch.bots != null) s.bots = Math.max(0, Math.min(8, Math.round(Number(patch.bots)) || 0));
  if (['auto', 'split', 'phone'].includes(patch.view)) s.view = patch.view;
  if (patch.cc != null && Object.hasOwn(CLASSES, patch.cc)) s.cc = cleanClass(patch.cc);
  renderLobby();
}

// 比賽中、或大廳有人就保持螢幕亮著；大廳沒人超過 30 分鐘就放手，有人加入再開
const AWAKE_IDLE_MS = 30 * 60_000;
let awakeIdle = 0;
function syncAwake() {
  if (state.phase !== 'lobby' || connectedPlayers().length) {
    clearTimeout(awakeIdle);
    awakeIdle = 0;
    awake.start();
  } else if (!awakeIdle) {
    awake.start();
    awakeIdle = setTimeout(() => awake.stop(), AWAKE_IDLE_MS);
  }
}

function renderLobby() {
  syncAwake();
  const list = $('playerList');
  list.innerHTML = '';
  const players = connectedPlayers();
  const lead = leaderId();
  for (const p of players) {
    const li = document.createElement('li');
    li.style.setProperty('--c', p.color);
    li.dataset.id = String(p.id);
    const name = document.createElement('span');
    name.textContent = p.name;
    li.append(name, netBadge(p.id));
    if (p.id === lead) {
      const tag = document.createElement('span');
      tag.className = 'tag';
      const crown = document.createElement('i');
      crown.className = 'ico still';
      crown.style.setProperty('--s', '24px');
      setIcon(crown, 'crown');
      tag.append(crown, '隊長');
      li.append(tag);
    }
    list.append(li);
  }
  $('playerCount').textContent = String(players.length);
  $('emptyHint').hidden = players.length > 0;
  for (const b of document.querySelectorAll('.track-btn')) {
    b.setAttribute('aria-pressed', String(b.dataset.track === state.settings.trackId));
  }
  $('lapsSelect').value = String(state.settings.laps);
  $('botsSelect').value = String(state.settings.bots);
  $('viewSelect').value = state.settings.view;
  for (const b of document.querySelectorAll('.cc-card')) b.setAttribute('aria-pressed', String(Number(b.dataset.cc) === state.settings.cc));
  const mode = chooseViewMode(players.length, state.settings.view);
  $('viewHint').textContent =
    mode === 'split' ? `電視分割成 ${players.length} 格，每人看自己的第三人稱畫面` :
    mode === 'phone' ? '每支手機顯示自己的第三人稱畫面，電視顯示全場' : '目前沒有真人玩家，電視顯示全場';
  const at = STEPS.indexOf(state.step);
  for (const el of document.querySelectorAll('.lobby .step')) el.hidden = el.dataset.step !== state.step;
  [...$('stepBar').children].forEach((li, i) => {
    li.classList.toggle('done', i < at);
    if (i === at) li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
  });
  const captain = players.find((p) => p.id === lead)?.name;
  const last = state.step === 'gear';
  $('backBtn').hidden = at === 0;
  $('nextBtn').hidden = last;
  $('startBtn').hidden = !last;
  $('startBtn').disabled = players.length + state.settings.bots === 0;
  $('lateJoin').hidden = at === 0 || last || state.step === 'items';
  $('stepHint').textContent = last ? `${state.ready.size} / ${players.length} 人準備好了，全部好了就自動開賽` : captain ? `隊長 ${captain} 用手機選，也可以直接點這裡` : '';
  renderGear(players);
  broadcastLobby();
}

const TRACK_INFO = TRACKS.map((t) => ({ id: t.id, name: t.name, desc: t.desc }));

function sendLobby(id) {
  send(id, {
    kind: 'lobby',
    leader: id === leaderId(),
    step: state.step,
    ready: state.ready.has(id),
    readyCount: state.ready.size,
    // 手機還沒把上次的搭配送來之前不要給，免得手機把預設值存起來
    gear: state.step === 'gear' && state.loadouts.has(id) ? gearOf(id) : null,
    settings: state.settings,
    tracks: TRACK_INFO,
    count: connectedPlayers().length,
  });
}

function broadcastLobby() {
  if (state.phase !== 'lobby') return;
  for (const p of connectedPlayers()) sendLobby(p.id);
}

function setPhase(phase) {
  state.phase = phase;
  syncAwake();
  $('lobby').hidden = phase !== 'lobby';
  $('raceView').hidden = phase !== 'race' && phase !== 'podium' && phase !== 'results';
  $('resultsView').hidden = phase !== 'results';
}

// ---------- 比賽 ----------
function startRace() {
  if (state.phase !== 'lobby' || state.step !== 'gear') return;
  const racers = connectedPlayers();
  if (racers.length + state.settings.bots === 0) return;
  unlockAudio();
  gearScreen.stop();
  state.gear3d = null;
  state.racers = new Set(racers.map((p) => p.id));
  for (const id of state.racers) state.reuse.add(id);
  setPhase('race');
  state.game = startKartRace({
    canvas: $('game'),
    canvas3d: $('game3d'),
    THREE,
    players: racers.map(({ id, name, color }) => ({ id, name, color, loadout: cleanLoadout(state.loadouts.get(id)) })),
    settings: { ...state.settings },
    send,
    simSpeed,
    onPodium: showPodium,
    onEnd: showResults,
  });
}

/** 頒獎開始：手機顯示自己的名次，隊長手機多一個「略過」；名次表的倒數等頒獎完才開始 */
function showPodium(res) {
  state.results = res;
  setPhase('podium');
  for (const r of res) sendPodium(r.id);
  const lead = leaderId();
  if (lead != null) send(lead, { kind: 'podium-leader' });
}

function sendPodium(id) {
  const r = state.results?.find((x) => x.id === id);
  if (r && state.racers.has(id)) send(id, { kind: 'podium', place: r.place, total: state.results.length, finished: r.finished });
}

/** 略過頒獎（隊長手機、主畫面的 Enter 或空白鍵）：頒獎結束後直接出名次表 */
function skipPodium() {
  if (state.phase === 'podium') state.game?.skip();
}

function showResults(res) {
  state.game = null;
  state.results = res;
  setPhase('results');
  const list = $('resultList');
  list.innerHTML = '';
  for (const r of res) {
    const li = document.createElement('li');
    li.style.setProperty('--c', r.color);
    const place = document.createElement('span');
    place.className = 'place px';
    place.textContent = String(r.place);
    const name = document.createElement('span');
    if (r.bot) {
      const bot = document.createElement('i');
      bot.className = 'ico';
      setIcon(bot, 'bot');
      name.append(bot, ' ');
    }
    name.append(r.name);
    const time = document.createElement('span');
    time.className = 'time';
    time.textContent = r.finished ? `${r.time.toFixed(2)} 秒` : '未完賽';
    li.append(place, name, time);
    list.append(li);
  }
  for (const r of res) {
    if (state.racers.has(r.id)) send(r.id, { kind: 'results', place: r.place, total: res.length, finished: r.finished });
  }
  const lead = leaderId();
  if (lead != null) send(lead, { kind: 'results-leader' });
  let left = 20;
  $('resultsHint').textContent = `${left} 秒後重新選速度和地圖`;
  clearInterval(resultsTimer);
  resultsTimer = setInterval(() => {
    left--;
    $('resultsHint').textContent = `${left} 秒後重新選速度和地圖`;
    if (left <= 0) playAgain();
  }, 1000);
}

/** 再來一場：人都在，直接從選速度開始 */
function playAgain() {
  backToLobby('speed');
}

function backToLobby(step = 'join') {
  clearInterval(resultsTimer);
  if (state.game) state.game.stop();
  state.game = null;
  enterStep(step);
  setPhase('lobby');
  renderLobby();
}

// ---------- 連線品質 ----------
function netBadge(id) {
  const n = state.net.get(id) || { q: 'wait', rtt: null };
  const el = document.createElement('span');
  el.className = 'net';
  el.dataset.q = n.q;
  el.setAttribute('role', 'img');
  const label = NET_LABELS[n.q];
  el.title = n.rtt != null && n.q !== 'wait' ? `連線品質：${label}（往返 ${n.rtt} 毫秒）` : `連線品質：${label}`;
  el.setAttribute('aria-label', el.title);
  el.append(document.createElement('i'), document.createElement('i'), document.createElement('i'));
  const b = document.createElement('b');
  b.textContent = label;
  el.append(b);
  return el;
}

/** 手機每隔幾秒送 ping：馬上回 pong 讓手機算往返時間，並記下手機上次量到的品質 */
function onPing(id, data) {
  send(id, { kind: 'pong', n: data.n });
  const q = cleanQuality(data.q);
  const rtt = Number.isFinite(data.rtt) ? Math.max(0, Math.min(99_999, Math.round(data.rtt))) : null;
  const old = state.net.get(id);
  state.net.set(id, { q, rtt });
  if (state.phase !== 'lobby') return;
  // 只換掉那一格的圖示，不重畫整個大廳，也不會一直廣播大廳狀態
  const li = document.querySelector(`#playerList li[data-id="${id}"]`);
  const cur = li?.querySelector('.net');
  if (cur && (old?.q !== q || old?.rtt !== rtt)) cur.replaceWith(netBadge(id));
}

// 網路抖動時「放開」可能晚到或連線卡住：手機每秒會重送目前狀態，超過這麼久沒收到就當作放開
const CTL_STALE_MS = 3500;
setInterval(() => {
  if (state.phase !== 'race' || !state.game) return;
  const now = performance.now();
  for (const [id, at] of state.lastCtl) {
    if (now - at > CTL_STALE_MS) {
      state.lastCtl.delete(id);
      state.game.input(id, { t: 'ctl', s: 0, g: false, b: false, d: false });
    }
  }
}, 500);

// ---------- 網路 ----------
function onMessage(msg) {
  switch (msg.type) {
    case 'room': {
      state.code = msg.code;
      state.token = msg.token;
      sessionStorage.setItem('party.room', JSON.stringify({ code: msg.code, token: msg.token }));
      state.players.clear();
      state.reuse.clear();
      state.loadouts.clear(); // 手機收到「主畫面上線」會再送一次
      for (const p of msg.players) state.players.set(p.id, { ...p });
      state.joinBase = chooseBase();
      renderJoin();
      if (state.phase === 'connecting') setPhase('lobby');
      renderLobby();
      break;
    }
    case 'join': {
      const known = state.players.get(msg.player.id);
      state.players.set(msg.player.id, { ...msg.player, connected: true });
      if (!known || !known.connected) sfx.join();
      if (state.phase === 'lobby') renderLobby();
      else if (state.phase === 'race' && state.racers.has(msg.player.id)) {
        state.game?.playerBack(msg.player.id);
        if (state.game) send(msg.player.id, state.game.startMessage);
      } else {
        send(msg.player.id, { kind: 'spectate' });
      }
      break;
    }
    case 'leave': {
      const p = state.players.get(msg.id);
      if (p) p.connected = false;
      state.net.delete(msg.id);
      state.lastCtl.delete(msg.id);
      state.game?.playerLeft(msg.id);
      state.ready.delete(msg.id);
      if (state.phase === 'lobby') {
        renderLobby();
        setTimeout(startIfReady, 5000); // 走掉的是最後一個還沒好的人：等 5 秒讓他重連，沒回來就開賽
      } else if (state.phase === 'podium' || state.phase === 'results') {
        // 隊長走了：新的隊長手機拿到「略過」或「再來一場」
        const lead = leaderId();
        if (lead != null) send(lead, { kind: state.phase === 'podium' ? 'podium-leader' : 'results-leader' });
      }
      break;
    }
    case 'input':
      handleInput(msg.from, msg.data);
      break;
    case 'replaced':
      showStatus('這個房間已在別的分頁開啟');
      break;
    default:
      break;
  }
}

function handleInput(id, data) {
  if (!data || typeof data !== 'object') return;
  if (data.t === 'ping') {
    onPing(id, data);
    return;
  }
  const isLeader = id === leaderId();
  // 手機連上線時送來上次的搭配
  if (data.t === 'pick') {
    pickLoadout(id, data);
    return;
  }
  if (state.phase === 'race') {
    if (data.t === 'ctl') state.lastCtl.set(id, performance.now());
    state.game?.input(id, data);
    return;
  }
  if (data.t === 'gear') {
    gearAct(id, { act: data.act, at: data.at });
    return;
  }
  if (state.phase === 'lobby' && isLeader) {
    if (data.t === 'start') startRace();
    else if (data.t === 'step') goStep(moveStep(state.step, data.dir, data.from));
    else if (data.t === 'set') updateSettings(data);
  } else if (isLeader && data.t === 'next') {
    // 頒獎中是略過，到了名次表才是再來一場；帶著頒獎標記的略過晚到名次表時忽略（見 flow.js 的 leaderNext）
    const act = leaderNext(state.phase, data);
    if (act === 'skip') skipPodium();
    else if (act === 'again') playAgain();
  }
}

function pickLoadout(id, data) {
  if (data.saved === true) state.reuse.add(id);
  state.loadouts.set(id, cleanLoadout(data.loadout));
  if (state.phase === 'lobby') renderLobby();
}

function connect() {
  const saved = JSON.parse(sessionStorage.getItem('party.room') || 'null');
  const q = new URLSearchParams({ role: 'screen' });
  if (saved) {
    q.set('room', saved.code);
    q.set('token', saved.token);
  }
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws?${q}`);
  ws.onopen = () => {
    retry = 0;
    showStatus('');
  };
  ws.onmessage = (ev) => {
    try {
      onMessage(JSON.parse(ev.data));
    } catch (err) {
      console.error(err);
    }
  };
  ws.onclose = () => {
    showStatus('與伺服器斷線，重新連線中…');
    retry++;
    setTimeout(connect, Math.min(5000, 500 * retry));
  };
}

// ---------- 啟動 ----------
async function init() {
  installTheme();
  installFpsPanel(); // 按 F 顯示幀數
  buildTrackButtons();
  $('lapsSelect').addEventListener('change', (e) => updateSettings({ laps: e.target.value }));
  $('botsSelect').addEventListener('change', (e) => updateSettings({ bots: e.target.value }));
  $('viewSelect').addEventListener('change', (e) => updateSettings({ view: e.target.value }));
  $('startBtn').addEventListener('click', startRace);
  $('nextBtn').addEventListener('click', () => goStep(moveStep(state.step, 1)));
  $('backBtn').addEventListener('click', () => goStep(moveStep(state.step, -1)));
  $('againBtn').addEventListener('click', playAgain);
  $('soundBtn').addEventListener('click', () => {
    unlockAudio();
    setSoundEnabled(!isSoundEnabled());
    $('soundLabel').textContent = isSoundEnabled() ? '音效開' : '音效關';
    setIcon($('soundIcon'), isSoundEnabled() ? 'speaker' : 'speakerOff');
  });
  $('fullBtn').addEventListener('click', () => {
    unlockAudio();
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.();
  });
  document.addEventListener('pointerdown', unlockAudio, { once: true });
  // 主畫面按 Esc 可以中止比賽回到大廳
  // 頒獎中按 Enter 或空白鍵略過
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && (state.phase === 'race' || state.phase === 'podium' || state.phase === 'results')) backToLobby();
    else if ((e.key === 'Enter' || e.key === ' ') && state.phase === 'podium') {
      e.preventDefault();
      skipPodium();
    }
  });
  $('baseApply').addEventListener('click', () => {
    const v = $('baseInput').value.trim().replace(/\/+$/, '');
    if (v) localStorage.setItem('party.joinBase', v);
    else localStorage.removeItem('party.joinBase');
    state.joinBase = chooseBase();
    renderJoin();
  });
  try {
    info = { ...info, ...(await (await fetch('/api/info')).json()) };
  } catch {
    // 拿不到就用目前網址
  }
  // 外網開啟：主畫面一直看得到標示，提醒玩完要執行 stop.bat
  $('remoteBadge').hidden = !info.remote;
  $('joinHow').textContent = info.remote
    ? '外網已開啟：手機用行動網路或任何 Wi-Fi 都能掃，用相機掃一下就能當手把'
    : '手機和這台電腦要連同一個 Wi-Fi，用相機掃一下就能當手把';
  connect();
  drawThumbnails();
}

init();
