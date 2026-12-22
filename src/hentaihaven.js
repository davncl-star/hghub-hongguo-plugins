import { stableImageRef } from './_shared/cache.js';

export const meta = {
  id: 'zhenguojian.hentaihaven', name: 'HentaiHaven', version: '0.6.22', protocol: 1, kind: 'source',
  description: '裏番目錄、搜尋與 HLS 播放',
  homepage: 'https://hentaihaven.xxx/',
  defaultHeaders: { Referer: 'https://hentaihaven.xxx/' },
  timeouts: { read: 30, playback: 60 },
  linkDomains: ['hentaihaven.xxx'],
  network: { mode: 'native', vpnHint: true }
};

const BASE = 'https://hentaihaven.xxx';
const API = BASE + '/api/manga/';
const IMAGE = 'https://img.hentaihaven.xxx/';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
const PAGE_SIZE = 20;
const SLUG = /^[a-z0-9-]{1,240}$/;
const SORTS = { trending: { trending_period: 'monthly' }, latest: { orderby: 'date', order: 'desc' } };

function text(value) { return typeof value === 'string' ? value : value == null ? '' : String(value); }
function truncate(value, limit) { const out = text(value).trim(); return out.length > limit ? out.slice(0, limit - 1) + '…' : out; }
function mediaID(slug) { return 'hentaihaven:' + slug; }
function parseMediaID(value) {
  const match = /^hentaihaven:([a-z0-9-]{1,240})(?::(\d+))?$/.exec(text(value));
  if (!match) return null;
  const part = Number(match[2] || 1);
  return { slug: match[1], part: Number.isInteger(part) && part > 0 ? part : 1 };
}
function absUrl(href) {
  const raw = text(href).trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('//')) return 'https:' + raw;
  return BASE + (raw.startsWith('/') ? raw : '/' + raw);
}
function cover(value) {
  const url = absUrl(value);
  return /^https?:\/\//i.test(url) ? { url: stableImageRef(url) } : undefined;
}
function query(params) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params || {})) if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  return search.toString();
}

export default function createPlugin(hg) {
  function fail(code, message, options) { throw new hg.PluginError(code, message, options); }
  function cancelled(ctx) { if (ctx && ctx.signal && ctx.signal.aborted) fail('CANCELLED', '請求已取消'); }

  async function fetchText(url, ctx, options) {
    cancelled(ctx);
    const settings = options || {};
    const response = await hg.http.fetch({
      url, method: 'GET', headers: Object.assign({ 'User-Agent': UA, Referer: BASE + '/' }, settings.headers || {}),
      responseType: 'text', signal: ctx && ctx.signal, timeoutMs: settings.timeoutMs || 28000,
      maxBytes: settings.maxBytes || 6 * 1024 * 1024, retry: settings.retry == null ? 1 : settings.retry, credentials: 'omit'
    });
    const body = text(response.data);
    if (!response.ok) {
      const challenged = response.status === 403 || /just a moment|cf-challenge|challenge-platform/i.test(body.slice(0, 4000));
      if (challenged) fail('INTERACTION_REQUIRED', 'HentaiHaven 需要人機驗證，請在瀏覽器完成後重試', { details: { status: response.status } });
      if (response.status === 404) fail('NOT_FOUND', '內容不存在', { details: { status: 404 } });
      if (response.status === 429) fail('RATE_LIMITED', '請求過於頻繁', { details: { status: 429 } });
      fail('UPSTREAM_ERROR', 'HentaiHaven 請求失敗', { details: { status: response.status } });
    }
    if (/<title>\s*Just a moment\.\.\./i.test(body.slice(0, 3000))) fail('INTERACTION_REQUIRED', 'HentaiHaven 需要人機驗證，請在瀏覽器完成後重試');
    return body;
  }

  async function api(params, ctx) {
    const suffix = query(params);
    const body = await fetchText(API + (suffix ? '?' + suffix : ''), ctx, { headers: { Accept: 'application/json' } });
    let data;
    try { data = JSON.parse(body); } catch { fail('UPSTREAM_CHANGED', 'HentaiHaven 返回的資料無效'); }
    if (!Array.isArray(data && data.data)) fail('UPSTREAM_CHANGED', 'HentaiHaven 返回的資料無效');
    return data.data;
  }

  function item(row) {
    const slug = text(row && row.slug).trim();
    const title = truncate(row && row.title && (row.title.rendered || row.title), 256);
    if (!SLUG.test(slug) || !title) return null;
    const result = { id: mediaID(slug), title, type: 'video' };
    const thumb = text(row.meta && row.meta.vraven_remote_thumbnail).trim();
    if (thumb) result.cover = cover(IMAGE + thumb.replace(/^\/+/, ''));
    const time = Date.parse(text(row.date));
    if (Number.isFinite(time)) result.publishedAt = time;
    return result;
  }

  function pageOf(cursor) {
    if (cursor == null || cursor === '') return 1;
    const raw = text(cursor);
    if (!/^\d{1,6}$/.test(raw) || Number(raw) < 1) fail('INVALID_ARGUMENT', '分頁游標無效');
    return Number(raw);
  }

  async function listing(kind, cursor, keyword, ctx) {
    const page = pageOf(cursor);
    const params = Object.assign({ per_page: PAGE_SIZE, page }, SORTS[kind] || SORTS.trending);
    if (keyword !== undefined) params.search = truncate(keyword, 100);
    const rows = await api(params, ctx);
    return { items: rows.map(item).filter(Boolean), next: rows.length >= PAGE_SIZE ? String(page + 1) : null };
  }

  function watchUrl(slug) { return BASE + '/watch/' + slug + '/'; }

  async function readDetail(rawID, ctx) {
    const parsed = typeof rawID === 'string' && rawID.startsWith('hentaihaven:') ? parseMediaID(rawID) : { slug: text(rawID).trim(), part: 1 };
    if (!parsed || !SLUG.test(parsed.slug)) fail('INVALID_ARGUMENT', '作品編號無效');
    const url = watchUrl(parsed.slug);
    const html = await fetchText(url, ctx);
    const doc = hg.html.parse(html);
    const titleEl = doc.first('h1') || doc.first('.entry-title');
    const title = truncate(titleEl ? titleEl.text() : '', 256) || parsed.slug;
    const meta = doc.first('meta[property="og:image"]');
    const episodes = [], seen = new Set();
    for (const anchor of doc.select('a[href*="/watch/' + parsed.slug + '/episode-"]')) {
      const href = absUrl(anchor.attr('href'));
      const match = /\/episode-(\d+)\/?/.exec(href);
      if (!match || seen.has(match[1])) continue;
      seen.add(match[1]);
      episodes.push({ id: match[1], title: '第 ' + match[1] + ' 集', url: href });
    }
    episodes.sort((a, b) => Number(a.id) - Number(b.id));
    return { slug: parsed.slug, part: parsed.part, url, title, cover: meta ? absUrl(meta.attr('content')) : '', episodes };
  }

  function videoUrls(doc) {
    const out = [];
    function visit(value) {
      if (!value || typeof value !== 'object') return;
      if (value['@type'] === 'VideoObject' && typeof value.contentUrl === 'string') out.push(value.contentUrl);
      if (Array.isArray(value)) value.forEach(visit);
      if (Array.isArray(value['@graph'])) value['@graph'].forEach(visit);
    }
    for (const script of doc.select('script[type="application/ld+json"]')) {
      try { visit(JSON.parse(text(script.text()))); } catch { /* 忽略壞掉的 JSON-LD */ }
    }
    return out;
  }

  return {
    endpoints: { list() { return [{ id: 'main', label: '主站', url: BASE }]; } },

    home: {
      async getSections(params, ctx) {
        const [trending, latest] = await Promise.all([listing('trending', '', undefined, ctx), listing('latest', '', undefined, ctx)]);
        const sections = [];
        if (trending.items.length) sections.push({ id: 'trending', title: '熱門', layout: 'row', imageAspect: 'landscape', more: true, items: trending.items.slice(0, 12) });
        if (latest.items.length) sections.push({ id: 'latest', title: '最新', layout: 'row', imageAspect: 'landscape', more: true, items: latest.items.slice(0, 12) });
        return { items: sections, next: null };
      },
      async listSection({ sectionId, cursor }, ctx) {
        if (!SORTS[sectionId]) fail('INVALID_ARGUMENT', '未知分區');
        return listing(sectionId, cursor, undefined, ctx);
      }
    },

    catalog: {
      async getCategories() { return [{ id: 'trending', label: '熱門' }, { id: 'latest', label: '最新' }]; },
      async getFilters() { return { filters: [], sorts: [] }; },
      async list({ categoryId, cursor }, ctx) {
        const kind = categoryId || 'trending';
        if (!SORTS[kind]) fail('INVALID_ARGUMENT', '未知分類');
        return listing(kind, cursor, undefined, ctx);
      }
    },

    search: {
      async search({ query, cursor }, ctx) {
        const keyword = truncate(query, 100).trim();
        if (!keyword) return { items: [], next: null };
        return listing('trending', cursor, keyword, ctx);
      }
    },

    media: {
      async getDetail({ id }, ctx) {
        const row = await readDetail(id, ctx);
        const detail = {
          id: mediaID(row.slug), title: row.title, type: 'video', category: '裏番',
          description: row.episodes.length ? '共 ' + row.episodes.length + ' 集' : '',
          playlistMode: 'episodes',
          playlists: [{
            id: 'main', label: '播放', kind: 'main',
            episodes: (row.episodes.length ? row.episodes : [{ id: '1', title: '第 1 集', url: row.url }]).map((ep, index) => ({
              id: mediaID(row.slug) + ':' + ep.id, index: index + 1, title: ep.title
            }))
          }],
          episodeCount: row.episodes.length || 1
        };
        const pic = cover(row.cover);
        if (pic) detail.cover = pic;
        return detail;
      },

      async resolvePlayback({ episodeId }, ctx) {
        const parsed = parseMediaID(episodeId);
        if (!parsed) fail('INVALID_ARGUMENT', 'HentaiHaven 分集 ID 無效');
        const row = await readDetail(mediaID(parsed.slug), ctx);
        const episode = row.episodes.find(ep => Number(ep.id) === parsed.part) || row.episodes[0] || { id: '1', title: '第 1 集', url: row.url };
        const html = await fetchText(episode.url, ctx);
        const doc = hg.html.parse(html);
        const url = videoUrls(doc).map(value => { try { return new URL(String(value).trim(), episode.url); } catch { return null; } })
          .find(candidate => candidate && candidate.protocol === 'https:' && /\.m3u8$/i.test(candidate.pathname));
        if (!url) fail('UNSUPPORTED', '此分集沒有可用 HLS');
        const headers = { Referer: episode.url, 'User-Agent': UA };
        return {
          streams: [{
            url: url.href, kind: 'media', format: 'hls', label: episode.title, preferred: true, headers,
            transforms: { playlist: { type: 'plugin', name: 'hh-master' } }
          }],
          expiresAt: Date.now() + 3600000
        };
      },

      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (!/^(?:www\.)?hentaihaven\.xxx$/.test(parsed.hostname)) return null;
          const match = /^\/watch\/([a-z0-9-]{1,240})(?:\/|$)/.exec(parsed.pathname);
          return match ? { mediaId: mediaID(match[1]) } : null;
        } catch { return null; }
      }
    },

    transformResource({ kind, name, data, state }) {
      if (kind !== 'playlist' || name !== 'hh-master') return { data };
      const playlist = new TextDecoder().decode(data);
      if (!playlist.includes('#EXT-X-STREAM-INF')) return { data };
      // 上游的字幕軌會讓整個 HLS 工作階段在裝置上載入失敗；只保留影音。
      const out = playlist.split(/\r?\n/)
        .filter(line => !/^#EXT-X-MEDIA:.*TYPE=SUBTITLES/i.test(line))
        .join('\n')
        .replace(/,SUBTITLES="[^"]*"/gi, '');
      return { data: new TextEncoder().encode(out), contentType: 'application/vnd.apple.mpegurl' };
    }
  };
}
