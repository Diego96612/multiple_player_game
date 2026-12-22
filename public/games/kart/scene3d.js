// 第三人稱 3D 場景：用 Three.js 把同一套 2D 物理畫成立體畫面
// THREE 由呼叫端傳入，瀏覽器用 /vendor/three/three.module.js，測試用 node_modules 的 three
import { WORLD } from './tracks.js';
import { treePositions } from './render.js';

const SKY = { water: 0x8fd3ff, trees: 0xa9dcff, neon: 0x07061a };
const FOG = { water: [600, 1700], trees: [450, 1400], neon: [500, 1600] };

function hash(i) {
  const x = Math.sin(i * 91.7) * 15731.743;
  return x - Math.floor(x);
}

/** 名字標籤依鏡頭距離的大小（寬:高 = 4:1） */
export function labelScale(dist) {
  if (dist < 90) return { x: 0.0001, y: 0.0001, z: 1 };
  const w = Math.max(22, Math.min(110, dist * 0.09));
  return { x: w, y: w / 4, z: 1 };
}

/** 把 2D 世界座標換成 3D：x 不變，2D 的 y 變成 3D 的 z */
export function to3d(x, y, h = 0) {
  return { x, y: h, z: y };
}

function makeLabel(THREE, text, color) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.font = 'bold 34px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
  const w = Math.min(248, ctx.measureText(text).width + 24);
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.beginPath();
  ctx.roundRect((256 - w) / 2, 8, w, 48, 12);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.fillRect((256 - w) / 2, 50, w, 6);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, fog: false }));
  sprite.scale.set(48, 12, 1);
  sprite.position.y = 34;
  // 每個鏡頭畫之前依距離調整大小：太近的不顯示（才不會擋住畫面），遠的維持看得清楚
  const world = new THREE.Vector3();
  sprite.onBeforeRender = (_r, _s, camera) => {
    sprite.getWorldPosition(world);
    sprite.scale.copy(labelScale(world.distanceTo(camera.position)));
  };
  return sprite;
}

/** 一台卡丁車的 3D 模型；車頭朝 +x */
export function makeKartMesh(THREE, color) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const paint = new THREE.MeshLambertMaterial({ color });
  const dark = new THREE.MeshLambertMaterial({ color: 0x1b1b22 });
  const white = new THREE.MeshLambertMaterial({ color: 0xffffff });

  const chassis = new THREE.Mesh(new THREE.BoxGeometry(26, 6, 18), paint);
  chassis.position.set(0, 6, 0);
  const nose = new THREE.Mesh(new THREE.BoxGeometry(9, 4, 13), paint);
  nose.position.set(16, 5, 0);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(6, 9, 12), dark);
  seat.position.set(-7, 12, 0);
  const head = new THREE.Mesh(new THREE.SphereGeometry(5.2, 12, 10), white);
  head.position.set(-2, 18, 0);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(3, 3, 7), dark);
  visor.position.set(2.6, 18.5, 0);
  const wing = new THREE.Mesh(new THREE.BoxGeometry(4, 2, 22), paint);
  wing.position.set(-14, 14, 0);
  const wingPost = new THREE.Mesh(new THREE.BoxGeometry(2, 6, 2), dark);
  wingPost.position.set(-13, 10, 0);
  body.add(chassis, nose, seat, head, visor, wing, wingPost);

  const wheelGeo = new THREE.CylinderGeometry(4.6, 4.6, 4, 12);
  for (const [x, z] of [[9, 10.5], [9, -10.5], [-9, 11], [-9, -11]]) {
    const w = new THREE.Mesh(wheelGeo, dark);
    w.rotation.x = Math.PI / 2;
    w.position.set(x, 4.6, z);
    body.add(w);
  }

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(17, 16),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.6;
  root.add(shadow);

  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(4.5, 18, 8),
    new THREE.MeshBasicMaterial({ color: 0xffa31a, transparent: true, opacity: 0.9 }),
  );
  flame.rotation.z = Math.PI / 2; // 尖端朝後（-x）
  flame.position.set(-22, 7, 0);
  flame.visible = false;
  body.add(flame);

  const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const sparks = [];
  for (const z of [-11, 11]) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(2.6, 8, 6), sparkMat);
    s.position.set(-13, 2.5, z);
    s.visible = false;
    body.add(s);
    sparks.push(s);
  }

  const shield = new THREE.Mesh(
    new THREE.SphereGeometry(24, 18, 14),
    new THREE.MeshBasicMaterial({ color: 0x78dcff, transparent: true, opacity: 0.22, depthWrite: false }),
  );
  shield.position.y = 10;
  shield.visible = false;
  root.add(shield);

  root.userData = { body, flame, sparks, sparkMat, shield, paint };
  return root;
}

function ribbon(THREE, pts, offA, offB, hA, hB, material) {
  // 沿著中心線做一條帶子（可平放也可直立當護欄）
  const n = pts.length;
  const pos = new Float32Array((n + 1) * 2 * 3);
  for (let i = 0; i <= n; i++) {
    const p = pts[i % n];
    pos.set([p.x + p.nx * offA, hA, p.y + p.ny * offA, p.x + p.nx * offB, hB, p.y + p.ny * offB], i * 6);
  }
  const idx = [];
  for (let i = 0; i < n; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, material);
}

/**
 * 建立整個賽道場景
 * @param {any} THREE
 * @param {object} o
 * @param {any} o.track
 * @param {Array<{id:number,name:string,color:string}>} o.players 所有車（含電腦）
 * @param {HTMLCanvasElement} [o.groundCanvas] 地面貼圖（drawTrackLayer 的結果）
 */
export function createKartScene(THREE, { track, players, groundCanvas }) {
  const deco = track.theme.deco;
  const scene = new THREE.Scene();
  const sky = SKY[deco] ?? SKY.water;
  scene.background = new THREE.Color(sky);
  const [fogNear, fogFar] = FOG[deco] ?? FOG.water;
  scene.fog = new THREE.Fog(sky, fogNear, fogFar);

  const neon = deco === 'neon';
  scene.add(new THREE.HemisphereLight(0xffffff, neon ? 0x221a44 : 0x3a6b3f, neon ? 0.9 : 1.3));
  const sun = new THREE.DirectionalLight(0xffffff, neon ? 0.6 : 1.4);
  sun.position.set(400, 700, 200);
  scene.add(sun);

  // 地面：直接把 2D 賽道圖當貼圖
  let groundMat;
  if (groundCanvas) {
    const tex = new THREE.CanvasTexture(groundCanvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    groundMat = new THREE.MeshLambertMaterial({ map: tex });
  } else {
    groundMat = new THREE.MeshLambertMaterial({ color: track.theme.ground });
  }
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(WORLD.w, WORLD.h), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(WORLD.w / 2, 0, WORLD.h / 2);
  scene.add(ground);
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), new THREE.MeshLambertMaterial({ color: track.theme.ground }));
  outer.rotation.x = -Math.PI / 2;
  outer.position.set(WORLD.w / 2, -0.5, WORLD.h / 2);
  scene.add(outer);

  // 賽道兩側的護欄（霓虹賽道會發光）
  const railMat = neon
    ? new THREE.MeshBasicMaterial({ color: 0x30f2ff, side: THREE.DoubleSide })
    : new THREE.MeshLambertMaterial({ color: 0xf4f4f4, side: THREE.DoubleSide });
  const half = track.width / 2 + 9;
  scene.add(ribbon(THREE, track.pts, -half, -half, 0, neon ? 3 : 4, railMat));
  scene.add(ribbon(THREE, track.pts, half, half, 0, neon ? 3 : 4, railMat));

  // 起終點拱門
  const s0 = track.pts[0];
  const arch = new THREE.Group();
  const postMat = new THREE.MeshLambertMaterial({ color: neon ? 0xff3df5 : 0xe84a4a });
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(5, 46, 5), postMat);
    post.position.set(0, 23, side * (track.width / 2 + 14));
    arch.add(post);
  }
  const banner = new THREE.Mesh(new THREE.BoxGeometry(4, 10, track.width + 34), new THREE.MeshLambertMaterial({ color: 0xffffff }));
  banner.position.set(0, 46, 0);
  arch.add(banner);
  arch.position.set(s0.x, 0, s0.y);
  arch.rotation.y = -s0.angle;
  scene.add(arch);

  // 場景裝飾
  if (deco === 'trees') {
    const trees = treePositions(track);
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(2.5, 3.5, 14, 6), new THREE.MeshLambertMaterial({ color: 0x6b4a2b }), trees.length);
    const leaves = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 7), new THREE.MeshLambertMaterial({ color: 0x24702f }), trees.length);
    const m = new THREE.Matrix4();
    trees.forEach((t, i) => {
      m.makeTranslation(t.x, 7, t.y);
      trunk.setMatrixAt(i, m);
      const h = t.r * 3;
      m.compose(new THREE.Vector3(t.x, 12 + h / 2, t.y), new THREE.Quaternion(), new THREE.Vector3(t.r * 1.3, h, t.r * 1.3));
      leaves.setMatrixAt(i, m);
      leaves.setColorAt(i, new THREE.Color(t.dark ? 0x1f5e2b : 0x2c8a3a));
    });
    scene.add(trunk, leaves);
  }
  // 遠方的山或大樓，讓地平線不會空空的
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const dist = 1500 + hash(i) * 500;
    const x = WORLD.w / 2 + Math.cos(a) * dist;
    const z = WORLD.h / 2 + Math.sin(a) * dist;
    let mesh;
    if (neon) {
      const h = 120 + hash(i + 40) * 380;
      mesh = new THREE.Mesh(
        new THREE.BoxGeometry(90, h, 90),
        new THREE.MeshBasicMaterial({ color: new THREE.Color().setHSL(0.75 + hash(i + 9) * 0.2, 0.8, 0.18 + hash(i + 3) * 0.12) }),
      );
      mesh.position.set(x, h / 2, z);
    } else {
      const h = 180 + hash(i + 40) * 260;
      mesh = new THREE.Mesh(
        new THREE.ConeGeometry(220 + hash(i + 7) * 160, h, 7),
        new THREE.MeshLambertMaterial({ color: deco === 'trees' ? 0x3f7d4a : 0x6f9f7a }),
      );
      mesh.position.set(x, h / 2 - 5, z);
    }
    scene.add(mesh);
  }

  // 道具箱
  const boxGeo = new THREE.BoxGeometry(14, 14, 14);
  const boxMeshes = [];
  const boxMat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x8844ff, transparent: true, opacity: 0.85 });
  const boxGroup = new THREE.Group();
  scene.add(boxGroup);

  // 陷阱、電球用物件池
  const trapGeo = new THREE.SphereGeometry(11, 12, 8);
  const trapMat = new THREE.MeshLambertMaterial({ color: 0xff6fcf, emissive: 0x551133 });
  const orbGeo = new THREE.SphereGeometry(8, 12, 10);
  const orbMat = new THREE.MeshBasicMaterial({ color: 0xd9b3ff });
  const traps = [];
  const orbs = [];
  function pool(list, geo, mat, count, setup) {
    while (list.length < count) {
      const mesh = new THREE.Mesh(geo, mat);
      setup?.(mesh);
      scene.add(mesh);
      list.push(mesh);
    }
    list.forEach((mesh, i) => {
      mesh.visible = i < count;
    });
  }

  // 卡丁車
  const karts = new Map();
  for (const p of players) {
    const mesh = makeKartMesh(THREE, p.color);
    const label = makeLabel(THREE, p.name, p.color);
    if (label) mesh.add(label);
    mesh.userData.label = label;
    scene.add(mesh);
    karts.set(p.id, mesh);
  }

  return {
    scene,
    karts,
    /** 標籤顯示在哪些 layer：分割畫面時，自己畫面裡不顯示自己的名字 */
    setLabelLayers(slotOf) {
      for (const [id, mesh] of karts) {
        const label = mesh.userData.label;
        if (!label) continue;
        label.layers.disableAll();
        for (let s = 0; s < 31; s++) {
          if (slotOf.get(id) !== s) label.layers.enable(s + 1);
        }
      }
    },
    hideLabel(id) {
      const label = karts.get(id)?.userData.label;
      if (label) label.visible = false;
    },
    /** 依照目前狀態更新所有物件位置 */
    update(view, time) {
      if (boxMeshes.length !== view.boxes.length) {
        boxGroup.clear();
        boxMeshes.length = 0;
        for (const b of view.boxes) {
          const m = new THREE.Mesh(boxGeo, boxMat);
          m.position.set(b.x, 13, b.y);
          boxGroup.add(m);
          boxMeshes.push(m);
        }
      }
      boxMat.emissive.setHSL((time * 0.3) % 1, 0.8, 0.35);
      view.boxes.forEach((b, i) => {
        const m = boxMeshes[i];
        m.visible = b.active;
        m.rotation.set(time * 1.3, time * 1.7, 0);
        m.position.y = 13 + Math.sin(time * 3 + i) * 2;
      });

      pool(traps, trapGeo, trapMat, view.traps.length, (m) => m.scale.set(1, 0.4, 1));
      view.traps.forEach((t, i) => traps[i].position.set(t.x, 3, t.y));
      pool(orbs, orbGeo, orbMat, view.orbs.length);
      view.orbs.forEach((o, i) => orbs[i].position.set(o.x, 10 + Math.sin(time * 12 + i) * 2, o.y));

      for (const k of view.karts) {
        const mesh = karts.get(k.id);
        if (!mesh) continue;
        const u = mesh.userData;
        mesh.position.set(k.x, 0, k.y);
        mesh.rotation.y = -k.angle;
        u.body.rotation.y = -(k.spinAngle || 0);
        u.body.position.y = k.spinAngle ? Math.abs(Math.sin(k.spinAngle * 0.5)) * 6 : 0;
        u.flame.visible = !!k.boost;
        if (k.boost) u.flame.scale.set(1, 0.8 + Math.sin(time * 50) * 0.25, 1);
        const sparkOn = k.drift >= 0;
        for (const s of u.sparks) {
          s.visible = sparkOn;
          if (sparkOn) s.scale.setScalar(0.7 + Math.random() * 0.8);
        }
        if (sparkOn) u.sparkMat.color.set(k.drift === 2 ? 0xff8a1a : k.drift === 1 ? 0x3dc8ff : 0xffffff);
        u.shield.visible = !!k.shield;
        u.paint.transparent = !k.connected;
        u.paint.opacity = k.connected ? 1 : 0.45;
      }
    },
    dispose() {
      scene.traverse((o) => {
        o.geometry?.dispose?.();
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of mats) {
          m.map?.dispose?.();
          m.dispose?.();
        }
      });
    },
  };
}

/** 跟在車子後面的鏡頭 */
export function createChaseCamera(THREE, fov = 70) {
  const cam = new THREE.PerspectiveCamera(fov, 16 / 9, 1, 4000);
  cam.userData.yaw = null;
  return cam;
}

/**
 * 更新跟車鏡頭：鏡頭方向慢慢轉向車頭方向，甩尾時看得到車身側面
 * @param {any} cam
 * @param {{x:number,y:number,angle:number,speed:number}} kart
 * @param {number} dt
 */
export function updateChaseCamera(cam, kart, dt, { dist = 62, height = 30, look = 45 } = {}) {
  const ud = cam.userData;
  if (ud.yaw == null) ud.yaw = kart.angle;
  let d = kart.angle - ud.yaw;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  ud.yaw += d * Math.min(1, dt * 5);
  const back = dist + Math.min(25, Math.max(0, kart.speed) * 0.05);
  const cx = Math.cos(ud.yaw);
  const cz = Math.sin(ud.yaw);
  cam.position.set(kart.x - cx * back, height, kart.y - cz * back);
  cam.lookAt(kart.x + cx * look, 8, kart.y + cz * look);
  return cam;
}
