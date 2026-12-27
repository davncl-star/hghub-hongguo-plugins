globalThis.fetch = globalThis.fetch || ((url, options) => globalThis.__hghubFetch ? globalThis.__hghubFetch(url, options) : Promise.reject(new Error("host fetch is not ready")));
// src/_shared/cache.js — 單檔外掛共用的輕量快取層（由 scripts/build.mjs 內嵌）
// 純函式模組：不 import、不相依 host 以外的全域。
function createCache(hg, namespace, options = {}) {
  const clock = typeof options.now === 'function' ? options.now : () => Date.now();
  const prefix = String(namespace || 'cache') + '.';
  const memory = new Map();
  const inflight = new Map();
  const defaultTtlSec = options.ttlSec || 3600;

  function keyOf(key) { return prefix + (key === '' ? '' : String(key)); }

  function decode(raw) {
    if (!raw || typeof raw !== 'object') return null;
    let current = raw;
    for (let depth = 0; depth < 4; depth++) {
      if (typeof current.at === 'number' && 'v' in current) return current;
      const row = current && typeof current === 'object' ? current : {};
      if ('value' in row && typeof row.value === 'object') { current = row.value; continue; }
      if ('v' in row && typeof row.v === 'object' && current.at == null) { current = row.v; continue; }
      return null;
    }
    return null;
  }

  async function readStorage(key) {
    try {
      const raw = await hg.storage.get(keyOf(key));
      const record = decode(raw);
      if (record) return record;
      // 相容既有 {t,v} / {value} 外包裝：轉成 helper 內部格式。at=0 表示舊值已過期可 SWR 更新。
      let current = raw;
      for (let depth = 0; depth < 4; depth++) {
        if (current && typeof current === 'object' && 'at' in current && 'v' in current) return { v: current.v, at: Number(current.at) };
        const row = current && typeof current === 'object' ? current : {};
        if ('value' in row && typeof row.value === 'object') { current = row.value; continue; }
        if ('v' in row && row.t != null) return { v: row.v, at: 0 };
        break;
      }
      return null;
    } catch { return null; }
  }

  async function writeStorage(key, value, ttlSec) {
    const record = { v: value, at: clock() };
    memory.set(key, record);
    try { await hg.storage.set(keyOf(key), record, { ttlSec: ttlSec || defaultTtlSec }); } catch {}
    return record;
  }

  // loader: () => Promise<value>。SWR：過期先回，背景更新。
  async function get(key, loader, settings = {}) {
    const maxAgeMs = settings.maxAgeMs == null ? (options.maxAgeMs || 300000) : settings.maxAgeMs;
    const swrMs = settings.swrMs == null ? (options.swrMs || 86400000) : settings.swrMs;
    const ttlSec = settings.ttlSec || defaultTtlSec;
    const now = clock();
    const cached = decode(memory.get(key)) || await readStorage(key);
    const currentAt = cached ? cached.at : now;
    if (cached && Number.isFinite(cached.at)) {
      // 舊格式 {t,v} 沒有時間戳，相容既有行為：直接使用其值。
      if (cached.at === 0) return { value: cached.v, stale: false, refreshing: false };
      const age = now - (Number.isFinite(currentAt) ? currentAt : cached.at);
      if (age >= 0 && age < maxAgeMs) return { value: cached.v, stale: false, refreshing: false };
      if (age >= 0 && age < swrMs) {
        // 背景更新：不阻塞回傳；同一 key 同時只跑一個 refresh。
        if (!inflight.has(key)) {
          const task = Promise.resolve().then(loader).then(value => writeStorage(key, value, ttlSec)).catch(() => null).finally(() => { inflight.delete(key); });
          inflight.set(key, task);
        }
        return { value: cached.v, stale: true, refreshing: true };
      }
    }
    // 沒快取或已超過 SWR 視窗：阻塞等待。
    if (inflight.has(key)) {
      const fresh = await inflight.get(key);
      if (fresh) return { value: fresh.v, stale: false, refreshing: false };
    }
    const value = await loader();
    const record = await writeStorage(key, value, ttlSec);
    return { value: record.v, stale: false, refreshing: false };
  }

  async function set(key, value, ttlSec) {
    const record = await writeStorage(key, value, ttlSec);
    return record.v;
  }

  async function invalidate(key) {
    memory.delete(key);
    inflight.delete(key);
    try { await hg.storage.delete(keyOf(key)); } catch {}
  }

  async function invalidatePrefix(prefixOnly) {
    const p = prefix + String(prefixOnly || '');
    for (const key of [...memory.keys()]) if (key.startsWith(prefixOnly || '')) memory.delete(key);
    try {
      const keys = typeof hg.storage.keys === 'function' ? await hg.storage.keys(p) : [];
      await Promise.all(keys.map(key => hg.storage.delete(key).catch(() => {})));
    } catch {}
  }

  return { get, set, invalidate, invalidatePrefix, keyOf };
}

// 一般封面 ImageRef 穩定性：把 URL 標準化，禁止時戳／亂數 query 破壞 host 變換快取鍵。
const IMAGE_REF_NOISE = new Set(['t', '_t', 'ts', '_ts', 'timestamp', 'rand', 'random', 'nonce']);

function stableImageRef(url, headers) {
  const raw = String(url == null ? '' : url).trim();
  if (!raw) return '';
  if (/^data:/i.test(raw)) return raw; // data URI 本身穩定
  if (!/^https?:\/\//i.test(raw)) return raw; // 相對路徑由 host 解析，不改動
  // 逐段移除追蹤參數，其餘位元組原樣保留：CDN 簽章比對的是原始查詢字串，
  // 用 URL 物件重新序列化會把 "=" 等字元編碼成 %3D，簽章就失效了（403）。
  const queryAt = raw.indexOf('?');
  if (queryAt < 0) return raw.split('#')[0];
  const cut = raw.indexOf('#', queryAt);
  const head = raw.slice(0, queryAt);
  const query = raw.slice(queryAt + 1, cut < 0 ? raw.length : cut);
  const kept = query.split('&').filter(part => part && !IMAGE_REF_NOISE.has(part.split('=')[0]));
  return head + (kept.length ? '?' + kept.join('&') : '');
}


export const meta = {
  category: 'adult-av',
  mature: true,
  updateUrl: 'https://raw.githubusercontent.com/davncl-star/hghub-hongguo-plugins/main/dist/rouvideo.js',
  id: 'zhenguojian.rouvideo',
  name: 'RouVideo',
  version: '0.6.22',
  protocol: 1,
  kind: 'source',
  description: 'RouVideo 站源：推薦、分類、搜尋、詳情與 PNG-HLS 原生播放',
  homepage: 'https://rou.video',
  defaultHeaders: { Referer: 'https://rou.video/' },
  timeouts: { read: 30, playback: 60, transform: 10 },
  linkDomains: ['rou.video'],
  requires: [{ type: 'feature', name: 'transform.segment' }]
};

const BASE = 'https://rou.video';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
const ID = /^[a-z0-9]{10,40}$/;
const WORK = /^\/v\/([a-z0-9]{10,40})\/?/;
const TAG = /^\/t\/[^/]+$/;
const TRANSFORM = 'rou-png-hls';

function text(value) { return value == null ? '' : String(value).trim(); }
const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', period: '.', comma: ',', colon: ':', excl: '!', quest: '?', hellip: '…', mdash: '—', ndash: '–', raquo: '»', laquo: '«' };
function unescapeHTML(value) {
  return text(value).replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (match, code) => {
    const point = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : code[0] === '#' ? Number(code.slice(1)) : NaN;
    if (Number.isInteger(point)) return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match;
    const decoded = NAMED_ENTITIES[code.toLowerCase()];
    return decoded === undefined ? match : decoded;
  });
}
function stripTags(value) { return unescapeHTML(text(value).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim(); }
function truncate(value, limit) { const chars = [...text(value)]; return chars.length > limit ? chars.slice(0, limit).join('') : chars.join(''); }
function attr(tag, name) {
  const match = new RegExp('\\b' + name + '\\s*=\\s*(["\\u0027])([^"\\u0027]*)\\1', 'i').exec(tag);
  return match ? match[2] : '';
}
function firstAttr(tag, names) { for (const name of names) { const value = attr(tag, name); if (value) return value; } return ''; }
function pluginError(hg, code, message, options) { throw new hg.PluginError(code, message, options); }
function cancelled(hg, ctx) { if (ctx && ctx.signal && ctx.signal.aborted) pluginError(hg, 'CANCELLED', '操作已取消'); }
function cover(value, referer) {
  const url = text(value);
  return /^https?:\/\//i.test(url) ? { url: stableImageRef(url), headers: { Referer: referer || BASE + '/' } } : undefined;
}
function parseMediaID(id) { const value = text(id); return ID.test(value) ? value : null; }
function siteUrl(value) {
  try {
    const url = new URL(value, BASE);
    if (url.protocol !== 'https:' || !/(^|\.)rou\.video$/i.test(url.hostname)) return null;
    return url;
  } catch { return null; }
}

function parseCards(html) {
  const out = [], seen = new Set();
  for (const match of html.matchAll(/<a\b[^>]*href=["']\/v\/([a-z0-9]{10,40})["'][^>]*>([\s\S]{0,4000}?)<\/a>/gi)) {
    const id = match[1], segment = match[2];
    if (seen.has(id)) continue;
    const img = /<img\b[^>]*>/i.exec(segment)?.[0];
    if (!img) continue;
    const src = firstAttr(img, ['src', 'data-src']);
    if (!src || src.startsWith('data:')) continue;
    const title = stripTags(/<h3\b[^>]*>([\s\S]{0,400}?)<\/h3>/i.exec(segment)?.[1] || '') || stripTags(attr(img, 'alt'));
    if (!title) continue;
    const duration = (/(\d+\s*時)?\s*(\d+\s*分)?\s*(\d+\s*秒)/.exec(stripTags(segment))?.[0] || '').trim();
    const uploader = stripTags(/<span\b[^>]*class=["'][^"']*max-w-\[10em\][^"']*["'][^>]*>([\s\S]{0,80}?)<\/span>/i.exec(segment)?.[1] || '');
    seen.add(id);
    const item = { id, title: truncate(title, 256), type: 'movie', category: '视频', cover: cover(unescapeHTML(src)) };
    const badge = [duration, uploader].filter(Boolean).join(' · ');
    if (badge) item.badge = badge;
    out.push(item);
  }
  return out;
}

function nextUrl(html) {
  for (const match of html.matchAll(/<a\b[^>]*>[\s\S]{0,400}?<\/a>/gi)) {
    const tag = match[0];
    if (attr(tag, 'rel').toLowerCase() !== 'next') continue;
    const url = siteUrl(unescapeHTML(attr(tag, 'href')));
    return url ? url.href : '';
  }
  return '';
}

function jsonLd(html) {
  for (const match of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const value = JSON.parse(unescapeHTML(match[1]));
      const list = Array.isArray(value) ? value : [value];
      for (const entry of list) if (entry && entry['@type'] === 'VideoObject') return entry;
    } catch { /* ignore malformed block */ }
  }
  return null;
}

function pngPayload(bytes) {
  if (bytes.length < 16 || bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) return bytes;
  let offset = 8;
  while (offset + 8 <= bytes.length) {
    const length = ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
    const type = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]);
    if (type === 'roUd') return bytes.subarray(offset + 8, offset + 8 + length);
    if (type === 'IEND') break;
    offset += 12 + length;
  }
  return bytes;
}

const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CODE_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

// Minimal zlib/DEFLATE decoder (RFC 1950/1951) for the small PNG-wrapped playlists.
function inflate(data) {
  let pos = 0;
  if (data.length > 2 && (data[0] & 0x0f) === 8 && ((data[0] << 8) | data[1]) % 31 === 0) pos = 2;
  let bitBuffer = 0, bitCount = 0;
  const out = [];
  function bit() {
    if (bitCount === 0) { bitBuffer = data[pos++]; bitCount = 8; }
    const value = bitBuffer & 1; bitBuffer >>= 1; bitCount--;
    return value;
  }
  function bits(count) { let value = 0; for (let i = 0; i < count; i++) value |= bit() << i; return value; }
  function tree(lengths) {
    const counts = new Array(16).fill(0);
    for (const length of lengths) counts[length]++;
    counts[0] = 0;
    const offsets = new Array(16).fill(0);
    for (let i = 1; i < 16; i++) offsets[i] = offsets[i - 1] + counts[i - 1];
    const symbols = new Array(lengths.length);
    for (let symbol = 0; symbol < lengths.length; symbol++) if (lengths[symbol]) symbols[offsets[lengths[symbol]]++] = symbol;
    return { counts, symbols };
  }
  function decode(current) {
    let code = 0, first = 0, index = 0;
    for (let length = 1; length < 16; length++) {
      code |= bit();
      const count = current.counts[length];
      if (code - count < first) return current.symbols[index + (code - first)];
      index += count; first = (first + count) << 1; code <<= 1;
    }
    throw new Error('inflate: invalid code');
  }
  let final = 0;
  while (!final) {
    final = bits(1);
    const type = bits(2);
    if (type === 0) {
      bitCount = 0;
      const length = data[pos] | (data[pos + 1] << 8);
      pos += 4;
      for (let i = 0; i < length; i++) out.push(data[pos++]);
      continue;
    }
    let literalTree, distanceTree;
    if (type === 1) {
      const lengths = [];
      for (let i = 0; i < 288; i++) lengths.push(i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8);
      literalTree = tree(lengths);
      distanceTree = tree(new Array(30).fill(5));
    } else {
      const hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4;
      const codeLengths = new Array(19).fill(0);
      for (let i = 0; i < hclen; i++) codeLengths[CODE_ORDER[i]] = bits(3);
      const codeTree = tree(codeLengths);
      const lengths = [];
      while (lengths.length < hlit + hdist) {
        const symbol = decode(codeTree);
        if (symbol < 16) lengths.push(symbol);
        else if (symbol === 16) { const previous = lengths[lengths.length - 1]; for (let i = 0, repeat = 3 + bits(2); i < repeat; i++) lengths.push(previous); }
        else if (symbol === 17) { for (let i = 0, repeat = 3 + bits(3); i < repeat; i++) lengths.push(0); }
        else { for (let i = 0, repeat = 11 + bits(7); i < repeat; i++) lengths.push(0); }
      }
      literalTree = tree(lengths.slice(0, hlit));
      distanceTree = tree(lengths.slice(hlit));
    }
    for (;;) {
      const symbol = decode(literalTree);
      if (symbol === 256) break;
      if (symbol < 256) { out.push(symbol); continue; }
      const lengthIndex = symbol - 257;
      const length = LENGTH_BASE[lengthIndex] + bits(LENGTH_EXTRA[lengthIndex]);
      const distanceIndex = decode(distanceTree);
      const distance = DIST_BASE[distanceIndex] + bits(DIST_EXTRA[distanceIndex]);
      const start = out.length - distance;
      for (let i = 0; i < length; i++) out.push(out[start + i]);
    }
  }
  return Uint8Array.from(out);
}

function unzlib(payload) {
  for (let offset = 0; offset < 4 && offset + 1 < payload.length; offset++) {
    if ((payload[offset] & 0x0f) === 8 && (((payload[offset] << 8) | payload[offset + 1]) % 31 === 0)) {
      return inflate(payload.subarray(offset));
    }
  }
  throw new Error('no zlib header');
}

function mpegTs(payload) {
  if (payload[0] === 0x47) return payload;
  for (let offset = 1; offset < 4 && offset < payload.length; offset++) {
    if (payload[offset] === 0x47 && (payload.length - offset) % 188 === 0) return payload.subarray(offset);
  }
  return payload;
}

export default function createPlugin(hg) {
  async function getPage(path, ctx) {
    cancelled(hg, ctx);
    const url = path.startsWith('http') ? path : BASE + path;
    const response = await hg.http.fetch({
      url, method: 'GET', headers: { Referer: BASE + '/', 'User-Agent': UA }, responseType: 'text',
      signal: ctx && ctx.signal, timeoutMs: 28000, maxBytes: 8 * 1024 * 1024, retry: 1, credentials: 'omit'
    });
    if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', 'RouVideo 请求失败', { details: { status: response.status } });
    const html = text(response.data);
    if (!html) pluginError(hg, 'PARSE', 'RouVideo 页面为空');
    return html;
  }
  function readCursor(cursor, fallback) {
    if (!cursor) return fallback;
    try { const state = JSON.parse(cursor); return Number.isInteger(state.page) && state.page > 0 ? state : fallback; }
    catch { pluginError(hg, 'INVALID_ARGUMENT', '分页游标无效'); }
  }
  async function listing(path, ctx, page, cursorUrl, keyword) {
    const current = Math.max(1, Math.floor(Number(page) || 1));
    const url = current === 1 ? BASE + path : text(cursorUrl);
    if (current > 1 && !url) pluginError(hg, 'INVALID_ARGUMENT', '分页游标无效');
    const html = await getPage(url, ctx);
    return { items: parseCards(html), page: current, next: nextUrl(html) };
  }
  function pageResult(result, extra) {
    return { items: result.items, next: result.next ? JSON.stringify({ page: result.page + 1, url: result.next, ...extra }) : null, total: result.items.length };
  }
  async function detailPage(id, ctx) {
    const work = parseMediaID(id);
    if (!work) pluginError(hg, 'INVALID_ARGUMENT', '无效的作品 ID');
    const html = await getPage('/v/' + work, ctx);
    const info = jsonLd(html) || {};
    const title = stripTags(/<h1\b[^>]*>([\s\S]{0,400}?)<\/h1>/i.exec(html)?.[1] || '') || text(info.name);
    const coverUrl = Array.isArray(info.thumbnailUrl) ? info.thumbnailUrl[0] : info.thumbnailUrl || attr(/<meta\b[^>]*property=["']og:image["'][^>]*>/i.exec(html)?.[0] || '', 'content');
    const description = text(info.description);
    const keywords = attr(/<meta\b[^>]*name=["']keywords["'][^>]*>/i.exec(html)?.[0] || '', 'content');
    const tags = keywords.split(',').map(value => value.trim()).filter(Boolean).slice(0, 20);
    return { work, title, coverUrl, description, tags, html };
  }
  return {
    home: {
      async getSections(params, ctx) {
        const html = await getPage('/home', ctx);
        const items = parseCards(html).slice(0, 24);
        if (!items.length) return { items: [], next: null };
        return { items: [{ id: 'recommended', title: '推薦', layout: 'row', imageAspect: 'landscape', more: false, items }], next: null };
      },
      async listSection({ sectionId }, ctx) {
        if (sectionId !== 'recommended') pluginError(hg, 'INVALID_ARGUMENT', '未知分区');
        return { items: parseCards(await getPage('/home', ctx)).slice(0, 24), next: null };
      }
    },
    catalog: {
      async getCategories(params, ctx) {
        const categories = [{ id: 'latest', label: '最新' }], seen = new Set();
        for (const match of (await getPage('/home', ctx)).matchAll(/<a\b[^>]*href=["'](\/t\/[^"'?#]+)["'][^>]*>([\s\S]{0,160}?)<\/a>/gi)) {
          const path = unescapeHTML(match[1]);
          if (seen.has(path) || !TAG.test(path)) continue;
          const label = stripTags(match[2]);
          if (!label || label.length > 60) continue;
          seen.add(path);
          categories.push({ id: path, label: truncate(label, 60) });
          if (categories.length >= 40) break;
        }
        return categories;
      },
      async list({ categoryId, cursor }, ctx) {
        const category = text(categoryId);
        const path = category === 'latest' ? '/v?order=createdAt' : TAG.test(category) ? category : '/home';
        const state = readCursor(cursor, { page: 1 });
        return pageResult(await listing(path, ctx, state.page, state.url), { categoryId: category });
      }
    },
    search: {
      async search({ query, cursor }, ctx) {
        const keyword = truncate(query, 80).trim();
        if (!keyword) return { items: [], next: null, total: 0 };
        const state = readCursor(cursor, { page: 1 });
        return pageResult(await listing('/search?q=' + encodeURIComponent(keyword), ctx, state.page, state.url), { query: keyword });
      }
    },
    media: {
      async getDetail({ id }, ctx) {
        const { work, title, coverUrl, description, tags } = await detailPage(id, ctx);
        return {
          id: work, title: truncate(title, 256), type: 'movie', category: '视频',
          cover: cover(coverUrl, BASE + '/v/' + work),
          description: truncate(description, 1000),
          tags,
          playlists: [{ id: 'main', label: '正片', episodes: [{ id: work, index: 1, title: '正片' }] }],
          episodeCount: 1
        };
      },
      async resolvePlayback({ episodeId }, ctx) {
        const { work } = await detailPage(episodeId, ctx);
        const streamUrl = BASE + '/api/hls/' + work;
        return {
          streams: [{
            url: streamUrl, kind: 'media', format: 'hls', label: 'HLS', preferred: true,
            headers: { Referer: BASE + '/v/' + work, 'User-Agent': UA },
            transforms: {
              playlist: { type: 'plugin', name: TRANSFORM },
              segment: { type: 'plugin', name: TRANSFORM }
            }
          }],
          expiresAt: Date.now() + 3600000,
          playPage: BASE + '/v/' + work
        };
      },
      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (!/(^|\.)rou\.video$/i.test(parsed.hostname)) return null;
          const work = WORK.exec(parsed.pathname);
          return work ? { mediaId: work[1] } : null;
        } catch { return null; }
      }
    },
    transformResource({ kind, data }) {
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
      const payload = pngPayload(bytes);
      if (kind === 'playlist') {
        const playlist = new TextDecoder().decode(unzlib(payload));
        if (!playlist.includes('#EXTM3U')) throw new Error('RouVideo: playlist payload is not HLS');
        return { data: new TextEncoder().encode(playlist), contentType: 'application/vnd.apple.mpegurl' };
      }
      if (kind === 'segment') return { data: mpegTs(payload), contentType: 'video/mp2t' };
      return { data: bytes };
    }
  };
}
