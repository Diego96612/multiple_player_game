// 建模匯出：不需要 Blender，檢查五台車的切面與零件、六種輪圈和引擎都匯得出來
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { engineMat, MAT, matOfColor } from '../../tools/blender/materials.js';

test('匯出給 Blender 的資料：車身切面、零件、輪圈與引擎都齊全，數字正常', (t) => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'kart-dump-'));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  execFileSync(process.execPath, [fileURLToPath(new URL('../../tools/blender/dump.js', import.meta.url)), out]);
  const read = (name) => JSON.parse(fs.readFileSync(path.join(out, name), 'utf8'));
  for (const car of ['r8', 'f458', 'f488', 'huracan', 'nsx']) {
    for (const tier of ['high', 'low']) {
      const data = read(`${car}-${tier}.json`);
      assert.ok(data.rings.length > 8, `${car} ${tier} 切面`);
      assert.ok(data.rings.every((r) => r.pts.length === r.mats.length + 1 && r.pts.flat().every(Number.isFinite)));
      assert.ok(data.parts.length > 10, `${car} ${tier} 零件`);
      assert.equal(data.glass.length > 0, tier === 'high');
    }
    assert.ok(read(`${car}-high.json`).parts.some((p) => p.type === 'groove'), `${car} 有鈑件縫`);
  }
  const parts = read('parts.json');
  assert.equal(Object.keys(parts.tyres).length, 6);
  assert.equal(Object.keys(parts.engines).length, 6);
  for (const list of Object.values(parts.engines)) assert.ok(list.length > 20 && list.every((p) => p.mat >= 0 && p.mat < 18));
});

test('顏色對應到材質：引擎代表色用烤漆那一格，其他分成鋼、鑄鐵、碳纖維', () => {
  assert.equal(engineMat(0xd02a20, 'fabric', 0xd02a20), MAT.paint);
  assert.equal(engineMat(0x000000, 'rubber'), MAT.rubber);
  assert.equal(engineMat(0x000000, 'light'), MAT.lamp);
  assert.equal(engineMat(0xd8dde3, 'metal'), MAT.polished);
  assert.equal(engineMat(0x123456, 'metal'), MAT.cast);
  assert.equal(matOfColor(null), MAT.paint);
  assert.equal(matOfColor(0x123456, 'carbon'), MAT.carbon);
  assert.equal(matOfColor(0x123456), MAT.trim);
});
