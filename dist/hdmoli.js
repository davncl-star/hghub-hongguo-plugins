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
  updateUrl: 'https://raw.githubusercontent.com/davncl-star/hghub-hongguo-plugins/main/dist/hdmoli.js',
  id: 'zhenguojian.hdmoli',
  name: 'hdmoli',
  version: '0.6.22',
  protocol: 1,
  description: 'hdmoli：电影、剧集、动画分类、搜索、详情与播放解析。',
  author: 'CoderL98/hghub-plugins (adapted)',
  kind: 'source',
  linkDomains: ['hdmoli.pro', 'v.damoli.pro'],
  defaultHeaders: {
    Referer: 'https://hdmoli.pro/',
    'User-Agent': 'Mozilla/5.0 (Linux; Android 11; M2007J3SC Build/RKQ1.200826.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/77.0.3865.120 Mobile Safari/537.36',
  },
  timeouts: { read: 20, playback: 30 },
  homepage: 'https://github.com/CoderL98/hghub-plugins',
};

const SITE = 'https://hdmoli.pro';
const UA = 'Mozilla/5.0 (Linux; Android 11; M2007J3SC Build/RKQ1.200826.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/77.0.3865.120 Mobile Safari/537.36';
const TABS = [
  { id: '1', label: '电影', type: 'movie' },
  { id: '2', label: '剧集', type: 'series' },
  { id: '41', label: '动画', type: 'anime' },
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

  async function fetchJson(url, ctx, label) {
    const res = await hg.http.fetch({
      url,
      headers: headers(),
      responseType: 'json',
      timeoutMs: 15000,
      retry: 1,
      signal: ctx && ctx.signal,
      credentials: 'omit', cache: { ttlSec: 300, staleIfErrorSec: 86400 }
    });
    if (!res.ok) fail('UPSTREAM_ERROR', (label || '接口') + '暂时不可用（HTTP ' + res.status + '）');
    return res.data;
  }

  function absUrl(href) {
    if (!href) return '';
    if (/^https?:\/\//i.test(href)) return href;
    if (href.startsWith('//')) return 'https:' + href;
    const o = origin();
    return href.startsWith('/') ? o + href : o + '/' + href;
  }

  function pathId(href) {
    try { return new URL(absUrl(href)).pathname; } catch (_) { return String(href || ''); }
  }

  function pageOf(cursor) {
    const n = parseInt(cursor || '1', 10);
    return Number.isFinite(n) && n > 0 ? n : 1;
  }

  function typeOf(id) {
    for (let i = 0; i < TABS.length; i++) if (TABS[i].id === id) return TABS[i].type;
    return 'other';
  }

  function parseCards(html, typeHint) {
    const doc = hg.html.parse(html);
    const items = [];
    const nodes = doc.select('.myui-vodlist > li, .myui-vodlist li');
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i].first('.myui-vodlist__thumb') || nodes[i].first('a');
      if (!a) continue;
      const href = a.attr('href');
      const title = a.attr('title') || a.text();
      if (!href || !title) continue;
      const cover = a.attr('data-original') || a.attr('src');
      const item = { id: pathId(href), title: title.trim(), type: typeHint || 'other' };
      if (cover) item.cover = absUrl(cover);
      items.push(item);
    }
    return items;
  }

  function latin1(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return s;
  }

  function decryptUrl(encData) {
    const raw = hg.codec.base64Decode(encData);
    const key = 'ItLdg666';
    let mid = '';
    for (let i = 0; i < raw.length; i++) {
      mid += String.fromCharCode(raw[i] ^ key.charCodeAt(i % 8));
    }
    return latin1(hg.codec.base64Decode(mid));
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
        const html = await fetchHtml(origin() + '/mlist/index1-1.html', ctx);
        return { items: [{ id: 'movie', title: '电影', layout: 'grid', items: parseCards(html, 'movie') }], next: null };
      },
    },

    catalog: {
      async getCategories() {
        return TABS.map(function (t) { return { id: t.id, label: t.label }; });
      },
      async list(params, ctx) {
        const id = (params && params.categoryId) || '1';
        const page = pageOf(params && params.cursor);
        const html = await fetchHtml(origin() + '/mlist/index' + id + '-' + page + '.html', ctx);
        const items = parseCards(html, typeOf(id));
        return { items, next: items.length ? String(page + 1) : null };
      },
    },

    search: {
      async search(params, ctx) {
        const q = params && params.query ? String(params.query).trim() : '';
        if (!q) return { items: [], next: null };
        const page = pageOf(params && params.cursor);
        const html = await fetchHtml(origin() + '/search.php?page=' + page + '&searchword=' + encodeURIComponent(q), ctx);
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
        const titleEl = doc.first('h1') || doc.first('.myui-content__detail h1');
        const title = titleEl ? titleEl.text().trim() : String(id);
        const lists = doc.select('ul.myui-content__list');
        const playlists = [];
        for (let i = 0; i < lists.length; i++) {
          const links = lists[i].select('li a');
          const episodes = [];
          for (let j = 0; j < links.length; j++) {
            const href = links[j].attr('href');
            if (!href) continue;
            episodes.push({
              id: pathId(href),
              index: j + 1,
              episodeNumber: j + 1,
              label: links[j].text().trim() || String(j + 1)
            });
          }
          if (episodes.length) playlists.push({ id: String(i + 1), label: '线路' + (i + 1), episodes });
        }
        if (!playlists.length) fail('UPSTREAM_CHANGED', '未解析到分集');
        return {
          id: pathId(id),
          title,
          type: playlists[0].episodes.length > 1 ? 'series' : 'movie',
          playlists,
        };
      },

      async resolvePlayback(params, ctx) {
        const episodeId = params && params.episodeId;
        if (!episodeId) fail('INVALID_ARGUMENT', '缺少分集 ID');
        const html = await fetchHtml(absUrl(episodeId), ctx);
        const m = html.match(/var now="([^"]+)"/);
        if (!m) fail('UPSTREAM_CHANGED', '未找到播放变量');
        const encUrl = m[1].split('|')[0];
        if (encUrl.endsWith('.mp4')) {
          const url = 'https://v.damoli.pro/v/' + encUrl;
          return {
            streams: [{
              url,
              kind: 'media',
              format: 'progressive',
              headers: headers(),
            }],
          };
        }
        const api = encUrl.length === 32
          ? origin() + '/api/webvideo.php?url=' + encodeURIComponent(encUrl) + '&type=json'
          : origin() + '/api/webvideo_ty.php?url=' + encodeURIComponent(encUrl) + '&type=json';
        const body = await fetchJson(api, ctx, '解析');
        if (!body || !body.url) fail('UPSTREAM_CHANGED', '解析接口无地址');
        const playUrl = decryptUrl(body.url);
        if (!playUrl) fail('UPSTREAM_CHANGED', '播放地址解密失败');
        return {
          streams: [{
            url: playUrl,
            kind: 'media',
            format: guessFormat(playUrl),
            headers: headers(),
          }],
        };
      },
    },
  };
}
