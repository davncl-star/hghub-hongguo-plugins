import { stableImageRef } from './_shared/cache.js';

export const meta = {
  id: 'zhenguojian.eporner',
  name: 'Eporner',
  version: '0.6.22',
  protocol: 1,
  kind: 'source',
  description: 'Eporner 成人站源：推薦、分類、搜尋與多清晰度 MP4',
  homepage: 'https://www.eporner.com',
  defaultHeaders: { Referer: 'https://www.eporner.com/' },
  timeouts: { read: 30, playback: 60 },
  linkDomains: ['eporner.com', 'www.eporner.com'],
  settings: [{ key: 'quality', type: 'select', label: '默認清晰度', default: 'auto',
    options: [{ value: 'auto', label: '720P 以下最佳' }, { value: 'high', label: '最高清晰度' }, { value: 'low', label: '最低清晰度' }] }]
};

const BASE = 'https://www.eporner.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
const ID = /^[a-z0-9]+\/[^/?#\\\s]{1,240}$/i;
const WORK = /^\/video-([a-z0-9]+)\/([^/?#]+)\/?$/i;
const QUALITY = /^(240|360|480|720|1080|1440|2160)p$/i;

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
  const value = text(id).replace(/^\/+/, '');
  return ID.test(value) ? value : null;
}
function workPath(work) { const split = work.indexOf('/'); return '/video-' + work.slice(0, split) + '/' + work.slice(split + 1) + '/'; }
function parseCards(html) {
  const out = [], seen = new Set();
  for (const match of html.matchAll(/<a\b[^>]*href=["'](\/video-([a-z0-9]+)\/([^"'?#]+?)\/?)["'][^>]*>([\s\S]{0,600}?)<\/a>/gi)) {
    const code = match[2];
    if (seen.has(code)) continue;
    const inner = match[4], img = /<img\b[^>]*>/i.exec(inner)?.[0];
    if (!img) continue;
    const src = firstAttr(img, ['data-src', 'data-original', 'src']);
    if (!src || src.startsWith('data:')) continue;
    const title = text(attr(img, 'alt')) || stripTags(inner);
    if (!title) continue;
    const rest = html.slice(match.index, match.index + 1600);
    const duration = /<span class="mbtim"[^>]*>([^<]*)<\/span>/i.exec(rest)?.[1];
    const views = /<span class="mbvie"[^>]*>([^<]*)<\/span>/i.exec(rest)?.[1];
    seen.add(code);
    const item = { id: code + '/' + match[3], title: truncate(title, 256), type: 'movie', category: '视频', cover: cover(src) };
    if (duration) item.badge = text(duration);
    const count = Number(text(views).replace(/[^\d]/g, ''));
    if (count) item.stats = { views: count };
    out.push(item);
  }
  return out;
}
function nextAnchor(html, page, basePath, keyword) {
  const want = String(page + 1);
  for (const match of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    if (stripTags(match[2]) !== want) continue;
    let url;
    try { url = new URL(unescapeHTML(match[1]), BASE); } catch { continue; }
    if (!/(^|\.)eporner\.com$/i.test(url.hostname) || url.search || url.hash) continue;
    const path = url.pathname;
    if (!/\/\d+\/$/.test(path)) continue;
    if (basePath === '/' ? /^\/\d+\/$/.test(path) : path.includes('/' + keyword + '/')) return url.href;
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
    if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', 'Eporner 请求失败', { details: { status: response.status } });
    const html = text(response.data);
    if (!html) pluginError(hg, 'PARSE', 'Eporner 頁面為空');
    return html;
  }
  function readCursor(cursor, fallback) {
    if (!cursor) return fallback;
    try { const state = JSON.parse(cursor); return Number.isInteger(state.page) && state.page > 0 ? state : fallback; }
    catch { pluginError(hg, 'INVALID_ARGUMENT', '分頁游標無效'); }
  }
  async function listing(path, ctx, page, cursorUrl, keyword) {
    const current = Math.max(1, Math.floor(Number(page) || 1));
    const url = current === 1 ? BASE + path : text(cursorUrl);
    if (current > 1 && !url) pluginError(hg, 'INVALID_ARGUMENT', '分頁游標無效');
    const html = await getPage(url, ctx);
    const next = nextAnchor(html, current, path, keyword || '');
    return { items: parseCards(html), page: current, next };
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
        try {
          const html = await getPage('/', ctx);
          for (const match of html.matchAll(/<a\b[^>]*href=["'](\/cat\/[a-z0-9-]+\/)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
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
        const path = /^\/cat\/[a-z0-9-]+\/$/.test(category) ? category : '/';
        const state = readCursor(cursor, { page: 1 });
        const keyword = path.split('/').filter(Boolean).pop() || '';
        return pageResult(await listing(path, ctx, state.page, state.url, keyword), { categoryId: category });
      }
    },
    search: {
      async search({ query, cursor }, ctx) {
        const keyword = truncate(query, 80).trim();
        if (!keyword) return { items: [], next: null, total: 0 };
        const slug = keyword.toLowerCase().replace(/\s+/g, '-');
        const path = '/search/' + encodeURIComponent(slug) + '/';
        const state = readCursor(cursor, { page: 1 });
        return pageResult(await listing(path, ctx, state.page, state.url, slug), { query: keyword });
      }
    },
    media: {
      async getDetail({ id }, ctx) {
        const work = parseMediaID(id);
        if (!work) pluginError(hg, 'INVALID_ARGUMENT', 'Eporner ID 無效');
        const html = await getPage(workPath(work), ctx);
        const h1 = /<h1[^>]*>([\s\S]{0,600}?)<\/h1>/i.exec(html)?.[1] || '';
        const title = stripTags(h1.replace(/<span class="vid-(?:length|quality)">[\s\S]*?<\/span>/gi, ''));
        if (!title) pluginError(hg, 'NOT_FOUND', '影片不存在');
        const tags = [], seen = new Set();
        for (const match of html.matchAll(/<a\b[^>]*href=["']\/tag\/([a-z0-9-]+)\/["'][^>]*>([\s\S]{0,120}?)<\/a>/gi)) {
          const name = stripTags(match[2]);
          if (!name || seen.has(match[1])) continue;
          seen.add(match[1]);
          tags.push(truncate(name, 60));
          if (tags.length >= 24) break;
        }
        const ogImage = /<meta[^>]+property=["']og:image["'][^>]*>/i.exec(html)?.[0];
        return {
          id: work, title: truncate(title, 256), type: 'movie', category: '视频',
          cover: cover(attr(ogImage || '', 'content')),
          description: stripTags(/<meta[^>]+property=["']og:description["'][^>]*content=["']([^"']*)["']/i.exec(html)?.[1] || '').slice(0, 1000),
          tags,
          playlists: [{ id: 'main', label: '正片', episodes: [{ id: work, index: 1, title: '正片' }] }],
          episodeCount: 1
        };
      },
      async resolvePlayback({ episodeId }, ctx) {
        const work = parseMediaID(episodeId);
        if (!work) pluginError(hg, 'INVALID_ARGUMENT', 'Eporner 分集 ID 無效');
        const pageUrl = BASE + workPath(work);
        const html = await getPage(workPath(work), ctx);
        const streams = [], seen = new Set();
        for (const match of html.matchAll(/href=["'](\/dload\/[a-z0-9]+\/(\d+)\/[a-z0-9-]+\.mp4)["']/gi)) {
          const height = Number(match[2]);
          const url = BASE + match[1];
          if (!height || seen.has(url)) continue;
          seen.add(url);
          streams.push({ url, kind: 'media', format: 'progressive', label: height + 'P', height, headers: { Referer: pageUrl, 'User-Agent': UA } });
        }
        const direct = /"contentUrl":\s*"([^"]+)"/i.exec(html)?.[1] || /data-vid=["']([^"']+\.mp4)["']/i.exec(html)?.[1];
        if (direct && !streams.length) {
          const url = /^https?:/i.test(direct) ? direct : 'https://gvideo.eporner.com/' + direct;
          if (!seen.has(url)) streams.push({ url, kind: 'media', format: 'progressive', label: '預設', height: 720, headers: { Referer: pageUrl, 'User-Agent': UA } });
        }
        streams.sort((a, b) => b.height - a.height);
        const valid = streams.filter(stream => { try { const u = new URL(stream.url); return u.protocol === 'https:' && !u.username && !u.password; } catch { return false; } });
        if (!valid.length) pluginError(hg, 'UNSUPPORTED', '此影片沒有可用的 MP4 清晰度');
        const prefer = hg.settings && hg.settings.get && hg.settings.get('quality');
        const preferred = prefer === 'high' ? valid[0]
          : prefer === 'low' ? valid[valid.length - 1]
          : (valid.find(stream => stream.height <= 720) || valid[valid.length - 1]);
        return { streams: [preferred, ...valid.filter(stream => stream !== preferred)].map(({ height, ...stream }) => stream), expiresAt: Date.now() + 3600000 };
      },
      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (!/(^|\.)eporner\.com$/i.test(parsed.hostname)) return null;
          const work = WORK.exec(parsed.pathname);
          return work ? { mediaId: work[1] + '/' + work[2] } : null;
        } catch { return null; }
      }
    }
  };
}
