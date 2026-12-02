globalThis.fetch = globalThis.fetch || ((url, options) => globalThis.__hghubFetch ? globalThis.__hghubFetch(url, options) : Promise.reject(new Error("host fetch is not ready")));
export const meta = {
  id: 'zhenguojian.missav',
  name: '真果鑑·MissAV',
  version: '0.3.0',
  protocol: 1,
  kind: 'source',
  description: 'MissAV 站源移植',
  homepage: 'https://missav.live/',
  defaultHeaders: { Referer: 'https://missav.live/' },
  timeouts: { read: 20, detail: 20, playback: 20 }
};

const SITE = 'https://missav.live';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
const SLUG = /^[a-z0-9][a-z0-9._-]{0,127}$/;

function object(value) { return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
function text(value) { return value == null ? '' : String(value).trim(); }
function firstText(...values) { for (const value of values) { const out = text(value); if (out) return out; } return ''; }
function truncate(value, limit) { const chars = [...text(value)]; return chars.length > limit ? chars.slice(0, limit).join('') : chars.join(''); }
function pluginError(hg, code, message, options) { throw new hg.PluginError(code, message, options); }
function cancelled(hg, ctx) { if (ctx && ctx.signal && ctx.signal.aborted) pluginError(hg, 'CANCELLED', '操作已取消'); }
function unescapeHTML(value) {
  return text(value).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code) || 0));
}
function stripTags(value) { return unescapeHTML(text(value).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim(); }
function absoluteURL(value) {
  const raw = unescapeHTML(value);
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('//')) return 'https:' + raw;
  return SITE + '/' + raw.replace(/^\.\//, '').replace(/^\//, '');
}
function cover(candidate) { const url = absoluteURL(candidate); return url ? { url, headers: { Referer: SITE + '/' } } : undefined; }
function mediaID(slug) { return 'missav:' + text(slug); }
function parseMediaID(id) { const parts = text(id).split(':'); return parts[0] === 'missav' && SLUG.test(parts[1]) ? { slug: parts[1] } : null; }
function episodeID(slug) { return mediaID(slug) + ':1'; }
function metaContent(html, property) {
  const re = new RegExp('<meta[^>]+(?:property|name)=["\']' + property + '["\'][^>]+content=["\']([^"\']*)["\']', 'i');
  return unescapeHTML(re.exec(html)?.[1] || '');
}

function parseCards(html) {
  const out = [], seen = new Set();
  const re = /<div[^>]*class=["'][^"']*\bthumbnail\b[^"']*\bgroup\b[^"']*["'][^>]*>([\s\S]{0,2200}?)(?=<div[^>]*class=["'][^"']*\bthumbnail\b|\s*$)/gi;
  let match;
  while ((match = re.exec(html))) {
    const block = match[1];
    const href = /<a[^>]+href=["']([^"']+)["']/i.exec(block)?.[1] || '';
    const slugMatch = /(?:^|\/)(?:dm\d+\/)?cn\/([a-z0-9][a-z0-9._-]{0,127})(?:\/|["'?#]|$)/i.exec(href);
    const slug = slugMatch?.[1];
    if (!slug || !SLUG.test(slug) || seen.has(slug)) continue;
    const title = stripTags(/class=["'][^"']*my-2[^"']*["'][^>]*>([\s\S]{1,400}?)<\/a>/i.exec(block)?.[1]
      || /<h\d[^>]*>([\s\S]{1,400}?)<\/h\d>/i.exec(block)?.[1] || '');
    if (!title) continue;
    const image = /<img[^>]*>/i.exec(block)?.[0] || '';
    const imageURL = firstText(/\bdata-src=["']([^"']+)["']/i.exec(image)?.[1], /\bsrc=["']([^"']+)["']/i.exec(image)?.[1]);
    const badge = stripTags(/<span[^>]*class=["'][^"']*absolute[^"']*["'][^>]*>([\s\S]{1,120}?)<\/span>/i.exec(block)?.[1]);
    seen.add(slug);
    const item = { id: mediaID(slug), title: truncate(title, 256), type: 'video', category: '视频', description: '', cover: cover(imageURL) };
    if (badge) item.label = truncate(badge, 80);
    out.push(item);
  }
  return out;
}

function parseCategories(html) {
  const out = [], seen = new Set();
  for (const match of html.matchAll(/href=["']\/?(?:dm\d+\/)?cn\/genres\/([a-z0-9][a-z0-9._-]{0,127})\/?["'][^>]*>([\s\S]{1,160}?)<\/a>/gi)) {
    const slug = match[1];
    const label = stripTags(match[2]);
    if (!SLUG.test(slug) || seen.has(slug) || !label) continue;
    seen.add(slug);
    out.push({ id: slug, label: truncate(label, 60) });
  }
  return out;
}

function lastPage(html) {
  let max = 1;
  for (const match of html.matchAll(/[?&]page=(\d+)/g)) {
    const page = Number(match[1]);
    if (page > max && page < 100000) max = page;
  }
  return max;
}

function unpack(js) {
  const match = /(?:eval\()?function\(p,a,c,k,e,d\)\{[\s\S]*?\}\s*\(\s*'([\s\S]*?)'\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*'([^']*)'\.split\('\|'\)\s*(?:,[^)]*)?\)/i.exec(js);
  if (!match) return '';
  const payload = match[1], radix = Number(match[2]) || 36, count = Number(match[3]) || 0;
  const words = match[4].split('|');
  let body = payload;
  for (let index = count - 1; index >= 0; index--) {
    if (!words[index]) continue;
    const symbol = index.toString(radix);
    body = body.replace(new RegExp('\\b' + symbol + '\\b', 'g'), words[index]);
  }
  return body;
}

function extractMediaURL(html) {
  const direct = /https?:\/\/surrit\.com\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/playlist\.m3u8/i.exec(html)?.[0];
  if (direct) return direct;
  for (const match of html.matchAll(/(?:eval\(|\b\w+\s*=\s*)?(function\(p,a,c,k,e,d\)\{[\s\S]{0,4000}?\}\s*\(['"][\s\S]*?\)\s*;?)/gi)) {
    const url = extractMediaURL(unpack(match[1]));
    if (url) return url;
  }
  for (const match of html.matchAll(/https?:\/\/surrit\.com\/[^'"\s<>]+playlist\.m3u8/gi)) return match[0];
  return '';
}

async function fetchText(hg, url, ctx) {
  cancelled(hg, ctx);
  const response = await hg.http.fetch({
    url, headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,*/*', Referer: SITE + '/' },
    responseType: 'text', signal: ctx && ctx.signal, timeoutMs: 20000, maxBytes: 8 * 1024 * 1024, retry: 1
  });
  if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', 'MissAV 请求失败', { details: { status: response.status } });
  return text(response.data);
}

async function detailPage(hg, slug, ctx) {
  if (!SLUG.test(slug)) pluginError(hg, 'INVALID_ARGUMENT', 'MissAV ID 无效');
  const pageURL = SITE + '/cn/' + slug;
  const html = await fetchText(hg, pageURL, ctx);
  const title = firstText(metaContent(html, 'og:title'), stripTags(/<h1[^>]*>([\s\S]{1,400}?)<\/h1>/i.exec(html)?.[1]));
  if (!title) pluginError(hg, 'UPSTREAM_CHANGED', 'MissAV 详情缺少标题');
  const tags = [...html.matchAll(/href=["']\/?(?:dm\d+\/)?cn\/genres\/[a-z0-9][a-z0-9._-]{0,127}\/?["'][^>]*>([\s\S]{1,160}?)<\/a>/gi)].map(match => stripTags(match[1])).filter(Boolean);
  const item = {
    id: mediaID(slug), title: truncate(title, 256), type: 'video', category: tags[0] || '视频',
    description: truncate(metaContent(html, 'og:description'), 12000),
    cover: cover(firstText(metaContent(html, 'og:image'), /<video[^>]*data-poster=["']([^"']+)["']/i.exec(html)?.[1]))
  };
  const date = metaContent(html, 'og:video:release_date');
  if (date) item.year = Number(/\d{4}/.exec(date)?.[1]) || undefined;
  if (tags.length) item.tags = tags.slice(0, 32).map(tag => truncate(tag, 60));
  return { item, pageURL, html };
}

export default function createPlugin(hg) {
  async function listing(path, ctx) {
    const html = await fetchText(hg, SITE + path, ctx);
    return { items: parseCards(html), hasMore: lastPage(html) > (Number(/[?&]page=(\d+)/.exec(path)?.[1]) || 1) };
  }

  return {
    home: {
      async getSections(params, ctx) {
        const sections = [];
        const fresh = await listing('/cn/new?page=1', ctx);
        if (fresh.items.length) sections.push({ id: 'new', title: '最新', layout: 'row', imageAspect: 'landscape', items: fresh.items });
        const html = await fetchText(hg, SITE + '/cn/genres', ctx);
        const categories = parseCategories(html).slice(0, 4);
        for (const category of categories) {
          const result = await listing('/cn/genres/' + encodeURIComponent(category.id) + '?page=1', ctx);
          if (result.items.length) sections.push({ id: category.id, title: category.label, layout: 'row', imageAspect: 'landscape', items: result.items });
        }
        return { items: sections, next: null };
      }
    },
    catalog: {
      async getCategories(ctx) {
        const html = await fetchText(hg, SITE + '/cn/genres', ctx);
        return parseCategories(html);
      },
      async list({ categoryId, cursor }, ctx) {
        let state = {};
        if (cursor) { try { state = JSON.parse(cursor); } catch { pluginError(hg, 'INVALID_ARGUMENT', '分頁游標無效'); } }
        const page = Number.isInteger(state.page) && state.page > 0 ? state.page : 1;
        const category = categoryId && SLUG.test(categoryId) ? categoryId : '';
        const path = page === 1
          ? '/cn/' + (category ? 'genres/' + encodeURIComponent(category) : 'new') + '?page=1'
          : '/cn/' + (category ? 'genres/' + encodeURIComponent(category) : 'new') + '?page=' + page;
        const result = await listing(path, ctx);
        return { items: result.items, next: result.hasMore ? JSON.stringify({ page: page + 1, categoryId: category }) : null, total: result.items.length };
      }
    },
    search: {
      async search({ query, cursor }, ctx) {
        const keyword = truncate(query, 80);
        if (!keyword) return { items: [], next: null, total: 0 };
        let state = {};
        if (cursor) { try { state = JSON.parse(cursor); } catch { pluginError(hg, 'INVALID_ARGUMENT', '分頁游標無效'); } }
        const page = Number.isInteger(state.page) && state.page > 0 ? state.page : 1;
        const result = await listing('/cn/search/' + encodeURIComponent(keyword) + '?page=' + page, ctx);
        return { items: result.items, next: result.hasMore ? JSON.stringify({ page: page + 1, keyword }) : null, total: result.items.length };
      }
    },
    media: {
      async getDetail({ id }, ctx) {
        const parsed = parseMediaID(id);
        if (!parsed) pluginError(hg, 'INVALID_ARGUMENT', 'MissAV ID 无效');
        const { item } = await detailPage(hg, parsed.slug, ctx);
        return { ...item, playlists: [{ id: 'main', episodes: [{ id: episodeID(parsed.slug), index: 1, title: '正片' }] }] };
      },
      async resolvePlayback({ episodeId }, ctx) {
        const parsed = parseMediaID(episodeId);
        if (!parsed) pluginError(hg, 'INVALID_ARGUMENT', 'MissAV 分集 ID 无效');
        const { pageURL, html } = await detailPage(hg, parsed.slug, ctx);
        const url = extractMediaURL(html);
        if (!url) pluginError(hg, 'UPSTREAM_CHANGED', 'MissAV 未找到播放地址');
        return { streams: [{ url, format: 'hls', headers: { Referer: pageURL, 'User-Agent': UA } }], servers: [{ id: 'main', label: '默认线路' }] };
      },
      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (!['missav.live', 'www.missav.live'].includes(parsed.hostname)) return null;
          const match = /^\/(?:dm\d+\/)?cn\/([a-z0-9][a-z0-9._-]{0,127})\/?$/i.exec(parsed.pathname);
          const slug = match?.[1];
          return slug && SLUG.test(slug) && !/^genres$/.test(slug) && !/^(?:new|search)$/.test(slug) ? { mediaId: mediaID(slug) } : null;
        } catch { return null; }
      }
    }
  };
}
