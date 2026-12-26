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
  updateUrl: 'https://raw.githubusercontent.com/davncl-star/hghub-hongguo-plugins/main/dist/av123.js',
  id: 'zhenguojian.av123',
  name: '123AV',
  version: '0.6.22',
  protocol: 1,
  kind: 'source',
  description: '123AV JAV 站源：熱門、最新、搜尋、分類與 HLS 播放',
  homepage: 'https://123av.com',
  defaultHeaders: { Referer: 'https://123av.com/' },
  timeouts: { read: 30, playback: 60 },
  linkDomains: ['123av.com', 'www.123av.com'],
  network: { mode: 'browser', origin: 'https://123av.com', vpnHint: true },
  settings: [{ key: 'quality', type: 'select', label: '默認清晰度', default: '1080',
    options: [{ value: '1080', label: '1080P' }, { value: '720', label: '720P' }, { value: '480', label: '480P' }] }]
};

const BASE = 'https://123av.com';
const MEDIA = 'https://sadie-shop.site';
const LOCALE = '/cn';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
const SLUG = /^[a-z0-9][a-z0-9-]{1,160}$/;
const TOKEN = /^[A-Za-z0-9_-]{4,64}$/;
const CATEGORY = /^\/cn\/(?:genres|actresses|makers|series|tags)\/[a-zA-Z0-9_%+-]+$/;
const COLLECTION = /^\/cn\/(?:hot|new|recent|all|censored|uncensored|uncensored-leaked)$/;

function text(value) { return value == null ? '' : String(value).trim(); }
function unescapeHTML(value) {
  return text(value).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code) || 0));
}
function stripTags(value) { return unescapeHTML(text(value).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim(); }
function truncate(value, limit) { const chars = [...text(value)]; return chars.length > limit ? chars.slice(0, limit).join('') : chars.join(''); }
function attr(tag, name) {
  const match = new RegExp('\\b' + name + '\\s*=\\s*(["\'])([\\s\\S]*?)\\1', 'i').exec(tag);
  return match ? match[2] : '';
}
function firstAttr(tag, names) { for (const name of names) { const value = attr(tag, name); if (value) return value; } return ''; }
function pluginError(hg, code, message, options) { throw new hg.PluginError(code, message, options); }
function cancelled(hg, ctx) { if (ctx && ctx.signal && ctx.signal.aborted) pluginError(hg, 'CANCELLED', '操作已取消'); }
function mediaID(slug) { return 'av123:' + slug; }
function parseMediaID(id) {
  const match = /^av123:([a-z0-9][a-z0-9-]{1,160})(?::([1-9][0-9]?))?$/.exec(text(id));
  return match ? { slug: match[1], part: Number(match[2] || 1) } : null;
}
function publicURL(value, pattern) {
  try {
    const url = new URL(text(value));
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    if (pattern && !pattern.test(url.pathname)) return null;
    return url;
  } catch { return null; }
}
function withPage(path, page) {
  if (page <= 1) return path;
  return path + (path.includes('?') ? '&' : '?') + 'page=' + page;
}
function cover(value) {
  const url = text(value);
  return /^https?:\/\//i.test(url) ? { url: stableImageRef(url), headers: { Referer: BASE + '/' } } : undefined;
}
function identity(slug, labels) {
  const editions = [], raw = slug + ' ' + text(labels);
  if (/uncensored-leak|无码流出|無碼流出/i.test(raw)) editions.push('无码流出');
  else if (/uncensored|无码|無碼/i.test(raw)) editions.push('无码');
  if (/chinese-subtitle|中文字幕/i.test(raw)) editions.push('中文字幕');
  if (/english-subtitle|英文字幕/i.test(raw)) editions.push('英文字幕');
  const code = slug.replace(/(?:-(?:uncensored-leaked|uncensored-leak|uncensored|chinese-subtitle|english-subtitle))+$/i, '');
  return { workCode: /^[a-z]{2,12}-\d{2,8}$/i.test(code) ? code.toUpperCase() : '', editions };
}

function cardWindows(html) {
  return html.split(/<div[^>]*class=["'][^"']*\bcard\b(?![-\w])[^"']*["'][^>]*>/i).slice(1).map(part => part.slice(0, 6000));
}
function parseCards(html) {
  const out = [], seen = new Set();
  for (const block of cardWindows(html)) {
    const href = /<a[^>]+class=["'][^"']*card__cover[^"']*["'][^>]*href=["']([^"']+)["']/i.exec(block)?.[1]
      || /<a[^>]+href=["']([^"']*\/cn\/v\/[^"']+)["']/i.exec(block)?.[1] || '';
    const match = /^(?:https?:\/\/123av\.com)?\/cn\/v\/([a-z0-9][a-z0-9-]{1,160})(?:[?#]|$)/i.exec(href);
    const img = /<img[^>]*>/i.exec(block)?.[0] || '';
    const image = firstAttr(img, ['data-src', 'src']);
    const title = stripTags(
      /<a[^>]*class=["'][^"']*card__link[^"']*["'][^>]*>([\s\S]{1,500}?)<\/a>/i.exec(block)?.[1]
      || /<h3[^>]*>([\s\S]{1,500}?)<\/h3>/i.exec(block)?.[1] || '');
    if (!match || !title || !/^https?:\/\//i.test(image) || seen.has(match[1])) continue;
    seen.add(match[1]);
    const identityLine = identity(match[1], stripTags(block.slice(0, 2000)));
    const item = { id: mediaID(match[1]), title: truncate(title, 256), type: 'movie', category: '视频', cover: cover(image) };
    if (identityLine.workCode) item.tags = [identityLine.workCode];
    out.push(item);
  }
  return out;
}
function lastPage(html) {
  let max = 1;
  for (const match of html.matchAll(/[?&]page=(\d+)/g)) {
    const page = Number(match[1]);
    if (page > max && page < 100000) max = page;
  }
  const total = /<span[^>]*class=["'][^"']*pager__total[^"']*["'][^>]*>[\s\S]{0,40}?\/\s*([\d,]+)/i.exec(html)?.[1];
  if (total) {
    const pages = Number(total.replace(/,/g, ''));
    if (Number.isFinite(pages) && pages > max && pages < 100000) max = pages;
  }
  return max;
}
function categoryDirectory(html) {
  const out = [], seen = new Set();
  for (const match of html.matchAll(/<a[^>]+href=["'](?:https?:\/\/123av\.com)?(\/cn\/genres\/[a-zA-Z0-9_%+-]+)["'][^>]*>([\s\S]{1,300}?)<\/a>/gi)) {
    const path = match[1];
    const label = stripTags(match[2]).replace(/\s*\(?[\d,]+(?:\.\d+[KMW])?\)?\s*$/, '').trim();
    if (!label || label.length > 80 || seen.has(path)) continue;
    seen.add(path);
    out.push({ id: path, label: truncate(label, 60) });
    if (out.length >= 499) break;
  }
  return out;
}
function parsePlayer(html) {
  const tag = /<div[^>]*class=["'][^"']*\bwatch__main\b(?![-\w])[^"']*["'][^>]*>/i.exec(html)?.[0] || '';
  const xdata = attr(tag, 'x-data');
  const literal = /JSON\.parse\('([\s\S]*?)'\)/.exec(xdata)?.[1];
  let parsed = [];
  if (literal) {
    for (const candidate of [literal, literal.replace(/"/g, '\\"')]) {
      try {
        const stage = JSON.parse('"' + candidate + '"');
        const value = JSON.parse(stage);
        if (Array.isArray(value)) { parsed = value; break; }
      } catch {}
    }
  }
  return parsed.map((ep, index) => ({
    number: Number(ep && ep.number) || index + 1,
    name: text(ep && ep.name),
    url: text(ep && ep.url)
  })).filter(ep => /^https:\/\/sadie-shop\.site\/e\//i.test(ep.url));
}
function posterOf(url) {
  try {
    const parsed = new URL(url);
    const poster = publicURL(parsed.searchParams.get('poster'));
    return poster ? poster.href : '';
  } catch { return ''; }
}
function pickVariant(manifest, masterURL, maxHeight) {
  const lines = text(manifest).split(/\r?\n/);
  const variants = [];
  for (let index = 0; index < lines.length; index++) {
    const header = /^#EXT-X-STREAM-INF:(.*)$/i.exec(lines[index].trim());
    if (!header) continue;
    const resolution = /(?:^|,)\s*RESOLUTION=(\d+)x(\d+)/i.exec(header[1]);
    let uri = '';
    for (let next = index + 1; next < lines.length; next++) {
      const line = lines[next].trim();
      if (!line || line.startsWith('#')) continue;
      uri = line;
      break;
    }
    if (!uri) continue;
    let url = null;
    try { url = publicURL(new URL(uri, masterURL).href, /\.m3u8$/i); } catch { url = null; }
    if (url) variants.push({ url: url.href, height: resolution ? Number(resolution[2]) : 0 });
  }
  const usable = variants.filter(variant => variant.height > 0);
  if (!usable.length) return { url: masterURL, height: null, label: 'HLS' };
  const within = usable.filter(variant => variant.height <= maxHeight);
  const picked = (within.length ? within : usable).sort((a, b) => b.height - a.height)[0];
  return { url: picked.url, height: picked.height, label: 'HLS ' + picked.height + 'P' };
}

export default function createPlugin(hg) {
  function preferredQuality() {
    const requested = Number(hg.settings && hg.settings.get && hg.settings.get('quality'));
    return [480, 720, 1080].includes(requested) ? requested : 1080;
  }
  async function fetchText(url, ctx, options) {
    cancelled(hg, ctx);
    const request = {
      url, method: (options && options.method) || 'GET', headers: (options && options.headers) || {}, responseType: 'text',
      signal: ctx && ctx.signal, timeoutMs: (options && options.timeoutMs) || (/^https:\/\/123av\.com\//.test(url) ? 28000 : 20000),
      maxBytes: (options && options.maxBytes) || 4 * 1024 * 1024, retry: 1, credentials: 'omit'
    };
    const response = await hg.http.fetch(request);
    if (!response.ok) {
      if (response.status === 404) pluginError(hg, 'NOT_FOUND', '内容不存在', { details: { status: 404 } });
      if (response.status === 429) pluginError(hg, 'RATE_LIMITED', '请求过于频繁', { details: { status: 429 } });
      if (response.status === 403) pluginError(hg, 'INTERACTION_REQUIRED', '上游要求人机验证', { details: { status: 403 } });
      pluginError(hg, 'UPSTREAM_ERROR', '123AV 请求失败', { details: { status: response.status } });
    }
    return response;
  }
  async function getPage(path, ctx) {
    const response = await fetchText(BASE + path, ctx, { headers: { Referer: BASE + '/', 'User-Agent': UA } });
    const html = text(response.data);
    if (!html) pluginError(hg, 'UPSTREAM_CHANGED', '123AV 返回空页面');
    return html;
  }
  async function listing(path, ctx, page) {
    const current = Math.max(1, Math.floor(Number(page) || 1));
    const html = await getPage(withPage(path, current), ctx);
    return { items: parseCards(html), page: current, totalPages: lastPage(html) };
  }
  function pageResult(result, cursorState) {
    return { items: result.items, next: result.page < result.totalPages
      ? JSON.stringify({ page: result.page + 1, ...cursorState }) : null, total: result.items.length };
  }
  function readCursor(cursor, fallback) {
    if (!cursor) return fallback;
    try { const state = JSON.parse(cursor); return Number.isInteger(state.page) && state.page > 0 ? state : fallback; }
    catch { pluginError(hg, 'INVALID_ARGUMENT', '分页游标无效'); }
  }
  const ROUTES = { hot: LOCALE + '/hot', new: LOCALE + '/new', recent: LOCALE + '/recent' };
  const TITLES = { hot: '熱門', new: '最新', recent: '最近更新' };

  return {
    home: {
      async getSections(params, ctx) {
        const sections = [];
        for (const key of ['hot', 'new', 'recent']) {
          try {
            const result = await listing(ROUTES[key], ctx, 1);
            if (result.items.length) sections.push({ id: key, title: TITLES[key], layout: 'row', imageAspect: 'landscape', more: true, items: result.items.slice(0, 12) });
          } catch (error) { if (error && error.code === 'CANCELLED') throw error; }
        }
        return { items: sections, next: null };
      },
      async listSection({ sectionId, cursor }, ctx) {
        if (!ROUTES[sectionId]) pluginError(hg, 'INVALID_ARGUMENT', '未知分区');
        const state = readCursor(cursor, { page: 1 });
        return pageResult(await listing(ROUTES[sectionId], ctx, state.page), { sectionId });
      }
    },
    catalog: {
      async getCategories(ctx) {
        const html = await getPage(LOCALE + '/genres', ctx);
        const categories = categoryDirectory(html);
        return categories.length ? categories : [{ id: ROUTES.hot, label: '熱門' }];
      },
      async list({ categoryId, cursor }, ctx) {
        const state = readCursor(cursor, { page: 1 });
        const category = text(categoryId);
        const path = CATEGORY.test(category) || COLLECTION.test(category) ? category : ROUTES.hot;
        return pageResult(await listing(path, ctx, state.page), { categoryId: category });
      }
    },
    search: {
      async search({ query, cursor }, ctx) {
        const keyword = truncate(query, 80).trim();
        if (!keyword) return { items: [], next: null, total: 0 };
        const state = readCursor(cursor, { page: 1 });
        const result = await listing(LOCALE + '/search?keyword=' + encodeURIComponent(keyword), ctx, state.page);
        return pageResult(result, { query: keyword });
      }
    },
    media: {
      async getDetail({ id }, ctx) {
        const parsed = parseMediaID(id);
        if (!parsed || !SLUG.test(parsed.slug)) pluginError(hg, 'INVALID_ARGUMENT', '123AV ID 无效');
        const html = await getPage(LOCALE + '/v/' + parsed.slug, ctx);
        const title = stripTags(/<h1[^>]*class=["'][^"']*watch__title[^"']*["'][^>]*>([\s\S]{1,800}?)<\/h1>/i.exec(html)?.[1] || '');
        if (!title) pluginError(hg, 'NOT_FOUND', '影片不存在');
        const episodes = parsePlayer(html);
        const infoArea = /<dl[^>]*class=["'][^"']*watch__info[^"']*["'][^>]*>([\s\S]{0,60000}?)<\/dl>/i.exec(html)?.[1] || html.slice(0, 60000);
        const chips = [], seen = new Set();
        for (const match of infoArea.matchAll(/<a[^>]+class=["'][^"']*chip[^"']*["'][^>]*>([\s\S]{1,300}?)<\/a>/gi)) {
          const name = stripTags(match[1]);
          if (!name || seen.has(name)) continue;
          seen.add(name);
          chips.push(name);
          if (chips.length >= 32) break;
        }
        const variants = [];
        for (const match of html.matchAll(/<a[^>]*class=["'][^"']*watch__version[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]{1,200}?)<\/a>/gi)) {
          const label = stripTags(match[2]);
          if (label && !variants.includes(label)) variants.push(label);
        }
        const identityLine = identity(parsed.slug, chips.join(' ') + ' ' + variants.join(' '));
        const description = stripTags(/<p[^>]*class=["'][^"']*watch__desc-text[^"']*["'][^>]*>([\s\S]{1,5000}?)<\/p>/i.exec(html)?.[1] || '');
        const playlistEpisodes = episodes.map((episode, index) => ({
          id: mediaID(parsed.slug) + ':' + (index + 1),
          index: index + 1,
          title: episodes.length > 1 ? '線路 ' + (episode.name || episode.number) : '正片'
        }));
        if (!playlistEpisodes.length) playlistEpisodes.push({ id: mediaID(parsed.slug) + ':1', index: 1, title: '正片' });
        return {
          id: mediaID(parsed.slug), title: truncate(title, 256), type: 'movie', category: '视频',
          cover: cover(posterOf(episodes[0] && episodes[0].url)),
          tags: [...new Set([...identityLine.editions, ...chips, ...variants])].slice(0, 32),
          description: truncate(description, 1000),
          playlists: [{ id: 'main', label: '播放', episodes: playlistEpisodes }],
          episodeCount: playlistEpisodes.length
        };
      },
      async resolvePlayback({ episodeId }, ctx) {
        const parsed = parseMediaID(episodeId);
        if (!parsed || !SLUG.test(parsed.slug)) pluginError(hg, 'INVALID_ARGUMENT', '123AV 分集 ID 无效');
        const html = await getPage(LOCALE + '/v/' + parsed.slug, ctx);
        const episodes = parsePlayer(html);
        const episode = episodes[parsed.part - 1];
        if (!episode) pluginError(hg, 'NOT_FOUND', '播放線路不存在');
        const token = /^https:\/\/sadie-shop\.site\/e\/([A-Za-z0-9_-]{4,64})(?:[?#]|$)/i.exec(episode.url)?.[1];
        if (!token || !TOKEN.test(token)) pluginError(hg, 'UPSTREAM_CHANGED', '播放線路格式已變更');
        const referer = MEDIA + '/e/' + token;
        const headers = { Referer: referer, Origin: MEDIA, 'User-Agent': UA };
        const response = await fetchText(MEDIA + '/stream?id=' + encodeURIComponent(token), ctx, {
          headers, timeoutMs: 20000, maxBytes: 1024 * 1024
        });
        let payload = null;
        try { payload = JSON.parse(text(response.data)); } catch { payload = null; }
        const stream = payload && payload.media && payload.media.stream;
        const url = publicURL(stream, /\.m3u8$/i);
        if (!url) pluginError(hg, 'UNSUPPORTED', '此影片沒有可用的 HLS 線路');
        let chosen = { url: url.href, height: null, label: 'HLS' };
        try {
          const manifest = await fetchText(url.href, ctx, { headers, timeoutMs: 20000, maxBytes: 2 * 1024 * 1024 });
          chosen = pickVariant(text(manifest.data), url.href, preferredQuality());
        } catch (error) {
          if (error && error.code === 'CANCELLED') throw error;
        }
        const streamInfo = { url: chosen.url, kind: 'media', format: 'hls', label: chosen.label, headers };
        if (chosen.height) streamInfo.height = chosen.height;
        return { streams: [streamInfo], expiresAt: Date.now() + 3600000 };
      },
      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (!/^(?:www\.)?123av\.com$/.test(parsed.hostname)) return null;
          const match = /^\/[a-z]{2}\/v\/([a-z0-9][a-z0-9-]{1,160})\/?$/i.exec(parsed.pathname);
          return match ? { mediaId: mediaID(match[1]) } : null;
        } catch { return null; }
      }
    }
  };
}
