import { stableImageRef } from './_shared/cache.js';

export const meta = {
  id: 'zhenguojian.thumbzilla',
  name: 'Thumbzilla',
  version: '0.6.22',
  protocol: 1,
  kind: 'source',
  description: 'Thumbzilla 站源：推薦、分類、搜尋與多清晰度 HLS',
  homepage: 'https://www.thumbzilla.com',
  defaultHeaders: { Referer: 'https://www.thumbzilla.com/' },
  timeouts: { read: 30, playback: 60 },
  linkDomains: ['thumbzilla.com', 'www.thumbzilla.com']
};

const BASE = 'https://www.thumbzilla.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
const ID = /^\d{1,12}$/;
const WORK = /^\/watch\/(\d+)\/?$/i;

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
function cover(value) {
  const url = unescapeHTML(text(value));
  return /^https?:\/\//i.test(url) ? { url: stableImageRef(url), headers: { Referer: BASE + '/' } } : undefined;
}
function parseMediaID(id) { const value = text(id); return ID.test(value) ? value : null; }
function parseCards(html) {
  const out = [], seen = new Set();
  for (const match of html.matchAll(/<a\b[^>]*href=["']\/watch\/(\d+)\/["'][^>]*>([\s\S]{0,4000}?)<\/a>/gi)) {
    const id = match[1];
    if (seen.has(id)) continue;
    const inner = match[2];
    const img = /<img\b[^>]*>/i.exec(inner)?.[0];
    if (!img) continue;
    const src = firstAttr(img, ['data-poster', 'data-src', 'src']);
    if (!src || src.startsWith('data:')) continue;
    const title = text(attr(img, 'alt'));
    if (!title) continue;
    const rest = html.slice(match.index, match.index + 2200);
    const duration = /<div class="video-duration[^"]*"[^>]*>\s*<span>([\s\S]{0,80}?)<\/span>/i.exec(rest)?.[1];
    seen.add(id);
    const item = { id, title: truncate(title, 256), type: 'movie', category: '视频', cover: cover(src) };
    if (duration && stripTags(duration)) item.badge = stripTags(duration);
    out.push(item);
  }
  return out;
}
function nextUrl(html) {
  const match = /<link\b[^>]*rel=["']next["'][^>]*href=["']([^"']+)["']/i.exec(html) || /<link\b[^>]*href=["']([^"']+)["'][^>]*rel=["']next["']/i.exec(html);
  if (!match) return '';
  try {
    const url = new URL(unescapeHTML(match[1]), BASE);
    return /(^|\.)thumbzilla\.com$/i.test(url.hostname) ? url.href : '';
  } catch { return ''; }
}

export default function createPlugin(hg) {
  async function getPage(path, ctx) {
    cancelled(hg, ctx);
    const url = path.startsWith('http') ? path : BASE + path;
    const response = await hg.http.fetch({
      url, method: 'GET', headers: { Referer: BASE + '/', 'User-Agent': UA }, responseType: 'text',
      signal: ctx && ctx.signal, timeoutMs: 28000, maxBytes: 8 * 1024 * 1024, retry: 1, credentials: 'omit'
    });
    if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', 'Thumbzilla 请求失败', { details: { status: response.status } });
    const html = text(response.data);
    if (!html) pluginError(hg, 'PARSE', 'Thumbzilla 頁面為空');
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
    return { items: parseCards(html), page: current, next: nextUrl(html) };
  }
  function pageResult(result, extra) {
    return { items: result.items, next: result.next ? JSON.stringify({ page: result.page + 1, url: result.next, ...extra }) : null, total: result.items.length };
  }

  return {
    home: {
      async getSections(params, ctx) {
        const result = await listing('/', ctx, 1);
        if (!result.items.length) return { items: [], next: null };
        return { items: [{ id: 'recommended', title: '推薦', layout: 'row', imageAspect: 'landscape', more: true, items: result.items.slice(0, 12) }], next: null };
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
        for (const match of html.matchAll(/<a\b[^>]*href=["'](\/category\/[a-z0-9-]+\/)["'][^>]*>([\s\S]{0,160}?)<\/a>/gi)) {
          const label = stripTags(match[2]);
          if (!label || label.length > 60 || seen.has(match[1])) continue;
          seen.add(match[1]);
          categories.push({ id: match[1], label: truncate(label, 60) });
          if (categories.length >= 61) break;
        }
        return categories;
      },
      async list({ categoryId, cursor }, ctx) {
        const category = text(categoryId);
        const path = /^\/category\/[a-z0-9-]+\/$/.test(category) ? category : '/';
        const state = readCursor(cursor, { page: 1 });
        return pageResult(await listing(path, ctx, state.page, state.url), { categoryId: category });
      }
    },
    search: {
      async search({ query, cursor }, ctx) {
        const keyword = truncate(query, 80).trim();
        if (!keyword) return { items: [], next: null, total: 0 };
        const path = '/search/?query=' + encodeURIComponent(keyword);
        const state = readCursor(cursor, { page: 1 });
        return pageResult(await listing(path, ctx, state.page, state.url), { query: keyword });
      }
    },
    media: {
      async getDetail({ id }, ctx) {
        const work = parseMediaID(id);
        if (!work) pluginError(hg, 'INVALID_ARGUMENT', 'Thumbzilla ID 無效');
        const html = await getPage('/watch/' + work + '/', ctx);
        const title = stripTags(/<h1[^>]*class="[^"]*videoTitle[^"]*"[^>]*>([\s\S]{0,600}?)<\/h1>/i.exec(html)?.[1] || /<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']*)["']/i.exec(html)?.[1] || '');
        if (!title) pluginError(hg, 'NOT_FOUND', '影片不存在');
        const tags = [], seen = new Set();
        for (const match of html.matchAll(/<a\b[^>]*href=["']\/porntags\/([a-z0-9-]+)\/["'][^>]*>([\s\S]{0,120}?)<\/a>/gi)) {
          const name = stripTags(match[2]);
          if (!name || seen.has(match[1])) continue;
          seen.add(match[1]);
          tags.push(truncate(name, 60));
          if (tags.length >= 24) break;
        }
        const ogImage = /<meta[^>]+property=["']og:image["'][^>]*>/i.exec(html)?.[0];
        const duration = Number(/<meta[^>]+property=["']video:duration["'][^>]*content=["'](\d+)["']/i.exec(html)?.[1] || 0);
        const uploader = stripTags(/<a\b[^>]*class="[^"]*author-title-text[^"]*"[^>]*>([\s\S]{0,120}?)<\/a>/i.exec(html)?.[1] || '');
        return {
          id: work, title: truncate(title, 256), type: 'movie', category: '视频',
          cover: cover(attr(ogImage || '', 'content')),
          description: stripTags(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i.exec(html)?.[1] || '').slice(0, 1000),
          duration: duration || undefined,
          tags,
          credits: uploader ? [{ role: 'uploader', name: uploader }] : [],
          playlists: [{ id: 'main', label: '正片', episodes: [{ id: work, index: 1, title: '正片' }] }],
          episodeCount: 1
        };
      },
      async resolvePlayback({ episodeId }, ctx) {
        const work = parseMediaID(episodeId);
        if (!work) pluginError(hg, 'INVALID_ARGUMENT', 'Thumbzilla 分集 ID 無效');
        const pageUrl = BASE + '/watch/' + work + '/';
        const html = await getPage('/watch/' + work + '/', ctx);
        const raw = /mediaDefinition:\s*(\[[\s\S]*?\])\s*,\s*(?:poster|videoUrl)/i.exec(html)?.[1];
        if (!raw) pluginError(hg, 'PARSE', '未找到播放配置');
        let definitions;
        try { definitions = JSON.parse(raw); } catch { pluginError(hg, 'PARSE', '播放配置不是 JSON'); }
        const streams = [], seen = new Set();
        async function expand(url) {
          const response = await hg.http.fetch({ url, method: 'GET', headers: { Referer: pageUrl, 'User-Agent': UA }, responseType: 'text', signal: ctx && ctx.signal, timeoutMs: 20000, maxBytes: 2 * 1024 * 1024, retry: 1, credentials: 'omit' });
          if (!response.ok) return [];
          try { const rows = JSON.parse(text(response.data)); return Array.isArray(rows) ? rows : []; } catch { return []; }
        }
        for (const entry of Array.isArray(definitions) ? definitions : []) {
          if (!entry || entry.format !== 'hls' || !entry.videoUrl) continue;
          for (const variant of await expand(entry.videoUrl)) {
            if (!variant || variant.format !== 'hls' || !variant.videoUrl || seen.has(variant.videoUrl)) continue;
            seen.add(variant.videoUrl);
            const quality = Number(String(variant.quality || variant.height || '').replace(/[^\d]/g, ''));
            streams.push({ url: variant.videoUrl, kind: 'media', format: 'hls', label: quality ? quality + 'P' : 'HLS', height: quality || 0, headers: { Referer: pageUrl, 'User-Agent': UA } });
          }
        }
        streams.sort((a, b) => b.height - a.height);
        const valid = streams.filter(stream => { try { const u = new URL(stream.url); return u.protocol === 'https:' && !u.username && !u.password; } catch { return false; } });
        if (!valid.length) pluginError(hg, 'UNSUPPORTED', '此影片沒有可用的 HLS 清晰度');
        const preferred = valid.find(stream => stream.height <= 720 && stream.height > 0) || valid[0];
        return { streams: [preferred, ...valid.filter(stream => stream !== preferred)].map(({ height, ...stream }) => stream), expiresAt: Date.now() + 3600000 };
      },
      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (!/(^|\.)thumbzilla\.com$/i.test(parsed.hostname)) return null;
          const work = WORK.exec(parsed.pathname);
          return work ? { mediaId: work[1] } : null;
        } catch { return null; }
      }
    }
  };
}
