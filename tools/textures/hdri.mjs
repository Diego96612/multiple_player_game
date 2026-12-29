// 從 Poly Haven（全站 CC0）下載 HDRI，重新打包成遊戲用的兩個檔：env.png 與 sky.jpg
// node tools/textures/hdri.mjs [--force]
// node tools/textures/hdri.mjs --sources-only  只重寫 SOURCES.md 的 HDRI 段落，不重新下載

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
const SOURCES_ONLY = process.argv.includes('--sources-only');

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
  // 標頭是 ASCII，一行一行找解析度行，並且用「位元組位置」記住資料從哪裡開始。
  // 不可以先把 buffer 轉成 utf8 字串再量 .length：二進位資料轉字串時，
  // 大於 0x7f 的位元組會被換成替代字元，字元數和位元組數對不起來，
  // 資料起點就會算錯，整張圖解出來會是雜訊
  let pos = 0;
  let resLine = null;
  while (pos < buffer.length) {
    const end = buffer.indexOf(0x0a, pos);
    if (end < 0) break;
    const line = buffer.toString('latin1', pos, end).replace(/\r$/, '');
    pos = end + 1;
    if (/^-Y\s+\d+\s+\+X\s+\d+/.test(line)) { resLine = line; break; }
    if (pos > 4096) break; // 標頭不可能這麼長，再找下去就是格式不對
  }
  if (!resLine) throw new Error('找不到 HDR 解析度行');
  const m = resLine.match(/^-Y\s+(\d+)\s+\+X\s+(\d+)/);
  const height = parseInt(m[1], 10);
  const width = parseInt(m[2], 10);

  const pixels = new Uint8Array(width * height * 4);
  const chan = new Uint8Array(width * 4); // 一條掃描線的四個通道，先解到這裡

  for (let y = 0; y < height; y++) {
    const rle = width >= 8 && width < 0x8000
      && buffer[pos] === 2 && buffer[pos + 1] === 2
      && (((buffer[pos + 2] << 8) | buffer[pos + 3]) === width);

    if (rle) {
      // 新版 RLE：四個通道各自壓縮，不是一個像素接一個像素
      pos += 4;
      for (let ch = 0; ch < 4; ch++) {
        let x = 0;
        const base = ch * width;
        while (x < width) {
          if (pos >= buffer.length) throw new Error('HDR 資料在第 ' + y + ' 行就沒了');
          const code = buffer[pos++];
          if (code > 128) {
            // 連續重複 code-128 次
            const count = code - 128;
            const val = buffer[pos++];
            if (x + count > width) throw new Error('HDR 第 ' + y + ' 行的重複段超出寬度');
            chan.fill(val, base + x, base + x + count);
            x += count;
          } else {
            // 接下來 code 個位元組各自是一個值
            if (code === 0) throw new Error('HDR 第 ' + y + ' 行出現長度 0 的段');
            if (x + code > width) throw new Error('HDR 第 ' + y + ' 行的資料段超出寬度');
            for (let i = 0; i < code; i++) chan[base + x + i] = buffer[pos++];
            x += code;
          }
        }
      }
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        pixels[idx] = chan[x];
        pixels[idx + 1] = chan[width + x];
        pixels[idx + 2] = chan[width * 2 + x];
        pixels[idx + 3] = chan[width * 3 + x];
      }
    } else {
      // 舊版（沒壓縮）：一個像素四個位元組接著放
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        pixels[idx] = buffer[pos++];
        pixels[idx + 1] = buffer[pos++];
        pixels[idx + 2] = buffer[pos++];
        pixels[idx + 3] = buffer[pos++];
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
          const e = Math.floor(Math.log2(v)) + 129; // 尾數落在 128～255，最大的通道才不會被截斷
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
      // 量化前加很輕微的三角分佈抖動，漸層才不會出現一圈一圈的色階斷層
      const dither = Math.random() + Math.random() - 1;
      skyImg.data[idx] = Math.max(0, Math.min(255, Math.round(toSrgb(r) * 255 + dither)));
      skyImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(toSrgb(g) * 255 + dither)));
      skyImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(toSrgb(b) * 255 + dither)));
      skyImg.data[idx + 3] = 255;
    }
    skyCanvas.getContext('2d').putImageData(skyImg, 0, 0);
    const skyB64 = await toB64(skyCanvas, 'image/jpeg', 0.86);

    return { env: envB64, sky: skyB64 };
  })();
};

const HDRI_MARK_START = '<!-- HDRI-START：以下由 tools/textures/hdri.mjs 產生，不要手改 -->';
const HDRI_MARK_END = '<!-- HDRI-END -->';

// 只產生 HDRI 這一段。照片材質那一段是 tools/textures/fetch.mjs 負責的，兩邊各寫各的，不互相覆蓋
function hdriSection(manifest) {
  const lines = [
    HDRI_MARK_START,
    '',
    '## HDRI 與天空光線來源',
    '',
    '這一節的 HDRI 全部來自 [Poly Haven](https://polyhaven.com/)，授權為 **CC0**。',
    `重新產生：\`node tools/textures/hdri.mjs\`，只重寫這一節：\`node tools/textures/hdri.mjs --sources-only\`（時間 ${manifest.generated}）`,
    '',
    '| 地圖 | HDRI 名稱 | 作者 | 網址 | 授權 |',
    '| --- | --- | --- | --- | --- |',
  ];
  for (const m of Object.values(manifest.sets)) {
    const who = Object.entries(m.author).map(([n, p]) => `${n}（${p}）`).join('、');
    lines.push(`| ${m.deco} | ${m.name} | ${who} | ${m.url} | CC0 |`);
  }
  const files = listFiles();
  lines.push('', '### HDRI 檔案', '', '| 檔案 | 大小 |', '| --- | --- |');
  for (const [f, size] of files) lines.push(`| ${f} | ${(size / 1024).toFixed(1)} KB |`);
  const total = files.reduce((s, [, v]) => s + v, 0);
  lines.push('', `合計 ${(total / 1024 / 1024).toFixed(2)} MB（上限 6 MB）。`, HDRI_MARK_END, '');
  return lines.join('\n');
}

// 把 HDRI 這一段追加到 SOURCES.md 後面，照片材質那一段原封不動。
// 重跑時會換掉標記之間的舊內容，不會越追加越長
function writeSources(manifest) {
  const file = path.join(OUT, '..', 'SOURCES.md');
  let base = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '# 材質與 HDRI 來源\n';
  const from = base.indexOf(HDRI_MARK_START);
  if (from >= 0) {
    const to = base.indexOf(HDRI_MARK_END, from);
    base = to >= 0 ? base.slice(0, from) + base.slice(to + HDRI_MARK_END.length) : base.slice(0, from);
  }
  base = base.replace(/\s*$/, '\n');
  fs.writeFileSync(file, `${base}\n${hdriSection(manifest)}`);
}

function listFiles() {
  if (!fs.existsSync(OUT)) return [];
  return fs.readdirSync(OUT).filter((f) => /\.(png|jpg)$/.test(f)).map((f) => [f, fs.statSync(path.join(OUT, f)).size]);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });

  const manifestFile = path.join(ROOT, 'public/games/kart/textures/hdri.json');
  let manifest = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, 'utf8')) : { version: 1, sets: {} };

  if (SOURCES_ONLY) {
    if (!Object.keys(manifest.sets).length) throw new Error('hdri.json 還沒有資料，要先跑一次完整下載');
    writeSources(manifest);
    console.log('已重寫 SOURCES.md 的 HDRI 段落，沒有重新下載');
    return;
  }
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
      // 已經產過的不重下載，但淡出高度是清單的設定，要跟著同步
      if (hdri.fade) manifest.sets[hdri.deco].fade = hdri.fade;
      else delete manifest.sets[hdri.deco].fade;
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
      exposure: hdri.exposure ?? 1,
      ...(hdri.fade ? { fade: hdri.fade } : {}),
    };

    const envSize = fs.statSync(path.join(OUT, envFile)).size;
    const skySize = fs.statSync(path.join(OUT, skyFile)).size;
    console.log(`  產出：${envFile} ${(envSize / 1024).toFixed(1)} KB，${skyFile} ${(skySize / 1024).toFixed(1)} KB`);
  }

  await browser.close();
  serve.srv.close();

  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
  writeSources(manifest);

  const files = listFiles();
  const total = files.reduce((s, [, v]) => s + v, 0);
  console.log(`\n共 ${files.length} 個圖檔，合計 ${(total / 1024 / 1024).toFixed(2)} MB`);
  if (total > LIMIT) throw new Error(`超過上限：${(total / 1024 / 1024).toFixed(2)} MB > 6 MB`);
}

// 只有被直接執行時才下載；被測試 import 時不要跑 main
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(`\n錯誤：${e.message}`);
    process.exit(1);
  });
}

export { parseHdr };
