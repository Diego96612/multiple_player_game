// 手機畫面模式：手機收到主畫面送來的全場快照，自己畫出第三人稱 3D 畫面
import { getTrack } from './tracks.js';
import { makeBoxes, makeCoins, angleDiff } from './engine.js';
import { decodeSnapshot } from './net.js';
import { loadForged } from './forged.js';
import { loadPhotoTextures } from './photo-materials.js';
import { loadHomeModels, loadItemModels, loadPilotModels } from './scenery-models.js';
import {
  cameraFor, createKartScene, createChaseCamera, createResolutionTuner, setupRenderer, updateChaseCamera,
} from './scene3d.js';

/**
 * 根據最新快照推算現在的位置（補上網路延遲），再平滑地移過去
 * @param {Map<number, {x:number,y:number,angle:number}>} shown 上一幀顯示的位置
 * @param {number} ahead 快照收到後經過的秒數
 * @param {number} blend 0~1，越大越快貼上目標
 */
export function smoothKarts(snapKarts, shown, ahead, blend) {
  return snapKarts.map((k) => {
    const tx = k.x + Math.cos(k.moveAngle) * k.speed * ahead;
    const ty = k.y + Math.sin(k.moveAngle) * k.speed * ahead;
    let s = shown.get(k.id);
    if (!s || Math.hypot(tx - s.x, ty - s.y) > 80) {
      s = { x: tx, y: ty, z: k.z, hop: k.hop, angle: k.angle };
    } else {
      s.x += (tx - s.x) * blend;
      s.y += (ty - s.y) * blend;
      s.z += (k.z - s.z) * blend;
      s.hop += (k.hop - s.hop) * blend;
      s.angle += angleDiff(s.angle, k.angle) * blend;
    }
    shown.set(k.id, s);
    return { ...k, x: s.x, y: s.y, z: s.z, hop: s.hop, angle: s.angle };
  });
}

/**
 * @param {object} o
 * @param {HTMLCanvasElement} o.canvas
 * @param {string} o.trackId
 * @param {Array<{id:number,name:string,color:string}>} o.players
 * @param {number} o.myId
 * @param {50|150|300} [o.cc]
 */
export async function createPhoneView({ canvas, trackId, players, myId, cc = 150 }) {
  const THREE = await import('/vendor/three/three.module.js');
  await loadForged('low'); // 鑄造的車身模型（失敗會丟出清楚的錯誤，呼叫端退回純手把）
  await loadPhotoTextures('low'); // 照片材質（手機用 512，載不到就用程式貼圖）
  // 只下載道具模型 items.bin、人偶模型 pilots.bin 與這張地圖的低面數檔（例如 bay-low.bin；霓虹高架另外加夜市的
  // nightmarket-low.bin，見 scenery-models.js 的 lowFiles），不載其他場景模型；每個檔各自成功或失敗，
  // 載不到時道具改畫平面圖示、角色改畫拼貼造型、房子改用程式拼的版本、夜市物件維持原樣
  const track = getTrack(trackId);
  await Promise.all([loadItemModels(), loadPilotModels(), loadHomeModels(track.theme.deco)]);
  const boxes = makeBoxes(track);
  const coins = makeCoins(track);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  setupRenderer(THREE, renderer, track);
  const world = createKartScene(THREE, { track, players, quality: 'low' });
  world.hideLabel(myId);
  const lens = cameraFor(cc);
  const cam = createChaseCamera(THREE, 74 + lens.fov);
  const shown = new Map();
  const stats = { frames: 0, snaps: 0 };
  let latest = null;
  let recvAt = 0;
  let running = true;
  let last = performance.now();

  const tuner = createResolutionTuner(Math.min(1.5, window.devicePixelRatio || 1), () => resize());

  function resize() {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setPixelRatio(tuner.ratio);
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    // 按鈕疊在畫面下半部，把車子往上移才不會被擋住
    cam.setViewOffset(w, h, 0, h * 0.17, w, h);
  }
  resize();
  window.addEventListener('resize', resize);

  function loop(now) {
    if (!running) return;
    const elapsed = (now - last) / 1000;
    const dt = Math.min(0.1, elapsed);
    last = now;
    if (latest) {
      const ahead = Math.min(0.12, (now - recvAt) / 1000);
      const karts = smoothKarts(latest.karts, shown, ahead, 1 - Math.exp(-dt * 18));
      world.update({ ...latest, karts }, now / 1000);
      const me = karts.find((k) => k.id === myId);
      if (me) world.hideFar(me.x, me.y, 900);
      if (me) updateChaseCamera(cam, me, dt, { groundAt: world.groundAt, ...lens.view });
      renderer.render(world.scene, cam);
      stats.frames++;
      tuner.frame(elapsed);
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  return {
    stats,
    snap(msg) {
      latest = decodeSnapshot(msg, track, boxes, coins);
      recvAt = performance.now();
      stats.snaps++;
    },
    stop() {
      running = false;
      window.removeEventListener('resize', resize);
      world.dispose();
      renderer.dispose();
    },
  };
}
