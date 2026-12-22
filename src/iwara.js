import { stableImageRef } from './_shared/cache.js';

export const meta = {
  id: 'zhenguojian.iwara', name: 'Iwara', version: '0.6.22', protocol: 1, kind: 'source',
  description: '動畫與創作影片，支援搜尋、分級與多畫質播放',
  homepage: 'https://www.iwara.tv/',
  defaultHeaders: { Referer: 'https://www.iwara.tv/' },
  timeouts: { read: 30, playback: 60 },
  linkDomains: ['iwara.tv', 'www.iwara.tv'],
  network: { mode: 'native', vpnHint: true }
};

const API = 'https://api.iwara.tv';
const BASE = 'https://www.iwara.tv';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
const PAGE_SIZE = 20;
const ID = /^[A-Za-z0-9]{8,32}$/;
const VERSION_SALT = 'mSvL05GfEmeEmsEYfGCnVpEjYgTJraJN';
const SORTS = { popular: 'views', latest: 'date' };

function text(value) { return typeof value === 'string' ? value : value == null ? '' : String(value); }
function truncate(value, limit) { const out = text(value).trim(); return out.length > limit ? out.slice(0, limit - 1) + '…' : out; }
function pluginError(hg, code, message, options) { throw new hg.PluginError(code, message, options); }
function cancelled(hg, ctx) { if (ctx && ctx.signal && ctx.signal.aborted) throw new hg.PluginError('CANCELLED', '请求已取消'); }
function mediaID(id) { return 'iwara:' + id; }
function parseMediaID(value) {
  const match = /^iwara:([A-Za-z0-9]{8,32})(?::(\d+))?$/.exec(text(value));
  if (!match) return null;
  const part = Number(match[2] || 1);
  return { id: match[1], part: Number.isInteger(part) && part > 0 ? part : 1 };
}
function cover(value) {
  const url = text(value).trim();
  return /^https?:\/\//i.test(url) ? { url: stableImageRef(url) } : undefined;
}
function seconds(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : undefined;
}
function published(value) {
  const time = Date.parse(text(value));
  return Number.isFinite(time) ? time : undefined;
}
function readCursor(hg, cursor, fallback) {
  if (!cursor) return fallback;
  try {
    const state = JSON.parse(cursor);
    return Number.isInteger(state.page) && state.page > 0 ? state : fallback;
  } catch { pluginError(hg, 'INVALID_ARGUMENT', '分页游标无效'); }
}
function tagsOf(row) {
  const out = [];
  for (const raw of Array.isArray(row && row.tags) ? row.tags : []) {
    const name = text(raw && typeof raw === 'object' ? raw.id : raw).trim();
    if (name) out.push(name);
  }
  return [...new Set(out)];
}

export default function createPlugin(hg) {
  async function request(url, ctx, options) {
    cancelled(hg, ctx);
    const settings = options || {};
    const response = await hg.http.fetch({
      url, method: settings.method || 'GET', headers: settings.headers || {}, responseType: 'text',
      signal: ctx && ctx.signal, timeoutMs: settings.timeoutMs || 28000,
      maxBytes: settings.maxBytes || 4 * 1024 * 1024, retry: settings.retry == null ? 1 : settings.retry, credentials: 'omit'
    });
    if (!response.ok) {
      if (response.status === 404) pluginError(hg, 'NOT_FOUND', '内容不存在', { details: { status: 404 } });
      if (response.status === 429) pluginError(hg, 'RATE_LIMITED', '请求过于频繁', { details: { status: 429 } });
      if (response.status === 403) pluginError(hg, 'INTERACTION_REQUIRED', 'Iwara 要求人機驗證', { details: { status: 403 } });
      pluginError(hg, 'UPSTREAM_ERROR', 'Iwara 请求失败', { details: { status: response.status } });
    }
    return response;
  }
  function query(params) {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params || {})) if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
    return search.toString();
  }
  async function api(path, params, ctx) {
    const suffix = query(params);
    const response = await request(API + path + (suffix ? '?' + suffix : ''), ctx, { headers: { Accept: 'application/json', Referer: BASE + '/', 'User-Agent': UA } });
    try { return JSON.parse(text(response.data)); } catch { pluginError(hg, 'UPSTREAM_CHANGED', 'Iwara 返回的数据无效'); }
  }
  function item(row) {
    const id = text(row && row.id).trim();
    const title = truncate(row && row.title, 256);
    if (!ID.test(id) || !title) return null;
    const file = row.file || {};
    const result = { id: mediaID(id), title, type: 'video' };
    if (file.id) result.cover = cover('https://files.iwara.tv/image/thumbnail/' + encodeURIComponent(text(file.id)) + '/thumbnail-00.jpg');
    const user = row.user || {};
    const authorName = text(user.name).trim() || text(user.username).trim();
    if (authorName) result.author = { id: 'iwara-user:' + (text(user.id).trim() || authorName), name: authorName };
    const tags = tagsOf(row).slice(0, 8);
    if (tags.length) result.tags = tags;
    const length = seconds(file.duration);
    if (length) result.durationSec = length;
    const time = published(row.createdAt);
    if (time) result.publishedAt = time;
    if (Number.isFinite(Number(row.numViews))) result.stats = { plays: Number(row.numViews) };
    return result;
  }
  async function listing(sortKey, page, ctx) {
    const data = await api('/videos', { sort: SORTS[sortKey] || SORTS.popular, page: page - 1, limit: PAGE_SIZE }, ctx);
    const rows = Array.isArray(data && data.results) ? data.results : [];
    const items = rows.map(item).filter(Boolean);
    return { items, total: Number.isFinite(Number(data && data.count)) ? Number(data.count) : undefined, next: rows.length >= PAGE_SIZE ? JSON.stringify({ page: page + 1 }) : null };
  }

  return {
    home: {
      async getSections(params, ctx) {
        const [popular, latest] = await Promise.all([listing('popular', 1, ctx), listing('latest', 1, ctx)]);
        const sections = [];
        if (popular.items.length) sections.push({ id: 'popular', title: '熱門', layout: 'row', imageAspect: 'landscape', more: true, items: popular.items.slice(0, 12) });
        if (latest.items.length) sections.push({ id: 'latest', title: '最新', layout: 'row', imageAspect: 'landscape', more: true, items: latest.items.slice(0, 12) });
        return { items: sections, next: null };
      },
      async listSection({ sectionId, cursor }, ctx) {
        if (!SORTS[sectionId]) pluginError(hg, 'INVALID_ARGUMENT', '未知分區');
        const state = readCursor(hg, cursor, { page: 1 });
        return listing(sectionId, state.page, ctx);
      }
    },
    catalog: {
      async getCategories() {
        return [{ id: 'popular', label: '熱門' }, { id: 'latest', label: '最新' }];
      },
      async getFilters() {
        return { filters: [], sorts: [] };
      },
      async list({ categoryId, cursor }, ctx) {
        const key = categoryId || 'popular';
        if (!SORTS[key]) pluginError(hg, 'INVALID_ARGUMENT', '未知分類');
        const state = readCursor(hg, cursor, { page: 1 });
        return listing(key, state.page, ctx);
      }
    },
    search: {
      async search({ query, cursor }, ctx) {
        const keyword = truncate(query, 100).trim();
        if (!keyword) return { items: [], next: null };
        const state = readCursor(hg, cursor, { page: 1 });
        const data = await api('/search', { type: 'videos', query: keyword, page: state.page - 1, limit: PAGE_SIZE }, ctx);
        const rows = Array.isArray(data && data.results) ? data.results : [];
        return {
          items: rows.map(item).filter(Boolean),
          total: Number.isFinite(Number(data && data.count)) ? Number(data.count) : undefined,
          next: rows.length >= PAGE_SIZE ? JSON.stringify({ page: state.page + 1 }) : null
        };
      }
    },
    media: {
      async getDetail({ id }, ctx) {
        const parsed = parseMediaID(id);
        if (!parsed) pluginError(hg, 'INVALID_ARGUMENT', 'Iwara ID 无效');
        const row = await api('/video/' + parsed.id, null, ctx);
        const base = item(row);
        if (!base) pluginError(hg, 'NOT_FOUND', '影片不存在');
        const rating = text(row.rating).trim();
        const description = truncate(row.body, 1000);
        const detail = {
          ...base,
          category: '創作',
          description: [description, rating ? '分級：' + rating : ''].filter(Boolean).join('\n'),
          playlists: [{ id: 'main', label: '播放', kind: 'main', episodes: [{ id: mediaID(parsed.id) + ':1', index: 1, title: '正片', durationSec: seconds(row.file && row.file.duration) }] }],
          episodeCount: 1
        };
        return detail;
      },
      async resolvePlayback({ episodeId }, ctx) {
        const parsed = parseMediaID(episodeId);
        if (!parsed || parsed.part !== 1) pluginError(hg, 'INVALID_ARGUMENT', 'Iwara 分集 ID 无效');
        const row = await api('/video/' + parsed.id, null, ctx);
        const fileUrl = text(row && row.fileUrl).trim();
        if (!/^https:\/\//i.test(fileUrl)) pluginError(hg, 'UNSUPPORTED', '此影片沒有可用播放地址');
        const u = new URL(fileUrl);
        const expires = u.searchParams.get('expires') || '';
        const segment = u.pathname.split('/').filter(Boolean).pop() || '';
        const version = hg.codec.hexEncode(hg.crypto.digest('sha1', hg.codec.utf8Encode(segment + '_' + expires + '_' + VERSION_SALT)));
        const response = await request(fileUrl, ctx, { headers: { 'X-Version': version, Referer: BASE + '/', 'User-Agent': UA }, timeoutMs: 40000 });
        let rows = null;
        try { rows = JSON.parse(text(response.data)); } catch { rows = null; }
        if (!Array.isArray(rows)) pluginError(hg, 'UPSTREAM_CHANGED', 'Iwara 返回的播放列表无效');
        const streams = [], seen = new Set();
        for (const entry of rows) {
          const raw = entry && entry.src && (entry.src.view || entry.src.download || entry.url);
          const url = text(raw).trim().startsWith('//') ? 'https:' + text(raw).trim() : text(raw).trim();
          if (!/^https:\/\//i.test(url) || seen.has(url)) continue;
          seen.add(url);
          const name = text(entry.name || entry.quality).trim() || '原站';
          const quality = Number((name.match(/\d+/) || [])[0] || 0);
          const stream = { url, kind: 'media', format: 'progressive', label: /^\d+$/.test(name) ? name + 'P' : name, headers: { Referer: BASE + '/', 'User-Agent': UA } };
          if (quality > 0 && quality <= 4320) stream.height = quality;
          streams.push(stream);
        }
        if (!streams.length) pluginError(hg, 'UNSUPPORTED', '此影片沒有可用播放地址');
        streams.sort((a, b) => (b.height || 0) - (a.height || 0));
        return { streams, expiresAt: Date.now() + 3600000 };
      },
      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (!/^(?:www\.)?iwara\.tv$/.test(parsed.hostname)) return null;
          const match = /^\/video\/([A-Za-z0-9]{8,32})(?:\/[^/]*)?\/?$/.exec(parsed.pathname);
          return match ? { mediaId: mediaID(match[1]) } : null;
        } catch { return null; }
      }
    }
  };
}
