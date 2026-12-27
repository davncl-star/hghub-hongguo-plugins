import { stableImageRef } from './_shared/cache.js';

export const meta = {
  id: 'zhenguojian.cam4',
  name: 'CAM4',
  version: '0.6.22',
  protocol: 1,
  description: '歐美公開直播間。',
  author: 'CoderL98/hghub-plugins (adapted)',
  kind: 'source',
  linkDomains: ['cam4.com', 'www.cam4.com'],
  timeouts: { read: 20, playback: 30 },
  homepage: 'https://www.cam4.com/',
};

const BASE = 'https://www.cam4.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const GROUPS = [
  { id: 'female', label: '女主播' },
  { id: 'male', label: '男主播' },
  { id: 'transgender', label: '跨性別' },
  { id: 'couple', label: '情侶' },
];
const QUERY = 'query getTrendingCamsData($input: BroadcastsInput) { broadcasts(input: $input) {total items {id username showType viewers preview {src poster}}} }';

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

function parseJson(hg, raw, label) {
  let data = raw;
  if (typeof data === 'string') {
    try { data = JSON.parse(data); } catch (e) { fail(hg, 'UPSTREAM_CHANGED', label + '資料無效'); }
  }
  if (!data || typeof data !== 'object') fail(hg, 'UPSTREAM_CHANGED', label + '資料無效');
  return data;
}

function logoRef(value) {
  const url = publicUrl(value, BASE);
  if (!url) return undefined;
  const stable = stableImageRef(url);
  if (!stable) return undefined;
  return { url: stable, headers: { Referer: BASE + '/' } };
}

function itemOf(row, groupId) {
  if (!row || typeof row !== 'object') return null;
  const id = str(row.username);
  if (!/^[A-Za-z0-9_]{1,80}$/.test(id) || row.showType !== 'PUBLIC_SHOW') return null;
  const channel = { id, name: id, groupId };
  const logo = logoRef(row.preview && row.preview.poster);
  if (logo) channel.logo = logo;
  return channel;
}

async function listChannels(hg, params, ctx) {
  cancelled(hg, ctx);
  const groupId = params && params.groupId != null ? String(params.groupId) : 'female';
  if (!GROUPS.some(group => group.id === groupId)) fail(hg, 'INVALID_ARGUMENT', '未知直播分組');
  const page = pageOf(hg, params && params.cursor);
  const res = await hg.http.fetch({
    url: BASE + '/graph',
    method: 'POST',
    headers: {
      'User-Agent': UA,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Origin: BASE,
      Referer: BASE + '/',
    },
    body: JSON.stringify({
      readOnly: true,
      query: QUERY,
      variables: { input: { cursor: { first: 20, offset: (page - 1) * 20 }, filters: [], gender: groupId, orderBy: 'trending' } },
    }),
    responseType: 'text',
    signal: ctx && ctx.signal,
    timeoutMs: 30000,
    maxBytes: 8 * 1024 * 1024,
    retry: 1,
    credentials: 'omit',
  });
  if (!res.ok) fail(hg, 'UPSTREAM_ERROR', '直播列表請求失敗（HTTP ' + res.status + '）');
  const data = parseJson(hg, res.data, '直播列表');
  const broadcasts = data.data && data.data.broadcasts;
  if (!broadcasts || !Array.isArray(broadcasts.items)) fail(hg, 'UPSTREAM_CHANGED', '直播列表資料格式已變化');
  const items = [];
  for (const row of broadcasts.items) {
    const item = itemOf(row, groupId);
    if (item) items.push(item);
  }
  const total = Number(broadcasts.total);
  const hasNext = Number.isFinite(total) && page * 20 < total;
  return { items, next: hasNext ? String(page + 1) : null };
}

async function resolve(hg, params, ctx) {
  cancelled(hg, ctx);
  const id = str(params && params.channelId);
  if (!/^[A-Za-z0-9_]{1,80}$/.test(id)) fail(hg, 'INVALID_ARGUMENT', '直播間 ID 無效');
  const res = await hg.http.fetch({
    url: BASE + '/rest/v1.0/profile/' + encodeURIComponent(id) + '/streamInfo',
    method: 'GET',
    headers: { Referer: BASE + '/', 'User-Agent': UA, Accept: 'application/json' },
    responseType: 'text',
    signal: ctx && ctx.signal,
    timeoutMs: 30000,
    maxBytes: 8 * 1024 * 1024,
    retry: 1,
    credentials: 'omit',
  });
  if (res.status === 404) fail(hg, 'NOT_FOUND', '直播間不存在');
  if (!res.ok) fail(hg, 'UPSTREAM_ERROR', '直播請求失敗（HTTP ' + res.status + '）');
  const data = parseJson(hg, res.data, '直播請求');
  const url = publicUrl(data.cdnURL || data.edgeURL, BASE);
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
