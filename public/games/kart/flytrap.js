// 食人花在車上的樣子（模型是 items.bin 的 item-flytrap-*，tools/blender/items.py 建的）：
// 出場長出來、平常輕輕搖擺開合、頭轉向最近的對手；咬人時莖沿著曲線平滑伸長（不是一節一節），咬到閉嘴頓一下，結束時縮回枯萎。
// 規則（多遠、多久伸到、咬到沒有）都在 engine.js，這裡只管畫面
import { CONFIG } from './engine.js';

/** 畫面的時間與大小（秒、遊戲單位） */
export const FLYTRAP_LOOK = Object.freeze({
  grow: CONFIG.flytrapGrow, // 出場長出來（這段時間規則裡不咬）
  wilt: 0.6, // 收起來枯萎
  hold: 0.1, // 咬到時閉著嘴頓一下
  snap: 0.06, // 嘴巴閉上
  flash: 0.28, // 咬到的打擊光圈
  open: 0.62, // 嘴巴張到最大時每片捕蟲葉轉幾弧度
  mouth: 6.5, // 捕蟲葉樞紐往前這麼多是嘴巴中間，咬人時這一點對準對方
  attach: 3.4, // 莖頂插進頭座的深度（頭座從樞紐往後 4.4）
  stemBase: 1.2, // 莖從芽座的這個高度長出來
  rest: [3, 15, 0], // 平常莖頂的位置（花的座標，往前、往上）
  turn: 1.3, // 頭最多轉向旁邊幾弧度
});

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (x) => x * x * (3 - 2 * x);
const outCubic = (x) => 1 - (1 - x) ** 3;
/** 長出來：慢慢變大，快長好時稍微衝過頭一點再回來 */
const backOut = (x) => smooth(x) * (1 + 0.15 * Math.sin(Math.PI * x));

/**
 * 食人花這一刻的姿勢（純函式，方便測試）
 * @param {{start:number, end?:number|null, bite?:{t:number, result:string|null}|null}} s start 出現的時間、end 收起來的時間、bite 正在咬的（t 是開始伸出後幾秒）
 * @param {number} time 秒
 * @returns {{grow:number, wilt:number, reach:number, open:number, flash:number}} 都是 0～1：長出來、枯萎、伸出去、嘴巴張開、打擊光圈
 */
export function flytrapPose(s, time) {
  const L = FLYTRAP_LOOK;
  const grow = clamp01((time - s.start) / L.grow);
  const wilt = s.end == null ? 0 : clamp01((time - s.end) / L.wilt);
  // 平常的開合：慢慢一張一闔，偶爾比較大
  let open = (0.3 + 0.4 * (0.5 + 0.5 * Math.sin(time * 2.6)) ** 2) * smooth(clamp01((grow - 0.5) * 2));
  let reach = 0;
  let flash = 0;
  const b = s.bite;
  if (b && s.end == null) {
    const R = CONFIG.flytrapReach;
    const B = CONFIG.flytrapBack;
    if (b.t < R) {
      reach = outCubic(clamp01(b.t / R));
      open = 1;
    } else {
      const d = b.t - R;
      const shut = clamp01(1 - d / L.snap);
      if (b.result === 'bite') {
        // 咬住頓一下，再縮回來；縮到一半嘴巴才慢慢張開
        const x = clamp01((d - L.hold) / (B - L.hold));
        reach = 1 - smooth(x);
        open = shut + open * clamp01(x * 2 - 1);
        flash = clamp01(1 - d / L.flash);
      } else if (b.result === 'block') {
        // 撞到護盾被彈回來：一下子縮回、晃兩下
        const x = clamp01(d / B);
        reach = (1 - outCubic(x)) * 0.9 + Math.sin(x * Math.PI * 3) * 0.08 * (1 - x);
        open = shut * 0.6 + open * x;
      } else {
        // 咬空（或手機還沒收到結果）：在空中闔上嘴，再縮回來
        const x = clamp01(d / B);
        reach = 1 - smooth(x);
        open = shut + open * x;
      }
    }
  }
  return { grow, wilt, reach: Math.max(0, reach), open: clamp01(open), flash };
}

/** 一個零件組（items.bin 的 [{geo, mat}]）做成 Mesh；材質各自複製一份，才能各自變色枯萎 */
function partMesh(THREE, parts, name, mats, geoOf = (g) => g) {
  const g = new THREE.Group();
  g.name = name;
  for (const { geo, mat } of parts) {
    const m = mat.clone();
    mats.push(m);
    const mesh = new THREE.Mesh(geoOf(geo), m);
    mesh.castShadow = true;
    g.add(mesh);
  }
  return g;
}

/**
 * 建一株食人花（一台車一株，用到才建）
 * @param {any} THREE
 * @param {Record<string, Array<{geo:any, mat:any}>>} items itemSet 的結果
 * @returns {{group:any, pose:Function, dispose:Function}}
 */
export function createFlytrap(THREE, items) {
  const L = FLYTRAP_LOOK;
  const mats = [];
  const group = new THREE.Group();
  group.name = 'flytrap';
  const leaves = partMesh(THREE, items['flytrap-leaves'], 'flytrap-leaves', mats);
  // 莖：每株自己一份座標，每幀沿曲線重算；原本的直莖座標留著當基準
  const stems = [];
  const stem = partMesh(THREE, items['flytrap-stem'], 'flytrap-stem', mats, (geo) => {
    const own = geo.clone();
    own.userData = {};
    stems.push({ geo: own, pos: geo.attributes.position.array.slice(), nor: geo.attributes.normal.array.slice() });
    return own;
  });
  const length = Math.max(...stems.flatMap((s) => [...s.pos].filter((_, i) => i % 3 === 1)));
  for (const mesh of stem.children) mesh.frustumCulled = false; // 變形後的範圍每幀不同
  const head = new THREE.Group();
  head.name = 'flytrap-head';
  head.add(partMesh(THREE, items['flytrap-head'], 'flytrap-knob', mats));
  const top = partMesh(THREE, items['flytrap-top'], 'flytrap-top', mats);
  const bottom = partMesh(THREE, items['flytrap-bottom'], 'flytrap-bottom', mats);
  head.add(top, bottom);
  // 咬到時嘴巴前面的一圈光
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 1, 32), new THREE.MeshBasicMaterial({ color: 0xfff2a0, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  ring.name = 'flytrap-flash';
  ring.rotation.y = Math.PI / 2;
  ring.position.x = L.mouth;
  head.add(ring);
  group.add(leaves, stem, head);

  // 沿曲線取樣的點與框架（旋轉最小框架，莖才不會扭轉）
  const K = 28;
  const P = Array.from({ length: K }, () => new THREE.Vector3());
  const T = Array.from({ length: K }, () => new THREE.Vector3());
  const N = Array.from({ length: K }, () => new THREE.Vector3());
  const B = Array.from({ length: K }, () => new THREE.Vector3());
  const v = new THREE.Vector3();
  const w = new THREE.Vector3();
  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const p2 = new THREE.Vector3();
  const p3 = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const rest = new THREE.Vector3();
  const restDir = new THREE.Vector3();
  const reachTip = new THREE.Vector3();
  const reachDir = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const basis = new THREE.Matrix4();
  const brown = new THREE.Color(0x8a6b3c);
  const white = new THREE.Color(1, 1, 1);
  const restLen = Math.hypot(L.rest[0], L.rest[1] - L.stemBase);
  let yaw = 0;
  let last = null;

  /** 三次貝茲曲線在 t 的位置與切線 */
  function bezier(t, out, tan) {
    const u = 1 - t;
    out.set(0, 0, 0).addScaledVector(p0, u * u * u).addScaledVector(p1, 3 * u * u * t).addScaledVector(p2, 3 * u * t * t).addScaledVector(p3, t * t * t);
    tan.set(0, 0, 0).addScaledVector(p0, -3 * u * u).addScaledVector(p1, 3 * u * u - 6 * u * t).addScaledVector(p2, 6 * u * t - 3 * t * t).addScaledVector(p3, 3 * t * t).normalize();
  }

  /** 莖從芽座長到 p3、在 p3 朝 dir 方向接進頭座；粗細依拉長的程度變細（體積大約不變） */
  function bend(thin) {
    p0.set(0, L.stemBase, 0);
    const span = p0.distanceTo(p3);
    // 先往上長再彎向頭；伸得很長時彎的幅度有上限，不會拱成一座高橋
    p1.copy(p0).addScaledVector(up, Math.min(18, span * 0.55));
    p2.copy(p3).addScaledVector(dir, -Math.min(16, span * 0.45));
    for (let i = 0; i < K; i++) bezier(i / (K - 1), P[i], T[i]);
    // 旋轉最小框架（double reflection）：起點的框架和模型一樣（x、z 是橫切面）
    N[0].set(1, 0, 0).addScaledVector(T[0], -T[0].x).normalize();
    B[0].crossVectors(N[0], T[0]);
    for (let i = 0; i < K - 1; i++) {
      v.subVectors(P[i + 1], P[i]);
      const c1 = v.dot(v) || 1e-9;
      const rL = N[i].clone().addScaledVector(v, (-2 / c1) * v.dot(N[i]));
      const tL = T[i].clone().addScaledVector(v, (-2 / c1) * v.dot(T[i]));
      w.subVectors(T[i + 1], tL);
      const c2 = w.dot(w) || 1e-9;
      N[i + 1].copy(rL).addScaledVector(w, (-2 / c2) * w.dot(rL)).normalize();
      B[i + 1].crossVectors(N[i + 1], T[i + 1]);
    }
    for (const s of stems) {
      const pos = s.geo.attributes.position;
      const nor = s.geo.attributes.normal;
      for (let j = 0; j < pos.count; j++) {
        const x = s.pos[j * 3];
        const z = s.pos[j * 3 + 2];
        const f = Math.max(0, Math.min(K - 1.0001, (s.pos[j * 3 + 1] / length) * (K - 1)));
        const i = Math.floor(f);
        const k = f - i;
        // 在相鄰兩個取樣點之間內插位置與框架
        const px = P[i].x + (P[i + 1].x - P[i].x) * k;
        const py = P[i].y + (P[i + 1].y - P[i].y) * k;
        const pz = P[i].z + (P[i + 1].z - P[i].z) * k;
        const nx = N[i].x + (N[i + 1].x - N[i].x) * k;
        const ny = N[i].y + (N[i + 1].y - N[i].y) * k;
        const nz = N[i].z + (N[i + 1].z - N[i].z) * k;
        const bx = B[i].x + (B[i + 1].x - B[i].x) * k;
        const by = B[i].y + (B[i + 1].y - B[i].y) * k;
        const bz = B[i].z + (B[i + 1].z - B[i].z) * k;
        pos.setXYZ(j, px + (nx * x + bx * z) * thin, py + (ny * x + by * z) * thin, pz + (nz * x + bz * z) * thin);
        const ax = s.nor[j * 3];
        const ay = s.nor[j * 3 + 1];
        const az = s.nor[j * 3 + 2];
        const tx = T[i].x + (T[i + 1].x - T[i].x) * k;
        const ty = T[i].y + (T[i + 1].y - T[i].y) * k;
        const tz = T[i].z + (T[i + 1].z - T[i].z) * k;
        nor.setXYZ(j, nx * ax + tx * ay + bx * az, ny * ax + ty * ay + by * az, nz * ax + tz * ay + bz * az);
      }
      pos.needsUpdate = true;
      nor.needsUpdate = true;
    }
  }

  return {
    group,
    /** 莖原本（直的）的頂點座標：測試用來把頂點分成一圈一圈 */
    stemRest: stems[0].pos,
    /**
     * 擺一個姿勢
     * @param {ReturnType<typeof flytrapPose>} pose
     * @param {number} time 秒（搖擺用）
     * @param {{look?:any, target?:any}} [o] look：最近的對手在花的座標裡的位置（頭會慢慢轉過去）；target：正在咬的車（嘴巴伸到這一點）
     */
    pose(pose, time, { look = null, target = null } = {}) {
      const dt = last == null ? 0 : Math.max(0, Math.min(0.1, time - last));
      last = time;
      const { grow, wilt, reach, open, flash } = pose;
      group.visible = grow > 0 && wilt < 1;
      if (!group.visible) return;
      // 頭慢慢轉向最近的對手（只轉水平方向，最多轉 turn 弧度）
      const want = look ? Math.max(-L.turn, Math.min(L.turn, Math.atan2(-look.z, look.x))) : 0;
      yaw += (want - yaw) * Math.min(1, dt * 4);
      const cy = Math.cos(yaw);
      const sy = Math.sin(yaw);
      // 平常的位置：輕輕搖擺；枯萎時往外側（-z，離開駕駛）垂下來
      const sway = 1 - reach;
      rest.set(L.rest[0] * cy + Math.sin(time * 1.3) * 0.7 * sway - wilt * 3, L.rest[1] + Math.sin(time * 2.1) * 0.5 * sway - wilt * 7, -L.rest[0] * sy + Math.sin(time * 1.7 + 1) * 0.7 * sway - wilt * 6);
      restDir.set(cy * (1 - wilt), 0.12 + Math.sin(time * 2.1 + 0.6) * 0.08 - wilt * 1.6, -sy * (1 - wilt) - wilt).normalize();
      dir.copy(restDir);
      p3.copy(rest);
      if (target && reach > 0) {
        // 嘴巴中間對準對方：頭座在目標前面 mouth、莖頂再往後 attach
        reachDir.subVectors(target, rest).normalize();
        reachTip.copy(target).addScaledVector(reachDir, -(L.mouth + L.attach));
        p3.lerp(reachTip, reach);
        dir.lerp(reachDir, reach).normalize();
      }
      const stretch = Math.max(1, Math.hypot(p3.x, p3.y - L.stemBase, p3.z) / restLen);
      bend(Math.max(0.55, 1 / Math.sqrt(stretch)));
      // 頭：x 軸朝 dir、y 軸盡量朝上
      head.position.copy(p3).addScaledVector(dir, L.attach);
      v.copy(up).addScaledVector(dir, -dir.dot(up)).normalize();
      w.crossVectors(dir, v);
      basis.makeBasis(dir, v, w);
      head.quaternion.setFromRotationMatrix(basis);
      // 咬到的那一下頭被壓扁一點
      const squash = flash * 0.18;
      head.scale.set(1 - squash * 0.5, 1 + squash, 1 + squash);
      top.rotation.z = open * L.open;
      bottom.rotation.z = -open * L.open;
      ring.material.opacity = flash * 0.9;
      ring.scale.setScalar(2 + (1 - flash) * 9);
      ring.visible = flash > 0.01;
      // 長出來：從芽座整株放大（彈一下）；枯萎：變褐色、縮小
      group.scale.setScalar(Math.max(0.001, backOut(grow) * (1 - wilt * wilt)));
      for (const m of mats) m.color.copy(white).lerp(brown, wilt);
    },
    dispose() {
      for (const s of stems) s.geo.dispose();
      for (const m of mats) m.dispose();
      ring.geometry.dispose();
      ring.material.dispose();
    },
  };
}
