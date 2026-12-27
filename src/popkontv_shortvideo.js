export const meta = {
  id: 'zhenguojian.popkontvshortvideo',
  name: 'PopkonTV 短视频',
  version: '0.6.22',
  protocol: 1,
  description: '韓國主播、偶像、直播精華短片，CLIP 熱門與最新排行。',
  author: 'CoderL98/hghub-plugins (adapted)',
  kind: 'source',
  linkDomains: ['popkontv.com', 'www.popkontv.com'],
  timeouts: { read: 20, playback: 30 },
  homepage: 'https://www.popkontv.com/clip',
};

const BASE = 'https://www.popkontv.com';
const API = BASE + '/api/proxy/vod/v1';
const UA = 'Mozilla/5.0 (Linux; Android 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/117.0.0.0 Mobile Safari/537.36';
const PAGE_SIZE = 20;
const FEEDS = [
  { key: 'popular', label: '熱門', sortType: 2 },
  { key: 'latest', label: '最新', sortType: 4 },
  { key: 'views', label: '觀看最多', sortType: 1 },
];

export default function (hg) {
  function fail(code, message, extra) {
    throw new hg.PluginError(code, message, extra);
  }

  function pageOf(cursor) {
    const n = parseInt(cursor || '1', 10);
    return Number.isFinite(n) && n > 0 ? n : 1;
  }

  function findFeed(key) {
    for (let i = 0; i < FEEDS.length; i++) if (FEEDS[i].key === key) return FEEDS[i];
    return null;
  }

  function encURL(value) {
    if (!value) return '';
    let u;
    try { u = new URL(String(value)); } catch (e) { return ''; }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    // 檔名含韓文與空格，交給 URL 正規化編碼；主機由站方 CDN 提供，不限定固定網域。
    return u.href;
  }

  function tagsOf(v) {
    if (Array.isArray(v)) {
      return v.filter(function (x) { return typeof x === 'string'; }).map(function (x) { return x.trim(); }).filter(Boolean);
    }
    return [];
  }

  function itemOf(row) {
    if (!row || typeof row !== 'object') return null;
    const id = String(row.idx || '').trim();
    const title = String(row.vodTitle || '').trim();
    if (!/^[1-9]\d{0,8}$/.test(id) || !title) return null;
    const item = { id: id, title: title, type: 'short' };
    const cover = encURL(row.thumbnailUrl);
    if (cover) item.cover = cover;
    const tags = tagsOf(row.hashTags);
    if (tags.length) item.tags = tags;
    const views = Number(row.viewCnt);
    if (Number.isFinite(views) && views > 0) item.stats = { plays: views };
    item.entryEpisodeId = id;
    return item;
  }

  async function api(path, body, ctx, label) {
    const res = await hg.http.fetch({
      url: API + path,
      method: 'POST',
      headers: { 'User-Agent': UA, 'Content-Type': 'application/json', Origin: BASE, Referer: BASE + '/' },
      body: JSON.stringify(Object.assign({ partnerCode: 'P-00001', signId: '' }, body)),
      timeoutMs: 15000,
      retry: 1,
      signal: ctx && ctx.signal,
      credentials: 'omit',
      cache: { ttlSec: path === '/detail' ? 60 : 300, staleIfErrorSec: path === '/detail' ? 0 : 86400 },
    });
    if (!res.ok) fail('UPSTREAM_ERROR', (label || '請求') + '暫時不可用（HTTP ' + res.status + '）');
    let data = res.data;
    if (typeof data === 'string') {
      try { data = JSON.parse(data); } catch (e) { fail('UPSTREAM_CHANGED', (label || '請求') + '返回資料無效'); }
    }
    if (!data || typeof data !== 'object') fail('UPSTREAM_CHANGED', (label || '請求') + '返回資料無效');
    if (data.statusCd !== 'S2000') fail('UPSTREAM_CHANGED', (label || '請求') + '返回資料無效');
    if (!data.data || typeof data.data !== 'object') fail('UPSTREAM_CHANGED', (label || '請求') + '返回資料無效');
    return data.data;
  }

  async function listClip(feed, page, ctx) {
    const data = await api('/list', {
      category: 1, groupCode: 20, pageNum: page, pageSize: PAGE_SIZE, sortType: feed.sortType,
    }, ctx, '列表');
    if (!Array.isArray(data.vodList)) fail('UPSTREAM_CHANGED', '列表返回結構已變化');
    const total = Number(data.totalCnt);
    if (!Number.isFinite(total) || total < 0) fail('UPSTREAM_CHANGED', '列表返回結構已變化');
    const items = [];
    for (let i = 0; i < data.vodList.length; i++) {
      const it = itemOf(data.vodList[i]);
      if (it) items.push(it);
    }
    const next = data.vodList.length && page * PAGE_SIZE < total ? String(page + 1) : null;
    return { items: items, next: next };
  }

  async function metadata(id, ctx) {
    if (!/^[1-9]\d{0,8}$/.test(id)) fail('INVALID_ARGUMENT', '影片 ID 無效');
    const data = await api('/detail', { idx: Number(id) }, ctx, '詳情');
    if (String(data.pk_code) !== id || !data.vodTitle) fail('NOT_FOUND', '影片不存在');
    return data;
  }

  function playbackOf(d) {
    let raw = String(d.vodAddress || '').trim();
    if (raw.indexOf('//') === 0) raw = 'https:' + raw;
    let u;
    try { u = new URL(raw, BASE); } catch (e) { fail('UPSTREAM_CHANGED', '影片位址無效'); }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') fail('UPSTREAM_CHANGED', '影片位址無效');
    if (!/\.(mp4|m4v|mov|webm)$/i.test(u.pathname)) fail('UPSTREAM_CHANGED', '影片位址格式不支援');
    return {
      streams: [{
        url: u.href,
        kind: 'media',
        format: 'progressive',
        label: '原畫',
        headers: { Referer: BASE + '/', 'User-Agent': UA },
      }],
    };
  }

  return {
    endpoints: { list() { return [{ id: 'main', label: '主站', url: BASE + '/' }]; } },

    home: {
      async getSections(params, ctx) {
        const sections = [];
        for (let i = 0; i < FEEDS.length; i++) {
          const feed = FEEDS[i];
          const page = await listClip(feed, 1, ctx);
          if (page.items.length) {
            sections.push({ id: feed.key, title: feed.label, layout: 'grid', imageAspect: 'portrait', items: page.items.slice(0, 12) });
          }
        }
        return { items: sections, next: null };
      },
      async listSection(params, ctx) {
        const feed = findFeed(params && params.sectionId);
        if (!feed) fail('INVALID_ARGUMENT', '未知分區');
        return listClip(feed, pageOf(params && params.cursor), ctx);
      },
    },

    catalog: {
      async getCategories() {
        return FEEDS.map(function (f) { return { id: f.key, label: f.label }; });
      },
      async list(params, ctx) {
        const feed = findFeed(params && params.categoryId) || FEEDS[0];
        return listClip(feed, pageOf(params && params.cursor), ctx);
      },
    },

    media: {
      async getDetail(params, ctx) {
        const id = String((params && params.id) || '');
        const d = await metadata(id, ctx);
        const item = {
          id: id,
          title: String(d.vodTitle),
          type: 'short',
          playlists: [{ id: 'main', label: '預設', episodes: [{ id: id, index: 1, episodeNumber: 1, label: '播放', title: String(d.vodTitle) }] }],
        };
        const cover = encURL(d.vodPoster || d.thumbnailUrl);
        if (cover) item.cover = cover;
        const desc = String(d.contentTxt || '').trim();
        if (desc) item.description = desc;
        const tags = tagsOf(d.hashTags);
        if (tags.length) item.tags = tags;
        const nick = String(d.nickName || '').trim();
        if (nick) item.author = { id: String(d.cast_signid || nick), name: nick };
        const views = Number(d.viewCnt);
        if (Number.isFinite(views) && views > 0) item.stats = { plays: views };
        return item;
      },

      async resolvePlayback(params, ctx) {
        const id = String((params && params.episodeId) || (params && params.id) || '');
        if (!id) fail('INVALID_ARGUMENT', '缺少影片 ID');
        const d = await metadata(id, ctx);
        return playbackOf(d);
      },
    },
  };
}