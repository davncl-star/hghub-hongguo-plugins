globalThis.fetch = globalThis.fetch || ((url, options) => globalThis.__hghubFetch ? globalThis.__hghubFetch(url, options) : Promise.reject(new Error("host fetch is not ready")));
export const meta = {
  id: 'zhenguojian.hanxiaoquan',
  name: '真果鑑·韓小圈',
  version: '0.3.0',
  protocol: 1,
  kind: 'source',
  description: '韩小圈：最新韩剧、韩国电影、韩国综艺、韩国动漫，多线路分集与播放解析',
  homepage: 'https://www.jennyhow.com/',
  defaultHeaders: { Referer: 'https://www.jennyhow.com/' },
  timeouts: { read: 20, playback: 20 }
};

const SITE = 'https://www.jennyhow.com';
const UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
const PAGE_SIZE = 24;
const CATEGORIES = [
  { id: '1', label: '最新韩剧' },
  { id: '2', label: '韩国电影' },
  { id: '3', label: '韩国综艺' },
  { id: '4', label: '韩国动漫' }
];
const MOVIE_CATEGORIES = new Set(['2']);

function object(value) { return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
function text(value) { return value == null ? '' : String(value).trim(); }
function firstText(...values) { for (const value of values) { const out = text(value); if (out) return out; } return ''; }
function integer(value) { const n = Number(value); return Number.isSafeInteger(n) && n > 0 ? n : 0; }
function pluginError(hg, code, message, options) { throw new hg.PluginError(code, message, options); }
function cancelled(hg, ctx) { if (ctx && ctx.signal && ctx.signal.aborted) pluginError(hg, 'CANCELLED', '操作已取消'); }
function truncate(value, limit) { const chars = [...text(value)]; return chars.length > limit ? chars.slice(0, limit).join('') : chars.join(''); }
function decodeEntities(value) {
  return text(value)
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => { try { return String.fromCodePoint(Number(code)); } catch { return ''; } })
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => { try { return String.fromCodePoint(parseInt(code, 16)); } catch { return ''; } })
    .replace(/&nbsp;/g, ' ').replace(/\u3000/g, ' ');
}
function stripTags(value) { return decodeEntities(text(value).replace(/<[^>]*>/g, ' ')); }
function clean(value) { return stripTags(value).replace(/\s+/g, ' ').trim(); }
function absoluteURL(value) {
  const raw = decodeEntities(value);
  if (!raw) return '';
  if (raw.startsWith('//')) return 'https:' + raw;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('/')) return SITE + raw;
  return '';
}
function numericID(value) { const raw = text(value); return /^[0-9]{1,12}$/.test(raw) && integer(raw) > 0; }
function regexExec(pattern, input) { const match = pattern.exec(input); return match ? match.slice(1) : null; }
function coverRef(url) { return { url, headers: { Referer: SITE + '/' } }; }
function typeOf(categoryId) { return MOVIE_CATEGORIES.has(text(categoryId)) ? 'video' : 'series'; }
function mediaIdOf(sid) { return 'hanxiaoquan:' + sid; }
function parseId(id) { const parts = text(id).split(':'); const raw = parts[0] === 'hanxiaoquan' ? parts[1] : parts[0]; return numericID(raw) ? raw : ''; }
function parseEpisodeId(id) {
  const parts = text(id).split(':');
  const raw = parts[0] === 'hanxiaoquan' ? parts.slice(1) : parts;
  if (raw.length < 2 || !numericID(raw[0])) return null;
  const index = integer(raw[1]);
  return index ? { seriesID: raw[0], index } : null;
}
function validCategory(categoryId) { return !categoryId || CATEGORIES.some(item => item.id === categoryId); }
function extractField(html, pattern) { return clean(regexExec(pattern, html)?.[0] || ''); }

function playURL(href) {
  let raw = text(href);
  if (!raw) return '';
  if (!/^https?:\/\//i.test(raw)) raw = SITE + '/' + raw.replace(/^\/+/, '');
  try {
    const parsed = new URL(raw);
    if (parsed.username || parsed.password) return '';
    const host = parsed.hostname.toLowerCase();
    if (host !== 'jennyhow.com' && host !== 'www.jennyhow.com') return '';
    if (!/\.html$/i.test(parsed.pathname) || parsed.pathname.indexOf('/play/') < 0) return '';
    return parsed.href;
  } catch { return ''; }
}

function parseCards(html, categoryId) {
  const pattern = /<a href="\/hanxiaoquan\/(\d+)\.html"[^>]*title="([^"]*)"[^>]*class="module-item-pic"/gi;
  const items = [];
  const seen = new Set();
  let match;
  while ((match = pattern.exec(html))) {
    const sid = match[1];
    if (!numericID(sid) || seen.has(sid)) continue;
    const end = match.index + match[0].length;
    const chunk = html.slice(end, end + 600);
    let title = clean(match[2]);
    if (!title) title = clean(regexExec(/<a href="\/hanxiaoquan\/\d+\.html"[^>]*class="module-item-title"[^>]*>([^<]*)<\/a>/i, chunk)?.[0] || '');
    if (!title) continue;
    seen.add(sid);
    const cover = absoluteURL(regexExec(/<img[^>]*data-src="([^"]+)"/i, chunk)?.[0] || '');
    const note = clean(regexExec(/class="module-item-text"[^>]*>([^<]*)</i, chunk)?.[0] || '');
    const item = { id: mediaIdOf(sid), title: truncate(title, 512), type: typeOf(categoryId), category: typeOf(categoryId) === 'video' ? '韩国电影' : '韩剧' };
    if (cover) item.cover = coverRef(cover);
    if (note) item.description = truncate(note, 64);
    items.push(item);
    if (items.length > 500) break;
  }
  return items;
}

function pageCount(html, category, page, count) {
  const pattern = new RegExp('/hxq/' + category + '-(\\d+)\\.html', 'gi');
  let maxPage = page;
  let match;
  while ((match = pattern.exec(html))) {
    const value = integer(match[1]);
    if (value > maxPage && value < 100000) maxPage = value;
  }
  if (maxPage > page) return maxPage;
  return count >= PAGE_SIZE ? page + 1 : page;
}

function infoFields(html) {
  const fields = {};
  const pattern = /<span class="video-info-itemtitle">([^<]*)<\/span>\s*<div class="video-info-item[^"]*">([\s\S]*?)<\/div>/gi;
  let match;
  while ((match = pattern.exec(html))) {
    const label = text(match[1]).replace(/：+$/, '');
    const value = clean(match[2]);
    if (label && value && !fields[label]) fields[label] = value;
  }
  return fields;
}

function normalizeChapters(chapters) {
  chapters.sort((a, b) => a.order - b.order);
  const used = new Set();
  for (let i = 0; i < chapters.length; i += 1) {
    let index = chapters[i].order;
    if (!Number.isSafeInteger(index) || index <= 0 || used.has(index)) {
      index = i + 1;
      while (used.has(index)) index += 1;
    }
    used.add(index);
    chapters[i].index = index;
  }
  return chapters;
}

function pickPlaylist(hg, html) {
  const lineNames = {};
  const tabPattern = /href="#playlist(\d+)"[^>]*>\s*<i[^>]*><\/i>\s*([^<]+)/gi;
  let tab;
  while ((tab = tabPattern.exec(html))) lineNames[tab[1]] = text(tab[2]);
  const lineIDs = Object.keys(lineNames).sort();
  if (!lineIDs.length) lineIDs.push('');
  let best = [];
  let bestName = '';
  for (const lineID of lineIDs) {
    let segment = html;
    if (lineID) {
      const marker = 'id="playlist' + lineID + '"';
      const start = html.indexOf(marker);
      if (start < 0) continue;
      segment = html.slice(start + marker.length);
      let end = segment.indexOf('id="playlist');
      if (end < 0) end = segment.indexOf('class="module-footer"');
      if (end >= 0) segment = segment.slice(0, end);
    }
    const chapters = [];
    const seenPath = new Set();
    const epPattern = /<a title="([^"]*)" href="(\/play\/\d+-\d+-\d+\.html)"/gi;
    let ep;
    let position = 0;
    while ((ep = epPattern.exec(segment))) {
      let title = clean(ep[1]);
      const url = playURL(ep[2]);
      if (!url || seenPath.has(url)) continue;
      seenPath.add(url);
      position += 1;
      let order = position;
      const lead = /(\d+)/.exec(title);
      if (lead) { const parsed = integer(lead[1]); if (parsed > 0 && parsed <= 100000) order = parsed; }
      if (!title) title = '第 ' + order + ' 集';
      chapters.push({ title: truncate(title, 128), order, url });
    }
    if (chapters.length > best.length) { best = chapters; bestName = lineNames[lineID] || ''; }
  }
  if (!best.length) pluginError(hg, 'UPSTREAM_CHANGED', '韩小圈暫無可播放分集');
  return { name: bestName, chapters: normalizeChapters(best) };
}

function parseDetail(hg, html, seriesID) {
  const title = extractField(html, /<h1 class="page-title"[^>]*>([\s\S]*?)<\/h1>/i);
  if (!title) pluginError(hg, 'UPSTREAM_CHANGED', '韩小圈詳情缺少影片名稱');
  const item = { id: mediaIdOf(seriesID), title: truncate(title, 512), type: 'series', category: '韩剧' };
  const cover = firstText(
    regexExec(/property="og:image"\s+content="([^"]+)"/i, html)?.[0] || '',
    regexExec(/<div class="video-cover">[\s\S]*?<img[^>]*data-src="([^"]+)"/i, html)?.[0] || ''
  );
  const absolute = absoluteURL(cover);
  if (absolute) item.cover = coverRef(absolute);
  const fields = infoFields(html);
  const description = firstText(fields['剧情'], fields['简介']).replace(/@[^@]{1,60}@/g, '');
  if (description) item.description = truncate(description, 12000);
  const tags = [];
  const seen = new Set();
  const addTag = value => { const tag = truncate(value, 48); if (tag && !seen.has(tag) && tags.length < 16) { seen.add(tag); tags.push(tag); } };
  if (fields['上映']) addTag(fields['上映'] + '年');
  if (fields['导演']) addTag('导演 ' + truncate(fields['导演'], 32));
  if (fields['主演']) addTag('主演 ' + truncate(fields['主演'], 48));
  const remark = firstText(fields['更新'], fields['状态']);
  if (remark) addTag(truncate(remark, 48));
  if (tags.length) item.tags = tags;
  return item;
}

export default function createPlugin(hg) {
  async function fetchText(url, ctx, timeoutMs = 20000) {
    cancelled(hg, ctx);
    const response = await hg.http.fetch({
      url,
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'Accept-Language': 'zh-CN,zh;q=0.9', Referer: SITE + '/' },
      responseType: 'text', signal: ctx && ctx.signal, timeoutMs, maxBytes: 8 * 1024 * 1024, retry: 1
    });
    if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', '韩小圈暫時不可用', { retryable: response.status >= 500, details: { status: response.status } });
    return text(response.data);
  }

  async function catalogPage(page, category, ctx) {
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000) pluginError(hg, 'INVALID_ARGUMENT', '韩小圈頁碼無效');
    const path = page > 1 ? '/hxq/' + category + '-' + page + '.html' : '/hxq/' + category + '.html';
    const html = await fetchText(SITE + path, ctx);
    const items = parseCards(html, category);
    if (!items.length) return { items, hasMore: false };
    return { items, hasMore: page < pageCount(html, category, page, items.length) };
  }

  async function detail(seriesID, ctx) {
    const html = await fetchText(SITE + '/hanxiaoquan/' + seriesID + '.html', ctx);
    const item = parseDetail(hg, html, seriesID);
    const chapters = pickPlaylist(hg, html).chapters;
    const episodes = chapters.map(chapter => ({
      id: mediaIdOf(seriesID) + ':' + chapter.index,
      index: chapter.index,
      title: chapter.title,
      label: '第' + chapter.index + '集'
    }));
    item.episodeCount = episodes.length;
    return { ...item, playlists: [{ id: 'main', episodes }] };
  }

  async function playback(seriesID, index, ctx) {
    const html = await fetchText(SITE + '/hanxiaoquan/' + seriesID + '.html', ctx);
    const chapters = pickPlaylist(hg, html).chapters;
    const chapter = chapters.find(item => item.index === index) || chapters[index - 1];
    if (!chapter) pluginError(hg, 'UPSTREAM_CHANGED', '韩小圈未找到對應分集');
    const body = await fetchText(chapter.url, ctx);
    let address = firstText(regexExec(/var\s+now\s*=\s*["']([^"']+)["']/i, body)?.[0] || '');
    if (!address) address = (/https?:\/\/[^"'\s<>\\]+\.(?:m3u8|mp4)(?:\?[^"'\s<>\\]*)?/i.exec(body) || [''])[0];
    address = text(address);
    if (address.startsWith('//')) address = 'https:' + address;
    if (!/^https?:\/\//i.test(address)) pluginError(hg, 'UPSTREAM_CHANGED', '韩小圈該集暫無可用播放位址');
    const format = /\.m3u8(?:$|[?#])/i.test(address) ? 'hls' : 'progressive';
    return { streams: [{ url: address, format, headers: { Referer: SITE + '/', 'User-Agent': UA } }], servers: [{ id: 'main', label: '主線路' }] };
  }

  return {
    home: {
      async getSections(params, ctx) {
        const sections = [];
        for (const category of CATEGORIES.slice(0, 3)) {
          const result = await catalogPage(1, category.id, ctx);
          sections.push({ id: category.id, title: category.label, layout: 'row', imageAspect: 'landscape', items: result.items });
        }
        return { items: sections, next: null };
      }
    },
    catalog: {
      getCategories() { return CATEGORIES.map(category => ({ ...category })); },
      async list(params, ctx) {
        const { categoryId, cursor } = params || {};
        const category = CATEGORIES.find(item => item.id === categoryId) || CATEGORIES[0];
        if (!validCategory(category.id)) pluginError(hg, 'INVALID_ARGUMENT', '未知韩小圈分類');
        let state = {};
        if (cursor) { try { state = JSON.parse(cursor); } catch { pluginError(hg, 'INVALID_ARGUMENT', '分頁游標無效'); } }
        const page = integer(state.page) || 1;
        const result = await catalogPage(page, category.id, ctx);
        return { items: result.items, next: result.hasMore ? JSON.stringify({ page: page + 1, categoryId: category.id }) : null, total: result.items.length };
      }
    },
    search: {
      async search(params, ctx) {
        const keyword = truncate(params && params.query, 256);
        if (!keyword) return { items: [], next: null, total: 0 };
        const html = await fetchText(SITE + '/search.php?searchword=' + encodeURIComponent(keyword), ctx);
        const items = parseCards(html, '');
        return { items, next: null, total: items.length };
      }
    },
    media: {
      async getDetail(params, ctx) {
        const seriesID = parseId(params && params.id);
        if (!seriesID) pluginError(hg, 'INVALID_ARGUMENT', '韩小圈 ID 無效');
        return detail(seriesID, ctx);
      },
      async resolvePlayback(params, ctx) {
        const parsed = parseEpisodeId(params && params.episodeId);
        if (!parsed) pluginError(hg, 'INVALID_ARGUMENT', '韩小圈分集 ID 無效');
        return playback(parsed.seriesID, parsed.index, ctx);
      },
      matchUrl(params) {
        try {
          const parsed = new URL(text(params && params.url));
          const host = parsed.hostname.toLowerCase();
          if (host !== 'jennyhow.com' && host !== 'www.jennyhow.com') return null;
          const match = /^\/hanxiaoquan\/(\d+)\.html$/i.exec(parsed.pathname);
          return match && numericID(match[1]) ? { mediaId: mediaIdOf(match[1]) } : null;
        } catch { return null; }
      }
    }
  };
}
