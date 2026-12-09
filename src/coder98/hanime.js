export const meta = {
  id: 'zhenguojian.hanime',
  name: 'Hanime1',
  version: '0.6.18',
  protocol: 1,
  description: 'Hanime1：分类、搜索、详情与直链播放。',
  author: 'CoderL98/hghub-plugins (adapted)',
  kind: 'source',
  mature: true,
  linkDomains: ['hanimeone.me', 'hanime1.me', 'hanime1.com', 'www.hanime1.com'],
  defaultHeaders: {
    Referer: 'https://hanimeone.me/',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  },
  timeouts: { read: 20, playback: 30 },
  homepage: 'https://github.com/CoderL98/hghub-plugins',
};

// hanime1.me 與 hanime1.com 已被 Cloudflare 403，hanimeone.me 是同一站的可訪問鏡像。
const SITE = 'https://hanimeone.me';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

export default function (hg) {
  // 舊線路（hanime1.me / hanime1.com / 鏡像自身）一律歸一到可訪問鏡像。
  function mirrorUrl(url) {
    return String(url || '').replace(/^https?:\/\/(?:www\.)?(?:hanime1\.(?:me|com)|hanimeone\.me)(?=\/|$)/i, SITE);
  }

  function origin() {
    const cur = hg.endpoint && hg.endpoint.current;
    const url = cur && typeof cur.url === 'string' && cur.url ? cur.url.replace(/\/$/, '') : SITE;
    return mirrorUrl(url);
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
    if (/^https?:\/\//i.test(href)) return mirrorUrl(href);
    if (href.startsWith('//')) return mirrorUrl('https:' + href);
    const o = origin();
    return mirrorUrl(href.startsWith('/') ? o + href : o + '/' + href);
  }

  function pageOf(cursor) {
    const n = parseInt(cursor || '1', 10);
    return Number.isFinite(n) && n > 0 ? n : 1;
  }

  function parseCards(html) {
    const doc = hg.html.parse(html);
    const items = [];
    // 目前模板的真實卡片：.video-item-container > .horizontal-card > a.video-link。
    const nodes = doc.select('.video-item-container');
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      const a = el.first('a.video-link') || el.first('.horizontal-card a') || el.first('a');
      const href = a && a.attr('href');
      const title = (el.first('.title') && el.first('.title').text()) || el.attr('title') || (a && a.attr('title')) || (a && a.text());
      if (!href || !title || href.indexOf('/watch') < 0) continue;
      const img = el.first('img.main-thumb') || el.first('img');
      const cover = img && (img.attr('src') || img.attr('data-src'));
      const item = { id: absUrl(href), title: title.trim(), type: 'anime' };
      if (cover) item.cover = absUrl(cover);
      const dur = el.first('.duration');
      if (dur) {
        const note = dur.text().trim();
        if (note) item.badge = note.slice(0, 8);
      }
      items.push(item);
    }
    // 搜尋／分類頁是另一種模板：<a href="/watch?v=…"> 內含 .home-rows-videos-title 與 img。
    if (!items.length) {
      const seen = {};
      const anchors = doc.select('a');
      for (let i = 0; i < anchors.length; i++) {
        const a = anchors[i];
        const href = a.attr('href');
        if (!href || href.indexOf('/watch?v=') < 0) continue;
        const id = absUrl(href);
        if (seen[id]) continue;
        const titleEl = a.first('.home-rows-videos-title');
        const title = ((titleEl && titleEl.text()) || a.attr('title') || '').trim();
        if (!title) continue;
        const img = a.first('img');
        const cover = img && (img.attr('src') || img.attr('data-src'));
        const item = { id, title, type: 'anime' };
        if (cover) item.cover = absUrl(cover);
        seen[id] = true;
        items.push(item);
      }
    }
    return items;
  }

  // 01:11 已验证 https://hanime1.com/ 回 200，真 nav 含「泡麵番」等分类。
  const FALLBACK_TABS = [
    { id: '/search?genre=%E8%A3%9D%E7%95%AA', label: '裏番' },
    { id: '/search?genre=%E6%B3%A1%E9%BA%BB%E7%95%AA', label: '泡麵番' },
    { id: '/search?genre=Motion%20Anime', label: 'Motion Anime' },
    { id: '/search?genre=3DCG', label: '3DCG' },
    { id: '/search?genre=2.5D', label: '2.5D' },
    { id: '/search?genre=2D%E5%8B%95%E7%95%AB', label: '2D動畫' },
    { id: '/search?genre=AI%E7%94%9F%E6%88%90', label: 'AI生成' },
    { id: '/search?genre=MMD', label: 'MMD' },
    { id: '/search?genre=Cosplay', label: 'Cosplay' },
  ];

  async function loadTabs(ctx) {
    let html;
    try {
      html = await fetchHtml(origin() + '/', ctx);
    } catch (error) {
      // 上游 Cloudflare 403/5xx 時仍提供可用的分類入口；列表請求會如實上報錯誤。
      return FALLBACK_TABS.map((tab) => ({ id: absUrl(tab.id), label: tab.label }));
    }
    const doc = hg.html.parse(html);
    const selectors = ['#main-nav-home > a.nav-item', 'nav a.nav-item', '#main-nav a', 'header nav a'];
    let links = [];
    for (const selector of selectors) {
      links = doc.select(selector);
      if (links.length) break;
    }
    const items = [];
    for (let i = 0; i < links.length; i++) {
      const name = links[i].text().trim();
      const href = links[i].attr('href');
      if (!name || !href) continue;
      if (name.indexOf('新番預告') >= 0 || name.indexOf('H漫畫') >= 0) continue;
      const id = absUrl(href);
      if (items.some((item) => item.id === id)) continue;
      items.push({ id, label: name });
    }
    if (!items.length) return FALLBACK_TABS.map((tab) => ({ id: absUrl(tab.id), label: tab.label }));
    return items;
  }

  function guessFormat(url) {
    if (/\.m3u8(\?|$)/i.test(url)) return 'hls';
    return 'progressive';
  }

  return {
    endpoints: { list() { return [{ id: 'main', label: '主站', url: SITE }]; } },

    home: {
      async getSections(params, ctx) {
        const html = await fetchHtml(origin() + '/', ctx);
        return { items: [{ id: 'latest', title: '最新', layout: 'grid', items: parseCards(html).slice(0, 40) }], next: null };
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
        if (page > 1) url += (url.indexOf('?') >= 0 ? '&' : '?') + 'page=' + page;
        const html = await fetchHtml(url, ctx);
        const items = parseCards(html);
        return { items, next: items.length ? String(page + 1) : null };
      },
    },

    search: {
      async search(params, ctx) {
        const q = params && params.query ? String(params.query).trim() : '';
        if (!q) return { items: [], next: null };
        const page = pageOf(params && params.cursor);
        const html = await fetchHtml(origin() + '/search?query=' + encodeURIComponent(q) + '&page=' + page, ctx);
        const items = parseCards(html);
        return { items, next: items.length ? String(page + 1) : null };
      },
    },

    media: {
      async getDetail(params, ctx) {
        const id = params && params.id;
        if (!id) fail('INVALID_ARGUMENT', '缺少作品 ID');
        const html = await fetchHtml(absUrl(id), ctx);
        const doc = hg.html.parse(html);
        const titleEl = doc.first('h3') || doc.first('h1') || doc.first('.video-description-panel h3');
        const title = titleEl ? titleEl.text().trim() : String(id);
        const img = doc.first('video') || doc.first('.video-player img');
        const cover = img && (img.attr('poster') || img.attr('src'));
        const detail = {
          id: absUrl(id),
          title,
          type: 'anime',
          playlists: [{
            id: 'main',
            label: '默认',
            episodes: [{ id: absUrl(id), index: 1, episodeNumber: 1, label: '播放' }],
          }],
        };
        if (cover) detail.cover = absUrl(cover);
        return detail;
      },

      async resolvePlayback(params, ctx) {
        const episodeId = params && params.episodeId;
        if (!episodeId) fail('INVALID_ARGUMENT', '缺少分集 ID');
        const html = await fetchHtml(absUrl(episodeId), ctx);
        // 鏡像播放頁用 plyr 的 <source src="…mp4" size="720">；舊模板給 contentUrl。
        const sources = [];
        const tagRe = /<source\b[^>]*>/gi;
        let tag;
        while ((tag = tagRe.exec(html))) {
          const src = (tag[0].match(/\bsrc="([^"]+)"/) || [])[1];
          if (!src) continue;
          const size = parseInt((tag[0].match(/\bsize="(\d+)"/) || [])[1] || '0', 10) || 0;
          sources.push({ url: src, size });
        }
        sources.sort((a, b) => b.size - a.size);
        const legacy = html.match(/contentUrl"\s*:\s*"(.*?)"/);
        const address = (sources[0] && sources[0].url) || (legacy && legacy[1]) || '';
        if (!address) fail('UPSTREAM_CHANGED', '未解析到播放地址');
        return {
          streams: [{
            url: address,
            kind: 'media',
            format: guessFormat(address),
            headers: headers(),
          }],
        };
      },
    },
  };
}
