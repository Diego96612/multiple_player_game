// 手機手把：掃 QR Code 進來，按鈕狀態即時送到主畫面
import { ITEMS, ITEM_IDS, itemCards } from './games/kart/items.js';
import { CONFIG } from './games/kart/engine.js';
import { createPhoneView } from './games/kart/phone-view.js';
import { STEP_NAMES } from './flow.js';
import { CLASSES, DEFAULT_LOADOUT, SLOTS, SLOT_NAMES, cleanClass, cleanLoadout, effectText, optionsOf } from './games/kart/loadout.js';
import { LAST_PAGE } from './gear.js';
import { installTheme, setIcon } from './pixel.js';
import { netQuality, NET_LABELS, PING_EVERY_MS } from './net-quality.js';
import { awake } from './awake.js';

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

// 這個分頁正在哪個房間裡：重新整理會自動回去，重新掃 QR Code（新分頁）則會再問一次名字
const tab = {
  get room() {
    try {
      return sessionStorage.getItem('party.in') || '';
    } catch {
      return '';
    }
  },
  set room(code) {
    try {
      sessionStorage.setItem('party.in', code);
    } catch {
      // 無痕模式可能不能存，頂多重整後要再按一次加入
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
  saved: store.get('party.loadout') !== '', // 有沒有上次的搭配可以沿用
  code: (params.get('room') || store.get('party.room')).toUpperCase().replace(/[^A-Z]/g, ''),
  name: store.get('party.name'),
  me: null,
  renaming: false,
  view: 'join',
  lobby: null,
  keys: { left: false, right: false, brake: false },
  drift: false, // 煞車按著、而且按下時或按著的期間轉過彎：一直到放開煞車才結束
  lastSent: '',
  stopped: false,
  // 連線品質：每隔幾秒量一次 手機 → 伺服器 → 主畫面 → 伺服器 → 手機 的往返時間
  net: { rtt: null, quality: 'wait', seq: 0, sentAt: new Map(), missed: 0 },
};
window.__pad = state;

let ws = null;
let retry = 0;
let awakeOffTimer = 0; // 斷線太久就不再保持螢幕亮著
const AWAKE_GRACE_MS = 5 * 60_000;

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
  $('view3dError').hidden = true;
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
    // 手機不支援 WebGL、或車子模型下載失敗，就退回純手把看電視玩，並寫出原因
    console.warn('3D 畫面無法啟動', err);
    $('view3dError').textContent = `3D 畫面無法啟動，請看電視玩。原因：${err.message}`;
    $('view3dError').hidden = false;
    $('padView').classList.remove('view3d');
  }
}

function show(view) {
  state.view = view;
  if (view !== 'join') state.renaming = false;
  if (view !== 'pad') stopPhoneView();
  for (const v of ['join', 'lobby', 'remote', 'pad', 'msg']) $(`${v}View`).hidden = v !== view;
}

function overlay(text) {
  $('overlay').hidden = !text;
  $('overlayText').textContent = text || '';
}

function message(icon, title, text, btn) {
  setIcon($('msgIcon'), icon);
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
  // 油門固定自動；轉彎時按煞車就是甩尾，兩個都按時由引擎決定，速度太低才當煞車
  const ctl = {
    t: 'ctl',
    s: (k.right ? 1 : 0) - (k.left ? 1 : 0),
    g: !k.brake || state.drift,
    b: k.brake,
    d: state.drift,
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

// ---------- 加入 ----------
function showJoin(renaming = false) {
  $('joinTitle').textContent = renaming ? '改名字' : '加入派對';
  $('joinBtn').textContent = renaming ? '改好了' : '加入';
  $('renameCancel').hidden = !renaming;
  $('joinError').textContent = '';
  $('nameInput').value = state.name;
  show('join');
  state.renaming = renaming;
}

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
    // 區網是 4 碼，外網開啟時是 6 碼；長度不對就先提醒，不要白白用掉錯誤次數
    if (code.length !== 4 && code.length !== 6) {
      $('joinError').textContent = '房間代碼是 4 或 6 個英文字母，請看主畫面';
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
    awake.start(); // 在點擊裡開始，備用影片才播得出來；重新整理自動重連沒有手勢，等第一次觸控再補
    connect();
  };
  $('joinBtn').addEventListener('click', go);
  $('nameInput').addEventListener('keydown', (e) => e.key === 'Enter' && go());
  $('codeInput').addEventListener('keydown', (e) => e.key === 'Enter' && go());
  // 點一下就全選，直接打新名字會蓋掉上次的
  $('nameInput').addEventListener('focus', () => $('nameInput').select());
  $('renameBtn').addEventListener('click', () => {
    showJoin(true);
    $('nameInput').focus();
  });
  $('renameCancel').addEventListener('click', () => {
    show('lobby');
    if (state.lobby) renderLobby(state.lobby);
  });
}

async function guessRoom() {
  if (state.code) return;
  try {
    const r = await fetch('/api/rooms');
    if (!r.ok) return; // 外網不提供房間清單，一定要有代碼
    const rooms = await r.json();
    if (rooms.length === 1) {
      state.code = rooms[0].code;
      $('codeInput').value = state.code;
    }
  } catch {
    // 沒關係，讓玩家自己輸入
  }
}

// ---------- 選角色與配備：畫面在電腦上，手機只是遙控器 ----------
const optionOf = (slot) => optionsOf(slot).find((o) => o.id === state.loadout[slot]);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function sendLoadout() {
  sendRaw({ t: 'pick', loadout: state.loadout, saved: state.saved });
}

/** 電腦上選好的搭配存在手機裡，下次加入時直接帶進去 */
function keepLoadout(loadout) {
  state.loadout = cleanLoadout(loadout);
  store.set('party.loadout', JSON.stringify(state.loadout));
  state.saved = true;
}

function renderRemote({ gear, leader }) {
  const slot = SLOTS[gear.at];
  const now = optionOf(slot);
  $('pickTitle').textContent = `選${SLOT_NAMES[slot]} ${gear.at + 1}/${SLOTS.length}`;
  $('pickName').textContent = now.name;
  $('pickDesc').textContent = now.desc;
  $('pickEffect').textContent = effectText(now.stats);
  $('pickTrack').hidden = !leader;
  $('pickBack').hidden = gear.at === 0;
  $('pickReuse').hidden = gear.at !== 0 || !gear.reuse;
  $('pickOk').textContent = gear.at === LAST_PAGE ? '準備好' : '確定，下一項';
}

function setupRemote() {
  for (const b of document.querySelectorAll('[data-act]')) {
    b.addEventListener('click', () => {
      sendRaw({ t: 'gear', act: b.dataset.act, at: state.lobby?.gear?.at });
      buzz(15);
    });
  }
  $('pickTrack').addEventListener('click', () => sendStep(-1));
  $('editGear').addEventListener('click', () => sendRaw({ t: 'gear', act: 'edit' }));
}

// ---------- 大廳 ----------
const sendStep = (dir) => sendRaw({ t: 'step', dir, from: state.lobby?.step });

const LEADER_TITLES = { join: '人都到齊了嗎？', speed: '選速度', track: '選地圖', items: '認識道具' };

/** 道具說明（可捲動）：圖、名稱、短說明，內容和主畫面同一來源；圖載不到就用像素圖示 */
function buildItemRef() {
  const box = $('itemRef');
  if (box.childElementCount) return;
  const { items, rules } = itemCards(CONFIG);
  for (const c of [...items, ...rules]) {
    const row = el('div', 'ref-row');
    row.dataset.item = c.id;
    const art = el('span', 'ref-art');
    const img = new Image();
    img.alt = '';
    img.addEventListener('error', () => {
      const ico = el('i', 'ico');
      setIcon(ico, c.icon);
      img.replaceWith(ico);
    });
    img.src = c.art;
    art.append(img);
    const text = el('span', 'ref-text');
    text.append(el('strong', '', c.name), el('small', '', c.desc));
    row.append(art, text);
    box.append(row);
  }
}

function renderLobby(data) {
  const { step, leader, ready, settings } = data;
  state.lobby = data;
  if (data.gear) keepLoadout(data.gear.loadout);
  if (state.renaming) return; // 正在打名字，不要把畫面切走
  if (step === 'gear' && !ready) {
    if (!data.gear) return; // 電腦還沒收到上次的搭配，馬上會再送一次
    show('remote');
    renderRemote(data);
    return;
  }
  show('lobby');
  const cc = cleanClass(settings.cc);
  const track = data.tracks.find((t) => t.id === settings.trackId);
  $('stepTitle').textContent = step === 'gear' ? '準備好了' : leader ? LEADER_TITLES[step] : step === 'join' ? '已加入！' : step === 'items' ? '隊長正在講解道具…' : `隊長正在選${STEP_NAMES[step]}…`;
  $('lobbyText').textContent = step === 'gear'
    ? `${data.readyCount} / ${data.count} 人準備好了`
    : `目前 ${data.count} 位玩家${!leader && step === 'join' ? '，等待隊長開始…' : ''}`;
  $('choiceText').textContent = step === 'join' ? '' : `${CLASSES[cc].name}・${track?.name ?? ''}・${settings.laps} 圈`;
  $('gearSummary').textContent = SLOTS.map((slot) => optionOf(slot).name).join('・');
  $('gearSummary').hidden = $('editGear').hidden = step !== 'gear';
  $('leaderPanel').hidden = !leader;
  // 隊長選東西時把其他文字收起來，小手機不用捲動就按得到「下一步」
  const choosing = step === 'items' || (leader && (step === 'speed' || step === 'track'));
  buildItemRef();
  $('itemRef').hidden = step !== 'items';
  $('lobbyView').classList.toggle('choosing', choosing);
  $('lobbyText').hidden = $('choiceText').hidden = $('padTip').hidden = choosing;
  for (const el of document.querySelectorAll('[data-panel]')) el.hidden = el.dataset.panel !== step;
  $('backBtn').hidden = step === 'join';
  $('nextBtn').hidden = step === 'gear';
  $('nextBtn').textContent = step === 'join' ? '到齊了，開始選' : '下一步';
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
  const { left, right, brake } = state.keys;
  state.drift = brake && (state.drift || left || right);
  $('brakeText').textContent = state.drift ? '甩尾' : '煞車';
  for (const el of document.querySelectorAll('.pad [data-key]')) el.classList.toggle('on', active.has(el.dataset.key));
  sendControls();
}

/** 階梯圓的裁切範圍：直徑 n 格、一列一列的硬邊，座標用百分比，所以大小怎麼變都是同一個形狀 */
function discPath(n) {
  const r = n / 2;
  const half = Array.from({ length: n }, (_, j) => Math.round(Math.sqrt(r * r - (j + 0.5 - r) ** 2)));
  const pct = (v) => `${+((v / n) * 100).toFixed(3)}%`;
  const right = half.flatMap((h, j) => [`${pct(r + h)} ${pct(j)}`, `${pct(r + h)} ${pct(j + 1)}`]);
  const left = half.flatMap((h, j) => [`${pct(r - h)} ${pct(j)}`, `${pct(r - h)} ${pct(j + 1)}`]).reverse();
  return `polygon(${[...right, ...left].join(',')})`;
}

function setupPad() {
  for (const n of [6, 8, 10, 12, 14, 16]) document.documentElement.style.setProperty(`--p${n}`, discPath(n));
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
    // 只讓左右轉可以滑動切換，避免誤觸煞車與道具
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
  const keyMap = { ArrowLeft: 'left', ArrowRight: 'right', ArrowDown: 'brake', ' ': 'brake', Shift: 'brake' };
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

  // 保險：每秒重送一次目前狀態
  setInterval(() => {
    if (state.view === 'pad') sendControls(true);
  }, 1000);
}

// 道具格用 item-art 的圖（先全部載好）；載不到才退回像素圖示。抽道具時用同一批圖輪播
const art = new Map(); // 圖檔名 -> 'wait' | 'ok' | 'fail'
function preloadArt() {
  for (const id of [...ITEM_IDS, 'coin', 'box']) {
    const im = new Image();
    art.set(id, 'wait');
    im.onload = () => art.set(id, im.naturalWidth > 0 ? 'ok' : 'fail');
    im.onerror = () => art.set(id, 'fail');
    im.src = `/games/kart/item-art/${id}.png`;
  }
}
preloadArt();
// 道具兩格：按鈕上的大圖是手上的（itemArt），右上角的小圖是下一個（nextArt），兩格各自輪播
const rollTimers = { item: 0, next: 0 };
function paintItemSlot(slot, id, icon) {
  const img = $(`${slot}Art`);
  const ico = $(`${slot}Icon`);
  const ok = id && art.get(id) === 'ok';
  img.hidden = !ok;
  ico.hidden = !!ok;
  if (ok) {
    const url = `/games/kart/item-art/${id}.png`;
    if (!img.src.endsWith(url)) img.src = url;
  }
  setIcon(ico, icon); // 圖也先設好，圖片載不到或換掉時才接得上
}
function showItemSlot(slot, item, rolling) {
  const known = item && Object.hasOwn(ITEMS, item);
  if (rolling && !known) {
    if (!rollTimers[slot]) {
      let n = slot === 'next' ? 3 : 0;
      rollTimers[slot] = setInterval(() => {
        const id = ITEM_IDS[n++ % ITEM_IDS.length];
        paintItemSlot(slot, id, ITEMS[id].icon);
      }, 90);
    }
    return;
  }
  clearInterval(rollTimers[slot]);
  rollTimers[slot] = 0;
  if (known) paintItemSlot(slot, item, ITEMS[item].icon);
  else paintItemSlot(slot, '', '');
}
function showCoinArt() {
  const ok = art.get('coin') === 'ok';
  const img = $('coinArt');
  if (ok && !img.src) img.src = '/games/kart/item-art/coin.png';
  img.hidden = !ok;
  $('coinIco').hidden = ok;
}

function renderRace(d) {
  if (state.view !== 'pad') show('pad');
  if (d.finished) {
    $('rankText').textContent = `完賽 第 ${d.place} 名`;
  } else {
    $('rankText').textContent = `第 ${d.rank} 名 / ${d.total}`;
  }
  $('lapText').textContent = `圈 ${d.lap}/${d.laps}`;
  const itemBtn = $('itemBtn');
  itemBtn.classList.toggle('ready', !!d.item);
  itemBtn.classList.toggle('rolling', !!d.rolling);
  const iconOf = (id) => (id && Object.hasOwn(ITEMS, id) ? ITEMS[id].icon : '');
  showItemSlot('item', d.item, !!d.rolling);
  showItemSlot('next', d.next, !!d.nextRolling);
  const next = $('nextSlot');
  next.hidden = !d.next && !d.nextRolling;
  next.classList.toggle('rolling', !!d.nextRolling);
  showCoinArt();
  itemBtn.setAttribute('aria-label', d.item ? `使用道具：${d.itemName}` : '使用道具');
  // 收集到的能量晶片
  $('coinText').textContent = String(d.coins || 0);
  const brake = $('brakeBtn');
  brake.classList.remove('lv0', 'lv1', 'lv2');
  if (d.drift >= 0) brake.classList.add(`lv${d.drift}`);
}

function bigCount(text, ms = 800) {
  const el = $('bigCount');
  el.firstElementChild.textContent = text;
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
      // 斷線重連時主畫面也會補送這一則：已經在開車就不要把正按著的鍵清掉
      if (state.view !== 'pad') {
        pointers.clear();
        refreshKeys();
      }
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
    case 'pong':
      onPong(d);
      break;
    case 'spectate':
      message('eye', '比賽進行中', '看大螢幕觀戰，下一場就能上場！');
      break;
    case 'podium':
      // 頒獎中：顯示自己的名次（不完賽的人不上台，也照樣看得到名次）
      message(d.place <= 3 && d.finished ? 'trophy' : 'flag', `第 ${d.place} 名`, d.finished ? (d.place <= 3 ? '頒獎典禮進行中，看大螢幕！' : `頒獎典禮進行中，共 ${d.total} 台車`) : `沒來得及完賽，共 ${d.total} 台車`);
      break;
    case 'podium-leader':
      $('msgBtn').hidden = false;
      $('msgBtn').textContent = '略過';
      // 按一次就收起來，連點兩下不會把名次表也一起跳過
      $('msgBtn').onclick = () => {
        $('msgBtn').hidden = true;
        sendRaw({ t: 'next', at: 'podium' }); // 帶頒獎標記：播完的瞬間才按到時，名次表不會當成再來一場
      };
      break;
    case 'results': {
      message(d.place <= 3 ? 'trophy' : 'flag', `第 ${d.place} 名`, d.finished ? `共 ${d.total} 台車` : `沒來得及完賽，共 ${d.total} 台車`);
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

function joinErrorText(msg) {
  switch (msg.code) {
    case 'NO_ROOM':
      return '找不到這個房間，請重新掃描主畫面的 QR Code，或確認房間代碼';
    case 'ROOM_FULL':
      return '房間已滿';
    case 'LOCKED': {
      const min = Math.max(1, Math.ceil((Number(msg.retryAfter) || 600) / 60));
      return `房間代碼錯太多次，請 ${min} 分鐘後再試，或直接掃主畫面的 QR Code`;
    }
    case 'BUSY':
      return '目前連線的人太多，請稍後再試';
    default:
      return '無法加入';
  }
}

// ---------- 連線品質 ----------
function renderNet() {
  const { quality, rtt } = state.net;
  for (const el of document.querySelectorAll('.net[data-mine]')) {
    el.dataset.q = quality;
    const label = NET_LABELS[quality];
    el.title = rtt != null && quality !== 'wait' ? `連線品質：${label}（往返 ${rtt} 毫秒）` : `連線品質：${label}`;
    el.setAttribute('aria-label', el.title);
    el.querySelector('b').textContent = label;
  }
}

function ping() {
  const n = state.net;
  if (!ws || ws.readyState !== WebSocket.OPEN || !state.me) return;
  // 上一次的還沒回來就算漏掉一次，連續漏掉代表網路很差或主畫面卡住
  if (n.sentAt.size) {
    n.missed++;
    n.sentAt.clear();
  }
  n.seq++;
  n.sentAt.set(n.seq, performance.now());
  // 順便把自己量到的結果告訴主畫面，主畫面的玩家名單會顯示
  sendRaw({ t: 'ping', n: n.seq, rtt: n.rtt, q: n.quality });
  const q = netQuality(n.rtt, n.missed);
  if (q !== n.quality) {
    n.quality = q;
    renderNet();
  }
}

function onPong(d) {
  const n = state.net;
  const at = n.sentAt.get(d.n);
  if (at == null) return;
  n.sentAt.delete(d.n);
  n.missed = 0;
  n.rtt = Math.round(performance.now() - at);
  n.quality = netQuality(n.rtt, 0);
  renderNet();
}

setInterval(ping, PING_EVERY_MS);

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
        clearTimeout(awakeOffTimer);
        awake.start();
        state.me = msg.player;
        tab.room = state.code;
        document.documentElement.style.setProperty('--me', msg.player.color);
        $('meName').textContent = msg.player.name;
        overlay(msg.screenOnline ? '' : '主畫面離線中，等它回來…');
        sendLoadout();
        // 斷線重連後馬上送一次目前按鍵狀態（主畫面在斷線時把這台車的操作歸零了）
        state.lastSent = '';
        if (state.view === 'pad') sendControls(true);
        ping();
        if (state.view === 'join') message('hourglass', '已加入！', '等待主畫面…');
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
        awake.stop();
        overlay('');
        tab.room = '';
        showJoin();
        $('codeRow').hidden = false;
        $('joinError').textContent = joinErrorText(msg);
        break;
      case 'room-closed':
        state.stopped = true;
        awake.stop();
        tab.room = '';
        overlay('');
        message('wifi', '房間已關閉', '主畫面已經離開，重新掃描新的 QR Code 就能再加入');
        break;
      case 'replaced':
        state.stopped = true;
        awake.stop();
        overlay('');
        message('phone', '已在其他分頁連線', '這支手機在別的分頁開了手把', { label: '改用這個分頁', onClick: () => { state.stopped = false; connect(); } });
        break;
      default:
        break;
    }
  };
  ws.onclose = () => {
    state.net.sentAt.clear();
    state.net.quality = 'bad';
    renderNet();
    if (state.stopped) {
      state.stopped = false;
      return;
    }
    retry++;
    clearTimeout(awakeOffTimer);
    awakeOffTimer = setTimeout(() => awake.stop(), AWAKE_GRACE_MS);
    overlay('連線中斷，重新連線中…');
    setTimeout(connect, Math.min(5000, 400 * retry));
  };
}

// 切到別的 App、來電、鎖螢幕時手指離開了也收不到放開的事件：當作全部放開
function releaseAll() {
  if (!pointers.size) return;
  pointers.clear();
  refreshKeys();
}
window.addEventListener('blur', releaseAll);
window.addEventListener('pagehide', releaseAll);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') releaseAll();
  if (document.visibilityState === 'visible') {
    if (state.me && ws && ws.readyState > 1) connect();
  }
});

installTheme();
setupJoin();
setupLobby();
setupRemote();
setupPad();
show('join');
await guessRoom();
// 同一個分頁重新整理：直接回到剛才的房間；重新掃 QR Code 進來則先確認這次的名字
if (state.code && state.name && tab.room === state.code) $('joinBtn').click();
