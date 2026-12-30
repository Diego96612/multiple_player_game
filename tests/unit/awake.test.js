import test from 'node:test';
import assert from 'node:assert/strict';
import { createAwake } from '../../public/awake.js';
import { AWAKE_MP4 } from '../../public/awake-media.js';

// 假的 document：只做 awake.js 用到的部分
function fakeDoc({ playFails = false, captureStream = true } = {}) {
  const listeners = new Map();
  const doc = {
    visibilityState: 'visible',
    body: { children: [], append(el) { this.children.push(el); } },
    listeners,
    videos: [],
    canvases: [],
    playFails,
    addEventListener(t, f) { (listeners.get(t) || listeners.set(t, new Set()).get(t)).add(f); },
    removeEventListener(t, f) { listeners.get(t)?.delete(f); },
    fire(t) { for (const f of [...(listeners.get(t) || [])]) f({ type: t }); },
    listenerCount() { return [...listeners.values()].reduce((n, s) => n + s.size, 0); },
    createElement(tag) {
      if (tag === 'canvas') {
        const c = {
          draws: 0,
          tracks: [],
          getContext: () => ({ fillRect() { c.draws++; } }),
        };
        if (captureStream) c.captureStream = () => ({ getTracks: () => c.tracks });
        if (captureStream) c.tracks.push({ stopped: false, stop() { this.stopped = true; } });
        doc.canvases.push(c);
        return c;
      }
      assert.equal(tag, 'video');
      const own = new Map();
      const v = {
        paused: true,
        attrs: {},
        style: {},
        plays: 0,
        duration: 12,
        currentTime: 0,
        setAttribute(k, val) { this.attrs[k] = val; },
        addEventListener(t, f) { (own.get(t) || own.set(t, []).get(t)).push(f); },
        emit(t) { for (const f of own.get(t) || []) f(); },
        async play() {
          this.plays++;
          if (doc.playFails) throw new Error('NotAllowedError');
          this.paused = false;
        },
        pause() {
          if (this.paused) return;
          this.paused = true;
          this.emit('pause');
        },
      };
      doc.videos.push(v);
      return v;
    },
  };
  return doc;
}

// 假的計時器：不真的等，手動觸發
function fakeTimers() {
  const t = { fns: new Map(), n: 0, cleared: 0 };
  t.setInterval = (f) => { t.fns.set(++t.n, f); return t.n; };
  t.clearInterval = (id) => { if (t.fns.delete(id)) t.cleared++; };
  t.tick = () => { for (const f of [...t.fns.values()]) f(); };
  return t;
}

// 假的 iOS navigator：有 standalone（iOS WebKit 才有）
const iosNav = (extra = {}) => ({ standalone: false, audioSession: { type: 'auto' }, mediaSession: { playbackState: 'playing' }, ...extra });

// 假的 wakeLock：可以讓 request 被拒絕、可以由系統釋放
function fakeNav({ deny = false } = {}) {
  const nav = {
    requests: 0,
    deny,
    sentinels: [],
    wakeLock: {
      async request(type) {
        assert.equal(type, 'screen');
        nav.requests++;
        if (nav.deny) throw new Error('NotAllowedError');
        const h = new Set();
        const s = {
          released: false,
          addEventListener(t, f) { assert.equal(t, 'release'); h.add(f); },
          async release() { if (s.released) return; s.released = true; for (const f of h) f(); },
          systemRelease() { s.released = true; for (const f of h) f(); },
        };
        nav.sentinels.push(s);
        return s;
      },
    },
  };
  return nav;
}

const tick = () => new Promise((r) => setImmediate(r));

test('有 Wake Lock：start 取得鎖，不建立備用影片，stop 釋放', async () => {
  const nav = fakeNav();
  const doc = fakeDoc();
  const a = createAwake({ nav, doc, timers: fakeTimers() });
  assert.equal(a.mode, null);
  await a.start();
  assert.equal(a.mode, 'lock');
  assert.equal(a.wanted, true);
  assert.equal(nav.requests, 1);
  assert.equal(doc.videos.length, 0);
  await a.start();
  assert.equal(nav.requests, 1, '重複 start 不重複取得');
  a.stop();
  await tick();
  assert.equal(a.mode, null);
  assert.equal(a.wanted, false);
  assert.equal(nav.sentinels[0].released, true);
});

test('系統自己釋放鎖：看得到分頁就重新取得，分頁在背景就等切回來', async () => {
  const nav = fakeNav();
  const doc = fakeDoc();
  const a = createAwake({ nav, doc, timers: fakeTimers() });
  await a.start();
  nav.sentinels[0].systemRelease();
  await tick();
  assert.equal(nav.requests, 2, '釋放後馬上重新取得');
  assert.equal(a.mode, 'lock');

  doc.visibilityState = 'hidden';
  nav.sentinels[1].systemRelease(); // 切到背景時系統一定會放掉
  await tick();
  assert.equal(nav.requests, 2, '背景不要硬要，會被拒絕');
  assert.equal(a.mode, null);
  doc.visibilityState = 'visible';
  doc.fire('visibilitychange');
  await tick();
  assert.equal(nav.requests, 3);
  assert.equal(a.mode, 'lock');
  doc.fire('visibilitychange');
  await tick();
  assert.equal(nav.requests, 3, '已經有鎖就不再要');
});

test('Wake Lock 被拒絕：退到 canvas 串流，srcObject 是串流、靜音、看不見也點不到，stop 停掉計時器與 track', async () => {
  const nav = fakeNav({ deny: true });
  const doc = fakeDoc();
  const timers = fakeTimers();
  const a = createAwake({ nav, doc, timers });
  await a.start();
  assert.equal(a.mode, 'video');
  const [v] = doc.videos;
  const [c] = doc.canvases.slice(-1);
  assert.equal(doc.body.children[0], v);
  assert.ok(v.srcObject, '接到 canvas 的串流');
  assert.equal(v.srcObject.getTracks()[0], c.tracks[0]);
  assert.equal([c.width, c.height].join('x'), '16x16');
  assert.equal(v.muted, true);
  assert.ok('playsinline' in v.attrs);
  assert.equal(v.src, undefined, '不是檔案');
  assert.equal(v.style.cssText.includes('pointer-events:none'), true);
  const d0 = c.draws;
  timers.tick();
  assert.equal(c.draws, d0 + 1, '定時重畫，串流才有影格');
  a.stop();
  assert.equal(v.paused, true);
  assert.equal(c.tracks[0].stopped, true, 'track 停掉');
  assert.equal(timers.fns.size, 0, '計時器停掉');
  assert.equal(v.srcObject, null);
  assert.equal(a.mode, null);
});

test('沒有 navigator.wakeLock（區網 http）：直接用串流；重複 start 不重複 play；再 start 會重新接串流', async () => {
  const doc = fakeDoc();
  const timers = fakeTimers();
  const a = createAwake({ nav: {}, doc, timers });
  await a.start();
  assert.equal(a.mode, 'video');
  await a.start();
  assert.equal(doc.videos[0].plays, 1);
  a.stop();
  await a.start();
  assert.equal(a.mode, 'video');
  assert.equal(doc.videos.length, 1);
  assert.equal(timers.fns.size, 1);
  assert.equal(doc.canvases.filter((c) => c.tracks.length).length >= 3, true, '每次重新接串流都是新的 canvas');
});

test('iOS：用含音軌的 mp4 檔，不 loop、不 muted，audioSession 設 ambient、停止後還原', async () => {
  const nav = iosNav();
  const doc = fakeDoc();
  const a = createAwake({ nav, doc, timers: fakeTimers() });
  await a.start();
  const [v] = doc.videos;
  assert.equal(a.mode, 'video');
  assert.equal(v.src, AWAKE_MP4);
  assert.equal(v.srcObject, undefined, 'iOS 的 canvas 串流不算，不能用');
  assert.equal('loop' in v.attrs || v.loop === true, false, '有 loop 的影片 iOS 不擋休眠');
  assert.equal('muted' in v.attrs || v.muted === true, false, '靜音的影片 iOS 不擋休眠');
  assert.ok('playsinline' in v.attrs);
  assert.equal(nav.audioSession.type, 'ambient');
  assert.equal(nav.mediaSession.playbackState, 'none');
  a.stop();
  assert.equal(nav.audioSession.type, 'auto', '還原');
  assert.equal(v.paused, true);
});

test('iOS：快播完時跳回開頭，ended 之後接著重播，stop 之後不再跳也不再播', async () => {
  const doc = fakeDoc();
  const a = createAwake({ nav: iosNav(), doc, timers: fakeTimers() });
  await a.start();
  const [v] = doc.videos;
  v.currentTime = 5;
  v.emit('timeupdate');
  assert.equal(v.currentTime, 5, '還早，不跳');
  v.currentTime = 11;
  v.emit('timeupdate');
  assert.equal(v.currentTime, 0, '快結束就跳回去');

  v.currentTime = 12;
  v.paused = true; // 播到結尾
  v.emit('ended');
  await tick();
  assert.equal(v.currentTime, 0);
  assert.equal(a.mode, 'video', 'ended 之後重播');

  a.stop();
  v.paused = false;
  v.currentTime = 11.5;
  v.emit('timeupdate');
  assert.equal(v.currentTime, 11.5, '停止後不再跳');
  const plays = v.plays;
  v.paused = true;
  v.emit('ended');
  await tick();
  assert.equal(v.plays, plays, '停止後不再重播');
});

test('沒有 captureStream 的瀏覽器退回播 mp4 檔；沒有手勢播不起來就等下一次觸控再補', async () => {
  const doc = fakeDoc({ playFails: true, captureStream: false });
  const a = createAwake({ nav: {}, doc, timers: fakeTimers() });
  await a.start();
  assert.equal(doc.videos[0].src, AWAKE_MP4);
  assert.equal(a.mode, null);
  assert.equal(a.wanted, true);
  doc.playFails = false;
  doc.fire('touchend');
  await tick();
  assert.equal(a.mode, 'video');
  const plays = doc.videos[0].plays;
  doc.fire('click');
  await tick();
  assert.equal(doc.videos[0].plays, plays, '已經在播，不再 play');
});

test('串流影片被系統暫停時接著播，切分頁回來也會補', async () => {
  const doc = fakeDoc();
  const a = createAwake({ nav: {}, doc, timers: fakeTimers() });
  await a.start();
  const [v] = doc.videos;
  v.pause();
  await tick();
  assert.equal(a.mode, 'video', '被暫停就接著播');
  doc.visibilityState = 'hidden';
  v.pause();
  await tick();
  assert.equal(a.mode, null, '背景時不硬播');
  doc.visibilityState = 'visible';
  doc.fire('visibilitychange');
  await tick();
  assert.equal(a.mode, 'video');
});

test('備用影片 stop 後再 start，Wake Lock 恢復時影片保持暫停、串流已停', async () => {
  const nav = fakeNav({ deny: true });
  const doc = fakeDoc();
  const a = createAwake({ nav, doc, timers: fakeTimers() });
  await a.start();
  assert.equal(a.mode, 'video');
  a.stop();
  nav.deny = false;
  await a.start();
  assert.equal(a.mode, 'lock');
  assert.equal(doc.videos[0].paused, true);
  assert.equal(doc.videos.length, 1);
});

test('stop 之後不再取得：切分頁、觸控、系統釋放都不會再開；請求中途 stop 會把鎖放掉', async () => {
  const nav = fakeNav();
  const doc = fakeDoc();
  const a = createAwake({ nav, doc, timers: fakeTimers() });
  await a.start();
  a.stop();
  await tick();
  assert.equal(doc.listenerCount(), 0, '監聽器都拿掉');
  doc.fire('visibilitychange');
  doc.fire('touchend');
  nav.sentinels[0].systemRelease();
  await tick();
  assert.equal(nav.requests, 1);
  assert.equal(a.mode, null);

  const p = a.start(); // 請求還沒回來就 stop
  a.stop();
  await p;
  await tick();
  assert.equal(a.mode, null);
  assert.equal(nav.sentinels[1].released, true);
  assert.equal(doc.videos.length, 0, '停掉了就不要退到備用影片');
});

test('stop 後可以再 start', async () => {
  const nav = fakeNav();
  const doc = fakeDoc();
  const a = createAwake({ nav, doc, timers: fakeTimers() });
  await a.start();
  a.stop();
  await a.start();
  assert.equal(a.mode, 'lock');
  assert.equal(nav.requests, 2);
});

test('備用影片檔：mp4 是很小的 data URI', () => {
  assert.match(AWAKE_MP4, /^data:video\/mp4;base64,[A-Za-z0-9+/=]+$/);
  assert.ok(AWAKE_MP4.length < 10_000);
  // iOS 只有「有聲音軌」的影片才擋休眠：mp4 的 hdlr 要有 vide 與 soun 兩軌，聲音是 AAC（mp4a）
  const bytes = Buffer.from(AWAKE_MP4.split(',')[1], 'base64').toString('latin1');
  for (const kind of ['vide', 'soun', 'mp4a', 'avc1']) assert.ok(bytes.includes(kind), kind);
});
