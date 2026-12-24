// 手機手把：掃 QR Code 進來，按鈕狀態即時送到主畫面
import { ITEMS } from './games/kart/items.js';
import { createPhoneView } from './games/kart/phone-view.js';
import { createGarageView } from './games/kart/garage-view.js';
import { STEP_NAMES } from './flow.js';
import {
  CLASSES, DEFAULT_LOADOUT, SLOTS, SLOT_NAMES, STATS, STAT_BASE, STAT_MAX, cleanClass, cleanLoadout, optionsOf, randomLoadout, statsOf,
} from './games/kart/loadout.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);

function makeId() {
  return (crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`).replace(/[^a-zA-Z0-9-]/g, '');
}

const store = {
  get(k, d = '') {
    try {
      return localStorage.getItem(k) ?? d;
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {
      // 無痕模式可能不能存
    }
  },
};

let cid = store.get('party.cid');
if (!cid) {
  cid = makeId();
  store.set('party.cid', cid);
}

function loadSavedLoadout() {
  try {
    return cleanLoadout(JSON.parse(store.get('party.loadout', 'null')));
  } catch {
    return { ...DEFAULT_LOADOUT };
  }
}

const state = {
  loadout: loadSavedLoadout(),
  tab: 'char',
  code: (params.get('room') || store.get('party.room')).toUpperCase().replace(/[^A-Z]/g, ''),
  name: store.get('party.name'),
  me: null,
  view: 'join',
  lobby: null,
  autoGas: store.get('party.autoGas', '1') === '1',
  keys: { left: false, right: false, gas: false, brake: false, drift: false },
  lastSent: '',
  stopped: false,
};
window.__pad = state;

let ws = null;
let retry = 0;
let wakeLock = null;

let phoneView = null;
let phoneViewToken = 0;

function stopPhoneView() {
  phoneViewToken++;
  phoneView?.stop();
  phoneView = null;
  state.view3d = null;
  $('padView').classList.remove('view3d');
}

/** 手機畫面模式：在手把按鈕後面畫自己的第三人稱 3D 畫面 */
async function startPhoneView(d) {
  stopPhoneView();
  if (d.view !== 'phone' || !state.me) return;
  $('padView').classList.add('view3d');
  const token = phoneViewToken;
  try {
    const v = await createPhoneView({ canvas: $('view3d'), trackId: d.trackId, players: d.players || [], myId: state.me.id, cc: d.cc });
    if (token !== phoneViewToken) {
      v.stop();
      return;
    }
    phoneView = v;
    state.view3d = v.stats;
  } catch (err) {
    // 手機不支援 WebGL 就退回純手把，看電視玩
    console.warn('3D 畫面無法啟動', err);
    $('padView').classList.remove('view3d');
  }
}

function show(view) {
  state.view = view;
  if (view !== 'pad') stopPhoneView();
  if (view !== 'garage') stopGarageView(); // 比賽的 3D 開始前，車庫的一定要先放掉
  for (const v of ['join', 'lobby', 'garage', 'pad', 'msg']) $(`${v}View`).hidden = v !== view;
}

function overlay(text) {
  $('overlay').hidden = !text;
  $('overlayText').textContent = text || '';
}

function message(icon, title, text, btn) {
  $('msgIcon').textContent = icon;
  $('msgTitle').textContent = title;
  $('msgText').textContent = text || '';
  const b = $('msgBtn');
  b.hidden = !btn;
  if (btn) {
    b.textContent = btn.label;
    b.onclick = btn.onClick;
  }
  show('msg');
}

function sendRaw(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function sendControls(force = false) {
  const k = state.keys;
  const ctl = {
    t: 'ctl',
    s: (k.right ? 1 : 0) - (k.left ? 1 : 0),
    g: (state.autoGas || k.gas) && !k.brake,
    b: k.brake,
    d: k.drift,
  };
  const key = JSON.stringify(ctl);
  if (!force && key === state.lastSent) return;
  state.lastSent = key;
  sendRaw(ctl);
}

function buzz(ms) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // iPhone 不支援震動
  }
}

async function keepAwake() {
  try {
    wakeLock = await navigator.wakeLock?.request('screen');
  } catch {
    wakeLock = null;
  }
}

// ---------- 加入 ----------
function setupJoin() {
  $('nameInput').value = state.name;
  $('codeInput').value = state.code;
  $('codeRow').hidden = !!params.get('room');
  const go = () => {
    const name = $('nameInput').value.trim();
    const code = $('codeInput').value.toUpperCase().replace(/[^A-Z]/g, '');
    if (!name) {
      $('joinError').textContent = '請先輸入名字';
      $('nameInput').focus();
      return;
    }
    if (!code) {
      $('joinError').textContent = '請輸入房間代碼';
      return;
    }
    state.name = name;
    state.code = code;
    store.set('party.name', name);
    store.set('party.room', code);
    $('joinError').textContent = '';
    try {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } catch {
      // 有些瀏覽器不支援全螢幕
    }
    keepAwake();
    connect();
  };
  $('joinBtn').addEventListener('click', go);
  $('nameInput').addEventListener('keydown', (e) => e.key === 'Enter' && go());
  $('codeInput').addEventListener('keydown', (e) => e.key === 'Enter' && go());
}

async function guessRoom() {
  if (state.code) return;
  try {
    const rooms = await (await fetch('/api/rooms')).json();
    if (rooms.length === 1) {
      state.code = rooms[0].code;
      $('codeInput').value = state.code;
    }
  } catch {
    // 沒關係，讓玩家自己輸入
  }
}

// ---------- 車庫 ----------
let garage = null;
let garageToken = 0;

const myColor = () => state.me?.color || '#ffd23f';

function stopGarageView() {
  garageToken++;
  garage?.dispose();
  garage = null;
  state.garage3d = null;
}

async function startGarageView() {
  stopGarageView();
  const token = garageToken;
  $('garageNo3d').hidden = true;
  try {
    const v = await createGarageView({ container: $('garageStage'), color: myColor(), loadout: state.loadout });
    if (token !== garageToken) {
      v.dispose();
      return;
    }
    garage = v;
    state.garage3d = v.stats;
    v.update(state.loadout); // 載入期間可能又換過
    v.setGliding(state.tab === 'glider');
  } catch (err) {
    // 沒有 WebGL 就只看文字和數值條
    console.warn('3D 預覽無法啟動', err);
    if (token === garageToken) $('garageNo3d').hidden = false;
  }
}

const nameOf = (slot) => optionsOf(slot).find((o) => o.id === state.loadout[slot]).name;

const deltaText = (stats) => STATS.filter((s) => stats[s.key])
  .map((s) => `${s.name}${stats[s.key] > 0 ? '+' : ''}${stats[s.key]}`)
  .join(' ') || '各項持平';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function renderGarageHead() {
  $('garageBack').hidden = !state.lobby?.leader;
}

function renderGarage() {
  $('garageSummary').textContent = SLOTS.map(nameOf).join('・');
  const total = statsOf(state.loadout);
  for (const row of $('statBars').children) {
    const value = Math.max(0, Math.min(STAT_MAX, total[row.dataset.stat] + STAT_BASE));
    row.querySelector('i').style.width = `${(value / STAT_MAX) * 100}%`;
    row.querySelector('b').textContent = String(value);
  }
  for (const b of $('garageTabs').children) b.setAttribute('aria-selected', String(b.dataset.slot === state.tab));
  const at = SLOTS.indexOf(state.tab);
  $('garageTitle').textContent = `${SLOT_NAMES[state.tab]} ${at + 1}/${SLOTS.length}`;
  $('garageNext').hidden = at === SLOTS.length - 1;
  renderGarageHead();
  const list = $('optionList');
  list.innerHTML = '';
  for (const o of optionsOf(state.tab)) {
    const b = el('button', 'option');
    b.type = 'button';
    b.dataset.id = o.id;
    b.setAttribute('aria-pressed', String(state.loadout[state.tab] === o.id));
    b.append(el('strong', '', o.name), el('small', '', o.desc), el('em', '', deltaText(o.stats)));
    b.addEventListener('click', () => setLoadout({ ...state.loadout, [state.tab]: o.id }));
    list.append(b);
  }
}

function sendLoadout() {
  sendRaw({ t: 'pick', loadout: state.loadout });
}

function setLoadout(next) {
  state.loadout = cleanLoadout(next);
  store.set('party.loadout', JSON.stringify(state.loadout));
  const scroll = $('optionList').scrollTop;
  renderGarage();
  $('optionList').scrollTop = scroll;
  garage?.update(state.loadout);
  sendLoadout();
}

function openTab(slot) {
  state.tab = slot;
  renderGarage();
  $('optionList').scrollTop = 0;
  garage?.setGliding(slot === 'glider');
}

function openGarage() {
  show('garage');
  renderGarage();
  startGarageView();
}

function setupGarage() {
  for (const s of STATS) {
    const row = el('div', 'stat');
    row.dataset.stat = s.key;
    const bar = el('div', 'bar');
    bar.append(el('i'));
    row.append(el('span', '', s.name), bar, el('b'));
    $('statBars').append(row);
  }
  for (const slot of SLOTS) {
    const b = el('button', '', SLOT_NAMES[slot]);
    b.type = 'button';
    b.dataset.slot = slot;
    b.setAttribute('role', 'tab');
    b.addEventListener('click', () => openTab(slot));
    $('garageTabs').append(b);
  }
  $('garageNext').addEventListener('click', () => openTab(SLOTS[SLOTS.indexOf(state.tab) + 1]));
  $('garageDone').addEventListener('click', () => sendRaw({ t: 'ready', on: true }));
  $('garageBack').addEventListener('click', () => sendStep(-1));
  $('editGear').addEventListener('click', () => sendRaw({ t: 'ready', on: false }));
  $('garageRandom').addEventListener('click', () => setLoadout(randomLoadout()));
  renderGarage();
}

// ---------- 大廳 ----------
const sendStep = (dir) => sendRaw({ t: 'step', dir, from: state.lobby?.step });

const LEADER_TITLES = { join: '人都到齊了嗎？', speed: '選速度', track: '選地圖' };

function renderLobby(data) {
  const { step, leader, ready, settings } = data;
  const fresh = state.lobby?.step !== step || state.view !== 'garage';
  state.lobby = data;
  // 選配備的步驟：還沒按「準備好」的人都在車庫裡；已經在裡面的不要重開
  if (step === 'gear' && !ready) {
    if (fresh) {
      state.tab = SLOTS[0];
      openGarage();
    } else renderGarageHead();
    return;
  }
  show('lobby');
  const cc = cleanClass(settings.cc);
  const track = data.tracks.find((t) => t.id === settings.trackId);
  $('stepTitle').textContent = step === 'gear' ? '✓ 準備好了' : leader ? LEADER_TITLES[step] : step === 'join' ? '已加入！' : `隊長正在選${STEP_NAMES[step]}…`;
  $('lobbyText').textContent = step === 'gear'
    ? `${data.readyCount} / ${data.count} 人準備好了`
    : `目前 ${data.count} 位玩家${!leader && step === 'join' ? '，等待隊長開始…' : ''}`;
  $('choiceText').textContent = step === 'join' ? '' : `${CLASSES[cc].name}・${track?.name ?? ''}・${settings.laps} 圈`;
  $('garageSummary').hidden = $('editGear').hidden = step !== 'gear';
  $('leaderPanel').hidden = !leader;
  // 隊長選東西時把其他文字收起來，小手機不用捲動就按得到「下一步」
  const choosing = leader && (step === 'speed' || step === 'track');
  $('lobbyView').classList.toggle('choosing', choosing);
  $('lobbyText').hidden = $('choiceText').hidden = $('padTip').hidden = choosing;
  for (const el of document.querySelectorAll('[data-panel]')) el.hidden = el.dataset.panel !== step;
  $('backBtn').hidden = step === 'join';
  $('nextBtn').hidden = step === 'gear';
  $('nextBtn').textContent = step === 'join' ? '到齊了，開始選 ▶' : '下一步 ▶';
  $('startBtn').hidden = step !== 'gear';
  const ccBox = $('ccBtns');
  if (!ccBox.childElementCount) {
    for (const [id, { name, desc }] of Object.entries(CLASSES)) {
      const b = el('button');
      b.type = 'button';
      b.dataset.cc = id;
      b.append(el('strong', '', name), el('small', '', desc));
      b.addEventListener('click', () => sendRaw({ t: 'set', cc: Number(id) }));
      ccBox.append(b);
    }
  }
  for (const b of ccBox.children) b.setAttribute('aria-pressed', String(Number(b.dataset.cc) === cc));
  const box = $('trackBtns');
  if (box.childElementCount !== data.tracks.length) {
    box.innerHTML = '';
    for (const t of data.tracks) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.track = t.id;
      b.append(el('strong', '', t.name), el('small', '', t.desc));
      b.addEventListener('click', () => sendRaw({ t: 'set', trackId: t.id }));
      box.append(b);
    }
  }
  for (const b of box.children) b.setAttribute('aria-pressed', String(b.dataset.track === data.settings.trackId));
  for (const b of document.querySelectorAll('#viewBtns button')) {
    b.setAttribute('aria-pressed', String(b.dataset.view === (data.settings.view || 'auto')));
  }
  $('lapsVal').textContent = String(data.settings.laps);
  $('botsVal').textContent = String(data.settings.bots);
}

function setupLobby() {
  for (const b of document.querySelectorAll('[data-step]')) {
    b.addEventListener('click', () => {
      if (!state.lobby) return;
      const field = b.dataset.step;
      const v = state.lobby.settings[field] + Number(b.dataset.d);
      sendRaw({ t: 'set', [field]: v });
    });
  }
  $('startBtn').addEventListener('click', () => sendRaw({ t: 'start' }));
  $('nextBtn').addEventListener('click', () => sendStep(1));
  $('backBtn').addEventListener('click', () => sendStep(-1));
  for (const b of document.querySelectorAll('#viewBtns button')) {
    b.addEventListener('click', () => sendRaw({ t: 'set', view: b.dataset.view }));
  }
}

// ---------- 手把 ----------
const pointers = new Map(); // pointerId -> key

function keyAt(x, y) {
  const el = document.elementFromPoint(x, y)?.closest('[data-key]');
  return el && !el.hidden ? el.dataset.key : null;
}

function refreshKeys() {
  const active = new Set(pointers.values());
  for (const k of Object.keys(state.keys)) state.keys[k] = active.has(k);
  for (const el of document.querySelectorAll('.pad [data-key]')) el.classList.toggle('on', active.has(el.dataset.key));
  sendControls();
}

function setupPad() {
  const pad = $('padView');
  pad.addEventListener('pointerdown', (e) => {
    const key = keyAt(e.clientX, e.clientY);
    if (!key) return;
    e.preventDefault();
    if (key === 'item') {
      sendRaw({ t: 'item' });
      buzz(20);
    }
    pointers.set(e.pointerId, key);
    refreshKeys();
  });
  pad.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    const key = keyAt(e.clientX, e.clientY);
    // 只讓方向鍵可以滑動切換，避免誤觸道具
    const prev = pointers.get(e.pointerId);
    if (key && key !== prev && (key === 'left' || key === 'right') && (prev === 'left' || prev === 'right')) {
      pointers.set(e.pointerId, key);
      refreshKeys();
    }
  });
  const up = (e) => {
    if (pointers.delete(e.pointerId)) refreshKeys();
  };
  pad.addEventListener('pointerup', up);
  pad.addEventListener('pointercancel', up);
  pad.addEventListener('lostpointercapture', up);
  document.addEventListener('contextmenu', (e) => e.preventDefault());

  // 鍵盤也能玩（電腦上測試用）
  const keyMap = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'gas', ArrowDown: 'brake', ' ': 'drift', Shift: 'drift' };
  window.addEventListener('keydown', (e) => {
    if (state.view !== 'pad') return;
    if (e.key === 'z' || e.key === 'Z' || e.key === 'Enter') sendRaw({ t: 'item' });
    const k = keyMap[e.key];
    if (k) {
      pointers.set(`kb-${k}`, k);
      refreshKeys();
      e.preventDefault();
    }
  });
  window.addEventListener('keyup', (e) => {
    const k = keyMap[e.key];
    if (k && pointers.delete(`kb-${k}`)) refreshKeys();
  });

  const autoBtn = $('autoGasBtn');
  const renderAuto = () => {
    autoBtn.setAttribute('aria-pressed', String(state.autoGas));
    autoBtn.textContent = `自動油門：${state.autoGas ? '開' : '關'}`;
    $('gasBtn').hidden = state.autoGas;
  };
  autoBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
  autoBtn.addEventListener('click', () => {
    state.autoGas = !state.autoGas;
    store.set('party.autoGas', state.autoGas ? '1' : '0');
    renderAuto();
    sendControls(true);
  });
  renderAuto();

  // 保險：每秒重送一次目前狀態
  setInterval(() => {
    if (state.view === 'pad') sendControls(true);
  }, 1000);
}

function renderRace(d) {
  if (state.view !== 'pad') show('pad');
  if (d.finished) {
    $('rankText').textContent = `🏁 第 ${d.place} 名`;
  } else {
    $('rankText').textContent = `第 ${d.rank} 名 / ${d.total}`;
  }
  $('lapText').textContent = `圈 ${d.lap}/${d.laps}`;
  const itemBtn = $('itemBtn');
  itemBtn.classList.toggle('ready', !!d.item);
  itemBtn.classList.toggle('rolling', !!d.rolling);
  const iconOf = (id) => (id && Object.hasOwn(ITEMS, id) ? ITEMS[id].icon : '');
  $('itemIcon').textContent = iconOf(d.item) || (d.rolling ? '🎲' : '－');
  $('itemName').textContent = d.item ? d.itemName : d.rolling ? '抽道具中…' : '道具';
  // 備用道具（右下角）、目前道具剩幾次（右上角）、收集到的能量晶片
  $('itemSpare').textContent = iconOf(d.spare);
  $('itemSpare').hidden = !iconOf(d.spare);
  $('itemSpare').title = d.spare ? d.spareName || '' : '';
  $('itemCount').textContent = d.count > 1 ? `×${d.count}` : '';
  $('itemCount').hidden = !(d.count > 1);
  $('coinText').textContent = `🔋 ${d.coins || 0}`;
  const drift = $('driftBtn');
  drift.classList.remove('lv0', 'lv1', 'lv2');
  if (d.drift >= 0) drift.classList.add(`lv${d.drift}`);
}

function bigCount(text, ms = 800) {
  const el = $('bigCount');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(bigCount.t);
  bigCount.t = setTimeout(() => {
    el.hidden = true;
  }, ms);
}

// ---------- 主畫面送來的訊息 ----------
function onGameMessage(d) {
  if (!d || typeof d !== 'object') return;
  switch (d.kind) {
    case 'lobby':
      renderLobby(d);
      break;
    case 'race-start':
      pointers.clear();
      refreshKeys();
      show('pad');
      startPhoneView(d);
      break;
    case 'snap':
      phoneView?.snap(d);
      break;
    case 'race':
      renderRace(d);
      break;
    case 'count':
      if (state.view !== 'pad') show('pad');
      bigCount(String(d.value));
      buzz(30);
      break;
    case 'go':
      bigCount('GO!', 700);
      buzz(80);
      break;
    case 'buzz':
      buzz(d.ms);
      break;
    case 'spectate':
      message('👀', '比賽進行中', '看大螢幕觀戰，下一場就能上場！');
      break;
    case 'results': {
      const medal = ['🥇', '🥈', '🥉'][d.place - 1] || '🏁';
      message(medal, `第 ${d.place} 名`, d.finished ? `共 ${d.total} 台車` : `沒來得及完賽，共 ${d.total} 台車`);
      break;
    }
    case 'results-leader':
      $('msgBtn').hidden = false;
      $('msgBtn').textContent = '再來一場';
      $('msgBtn').onclick = () => sendRaw({ t: 'next' });
      break;
    default:
      break;
  }
}

function connect() {
  if (ws) {
    ws.onclose = null;
    ws.close();
  }
  overlay('連線中…');
  const q = new URLSearchParams({ role: 'controller', room: state.code, cid, name: state.name });
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws?${q}`);
  ws.onmessage = (ev) => {
    let msg;
    try {
      msg = JSON.parse(ev.data);
    } catch {
      return;
    }
    switch (msg.type) {
      case 'joined':
        retry = 0;
        state.me = msg.player;
        document.documentElement.style.setProperty('--me', msg.player.color);
        $('meName').textContent = msg.player.name;
        overlay(msg.screenOnline ? '' : '主畫面離線中，等它回來…');
        sendLoadout();
        if (state.view === 'join') message('⏳', '已加入！', '等待主畫面…');
        break;
      case 'msg':
        onGameMessage(msg.data);
        break;
      case 'screen':
        overlay(msg.online ? '' : '主畫面離線中，等它回來…');
        if (msg.online) sendLoadout(); // 主畫面重整後不記得大家挑了什麼
        break;
      case 'error':
        state.stopped = true;
        overlay('');
        show('join');
        $('codeRow').hidden = false;
        $('joinError').textContent = msg.code === 'NO_ROOM' ? '找不到這個房間，請重新掃描主畫面的 QR Code' : msg.code === 'ROOM_FULL' ? '房間已滿' : '無法加入';
        break;
      case 'room-closed':
        state.stopped = true;
        overlay('');
        message('👋', '房間已關閉', '主畫面已經離開，重新掃描新的 QR Code 就能再加入');
        break;
      case 'replaced':
        state.stopped = true;
        overlay('');
        message('📱', '已在其他分頁連線', '這支手機在別的分頁開了手把', { label: '改用這個分頁', onClick: () => { state.stopped = false; connect(); } });
        break;
      default:
        break;
    }
  };
  ws.onclose = () => {
    if (state.stopped) {
      state.stopped = false;
      return;
    }
    retry++;
    overlay('連線中斷，重新連線中…');
    setTimeout(connect, Math.min(5000, 400 * retry));
  };
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    keepAwake();
    if (state.me && ws && ws.readyState > 1) connect();
  }
});

setupJoin();
setupLobby();
setupGarage();
setupPad();
show('join');
await guessRoom();
// 掃 QR Code 進來而且之前輸入過名字，就直接加入
if (state.code && state.name && params.get('room')) $('joinBtn').click();
