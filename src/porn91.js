import { stableImageRef } from './_shared/cache.js';

export const meta = {
  id: 'zhenguojian.porn91',
  name: '91视频',
  version: '0.6.22',
  protocol: 1,
  kind: 'source',
  description: '91视频成人站源：推荐、分类、搜索与原画 MP4',
  homepage: 'https://91porn.com',
  defaultHeaders: { Referer: 'https://91porn.com/' },
  timeouts: { read: 30, playback: 60 },
  linkDomains: ['91porn.com', 'www.91porn.com'],
  network: { mode: 'browser', origin: 'https://91porn.com', vpnHint: true }
};

const BASE = 'https://91porn.com';
const PREFIX = 'porn91:';
const VIEWKEY = /^[A-Za-z0-9]{5,64}$/;
const FEEDS = {
  recommend: { path: '/v.php?category=rf&viewtype=basic', title: '推荐' },
  hot: { path: '/v.php?category=hot&viewtype=basic', title: '热门' },
  top: { path: '/v.php?category=top&viewtype=basic', title: '最多观看' },
  long: { path: '/v.php?category=long&viewtype=basic', title: '长片' }
};
const CATEGORY_PATH = /^\/v\.php\?category=(?:ori|hot|top|long|longer|tf|rf|hd|md|mf)&viewtype=basic(?:&m=-1)?$/;

function text(value) { return value == null ? '' : String(value).trim(); }
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–' };
function unescapeHTML(value) {
  return text(value).replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (match, code) => {
    const point = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : code[0] === '#' ? Number(code.slice(1)) : NaN;
    if (Number.isInteger(point)) return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match;
    const decoded = NAMED[code.toLowerCase()];
    return decoded === undefined ? match : decoded;
  });
}
function stripTags(value) { return unescapeHTML(text(value).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim(); }
function truncate(value, limit) { const chars = [...text(value)]; return chars.length > limit ? chars.slice(0, limit).join('') : chars.join(''); }
function attr(tag, name) {
  const match = new RegExp('\\b' + name + '\\s*=\\s*(["\'])([\\s\\S]*?)\\1', 'i').exec(tag || '');
  return match ? unescapeHTML(match[2]) : '';
}
function pluginError(hg, code, message, options) { throw new hg.PluginError(code, message, options); }
function cancelled(hg, ctx) { if (ctx && ctx.signal && ctx.signal.aborted) pluginError(hg, 'CANCELLED', '操作已取消'); }
function cover(hg, value) {
  const url = text(value);
  if (!/^https:\/\//i.test(url)) return undefined;
  try { new URL(url); } catch { return undefined; }
  return { url: stableImageRef(url), headers: { Referer: BASE + '/' } };
}
function mediaID(viewkey) { return PREFIX + viewkey; }
// 站方對無 c 參數的詳情頁直接回 Cloudflare managed challenge；列表連結本身都帶 c，帶著任意非空 c 即正常回頁。
function detailURL(viewkey) { return BASE + '/view_video.php?viewkey=' + viewkey + '&c=1'; }
function parseMediaID(id) {
  const value = text(id);
  if (!value.startsWith(PREFIX)) return null;
  const rest = value.slice(PREFIX.length);
  const viewkey = rest.split(':')[0];
  return VIEWKEY.test(viewkey) ? { viewkey } : null;
}
function readCursor(hg, cursor, fallback) {
  if (!cursor) return fallback;
  try {
    const state = JSON.parse(cursor);
    return state && Number.isInteger(state.page) && state.page > 0 ? state : fallback;
  } catch { pluginError(hg, 'INVALID_ARGUMENT', '分页游标无效'); }
}
function withPage(url, page) {
  const parsed = new URL(url, BASE);
  if (page > 1) parsed.searchParams.set('page', String(page));
  return parsed.href;
}
function totalPages(html, perPage) {
  const match = /of\s+(\d[\d,]*)/i.exec(html);
  const total = match ? Number(match[1].replace(/,/g, '')) : 0;
  return total > 0 ? Math.max(1, Math.ceil(total / (perPage || 24))) : 1;
}

export default function createPlugin(hg) {
  function cards(html) {
    const out = [], seen = new Set();
    for (const match of html.matchAll(/<a\b[^>]*href=["']([^"']*view_video\.php[^"']*)["'][^>]*>([\s\S]{0,8000}?)<\/a>/gi)) {
      const viewkey = /[?&]viewkey=([A-Za-z0-9]{5,64})/.exec(unescapeHTML(match[1]))?.[1];
      if (!viewkey || seen.has(viewkey)) continue;
      const inner = match[2];
      const imgTag = /<img\b[^>]*>/i.exec(inner)?.[0] || '';
      const coverURL = attr(imgTag, 'data-src') || attr(imgTag, 'src');
      if (!/^https:\/\//i.test(coverURL)) continue;
      const title = stripTags(
        /<span[^>]*class=["'][^"']*video-title[^"']*["'][^>]*>([\s\S]*?)<\/span>/i.exec(inner)?.[1] ||
        /<div[^>]*class=["'][^"']*teca946[^"']*["'][^>]*>([\s\S]*?)<\/div>/i.exec(inner)?.[1] ||
        /<bdi[^>]*>([\s\S]*?)<\/bdi>/i.exec(inner)?.[1] ||
        attr(imgTag, 'title') || attr(imgTag, 'alt') || ''
      );
      if (!title) continue;
      seen.add(viewkey);
      out.push({
        id: mediaID(viewkey),
        title: truncate(title, 256),
        type: 'movie',
        cover: cover(hg, coverURL),
        duration: stripTags(/<span[^>]*class=["'][^"']*duration[^"']*["'][^>]*>([\s\S]*?)<\/span>/i.exec(inner)?.[1] || '')
      });
    }
    return out;
  }

  async function fetchPage(url, ctx) {
    cancelled(hg, ctx);
    const response = await hg.http.fetch({
      url,
      method: 'GET',
      headers: { Referer: BASE + '/', 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8' },
      responseType: 'text',
      signal: ctx && ctx.signal,
      timeoutMs: 30000,
      maxBytes: 4 * 1024 * 1024,
      retry: 1,
      credentials: 'include'
    });
    const html = text(response.data);
    if (response.status === 404) pluginError(hg, 'NOT_FOUND', '影片不存在');
    if (response.status === 403 || response.status === 503 || /id=["']?cf-chl|Just a moment\.\.\.|challenge-running|Attention Required! \| Cloudflare/i.test(html)) {
      pluginError(hg, 'INTERACTION_REQUIRED', '91视频需要先在浏览器完成 Cloudflare 验证');
    }
    if (response.status === 429) pluginError(hg, 'RATE_LIMITED', '91视频请求过于频繁');
    if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', '91视频请求失败', { details: { status: response.status } });
    if (!html) pluginError(hg, 'PARSE', '91视频页面为空');
    if (/logged-in members only|最新视频仅限登录用户观看|仅限登录用户观看/i.test(html)) pluginError(hg, 'INTERACTION_REQUIRED', '91视频新影片僅開放登入會員觀看（發佈超過 14 天後可免登入）');
    if (/at least 18 years/i.test(html) && !/view_video\.php/.test(html)) pluginError(hg, 'INTERACTION_REQUIRED', '91视频需要先在浏览器确认年龄');
    return html;
  }

  async function listing(url, ctx, page) {
    const html = await fetchPage(withPage(url, page), ctx);
    return { items: cards(html), page, totalPages: totalPages(html) };
  }
  function pageResult(result, state) {
    return {
      items: result.items,
      next: result.page < result.totalPages ? JSON.stringify({ page: result.page + 1, ...state }) : null,
      total: result.items.length
    };
  }

  return {
    home: {
      async getSections(params, ctx) {
        const sections = [];
        for (const [key, feed] of Object.entries(FEEDS)) {
          try {
            const result = await listing(BASE + feed.path, ctx, 1);
            if (result.items.length) sections.push({ id: key, title: feed.title, layout: 'row', imageAspect: 'landscape', more: true, items: result.items.slice(0, 12) });
          } catch (error) {
            if (error && error.code === 'CANCELLED') throw error;
            if (error && error.code === 'INTERACTION_REQUIRED') throw error;
          }
        }
        return { items: sections, next: null };
      },
      async listSection({ sectionId, cursor }, ctx) {
        const feed = FEEDS[text(sectionId)];
        if (!feed) pluginError(hg, 'INVALID_ARGUMENT', '未知的视频列表');
        const state = readCursor(hg, cursor, { page: 1 });
        return pageResult(await listing(BASE + feed.path, ctx, state.page), { sectionId });
      }
    },
    catalog: {
      async getCategories(ctx) {
        const fallback = [
          { id: '/v.php?category=rf&viewtype=basic', label: '最近更新' },
          { id: '/v.php?category=hot&viewtype=basic', label: '最热' },
          { id: '/v.php?category=top&viewtype=basic', label: '最多观看' }
        ];
        let html;
        try { html = await fetchPage(BASE + '/v.php?category=rf&viewtype=basic', ctx); }
        catch (error) { if (error && error.code === 'CANCELLED') throw error; return fallback; }
        const out = [], seen = new Set();
        for (const match of html.matchAll(/<a\b[^>]*href=["']([^"']*\/v\.php\?[^"']*)["'][^>]*>([\s\S]{0,300}?)<\/a>/gi)) {
          let url;
          try { url = new URL(unescapeHTML(match[1]), BASE); } catch { continue; }
          if (url.hostname !== '91porn.com' || url.pathname !== '/v.php') continue;
          const category = url.searchParams.get('category') || '';
          if (!/^(?:ori|hot|top|long|longer|tf|rf|hd|md|mf)$/.test(category)) continue;
          const params = new URLSearchParams({ category, viewtype: 'basic' });
          if (url.searchParams.get('m') === '-1') params.set('m', '-1');
          const id = '/v.php?' + params.toString();
          if (seen.has(id)) continue;
          const label = stripTags(match[2]);
          if (!label) continue;
          seen.add(id);
          out.push({ id, label: truncate(label, 32) });
        }
        return out.length ? out : fallback;
      },
      async list({ categoryId, cursor }, ctx) {
        const category = text(categoryId);
        let path;
        if (CATEGORY_PATH.test(category)) path = category;
        else if (FEEDS[category]) path = FEEDS[category].path;
        else path = FEEDS.recommend.path;
        const state = readCursor(hg, cursor, { page: 1 });
        return pageResult(await listing(BASE + path, ctx, state.page), { categoryId: path });
      }
    },
    search: {
      async search({ query, cursor }, ctx) {
        const keyword = truncate(query, 80).trim();
        if (!keyword) return { items: [], next: null, total: 0 };
        const state = readCursor(hg, cursor, { page: 1 });
        const url = BASE + '/search_result.php?search_type=search_videos&search_id=' + encodeURIComponent(keyword);
        return pageResult(await listing(url, ctx, state.page), { query: keyword });
      }
    },
    media: {
      async getDetail({ id }, ctx) {
        const parsed = parseMediaID(id);
        if (!parsed) pluginError(hg, 'INVALID_ARGUMENT', '91视频 ID 无效');
        const url = detailURL(parsed.viewkey);
        const html = await fetchPage(url, ctx);
        const og = property => {
          const tag = new RegExp('<meta[^>]+property=["\']' + property + '["\'][^>]*>', 'i').exec(html)?.[0] || '';
          return attr(tag, 'content');
        };
        const title = truncate(
          stripTags(/<div[^>]*id=["']videodetails["'][\s\S]{0,3000}?<h4[^>]*>([\s\S]{1,500}?)<\/h4>/i.exec(html)?.[1] ||
          /<div[^>]*id=["']videodetails["'][\s\S]{0,3000}?<h1[^>]*>([\s\S]{1,500}?)<\/h1>/i.exec(html)?.[1] ||
          og('title') || ''), 256);
        const poster = attr(/<video\b[^>]*>/i.exec(html)?.[0] || '', 'poster') || og('image');
        if (!title) pluginError(hg, 'NOT_FOUND', '影片不存在');
        const description = truncate(stripTags(/<div[^>]*id=["']?v_desc["']?[^>]*>([\s\S]{0,4000}?)<\/div>/i.exec(html)?.[1] || ''), 1000);
        const authorTag = /<a\b[^>]*href=["'][^"']*UID=[^"']*["'][^>]*>[\s\S]{0,800}?<\/a>/i.exec(html)?.[0] || '';
        const author = stripTags(/<[^>]+class=["'][^"']*title[^"']*["'][^>]*>([\s\S]*?)<\/[a-z]+>/i.exec(authorTag)?.[1] || authorTag);
        const related = cards(html).filter(item => item.id !== mediaID(parsed.viewkey)).slice(0, 12);
        return {
          id: mediaID(parsed.viewkey),
          title,
          type: 'movie',
          category: '视频',
          cover: cover(hg, poster),
          tags: [],
          description,
          authors: author ? [author] : [],
          related,
          episodeCount: 1,
          playlists: [{ id: 'main', label: '正片', episodes: [{ id: mediaID(parsed.viewkey) + ':1', index: 1, title: '原画' }] }]
        };
      },
      async resolvePlayback({ episodeId }, ctx) {
        const parsed = parseMediaID(episodeId);
        if (!parsed) pluginError(hg, 'INVALID_ARGUMENT', '91视频分集 ID 无效');
        const referer = detailURL(parsed.viewkey);
        const html = await fetchPage(referer, ctx);
        const block = /document\.write\(\s*strencode2\(\s*["']((?:%[0-9a-f]{2})+)["']\s*\)\s*\)/i.exec(html);
        if (!block || block[1].length > 16384) pluginError(hg, 'UNSUPPORTED', '此影片没有可用的 MP4 清晰度');
        const decoded = block[1].replace(/%([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
        const sourceTag = /<source\b[^>]*>/i.exec(decoded)?.[0] || /<video\b[^>]*>/i.exec(decoded)?.[0] || '';
        const raw = attr(sourceTag, 'src');
        let url;
        try {
          const candidate = new URL(raw);
          if (candidate.protocol === 'https:' && !candidate.username && !candidate.password && /\.(?:mp4|m3u8)$/i.test(candidate.pathname)) url = candidate.href;
        } catch { url = undefined; }
        if (!url) pluginError(hg, 'UNSUPPORTED', '此影片没有可用的 MP4 清晰度');
        return {
          streams: [{
            url,
            kind: 'media',
            format: /\.m3u8$/i.test(new URL(url).pathname) ? 'hls' : 'progressive',
            label: '原画',
            headers: { Referer: referer }
          }]
        };
      },
      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (!/^(?:www\.)?91porn\.com$/.test(parsed.hostname) || parsed.pathname !== '/view_video.php') return null;
          const viewkey = parsed.searchParams.get('viewkey') || '';
          return VIEWKEY.test(viewkey) ? { id: mediaID(viewkey) } : null;
        } catch { return null; }
      }
    }
  };
}
