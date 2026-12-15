export const meta = {
  id: 'zhenguojian.madou',
  name: '麻豆社',
  version: '0.6.22',
  protocol: 1,
  description: '麻豆社：分类、搜索、详情与 HLS 播放。',
  author: 'CoderL98/hghub-plugins (adapted)',
  kind: 'source',
  mature: true,
  linkDomains: ['madou.club'],
  defaultHeaders: {
    Referer: 'https://madou.club/',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  },
  timeouts: { read: 20, playback: 30 },
  homepage: 'https://github.com/CoderL98/hghub-plugins',
};

const SITE = 'https://madou.club';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

export default function (hg) {
  function origin() {
    const cur = hg.endpoint && hg.endpoint.current;
    if (cur && typeof cur.url === 'string' && cur.url) return cur.url.replace(/\/$/, '');
    return SITE;
  }

  function headers() {
    return { 'User-Agent': UA, Referer: origin() + '/' };
  }

  function fail(code, message, extra) {
    throw new hg.PluginError(code, message, extra);
  }

  async function fetchHtml(url, ctx) {
    const res = await hg.http.fetch({
      url,
      headers: headers(),
      responseType: 'text',
      timeoutMs: 15000,
      retry: 1,
      maxBytes: 8 * 1024 * 1024,
      signal: ctx && ctx.signal,
      credentials: 'omit', cache: { ttlSec: 300, staleIfErrorSec: 86400 }
    });
    if (!res.ok) fail('UPSTREAM_ERROR', '页面暂时不可用（HTTP ' + res.status + '）');
    return res.data;
  }

  function absUrl(href) {
    if (!href) return '';
    if (/^https?:\/\//i.test(href)) return href;
    if (href.startsWith('//')) return 'https:' + href;
    const o = origin();
    return href.startsWith('/') ? o + href : o + '/' + href;
  }

  function pageOf(cursor) {
    const n = parseInt(cursor || '1', 10);
    return Number.isFinite(n) && n > 0 ? n : 1;
  }

  function parsePage(html) {
    const doc = hg.html.parse(html);
    const items = [];
    const nodes = doc.select('.excerpts-wrapper article');
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i].first('a');
      const h2 = nodes[i].first('h2');
      const href = a && a.attr('href');
      const title = h2 ? h2.text() : (a && a.attr('title'));
      if (!href || !title) continue;
      const img = nodes[i].first('img');
      const cover = img && (img.attr('data-src') || img.attr('src'));
      const noteEl = nodes[i].first('.post-view');
      const item = { id: absUrl(href), title: title.trim(), type: 'movie' };
      if (cover) item.cover = absUrl(cover);
      if (noteEl) {
        const note = noteEl.text().trim();
        if (note) item.badge = note.slice(0, 8);
      }
      items.push(item);
    }
    return { items, hasNext: hasNextPage(doc) };
  }

  function hasNextPage(doc) {
    const links = doc.select('.pagination a');
    for (let i = 0; i < links.length; i++) {
      if (links[i].attr('rel') === 'next' || links[i].text().indexOf('下一页') >= 0) return true;
    }
    return false;
  }

  // 詳情頁只有播放框、沒有作品封面；把列表頁封面按作品 id 記住（內存 + 持久化），詳情優先取回。
  const COVERS_KEY = 'madou.covers.v1';
  const COVER_LIMIT = 800;
  const covers = new Map();

  async function rememberCovers(items) {
    let changed = false;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.cover && covers.get(item.id) !== item.cover) { covers.set(item.id, item.cover); changed = true; }
    }
    if (!changed) return;
    const entries = Array.from(covers.entries()).slice(-COVER_LIMIT);
    covers.clear();
    const saved = {};
    for (let i = 0; i < entries.length; i++) {
      covers.set(entries[i][0], entries[i][1]);
      saved[entries[i][0]] = entries[i][1];
    }
    try { await hg.storage.set(COVERS_KEY, saved, { ttlSec: 30 * 86400 }); } catch { /* 儲存不可用時只保留內存。 */ }
  }

  async function coverOf(id) {
    if (covers.has(id)) return covers.get(id);
    try {
      const saved = await hg.storage.get(COVERS_KEY);
      if (saved && typeof saved === 'object' && typeof saved[id] === 'string') {
        covers.set(id, saved[id]);
        return saved[id];
      }
    } catch { /* 同上。 */ }
    return '';
  }

  async function loadTabs(ctx) {
    const html = await fetchHtml(origin() + '/', ctx);
    const doc = hg.html.parse(html);
    const links = doc.select('.sitenav a');
    const items = [];
    const ignore = ['首页', '其他', '热门标签', '筛选'];
    for (let i = 0; i < links.length; i++) {
      const name = links[i].text().trim();
      const href = links[i].attr('href');
      if (!name || !href) continue;
      if (ignore.some(function (x) { return name.indexOf(x) >= 0; })) continue;
      items.push({ id: absUrl(href), label: name });
    }
    return items.length ? items : [{ id: origin() + '/', label: '首页' }];
  }

  return {
    endpoints: { list() { return [{ id: 'main', label: '主站', url: SITE }]; } },

    home: {
      async getSections(params, ctx) {
        const html = await fetchHtml(origin() + '/', ctx);
        const page = parsePage(html);
        await rememberCovers(page.items);
        return { items: [{ id: 'latest', title: '最新', layout: 'grid', items: page.items }], next: null };
      },
    },

    catalog: {
      async getCategories(params, ctx) {
        return loadTabs(ctx);
      },
      async list(params, ctx) {
        const cat = (params && params.categoryId) || origin() + '/';
        const page = pageOf(params && params.cursor);
        let url = absUrl(cat);
        if (page > 1) url = url.replace(/\/?$/, '') + '/page/' + page;
        const html = await fetchHtml(url, ctx);
        const result = parsePage(html);
        await rememberCovers(result.items);
        return { items: result.items, next: result.hasNext ? String(page + 1) : null };
      },
    },

    search: {
      async search(params, ctx) {
        const q = params && params.query ? String(params.query).trim() : '';
        if (!q) return { items: [], next: null };
        const page = pageOf(params && params.cursor);
        const html = await fetchHtml(origin() + '/page/' + page + '?s=' + encodeURIComponent(q), ctx);
        const result = parsePage(html);
        await rememberCovers(result.items);
        return { items: result.items, next: result.hasNext ? String(page + 1) : null };
      },
    },

    media: {
      async getDetail(params, ctx) {
        const id = params && params.id;
        if (!id) fail('INVALID_ARGUMENT', '缺少作品 ID');
        const idAbs = absUrl(id);
        const html = await fetchHtml(idAbs, ctx);
        const doc = hg.html.parse(html);
        const titleEl = doc.first('h1') || doc.first('.article-title');
        const title = titleEl ? titleEl.text().trim() : String(id);
        const img = doc.first('.article-content img');
        const inlineCover = img && (img.attr('data-src') || img.attr('src'));
        const cover = (await coverOf(idAbs)) || (inlineCover ? absUrl(inlineCover) : '');
        const detail = {
          id: idAbs,
          title,
          type: 'movie',
          playlists: [{
            id: 'main',
            label: '默认',
            episodes: [{ id: idAbs, index: 1, episodeNumber: 1, label: '播放' }],
          }],
        };
        if (cover) detail.cover = cover;
        return detail;
      },

      async resolvePlayback(params, ctx) {
        const episodeId = params && params.episodeId;
        if (!episodeId) fail('INVALID_ARGUMENT', '缺少分集 ID');
        const html = await fetchHtml(absUrl(episodeId), ctx);
        const doc = hg.html.parse(html);
        const iframe = doc.first('.article-content iframe') || doc.first('iframe');
        const src = iframe && iframe.attr('src');
        if (!src) fail('UPSTREAM_CHANGED', '未找到播放框');
        const dash = (absUrl(src).match(/^(https?:\/\/[^/]+)/) || [])[1];
        const dashHtml = await fetchHtml(absUrl(src), ctx);
        const token = (dashHtml.match(/var token = "(.+)";/) || [])[1];
        const m3u8 = (dashHtml.match(/var m3u8 = '(.+)';/) || [])[1];
        if (!dash || !token || !m3u8) fail('UPSTREAM_CHANGED', '未解析到播放地址');
        const playUrl = dash + m3u8 + '?token=' + token;
        return {
          streams: [{
            url: playUrl,
            kind: 'media',
            format: 'hls',
            headers: headers(),
          }],
        };
      },
    },
  };
}
