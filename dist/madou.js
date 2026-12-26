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
  updateUrl: 'https://raw.githubusercontent.com/davncl-star/hghub-hongguo-plugins/main/dist/madou.js',
  id: 'zhenguojian.madou',
  name: '麻豆社',
  version: '0.6.22',
  protocol: 1,
  description: '麻豆社：分类、搜索、详情与 HLS 播放。',
  author: 'CoderL98/hghub-plugins (adapted)',
  kind: 'source',
  mature: true,
  linkDomains: ['madou.club'],
  defaultHeaders: {
    Referer: 'https://madou.club/',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  },
  timeouts: { read: 20, playback: 30 },
  homepage: 'https://github.com/CoderL98/hghub-plugins',
};

const SITE = 'https://madou.club';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

export default function (hg) {
  function origin() {
    const cur = hg.endpoint && hg.endpoint.current;
    if (cur && typeof cur.url === 'string' && cur.url) return cur.url.replace(/\/$/, '');
    return SITE;
  }

  function headers() {
    return { 'User-Agent': UA, Referer: origin() + '/' };
  }

  function fail(code, message, extra) {
    throw new hg.PluginError(code, message, extra);
  }

  async function fetchHtml(url, ctx) {
    const res = await hg.http.fetch({
      url,
      headers: headers(),
      responseType: 'text',
      timeoutMs: 15000,
      retry: 1,
      maxBytes: 8 * 1024 * 1024,
      signal: ctx && ctx.signal,
      credentials: 'omit', cache: { ttlSec: 300, staleIfErrorSec: 86400 }
    });
    if (!res.ok) fail('UPSTREAM_ERROR', '页面暂时不可用（HTTP ' + res.status + '）');
    return res.data;
  }

  function absUrl(href) {
    if (!href) return '';
    if (/^https?:\/\//i.test(href)) return href;
    if (href.startsWith('//')) return 'https:' + href;
    const o = origin();
    return href.startsWith('/') ? o + href : o + '/' + href;
  }

  function pageOf(cursor) {
    const n = parseInt(cursor || '1', 10);
    return Number.isFinite(n) && n > 0 ? n : 1;
  }

  function parsePage(html) {
    const doc = hg.html.parse(html);
    const items = [];
    const nodes = doc.select('.excerpts-wrapper article');
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i].first('a');
      const h2 = nodes[i].first('h2');
      const href = a && a.attr('href');
      const title = h2 ? h2.text() : (a && a.attr('title'));
      if (!href || !title) continue;
      const img = nodes[i].first('img');
      const cover = img && (img.attr('data-src') || img.attr('src'));
      const noteEl = nodes[i].first('.post-view');
      const item = { id: absUrl(href), title: title.trim(), type: 'movie' };
      if (cover) item.cover = absUrl(cover);
      if (noteEl) {
        const note = noteEl.text().trim();
        if (note) item.badge = note.slice(0, 8);
      }
      items.push(item);
    }
    return { items, hasNext: hasNextPage(doc) };
  }

  function hasNextPage(doc) {
    const links = doc.select('.pagination a');
    for (let i = 0; i < links.length; i++) {
      if (links[i].attr('rel') === 'next' || links[i].text().indexOf('下一页') >= 0) return true;
    }
    return false;
  }

  // 詳情頁只有播放框、沒有作品封面；把列表頁封面按作品 id 記住（內存 + 持久化），詳情優先取回。
  const COVERS_KEY = 'madou.covers.v1';
  const COVER_LIMIT = 800;
  const covers = new Map();

  async function rememberCovers(items) {
    let changed = false;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.cover && covers.get(item.id) !== item.cover) { covers.set(item.id, item.cover); changed = true; }
    }
    if (!changed) return;
    const entries = Array.from(covers.entries()).slice(-COVER_LIMIT);
    covers.clear();
    const saved = {};
    for (let i = 0; i < entries.length; i++) {
      covers.set(entries[i][0], entries[i][1]);
      saved[entries[i][0]] = entries[i][1];
    }
    try { await hg.storage.set(COVERS_KEY, saved, { ttlSec: 30 * 86400 }); } catch { /* 儲存不可用時只保留內存。 */ }
  }

  async function coverOf(id) {
    if (covers.has(id)) return covers.get(id);
    try {
      const saved = await hg.storage.get(COVERS_KEY);
      if (saved && typeof saved === 'object' && typeof saved[id] === 'string') {
        covers.set(id, saved[id]);
        return saved[id];
      }
    } catch { /* 同上。 */ }
    return '';
  }

  async function loadTabs(ctx) {
    const html = await fetchHtml(origin() + '/', ctx);
    const doc = hg.html.parse(html);
    const links = doc.select('.sitenav a');
    const items = [];
    const ignore = ['首页', '其他', '热门标签', '筛选'];
    for (let i = 0; i < links.length; i++) {
      const name = links[i].text().trim();
      const href = links[i].attr('href');
      if (!name || !href) continue;
      if (ignore.some(function (x) { return name.indexOf(x) >= 0; })) continue;
      items.push({ id: absUrl(href), label: name });
    }
    return items.length ? items : [{ id: origin() + '/', label: '首页' }];
  }

  return {
    endpoints: { list() { return [{ id: 'main', label: '主站', url: SITE }]; } },

    home: {
      async getSections(params, ctx) {
        const html = await fetchHtml(origin() + '/', ctx);
        const page = parsePage(html);
        await rememberCovers(page.items);
        return { items: [{ id: 'latest', title: '最新', layout: 'grid', items: page.items }], next: null };
      },
    },

    catalog: {
      async getCategories(params, ctx) {
        return loadTabs(ctx);
      },
      async list(params, ctx) {
        const cat = (params && params.categoryId) || origin() + '/';
        const page = pageOf(params && params.cursor);
        let url = absUrl(cat);
        if (page > 1) url = url.replace(/\/?$/, '') + '/page/' + page;
        const html = await fetchHtml(url, ctx);
        const result = parsePage(html);
        await rememberCovers(result.items);
        return { items: result.items, next: result.hasNext ? String(page + 1) : null };
      },
    },

    search: {
      async search(params, ctx) {
        const q = params && params.query ? String(params.query).trim() : '';
        if (!q) return { items: [], next: null };
        const page = pageOf(params && params.cursor);
        const html = await fetchHtml(origin() + '/page/' + page + '?s=' + encodeURIComponent(q), ctx);
        const result = parsePage(html);
        await rememberCovers(result.items);
        return { items: result.items, next: result.hasNext ? String(page + 1) : null };
      },
    },

    media: {
      async getDetail(params, ctx) {
        const id = params && params.id;
        if (!id) fail('INVALID_ARGUMENT', '缺少作品 ID');
        const idAbs = absUrl(id);
        const html = await fetchHtml(idAbs, ctx);
        const doc = hg.html.parse(html);
        const titleEl = doc.first('h1') || doc.first('.article-title');
        const title = titleEl ? titleEl.text().trim() : String(id);
        const img = doc.first('.article-content img');
        const inlineCover = img && (img.attr('data-src') || img.attr('src'));
        const cover = (await coverOf(idAbs)) || (inlineCover ? absUrl(inlineCover) : '');
        const detail = {
          id: idAbs,
          title,
          type: 'movie',
          playlists: [{
            id: 'main',
            label: '默认',
            episodes: [{ id: idAbs, index: 1, episodeNumber: 1, label: '播放' }],
          }],
        };
        if (cover) detail.cover = cover;
        return detail;
      },

      async resolvePlayback(params, ctx) {
        const episodeId = params && params.episodeId;
        if (!episodeId) fail('INVALID_ARGUMENT', '缺少分集 ID');
        const html = await fetchHtml(absUrl(episodeId), ctx);
        const doc = hg.html.parse(html);
        const iframe = doc.first('.article-content iframe') || doc.first('iframe');
        const src = iframe && iframe.attr('src');
        if (!src) fail('UPSTREAM_CHANGED', '未找到播放框');
        const dash = (absUrl(src).match(/^(https?:\/\/[^/]+)/) || [])[1];
        const dashHtml = await fetchHtml(absUrl(src), ctx);
        const token = (dashHtml.match(/var token = "(.+)";/) || [])[1];
        const m3u8 = (dashHtml.match(/var m3u8 = '(.+)';/) || [])[1];
        if (!dash || !token || !m3u8) fail('UPSTREAM_CHANGED', '未解析到播放地址');
        const playUrl = dash + m3u8 + '?token=' + token;
        return {
          streams: [{
            url: playUrl,
            kind: 'media',
            format: 'hls',
            headers: headers(),
          }],
        };
      },
    },
  };
}
