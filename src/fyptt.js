import { stableImageRef } from './_shared/cache.js';

export const meta = {
  id: 'zhenguojian.fyptt',
  name: 'Fyptt',
  version: '0.6.22',
  protocol: 1,
  kind: 'source',
  description: 'Fyptt 站源：短影音推薦、分類、搜尋與原生播放',
  homepage: 'https://fyptt.to',
  defaultHeaders: { Referer: 'https://fyptt.to/' },
  timeouts: { read: 30, playback: 60 },
  linkDomains: ['fyptt.to', 'www.fyptt.to']
};

const BASE = 'https://fyptt.to';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
const ID = /^[1-9]\d{0,11}$/;
const WORK = /^\/([1-9]\d{0,11})\//;
const CATEGORY = /^\/(?:tiktok-[a-z-]+|instagram-porn|nsfw-tiktok|sexy-tiktok)\/$/;

function text(value) { return value == null ? '' : String(value).trim(); }
const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', period: '.', comma: ',', colon: ':', excl: '!', quest: '?', hellip: '…', mdash: '—', ndash: '–', raquo: '»', laquo: '«' };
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
  const match = new RegExp('\\b' + name + '\\s*=\\s*(["\\u0027])([^"\\u0027]*)\\1', 'i').exec(tag);
  return match ? match[2] : '';
}
function firstAttr(tag, names) { for (const name of names) { const value = attr(tag, name); if (value) return value; } return ''; }
function pluginError(hg, code, message, options) { throw new hg.PluginError(code, message, options); }
function cancelled(hg, ctx) { if (ctx && ctx.signal && ctx.signal.aborted) pluginError(hg, 'CANCELLED', '操作已取消'); }
function cover(value) {
  const url = text(value);
  return /^https?:\/\//i.test(url) ? { url: stableImageRef(url), headers: { Referer: BASE + '/' } } : undefined;
}
function parseMediaID(id) { const value = text(id); return ID.test(value) ? value : null; }
function siteUrl(value) {
  try {
    const url = new URL(value, BASE);
    if (url.protocol !== 'https:' || !/(^|\.)fyptt\.to$/i.test(url.hostname)) return null;
    return url;
  } catch { return null; }
}
function parseCards(html) {
  const out = [], seen = new Set();
  const segments = html.split(/<div\b[^>]*class=["'][^"']*\bfl-post-grid-post\b/i).slice(1);
  for (const segment of segments) {
    const anchor = /<a\b[^>]*href=["']([^"']+)["'][^>]*>/i.exec(segment);
    if (!anchor) continue;
    const url = siteUrl(unescapeHTML(anchor[1]));
    if (!url) continue;
    const id = WORK.exec(url.pathname)?.[1];
    if (!id || seen.has(id)) continue;
    const img = /<img\b[^>]*>/i.exec(segment)?.[0];
    if (!img) continue;
    const src = firstAttr(img, ['data-src', 'src']);
    if (!src || src.startsWith('data:')) continue;
    const title = stripTags(/<h3\b[^>]*class=["'][^"']*fl-post-grid-title[^"']*["'][^>]*>([\s\S]{0,600}?)<\/h3>/i.exec(segment)?.[1] || '') || stripTags(attr(img, 'alt'));
    if (!title) continue;
    const uploaded = stripTags(/<span\b[^>]*class=["'][^"']*fl-post-grid-date[^"']*["'][^>]*>([\s\S]{0,80}?)<\/span>/i.exec(segment)?.[1] || '');
    seen.add(id);
    const item = { id, title: truncate(title, 256), type: 'movie', category: '视频', cover: cover(unescapeHTML(src)) };
    if (uploaded) item.badge = uploaded;
    out.push(item);
  }
  return out;
}
function nextUrl(html) {
  for (const match of html.matchAll(/<a\b[^>]*>([\s\S]{0,60}?)<\/a>/gi)) {
    const tag = match[0], inner = stripTags(match[1]);
    if (!/\bclass=["'][^"']*\bnext\b[^"']*page-numbers/i.test(tag) && !/\bclass=["'][^"']*page-numbers[^"']*\bnext\b/i.test(tag)) continue;
    if (!/next|»/i.test(inner) && !/page-numbers/.test(tag)) continue;
    const url = siteUrl(unescapeHTML(attr(tag, 'href')));
    return url ? url.href : '';
  }
  return '';
}

export default function createPlugin(hg) {
  async function getPage(path, ctx) {
    cancelled(hg, ctx);
    const url = path.startsWith('http') ? path : BASE + path;
    const response = await hg.http.fetch({
      url, method: 'GET', headers: { Referer: BASE + '/', 'User-Agent': UA }, responseType: 'text',
      signal: ctx && ctx.signal, timeoutMs: 28000, maxBytes: 8 * 1024 * 1024, retry: 1, credentials: 'omit'
    });
    if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', 'Fyptt 请求失败', { details: { status: response.status } });
    const html = text(response.data);
    if (!html) pluginError(hg, 'PARSE', 'Fyptt 頁面為空');
    return html;
  }
  function readCursor(cursor, fallback) {
    if (!cursor) return fallback;
    try { const state = JSON.parse(cursor); return Number.isInteger(state.page) && state.page > 0 ? state : fallback; }
    catch { pluginError(hg, 'INVALID_ARGUMENT', '分頁游標無效'); }
  }
  async function listing(path, ctx, page, cursorUrl, keyword) {
    const current = Math.max(1, Math.floor(Number(page) || 1));
    const suffix = keyword ? '?s=' + encodeURIComponent(keyword) : '';
    const url = current === 1 ? BASE + path + suffix : text(cursorUrl);
    if (current > 1 && !url) pluginError(hg, 'INVALID_ARGUMENT', '分頁游標無效');
    const html = await getPage(url, ctx);
    return { items: parseCards(html), page: current, next: nextUrl(html) };
  }
  function pageResult(result, extra) {
    return { items: result.items, next: result.next ? JSON.stringify({ page: result.page + 1, url: result.next, ...extra }) : null, total: result.items.length };
  }
  async function detailPage(id, ctx) {
    const work = parseMediaID(id);
    if (!work) pluginError(hg, 'INVALID_ARGUMENT', 'Fyptt ID 無效');
    const html = await getPage('/?p=' + work, ctx);
    const title = stripTags(/<h1\b[^>]*class=["'][^"']*fl-heading[^"']*["'][^>]*>([\s\S]{0,600}?)<\/h1>/i.exec(html)?.[1] || /<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']*)["']/i.exec(html)?.[1] || '');
    if (!title) pluginError(hg, 'NOT_FOUND', '影片不存在');
    const ogImage = /<meta[^>]+property=["']og:image["'][^>]*>/i.exec(html)?.[0];
    const ogDescription = /<meta[^>]+property=["']og:description["'][^>]*content=["']([^"']*)["']/i.exec(html)?.[1] || /<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i.exec(html)?.[1] || '';
    return { work, html, title, coverUrl: attr(ogImage || '', 'content'), description: stripTags(ogDescription) };
  }

  return {
    home: {
      async getSections(params, ctx) {
        const result = await listing('/', ctx, 1);
        if (!result.items.length) return { items: [], next: null };
        return { items: [{ id: 'recommended', title: '推薦', layout: 'row', imageAspect: 'portrait', more: true, items: result.items.slice(0, 12) }], next: null };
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
        const html = await getPage('/', ctx);
        for (const match of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,160}?)<\/a>/gi)) {
          const url = siteUrl(unescapeHTML(match[1]));
          if (!url || !CATEGORY.test(url.pathname) || seen.has(url.pathname)) continue;
          const label = stripTags(match[2]);
          if (!label || label.length > 60) continue;
          seen.add(url.pathname);
          categories.push({ id: url.pathname, label: truncate(label, 60) });
          if (categories.length >= 61) break;
        }
        return categories;
      },
      async list({ categoryId, cursor }, ctx) {
        const category = text(categoryId);
        const path = CATEGORY.test(category) ? category : '/';
        const state = readCursor(cursor, { page: 1 });
        return pageResult(await listing(path, ctx, state.page, state.url), { categoryId: category });
      }
    },
    search: {
      async search({ query, cursor }, ctx) {
        const keyword = truncate(query, 80).trim();
        if (!keyword) return { items: [], next: null, total: 0 };
        const state = readCursor(cursor, { page: 1 });
        return pageResult(await listing('/', ctx, state.page, state.url, keyword), { query: keyword });
      }
    },
    media: {
      async getDetail({ id }, ctx) {
        const { work, title, coverUrl, description } = await detailPage(id, ctx);
        return {
          id: work, title: truncate(title, 256), type: 'movie', category: '视频',
          cover: cover(unescapeHTML(coverUrl)),
          description: truncate(description, 1000),
          tags: [],
          playlists: [{ id: 'main', label: '正片', episodes: [{ id: work, index: 1, title: '正片' }] }],
          episodeCount: 1
        };
      },
      async resolvePlayback({ episodeId }, ctx) {
        const { work, html } = await detailPage(episodeId, ctx);
        let embed = '';
        for (const match of html.matchAll(/<iframe\b[^>]*src=["']([^"']+)["']/gi)) {
          const url = siteUrl(unescapeHTML(match[1]));
          if (url && ['/fypttstr.php', '/fypttjwstrhls.php'].includes(url.pathname)) { embed = url.href; break; }
        }
        if (!embed) pluginError(hg, 'UNSUPPORTED', '此影片暂無可用播放地址');
        const player = await getPage(embed, ctx);
        const streams = [], seen = new Set();
        for (const match of player.matchAll(/<(?:source)\b[^>]*>/gi)) {
          const raw = unescapeHTML(attr(match[0], 'src'));
          if (!raw || seen.has(raw)) continue;
          let url;
          try {
            url = new URL(raw);
            if (url.protocol !== 'https:' || url.username || url.password) continue;
          } catch { continue; }
          if (!/\.(mp4|m3u8)$/i.test(url.pathname)) continue;
          seen.add(raw);
          streams.push({ url: url.href, kind: 'media', format: /\.m3u8$/i.test(url.pathname) ? 'hls' : 'progressive', label: '原畫', headers: { Referer: embed, 'User-Agent': UA } });
        }
        if (!streams.length) pluginError(hg, 'UNSUPPORTED', '此影片暂無可用播放地址');
        streams[0].preferred = true;
        return { streams, expiresAt: Date.now() + 3600000, playPage: BASE + '/' + work + '/' };
      },
      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (!/(^|\.)fyptt\.to$/i.test(parsed.hostname)) return null;
          const work = WORK.exec(parsed.pathname);
          return work ? { mediaId: work[1] } : null;
        } catch { return null; }
      }
    }
  };
}
