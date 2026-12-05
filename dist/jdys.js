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
function stableImageRef(url, headers) {
  const raw = String(url == null ? '' : url).trim();
  if (!raw) return '';
  if (/^data:/i.test(raw)) return raw; // data URI 本身穩定
  const parsed = /^https?:\/\//i.test(raw) ? raw : null;
  if (!parsed) return raw; // 相對路徑由 host 解析，不改動
  try {
    const u = new URL(parsed);
    // 移除常見破壞快取的追蹤參數；保留其餘查詢（可能是簽章／資源 ID）。
    for (const key of ['t', '_t', 'ts', '_ts', 'timestamp', 'rand', 'random', 'nonce']) u.searchParams.delete(key);
    u.hash = '';
    return u.toString();
  } catch { return raw; }
}

export const meta = {
  id: 'zhenguojian.jdys',
  name: '绝对影视',
  version: '0.6.10',
  protocol: 1,
  description: '绝对影视：分类、搜索、详情与 AES 播放解析。',
  author: 'CoderL98/hghub-plugins (adapted)',
  kind: 'source',
  linkDomains: ['jdys.art', 'www.jdys.art'],
  defaultHeaders: {
    Referer: 'https://www.jdys.art/',
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  },
  timeouts: { read: 20, playback: 30 },
  homepage: 'https://github.com/CoderL98/hghub-plugins',
};

const SITE = 'https://www.jdys.art';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const FALLBACK_TABS = [
  { id: '/', label: '首页' },
];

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

  function sameOrigin(a, b) {
    try {
      const x = new URL(absUrl(a));
      const y = new URL(absUrl(b));
      return x.protocol === y.protocol && x.host === y.host;
    } catch (_) {
      return false;
    }
  }

  async function fetchHtml(url, ctx, depth) {
    const step = depth || 0;
    const res = await hg.http.fetch({
      url,
      headers: headers(),
      responseType: 'text',
      timeoutMs: 15000,
      retry: 0,
      redirect: 'manual',
      maxBytes: 8 * 1024 * 1024,
      signal: ctx && ctx.signal,
      credentials: 'omit', cache: { ttlSec: 300, staleIfErrorSec: 86400 }
    });
    if (res.status === 429) fail('UPSTREAM_ERROR', '上游限流（HTTP 429），请稍后再试', { retryable: true });
    if (res.status >= 300 && res.status < 400 && res.headers && res.headers.location) {
      const loc = res.headers.location;
      if (sameOrigin(loc, url) && step < 2) return fetchHtml(absUrl(loc), ctx, step + 1);
      let host = '';
      try { host = new URL(absUrl(loc)).host; } catch (_) { host = String(loc).slice(0, 60); }
      fail('UPSTREAM_ERROR', '上游跳转到第三方广告验证（' + host + '），HTTP 客户端无法取得列表', { retryable: false });
    }
    if (!res.ok) fail('UPSTREAM_ERROR', '页面暂时不可用（HTTP ' + res.status + '）');
    const html = res.data;
    if (typeof html === 'string' && html.indexOf('window.location.replace') >= 0) {
      const m = html.match(/window\.location\.replace\('([^']+)'\)/);
      if (m && sameOrigin(m[1], url) && step < 2) return fetchHtml(absUrl(m[1]), ctx, step + 1);
      fail('UPSTREAM_ERROR', '上游要求浏览器 JS 广告验证，无法用 HTTP 客户端取得列表', { retryable: false });
    }
    return html;
  }

  function absUrl(href) {
    if (!href) return '';
    if (/^https?:\/\//i.test(href)) return href;
    if (href.startsWith('//')) return 'https:' + href;
    const o = origin();
    return href.startsWith('/') ? o + href : o + '/' + href;
  }

  function pathId(href) {
    try {
      const u = new URL(absUrl(href));
      return u.pathname.replace(/\/$/, '') || '/';
    } catch (_) {
      return String(href || '');
    }
  }

  function pageOf(cursor) {
    const n = parseInt(cursor || '1', 10);
    return Number.isFinite(n) && n > 0 ? n : 1;
  }

  async function loadTabs(ctx) {
    try {
      const html = await fetchHtml(origin() + '/', ctx);
      const doc = hg.html.parse(html);
      const links = doc.select('.menu-item-type-post_type a');
      const items = [];
      for (let i = 0; i < links.length; i++) {
        const name = links[i].text().trim();
        const href = links[i].attr('href');
        if (!name || !href || name.includes('影视类型')) continue;
        items.push({ id: absUrl(href), label: name });
      }
      if (items.length) return items;
    } catch (_) {}
    return FALLBACK_TABS.map(function (t) { return { id: origin() + t.id, label: t.label }; });
  }

  function parseCards(html) {
    const doc = hg.html.parse(html);
    const items = [];
    const nodes = doc.select('.bt_img.mi_ne_kd ul li, .bt_img li');
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i].first('a');
      const titleEl = nodes[i].first('h3.dytit > a') || a;
      const href = a && a.attr('href');
      const title = titleEl && titleEl.text();
      if (!href || !title) continue;
      const img = nodes[i].first('img');
      const cover = img && (img.attr('data-original') || img.attr('src'));
      const cat = nodes[i].first('.dytit .dycategory > a');
      const item = { id: absUrl(href), title: title.trim(), type: 'other' };
      if (cover) item.cover = absUrl(cover);
      if (cat) {
        const note = cat.text().trim();
        if (note) item.badge = note.slice(0, 8);
      }
      items.push(item);
    }
    return items;
  }

  function guessFormat(url) {
    if (/\.m3u8(\?|$)/i.test(url)) return 'hls';
    if (/\.mp4(\?|$)/i.test(url)) return 'progressive';
    return 'hls';
  }

  return {
    endpoints: { list() { return [{ id: 'main', label: '主站', url: SITE }]; } },

    home: {
      async getSections(params, ctx) {
        const html = await fetchHtml(origin() + '/', ctx);
        return { items: [{ id: 'latest', title: '最新', layout: 'grid', items: parseCards(html) }], next: null };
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
        if (page > 1) url = url.replace(/\/?$/, '/') + 'page/' + page + '/';
        const html = await fetchHtml(url, ctx);
        const items = parseCards(html);
        return { items, next: items.length ? String(page + 1) : null };
      },
    },

    search: {
      async search(params, ctx) {
        const q = params && params.query ? String(params.query).trim() : '';
        if (!q) return { items: [], next: null };
        const page = pageOf(params && params.cursor);
        let url = origin() + '/?s=' + encodeURIComponent(q);
        if (page > 1) url = origin() + '/page/' + page + '/?s=' + encodeURIComponent(q);
        const html = await fetchHtml(url, ctx);
        const items = parseCards(html);
        return { items, next: items.length ? String(page + 1) : null };
      },
    },

    media: {
      async getDetail(params, ctx) {
        const id = params && params.id;
        if (!id) fail('INVALID_ARGUMENT', '缺少作品 ID');
        const html = await fetchHtml(absUrl(id), ctx);
        const doc = hg.html.parse(html);
        const titleEl = doc.first('h1') || doc.first('.moviedteail_tt h1');
        const title = titleEl ? titleEl.text().trim() : String(id);
        const img = doc.first('.dyimg img') || doc.first('.poster img');
        const cover = img && (img.attr('src') || img.attr('data-original'));
        const links = doc.select('.paly_list_btn a');
        const episodes = [];
        for (let i = 0; i < links.length; i++) {
          const href = links[i].attr('href');
          if (!href) continue;
          episodes.push({
            id: absUrl(href),
            index: i + 1,
            episodeNumber: i + 1,
            label: links[i].text().trim() || String(i + 1)
          });
        }
        if (!episodes.length) fail('UPSTREAM_CHANGED', '未解析到分集');
        const detail = {
          id: absUrl(id),
          title,
          type: episodes.length > 1 ? 'series' : 'movie',
          playlists: [{ id: 'online', label: '在线', episodes }],
        };
        if (cover) detail.cover = absUrl(cover);
        return detail;
      },

      async resolvePlayback(params, ctx) {
        const episodeId = params && params.episodeId;
        if (!episodeId) fail('INVALID_ARGUMENT', '缺少分集 ID');
        const html = await fetchHtml(absUrl(episodeId), ctx);
        const doc = hg.html.parse(html);
        const box = doc.first('.videoplay script');
        const script = box ? box.text() : html;
        const encM = script.match(/var\s+[^=]*=\s*"([^"]*)";/);
        const matches = [];
        const re = /parse\((.*?)\)/g;
        let m;
        while ((m = re.exec(script))) matches.push(m[1]);
        if (!encM || matches.length < 2) fail('UPSTREAM_CHANGED', '未找到播放密钥');
        const key = String(matches[0]).replace(/"/g, '');
        const iv = String(matches[1]).replace(/"/g, '');
        const plain = hg.codec.utf8Decode(hg.crypto.aesDecrypt({
          mode: 'cbc',
          key: hg.codec.utf8Encode(key),
          iv: hg.codec.utf8Encode(iv),
          padding: 'pkcs7',
        }, hg.codec.base64Decode(encM[1])));
        const urlM = plain.match(/url:\s*"(.*?)"/);
        if (!urlM) fail('UPSTREAM_CHANGED', '未解析到播放地址');
        return {
          streams: [{
            url: urlM[1],
            kind: 'media',
            format: guessFormat(urlM[1]),
            headers: headers(),
          }],
        };
      },
    },
  };
}
