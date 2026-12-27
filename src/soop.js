import { stableImageRef } from './_shared/cache.js';

export const meta = {
  id: 'zhenguojian.sooplive',
  name: 'SOOP',
  version: '0.6.22',
  protocol: 1,
  description: '韓國公開直播間，含性感直播、舞蹈、比基尼與女cam。',
  author: 'CoderL98/hghub-plugins (adapted)',
  kind: 'source',
  linkDomains: ['sooplive.co.kr', 'play.sooplive.co.kr', 'sch.sooplive.co.kr'],
  timeouts: { read: 20, playback: 30 },
  homepage: 'https://play.sooplive.co.kr/',
};

const BASE = 'https://live.sooplive.co.kr';
const PLAY = 'https://play.sooplive.co.kr/';
const SEARCH = 'https://sch.sooplive.co.kr/api.php';
const SCAN_PAGES = 5;
const ASSIGN = 'https://livestream-manager.sooplive.com/broad_stream_assign.html';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const GROUPS = [
  { id: 'sexy', label: '性感直播' },
  { id: 'sexyDance', label: '性感舞蹈' },
  { id: 'bikini', label: '比基尼' },
  { id: 'sexyCam', label: '性感女cam' },
];
const QUERIES = { sexy: '섹시', sexyDance: '섹시댄스', bikini: '비키니', sexyCam: '섹시여캠' };

function fail(hg, code, message) { throw new hg.PluginError(code, message); }
function cancelled(hg, ctx) { if (ctx && ctx.signal && ctx.signal.aborted) fail(hg, 'CANCELLED', '操作已取消'); }
function str(value) { return String(value == null ? '' : value).trim(); }

function pageOf(hg, cursor) {
  const raw = cursor == null || cursor === '' ? '1' : String(cursor);
  if (!/^[1-9]\d{0,5}$/.test(raw)) fail(hg, 'INVALID_ARGUMENT', '分頁游標無效');
  return Number(raw);
}

function channelId(hg, value) {
  const id = str(value);
  if (!/^[A-Za-z0-9_]{1,64}\/[1-9]\d{0,11}$/.test(id)) fail(hg, 'INVALID_ARGUMENT', '直播間 ID 無效');
  return id;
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
  const url = publicUrl(value, PLAY);
  if (!url) return undefined;
  const stable = stableImageRef(url);
  if (!stable) return undefined;
  return { url: stable, headers: { Referer: PLAY } };
}

function tagsOf(value) {
  if (Array.isArray(value)) return value.map(item => str(item)).filter(Boolean);
  return str(value).split(',').map(tag => tag.trim()).filter(Boolean);
}

function matchesFocus(row) {
  const category = Number(row.broad_cate_no != null ? row.broad_cate_no : row.CATE);
  if (category !== 130000 && category !== 30001) return false;
  const tags = tagsOf(row.hash_tags != null ? row.hash_tags : row.HASH_TAGS);
  const has = pattern => tags.some(tag => pattern.test(tag));
  if (has(/^(?:섹시댄스|섹시여캠|섹시남캠)$/)) return true;
  if (!has(/^(?:여캠|남캠|신입여캠|신입남캠)$/)) return false;
  if (has(/^(?:비키니|란제리)$/)) return true;
  return has(/^섹시$/) && has(/^댄스$/);
}

function anonymous(row) {
  return row.is_password !== 'Y' && !(Number(row.subscription_only) > 0) && !(Number(row.broad_grade) > 0);
}

function itemOf(row, groupId) {
  const id = str(row && row.user_id) + '/' + str(row && row.broad_no);
  if (!/^[A-Za-z0-9_]{1,64}\/[1-9]\d{0,11}$/.test(id) || !row.broad_title) return null;
  if (!anonymous(row) || !matchesFocus(row)) return null;
  const title = String(row.broad_title);
  const nick = str(row.user_nick);
  const channel = { id, name: title, groupId };
  if (nick && nick !== title) {
    channel.name = nick;
    channel.now = title;
  }
  const logo = logoRef(row.broad_thumb || row.broad_img);
  if (logo) channel.logo = logo;
  return channel;
}

async function requestJson(hg, url, ctx, label, options = {}) {
  cancelled(hg, ctx);
  const headers = { 'User-Agent': UA, Referer: PLAY, Accept: 'application/json', ...(options.headers || {}) };
  const res = await hg.http.fetch({
    url,
    method: options.method || 'GET',
    headers,
    body: options.body,
    responseType: 'text',
    signal: ctx && ctx.signal,
    timeoutMs: options.timeoutMs || 15000,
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

async function listChannels(hg, params, ctx) {
  cancelled(hg, ctx);
  const groupId = params && params.groupId != null ? String(params.groupId) : 'sexy';
  if (!Object.prototype.hasOwnProperty.call(QUERIES, groupId)) fail(hg, 'INVALID_ARGUMENT', '未知直播分組');
  const startPage = pageOf(hg, params && params.cursor);
  let current = startPage;
  for (let scanned = 0; scanned < SCAN_PAGES; scanned++) {
    const query = new URLSearchParams({
      m: 'liveSearch', v: '2.0', szKeyword: QUERIES[groupId], szOrder: 'view_cnt', nPageNo: String(current), nListCnt: '20',
    });
    const data = await requestJson(hg, SEARCH + '?' + query.toString(), ctx, '直播列表');
    if (String(data.RESULT) !== '1' || typeof data.HAS_MORE_LIST !== 'boolean') fail(hg, 'UPSTREAM_CHANGED', '直播列表資料格式已變化');
    if (!Array.isArray(data.REAL_BROAD)) fail(hg, 'UPSTREAM_CHANGED', '直播列表資料格式已變化');
    for (const row of data.REAL_BROAD) {
      if (!row || typeof row !== 'object' || !row.user_id || !row.broad_no || !row.broad_title) {
        fail(hg, 'UPSTREAM_CHANGED', '直播列表資料格式已變化');
      }
    }
    const items = [];
    for (const row of data.REAL_BROAD) {
      const item = itemOf(row, groupId);
      if (item) items.push(item);
    }
    if (!items.length && data.REAL_BROAD.some(row => anonymous(row) && matchesFocus(row))) {
      fail(hg, 'UPSTREAM_CHANGED', '直播列表資料格式已變化');
    }
    if (items.length || data.HAS_MORE_LIST !== true) {
      return { items, next: data.HAS_MORE_LIST ? String(current + 1) : null };
    }
    current += 1;
  }
  return { items: [], next: String(current) };
}

function checkChannel(hg, channel) {
  if (!channel || typeof channel !== 'object') fail(hg, 'UPSTREAM_CHANGED', '直播資料無效');
  const result = Number(channel.RESULT);
  if (result === 0) fail(hg, 'NOT_FOUND', '直播間不存在');
  if (result === -6) fail(hg, 'AUTH_REQUIRED', '直播間需要原站認證或訂閱');
  if (result < 0) fail(hg, 'CONTENT_LOCKED', '直播間暫無可用播放位址');
  if (result !== 1) fail(hg, 'UPSTREAM_CHANGED', '直播資料無效');
  if (channel.BPWD === 'Y') fail(hg, 'CONTENT_LOCKED', '直播間需要密碼');
  return channel;
}

async function playerApi(hg, form, ctx, label) {
  return requestJson(hg, BASE + '/afreeca/player_live_api.php', ctx, label, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString(),
  });
}

async function channelInfo(hg, id, ctx) {
  const [bid, bno] = id.split('/');
  const data = await playerApi(hg, { bid }, ctx, '直播請求');
  const channel = checkChannel(hg, data.CHANNEL);
  if (String(channel.BNO) !== bno || String(channel.BJID) !== bid) fail(hg, 'NOT_FOUND', '直播間不存在');
  if (channel.BSTATUS !== 'BROADING') fail(hg, 'CONTENT_LOCKED', '直播間目前未開播');
  if (!matchesFocus(channel)) fail(hg, 'CONTENT_LOCKED', '直播內容不符合本站範圍');
  return channel;
}

async function resolve(hg, params, ctx) {
  cancelled(hg, ctx);
  const id = channelId(hg, params && params.channelId);
  const channel = await channelInfo(hg, id, ctx);
  const tokenData = await playerApi(hg, {
    bno: String(channel.BNO), stream_type: 'common', type: 'aid', quality: 'master',
  }, ctx, '直播請求');
  const token = checkChannel(hg, tokenData.CHANNEL);
  if (typeof token.AID !== 'string' || !token.AID || typeof channel.CDN !== 'string' || !channel.CDN) {
    fail(hg, 'CONTENT_LOCKED', '直播間暫無可用播放位址');
  }
  const assign = new URL(ASSIGN);
  assign.searchParams.set('return_type', channel.CDN);
  assign.searchParams.set('broad_key', String(channel.BNO) + '-common-master-hls');
  const assigned = await requestJson(hg, assign.href, ctx, '直播位址');
  let url;
  try {
    url = new URL(str(assigned.view_url), PLAY);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) url = null;
  } catch (e) { url = null; }
  if (!url || !/\.m3u8$/i.test(url.pathname)) fail(hg, 'CONTENT_LOCKED', '直播間暫無可用播放位址');
  url.searchParams.set('aid', token.AID);
  return {
    streams: [{
      url: url.href,
      kind: 'media',
      format: 'hls',
      live: true,
      label: '直播',
      headers: { Referer: PLAY },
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
