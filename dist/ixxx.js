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
  updateUrl: 'https://raw.githubusercontent.com/davncl-star/hghub-hongguo-plugins/main/dist/ixxx.js',
  id: 'zhenguojian.ixxx',
  name: 'iXXX',
  version: '0.6.22',
  protocol: 1,
  kind: 'source',
  description: '综合成人视频搜索，常见来源优先原生播放，其他来源使用网页播放',
  homepage: 'https://www.ixxx.com',
  defaultHeaders: { Referer: 'https://www.ixxx.com/' },
  network: { mode: 'browser', origin: 'https://www.ixxx.com', vpnHint: true },
  timeouts: { read: 30, playback: 60 },
  linkDomains: ['ixxx.com', 'www.ixxx.com']
};

const BASE = 'https://www.ixxx.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
const AGE_GATE = /id=["'](?:splash-page|age-verification)["']/i;
const CATEGORY = /^\/c\/[a-zA-Z0-9_%+-]+\/?$/;

function text(value) { return value == null ? '' : String(value).trim(); }
const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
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

function publicUrl(value, base) {
  if (typeof value !== 'string' || !value.trim() || value.length > 16384) return null;
  try {
    const url = new URL(value.trim(), base);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port) return null;
    if (!/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/i.test(url.hostname)) return null;
    if (/(?:^|\.)(?:localhost|local|internal|test|invalid)$/i.test(url.hostname)) return null;
    return url;
  } catch { return null; }
}
function externalUrl(value) {
  const url = publicUrl(value);
  if (!url) return null;
  if (url.protocol !== 'https:') return null;
  url.hash = '';
  for (const key of Array.from(url.searchParams.keys())) {
    if (/^(?:utm_.+|trx|ref|referrer|aff_id|affiliate_id)$/i.test(key)) url.searchParams.delete(key);
  }
  return url.href;
}

export default function createPlugin(hg) {
  async function rawFetch(url, ctx, options = {}) {
    cancelled(hg, ctx);
    return hg.http.fetch({
      url,
      method: options.method || (options.form ? 'POST' : 'GET'),
      headers: { 'User-Agent': UA, Referer: BASE + '/', ...(options.headers || {}) },
      body: options.form ? { form: options.form } : undefined,
      responseType: 'text',
      redirect: options.redirect || 'follow',
      credentials: 'include',
      signal: ctx && ctx.signal,
      timeoutMs: options.timeoutMs || 30000,
      maxBytes: options.maxBytes || 4 * 1024 * 1024,
      retry: 0
    });
  }
  async function request(url, ctx, options = {}) {
    let current = url;
    let opts = options;
    let response;
    for (let hop = 0; ; hop++) {
      response = await rawFetch(current, ctx, opts);
      const location = [301, 302, 303, 307, 308].includes(response.status) ? responseHeader(response, 'location') : '';
      if (!location || hop >= 5) break;
      let next;
      try { next = new URL(location, current); } catch { break; }
      if (next.protocol !== 'https:' || next.username || next.password) break;
      const keep = response.status === 307 || response.status === 308;
      opts = keep ? { ...opts } : { ...opts, form: undefined, method: 'GET' };
      current = next.href;
    }
    let body = text(response.data);
    if (AGE_GATE.test(body)) {
      let accepted = false;
      try { accepted = (await hg.cookies.get({ url: BASE + '/' })).some(cookie => cookie.name === 'splashPageAccepted'); } catch { accepted = false; }
      if (!accepted) {
        try {
          await hg.cookies.set({ url: BASE + '/', cookie: { name: 'splashPageAccepted', value: '1', domain: 'www.ixxx.com', path: '/' } });
        } catch { accepted = false; }
        response = await rawFetch(current, ctx, opts);
        body = text(response.data);
      }
      if (AGE_GATE.test(body)) pluginError(hg, 'INTERACTION_REQUIRED', 'iXXX 年龄确认失败', { details: { url } });
    }
    if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', 'iXXX HTTP ' + response.status + ' ' + (opts.form ? 'POST' : 'GET'), { details: { status: response.status } });
    return { body, url: text(response.url) || current };
  }

  function target(href) {
    try {
      const url = new URL(text(href), BASE);
      if (!/(^|\.)ixxx\.com$/i.test(url.hostname) || url.pathname !== '/out/') return null;
      const value = url.searchParams.get('l');
      if (!value || value.length > 16384 || !/^[a-zA-Z0-9+/]*={0,2}$/.test(value)) return null;
      const raw = atob(value);
      const match = /https?:\/\/[\x21-\x7e]+/.exec(raw);
      return match ? externalUrl(match[0]) : null;
    } catch { return null; }
  }

  function cards(html) {
    const items = [], seen = new Set();
    const anchors = [...html.matchAll(/<a\b[^>]*\bclass=["'][^"']*\bitem-link\b[^"']*["'][^>]*>/gi)];
    for (let i = 0; i < anchors.length; i++) {
      const tag = anchors[i][0];
      const id = target(attr(tag, 'href'));
      if (!id || seen.has(id)) continue;
      const start = anchors[i].index;
      const segment = html.slice(start, i + 1 < anchors.length ? anchors[i + 1].index : Math.min(html.length, start + 3000));
      const img = /<img\b[^>]*>/i.exec(segment)?.[0] || '';
      const title = unescapeHTML(attr(tag, 'title') || attr(img, 'alt'));
      if (!title) continue;
      const badge = stripTags(/<[^>]*class=["'][^"']*\bbadge\b[^"']*["'][^>]*>([\s\S]{0,80}?)<\/[a-z]+>/i.exec(segment)?.[1] || '');
      const authors = [...new Set([...segment.matchAll(/<a\b[^>]*class=["'][^"']*pornstar-label[^"']*["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)]
        .map(match => stripTags(match[1])).filter(name => name && name.length <= 240))];
      const coverSrc = firstAttr(img, ['data-src', 'src']);
      seen.add(id);
      const item = { id, title: truncate(title, 256), type: 'movie', category: '视频' };
      if (coverSrc && !coverSrc.startsWith('data:')) {
        item.cover = { url: stableImageRef(unescapeHTML(coverSrc)), headers: { Referer: BASE + '/' } };
      }
      if (badge && !/^(?:preview|trailer|sample|预览|預覽)$/i.test(badge)) item.badge = badge;
      if (authors.length) item.tags = authors;
      items.push(item);
    }
    return items;
  }

  function result(html, url, page) {
    let nextUrl = '';
    for (const match of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,40}?)<\/a>/gi)) {
      if (stripTags(match[2]) !== String(page + 1)) continue;
      try {
        const candidate = new URL(unescapeHTML(match[1]), url).href;
        if (Number(new URL(candidate).searchParams.get('page')) === page + 1) { nextUrl = candidate; break; }
      } catch { /* 跳過無效連結 */ }
    }
    const items = cards(html);
    return { items, next: nextUrl ? JSON.stringify({ page: page + 1, url: nextUrl }) : null, total: items.length };
  }

  let directoryCache = null;
  async function categoryDirectory(ctx) {
    if (directoryCache && Date.now() - directoryCache.time < 120000) return directoryCache.rows;
    const values = new Map();
    const collect = (html, base) => {
      for (const match of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,300}?)<\/a>/gi)) {
        let url;
        try { url = new URL(unescapeHTML(match[1]), base); } catch { continue; }
        if (url.origin !== new URL(BASE).origin || url.username || url.password || url.search || url.hash) continue;
        if (/%2f|%5c|%2e|%00/i.test(url.pathname)) continue;
        try { if (/[\x00-\x1f\x7f\\]/.test(decodeURIComponent(url.pathname))) continue; } catch { continue; }
        const label = stripTags(match[2]);
        if (CATEGORY.test(url.pathname) && label && label.length <= 256) { if (!values.has(url.pathname)) values.set(url.pathname, label); }
      }
    };
    const rating = await request(BASE + '/rating', ctx);
    collect(rating.body, rating.url);
    if (!values.size) pluginError(hg, 'PARSE', '分类列表解析失败');
    const rows = [...values].map(([id, label]) => ({ id, label }));
    directoryCache = { time: Date.now(), rows };
    return rows;
  }

  function scriptObject(html, pattern) {
    const match = pattern.exec(html);
    if (!match) return '';
    const start = match.index + match[0].length;
    let depth = 0, quote = '', escaped = false;
    for (let i = start; i < html.length; i++) {
      const c = html[i];
      if (quote) { if (escaped) escaped = false; else if (c === '\\') escaped = true; else if (c === quote) quote = ''; }
      else if (c === '"' || c === "'") quote = c;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) return html.slice(start, i + 1);
    }
    return '';
  }
  function jsonObject(html, pattern) { try { return JSON.parse(scriptObject(html, pattern)); } catch { return null; } }

  function decodeVideoFile(value) {
    if (typeof value !== 'string' || value.length > 65536) return '';
    const map = { 'Ѕ': 'S', 'І': 'I', 'Ј': 'J', 'А': 'A', 'В': 'B', 'Е': 'E', 'К': 'K', 'М': 'M', 'Н': 'H', 'О': 'O', 'Р': 'P', 'С': 'C', 'Х': 'X', ',': '/', '.': '+', '~': '=' };
    try { return atob(value.replace(/[ЅІЈАВЕКМНОРСХ,.~]/g, c => map[c])); } catch { return ''; }
  }
  function decipherXh(value) {
    if (typeof value !== 'string' || value.length > 16384) return '';
    const decode = hex => {
      if (!/^[a-f0-9]{12,}$/i.test(hex) || hex.length % 2) return '';
      const bytes = hex.match(/../g).map(x => parseInt(x, 16));
      const algorithm = bytes[0];
      let state = bytes[1] | bytes[2] << 8 | bytes[3] << 16 | bytes[4] << 24, out = '';
      for (const byte of bytes.slice(5)) {
        let n;
        switch (algorithm) {
          case 1: state = (Math.imul(state, 1664525) + 1013904223) | 0; n = state; break;
          case 2: state ^= state << 13; state ^= state >>> 17; state ^= state << 5; n = state; break;
          case 3:
            state = (state + 0x9e3779b9) | 0; n = state; n ^= n >>> 16;
            n = Math.imul(n, 0x85ebca77); n ^= n >>> 13; n = Math.imul(n, 0xc2b2ae3d); n ^= n >>> 16; break;
          case 4:
            state = (state + 0x6d2b79f5) | 0; n = state << 7 | state >>> 25;
            n = (n + 0x9e3779b9) | 0; n ^= n >>> 11; n = Math.imul(n, 0x27d4eb2d); break;
          case 5: state ^= state << 7; state ^= state >>> 9; state ^= state << 8; state = (state + 0xa5a5a5a5) | 0; n = state; break;
          case 6: state = (Math.imul(state, 0x2c9277b5) + 0xac564b05) | 0; n = (state ^ state >>> 18) >>> (state >>> 27 & 31); break;
          case 7: state = (state + 0x9e3779b9) | 0; n = Math.imul(state ^ state << 5, 0x7feb352d); n ^= n >>> 15; n = Math.imul(n, 0x846ca68b); break;
          default: return '';
        }
        out += String.fromCharCode(byte ^ (n & 255));
      }
      return out;
    };
    if (/^[a-f0-9]+$/i.test(value)) return decode(value);
    try {
      const url = new URL(value), parts = url.pathname.split('/');
      if (/^[a-f0-9]{12,}$/i.test(parts[1])) {
        const path = decode(parts[1]);
        if (!path) return '';
        parts[1] = path; url.pathname = parts.join('/');
      }
      return url.href;
    } catch { return ''; }
  }
  function literalFields(block) {
    const fields = {};
    let depth = 0;
    const readString = (start, quote) => {
      let value = '', i = start;
      for (; i < block.length; i++) {
        const c = block[i];
        if (c === quote) return { text: value, end: i };
        if (c !== '\\') { value += c; continue; }
        const next = block[++i];
        if (next === 'u' && /^[a-f0-9]{4}$/i.test(block.slice(i + 1, i + 5))) { value += String.fromCharCode(parseInt(block.slice(i + 1, i + 5), 16)); i += 4; }
        else if (next === 'x' && /^[a-f0-9]{2}$/i.test(block.slice(i + 1, i + 3))) { value += String.fromCharCode(parseInt(block.slice(i + 1, i + 3), 16)); i += 2; }
        else value += ({ n: '\n', r: '\r', t: '\t' }[next] || next || '');
      }
      return { text: '', end: i };
    };
    for (let i = 0; i < block.length; i++) {
      const c = block[i];
      if (c === '{') { depth++; continue; }
      if (c === '}') { depth--; continue; }
      if (depth === 1) {
        const match = /^\s*(?:([A-Za-z_]\w*)|["']([A-Za-z_]\w*)["'])\s*:\s*(["'])/.exec(block.slice(i));
        if (match) {
          const value = readString(i + match[0].length, match[3]);
          fields[match[1] || match[2]] = value.text; i = value.end; continue;
        }
      }
      if (c === '"' || c === "'") i = readString(i + 1, c).end;
    }
    return fields;
  }

  function responseHeader(response, name) {
    return Object.entries(response.headers || {}).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1] || '';
  }
  function upstreamUrl(value, domains, base, upgrade = false) {
    if (typeof value !== 'string' || value.length > 16384 || /[\x00-\x20\x7f\\]/.test(value)) return null;
    try {
      const url = new URL(value, base);
      if (upgrade && url.protocol === 'http:') url.protocol = 'https:';
      if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash) return null;
      if (domains && !domains.some(d => url.hostname === d || url.hostname.endsWith('.' + d))) return null;
      return url.href;
    } catch { return null; }
  }
  async function upstreamPage(url, domains, ctx) {
    const seen = new Set();
    for (let hop = 0; hop < 5; hop++) {
      url = upstreamUrl(url, domains);
      if (!url || seen.has(url)) pluginError(hg, 'BLOCKED', '播放器地址无效');
      seen.add(url);
      const response = await rawFetch(url, ctx, { redirect: 'manual' });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        url = upstreamUrl(responseHeader(response, 'location'), null, url);
        continue;
      }
      if (response.status === 404 || response.status === 410) pluginError(hg, 'NOT_FOUND', '影片不存在');
      if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', '成人视频请求失败', { details: { status: response.status } });
      const body = text(response.data);
      if (body.length > 4 * 1024 * 1024) pluginError(hg, 'PARSE', '影片页面过大');
      return { body, url };
    }
    pluginError(hg, 'BLOCKED', '播放器地址无效');
  }
  async function head(url, headers, ctx) {
    cancelled(hg, ctx);
    return hg.http.fetch({ url, method: 'HEAD', headers: { 'User-Agent': UA, ...headers }, redirect: 'manual', responseType: 'text', signal: ctx && ctx.signal, timeoutMs: 20000, maxBytes: 1024 * 1024, retry: 0 });
  }
  async function resolveUpstreamMedia(value, headers, ctx) {
    let url = upstreamUrl(value, null), seen = new Set();
    if (!url) return null;
    for (let hop = 0; hop < 5; hop++) {
      if (seen.has(url)) pluginError(hg, 'BLOCKED', '播放器地址无效');
      seen.add(url);
      const response = await head(url, headers, ctx);
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        url = upstreamUrl(responseHeader(response, 'location'), null, url, true);
        if (!url) pluginError(hg, 'BLOCKED', '播放器地址无效');
        continue;
      }
      if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', '成人视频请求失败', { details: { status: response.status } });
      const type = responseHeader(response, 'content-type').split(';')[0].trim().toLowerCase();
      if (['application/vnd.apple.mpegurl', 'application/x-mpegurl', 'audio/mpegurl', 'audio/x-mpegurl'].includes(type)) return { url, format: 'hls' };
      if (type === 'video/mp4') return { url, format: 'mp4' };
      return null;
    }
    pluginError(hg, 'BLOCKED', '播放器地址无效');
  }
  async function upstreamVariants(candidates, headers, ctx) {
    const out = [], seen = new Set();
    let failure;
    for (const entry of candidates.slice(0, 8)) {
      if (seen.has(entry.url)) continue;
      seen.add(entry.url);
      try {
        const media = await resolveUpstreamMedia(entry.url, headers, ctx);
        if (media && !out.some(x => x.url === media.url)) {
          const master = media.format === 'hls' && entry.format !== 'hls';
          out.push({ ...entry, ...media, ...(master ? { quality: 0, label: 'HLS' } : {}), headers });
        }
      } catch (error) {
        if (!['UPSTREAM_ERROR', 'NETWORK', 'TIMEOUT', 'NOT_FOUND'].includes(error.code)) throw error;
        failure ||= error;
      }
    }
    if (!out.length && failure) throw failure;
    return out;
  }

  async function videoFileVariants(base, id, encoded, ctx) {
    let data;
    if (encoded) {
      try { data = JSON.parse(decodeVideoFile(encoded)); } catch { pluginError(hg, 'PARSE', '成人视频详情解析失败'); }
    } else {
      const response = await upstreamPage(base + '/api/videofile.php?video_id=' + encodeURIComponent(id) + '&lifetime=8640000', [new URL(base).hostname], ctx);
      try { data = JSON.parse(response.body); } catch { pluginError(hg, 'PARSE', '成人视频详情解析失败'); }
    }
    if (!Array.isArray(data)) pluginError(hg, 'PARSE', '成人视频详情解析失败');
    const candidates = [];
    for (const entry of data.slice(0, 16)) {
      const url = publicUrl(decodeVideoFile(entry && entry.video_url), base);
      const format = Array.isArray(entry && entry.format) ? entry.format[0] : text(entry && entry.format);
      if (!url || !['.mp4', '_hq.mp4', '_sd.mp4', '_lq.mp4'].includes(format)) continue;
      const rank = format === '_hq.mp4' ? 3 : format === '.mp4' ? 2 : 1;
      candidates.push({ url: url.href, quality: 0, rank, label: format === '_hq.mp4' ? '高清' : format === '.mp4' ? 'MP4' : '标清' });
    }
    candidates.sort((a, b) => b.rank - a.rank);
    return upstreamVariants(candidates.map(({ rank, ...entry }) => entry), { Referer: base + '/' }, ctx);
  }

  async function xhVariants(page, pageDomains, ctx) {
    let data = jsonObject(page.body, /window\.initials\s*=\s*(?=\{)/);
    if (!(data && data.xplayerSettings && data.xplayerSettings.sources)) {
      const canonical = upstreamUrl(data && data.sharingComponent && data.sharingComponent.shareLink, pageDomains);
      if (canonical && /^\/videos\/[^/]+$/.test(new URL(canonical).pathname)) {
        page = await upstreamPage(canonical, pageDomains, ctx);
        data = jsonObject(page.body, /window\.initials\s*=\s*(?=\{)/);
      }
    }
    const sources = data && data.xplayerSettings ? data.xplayerSettings.sources : null;
    const out = [];
    const add = (value, quality, format) => {
      const url = publicUrl(decipherXh(value));
      if (url && !out.some(x => x.url === url.href)) out.push({ url: url.href, quality, format, label: quality ? quality + 'P' : format.toUpperCase() });
    };
    for (const entry of Array.isArray(sources && sources.standard && sources.standard.h264) ? sources.standard.h264 : []) {
      const quality = parseInt(entry.quality, 10) || 0;
      add(entry.url, quality, /\.m3u8(?:[/?]|$)/.test(decipherXh(entry.url)) ? 'hls' : 'mp4');
      add(entry.fallback, quality, /\.m3u8(?:[/?]|$)/.test(decipherXh(entry.fallback)) ? 'hls' : 'mp4');
    }
    if (sources && sources.hls && sources.hls.url) add(sources.hls.url, 0, 'hls');
    const hls = out.filter(x => x.format === 'hls');
    return upstreamVariants(hls.length ? hls : out, {}, ctx);
  }

  function upstreamProfile(url) {
    const host = new URL(url).hostname;
    const profiles = [
      { kind: 'xh', pages: ['xh.partners', 'xh.video', 'xhamster.com', 'xhsocial.com'] },
      { kind: 'file', pages: ['abxxx.tube', 'abxxx.com'], base: 'https://abxxx.com' },
      { kind: 'file', pages: ['vid-xm.com', 'xmilf.com'], base: 'https://xmilf.com' },
      { kind: 'file', pages: ['videotxxx.com', 'txxx.me'], base: 'https://txxx.me' },
      { kind: 'file', pages: ['videopornl.com', 'pornl.com'], base: 'https://pornl.com' },
      { kind: 'porntop', pages: ['vid-pt.com', 'porntop.com'], base: 'https://porntop.com' },
      ...[
        ['xozilla.xxx'], ['pornid.xxx', 'avideos.xxx'], ['theyarehuge.com'], ['inxxx.com'],
        ['dafreeporn.com'], ['xhand.net'], ['amateur8.com'], ['maturetubehere.com'], ['sortporn.com'], ['lesbian8.com']
      ].map(pages => ({ kind: 'kvs', pages })),
      { kind: 'html', pages: ['pornone.com'] },
      { kind: 'html', pages: ['ok.xxx'] }
    ];
    return profiles.find(p => p.pages.some(d => host === d || host.endsWith('.' + d))) || null;
  }

  async function indexedVariants(url, profile, ctx) {
    if (profile.kind === 'file') {
      const id = /^\/(?:videos?|embed)\/(\d+)(?:\/|$)/.exec(new URL(url).pathname)?.[1];
      if (!id) pluginError(hg, 'UNSUPPORTED', '此影片暂无可用播放地址');
      return videoFileVariants(profile.base, id, '', ctx);
    }
    const page = await upstreamPage(url, profile.pages, ctx);
    if (profile.kind === 'xh') return xhVariants(page, profile.pages, ctx);
    if (profile.kind === 'porntop') {
      const encoded = /window\.initPlayer\([\s\S]*?\}\}\},\s*'([^']+)'/.exec(page.body)?.[1];
      if (!encoded) pluginError(hg, 'PARSE', '成人视频详情解析失败');
      return videoFileVariants(profile.base, '', encoded, ctx);
    }
    const candidates = [];
    if (profile.kind === 'kvs') {
      const pattern = /\bvar\s+flashvars(?:_\d+)?\s*=\s*(?=\{)/g;
      let match;
      while ((match = pattern.exec(page.body))) {
        const fields = literalFields(scriptObject(page.body.slice(match.index), /\bvar\s+flashvars(?:_\d+)?\s*=\s*(?=\{)/));
        for (const key of Object.keys(fields).filter(k => /^video_(?:alt_)?url\d*$/.test(k))) {
          if (fields[key + '_redirect'] === '1') continue;
          const media = upstreamUrl(fields[key], profile.pages, page.url);
          if (!media || !new URL(media).pathname.startsWith('/get_file/')) continue;
          const quality = parseInt(fields[key + '_text'], 10) || 0;
          const old = candidates.find(x => x.url === media);
          if (old) { old.quality = quality || old.quality; old.label = old.quality ? old.quality + 'P' : 'MP4'; }
          else candidates.push({ url: media, quality, label: quality ? quality + 'P' : 'MP4' });
        }
      }
    } else {
      for (const match of page.body.matchAll(/<video\b[\s\S]{0,20000}?<\/video>/gi)) {
        for (const source of match[0].matchAll(/<source\b[^>]*>/gi)) {
          const media = publicUrl(attr(source[0], 'src'), page.url);
          if (!media || /preview/i.test(media.pathname)) continue;
          const quality = parseInt(attr(source[0], 'label'), 10) || 0;
          candidates.push({ url: media.href, quality, label: quality ? quality + 'P' : 'MP4' });
        }
      }
    }
    const headers = { Referer: profile.kind === 'kvs' || new URL(page.url).hostname === 'ok.xxx' ? new URL(page.url).origin + '/' : BASE + '/' };
    return upstreamVariants(candidates, headers, ctx);
  }

  async function epornerVariants(url, ctx) {
    const host = new URL(url).hostname;
    const match = /^(?:www\.)?eporner\.com$/.test(host) && /^\/video-([A-Za-z0-9]{1,32})(?:\/|$)/.exec(new URL(url).pathname);
    if (!match) pluginError(hg, 'UNSUPPORTED', '此影片暂无可用播放地址');
    const videoId = match[1], base = 'https://www.eporner.com';
    const get = async (target, params) => {
      const u = new URL(target);
      for (const [k, v] of Object.entries(params || {})) u.searchParams.set(k, String(v));
      const response = await rawFetch(u.href, ctx, { redirect: 'manual' });
      if (response.status === 404) pluginError(hg, 'NOT_FOUND', '影片不存在');
      if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', '成人视频请求失败', { details: { status: response.status } });
      return text(response.data);
    };
    let data = null;
    try { data = JSON.parse(await get(base + '/api/v2/video/id/', { id: videoId, format: 'json' })); } catch { data = null; }
    const video = (data && data.video) || data || {};
    let hash = String(video.hash || '');
    if (!/^[a-f0-9]{32}$/i.test(hash)) {
      let pageUrl = url;
      try {
        const canonical = new URL(video.url);
        if (canonical.origin === base && !canonical.search && !canonical.hash && canonical.pathname.startsWith('/video-' + videoId + '/')) pageUrl = canonical.href;
      } catch { /* 保持原地址 */ }
      hash = /EP\.video\.player\.hash\s*=\s*['"]([a-f0-9]{32})['"]/i.exec(await get(pageUrl))?.[1] || '';
    }
    if (!hash) pluginError(hg, 'UNSUPPORTED', '此影片暂无可用播放地址');
    let transformed = '';
    for (let i = 0; i < 32; i += 8) transformed += parseInt(hash.slice(i, i + 8), 16).toString(36);
    let media = null;
    try { media = JSON.parse(await get(base + '/xhr/video/' + videoId, { hash: transformed, device: 'generic', domain: 'www.eporner.com', fallback: 'false' })); } catch { media = null; }
    const out = [];
    for (const [label, entry] of Object.entries((media && media.sources && media.sources.mp4) || {})) {
      let u;
      try { u = new URL(typeof entry === 'string' ? entry : entry && entry.src); } catch { continue; }
      if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash || !(u.hostname === 'eporner.com' || u.hostname.endsWith('.eporner.com')) || out.some(x => x.url === u.href)) continue;
      const quality = Number(label.replace(/\D/g, '')) || 0;
      out.push({ url: u.href, format: 'mp4', quality, label: quality ? quality + 'P' : 'MP4' });
    }
    out.sort((a, b) => b.quality - a.quality);
    if (!out.length) pluginError(hg, 'UNSUPPORTED', '此影片暂无可用播放地址');
    return out;
  }

  return {
    catalog: {
      async getCategories() {
        return [{ id: 'all', label: '全部' }];
      },
      async getFilters({ categoryId }, ctx) {
        if (text(categoryId) && text(categoryId) !== 'all') pluginError(hg, 'INVALID_ARGUMENT', '未知分类');
        const rows = await categoryDirectory(ctx);
        return { filters: [{ id: 'category', label: '分类', multiple: false, options: [{ id: '', label: '全部' }, ...rows] }], sorts: [] };
      },
      async list({ categoryId, filters, cursor }, ctx) {
        if (text(categoryId) && text(categoryId) !== 'all') pluginError(hg, 'INVALID_ARGUMENT', '未知分类');
        const state = cursor ? JSON.parse(cursor) : { page: 1 };
        const category = text(filters && filters.category);
        if (category && !CATEGORY.test(category)) pluginError(hg, 'INVALID_ARGUMENT', '筛选参数无效');
        const url = state.url || (category ? new URL(category, BASE).href : BASE + '/rating');
        const response = await request(url, ctx);
        return result(response.body, response.url, state.page);
      }
    },
    search: {
      async search({ query, cursor }, ctx) {
        const keyword = truncate(query, 80).trim();
        const state = cursor ? JSON.parse(cursor) : { page: 1 };
        if (!keyword) return { items: [], next: null, total: 0 };
        if (state.url) {
          const response = await request(state.url, ctx);
          return result(response.body, response.url, state.page);
        }
        const home = await request(BASE + '/', ctx);
        let action = '';
        for (const form of home.body.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/gi)) {
          if (!/name=["']search_query\[query\]["']/.test(form[0])) continue;
          action = attr(/<form\b[^>]*>/i.exec(form[0])[0], 'action');
          break;
        }
        if (!action) pluginError(hg, 'PARSE', '站点搜索表单无效');
        const response = await request(new URL(unescapeHTML(action), home.url).href, ctx, { form: { 'search_query[query]': keyword } });
        return result(response.body, response.url, 1);
      }
    },
    media: {
      async getDetail({ id }, ctx) {
        const url = externalUrl(id);
        if (!url || url !== text(id)) pluginError(hg, 'NOT_FOUND', '影片编号无效');
        let title = url;
        try { title = new URL(url).hostname; } catch { /* 保留原地址 */ }
        return {
          id: url, title, type: 'movie', category: '视频', tags: [],
          playlists: [{ id: 'main', label: '正片', episodes: [{ id: url, index: 1, title: '正片' }] }],
          episodeCount: 1
        };
      },
      async resolvePlayback({ episodeId }, ctx) {
        const url = externalUrl(episodeId);
        if (!url || url !== text(episodeId)) pluginError(hg, 'NOT_FOUND', '影片编号无效');
        const parsed = new URL(url);
        parsed.protocol = 'https:';
        const targetUrl = parsed.href;
        let variants;
        if (/^(?:www\.)?eporner\.com$/.test(parsed.hostname)) variants = await epornerVariants(targetUrl, ctx);
        else {
          const profile = upstreamProfile(targetUrl);
          if (!profile) pluginError(hg, 'UNSUPPORTED', '此影片暂无可用播放地址');
          variants = await indexedVariants(targetUrl, profile, ctx);
        }
        if (!variants.length) pluginError(hg, 'PARSE', '此影片暂无可用播放地址');
        variants.sort((a, b) => (b.quality || 0) - (a.quality || 0));
        const streams = variants.map(entry => ({
          url: entry.url, kind: 'media',
          format: entry.format === 'hls' ? 'hls' : 'progressive',
          label: entry.label, header: undefined,
          ...(entry.quality ? { height: entry.quality } : {}),
          headers: entry.headers
        }));
        return { streams, expiresAt: Date.now() + 3600000 };
      },
      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (!/(^|\.)ixxx\.com$/i.test(parsed.hostname)) return null;
          const id = target(url);
          return id ? { mediaId: id } : null;
        } catch { return null; }
      }
    }
  };
}
