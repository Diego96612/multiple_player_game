// 道路本體與跨在路上的構造物：路面、路緣、橋、隧道、加速帶、跳台
import { barriers, groundDistance, groundHeight, lerp, fbm, naturalHeight, rand, smooth, trackDistance, trackInfo } from './terrain.js';
import { RAMP } from './tracks.js';
import * as tex from './textures.js';
import { mergeParts, sweptRoof } from './models.js';
import { bridgeTower, lathe, scroll } from './ornate.js';
import { glowing, instances, paint, pick, ribbon } from './parts.js';

const LINES = {
  water: { edge: [244, 244, 240], center: [244, 244, 240], tint: [1, 1.01, 1.05] },
  trees: { edge: [238, 234, 222], center: [240, 196, 70], tint: [1.02, 1, 0.97] },
  neon: { edge: [120, 250, 255], center: [255, 120, 245], glow: [20, 120, 135], tint: [0.5, 0.52, 0.72] },
  lantern: { edge: [240, 222, 186], center: [232, 178, 92], tint: [0.86, 0.8, 0.8] },
};
const KERBS = {
  water: [[206, 52, 44], [244, 242, 236]], trees: [[236, 176, 52], [240, 238, 230]],
  neon: [[255, 70, 240], [36, 38, 70]], lantern: [[196, 44, 36], [236, 214, 166]],
};

function buildSurface({ THREE, track, q, group }) {
  const { half, corner } = trackInfo(track);
  const deco = track.theme.deco;
  const n = track.pts.length;
  const lay = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  const flat = () => [-1, -0.5, 0, 0.5, 1].map((k) => [k * half, 0.35, (k + 1) / 2]);
  const road = new THREE.Mesh(
    ribbon(THREE, track, flat, { repeat: Math.round(track.length / track.width) }),
    new THREE.MeshLambertMaterial({ map: tex.roadSurface(THREE, q.tex, q.aniso, LINES[deco]), ...lay }),
  );
  road.name = 'asphalt';
  group.add(road);

  // 彎道路緣：微微隆起的兩色水泥
  const kerbMat = new THREE.MeshLambertMaterial({ map: tex.kerbStripes(THREE, ...KERBS[deco], q.aniso) });
  const grow = corner.map((c, i) => (track.pts[i].wall ? 0 : smooth(0.12, 0.45, Math.abs(c))));
  for (const side of [-1, 1]) {
    const geo = ribbon(THREE, track, (i) => {
      const k = grow[i];
      return [[side * (half - 2), 0.42, 0], [side * (half - 2 + 7 * k), 0.42 + 1.5 * k, 0.5], [side * (half - 2 + 13 * k), 0.2 * k, 1]];
    }, { skip: (i) => grow[i] < 0.03 && grow[(i + 1) % n] < 0.03, repeat: Math.round(n / 3) });
    group.add(new THREE.Mesh(geo, kerbMat));
  }

  // 起跑線
  const s = track.pts[0];
  const start = new THREE.Mesh(new THREE.PlaneGeometry(track.width / 4, track.width), new THREE.MeshLambertMaterial({ map: tex.checker(THREE, 2, 8), ...lay, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  start.rotation.set(-Math.PI / 2, 0, -s.angle);
  start.position.set(s.x, s.z + 0.6, s.y);
  group.add(start);
}

const slopeAt = (track, i) => {
  const { pts, spacing } = track;
  const n = pts.length;
  return Math.atan2(pts[(i + 2) % n].z - pts[(i - 2 + n) % n].z, spacing * 4);
};

function buildPads({ THREE, track, clock, group, neon }) {
  if (!track.pads.length) return;
  // 往前流動的箭頭
  const map = paint(THREE, 32, 32, (x, y) => {
    const k = (((x + Math.abs(y - 15.5) * 0.9) % 16) + 16) % 16;
    if (y < 2 || y > 29) return [255, 255, 255];
    return k < 7 ? [255, 236, 110] : neon ? [170, 30, 220] : [240, 96, 30];
  });
  const mat = new THREE.MeshBasicMaterial({ map, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = clock;
    shader.fragmentShader = `uniform float uTime;\n${shader.fragmentShader}`.replace('#include <map_fragment>', 'diffuseColor *= texture2D( map, vec2( vMapUv.x + uTime * 1.6, vMapUv.y ) );');
  };
  mat.customProgramCacheKey = () => 'pads';
  const list = track.pads.map(({ seg, lane }) => {
    const p = track.pts[seg];
    return { x: p.x + p.nx * lane, y: p.y + p.ny * lane, h: p.z + 0.9, rot: -p.angle, tilt: slopeAt(track, seg) };
  });
  const geo = new THREE.PlaneGeometry(68, 64).rotateX(-Math.PI / 2);
  // 貼圖的箭頭尖端朝 -u，轉成朝車子前進的 +x
  geo.attributes.uv.array.forEach((v, k, a) => { if (k % 2 === 0) a[k] = 1 - v; });
  group.add(instances(THREE, geo, mat, list, { shadow: false, name: 'pads' }));
}

function buildJumps({ THREE, track, group, neon }) {
  const stripes = neon ? [0xff3df5, 0x1c1e3a] : [0xffcf3a, 0x2b2b30];
  for (const { seg } of track.jumps) {
    const p = track.pts[seg];
    const w = track.width * 0.92;
    const wedge = new THREE.Shape();
    wedge.moveTo(-RAMP.length, 0);
    wedge.lineTo(0, 0);
    wedge.lineTo(0, RAMP.height);
    const parts = [];
    const cols = 12;
    for (let i = 0; i < cols; i++) {
      parts.push({ geo: new THREE.ExtrudeGeometry(wedge, { depth: w / cols, bevelEnabled: false }), at: [0, 0, -w / 2 + (i * w) / cols], color: stripes[i % 2] });
    }
    const m = new THREE.Mesh(mergeParts(THREE, parts), neon ? glowing(THREE) : new THREE.MeshLambertMaterial({ vertexColors: true }));
    m.position.set(p.x, p.z + 0.4, p.y);
    m.rotation.set(0, -p.angle, slopeAt(track, seg), 'YXZ');
    m.name = 'jump';
    m.receiveShadow = true;
    group.add(m);
  }
}

// 護欄的樣子：bands 是一條條橫向的板子 [下緣, 上緣, 兩種交錯的顏色]，wave 是上緣波浪的高度
const BARRIERS = {
  water: { bands: [[-8, 8, [0xfaf6ec, 0xe2604a]], [8, 9.8, [0x2f9d98, 0x2f9d98]]], wave: 2.4, post: 0xfdfaf2, top: 0xf0c765 },
  trees: { bands: [[1.5, 4.6, [0x8a5f38, 0x7a5230]], [7, 10, [0x9c6d42, 0x8a5f38]]], wave: 1.2, post: 0x6a4527, top: 0xc98f4e },
  neon: { bands: [[-4, 8, [0x33365a, 0x272a4c]]], wave: 0, post: 0x4a4e80, top: 0x8d6bff },
  lantern: { bands: [[-6, 4, [0x7c2a22, 0x8c3127]], [7, 9.6, [0xd23c2c, 0xd23c2c]], [9.6, 11, [0xf0c765, 0xf0c765]]], wave: 1.6, post: 0xc8372a, top: 0xf0c765 },
};

/** 整圈兩側的護欄（橋和隧道有自己的欄杆），位置和引擎的碰撞共用 barriers() */
function buildBarriers({ THREE, track, q, group }) {
  const { pts, n } = track;
  const deco = track.theme.deco;
  const look = BARRIERS[deco];
  const fine = q.crowd === 1;
  const step = fine ? 1 : 2;
  const posts = [];
  const solidPos = [];
  const solidCol = [];
  const glowPos = [];
  const glowCol = [];
  const c = new THREE.Color();
  const quad = (a, b, y0, y1, pos, col, color) => {
    const [p, q2, r, s] = [[a.x, a.h + y0(a), a.y], [b.x, b.h + y0(b), b.y], [b.x, b.h + y1(b), b.y], [a.x, a.h + y1(a), a.y]];
    pos.push(...p, ...q2, ...r, ...p, ...r, ...s);
    c.set(color);
    for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
  };
  barriers(track).forEach((wall, at) => {
    const side = at ? 1 : -1;
    const spot = (i, out) => {
      const p = pts[i % n];
      const off = side * (wall[i % n] + out);
      const x = p.x + p.nx * off;
      const y = p.y + p.ny * off;
      return { x, y, i, h: Math.max(p.z, Math.min(p.z + 6, groundHeight(track, x, y))) };
    };
    const inner = [];
    const outer = [];
    for (let i = 0; i <= n; i += step) {
      inner[i] = spot(i, 0);
      outer[i] = spot(i, 2.4);
    }
    for (let i = 0; i + step <= n; i += step) {
      const [a, b] = [pts[i], pts[(i + step) % n]];
      if (a.wall && b.wall) continue;
      const j = i + step;
      look.bands.forEach(([low, high, colors], k) => {
        // 上緣做成一波一波的弧形；疊在上面的板子整條跟著起伏
        const bump = (s) => look.wave * Math.abs(Math.sin((s.i * Math.PI) / 8));
        const y0 = (s) => low + (k > 0 ? bump(s) : 0);
        const y1 = (s) => high + bump(s);
        const color = colors[Math.floor(i / 4) % 2];
        quad(inner[i], inner[j], y0, y1, solidPos, solidCol, color);
        if (fine) quad(outer[j], outer[i], y0, y1, solidPos, solidCol, color);
      });
      if (deco === 'neon') quad(inner[i], inner[j], () => 8, () => 10.5, glowPos, glowCol, at ? 0xff3df5 : 0x30f2ff);
      if (i % 8 === 0) posts.push({ ...spot(i, 1.2), rot: -a.angle });
    }
  });
  const mesh = (pos, col, mat, name) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat);
    m.name = name;
    m.castShadow = name === 'barrier';
    group.add(m);
  };
  mesh(solidPos, solidCol, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 'barrier');
  if (glowPos.length) mesh(glowPos, glowCol, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false }), 'barrier-glow');
  const seg = fine ? 8 : 4;
  const post = mergeParts(THREE, [
    { geo: lathe(THREE, fine ? [[2.6, -10], [2.6, 2], [1.7, 4], [1.7, 9], [2.8, 11]] : [[2.4, -8], [2.2, 11]], seg), color: look.post },
    { geo: lathe(THREE, fine ? [[2.8, 11], [1.4, 12], [2.5, 14], [1.6, 16], [0, 19]] : [[2.4, 11], [2.2, 14], [0, 18]], seg), color: look.top },
  ]);
  group.add(instances(THREE, post, new THREE.MeshLambertMaterial({ vertexColors: true }), posts, { name: 'barrier-posts' }));
}

const BRIDGES = {
  water: { deck: 0xe9e4d8, rail: 0xffffff, cap: 0xd84a35, pier: 0xd6d0c2, every: 16 },
  trees: { deck: 0x7a5030, rail: 0x8d6238, cap: 0xc49a5e, pier: 0x6a4a30, every: 0 },
  neon: { deck: 0x4a4d72, rail: 0x3a3d62, cap: 0x30f2ff, pier: 0x54587e, every: 14 },
  lantern: { deck: 0x7c2a22, rail: 0xc8372a, cap: 0xf0c765, pier: 0x8c3127, every: 9 },
};

function buildBridges({ THREE, track, group, solid }) {
  const { half } = trackInfo(track);
  const deco = track.theme.deco;
  const look = BRIDGES[deco];
  const both = new THREE.MeshLambertMaterial({ color: look.deck, side: THREE.DoubleSide });
  const railMat = new THREE.MeshLambertMaterial({ color: look.rail, side: THREE.DoubleSide });
  const capMat = deco === 'neon' ? new THREE.MeshBasicMaterial({ color: look.cap, side: THREE.DoubleSide, toneMapped: false }) : new THREE.MeshLambertMaterial({ color: look.cap, side: THREE.DoubleSide });
  const e = half + 9;
  const open = deco === 'water' || deco === 'trees' || deco === 'lantern';
  for (const range of track.bridges) {
    const add = (geo, mat, name) => {
      const m = geo.isInstancedMesh ? geo : new THREE.Mesh(geo, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      m.name = name;
      group.add(m);
    };
    add(ribbon(THREE, track, () => [[-half + 2, 0.1], [-e, 0.1], [-e, -13], [-e * 0.6, -17], [e * 0.6, -17], [e, -13], [e, 0.1], [half - 2, 0.1]], { range }), both, 'bridge');
    for (const side of [-1, 1]) {
      const x = side * (half + 4);
      // 欄杆：看得到風景的橋用細欄杆，高架道路用實心護牆
      if (open) add(ribbon(THREE, track, () => [[x, 5], [x, 7]], { range }), railMat, 'rail');
      else add(ribbon(THREE, track, () => [[x, 0], [x, 11]], { range }), railMat, 'rail');
      add(ribbon(THREE, track, () => [[x - 1.6, 11], [x + 1.6, 12.4]], { range }), capMat, 'rail');
    }
    const posts = [];
    const piers = [];
    for (let i = range.from; i <= range.to; i++) {
      const p = track.pts[i % track.n];
      if (open) for (const side of [-1, 1]) posts.push({ x: p.x + p.nx * side * (half + 4), y: p.y + p.ny * side * (half + 4), h: p.z, rot: -p.angle });
      if (!look.every || (i - range.from) % look.every !== Math.floor(look.every / 2)) continue;
      for (const side of deco === 'neon' ? [0] : [-0.7, 0.7]) {
        const x = p.x + p.nx * side * half;
        const y = p.y + p.ny * side * half;
        const base = groundHeight(track, x, y) - 6;
        const tall = p.z - 14 - base;
        // 橋墩不能落在底下的路上
        if (tall < 14 || groundDistance(track, x, y).d < half + 38) continue;
        piers.push({ geo: new THREE.CylinderGeometry(deco === 'neon' ? 11 : 6, deco === 'neon' ? 13 : 8, tall, 10), at: [x, base + tall / 2, y], color: look.pier });
        if (deco === 'neon') piers.push({ geo: new THREE.BoxGeometry(26, 9, half * 1.7), at: [x, p.z - 21, y], rot: [0, -p.angle, 0], color: look.pier });
      }
    }
    if (posts.length) add(instances(THREE, new THREE.BoxGeometry(1.8, 12, 1.8).translate(0, 6, 0), railMat, posts), null, 'posts');
    if (piers.length) add(mergeParts(THREE, piers), solid, 'piers');
    if (deco === 'trees' || deco === 'water') suspension({ THREE, track, group, solid, range, half, deco });
  }
}

/** 吊橋：兩端立塔，主纜用拋物線垂下來 */
function suspension({ THREE, track, group, solid, range, half, deco }) {
  const parts = [];
  const span = range.to - range.from;
  const red = deco === 'water';
  const towers = [0.2, 0.8].map((k) => Math.round(range.from + span * k));
  const high = 92;
  const top = red ? 0xd84a35 : 0x7a5030;
  for (const i of towers) {
    const p = track.pts[i % track.n];
    const base = Math.min(...[-1, 1].map((side) => Math.min(p.z - 20, groundHeight(track, p.x + p.nx * side * (half + 14), p.y + p.ny * side * (half + 14)) - 5)));
    for (const part of bridgeTower(THREE, half + 14, high, p.z - base, top)) parts.push({ geo: mergeParts(THREE, [part]), at: [p.x, p.z, p.y], rot: [0, -p.angle, 0] });
  }
  const sag = (i) => {
    const k = (i - towers[0]) / (towers[1] - towers[0]);
    if (k >= 0 && k <= 1) return 20 + (high - 26) * (2 * k - 1) ** 2;
    const out = k < 0 ? (i - range.from) / Math.max(1, towers[0] - range.from) : (range.to - i) / Math.max(1, range.to - towers[1]);
    return lerp(6, high - 6, Math.max(0, out));
  };
  const rope = red ? 0xf4f0e6 : 0xb08a5a;
  for (const side of [-1, 1]) {
    const at = (i) => {
      const p = track.pts[i % track.n];
      return new THREE.Vector3(p.x + p.nx * side * (half + 12), p.z + sag(i), p.y + p.ny * side * (half + 12));
    };
    for (let i = range.from; i < range.to; i++) {
      const a = at(i);
      const b = at(i + 1);
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const dir = b.clone().sub(a);
      const turn = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()));
      parts.push({ geo: new THREE.CylinderGeometry(1.3, 1.3, dir.length() + 0.6, 5), at: mid.toArray(), rot: [turn.x, turn.y, turn.z], color: rope });
      if (i % 2 === 0) {
        const p = track.pts[i % track.n];
        const h = a.y - p.z - 5;
        if (h > 3) parts.push({ geo: new THREE.CylinderGeometry(0.45, 0.45, h, 4), at: [a.x, p.z + 5 + h / 2, a.z], color: rope });
      }
    }
  }
  const m = new THREE.Mesh(mergeParts(THREE, parts), solid);
  m.castShadow = true;
  m.name = 'suspension';
  group.add(m);
}

/** 拱形橫切面 */
function arch(w, wall, top, segs = 12) {
  const out = [[-w, -1]];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI;
    out.push([-Math.cos(a) * w, wall + Math.sin(a) * (top - wall)]);
  }
  out.push([w, -1]);
  return out;
}

const HEIGHT = 84;

function hoop(THREE, w, r) {
  const curve = new THREE.CatmullRomCurve3(arch(w, 28, HEIGHT - 2).map(([z, y]) => new THREE.Vector3(0, y, z)));
  return new THREE.TubeGeometry(curve, 26, r, 5);
}

/** 洞口的裝飾：山洞堆滿嶙峋的岩塊，磚造隧道是翹簷門樓 */
function portalTrim(THREE, track, i, { w, wide, hill, cave }) {
  const p = track.pts[i];
  const parts = [];
  const put = (x, y, out, part) => parts.push({ ...part, geo: part.color == null ? part.geo : mergeParts(THREE, [part]), color: undefined, scale: 1, rot: [0, -p.angle, 0], at: [p.x + p.nx * x + Math.cos(p.angle) * out, p.z + y, p.y + p.ny * x + Math.sin(p.angle) * out] });
  for (let k = 0; k < (cave ? 110 : 60); k++) {
    const x = (rand(k, 111 + i) - 0.5) * 2 * (wide - 20);
    const y = rand(k, 112 + i) * hill(i, x);
    const inArch = Math.abs(x) < w + 16 && y < 28 + Math.sqrt(Math.max(0, 1 - (x / (w + 16)) ** 2)) * (HEIGHT - 12);
    if (inArch) continue;
    const size = 9 + rand(k, 113) * 15;
    put(x, y, 0, { geo: new THREE.DodecahedronGeometry(size, 0), rot: [k, k * 2, k * 3], scale: [0.7, 1.15, 1], color: pick(cave ? [0x8a8580, 0x757087, 0x9a948c, 0x68647a] : [0x9a5a48, 0x86493a, 0x7a6a58, 0x5f7a48], rand(k, 114)) });
  }
  if (cave) return parts;
  for (const s of [-1, 1]) {
    for (const out of [-20, 20]) put(s * (w + 13), 0, out, { geo: lathe(THREE, [[9, -14], [7, 4], [4.6, 8], [4.4, 86], [8, 94], [8, 98]], 9), color: 0xc8372a });
    put(s * (w + 30), 116, 0, { geo: scroll(THREE, 18, 1.8), rot: [0, (s * Math.PI) / 2, 0], color: 0xf0c765 });
  }
  put(0, 100, 0, { geo: sweptRoof(THREE, w * 2 + 84, 74, 24, 18), rot: [0, Math.PI / 2, 0], color: 0x2d6b5c });
  put(0, 119, 0, { geo: sweptRoof(THREE, w * 1.1, 44, 22, 14), rot: [0, Math.PI / 2, 0], color: 0x35786a });
  return parts;
}

function buildTunnels(ctx) {
  const { THREE, track, group, tick, solid } = ctx;
  const { half } = trackInfo(track);
  const w = half + 7;
  for (const range of track.tunnels) {
    const { kind } = range;
    const along = (every, from = 0) => {
      const list = [];
      for (let i = range.from + from; i <= range.to; i += every) {
        const p = track.pts[i];
        list.push({ x: p.x, y: p.y, h: p.z, rot: -p.angle, id: i });
      }
      return list;
    };
    const add = (geo, mat, name, shadow = false) => {
      const m = geo.isInstancedMesh ? geo : new THREE.Mesh(geo, mat);
      m.name = name;
      if (shadow) {
        m.castShadow = true;
        m.receiveShadow = true;
      }
      group.add(m);
      return m;
    };
    if (kind === 'light') {
      const colors = [0xff3df5, 0x30f2ff, 0xffa63d, 0x8d6bff];
      add(instances(THREE, hoop(THREE, w, 2.1), new THREE.MeshBasicMaterial({ toneMapped: false }), along(4), { color: (p, i) => colors[i % 4], shadow: false }), null, 'tunnel');
      add(ribbon(THREE, track, () => arch(w + 3, 28, HEIGHT), { range }), new THREE.MeshLambertMaterial({ color: 0x1d2046, side: THREE.DoubleSide, transparent: true, opacity: 0.72 }), 'tunnel-roof');
      continue;
    }
    if (kind === 'glass') {
      add(ribbon(THREE, track, () => arch(w, 28, HEIGHT), { range }), new THREE.MeshLambertMaterial({ color: 0xa8ecff, emissive: 0x1a6f8c, side: THREE.DoubleSide, transparent: true, opacity: 0.2, depthWrite: false }), 'tunnel').renderOrder = 4;
      add(instances(THREE, hoop(THREE, w, 1.8), new THREE.MeshLambertMaterial({ color: 0xf2f6f8, emissive: 0x456a78 }), along(6), { shadow: false }), null, 'tunnel-ribs');
      continue;
    }
    // 山洞與磚造隧道：內壁、上面的山、兩端的洞口
    const cave = kind === 'cave';
    const bumps = (i, k) => (cave ? (rand(i * 31 + k, 91) - 0.5) * 9 : 0);
    const inner = ribbon(THREE, track, (i) => arch(w + 4, 28, HEIGHT + 4).map(([x, y], k) => [x + (y > 0 ? bumps(i, k) : 0), y + (y > 30 ? bumps(i, k + 50) : 0)]), {
      range, color: (i, k) => (cave ? pick([0x6d6a80, 0x5c5a72, 0x7a7590], rand(i * 17 + k, 92)) : (i + k) % 2 ? 0x9a5a48 : 0x86493a),
    });
    add(inner, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: cave, emissive: cave ? 0x15152a : 0x2a1008 }), 'tunnel');
    const wide = half + 150;
    const roof = [];
    for (let k = 0; k <= 14; k++) roof.push(-wide + (k / 14) * wide * 2);
    const hill = (i, off) => {
      const p = track.pts[i];
      const x = p.x + p.nx * off;
      const y = p.y + p.ny * off;
      const crest = p.z + HEIGHT + 16 + fbm(x / 60, y / 60, 3, 93) * 26;
      return lerp(crest, naturalHeight(track, x, y) - 2, smooth(half + 24, wide, Math.abs(off))) - p.z;
    };
    const grass = cave ? [0x5d7a3a, 0x6f8a44, 0x7d7b75] : [0x4d7a45, 0x5f8a4c, 0x7a7a58];
    add(ribbon(THREE, track, (i) => roof.map((o) => [o, hill(i, o)]), { range, color: (i, k) => pick(grass, rand(i * 7 + k, 94)) }), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 'tunnel-hill', true);
    for (const i of [range.from, range.to]) {
      const p = track.pts[i];
      const face = new THREE.Shape();
      face.moveTo(-wide, -40);
      roof.forEach((o) => face.lineTo(o, hill(i, o)));
      face.lineTo(wide, -40);
      face.closePath();
      const hole = new THREE.Path();
      arch(w + 2, 28, HEIGHT + 2).forEach(([x, y], k) => (k ? hole.lineTo(x, y) : hole.moveTo(x, y)));
      hole.closePath();
      face.holes.push(hole);
      const wallMesh = add(new THREE.ShapeGeometry(face).rotateY(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: cave ? 0x807c78 : 0x8c5546, side: THREE.DoubleSide }), 'portal', true);
      const rim = add(hoop(THREE, w + 5, 5), new THREE.MeshLambertMaterial({ color: cave ? 0x9a948c : 0xd9c39a }), 'portal-rim', true);
      for (const m of [wallMesh, rim]) {
        m.position.set(p.x, p.z, p.y);
        m.rotation.y = -p.angle;
      }
    }
    add(mergeParts(THREE, [range.from, range.to].flatMap((i) => portalTrim(THREE, track, i, { w, wide, hill, cave }))), solid, 'portal-trim', true);
    if (cave) {
      // 發光水晶
      const gem = mergeParts(THREE, [0, 1, 2, 3].map((k) => ({
        geo: new THREE.CylinderGeometry(0, 2.6 - k * 0.3, 20 - k * 3, 5), at: [(k - 1.5) * 3.4, 8 - k, (k % 2) * 3], rot: [k % 2 ? 0.3 : -0.2, 0, (1.5 - k) * 0.32], color: 0xffffff, shade: (x, y) => 0.55 + Math.max(0, y) / 28,
      })));
      const gems = along(3).flatMap((g) => [-1, 1].map((side) => {
        const p = track.pts[g.id];
        const k = rand(g.id * 2 + (side > 0 ? 1 : 0), 95);
        return { ...g, x: p.x + p.nx * side * (half + 3), y: p.y + p.ny * side * (half + 3), h: p.z - 1 + (k > 0.6 ? 20 : 0), rot: k * 6, tiltX: 0, size: 0.8 + k * 0.9, k };
      }));
      add(instances(THREE, gem, glowing(THREE), gems, { color: (g) => pick([0x59e0ff, 0xb48bff, 0x7dffc4, 0xff8be0], g.k), shadow: false }), null, 'crystals');
      const lights = gems.map((g) => ({ ...g, h: track.pts[g.id].z + 1.4, size: 70 }));
      const spill = instances(THREE, new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tex.softSpot(THREE, 64), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), lights, { color: (g) => pick([0x59e0ff, 0xb48bff, 0x7dffc4, 0xff8be0], g.k), shadow: false });
      spill.renderOrder = 2;
      group.add(spill);
    } else {
      const lamps = along(4).flatMap((g) => [-1, 1].map((side) => {
        const p = track.pts[g.id];
        return { x: p.x + p.nx * side * (half + 1), y: p.y + p.ny * side * (half + 1), h: p.z + 40, size: 0.8 };
      }));
      add(instances(THREE, ctx.lanternGeo, glowing(THREE), lamps, { shadow: false }), null, 'tunnel-lanterns');
    }
  }
  if (track.tunnels.some((t) => t.kind === 'glass')) buildUndersea(ctx, tick);
}

/** 海底隧道：引道擋水牆、水裡的藍色背景、珊瑚和魚群 */
function buildUndersea({ THREE, track, q, group }, tick) {
  const { half } = trackInfo(track);
  const { pts, n } = track;
  const wet = pts.map((p) => !p.bridge && p.z < -1.5);
  const deep = (i) => pts[i].z < -98;
  const wallMat = new THREE.MeshLambertMaterial({ color: 0xdcd8cc, side: THREE.DoubleSide });
  for (const side of [-1, 1]) {
    const geo = ribbon(THREE, track, (i) => [[side * (half + 9), -3], [side * (half + 9), 6 - pts[i].z], [side * (half + 17), 6 - pts[i].z], [side * (half + 17), -10]], { skip: (i) => !wet[i] || deep(i) });
    const m = new THREE.Mesh(geo, wallMat);
    m.name = 'seawall';
    m.receiveShadow = true;
    group.add(m);
  }
  const first = pts.findIndex((_, i) => deep(i));
  let last = first;
  while (deep(last + 1)) last++;
  const shell = arch(half + 190, 6, 100, 14).map(([x, y]) => [x, Math.min(y, 100)]);
  const low = new THREE.Color(0x0a4f7a);
  const high = new THREE.Color(0x4fc4dc);
  const dome = new THREE.Mesh(
    ribbon(THREE, track, () => shell, { range: { from: first, to: last }, color: (i, k) => low.clone().lerp(high, smooth(0, 100, shell[k][1])) }),
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false }),
  );
  dome.name = 'undersea';
  group.add(dome);

  const spots = [];
  const count = q.crowd < 1 ? 60 : 130;
  for (let i = 0; i < count; i++) {
    const at = first + Math.floor(rand(i, 96) * (last - first));
    const p = pts[at % n];
    const side = i % 2 ? 1 : -1;
    const off = side * (half + 18 + rand(i, 97) * 90);
    const x = p.x + p.nx * off;
    const y = p.y + p.ny * off;
    if (trackDistance(track, x, y, -100).d < half + 14) continue;
    const bottom = groundHeight(track, x, y);
    if (bottom > -52) continue; // 太淺的地方珊瑚會冒出水面
    spots.push({ x, y, h: bottom - 1, rot: rand(i, 98) * 6, size: 0.7 + rand(i, 99) * 1.3, k: rand(i, 100) });
  }
  const coral = mergeParts(THREE, [0, 1, 2, 3, 4].map((k) => ({
    geo: new THREE.CylinderGeometry(1, 2, 14 + (k % 3) * 6, 5), at: [Math.cos(k * 1.3) * 4, 7 + (k % 3) * 2, Math.sin(k * 1.3) * 4], rot: [Math.sin(k * 1.3) * 0.45, 0, -Math.cos(k * 1.3) * 0.45], color: 0xffffff,
  })));
  const reef = instances(THREE, coral, new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x223344 }), spots, { color: (p) => pick([0xff7a8c, 0xffa94d, 0xc77dff, 0xffe066, 0x5de0c0], p.k), shadow: false, name: 'coral' });
  group.add(reef);

  const body = mergeParts(THREE, [
    { geo: new THREE.SphereGeometry(4, 8, 6), scale: [1.5, 0.9, 0.5], color: 0xffffff },
    { geo: new THREE.ConeGeometry(3.4, 5, 4), at: [-7.5, 0, 0], rot: [0, 0, -Math.PI / 2], scale: [1, 1, 0.25], color: 0xe8e8e8 },
  ]);
  const total = q.crowd < 1 ? 36 : 90;
  const fish = instances(THREE, body, new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x334455 }), Array.from({ length: total }, (_, i) => ({ x: 0, y: 0, id: i })), {
    color: (p) => pick([0xffb03a, 0x4fd6ff, 0xff6f91, 0xfff07a], (p.id % 9) / 9), shadow: false, name: 'fish',
  });
  fish.frustumCulled = false;
  group.add(fish);
  const m = new THREE.Matrix4();
  const rot = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  const at = new THREE.Vector3();
  const length = last - first;
  tick.push((t) => {
    for (let i = 0; i < total; i++) {
      const school = Math.floor(i / 9);
      const dir = school % 2 ? 1 : -1;
      const pos = (((rand(school, 101) + dir * t * (0.012 + rand(school, 102) * 0.014)) % 1) + 1) % 1;
      const p = pts[(first + Math.floor(pos * length)) % n];
      const side = school % 3 === 0 ? -1 : 1;
      const off = side * (half + 26 + rand(school, 103) * 60 + (i % 3) * 9);
      const back = ((i % 9) - 4) * 11;
      at.set(p.x + p.nx * off + Math.cos(p.angle) * back, p.z + 24 + rand(school, 104) * 40 + Math.sin(t * 1.3 + i) * 4, p.y + p.ny * off + Math.sin(p.angle) * back);
      rot.setFromAxisAngle(up, -p.angle + (dir > 0 ? 0 : Math.PI) + Math.sin(t * 5 + i) * 0.12);
      fish.setMatrixAt(i, m.compose(at, rot, one));
    }
    fish.instanceMatrix.needsUpdate = true;
  });
}

/** 整條道路 */
export function buildRoad(ctx) {
  const { THREE } = ctx;
  const group = new THREE.Group();
  group.name = 'road';
  const own = { ...ctx, group };
  buildSurface(own);
  group.traverse((o) => { o.receiveShadow = true; });
  buildPads(own);
  buildJumps(own);
  buildBridges(own);
  buildBarriers(own);
  buildTunnels(own);
  ctx.group.add(group);
}
