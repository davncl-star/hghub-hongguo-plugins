import { createCache } from './_shared/cache.js';
export const meta = {
  id: 'zhenguojian.hongguo',
  name: '紅果',
  version: '0.6.15',
  protocol: 1,
  kind: 'source',
  description: '紅果真人劇、漫劇與 AI 劇來源',
  homepage: 'https://github.com/czgyz/hongguo',
  defaultHeaders: { Referer: 'https://hongguoduanju.com/' },
  timeouts: { read: 20, playback: 30 },
  requires: [{ type: 'feature', name: 'cenc' }]
};

const WEB_BASE = 'https://hongguoduanju.com';
const WEB_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6 Mobile/15E148 Safari/604.1';
const VIDEO_UA = 'com.phoenix.read/71332 (Linux; U; Android 16; zh_CN; 25053RT47C; Build/BP2A.250605.031.A3; Cronet/TTNetVersion:04657795 2026-01-23 QuicVersion:c67e9834 2025-09-08)';
const REGISTER_URL = 'https://log.snssdk.com/service/2/device_register/?aid=8662&app_name=novelread';
const MODEL_API = 'https://reading.snssdk.com/novel/player/video_model/v1/';
const DETAIL_API = 'https://reading.snssdk.com/novel/player/video_detail/v1/';
const LEGACY_APP_BASE = 'https://api5-normal-sinfonlineb.fqnovel.com';
const LEGACY_SIGN_KEY = Uint8Array.from([0x44,0xb9,0xb9,0xd9,0xa4,0xae,0xf9,0xfc,0xa4,0x93,0xaa,0x75,0x7c,0xa3,0xc2,0xc4,0xa4,0x96,0x93,0x8f]);
const NUMERIC_ID = /^[0-9]{1,32}$/;
const VIDEO_ID = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_BODY = 8 * 1024 * 1024;
const URL_CONSTANTS = hexBytes('4dd4c2e6b83162090e52b3c7a6733ba41cb2462b829ab58a196b39db57177524f49baf7f08e8d68d26a72e37c1a95a2f1f05a51892aef2949732b62a38aadd58');
const GENRES = [
  { key: 'short_play', route: 'real-drama', name: '真人劇' },
  { key: 'comic_series', route: 'comic-drama', name: '漫劇' },
  { key: 'ai_series', route: 'ai-drama', name: 'AI 劇' }
];
const DEVICE_BASE = {
  ac: 'wifi', channel: 'update_64', aid: '8662', app_name: 'novelread',
  version_code: '71332', version_name: '7.1.3.32', device_platform: 'android', os: 'android',
  ssmix: 'a', device_type: '25053RT47C', device_brand: 'Redmi', language: 'zh', os_api: '36',
  os_version: '16', manifest_version_code: '71332', resolution: '1280*2772', dpi: '520',
  update_version_code: '71332', host_abi: 'arm64-v8a', dragon_device_type: 'phone', pv_player: '71332',
  compliance_status: '0', need_personal_recommend: '1', player_so_load: '1', is_android_pad_screen: '0'
};
const MODEL_DEVICE = {
  ...DEVICE_BASE, version_code: '73932', version_name: '7.3.9.32', manifest_version_code: '73932',
  update_version_code: '73932', pv_player: '73932'
};

function hexBytes(value) { const out = new Uint8Array(value.length / 2); for (let i = 0; i < out.length; i++) out[i] = parseInt(value.slice(i * 2, i * 2 + 2), 16); return out; }
function hex(bytes) { let out = ''; for (const byte of bytes) out += byte.toString(16).padStart(2, '0'); return out; }
function object(value) { return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
function list(value) { return Array.isArray(value) ? value : []; }
function text(value) { return value == null ? '' : String(value).trim(); }
function firstText(...values) { for (const value of values) { const out = text(value); if (out) return out; } return ''; }
function integer(value) { const n = Number(value); return Number.isSafeInteger(n) ? n : 0; }
function pluginError(hg, code, message, options) { throw new hg.PluginError(code, message, options); }
function cancelled(hg, ctx) { if (ctx.signal.aborted) pluginError(hg, 'CANCELLED', '操作已取消'); }
function normalizeKeyword(value) { const keyword = text(value).normalize('NFKC'); return !keyword || keyword.length > 80 || /[\x00-\x1f\x7f]/.test(keyword) ? '' : keyword; }
function v5Encode(value) { return encodeURIComponent(String(value)).replace(/[!'()]/g, char => '%' + char.charCodeAt(0).toString(16).toUpperCase()); }
function orderedQuery(values) { return Object.keys(values).map(key => v5Encode(key) + '=' + v5Encode(values[key])).join('&'); }
function legacyQueryEscape(value) { return encodeURIComponent(String(value)).replace(/[!'()*]/g, char => '%' + char.charCodeAt(0).toString(16).toUpperCase()).replace(/%20/g, '+'); }
function legacyQuery(values) { return Object.keys(values).sort().map(key => legacyQueryEscape(key) + '=' + legacyQueryEscape(values[key])).join('&'); }
function stableJson(value) { if (Array.isArray(value)) return '[' + value.map(stableJson).join(',') + ']'; if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stableJson(value[key])).join(',') + '}'; return JSON.stringify(value); }
function reverse8(value) { let out = 0; for (let i = 0; i < 8; i++) { out = (out << 1) | (value & 1); value >>= 1; } return out & 0xff; }
function rotateLeft8(value, count) { return ((value << count) | (value >> (8 - count))) & 0xff; }
function jsonResponse(response) { try { return JSON.parse(text(response.data)); } catch { return null; } }
function mapStatus(remark, rawStatus) {
  if (rawStatus === '1' || /完结|完結|已完结|已完結/.test(remark)) return 'finished';
  if (rawStatus === '0' || /连载|連載|更新中/.test(remark)) return 'ongoing';
  return undefined;
}
function mapDrama(row, category) {
  const source = object(row), data = object(source.video_data), value = Object.keys(data).length ? data : source;
  const seriesID = firstText(value.series_id_str, value.series_id, source.series_id_str, source.series_id, value.keyword, source.keyword);
  if (!NUMERIC_ID.test(seriesID)) return null;
  const title = firstText(value.series_title, value.series_name, value.title, source.series_title, source.series_name, source.name, seriesID);
  const cover = firstText(value.series_cover, value.cover, source.series_cover, source.cover);
  const description = firstText(value.series_intro, value.video_desc, value.description, source.series_intro, source.description);
  const episodeCount = integer(firstText(value.episode_cnt, value.totalEpisodeNum, value.total, source.episode_cnt));
  const tags = [];
  for (const tag of list(value.tags)) { const name = text(tag); if (name && !tags.includes(name)) tags.push(name); }
  for (const entry of list(value.category_list)) { const name = text(object(entry).name); if (name && !tags.includes(name)) tags.push(name); }
  const schema = text(value.category_schema);
  if (schema) { try { for (const entry of list(JSON.parse(schema))) { const name = text(object(entry).name); if (name && !tags.includes(name)) tags.push(name); } } catch {} }
  const genre = firstText(value.category_name, value.categoryName, value.category, source.category_name, category);
  const remark = firstText(value.episode_right_text, value.remark, source.episode_right_text);
  const status = mapStatus(remark, firstText(value.series_status, source.series_status));
  const score = Number(firstText(value.score, source.score));
  const plays = Number(firstText(value.series_play_cnt, value.play_cnt, source.series_play_cnt));
  const item = { id: 'hongguo:' + seriesID, title, type: /漫|动画|動畫/.test(genre + tags.join(' ')) ? 'anime' : 'short', description, episodeCount: episodeCount || undefined, tags };
  if (cover) item.cover = { url: cover, headers: { Referer: WEB_BASE + '/' } };
  if (status) item.status = status;
  if (Number.isFinite(score) && score > 0) item.score = score;
  if (Number.isFinite(plays) && plays > 0) item.stats = { plays };
  return item;
}
function extractRouterData(html) {
  const match = /(?:window\.)?_ROUTER_DATA\s*=\s*/.exec(html);
  if (!match) return null;
  const start = match.index + match[0].length;
  let depth = 0, inString = false, escaped = false;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inString) { if (escaped) escaped = false; else if (ch === '\\') escaped = true; else if (ch === '"') inString = false; continue; }
    if (ch === '"') { inString = true; continue; }
    if (ch === '{') depth++;
    if (ch === '}' && --depth === 0) { try { return JSON.parse(html.slice(start, i + 1)); } catch { return null; } }
  }
  return null;
}
function loaderMap(data, ...names) {
  const loader = object(object(data).loaderData);
  for (const name of names) { const page = object(loader[name]); if (Object.keys(page).length) return page; }
  for (const [key, value] of Object.entries(loader)) for (const name of names) { const prefix = name.replace(/\$$/, ''); if (prefix && key.startsWith(prefix) && Object.keys(object(value)).length) return object(value); }
  return null;
}
function parseMediaId(id) { const parts = text(id).split(':'); return parts.length === 2 && parts[0] === 'hongguo' && NUMERIC_ID.test(parts[1]) ? parts[1] : null; }
function parseEpisodeId(id) { const parts = text(id).split(':'); return parts.length === 3 && parts[0] === 'hongguo' && NUMERIC_ID.test(parts[1]) && VIDEO_ID.test(parts[2]) ? { seriesID: parts[1], videoID: parts[2] } : null; }

function sm3(input) {
  const data = input instanceof Uint8Array ? input : new TextEncoder().encode(String(input));
  const length = Math.ceil((data.length + 9) / 64) * 64;
  const buffer = new Uint8Array(length); buffer.set(data); buffer[data.length] = 0x80;
  const view = new DataView(buffer.buffer); view.setUint32(length - 8, Math.floor(data.length / 0x20000000), false); view.setUint32(length - 4, data.length * 8, false);
  const state = new Uint32Array([0x7380166f,0x4914b2b9,0x172442d7,0xda8a0600,0xa96f30bc,0x163138aa,0xe38dee4d,0xb0fb0e4e]);
  const w = new Uint32Array(68), wp = new Uint32Array(64);
  const rot = (value, count) => (value << count) | (value >>> (32 - count));
  const p0 = value => value ^ rot(value, 9) ^ rot(value, 17);
  const p1 = value => value ^ rot(value, 15) ^ rot(value, 23);
  for (let offset = 0; offset < length; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 68; i++) w[i] = p1(w[i - 16] ^ w[i - 9] ^ rot(w[i - 3], 15)) ^ rot(w[i - 13], 7) ^ w[i - 6];
    for (let i = 0; i < 64; i++) wp[i] = w[i] ^ w[i + 4];
    let [a,b,c,d,e,f,g,h] = state;
    for (let j = 0; j < 64; j++) {
      const tj = j < 16 ? 0x79cc4519 : 0x7a879d8a;
      const ff = j < 16 ? (a ^ b ^ c) : ((a & b) | (a & c) | (b & c));
      const gg = j < 16 ? (e ^ f ^ g) : ((e & f) | (~e & g));
      const ss1 = rot((rot(a, 12) + e + rot(tj, j)) >>> 0, 7);
      const ss2 = ss1 ^ rot(a, 12);
      const tt1 = (ff + d + ss2 + wp[j]) >>> 0;
      const tt2 = (gg + h + ss1 + w[j]) >>> 0;
      d = c; c = rot(b, 9); b = a; a = tt1; h = g; g = rot(f, 19); f = e; e = p0(tt2);
    }
    state[0] ^= a; state[1] ^= b; state[2] ^= c; state[3] ^= d; state[4] ^= e; state[5] ^= f; state[6] ^= g; state[7] ^= h;
  }
  const out = new Uint8Array(32); const output = new DataView(out.buffer); state.forEach((value, i) => output.setUint32(i * 4, value >>> 0, false)); return out;
}
function getIv(iv, data) {
  let value = iv | 0;
  for (let i = 0; i < data.length; i++) { const byte = data[i] & 0xff; value = (i & 1) === 0 ? ((value >>> 4) ^ value ^ (value << 6) ^ byte) | 0 : ~((value >>> 7) ^ value ^ (byte | (value << 12))); }
  return value;
}
function branchV5(hg, query, body, khronos) {
  const bodyHash = body && body.length ? hg.crypto.digest('md5', body) : new Uint8Array(16);
  const queryHash = sm3(query);
  const time = new Uint8Array(4); new DataView(time.buffer).setUint32(0, khronos | 0, true);
  const iv = getIv(getIv(getIv(0x20230928, queryHash), bodyHash), time);
  const low = iv & 15; return low - (((low * 171) >> 9) * 3);
}
function cleanUrl(value) { return text(value).replace(/\\\//g, '/').replace(/\\u0026/g, '&').replace(/&amp;/g, '&'); }
function decodeAddress(hg, value) { const raw = cleanUrl(value); if (/^https?:\/\//i.test(raw)) return raw; try { return cleanUrl(hg.codec.utf8Decode(hg.codec.base64Decode(raw))); } catch { return ''; } }
function decryptSpadeUrl(hg, value, seed) {
  const raw = hg.codec.base64Decode(value);
  if (raw.length < 20 || raw[0] !== 0xa8 || raw[2] !== 0x01 || raw[3] !== 0x00) throw new Error('invalid spade url');
  const size = Math.floor((raw.length - 4) / 16) * 16;
  const h1 = hg.crypto.digest('sha512', seed), joined = new Uint8Array(h1.length + URL_CONSTANTS.length); joined.set(h1); joined.set(URL_CONSTANTS, h1.length);
  const h2 = hg.crypto.digest('sha512', joined);
  const plain = hg.crypto.aesDecrypt({ mode: 'cbc', key: h2.slice(0, 16), iv: h2.slice(16, 32), padding: 'none' }, raw.slice(4, 4 + size));
  let end = plain.length; const pad = plain[end - 1]; if (pad >= 1 && pad <= 16 && pad <= end) end -= pad; while (end > 0 && plain[end - 1] === 0) end--;
  return hg.codec.utf8Decode(plain.slice(0, end));
}
function allowedMediaUrl(value) { try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password && (!url.port || url.port === '443') && /(^|\.)(qznovelvod\.com|fqnovelvod\.com|douyinvod\.com)$/.test(url.hostname); } catch { return false; } }

export default function createPlugin(hg) {
  const identityCache = createCache(hg, 'hongguo.identity', { ttlSec: 86400 * 30, maxAgeMs: 86400000 * 30, swrMs: 0 });
  let identityPromise = null;
  let appQueue = Promise.resolve();
  let activeContext = null;

  globalThis.__hghubFetch = async (url, options = {}) => {
    const response = await hg.http.fetch({
      url: String(url), method: options.method || 'GET', headers: options.headers, body: options.body,
      responseType: 'text', signal: activeContext?.signal, timeoutMs: options.timeoutMs || 15000,
      maxBytes: MAX_BODY, redirect: 'manual', retry: 0
    });
    return {
      status: response.status,
      headers: { get(name) { return response.headers[String(name).toLowerCase()] ?? null; } },
      async text() { return text(response.data); }
    };
  };

  function runApp(ctx, task) {
    const run = appQueue.then(async () => { activeContext = ctx; try { return await task(); } finally { if (activeContext === ctx) activeContext = null; } });
    appQueue = run.catch(() => {});
    return run;
  }

  async function playbackIdentity(ctx) {
    cancelled(hg, ctx);
    if (!identityPromise) identityPromise = (async () => {
      const hit = await identityCache.get('playbackIdentity', async () => null, { maxAgeMs: 86400000 * 30, swrMs: 0 });
      const saved = hit.value;
      if (saved && NUMERIC_ID.test(text(saved.device_id)) && NUMERIC_ID.test(text(saved.iid))) return saved;
      const now = Date.now(), cdid = hg.crypto.randomUUID();
      const header = {
        aid: 8662, app_name: 'novelread', package: 'com.phoenix.read', app_version: '7.3.9.32', version_code: 73932,
        update_version_code: 73932, manifest_version_code: 73932, sdk_version: '6.18.0', device_platform: 'android',
        os: 'Android', os_version: '16', os_api: 36, device_model: '25053RT47C', device_brand: 'Redmi',
        device_manufacturer: 'Xiaomi', density_dpi: 520, display_density: 'mdpi', resolution: '1280x2772',
        language: 'zh', timezone: 8, access: 'wifi', channel: 'update_64', cdid, openudid: hex(hg.crypto.randomBytes(8)),
        clientudid: hg.crypto.randomUUID(), req_id: hg.crypto.randomUUID(), region: 'CN', tz_name: 'Asia/Shanghai', tz_offset: 28800
      };
      const response = await hg.http.fetch({
        url: REGISTER_URL, method: 'POST', headers: { 'User-Agent': VIDEO_UA, Accept: 'application/json', 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ magic_tag: 'ss_app_log', header, _gen_time: now }), responseType: 'text', signal: ctx.signal,
        timeoutMs: 12000, maxBytes: 1024 * 1024, redirect: 'manual', retry: 1
      });
      if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', '紅果匿名裝置註冊失敗', { retryable: response.status >= 500, details: { status: response.status } });
      const data = jsonResponse(response);
      const deviceId = firstText(data?.device_id_str, data?.device_id), installId = firstText(data?.install_id_str, data?.install_id);
      if (!NUMERIC_ID.test(deviceId) || !NUMERIC_ID.test(installId)) pluginError(hg, 'UPSTREAM_CHANGED', '紅果匿名裝置註冊回應無效');
      const next = { device_id: deviceId, iid: installId, cdid };
      await identityCache.set('playbackIdentity', next); return next;
    })().catch(error => { identityPromise = null; throw error; });
    return identityPromise;
  }

  async function signRequest(url, values, body, now) {
    const signer = globalThis.__hghubHongguoSigner;
    if (!signer || typeof signer.sign !== 'function') pluginError(hg, 'INTERNAL', '紅果播放簽名器未載入');
    const bytes = hg.codec.utf8Encode(body), timestamp = Math.floor(now / 1000);
    for (let offset = 0; offset <= 1023; offset++) {
      const ticket = now + offset, query = orderedQuery({ ...values, _rticket: String(ticket) });
      if (branchV5(hg, query, bytes, timestamp) !== 0) continue;
      const signed = signer.sign(url + '?' + query, bytes, timestamp, values);
      return {
        url: url + '?' + query,
        headers: { 'x-khronos': signed['x-khronos'], 'x-helios': signed['x-helios'], 'x-medusa': signed['x-medusa'], 'x-ss-stub': hex(hg.crypto.digest('md5', bytes)).toUpperCase() }
      };
    }
    pluginError(hg, 'INTERNAL', '紅果播放簽名分支無法收斂');
  }

  async function modelRequest(videoID, ctx) {
    const identity = await playbackIdentity(ctx), now = Date.now();
    const values = { ...MODEL_DEVICE, iid: identity.iid, cdid: identity.cdid, device_id: identity.device_id, ts: String(Math.floor(now / 1000)) };
    const body = JSON.stringify({
      video_id: videoID, content_type: 1,
      biz_param: { detail_page_version: 0, device_level: 3, disable_digg_stat: false, need_all_video_definition: true, need_mp4_align: false, use_os_player: false, use_server_dns: false, video_platform: 1024 }
    });
    const signed = await signRequest(MODEL_API, values, body, now);
    const response = await hg.http.fetch({
      url: signed.url, method: 'POST', headers: {
        'User-Agent': VIDEO_UA, Accept: 'application/json; charset=utf-8,application/x-protobuf', 'Content-Type': 'application/json; charset=UTF-8',
        'x-xs-from-web': '0', 'x-ss-req-ticket': String(now), 'x-tt-request-tag': 't=0;n=0', 'sdk-version': '2',
        'passport-sdk-version': '50561', 'x-vc-bdturing-sdk-version': '3.7.2.cn', 'x-tt-dt': '', ...signed.headers
      }, body, responseType: 'text', signal: ctx.signal, timeoutMs: 15000, maxBytes: MAX_BODY, redirect: 'manual', retry: 0
    });
    if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', '紅果播放介面暫時不可用', { retryable: response.status >= 500, details: { status: response.status } });
    const raw = text(response.data);
    if (!raw) pluginError(hg, 'UPSTREAM_ERROR', '紅果播放介面回傳空內容', { retryable: true });
    const data = jsonResponse(response);
    if (!data) pluginError(hg, 'UPSTREAM_CHANGED', '紅果播放介面沒有回傳合法 JSON');
    const code = Number(data.Code ?? data.code ?? 0);
    if (code !== 0) pluginError(hg, 'UPSTREAM_ERROR', '紅果播放介面拒絕了請求', { details: { code } });
    return object(data.data);
  }

  async function webText(url, ctx) {
    cancelled(hg, ctx);
    const response = await hg.http.fetch({ url, headers: { 'User-Agent': WEB_UA, Referer: WEB_BASE + '/', Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'zh-CN,zh;q=0.9' }, responseType: 'text', signal: ctx.signal, timeoutMs: 20000, maxBytes: 4 * 1024 * 1024, retry: 1,
    credentials: 'omit', cache: { ttlSec: 300, staleIfErrorSec: 86400 }
    });
    if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', '紅果網頁暫時不可用', { retryable: response.status >= 500, details: { status: response.status } });
    const body = text(response.data);
    if (/_cf_chl_opt|Just a moment|Access denied/i.test(body)) pluginError(hg, 'INTERACTION_REQUIRED', '紅果網頁要求人機驗證');
    return body;
  }

  async function catalogPage(genre, cursor, ctx) {
    const page = integer(object(cursor).page) || 1;
    const html = await webText(WEB_BASE + '/category/' + genre.route + '?page=' + page, ctx);
    const data = loaderMap(extractRouterData(html), 'category_page', 'category_$');
    if (!data || data.isSuccess === false || !Array.isArray(data.recommendList)) pluginError(hg, 'UPSTREAM_CHANGED', '紅果網頁分類結構已變化');
    const items = data.recommendList.map(row => mapDrama(row, genre.name)).filter(Boolean);
    if (data.recommendList.length && !items.length) pluginError(hg, 'UPSTREAM_CHANGED', '紅果網頁分類沒有可識別劇集');
    const totalPages = integer(object(data.pagination).totalPages), hasMore = totalPages > page;
    return { items, hasMore, next: { page: page + 1 } };
  }

  async function suggestionRecords(query, count, ctx) {
    const response = await hg.http.fetch({
      url: WEB_BASE + '/incent_resource/suggestion?' + orderedQuery({ app_id: '8662', query, count: String(count) }),
      headers: { 'User-Agent': WEB_UA, Referer: WEB_BASE + '/', Accept: 'application/json', 'Accept-Language': 'zh-CN,zh;q=0.9' },
      responseType: 'text', signal: ctx.signal, timeoutMs: 12000, maxBytes: 1024 * 1024, retry: 1,
      credentials: 'omit', cache: { ttlSec: 300, staleIfErrorSec: 86400 }
    });
    if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', '紅果搜尋聯想暫時不可用', { retryable: response.status >= 500 });
    const data = jsonResponse(response), records = Array.isArray(data?.suggest_list) ? data.suggest_list : list(data?.data?.suggest_list);
    if (!Array.isArray(data?.suggest_list) && !Array.isArray(data?.data?.suggest_list)) pluginError(hg, 'UPSTREAM_CHANGED', '紅果搜尋聯想格式已變化');
    return records;
  }

  async function searchWeb(query, ctx) {
    const html = await webText(WEB_BASE + '/search/' + encodeURIComponent(query), ctx);
    const page = loaderMap(extractRouterData(html), 'search_(keyword)/page', 'search_');
    if (!page || page.isSuccess !== true || text(page.query) !== query || !Array.isArray(page.searchList)) pluginError(hg, 'UPSTREAM_CHANGED', '紅果搜尋頁面結構已變化');
    const seen = new Set(), items = [];
    for (const row of page.searchList) { const item = mapDrama(row, '短劇'); if (item && !seen.has(item.id)) { seen.add(item.id); items.push(item); } }
    return { items, total: integer(page.totalCount) };
  }

  async function searchNames(query, ctx) {
    const records = await suggestionRecords(query, 50, ctx), items = [];
    for (const record of records) { const row = object(record); if (row.word_type !== 'short_play_name') continue; const item = mapDrama({ video_data: row.video_data, name: row.name, keyword: row.keyword }, '短劇'); if (item && item.title !== item.id.split(':')[1]) items.push(item); }
    return items;
  }

  async function legacyRequest(path, payload, ctx) {
    const identity = await playbackIdentity(ctx), now = Date.now();
    const query = legacyQuery({
      aid: '8662', app_name: 'novelread', version_code: '73532', version_name: '7.3.5.32', manifest_version_code: '73532',
      update_version_code: '73532', channel: 'update_64', device_platform: 'android', os: 'android', ssmix: 'a',
      device_type: '25053RT47C', device_brand: 'Redmi', language: 'zh', os_api: '36', os_version: '16', resolution: '1280*2772',
      dpi: '520', ac: 'wifi', device_id: identity.device_id, iid: identity.iid, _rticket: String(now)
    });
    const body = stableJson(payload), bodyHash = hg.crypto.digest('md5', body), queryHash = hg.crypto.digest('md5', query);
    const bytes = new Uint8Array(20); bytes.set(queryHash.slice(0, 4), 0); bytes.set(bodyHash.slice(0, 4), 4); bytes.set([0,6,11,28], 12);
    new DataView(bytes.buffer).setUint32(16, Math.floor(now / 1000) >>> 0, false);
    for (let i = 0; i < bytes.length; i++) bytes[i] ^= LEGACY_SIGN_KEY[i];
    for (let i = 0; i < bytes.length; i++) { const mixed = rotateLeft8(bytes[i], 4) ^ bytes[(i + 1) % bytes.length]; bytes[i] = reverse8(mixed) ^ 0xff ^ bytes.length; }
    const signature = new Uint8Array(26); signature.set([0x84,0x04,0x40,0x1c,0,0]); signature.set(bytes, 6);
    const response = await hg.http.fetch({
      url: LEGACY_APP_BASE + path + '?' + query, method: 'POST', headers: {
        'User-Agent': VIDEO_UA, Accept: 'application/json', 'X-XS-From-Web': '0', 'Sdk-Version': '2',
        'Content-Type': 'application/json; charset=utf-8', 'X-SS-STUB': hex(bodyHash).toUpperCase(),
        'X-Khronos': String(Math.floor(now / 1000)), 'X-Gorgon': hex(signature), 'X-SS-Req-Ticket': String(now)
      }, body, responseType: 'text', signal: ctx.signal, timeoutMs: 15000, maxBytes: MAX_BODY, redirect: 'manual', retry: 0
    });
    if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', '紅果舊版介面暫時不可用', { retryable: response.status >= 500 });
    const data = jsonResponse(response);
    if (!data) pluginError(hg, 'UPSTREAM_CHANGED', '紅果舊版介面沒有回傳合法 JSON');
    return data;
  }

  async function detailLegacy(seriesID, ctx) {
    const data = await legacyRequest('/novel/player/video_detail/v1/', { series_id: seriesID }, ctx);
    const detail = object(object(data.data).video_data);
    if (firstText(detail.series_id_str, detail.series_id) !== seriesID) pluginError(hg, 'UPSTREAM_CHANGED', '紅果舊版詳情 ID 不符');
    const item = mapDrama(detail, '短劇');
    const episodes = list(detail.video_list).map((row, index) => {
      const video = object(row), videoID = firstText(video.vid, video.video_id), number = integer(firstText(video.vid_index, video.index)) || index + 1;
      if (!NUMERIC_ID.test(videoID)) pluginError(hg, 'UPSTREAM_CHANGED', '紅果舊版分集 ID 無效');
      return { id: 'hongguo:' + seriesID + ':' + videoID, index: number, title: '第' + number + '集' };
    }).sort((a, b) => a.index - b.index);
    if (!item || !episodes.length) pluginError(hg, 'UPSTREAM_CHANGED', '紅果舊版詳情不完整');
    return { ...item, playlists: [{ id: 'main', episodes }] };
  }

  async function detailApp(seriesID, ctx) {
    const identity = await playbackIdentity(ctx), now = Date.now();
    const values = { ...MODEL_DEVICE, iid: identity.iid, cdid: identity.cdid, device_id: identity.device_id, ts: String(Math.floor(now / 1000)) };
    const body = JSON.stringify({ series_id: seriesID });
    const signed = await signRequest(DETAIL_API, values, body, now);
    const response = await hg.http.fetch({
      url: signed.url, method: 'POST', headers: {
        'User-Agent': VIDEO_UA, Accept: 'application/json; charset=utf-8,application/x-protobuf', 'Content-Type': 'application/json; charset=UTF-8',
        'x-xs-from-web': '0', 'x-ss-req-ticket': String(now), 'x-tt-request-tag': 't=0;n=0', 'sdk-version': '2',
        'passport-sdk-version': '50561', 'x-vc-bdturing-sdk-version': '3.7.2.cn', 'x-tt-dt': '', ...signed.headers
      }, body, responseType: 'text', signal: ctx.signal, timeoutMs: 15000, maxBytes: MAX_BODY, redirect: 'manual', retry: 0
    });
    if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', '紅果詳情介面暫時不可用', { retryable: response.status >= 500 });
    const data = jsonResponse(response);
    if (!data) pluginError(hg, 'UPSTREAM_CHANGED', '紅果詳情介面沒有回傳合法 JSON');
    if (Number(data.Code ?? data.code ?? 0) !== 0) pluginError(hg, 'UPSTREAM_ERROR', '紅果詳情介面拒絕了請求');
    const detail = object(object(data.data).video_data);
    if (firstText(detail.series_id_str, detail.series_id) !== seriesID) pluginError(hg, 'UPSTREAM_CHANGED', '紅果 App 未返回所請求的劇集');
    const item = mapDrama(detail, '短劇');
    if (!item) pluginError(hg, 'UPSTREAM_CHANGED', '紅果詳情缺少劇集 ID');
    const episodes = list(detail.video_list).map((row, index) => {
      const video = object(row), videoID = firstText(video.vid, video.video_id), number = integer(firstText(video.vid_index, video.index)) || index + 1;
      if (!NUMERIC_ID.test(videoID)) pluginError(hg, 'UPSTREAM_CHANGED', '紅果 App 分集 ID 無效');
      return { id: 'hongguo:' + seriesID + ':' + videoID, index: number, title: '第' + number + '集' };
    }).sort((a, b) => a.index - b.index);
    if (!episodes.length) pluginError(hg, 'UPSTREAM_CHANGED', '紅果 App 詳情沒有分集');
    return { ...item, playlists: [{ id: 'main', episodes }] };
  }

  async function detailWeb(seriesID, ctx) {
    const html = await webText(WEB_BASE + '/detail?series_id=' + encodeURIComponent(seriesID), ctx);
    const page = loaderMap(extractRouterData(html), 'detail_page', 'detail_'), detail = object(page?.seriesDetail);
    if (!Object.keys(detail).length) pluginError(hg, 'UPSTREAM_CHANGED', '紅果網頁詳情為空');
    const item = mapDrama(detail, '短劇') || { id: 'hongguo:' + seriesID, title: firstText(detail.series_name, detail.series_title, detail.name, seriesID), type: 'short' };
    const episodes = list(detail.vid_list).map((value, index) => { const videoID = text(value); if (!VIDEO_ID.test(videoID)) pluginError(hg, 'UPSTREAM_CHANGED', '紅果網頁分集 ID 無效'); return { id: 'hongguo:' + seriesID + ':' + videoID, index: index + 1, title: '第' + (index + 1) + '集' }; });
    if (!episodes.length) pluginError(hg, 'UPSTREAM_CHANGED', '紅果網頁詳情沒有分集');
    return { ...item, playlists: [{ id: 'main', episodes }] };
  }

  async function playback(videoID, ctx) {
    let data = await modelRequest(videoID, ctx), model = object(data.video_model);
    if (typeof data.video_model === 'string') { try { model = JSON.parse(data.video_model); } catch { pluginError(hg, 'UPSTREAM_CHANGED', '紅果播放模型格式已變化'); } }
    if (!Object.keys(object(model.video_list)).length && !list(model.video_list).length && model.fallback_api) {
      const fallback = firstText(model.fallback_api, object(model.fallback_api).fallback_api, list(model.fallback_api)[0]);
      const url = new URL(fallback, MODEL_API);
      if (!/(^|\.)(fqnovel\.com|snssdk\.com)$/.test(url.hostname)) pluginError(hg, 'UPSTREAM_CHANGED', '紅果播放回退網域不被允許');
      const response = await hg.http.fetch({ url: url.toString(), headers: { 'User-Agent': VIDEO_UA }, responseType: 'text', signal: ctx.signal, timeoutMs: 15000, maxBytes: MAX_BODY, retry: 1,
      credentials: 'omit', cache: { ttlSec: 300, staleIfErrorSec: 86400 }
    });
      if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', '紅果播放回退介面暫時不可用', { retryable: response.status >= 500 });
      const outer = jsonResponse(response); data = object(object(outer?.video_info).data); model = object(data.video_model);
    }
    const rows = list(model.video_list).length ? list(model.video_list) : Object.values(object(model.video_list));
    const seedText = text(model.key_seed), seed = seedText ? hg.codec.base64Decode(seedText) : null;
    const choices = []; let cencCount = 0;
    for (const row of rows) {
      const item = object(row), media = object(item.video_meta), codec = firstText(item.codec_type, media.codec_type).toLowerCase();
      if (codec === 'bytevc2' || /bytevc2/i.test(firstText(item.gear_des_key))) continue;
      const encrypted = !!(firstText(item.spade_a, object(item.encrypt_info).spade_a) || object(item.encrypt_info).encrypt === true);
      if (encrypted) cencCount++;
      let height = integer(firstText(media.vheight, media.height, item.vheight, item.height));
      const definition = Number((firstText(item.quality_desc, item.definition, media.definition).match(/[0-9]+/) || ['0'])[0]); if (definition > 0) height = definition;
      const candidates = [item.main_url, item.backup_url, item.backup_url_1, item.backup_url_2, ...list(item.backup_url_list)];
      for (const candidate of candidates) {
        if (!text(candidate)) continue;
        try {
          const address = seed ? decryptSpadeUrl(hg, candidate, seed) : decodeAddress(hg, candidate);
          if (allowedMediaUrl(address)) choices.push({ address, height, codec, encrypted });
        } catch {}
      }
    }
    if (!choices.length && cencCount) pluginError(hg, 'UNSUPPORTED', '紅果此集目前只提供 CENC 加密媒體，HGhub 尚無法解密', { details: { variants: cencCount } });
    if (!choices.length) pluginError(hg, 'UNSUPPORTED', '紅果此集沒有可用的 H.264／HEVC 媒體位址');
    const playable = choices.filter(choice => !choice.encrypted);
    if (!playable.length) pluginError(hg, 'UNSUPPORTED', '紅果此集目前只提供 CENC 加密媒體，HGhub 尚無法解密', { details: { variants: choices.length } });
    playable.sort((a, b) => b.height - a.height || (a.codec === 'h264' ? -1 : b.codec === 'h264' ? 1 : 0));
    const duration = Number(firstText(model.video_duration, model.duration));
    return {
      streams: playable.map((choice, index) => ({ url: choice.address, format: /\.m3u8(?:$|[?#])/i.test(choice.address) ? 'hls' : 'progressive', height: choice.height || undefined, label: choice.height ? choice.height + 'P' : '線路 ' + (index + 1), serverId: 'app-' + index, headers: { Referer: 'https://novelquickapp.com/', 'User-Agent': VIDEO_UA } })),
      servers: playable.map((choice, index) => ({ id: 'app-' + index, label: choice.height ? choice.height + 'P' : '線路 ' + (index + 1) })),
      durationSec: Number.isFinite(duration) && duration > 0 ? duration : undefined
    };
  }

  async function detailVendor(seriesID, ctx) {
    const signer = globalThis.__hghubHongguoSigner;
    if (!signer?.app?.fetchAppDetailRaw) pluginError(hg, 'INTERNAL', '紅果 App 詳情入口未載入');
    const detail = await runApp(ctx, () => signer.app.fetchAppDetailRaw(seriesID));
    if (firstText(detail?.series_id_str, detail?.series_id) !== seriesID) pluginError(hg, 'UPSTREAM_CHANGED', '紅果 App 未返回所請求的劇集');
    const item = mapDrama(detail, '短劇');
    const episodes = list(detail?.video_list).map((row, index) => {
      const video = object(row), videoID = firstText(video.vid, video.video_id), number = integer(firstText(video.vid_index, video.index)) || index + 1;
      if (!NUMERIC_ID.test(videoID)) pluginError(hg, 'UPSTREAM_CHANGED', '紅果 App 分集 ID 無效');
      return { id: 'hongguo:' + seriesID + ':' + videoID, index: number, title: '第' + number + '集' };
    }).sort((a, b) => a.index - b.index);
    if (!item || !episodes.length) pluginError(hg, 'UPSTREAM_CHANGED', '紅果 App 詳情不完整');
    return { ...item, playlists: [{ id: 'main', episodes }] };
  }

  async function playbackVendor(videoID, ctx) {
    const signer = globalThis.__hghubHongguoSigner;
    if (!signer?.app?.fetchAppPlayUrl) pluginError(hg, 'INTERNAL', '紅果 App 播放入口未載入');
    const result = await runApp(ctx, () => signer.app.fetchAppPlayUrl(videoID, 'auto', { includeFallback: true }));
    const variants = Array.isArray(result?.variants) && result.variants.length ? result.variants : [result];
    const playable = variants.filter(item => item && item.url);
    if (!playable.length) pluginError(hg, 'UNSUPPORTED', '紅果此集沒有可用的 H.264／HEVC 媒體位址');
    const streams = playable.map((item, index) => ({
      url: item.url,
      format: /\.m3u8(?:$|[?#])/i.test(item.url) ? 'hls' : 'progressive',
      height: item.height || undefined,
      label: item.quality || (item.height ? item.height + 'P' : '線路 ' + (index + 1)),
      serverId: 'app-' + index,
      headers: { Referer: item.referer || 'https://novelquickapp.com/', 'User-Agent': item.userAgent || VIDEO_UA },
      expiresAt: item.expiresAt || undefined,
      decryption: item.contentKey ? { scheme: 'cenc', key: item.contentKey } : undefined
    }));
    return { streams, servers: streams.map(stream => ({ id: stream.serverId, label: stream.label })), durationSec: result.durationSec || undefined };
  }

  return {
    home: { async getSections(params, ctx) { const items = []; for (const genre of GENRES) items.push({ id: genre.key, title: genre.name, layout: 'row', imageAspect: 'portrait', items: (await catalogPage(genre, {}, ctx)).items }); return { items, next: null }; } },
    catalog: {
      getCategories() { return GENRES.map(genre => ({ id: genre.key, label: genre.name })); },
      async list({ categoryId, cursor }, ctx) { const genre = GENRES.find(entry => entry.key === categoryId); if (!genre) pluginError(hg, 'INVALID_ARGUMENT', '未知紅果分類'); let state = {}; if (cursor) { try { state = JSON.parse(cursor); } catch { pluginError(hg, 'INVALID_ARGUMENT', '分頁游標無效'); } } const page = await catalogPage(genre, state, ctx); return { items: page.items, next: page.hasMore ? JSON.stringify(page.next) : null }; }
    },
    search: {
      async search({ query }, ctx) { const keyword = normalizeKeyword(query); if (!keyword) return { items: [], next: null }; const [page, names] = await Promise.allSettled([searchWeb(keyword, ctx), searchNames(keyword, ctx)]); if (page.status === 'rejected' && names.status === 'rejected') throw page.reason; const items = [], seen = new Set(); for (const batch of [page.status === 'fulfilled' ? page.value.items : [], names.status === 'fulfilled' ? names.value : []]) for (const item of batch) if (!seen.has(item.id)) { seen.add(item.id); items.push(item); } return { items, next: null, total: page.status === 'fulfilled' ? Math.max(page.value.total, items.length) : items.length }; },
      async suggest({ query }, ctx) { const keyword = normalizeKeyword(query); if (!keyword) return []; const records = await suggestionRecords(keyword, 10, ctx), seen = new Set(), out = []; for (const record of records) { const name = text(object(record).name), key = name.toLowerCase(); if (name && !seen.has(key)) { seen.add(key); out.push(name); } } return out.slice(0, 20); }
    },
    media: {
      async getDetail({ id }, ctx) { const seriesID = parseMediaId(id); if (!seriesID) pluginError(hg, 'INVALID_ARGUMENT', '紅果劇集 ID 無效'); for (const loader of [detailVendor, detailWeb]) { try { return await loader(seriesID, ctx); } catch (error) { cancelled(hg, ctx); } } pluginError(hg, 'UPSTREAM_ERROR', '紅果詳情暫時不可用'); },
      async resolvePlayback({ episodeId }, ctx) { const parsed = parseEpisodeId(episodeId); if (!parsed) pluginError(hg, 'INVALID_ARGUMENT', '紅果分集 ID 無效'); return playbackVendor(parsed.videoID, ctx); },
      matchUrl({ url }) { try { const parsed = new URL(url); if (parsed.hostname !== 'hongguoduanju.com' && parsed.hostname !== 'www.hongguoduanju.com') return null; const detail = parsed.pathname === '/detail' ? parsed.searchParams.get('series_id') : null; if (detail && NUMERIC_ID.test(detail)) return { mediaId: 'hongguo:' + detail }; const player = /^\/player\/([0-9]+)\/([A-Za-z0-9_-]+)$/.exec(parsed.pathname); if (player) return { mediaId: 'hongguo:' + player[1], episodeId: 'hongguo:' + player[1] + ':' + player[2] }; return null; } catch { return null; } }
    }
  };
}
