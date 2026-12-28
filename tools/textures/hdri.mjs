// 從 Poly Haven（全站 CC0）下載 HDRI，重新打包成遊戲用的兩個檔：env.png 與 sky.jpg
// node tools/textures/hdri.mjs [--force]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { HDRI_SET } from './hdri-list.js';

const UA = 'kart-texture-fetch/1.0';
const API = 'https://api.polyhaven.com';
const ALLOWED = new Set(['api.polyhaven.com', 'dl.polyhaven.org']);
const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const OUT = path.join(ROOT, 'public/games/kart/textures/hdri');
const CACHE = path.join(os.tmpdir(), 'kart-hdri-cache');
const LIMIT = 6 * 1024 * 1024;
const FORCE = process.argv.includes('--force');

function guard(url) {
  const host = new URL(url).host;
  if (!ALLOWED.has(host)) throw new Error(`不允許的來源：${host}`);
  return url;
}

async function get(url) {
  const res = await fetch(guard(url), { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`下載失敗（${res.status}）：${url}`);
  return Buffer.from(await res.arrayBuffer());
}

async function cached(url, name) {
  const file = path.join(CACHE, name);
  if (!FORCE && fs.existsSync(file) && fs.statSync(file).size > 0) {
    console.log(`  快取命中：${name}`);
    return file;
  }
  fs.mkdirSync(CACHE, { recursive: true });
  console.log(`  下載中：${name}`);
  fs.writeFileSync(file, await get(url));
  return file;
}

function parseHdr(buffer) {
  const text = buffer.toString('utf8', 0, Math.min(500, buffer.length));
  const lines = text.split(/\r?\n/);
  let resLine = null;
  let dataStart = 0;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].match(/^-Y\s+\d+\s+\+X\s+\d+/)) {
      resLine = lines[i];
      dataStart = buffer.toString('utf8', 0, 2000).split('\n').slice(0, i + 2).join('\n').length + 1;
      break;
    }
  }
  if (!resLine) throw new Error('找不到 HDR 解析度行');
  const m = resLine.match(/^-Y\s+(\d+)\s+\+X\s+(\d+)/);
  const height = parseInt(m[1]);
  const width = parseInt(m[2]);

  // 簡化版：直接讀 RLE 或 flat 像素
  const pixels = new Uint8Array(width * height * 4);
  let pos = dataStart;

  for (let y = 0; y < height; y++) {
    if (buffer[pos] === 2 && buffer[pos + 1] === 2) {
      // 新 RLE 格式
      pos += 2;
      const widthHi = buffer[pos++];
      const widthLo = buffer[pos++];
      const lineWidth = (widthHi << 8) | widthLo;

      // 四個通道各自 RLE 解碼
      const channels = [[], [], [], []];
      for (let ch = 0; ch < 4; ch++) {
        let x = 0;
        while (x < width) {
          const code = buffer[pos++];
          if (code > 128) {
            const count = code - 128;
            const val = buffer[pos++];
            for (let i = 0; i < count; i++) channels[ch].push(val);
            x += count;
          } else {
            for (let i = 0; i < code; i++) channels[ch].push(buffer[pos++]);
            x += code;
          }
        }
      }

      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        pixels[idx] = channels[0][x] || 0;
        pixels[idx + 1] = channels[1][x] || 0;
        pixels[idx + 2] = channels[2][x] || 0;
        pixels[idx + 3] = channels[3][x] || 0;
      }
    } else {
      // Flat 格式
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        pixels[idx] = buffer[pos++] || 0;
        pixels[idx + 1] = buffer[pos++] || 0;
        pixels[idx + 2] = buffer[pos++] || 0;
        pixels[idx + 3] = buffer[pos++] || 0;
      }
    }
  }

  return { width, height, pixels };
}

// 瀏覽器打包邏輯
const REPACK = (job) => {
  const hdr = Uint8Array.from(atob(job.hdr), (c) => c.charCodeAt(0));
  const w = job.width;
  const h = job.height;

  const toB64 = async (canvas, mime, quality) => {
    const blob = await canvas.convertToBlob({ type: mime, quality });
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i += 8192) s += String.fromCharCode(...buf.subarray(i, i + 8192));
    return btoa(s);
  };

  const resizeRgbe = (newW, newH) => {
    const out = new Uint8Array(newW * newH * 4);
    for (let y = 0; y < newH; y++) {
      for (let x = 0; x < newW; x++) {
        const srcX = (x * w) / newW;
        const srcY = (y * h) / newH;
        const sx0 = Math.floor(srcX);
        const sy0 = Math.floor(srcY);
        const sx1 = Math.min(sx0 + 1, w - 1);
        const sy1 = Math.min(sy0 + 1, h - 1);
        const fx = srcX - sx0;
        const fy = srcY - sy0;

        const getLinear = (sx, sy) => {
          const i = (sy * w + sx) * 4;
          const f = Math.pow(2, hdr[i + 3] - 128) / 256;
          return [hdr[i] * f, hdr[i + 1] * f, hdr[i + 2] * f];
        };

        const c00 = getLinear(sx0, sy0);
        const c10 = getLinear(sx1, sy0);
        const c01 = getLinear(sx0, sy1);
        const c11 = getLinear(sx1, sy1);

        const col = [
          (c00[0] * (1 - fx) + c10[0] * fx) * (1 - fy) + (c01[0] * (1 - fx) + c11[0] * fx) * fy,
          (c00[1] * (1 - fx) + c10[1] * fx) * (1 - fy) + (c01[1] * (1 - fx) + c11[1] * fx) * fy,
          (c00[2] * (1 - fx) + c10[2] * fx) * (1 - fy) + (c01[2] * (1 - fx) + c11[2] * fx) * fy,
        ];

        const v = Math.max(col[0], col[1], col[2]);
        if (v < 1e-32) {
          out[(y * newW + x) * 4 + 3] = 0;
        } else {
          const e = Math.floor(Math.log2(v)) + 128;
          const scale = 256 / Math.pow(2, e - 128);
          out[(y * newW + x) * 4] = Math.min(255, Math.round(col[0] * scale));
          out[(y * newW + x) * 4 + 1] = Math.min(255, Math.round(col[1] * scale));
          out[(y * newW + x) * 4 + 2] = Math.min(255, Math.round(col[2] * scale));
          out[(y * newW + x) * 4 + 3] = e;
        }
      }
    }
    return out;
  };

  return (async () => {
    // env.png：256×128 RGBE
    const envRgbe = resizeRgbe(256, 128);
    const envCanvas = new OffscreenCanvas(256, 128);
    const envImg = new ImageData(256, 128);
    for (let i = 0; i < envRgbe.length; i++) envImg.data[i] = envRgbe[i];
    envCanvas.getContext('2d').putImageData(envImg, 0, 0);
    const envB64 = await toB64(envCanvas, 'image/png');

    // sky.jpg：2048×1024 sRGB + 色調映射
    const skyRgbe = resizeRgbe(2048, 1024);
    const skyCanvas = new OffscreenCanvas(2048, 1024);
    const skyImg = new ImageData(2048, 1024);
    for (let i = 0; i < skyRgbe.length / 4; i++) {
      const idx = i * 4;
      const f = Math.pow(2, skyRgbe[idx + 3] - 128) / 256;
      let r = skyRgbe[idx] * f;
      let g = skyRgbe[idx + 1] * f;
      let b = skyRgbe[idx + 2] * f;

      // Reinhard 色調映射
      r = r / (1 + r);
      g = g / (1 + g);
      b = b / (1 + b);

      // 轉 sRGB
      const toSrgb = (v) => v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
      skyImg.data[idx] = Math.min(255, Math.round(toSrgb(r) * 255));
      skyImg.data[idx + 1] = Math.min(255, Math.round(toSrgb(g) * 255));
      skyImg.data[idx + 2] = Math.min(255, Math.round(toSrgb(b) * 255));
      skyImg.data[idx + 3] = 255;
    }
    skyCanvas.getContext('2d').putImageData(skyImg, 0, 0);
    const skyB64 = await toB64(skyCanvas, 'image/jpeg', 0.86);

    return { env: envB64, sky: skyB64 };
  })();
};

function sourcesMarkdown(manifest) {
  const lines = [
    '# HDRI 與天空光線來源',
    '',
    '這個資料夾的 HDRI 全部來自 [Poly Haven](https://polyhaven.com/)，授權為 **CC0**。',
    `重新產生：\`node tools/textures/hdri.mjs\`（時間 ${manifest.generated}）`,
    '',
    '| 地圖 | HDRI 名稱 | 作者 | 網址 |',
    '| --- | --- | --- | --- |',
  ];
  for (const m of Object.values(manifest.sets)) {
    const who = Object.entries(m.author).map(([n, p]) => `${n}（${p}）`).join('、');
    lines.push(`| ${m.deco} | ${m.name} | ${who} | ${m.url} |`);
  }
  const files = listFiles();
  lines.push('', '## 檔案', '', '| 檔案 | 大小 |', '| --- | --- |');
  for (const [f, size] of files) lines.push(`| ${f} | ${(size / 1024).toFixed(1)} KB |`);
  const total = files.reduce((s, [, v]) => s + v, 0);
  lines.push('', `合計 ${(total / 1024 / 1024).toFixed(2)} MB`);
  return lines.join('\n');
}

function listFiles() {
  if (!fs.existsSync(OUT)) return [];
  return fs.readdirSync(OUT).filter((f) => /\.(png|jpg)$/.test(f)).map((f) => [f, fs.statSync(path.join(OUT, f)).size]);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });

  const manifestFile = path.join(ROOT, 'public/games/kart/textures/hdri.json');
  let manifest = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, 'utf8')) : { version: 1, sets: {} };
  manifest.generated = new Date().toISOString().slice(0, 10);

  const serve = await (async () => {
    const srv = http.createServer((req, res) => {
      const name = path.basename(decodeURIComponent(req.url ?? ''));
      const file = path.join(CACHE, name);
      if (!name || !fs.existsSync(file)) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200).end(fs.readFileSync(file));
    });
    return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, port: srv.address().port })));
  })();

  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${serve.port}/none`, { waitUntil: 'commit' }).catch(() => {});

  for (const hdri of HDRI_SET) {
    if (manifest.sets[hdri.deco] && !FORCE) {
      console.log(`跳過 ${hdri.deco}`);
      continue;
    }

    console.log(`\n處理 ${hdri.deco}...`);
    const info = JSON.parse(await (await fetch(guard(`${API}/info/${hdri.asset}`), { headers: { 'User-Agent': UA } })).text());
    const files = JSON.parse(await (await fetch(guard(`${API}/files/${hdri.asset}`), { headers: { 'User-Agent': UA } })).text());

    const hdrUrl = files.hdri?.['1k']?.hdr?.url;
    if (!hdrUrl) throw new Error(`${hdri.asset} 無法找到 1k HDR`);

    const hdrFile = await cached(hdrUrl, `${hdri.asset}.hdr`);
    const hdr = fs.readFileSync(hdrFile);
    console.log(`  已讀取：${(hdr.length / 1024 / 1024).toFixed(1)} MB`);

    const { width, height, pixels } = parseHdr(hdr);
    console.log(`  解析完成：${width}×${height}`);

    const hdrB64 = Buffer.from(pixels).toString('base64');
    const result = await page.evaluate(REPACK, { hdr: hdrB64, width, height });

    const envFile = `${hdri.asset}_env.png`;
    const skyFile = `${hdri.asset}_sky.jpg`;
    fs.writeFileSync(path.join(OUT, envFile), Buffer.from(result.env, 'base64'));
    fs.writeFileSync(path.join(OUT, skyFile), Buffer.from(result.sky, 'base64'));

    manifest.sets[hdri.deco] = {
      asset: hdri.asset,
      deco: hdri.deco,
      name: info.name,
      author: info.authors,
      url: `https://polyhaven.com/a/${hdri.asset}`,
      env: envFile,
      envSize: [256, 128],
      sky: skyFile,
      skySize: [2048, 1024],
      exposure: 1,
    };

    const envSize = fs.statSync(path.join(OUT, envFile)).size;
    const skySize = fs.statSync(path.join(OUT, skyFile)).size;
    console.log(`  產出：${envFile} ${(envSize / 1024).toFixed(1)} KB，${skyFile} ${(skySize / 1024).toFixed(1)} KB`);
  }

  await browser.close();
  serve.srv.close();

  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
  fs.writeFileSync(path.join(OUT, '..', 'SOURCES.md'), sourcesMarkdown(manifest));

  const files = listFiles();
  const total = files.reduce((s, [, v]) => s + v, 0);
  console.log(`\n共 ${files.length} 個圖檔，合計 ${(total / 1024 / 1024).toFixed(2)} MB`);
  if (total > LIMIT) throw new Error(`超過上限：${(total / 1024 / 1024).toFixed(2)} MB > 6 MB`);
}

main().catch((e) => {
  console.error(`\n錯誤：${e.message}`);
  process.exit(1);
});
