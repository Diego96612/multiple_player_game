// 路面貼圖：修補塊要少、要小、邊緣不規則、顏色只比路面稍深，整條路才像真的柏油路
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACKS } from '../../public/games/kart/tracks.js';
import { createKartScene } from '../../public/games/kart/scene3d.js';
import { loadPhotoTextures } from '../../public/games/kart/photo-materials.js';
import { useKitSource } from '../../public/games/kart/night-market.js';

// 這個檔案驗的是原本的霓虹城市（備用路徑）：讓夜市與整圈卡通風的模型載不到，沿用舊城市；新場景的測試在 neon-town.test.js
useKitSource(() => null);

/** 測試用的假解圖：不用真的解 jpg，只要有個物件讓 Three.js 包成貼圖 */
const fakeDecode = async (name) => ({ name, width: 8, height: 8 });

// 照片柏油模式下，程式貼圖的底色是平的中灰，剩下的明暗就只有修補、胎痕、油漬、接縫，量起來最乾淨
await loadPhotoTextures('high', { decode: fakeDecode });

const cache = new Map();
function roadOf(track) {
  if (!cache.has(track.id)) {
    const { scene } = createKartScene(THREE, { track, players: [{ id: 1, name: 'P1', color: '#ff0000' }], quality: 'high' });
    let road = null;
    scene.traverse((o) => {
      if (o.name === 'asphalt') road = o;
    });
    assert.ok(road?.material.map && road.material.roughnessMap, `${track.id} 沒有路面貼圖`);
    cache.set(track.id, road.material);
  }
  return cache.get(track.id);
}

test('五張地圖的路面貼圖都沒有長長的水平硬邊：修補塊不是一塊塊方正的矩形', () => {
  for (const track of TRACKS) {
    const { data, width: size } = roadOf(track).map.image;
    const lum = (x, y) => {
      const i = (y * size + x) * 4;
      return (data[i] + data[i + 1] + data[i + 2]) / 3;
    };
    // 方正的修補塊，前緣和後緣會讓一整排像素同時跳一階；邊緣不規則的話只會零星跳
    let worst = 0;
    for (let y = 0; y < size; y++) {
      let jumps = 0;
      for (let x = 0; x < size; x++) if (Math.abs(lum(x, y) - lum(x, (y + 1) % size)) > 12) jumps++;
      worst = Math.max(worst, jumps);
    }
    assert.ok(worst < size * 0.06, `${track.id} 的路面有一條長 ${worst} 像素的水平硬邊（上限 ${Math.round(size * 0.06)}）`);
  }
});

test('修補塊少又小：被重鋪抹平的面積只佔路面的一小部分', () => {
  for (const track of TRACKS) {
    const { data, width: size } = roadOf(track).roughnessMap.image;
    // 修補塊是唯一會把高低通道（R）抹平的東西，所以用小方格裡的標準差就認得出來
    const B = 8;
    const n = size / B;
    const stds = [];
    for (let by = 0; by < n; by++) {
      for (let bx = 0; bx < n; bx++) {
        let sum = 0;
        let sum2 = 0;
        for (let y = 0; y < B; y++) {
          for (let x = 0; x < B; x++) {
            const v = data[((by * B + y) * size + bx * B + x) * 4];
            sum += v;
            sum2 += v * v;
          }
        }
        const mean = sum / (B * B);
        stds.push(Math.sqrt(Math.max(0, sum2 / (B * B) - mean * mean)));
      }
    }
    const median = [...stds].sort((a, b) => a - b)[Math.floor(stds.length / 2)];
    const ratio = stds.filter((v) => v < median * 0.78).length / stds.length;
    assert.ok(ratio > 0.003, `${track.id} 的路面完全沒有修補塊`);
    assert.ok(ratio < 0.06, `${track.id} 的修補塊佔了路面 ${(ratio * 100).toFixed(1)}%，太大也太多`);
  }
});

test('修補塊只比路面稍深：和旁邊沒補過的路面比，暗不到一成半', () => {
  for (const track of TRACKS) {
    const mat = roadOf(track);
    const { data, width: size } = mat.map.image;
    const dat = mat.roughnessMap.image.data;
    const B = 8;
    const n = size / B;
    const lum = [];
    const patched = [];
    for (let by = 0; by < n; by++) {
      for (let bx = 0; bx < n; bx++) {
        let sum = 0;
        let sum2 = 0;
        let bright = 0;
        let onLine = false;
        for (let y = 0; y < B; y++) {
          for (let x = 0; x < B; x++) {
            const i = (by * B + y) * size + bx * B + x;
            const v = dat[i * 4];
            sum += v;
            sum2 += v * v;
            bright += (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 3;
            if (dat[i * 4 + 2] > 20) onLine = true;
          }
        }
        const mean = sum / (B * B);
        lum.push(bright / (B * B));
        // 高低通道被抹平的方格就是修補塊（26 ≈ 一般路面方格標準差約 33 的 0.78 倍）
        patched.push(!onLine && Math.sqrt(Math.max(0, sum2 / (B * B) - mean * mean)) < 26);
      }
    }
    // 和左右兩側沒補過的鄰居比，胎痕、油漬那種大範圍的明暗就抵銷掉了
    let worst = 0;
    let found = 0;
    for (let by = 0; by < n; by++) {
      for (let bx = 1; bx < n - 1; bx++) {
        const i = by * n + bx;
        if (!patched[i] || patched[i - 1] || patched[i + 1]) continue;
        found++;
        worst = Math.max(worst, 1 - lum[i] / ((lum[i - 1] + lum[i + 1]) / 2));
      }
    }
    assert.ok(found > 0, `${track.id} 找不到修補塊的邊`);
    assert.ok(worst < 0.15, `${track.id} 的修補塊比旁邊的路面暗了 ${(worst * 100).toFixed(0)}%，太深`);
  }
});
