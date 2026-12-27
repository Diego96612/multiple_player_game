// 鑄造結果的二進位檔：寫出、以及讀回舊檔（只重鑄部分零件時保留其他零件）
import fs from 'node:fs';
import { parseForged } from '../../public/games/kart/forged.js';

/**
 * 寫出 KFRG 檔，回傳位元組數
 * @param {string} file
 * @param {Record<string, {pos:Float32Array, nor:Float32Array, mat:Uint8Array, ao:Uint8Array, wear:Uint8Array, index:Uint32Array}>} meshes
 */
export function writeForged(file, meshes) {
  const info = { meshes: {} };
  const chunks = [];
  let at = 0;
  const push = (bytes) => {
    const start = at;
    chunks.push(bytes);
    at += bytes.byteLength;
    const pad = (4 - (at % 4)) % 4;
    if (pad) {
      chunks.push(new Uint8Array(pad));
      at += pad;
    }
    return start;
  };
  for (const [name, m] of Object.entries(meshes)) {
    const count = m.pos.length / 3;
    const min = [0, 1, 2].map((a) => Math.min(...m.pos.filter((_, i) => i % 3 === a)));
    const max = [0, 1, 2].map((a) => Math.max(...m.pos.filter((_, i) => i % 3 === a)) + 1e-4);
    const q = new Int16Array(count * 3);
    for (let i = 0; i < q.length; i++) {
      const a = i % 3;
      q[i] = Math.round(((m.pos[i] - min[a]) / (max[a] - min[a])) * 65534 - 32767);
    }
    const n = new Int8Array(count * 4);
    const s = new Uint8Array(count * 4);
    for (let i = 0; i < count; i++) {
      for (let a = 0; a < 3; a++) n[i * 4 + a] = Math.round(Math.max(-1, Math.min(1, m.nor[i * 3 + a])) * 127);
      s[i * 4] = m.mat[i];
      s[i * 4 + 1] = m.ao[i];
      s[i * 4 + 2] = m.wear[i];
    }
    const idx32 = count > 65535;
    const index = idx32 ? Uint32Array.from(m.index) : Uint16Array.from(m.index);
    info.meshes[name] = {
      count, indexCount: index.length, min, max, idx32,
      pos: push(new Uint8Array(q.buffer)), nor: push(new Uint8Array(n.buffer)), surf: push(s), idx: push(new Uint8Array(index.buffer)),
    };
  }
  const json = new TextEncoder().encode(JSON.stringify(info));
  const head = new DataView(new ArrayBuffer(12));
  head.setUint32(0, 0x4752464b, true);
  head.setUint32(4, 1, true);
  head.setUint32(8, json.length, true);
  const pad = new Uint8Array((4 - (json.length % 4)) % 4);
  const all = Buffer.concat([Buffer.from(head.buffer), json, pad, ...chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength))]);
  fs.writeFileSync(file, all);
  return all.length;
}

/** 讀回舊檔（不存在就是空的），換成寫檔用的欄位 */
export function readMeshes(file) {
  if (!fs.existsSync(file)) return {};
  const b = fs.readFileSync(file);
  const parsed = parseForged(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const out = {};
  for (const [name, m] of Object.entries(parsed)) {
    const pick = (k) => Uint8Array.from({ length: m.count }, (_, i) => m.surf[i * 4 + k]);
    out[name] = { pos: m.pos, nor: m.nor, mat: pick(0), ao: pick(1), wear: pick(2), index: Uint32Array.from(m.index) };
  }
  return out;
}
