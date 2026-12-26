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
  updateUrl: 'https://raw.githubusercontent.com/davncl-star/hghub-hongguo-plugins/main/dist/xingya.js',
  id: 'zhenguojian.xingya',
  name: '星芽短剧',
  version: '0.6.22',
  protocol: 1,
  description: '星芽短剧 App 接口：分类、搜索、详情与直链播放。登录令牌保存在插件存储中。',
  author: 'CoderL98/hghub-plugins (adapted)',
  kind: 'source',
  linkDomains: ['app.whjzjx.cn', 'whjzjx.cn', 'u.shytkjgs.com'],
  defaultHeaders: {
    'User-Agent': 'okhttp/4.10.0',
  },
  timeouts: { read: 20, playback: 30 },
  homepage: 'https://github.com/CoderL98/hghub-plugins',
};

const SITE = 'https://app.whjzjx.cn';
const LOGIN = 'https://u.shytkjgs.com/user/v1/account/login';
const TABS = [
  { id: '2', label: '热播剧' },
  { id: '8', label: '会员专享' },
  { id: '7', label: '星选好剧' },
  { id: '3', label: '新剧' },
  { id: '5', label: '阳光剧场' },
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

  function deviceId() {
    let id = hg.settings.get('deviceId');
    return id || '2885ce2d34c9634b287ab022f2f3a6cfb';
  }

  function baseHeaders() {
    return {
      'User-Agent': 'okhttp/4.10.0',
      'Accept-Encoding': 'gzip',
      'x-app-id': '7',
      platform: '1',
      manufacturer: 'asus',
      version_name: '3.3.1',
      user_agent:
        'Mozilla/5.0 (Linux; Android 14; Zenfone 5Z Build/AP2A.240705.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0.6422.165 Mobile Safari/537.36',
      app_version: '3.3.1',
      device_platform: 'android',
      personalized_recommend_status: '1',
      device_type: 'Zenfone+5Z',
      device_brand: 'asus',
      os_version: '14',
      channel: 'default',
      raw_channel: 'default',
      uuid: 'randomUUID_9e91d3ce-8658-4d6e-9d1b-6f351611163d',
      device_id: deviceId(),
      support_h265: '1',
    };
  }

  function decodeJwtExp(token) {
    try {
      const parts = String(token).split('.');
      if (parts.length < 2) return 0;
      let payload = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      while (payload.length % 4) payload += '=';
      const json = JSON.parse(hg.codec.utf8Decode(hg.codec.base64Decode(payload)));
      return Number(json.exp) || 0;
    } catch (_) {
      return 0;
    }
  }

  const tokenCache = createCache(hg, 'xingya.token', { ttlSec: 86400 * 6, maxAgeMs: 86400000 * 6, swrMs: 0 });

  async function getToken() {
    const hit = await tokenCache.get('jwt', async () => '', { maxAgeMs: 86400000 * 6, swrMs: 0 });
    const cached = hit.value;
    if (typeof cached === 'string' && cached) {
      const exp = decodeJwtExp(cached);
      if (exp && Math.floor(Date.now() / 1000) < exp - 60) return cached;
    }
    const h = baseHeaders();
    h['Content-Type'] = 'application/x-www-form-urlencoded';
    const res = await hg.http.fetch({
      url: LOGIN,
      method: 'POST',
      headers: h,
      body: { form: { device: deviceId() } },
      responseType: 'json',
      timeoutMs: 15000
    });
    if (!res.ok) fail('UPSTREAM_ERROR', '登录暂时不可用（HTTP ' + res.status + '）');
    const token = res.data && res.data.data && res.data.data.token;
    if (!token) fail('UPSTREAM_CHANGED', '登录返回结构已变化');
    await tokenCache.set('jwt', token);
    return token;
  }

  async function authHeaders() {
    const h = baseHeaders();
    h.authorization = await getToken();
    return h;
  }

  async function getJson(url, ctx, label, opt) {
    const headers = await authHeaders();
    const req = {
      url,
      headers,
      responseType: 'json',
      timeoutMs: 15000,
      retry: 1,
      signal: ctx && ctx.signal,
    };
    if (opt && opt.method === 'POST') {
      req.method = 'POST';
      req.body = { json: opt.json || {} };
      headers['Content-Type'] = 'application/json';
    }
    const res = await hg.http.fetch(req);
    if (!res.ok) fail('UPSTREAM_ERROR', (label || '接口') + '暂时不可用（HTTP ' + res.status + '）');
    if (!res.data || typeof res.data !== 'object') fail('UPSTREAM_CHANGED', (label || '接口') + '返回结构已变化');
    return res.data;
  }

  function cardItem(raw) {
    if (!raw) return null;
    const id = raw.id != null ? String(raw.id) : '';
    const title = String(raw.title || '').trim();
    if (!id || !title) return null;
    const item = { id, title, type: 'short' };
    if (raw.cover_url) item.cover = raw.cover_url;
    const total = Number(raw.total);
    if (Number.isFinite(total) && total > 0) {
      item.totalEpisodes = total;
      item.episodeCount = total;
      item.badge = total + '集';
    }
    return item;
  }

  function mapList(rows) {
    const out = [];
    if (!Array.isArray(rows)) return out;
    for (let i = 0; i < rows.length; i++) {
      const theater = rows[i] && rows[i].theater ? rows[i].theater : rows[i];
      const item = cardItem(theater);
      if (item) out.push(item);
    }
    return out;
  }

  return {
    endpoints: {
      list() {
        return [{ id: 'main', label: '主站', url: SITE }];
      },
    },

    home: {
      async getSections(params, ctx) {
        const body = await getJson(
          origin() + '/cloud/v2/theater/home_page?theater_class_id=2&type=1&page_num=1&page_size=24',
          ctx,
          '首页',
        );
        const items = mapList(body.data && body.data.list);
        return { items: [{ id: 'hot', title: '热播剧', layout: 'grid', items }], next: null };
      },
    },

    catalog: {
      async getCategories() {
        return TABS.map(function (t) { return { id: t.id, label: t.label }; });
      },
      async list(params, ctx) {
        const id = (params && params.categoryId) || '2';
        const page = pageOf(params && params.cursor);
        const body = await getJson(
          origin() + '/cloud/v2/theater/home_page?theater_class_id=' + encodeURIComponent(id) + '&type=1&page_num=' + page + '&page_size=24',
          ctx,
          '分类',
        );
        const items = mapList(body.data && body.data.list);
        return { items, next: items.length >= 24 ? String(page + 1) : null };
      },
    },

    search: {
      async search(params, ctx) {
        const q = params && params.query ? String(params.query).trim() : '';
        if (!q) return { items: [], next: null };
        const body = await getJson(origin() + '/v3/search', ctx, '搜索', {
          method: 'POST',
          json: { text: encodeURIComponent(q) }
        });
        const rows = body.data && body.data.theater && body.data.theater.search_data;
        return { items: mapList(rows), next: null };
      },
    },

    media: {
      async getDetail(params, ctx) {
        const id = params && params.id;
        if (!id) fail('INVALID_ARGUMENT', '缺少作品 ID');
        const body = await getJson(
          origin() + '/v2/theater_parent/detail?theater_parent_id=' + encodeURIComponent(id),
          ctx,
          '详情',
        );
        const data = body.data || {};
        const theaters = Array.isArray(data.theaters) ? data.theaters : [];
        const episodes = [];
        for (let i = 0; i < theaters.length; i++) {
          const ep = theaters[i];
          const num = Number(ep.num);
          const index = Number.isFinite(num) && num > 0 ? num : i + 1;
          episodes.push({
            id: String(index),
            index,
            episodeNumber: index,
            label: String(index)
          });
        }
        if (!episodes.length) fail('UPSTREAM_CHANGED', '未解析到分集');
        const title = String(data.title || (theaters[0] && theaters[0].title) || id);
        const item = {
          id: String(id),
          title,
          type: 'short',
          playlists: [{ id: 'main', label: '默认', episodes }],
        };
        const cover = data.cover_url || data.cover;
        if (cover) item.cover = cover;
        if (data.introduction || data.desc) item.description = String(data.introduction || data.desc);
        if (episodes.length) item.totalEpisodes = episodes.length;
        return item;
      },

      async resolvePlayback(params, ctx) {
        const mediaId = params && params.mediaId;
        const episodeId = params && params.episodeId;
        if (!mediaId || !episodeId) fail('INVALID_ARGUMENT', '缺少播放参数');
        const body = await getJson(
          origin() + '/v2/theater_parent/detail?theater_parent_id=' + encodeURIComponent(mediaId),
          ctx,
          '播放',
        );
        const theaters = body.data && Array.isArray(body.data.theaters) ? body.data.theaters : [];
        let url = '';
        for (let i = 0; i < theaters.length; i++) {
          if (String(theaters[i].num) === String(episodeId) || String(i + 1) === String(episodeId)) {
            url = theaters[i].son_video_url;
            break;
          }
        }
        if (!url && theaters[0]) url = theaters[0].son_video_url;
        if (!url) fail('UPSTREAM_CHANGED', '未解析到播放地址');
        return {
          streams: [{
            url,
            kind: 'media',
            format: /\.m3u8(\?|$)/i.test(url) ? 'hls' : 'progressive',
          }],
        };
      },
    },
  };
}
