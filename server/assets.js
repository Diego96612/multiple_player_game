// 靜態檔案：ETag／304 與壓縮。壓過的結果放在記憶體，同一個檔案只壓一次
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { readFile, stat } from 'node:fs/promises';

const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);

/** 文字與模型檔才壓縮；圖片本來就壓過了 */
export const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.svg', '.webmanifest', '.bin']);

/** 從 Accept-Encoding 挑一個：br 優先，其次 gzip */
export function pickEncoding(header = '') {
  const list = String(header)
    .toLowerCase()
    .split(',')
    .map((s) => {
      const [name, ...rest] = s.trim().split(';');
      const q = rest.map((r) => r.trim()).find((r) => r.startsWith('q='));
      return { name, q: q ? Number(q.slice(2)) : 1 };
    })
    .filter((e) => e.q > 0);
  const has = (n) => list.some((e) => e.name === n);
  if (has('br')) return 'br';
  if (has('gzip')) return 'gzip';
  return '';
}

/** 弱 ETag：檔案大小與修改時間；同一個檔案不同壓縮方式內容等價，共用一個 */
export function etagOf(st) {
  return `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
}

export function etagMatches(header, etag) {
  if (!header) return false;
  if (header.trim() === '*') return true;
  const bare = (t) => t.trim().replace(/^W\//, '');
  return header.split(',').some((t) => bare(t) === bare(etag));
}

/** 建立靜態檔案的送出器；壓縮結果依「檔案＋ETag＋編碼」快取，總量受 public 資料夾大小限制（全部壓完約十幾 MB） */
export function createAssetCache() {
  /** key -> Promise<Buffer|null>（null 代表壓了也沒變小，直接送原檔） */
  const cache = new Map();
  const stats = { compressed: 0, hits: 0, bytes: 0 };

  function compress(file, etag, enc) {
    const key = `${file}\n${etag}\n${enc}`;
    let p = cache.get(key);
    if (p) {
      stats.hits++;
      return p;
    }
    p = (async () => {
      const raw = await readFile(file);
      // 壓縮在 libuv 的執行緒池跑，不會卡住轉送操作訊息的主執行緒
      const out = enc === 'br'
        ? await brotli(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } })
        : await gzip(raw, { level: 9 });
      stats.compressed++;
      // 少不到 5% 就不值得（例如已經量化過的模型）
      if (out.length > raw.length * 0.95) return null;
      stats.bytes += out.length;
      return out;
    })();
    p.catch(() => cache.delete(key));
    cache.set(key, p);
    return p;
  }

  /**
   * 送出一個靜態檔；找不到檔案回傳 false
   * @param {boolean} [opts.compress] 要不要壓縮（只有通道連接埠要，區網維持原樣送原檔）
   */
  async function send(req, res, file, { type, compress: allow = false } = {}) {
    const st = await stat(file).catch(() => null);
    if (!st || !st.isFile()) return false;
    const etag = etagOf(st);
    const ext = path.extname(file);
    const zip = allow && COMPRESSIBLE.has(ext);
    const base = {
      'content-type': type,
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
      etag,
    };
    if (zip) base.vary = 'Accept-Encoding';
    if (etagMatches(req.headers['if-none-match'], etag)) {
      res.writeHead(304, base);
      res.end();
      return true;
    }
    const enc = zip ? pickEncoding(req.headers['accept-encoding']) : '';
    const body = enc ? await compress(file, etag, enc).catch(() => null) : null;
    if (body) {
      res.writeHead(200, { ...base, 'content-encoding': enc, 'content-length': body.length });
      res.end(req.method === 'HEAD' ? undefined : body);
      return true;
    }
    const raw = await readFile(file);
    res.writeHead(200, { ...base, 'content-length': raw.length });
    res.end(req.method === 'HEAD' ? undefined : raw);
    return true;
  }

  return { send, compress, stats };
}
