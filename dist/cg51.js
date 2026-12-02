globalThis.fetch = globalThis.fetch || ((url, options) => globalThis.__hghubFetch ? globalThis.__hghubFetch(url, options) : Promise.reject(new Error("host fetch is not ready")));
export const meta = {
  id: 'zhenguojian.cg51',
  name: '真果鑑·51吃瓜',
  version: '0.3.0',
  protocol: 1,
  kind: 'source',
  description: '51吃瓜圖文短片來源（測試站源）',
  homepage: 'https://51cg1.com/',
  defaultHeaders: { Referer: 'https://51cg1.com/' },
  timeouts: { read: 20, detail: 20, playback: 20 }
};

const SITE = 'https://51cg1.com';
const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
const CATEGORIES = [
  { id: 'wpcz', label: '今日吃瓜' },
  { id: 'mrdg', label: '吃瓜榜单' },
  { id: 'rdsj', label: '热门大瓜' },
  { id: 'cgxw', label: '吃瓜新闻' },
  { id: 'whmx', label: '明星爆料' },
  { id: 'sjb', label: '竞技吃瓜' }
];
const PAGE_SIZE = 24;
// 51吃瓜封面字节以固定 AES-128-CBC（PKCS7）加密，宿主原生变换后还原为图片。
const COVER_TRANSFORM = { type: 'aes-cbc', key: 'ZjVkOTY1ZGY3NTMzNjI3MA==', iv: 'OTdiNjAzOTRhYmMyZmJlMQ==', padding: 'pkcs7' };
function coverRef(url) { return { url, headers: { Referer: SITE + '/' }, transform: { ...COVER_TRANSFORM } }; }

function object(value) { return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
function text(value) { return value == null ? '' : String(value).trim(); }
function firstText(...values) { for (const value of values) { const out = text(value); if (out) return out; } return ''; }
function integer(value) { const n = Number(value); return Number.isSafeInteger(n) && n > 0 ? n : 0; }
function pluginError(hg, code, message, options) { throw new hg.PluginError(code, message, options); }
function cancelled(hg, ctx) { if (ctx.signal.aborted) pluginError(hg, 'CANCELLED', '操作已取消'); }
function truncate(value, limit) { const chars = [...text(value)]; return chars.length > limit ? chars.slice(0, limit).join('') : chars.join(''); }
function decodeEntities(value) {
  return text(value).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code))).replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16))).replace(/&nbsp;/g, ' ');
}
function stripTags(value) { return decodeEntities(text(value).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')); }
function absoluteURL(value) {
  const raw = decodeEntities(value);
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('/')) return SITE + raw;
  return '';
}
function numericID(value) { const raw = text(value); return /^[0-9]{1,32}$/.test(raw) && integer(raw) > 0; }
function regexExec(pattern, input) { const match = pattern.exec(input); return match ? match.slice(1) : null; }
function coverURL(block) {
  return absoluteURL(firstText(
    regexExec(/<div class="post-card"[^>]*>[\s\S]*?[xz]-bg-loader-url="([^"]+)"/i, block)?.[0],
    regexExec(/[xz]-bg-loader-url="([^"]+)"/i, block)?.[0]
  ));
}

function mapCard(block) {
  if (/<article[^>]*class="[^"]*ad-item/i.test(block) || /id="ad-card-/i.test(block)) return null;
  const url = absoluteURL(firstText(regexExec(/itemprop="url mainEntityOfPage" content="([^"]+)"/i, block)?.[0], regexExec(/<a href="([^"]+)"/i, block)?.[0]));
  const match = /\/archives\/([0-9]+)\//.exec(url);
  if (!match || !numericID(match[1])) return null;
  const title = stripTags(regexExec(/<h2 class="post-card-title"[^>]*>([\s\S]*?)<\/h2>/i, block)?.[0]);
  if (!title) return null;
  const item = {
    id: 'cg51:' + match[1], title: truncate(title, 256), type: 'article',
    description: '', category: '吃瓜资讯'
  };
  const cover = coverURL(block);
  if (cover) item.cover = coverRef(cover);
  const time = regexExec(/itemprop="dateModified" content="([^"]+)"/i, block);
  if (time?.[0]) { const year = /^(\d{4})/.exec(time[0]); if (year) item.year = integer(year[1]); }
  return item;
}

export default function createPlugin(hg) {
  async function fetchText(url, ctx, timeoutMs = 20000) {
    cancelled(hg, ctx);
    const response = await hg.http.fetch({
      url, headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'zh-CN,zh;q=0.9', Referer: SITE + '/' },
      responseType: 'text', signal: ctx.signal, timeoutMs, maxBytes: 8 * 1024 * 1024, retry: 1
    });
    if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', '51吃瓜暫時不可用', { retryable: response.status >= 500, details: { status: response.status } });
    return text(response.data);
  }

  function cardsFrom(html) {
    const items = [], seen = new Set();
    const pattern = /<article itemscope itemtype="http:\/\/schema\.org\/BlogPosting"[\s\S]*?<h2 class="post-card-title"[^>]*>[\s\S]*?<\/h2>/gi;
    let match;
    while ((match = pattern.exec(html))) {
      const item = mapCard(match[0]);
      if (item && !seen.has(item.id)) { seen.add(item.id); items.push(item); }
    }
    return items;
  }

  async function listPage(url, ctx) {
    const html = await fetchText(url, ctx);
    const items = cardsFrom(html);
    if (!items.length) pluginError(hg, 'UPSTREAM_CHANGED', '51吃瓜列表格式無效');
    return { items, hasMore: /<link rel="next"/i.test(html) };
  }

  async function resolveStream(id, ctx) {
    const html = await fetchText(SITE + '/archives/' + id + '/', ctx);
    const configMatch = /data-config=(['"])([\s\S]*?)\1/i.exec(html);
    let url = '';
    if (configMatch) {
      try {
        const config = JSON.parse(configMatch[2]);
        url = absoluteURL(firstText(object(config.video).url, object(config.video_h264).url, object(config.video_h265).url));
      } catch {}
    }
    if (!/^https?:\/\//i.test(url)) {
      const fallback = /"video"\s*:\s*\{[\s\S]*?"url"\s*:\s*"([^"]+)"/i.exec(html);
      url = absoluteURL(fallback?.[1]);
    }
    if (!/^https?:\/\//i.test(url)) pluginError(hg, 'UPSTREAM_CHANGED', '51吃瓜詳情沒有影片播放源');
    return { url, format: /\.m3u8(?:[?#]|$)/i.test(url) ? 'hls' : 'progressive', headers: { Referer: SITE + '/', 'User-Agent': UA } };
  }

  async function detail(id, ctx) {
    const html = await fetchText(SITE + '/archives/' + id + '/', ctx);
    const title = stripTags(regexExec(/<h1 class="post-title[^"]*"[^>]*>([\s\S]*?)<\/h1>/i, html)?.[0]);
    if (!title) pluginError(hg, 'UPSTREAM_CHANGED', '51吃瓜詳情沒有標題');
    await resolveStream(id, ctx);
    const description = stripTags(regexExec(/<div class="post-content"[^>]*itemprop="articleBody">([\s\S]*?)<\/div>/i, html)?.[0]).slice(0, 4000);
    const item = {
      id: 'cg51:' + id, title: truncate(title, 256), type: 'article',
      description, category: '吃瓜资讯', year: 0
    };
    const year = /^(\d{4})/.exec(regexExec(/itemprop="datePublished" content="([^"]+)"/i, html)?.[0] || '');
    if (year) item.year = integer(year[1]);
    const image = regexExec(/<div class="blog-background"[^>]*[xz]-bg-loader-url="([^"]+)"/i, html);
    if (image?.[0]) { const cover = absoluteURL(image[0]); if (cover) item.cover = coverRef(cover); }
    return {
      ...item,
      playlists: [{
        id: 'main',
        episodes: [{ id: 'cg51:' + id + ':1', index: 1, title: title, label: '第1集' }]
      }]
    };
  }

  function parseId(id) {
    const parts = text(id).split(':');
    const raw = parts[0] === 'cg51' ? parts[1] : parts[0];
    return numericID(raw) ? raw : '';
  }

  return {
    home: {
      async getSections(params, ctx) {
        const sections = [];
        for (const category of CATEGORIES.slice(0, 3)) {
          const result = await listPage(SITE + '/category/' + category.id + '/', ctx);
          sections.push({ id: category.id, title: category.label, layout: 'row', imageAspect: 'landscape', items: result.items });
        }
        return { items: sections, next: null };
      }
    },
    catalog: {
      getCategories() { return CATEGORIES.map(category => ({ ...category })); },
      async list({ categoryId, cursor }, ctx) {
        const category = CATEGORIES.find(item => item.id === categoryId) || CATEGORIES[0];
        let state = {};
        if (cursor) { try { state = JSON.parse(cursor); } catch { pluginError(hg, 'INVALID_ARGUMENT', '分頁游標無效'); } }
        const page = integer(state.page) || 1;
        const url = SITE + '/category/' + category.id + '/' + (page > 1 ? 'page/' + page + '/' : '');
        const result = await listPage(url, ctx);
        return { items: result.items, next: result.hasMore ? JSON.stringify({ page: page + 1, categoryId: category.id }) : null, total: result.items.length };
      }
    },
    search: {
      async search({ query }, ctx) {
        const keyword = truncate(query, 80);
        if (!keyword) return { items: [], next: null };
        const html = await fetchText(SITE + '/?s=' + encodeURIComponent(keyword), ctx);
        const items = cardsFrom(html);
        return { items, next: null, total: items.length };
      }
    },
    media: {
      async getDetail({ id }, ctx) {
        const seriesID = parseId(id);
        if (!seriesID) pluginError(hg, 'INVALID_ARGUMENT', '51吃瓜 ID 無效');
        return detail(seriesID, ctx);
      },
      async resolvePlayback({ episodeId }, ctx) {
        const seriesID = parseId(episodeId);
        if (!seriesID) pluginError(hg, 'INVALID_ARGUMENT', '51吃瓜 ID 無效');
        const stream = await resolveStream(seriesID, ctx);
        return { streams: [stream], servers: [{ id: 'main', label: '主線路' }] };
      },
      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (parsed.hostname !== '51cg1.com' && parsed.hostname !== 'www.51cg1.com') return null;
          const match = /^\/archives\/([0-9]+)\//.exec(parsed.pathname);
          return match && numericID(match[1]) ? { mediaId: 'cg51:' + match[1] } : null;
        } catch { return null; }
      }
    }
  };
}