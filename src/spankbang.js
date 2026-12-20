import { stableImageRef } from './_shared/cache.js';

export const meta = {
  id: 'zhenguojian.spankbang',
  name: 'SpankBang',
  version: '0.6.22',
  protocol: 1,
  kind: 'source',
  description: 'SpankBang 成人站源：推薦、標籤、搜尋與多清晰度 MP4',
  homepage: 'https://spankbang.com',
  defaultHeaders: { Referer: 'https://spankbang.com/' },
  timeouts: { read: 30, playback: 60 },
  linkDomains: ['spankbang.com', 'www.spankbang.com'],
  network: { mode: 'browser', origin: 'https://spankbang.com', vpnHint: true },
  settings: [{ key: 'quality', type: 'select', label: '默認清晰度', default: 'auto',
    options: [{ value: 'auto', label: '720P 以下最佳' }, { value: 'high', label: '最高清晰度' }, { value: 'low', label: '最低清晰度' }] }]
};

const BASE = 'https://spankbang.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
const ID = /^[a-z0-9]{1,12}\/[^/?#\\\s]{1,240}$/i;
const WORK = /^\/([a-z0-9]{1,12})\/video\/([^/?#]+)\/?$/i;
const TAG = /^\/s\/[a-zA-Z0-9_%+-]+\/$/;

function text(value) { return value == null ? '' : String(value).trim(); }
const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', period: '.', comma: ',', colon: ':', excl: '!', quest: '?', hellip: '…', mdash: '—', ndash: '–' };
function unescapeHTML(value) {
  return text(value).replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (match, code) => {
    const point = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : code[0] === '#' ? Number(code.slice(1)) : NaN;
    if (Number.isInteger(point)) return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match;
    const decoded = NAMED_ENTITIES[code.toLowerCase()];
    return decoded === undefined ? match : decoded;
  });
}
function stripTags(value) { return unescapeHTML(text(value).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim(); }
function truncate(value, limit) { const chars = [...text(value)]; return chars.length > limit ? chars.slice(0, limit).join('') : chars.join(''); }
function attr(tag, name) {
  const match = new RegExp('\\b' + name + '\\s*=\\s*(["\'])([^"\']*)\\1', 'i').exec(tag);
  return match ? match[2] : '';
}
function firstAttr(tag, names) { for (const name of names) { const value = attr(tag, name); if (value) return value; } return ''; }
function pluginError(hg, code, message, options) { throw new hg.PluginError(code, message, options); }
function cancelled(hg, ctx) { if (ctx && ctx.signal && ctx.signal.aborted) pluginError(hg, 'CANCELLED', '操作已取消'); }
function escapeRegExp(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function cover(value) {
  const url = text(value);
  return /^https?:\/\//i.test(url) ? { url: stableImageRef(url), headers: { Referer: BASE + '/' } } : undefined;
}
function parseMediaID(id) {
  const value = text(id).replace(/^\/+/, '').replace('/video/', '/');
  return ID.test(value) ? value : null;
}
function workPath(work) { const split = work.indexOf('/'); return '/' + work.slice(0, split) + '/video/' + work.slice(split + 1); }
function metaContent(html, property) {
  const tag = new RegExp("<meta[^>]+property=[\"']" + property + "[\"'][^>]*>", 'i').exec(html)?.[0] || '';
  return attr(tag, 'content');
}
function parseCards(html) {
  const out = [], seen = new Set();
  for (const match of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,4000}?)<\/a>/gi)) {
    let url;
    try { url = new URL(unescapeHTML(match[1]), BASE); } catch { continue; }
    if (!/(^|\.)spankbang\.com$/i.test(url.hostname)) continue;
    const work = WORK.exec(url.pathname);
    if (!work || seen.has(work[1])) continue;
    const inner = match[2], img = /<img\b[^>]*>/i.exec(inner)?.[0];
    if (!img) continue;
    const src = firstAttr(img, ['data-src', 'data-original', 'src']);
    const title = [attr(img, 'alt'), attr(match[0], 'title'), attr(match[0], 'aria-label'),
      stripTags(/class=["'][^"']*\btitle\b[^"']*["'][^>]*>([\s\S]{0,300}?)<\//i.exec(inner)?.[1] || '')]
      .map(value => text(value)).find(Boolean);
    if (!title) continue;
    seen.add(work[1]);
    out.push({ id: work[1] + '/' + work[2], title: truncate(title, 256), type: 'movie', category: '视频', cover: src ? cover(src) : undefined });
  }
  return out;
}
function nextAnchor(html, page, family) {
  for (const match of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,300}?)<\/a>/gi)) {
    if (stripTags(match[2]) !== String(page + 1)) continue;
    let url;
    try { url = new URL(unescapeHTML(match[1]), BASE); } catch { continue; }
    if (!/(^|\.)spankbang\.com$/i.test(url.hostname) || url.search || url.hash) continue;
    if (!family.test(url.pathname)) continue;
    return url.href;
  }
  return '';
}
function parseStreams(html, referer) {
  const start = html.indexOf('var stream_data');
  if (start < 0) return [];
  const end = html.indexOf('};', start);
  if (end < start || end - start > 256 * 1024) return [];
  const data = html.slice(start, end + 2), out = [], seen = new Set();
  for (const match of data.matchAll(/['"](\d+p|4k)['"]\s*:\s*\[([^\]]*)\]/g)) {
    const height = match[1] === '4k' ? 2160 : parseInt(match[1], 10);
    for (const item of match[2].matchAll(/['"]([^'"]+)['"]/g)) {
      const raw = unescapeHTML(item[1].replace(/\\\//g, '/'));
      let url;
      try { url = new URL(raw, BASE); } catch { continue; }
      if (url.protocol !== 'https:' || url.username || url.password || seen.has(url.href)) continue;
      seen.add(url.href);
      out.push({ url: url.href, kind: 'media', format: /\.m3u8$/i.test(url.pathname) ? 'hls' : 'progressive', label: height + 'P', height,
        headers: { Referer: referer, 'User-Agent': UA } });
      break;
    }
  }
  out.sort((a, b) => b.height - a.height);
  return out;
}

export default function createPlugin(hg) {
  async function getPage(path, ctx) {
    cancelled(hg, ctx);
    const url = path.startsWith('http') ? path : BASE + path;
    const response = await hg.http.fetch({
      url, method: 'GET', headers: { Referer: BASE + '/', 'User-Agent': UA }, responseType: 'text',
      signal: ctx && ctx.signal, timeoutMs: 28000, maxBytes: 8 * 1024 * 1024, retry: 1, credentials: 'include'
    });
    if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', 'SpankBang 请求失败', { details: { status: response.status } });
    const html = text(response.data);
    if (!html) pluginError(hg, 'PARSE', 'SpankBang 頁面為空');
    if (/id=["']?av-wrapper/i.test(html) && !/\/video\//.test(html)) pluginError(hg, 'AUTH_REQUIRED', 'SpankBang 需要先完成站點年齡確認');
    return html;
  }
  function readCursor(cursor, fallback) {
    if (!cursor) return fallback;
    try { const state = JSON.parse(cursor); return Number.isInteger(state.page) && state.page > 0 ? state : fallback; }
    catch { pluginError(hg, 'INVALID_ARGUMENT', '分頁游標無效'); }
  }
  async function listing(path, ctx, page, cursorUrl) {
    const current = Math.max(1, Math.floor(Number(page) || 1));
    const url = current === 1 ? BASE + path : text(cursorUrl);
    if (current > 1 && !url) pluginError(hg, 'INVALID_ARGUMENT', '分頁游標無效');
    const html = await getPage(url, ctx);
    const family = TAG.test(path) ? new RegExp('^' + escapeRegExp(path)) : /^\/trending_videos\//;
    const next = nextAnchor(html, current, family);
    return { items: parseCards(html), page: current, next };
  }
  function pageResult(result, extra) {
    return { items: result.items, next: result.next ? JSON.stringify({ page: result.page + 1, url: result.next, ...extra }) : null, total: result.items.length };
  }

  return {
    home: {
      async getSections(params, ctx) {
        try {
          const result = await listing('/', ctx, 1);
          if (!result.items.length) return { items: [], next: null };
          return { items: [{ id: 'recommended', title: '推薦', layout: 'row', imageAspect: 'landscape', more: true, items: result.items.slice(0, 12) }], next: null };
        } catch (error) { if (error && error.code === 'CANCELLED') throw error; return { items: [], next: null }; }
      },
      async listSection({ sectionId, cursor }, ctx) {
        if (sectionId !== 'recommended') pluginError(hg, 'INVALID_ARGUMENT', '未知分區');
        const state = readCursor(cursor, { page: 1 });
        return pageResult(await listing('/', ctx, state.page, state.url), { sectionId });
      }
    },
    catalog: {
      async getCategories(params, ctx) {
        const categories = [{ id: '/', label: '推薦' }], seen = new Set();
        try {
          const html = await getPage('/tags/', ctx);
          for (const match of html.matchAll(/<a\b[^>]*href=["'](\/s\/[a-zA-Z0-9_%+-]+\/)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
            const label = stripTags(match[2]);
            if (!label || label.length > 60 || seen.has(match[1])) continue;
            seen.add(match[1]);
            categories.push({ id: match[1], label: truncate(label, 60) });
            if (categories.length >= 61) break;
          }
        } catch (error) { if (error && error.code === 'CANCELLED') throw error; }
        return categories;
      },
      async list({ categoryId, cursor }, ctx) {
        const category = text(categoryId);
        const path = TAG.test(category) ? category : '/';
        const state = readCursor(cursor, { page: 1 });
        return pageResult(await listing(path, ctx, state.page, state.url), { categoryId: category });
      }
    },
    search: {
      async search({ query, cursor }, ctx) {
        const keyword = truncate(query, 80).trim();
        if (!keyword) return { items: [], next: null, total: 0 };
        const path = '/s/' + encodeURIComponent(keyword.toLowerCase()).replace(/%20/g, '+') + '/';
        const state = readCursor(cursor, { page: 1 });
        return pageResult(await listing(path, ctx, state.page, state.url), { query: keyword });
      }
    },
    media: {
      async getDetail({ id }, ctx) {
        const work = parseMediaID(id);
        if (!work) pluginError(hg, 'INVALID_ARGUMENT', 'SpankBang ID 無效');
        const html = await getPage(workPath(work), ctx);
        const title = stripTags(/#new-video-page[\s\S]{0,4000}?<h1[^>]*>([\s\S]{0,300}?)<\/h1>/i.exec(html)?.[1]
          || /<h1[^>]*>([\s\S]{0,300}?)<\/h1>/i.exec(html)?.[1] || '');
        if (!title) pluginError(hg, 'NOT_FOUND', '影片不存在');
        const imgTag = /<img\b[^>]*id=["']player_cover_img["'][^>]*>/i.exec(html)?.[0] || '';
        const tags = [], seen = new Set();
        for (const match of html.matchAll(/<a\b[^>]*href=["'](\/s\/[a-zA-Z0-9_%+-]+)\/["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
          const name = stripTags(match[2]);
          if (!name || name.length > 60 || seen.has(match[1])) continue;
          seen.add(match[1]);
          tags.push(truncate(name, 60));
          if (tags.length >= 24) break;
        }
        return {
          id: work, title: truncate(title, 256), type: 'movie', category: '视频',
          cover: cover(attr(imgTag, 'src') || metaContent(html, 'og:image')),
          description: stripTags(metaContent(html, 'og:description')).slice(0, 1000), tags,
          playlists: [{ id: 'main', label: '正片', episodes: [{ id: work, index: 1, title: '正片' }] }],
          episodeCount: 1
        };
      },
      async resolvePlayback({ episodeId }, ctx) {
        const work = parseMediaID(episodeId);
        if (!work) pluginError(hg, 'INVALID_ARGUMENT', 'SpankBang 分集 ID 無效');
        const pageUrl = BASE + workPath(work);
        const html = await getPage(workPath(work), ctx);
        const streams = parseStreams(html, pageUrl);
        if (!streams.length) pluginError(hg, 'UNSUPPORTED', '此影片沒有可用的 MP4 清晰度');
        const prefer = hg.settings && hg.settings.get && hg.settings.get('quality');
        const preferred = prefer === 'high' ? streams[0]
          : prefer === 'low' ? streams[streams.length - 1]
          : (streams.find(stream => stream.height <= 720) || streams[streams.length - 1]);
        return { streams: [preferred, ...streams.filter(stream => stream !== preferred)].map(({ height, ...stream }) => stream), expiresAt: Date.now() + 3600000 };
      },
      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (!/(^|\.)spankbang\.com$/i.test(parsed.hostname)) return null;
          const work = WORK.exec(parsed.pathname);
          return work ? { mediaId: work[1] + '/' + work[2] } : null;
        } catch { return null; }
      }
    }
  };
}
