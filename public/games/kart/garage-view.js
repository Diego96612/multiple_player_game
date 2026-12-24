// 手機車庫的 3D 預覽：車子在轉盤上慢慢轉，可以用手指拖著看
// 每次建立都用新的 canvas，dispose 時連同 WebGL context 一起放掉，比賽的 3D 畫面才有資源可用
import { buildKart } from './kart-models.js';

/**
 * @param {object} o
 * @param {HTMLElement} o.container 放 canvas 的元素
 * @param {string} o.color 玩家顏色
 * @param {object} o.loadout
 */
export async function createGarageView({ container, color, loadout }) {
  const THREE = await import('/vendor/three/three.module.js');
  const canvas = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  container.append(canvas);

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x30344a, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(40, 80, 50);
  scene.add(sun);
  const stage = new THREE.Mesh(new THREE.CylinderGeometry(34, 36, 3, 40), new THREE.MeshLambertMaterial({ color: 0x3a4066 }));
  stage.position.y = -1.5;
  scene.add(stage);

  const camera = new THREE.PerspectiveCamera(32, 1, 1, 1000);
  const table = new THREE.Group();
  table.rotation.y = 2.5; // 一開始從斜後方看，跟比賽中的視角接近
  scene.add(table);

  let kart = null;
  let gliding = false;
  let dragging = null;
  let running = true;
  let last = performance.now();
  const stats = { frames: 0, triangles: 0, calls: 0, geometries: 0 };

  function frameCamera() {
    const w = container.clientWidth || 1;
    const h = container.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // 要看得到整台車（打開滑翔翼時更高更寬）；畫面越窄鏡頭退越遠
    const radius = gliding ? 36 : 29;
    const center = gliding ? 21 : 11;
    const half = Math.tan((camera.fov * Math.PI) / 360);
    const dist = radius / (half * Math.min(1, camera.aspect));
    camera.position.set(0, center + dist * 0.38, dist * 0.93);
    camera.lookAt(0, center, 0);
    camera.updateProjectionMatrix();
  }

  function update(nextLoadout, nextColor = color) {
    color = nextColor;
    if (kart) {
      table.remove(kart);
      // 換下來的車要把顯示卡上的緩衝也放掉（幾何是共用快取，之後再用會自動重傳）
      kart.traverse((o) => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
    }
    kart = buildKart(THREE, { color, loadout: nextLoadout, quality: 'high' });
    kart.userData.shadow.visible = false;
    kart.userData.glider.visible = gliding;
    table.add(kart);
  }

  function setGliding(on) {
    gliding = !!on;
    if (kart) kart.userData.glider.visible = gliding;
    frameCamera();
  }

  const down = (e) => {
    dragging = { id: e.pointerId, x: e.clientX };
    canvas.setPointerCapture?.(e.pointerId);
  };
  const move = (e) => {
    if (dragging?.id !== e.pointerId) return;
    table.rotation.y += (e.clientX - dragging.x) * 0.012;
    dragging.x = e.clientX;
  };
  const up = () => {
    dragging = null;
  };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  const resize = new ResizeObserver(() => frameCamera());
  resize.observe(container);

  function loop(now) {
    if (!running) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!dragging) table.rotation.y += dt * 0.7;
    renderer.render(scene, camera);
    stats.frames++;
    stats.triangles = renderer.info.render.triangles;
    stats.calls = renderer.info.render.calls;
    stats.geometries = renderer.info.memory.geometries;
    requestAnimationFrame(loop);
  }

  update(loadout);
  frameCamera();
  requestAnimationFrame(loop);

  return {
    stats,
    update,
    setGliding,
    get angle() {
      return table.rotation.y;
    },
    dispose() {
      if (!running) return;
      running = false;
      resize.disconnect();
      scene.traverse((o) => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
