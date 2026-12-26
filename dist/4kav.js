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
  category: 'drama',
  updateUrl: 'https://raw.githubusercontent.com/davncl-star/hghub-hongguo-plugins/main/dist/4kav.js',
  id: 'zhenguojian.4kav',
  name: '4k-av',
  version: '0.6.22',
  protocol: 1,
  description: '4k-av 影视源：首页、分类、搜索、详情与直链播放。',
  author: 'CoderL98/hghub-plugins (adapted)',
  kind: 'source',
  linkDomains: ['4kmp.com', 'www.4kmp.com', '4k-av.com', 'www.4k-av.com'],
  defaultHeaders: {
    Referer: 'https://4k-av.com/',
    'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1',
  },
  timeouts: { read: 20, playback: 30 },
  homepage: 'https://github.com/CoderL98/hghub-plugins',
};

const SITE = 'https://4k-av.com';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1';
const TABS = [
  { id: 'home', label: '首页', path: '' },
  { id: 'movie', label: '电影', path: '/movie', type: 'movie' },
  { id: 'tv', label: '电视剧', path: '/tv', type: 'series' },
];

export default function (hg) {
  function origin() {
    const cur = hg.endpoint && hg.endpoint.current;
    let url = cur && typeof cur.url === 'string' && cur.url ? cur.url.replace(/\/$/, '') : SITE;
    // 旧线路 4kmp.com 已重定向到 4k-av.com；沿用旧域名作 Referer 会让封面 403。
    url = url.replace(/^https?:\/\/(?:www\.)?4kmp\.com(?=\/|$)/i, SITE);
    return url;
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
    if (/^https?:\/\//i.test(href)) return href.replace(/^http:\/\//i, 'https://').replace(/^https:\/\/www\./i, 'https://');
    if (href.startsWith('//')) return 'https:' + href;
    const o = origin();
    return href.startsWith('/') ? o + href : o + '/' + href;
  }

  function mediaIdFromHref(href) {
    try {
      const u = new URL(absUrl(href));
      return u.pathname.replace(/\/$/, '') || href;
    } catch (_) {
      return String(href || '');
    }
  }

  function parseCards(html, typeHint) {
    const doc = hg.html.parse(html);
    const items = [];
    // 真實卡片是 .virow > .NTMitem；標題在 a[title]，封面在 .poster img[src]。
    const nodes = doc.select('.virow .NTMitem');
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      const a = el.first('.poster a[href]') || el.first('.title a[href]') || el.first('a[href]');
      const href = a && a.attr('href');
      const h2 = el.first('.title h2') || el.first('h2');
      const title = (a && a.attr('title')) || (h2 && h2.text()) || (a && a.text());
      if (!href || !title) continue;
      const img = el.first('.poster img') || el.first('img');
      const cover = img && (img.attr('src') || img.attr('data-src'));
      const noteEl = el.first('label');
      const note = noteEl && noteEl.attr('title') === '分辨率' ? noteEl.text().split('/')[0].trim() : '';
      const item = {
        id: mediaIdFromHref(href),
        title: title.trim(),
        type: typeHint || 'movie',
      };
      if (cover) item.cover = absUrl(cover);
      if (note) item.badge = note.slice(0, 8);
      items.push(item);
    }
    return items;
  }

  function parseLastPage(html) {
    const doc = hg.html.parse(html);
    const nav = doc.first('#MainContent_header_nav .page-number');
    if (!nav) return 1;
    const parts = nav.text().split('/');
    const n = parseInt(parts[1], 10);
    return Number.isFinite(n) && n > 0 ? n : 1;
  }

  function pageOf(cursor) {
    if (!cursor) return { page: 1, last: 0 };
    const parts = String(cursor).split(':');
    const page = parseInt(parts[0], 10);
    const last = parseInt(parts[1], 10);
    return {
      page: Number.isFinite(page) && page > 0 ? page : 1,
      last: Number.isFinite(last) && last > 0 ? last : 0,
    };
  }

  function tabOf(categoryId) {
    for (let i = 0; i < TABS.length; i++) {
      if (TABS[i].id === categoryId) return TABS[i];
    }
    return TABS[0];
  }

  async function listByTab(tab, cursor, ctx) {
    const cur = pageOf(cursor);
    let url = origin() + tab.path;
    if (cur.page > 1) {
      let last = cur.last;
      if (!last) {
        const firstHtml = await fetchHtml(url, ctx);
        last = parseLastPage(firstHtml);
      }
      url += '/page-' + (last - cur.page + 1) + '.html';
      const html = await fetchHtml(url, ctx);
      const items = parseCards(html, tab.type);
      const nextPage = cur.page + 1;
      return {
        items,
        next: nextPage <= last ? nextPage + ':' + last : null,
      };
    }
    const html = await fetchHtml(url, ctx);
    const last = parseLastPage(html);
    const items = parseCards(html, tab.type);
    return {
      items,
      next: last > 1 ? '2:' + last : null,
    };
  }

  function guessFormat(url) {
    if (/\.m3u8(\?|$)/i.test(url)) return 'hls';
    if (/\.mp4(\?|$)/i.test(url)) return 'progressive';
    return 'progressive';
  }

  return {
    endpoints: {
      list() {
        return [{ id: 'main', label: '主站', url: SITE }];
      },
    },

    home: {
      async getSections(params, ctx) {
        const latest = await listByTab(TABS[0], '1', ctx);
        return { items: [
            { id: 'latest', title: '最新', layout: 'grid', items: latest.items },
          ], next: null };
      },
    },

    catalog: {
      async getCategories() {
        return TABS.map(function (t) {
            return { id: t.id, label: t.label };
          });
      },
      async list(params, ctx) {
        const tab = tabOf(params && params.categoryId);
        return listByTab(tab, params && params.cursor, ctx);
      },
    },

    search: {
      async search(params, ctx) {
        const q = params && params.query ? String(params.query).trim() : '';
        if (!q) return { items: [], next: null };
        const html = await fetchHtml(origin() + '/s?q=' + encodeURIComponent(q), ctx);
        return { items: parseCards(html), next: null };
      },
    },

    media: {
      async getDetail(params, ctx) {
        const id = params && params.id;
        if (!id) fail('INVALID_ARGUMENT', '缺少作品 ID');
        const url = absUrl(id);
        const html = await fetchHtml(url, ctx);
        const doc = hg.html.parse(html);
        const titleEl = doc.first('h1') || doc.first('.title h2') || doc.first('title');
        const title = titleEl ? titleEl.text().trim() : String(id);
        const coverEl = doc.first('.poster img') || doc.first('#MainContent_videowindow video');
        const cover = coverEl && (coverEl.attr('poster') || coverEl.attr('src'));
        const descEl = doc.first('.videodesc') || doc.first('.intro') || doc.first('.content');
        const playlist = doc.select('#rtlist li');
        const episodes = [];
        if (playlist.length) {
          for (let i = 0; i < playlist.length; i++) {
            const li = playlist[i];
            const span = li.first('span');
            const img = li.first('img');
            const src = img && img.attr('src');
            const epUrl = src ? absUrl(src.replace('screenshot.jpg', '')) : url;
            const label = span ? span.text().trim() : String(i + 1);
            episodes.push({
              id: mediaIdFromHref(epUrl) || String(i + 1),
              index: i + 1,
              episodeNumber: i + 1,
              label: label
            });
          }
        } else {
          episodes.push({ id: mediaIdFromHref(url), index: 1, episodeNumber: 1, label: '播放' });
        }
        const detail = {
          id: mediaIdFromHref(id),
          title,
          type: episodes.length > 1 ? 'series' : 'movie',
          playlists: [{ id: 'main', label: '默认', episodes }],
        };
        if (cover) detail.cover = absUrl(cover);
        if (descEl) {
          const desc = descEl.text().trim();
          if (desc) detail.description = desc;
        }
        return detail;
      },

      async resolvePlayback(params, ctx) {
        const episodeId = params && params.episodeId;
        if (!episodeId) fail('INVALID_ARGUMENT', '缺少分集 ID');
        const url = absUrl(episodeId);
        const html = await fetchHtml(url, ctx);
        const doc = hg.html.parse(html);
        const source = doc.first('#MainContent_videowindow video source') || doc.first('video source') || doc.first('video');
        const playUrl = source && (source.attr('src') || source.attr('data-src'));
        if (!playUrl) fail('UPSTREAM_CHANGED', '未解析到播放地址');
        const href = absUrl(playUrl);
        return {
          streams: [{
            url: href,
            kind: 'media',
            format: guessFormat(href),
            headers: headers(),
          }],
        };
      },

      matchUrl(params) {
        const raw = params && params.url;
        if (!raw) return null;
        try {
          const u = new URL(raw);
          if (!/(^|\.)(4kmp\.com|4k-av\.com)$/i.test(u.hostname)) return null;
          if (u.pathname === '/' || u.pathname === '') return null;
          return { mediaId: u.pathname.replace(/\/$/, '') };
        } catch (_) {
          return null;
        }
      },
    },
  };
}
