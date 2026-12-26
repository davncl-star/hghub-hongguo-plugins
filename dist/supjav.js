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
  updateUrl: 'https://raw.githubusercontent.com/davncl-star/hghub-hongguo-plugins/main/dist/supjav.js',
  id: 'zhenguojian.supjav',
  name: 'SupJav',
  version: '0.6.22',
  protocol: 1,
  kind: 'source',
  description: 'SupJav JAV 站源：熱門、搜尋、分類與多線路 HLS 播放',
  homepage: 'https://supjav.com',
  defaultHeaders: { Referer: 'https://supjav.com/' },
  timeouts: { read: 30, playback: 60 },
  linkDomains: ['supjav.com', 'www.supjav.com'],
  network: { mode: 'browser', origin: 'https://supjav.com', vpnHint: true },
  settings: [{ key: 'quality', type: 'select', label: '默認清晰度', default: '1080',
    options: [{ value: '1080', label: '1080P' }, { value: '720', label: '720P' }, { value: '480', label: '480P' }] }]
};

const BASE = 'https://supjav.com';
const RESOLVER = 'https://lk1.supremejav.com/supjav.php';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
const LINES = ['VAS', 'EVS', 'FST', 'LUC', 'VOE'];
const ID = /^[0-9]{1,12}$/;
const CATEGORY = /^\/zh\/(?:category|tag)\/[a-zA-Z0-9_%+-]+(?:\/[a-zA-Z0-9_%+-]+)?\/?$/;

function text(value) { return value == null ? '' : String(value).trim(); }
function unescapeHTML(value) {
  return text(value).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code) || 0));
}
function stripTags(value) { return unescapeHTML(text(value).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim(); }
function truncate(value, limit) { const chars = [...text(value)]; return chars.length > limit ? chars.slice(0, limit).join('') : chars.join(''); }
function attr(tag, name) {
  const match = new RegExp('\\b' + name + '\\s*=\\s*(["\'])([^"\']*)\\1', 'i').exec(tag);
  return match ? match[2] : '';
}
function firstAttr(tag, names) { for (const name of names) { const value = attr(tag, name); if (value) return value; } return ''; }
function getHeader(headers, name) {
  for (const key of Object.keys(headers || {})) if (key.toLowerCase() === name) return headers[key];
  return '';
}
function pluginError(hg, code, message, options) { throw new hg.PluginError(code, message, options); }
function cancelled(hg, ctx) { if (ctx && ctx.signal && ctx.signal.aborted) pluginError(hg, 'CANCELLED', '操作已取消'); }
function mediaID(id) { return 'supjav:' + id; }
function parseMediaID(id) {
  const match = /^supjav:([0-9]{1,12})(?::([1-9][0-9]?))?$/.exec(text(id));
  return match ? { id: match[1], part: Number(match[2] || 1) } : null;
}
function pageURL(path, page, params) {
  const clean = path.replace(/\/+$/, '');
  const base = page > 1 ? clean + '/page/' + page + '/' : (clean.endsWith('.html') ? clean : clean + '/');
  const query = Object.keys(params || {}).map(key => encodeURIComponent(key) + '=' + encodeURIComponent(String(params[key]))).join('&');
  return BASE + base + (query ? '?' + query : '');
}
function cover(value) {
  const url = text(value);
  return /^https?:\/\//i.test(url) ? { url: stableImageRef(url), headers: { Referer: BASE + '/' } } : undefined;
}
function identity(title, labels) {
  const raw = text(title) + ' ' + text(labels);
  const match = /^\s*(?:\[[^\]]{1,40}\]\s*|【[^】]{1,40}】\s*)*(FC2[- ]?PPV[- ]?\d{2,12}|\d{0,4}[a-z]{2,12}-\d{2,8}[a-z]?)(?=\s|$)/i.exec(raw);
  const code = match ? match[1].replace(/^FC2[- ]?PPV[- ]?/i, 'FC2-PPV-').toUpperCase() : '';
  const editions = [];
  if (/无码破解|無碼破解|reducing-mosaic/i.test(raw)) editions.push('无码破解');
  else if (/无码|無碼|uncensored-jav/i.test(raw)) editions.push('无码');
  else if (/有码|有碼|censored-jav/i.test(raw)) editions.push('有码');
  if (/中文字幕|chinese-subtitles/i.test(raw)) editions.push('中文字幕');
  else if (/英文字幕|english-subtitles/i.test(raw)) editions.push('英文字幕');
  return { code, editions };
}
function identityOf(title, labels) { return identity(title, labels); }

function postWindows(html) {
  return html.split(/<div[^>]*class=["'][^"']*\bpost\b(?![-\w])[^"']*["'][^>]*>/i).slice(1).map(part => part.slice(0, 6000));
}
function parseCards(html) {
  const out = [], seen = new Set();
  for (const block of postWindows(html)) {
    const anchor = /<a[^>]+href=["']([^"']+)["'][^>]*>[\s\S]{0,600}?<\/a>/i.exec(block)?.[0] || '';
    const href = /<a[^>]+href=["']([^"']+)["']/i.exec(anchor)?.[1] || '';
    const match = /^https?:\/\/supjav\.com\/(?:zh\/)?([0-9]{1,12})\.html(?:[?#]|$)/i.exec(href);
    const title = stripTags(/<h3[^>]*>([\s\S]{1,500}?)<\/h3>/i.exec(block)?.[1]
      || /<a[^>]*>[\s\S]{0,400}?<\/a>/i.exec(block)?.[0] || '');
    const img = /<img[^>]*>/i.exec(block)?.[0] || '';
    const image = firstAttr(img, ['data-original', 'src']);
    if (!match || !title || !/^https?:\/\//i.test(image) || seen.has(match[1])) continue;
    seen.add(match[1]);
    const item = { id: mediaID(match[1]), title: truncate(title, 256), type: 'movie', category: '视频', cover: cover(image) };
    const metaLine = identity(title);
    if (metaLine.code) item.tags = [metaLine.code];
    out.push(item);
  }
  return out;
}
function lastPage(html) {
  let max = 1;
  for (const match of html.matchAll(/\/page\/(\d+)(?:\/|[?"'#])/g)) {
    const page = Number(match[1]);
    if (page > max && page < 100000) max = page;
  }
  return max;
}
function categoryDirectory(html) {
  const out = [], seen = new Set();
  for (const match of html.matchAll(/<a[^>]+href=["']([^"']*\/zh\/category\/[a-zA-Z0-9_%+-]+\/?)["'][^>]*>([\s\S]{1,200}?)<\/a>/gi)) {
    let path;
    try { path = new URL(match[1], BASE).pathname.replace(/\/+$/, ''); } catch { continue; }
    const label = stripTags(match[2]);
    if (!/^\/zh\/category\/[a-zA-Z0-9_%+-]+$/.test(path) || !label || label.length > 80 || seen.has(path)) continue;
    seen.add(path);
    out.push({ id: path, label: truncate(label, 60) });
  }
  return out.slice(0, 499);
}

async function fetchText(hg, url, ctx, options) {
  cancelled(hg, ctx);
  const request = {
    url, method: options.method || 'GET', headers: options.headers || {}, responseType: 'text',
    signal: ctx && ctx.signal, timeoutMs: options.timeoutMs || (/^https:\/\/supjav\.com\//.test(url) ? 28000 : 20000),
    maxBytes: 4 * 1024 * 1024, retry: options.method === 'POST' ? 0 : 1, credentials: 'omit'
  };
  if (options.body != null) request.body = options.body;
  if (options.redirect) request.redirect = options.redirect;
  const response = await hg.http.fetch(request);
  if (!response.ok && !(options.allowRedirect && response.status >= 300 && response.status < 400)) {
    pluginError(hg, 'UPSTREAM_ERROR', 'SupJav 请求失败', { details: { status: response.status } });
  }
  return response;
}
function detailTitle(hg, html) {
  const title = stripTags(/class=["'][^"']*archive-title[^"']*["'][^>]*>[\s\S]{0,600}?<h1[^>]*>([\s\S]{1,500}?)<\/h1>/i.exec(html)?.[1]
    || /<h1[^>]*>([\s\S]{1,500}?)<\/h1>/i.exec(html)?.[1] || '');
  if (!title) pluginError(hg, 'UPSTREAM_CHANGED', 'SupJav 详情缺少标题');
  return title;
}
function cdBlocks(html) {
  return html.split(/<div[^>]*class=["'][^"']*\bcd-server\b(?![-\w])[^"']*["'][^>]*>/i).slice(1).map(part => part.slice(0, 12000));
}
function lineTokens(block) {
  const tokens = new Map();
  for (const match of block.matchAll(/<a[^>]*\bdata-link=["']([^"']+)["'][^>]*>([\s\S]{0,120}?)<\/a>/gi)) {
    const name = stripTags(match[2]), token = text(match[1]);
    if (LINES.includes(name) && /^[a-zA-Z0-9]{32,512}$/.test(token) && !tokens.has(name)) tokens.set(name, token);
  }
  return tokens;
}
function detailTags(html) {
  const out = [], seen = new Set();
  for (const match of html.matchAll(/<a[^>]+href=["'](?:https?:\/\/supjav\.com)?(\/zh\/(?:category|tag)\/[a-zA-Z0-9_%+-]+\/?)[^"']*["'][^>]*>([\s\S]{1,200}?)<\/a>/gi)) {
    const label = stripTags(match[2]);
    if (!label || seen.has(label)) continue;
    seen.add(label);
    out.push(label);
    if (out.length >= 32) break;
  }
  return out;
}

function packedMedia(html) {
  if (html.length > 4 * 1024 * 1024) return [];
  const out = [], literal = value => value.replace(/\\(u[0-9a-f]{4}|x[0-9a-f]{2}|[\\'"nrt])/gi, (_, entry) => {
    if (entry[0] === 'u' || entry[0] === 'x') return String.fromCharCode(parseInt(entry.slice(1), 16));
    return ({ n: '\n', r: '\r', t: '\t' })[entry] || entry;
  });
  const packed = /\}\s*\(\s*'((?:\\.|[^'\\])*)'\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*'((?:\\.|[^'\\])*)'\.split\('\|'\)/g;
  for (const match of html.matchAll(packed)) {
    const radix = Number(match[2]), count = Number(match[3]);
    if (radix < 2 || radix > 62 || count > 10000) continue;
    const words = literal(match[4]).split('|'), dictionary = new Map();
    const encode = number => number < radix
      ? (number > 35 ? String.fromCharCode(number + 29) : number.toString(36))
      : encode(Math.floor(number / radix)) + encode(number % radix);
    for (let index = 0; index < count; index++) if (words[index]) dictionary.set(encode(index), words[index]);
    out.push(literal(match[1]).replace(/\b[0-9a-zA-Z]+\b/g, word => dictionary.get(word) || word));
  }
  return out;
}
function publicURL(value, base) {
  let url;
  try { url = new URL(text(value), base); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || !/\.m3u8$/i.test(url.pathname)) return null;
  return url;
}
function base64Text(hg, value) {
  try { return hg.codec.utf8Decode(hg.codec.base64Decode(text(value))); } catch { return ''; }
}
function voeConfig(hg, html) {
  const match = /<script type="application\/json">\s*(\["[^"<]{16,1048576}"\])\s*<\/script>/.exec(html);
  if (!match) return null;
  try {
    let value = JSON.parse(match[1])[0].replace(/[a-zA-Z]/g, character => {
      const base = character <= 'Z' ? 65 : 97;
      return String.fromCharCode((character.charCodeAt(0) - base + 13) % 26 + base);
    });
    for (const mark of ['@$', '^^', '~@', '%?', '*~', '!!', '#&']) value = value.split(mark).join('');
    value = [...base64Text(hg, value)].map(character => String.fromCharCode(character.charCodeAt(0) - 3)).reverse().join('');
    return JSON.parse(base64Text(hg, value));
  } catch { return null; }
}

export default function createPlugin(hg) {
  async function getPage(path, ctx, page, params) {
    const response = await fetchText(hg, pageURL(path, page || 1, params), ctx, { headers: { Referer: BASE + '/', 'User-Agent': UA } });
    if (response.status === 404) pluginError(hg, 'NOT_FOUND', 'SupJav 影片不存在');
    const html = text(response.data);
    if (/class=["'][^"']*\be404\b/i.test(html)) pluginError(hg, 'NOT_FOUND', 'SupJav 影片不存在');
    return html;
  }
  async function listing(path, ctx, page, params) {
    const current = Math.max(1, Math.floor(Number(page) || 1));
    const html = await getPage(path, ctx, current, params);
    return { items: parseCards(html), page: current, totalPages: lastPage(html) };
  }
  function pageResult(result, cursorState) {
    return { items: result.items, next: result.page < result.totalPages
      ? JSON.stringify({ page: result.page + 1, ...cursorState }) : null, total: result.items.length };
  }
  const ROUTES = {
    hot: ['/zh/popular', { sort: 'week' }], 'today-hot': ['/zh/popular', { sort: 'day' }],
    'monthly-hot': ['/zh/popular', { sort: 'month' }], 'new': ['/zh', {}],
    'chinese': ['/zh/category/chinese-subtitles', {}], 'uncensored': ['/zh/category/uncensored-jav', {}]
  };
  function readCursor(cursor, fallback) {
    if (!cursor) return fallback;
    try { const state = JSON.parse(cursor); return Number.isInteger(state.page) && state.page > 0 ? state : fallback; }
    catch { pluginError(hg, 'INVALID_ARGUMENT', '分页游标无效'); }
  }

  async function embed(token, ctx) {
    const resolver = RESOLVER + '?l=' + encodeURIComponent(token);
    const first = await fetchText(hg, resolver, ctx, { headers: { Referer: BASE + '/', 'User-Agent': UA } });
    const body = text(first.data);
    const olid = /var\s+OLID\s*=\s*['"]([a-zA-Z0-9]{32,512})['"]\s*;\s*OLID\s*=\s*OLID\.split\(''\)\.reverse\(\)\.join\(''\)/.exec(body);
    if (!olid || !/src=["']\?c='\s*\+\s*OLID/.test(body)) pluginError(hg, 'UPSTREAM_CHANGED', 'SupJav 线路解析器格式已变更');
    const jump = await fetchText(hg, RESOLVER + '?c=' + olid[1].split('').reverse().join(''), ctx,
      { headers: { Referer: resolver, 'User-Agent': UA }, redirect: 'manual', allowRedirect: true });
    const location = getHeader(jump.headers, 'location');
    let target = null;
    if (location) {
      try { const url = new URL(location, resolver); if (url.protocol === 'https:' && !url.username && !url.password && /^\/(?:e|embed)\/[a-zA-Z0-9]{6,64}\/?$/.test(url.pathname)) target = url; }
      catch { target = null; }
    }
    if (!target) pluginError(hg, 'UPSTREAM_CHANGED', 'SupJav 线路跳转无效');
    return target;
  }
  async function lineURLs(name, token, ctx) {
    const target = await embed(token, ctx);
    const headers = { Referer: 'https://lk1.supremejav.com/', 'User-Agent': UA };
    if (name === 'VAS') {
      const stream = await fetchText(hg, target.origin + '/api/stream', ctx, {
        method: 'POST', headers: { Referer: target.href, 'User-Agent': UA, 'Content-Type': 'application/json' },
        body: JSON.stringify({ filecode: target.pathname.split('/')[2], device: 'android', codecs: [] })
      });
      let data = null;
      try { data = JSON.parse(text(stream.data)); } catch { data = null; }
      const url = publicURL(data && data.streaming_url, target.href);
      return url ? [url] : [];
    }
    const page = await fetchText(hg, target.href, ctx, { headers });
    const body = text(page.data);
    const base = page.url || target.href;
    if (name === 'VOE') {
      let config = voeConfig(hg, body);
      let current = page;
      if (!config) {
        const next = [...body.matchAll(/window\.location\.href\s*=\s*['"]([^'"\s]{1,512})['"]/g)]
          .map(match => { try { const url = new URL(match[1], base); return url.protocol === 'https:' && url.origin === new URL(RESOLVER).origin && /^\/e\/[a-zA-Z0-9]{6,64}\/?$/.test(url.pathname) ? url : null; } catch { return null; } })
          .find(Boolean);
        if (!next) return [];
        current = await fetchText(hg, next.href, ctx, { headers });
        config = voeConfig(hg, text(current.data));
      }
      const url = publicURL(config && config.source, current.url || base);
      return url ? [url] : [];
    }
    const urls = [];
    for (const payload of packedMedia(body)) {
      for (const match of payload.matchAll(/https:\/\/[^'"\s\\]+?\.m3u8(?:\?[^'"\s\\]*)?/g)) {
        const url = publicURL(match[0], base);
        if (url) urls.push(url);
      }
    }
    return urls.slice(0, 4);
  }
  async function playable(url, ctx) {
    const read = async target => {
      const response = await fetchText(hg, target.href, ctx, { headers: { 'User-Agent': UA } });
      return /^\uFEFF?#EXTM3U/.test(text(response.data)) ? text(response.data) : '';
    };
    let playlist = url, body = await read(url);
    if (/#EXT-X-STREAM-INF/.test(body)) {
      const uri = body.split('\n').map(line => line.trim()).find(line => line && !line.startsWith('#'));
      if (!uri) return false;
      try { playlist = new URL(uri, playlist); } catch { return false; }
      if (playlist.protocol !== 'https:') return false;
      body = await read(playlist);
    }
    const segment = /#EXTINF/.test(body) && body.split('\n').map(line => line.trim()).find(line => line && !line.startsWith('#'));
    if (!segment) return false;
    let segmentURL;
    try { segmentURL = new URL(segment, playlist); } catch { return false; }
    if (segmentURL.protocol !== 'https:') return false;
    const probe = await fetchText(hg, segmentURL.href, ctx,
      { headers: { 'User-Agent': UA, Range: 'bytes=0-15' } });
    return probe.status === 200 || probe.status === 206;
  }
  async function tokensFor(id, part, ctx) {
    if (!Number.isInteger(part) || part < 1 || part > 99) pluginError(hg, 'INVALID_ARGUMENT', 'SupJav 分集编号无效');
    const html = await getPage('/zh/' + id + '.html', ctx);
    const blocks = cdBlocks(html);
    const scope = blocks.length ? blocks[part - 1] : part === 1 ? html : null;
    if (!scope) pluginError(hg, 'NOT_FOUND', 'SupJav 分集不存在');
    return lineTokens(scope);
  }

  return {
    home: {
      async getSections(params, ctx) {
        const sections = [];
        for (const key of ['today-hot', 'hot', 'new']) {
          const route = ROUTES[key];
          try {
            const result = await listing(route[0], ctx, 1, route[1]);
            if (result.items.length) sections.push({ id: key, title: key === 'new' ? '最近更新' : key === 'hot' ? '本周热门' : '今日热门',
              layout: 'row', imageAspect: 'landscape', more: true, items: result.items.slice(0, 12) });
          } catch (error) { if (error && error.code === 'CANCELLED') throw error; }
        }
        return { items: sections, next: null };
      },
      async listSection({ sectionId, cursor }, ctx) {
        const route = ROUTES[sectionId];
        if (!route) pluginError(hg, 'INVALID_ARGUMENT', '未知分区');
        const state = readCursor(cursor, { page: 1 });
        return pageResult(await listing(route[0], ctx, state.page, route[1]), { sectionId });
      }
    },
    catalog: {
      async getCategories(ctx) {
        const html = await getPage('/zh', ctx);
        const categories = categoryDirectory(html);
        return categories.length ? categories : [{ id: '/zh/category/chinese-subtitles', label: '中文字幕' }, { id: '/zh/category/uncensored-jav', label: '无码' }];
      },
      async list({ categoryId, cursor }, ctx) {
        const state = readCursor(cursor, { page: 1 });
        const category = text(categoryId);
        const path = CATEGORY.test(category) ? category : ROUTES.hot[0];
        const params = CATEGORY.test(category) ? {} : ROUTES.hot[1];
        return pageResult(await listing(path, ctx, state.page, params), { categoryId: category });
      }
    },
    search: {
      async search({ query, cursor }, ctx) {
        const keyword = truncate(query, 80);
        if (!keyword) return { items: [], next: null, total: 0 };
        const state = readCursor(cursor, { page: 1 });
        const category = CATEGORY.test(keyword) ? keyword : '';
        const result = await listing(category || '/zh', ctx, state.page, category ? {} : { s: keyword });
        return pageResult(result, { query: keyword });
      }
    },
    media: {
      async getDetail({ id }, ctx) {
        const parsed = parseMediaID(id);
        if (!parsed || !ID.test(parsed.id)) pluginError(hg, 'INVALID_ARGUMENT', 'SupJav ID 无效');
        const html = await getPage('/zh/' + parsed.id + '.html', ctx);
        const title = detailTitle(hg, html);
        const blocks = cdBlocks(html);
        const chapterCount = Math.min(Math.max(blocks.length, 1), 99);
        const playlists = [{
          id: 'main',
          label: '正片',
          episodes: Array.from({ length: chapterCount }, (_, index) => ({
            id: mediaID(parsed.id) + ':' + (index + 1), index: index + 1, title: 'CD ' + (index + 1)
          }))
        }];
        const tags = detailTags(html);
        const edition = identityOf(title, tags.join(' '));
        const image = /<img[^>]*class=["'][^"']*\bimg\b(?![-\w])[^"']*["'][^>]*>/i.exec(html)?.[0] || '';
        return {
          id: mediaID(parsed.id), title: truncate(title, 256), type: 'movie', category: '视频',
          cover: cover(firstAttr(image, ['src', 'data-original'])),
          tags: [...new Set([...edition.editions, ...tags])].slice(0, 32),
          playlists, episodeCount: chapterCount
        };
      },
      async resolvePlayback({ episodeId }, ctx) {
        const parsed = parseMediaID(episodeId);
        if (!parsed || !ID.test(parsed.id)) pluginError(hg, 'INVALID_ARGUMENT', 'SupJav 分集 ID 无效');
        const tokens = await tokensFor(parsed.id, parsed.part, ctx);
        const names = LINES.filter(name => tokens.has(name));
        if (!names.length) pluginError(hg, 'CONTENT_LOCKED', 'SupJav 此影片没有可解析的播放线路');
        const found = names.map(() => []), failures = names.map(() => []);
        const tasks = names.map(async (name, index) => {
          try {
            const candidates = await lineURLs(name, tokens.get(name), ctx);
            const results = await Promise.all(candidates.map(async url => {
              try { return await playable(url, ctx) ? url : null; }
              catch (error) { failures[index].push(error); return null; }
            }));
            found[index] = results.filter(Boolean);
          } catch (error) { failures[index].push(error); }
        });
        let timer, timedOut = false;
        const timeout = new Promise(resolve => { timer = setTimeout(() => { timedOut = true; resolve(); }, 12000); });
        try { await Promise.race([Promise.all(tasks), timeout]); } finally { clearTimeout(timer); }
        if (!timedOut && !found.some(urls => urls.length)) await Promise.all(tasks);
        const streams = [], seen = new Set();
        const requested = Number(hg.settings && hg.settings.get && hg.settings.get('quality'));
        const quality = [480, 720, 1080].includes(requested) ? requested : 1080;
        for (let index = 0; index < names.length; index++) for (const url of found[index]) {
          const key = url.href;
          if (seen.has(key)) continue;
          seen.add(key);
          streams.push({ url: key, kind: 'media', format: 'hls', height: quality,
            label: names[index] + ' ' + quality + 'P', serverId: names[index],
            headers: { Referer: BASE + '/', 'User-Agent': UA } });
        }
        if (!streams.length) {
          const all = failures.flat().filter(Boolean);
          const cancelled = all.find(error => error.code === 'CANCELLED');
          if (cancelled) throw cancelled;
          const failure = all.find(error => error.code !== 'UPSTREAM_CHANGED');
          if (failure) throw failure;
          pluginError(hg, 'CONTENT_LOCKED', 'SupJav 播放线路暂不可用');
        }
        return { streams, servers: names.map(name => ({ id: name, label: name })), expiresAt: Date.now() + 3600000 };
      },
      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (!/^(?:www\.)?supjav\.com$/.test(parsed.hostname)) return null;
          const match = /^\/zh\/([0-9]{1,12})\.html$/i.exec(parsed.pathname);
          return match ? { mediaId: mediaID(match[1]) } : null;
        } catch { return null; }
      }
    }
  };
}
