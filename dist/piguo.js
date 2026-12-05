globalThis.fetch = globalThis.fetch || ((url, options) => globalThis.__hghubFetch ? globalThis.__hghubFetch(url, options) : Promise.reject(new Error("host fetch is not ready")));
// src/_shared/cache.js — 單檔外掛共用的輕量快取層（由 scripts/build.mjs 內嵌）
// 純函式模組：不 import、不相依 host 以外的全域。
function createCache(hg, namespace, options = {}) {
  const clock = typeof options.now === 'function' ? options.now : () => Date.now();
  const prefix = String(namespace || 'cache') + '.';
  const memory = new Map();
  const inflight = new Map();
  const defaultTtlSec = options.ttlSec || 3600;

  function keyOf(key) { return prefix + (key === '' ? '' : String(key)); }

  function decode(raw) {
    if (!raw || typeof raw !== 'object') return null;
    let current = raw;
    for (let depth = 0; depth < 4; depth++) {
      if (typeof current.at === 'number' && 'v' in current) return current;
      const row = current && typeof current === 'object' ? current : {};
      if ('value' in row && typeof row.value === 'object') { current = row.value; continue; }
      if ('v' in row && typeof row.v === 'object' && current.at == null) { current = row.v; continue; }
      return null;
    }
    return null;
  }

  async function readStorage(key) {
    try {
      const raw = await hg.storage.get(keyOf(key));
      const record = decode(raw);
      if (record) return record;
      // 相容既有 {t,v} / {value} 外包裝：轉成 helper 內部格式。at=0 表示舊值已過期可 SWR 更新。
      let current = raw;
      for (let depth = 0; depth < 4; depth++) {
        if (current && typeof current === 'object' && 'at' in current && 'v' in current) return { v: current.v, at: Number(current.at) };
        const row = current && typeof current === 'object' ? current : {};
        if ('value' in row && typeof row.value === 'object') { current = row.value; continue; }
        if ('v' in row && row.t != null) return { v: row.v, at: 0 };
        break;
      }
      return null;
    } catch { return null; }
  }

  async function writeStorage(key, value, ttlSec) {
    const record = { v: value, at: clock() };
    memory.set(key, record);
    try { await hg.storage.set(keyOf(key), record, { ttlSec: ttlSec || defaultTtlSec }); } catch {}
    return record;
  }

  // loader: () => Promise<value>。SWR：過期先回，背景更新。
  async function get(key, loader, settings = {}) {
    const maxAgeMs = settings.maxAgeMs == null ? (options.maxAgeMs || 300000) : settings.maxAgeMs;
    const swrMs = settings.swrMs == null ? (options.swrMs || 86400000) : settings.swrMs;
    const ttlSec = settings.ttlSec || defaultTtlSec;
    const now = clock();
    const cached = decode(memory.get(key)) || await readStorage(key);
    const currentAt = cached ? cached.at : now;
    if (cached && Number.isFinite(cached.at)) {
      // 舊格式 {t,v} 沒有時間戳，相容既有行為：直接使用其值。
      if (cached.at === 0) return { value: cached.v, stale: false, refreshing: false };
      const age = now - (Number.isFinite(currentAt) ? currentAt : cached.at);
      if (age >= 0 && age < maxAgeMs) return { value: cached.v, stale: false, refreshing: false };
      if (age >= 0 && age < swrMs) {
        // 背景更新：不阻塞回傳；同一 key 同時只跑一個 refresh。
        if (!inflight.has(key)) {
          const task = Promise.resolve().then(loader).then(value => writeStorage(key, value, ttlSec)).catch(() => null).finally(() => { inflight.delete(key); });
          inflight.set(key, task);
        }
        return { value: cached.v, stale: true, refreshing: true };
      }
    }
    // 沒快取或已超過 SWR 視窗：阻塞等待。
    if (inflight.has(key)) {
      const fresh = await inflight.get(key);
      if (fresh) return { value: fresh.v, stale: false, refreshing: false };
    }
    const value = await loader();
    const record = await writeStorage(key, value, ttlSec);
    return { value: record.v, stale: false, refreshing: false };
  }

  async function set(key, value, ttlSec) {
    const record = await writeStorage(key, value, ttlSec);
    return record.v;
  }

  async function invalidate(key) {
    memory.delete(key);
    inflight.delete(key);
    try { await hg.storage.delete(keyOf(key)); } catch {}
  }

  async function invalidatePrefix(prefixOnly) {
    const p = prefix + String(prefixOnly || '');
    for (const key of [...memory.keys()]) if (key.startsWith(prefixOnly || '')) memory.delete(key);
    try {
      const keys = typeof hg.storage.keys === 'function' ? await hg.storage.keys(p) : [];
      await Promise.all(keys.map(key => hg.storage.delete(key).catch(() => {})));
    } catch {}
  }

  return { get, set, invalidate, invalidatePrefix, keyOf };
}

// 一般封面 ImageRef 穩定性：把 URL 標準化，禁止時戳／亂數 query 破壞 host 變換快取鍵。
function stableImageRef(url, headers) {
  const raw = String(url == null ? '' : url).trim();
  if (!raw) return '';
  if (/^data:/i.test(raw)) return raw; // data URI 本身穩定
  const parsed = /^https?:\/\//i.test(raw) ? raw : null;
  if (!parsed) return raw; // 相對路徑由 host 解析，不改動
  try {
    const u = new URL(parsed);
    // 移除常見破壞快取的追蹤參數；保留其餘查詢（可能是簽章／資源 ID）。
    for (const key of ['t', '_t', 'ts', '_ts', 'timestamp', 'rand', 'random', 'nonce']) u.searchParams.delete(key);
    u.hash = '';
    return u.toString();
  } catch { return raw; }
}

// HPP source plugin: 皮果 (maccms-type duanju source).
// Base URL / category tokens / path styles are upstream public site constants,
// not user credentials. No user credential, signed URL or API key is stored.
export const meta = {
  id: 'zhenguojian.piguo',
  title: '皮果',
  name: '皮果',
  version: '0.6.11',
  protocol: 1,
  kind: 'source',
  description: '皮果：短劇 maccms 網頁站源',
  homepage: 'https://ptt.red/',
  defaultHeaders: { Referer: 'https://ptt.red/' },
  timeouts: { read: 30, detail: 30, playback: 30 }
};

const PROFILE = {
  source: 'piguo',
  name: '皮果',
  base: 'https://ptt.red',
  hosts: ["ptt.red","www.ptt.red"],
  categories: [{"id":"67","label":"爽剧"},{"id":"68","label":"言情"},{"id":"70","label":"穿越"},{"id":"71","label":"悬疑"},{"id":"73","label":"古装"},{"id":"80","label":"都市"},{"id":"84","label":"甜宠"},{"id":"85","label":"恋爱"},{"id":"74","label":"其他"}],
  defaultCategory: '67',
  catalogURL(category, page) {
      const c = category || '67';
      return SITE + '/p/66/c/' + encodeURIComponent(c) + (page <= 1 ? '' : '?year=&page=' + page);
    },
  searchURL(keyword) { return SITE + '/q/' + encodeURIComponent(keyword) + '?page=1'; },
  detailPaths: ["/{id}","/p/66/d/{id}","/movie/{id}"]
};
const SITE = PROFILE.base;
// 上游公開頁面使用的通用瀏覽器 UA，不是使用者憑證。
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const CARD_CLASSES = ['card', 'col-lg-2', 'col-xl-2', 'module-item', 'module-poster-item', 'public-list-box', 'videoBox', 'detail-list-item', 'col-md-6', 'col-6', 'listItem', 'FeaturedList_featuredItem', 'BrowseList_listItem', 'SecondList_secondListItem', 'vodlist__item', 'v_list', 'entry-wrapper', 'TagBookList_tagItem'];
const PLAYLIST_CLASSES = ['content__playlist', 'playlink', 'pcDrama_catalogItem', 'catalogItem', 'playlist', 'tab-pane', 'playList'];
const REMARK_CLASSES = ['meta-post-type2', 'imagelabel', 'module-item-note', 'pic-text', 'lastChapter', 'SecondList_totalChapterNum', 'SecondList_bookType'];
const DETAIL_LINK = /(?:voddetail|zywdetail|zywview|xzyxvd|xzyxvt|detail|vod|show|drama|movie|tv|p\/66\/d)\//i;
const PLAY_LINK = /(?:^|\/)(?:vod\/)?play\/|\/vodplay\/|\/drama-play|episode_id=/i;

function object(value) { return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
function list(value) { return Array.isArray(value) ? value : []; }
function text(value) { return value == null ? '' : String(value).trim(); }
function firstText(...values) { for (const value of values) { const out = text(value); if (out) return out; } return ''; }
function integer(value) { const n = Number(value); return Number.isSafeInteger(n) && n > 0 ? n : 0; }
function pluginError(hg, code, message, options) { throw new hg.PluginError(code, message, options); }
function cancelled(hg, ctx) { if (ctx && ctx.signal && ctx.signal.aborted) pluginError(hg, 'CANCELLED', '操作已取消'); }
function truncate(value, limit) { const chars = [...text(value)]; return chars.length > limit ? chars.slice(0, limit).join('') : chars.join(''); }
function regexExec(pattern, input) { const match = pattern.exec(input); return match ? match.slice(1) : null; }
function numericID(value) { const raw = text(value); return /^[0-9]{1,64}$/.test(raw) && integer(raw) > 0; }
const SHA256_K = [
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
];
// PoW 需大量 SHA-256；此純 JS 實作避免每次 host IPC 被插件呼叫中斷。
function sha256Hex(hg, value) {
  const bytes = hg.codec.utf8Encode(typeof value === 'string' ? value : String(value));
  const bitLen = bytes.length * 8;
  const padded = new Uint8Array((Math.floor((bytes.length + 8) / 64) + 1) * 64);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  padded[padded.length - 4] = (bitLen / 0x1000000) & 0xff;
  padded[padded.length - 3] = (bitLen >>> 16) & 0xff;
  padded[padded.length - 2] = (bitLen >>> 8) & 0xff;
  padded[padded.length - 1] = bitLen & 0xff;
  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const ror = (x, n) => ((x >>> n) | (x << (32 - n))) >>> 0;
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i++) {
      const at = offset + i * 4;
      w[i] = ((padded[at] << 24) | (padded[at + 1] << 16) | (padded[at + 2] << 8) | padded[at + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15], y = w[i - 2];
      const s0 = (ror(x, 7) ^ ror(x, 18) ^ (x >>> 3)) >>> 0;
      const s1 = (ror(y, 17) ^ ror(y, 19) ^ (y >>> 10)) >>> 0;
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, hh = h7;
    for (let i = 0; i < 64; i++) {
      const s1 = (ror(e, 6) ^ ror(e, 11) ^ ror(e, 25)) >>> 0;
      const ch = ((e & f) ^ (~e & g)) >>> 0;
      const t1 = (hh + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = (ror(a, 2) ^ ror(a, 13) ^ ror(a, 22)) >>> 0;
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const t2 = (s0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + hh) >>> 0;
  }
  const digest = new Uint8Array(32);
  const words = [h0, h1, h2, h3, h4, h5, h6, h7];
  for (let i = 0; i < 8; i++) {
    const v = words[i];
    digest[i * 4] = (v >>> 24) & 0xff; digest[i * 4 + 1] = (v >>> 16) & 0xff;
    digest[i * 4 + 2] = (v >>> 8) & 0xff; digest[i * 4 + 3] = v & 0xff;
  }
  return hg.codec.hexEncode(digest);
}
// 上游 CDNLah 挑戰：先回報通用瀏覽器指紋，再以公開 SHA-256 nonce 工作量證明換取 Cookie。
// 以下指紋欄位是通用瀏覽器描述，不是任何使用者憑據。
function cdnlahFingerprint(params) {
  const get = key => (params ? params.get(key) || '' : '');
  return {
    ua: UA, platform: 'Win32', language: 'zh-CN', languages: ['zh-CN', 'zh', 'en'],
    hardware_concurrency: 8, device_memory: 8, max_touch_points: 5, webdriver: false, plugins_count: 5,
    screen_width: 1920, screen_height: 1080, color_depth: 24, avail_width: 1920, avail_height: 1040,
    device_pixel_ratio: 1, canvas_hash: '-1234567',
    webgl_renderer: 'ANGLE (NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0)',
    webgl_vendor: 'Google Inc. (NVIDIA)', audio_hash: 'a71846d8', fonts_count: 42,
    cookie_enabled: true, local_storage: true, session_storage: true, collect_ms: 120,
    _n: get('n'), _t: parseInt(get('t'), 10) || 0, _s: get('s')
  };
}
async function passCdnlahChallenge(hg, html, ctx, timeoutMs) {
  try {
    const configMatch = /id=["']__cdnlah_pow_config["'][^>]*>([^<]*)</i.exec(html);
    if (!configMatch) return false;
    const config = JSON.parse(configMatch[1]);
    const seed = text(config.seed);
    const difficulty = Math.min(integer(config.difficulty) || 4, 8);
    if (!seed) return false;
    let fpURL = '';
    for (const match of html.matchAll(/src=["']([^"']+)["']/gi)) {
      if (match[1].indexOf('__cdnlah/fp.js') >= 0) { fpURL = match[1]; break; }
    }
    const params = fpURL ? new URL(fpURL, SITE + '/').searchParams : null;
    const fpResponse = await hg.http.fetch({
      url: SITE + '/__cdnlah/fp', method: 'POST', body: { json: cdnlahFingerprint(params) },
      headers: { 'User-Agent': UA, 'Content-Type': 'application/json', Origin: SITE, Referer: SITE + '/' },
      responseType: 'text', signal: ctx ? ctx.signal : undefined, timeoutMs, retry: 0
    });
    if (!fpResponse.ok && fpResponse.status !== 204) return false;
    // difficulty 4 約需 6.5 萬次 SHA-256；必須用同檔純 JS 實作，逐次 host IPC 會拖到逾時。
    const prefix = '0'.repeat(difficulty);
    let counter = 0, nonce = '', found = false;
    while (counter < 2000000) {
      counter++;
      nonce = counter.toString(16);
      while (nonce.length < 16) nonce = '0' + nonce;
      if (sha256Hex(hg, seed + nonce).slice(0, difficulty) === prefix) { found = true; break; }
      if (counter % 2048 === 0) await Promise.resolve();
    }
    if (!found) return false;
    const form = {
      seed, nonce, redirect: text(config.redirect) || '/', challenge_cookie: text(config.challenge_cookie)
    };
    form[text(config.metadata_field) || 'challenge_metadata'] = text(config.metadata_token);
    const verify = await hg.http.fetch({
      url: new URL(text(config.verify_path) || '/__cdnlah/pow/verify', SITE + '/').href,
      method: 'POST', body: { form },
      headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded', Origin: SITE, Referer: SITE + '/' },
      responseType: 'text', signal: ctx ? ctx.signal : undefined, timeoutMs, retry: 0
    });
    return verify.ok || verify.status === 302;
  } catch { return false; }
}

function decodeEntities(value) {
  return text(value)
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)));
}
function stripTags(value) { return decodeEntities(text(value).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')); }
function attr(tag, name) {
  const match = new RegExp('\\b' + name + '\\s*=\\s*([\\"\'])([\\s\\S]*?)\\1', 'i').exec(tag);
  return match ? decodeEntities(match[2]) : '';
}
function tagText(tag) { return stripTags(tag.replace(/^<[^>]*>/, '').replace(/<\/[^>]*>$/, '')); }
function absoluteURL(value, base) {
  const raw = decodeEntities(value);
  if (!raw || /^(?:javascript|data|#)/i.test(raw)) return '';
  try { return new URL(raw, base || SITE + '/').href; } catch { return ''; }
}
function cleanTitle(raw) {
  let out = stripTags(raw);
  const cut = /^([\s\S]*?)\s+(?:-\s|_ )/.exec(out);
  if (cut) out = cut[1].trim();
  for (const suffix of ['在线观看', '免费观看', '高清完整版', '完整版', '全集', '在线播放', '高清', '免费']) {
    while (out.length > suffix.length && out.endsWith(suffix)) out = out.slice(0, -suffix.length).trim();
  }
  out = out.replace(/^[-_|·—\s]+|[-_|·—\s]+$/g, '');
  return out || stripTags(raw);
}
function episodeNumber(raw, fallback) {
  const match = /(?:第\s*0*(\d+)\s*[集话期])|(?:更新至|共|全)\s*0*(\d+)\s*[集话期]|(?:episode|ep)\s*#?\s*0*(\d+)/i.exec(text(raw));
  if (match) for (const group of match.slice(1)) if (group && integer(group) > 0) return integer(group);
  return integer(raw) || fallback || 1;
}
function isDetailHref(link) {
  const raw = decodeEntities(link);
  if (DETAIL_LINK.test(raw)) return true;
  try {
    const parsed = new URL(raw, SITE + '/');
    const parts = parsed.pathname.split('/').filter(Boolean);
    return parts.length === 1 && numericID(parts[0].replace(/\.html$/i, ''));
  } catch { return false; }
}
function sourceIDFromURL(link) {
  const raw = decodeEntities(link);
  let path = raw, queryID = '';
  try {
    const parsed = new URL(raw, SITE + '/');
    path = parsed.pathname;
    queryID = parsed.searchParams.get('id') || '';
  } catch {}
  if (numericID(queryID)) return queryID;
  const parts = path.replace(/\.html$/i, '').split('/').filter(Boolean);
  for (let index = parts.length - 1; index >= 0; index--) {
    if (numericID(parts[index])) return parts[index];
    const tail = parts[index].split('-').pop();
    if (numericID(tail)) return tail;
  }
  return '';
}
function anchors(html) {
  const out = [];
  const pattern = /<a\b[^>]*href\s*=\s*(["'])([\s\S]*?)\1[^>]*>[\s\S]*?<\/a>/gi;
  let match;
  while ((match = pattern.exec(html))) out.push({ tag: match[0], href: decodeEntities(match[2]), index: match.index });
  return out;
}
function blockAround(html, index) {
  const back = Math.max(0, index - 4000), prefix = html.slice(back, index);
  const opens = [...prefix.matchAll(/<(li|div)\b[^>]*>/gi)];
  const start = opens.length ? back + opens[opens.length - 1].index : Math.max(0, index - 500);
  const after = html.slice(index, index + 4000);
  const close = /<\/(li|div)>/i.exec(after);
  const end = close ? index + close.index + close[0].length : Math.min(html.length, index + 1500);
  return html.slice(start, end);
}
function containerBlocks(html, classes) {
  const escaped = classes.map(name => name.replace(/[.*+?^$()|[\]\\]/g, '\\$&')).join('|');
  const pattern = new RegExp('<(li|div)\\b[^>]*class="[^"]*(?:' + escaped + ')[^"]*"[^>]*>[\\s\\S]*?<\\/\\1>', 'gi');
  const out = [];
  let match;
  while ((match = pattern.exec(html))) out.push(match[0]);
  return out;
}
function classText(block, classes) {
  const escaped = classes.map(name => name.replace(/[.*+?^$()|[\]\\]/g, '\\$&')).join('|');
  const pattern = new RegExp('class="[^"]*(?:' + escaped + ')[^"]*"[^>]*>([\\s\\S]*?)<\\/', 'i');
  return stripTags(regexExec(pattern, block)?.[0]);
}
function mapCard(block) {
  const links = anchors(block);
  const target = links.find(row => isDetailHref(row.href) && numericID(sourceIDFromURL(row.href)));
  if (!target) return null;
  const seriesID = sourceIDFromURL(target.href);
  let title = cleanTitle(firstText(attr(target.tag, 'title'), attr(target.tag, 'alt'), tagText(target.tag), classText(block, ['vodlist__title', 'module-item-title', 'post-title', 'title'])));
  if (!title) {
    for (const image of block.matchAll(/<img\b[^>]*>/gi)) {
      const alt = attr(image[0], 'alt');
      if (alt) { title = cleanTitle(alt); break; }
    }
  }
  if (!title) return null;
  const detailURL = absoluteURL(target.href, SITE + '/');
  let cover = '';
  for (const image of block.matchAll(/<img\b[^>]*>/gi)) {
    cover = absoluteURL(firstText(attr(image[0], 'data-original'), attr(image[0], 'data-src'), attr(image[0], 'src')), detailURL);
    if (cover) break;
  }
  if (!cover) cover = absoluteURL(firstText(attr(target.tag, 'data-original'), attr(target.tag, 'data-src')), detailURL);
  const remark = classText(block, REMARK_CLASSES);
  const count = episodeNumber(remark, 0);
  const item = {
    id: PROFILE.source + ':' + seriesID,
    title: truncate(title, 256),
    type: 'series',
    description: '',
    category: '短剧'
  };
  if (count > 0) item.episodeCount = count;
  if (remark) item.tags = [truncate(remark, 48)];
  if (cover) item.cover = { url: cover, headers: { Referer: SITE + '/' } };
  return item;
}
function cardsFrom(html) {
  const blocks = containerBlocks(html, CARD_CLASSES);
  const source = !blocks.length ? anchors(html).filter(row => isDetailHref(row.href)).map(row => blockAround(html, row.index)) : blocks;
  const items = [], seen = new Set();
  for (const block of source) {
    const item = mapCard(block);
    if (item && !seen.has(item.id)) { seen.add(item.id); items.push(item); }
  }
  return items;
}
function episodeLinks(html, pageURL, seriesID) {
  // 新版詳情頁的分集是 /{id}/{集數}/{線路} 這種路徑，例如 /644371/2/96；
  // 同一集會有多個線路（96/85/94），只留第一個。
  const episodePath = seriesID ? new RegExp('(?:^|/)' + seriesID + '/(\\d{1,6})(?:/\\d+)?/*$') : null;
  const rows = anchors(html);
  const byNumber = new Map();
  for (const row of rows) {
    const pathMatch = episodePath ? episodePath.exec(row.href) : null;
    if (!pathMatch && !PLAY_LINK.test(row.href)) continue;
    const label = cleanTitle(tagText(row.tag));
    if (!pathMatch && label && /APP|下载/i.test(label)) continue;
    const href = absoluteURL(row.href, pageURL);
    if (!href) continue;
    const number = pathMatch ? integer(pathMatch[1]) : episodeNumber(label, byNumber.size + 1);
    if (!(number > 0) || byNumber.has(number)) continue;
    const title = pathMatch ? (label && /^\d+$/.test(label) ? '第' + number + '集' : label || '第' + number + '集') : label;
    byNumber.set(number, { index: 0, number, title: truncate(title, 256), url: href });
  }
  const episodes = [...byNumber.values()].sort((a, b) => a.number - b.number);
  episodes.forEach((episode, at) => { episode.index = at + 1; });
  return episodes;
}
function decodeUnicode(value) {
  return text(value).replace(/\\?u([0-9a-fA-F]{4})/g, (_, hex) => {
    const code = parseInt(hex, 16);
    return Number.isFinite(code) ? String.fromCodePoint(code) : hex;
  });
}
function playerURL(body) {
  const data = /player_aaaa\s*=\s*(\{[\s\S]*?\})\s*<\/script>/i.exec(body);
  const fields = [
    /<source\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i.exec(body),
    data && /"url"\s*:\s*"([^"]+)"/i.exec(data[1]),
    /\$\.url\s*=\s*"([^"]+)"/i.exec(body),
    /"url"\s*:\s*"([^"]+\.(?:m3u8|mp4)[^"]*)"/i.exec(body),
    /(https?:\/\/[^\s"'<>]+\.(?:m3u8|mp4)[^\s"'<>]*)/i.exec(body)
  ];
  for (const match of fields) {
    if (match && match[1]) return match[1].replace(/\\\//g, '/');
  }
  return '';
}
function normalizePlaybackURL(raw) {
  let out = text(raw).replace(/\\\//g, '/').replace(/^[,，;；]+|[,，;；]+$/g, '').trim();
  if (!out) return '';
  if (out.includes('p.') || out.includes('c1.')) {
    const parts = out.split('/');
    if (parts.length >= 3) {
      const folder = parts[parts.length - 2], decoded = decodeUnicode(folder);
      if (decoded !== folder) return parts.slice(0, parts.length - 2).join('/') + '/' + encodeURIComponent(decoded) + '/index.m3u8';
    }
  }
  return out;
}

export default function createPlugin(hg) {
  async function fetchText(url, ctx, timeoutMs = 30000) {
    cancelled(hg, ctx);
    const request = () => hg.http.fetch({
      url,
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,*/*', 'Accept-Language': 'zh-CN,zh;q=0.9', Referer: SITE + '/' },
      responseType: 'text', signal: ctx ? ctx.signal : undefined, timeoutMs,
      maxBytes: 8 * 1024 * 1024, retry: 1,
      // CDNLah 的通行證靠 Set-Cookie（__cdnlah_fp / _chg_ab）傳遞；credentials:'omit' 會丟棄
      // 這些 Cookie，導致解完挑戰後重試仍被 496，畫面永遠只有骨架卡。
      credentials: 'include'
    });
    let response = await request();
    const body = text(response.data);
    if ((response.status === 496 || /__cdnlah_pow_config|Fingerprint Verification Required/i.test(body)) && await passCdnlahChallenge(hg, body, ctx, timeoutMs)) {
      response = await request();
    }
    if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', PROFILE.name + '暫時不可用', { retryable: response.status >= 500, details: { status: response.status } });
    return text(response.data);
  }

  async function catalog(page, category, ctx) {
    const html = await fetchText(PROFILE.catalogURL(category, page), ctx);
    const items = cardsFrom(html);
    if (!items.length) pluginError(hg, 'UPSTREAM_CHANGED', PROFILE.name + '目錄格式無效或為空');
    return items;
  }

  async function loadDetail(seriesID, ctx) {
    let lastError = null;
    for (const path of PROFILE.detailPaths) {
      const url = SITE + path.replace('{id}', seriesID);
      let html;
      try { html = await fetchText(url, ctx); }
      catch (error) {
        if (error && error.code === 'CANCELLED') throw error;
        lastError = error;
        continue;
      }
      const episodes = episodeLinks(html, url, seriesID);
      if (!episodes.length) { lastError = new Error('未解析到分集列表'); continue; }
      const metaTag = regexExec(/<meta\b[^>]*name\s*=\s*["']description["'][^>]*>/i, html)?.[0];
      const title = cleanTitle(firstText(
        classText(html, ['module-info-heading', 'detail-title', 'video-info-title', 'page-title']),
        regexExec(/<title\b[^>]*>([\s\S]*?)<\/title>/i, html)?.[0]
      ));
      if (!title) { lastError = new Error('未解析到標題'); continue; }
      const description = truncate(firstText(
        classText(html, ['module-info-introduction-content', 'detail-content', 'video-info-content', 'introduction_introEllipsis']),
        metaTag ? attr(metaTag, 'content') : ''
      ), 2000);
      let cover = '';
      const pic = containerBlocks(html, ['module-item-pic', 'detail-pic', 'video-info-pic', 'pic']);
      for (const block of pic.length ? pic : [html]) {
        for (const image of block.matchAll(/<img\b[^>]*>/gi)) {
          cover = absoluteURL(firstText(attr(image[0], 'data-original'), attr(image[0], 'data-src'), attr(image[0], 'src')), url);
          if (cover) break;
        }
        if (cover) break;
      }
      const category = truncate(classText(html, ['module-info-tag-link', 'detail-tag', 'video-info-actor']), 256);
      const item = { id: PROFILE.source + ':' + seriesID, title: truncate(title, 256), type: 'series', description, category: category || '短剧' };
      if (cover) item.cover = { url: cover, headers: { Referer: SITE + '/' } };
      return { item, episodes };
    }
    pluginError(hg, 'UPSTREAM_CHANGED', PROFILE.name + '詳情無法解析' + (lastError ? '：' + text(lastError.message).slice(0, 120) : ''));
  }

  function parseSeries(id) {
    const parts = text(id).split(':');
    const raw = parts[0] === PROFILE.source ? parts[1] : parts[0];
    return numericID(raw) ? raw : '';
  }
  function parseEpisode(id) {
    const parts = text(id).split(':');
    const raw = parts[0] === PROFILE.source ? parts[1] : parts[0];
    if (parts.length < 3 || !numericID(raw) || !integer(parts[2])) return null;
    return { seriesID: raw, number: integer(parts[2]) };
  }
  function normalizeCategory(categoryId) {
    const value = text(categoryId);
    return value === 'default' ? '' : value;
  }

  const plugin = {
    home: {
      async getSections(params, ctx) {
        const sections = [];
        for (const category of PROFILE.categories.slice(0, 3)) {
          const items = await catalog(1, normalizeCategory(category.id), ctx);
          sections.push({ id: category.id, title: category.label, layout: 'row', imageAspect: 'landscape', items });
        }
        return { items: sections, next: null };
      }
    },
    catalog: {
      getCategories() { return PROFILE.categories.map(category => ({ ...category })); },
      async list({ categoryId, cursor }, ctx) {
        const category = normalizeCategory(categoryId);
        let state = {};
        if (cursor) { try { state = JSON.parse(cursor); } catch { pluginError(hg, 'INVALID_ARGUMENT', '分頁游標無效'); } }
        if (!state || typeof state !== 'object' || Array.isArray(state)) pluginError(hg, 'INVALID_ARGUMENT', '分頁游標無效');
        const page = integer(state.page) || 1;
        const items = await catalog(page, category, ctx);
        return { items, next: JSON.stringify({ page: page + 1, categoryId: text(categoryId) }), total: items.length };
      }
    },
    search: {
      async search({ query }, ctx) {
        const keyword = truncate(query, 80);
        if (!keyword) return { items: [], next: null, total: 0 };
        const html = await fetchText(PROFILE.searchURL(keyword), ctx);
        const items = cardsFrom(html);
        return { items, next: null, total: items.length };
      }
    },
    media: {
      async getDetail({ id }, ctx) {
        const seriesID = parseSeries(id);
        if (!seriesID) pluginError(hg, 'INVALID_ARGUMENT', PROFILE.name + ' ID 無效');
        const { item, episodes } = await loadDetail(seriesID, ctx);
        return {
          ...item,
          playlists: [{ id: 'main', episodes: episodes.map(episode => ({
            id: PROFILE.source + ':' + seriesID + ':' + episode.number,
            index: episode.index,
            title: episode.title,
            label: '第' + episode.number + '集'
          })) }]
        };
      },
      async resolvePlayback({ episodeId }, ctx) {
        const parsed = parseEpisode(episodeId);
        if (!parsed) pluginError(hg, 'INVALID_ARGUMENT', PROFILE.name + ' 分集 ID 無效');
        const { episodes } = await loadDetail(parsed.seriesID, ctx);
        const episode = episodes.find(row => row.number === parsed.number);
        if (!episode) pluginError(hg, 'UPSTREAM_CHANGED', PROFILE.name + ' 找不到指定分集');
        const body = await fetchText(episode.url, ctx);
        const address = normalizePlaybackURL(playerURL(body));
        if (!/^https?:\/\//i.test(address)) pluginError(hg, 'UPSTREAM_CHANGED', PROFILE.name + ' 未返回播放位址');
        return {
          streams: [{ url: address, format: /\.m3u8(?:[?#]|$)/i.test(address) ? 'hls' : 'progressive', headers: { Referer: episode.url, 'User-Agent': UA } }],
          servers: [{ id: 'main', label: '主線路' }]
        };
      },
      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (!PROFILE.hosts.includes(parsed.hostname)) return null;
          const seriesID = sourceIDFromURL(parsed.pathname);
          return numericID(seriesID) ? { mediaId: PROFILE.source + ':' + seriesID } : null;
        } catch { return null; }
      }
    }
  };
  plugin.matchUrl = plugin.media.matchUrl;
  return plugin;
}