import { stableImageRef } from './_shared/cache.js';

export const meta = {
  id: 'zhenguojian.tikporn',
  name: 'Tik.Porn',
  version: '0.6.22',
  protocol: 1,
  kind: 'source',
  description: 'Tik.Porn 站源：直式短影音推薦、搜尋與原生播放',
  homepage: 'https://tik.porn',
  defaultHeaders: { Referer: 'https://tik.porn/' },
  timeouts: { read: 30, playback: 60 },
  linkDomains: ['tik.porn', 'www.tik.porn']
};

const BASE = 'https://tik.porn';
const IMAGE_BASE = 'https://image-cdn.tik.porn';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
const ID = /^[1-9]\d{0,11}$/;
const WORK = /^\/video\/([1-9]\d{0,11})(?:[/?#]|$)/;

function text(value) { return value == null ? '' : String(value).trim(); }
function truncate(value, limit) { const chars = [...text(value)]; return chars.length > limit ? chars.slice(0, limit).join('') : chars.join(''); }
function pluginError(hg, code, message, options) { throw new hg.PluginError(code, message, options); }
function cancelled(hg, ctx) { if (ctx && ctx.signal && ctx.signal.aborted) pluginError(hg, 'CANCELLED', '操作已取消'); }
function cover(value) {
  const url = text(value);
  return /^https?:\/\//i.test(url) ? { url: stableImageRef(url), headers: { Referer: IMAGE_BASE + '/' } } : undefined;
}
function parseMediaID(id) { const value = text(id); return ID.test(value) ? value : null; }
function seconds(value) { const n = Number(value); return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined; }
function readNextData(html) {
  const raw = /<script\b[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i.exec(html)?.[1];
  if (!raw) return null;
  try {
    const props = JSON.parse(raw)?.props?.pageProps;
    return props && typeof props === 'object' ? props : null;
  } catch { return null; }
}

export default function createPlugin(hg) {
  async function getPage(path, ctx) {
    cancelled(hg, ctx);
    const url = path.startsWith('http') ? path : BASE + path;
    const response = await hg.http.fetch({
      url, method: 'GET', headers: { Referer: BASE + '/', 'User-Agent': UA }, responseType: 'text',
      signal: ctx && ctx.signal, timeoutMs: 28000, maxBytes: 8 * 1024 * 1024, retry: 1, credentials: 'omit'
    });
    if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', 'Tik.Porn 请求失败', { details: { status: response.status } });
    const html = text(response.data);
    if (!html) pluginError(hg, 'PARSE', 'Tik.Porn 頁面為空');
    return html;
  }
  async function props(path, ctx) {
    const data = readNextData(await getPage(path, ctx));
    if (!data) pluginError(hg, 'PARSE', '短影音資料解析失敗');
    return data;
  }
  function item(v) {
    const id = text(v?.id ?? v?.video_id);
    if (!ID.test(id)) return null;
    const title = text(v?.metadata?.title || v?.action_name || v?.texts?.title);
    if (!title) return null;
    return { id, title: truncate(title, 256), type: 'movie', category: '视频', cover: cover(v?.poster || v?.poster_url), aspect: 'portrait' };
  }
  function items(rows) {
    const map = new Map();
    for (const row of Array.isArray(rows) ? rows : []) { const entry = item(row); if (entry && !map.has(entry.id)) map.set(entry.id, entry); }
    return [...map.values()];
  }
  function cursor(ids, next) { return JSON.stringify({ ids: [...new Set(ids)].slice(-200), next }); }
  function readCursor(value) {
    if (!value) return null;
    try {
      const state = JSON.parse(value);
      if (!state || !Array.isArray(state.ids) || !state.ids.length || state.ids.length > 200) return null;
      if (state.ids.some(id => typeof id !== 'string' || !ID.test(id))) return null;
      if (typeof state.next !== 'string' || !state.ids.includes(state.next)) return null;
      return state;
    } catch { return null; }
  }

  return {
    home: {
      async getSections(params, ctx) {
        const data = await props('/', ctx);
        const rows = items([...(data.videos?.data || []), ...(data.initialRelatedVideos?.data || [])]);
        if (!rows.length) return { items: [], next: null };
        return { items: [{ id: 'recommend', title: '推薦', layout: 'row', imageAspect: 'portrait', more: true, items: rows.slice(0, 12) }], next: null };
      },
      async listSection({ sectionId, cursor: value }, ctx) {
        if (sectionId !== 'recommend') pluginError(hg, 'INVALID_ARGUMENT', '未知分區');
        if (!value) {
          const data = await props('/', ctx);
          const rows = items([...(data.videos?.data || []), ...(data.initialRelatedVideos?.data || [])]);
          if (!rows.length) pluginError(hg, 'PARSE', '短影音資料解析失敗');
          return { items: rows, next: cursor(rows.map(row => row.id), rows[rows.length - 1].id), total: rows.length };
        }
        const state = readCursor(value);
        if (!state) pluginError(hg, 'INVALID_ARGUMENT', '分頁游標無效');
        const data = await props('/video/' + state.next, ctx);
        const rows = items(data.initialRelatedVideos?.data || []).filter(row => !state.ids.includes(row.id));
        return {
          items: rows,
          next: rows.length ? cursor([...state.ids, ...rows.map(row => row.id)], rows[rows.length - 1].id) : null,
          total: rows.length
        };
      }
    },
    search: {
      async search({ query, cursor: value }, ctx) {
        const keyword = truncate(query, 80).trim();
        if (!keyword) return { items: [], next: null, total: 0 };
        const page = value ? Math.max(1, Math.floor(Number(JSON.parse(value)?.page) || 1)) : 1;
        const data = await props('/?s=' + encodeURIComponent(keyword) + (page > 1 ? '&page=' + page : ''), ctx);
        const result = data.initialVideoResults;
        if (!result || !Array.isArray(result.data)) pluginError(hg, 'PARSE', '短影音資料解析失敗');
        const rows = items(result.data);
        const hasMore = result.pagination?.hasMore === true;
        return { items: rows, next: hasMore ? JSON.stringify({ page: page + 1 }) : null, total: Number(result.pagination?.totalItems) || rows.length };
      }
    },
    media: {
      async getDetail({ id }, ctx) {
        const work = parseMediaID(id);
        if (!work) pluginError(hg, 'INVALID_ARGUMENT', 'Tik.Porn ID 無效');
        const data = await props('/video/' + work, ctx);
        const video = data.firstVideo;
        if (!video || text(video.id) !== work) pluginError(hg, 'NOT_FOUND', '影片不存在');
        const tags = [], seen = new Set();
        for (const tag of [video.action, ...(Array.isArray(video.tags) ? video.tags : [])]) {
          const name = text(tag?.name);
          if (!name || name.length > 240 || seen.has(name.toLowerCase())) continue;
          seen.add(name.toLowerCase());
          tags.push(truncate(name, 60));
        }
        return {
          id: work, title: truncate(text(video.metadata?.title) || '影片 ' + work, 256), type: 'movie', category: '视频',
          cover: cover(video.poster),
          description: truncate(text(video.metadata?.description), 1000),
          duration: seconds(video.duration) || seconds(/^PT(\d+)S$/.exec(text(video.metadata?.duration))?.[1]),
          tags,
          playlists: [{ id: 'main', label: '正片', episodes: [{ id: work, index: 1, title: '正片' }] }],
          episodeCount: 1
        };
      },
      async resolvePlayback({ episodeId }, ctx) {
        const work = parseMediaID(episodeId);
        if (!work) pluginError(hg, 'INVALID_ARGUMENT', 'Tik.Porn 分集 ID 無效');
        const data = await props('/video/' + work, ctx);
        const video = data.firstVideo;
        if (!video || text(video.id) !== work) pluginError(hg, 'NOT_FOUND', '影片不存在');
        const streams = [], seen = new Set();
        for (const entry of [video.source, ...(Array.isArray(video.sources) ? video.sources : [])]) {
          const raw = text(entry?.src);
          if (!raw || seen.has(raw)) continue;
          let url;
          try {
            url = new URL(raw);
            if (url.protocol !== 'https:' || url.username || url.password) continue;
          } catch { continue; }
          if (!/\.(mp4|m3u8|mpd)$/i.test(url.pathname)) continue;
          seen.add(raw);
          const format = /\.m3u8$/i.test(url.pathname) ? 'hls' : /\.mpd$/i.test(url.pathname) ? 'dash' : 'mp4';
          if (format === 'dash') continue;
          streams.push({ url: url.href, kind: 'media', format, label: format === 'hls' ? 'HLS' : '原畫', headers: { Referer: BASE + '/', 'User-Agent': UA } });
        }
        if (!streams.length) pluginError(hg, 'UNSUPPORTED', '此影片暂無可用播放地址');
        const order = { hls: 0, mp4: 1 };
        streams.sort((a, b) => (order[a.format] ?? 9) - (order[b.format] ?? 9));
        const preferred = streams.find(stream => stream.format === 'hls') || streams[0];
        preferred.preferred = true;
        return { streams, expiresAt: Date.now() + 3600000, playPage: BASE + '/video/' + work };
      },
      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (!/(^|\.)tik\.porn$/i.test(parsed.hostname)) return null;
          const work = WORK.exec(parsed.pathname);
          return work ? { mediaId: work[1] } : null;
        } catch { return null; }
      }
    }
  };
}
