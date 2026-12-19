import { stableImageRef } from './_shared/cache.js';

export const meta = {
  id: 'zhenguojian.jable',
  name: 'JableTV',
  version: '0.6.22',
  protocol: 1,
  kind: 'source',
  description: 'JableTV JAV 站源：熱門、搜尋、分類與 HLS 播放',
  homepage: 'https://jable.tv',
  defaultHeaders: { Referer: 'https://jable.tv/' },
  timeouts: { read: 30, playback: 60 },
  linkDomains: ['jable.tv', 'www.jable.tv'],
  network: { mode: 'browser', origin: 'https://jable.tv', vpnHint: true },
  settings: [{ key: 'quality', type: 'select', label: '默認清晰度', default: '1080',
    options: [{ value: '1080', label: '1080P' }, { value: '720', label: '720P' }, { value: '480', label: '480P' }] }]
};

const BASE = 'https://jable.tv';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
const SLUG = /^[a-z0-9][a-z0-9-]{1,120}$/;
const CATEGORY = /^\/(?:categories|tags|models)\/[a-zA-Z0-9_%+-]+\/$/;

function text(value) { return value == null ? '' : String(value).trim(); }
function unescapeHTML(value) {
  return text(value).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code) || 0));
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
function mediaID(slug) { return 'jable:' + slug; }
function parseMediaID(id) {
  const match = /^jable:([a-z0-9][a-z0-9-]{1,120})(?::([1-9][0-9]?))?$/.exec(text(id));
  return match ? { slug: match[1], part: Number(match[2] || 1) } : null;
}
function pageURL(path, page) {
  const clean = path.replace(/\/+$/, '');
  return BASE + clean + '/' + (page > 1 ? page + '/' : '');
}
function cover(value) {
  const url = text(value);
  return /^https?:\/\//i.test(url) ? { url: stableImageRef(url), headers: { Referer: BASE + '/' } } : undefined;
}
function identity(slug, labels) {
  const code = slug.replace(/(?:-(?:uncensored-leak|uncensored|chinese-subtitle|english-subtitle))+$/, '');
  const editions = [], raw = slug + ' ' + text(labels);
  if (/uncensored-leak|无码流出|無碼流出/i.test(raw)) editions.push('无码流出');
  else if (/uncensored|无码|無碼/i.test(raw)) editions.push('无码');
  if (/chinese-subtitle|中文字幕/i.test(raw)) editions.push('中文字幕');
  if (/english-subtitle|英文字幕/i.test(raw)) editions.push('英文字幕');
  return { workCode: /^(?:\d{0,4}[a-z]{2,12}-\d{2,8}[a-z]?|fc2-ppv-\d{2,12})$/i.test(code) ? code.toUpperCase() : '', editions };
}

function cardWindows(html) {
  return html.split(/<div[^>]*class=["'][^"']*\bvideo-img-box\b(?![-\w])[^"']*["'][^>]*>/i).slice(1).map(part => part.slice(0, 6000));
}
function parseCards(html) {
  const out = [], seen = new Set();
  for (const block of cardWindows(html)) {
    const anchor = /<a[^>]+href=["']([^"']+)["'][^>]*>/i.exec(block);
    const href = anchor ? anchor[1] : '';
    const match = /^(?:https?:\/\/jable\.tv)?\/videos\/([a-z0-9][a-z0-9-]{1,120})\/(?:[?#]|$)/i.exec(href);
    const img = /<img[^>]*>/i.exec(block)?.[0] || '';
    const image = firstAttr(img, ['data-src', 'src']);
    const title = stripTags(
      /<h6[^>]*class=["'][^"']*\btitle\b[^"']*["'][^>]*>[\s\S]{0,600}?<a[^>]*>([\s\S]{1,500}?)<\/a>/i.exec(block)?.[1]
      || /<a[^>]*>([\s\S]{1,500}?)<\/a>/i.exec(block)?.[1] || '');
    if (!match || !title || !/^https?:\/\//i.test(image) || seen.has(match[1])) continue;
    seen.add(match[1]);
    const identityLine = identity(match[1], stripTags(block.slice(0, 2000)));
    const item = { id: mediaID(match[1]), title: truncate(title, 256), type: 'movie', category: '视频', cover: cover(image) };
    if (identityLine.workCode) item.tags = [identityLine.workCode];
    out.push(item);
  }
  return out;
}
function lastPage(html) {
  let max = 1;
  const area = /<ul[^>]*class=["'][^"']*\bpagination\b[^"']*["'][^>]*>([\s\S]{0,20000}?)<\/ul>/i.exec(html)?.[1] || '';
  for (const match of area.matchAll(/\/(\d+)\/(?:[?#"']|$)/g)) {
    const page = Number(match[1]);
    if (page > max && page < 100000) max = page;
  }
  return max;
}
function categoryDirectory(html) {
  const out = [], seen = new Set();
  for (const match of html.matchAll(/<a[^>]+href=["'](?:https?:\/\/jable\.tv)?(\/(?:categories|tags|models)\/[a-zA-Z0-9_%+-]+\/)["'][^>]*>([\s\S]{1,300}?)<\/a>/gi)) {
    const path = match[1], label = stripTags(match[2]);
    if (!label || label.length > 80 || seen.has(path)) continue;
    seen.add(path);
    out.push({ id: path, label: truncate(label, 60) });
    if (out.length >= 499) break;
  }
  return out;
}

export default function createPlugin(hg) {
  async function fetchText(url, ctx, options) {
    cancelled(hg, ctx);
    const request = {
      url, method: (options && options.method) || 'GET', headers: (options && options.headers) || {}, responseType: 'text',
      signal: ctx && ctx.signal, timeoutMs: (options && options.timeoutMs) || (/^https:\/\/jable\.tv\//.test(url) ? 28000 : 20000),
      maxBytes: 4 * 1024 * 1024, retry: 1, credentials: 'omit'
    };
    const response = await hg.http.fetch(request);
    if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', 'JableTV 请求失败', { details: { status: response.status } });
    return response;
  }
  async function getPage(path, ctx) {
    const response = await fetchText(BASE + path, ctx, { headers: { Referer: BASE + '/', 'User-Agent': UA } });
    if (response.status === 404) pluginError(hg, 'NOT_FOUND', '影片不存在');
    const html = text(response.data);
    if (html.length > 4 * 1024 * 1024) pluginError(hg, 'PARSE', '影片页面过大');
    return html;
  }
  async function listing(path, ctx, page) {
    const current = Math.max(1, Math.floor(Number(page) || 1));
    const html = await getPage(pageURL(path, current).slice(BASE.length), ctx);
    return { items: parseCards(html), page: current, totalPages: lastPage(html) };
  }
  function pageResult(result, cursorState) {
    return { items: result.items, next: result.page < result.totalPages
      ? JSON.stringify({ page: result.page + 1, ...cursorState }) : null, total: result.items.length };
  }
  function readCursor(cursor, fallback) {
    if (!cursor) return fallback;
    try { const state = JSON.parse(cursor); return Number.isInteger(state.page) && state.page > 0 ? state : fallback; }
    catch { pluginError(hg, 'INVALID_ARGUMENT', '分页游标无效'); }
  }
  const ROUTES = { hot: '/hot', new: '/latest-updates', release: '/new-release' };
  const TITLES = { hot: '本周热门', new: '最近更新', release: '最新上市' };

  function detailTags(hg, html) {
    const info = /<[a-z][a-z0-9]*[^>]*class=["'][^"']*\bvideo-info\b[^"']*["'][\s\S]{0,60000}/i.exec(html)?.[0] || html;
    const out = [], seen = new Set();
    for (const match of info.matchAll(/<a[^>]+href=["'](?:https?:\/\/jable\.tv)?(\/(?:categories|tags|models)\/[a-zA-Z0-9_%+-]+\/)["'][^>]*>([\s\S]{0,400}?)<\/a>/gi)) {
      const tooltip = /<[^>]+(?:data-original-title|title)=["']([^"']{1,120})["']/i.exec(match[2])?.[1];
      const name = tooltip || stripTags(match[2]);
      if (!name || seen.has(name)) continue;
      seen.add(name);
      out.push({ name, keyword: '', filters: { category: match[1] } });
      if (out.length >= 32) break;
    }
    return out;
  }

  return {
    home: {
      async getSections(params, ctx) {
        const sections = [];
        for (const key of ['hot', 'new', 'release']) {
          try {
            const result = await listing(ROUTES[key], ctx, 1);
            if (result.items.length) sections.push({ id: key, title: TITLES[key], layout: 'row', imageAspect: 'landscape', more: true, items: result.items.slice(0, 12) });
          } catch (error) { if (error && error.code === 'CANCELLED') throw error; }
        }
        return { items: sections, next: null };
      },
      async listSection({ sectionId, cursor }, ctx) {
        if (!ROUTES[sectionId]) pluginError(hg, 'INVALID_ARGUMENT', '未知分区');
        const state = readCursor(cursor, { page: 1 });
        return pageResult(await listing(ROUTES[sectionId], ctx, state.page), { sectionId });
      }
    },
    catalog: {
      async getCategories(ctx) {
        const html = await getPage('/categories/', ctx);
        const categories = categoryDirectory(html);
        return categories.length ? categories : [{ id: '/categories/', label: '分类' }];
      },
      async list({ categoryId, cursor }, ctx) {
        const state = readCursor(cursor, { page: 1 });
        const category = text(categoryId);
        const path = CATEGORY.test(category) ? category.replace(/\/$/, '') : ROUTES.hot;
        return pageResult(await listing(path, ctx, state.page), { categoryId: category });
      }
    },
    search: {
      async search({ query, cursor }, ctx) {
        const keyword = truncate(query, 80).trim();
        if (!keyword) return { items: [], next: null, total: 0 };
        const state = readCursor(cursor, { page: 1 });
        const result = await listing('/search/' + encodeURIComponent(keyword), ctx, state.page);
        return pageResult(result, { query: keyword });
      }
    },
    media: {
      async getDetail({ id }, ctx) {
        const parsed = parseMediaID(id);
        if (!parsed || !SLUG.test(parsed.slug)) pluginError(hg, 'INVALID_ARGUMENT', 'JableTV ID 无效');
        const html = await getPage('/videos/' + parsed.slug + '/', ctx);
        const title = stripTags(/<[a-z][a-z0-9]*[^>]*class=["'][^"']*\bvideo-info\b[^"']*["'][\s\S]{0,5000}?<h4[^>]*>([\s\S]{1,500}?)<\/h4>/i.exec(html)?.[1] || '');
        if (!title) pluginError(hg, 'NOT_FOUND', '影片不存在');
        const image = /<meta[^>]+property=["']og:image["'][^>]*>/i.exec(html)?.[0] || '';
        const tags = detailTags(hg, html);
        const identityLine = identity(parsed.slug, tags.map(tag => tag.name).join(' '));
        const description = stripTags(/<[a-z][a-z0-9]*[^>]*class=["'][^"']*\bdesc\b[^"']*["'][^>]*>([\s\S]{1,5000}?)<\/(?:div|h5|p)>/i.exec(html)?.[1] || '');
        return {
          id: mediaID(parsed.slug), title: truncate(title, 256), type: 'movie', category: '视频',
          cover: cover(attr(image, 'content')),
          tags: [...new Set([...identityLine.editions, ...tags.map(tag => tag.name)])].slice(0, 32),
          description: truncate(description, 1000),
          playlists: [{ id: 'main', label: '正片', episodes: [{ id: mediaID(parsed.slug) + ':1', index: 1, title: '正片' }] }],
          episodeCount: 1
        };
      },
      async resolvePlayback({ episodeId }, ctx) {
        const parsed = parseMediaID(episodeId);
        if (!parsed || !SLUG.test(parsed.slug)) pluginError(hg, 'INVALID_ARGUMENT', 'JableTV 分集 ID 无效');
        const detailURL = BASE + '/videos/' + parsed.slug + '/';
        const html = await getPage('/videos/' + parsed.slug + '/', ctx);
        const match = /\bhlsUrl\s*=\s*['"](https:\/\/[^'"\s]+)['"]/.exec(html) || /['"](https:\/\/[^'"\s]+\.m3u8[^'"\s]*)['"]/.exec(html);
        let url = null;
        if (match) { try { const parsedURL = new URL(match[1]); if (parsedURL.protocol === 'https:' && !parsedURL.username && !parsedURL.password && /\.m3u8$/i.test(parsedURL.pathname)) url = parsedURL; } catch { url = null; } }
        if (!url) pluginError(hg, 'UNSUPPORTED', '此影片没有可用的 HLS 清晰度');
        const requested = Number(hg.settings && hg.settings.get && hg.settings.get('quality'));
        const quality = [480, 720, 1080].includes(requested) ? requested : 1080;
        return { streams: [{ url: url.href, kind: 'media', format: 'hls', height: quality, label: '原画 ' + quality + 'P',
          headers: { Referer: detailURL, Origin: BASE, 'User-Agent': UA } }], expiresAt: Date.now() + 3600000 };
      },
      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (!/^(?:www\.)?jable\.tv$/.test(parsed.hostname)) return null;
          const match = /^\/videos\/([a-z0-9][a-z0-9-]{1,120})\/$/i.exec(parsed.pathname);
          return match ? { mediaId: mediaID(match[1]) } : null;
        } catch { return null; }
      }
    }
  };
}
