// 把 car-bodies.js 的車身尺寸（切面與零件）匯出成 JSON，給 Blender 建模用
// 用法：node tools/blender/dump.js <輸出資料夾>
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { BODIES } from '../../public/games/kart/car-bodies.js';
import { builder } from '../../public/games/kart/kart-models.js';
import { engineMat, MAT, matOfColor } from './materials.js';
import { TYRES } from '../../public/games/kart/car-wheels.js';
import { ENGINES } from '../../public/games/kart/car-engines.js';

const out = process.argv[2];
if (!out) throw new Error('要指定輸出資料夾');

/** 收集器：跟 kart-models.js 的零件收集器同一套介面，但只記下每個零件的形狀 */
function recorder(list, low, glass, state) {
  const api = {
    low,
    kind: 'plastic',
    glass,
    body: null,
    as(kind, build) {
      const before = api.kind;
      api.kind = kind;
      build();
      api.kind = before;
    },
    add(type, c, data) {
      list.push({ type, mat: matOfColor(c, api.kind), lamp: api.kind === 'lamp' || api.kind === 'light', ...data });
    },
    forge(l) {
      const n = low ? 0 : 1;
      const xs = [];
      for (let x = l.from; x < l.to - 0.3; x += n ? 1.15 : 4.6) xs.push(x);
      xs.push(l.to);
      // 輪拱前後緣一定要取到，弧線才不會缺角
      for (const wx of [16.4, -15.6]) for (let i = 0; i <= (low ? 4 : 12); i++) xs.push(wx - 5.3 * Math.cos((i / (low ? 4 : 12)) * Math.PI));
      xs.sort((a, b) => a - b);
      const keep = xs.filter((x, i) => x >= l.from && x <= l.to && (i === 0 || x - xs[i - 1] > (low ? 1.2 : 0.4)));
      state.rings = keep.map((x) => ({ x, pts: l.at(x), mats: l.at(x).slice(1).map((_, j) => matOfColor(l.colorOf(x, j), 'metal')) }));
      state.caps = [matOfColor(l.rear ?? null, 'metal'), matOfColor(l.front ?? null, 'metal')];
    },
    box(c, size, pos, rot) { api.add('box', c, { size, pos, rot }); },
    cyl(c, rt, rb, h, pos, rot, seg) { api.add('cyl', c, { rt, rb, h, pos, rot, seg }); },
    cone(c, r, h, pos, rot) { api.add('cyl', c, { rt: 0.15, rb: r, h, pos, rot }); },
    ball(c, r, pos, scale = [1, 1, 1]) { api.add('ball', c, { pos, radii: scale.map((s) => r * s) }); },
    dot(c, r, pos, scale) { api.ball(c, r, pos, scale); },
    ring(c, r, tube, pos, rot) { api.add('ring', c, { r, tube, pos, rot }); },
    bar(c, a, b, w, thick) { api.add('bar', c, { a, b, r: thick ? Math.min(w, thick) / 2 : w }); },
    tube(c, secs, seg) { api.add('tube', c, { secs, seg }); },
    sweepZ(c, secs, seg) { api.add('sweepz', c, { secs, seg }); },
    shape(c, pts, depth, pos, rot, bevel = 0) { api.add('shape', c, { pts, depth, pos, rot, bevel }); },
    raw() {},
    sheet(c, tris) { api.add('sheet', c, { tris }); },
    groove(pts) { list.push({ type: 'groove', mat: MAT.gap, pts }); },
  };
  return api;
}

fs.mkdirSync(out, { recursive: true });
for (const [id, car] of Object.entries(BODIES)) {
  for (const tier of ['high', 'low']) {
    const low = tier === 'low';
    const list = [];
    const state = {};
    const glass = builder(THREE, false);
    const p = recorder(list, low, low ? null : glass, state);
    const d = recorder(list, low, low ? null : glass, state);
    car.build(p, d);
    const g = low ? null : glass.build();
    fs.writeFileSync(path.join(out, `${id}-${tier}.json`), JSON.stringify({ id, tier, ...state, parts: list, glass: g ? Array.from(g.attributes.position.array) : [], glassNormal: g ? Array.from(g.attributes.normal.array) : [] }));
  }
}
console.log(`匯出 ${Object.keys(BODIES).length} 台車`);

// ---------- 輪圈與引擎 ----------
/** 引擎照這個標準引擎室建模，遊戲裡再依車身的引擎室搬位置、微調大小 */
const BAY = { x0: -5.4, x1: 5.4, w: 7.2, y: 0 };
const engines = {};
for (const [id, build] of Object.entries(ENGINES)) {
  const list = [];
  const d = recorder(list, false, null, {});
  const accent = { v8: 0xd02a20, v10: 0xc43a2a, turbo: 0xb9753a, hybrid: 0x1f4fa8 }[id];
  const pick = (c) => engineMat(c, d.kind, accent);
  d.THREE = THREE;
  d.add = (type, c, data) => list.push({ type, mat: pick(c), ...data });
  d.raw = (c, pos) => list.push({ type: 'soup', mat: pick(c), pos: Array.from(pos) });
  build(d, BAY);
  engines[id] = list;
}
fs.writeFileSync(path.join(out, 'parts.json'), JSON.stringify({ tyres: TYRES, engines }));
console.log(`匯出 ${Object.keys(TYRES).length} 種輪圈、${Object.keys(engines).length} 種引擎`);
