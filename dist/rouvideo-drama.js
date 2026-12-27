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
  category: 'adult-short',
  mature: true,
  updateUrl: 'https://raw.githubusercontent.com/davncl-star/hghub-hongguo-plugins/main/dist/rouvideo-drama.js',
  id: 'zhenguojian.rouvideodrama',
  name: '肉視頻短劇',
  version: '0.6.22',
  protocol: 1,
  kind: 'source',
  description: '肉視頻 AI 短劇：推薦、標籤分類、搜尋、分集與 PNG-HLS 播放',
  homepage: 'https://rou.video/series',
  defaultHeaders: { Referer: 'https://rou.video/' },
  timeouts: { read: 30, playback: 60 },
  linkDomains: ['rou.video'],
  requires: [{ type: 'feature', name: 'transform.segment' }],
};

const BASE = 'https://rou.video';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
const ID = /^[a-z0-9]{10,40}$/;
const SERIES_PATH = /^\/s\/([a-z0-9]{10,40})$/;
const TRANSFORM = 'rou-png-hls';
const TAGS = [
  { id: 'AI短劇', label: 'AI短劇' },
  { id: '現代', label: '現代' },
  { id: '都市', label: '都市' },
  { id: '熟女', label: '熟女' },
];

function text(value) { return value == null ? '' : String(value).trim(); }
function truncate(value, limit) { const chars = [...text(value)]; return chars.length > limit ? chars.slice(0, limit).join('') : chars.join(''); }

function pngPayload(bytes) {
  if (bytes.length < 16 || bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) return bytes;
  let offset = 8;
  while (offset + 8 <= bytes.length) {
    const length = ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
    const type = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]);
    if (type === 'roUd') return bytes.subarray(offset + 8, offset + 8 + length);
    if (type === 'IEND') break;
    offset += 12 + length;
  }
  return bytes;
}

const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CODE_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

// Minimal zlib/DEFLATE decoder (RFC 1950/1951) for the small PNG-wrapped playlists.
function inflate(data) {
  let pos = 0;
  if (data.length > 2 && (data[0] & 0x0f) === 8 && ((data[0] << 8) | data[1]) % 31 === 0) pos = 2;
  let bitBuffer = 0, bitCount = 0;
  const out = [];
  function bit() {
    if (bitCount === 0) { bitBuffer = data[pos++]; bitCount = 8; }
    const value = bitBuffer & 1; bitBuffer >>= 1; bitCount--;
    return value;
  }
  function bits(count) { let value = 0; for (let i = 0; i < count; i++) value |= bit() << i; return value; }
  function tree(lengths) {
    const counts = new Array(16).fill(0);
    for (const length of lengths) counts[length]++;
    counts[0] = 0;
    const offsets = new Array(16).fill(0);
    for (let i = 1; i < 16; i++) offsets[i] = offsets[i - 1] + counts[i - 1];
    const symbols = new Array(lengths.length);
    for (let symbol = 0; symbol < lengths.length; symbol++) if (lengths[symbol]) symbols[offsets[lengths[symbol]]++] = symbol;
    return { counts, symbols };
  }
  function decode(current) {
    let code = 0, first = 0, index = 0;
    for (let length = 1; length < 16; length++) {
      code |= bit();
      const count = current.counts[length];
      if (code - count < first) return current.symbols[index + (code - first)];
      index += count; first = (first + count) << 1; code <<= 1;
    }
    throw new Error('inflate: invalid code');
  }
  let final = 0;
  while (!final) {
    final = bits(1);
    const type = bits(2);
    if (type === 0) {
      bitCount = 0;
      const length = data[pos] | (data[pos + 1] << 8);
      pos += 4;
      for (let i = 0; i < length; i++) out.push(data[pos++]);
      continue;
    }
    let literalTree, distanceTree;
    if (type === 1) {
      const lengths = [];
      for (let i = 0; i < 288; i++) lengths.push(i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8);
      literalTree = tree(lengths);
      distanceTree = tree(new Array(30).fill(5));
    } else {
      const hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4;
      const codeLengths = new Array(19).fill(0);
      for (let i = 0; i < hclen; i++) codeLengths[CODE_ORDER[i]] = bits(3);
      const codeTree = tree(codeLengths);
      const lengths = [];
      while (lengths.length < hlit + hdist) {
        const symbol = decode(codeTree);
        if (symbol < 16) lengths.push(symbol);
        else if (symbol === 16) { const previous = lengths[lengths.length - 1]; for (let i = 0, repeat = 3 + bits(2); i < repeat; i++) lengths.push(previous); }
        else if (symbol === 17) { for (let i = 0, repeat = 3 + bits(3); i < repeat; i++) lengths.push(0); }
        else { for (let i = 0, repeat = 11 + bits(7); i < repeat; i++) lengths.push(0); }
      }
      literalTree = tree(lengths.slice(0, hlit));
      distanceTree = tree(lengths.slice(hlit));
    }
    for (;;) {
      const symbol = decode(literalTree);
      if (symbol === 256) break;
      if (symbol < 256) { out.push(symbol); continue; }
      const lengthIndex = symbol - 257;
      const length = LENGTH_BASE[lengthIndex] + bits(LENGTH_EXTRA[lengthIndex]);
      const distanceIndex = decode(distanceTree);
      const distance = DIST_BASE[distanceIndex] + bits(DIST_EXTRA[distanceIndex]);
      const start = out.length - distance;
      for (let i = 0; i < length; i++) out.push(out[start + i]);
    }
  }
  return Uint8Array.from(out);
}

function unzlib(payload) {
  for (let offset = 0; offset < 4 && offset + 1 < payload.length; offset++) {
    if ((payload[offset] & 0x0f) === 8 && (((payload[offset] << 8) | payload[offset + 1]) % 31 === 0)) {
      return inflate(payload.subarray(offset));
    }
  }
  throw new Error('no zlib header');
}

function mpegTs(payload) {
  if (payload[0] === 0x47) return payload;
  for (let offset = 1; offset < 4 && offset < payload.length; offset++) {
    if (payload[offset] === 0x47 && (payload.length - offset) % 188 === 0) return payload.subarray(offset);
  }
  return payload;
}

export default function createPlugin(hg) {
  function fail(code, message) {
    throw new hg.PluginError(code, message);
  }

  function absURL(value) {
    const raw = text(value);
    if (!raw) return '';
    try {
      const u = new URL(raw, BASE);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
      return u.href;
    } catch (e) {
      return '';
    }
  }

  function coverRef(value) {
    const url = absURL(value);
    if (!url) return null;
    return { url: stableImageRef(url), headers: { Referer: BASE + '/' } };
  }

  async function fetchDoc(path, ctx, opts) {
    const o = opts || {};
    const res = await hg.http.fetch({
      url: BASE + path,
      method: 'GET',
      headers: { Referer: BASE + '/', 'User-Agent': UA },
      responseType: 'text',
      signal: ctx && ctx.signal,
      timeoutMs: 28000,
      maxBytes: 8 * 1024 * 1024,
      retry: 1,
      credentials: 'omit',
    });
    if (res.status === 404) fail('NOT_FOUND', 'AI短劇作品或分集不存在');
    if (!res.ok) fail('UPSTREAM_ERROR', 'rou.video 請求失敗（HTTP ' + res.status + '）');
    const html = text(res.data);
    if (!html) fail('UPSTREAM_CHANGED', 'rou.video 頁面為空');
    return hg.html.parse(html);
  }

  function pageOf(cursor) {
    const n = cursor == null || cursor === '' ? 1 : Number(cursor);
    if (!Number.isSafeInteger(n) || n < 1 || n > 100000) fail('INVALID_ARGUMENT', '分頁游標無效');
    return n;
  }

  function cards(root) {
    const items = [];
    const seen = new Set();
    if (!root) return items;
    const links = root.select('a[href]');
    for (let i = 0; i < links.length; i++) {
      const a = links[i];
      const m = SERIES_PATH.exec(text(a.attr('href')));
      if (!m) continue;
      const id = m[1];
      const img = a.first('img');
      const title = text(a.first('h3') ? a.first('h3').text() : '');
      const cover = coverRef(img ? (img.attr('src') || img.attr('data-src')) : '');
      if (!title || !cover || !/AI短劇/.test(text(a.text())) || seen.has(id)) continue;
      seen.add(id);
      items.push({ id: id, title: truncate(title, 256), type: 'series', cover: cover });
    }
    return items;
  }

  function pageInfo(doc, page) {
    let totalPages = page;
    const links = doc.select('main a[href]');
    for (let i = 0; i < links.length; i++) {
      const m = /(?:[?&])page=(\d+)/.exec(text(links[i].attr('href')));
      if (m) totalPages = Math.max(totalPages, Number(m[1]));
    }
    return { page: page, totalPages: totalPages, hasNext: totalPages > page };
  }

  function pickSection(doc, heading) {
    const sections = doc.select('main section');
    for (let i = 0; i < sections.length; i++) {
      const h2 = sections[i].first('h2');
      if (h2 && text(h2.text()) === heading) return sections[i];
    }
    return null;
  }

  function nextCursor(info) {
    return info.hasNext ? String(info.page + 1) : null;
  }

  async function recommend(ctx) {
    const doc = await fetchDoc('/home', ctx);
    const main = doc.first('main');
    if (!main) fail('UPSTREAM_CHANGED', 'AI短劇列表解析失敗');
    const section = pickSection(doc, 'AI短劇');
    if (!section) fail('UPSTREAM_CHANGED', 'AI短劇列表解析失敗');
    const items = cards(section);
    if (!items.length) fail('UPSTREAM_CHANGED', 'AI短劇列表解析失敗');
    return { items: items, next: null };
  }

  async function seriesList(tag, page, ctx) {
    const doc = await fetchDoc('/series?tag=' + encodeURIComponent(tag) + '&page=' + page, ctx);
    const main = doc.first('main');
    if (!main) fail('UPSTREAM_CHANGED', 'AI短劇列表解析失敗');
    const items = cards(main);
    if (!items.length && page === 1) fail('UPSTREAM_CHANGED', 'AI短劇列表解析失敗');
    const info = pageInfo(doc, page);
    return { items: items, next: nextCursor(info) };
  }

  function tagOf(categoryId) {
    const raw = text(categoryId);
    if (raw === 'latest') return 'AI短劇';
    if (raw.indexOf('tag:') === 0) {
      const tag = raw.slice(4);
      if (TAGS.some(function (t) { return t.id === tag; })) return tag;
    }
    return '';
  }

  async function loadFeed(sectionId, page, ctx) {
    const raw = text(sectionId);
    if (raw === 'recommend') {
      if (page > 1) return { items: [], next: null };
      return recommend(ctx);
    }
    const tag = tagOf(raw);
    if (!tag) fail('INVALID_ARGUMENT', '未知分類');
    return seriesList(tag, page, ctx);
  }

  async function detail(value, ctx) {
    const id = text(value);
    if (!ID.test(id)) fail('INVALID_ARGUMENT', '作品 ID 無效');
    const doc = await fetchDoc('/s/' + id, ctx);
    const title = text(doc.first('h1') ? doc.first('h1').text() : '');
    const metaCover = doc.first('meta[property="og:image"]');
    const cover = coverRef(metaCover ? metaCover.attr('content') : '');
    if (!title || !cover) fail('UPSTREAM_CHANGED', 'AI短劇詳情解析失敗');
    const grid = pickSection(doc, '選集');
    if (!grid) fail('UPSTREAM_CHANGED', 'AI短劇詳情解析失敗');
    const found = [];
    const seen = new Set();
    const links = grid.select('a[href^="/v/"]');
    for (let i = 0; i < links.length; i++) {
      const m = /^\/v\/([a-z0-9]{10,40})$/.exec(text(links[i].attr('href')));
      const match = /^第\s*(\d+)\s*集/.exec(text(links[i].text()));
      if (!m || !match || seen.has(m[1])) fail('UPSTREAM_CHANGED', 'AI短劇詳情解析失敗');
      seen.add(m[1]);
      found.push({ id: m[1], title: match[0], order: Number(match[1]) });
    }
    found.sort(function (a, b) { return a.order - b.order; });
    if (!found.length || found.some(function (c, i) { return c.order !== i + 1; })) fail('UPSTREAM_CHANGED', 'AI短劇詳情解析失敗');
    const descMeta = doc.first('meta[name="description"]');
    const description = text(descMeta ? descMeta.attr('content') : '');
    const item = { id: id, title: truncate(title, 256), type: 'series', cover: cover };
    if (description) item.description = truncate(description, 1000);
    item.playlists = [{
      id: 'main',
      label: '預設',
      kind: 'main',
      episodes: found.map(function (c, i) {
        return { id: c.id, index: i + 1, episodeNumber: c.order, label: String(c.order), title: c.title };
      }),
    }];
    item.episodeCount = found.length;
    return item;
  }

  return {
    endpoints: { list() { return [{ id: 'main', label: '主站', url: BASE + '/' }]; } },

    home: {
      async getSections(params, ctx) {
        const sections = [];
        const recommended = await recommend(ctx);
        sections.push({ id: 'recommend', title: 'AI短劇推薦', layout: 'row', imageAspect: 'portrait', items: recommended.items.slice(0, 24) });
        const latest = await seriesList('AI短劇', 1, ctx);
        sections.push({ id: 'latest', title: '最新短劇', layout: 'row', imageAspect: 'portrait', items: latest.items.slice(0, 24), next: latest.next });
        return { items: sections, next: null };
      },
      async listSection(params, ctx) {
        return loadFeed(params && params.sectionId, pageOf(params && params.cursor), ctx);
      },
    },

    catalog: {
      async getCategories() {
        const out = [{ id: 'latest', label: '最新' }];
        for (const tag of TAGS) out.push({ id: 'tag:' + tag.id, label: tag.label });
        return out;
      },
      async list(params, ctx) {
        const categoryId = text(params && params.categoryId) || 'latest';
        if (!tagOf(categoryId)) fail('INVALID_ARGUMENT', '未知分類');
        return loadFeed(categoryId, pageOf(params && params.cursor), ctx);
      },
    },

    search: {
      async search(params, ctx) {
        const keyword = truncate(params && params.query, 80).trim();
        if (!keyword) return { items: [], next: null };
        const page = pageOf(params && params.cursor);
        const doc = await fetchDoc('/search?q=' + encodeURIComponent(keyword) + '&tab=series&page=' + page, ctx);
        const main = doc.first('main');
        if (!main) fail('UPSTREAM_CHANGED', 'AI短劇列表解析失敗');
        const info = pageInfo(doc, page);
        return { items: cards(main), next: nextCursor(info) };
      },
    },

    media: {
      async getDetail(params, ctx) {
        return detail(params && params.id, ctx);
      },
      async resolvePlayback(params, ctx) {
        const episodeId = text(params && params.episodeId);
        if (!ID.test(episodeId)) fail('INVALID_ARGUMENT', '分集 ID 無效');
        return {
          streams: [{
            url: BASE + '/api/hls/' + episodeId,
            kind: 'media',
            format: 'hls',
            label: '原畫',
            headers: { Referer: BASE + '/v/' + episodeId, 'User-Agent': UA },
            transforms: {
              playlist: { type: 'plugin', name: TRANSFORM },
              segment: { type: 'plugin', name: TRANSFORM },
            },
          }],
          expiresAt: Date.now() + 3600000,
        };
      },
      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (!/(^|\.)rou\.video$/i.test(parsed.hostname)) return null;
          const m = /^\/s\/([a-z0-9]{10,40})\/?$/.exec(parsed.pathname);
          return m ? { mediaId: m[1] } : null;
        } catch (e) {
          return null;
        }
      },
    },

    transformResource({ kind, data }) {
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
      const payload = pngPayload(bytes);
      if (kind === 'playlist') {
        const playlist = new TextDecoder().decode(unzlib(payload));
        if (!playlist.includes('#EXTM3U')) throw new Error('RouVideo: playlist payload is not HLS');
        return { data: new TextEncoder().encode(playlist), contentType: 'application/vnd.apple.mpegurl' };
      }
      if (kind === 'segment') return { data: mpegTs(payload), contentType: 'video/mp2t' };
      return { data: bytes };
    },
  };
}
