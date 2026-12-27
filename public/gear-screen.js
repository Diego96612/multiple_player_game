// 電腦上的選角色、選車、選配備：每個人一格，手機當遙控器，也可以直接用滑鼠點
import { SLOTS, SLOT_NAMES, STATS, STAT_BASE, STAT_MAX, effectText, optionsOf, statsOf } from './games/kart/loadout.js';
import { createGearView } from './games/kart/gear-view.js';
import { LAST_PAGE } from './gear.js';
import { setIcon } from './pixel.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function icon(name, size = 32, extra = '') {
  const i = el('i', `ico still ${extra}`.trim());
  i.style.setProperty('--s', `${size}px`);
  setIcon(i, name);
  return i;
}

/** 人越多，每一格放的東西越少 */
export const sizeFor = (n) => (n <= 2 ? 'big' : n <= 4 ? 'mid' : n <= 10 ? 'small' : 'tiny');

/**
 * @param {object} o
 * @param {HTMLElement} o.root
 * @param {object} o.THREE
 * @param {(id: number, input: object) => void} o.onAct 有人用滑鼠點了某一格的按鈕
 */
export function createGearScreen({ root, THREE, onAct }) {
  const cards = new Map(); // 玩家 id -> 那一格的元素
  let view = null;
  let broken = false;

  function build(id) {
    const card = el('article', 'gear-card');
    card.dataset.id = String(id);
    const button = (cls, text, act, label) => {
      const b = el('button', cls, text);
      b.type = 'button';
      if (label) b.setAttribute('aria-label', label);
      b.addEventListener('click', () => onAct(id, { act }));
      return b;
    };
    const ui = {
      card,
      name: el('strong', 'gear-name'),
      page: el('span', 'gear-page'),
      pages: el('ol', 'gear-pages'),
      canvas: el('canvas'),
      choice: el('b', 'gear-choice'),
      desc: el('small', 'gear-desc'),
      stats: el('div', 'gear-stats'),
      options: el('div', 'gear-options'),
      back: button('ghost', '上一項', 'back'),
      random: button('ghost', '', 'random', '隨機搭配'),
      reuse: button('ghost', '沿用上次', 'reuse'),
      ok: button('ok', '', 'ok'),
      edit: button('ghost', '', 'edit'),
      slot: '',
    };
    ui.random.append(icon('dice'));
    ui.edit.append(icon('wrench'), '再改一下');
    for (const slot of SLOTS) ui.pages.append(el('li', '', SLOT_NAMES[slot]));
    for (const s of STATS) {
      const row = el('div', 'stat');
      row.dataset.stat = s.key;
      const bar = el('div', 'bar');
      bar.append(el('i'));
      row.append(el('span', '', s.name), bar, el('b'));
      ui.stats.append(row);
    }
    const head = el('header', 'gear-head');
    head.append(ui.name, ui.page);
    const stage = el('div', 'gear-stage');
    const done = el('span', 'gear-done');
    done.append(icon('check', 24), '準備好了');
    stage.append(ui.canvas, done);
    const chooser = el('div', 'gear-chooser');
    const text = el('div', 'gear-text');
    text.append(ui.choice, ui.desc);
    const prev = button('arrow prev', '', 'prev', '上一個');
    const next = button('arrow next', '', 'next', '下一個');
    prev.append(icon('arrow', 32, 'back'));
    next.append(icon('arrow'));
    chooser.append(prev, text, next);
    const foot = el('footer', 'gear-foot');
    foot.append(ui.back, ui.random, ui.reuse, ui.ok, ui.edit);
    card.append(head, ui.pages, stage, chooser, ui.stats, ui.options, foot);
    return ui;
  }

  function fill(ui, p) {
    const slot = SLOTS[p.at];
    const now = optionsOf(slot).find((o) => o.id === p.loadout[slot]);
    ui.card.style.setProperty('--me', p.color);
    ui.card.classList.toggle('ready', p.ready);
    ui.name.textContent = p.name;
    ui.page.textContent = p.ready ? '準備好了' : `${SLOT_NAMES[slot]} ${p.at + 1}/${SLOTS.length}`;
    [...ui.pages.children].forEach((li, i) => {
      li.classList.toggle('done', p.ready || i < p.at);
      li.classList.toggle('now', !p.ready && i === p.at);
    });
    ui.choice.textContent = p.ready ? optionsOf('char').find((o) => o.id === p.loadout.char).name : now.name;
    ui.desc.textContent = p.ready
      ? SLOTS.slice(1).map((s) => optionsOf(s).find((o) => o.id === p.loadout[s]).name).join('・')
      : `${now.desc}（${effectText(now.stats)}）`;
    const total = statsOf(p.loadout);
    for (const row of ui.stats.children) {
      const value = Math.max(0, Math.min(STAT_MAX, total[row.dataset.stat] + STAT_BASE));
      row.querySelector('i').style.width = `${(value / STAT_MAX) * 100}%`;
      row.querySelector('b').textContent = String(value);
    }
    if (ui.slot !== slot) {
      ui.slot = slot;
      ui.options.replaceChildren(...optionsOf(slot).map((o) => {
        const b = el('button', 'option');
        b.type = 'button';
        b.dataset.id = o.id;
        b.append(el('strong', '', o.name), el('em', '', effectText(o.stats)));
        b.addEventListener('click', () => onAct(p.id, { act: 'set', id: o.id }));
        return b;
      }));
    }
    for (const b of ui.options.children) {
      b.setAttribute('aria-pressed', String(b.dataset.id === now.id));
      b.disabled = p.ready;
    }
    ui.back.hidden = p.ready || p.at === 0;
    ui.random.hidden = p.ready;
    ui.reuse.hidden = p.ready || p.at !== 0 || !p.reuse;
    ui.ok.hidden = p.ready;
    ui.ok.textContent = p.at === LAST_PAGE ? '準備好' : '確定';
    ui.edit.hidden = !p.ready;
  }

  return {
    get stats() {
      return view?.stats ?? null;
    },
    /** @param {{id: number, name: string, color: string, at: number, loadout: object, ready: boolean, reuse: boolean}[]} players */
    sync(players) {
      root.dataset.size = sizeFor(players.length);
      root.style.setProperty('--n', String(players.length));
      const ids = new Set(players.map((p) => p.id));
      for (const [id, ui] of cards) {
        if (ids.has(id)) continue;
        ui.card.remove();
        cards.delete(id);
      }
      players.forEach((p, i) => {
        if (!cards.has(p.id)) cards.set(p.id, build(p.id));
        const ui = cards.get(p.id);
        fill(ui, p);
        if (root.children[i] !== ui.card) root.insertBefore(ui.card, root.children[i] ?? null);
      });
      if (!view && !broken) {
        try {
          view = createGearView(THREE);
        } catch (err) {
          // 沒有 WebGL 就只看文字和數值
          console.warn('3D 預覽無法啟動', err);
          broken = true;
        }
      }
      const shown = root.dataset.size === 'tiny' ? [] : players;
      view?.sync(shown.map((p) => ({ id: p.id, canvas: cards.get(p.id).canvas, color: p.color, loadout: p.loadout, gliding: !p.ready && SLOTS[p.at] === 'glider' })));
    },
    /** 離開這一步：3D 要先放掉，比賽才有資源可用 */
    stop() {
      view?.dispose();
      view = null;
      cards.clear();
      root.replaceChildren();
    },
  };
}
