// HPP source plugin: DramasQ (maccms HTML template).
// Site structure, category ids and player markup are upstream public constants,
// not user credentials. No account, cookie or signed URL is stored.
export const meta = {
  id: 'zhenguojian.dramasq',
  name: 'DramasQ',
  version: '0.6.22',
  protocol: 1,
  kind: 'source',
  description: 'DramasQ 線上看：陸劇、台劇、韓劇、日劇、泰劇、港劇、美劇、電影、綜藝、動漫',
  homepage: 'https://dramasq.com.tr/',
  linkDomains: ['dramasq.com.tr', 'www.dramasq.com.tr'],
  defaultHeaders: { Referer: 'https://dramasq.com.tr/' },
  timeouts: { read: 20, playback: 30 }
};

const SITE = 'https://dramasq.com.tr';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const CATEGORIES = [
  { id: '13', label: '陸劇' },
  { id: '14', label: '台劇' },
  { id: '15', label: '韓劇' },
  { id: '20', label: '日劇' },
  { id: '21', label: '泰劇' },
  { id: '22', label: '港劇' },
  { id: '16', label: '美劇' },
  { id: '1', label: '电影' },
  { id: '3', label: '綜藝' },
  { id: '4', label: '動漫' }
];
const MOVIE_CATEGORIES = new Set(['1']);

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
  const raw = decodeEntities(value).trim();
  if (!raw) return '';
  if (raw.startsWith('//')) return 'https:' + raw;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('/')) return SITE + raw;
  return '';
}
function numericID(value) { const raw = text(value); return /^[0-9]{1,12}$/.test(raw) && integer(raw) > 0; }
function mediaIdOf(id) { return 'dramasq:' + id; }
function parseId(id) { const parts = text(id).split(':'); const raw = parts[0] === 'dramasq' ? parts[1] : parts[0]; return numericID(raw) ? raw : ''; }
function parseEpisodeId(id) {
  const parts = text(id).split(':');
  const raw = parts[0] === 'dramasq' ? parts.slice(1) : parts;
  if (raw.length < 2 || !numericID(raw[0])) return null;
  const index = integer(raw[1]);
  return index ? { seriesID: raw[0], index } : null;
}
function categoryLabel(id) { const hit = CATEGORIES.find(item => item.id === id); return hit ? hit.label : ''; }
function typeOf(categoryId) { return MOVIE_CATEGORIES.has(text(categoryId)) ? 'movie' : 'series'; }
function coverRef(url) { return { url, headers: { Referer: SITE + '/' } }; }

async function fetchPage(hg, url, ctx) {
  cancelled(hg, ctx);
  const res = await hg.http.fetch({
    url,
    headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,*/*', Referer: SITE + '/' },
    responseType: 'text', timeoutMs: 20000, retry: 1, maxBytes: 8 * 1024 * 1024,
    signal: ctx && ctx.signal, credentials: 'omit',
    cache: { ttlSec: 300, staleIfErrorSec: 86400 }
  });
  if (!res.ok) pluginError(hg, 'UPSTREAM_ERROR', 'DramasQ 暫時不可用（HTTP ' + res.status + '）', { retryable: res.status >= 500, details: { status: res.status } });
  return text(res.data);
}

function parseCards(html, categoryId) {
  // 同一站點混用三種版型：縮圖格（.drama > a > .title）、<li class="drama"> 清單、
  // 以及詳情側欄的純文字錨點。統一按錨點走一次，保留文件順序，同一作品取先出現者。
  const pattern = /<a[^>]*href="\/voddetail\/(\d+)\.html"[^>]*>([\s\S]*?)<\/a>/g;
  const items = [], seen = new Set();
  const label = categoryLabel(categoryId);
  let match;
  while ((match = pattern.exec(html))) {
    const sid = match[1];
    if (!numericID(sid) || seen.has(sid)) continue;
    const chunk = match[2];
    const titleBox = chunk.match(/<div class="title[^"]*">([\s\S]*?)<\/div>/);
    let title = '';
    let note = clean((chunk.match(/<div class="carousel-caption"><p>([^<]*)<\/p>/) || [])[1] || '');
    if (titleBox) {
      title = clean(titleBox[1]);
    } else {
      title = clean(chunk);
      const noteMatch = title.match(/\s+(更新[^\s]*|全\d+集|完結|已完結)$/);
      if (noteMatch) { note = note || noteMatch[1]; title = title.slice(0, title.length - noteMatch[1].length).trim(); }
    }
    if (!title) continue;
    seen.add(sid);
    const item = { id: mediaIdOf(sid), title: truncate(title, 512), type: typeOf(categoryId) };
    if (label) item.category = label;
    const cover = absoluteURL((chunk.match(/background-image:\s*url\(([^)]+)\)/) || [])[1] || '');
    if (cover) item.cover = coverRef(cover);
    if (note) item.description = truncate(note, 64);
    items.push(item);
    if (items.length >= 500) break;
  }
  return items;
}

function parsePlayPage(hg, html) {
  const match = html.match(/player_aaaa=(\{[\s\S]*?\})<\/script>/);
  if (!match) pluginError(hg, 'UPSTREAM_CHANGED', 'DramasQ 播放頁缺少播放器資料');
  let data;
  try { data = JSON.parse(match[1].replace(/\\\//g, '/')); }
  catch { pluginError(hg, 'UPSTREAM_CHANGED', 'DramasQ 播放器資料無法解析'); }
  const player = object(data);
  if (integer(player.encrypt)) pluginError(hg, 'UPSTREAM_CHANGED', 'DramasQ 播放器使用加密位址，暫不支援');
  return player;
}

export default function (hg) {
  return {
    endpoints: { list() { return [{ id: 'main', label: '主站', url: SITE }]; } },

    home: {
      async getSections(params, ctx) {
        const html = await fetchPage(hg, SITE + '/label/new.html', ctx);
        const items = parseCards(html, '');
        if (!items.length) pluginError(hg, 'UPSTREAM_CHANGED', 'DramasQ 首頁沒有內容');
        return { items: [{ id: 'latest', title: '最近更新', layout: 'list', items }], next: null };
      }
    },

    catalog: {
      getCategories() { return CATEGORIES.map(item => ({ id: item.id, label: item.label })); },
      async list(params, ctx) {
        const id = text(params && params.categoryId) || CATEGORIES[0].id;
        if (!CATEGORIES.some(item => item.id === id)) pluginError(hg, 'INVALID_ARGUMENT', 'DramasQ 分類無效');
        const html = await fetchPage(hg, SITE + '/vodtype/' + id + '.html', ctx);
        const items = parseCards(html, id);
        if (!items.length) pluginError(hg, 'UPSTREAM_CHANGED', 'DramasQ 分類沒有內容');
        return { items, next: null, total: items.length };
      }
    },

    search: {
      async search(params, ctx) {
        const keyword = truncate(text(params && params.query), 80);
        if (!keyword) return { items: [], next: null, total: 0 };
        const html = await fetchPage(hg, SITE + '/vodsearch/-------------.html?wd=' + encodeURIComponent(keyword), ctx);
        const items = parseCards(html, '');
        return { items, next: null, total: items.length };
      }
    },

    media: {
      async getDetail(params, ctx) {
        const sid = parseId(params && params.id);
        if (!sid) pluginError(hg, 'INVALID_ARGUMENT', 'DramasQ 作品 ID 無效');
        const html = await fetchPage(hg, SITE + '/voddetail/' + sid + '.html', ctx);
        const rawTitle = clean((html.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '');
        const title = truncate(rawTitle.replace(/\s*線上看\s*-\s*DramasQ\s*$/i, '').trim() || ('DramasQ ' + sid), 512);
        const detail = { id: mediaIdOf(sid), title, type: 'series' };
        const pre = html.match(/<pre[^>]*>([\s\S]*?)<\/pre>/);
        const description = pre ? clean(pre[1]) : '';
        if (description) detail.description = truncate(description, 4000);
        const itemsAt = html.indexOf('<div class="items');
        const segment = itemsAt >= 0 ? html.slice(itemsAt) : html;
        const headers = [];
        const headerRe = /片源(\d+)\s*:\s*([^<]*)/g;
        let hm;
        while ((hm = headerRe.exec(segment))) headers.push({ sid: integer(hm[1]), name: clean(hm[2]), index: hm.index });
        const episodes = [], seen = new Set();
        const addLink = (index, label) => {
          if (!index || seen.has(index)) return;
          seen.add(index);
          episodes.push({ id: mediaIdOf(sid) + ':' + index, index, episodeNumber: index, title: truncate(label || ('第' + index + '集'), 256), label: '第' + index + '集' });
        };
        for (let h = 0; h < headers.length; h++) {
          const chunk = segment.slice(headers[h].index, h + 1 < headers.length ? headers[h + 1].index : segment.length);
          const linkRe = /<a[^>]*href="\/video\/(\d+)-(\d+)\.html#sid=\d+"[^>]*>([^<]+)<\/a>/g;
          let lm;
          while ((lm = linkRe.exec(chunk))) {
            if (lm[1] !== sid) continue;
            addLink(integer(lm[2]), clean(lm[3]));
          }
        }
        if (!episodes.length) {
          const linkRe = /href="\/video\/(\d+)-(\d+)\.html/gi;
          let lm;
          while ((lm = linkRe.exec(html))) {
            if (lm[1] !== sid) continue;
            addLink(integer(lm[2]), '');
          }
        }
        if (!episodes.length) pluginError(hg, 'UPSTREAM_CHANGED', 'DramasQ 詳情沒有分集');
        episodes.sort((a, b) => a.index - b.index);
        detail.type = episodes.length > 1 ? 'series' : 'movie';
        detail.episodeCount = episodes.length;
        detail.playlists = [{ id: 'main', label: '預設線路', kind: 'main', episodes }];
        return detail;
      },

      async resolvePlayback(params, ctx) {
        const parsed = parseEpisodeId(params && params.episodeId);
        if (!parsed) pluginError(hg, 'INVALID_ARGUMENT', 'DramasQ 分集 ID 無效');
        const html = await fetchPage(hg, SITE + '/video/' + parsed.seriesID + '-' + parsed.index + '.html', ctx);
        const player = parsePlayPage(hg, html);
        const address = absoluteURL(firstText(player.url));
        if (!address) pluginError(hg, 'UPSTREAM_CHANGED', 'DramasQ 沒有取得播放位址');
        return {
          streams: [{
            url: address,
            kind: 'media',
            format: /\.m3u8(?:[?#]|$)/i.test(address) ? 'hls' : 'progressive',
            headers: { Referer: SITE + '/', 'User-Agent': UA }
          }]
        };
      },

      matchUrl(params) {
        const raw = text(params && params.url);
        let parsed;
        try { parsed = new URL(raw); } catch { return null; }
        const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
        if (host !== 'dramasq.com.tr') return null;
        let m = parsed.pathname.match(/\/voddetail\/(\d+)\.html/);
        if (m) return { mediaId: mediaIdOf(m[1]) };
        m = parsed.pathname.match(/\/video\/(\d+)-(\d+)\.html/);
        if (m) return { mediaId: mediaIdOf(m[1]), episodeId: mediaIdOf(m[1]) + ':' + m[2] };
        return null;
      }
    }
  };
}
