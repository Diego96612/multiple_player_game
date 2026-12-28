import * as THREE from 'three';
import { createKartScene } from '../public/games/kart/scene3d.js';
import { TRACKS } from '../public/games/kart/tracks.js';

const quality = process.argv[2] ?? 'high';
const track = TRACKS[1]; // forest
const world = createKartScene(THREE, { track, players: [{ id: 1, name: 'P1', color: '#ff0000' }], quality });
let tris = 0;
const by = {};
world.scene.traverse((o) => {
  const g = o.geometry;
  if (g && !o.isPoints) {
    const t = ((g.index ? g.index.count : g.attributes.position.count) / 3) * (o.isInstancedMesh ? o.count : 1);
    tris += t;
    const n = o.name || o.parent?.name || '?';
    by[n] = (by[n] || 0) + t;
  }
});
console.log(quality, Math.round(tris));
console.log(Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k, v]) => `${k} ${Math.round(v)}`).join('\n'));
