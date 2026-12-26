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
  updateUrl: 'https://raw.githubusercontent.com/davncl-star/hghub-hongguo-plugins/main/dist/pornhub.js',
  id: 'zhenguojian.pornhub',
  name: 'Pornhub',
  version: '0.6.22',
  protocol: 1,
  description: 'Pornhub：分类、搜索、详情与 HLS 播放。',
  author: 'CoderL98/hghub-plugins (adapted)',
  kind: 'source',
  mature: true,
  linkDomains: ['pornhub.com', 'cn.pornhub.com', 'www.pornhub.com'],
  defaultHeaders: {
    Referer: 'https://cn.pornhub.com/',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  },
  timeouts: { read: 20, playback: 30 },
  homepage: 'https://github.com/CoderL98/hghub-plugins',
};

const SITE = 'https://cn.pornhub.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const TABS = [
  { id: 'sy', label: '首页' },
  { id: 'cm', label: '最新' },
  { id: 'mv', label: '最多观看' },
  { id: 'ht', label: '最热' },
  { id: 'tr', label: '最高评分' },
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
    if (typeof res.data !== 'string' || !res.data) fail('UPSTREAM_CHANGED', '页面内容为空');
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
    try {
      const u = new URL(absUrl(href));
      return u.pathname + (u.search || '');
    } catch (_) {
      return String(href || '');
    }
  }

  function pageOf(cursor) {
    const n = parseInt(cursor || '1', 10);
    return Number.isFinite(n) && n > 0 ? n : 1;
  }

  function parseCards(html) {
    const doc = hg.html.parse(html);
    const items = [];
    const nodes = doc.select('li.videoBox, li.pcVideoListItem, li.videoblock');
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i].first('.phimage a.img') || nodes[i].first('a');
      const titleA = nodes[i].first('.title a') || a;
      const href = a && a.attr('href');
      const title = titleA && (titleA.attr('title') || titleA.text());
      if (!href || !title) continue;
      const img = nodes[i].first('.phimage a.img img') || nodes[i].first('img');
      const cover = img && (img.attr('data-mediumthumb') || img.attr('data-src') || img.attr('src'));
      const dur = nodes[i].first('.duration');
      const item = { id: pathId(href), title: title.trim(), type: 'movie' };
      if (cover) item.cover = absUrl(cover);
      if (dur) {
        const note = dur.text().trim();
        if (note) item.badge = note.slice(0, 8);
      }
      items.push(item);
    }
    return items;
  }

  function isPluginError(e) {
    return !!(e && typeof e.code === 'string');
  }

  // 极简正则兜底：即使宿主 HTML 解析器在超大页面上抛错，catalog.list 仍返回可传递的普通对象。
  function parseCardsFallback(html) {
    const items = [];
    const re = /<li[^>]*class="[^"]*(?:videoBox|pcVideoListItem|videoblock)[^"]*"[^>]*>([\s\S]*?)<\/li>/gi;
    let match;
    while ((match = re.exec(html)) && items.length < 40) {
      const block = match[1];
      const hrefM = block.match(/href="([^"#]*\/view_video\.php[^"]*)"/) || block.match(/href="([^"]+)"/);
      const titleM = block.match(/title="([^"]+)"/) || block.match(/<a[^>]*>([^<]{4,})<\/a>/);
      const imgM = block.match(/(?:data-mediumthumb|data-src|src)="(https?:[^"]+\.jpg[^"]*)"/);
      if (!hrefM || !titleM || !titleM[1].trim()) continue;
      const item = { id: pathId(hrefM[1]), title: titleM[1].trim(), type: 'movie' };
      if (imgM) item.cover = absUrl(imgM[1]);
      items.push(item);
    }
    return items;
  }

  function parseCardsSafe(html) {
    try { return parseCards(html); }
    catch (err) {
      hg.log.warn('HTML 解析降级为正则', String(err && err.message || err));
      return parseCardsFallback(html);
    }
  }

  function listUrl(id, page) {
    if (id === 'sy') {
      return origin() + '/video?' + (page > 1 ? 'page=' + page : '');
    }
    return origin() + '/video?o=' + encodeURIComponent(id) + (page > 1 ? '&page=' + page : '');
  }

  return {
    endpoints: { list() { return [{ id: 'main', label: '主站', url: SITE }]; } },

    home: {
      async getSections(params, ctx) {
        const html = await fetchHtml(listUrl('sy', 1), ctx);
        return { items: [{ id: 'home', title: '首页', layout: 'grid', items: parseCardsSafe(html) }], next: null };
      },
    },

    catalog: {
      async getCategories() {
        return TABS.map(function (t) { return { id: t.id, label: t.label }; });
      },
      async list(params, ctx) {
        const id = (params && params.categoryId) || 'sy';
        const page = pageOf(params && params.cursor);
        try {
          const html = await fetchHtml(listUrl(id, page), ctx);
          const items = parseCardsSafe(html);
          return { items, next: items.length ? String(page + 1) : null };
        } catch (err) {
          // 上游错误用 PluginError 正常上报；其它未预期例外一律降级，避免运行时崩溃报「已重建」。
          if (isPluginError(err)) throw err;
          hg.log.warn('catalog.list 降级为空页', String(err && err.message || err));
          return { items: [], next: null };
        }
      },
    },

    search: {
      async search(params, ctx) {
        const q = params && params.query ? String(params.query).trim() : '';
        if (!q) return { items: [], next: null };
        const page = pageOf(params && params.cursor);
        const html = await fetchHtml(origin() + '/video/search?search=' + encodeURIComponent(q) + '&page=' + page, ctx);
        const items = parseCardsSafe(html);
        return { items, next: items.length ? String(page + 1) : null };
      },
    },

    media: {
      async getDetail(params, ctx) {
        const id = params && params.id;
        if (!id) fail('INVALID_ARGUMENT', '缺少作品 ID');
        const html = await fetchHtml(absUrl(id), ctx);
        let doc;
        try { doc = hg.html.parse(html); } catch (err) { fail('UPSTREAM_CHANGED', '详情页面解析失败'); }
        const titleEl = doc.first('h1') || doc.first('.title span') || doc.first('title');
        const title = titleEl ? titleEl.text().trim() : String(id);
        return {
          id: pathId(id),
          title,
          type: 'movie',
          playlists: [{
            id: 'main',
            label: '默认',
            episodes: [{ id: pathId(id), index: 1, episodeNumber: 1, label: '播放' }],
          }],
        };
      },

      async resolvePlayback(params, ctx) {
        const episodeId = params && params.episodeId;
        if (!episodeId) fail('INVALID_ARGUMENT', '缺少分集 ID');
        const html = await fetchHtml(absUrl(episodeId), ctx);
        const m = html.match(/var flashvars_.* = \{([\s\S]*?)\};/);
        if (!m) fail('UPSTREAM_CHANGED', '未找到播放配置');
        let json;
        try { json = JSON.parse('{' + m[1] + '}'); } catch (_) { fail('UPSTREAM_CHANGED', '播放配置不是 JSON'); }
        const defs = Array.isArray(json.mediaDefinitions) ? json.mediaDefinitions : [];
        const streams = [];
        for (let i = 0; i < defs.length; i++) {
          const e = defs[i];
          if (!e || e.format !== 'hls' || !e.videoUrl) continue;
          streams.push({
            url: e.videoUrl,
            kind: 'media',
            format: 'hls',
            label: String(e.quality || 'hls'),
            headers: headers()
          });
        }
        if (!streams.length) fail('UPSTREAM_CHANGED', '未解析到 HLS 地址');
        return { streams: streams.slice(0, 16) };
      },
    },
  };
}
