export const meta = {
  id: 'zhenguojian.agedm',
  name: 'AGE動漫',
  version: '0.6.22',
  protocol: 1,
  kind: 'source',
  description: 'AGE 動漫番劇來源（測試站源）',
  homepage: 'https://m.agedm.io/',
  defaultHeaders: { Referer: 'https://m.agedm.io/' },
  timeouts: { read: 20, playback: 20 }
};

const SITE = 'https://m.agedm.io';
const API = 'https://api.agedm.io/v2/';
const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
const COVER_PREFIX = 'https://gimg2.baidu.com/gimg/app=2001&n=0&g=0n&fmt=jpeg&src=https%3A%2F%2Fcdn.aqdstatic.com%3A966%2Fage%2Fcovers%2F';
const CATEGORIES = [
  { id: 'catalog', label: '目录' },
  { id: 'update', label: '一周更新' },
  { id: 'rank', label: '排行榜' }
];
const RANK_LABELS = ['周榜', '月榜', '总榜'];
const RANK_IDS = ['week', 'month', 'all'];

function object(value) { return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
function list(value) { return Array.isArray(value) ? value : []; }
function text(value) { return value == null ? '' : String(value).trim(); }
function firstText(...values) { for (const value of values) { const out = text(value); if (out) return out; } return ''; }
function integer(value) { const n = Number(value); return Number.isSafeInteger(n) && n > 0 ? n : 0; }
function episodeNumber(title, fallback) {
  const match = /第\s*(\d+)\s*[集話话期]/i.exec(text(title));
  if (!match) return fallback;
  const number = Number(match[1]);
  return Number.isSafeInteger(number) && number >= 0 ? number : fallback;
}
function numericID(value) { const raw = text(value); return /^[0-9]{1,32}$/.test(raw) && integer(raw) > 0; }
function pluginError(hg, code, message, options) { throw new hg.PluginError(code, message, options); }
function cancelled(hg, ctx) { if (ctx.signal.aborted) pluginError(hg, 'CANCELLED', '操作已取消'); }
function truncate(value, limit) { const chars = [...text(value)]; return chars.length > limit ? chars.slice(0, limit).join('') : chars.join(''); }

function coverURL(value) {
  const raw = text(value);
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  return SITE + (raw.startsWith('/') ? '' : '/') + raw;
}
function mapDrama(row) {
  const data = object(row);
  const id = firstText(data.id, data.AID);
  const title = firstText(data.name, data.Title);
  if (!numericID(id) || !title) return null;
  const tags = [];
  for (const tag of [...list(data.tags_arr), ...list(data.tags)]) {
    const name = truncate(tag, 48);
    if (name && !tags.includes(name)) tags.push(name);
  }
  if (typeof data.tags === 'string') for (const tag of data.tags.split(/[\s,，]+/)) {
    const name = truncate(tag, 48);
    if (name && !tags.includes(name)) tags.push(name);
  }
  const item = {
    id: 'agedm:' + id,
    title: truncate(title, 256),
    type: 'anime',
    description: truncate(firstText(data.intro, data.intro_clean, data.plot), 12000),
    tags,
    category: firstText(data.type, data.plot) || '動漫'
  };
  const cover = coverURL(firstText(data.cover, data.PicSmall, COVER_PREFIX + encodeURIComponent(id) + '.jpg'));
  if (cover) item.cover = { url: cover, headers: { Referer: SITE + '/' } };
  if (data.status) item.status = /完结/.test(text(data.status)) ? 'finished' : 'ongoing';
  const year = integer(firstText(data.year));
  if (year >= 1900 && year <= 2200) item.year = year;
  const rank = integer(data.NO);
  const badge = firstText(rank ? 'TOP' + rank : '', data.type, data.NewTitle);
  if (badge) item.badge = truncate(badge, 8);
  const episodeCount = integer(firstText(data.episode_cnt, data.totalEpisodeNum));
  if (episodeCount) item.episodeCount = episodeCount;
  return item;
}

export default function createPlugin(hg) {
  async function api(route, ctx) {
    cancelled(hg, ctx);
    const response = await hg.http.fetch({
      url: API + route,
      headers: { 'User-Agent': UA, Accept: 'application/json, text/plain, */*', 'Accept-Language': 'zh-CN,zh;q=0.9', Referer: SITE + '/', Origin: SITE },
      responseType: 'text', signal: ctx.signal, timeoutMs: 20000, maxBytes: 8 * 1024 * 1024, retry: 1,
      credentials: 'omit', cache: { ttlSec: 300, staleIfErrorSec: 86400 }
    });
    if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', 'AGE 介面暫時不可用', { retryable: response.status >= 500, details: { status: response.status } });
    let data;
    try { data = JSON.parse(text(response.data)); }
    catch { pluginError(hg, 'UPSTREAM_CHANGED', 'AGE 介面沒有回傳合法 JSON'); }
    const code = firstText(data?.code);
    if (code && code !== '200') pluginError(hg, 'UPSTREAM_ERROR', 'AGE 介面拒絕了請求', { details: { code, message: firstText(data?.message) } });
    return data;
  }

  function mappedRows(rows, label) {
    if (!rows.length) pluginError(hg, 'UPSTREAM_CHANGED', 'AGE ' + label + '為空');
    const items = [], seen = new Set();
    for (const row of rows) {
      const item = mapDrama(row);
      if (!item) pluginError(hg, 'UPSTREAM_CHANGED', 'AGE ' + label + '包含無效劇集');
      if (seen.has(item.id)) pluginError(hg, 'UPSTREAM_CHANGED', 'AGE ' + label + '包含重複劇集');
      seen.add(item.id); items.push(item);
    }
    return items;
  }

  async function catalogPage(page, ctx) {
    const data = await api('catalog?page=' + page, ctx);
    const items = mappedRows(list(data.videos), '目錄');
    const total = integer(data.total);
    return { items, hasMore: total > 0 ? page * 10 < total : items.length >= 10 };
  }

  async function updatePage(page, ctx) {
    const data = await api('update?page=' + page, ctx);
    const items = mappedRows(list(data.videos), '更新');
    const total = integer(data.total);
    return { items, hasMore: total > 0 ? page * 24 < total : items.length >= 24 };
  }

  async function rankData(ctx) {
    const data = await api('rank', ctx);
    const groups = list(data.rank);
    if (groups.length < 3) pluginError(hg, 'UPSTREAM_CHANGED', 'AGE 排行榜格式無效');
    return RANK_LABELS.map((label, index) => mappedRows(list(groups[index]), '排行榜'));
  }

  async function detail(seriesID, ctx) {
    const data = await api('detail/' + encodeURIComponent(seriesID), ctx);
    const row = object(data.video);
    const item = mapDrama(row);
    if (!item || item.id !== 'agedm:' + seriesID) pluginError(hg, 'UPSTREAM_CHANGED', 'AGE 詳情與請求劇集不符');
    const vip = text(data.player_vip).split(',').filter(Boolean);
    // playlists 以線路為 key，同一集會在每條線路各出現一次；用集數當唯一鍵合併，
    // 否則 6 條線路各 12 集會被算成 60 集。id 沿用首條提供該集的線路，向後相容舊進度。
    const byNumber = new Map();
    for (const [line, pairs] of Object.entries(object(row.playlists))) {
      for (let index = 0; index < list(pairs).length; index++) {
        const pair = list(pairs)[index];
        const title = firstText(list(pair)[0]) || '第 ' + (index + 1) + ' 集';
        const number = episodeNumber(title, index + 1);
        if (!byNumber.has(number)) byNumber.set(number, { number, title: truncate(title, 256), line, vip: vip.includes(line) });
      }
    }
    const episodes = [...byNumber.values()].sort((a, b) => a.number - b.number).map(entry => ({
      id: 'agedm:' + seriesID + ':' + entry.line + ':' + entry.number,
      index: entry.number,
      episodeNumber: entry.number,
      title: entry.title,
      label: entry.title,
      serverId: entry.line,
      vip: entry.vip
    }));
    if (!episodes.length) pluginError(hg, 'UPSTREAM_CHANGED', 'AGE 詳情沒有分集');
    return { ...item, episodeCount: episodes.length, playlists: [{ id: 'main', episodes }] };
  }

  function parseEpisode(id) {
    const parts = text(id).split(':');
    return parts.length === 4 && parts[0] === 'agedm' && numericID(parts[1]) ? { seriesID: parts[1], line: parts[2], index: integer(parts[3]) } : null;
  }

  async function playerVurl(encoded, ctx) {
    const response = await hg.http.fetch({
      url: 'https://m3u8.wuzhoupai.com:8443/?url=' + encoded,
      headers: { 'User-Agent': UA, Referer: SITE + '/' },
      responseType: 'text', signal: ctx.signal, timeoutMs: 20000, maxBytes: 2 * 1024 * 1024, retry: 1,
      credentials: 'omit', cache: { ttlSec: 300, staleIfErrorSec: 86400 }
    });
    if (!response.ok) return '';
    const match = /var Vurl\s*=\s*'([^']*)'/.exec(text(response.data));
    return match ? firstText(match[1]) : '';
  }

  function positionOf(entries, number) {
    for (let index = 0; index < entries.length; index++) {
      const pair = list(entries[index]);
      if (episodeNumber(firstText(pair[0]), index + 1) === number) return index;
    }
    return -1;
  }

  async function playback(parsed, ctx) {
    const data = await api('detail/' + encodeURIComponent(parsed.seriesID), ctx);
    const playlists = object(object(data.video).playlists);
    const base = firstText(object(data.player_jx).zj, object(data.player_jx).vip);
    if (!/^https?:\/\//i.test(base)) pluginError(hg, 'UPSTREAM_CHANGED', 'AGE 播放器線路無效');
    // 各線路的陣列位置可能不同（例如只有 8 集），用集數重新定位而不是直接用 index-1。
    const positions = new Map();
    for (const [line, pairs] of Object.entries(playlists)) {
      const position = positionOf(list(pairs), parsed.index);
      if (position >= 0) positions.set(line, position);
    }
    const primaryLine = positions.has(parsed.line) ? parsed.line : [...positions.keys()][0];
    if (!primaryLine) pluginError(hg, 'UPSTREAM_CHANGED', 'AGE 找不到指定分集');
    const lines = [primaryLine, ...Object.keys(playlists).filter(line => line !== primaryLine && positions.has(line))];
    const servers = [], errors = [];
    for (const line of lines) {
      const position = positions.get(line);
      if (position === undefined) continue;
      const encoded = firstText(list(list(playlists[line])[position])[1]);
      if (!encoded) continue;
      let vurl = '';
      try { vurl = await playerVurl(encoded, ctx); }
      catch (error) { errors.push(line + ':' + (error?.message || 'HTTP error')); continue; }
      if (/^https?:\/\//i.test(vurl) && /\.m3u8(?:[?#]|$)/i.test(vurl)) {
        return {
          streams: [{ url: vurl, format: 'hls', serverId: line, headers: { Referer: SITE + '/', 'User-Agent': UA } }],
          servers: servers.concat([{ id: line, label: line }]),
          note: 'AGE 播放器解析出的原生 HLS 流'
        };
      }
      servers.push({ id: line, label: line });
    }
    const position = positions.get(primaryLine);
    if (position === undefined) pluginError(hg, 'UPSTREAM_CHANGED', 'AGE 找不到指定分集');
    const playerURL = base + firstText(list(list(playlists[primaryLine])[position])[1]);
    return {
      streams: [{ url: playerURL, format: 'progressive', serverId: primaryLine, external: { app: 'browser', mime: 'text/html' } }],
      servers,
      note: errors.length ? '此源播放器需外部瀏覽器：' + errors.slice(0, 2).join('; ') : '此源為第三方 iframe 雲播放器，播放需在瀏覽器／WebView 中完成'
    };
  }

  return {
    home: {
      async getSections(params, ctx) {
        const section = (id, title, items) => ({ id, title, layout: 'row', imageAspect: 'portrait', items });
        const tasks = [
          catalogPage(1, ctx).then(result => [section('catalog', '目录', result.items)]),
          updatePage(1, ctx).then(result => [section('update', '一周更新', result.items)]),
          rankData(ctx).then(groups => groups.map((items, index) => section('rank-' + RANK_IDS[index], '排行榜 · ' + RANK_LABELS[index], items)))
        ];
        const settled = await Promise.allSettled(tasks);
        const sections = settled.flatMap(entry => entry.status === 'fulfilled' ? entry.value : []);
        if (!sections.length) throw settled.find(entry => entry.status === 'rejected').reason;
        return { items: sections, next: null };
      }
    },
    catalog: {
      getCategories() { return CATEGORIES.map(entry => ({ id: entry.id, label: entry.label })); },
      async list({ categoryId, cursor }, ctx) {
        const entry = CATEGORIES.find(item => item.id === categoryId) || CATEGORIES[0];
        let state = {};
        if (cursor) { try { state = JSON.parse(cursor); } catch { pluginError(hg, 'INVALID_ARGUMENT', '分頁游標無效'); } }
        const page = integer(state.page) || 1;
        if (entry.id === 'rank') {
          if (page > 1) return { items: [], next: null, total: 0 };
          const groups = await rankData(ctx);
          return { items: groups[0], next: null, total: groups[0].length };
        }
        const result = entry.id === 'update' ? await updatePage(page, ctx) : await catalogPage(page, ctx);
        return { items: result.items, next: result.hasMore ? JSON.stringify({ page: page + 1, categoryId: entry.id }) : null, total: result.items.length };
      }
    },
    search: {
      async search({ query }, ctx) {
        const keyword = truncate(query, 80);
        if (!keyword) return { items: [], next: null };
        const data = await api('search?query=' + encodeURIComponent(keyword), ctx);
        const items = list(object(data.data).videos).map(mapDrama).filter(Boolean);
        return { items, next: null, total: integer(object(data.data).total) || items.length };
      }
    },
    media: {
      async getDetail({ id }, ctx) {
        const seriesID = text(id).startsWith('agedm:') ? text(id).slice(6) : text(id);
        if (!numericID(seriesID)) pluginError(hg, 'INVALID_ARGUMENT', 'AGE 劇集 ID 無效');
        return detail(seriesID, ctx);
      },
      async resolvePlayback({ episodeId }, ctx) {
        const parsed = parseEpisode(episodeId);
        if (!parsed) pluginError(hg, 'INVALID_ARGUMENT', 'AGE 分集 ID 無效');
        return playback(parsed, ctx);
      },
      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (parsed.hostname !== 'm.agedm.io' && parsed.hostname !== 'www.agedm.io' && parsed.hostname !== 'agedm.io') return null;
          const match = /^\/detail\/([0-9]{1,32})$/.exec(parsed.pathname);
          return match ? { mediaId: 'agedm:' + match[1] } : null;
        } catch { return null; }
      }
    }
  };
}
