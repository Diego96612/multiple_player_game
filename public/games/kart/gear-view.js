// 電腦上選角色和配備時的 3D 預覽：每個人一台車，在轉盤上慢慢轉，可以用滑鼠拖著看
// 全部的車共用一個 WebGL，畫好再貼到每個人的 canvas；dispose 時一起放掉，比賽才有資源可用
import { buildKart } from './kart-models.js';
import { loadForged } from './forged.js';
import { loadPilotModels } from './scenery-models.js';

const PER_FRAME = 4; // 人多時每一幀只重畫幾台，輪流畫，才不會拖慢電腦
const FRONT_VIEW = 0.65; // 車頭朝 +x，從前方偏側 3/4 看（弧度，從 +x 轉向 +z）
const EASE = 5; // 鏡頭追上目標的速度（每秒）

/**
 * 各項目的取景：看的位置、畫面至少要容下的半寬與半高、仰角、固定的環繞角（null 代表慢慢轉）
 * 看整台車時，看的高度和半高依車上最高的地方（每個角色不一樣高）決定
 */
const SHOTS = {
  whole: { at: [0, 0, 0], wide: 29, tall: 0, tilt: 0.2, az: null },
  // 選角色：拉近到座艙，從正前方偏一點、稍微往下看，看得到正臉和露出車外的上半身與道具
  char: { at: [-1, 17.5, 0], wide: 13, tall: 11, tilt: 0.3, az: 0.3 },
  engine: { at: [-17, 8, 0], wide: 17, tall: 11, tilt: 0.62, az: Math.PI },
  tyre: { at: [16.4, 6, 8], wide: 14, tall: 9, tilt: 0.2, az: 1.05 },
};
const shotOf = (slot) => SHOTS[slot in SHOTS ? slot : 'whole'];
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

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
  const pilotsShown = new Set(); // 畫過的人偶幾何
  const size = { w: 0, h: 0 };
  const stats = { frames: 0, triangles: 0, geometries: 0, cars: 0 };
  let running = true;
  let turn = 0;
  let last = performance.now();
  // 鑄造的車身模型載好才建車；載入失敗就在每張卡片上寫出原因，不會只剩一片黑
  let models = 'loading';
  let lastList = [];
  // 人偶模型（pilots.bin）一起等；它載不到不會丟錯，只是改畫拼貼造型的角色
  Promise.all([loadForged('high'), loadPilotModels()]).then(() => {
    models = 'ready';
    if (running) sync(lastList);
  }, (err) => {
    models = err;
    console.error(err);
  });

  function drop(kart) {
    // 換下來的車要把顯示卡上的緩衝也放掉（幾何是共用快取，之後再用會自動重傳）
    kart?.traverse((o) => { // 模型載入失敗時還沒有車
      if (!o.geometry?.userData.shared) o.geometry?.dispose(); // 人偶幾何各車共用，不丟
      o.material?.dispose();
      o.skeleton?.dispose();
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
      car.drag -= (e.clientX - from) * 0.012;
      from = e.clientX;
    };
    canvas.onpointerup = canvas.onpointercancel = () => {
      from = null;
      car.held = false;
    };
  }

  /** @param {{id: number, canvas: HTMLCanvasElement, color: string, loadout: object, slot: string}[]} list */
  function sync(list) {
    lastList = list;
    const ids = new Set(list.map((p) => p.id));
    for (const [id, car] of cars) {
      if (ids.has(id)) continue;
      drop(car.kart);
      cars.delete(id);
    }
    for (const p of list) {
      let car = cars.get(p.id);
      if (!car) {
        car = { spin: 0, drag: 0, held: false, key: '', kart: null, canvas: null, slot: p.slot, cam: null };
        cars.set(p.id, car);
      }
      if (car.canvas !== p.canvas) {
        car.canvas = p.canvas;
        addDrag(p.canvas, car);
      }
      const key = JSON.stringify([p.color, p.loadout]);
      if (key !== car.key && models === 'ready') {
        if (car.kart) drop(car.kart);
        car.key = key;
        car.kart = buildKart(THREE, { color: p.color, loadout: p.loadout, quality: 'high' });
        car.kart.userData.shadow.visible = false;
        car.top = 0;
        for (const name of ['kart-detail', 'kart-pilot']) {
          const geometry = car.kart.getObjectByName(name)?.geometry;
          if (!geometry) continue;
          if (!geometry.boundingBox) geometry.computeBoundingBox();
          car.top = Math.max(car.top, geometry.boundingBox.max.y);
        }
      }
      car.slot = p.slot;
    }
    // 人偶幾何是各車共用的快取，丟車時跳過；等到沒有任何一台車在用，才放掉顯示卡上的副本（之後再用會自動重傳）
    const used = new Set([...cars.values()].map((c) => c.kart?.userData.pilot?.mesh.geometry).filter(Boolean));
    for (const geo of pilotsShown) {
      if (used.has(geo)) continue;
      geo.dispose();
      pilotsShown.delete(geo);
    }
    for (const geo of used) pilotsShown.add(geo);
    stats.cars = cars.size;
  }

  function draw(car, now) {
    const { canvas, kart } = car;
    if (!kart) {
      if (models instanceof Error) {
        const g = canvas.getContext('2d');
        g.fillStyle = '#ffb4a8';
        g.font = '16px sans-serif';
        g.fillText(`車子模型載入失敗：${models.message}`, 8, 24, canvas.width - 16);
      }
      return;
    }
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
    // 鏡頭在車旁邊繞：看車身時整台車慢慢轉，看引擎、輪胎時平滑移到那個位置；畫面越窄鏡頭退越遠
    const shot = shotOf(car.slot);
    const turning = shot.az == null;
    const az = (turning ? FRONT_VIEW + car.spin : shot.az + Math.sin(car.spin * 0.7) * 0.18) + car.drag;
    const want = { x: shot.at[0], y: shot.at[1], z: shot.at[2], wide: shot.wide, tall: shot.tall, tilt: shot.tilt, az };
    if (shot.tall === 0) {
      want.y = car.top * 0.47;
      want.tall = car.top * 0.52 + 6;
    }
    if (!car.cam) car.cam = { ...want };
    const cam = car.cam;
    const k = 1 - Math.exp(-EASE * Math.min(0.1, (now - (car.drawn ?? now)) / 1000));
    car.drawn = now;
    for (const key of ['x', 'y', 'z', 'wide', 'tall', 'tilt']) cam[key] += (want[key] - cam[key]) * k;
    cam.az += wrap(want.az - cam.az) * k;
    camera.aspect = w / h;
    const dist = Math.max(cam.tall, cam.wide / camera.aspect) / Math.tan((camera.fov * Math.PI) / 360);
    camera.position.set(
      cam.x + dist * Math.cos(cam.tilt) * Math.cos(cam.az),
      cam.y + dist * Math.sin(cam.tilt),
      cam.z + dist * Math.cos(cam.tilt) * Math.sin(cam.az),
    );
    camera.lookAt(cam.x, cam.y, cam.z);
    camera.updateProjectionMatrix();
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
    for (const car of list) if (!car.held) car.spin += dt * 0.4;
    for (let i = 0; i < Math.min(PER_FRAME, list.length); i++) draw(list[turn++ % list.length], now);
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
