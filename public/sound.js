// 簡單的合成音效，不需要音檔
let ctx = null;
let enabled = true;

export function unlockAudio() {
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
  } catch {
    ctx = null;
  }
  return !!ctx && ctx.state !== 'closed';
}

export function setSoundEnabled(on) {
  enabled = on;
}

export function isSoundEnabled() {
  return enabled;
}

function tone(freq, dur = 0.12, type = 'square', vol = 0.08, slide = 0) {
  if (!enabled || !ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

export const sfx = {
  count: () => tone(440, 0.18, 'square', 0.1),
  go: () => tone(880, 0.4, 'square', 0.1),
  join: () => tone(660, 0.1, 'triangle', 0.1, 300),
  item: () => tone(990, 0.08, 'triangle', 0.08, 400),
  hit: () => tone(200, 0.3, 'sawtooth', 0.08, -150),
  boost: () => tone(300, 0.25, 'sawtooth', 0.05, 500),
  jump: () => tone(260, 0.3, 'triangle', 0.07, 420),
  trick: () => tone(880, 0.14, 'triangle', 0.08, 700),
  drum: () => tone(110, 0.45, 'sine', 0.16, -60),
  coin: () => tone(1320, 0.07, 'triangle', 0.05, 500),
  magnet: () => tone(180, 0.5, 'sawtooth', 0.04, 260),
  /** 食人花長出來：往上滑的軟音，像藤蔓竄出來 */
  sprout: () => {
    tone(220, 0.22, 'triangle', 0.07, 330);
    setTimeout(() => tone(440, 0.16, 'sine', 0.05, 220), 120);
  },
  /** 食人花咬下去：短促的「喀」一聲，咬到再加一聲低沉的咬合，被護盾彈開是清脆的「叮」 */
  chomp: (result) => {
    tone(520, 0.05, 'square', 0.06, -300);
    if (result === 'bite') setTimeout(() => tone(150, 0.12, 'square', 0.07, -60), 40);
    else if (result === 'block') setTimeout(() => tone(1250, 0.12, 'triangle', 0.06, 300), 30);
  },
  lap: () => tone(700, 0.15, 'triangle', 0.1, 200),
  finish: () => {
    tone(523, 0.15, 'square', 0.08);
    setTimeout(() => tone(659, 0.15, 'square', 0.08), 150);
    setTimeout(() => tone(784, 0.3, 'square', 0.08), 300);
  },
  /** 頒獎的勝利小樂段（原創，約 2.6 秒）：上行琶音進主音，低音跟著走和弦根音 */
  fanfare: () => {
    const lead = [[0, 392, 0.13], [130, 523, 0.13], [260, 659, 0.13], [390, 784, 0.32], [760, 659, 0.12], [890, 784, 0.12], [1020, 880, 0.22], [1280, 784, 0.12], [1410, 880, 0.12], [1540, 1047, 0.9]];
    const bass = [[0, 131, 0.7], [760, 175, 0.5], [1280, 196, 0.24], [1540, 131, 1.0]];
    for (const [at, f, d] of lead) setTimeout(() => tone(f, d, 'square', 0.06), at);
    for (const [at, f, d] of bass) setTimeout(() => tone(f, d, 'triangle', 0.1), at);
  },
  /** 彩帶砲：短促往下滑的「啵」 */
  pop: () => {
    tone(620, 0.16, 'sawtooth', 0.06, -480);
    setTimeout(() => tone(1500, 0.08, 'triangle', 0.04, 600), 40);
  },
};
