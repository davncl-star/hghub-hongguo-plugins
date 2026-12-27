import { stableImageRef } from './_shared/cache.js';

export const meta = {
  id: 'zhenguojian.xlovecam',
  name: 'XloveCam',
  version: '0.6.22',
  protocol: 1,
  description: '公開直播間。',
  author: 'CoderL98/hghub-plugins (adapted)',
  kind: 'source',
  linkDomains: ['xlovecam.com', 'www.xlovecam.com'],
  timeouts: { read: 20, playback: 30 },
  homepage: 'https://www.xlovecam.com/en/',
};

const BASE = 'https://www.xlovecam.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const CATEGORY_PATH = /^\/en\/models\/[a-z0-9-]{1,100}\/$/;
const CHANNEL_ID = /^[A-Za-z0-9_-]{2,80}$/;

function fail(hg, code, message) { throw new hg.PluginError(code, message); }
function cancelled(hg, ctx) { if (ctx && ctx.signal && ctx.signal.aborted) fail(hg, 'CANCELLED', '操作已取消'); }
function str(value) { return String(value == null ? '' : value).trim(); }

function publicUrl(value, base) {
  const raw = str(value);
  if (!raw) return '';
  try {
    const url = new URL(raw, base);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return '';
    return url.href;
  } catch (e) { return ''; }
}

function logoRef(value) {
  const url = publicUrl(value, BASE);
  if (!url) return undefined;
  const stable = stableImageRef(url);
  if (!stable) return undefined;
  return { url: stable, headers: { Referer: BASE + '/en/' } };
}

function parseAppData(hg, html) {
  const match = String(html || '').match(/<script[^>]+id=["']app-data["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!match) fail(hg, 'UPSTREAM_CHANGED', '直播資料無效');
  try {
    const data = JSON.parse(match[1]);
    if (!data || typeof data !== 'object') fail(hg, 'UPSTREAM_CHANGED', '直播資料無效');
    return data;
  } catch (e) {
    if (e && e.code === 'UPSTREAM_CHANGED') throw e;
    fail(hg, 'UPSTREAM_CHANGED', '直播資料無效');
  }
}

async function fetchPage(hg, path, ctx) {
  cancelled(hg, ctx);
  const res = await hg.http.fetch({
    url: BASE + path,
    method: 'GET',
    headers: { 'User-Agent': UA, Referer: BASE + '/en/', Accept: 'text/html,application/xhtml+xml' },
    responseType: 'text',
    signal: ctx && ctx.signal,
    timeoutMs: 30000,
    maxBytes: 8 * 1024 * 1024,
    retry: 1,
    credentials: 'omit',
  });
  if (res.status === 404) fail(hg, 'NOT_FOUND', '直播間不存在');
  if (!res.ok) fail(hg, 'UPSTREAM_ERROR', '直播請求失敗（HTTP ' + res.status + '）');
  if (typeof res.data !== 'string' || !res.data) fail(hg, 'UPSTREAM_CHANGED', '直播資料無效');
  return parseAppData(hg, res.data);
}

function itemOf(row, groupId) {
  if (!row || typeof row !== 'object') return null;
  const id = str(row.nickname);
  if (!CHANNEL_ID.test(id) || !str(row.profileImg) || !str(row.hlsPlaylist) || row.showType !== 1) return null;
  const channel = { id, name: id, groupId };
  const logo = logoRef(row.profileImg);
  if (logo) channel.logo = logo;
  return channel;
}

async function getGroups(hg, params, ctx) {
  cancelled(hg, ctx);
  const data = await fetchPage(hg, '/en/', ctx);
  const groups = data.online && data.online.filter && data.online.filter.data;
  if (!Array.isArray(groups)) fail(hg, 'UPSTREAM_CHANGED', '直播資料無效');
  const out = [{ id: '/en/', label: '全部' }];
  const seen = new Set(['/en/']);
  for (const group of groups) {
    const title = str(group && group.title);
    const items = Array.isArray(group && group.itemList) ? group.itemList : [];
    for (const item of items) {
      const uri = str(item && item.uri);
      if (!CATEGORY_PATH.test(uri) || seen.has(uri)) continue;
      seen.add(uri);
      const label = str(item && item.title);
      out.push({ id: uri, label: title && label ? title + ' · ' + label : (label || uri) });
    }
  }
  return out;
}

function encodeForm(input) {
  const pairs = [];
  function add(prefix, value) {
    if (value && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) add(prefix ? prefix + '[' + key + ']' : key, child);
    } else if (value !== undefined) {
      pairs.push(encodeURIComponent(prefix) + '=' + encodeURIComponent(value == null ? '' : String(value)));
    }
  }
  for (const [key, value] of Object.entries(input)) add(key, value);
  return pairs.join('&');
}

async function listChannels(hg, params, ctx) {
  cancelled(hg, ctx);
  const path = params && params.groupId != null ? String(params.groupId) : '/en/';
  if (path !== '/en/' && !CATEGORY_PATH.test(path)) fail(hg, 'INVALID_ARGUMENT', '未知直播分組');
  let page = 1;
  let next = null;
  const rawCursor = params && params.cursor;
  if (rawCursor != null && rawCursor !== '') {
    let cursor;
    try { cursor = JSON.parse(String(rawCursor)); } catch (e) { fail(hg, 'INVALID_ARGUMENT', '直播分頁參數無效'); }
    if (!cursor || typeof cursor !== 'object' || cursor.path !== path || !Number.isInteger(cursor.page) || cursor.page < 2 ||
        !Number.isInteger(cursor.from) || cursor.from < 25 || cursor.from > 10000 || !Number.isInteger(cursor.time)) {
      fail(hg, 'INVALID_ARGUMENT', '直播分頁參數無效');
    }
    page = cursor.page;
    next = cursor;
  }
  const data = await fetchPage(hg, path, ctx);
  const online = data.online;
  let result = online && online.performerList;
  if (page > 1) {
    const token = data.Config && data.Config.csrfProtectionToken;
    if (typeof token !== 'string' || !token) fail(hg, 'UPSTREAM_CHANGED', '直播資料無效');
    const cursorData = { from: next.from, time: next.time, off: next.off == null ? null : next.off };
    const input = {
      config: {
        filter: (online && online.filter && online.filter.selected) || {},
        nickname: '',
        favorite: 0,
        recent: 0,
        vip: 0,
        sort: { id: (online && online.sort && online.sort.selected) || 35 },
      },
      offset: { from: next.from, length: 25 },
      origin: 'btn-more',
      stat: 0,
      data: cursorData,
      csrfProtectionToken: token,
    };
    cancelled(hg, ctx);
    const res = await hg.http.fetch({
      url: BASE + '/performerAction/onlineList/?x-req=' + page + '&x-off-s=' + next.from,
      method: 'POST',
      headers: {
        'User-Agent': UA,
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Requested-With': 'XMLHttpRequest',
        Accept: 'application/json',
        Referer: BASE + '/en/',
      },
      body: encodeForm(input),
      responseType: 'text',
      signal: ctx && ctx.signal,
      timeoutMs: 30000,
      maxBytes: 8 * 1024 * 1024,
      retry: 1,
      credentials: 'omit',
    });
    if (!res.ok) fail(hg, 'UPSTREAM_ERROR', '直播列表請求失敗（HTTP ' + res.status + '）');
    let body = res.data;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch (e) { fail(hg, 'UPSTREAM_CHANGED', '直播資料無效'); }
    }
    if (!body || typeof body !== 'object') fail(hg, 'UPSTREAM_CHANGED', '直播資料無效');
    result = body.content;
  }
  if (!result || !Array.isArray(result.performerList)) fail(hg, 'UPSTREAM_CHANGED', '直播資料無效');
  const items = [];
  for (const row of result.performerList) {
    const item = itemOf(row, path);
    if (item) items.push(item);
  }
  const nextQuery = result.nextQuery;
  const hasNext = result.moreItemAvailable === true && nextQuery && Number.isInteger(nextQuery.from) && Number.isInteger(nextQuery.time);
  const cursor = hasNext
    ? JSON.stringify({ page: page + 1, path, from: nextQuery.from, time: nextQuery.time, off: nextQuery.off == null ? null : nextQuery.off })
    : null;
  return { items, next: cursor };
}

function performer(data, id) {
  const p = (data.chat && data.chat.performerInfo && data.chat.performerInfo.performer) ||
    (data.bioPageData && data.bioPageData.performer);
  if (!p || String(p.nickname || '').toLowerCase() !== id.toLowerCase()) return null;
  const stream = p.liveStreamInfo || p.streamInfo || {};
  return {
    nickname: p.nickname,
    profileImg: p.profileImg || stream.profileImg,
    hlsPlaylist: stream.hlsPlaylist || p.hlsPlaylistFree,
    rating: stream.rating,
    showType: stream.showType != null ? stream.showType : p.showType,
    online: p.online != null ? p.online : p.isOnline,
  };
}

async function resolve(hg, params, ctx) {
  cancelled(hg, ctx);
  const id = str(params && params.channelId);
  if (!CHANNEL_ID.test(id)) fail(hg, 'INVALID_ARGUMENT', '直播間 ID 無效');
  const data = await fetchPage(hg, '/en/model/' + encodeURIComponent(id.toLowerCase()) + '/', ctx);
  const info = performer(data, id);
  if (!info) fail(hg, 'NOT_FOUND', '直播間不存在');
  if (info.showType !== 1 || !(info.online === 1 || info.online === true)) fail(hg, 'CONTENT_LOCKED', '直播間不存在或已下線');
  const url = publicUrl(info.hlsPlaylist, BASE);
  if (!url) fail(hg, 'CONTENT_LOCKED', '直播間暫無可用播放位址');
  return {
    streams: [{
      url,
      kind: 'media',
      format: 'hls',
      live: true,
      label: '直播',
      headers: { Referer: BASE + '/en/' },
    }],
  };
}

export default function (hg) {
  return {
    live: {
      getGroups(params, ctx) { return getGroups(hg, params, ctx); },
      listChannels(params, ctx) { return listChannels(hg, params, ctx); },
      resolve(params, ctx) { return resolve(hg, params, ctx); },
    },
  };
}
