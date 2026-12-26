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
  updateUrl: 'https://raw.githubusercontent.com/davncl-star/hghub-hongguo-plugins/main/dist/jpyy.js',
  id: 'zhenguojian.jpyy',
  name: '金牌影视',
  version: '0.6.22',
  protocol: 1,
  description: '金牌影视匿名接口：分类、搜索、详情与播放。签名用 MD5+SHA1。',
  author: 'CoderL98/hghub-plugins (adapted)',
  kind: 'source',
  linkDomains: ['jiabaide.cn', 'www.jiabaide.cn', 'm.jiabaide.cn'],
  defaultHeaders: {
    Referer: 'https://www.jiabaide.cn/',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  },
  timeouts: { read: 20, playback: 30 },
  homepage: 'https://github.com/CoderL98/hghub-plugins',
};

const SITE = 'https://www.jiabaide.cn';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const SIGN_KEY = 'cb808529bae6b6be45ecfab29a4889bc';
const TABS = [
  { id: '1', label: '电影', type: 'movie' },
  { id: '2', label: '电视剧', type: 'series' },
  { id: '3', label: '综艺', type: 'variety' },
  { id: '4', label: '动漫', type: 'anime' },
];

export default function (hg) {
  function origin() {
    const cur = hg.endpoint && hg.endpoint.current;
    if (cur && typeof cur.url === 'string' && cur.url) return cur.url.replace(/\/$/, '');
    return SITE;
  }

  function fail(code, message, extra) {
    throw new hg.PluginError(code, message, extra);
  }

  function pageOf(cursor) {
    const n = parseInt(cursor || '1', 10);
    return Number.isFinite(n) && n > 0 ? n : 1;
  }

  function signedHeaders(urlOrQuery) {
    const dataStr = String(urlOrQuery).includes('?') ? String(urlOrQuery).split('?')[1] : String(urlOrQuery);
    const t = Date.now();
    const signStr = dataStr + '&key=' + SIGN_KEY + '&t=' + t;
    const md5hex = hg.codec.hexEncode(hg.crypto.digest('md5', signStr));
    const sign = hg.codec.hexEncode(hg.crypto.digest('sha1', md5hex));
    return {
      'User-Agent': UA,
      deviceId: hg.crypto.randomUUID(),
      t: String(t),
      sign,
    };
  }

  async function getJson(url, ctx, label, signSource) {
    const res = await hg.http.fetch({
      url,
      headers: signedHeaders(signSource || url),
      responseType: 'json',
      timeoutMs: 15000,
      retry: 1,
      signal: ctx && ctx.signal,
      credentials: 'omit', cache: { ttlSec: 300, staleIfErrorSec: 86400 }
    });
    if (!res.ok) fail('UPSTREAM_ERROR', (label || '接口') + '暂时不可用（HTTP ' + res.status + '）');
    if (!res.data || typeof res.data !== 'object') fail('UPSTREAM_CHANGED', (label || '接口') + '返回结构已变化');
    return res.data;
  }

  async function getText(url, ctx, label) {
    const res = await hg.http.fetch({
      url,
      headers: { 'User-Agent': UA },
      responseType: 'text',
      timeoutMs: 15000,
      retry: 1,
      maxBytes: 8 * 1024 * 1024,
      signal: ctx && ctx.signal,
      credentials: 'omit', cache: { ttlSec: 300, staleIfErrorSec: 86400 }
    });
    if (!res.ok) fail('UPSTREAM_ERROR', (label || '页面') + '暂时不可用（HTTP ' + res.status + '）');
    return res.data;
  }

  function typeOf(categoryId) {
    for (let i = 0; i < TABS.length; i++) {
      if (TABS[i].id === categoryId) return TABS[i].type;
    }
    return 'other';
  }

  function mapCards(rows, typeHint) {
    const out = [];
    if (!Array.isArray(rows)) return out;
    for (let i = 0; i < rows.length; i++) {
      const e = rows[i];
      if (!e || e.vodId == null) continue;
      const name = String(e.vodName || '');
      if (!name || name.includes('预告')) continue;
      const item = { id: String(e.vodId), title: name, type: typeHint || 'other' };
      if (e.vodPic) item.cover = e.vodPic;
      const score = Number(e.vodDoubanScore);
      if (Number.isFinite(score) && score > 0) item.score = score > 10 ? score / 10 : score;
      if (e.vodRemarks) item.badge = String(e.vodRemarks).replace(/\|.*/, '').slice(0, 8);
      const year = parseInt(String(e.vodPubdate || ''), 10);
      if (Number.isFinite(year) && year > 1900) item.year = year;
      out.push(item);
    }
    return out;
  }

  function guessFormat(url) {
    if (/\.m3u8(\?|$)/i.test(url)) return 'hls';
    if (/\.mp4(\?|$)/i.test(url)) return 'progressive';
    return 'hls';
  }

  return {
    endpoints: {
      list() {
        return [{ id: 'main', label: '主站', url: SITE }];
      },
    },

    home: {
      async getSections(params, ctx) {
        const qs = 'area=&filterStatus=1&lang=&pageNum=1&pageSize=30&sort=1&sortBy=1&type=&type1=1&v_class=&year=';
        const body = await getJson(origin() + '/api/mw-movie/anonymous/video/list?' + qs, ctx, '首页');
        const list = body.data && body.data.list;
        return { items: [{ id: 'movie', title: '电影', layout: 'grid', items: mapCards(list, 'movie') }], next: null };
      },
    },

    catalog: {
      async getCategories() {
        return TABS.map(function (t) { return { id: t.id, label: t.label }; });
      },
      async list(params, ctx) {
        const id = (params && params.categoryId) || '1';
        const page = pageOf(params && params.cursor);
        const qs = 'area=&filterStatus=1&lang=&pageNum=' + page + '&pageSize=30&sort=1&sortBy=1&type=&type1=' + encodeURIComponent(id) + '&v_class=&year=';
        const body = await getJson(origin() + '/api/mw-movie/anonymous/video/list?' + qs, ctx, '分类');
        const items = mapCards(body.data && body.data.list, typeOf(id));
        return { items, next: items.length >= 30 ? String(page + 1) : null };
      },
    },

    search: {
      async search(params, ctx) {
        const q = params && params.query ? String(params.query).trim() : '';
        if (!q) return { items: [], next: null };
        const page = pageOf(params && params.cursor);
        const path = origin() + '/api/mw-movie/anonymous/video/searchByWordPageable?keyword=' + encodeURIComponent(q) + '&pageNum=' + page + '&pageSize=12&type=false';
        const key = 'searchByWordPageable?keyword=' + q + '&pageNum=' + page + '&pageSize=12&type=false';
        const body = await getJson(path, ctx, '搜索', key);
        const items = mapCards(body.data && body.data.list);
        return { items, next: items.length >= 12 ? String(page + 1) : null };
      },
    },

    media: {
      async getDetail(params, ctx) {
        const id = params && params.id;
        if (!id) fail('INVALID_ARGUMENT', '缺少作品 ID');
        const mobile = origin().replace('www.', 'm.');
        const html = await getText(mobile + '/detail/' + encodeURIComponent(id), ctx, '详情');
        const m = html.match(/episodeList.*?\[.*?\}\]\}/);
        if (!m) fail('UPSTREAM_CHANGED', '未解析到分集');
        let parsed;
        try {
          parsed = JSON.parse('{"' + m[0].replace(/\\"/g, '"'));
        } catch (_) {
          fail('UPSTREAM_CHANGED', '分集结构已变化');
        }
        const list = parsed && parsed.episodeList;
        if (!Array.isArray(list) || !list.length) fail('UPSTREAM_CHANGED', '未解析到分集');
        const episodes = [];
        for (let i = 0; i < list.length; i++) {
          const e = list[i];
          const nid = e.nid != null ? String(e.nid) : String(i + 1);
          episodes.push({
            id: nid,
            index: i + 1,
            episodeNumber: i + 1,
            label: String(e.name || i + 1)
          });
        }
        const titleM = html.match(/<title>([^<]+)<\/title>/);
        const title = titleM ? titleM[1].replace(/[-_|].*$/, '').trim() : String(id);
        return {
          id: String(id),
          title,
          type: episodes.length > 1 ? 'series' : 'movie',
          playlists: [{ id: 'main', label: '默认', episodes }],
        };
      },

      async resolvePlayback(params, ctx) {
        const mediaId = params && params.mediaId;
        const episodeId = params && params.episodeId;
        if (!mediaId || !episodeId) fail('INVALID_ARGUMENT', '缺少播放参数');
        const url = origin() + '/api/mw-movie/anonymous/v2/video/episode/url?id=' + encodeURIComponent(mediaId) + '&nid=' + encodeURIComponent(episodeId);
        const body = await getJson(url, ctx, '播放');
        const list = body.data && body.data.list;
        const playUrl = list && list[0] && list[0].url;
        if (!playUrl) fail('UPSTREAM_CHANGED', '未解析到播放地址');
        return {
          streams: [{
            url: playUrl,
            kind: 'media',
            format: guessFormat(playUrl),
            headers: { 'User-Agent': UA, Referer: origin() + '/' },
          }],
        };
      },
    },
  };
}
