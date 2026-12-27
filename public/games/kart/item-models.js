// 道具的 3D 造型：陷阱、飛行道具、星幣，還有跟著車子跑的特效
import { mergeParts } from './models.js';

/** 精細版用標準 PBR（surface 是 roughness、metalness），手機用便宜的 Lambert */
const lit = (THREE, extra = {}, pbr = true, surface = { roughness: 0.6, metalness: 0 }) => (pbr
  ? new THREE.MeshStandardMaterial({ vertexColors: true, ...surface, ...extra })
  : new THREE.MeshLambertMaterial({ vertexColors: true, ...extra }));

/** 地上的陷阱：一灘泡泡糖、一片長著冰晶的冰面 */
export function trapModels(THREE, pbr = true) {
  const spot = (x, z, s) => ({ geo: new THREE.SphereGeometry(1, 10, 6), at: [x, 1.5, z], scale: [s, s * 0.36, s], color: 0xff6fcf });
  const ice = [{ geo: new THREE.CylinderGeometry(27, 28, 1.2, 14), at: [0, 1.4, 0], color: 0xbdf1ff }];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.3;
    const h = 7 + (i % 3) * 3;
    ice.push({
      geo: new THREE.ConeGeometry(2.6, h, 4),
      at: [Math.cos(a) * 21, h / 2 + 1, Math.sin(a) * 21],
      rot: [Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3],
      color: i % 2 ? 0xffffff : 0x8fdcff,
    });
  }
  return {
    gum: { geo: mergeParts(THREE, [spot(0, 0, 11), spot(9, 4, 5), spot(-7, 7, 5.5), spot(-4, -9, 4.5)]), mat: lit(THREE, { emissive: 0x551133 }, pbr, { roughness: 0.22, metalness: 0 }) },
    frost: { geo: mergeParts(THREE, ice), mat: lit(THREE, { emissive: 0x1c4a5c, transparent: true, opacity: 0.88 }, pbr, { roughness: 0.12, metalness: 0 }) },
  };
}

/** 會飛的道具：電球、彈力珠、飛盤、彗星 */
export function flyingModels(THREE, pbr = true) {
  const glow = () => new THREE.MeshBasicMaterial({ vertexColors: true });
  const orb = [{ geo: new THREE.SphereGeometry(7, 12, 10), color: 0xd9b3ff }];
  for (const rot of [[0.5, 0, 0], [2, 0.6, 0]]) orb.push({ geo: new THREE.TorusGeometry(10, 0.8, 5, 16), rot, color: 0x9a4bff });

  // 玻璃彈珠：一瓣一瓣的漩渦花紋
  const marble = [];
  for (let i = 0; i < 8; i++) {
    marble.push({
      geo: new THREE.SphereGeometry(8, 3, 9, (i / 8) * Math.PI * 2, Math.PI / 4),
      rot: [0.5, 0, 0.4],
      color: [0x3d6bff, 0xffffff, 0x9a5bff, 0x35d3ff][i % 4],
    });
  }

  const disc = [
    { geo: new THREE.CylinderGeometry(9, 12, 2.6, 16), color: 0xffb02e },
    { geo: new THREE.TorusGeometry(12, 1.5, 6, 20), rot: [Math.PI / 2, 0, 0], color: 0xff5a3c },
    { geo: new THREE.BoxGeometry(16, 1, 3), at: [0, 1.6, 0], color: 0xffffff },
  ];

  // 流星：發亮的石頭拖著長長的火尾巴（尾巴朝 -x）
  const comet = [
    { geo: new THREE.IcosahedronGeometry(8, 1), color: 0xfff1c2 },
    { geo: new THREE.ConeGeometry(8, 40, 8), at: [-21, 0, 0], rot: [0, 0, Math.PI / 2], color: 0x6fd8ff },
    { geo: new THREE.ConeGeometry(4, 26, 6), at: [-17, 6, 3], rot: [0, 0, Math.PI / 2 - 0.2], color: 0xb79bff },
    { geo: new THREE.ConeGeometry(4, 22, 6), at: [-15, -3, -5], rot: [0, 0, Math.PI / 2 + 0.15], color: 0xb79bff },
  ];
  return {
    orb: { geo: mergeParts(THREE, orb), mat: glow() },
    marble: { geo: mergeParts(THREE, marble), mat: lit(THREE, { emissive: 0x141a4a }, pbr, { roughness: 0.06, metalness: 0.1 }) },
    disc: { geo: mergeParts(THREE, disc), mat: lit(THREE, { emissive: 0x4a2208 }, pbr, { roughness: 0.38, metalness: 0 }) },
    comet: { geo: mergeParts(THREE, comet), mat: glow() },
  };
}

/** 能量晶片，以及領航機、雨雲（跟在車子上方） */
export function effectModels(THREE, pbr = true) {
  // 六角形電路晶片：深色底板、亮邊框，中間一道閃電
  const flat = [Math.PI / 2, 0, 0];
  const coin = [
    { geo: new THREE.CylinderGeometry(8.5, 8.5, 2, 6), rot: flat, color: 0x35f0c0 },
    { geo: new THREE.CylinderGeometry(6.8, 6.8, 2.6, 6), rot: flat, color: 0x123a52 },
  ];
  for (const z of [-1.5, 1.5]) {
    coin.push({ geo: new THREE.BoxGeometry(1.8, 5.4, 0.6), at: [1, 2, z], rot: [0, 0, -0.45], color: 0xf4ff8a });
    coin.push({ geo: new THREE.BoxGeometry(4.6, 1.6, 0.6), at: [0, 0, z], color: 0xf4ff8a });
    coin.push({ geo: new THREE.BoxGeometry(1.8, 5.4, 0.6), at: [-1, -2, z], rot: [0, 0, -0.45], color: 0xf4ff8a });
  }

  const drone = [
    { geo: new THREE.CylinderGeometry(12, 7, 3.6, 12), color: 0x4a5a8c },
    { geo: new THREE.SphereGeometry(6, 10, 6), at: [0, 2.4, 0], color: 0x7af0ff },
  ];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    drone.push({ geo: new THREE.SphereGeometry(1.7, 6, 5), at: [Math.cos(a) * 11, 0, Math.sin(a) * 11], color: 0xffe066 });
  }

  const puff = (x, y, z, s, color) => ({ geo: new THREE.SphereGeometry(s, 9, 7), at: [x, y, z], color });
  const cloud = [puff(0, 2, 0, 8, 0x59627c), puff(-9, 0, 2, 6, 0x4b536b), puff(9, 0, -2, 6.5, 0x4b536b), puff(2, 0, 7, 5.5, 0x6a748f), puff(-3, 0, -7, 5.5, 0x6a748f)];
  for (let i = 0; i < 9; i++) cloud.push({ geo: new THREE.BoxGeometry(0.5, 9, 0.5), at: [((i * 37) % 21) - 10, -11 - ((i * 13) % 9), ((i * 53) % 17) - 8], color: 0x9fd0ff });
  cloud.push({ geo: new THREE.ConeGeometry(2.2, 14, 3), at: [3, -11, 0], rot: [Math.PI, 0, 0.25], color: 0xffe54a });

  return {
    coin: { geo: mergeParts(THREE, coin), mat: lit(THREE, { emissive: 0x0c4a40 }, pbr, { roughness: 0.3, metalness: 0.55 }) },
    drone: { name: 'drone', geo: mergeParts(THREE, drone), mat: lit(THREE, { emissive: 0x18283c }, pbr, { roughness: 0.4, metalness: 0.6 }) },
    cloud: { name: 'cloud', geo: mergeParts(THREE, cloud), mat: lit(THREE, { emissive: 0x141a2a }, pbr, { roughness: 0.95, metalness: 0 }) },
  };
}
