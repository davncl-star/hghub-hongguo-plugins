globalThis.fetch = globalThis.fetch || ((url, options) => globalThis.__hghubFetch ? globalThis.__hghubFetch(url, options) : Promise.reject(new Error("host fetch is not ready")));
export const meta = {
  id: 'zhenguojian.beabox',
  name: '笔盒',
  version: '0.5.0',
  protocol: 1,
  kind: 'source',
  description: '笔盒影视（beabox）站源移植',
  homepage: 'https://bh4066.top/',
  defaultHeaders: { Referer: 'https://bh4066.top/', 'User-Agent': 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36' },
  timeouts: { read: 20, detail: 20, playback: 20 }
};

const BASE = 'https://bh4066.top';
const UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
const KEY_HEX = 'f6322fa1c064370ea40c8cdc20649f8e';
const SITE_KEY = 'guoapp.beabox.site';
const COVER_TRANSFORM = 'beabox-cover';
const COVER_XOR_KEY = 18;
const COVER_DECRYPT_BYTES = 4096;
let categoryCache = [{ id: 'all', label: '全部' }];

function object(value) { return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
function text(value) { return value == null ? '' : String(value).trim(); }
function firstText(...values) { for (const value of values) { const out = text(value); if (out) return out; } return ''; }
function integer(value) { const n = Number(value); return Number.isSafeInteger(n) && n > 0 ? n : 0; }
function truncate(value, limit) { const chars = [...text(value)]; return chars.length > limit ? chars.slice(0, limit).join('') : chars.join(''); }
function pluginError(hg, code, message, options) { throw new hg.PluginError(code, message, options); }
function cancelled(hg, ctx) { if (ctx && ctx.signal && ctx.signal.aborted) pluginError(hg, 'CANCELLED', '操作已取消'); }
function safeJSON(body) { return String(body).replace(/(^|[:,\s])(\d{16,})(?=\s*[,}\]])/g, '$1"$2"'); }
function validId(id) { return /^[A-Za-z0-9]{1,64}$/.test(text(id)); }
function escapeQuery(textValue) { return encodeURIComponent(String(textValue)).replace(/%20/g, '+'); }
function queryString(values) { return Object.keys(values).sort().map(key => escapeQuery(key) + '=' + escapeQuery(values[key])).join('&'); }
function absoluteURL(value, site) {
  const raw = text(value);
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('//')) return 'https:' + raw;
  return site.replace(/\/+$/, '') + '/' + raw.replace(/^\//, '');
}

function decodePayload(hg, data) {
  if (typeof data !== 'string') return object(data);
  if (!/^[0-9a-f]+$/i.test(data) || data.length < 64 || data.length % 2 !== 0) {
    try { return JSON.parse(safeJSON(data)); } catch { pluginError(hg, 'UPSTREAM_CHANGED', '笔盒回传格式无效'); }
  }
  const raw = hg.codec.hexDecode(data);
  const plain = hg.crypto.aesDecrypt({ mode: 'cbc', key: hg.codec.hexDecode(KEY_HEX), iv: raw.slice(0, 16), padding: 'pkcs7' }, raw.slice(16));
  try { return JSON.parse(safeJSON(hg.codec.utf8Decode(plain))); }
  catch { pluginError(hg, 'UPSTREAM_CHANGED', '笔盒加密资料无法解析'); }
}

function rowsOf(value) {
  const row = object(value);
  if (Array.isArray(value)) return value;
  for (const key of ['list', 'rows', 'records', 'data', 'vods']) if (Array.isArray(row[key])) return row[key];
  return [];
}

function mapItem(hg, row, site) {
  const data = object(row);
  const id = firstText(data.vodId, data.id);
  if (!validId(id)) return null;
  const tags = String(firstText(data.vodClass, data.class, data.tags)).split(/[,，、]/).map(tag => tag.trim()).filter(Boolean).slice(0, 16);
  const cover = absoluteURL(firstText(data.vodPic, data.cover, data.pic), site);
  const year = /^(\d{4})/.exec(firstText(data.vodTime, data.year))?.[1];
  const item = {
    id: 'beabox:' + id, title: truncate(firstText(data.vodName, data.name, data.title), 256), type: 'video',
    description: truncate(firstText(data.vodContent, data.description, data.intro), 12000),
    category: tags[0] || '', tags, year: year ? integer(year) : 0
  };
  if (cover) item.cover = { url: cover, headers: { Referer: site + '/' }, transform: { type: 'plugin', name: COVER_TRANSFORM } };
  if (data.heatValue != null) item.heat = String(data.heatValue);
  return item;
}

function playGroups(row) {
  const raw = row.vodPlaySource != null ? row.vodPlaySource : row.vodPlay;
  const groups = [];
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const key of Object.keys(raw).sort()) groups.push({ name: key, entries: Array.isArray(raw[key]) ? raw[key] : [raw[key]] });
  } else if (Array.isArray(raw)) groups.push({ name: '', entries: raw });
  else if (text(raw)) groups.push({ name: '', entries: [{ url: raw }] });
  return groups;
}

function entriesOf(row) {
  let best = [], bestScore = -1;
  for (const group of playGroups(object(row))) {
    const entries = group.entries.map(entry => {
      const data = object(entry);
      return { url: firstText(data.url, data.playUrl), from: firstText(data.from, data.playerFrom, group.name), flag: firstText(data.flag, data.title), needParse: data.playNeedParse === true || data.needParse === true };
    }).filter(entry => entry.url);
    const score = entries.length;
    if (score > bestScore || (score === bestScore && group.name === 'beabox-app')) { best = entries; bestScore = score; }
  }
  return best;
}

export default function createPlugin(hg) {
  let activeSite = '';

  async function fetchRaw(url, ctx, method, body) {
    cancelled(hg, ctx);
    const response = await hg.http.fetch({
      url, method: method || 'GET', body: body ? { json: body } : undefined,
      headers: { 'User-Agent': UA, Accept: 'application/json, text/plain, */*', Referer: (new URL(url)).origin + '/' },
      responseType: 'text', signal: ctx && ctx.signal, timeoutMs: 20000, maxBytes: 8 * 1024 * 1024, retry: 1
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return text(response.data);
  }

  async function discover(ctx) {
    for (const page of ['https://beabox.cc/', 'https://beabox.live/']) {
      try {
        const html = await fetchRaw(page, ctx);
        const enc = /__ENC_DOMAINS\s*=\s*['"]([^'"]+)['"]/i.exec(html)?.[1];
        const key = /__KEY\s*=\s*['"]([^'"]+)['"]/i.exec(html)?.[1];
        if (!enc || !key) continue;
        const bytes = hg.codec.base64Decode(enc), keyBytes = hg.codec.utf8Encode(key);
        const plain = hg.codec.utf8Decode(Uint8Array.from(bytes, (byte, index) => byte ^ keyBytes[index % keyBytes.length]));
        const domains = JSON.parse(safeJSON(plain));
        const found = Array.isArray(domains) ? domains.map(text).find(host => /bh4066\.top/i.test(host)) : '';
        if (found) return 'https://' + found.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
      } catch {}
    }
    return '';
  }

  async function api(route, ctx, params, body) {
    cancelled(hg, ctx);
    const saved = text(await hg.storage.get(SITE_KEY));
    const sites = [...new Set([activeSite, saved, BASE].filter(Boolean))];
    let last = null;
    for (const site of [...sites]) {
      try {
        const url = site + '/api' + route + (params && Object.keys(params).length ? '?' + queryString(params) : '');
        const data = await fetchRaw(url, ctx, body ? 'POST' : 'GET', body);
        const envelope = object(JSON.parse(safeJSON(data)));
        const code = text(envelope.code);
        if (code && code !== '200') throw new Error('code=' + code + ' ' + text(envelope.msg));
        activeSite = site;
        await hg.storage.set(SITE_KEY, site);
        return decodePayload(hg, envelope.data);
      } catch (error) { last = error; }
    }
    const found = await discover(ctx);
    if (found && !sites.includes(found)) {
      try {
        const data = await fetchRaw(found + '/api' + route + (params && Object.keys(params).length ? '?' + queryString(params) : ''), ctx, body ? 'POST' : 'GET', body);
        const envelope = object(JSON.parse(safeJSON(data)));
        if (text(envelope.code) && text(envelope.code) !== '200') throw new Error('code=' + text(envelope.code));
        activeSite = found;
        await hg.storage.set(SITE_KEY, found);
        return decodePayload(hg, envelope.data);
      } catch (error) { last = error; }
    }
    pluginError(hg, 'UPSTREAM_ERROR', '笔盒介面暫時不可用', { details: { message: String(last && last.message || last || '') } });
  }

  async function catalog(page, category, keyword, ctx) {
    const values = { page: String(page), limit: '20' };
    if (keyword) { values.keyword = keyword; values.sort = 'latest'; }
    const data = await api(keyword ? '/vod/search' : '/vod/latest', ctx, values);
    const rows = rowsOf(data);
    const items = [];
    for (const row of rows) {
      const item = mapItem(hg, row, activeSite || BASE);
      if (!item || (category && !item.tags.includes(category))) continue;
      items.push(item);
    }
    const body = object(data);
    const totalPages = integer(firstText(body.totalPages, body.pageCount, body.total_page));
    return { items, hasMore: totalPages ? page < totalPages : rows.length >= 20 };
  }

  async function detailData(id, ctx) {
    if (!validId(id)) pluginError(hg, 'INVALID_ARGUMENT', '笔盒剧集 ID 无效');
    const data = await api('/vod/detail/' + encodeURIComponent(id), ctx);
    const row = object(data.vod || data.drama || data);
    if (firstText(row.vodId, row.id) !== id) pluginError(hg, 'UPSTREAM_CHANGED', '笔盒详情与请求剧集不符');
    return row;
  }

  async function detail(id, ctx) {
    const row = await detailData(id, ctx);
    const item = mapItem(hg, row, activeSite || BASE);
    if (!item) pluginError(hg, 'UPSTREAM_CHANGED', '笔盒详情资料无效');
    const episodes = entriesOf(row).map((entry, index) => {
      const n = index + 1;
      return { id: 'beabox:' + id + ':' + n, index: n, title: truncate(entry.flag || ('第 ' + n + ' 集'), 128), label: '第' + n + '集' };
    });
    if (!episodes.length) pluginError(hg, 'UPSTREAM_CHANGED', '笔盒详情没有播放分集');
    return { ...item, playlists: [{ id: 'main', episodes }] };
  }

  async function playback(id, n, ctx) {
    const row = await detailData(id, ctx);
    const entry = entriesOf(row)[n - 1];
    if (!entry) pluginError(hg, 'INVALID_ARGUMENT', '笔盒分集序号无效');
    let url = entry.url;
    if (entry.needParse) {
      const parsed = await api('/vod/parse-url', ctx, null, { playUrl: entry.url, playerFrom: entry.from });
      url = firstText(object(parsed).url, object(parsed).playUrl);
    }
    const site = activeSite || BASE;
    if (!/^https?:\/\//i.test(url)) pluginError(hg, 'UPSTREAM_CHANGED', '笔盒未返回播放地址');
    return {
      streams: [{ url, format: /\.m3u8(?:[?#]|$)/i.test(url) ? 'hls' : 'progressive', headers: { Referer: site + '/', 'User-Agent': UA } }],
      servers: [{ id: entry.from || 'main', label: entry.from || '主線路' }]
    };
  }

  function parseId(value) {
    let raw = text(value);
    if (raw.startsWith('beabox:')) raw = raw.slice(7);
    const parts = raw.split(':');
    if (!validId(parts[0])) return null;
    const n = parts.length > 1 ? integer(parts[1]) : 1;
    return n > 0 ? { id: parts[0], n } : null;
  }

  return {
    transformResource({ name, data, contentType }) {
      if (name !== COVER_TRANSFORM) return { data, contentType };
      const source = data instanceof Uint8Array ? data : new Uint8Array(data || []);
      const plain = new Uint8Array(source);
      const limit = Math.min(COVER_DECRYPT_BYTES, plain.length);
      for (let index = 0; index < limit; index++) plain[index] ^= COVER_XOR_KEY;
      const decoded = hg.codec.utf8Decode(plain);
      const matched = /^data:([^;,]+);base64,([\s\S]+)$/.exec(decoded.trim());
      if (!matched) return { data: source, contentType };
      return { data: hg.codec.base64Decode(matched[2]), contentType: matched[1] };
    },
    home: {
      async getSections(params, ctx) {
        const config = object(await api('/configs', ctx, { platformType: 'h5' }));
        const tags = String(firstText(config.home_tags, config.homeTags)).split(/[,，]/).map(tag => tag.trim()).filter(Boolean).slice(0, 24);
        if (tags.length) categoryCache = [{ id: 'all', label: '全部' }, ...tags.map(tag => ({ id: tag, label: tag }))];
        const sections = [];
        for (const tag of tags.slice(0, 3)) sections.push({ id: tag, title: tag, layout: 'row', imageAspect: 'landscape', items: (await catalog(1, tag, '', ctx)).items });
        if (!sections.length) sections.push({ id: 'latest', title: '最新', layout: 'row', imageAspect: 'landscape', items: (await catalog(1, '', '', ctx)).items });
        return { items: sections, next: null };
      }
    },
    catalog: {
      async getCategories(ctx) {
        let configError = '';
        try {
          const config = object(await api('/configs', ctx, { platformType: 'h5' }));
          const tags = String(firstText(config.home_tags, config.homeTags, config.tags)).split(/[,，、]/).map(tag => tag.trim()).filter(Boolean).slice(0, 24);
          if (tags.length) {
            categoryCache = [{ id: 'all', label: '全部' }, ...tags.map(tag => ({ id: tag, label: tag }))];
            return categoryCache.map(category => ({ ...category }));
          }
          configError = '/configs 沒有回 tags';
        } catch (error) {
          configError = String(error && error.message || error || '');
        }
        // /configs 失效時，從最新列表的 vodClass 推導標籤，避免分類頁只剩「全部」。
        try {
          const data = await api('/vod/latest', ctx, { page: '1', limit: '20' });
          const tags = [];
          for (const row of rowsOf(data)) {
            for (const tag of String(firstText(row.vodClass, row.class, row.tags)).split(/[,，、]/)) {
              const clean = tag.trim();
              if (clean && !tags.includes(clean)) tags.push(clean);
            }
            if (tags.length >= 24) break;
          }
          if (tags.length) {
            categoryCache = [{ id: 'all', label: '全部' }, ...tags.map(tag => ({ id: tag, label: tag }))];
            return categoryCache.map(category => ({ ...category }));
          }
        } catch { /* 保留既有快取 */ }
        if (categoryCache.length > 1) return categoryCache.map(category => ({ ...category }));
        pluginError(hg, 'UPSTREAM_ERROR', '笔盒標籤分類讀取失敗', { details: { reason: configError } });
      },
      async list({ categoryId, cursor }, ctx) {
        let state = {};
        if (cursor) { try { state = JSON.parse(cursor); } catch { pluginError(hg, 'INVALID_ARGUMENT', '分頁游標無效'); } }
        const page = integer(state.page) || 1;
        const tag = text(categoryId) === 'all' ? '' : text(categoryId);
        const result = await catalog(page, tag, '', ctx);
        return { items: result.items, next: result.hasMore ? JSON.stringify({ page: page + 1, categoryId: text(categoryId) }) : null, total: result.items.length };
      }
    },
    search: {
      async search({ query }, ctx) {
        const keyword = truncate(query, 80);
        if (!keyword) return { items: [], next: null, total: 0 };
        const result = await catalog(1, '', keyword, ctx);
        return { items: result.items, next: null, total: result.items.length };
      }
    },
    media: {
      async getDetail({ id }, ctx) {
        const parsed = parseId(id);
        if (!parsed) pluginError(hg, 'INVALID_ARGUMENT', '笔盒 ID 无效');
        return detail(parsed.id, ctx);
      },
      async resolvePlayback({ episodeId }, ctx) {
        const parsed = parseId(episodeId);
        if (!parsed) pluginError(hg, 'INVALID_ARGUMENT', '笔盒分集 ID 无效');
        return playback(parsed.id, parsed.n, ctx);
      },
      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (!/^(bh4066\.top|beabox\.cc|beabox\.live)$/.test(parsed.hostname.replace(/^www\./, ''))) return null;
          const match = /^\/(?:vods?|detail)\/([A-Za-z0-9]{1,64})/.exec(parsed.pathname) || /^\/vods?\/([A-Za-z0-9]{1,64})/.exec(parsed.pathname);
          const id = match?.[1] || text(parsed.searchParams.get('id'));
          return validId(id) ? { mediaId: 'beabox:' + id } : null;
        } catch { return null; }
      }
    }
  };
}
