import { stableImageRef } from './_shared/cache.js';

export const meta = {
  id: 'zhenguojian.redgifs',
  name: 'RedGifs',
  version: '0.6.22',
  protocol: 1,
  kind: 'source',
  description: 'RedGifs 站源：熱門、分類、搜尋與 HD/SD MP4',
  homepage: 'https://www.redgifs.com',
  defaultHeaders: { Referer: 'https://www.redgifs.com/' },
  timeouts: { read: 30, playback: 60 },
  linkDomains: ['redgifs.com', 'www.redgifs.com']
};

const SITE = 'https://www.redgifs.com';
const API = 'https://api.redgifs.com/v2';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
const ID = /^[a-z0-9][a-z0-9-]{2,63}$/i;
const WORK = /^\/(?:watch|ifr)\/([a-z0-9]{4,64})\/?$/i;
const ORDERS = { top: 'top', latest: 'latest', trending: 'trending' };

function text(value) { return value == null ? '' : String(value).trim(); }
function truncate(value, limit) { const chars = [...text(value)]; return chars.length > limit ? chars.slice(0, limit).join('') : chars.join(''); }
function pluginError(hg, code, message, options) { throw new hg.PluginError(code, message, options); }
function cancelled(hg, ctx) { if (ctx && ctx.signal && ctx.signal.aborted) pluginError(hg, 'CANCELLED', '操作已取消'); }
function cover(value) {
  const url = text(value);
  return /^https?:\/\//i.test(url) ? { url: stableImageRef(url), headers: { Referer: SITE + '/' } } : undefined;
}
function parseMediaID(id) { const value = text(id); return ID.test(value) ? value : null; }
function seconds(value) { const n = Number(value); return Number.isFinite(n) && n > 0 ? n : undefined; }
function gifItem(gif) {
  const urls = gif && gif.urls ? gif.urls : {};
  const item = {
    id: text(gif && gif.id), title: truncate(text(gif && gif.description) || text(gif && gif.id), 256),
    type: 'movie', category: '视频', cover: cover(urls.poster || urls.thumbnail)
  };
  const duration = seconds(gif && gif.duration);
  if (duration) item.badge = duration >= 60 ? Math.floor(duration / 60) + ':' + String(Math.round(duration % 60)).padStart(2, '0') : '< 1 分鐘';
  const views = Number(gif && gif.views);
  if (views > 0) item.stats = { views };
  return item;
}
function readCursor(hg, cursor, fallback) {
  if (!cursor) return fallback;
  try { const state = JSON.parse(cursor); return Number.isInteger(state.page) && state.page > 0 ? state : fallback; }
  catch { pluginError(hg, 'INVALID_ARGUMENT', '分頁游標無效'); }
}

export default function createPlugin(hg) {
  let cached = null;
  async function token(ctx) {
    if (cached && cached.expiresAt > Date.now()) return cached.token;
    try {
      const stored = JSON.parse(await hg.storage.get('auth') || 'null');
      if (stored && stored.token && stored.expiresAt > Date.now()) { cached = stored; return stored.token; }
} catch { /* 忽略壞掉的快取 */ }
    cancelled(hg, ctx);
    const response = await hg.http.fetch({
      url: API + '/auth/temporary', method: 'GET', headers: { 'User-Agent': UA, Referer: SITE + '/' },
      responseType: 'text', signal: ctx && ctx.signal, timeoutMs: 20000, maxBytes: 1024 * 1024, retry: 1, credentials: 'omit'
    });
    if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', 'RedGifs 授權失敗', { details: { status: response.status } });
    const body = JSON.parse(text(response.data) || '{}');
    if (!body.token) pluginError(hg, 'PARSE', 'RedGifs 授權回應缺少 token');
    cached = { token: body.token, expiresAt: Date.now() + 55 * 60 * 1000 };
try { await hg.storage.set('auth', cached); } catch { /* 只影響下次啟動 */ }
    return cached.token;
  }
  async function api(path, ctx) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const auth = await token(ctx);
      cancelled(hg, ctx);
      const url = API + path;
      const response = await hg.http.fetch({
        url, method: 'GET', headers: { 'User-Agent': UA, Referer: SITE + '/', Authorization: 'Bearer ' + auth },
        responseType: 'text', signal: ctx && ctx.signal, timeoutMs: 28000, maxBytes: 8 * 1024 * 1024, retry: 1, credentials: 'omit'
      });
      if (response.status === 401 && attempt === 0) { cached = null; try { await hg.storage.delete('auth'); } catch { /* 忽略 */ } continue; }
      if (!response.ok) pluginError(hg, response.status === 404 ? 'NOT_FOUND' : 'UPSTREAM_ERROR', 'RedGifs 請求失敗', { details: { status: response.status } });
      try { return JSON.parse(text(response.data)); } catch { pluginError(hg, 'PARSE', 'RedGifs 回應不是 JSON'); }
    }
pluginError(hg, 'UPSTREAM_ERROR', 'RedGifs 授權已失效');
  }
  function feed(body, extra) {
    const gifs = Array.isArray(body && body.gifs) ? body.gifs : [];
    const page = Number(body && body.page) || 1;
    const pages = Number(body && body.pages) || 0;
    return {
      items: gifs.filter(gif => gif && gif.id).map(gifItem),
      next: pages > page ? JSON.stringify({ page: page + 1, ...extra }) : null,
      total: Number(body && body.total) || gifs.length
    };
  }

  return {
    home: {
      async getSections(params, ctx) {
        const sections = [];
for (const [id, title, order] of [['top', '熱門', 'top'], ['latest', '最新', 'latest']]) {
          try {
            const body = await api('/gifs/search?order=' + order + '&count=24&page=1', ctx);
            const items = (Array.isArray(body.gifs) ? body.gifs : []).filter(gif => gif && gif.id).map(gifItem);
            if (items.length) sections.push({ id, title, layout: 'row', imageAspect: 'landscape', more: true, items: items.slice(0, 12) });
          } catch (error) { if (error && error.code === 'CANCELLED') throw error; }
        }
        return { items: sections, next: null };
      },
      async listSection({ sectionId, cursor }, ctx) {
        const order = ORDERS[text(sectionId)];
        if (!order) pluginError(hg, 'INVALID_ARGUMENT', '未知分區');
        const state = readCursor(hg, cursor, { page: 1 });
        return feed(await api('/gifs/search?order=' + order + '&count=24&page=' + state.page, ctx), { sectionId });
      }
    },
    catalog: {
      async getCategories(params, ctx) {
const categories = [{ id: 'top', label: '熱門' }, { id: 'latest', label: '最新' }], seen = new Set();
        const body = await api('/niches?count=60&page=1', ctx);
        for (const niche of Array.isArray(body && body.niches) ? body.niches : []) {
          const id = text(niche && niche.id);
          if (!id || seen.has(id) || categories.length >= 62) continue;
          seen.add(id);
          categories.push({ id, label: truncate(text(niche.name) || id, 60) });
        }
        return categories;
      },
      async list({ categoryId, cursor }, ctx) {
        const id = text(categoryId);
        const state = readCursor(hg, cursor, { page: 1 });
        if (ORDERS[id]) return feed(await api('/gifs/search?order=' + ORDERS[id] + '&count=24&page=' + state.page, ctx), { categoryId: id });
        if (!ID.test(id)) pluginError(hg, 'INVALID_ARGUMENT', '分類 ID 無效');
        return feed(await api('/niches/' + encodeURIComponent(id) + '/gifs?count=24&page=' + state.page, ctx), { categoryId: id });
      }
    },
    search: {
      async search({ query, cursor }, ctx) {
        const keyword = truncate(query, 80).trim();
        if (!keyword) return { items: [], next: null, total: 0 };
        const state = readCursor(hg, cursor, { page: 1 });
        return feed(await api('/gifs/search?search_text=' + encodeURIComponent(keyword) + '&order=top&count=24&page=' + state.page, ctx), { query: keyword });
      }
    },
    media: {
      async getDetail({ id }, ctx) {
        const work = parseMediaID(id);
        if (!work) pluginError(hg, 'INVALID_ARGUMENT', 'RedGifs ID 無效');
        const body = await api('/gifs/' + encodeURIComponent(work), ctx);
        const gif = body && body.gif ? body.gif : body;
if (!gif || !gif.id) pluginError(hg, 'NOT_FOUND', '影片不存在');
        const urls = gif.urls || {};
        const tags = [];
        for (const tag of Array.isArray(gif.tags) ? gif.tags : []) if (tag && tags.length < 24) tags.push(truncate(tag, 60));
        for (const niche of Array.isArray(gif.niches) ? gif.niches : []) if (niche && niche !== gif.userName && tags.length < 30) tags.push('#' + truncate(niche, 60));
        return {
          id: work, title: truncate(text(gif.description) || work, 256), type: 'movie', category: '视频',
          cover: cover(urls.poster || urls.thumbnail),
          duration: seconds(gif.duration),
          tags,
          credits: gif.userName ? [{ role: 'uploader', name: text(gif.userName) }] : [],
          stats: Number(gif.views) > 0 ? { views: Number(gif.views) } : undefined,
          playlists: [{ id: 'main', label: '正片', episodes: [{ id: work, index: 1, title: '正片' }] }],
          episodeCount: 1
        };
      },
      async resolvePlayback({ episodeId }, ctx) {
        const work = parseMediaID(episodeId);
        if (!work) pluginError(hg, 'INVALID_ARGUMENT', 'RedGifs 分集 ID 無效');
        const body = await api('/gifs/' + encodeURIComponent(work), ctx);
        const gif = body && body.gif ? body.gif : body;
        const urls = (gif && gif.urls) || {};
        const headers = { Referer: SITE + '/watch/' + work, 'User-Agent': UA };
        const streams = [];
        if (urls.hd) streams.push({ url: urls.hd, kind: 'media', format: 'progressive', label: 'HD', height: Number(gif.height) || 1080, headers });
        if (urls.sd) streams.push({ url: urls.sd, kind: 'media', format: 'progressive', label: 'SD', height: 480, headers });
        if (urls.hls) streams.push({ url: urls.hls, kind: 'media', format: 'hls', label: 'HLS', height: 720, headers });
        const valid = streams.filter(stream => { try { const u = new URL(stream.url); return u.protocol === 'https:' && !u.username && !u.password; } catch { return false; } });
        if (!valid.length) pluginError(hg, 'UNSUPPORTED', '此影片沒有可用的播放位址');
        return { streams: valid.map(({ height, ...stream }) => stream), expiresAt: Date.now() + 3600000 };
      },
      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (!/(^|\.)redgifs\.com$/i.test(parsed.hostname)) return null;
          const work = WORK.exec(parsed.pathname);
          return work ? { mediaId: work[1] } : null;
        } catch { return null; }
      }
    }
  };
}
