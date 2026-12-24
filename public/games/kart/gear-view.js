// 電腦上選角色和配備時的 3D 預覽：每個人一台車，在轉盤上慢慢轉，可以用滑鼠拖著看
// 全部的車共用一個 WebGL，畫好再貼到每個人的 canvas；dispose 時一起放掉，比賽才有資源可用
import { buildKart } from './kart-models.js';

const PER_FRAME = 4; // 人多時每一幀只重畫幾台，輪流畫，才不會拖慢電腦

export function createGearView(THREE) {
  const renderer = new THREE.WebGLRenderer({ canvas: document.createElement('canvas'), antialias: true, alpha: true });
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x30344a, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(40, 80, 50);
  scene.add(sun);
  const stage = new THREE.Mesh(new THREE.CylinderGeometry(34, 36, 3, 40), new THREE.MeshLambertMaterial({ color: 0x3a4066 }));
  stage.position.y = -1.5;
  scene.add(stage);
  const camera = new THREE.PerspectiveCamera(32, 1, 1, 1000);

  const cars = new Map(); // 玩家 id -> 車
  const size = { w: 0, h: 0 };
  const stats = { frames: 0, triangles: 0, geometries: 0, cars: 0 };
  let running = true;
  let turn = 0;
  let last = performance.now();

  function drop(kart) {
    // 換下來的車要把顯示卡上的緩衝也放掉（幾何是共用快取，之後再用會自動重傳）
    kart.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
  }

  function addDrag(canvas, car) {
    let from = null;
    canvas.onpointerdown = (e) => {
      from = e.clientX;
      car.held = true;
      canvas.setPointerCapture?.(e.pointerId);
    };
    canvas.onpointermove = (e) => {
      if (from == null) return;
      car.angle += (e.clientX - from) * 0.012;
      from = e.clientX;
    };
    canvas.onpointerup = canvas.onpointercancel = () => {
      from = null;
      car.held = false;
    };
  }

  /** @param {{id: number, canvas: HTMLCanvasElement, color: string, loadout: object, gliding: boolean}[]} list */
  function sync(list) {
    const ids = new Set(list.map((p) => p.id));
    for (const [id, car] of cars) {
      if (ids.has(id)) continue;
      drop(car.kart);
      cars.delete(id);
    }
    for (const p of list) {
      let car = cars.get(p.id);
      if (!car) {
        car = { angle: 2.5, held: false, key: '', kart: null, canvas: null }; // 一開始從斜後方看，跟比賽中的視角接近
        cars.set(p.id, car);
      }
      if (car.canvas !== p.canvas) {
        car.canvas = p.canvas;
        addDrag(p.canvas, car);
      }
      const key = JSON.stringify([p.color, p.loadout]);
      if (key !== car.key) {
        if (car.kart) drop(car.kart);
        car.key = key;
        car.kart = buildKart(THREE, { color: p.color, loadout: p.loadout, quality: 'high' });
        car.kart.userData.shadow.visible = false;
      }
      car.gliding = p.gliding;
      car.kart.userData.glider.visible = p.gliding;
    }
    stats.cars = cars.size;
  }

  function draw(car) {
    const { canvas, kart, gliding } = car;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(canvas.clientWidth * ratio);
    const h = Math.round(canvas.clientHeight * ratio);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    if (w > size.w || h > size.h) {
      size.w = Math.max(size.w, w);
      size.h = Math.max(size.h, h);
      renderer.setSize(size.w, size.h, false);
    }
    // 要看得到整台車（打開滑翔翼時更高更寬）；畫面越窄鏡頭退越遠
    const radius = gliding ? 36 : 29;
    const center = gliding ? 21 : 11;
    camera.aspect = w / h;
    const dist = radius / (Math.tan((camera.fov * Math.PI) / 360) * Math.min(1, camera.aspect));
    camera.position.set(0, center + dist * 0.38, dist * 0.93);
    camera.lookAt(0, center, 0);
    camera.updateProjectionMatrix();
    kart.rotation.y = car.angle;
    scene.add(kart);
    renderer.setViewport(0, size.h - h, w, h);
    renderer.render(scene, camera);
    scene.remove(kart);
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(renderer.domElement, 0, 0, w, h, 0, 0, w, h);
  }

  function loop(now) {
    if (!running) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const list = [...cars.values()];
    for (const car of list) if (!car.held) car.angle += dt * 0.4;
    for (let i = 0; i < Math.min(PER_FRAME, list.length); i++) draw(list[turn++ % list.length]);
    stats.frames++;
    stats.triangles = renderer.info.render.triangles;
    stats.geometries = renderer.info.memory.geometries;
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  return {
    stats,
    sync,
    dispose() {
      if (!running) return;
      running = false;
      sync([]);
      stage.geometry.dispose();
      stage.material.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
