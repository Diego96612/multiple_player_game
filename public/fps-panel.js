// 幀數顯示：主畫面按 F 開關（記在 localStorage，預設關閉），左下角一行小字，每 0.5 秒更新一次
import { gpuKind, gpuName, pace, shortGpu, targetFps, watchFrames } from './games/kart/frame-pace.js';

const KEY = 'kart.fps';

/** 還沒開過 3D（大廳、全場畫面）時，開一個很小的 WebGL 讀一次顯示卡名稱就關掉 */
function probeGpu() {
  const gl = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' });
  pace.gpu = gpuName(gl);
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
}

export function installFpsPanel() {
  const el = document.createElement('div');
  el.id = 'fpsPanel';
  el.className = 'fps-panel';
  el.hidden = true;
  el.innerHTML = '<b data-k="fps"></b> 幀・目標 <b data-k="target"></b>・螢幕 <b data-k="hz"></b> Hz・畫質 <b data-k="level"></b>・<span data-k="gpu"></span>';
  const part = Object.fromEntries([...el.querySelectorAll('[data-k]')].map((n) => [n.dataset.k, n]));
  document.body.append(el);
  let probed = false;
  const update = () => {
    if (el.hidden) return;
    if (!pace.gpu && !probed) {
      probed = true;
      probeGpu();
    }
    const target = Math.min(pace.target || targetFps(gpuKind(pace.gpu)), pace.hz);
    part.fps.textContent = String(Math.round(pace.fps));
    part.fps.classList.toggle('low', pace.fps < target * 0.92);
    part.target.textContent = String(target);
    part.hz.textContent = String(pace.hz);
    part.level.textContent = pace.level || '—';
    part.gpu.textContent = shortGpu(pace.gpu) || '認不出顯示卡';
  };
  const show = (on) => {
    el.hidden = !on;
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
    update();
  };
  pace.listeners.add(update);
  watchFrames();
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'f' && e.key !== 'F') return;
    if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName)) return;
    show(el.hidden);
  });
  show(localStorage.getItem(KEY) === '1');
  return el;
}
