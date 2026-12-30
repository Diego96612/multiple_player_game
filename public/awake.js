// 玩的時候不讓螢幕關掉、不進螢幕保護程式（主畫面與手機共用）
// 1. 有 navigator.wakeLock（安全連線：https 或 localhost）就用它；切回分頁、系統自己釋放時重新取得
// 2. 沒有（區網 http）或被拒絕（例如省電模式）就退到看不見的備用影片。兩大瀏覽器擋休眠的條件不一樣，要分開做，不要「統一」成同一支影片：
//    - Chrome（Android）：Blink 的 video_wake_lock.cc、VideoWakeLock::ShouldBeActive()，影片要「大於畫面 20%」、「有聲音軌且音量大於 0」、
//      「是 MediaStream（srcObject）」三選一；所以用 16×16 canvas 的 captureStream() 接到 srcObject，靜音、定時重畫讓串流一直有影格
//    - iOS（所有 iOS 瀏覽器都是 WebKit）：WebKit 的 HTMLMediaElement::shouldDisableSleep()，loop 為真就不擋，而且要「有聲音軌、沒有靜音」；
//      canvas 的串流不算。所以用含無聲 AAC 音軌的 mp4，不設 loop、不 muted，快播完時自己跳回開頭
// 不靜音的影片一定要在使用者手勢裡 play() 才會成功，所以 start() 請在點擊裡呼叫；沒有手勢時會等下一次觸控或按鍵再補
import { AWAKE_MP4 } from './awake-media.js';

const GESTURES = ['pointerup', 'touchend', 'click', 'keydown'];
const STREAM_SIZE = 16;
const REPAINT_MS = 1000; // 串流每秒重畫一次，顏色只差 1/255，看不出來
const LOOP_BACK_S = 1.5; // 離結尾這麼近就跳回開頭

export function createAwake({ nav = globalThis.navigator, doc = globalThis.document, timers = globalThis } = {}) {
  // iOS 判斷：只有 iOS 的 WebKit（Safari、iOS 上的 Chrome 都一樣）有 navigator.standalone；桌面 Safari、Chrome 沒有，不靠 userAgent
  const ios = !!nav && 'standalone' in nav;
  let wanted = false;
  let sentinel = null; // Wake Lock 目前拿到的鎖
  let requesting = false;
  let video = null;
  let fileMode = ios; // 用 mp4 檔；否則用 canvas 串流（瀏覽器沒有 captureStream 時也退回檔案）
  let stream = null;
  let canvas = null;
  let timer = 0;
  let savedAudioType;
  let listening = false;

  const visible = () => doc.visibilityState !== 'hidden';
  const active = () => !!sentinel || (!!video && !video.paused);

  function ensureVideo() {
    if (video) return video;
    video = doc.createElement('video');
    video.id = 'awakeVideo';
    video.setAttribute('playsinline', '');
    video.disableRemotePlayback = true;
    video.setAttribute('aria-hidden', 'true');
    video.tabIndex = -1;
    // 透明、墊在最底下、不吃點擊（不用 display:none，免得被當成沒在顯示）
    video.style.cssText = 'position:fixed;left:0;top:0;width:64px;height:64px;opacity:0.01;pointer-events:none;z-index:-1';
    fileMode = ios || typeof doc.createElement('canvas').captureStream !== 'function';
    if (fileMode) {
      video.src = AWAKE_MP4; // 不可 muted、不可 loop，見上面 iOS 的條件
      // 不用 loop，快播完就跳回開頭；真的播到結尾（ended）也接著重播
      video.addEventListener('timeupdate', () => {
        if (wanted && !video.paused && video.duration - video.currentTime < LOOP_BACK_S) video.currentTime = 0;
      });
      video.addEventListener('ended', () => {
        if (!wanted || sentinel || !visible()) return;
        video.currentTime = 0;
        playVideo();
      });
    } else {
      video.muted = true;
      video.setAttribute('muted', '');
    }
    // 被系統暫停（來電、切換 App 回來）時接著播
    video.addEventListener('pause', () => {
      if (wanted && !sentinel && visible()) playVideo();
    });
    doc.body.append(video);
    return video;
  }

  function attachStream() {
    canvas = doc.createElement('canvas');
    canvas.width = canvas.height = STREAM_SIZE;
    const g = canvas.getContext('2d');
    let flip = 0;
    const paint = () => {
      g.fillStyle = (flip ^= 1) ? '#000000' : '#010101';
      g.fillRect(0, 0, STREAM_SIZE, STREAM_SIZE);
    };
    paint();
    stream = canvas.captureStream();
    video.srcObject = stream;
    timer = timers.setInterval(paint, REPAINT_MS);
  }

  /** 影片停下來：停計時器與串流，把 iOS 的音訊類型還原 */
  function quiet() {
    video?.pause();
    timers.clearInterval(timer);
    timer = 0;
    stream?.getTracks().forEach((t) => t.stop());
    stream = canvas = null;
    if (video && !fileMode) video.srcObject = null;
    if (savedAudioType !== undefined) {
      nav.audioSession.type = savedAudioType;
      savedAudioType = undefined;
    }
  }

  async function playVideo() {
    try {
      ensureVideo();
      if (fileMode) {
        // 'ambient' 不打斷使用者正在聽的音樂（手機頁面本身沒有任何音效）；鎖定畫面不要出現播放卡
        if (nav.audioSession && savedAudioType === undefined) {
          savedAudioType = nav.audioSession.type;
          nav.audioSession.type = 'ambient';
        }
        if (nav.mediaSession) nav.mediaSession.playbackState = 'none';
      } else if (!stream) attachStream();
      await video.play();
    } catch {
      // 沒有手勢或系統不讓播：等下一次觸控或按鍵再補
    }
  }

  async function lock() {
    if (!nav?.wakeLock || sentinel || requesting || !visible()) return;
    requesting = true;
    try {
      const s = await nav.wakeLock.request('screen');
      if (!wanted) {
        s.release?.().catch?.(() => {});
        return;
      }
      sentinel = s;
      s.addEventListener('release', () => {
        if (sentinel !== s) return;
        sentinel = null;
        if (wanted) acquire();
      });
      if (video) quiet();
    } catch {
      // 被拒絕（省電模式、權限政策）：退到備用影片
    } finally {
      requesting = false;
    }
    if (wanted && !sentinel) await playVideo();
  }

  /** 該開沒開的就補開；可以重複呼叫 */
  async function acquire() {
    if (!wanted || !visible() || active()) return;
    if (nav?.wakeLock) await lock();
    else await playVideo();
  }

  function onGesture() {
    if (!active()) acquire();
  }

  function onVisibility() {
    if (visible()) acquire();
  }

  return {
    /** 開始保持清醒；手機請在點擊裡呼叫 */
    start() {
      if (!listening) {
        listening = true;
        doc.addEventListener('visibilitychange', onVisibility);
        for (const g of GESTURES) doc.addEventListener(g, onGesture, true);
      }
      wanted = true;
      return acquire();
    },
    /** 停止，之後不會再自己取得 */
    stop() {
      wanted = false;
      if (listening) {
        listening = false;
        doc.removeEventListener('visibilitychange', onVisibility);
        for (const g of GESTURES) doc.removeEventListener(g, onGesture, true);
      }
      const s = sentinel;
      sentinel = null;
      s?.release?.().catch?.(() => {});
      if (video) quiet();
    },
    /** 想不想保持清醒 */
    get wanted() {
      return wanted;
    },
    /** 現在靠什麼撐著：'lock'（Wake Lock）、'video'（備用影片）或 null（沒撐住） */
    get mode() {
      if (sentinel) return 'lock';
      return video && !video.paused ? 'video' : null;
    },
  };
}

export const awake = createAwake();
