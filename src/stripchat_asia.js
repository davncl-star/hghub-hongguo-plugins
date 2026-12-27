import { stableImageRef } from './_shared/cache.js';

export const meta = {
  id: 'zhenguojian.stripchatasia',
  name: 'Stripchat 亞洲直播',
  version: '0.6.22',
  protocol: 1,
  description: '中國與亞洲公開直播間。',
  author: 'CoderL98/hghub-plugins (adapted)',
  kind: 'source',
  linkDomains: ['stripchat.com', 'zh.stripchat.com'],
  timeouts: { read: 20, playback: 30 },
  homepage: 'https://zh.stripchat.com/',
};

const BASE = 'https://zh.stripchat.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const TAGS = ['tagLanguageChinese', 'tagLanguageJapanese', 'tagLanguageKorean'];
const GROUPS = [{ id: 'asia', label: '亞洲' }];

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

function logoRef(value, base = 'https://static-proxy.strpst.com') {
  const url = publicUrl(value, base);
  if (!url) return undefined;
  const stable = stableImageRef(url);
  if (!stable) return undefined;
  return { url: stable, headers: { Referer: BASE + '/' } };
}

function isAsian(row, context = '') {
  if (!row || typeof row !== 'object') return false;
  const gender = str(row.broadcastGender || row.gender).toLowerCase();
  if (gender !== 'female' && gender !== 'females') return false;
  const country = str(row.country).toLowerCase();
  if (/^(?:cn|tw|jp|kr|hk|mo|sg|my)$/.test(country)) return true;
  const tags = [
    ...(Array.isArray(row.tags) ? row.tags : []),
    ...(Array.isArray(row.lastTagsAliases) ? row.lastTagsAliases : []),
    ...(Array.isArray(row.tagGroups) ? row.tagGroups.flatMap(group => (group && Array.isArray(group.tags) ? group.tags : [])) : []),
    String(context || ''),
  ].join(' ').toLowerCase();
  return /(?:chinese|japanese|korean|taiwan|asian|hong[ -]?kong|singapore|malaysia|中国|中文|日本|韩国|台湾|亞洲|亚洲)/i.test(tags);
}

function itemOf(row, context, groupId) {
  if (!row || typeof row !== 'object') return null;
  const id = str(row.id);
  if (!/^[1-9]\d{5,11}$/.test(id) || !row.username || row.status !== 'public' || row.isLive !== true || !isAsian(row, context)) return null;
  const channel = { id, name: String(row.username), groupId };
  const logo = logoRef(row.previewUrlThumbSmall || row.previewUrlThumbBig || row.avatarUrl);
  if (logo) channel.logo = logo;
  return channel;
}

async function getJson(hg, path, ctx, label) {
  cancelled(hg, ctx);
  const res = await hg.http.fetch({
    url: BASE + path,
    method: 'GET',
    headers: { Referer: BASE + '/', 'User-Agent': UA, Accept: 'application/json' },
    responseType: 'text',
    signal: ctx && ctx.signal,
    timeoutMs: 20000,
    maxBytes: 8 * 1024 * 1024,
    retry: 1,
    credentials: 'omit',
  });
  if (!res.ok) {
    if (res.status === 404) fail(hg, 'NOT_FOUND', '直播間不存在');
    fail(hg, 'UPSTREAM_ERROR', label + '失敗（HTTP ' + res.status + '）');
  }
  let data = res.data;
  if (typeof data === 'string') {
    try { data = JSON.parse(data); } catch (e) { fail(hg, 'UPSTREAM_CHANGED', label + '資料無效'); }
  }
  if (!data || typeof data !== 'object') fail(hg, 'UPSTREAM_CHANGED', label + '資料無效');
  return data;
}

async function remember(hg, entries) {
  const saved = (await hg.storage.get('rooms')) || {};
  const map = saved && typeof saved === 'object' ? saved : {};
  for (const entry of entries) {
    const row = entry && entry.row;
    const id = str(row && row.id);
    const stream = str((row && row.streamName) || id);
    if (!/^[1-9]\d{5,11}$/.test(id) || !/^\d{6,12}$/.test(stream)) continue;
    delete map[id];
    map[id] = { stream, hls: str(row.hlsPlaylist), at: Date.now() };
  }
  const ids = Object.keys(map);
  for (const id of ids.slice(0, Math.max(0, ids.length - 300))) delete map[id];
  await hg.storage.set('rooms', map);
}

async function cachedRoom(hg, id) {
  const rooms = (await hg.storage.get('rooms')) || {};
  const room = rooms[id];
  if (!room || typeof room !== 'object') return null;
  const at = Number(room.at);
  return Number.isFinite(at) && Date.now() - at < 15 * 60 * 1000 ? room : null;
}

async function hlsDomains(hg, ctx) {
  const cached = await hg.storage.get('hlsDomains');
  if (cached && Array.isArray(cached.domains) && Number.isFinite(Number(cached.at)) && Date.now() - Number(cached.at) < 6 * 3600 * 1000) {
    return cached.domains;
  }
  let fallback = [];
  try {
    const data = await getJson(hg, '/api/front/v3/config/static', ctx, '直播設定');
    const match = JSON.stringify(data).match(/"fallbackDomains":(\[[^\]]*\])/);
    const parsed = match ? JSON.parse(match[1]) : [];
    if (Array.isArray(parsed)) {
      fallback = parsed.filter(domain => typeof domain === 'string' && /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(domain));
    }
  } catch (e) {
    if (e && e.code === 'CANCELLED') throw e;
  }
  const domains = [...new Set([...fallback, 'doppiocdn.org'])];
  await hg.storage.set('hlsDomains', { at: Date.now(), domains });
  return domains;
}

async function room(hg, id, ctx) {
  const data = await getJson(hg, '/api/front/v2/models/' + id + '/cam', ctx, '直播間');
  const profile = data.user;
  const user = profile && profile.user;
  const cam = data.cam;
  if (!user || String(user.id) !== id || user.isDeleted === true) fail(hg, 'NOT_FOUND', '直播間不存在');
  const tagged = {
    ...user,
    tags: (profile && profile.tags) || user.tags,
    tagGroups: (profile && profile.tagGroups) || user.tagGroups,
    lastTagsAliases: (profile && profile.lastTagsAliases) || user.lastTagsAliases,
  };
  if (user.status !== 'public' || user.isLive !== true || !isAsian(tagged) || !cam || cam.isCamAvailable !== true) {
    fail(hg, 'CONTENT_LOCKED', '直播間暫不可用');
  }
  return { user, cam };
}

async function listChannels(hg, params, ctx) {
  cancelled(hg, ctx);
  const groupId = params && params.groupId != null ? String(params.groupId) : 'asia';
  if (groupId !== 'asia') fail(hg, 'INVALID_ARGUMENT', '未知直播分組');
  const page = pageOf(hg, params && params.cursor);
  const offset = (page - 1) * 20;
  const responses = await Promise.all(TAGS.map(async tag => {
    const filter = encodeURIComponent(JSON.stringify([[tag]]));
    const data = await getJson(hg, '/api/front/models?limit=20&offset=' + offset + '&primaryTag=girls&filterGroupTags=' + filter, ctx, '直播列表');
    if (!Array.isArray(data.models)) fail(hg, 'UPSTREAM_CHANGED', '直播列表資料格式已變化');
    return { tag, data };
  }));
  const entries = responses.flatMap(({ tag, data }) => data.models.map(row => ({ tag, row })));
  if (!entries.length && !responses.some(({ data }) => Number.isFinite(Number(data.totalCount)))) {
    fail(hg, 'UPSTREAM_CHANGED', '直播列表資料格式已變化');
  }
  const unique = new Map();
  for (const entry of entries) {
    const item = itemOf(entry.row, entry.tag, groupId);
    if (item && !unique.has(item.id)) unique.set(item.id, item);
  }
  await remember(hg, entries.filter(entry => unique.has(str(entry.row && entry.row.id))));
  const hasNext = responses.some(({ data }) => data.models.length === 20);
  return { items: [...unique.values()], next: hasNext ? String(page + 1) : null };
}

async function resolve(hg, params, ctx) {
  cancelled(hg, ctx);
  const id = str(params && params.channelId);
  if (!/^[1-9]\d{5,11}$/.test(id)) fail(hg, 'INVALID_ARGUMENT', '直播間 ID 無效');
  const cached = await cachedRoom(hg, id);
  let stream;
  if (cached) {
    stream = str(cached.stream);
  } else {
    const info = await room(hg, id, ctx);
    stream = str(info.cam.streamName || id);
  }
  if (!/^\d{6,12}$/.test(stream)) fail(hg, 'UPSTREAM_CHANGED', '直播資料無效');
  let current = '';
  if (cached && cached.hls) {
    try {
      const url = new URL(String(cached.hls));
      if (url.protocol === 'https:' && /^[a-z0-9.-]+$/i.test(url.hostname)) current = url.hostname;
    } catch (e) { current = ''; }
  }
  const domains = await hlsDomains(hg, ctx);
  const hosts = [...new Set([current, ...domains.map(domain => 'edge-hls.' + domain)].filter(Boolean))].slice(0, 16);
  return {
    streams: hosts.map(host => ({
      url: 'https://' + host + '/hls/' + stream + '/master/' + stream + '_auto.m3u8?pkey=B0p93vi8Uj6AYyZb',
      kind: 'media',
      format: 'hls',
      live: true,
      label: '直播',
      headers: { Referer: BASE + '/' },
    })),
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
