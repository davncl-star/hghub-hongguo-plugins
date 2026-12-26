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
  updateUrl: 'https://raw.githubusercontent.com/davncl-star/hghub-hongguo-plugins/main/dist/spankbang.js',
  id: 'zhenguojian.spankbang',
  name: 'SpankBang',
  version: '0.6.22',
  protocol: 1,
  kind: 'source',
  description: 'SpankBang 成人站源：推薦、標籤、搜尋與多清晰度 MP4',
  homepage: 'https://spankbang.com',
  defaultHeaders: { Referer: 'https://spankbang.com/' },
  timeouts: { read: 30, playback: 60 },
  linkDomains: ['spankbang.com', 'www.spankbang.com'],
  network: { mode: 'browser', origin: 'https://spankbang.com', vpnHint: true },
  settings: [{ key: 'quality', type: 'select', label: '默認清晰度', default: 'auto',
    options: [{ value: 'auto', label: '720P 以下最佳' }, { value: 'high', label: '最高清晰度' }, { value: 'low', label: '最低清晰度' }] }]
};

const BASE = 'https://spankbang.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
const ID = /^[a-z0-9]{1,12}\/[^/?#\\\s]{1,240}$/i;
const WORK = /^\/([a-z0-9]{1,12})\/video\/([^/?#]+)\/?$/i;
const TAG = /^\/s\/[a-zA-Z0-9_%+-]+\/$/;

function text(value) { return value == null ? '' : String(value).trim(); }
const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', period: '.', comma: ',', colon: ':', excl: '!', quest: '?', hellip: '…', mdash: '—', ndash: '–' };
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
  const match = new RegExp('\\b' + name + '\\s*=\\s*(["\'])([^"\']*)\\1', 'i').exec(tag);
  return match ? match[2] : '';
}
function firstAttr(tag, names) { for (const name of names) { const value = attr(tag, name); if (value) return value; } return ''; }
function pluginError(hg, code, message, options) { throw new hg.PluginError(code, message, options); }
function cancelled(hg, ctx) { if (ctx && ctx.signal && ctx.signal.aborted) pluginError(hg, 'CANCELLED', '操作已取消'); }
function escapeRegExp(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function cover(value) {
  const url = text(value);
  return /^https?:\/\//i.test(url) ? { url: stableImageRef(url), headers: { Referer: BASE + '/' } } : undefined;
}
function parseMediaID(id) {
  const value = text(id).replace(/^\/+/, '').replace('/video/', '/');
  return ID.test(value) ? value : null;
}
function workPath(work) { const split = work.indexOf('/'); return '/' + work.slice(0, split) + '/video/' + work.slice(split + 1); }
function metaContent(html, property) {
  const tag = new RegExp("<meta[^>]+property=[\"']" + property + "[\"'][^>]*>", 'i').exec(html)?.[0] || '';
  return attr(tag, 'content');
}
function parseCards(html) {
  const out = [], seen = new Set();
  for (const match of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,4000}?)<\/a>/gi)) {
    let url;
    try { url = new URL(unescapeHTML(match[1]), BASE); } catch { continue; }
    if (!/(^|\.)spankbang\.com$/i.test(url.hostname)) continue;
    const work = WORK.exec(url.pathname);
    if (!work || seen.has(work[1])) continue;
    const inner = match[2], img = /<img\b[^>]*>/i.exec(inner)?.[0];
    if (!img) continue;
    const src = firstAttr(img, ['data-src', 'data-original', 'src']);
    const title = [attr(img, 'alt'), attr(match[0], 'title'), attr(match[0], 'aria-label'),
      stripTags(/class=["'][^"']*\btitle\b[^"']*["'][^>]*>([\s\S]{0,300}?)<\//i.exec(inner)?.[1] || '')]
      .map(value => text(value)).find(Boolean);
    if (!title) continue;
    seen.add(work[1]);
    out.push({ id: work[1] + '/' + work[2], title: truncate(title, 256), type: 'movie', category: '视频', cover: src ? cover(src) : undefined });
  }
  return out;
}
function nextAnchor(html, page, family) {
  for (const match of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,300}?)<\/a>/gi)) {
    if (stripTags(match[2]) !== String(page + 1)) continue;
    let url;
    try { url = new URL(unescapeHTML(match[1]), BASE); } catch { continue; }
    if (!/(^|\.)spankbang\.com$/i.test(url.hostname) || url.search || url.hash) continue;
    if (!family.test(url.pathname)) continue;
    return url.href;
  }
  return '';
}
function parseStreams(html, referer) {
  const start = html.indexOf('var stream_data');
  if (start < 0) return [];
  const end = html.indexOf('};', start);
  if (end < start || end - start > 256 * 1024) return [];
  const data = html.slice(start, end + 2), out = [], seen = new Set();
  for (const match of data.matchAll(/['"](\d+p|4k)['"]\s*:\s*\[([^\]]*)\]/g)) {
    const height = match[1] === '4k' ? 2160 : parseInt(match[1], 10);
    for (const item of match[2].matchAll(/['"]([^'"]+)['"]/g)) {
      const raw = unescapeHTML(item[1].replace(/\\\//g, '/'));
      let url;
      try { url = new URL(raw, BASE); } catch { continue; }
      if (url.protocol !== 'https:' || url.username || url.password || seen.has(url.href)) continue;
      seen.add(url.href);
      out.push({ url: url.href, kind: 'media', format: /\.m3u8$/i.test(url.pathname) ? 'hls' : 'progressive', label: height + 'P', height,
        headers: { Referer: referer, 'User-Agent': UA } });
      break;
    }
  }
  out.sort((a, b) => b.height - a.height);
  return out;
}

export default function createPlugin(hg) {
  async function getPage(path, ctx) {
    cancelled(hg, ctx);
    const url = path.startsWith('http') ? path : BASE + path;
    const response = await hg.http.fetch({
      url, method: 'GET', headers: { Referer: BASE + '/', 'User-Agent': UA }, responseType: 'text',
      signal: ctx && ctx.signal, timeoutMs: 28000, maxBytes: 8 * 1024 * 1024, retry: 1, credentials: 'include'
    });
    if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', 'SpankBang 请求失败', { details: { status: response.status } });
    const html = text(response.data);
    if (!html) pluginError(hg, 'PARSE', 'SpankBang 頁面為空');
    if (/id=["']?av-wrapper/i.test(html) && !/\/video\//.test(html)) pluginError(hg, 'AUTH_REQUIRED', 'SpankBang 需要先完成站點年齡確認');
    return html;
  }
  function readCursor(cursor, fallback) {
    if (!cursor) return fallback;
    try { const state = JSON.parse(cursor); return Number.isInteger(state.page) && state.page > 0 ? state : fallback; }
    catch { pluginError(hg, 'INVALID_ARGUMENT', '分頁游標無效'); }
  }
  async function listing(path, ctx, page, cursorUrl) {
    const current = Math.max(1, Math.floor(Number(page) || 1));
    const url = current === 1 ? BASE + path : text(cursorUrl);
    if (current > 1 && !url) pluginError(hg, 'INVALID_ARGUMENT', '分頁游標無效');
    const html = await getPage(url, ctx);
    const family = TAG.test(path) ? new RegExp('^' + escapeRegExp(path)) : /^\/trending_videos\//;
    const next = nextAnchor(html, current, family);
    return { items: parseCards(html), page: current, next };
  }
  function pageResult(result, extra) {
    return { items: result.items, next: result.next ? JSON.stringify({ page: result.page + 1, url: result.next, ...extra }) : null, total: result.items.length };
  }

  return {
    home: {
      async getSections(params, ctx) {
        try {
          const result = await listing('/', ctx, 1);
          if (!result.items.length) return { items: [], next: null };
          return { items: [{ id: 'recommended', title: '推薦', layout: 'row', imageAspect: 'landscape', more: true, items: result.items.slice(0, 12) }], next: null };
        } catch (error) { if (error && error.code === 'CANCELLED') throw error; return { items: [], next: null }; }
      },
      async listSection({ sectionId, cursor }, ctx) {
        if (sectionId !== 'recommended') pluginError(hg, 'INVALID_ARGUMENT', '未知分區');
        const state = readCursor(cursor, { page: 1 });
        return pageResult(await listing('/', ctx, state.page, state.url), { sectionId });
      }
    },
    catalog: {
      async getCategories(params, ctx) {
        const categories = [{ id: '/', label: '推薦' }], seen = new Set();
        try {
          const html = await getPage('/tags/', ctx);
          for (const match of html.matchAll(/<a\b[^>]*href=["'](\/s\/[a-zA-Z0-9_%+-]+\/)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
            const label = stripTags(match[2]);
            if (!label || label.length > 60 || seen.has(match[1])) continue;
            seen.add(match[1]);
            categories.push({ id: match[1], label: truncate(label, 60) });
            if (categories.length >= 61) break;
          }
        } catch (error) { if (error && error.code === 'CANCELLED') throw error; }
        return categories;
      },
      async list({ categoryId, cursor }, ctx) {
        const category = text(categoryId);
        const path = TAG.test(category) ? category : '/';
        const state = readCursor(cursor, { page: 1 });
        return pageResult(await listing(path, ctx, state.page, state.url), { categoryId: category });
      }
    },
    search: {
      async search({ query, cursor }, ctx) {
        const keyword = truncate(query, 80).trim();
        if (!keyword) return { items: [], next: null, total: 0 };
        const path = '/s/' + encodeURIComponent(keyword.toLowerCase()).replace(/%20/g, '+') + '/';
        const state = readCursor(cursor, { page: 1 });
        return pageResult(await listing(path, ctx, state.page, state.url), { query: keyword });
      }
    },
    media: {
      async getDetail({ id }, ctx) {
        const work = parseMediaID(id);
        if (!work) pluginError(hg, 'INVALID_ARGUMENT', 'SpankBang ID 無效');
        const html = await getPage(workPath(work), ctx);
        const title = stripTags(/#new-video-page[\s\S]{0,4000}?<h1[^>]*>([\s\S]{0,300}?)<\/h1>/i.exec(html)?.[1]
          || /<h1[^>]*>([\s\S]{0,300}?)<\/h1>/i.exec(html)?.[1] || '');
        if (!title) pluginError(hg, 'NOT_FOUND', '影片不存在');
        const imgTag = /<img\b[^>]*id=["']player_cover_img["'][^>]*>/i.exec(html)?.[0] || '';
        const tags = [], seen = new Set();
        for (const match of html.matchAll(/<a\b[^>]*href=["'](\/s\/[a-zA-Z0-9_%+-]+)\/["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
          const name = stripTags(match[2]);
          if (!name || name.length > 60 || seen.has(match[1])) continue;
          seen.add(match[1]);
          tags.push(truncate(name, 60));
          if (tags.length >= 24) break;
        }
        return {
          id: work, title: truncate(title, 256), type: 'movie', category: '视频',
          cover: cover(attr(imgTag, 'src') || metaContent(html, 'og:image')),
          description: stripTags(metaContent(html, 'og:description')).slice(0, 1000), tags,
          playlists: [{ id: 'main', label: '正片', episodes: [{ id: work, index: 1, title: '正片' }] }],
          episodeCount: 1
        };
      },
      async resolvePlayback({ episodeId }, ctx) {
        const work = parseMediaID(episodeId);
        if (!work) pluginError(hg, 'INVALID_ARGUMENT', 'SpankBang 分集 ID 無效');
        const pageUrl = BASE + workPath(work);
        const html = await getPage(workPath(work), ctx);
        const streams = parseStreams(html, pageUrl);
        if (!streams.length) pluginError(hg, 'UNSUPPORTED', '此影片沒有可用的 MP4 清晰度');
        const prefer = hg.settings && hg.settings.get && hg.settings.get('quality');
        const preferred = prefer === 'high' ? streams[0]
          : prefer === 'low' ? streams[streams.length - 1]
          : (streams.find(stream => stream.height <= 720) || streams[streams.length - 1]);
        return { streams: [preferred, ...streams.filter(stream => stream !== preferred)].map(({ height, ...stream }) => stream), expiresAt: Date.now() + 3600000 };
      },
      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (!/(^|\.)spankbang\.com$/i.test(parsed.hostname)) return null;
          const work = WORK.exec(parsed.pathname);
          return work ? { mediaId: work[1] + '/' + work[2] } : null;
        } catch { return null; }
      }
    }
  };
}
