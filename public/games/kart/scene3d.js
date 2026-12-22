// 第三人稱 3D 場景：用 Three.js 把同一套 2D 物理畫成立體畫面
// THREE 由呼叫端傳入，瀏覽器用 /vendor/three/three.module.js，測試用 node_modules 的 three
import { rideHeight } from './terrain.js';
import { buildScenery, MOOD } from './scenery.js';
import { softSpot } from './textures.js';

/** 名字標籤依鏡頭距離的大小（寬:高 = 4:1） */
export function labelScale(dist) {
  if (dist < 90) return { x: 0.0001, y: 0.0001, z: 1 };
  const w = Math.max(22, Math.min(110, dist * 0.09));
  return { x: w, y: w / 4, z: 1 };
}

function itemBoxTexture(THREE) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#b9b4ff';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 12;
  ctx.strokeRect(6, 6, 116, 116);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 84px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('★', 64, 70);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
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
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, fog: false, toneMapped: false }));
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

/** 一台卡丁車的 3D 模型；車頭朝 +x。shadowMap 是車底柔和影子的貼圖 */
export function makeKartMesh(THREE, color, shadowMap = null) {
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
    new THREE.PlaneGeometry(52, 38),
    new THREE.MeshBasicMaterial({ color: 0x000000, map: shadowMap, transparent: true, opacity: 0.62, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 1;
  shadow.renderOrder = 3;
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

/** 設定色調與陰影；電視跟手機共用 */
export function setupRenderer(THREE, renderer, track) {
  const mood = MOOD[track.theme.deco] ?? MOOD.water;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = mood.exposure;
  // 會投影的東西都不會動，所以陰影只在第一幀算一次
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
}

/**
 * 依照實際速度調整解析度：跑不動就降低，有餘裕再慢慢升回來
 * @param {number} now 目前倍率
 * @param {number} ms 最近平均一幀幾毫秒
 * @param {number} max 最高倍率
 */
export function tuneResolution(now, ms, max) {
  if (ms > 24) return Math.max(Math.min(0.6, max), now * 0.85);
  if (ms < 17.5 && now < max) return Math.min(max, now * 1.06);
  return now;
}

/** 每 1.5 秒看一次速度，需要換解析度時呼叫 apply */
export function createResolutionTuner(max, apply) {
  let ratio = max;
  let time = 0;
  let frames = 0;
  return {
    get ratio() {
      return ratio;
    },
    frame(dt) {
      time += dt;
      frames++;
      if (time < 1.5) return;
      const next = tuneResolution(ratio, (time / frames) * 1000, max);
      time = 0;
      frames = 0;
      if (Math.abs(next - ratio) < 0.01) return;
      ratio = next;
      apply(ratio);
    },
  };
}

/**
 * 建立整個賽道場景
 * @param {any} THREE
 * @param {object} o
 * @param {any} o.track
 * @param {Array<{id:number,name:string,color:string}>} o.players 所有車（含電腦）
 * @param {'high'|'mid'|'low'} [o.quality] 見 scenery.js 的 QUALITY
 */
export function createKartScene(THREE, { track, players, quality = 'high' }) {
  const scene = new THREE.Scene();
  const map = buildScenery(THREE, track, quality);
  const { mood } = map;
  scene.background = new THREE.Color(mood.horizon);
  scene.fog = new THREE.Fog(mood.horizon, ...mood.fog);
  scene.add(map.sky, map.hemi, map.sunLight, map.sunLight.target, map.group);
  map.update(0);
  const kartShadow = softSpot(THREE, 64, true);
  const groundAt = (x, y) => rideHeight(track, x, y);

  // 道具箱
  const boxGeo = new THREE.BoxGeometry(14, 14, 14);
  const boxMeshes = [];
  const boxMat = new THREE.MeshLambertMaterial({ color: 0x8a8a8a, map: itemBoxTexture(THREE), emissive: 0x8844ff, transparent: true, opacity: 0.88 });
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
    const mesh = makeKartMesh(THREE, p.color, kartShadow);
    const label = makeLabel(THREE, p.name, p.color);
    if (label) mesh.add(label);
    mesh.userData.label = label;
    scene.add(mesh);
    karts.set(p.id, mesh);
  }

  return {
    scene,
    karts,
    groundAt,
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
      map.update(time);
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
      boxMat.emissive.setHSL((time * 0.3) % 1, 0.85, 0.22);
      view.boxes.forEach((b, i) => {
        const m = boxMeshes[i];
        m.visible = b.active;
        m.rotation.set(time * 1.3, time * 1.7, 0);
        m.position.y = 13 + Math.sin(time * 3 + i) * 2;
      });

      pool(traps, trapGeo, trapMat, view.traps.length, (m) => m.scale.set(1, 0.4, 1));
      view.traps.forEach((t, i) => traps[i].position.set(t.x, groundAt(t.x, t.y) + 3, t.y));
      pool(orbs, orbGeo, orbMat, view.orbs.length);
      view.orbs.forEach((o, i) => orbs[i].position.set(o.x, groundAt(o.x, o.y) + 10 + Math.sin(time * 12 + i) * 2, o.y));

      for (const k of view.karts) {
        const mesh = karts.get(k.id);
        if (!mesh) continue;
        const u = mesh.userData;
        mesh.position.set(k.x, groundAt(k.x, k.y), k.y);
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
          m.emissiveMap?.dispose?.();
          for (const u of Object.values(m.uniforms ?? {})) if (u.value?.isTexture) u.value.dispose();
          m.dispose?.();
        }
        o.shadow?.dispose?.();
        if (o.isInstancedMesh) o.dispose();
      });
    },
  };
}

/** 跟在車子後面的鏡頭 */
export function createChaseCamera(THREE, fov = 70) {
  const cam = new THREE.PerspectiveCamera(fov, 16 / 9, 3, 7000);
  cam.userData.yaw = null;
  return cam;
}

/**
 * 更新跟車鏡頭：鏡頭方向慢慢轉向車頭方向，甩尾時看得到車身側面
 * @param {any} cam
 * @param {{x:number,y:number,angle:number,speed:number}} kart
 * @param {number} dt
 */
export function updateChaseCamera(cam, kart, dt, { dist = 62, height = 30, look = 45, groundAt = null } = {}) {
  const ud = cam.userData;
  if (ud.yaw == null) ud.yaw = kart.angle;
  let d = kart.angle - ud.yaw;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  ud.yaw += d * Math.min(1, dt * 5);
  const back = dist + Math.min(25, Math.max(0, kart.speed) * 0.05);
  const cx = Math.cos(ud.yaw);
  const cz = Math.sin(ud.yaw);
  const x = kart.x - cx * back;
  const z = kart.y - cz * back;
  // 開到草坡上時鏡頭跟著墊高，不會鑽進地底
  const lift = groundAt ? Math.max(0, groundAt(x, z), groundAt(kart.x, kart.y)) : 0;
  cam.position.set(x, height + lift, z);
  cam.lookAt(kart.x + cx * look, 8 + lift, kart.y + cz * look);
  return cam;
}
