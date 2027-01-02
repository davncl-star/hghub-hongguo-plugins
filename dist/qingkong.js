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
  category: 'anime',
  updateUrl: 'https://raw.githubusercontent.com/davncl-star/hghub-hongguo-plugins/main/dist/qingkong.js',
  id: 'zhenguojian.qingkong',
  name: '青空',
  version: '0.6.22',
  protocol: 1,
  kind: 'source',
  description: '青空次元：番剧、剧场动画、特摄',
  homepage: 'https://github.com/HankLiy/guoapp',
  defaultHeaders: { Referer: 'https://www.sorani.net/' },
  timeouts: { read: 20, playback: 20 },
  features: ['webview']
};

const SITE = 'https://www.sorani.net';
const API = 'https://api.sorani.cc/sorani-cms/api';
const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
const LINE = 'anime_jp_m3u8';
const PAGE_SIZE = 24;
const CATEGORIES = [
  { id: '1', label: 'TV番剧' },
  { id: '2', label: '剧场动画' },
  { id: '5', label: '特摄剧场' }
];

function object(value) { return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
function list(value) { return Array.isArray(value) ? value : []; }
function text(value) { return value == null ? '' : String(value).trim(); }
function firstText(...values) { for (const value of values) { const out = text(value); if (out) return out; } return ''; }
function integer(value) { const n = Number(value); return Number.isSafeInteger(n) ? n : 0; }
function numericID(value) { const raw = text(value); return /^[0-9]{1,64}$/.test(raw) && integer(raw) > 0; }
function pluginError(hg, code, message, options) { throw new hg.PluginError(code, message, options); }
function cancelled(hg, ctx) { if (ctx.signal.aborted) pluginError(hg, 'CANCELLED', '操作已取消'); }
function query(values) { return Object.keys(values).map(key => encodeURIComponent(key) + '=' + encodeURIComponent(String(values[key]))).join('&'); }
function truncate(value, limit) { const chars = [...text(value)]; return chars.length > limit ? chars.slice(0, limit).join('') : chars.join(''); }
function tagText(value) {
  if (typeof value === 'string') return value;
  const row = object(value);
  return firstText(row.name, row.title, row.displayName, row.actorName, row.text);
}

function payload(value) {
  const row = object(value);
  return Object.prototype.hasOwnProperty.call(row, 'data') ? row.data : value;
}
function records(value) {
  if (Array.isArray(value)) return value;
  const data = object(value);
  for (const key of ['records', 'list', 'items', 'rows']) if (Array.isArray(data[key])) return data[key];
  return null;
}
function coverURL(value) {
  const raw = firstText(value);
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  return SITE + (raw.startsWith('/') ? '' : '/') + raw;
}
function leadingYear(value) {
  const digits = text(value).slice(0, 4);
  return /^[0-9]{4}$/.test(digits) && integer(digits) >= 1900 && integer(digits) <= 2200 ? digits : '';
}
function mapDrama(row) {
  const data = object(row);
  const id = firstText(data.id, data.videoId);
  const title = firstText(data.title, data.name, data.videoTitle);
  if (!numericID(id) || !title) return null;
  const tags = [], seen = new Set();
  const addTag = value => {
    const tag = truncate(tagText(value), 48);
    if (tag && !seen.has(tag) && tags.length < 16) { seen.add(tag); tags.push(tag); }
  };
  const category = firstText(data.categoryName, data.category) || '番剧';
  if (firstText(data.categoryName) && firstText(data.categoryName) !== category) addTag(data.categoryName);
  for (const value of [...list(data.tags), ...list(data.tagList), ...list(data.categoryTags)]) addTag(value);
  if (typeof data.tags === 'string') for (const value of data.tags.split(/[,，]/)) addTag(value);
  if (data.alias) addTag(data.alias);
  if (data.area) addTag(data.area);
  const year = leadingYear(firstText(data.year, data.publishDate));
  if (year) addTag(year + '年');
  for (const actor of list(data.actors)) addTag('声优 ' + truncate(tagText(actor), 32));
  if (typeof data.actors === 'string' && data.actors) addTag('声优 ' + truncate(data.actors, 32));
  const score = Number(firstText(data.bangumiRating, data.score));
  if (Number.isFinite(score) && score > 0 && score <= 10) addTag('评分 ' + score);
  const episodeCount = integer(firstText(data.episodeCount, data.totalEpisode, data.total));
  const item = { id: 'qingkong:' + id, title: truncate(title, 256), type: 'anime', description: truncate(firstText(data.summary, data.description, data.intro, data.desc), 12000), episodeCount: episodeCount || undefined, tags, category };
  const cover = coverURL(firstText(data.cover, data.coverLarge, data.coverSmall, data.coverThumb, data.backgroundImage));
  if (cover) item.cover = { url: cover, headers: { Referer: SITE + '/' } };
  if (Number.isFinite(score) && score > 0 && score <= 10) item.score = score;
  return item;
}

export default function createPlugin(hg) {
  const authCache = createCache(hg, 'qingkong.auth', { ttlSec: 86400 * 7, maxAgeMs: 86400000 * 7, swrMs: 0 });
  let queue = Promise.resolve();
  let active = null;
  let authToken = null;
  let refreshToken = null;
  let guestKey = null;
  let tokenDebug = 'none';

  function unwrap(value) {
    let current = value;
    for (let depth = 0; depth < 4; depth++) {
      const row = object(current);
      if ('value' in row && typeof row.value === 'object') { current = row.value; continue; }
      if ('v' in row && firstText(row.t)) { current = row.v; continue; }
      break;
    }
    return current;
  }
  async function savedToken() {
    if (authToken !== null) return authToken;
    const hit = await authCache.get('token', async () => null, { maxAgeMs: 86400000 * 7, swrMs: 0 });
    const value = object(unwrap(hit.value));
    authToken = firstText(unwrap(value.accessToken));
    refreshToken = firstText(unwrap(value.refreshToken));
    guestKey = firstText(unwrap(value.guestKey));
    tokenDebug = 'storage:' + (authToken ? authToken.length + ':' + authToken.slice(0, 6) : 'none');
    return authToken;
  }
  function authHeaders() { return { ...(authToken ? { Authorization: 'Bearer ' + authToken } : {}), ...(guestKey ? { 'X-Sorani-Guest-Key': guestKey } : {}) }; }

  globalThis.__hghubFetch = async (url, options = {}) => {
    const response = await hg.http.fetch({
      url: String(url), method: options.method || 'GET', headers: options.headers, body: options.body,
      responseType: 'text', signal: active?.signal, timeoutMs: options.timeoutMs || 15000,
      maxBytes: options.maxBytes || 16 * 1024 * 1024, retry: 0
    });
    return { status: response.status, headers: { get(name) { return response.headers[String(name).toLowerCase()] ?? null; } }, async text() { return text(response.data); } };
  };

  function run(ctx, task) {
    const next = queue.then(async () => { active = ctx; try { return await task(); } finally { if (active === ctx) active = null; } });
    queue = next.catch(() => {});
    return next;
  }

  async function api(route, values, ctx, maxBytes) {
    cancelled(hg, ctx);
    if (!authToken) await savedToken();
    const url = API + route + (values && Object.keys(values).length ? '?' + query(values) : '');
    let response;
    try {
      response = await hg.http.fetch({
        url, headers: { 'User-Agent': UA, Accept: 'application/json, text/plain, */*', 'Accept-Language': 'zh-CN,zh;q=0.9', Referer: SITE + '/', Origin: SITE, ...authHeaders() },
        responseType: 'text', signal: ctx.signal, timeoutMs: 8000, maxBytes: maxBytes || 8 * 1024 * 1024, retry: 1,
        credentials: 'omit', cache: { ttlSec: 300, staleIfErrorSec: 86400 }
      });
    } catch (error) {
      cancelled(hg, ctx);
      if (error?.code === 'CANCELLED') throw error;
      pluginError(hg, 'UPSTREAM_ERROR', '青空次元伺服器目前無法連線（api.sorani.cc），請稍後重試', { retryable: true, details: { cause: firstText(error?.message, error) } });
    }
    if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', '青空介面暫時不可用（HTTP ' + response.status + '）', { retryable: response.status >= 500, details: { status: response.status } });
    let data;
    try { data = JSON.parse(text(response.data)); }
    catch { pluginError(hg, 'UPSTREAM_CHANGED', '青空介面沒有回傳合法 JSON'); }
    const code = firstText(data?.code);
    if (code && code !== '200') pluginError(hg, 'UPSTREAM_ERROR', '青空介面拒絕了請求', { details: { code, message: firstText(data?.message, data?.msg) } });
    return data;
  }

  async function catalog(page, category, keyword, ctx) {
    const route = keyword ? '/video/search' : '/video';
    const values = { page: String(page), size: String(PAGE_SIZE) };
    if (keyword) values.keyword = keyword;
    else {
      if (category) values.categoryId = category;
      values.enabled = 'true';
      values.sortMode = 'latest';
      values.sortDesc = 'true';
    }
    const data = await api(route, values, ctx, keyword ? 16 * 1024 * 1024 : 8 * 1024 * 1024);
    const body = payload(data), rows = records(body);
    if (!rows || rows.length > 500) pluginError(hg, 'UPSTREAM_CHANGED', '青空目錄資料格式無效');
    const items = [], seen = new Set();
    for (const row of rows) {
      const item = mapDrama(row);
      if (!item) pluginError(hg, 'UPSTREAM_CHANGED', '青空目錄包含無效劇集');
      if (seen.has(item.id)) pluginError(hg, 'UPSTREAM_CHANGED', '青空目錄包含重複劇集');
      seen.add(item.id); items.push(item);
    }
    const total = integer(object(body).total);
    const hasMore = total > 0 ? page * PAGE_SIZE < total : rows.length >= PAGE_SIZE;
    if (hasMore && !items.length) pluginError(hg, 'UPSTREAM_CHANGED', '青空目錄分頁為空');
    return { items, hasMore };
  }

  async function detail(seriesID, ctx) {
    const data = await api('/video/' + encodeURIComponent(seriesID), null, ctx);
    const row = object(payload(data));
    const item = mapDrama(row);
    if (!item || item.id !== 'qingkong:' + seriesID) pluginError(hg, 'UPSTREAM_CHANGED', '青空詳情與請求劇集不符');
    const episodes = [], seenID = new Set(), seenOrder = new Set();
    for (const entry of list(row.episodes)) {
      const ep = object(entry);
      if (ep.enabled === false) continue;
      const epID = firstText(ep.episodeId, ep.id);
      if (!numericID(epID) || seenID.has(epID)) pluginError(hg, 'UPSTREAM_CHANGED', '青空分集包含無效或重複 ID');
      const order = integer(firstText(ep.episodeOrder)) || episodes.length + 1;
      if (seenOrder.has(order)) pluginError(hg, 'UPSTREAM_CHANGED', '青空分集編號重複');
      seenID.add(epID); seenOrder.add(order);
      episodes.push({ id: 'qingkong:' + seriesID + ':' + epID, index: order, title: firstText(ep.episodeLabel, ep.title, ep.displayTitle) || '第 ' + order + ' 集' });
    }
    episodes.sort((a, b) => a.index - b.index);
    if (!episodes.length) pluginError(hg, 'UPSTREAM_CHANGED', '青空詳情沒有分集');
    return { ...item, playlists: [{ id: 'main', episodes }] };
  }

  async function playback(episodeID, ctx) {
    const data = await api('/video/episode/' + encodeURIComponent(episodeID) + '/play', { lineCode: LINE }, ctx);
    tokenDebug = 'play:' + (authToken ? authToken.length + ':' + authToken.slice(0, 6) : 'none');
    const row = object(payload(data));
    const address = firstText(row.playUrl, row.url);
    if (!address) {
      const message = firstText(row.message);
      if (message || row.canPlay === false) pluginError(hg, 'AUTH_REQUIRED', '青空播放被拒 (token=' + tokenDebug + ', msg=' + text(message) + ')', { details: { message: message || '请先登录', token: tokenDebug } });
      pluginError(hg, 'UPSTREAM_CHANGED', '青空未返回播放位址');
    }
    if (!/^https?:\/\//i.test(address)) pluginError(hg, 'UPSTREAM_CHANGED', '青空播放位址無效');
    const format = /\.m3u8(?:$|[?#])/i.test(address) ? 'hls' : 'progressive';
    return { streams: [{ url: address, format, headers: { Referer: SITE + '/', Origin: SITE, 'User-Agent': UA } }], servers: [{ id: LINE, label: '日文線路' }] };
  }

  async function refreshAuth(ctx) {
    if (!refreshToken) return false;
    const response = await hg.http.fetch({
      url: API + '/auth/refresh', method: 'POST',
      headers: { 'User-Agent': UA, Accept: 'application/json', Referer: SITE + '/', Authorization: 'Bearer ' + refreshToken },
      responseType: 'text', signal: ctx.signal, timeoutMs: 12000, maxBytes: 1024 * 1024, retry: 0
    });
    if (!response.ok) return false;
    let data;
    try { data = JSON.parse(text(response.data)); } catch { return false; }
    if (data?.code && data.code !== 200) return false;
    const token = firstText(object(data.data).token);
    if (!token) return false;
    authToken = token;
    refreshToken = firstText(object(data.data).refreshToken) || refreshToken;
    tokenDebug = 'refreshed:' + token.length + ':' + token.slice(0, 6);
    await authCache.set('token', { accessToken: token, refreshToken, expireTime: firstText(object(data.data).expireTime) });
    return true;
  }

  function profileFromToken() {
    if (!authToken) return null;
    const parts = authToken.split('.');
    if (parts.length < 2) return null;
    try {
      const raw = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'));
      const payload = JSON.parse(raw);
      const id = firstText(payload.sub, payload.userId, payload.uid, payload.id);
      if (!id) return null;
      return { id, name: firstText(payload.username, payload.nickname, payload.name, id), description: '' };
    } catch { return null; }
  }

  async function profile(ctx) {
    if (!authToken) await savedToken();
    const fromToken = profileFromToken();
    if (fromToken) return fromToken;
    const response = await hg.http.fetch({
      url: API + '/user/profile',
      headers: { 'User-Agent': UA, Accept: 'application/json', Referer: SITE + '/', ...authHeaders() },
      responseType: 'text', signal: ctx.signal, timeoutMs: 12000, maxBytes: 1024 * 1024, retry: 0,
      credentials: 'omit', cache: { ttlSec: 300, staleIfErrorSec: 86400 }
    });
    if (response.status === 401) { if (!authToken) return null; authToken = null; return null; }
    if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', '青空帳號介面暫時不可用 (status=' + response.status + ', body=' + text(response.data).slice(0, 100) + ')', { details: { status: response.status, token: tokenDebug, body: text(response.data).slice(0, 120) } });
    let data;
    try { data = JSON.parse(text(response.data)); }
    catch { pluginError(hg, 'UPSTREAM_CHANGED', '青空帳號介面格式無效'); }
    const row = object(data.data || data.user || data);
    const id = firstText(row.id, row.userId, row.uid);
    if (!id) return null;
    return { id, name: firstText(row.nickname, row.username, row.name, id), description: firstText(row.signature, row.bio) || undefined };
  }

  function parseEpisode(id) {
    const parts = text(id).split(':');
    if (parts.length !== 3 || parts[0] !== 'qingkong' || !numericID(parts[1]) || !numericID(parts[2])) return null;
    return { seriesID: parts[1], episodeID: parts[2] };
  }

  return {
    home: {
      async getSections(params, ctx) {
        const settled = await Promise.allSettled(CATEGORIES.map(category => catalog(1, category.id, '', ctx)));
        const items = [];
        for (let index = 0; index < settled.length; index++) {
          const entry = settled[index];
          if (entry.status === 'fulfilled') items.push({ id: CATEGORIES[index].id, title: CATEGORIES[index].label, layout: 'row', imageAspect: 'portrait', items: entry.value.items });
        }
        if (!items.length) throw settled.find(entry => entry.status === 'rejected').reason;
        return { items, next: null };
      }
    },
    catalog: {
      getCategories() { return CATEGORIES.map(category => ({ ...category })); },
      async list({ categoryId, cursor }, ctx) {
        const category = CATEGORIES.find(item => item.id === categoryId);
        if (!category) pluginError(hg, 'INVALID_ARGUMENT', '未知青空分類');
        let state = {};
        if (cursor) { try { state = JSON.parse(cursor); } catch { pluginError(hg, 'INVALID_ARGUMENT', '分頁游標無效'); } }
        const page = integer(state.page) || 1;
        const result = await catalog(page, category.id, '', ctx);
        return { items: result.items, next: result.hasMore ? JSON.stringify({ page: page + 1 }) : null };
      }
    },
    search: {
      async search({ query }, ctx) {
        const keyword = truncate(query, 256);
        if (!keyword) return { items: [], next: null };
        const result = await run(ctx, () => catalog(1, '', keyword, ctx));
        return { items: result.items, next: null, total: result.items.length };
      }
    },
    auth: {
      getMethods() {
        if (!hg.env.features.includes('webview') || !hg.webview) return { methods: [], registerUrl: SITE };
        return { methods: [{ id: 'web', label: '網頁登入（青空官網）' }], registerUrl: SITE };
      },
      async submit({ methodId }, ctx) {
        if (methodId !== 'web') pluginError(hg, 'INVALID_ARGUMENT', '未知登入方式');
        const result = await hg.webview.open({
          url: SITE, title: '青空次元登入',
          doneWhen: { localStorageKey: 'sorani_auth_token' }, timeoutSec: 300
        });
        const storage = object(result).localStorage;
        guestKey = firstText(storage?.sorani_guest_key) || guestKey;
        const raw = firstText(storage?.sorani_auth_token);
        if (raw) {
          try {
            const saved = JSON.parse(raw), accessToken = firstText(saved.accessToken);
            if (accessToken) {
              authToken = accessToken;
              refreshToken = firstText(saved.refreshToken);
              tokenDebug = 'webview:' + accessToken.length + ':' + accessToken.slice(0, 6);
              await authCache.set('token', { accessToken, refreshToken, guestKey, expireTime: firstText(saved.expireTime) });
            }
          } catch {}
        }
        const user = await profile(ctx);
        if (!user) pluginError(hg, 'AUTH_INVALID', '青空尚未確認登入，請重試');
        return { status: 'ok', user };
      },
      async getProfile(params, ctx) { return profile(ctx); },
      async logout() { authToken = null; await authCache.invalidate('token'); await hg.cookies.clear({ url: SITE }); await hg.cookies.clear({ url: API }); }
    },
    media: {
      async getDetail({ id }, ctx) {
        const seriesID = text(id).startsWith('qingkong:') ? text(id).slice(9) : text(id);
        if (!numericID(seriesID)) pluginError(hg, 'INVALID_ARGUMENT', '青空劇集 ID 無效');
        return detail(seriesID, ctx);
      },
      async resolvePlayback({ episodeId }, ctx) {
        const parsed = parseEpisode(episodeId);
        if (!parsed) pluginError(hg, 'INVALID_ARGUMENT', '青空分集 ID 無效');
        return playback(parsed.episodeID, ctx);
      },
      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (parsed.hostname !== 'www.sorani.net' && parsed.hostname !== 'sorani.net') return null;
          const match = /^\/video\/([0-9]{1,64})$/.exec(parsed.pathname);
          return match ? { mediaId: 'qingkong:' + match[1] } : null;
        } catch { return null; }
      }
    }
  };
}
