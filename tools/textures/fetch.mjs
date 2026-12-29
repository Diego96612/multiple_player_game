// 從 Poly Haven（全站 CC0）下載照片材質，重新打包成遊戲用的兩張圖，輸出到 public/games/kart/textures/
//
//   node tools/textures/fetch.mjs                 全部重做
//   node tools/textures/fetch.mjs --only=rockwall,asphalt   只做其中幾組
//   node tools/textures/fetch.mjs --check         不下載，只檢查現有檔案和清單
//
// 只連 api.polyhaven.com（查檔案清單）和 dl.polyhaven.org（下載圖檔），User-Agent 用一般名稱、不帶任何個人資料。
// 原始檔放在系統暫存資料夾，重跑時會沿用，不會進到專案裡。
//
// 打包方式（每組材質、每種尺寸兩張圖，省下一半的貼圖單位）：
//   <槽位>_col_<尺寸>.jpg  RGB＝顏色，已經把 AO（環境遮蔽）乘進去，縫隙自帶陰影
//   <槽位>_nrh_<尺寸>.jpg  R、G＝法線的 X、Y（Z 在著色器裡還原），B＝高度圖（拿來做高度混合）
//   粗糙度（arm 的 G）取平均和振幅寫進 textures.json，著色器用高度去內插，省一張圖
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { BIG_SIZES, SIZES, SOURCE_RES, TEXTURE_LIMIT_MB, TEXTURE_SET, sizesFor } from './recipe.js';

const UA = 'kart-texture-fetch/1.0';
const API = 'https://api.polyhaven.com';
const ALLOWED = new Set(['api.polyhaven.com', 'dl.polyhaven.org']);
const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const OUT = path.join(ROOT, 'public/games/kart/textures');
const CACHE = path.join(os.tmpdir(), 'kart-polyhaven-cache');
const LIMIT = TEXTURE_LIMIT_MB * 1024 * 1024; // 全部圖檔合計上限（理由寫在 recipe.js）

const args = process.argv.slice(2);
const only = args.find((a) => a.startsWith('--only='))?.slice(7).split(',').filter(Boolean);
const checkOnly = args.includes('--check');

/** 只允許 Poly Haven 的兩個網域，避免清單被改掉以後連到別的地方 */
function guard(url) {
  const host = new URL(url).host;
  if (!ALLOWED.has(host)) throw new Error(`不允許的來源：${host}`);
  return url;
}

async function get(url) {
  const res = await fetch(guard(url), { headers: { 'User-Agent': UA, Accept: '*/*' } });
  if (!res.ok) throw new Error(`下載失敗（${res.status}）：${url}`);
  return Buffer.from(await res.arrayBuffer());
}

/** 下載並留在暫存資料夾，重跑時直接沿用 */
async function cached(url, name) {
  const file = path.join(CACHE, name);
  if (fs.existsSync(file) && fs.statSync(file).size > 0) return file;
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(file, await get(url));
  return file;
}

/** 從 Poly Haven 的檔案清單挑出要的那幾張 jpg */
function pickFiles(files, asset) {
  const at = (kind) => files[kind]?.[SOURCE_RES]?.jpg?.url ?? null;
  const diffuse = at('Diffuse') ?? at('diffuse') ?? at('Color');
  const normal = at('nor_gl') ?? at('nor_dx');
  const arm = at('arm');
  const rough = at('Rough');
  const ao = at('AO');
  const height = at('Displacement') ?? at('Height') ?? at('displacement');
  if (!diffuse || !normal) throw new Error(`${asset} 少了顏色或法線貼圖`);
  if (!arm && !rough) throw new Error(`${asset} 少了粗糙度貼圖`);
  if (!height) throw new Error(`${asset} 少了高度貼圖`);
  return { diffuse, normal, arm, rough, ao, height };
}

/** 瀏覽器裡跑的重新打包：縮圖、把 AO 乘進顏色、把法線和高度併成一張，順便算粗糙度的統計 */
const REPACK = (job) => {
  const load = async (url) => (url ? createImageBitmap(await (await fetch(url)).blob()) : null);
  const draw = (bitmap, size) => {
    const c = new OffscreenCanvas(size, size);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(bitmap, 0, 0, size, size);
    return { canvas: c, ctx: g, data: g.getImageData(0, 0, size, size) };
  };
  const toJpeg = async (image, size, quality) => {
    const c = new OffscreenCanvas(size, size);
    c.getContext('2d').putImageData(image, 0, 0);
    const blob = await c.convertToBlob({ type: 'image/jpeg', quality });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(s);
  };
  return (async () => {
    const [diffuse, normal, height, arm, rough, ao] = await Promise.all(
      [job.diffuse, job.normal, job.height, job.arm, job.rough, job.ao].map(load),
    );
    const out = {};
    let stats = null;
    for (const size of job.sizes) {
      const d = draw(diffuse, size).data;
      const n = draw(normal, size).data;
      const h = draw(height, size).data;
      const a = arm ? draw(arm, size).data : null;
      const r = rough ? draw(rough, size).data : null;
      const o = ao ? draw(ao, size).data : null;
      const col = new ImageData(size, size);
      const nrh = new ImageData(size, size);
      let sum = 0;
      let sum2 = 0;
      const avg = [0, 0, 0];
      for (let i = 0; i < size * size; i++) {
        const q = i * 4;
        // AO 只用七成，避免縫隙黑得太死
        const shade = (a ? a.data[q] : o ? o.data[q] : 255) / 255;
        const k = 1 - (1 - shade) * 0.7;
        for (let c = 0; c < 3; c++) {
          const v = d.data[q + c] * k;
          col.data[q + c] = v;
          avg[c] += v;
        }
        col.data[q + 3] = 255;
        nrh.data[q] = n.data[q];
        nrh.data[q + 1] = n.data[q + 1];
        nrh.data[q + 2] = h.data[q];
        nrh.data[q + 3] = 255;
        const rv = (a ? a.data[q + 1] : r ? r.data[q] : 230) / 255;
        sum += rv;
        sum2 += rv * rv;
      }
      const px = size * size;
      if (!stats) {
        const mean = sum / px;
        stats = { rough: mean, roughSpread: Math.sqrt(Math.max(0, sum2 / px - mean * mean)), avg: avg.map((v) => Math.round(v / px)) };
      }
      out[size] = { col: await toJpeg(col, size, 0.88), nrh: await toJpeg(nrh, size, 0.92) };
    }
    return { out, stats };
  })();
};

/** 把暫存資料夾當靜態網站開給瀏覽器用（只給唯讀，網址只接受檔名） */
function serveCache() {
  const server = http.createServer((req, res) => {
    const name = path.basename(decodeURIComponent(req.url ?? ''));
    const file = path.join(CACHE, name);
    if (!name || !fs.existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'image/jpeg' }).end(fs.readFileSync(file));
  });
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done({ server, port: server.address().port })));
}

const HDRI_MARK_START = '<!-- HDRI-START：以下由 tools/textures/hdri.mjs 產生，不要手改 -->';
const HDRI_MARK_END = '<!-- HDRI-END -->';

// 照片材質這一段由這支工具重寫，但 tools/textures/hdri.mjs 追加的 HDRI 段落要原封不動留著，
// 不然兩支工具會互相把對方的來源清單洗掉
function writeSources(manifest) {
  const file = path.join(OUT, 'SOURCES.md');
  let keep = '';
  if (fs.existsSync(file)) {
    const prev = fs.readFileSync(file, 'utf8');
    const from = prev.indexOf(HDRI_MARK_START);
    if (from >= 0) {
      const to = prev.indexOf(HDRI_MARK_END, from);
      keep = to >= 0 ? prev.slice(from, to + HDRI_MARK_END.length) : prev.slice(from);
    }
  }
  const body = sourcesMarkdown(manifest).replace(/\s*$/, '\n');
  fs.writeFileSync(file, keep ? `${body}\n${keep}\n` : body);
}

function sourcesMarkdown(manifest) {
  const lines = [
    '# 照片材質來源',
    '',
    '這個資料夾的圖檔全部來自 [Poly Haven](https://polyhaven.com/)，授權為 **CC0**（公眾領域，商業使用、修改、再散布都不需要標示來源）。',
    '這裡仍然逐筆列出材質名稱、作者和網址，表示尊重。圖檔經過縮圖與重新打包（AO 乘進顏色、法線與高度併成一張），內容來自原始材質。',
    '',
    `重新產生：\`node tools/textures/fetch.mjs\`（清單在 \`tools/textures/recipe.js\`，產生時間 ${manifest.generated}）`,
    '',
    '| 槽位 | 用途 | 材質名稱 | 作者 | 網址 | 授權 |',
    '| --- | --- | --- | --- | --- | --- |',
  ];
  for (const m of Object.values(manifest.materials)) {
    const who = Object.entries(m.authors).map(([name, part]) => `${name}（${part}）`).join('、');
    lines.push(`| ${m.slot} | ${m.zh} | ${m.name} | ${who} | ${m.url} | CC0 |`);
  }
  lines.push('', '## 檔案', '', '| 檔案 | 大小 |', '| --- | --- |');
  for (const [file, size] of manifest.files) lines.push(`| ${file} | ${(size / 1024).toFixed(0)} KB |`);
  lines.push('', `合計 ${(manifest.files.reduce((s, [, v]) => s + v, 0) / 1024 / 1024).toFixed(2)} MB（上限 ${TEXTURE_LIMIT_MB} MB）。`, '');
  return lines.join('\n');
}

function listFiles() {
  return fs.readdirSync(OUT).filter((f) => f.endsWith('.jpg')).sort()
    .map((f) => [f, fs.statSync(path.join(OUT, f)).size]);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const wanted = TEXTURE_SET.filter((m) => !only || only.includes(m.slot));
  if (!wanted.length) throw new Error('--only 沒有對到任何材質');

  const manifestFile = path.join(OUT, 'textures.json');
  const manifest = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, 'utf8')) : { materials: {} };
  // 清單記所有可能出現的尺寸；每一組實際有哪幾種看 files 的鍵
  manifest.sizes = [...new Set([...BIG_SIZES, ...SIZES])].sort((a, b) => b - a);
  manifest.generated = new Date().toISOString().slice(0, 10);

  if (!checkOnly) {
    const jobs = [];
    for (const m of wanted) {
      const info = JSON.parse(await (await fetch(guard(`${API}/info/${m.asset}`), { headers: { 'User-Agent': UA } })).text());
      const files = JSON.parse(await (await fetch(guard(`${API}/files/${m.asset}`), { headers: { 'User-Agent': UA } })).text());
      const urls = pickFiles(files, m.asset);
      const local = {};
      for (const [kind, url] of Object.entries(urls)) {
        if (!url) continue;
        local[kind] = path.basename(await cached(url, `${m.asset}_${kind}.jpg`));
      }
      jobs.push({ m, info, local });
      console.log(`取得 ${m.asset}（${m.zh}）`);
    }

    const { server, port } = await serveCache();
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${port}/none`, { waitUntil: 'commit' }).catch(() => {});
    for (const { m, info, local } of jobs) {
      const sizes = sizesFor(m);
      const job = { sizes };
      for (const [kind, name] of Object.entries(local)) job[kind] = `http://127.0.0.1:${port}/${name}`;
      for (const kind of ['diffuse', 'normal', 'height', 'arm', 'rough', 'ao']) job[kind] ??= null;
      const { out, stats } = await page.evaluate(REPACK, job);
      const written = {};
      for (const size of sizes) {
        for (const [kind, b64] of Object.entries(out[size])) {
          const file = `${m.slot}_${kind}_${size}.jpg`;
          fs.writeFileSync(path.join(OUT, file), Buffer.from(b64, 'base64'));
          (written[size] ??= {})[kind] = file;
        }
      }
      manifest.materials[m.slot] = {
        slot: m.slot, zh: m.zh, note: m.note, asset: m.asset, name: info.name, authors: info.authors,
        url: `https://polyhaven.com/a/${m.asset}`, license: 'CC0',
        metres: Math.round((info.dimensions?.[0] ?? 2000) / 10) / 100,
        rough: Math.round(stats.rough * 1000) / 1000,
        roughSpread: Math.round(stats.roughSpread * 1000) / 1000,
        avg: stats.avg,
        files: written,
      };
      console.log(`打包 ${m.slot}：${Object.values(written).flatMap((v) => Object.values(v)).join('、')}`);
    }
    await browser.close();
    server.close();
  }

  manifest.files = listFiles();
  fs.writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 1)}\n`);
  writeSources(manifest);
  const total = manifest.files.reduce((s, [, v]) => s + v, 0);
  console.log(`共 ${manifest.files.length} 個圖檔，合計 ${(total / 1024 / 1024).toFixed(2)} MB`);
  if (total > LIMIT) throw new Error(`圖檔太大：${(total / 1024 / 1024).toFixed(2)} MB，上限 ${TEXTURE_LIMIT_MB} MB`);
}

await main();
