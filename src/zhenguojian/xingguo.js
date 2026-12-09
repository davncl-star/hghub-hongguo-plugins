export const meta = {
  id: 'zhenguojian.xingguo',
  name: '星果',
  version: '0.6.18',
  protocol: 1,
  kind: 'source',
  description: '星果短劇：標誌資源目錄、搜尋、章節列表與播放',
  homepage: 'https://read.api.duodutek.com/',
  defaultHeaders: { Referer: 'https://read.api.duodutek.com/' },
  timeouts: { read: 20, detail: 20, playback: 20 }
};

const SOURCE = 'xingguo';
const BASE = 'https://read.api.duodutek.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const CATEGORIES = [
  { id: '1287', label: '推薦一' }, { id: '1288', label: '推薦二' }, { id: '1289', label: '推薦三' },
  { id: '1290', label: '推薦四' }, { id: '1291', label: '推薦五' }
];
// productId / vestId / token / channel 為上游 App 內建公開常數，不是使用者憑據。
const PRODUCT_ID = '2a8c14d1-72e7-498b-af23-381028eb47c0';
const VEST_ID = '2be070e0-c824-4d0e-a67a-8f688890cadb';
const PUBLIC_TOKEN = '202509271001001446030204698626';
const CHANNEL = 'oppo19';

function object(value) { return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
function list(value) { return Array.isArray(value) ? value : []; }
function text(value) { return value == null ? '' : String(value).trim(); }
function firstText(...values) { for (const value of values) { const out = text(value); if (out) return out; } return ''; }
function integer(value) { const n = Number(value); return Number.isSafeInteger(n) && n > 0 ? n : 0; }
function truncate(value, limit) { const chars = [...text(value)]; return chars.length > limit ? chars.slice(0, limit).join('') : chars.join(''); }
function query(values) {
  return Object.keys(values).sort().map(key => encodeURIComponent(key) + '=' + encodeURIComponent(String(values[key])).replace(/%20/g, '+')).join('&');
}
function pluginError(hg, code, message, options) { throw new hg.PluginError(code, message, options); }
function cancelled(hg, ctx) { if (!ctx || !ctx.signal || ctx.signal.aborted) pluginError(hg, 'CANCELLED', '操作已取消'); }
function decodeEntities(value) {
  return text(value).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code))).replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16))).replace(/&nbsp;/g, ' ').replace(/&#39;/g, "'");
}
function stripTags(value) { return decodeEntities(text(value).replace(/<[^>]{1,80}>/g, ' ').replace(/\s+/g, ' ')); }
function sanitizeIntro(value) { return stripTags(value).replace(/[:：]/g, ' ').replace(/\s+/g, ' ').slice(0, 120); }
function baseSeries(value) {
  const raw = text(value);
  const at = raw.indexOf('@');
  const base = at >= 0 ? raw.slice(0, at) : raw;
  return /^[0-9]{1,32}$/.test(base) ? base : '';
}
function parseId(value) {
  const parts = text(value).split(':');
  return baseSeries(parts.length > 1 ? (parts[0] === SOURCE ? parts[1] : '') : parts[0]);
}
function parseEpisode(value) {
  const parts = text(value).split(':');
  if (parts.length !== 3 || parts[0] !== SOURCE || !integer(parts[2])) return null;
  const seriesID = baseSeries(parts[1]);
  return seriesID ? { seriesID, number: integer(parts[2]) } : null;
}
function absoluteURL(value, base) {
  const raw = text(value);
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('//')) return 'https:' + raw;
  if (raw.startsWith('/')) return base + raw;
  return base + '/' + raw;
}
// 上游公開資源走 http；HGhub 對封面與媒體憑證要求 https，實測 img.novel.wsljf.xyz 支援 https。
function upgrade(value) { return text(value).replace(/^http:\/\//i, 'https://'); }
function coverURL(value, base) {
  if (typeof value === 'string') return upgrade(absoluteURL(value, base));
  if (Array.isArray(value)) { for (const entry of value) { const url = coverURL(entry, base); if (url) return url; } return ''; }
  const row = object(value);
  for (const key of ['url', 'contentUrl', 'thumbnailUrl']) { const url = coverURL(row[key], base); if (url) return url; }
  return '';
}
function publicQuery(extra) {
  return {
    productId: PRODUCT_ID, vestId: VEST_ID, channel: CHANNEL,
    osType: 'android', version: '20', token: PUBLIC_TOKEN, ...object(extra)
  };
}
function mapBook(row, base) {
  const data = object(row);
  const id = firstText(data.id, data.bookId);
  if (!/^[0-9]{1,32}$/.test(id)) return null;
  const intro = sanitizeIntro(firstText(data.introduction, data.desc));
  const title = stripTags(firstText(data.name, data.title));
  if (!title) return null;
  const item = {
    id: SOURCE + ':' + id, title: truncate(title, 256), type: 'series',
    description: truncate(stripTags(firstText(data.introduction, data.desc)), 12000),
    category: '短劇', tags: []
  };
  const count = integer(firstText(data.chapterCount, data.total));
  if (count) item.episodeCount = count;
  const cover = coverURL(firstText(data.icon, data.cover), base);
  if (cover) item.cover = { url: cover, headers: { Referer: BASE + '/' } };
  return item;
}
function flattenChapters(value, depth) {
  const out = [];
  if (depth > 4) return out;
  for (const entry of list(value)) {
    const node = object(entry);
    if (!Object.keys(node).length) continue;
    out.push(node);
    out.push(...flattenChapters(node.shortPlayList, depth + 1));
    out.push(...flattenChapters(node.chapterShortPlayVoList, depth + 1));
  }
  return out;
}
function chapterURL(node) { return upgrade(firstText(node.shortPlayUrl, node.playUrl, node.url)); }

export default function createPlugin(hg) {
  async function fetchJSON(url, ctx) {
    cancelled(hg, ctx);
    const response = await hg.http.fetch({
      url, method: 'GET',
      headers: { Accept: '*/*', 'Accept-Language': 'zh-CN,zh;q=0.9', Referer: BASE + '/', 'User-Agent': UA },
      responseType: 'text', signal: ctx.signal, timeoutMs: 20000, maxBytes: 8 * 1024 * 1024, retry: 1,
      credentials: 'omit', cache: { ttlSec: 300, staleIfErrorSec: 86400 }
    });
    if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', '星果介面暫時不可用', { retryable: response.status >= 500, details: { status: response.status } });
    let data;
    try { data = JSON.parse(text(response.data)); } catch { pluginError(hg, 'UPSTREAM_CHANGED', '星果介面沒有回傳合法 JSON'); }
    if (!object(data)) pluginError(hg, 'UPSTREAM_CHANGED', '星果介面回傳格式無效');
    return data;
  }

  async function catalogPage(resourceID, page, ctx) {
    if (page > 1000) return { items: [], hasMore: false };
    const url = BASE + '/novel-api/app/pageModel/getResourceById?' + query(publicQuery({ resourceId: resourceID, pageNum: String(page), pageSize: '10' }));
    const data = await fetchJSON(url, ctx);
    const rows = list(object(data.data).datalist);
    const items = [], seen = new Set();
    for (const entry of rows) {
      const item = mapBook(entry, BASE);
      if (item && !seen.has(item.id)) { seen.add(item.id); items.push(item); }
    }
    // 分頁以原始筆數判斷：映射失敗的項目不應讓下一頁提早結束。
    return { items, hasMore: rows.length >= 10 };
  }

  async function searchList(keyword, ctx) {
    const url = BASE + '/novel-api/basedata/book/searchBook?' + query(publicQuery({ key: keyword, pageNum: '1', pageSize: '20' }));
    const data = await fetchJSON(url, ctx);
    const items = [], seen = new Set();
    for (const entry of list(object(data.data).datalist)) {
      const item = mapBook(entry, BASE);
      if (item && !seen.has(item.id)) { seen.add(item.id); items.push(item); }
    }
    return items;
  }

  async function detail(seriesID, ctx) {
    const at = seriesID.indexOf('@');
    const bookID = at >= 0 ? seriesID.slice(0, at) : seriesID;
    const intro = at >= 0 ? seriesID.slice(at + 1) : '';
    const url = BASE + '/novel-api/basedata/book/getChapterList?' + query(publicQuery({ bookId: bookID }));
    const data = await fetchJSON(url, ctx);
    let info = {};
    try {
      const infoData = await fetchJSON(BASE + '/novel-api/basedata/book/getBookInfo?' + query(publicQuery({ bookId: bookID })), ctx);
      info = object(infoData.data);
    } catch { info = {}; }
    const item = {
      id: SOURCE + ':' + bookID, title: truncate(stripTags(firstText(info.name, info.title)) || '第 ' + bookID + ' 部短劇', 256), type: 'series',
      description: truncate(firstText(stripTags(info.introduction), intro), 12000), category: '短劇', tags: []
    };
    const cover = coverURL(firstText(info.icon, info.cover), BASE);
    if (cover) item.cover = { url: cover, headers: { Referer: BASE + '/' } };
    const episodes = [], seen = new Set();
    const chapters = flattenChapters(list(data.data), 0);
    for (const [index, node] of chapters.entries()) {
      const videoURL = chapterURL(node);
      if (!videoURL || seen.has(videoURL)) continue;
      const number = integer(firstText(node.chapterNum, node.sort, node.index)) || index + 1;
      seen.add(videoURL);
      episodes.push({ id: SOURCE + ':' + seriesID + ':' + number, index: number, title: truncate(firstText(node.title, node.name) || '第' + number + '集', 256), label: '第' + number + '集', url: videoURL });
    }
    episodes.sort((a, b) => a.index - b.index);
    if (!episodes.length) pluginError(hg, 'UPSTREAM_CHANGED', '星果詳情沒有可播放分集');
    item.episodeCount = episodes.length;
    return { item, episodes };
  }

  const plugin = {
    matchUrl(params) { return plugin.media.matchUrl(params); },
    home: {
      async getSections(params, ctx) {
        const items = [];
        for (const category of CATEGORIES.slice(0, 3)) {
          const result = await catalogPage(category.id, 1, ctx);
          items.push({ id: category.id, title: category.label, layout: 'row', imageAspect: 'landscape', items: result.items });
        }
        return { items, next: null };
      }
    },
    catalog: {
      getCategories() { return CATEGORIES.map(category => ({ ...category })); },
      async list({ categoryId, cursor }, ctx) {
        let state = {};
        if (cursor) { try { state = JSON.parse(cursor); } catch { pluginError(hg, 'INVALID_ARGUMENT', '分頁游標無效'); } }
        if (!object(state)) pluginError(hg, 'INVALID_ARGUMENT', '分頁游標無效');
        const resourceID = text(categoryId) || CATEGORIES[0].id;
        if (!/^[0-9]{1,32}$/.test(resourceID)) pluginError(hg, 'INVALID_ARGUMENT', '星果分類無效');
        const page = integer(state.page) || 1;
        if (state.resourceId && state.resourceId !== resourceID) pluginError(hg, 'INVALID_ARGUMENT', '分頁游標與分類不符');
        const result = await catalogPage(resourceID, page, ctx);
        return { items: result.items, next: result.hasMore ? JSON.stringify({ page: page + 1, resourceId: resourceID }) : null, total: result.items.length };
      }
    },
    search: {
      async search({ query: keyword }, ctx) {
        const term = truncate(keyword, 80);
        if (!term) return { items: [], next: null, total: 0 };
        const items = await searchList(term, ctx);
        return { items, next: null, total: items.length };
      }
    },
    media: {
      async getDetail({ id }, ctx) {
        const seriesID = parseId(id);
        if (!seriesID) pluginError(hg, 'INVALID_ARGUMENT', '星果 ID 無效');
        const result = await detail(seriesID, ctx);
        return {
          ...result.item,
          playlists: [{ id: 'main', episodes: result.episodes.map(({ id: episodeID, index, title, label }) => ({ id: episodeID, index, title, label })) }]
        };
      },
      async resolvePlayback({ episodeId }, ctx) {
        const parsed = parseEpisode(episodeId);
        if (!parsed) pluginError(hg, 'INVALID_ARGUMENT', '星果分集 ID 無效');
        const result = await detail(parsed.seriesID, ctx);
        const episode = result.episodes.find(entry => entry.index === parsed.number);
        if (!episode) pluginError(hg, 'UPSTREAM_CHANGED', '星果找不到該分集');
        return {
          streams: [{ url: episode.url, format: /\.m3u8(?:[?#]|$)/i.test(episode.url) ? 'hls' : 'progressive', headers: { Referer: BASE + '/', 'User-Agent': UA } }],
          servers: [{ id: 'main', label: '主線路' }]
        };
      },
      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (parsed.hostname !== 'read.api.duodutek.com') return null;
          const id = parsed.searchParams.get('bookId') || parsed.searchParams.get('id') || '';
          return /^[0-9]{1,32}$/.test(id) ? { mediaId: SOURCE + ':' + id } : null;
        } catch { return null; }
      }
    }
  };
  return plugin;
}
