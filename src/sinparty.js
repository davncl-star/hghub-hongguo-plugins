import { stableImageRef } from './_shared/cache.js';

export const meta = {
  id: 'zhenguojian.sinparty',
  name: 'SinParty',
  version: '0.6.22',
  protocol: 1,
  description: '自營公開直播間。',
  author: 'CoderL98/hghub-plugins (adapted)',
  kind: 'source',
  linkDomains: ['sinparty.com', 'api.sinparty.com'],
  timeouts: { read: 20, playback: 30 },
  homepage: 'https://sinparty.com/',
};

const BASE = 'https://sinparty.com';
const API = 'https://api.sinparty.com/v2/web/live-cams/web-rtc';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const GROUPS = [{ id: 'popular', label: '熱門' }];
const CHANNEL_ID = /^user[0-9a-f]{8,64}$/;

function fail(hg, code, message) { throw new hg.PluginError(code, message); }
function cancelled(hg, ctx) { if (ctx && ctx.signal && ctx.signal.aborted) fail(hg, 'CANCELLED', '操作已取消'); }
function str(value) { return String(value == null ? '' : value).trim(); }

function pageOf(hg, cursor) {
  const raw = cursor == null || cursor === '' ? '1' : String(cursor);
  if (!/^[1-9]\d{0,5}$/.test(raw)) fail(hg, 'INVALID_ARGUMENT', '分頁游標無效');
  return Number(raw);
}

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
  return { url: stable, headers: { Referer: BASE + '/' } };
}

async function apiGet(hg, path, ctx, label) {
  cancelled(hg, ctx);
  const res = await hg.http.fetch({
    url: API + path,
    method: 'GET',
    headers: { 'User-Agent': UA, Referer: BASE + '/', Origin: BASE, Accept: 'application/json' },
    responseType: 'text',
    signal: ctx && ctx.signal,
    timeoutMs: 30000,
    maxBytes: 8 * 1024 * 1024,
    retry: 1,
    credentials: 'omit',
  });
  if (res.status === 404) fail(hg, 'NOT_FOUND', '直播間不存在');
  if (!res.ok) fail(hg, 'UPSTREAM_ERROR', label + '失敗（HTTP ' + res.status + '）');
  let body = res.data;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { fail(hg, 'UPSTREAM_CHANGED', label + '資料無效'); }
  }
  const data = body && typeof body === 'object' ? body.data : null;
  if (!data || typeof data !== 'object') fail(hg, 'UPSTREAM_CHANGED', label + '資料無效');
  return data;
}

function itemOf(row, groupId) {
  if (!row || typeof row !== 'object') return null;
  const id = str(row.creator_user_hash);
  if (!CHANNEL_ID.test(id) || !row.model_hash || !row.slug || (row.live_status !== true && row.isLive !== true) ||
      row.type !== 'public' || !str(row.thumbnail_url)) return null;
  const channel = { id, name: str(row.title || row.slug), groupId };
  const logo = logoRef(row.thumbnail_url);
  if (logo) channel.logo = logo;
  return channel;
}

async function verified(hg, item, ctx) {
  let room;
  try {
    room = await apiGet(hg, '/' + encodeURIComponent(item.id), ctx, '直播間');
  } catch (e) {
    if (e && (e.code === 'NOT_FOUND' || e.code === 'CONTENT_LOCKED')) return false;
    throw e;
  }
  return room.user_hash === item.id && room.isLive === true && room.type === 'public' && !!publicUrl(room.playback_url, BASE);
}

async function listChannels(hg, params, ctx) {
  cancelled(hg, ctx);
  const groupId = params && params.groupId != null ? String(params.groupId) : 'popular';
  if (groupId !== 'popular') fail(hg, 'INVALID_ARGUMENT', '未知直播分組');
  const page = pageOf(hg, params && params.cursor);
  const query = new URLSearchParams({ page: String(page), per_page: '20' });
  const data = await apiGet(hg, '?' + query.toString(), ctx, '直播列表');
  if (!Array.isArray(data.items)) fail(hg, 'UPSTREAM_CHANGED', '直播列表資料格式已變化');
  const rows = data.items;
  const candidates = [];
  for (const row of rows) {
    const item = itemOf(row, groupId);
    if (item) candidates.push(item);
  }
  const items = [];
  for (let offset = 0; offset < candidates.length; offset += 4) {
    const batch = await Promise.all(candidates.slice(offset, offset + 4).map(async item => {
      cancelled(hg, ctx);
      return (await verified(hg, item, ctx)) ? item : null;
    }));
    for (const item of batch) if (item) items.push(item);
  }
  const total = Number(data.total);
  const hasNext = rows.length === 20 && Number.isFinite(total) && page * 20 < total;
  return { items, next: hasNext ? String(page + 1) : null };
}

async function resolve(hg, params, ctx) {
  cancelled(hg, ctx);
  const id = str(params && params.channelId);
  if (!CHANNEL_ID.test(id)) fail(hg, 'INVALID_ARGUMENT', '直播間 ID 無效');
  const room = await apiGet(hg, '/' + encodeURIComponent(id), ctx, '直播間');
  if (room.user_hash !== id || room.isLive !== true || room.type !== 'public') fail(hg, 'NOT_FOUND', '直播間不存在或已下線');
  const url = publicUrl(room.playback_url, BASE);
  if (!url) fail(hg, 'CONTENT_LOCKED', '直播間暫無可用播放位址');
  return {
    streams: [{
      url,
      kind: 'media',
      format: 'hls',
      live: true,
      label: '直播',
      headers: { Referer: BASE + '/' },
    }],
  };
}

export default function (hg) {
  return {
    live: {
      getGroups() { return GROUPS.map(group => ({ ...group })); },
      listChannels(params, ctx) { return listChannels(hg, params, ctx); },
      resolve(params, ctx) { return resolve(hg, params, ctx); },
    },
  };
}
