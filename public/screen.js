// 主畫面（電腦／電視）：開房間、顯示 QR Code、管理玩家、啟動遊戲
import { TRACKS } from './games/kart/tracks.js';
import { drawTrackLayer } from './games/kart/render.js';
import { startKartRace } from './games/kart/screen-game.js';
import { chooseViewMode } from './games/kart/net.js';
import { CHARACTERS, CLASSES, DEFAULT_LOADOUT, cleanClass, cleanLoadout } from './games/kart/loadout.js';
import * as THREE from '/vendor/three/three.module.js';
import { sfx, unlockAudio, setSoundEnabled, isSoundEnabled } from './sound.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const simSpeed = Math.max(1, Math.min(20, Number(params.get('simSpeed')) || 1));
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1', '[::1]'];

const state = {
  phase: 'connecting', // lobby | race | results
  code: '',
  token: '',
  joinBase: '',
  players: new Map(), // id -> {id,name,color,order,connected}
  settings: { trackId: TRACKS[0].id, laps: 3, bots: 0, view: 'auto', cc: 150 },
  loadouts: new Map(), // 玩家 id -> 手機挑好的角色和配備
  game: null,
  results: null,
  racers: new Set(),
};
window.__party = state;

let ws = null;
let retry = 0;
let info = { publicUrl: '', lanIps: [] };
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

function chooseBase() {
  const saved = localStorage.getItem('party.joinBase');
  if (saved) return saved;
  if (info.publicUrl) return info.publicUrl;
  if (!LOCAL_HOSTS.includes(location.hostname)) return location.origin;
  if (info.lanIps.length) return `${location.protocol}//${info.lanIps[0]}${location.port ? ':' + location.port : ''}`;
  return location.origin;
}

function renderJoin() {
  const url = `${state.joinBase}/play?room=${state.code}`;
  $('qr').src = `/api/qr?text=${encodeURIComponent(url)}`;
  $('joinUrl').textContent = url;
  $('roomCode').textContent = state.code;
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
    btn.className = 'track-btn';
    btn.dataset.track = t.id;
    const cv = document.createElement('canvas');
    cv.width = 320;
    cv.height = 180;
    const name = document.createElement('strong');
    name.textContent = t.name;
    const desc = document.createElement('small');
    desc.textContent = t.desc;
    btn.append(cv, name, desc);
    btn.addEventListener('click', () => updateSettings({ trackId: t.id }));
    list.append(btn);
  }
  const bots = $('botsSelect');
  for (let i = 0; i <= 8; i++) {
    const o = document.createElement('option');
    o.value = String(i);
    o.textContent = i === 0 ? '不加' : `${i} 台`;
    bots.append(o);
  }
}

/** 縮圖畫起來很花時間：一張一張畫，中間讓出主執行緒，才不會擋住連線和操作 */
function drawThumbnails(index = 0) {
  const t = TRACKS[index];
  if (!t) return;
  setTimeout(() => {
    const cv = document.querySelector(`.track-btn[data-track="${t.id}"] canvas`);
    cv?.getContext('2d').drawImage(drawTrackLayer(t, 0.2), 0, 0, cv.width, cv.height);
    drawThumbnails(index + 1);
  }, 30);
}

function characterName(id) {
  const loadout = state.loadouts.get(id) ?? DEFAULT_LOADOUT;
  return CHARACTERS.find((c) => c.id === loadout.char)?.name ?? '';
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

function renderLobby() {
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
    const who = document.createElement('small');
    who.className = 'who';
    who.textContent = characterName(p.id);
    const label = document.createElement('div');
    label.className = 'label-col';
    label.append(name, who);
    li.append(label);
    if (p.id === lead) {
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = '隊長';
      li.append(tag);
    }
    list.append(li);
  }
  for (let i = 0; i < state.settings.bots; i++) {
    const li = document.createElement('li');
    li.className = 'bot';
    li.style.setProperty('--c', '#666');
    li.textContent = `🤖 電腦玩家 ${i + 1}`;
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
  $('ccSelect').value = String(state.settings.cc);
  const mode = chooseViewMode(players.length, state.settings.view);
  $('viewHint').textContent =
    mode === 'split' ? `電視分割成 ${players.length} 格，每人看自己的第三人稱畫面` :
    mode === 'phone' ? '每支手機顯示自己的第三人稱畫面，電視顯示全場' : '目前沒有真人玩家，電視顯示全場';
  $('startBtn').disabled = players.length + state.settings.bots === 0;
  broadcastLobby();
}

function broadcastLobby() {
  if (state.phase !== 'lobby') return;
  const lead = leaderId();
  const tracks = TRACKS.map((t) => ({ id: t.id, name: t.name, desc: t.desc }));
  for (const p of connectedPlayers()) {
    send(p.id, {
      kind: 'lobby',
      leader: p.id === lead,
      settings: state.settings,
      tracks,
      count: connectedPlayers().length,
    });
  }
}

function setPhase(phase) {
  state.phase = phase;
  $('lobby').hidden = phase !== 'lobby';
  $('raceView').hidden = phase !== 'race' && phase !== 'results';
  $('resultsView').hidden = phase !== 'results';
}

// ---------- 比賽 ----------
function startRace() {
  if (state.phase !== 'lobby') return;
  const racers = connectedPlayers();
  if (racers.length + state.settings.bots === 0) return;
  unlockAudio();
  state.racers = new Set(racers.map((p) => p.id));
  setPhase('race');
  state.game = startKartRace({
    canvas: $('game'),
    canvas3d: $('game3d'),
    THREE,
    players: racers.map(({ id, name, color }) => ({ id, name, color, loadout: cleanLoadout(state.loadouts.get(id)) })),
    settings: { ...state.settings },
    send,
    simSpeed,
    onEnd: showResults,
  });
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
    place.className = 'place';
    place.textContent = `#${r.place}`;
    const name = document.createElement('span');
    name.textContent = (r.bot ? '🤖 ' : '') + r.name;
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
  $('resultsHint').textContent = `${left} 秒後自動回到大廳`;
  clearInterval(resultsTimer);
  resultsTimer = setInterval(() => {
    left--;
    $('resultsHint').textContent = `${left} 秒後自動回到大廳`;
    if (left <= 0) backToLobby();
  }, 1000);
}

function backToLobby() {
  clearInterval(resultsTimer);
  if (state.game) state.game.stop();
  state.game = null;
  setPhase('lobby');
  renderLobby();
}

// ---------- 網路 ----------
function onMessage(msg) {
  switch (msg.type) {
    case 'room': {
      state.code = msg.code;
      state.token = msg.token;
      sessionStorage.setItem('party.room', JSON.stringify({ code: msg.code, token: msg.token }));
      state.players.clear();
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
      state.game?.playerLeft(msg.id);
      if (state.phase === 'lobby') renderLobby();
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
  const isLeader = id === leaderId();
  // 任何人任何時候都可以換裝，下一場比賽生效
  if (data.t === 'pick') {
    pickLoadout(id, data.loadout);
    return;
  }
  if (state.phase === 'race') {
    state.game?.input(id, data);
    return;
  }
  if (state.phase === 'lobby' && isLeader) {
    if (data.t === 'start') startRace();
    else if (data.t === 'set') updateSettings(data);
  } else if (state.phase === 'results' && isLeader && data.t === 'next') {
    backToLobby();
  }
}

function pickLoadout(id, input) {
  const loadout = cleanLoadout(input);
  if (JSON.stringify(state.loadouts.get(id)) === JSON.stringify(loadout)) return;
  state.loadouts.set(id, loadout);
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
  buildTrackButtons();
  $('lapsSelect').addEventListener('change', (e) => updateSettings({ laps: e.target.value }));
  $('botsSelect').addEventListener('change', (e) => updateSettings({ bots: e.target.value }));
  $('viewSelect').addEventListener('change', (e) => updateSettings({ view: e.target.value }));
  $('ccSelect').addEventListener('change', (e) => updateSettings({ cc: e.target.value }));
  $('startBtn').addEventListener('click', startRace);
  $('againBtn').addEventListener('click', backToLobby);
  $('soundBtn').addEventListener('click', () => {
    unlockAudio();
    setSoundEnabled(!isSoundEnabled());
    $('soundBtn').textContent = isSoundEnabled() ? '🔊 音效開' : '🔇 音效關';
  });
  $('fullBtn').addEventListener('click', () => {
    unlockAudio();
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.();
  });
  document.addEventListener('pointerdown', unlockAudio, { once: true });
  // 主畫面按 Esc 可以中止比賽回到大廳
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && (state.phase === 'race' || state.phase === 'results')) backToLobby();
  });
  $('baseApply').addEventListener('click', () => {
    const v = $('baseInput').value.trim().replace(/\/+$/, '');
    if (v) localStorage.setItem('party.joinBase', v);
    else localStorage.removeItem('party.joinBase');
    state.joinBase = chooseBase();
    renderJoin();
  });
  try {
    info = await (await fetch('/api/info')).json();
  } catch {
    // 拿不到就用目前網址
  }
  connect();
  drawThumbnails();
}

init();
