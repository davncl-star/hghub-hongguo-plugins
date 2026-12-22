import { stableImageRef } from './_shared/cache.js';

export const meta = {
  id: 'zhenguojian.shorties',
  name: 'Pornhub Shorties',
  version: '0.6.22',
  protocol: 1,
  kind: 'source',
  description: 'Pornhub Shorties 站源：直式短影音推薦與原生 HLS 播放',
  homepage: 'https://www.pornhub.com/shorties',
  defaultHeaders: { Referer: 'https://www.pornhub.com/' },
  timeouts: { read: 30, playback: 60 },
  linkDomains: ['pornhub.com', 'www.pornhub.com'],
  mature: true
};

const BASE = 'https://www.pornhub.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
const ID = /^[a-z0-9]{5,64}$/;

function text(value) { return value == null ? '' : String(value).trim(); }
function truncate(value, limit) { const chars = [...text(value)]; return chars.length > limit ? chars.slice(0, limit).join('') : chars.join(''); }
function pluginError(hg, code, message, options) { throw new hg.PluginError(code, message, options); }
function cancelled(hg, ctx) { if (ctx && ctx.signal && ctx.signal.aborted) pluginError(hg, 'CANCELLED', '操作已取消'); }

// 頁面把推薦資料寫成 JSON_SHORTIES = insertAfterNthPosition([...]); 以括號配對取出完整陣列。
function readShorties(html) {
  const m = /JSON_SHORTIES\s*=\s*(?:insertAfterNthPosition\()?\s*(\[)/.exec(html);
  if (!m) return null;
  const start = m.index + m[0].length - 1;
  let depth = 0, quoted = false, escaped = false;
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === '[') depth++;
    else if (c === ']' && --depth === 0) {
      try { return JSON.parse(html.slice(start, i + 1)); } catch { return null; }
    }
  }
  return null;
}

function readToken(html) {
  const tag = /<[^>]*\bid=["']shorties["'][^>]*>/i.exec(html)?.[0];
  const token = tag && /\bdata-token=["']([^"']+)["']/i.exec(tag)?.[1];
  return token ? token : null;
}

function readNumber(html, name) {
  const value = Number(new RegExp(name + '\\s*=\\s*(\\d+)').exec(html)?.[1]);
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export default function createPlugin(hg) {
  const sessions = new Map();
  let nextSession = 0;

  async function page(path, ctx, options = {}) {
    cancelled(hg, ctx);
    const url = path.startsWith('http') ? path : BASE + path;
    const response = await hg.http.fetch({
      url, method: 'GET',
      headers: { 'User-Agent': UA, Referer: BASE + '/', ...(options.headers || {}) },
      responseType: 'text', signal: ctx && ctx.signal, timeoutMs: 28000, maxBytes: 8 * 1024 * 1024, retry: 1
    });
    if (response.status === 404) pluginError(hg, 'NOT_FOUND', '影片不存在');
    if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', 'Pornhub Shorties 請求失敗', { details: { status: response.status } });
    const body = text(response.data);
    if (!body) pluginError(hg, 'PARSE', '短影音資料為空');
    if (body.length > 4 * 1024 * 1024) pluginError(hg, 'PARSE', '短影音資料解析失敗');
    return body;
  }

  function item(v) {
    const id = text(v && v.vkey);
    const title = text(v && v.videoTitle);
    if (!ID.test(id) || !title) return null;
    const raw = [v.largePreviewUrl, v.imageUrl].find(u => typeof u === 'string' && /^https:\/\//.test(u) && !/blank\.gif/.test(u));
    if (!raw) return null;
    const entry = {
      id, title: truncate(title, 256), type: 'short', entryEpisodeId: id,
      cover: { url: stableImageRef(raw), headers: { Referer: BASE + '/', Accept: 'image/jpeg' } }
    };
    const name = text(v.name);
    if (name) entry.author = { id: text(v.entityId) || name, name: truncate(name, 120) };
    const likes = Number(v.likeNumber);
    if (Number.isFinite(likes) && likes >= 0) entry.stats = { likes };
    return entry;
  }

  function encodeCursor(state) { return JSON.stringify(state); }
  function decodeCursor(value) {
    let state;
    try { state = JSON.parse(value); } catch { state = null; }
    if (!state || !Number.isSafeInteger(state.seed) || state.seed < 0
      || !Number.isSafeInteger(state.offset) || state.offset < 0
      || !Number.isSafeInteger(state.session) || state.session < 1
      || !Number.isSafeInteger(state.batch) || state.batch < 1) pluginError(hg, 'INVALID_ARGUMENT', '分頁游標無效');
    return state;
  }

  async function findVideo(id, ctx) {
    const rows = readShorties(await page('/shorties/' + id, ctx));
    if (!Array.isArray(rows)) pluginError(hg, 'PARSE', '短影音資料解析失敗');
    const video = rows.find(row => row && text(row.vkey) === id);
    if (!video) pluginError(hg, 'NOT_FOUND', '影片不存在');
    return video;
  }

  return {
    feed: {
      async list({ cursor, limit }, ctx) {
        if (!cursor) {
          const html = await page('/shorties', ctx);
          const token = readToken(html), seed = readNumber(html, 'ddSeed'), offset = readNumber(html, 'ddOffset');
          const rows = readShorties(html);
          if (!token || seed == null || offset == null || !Array.isArray(rows)) pluginError(hg, 'PARSE', '短影音分頁資料無效');
          const session = ++nextSession;
          sessions.set(session, token);
          while (sessions.size > 8) sessions.delete(sessions.keys().next().value);
          return { items: rows.map(item).filter(Boolean), next: encodeCursor({ seed, offset, session, batch: 1 }) };
        }
        const state = decodeCursor(cursor);
        const token = sessions.get(state.session);
        if (!token) pluginError(hg, 'CONFIG', '請重新整理短影片清單');
        const body = await page('/shorties/get?seed=' + state.seed + '&offset=' + state.offset + '&token=' + encodeURIComponent(token) + '&orientation=straight', ctx, {
          headers: { 'X-Request-Token': token, Accept: 'application/json', Referer: BASE + '/shorties' }
        });
        let data;
        try { data = JSON.parse(body); } catch { pluginError(hg, 'PARSE', '短影音資料解析失敗'); }
        if (!data || !Array.isArray(data.videos)) pluginError(hg, 'PARSE', '短影音資料解析失敗');
        const items = data.videos.map(item).filter(Boolean);
        const seed = Number(data.seed), offset = Number(data.offset);
        const hasNext = data.isEmpty !== true && items.length > 0 && Number.isSafeInteger(seed) && Number.isSafeInteger(offset);
        return { items, next: hasNext ? encodeCursor({ seed, offset, session: state.session, batch: state.batch + 1 }) : null };
      }
    },

    media: {
      async getDetail({ id }, ctx) {
        const work = text(id);
        if (!ID.test(work)) pluginError(hg, 'INVALID_ARGUMENT', 'Shorties ID 無效');
        const video = await findVideo(work, ctx);
        const entry = item(video);
        if (!entry) pluginError(hg, 'PARSE', '短影音資料解析失敗');
        return {
          ...entry,
          description: truncate(typeof video.intro === 'string' ? video.intro : '', 1000),
          playlists: [{ id: 'main', label: '正片', episodes: [{ id: work, index: 1, title: truncate(text(video.videoTitle), 120) || '正片' }] }],
          episodeCount: 1
        };
      },

      async resolvePlayback({ episodeId }, ctx) {
        const work = text(episodeId);
        if (!ID.test(work)) pluginError(hg, 'INVALID_ARGUMENT', 'Shorties 分集 ID 無效');
        const video = await findVideo(work, ctx);
        const streams = [], seen = new Set();
        for (const entry of Array.isArray(video.mediaDefinitions) ? video.mediaDefinitions : []) {
          if (!entry || entry.format !== 'hls') continue;
          const url = text(entry.videoUrl), quality = Number(entry.quality);
          if (!/^https:\/\//.test(url) || !Number.isInteger(quality) || quality < 144 || quality > 4320 || seen.has(url)) continue;
          seen.add(url);
          streams.push({ url, kind: 'media', format: 'hls', label: quality + 'P', quality, headers: { Referer: BASE + '/shorties' } });
        }
        if (!streams.length) pluginError(hg, 'UNSUPPORTED', '此影片暫無可用播放地址');
        streams.sort((a, b) => b.quality - a.quality);
        const preferred = streams.find(stream => stream.quality <= 720) || streams[streams.length - 1];
        for (const stream of streams) delete stream.quality;
        preferred.preferred = true;
        return { streams, expiresAt: Date.now() + 3600000, playPage: BASE + '/shorties/' + work };
      },

      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (!/(^|\.)pornhub\.com$/i.test(parsed.hostname)) return null;
          const match = /^\/shorties\/([a-z0-9]{5,64})\/?$/.exec(parsed.pathname);
          return match ? { mediaId: match[1] } : null;
        } catch { return null; }
      }
    }
  };
}
