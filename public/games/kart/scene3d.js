// 第三人稱 3D 場景：用 Three.js 把同一套 2D 物理畫成立體畫面
// THREE 由呼叫端傳入，瀏覽器用 /vendor/three/three.module.js，測試用 node_modules 的 three
import { rampLift, surfaceHeight } from './terrain.js';
import { buildScenery, MOOD } from './scenery.js';
import { softSpot } from './textures.js';
import { fadeNear } from './parts.js';
import { buildKart } from './kart-models.js';
import { createKartFx } from './kart-fx.js';
import { cleanLoadout } from './loadout.js';
import { effectModels, flyingModels, trapModels } from './item-models.js';

/** 名字標籤依鏡頭距離的大小（寬:高 = 4:1） */
export function labelScale(dist) {
  if (dist < 124) return { x: 0.0001, y: 0.0001, z: 1 };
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
  const groundAt = (x, y, z) => surfaceHeight(track, x, y, z);
  /** 沒有附高度的東西就用地面高度 */
  const heightOf = (o) => o.z ?? groundAt(o.x, o.y);

  // 道具箱
  const boxGeo = new THREE.BoxGeometry(14, 14, 14);
  const boxMeshes = [];
  const boxMat = new THREE.MeshLambertMaterial({ color: 0x8a8a8a, map: itemBoxTexture(THREE), emissive: 0x8844ff, transparent: true, opacity: 0.8 });
  fadeNear(boxMat);
  const boxGroup = new THREE.Group();
  scene.add(boxGroup);

  // 陷阱、電球用物件池
  const trapKinds = trapModels(THREE);
  const flyKinds = flyingModels(THREE);
  const fx = effectModels(THREE);
  fadeNear(fx.coin.mat);
  const traps = { gum: [], frost: [] };
  const orbs = Object.fromEntries(Object.keys(flyKinds).map((kind) => [kind, []]));
  const drones = [];
  const clouds = [];
  let coinMesh = null;
  const dummy = new THREE.Object3D();
  const ringGeo = new THREE.RingGeometry(0.82, 1, 40);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xfff09a, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false });
  const rings = [];
  const waveStart = new Map();
  const ropeGeo = new THREE.BoxGeometry(1, 1, 1);
  const ropeMat = new THREE.MeshBasicMaterial({ color: 0xff5a5a, transparent: true, opacity: 0.8 });
  const ropes = [];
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
    const mesh = buildKart(THREE, { color: p.color, loadout: cleanLoadout(p.loadout), quality, shadowMap: kartShadow });
    const label = makeLabel(THREE, p.name, p.color);
    if (label) {
      label.position.y = (mesh.userData.height ?? 26) + 9;
      mesh.add(label);
    }
    mesh.userData.label = label;
    scene.add(mesh);
    karts.set(p.id, mesh);
  }

  const kartFx = createKartFx(THREE, { quality, deco: track.theme.deco, players });
  scene.add(kartFx.group);
  const placeOf = (id) => karts.get(id)?.position;

  return {
    scene,
    karts,
    fx: kartFx,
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
    /** 手機省效能：離自己太遠的車不畫名牌和影子 */
    hideFar(x, y, range) {
      for (const mesh of karts.values()) {
        const near = Math.hypot(mesh.position.x - x, mesh.position.z - y) < range;
        mesh.userData.shadow.visible = near;
        if (mesh.userData.label && !mesh.userData.label.userData.off) mesh.userData.label.visible = near;
      }
    },
    hideLabel(id) {
      const label = karts.get(id)?.userData.label;
      if (!label) return;
      label.visible = false;
      label.userData.off = true;
    },
    /** 依照目前狀態更新所有物件位置 */
    update(view, time) {
      map.update(time);
      if (boxMeshes.length !== view.boxes.length) {
        boxGroup.clear();
        boxMeshes.length = 0;
        for (const b of view.boxes) {
          const m = new THREE.Mesh(boxGeo, boxMat);
          m.position.set(b.x, heightOf(b) + 13, b.y);
          m.userData.base = heightOf(b);
          if (b.twin) {
            // 雙道具箱：上下兩個連在一起
            const top = new THREE.Mesh(boxGeo, boxMat);
            top.position.y = 17;
            top.rotation.y = 0.8;
            m.add(top);
          }
          boxGroup.add(m);
          boxMeshes.push(m);
        }
      }
      boxMat.emissive.setHSL((time * 0.3) % 1, 0.85, 0.22);
      view.boxes.forEach((b, i) => {
        const m = boxMeshes[i];
        m.visible = b.active;
        m.rotation.set(b.twin ? 0 : time * 1.3, time * 1.7, 0);
        m.position.y = m.userData.base + 13 + Math.sin(time * 3 + i) * 2;
      });

      for (const [kind, { geo, mat }] of Object.entries(trapKinds)) {
        const list = view.traps.filter((t) => (t.kind ?? 'gum') === kind);
        pool(traps[kind], geo, mat, list.length, (m) => { m.name = `trap-${kind}`; });
        list.forEach((t, i) => traps[kind][i].position.set(t.x, heightOf(t), t.y));
      }
      for (const [kind, { geo, mat }] of Object.entries(flyKinds)) {
        const list = view.orbs.filter((o) => (o.kind ?? 'orb') === kind);
        pool(orbs[kind], geo, mat, list.length, (m) => { m.name = `fly-${kind}`; });
        list.forEach((o, i) => {
          orbs[kind][i].position.set(o.x, heightOf(o) + 10 + Math.sin(time * 12 + i) * 2, o.y);
          const mesh = orbs[kind][i];
          if (kind === 'comet') {
            // 頭朝前進方向，尾巴拖在後面
            const from = mesh.userData.from ?? { x: o.x, y: o.y };
            if (Math.hypot(o.x - from.x, o.y - from.y) > 1) {
              mesh.rotation.y = -Math.atan2(o.y - from.y, o.x - from.x);
              mesh.userData.from = { x: o.x, y: o.y };
            } else mesh.userData.from = from;
          } else mesh.rotation.y = time * 14;
        });
      }

      const coins = view.coins ?? [];
      if (coins.length && coinMesh?.count !== coins.length) {
        coinMesh = new THREE.InstancedMesh(fx.coin.geo, fx.coin.mat, coins.length);
        coinMesh.name = 'coins';
        coinMesh.frustumCulled = false;
        scene.add(coinMesh);
      }
      coins.forEach((c, i) => {
        dummy.position.set(c.x, heightOf(c) + 12 + Math.sin(time * 3 + i) * 1.5, c.y);
        dummy.rotation.set(0, time * 3 + i * 0.4, 0);
        dummy.scale.setScalar(c.active ? 1 : 0);
        dummy.updateMatrix();
        coinMesh.setMatrixAt(i, dummy.matrix);
      });
      if (coinMesh) coinMesh.instanceMatrix.needsUpdate = true;

      const waves = [];
      const pulls = [];
      const pilots = [];
      const rained = [];
      for (const k of view.karts) {
        const mesh = karts.get(k.id);
        if (!mesh) continue;
        const u = mesh.userData;
        const base = heightOf(k);
        const lift = rampLift(track, k.x, k.y, base);
        const cos = Math.cos(k.angle);
        const sin = Math.sin(k.angle);
        // 車頭跟著坡度抬起；飛在空中時保持水平
        const rise = k.hop > 0 ? 0 : groundAt(k.x + cos * 14, k.y + sin * 14, base) - groundAt(k.x - cos * 14, k.y - sin * 14, base) + (lift > 0 ? 5 : 0);
        const pitch = Math.atan2(Math.max(-16, Math.min(16, rise)), 28);
        u.pitch = (u.pitch ?? pitch) + (pitch - (u.pitch ?? pitch)) * 0.25;
        mesh.position.set(k.x, base + lift + (k.hop || 0), k.y);
        mesh.rotation.set(0, -k.angle, u.pitch, 'YXZ');
        u.shadow.position.y = 1 - (k.hop || 0);
        u.body.rotation.y = -(k.spinAngle || 0);
        u.body.position.y = k.spinAngle ? Math.abs(Math.sin(k.spinAngle * 0.5)) * 6 : 0;
        u.flame.visible = !!k.boost;
        if (k.boost) u.flame.scale.set(0.95 + Math.sin(time * 61) * 0.22 + Math.sin(time * 37) * 0.12, 1, 1);
        // 轉彎時車身往外傾，甩尾更明顯
        let swing = k.angle - (u.angle ?? k.angle);
        swing = Math.atan2(Math.sin(swing), Math.cos(swing)) / Math.max(1 / 240, time - (u.time ?? time - 1 / 60));
        u.angle = k.angle;
        u.time = time;
        const tilt = Math.max(-0.2, Math.min(0.2, swing * (k.drift >= 0 ? 0.075 : 0.05)));
        u.tilt = (u.tilt ?? 0) + (tilt - (u.tilt ?? 0)) * 0.15;
        u.body.rotation.x = k.spinAngle ? 0 : u.tilt;
        u.shield.visible = !!(k.shield || k.cloak);
        if (k.cloak) u.shield.material.color.setHSL(0.56 + Math.sin(time * 2.4) * 0.17, 0.9, 0.62); // 極光：綠、藍、紫之間慢慢變
        else if (u.wasCloak) u.shield.material.color.set(0x78dcff);
        u.wasCloak = !!k.cloak;
        if (k.pilot) pilots.push(mesh.position);
        if (k.storm) rained.push(mesh.position);
        // 滑翔翼：飛得夠高才打開，慢慢展開
        const open = k.hop > 14 ? 1 : 0;
        u.open = (u.open ?? 0) + (open - (u.open ?? 0)) * 0.2;
        u.glider.visible = u.open > 0.05;
        u.glider.scale.setScalar(Math.max(0.05, u.open));
        for (const w of u.wheels) w.rotation.z -= (k.speed || 0) * 0.0035;
        if (k.wave) waves.push([mesh, k.id]);
        if (k.pull != null && karts.has(k.pull)) pulls.push([mesh.position, karts.get(k.pull).position]);
        u.paint.transparent = !k.connected;
        u.paint.opacity = k.connected ? 1 : 0.45;
      }

      kartFx.update(view.karts, placeOf, time);

      // 震波：從車子往外擴散的光圈
      const seen = new Set(waves.map(([, id]) => id));
      for (const id of waveStart.keys()) if (!seen.has(id)) waveStart.delete(id);
      pool(rings, ringGeo, ringMat, waves.length, (m) => {
        m.rotation.x = -Math.PI / 2;
        m.name = 'wave';
      });
      waves.forEach(([mesh, id], i) => {
        if (!waveStart.has(id)) waveStart.set(id, time);
        rings[i].position.copy(mesh.position).y += 6;
        rings[i].scale.setScalar(20 + Math.min(1, (time - waveStart.get(id)) / 0.45) * 190);
      });
      const above = (list, model, spots, lift, spin) => {
        pool(list, model.geo, model.mat, spots.length, (m) => { m.name = model.name; });
        spots.forEach((at, i) => {
          list[i].position.copy(at).y += lift + Math.sin(time * 5 + i) * 1.5;
          list[i].rotation.y = time * spin;
        });
      };
      above(drones, fx.drone, pilots, 56, 6);
      above(clouds, fx.cloud, rained, 58, 0.4);
      // 磁力繩：兩台車之間的光束
      pool(ropes, ropeGeo, ropeMat, pulls.length, (m) => { m.name = 'rope'; });
      pulls.forEach(([a, b], i) => {
        const rope = ropes[i];
        rope.position.copy(a).add(b).multiplyScalar(0.5).y += 10;
        rope.scale.set(1.4 + Math.sin(time * 40) * 0.5, 1.4, a.distanceTo(b));
        rope.lookAt(b.x, b.y + 10, b.z);
      });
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

const lerpTo = (a, b, t) => a + (b - a) * t;

/** 速度越快，鏡頭拉越遠、看越廣，才來得及反應 */
export function cameraFor(cc) {
  return cc === 300 ? { fov: 3, view: { dist: 108, height: 58, look: 74, follow: 4.8 } } : { fov: 0, view: {} };
}

/** 跟在車子後面的鏡頭 */
export function createChaseCamera(THREE, fov = 70) {
  const cam = new THREE.PerspectiveCamera(fov, 16 / 9, 3, 7000);
  cam.userData.yaw = null;
  cam.userData.fov = fov;
  return cam;
}

/**
 * 更新跟車鏡頭：鏡頭方向慢慢轉向車頭方向，甩尾時看得到車身側面
 * @param {any} cam
 * @param {{x:number,y:number,angle:number,speed:number}} kart
 * @param {number} dt
 */
export function updateChaseCamera(cam, kart, dt, { dist = 100, height = 56, look = 62, follow = 4, groundAt = null } = {}) {
  const ud = cam.userData;
  if (ud.yaw == null) ud.yaw = kart.angle;
  let d = kart.angle - ud.yaw;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  ud.yaw += d * Math.min(1, dt * follow);
  // 加速時視野瞬間拉寬，衝刺感更強
  const rush = kart.boost || kart.boostTime > 0 ? 1 : 0;
  ud.rush = (ud.rush ?? 0) + (rush - (ud.rush ?? 0)) * Math.min(1, dt * (rush ? 9 : 3.5));
  if (ud.fov) {
    cam.fov = ud.fov + ud.rush * 9;
    cam.updateProjectionMatrix();
  }
  const back = dist + Math.min(25, Math.max(0, kart.speed) * 0.05);
  const cx = Math.cos(ud.yaw);
  const cz = Math.sin(ud.yaw);
  const x = kart.x - cx * back;
  const z = kart.y - cz * back;
  const base = kart.z ?? 0;
  const hop = kart.hop ?? 0;
  const at = (px, pz) => (groundAt ? groundAt(px, pz, base) : base);
  const tx = kart.x + cx * look;
  const tz = kart.y + cz * look;
  // 高度慢慢跟上，過坡頂和跳台時畫面才不會跳
  const wantLift = Math.max(base, at(x, z)) + hop * 0.45;
  const wantLook = lerpTo(base, Math.max(base - 14, Math.min(base + 14, at(tx, tz))), 0.8) + hop * 0.7;
  const k = ud.lift == null || Math.abs(wantLift - ud.lift) > 60 ? 1 : Math.min(1, dt * 9);
  ud.lift = (ud.lift ?? 0) + (wantLift - (ud.lift ?? 0)) * k;
  ud.look = (ud.look ?? 0) + (wantLook - (ud.look ?? 0)) * k;
  // 不管怎麼平滑，鏡頭都不可以鑽進地底
  cam.position.set(x, Math.max(height + ud.lift, at(x, z) + 9), z);
  cam.lookAt(tx, 8 + ud.look, tz);
  return cam;
}
