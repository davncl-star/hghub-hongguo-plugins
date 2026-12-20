import { stableImageRef } from './_shared/cache.js';

export const meta = {
  id: 'zhenguojian.tubesafari',
  name: 'TubeSafari',
  version: '0.6.22',
  protocol: 1,
  kind: 'source',
  description: 'TubeSafari 站源：聚合索引、分類、搜尋與多站播放器解析',
  homepage: 'https://tubesafari.com',
  defaultHeaders: { Referer: 'https://tubesafari.com/' },
  timeouts: { read: 30, playback: 60 },
  linkDomains: ['tubesafari.com', 'www.tubesafari.com']
};

const BASE = 'https://tubesafari.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const CATEGORY = /^\/search\/[a-z0-9-]+$/;

function text(value) { return value == null ? '' : String(value).trim(); }
const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function unescapeHTML(value) {
  return text(value).replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (match, code) => {
    const point = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : code[0] === '#' ? Number(code.slice(1)) : NaN;
    if (Number.isInteger(point)) return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match;
    const decoded = NAMED_ENTITIES[code.toLowerCase()];
    return decoded === undefined ? match : decoded;
  });
}
function stripTags(value) { return unescapeHTML(text(value).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim(); }
function truncate(value, limit) { const chars = [...text(value)]; return chars.length > limit ? chars.slice(0, limit).join('') : chars.join(''); }
function attr(tag, name) {
  const match = new RegExp('\\b' + name + '\\s*=\\s*(["\\u0027])([^"\\u0027]*)\\1', 'i').exec(tag);
  return match ? match[2] : '';
}
function firstAttr(tag, names) { for (const name of names) { const value = attr(tag, name); if (value) return value; } return ''; }
function pluginError(hg, code, message, options) { throw new hg.PluginError(code, message, options); }
function cancelled(hg, ctx) { if (ctx && ctx.signal && ctx.signal.aborted) pluginError(hg, 'CANCELLED', '操作已取消'); }
function cover(value, referer) {
  const url = text(value);
  return /^https?:\/\//i.test(url) ? { url: stableImageRef(url), headers: { Referer: referer || BASE + '/' } } : undefined;
}
function parseMediaID(id) { const value = text(id); return ID.test(value) ? value : null; }
function siteUrl(value) {
  try {
    const url = new URL(value, BASE);
    if (url.protocol !== 'https:' || !/(^|\.)tubesafari\.com$/i.test(url.hostname)) return null;
    return url;
  } catch { return null; }
}

function parseCards(html) {
  const out = [], seen = new Set();
  const segments = html.split(/<div\b[^>]*class=["']vid_li["']/i).slice(1);
  for (const segment of segments) {
    const anchor = /<a\b[^>]*href=["']\/video\?id=([a-zA-Z0-9_-]+)["'][^>]*>/i.exec(segment);
    if (!anchor) continue;
    const id = anchor[1];
    if (seen.has(id)) continue;
    const img = /<img\b[^>]*>/i.exec(segment)?.[0];
    if (!img) continue;
    const src = firstAttr(img, ['data-src', 'src']);
    if (!src || src.startsWith('data:')) continue;
    const title = stripTags(/<div\b[^>]*class=["'][^"']*video_title[^"']*["'][^>]*>([\s\S]{0,600}?)<\/div>/i.exec(segment)?.[1] || '') || stripTags(attr(img, 'alt'));
    if (!title) continue;
    const duration = stripTags(/<div\b[^>]*class=["'][^"']*video_length[^"']*["'][^>]*>([\s\S]{0,40}?)<\/div>/i.exec(segment)?.[1] || '');
    seen.add(id);
    const item = { id, title: truncate(title, 256), type: 'movie', category: '视频', cover: cover(unescapeHTML(src)) };
    if (duration) item.badge = duration;
    out.push(item);
  }
  return out;
}

function scriptObject(html, pattern) {
  const match = pattern.exec(html);
  if (!match) return '';
  const start = match.index + match[0].length;
  const stack = [];
  let quoted = false, escape = false;
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (quoted) { if (escape) escape = false; else if (c === '\\') escape = true; else if (c === '"') quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === '{' || c === '[') stack.push(c);
    else if (c === '}' || c === ']') {
      stack.pop();
      if (!stack.length) return html.slice(start, i + 1);
    }
  }
  return '';
}

function decodeVideoFile(value) {
  if (typeof value !== 'string' || value.length > 65536) return '';
  const map = { 'Ѕ': 'S', 'І': 'I', 'Ј': 'J', 'А': 'A', 'В': 'B', 'Е': 'E', 'К': 'K', 'М': 'M', 'Н': 'H', 'О': 'O', 'Р': 'P', 'С': 'C', 'Х': 'X', ',': '/', '.': '+', '~': '=' };
  try { return atob(value.replace(/[ЅІЈАВЕКМНОРСХ,.~]/g, c => map[c])); } catch { return ''; }
}

function decipherXh(value) {
  if (typeof value !== 'string' || value.length > 16384) return '';
  const decode = hex => {
    if (!/^[a-f0-9]{12,}$/i.test(hex) || hex.length % 2) return '';
    const bytes = hex.match(/../g).map(x => parseInt(x, 16));
    const algorithm = bytes[0];
    let state = bytes[1] | bytes[2] << 8 | bytes[3] << 16 | bytes[4] << 24, out = '';
    for (const byte of bytes.slice(5)) {
      let n;
      switch (algorithm) {
        case 1: state = (Math.imul(state, 1664525) + 1013904223) | 0; n = state; break;
        case 2: state ^= state << 13; state ^= state >>> 17; state ^= state << 5; n = state; break;
        case 3:
          state = (state + 0x9e3779b9) | 0; n = state; n ^= n >>> 16;
          n = Math.imul(n, 0x85ebca77); n ^= n >>> 13; n = Math.imul(n, 0xc2b2ae3d); n ^= n >>> 16; break;
        case 4:
          state = (state + 0x6d2b79f5) | 0; n = state << 7 | state >>> 25;
          n = (n + 0x9e3779b9) | 0; n ^= n >>> 11; n = Math.imul(n, 0x27d4eb2d); break;
        case 5: state ^= state << 7; state ^= state >>> 9; state ^= state << 8; state = (state + 0xa5a5a5a5) | 0; n = state; break;
        case 6: state = (Math.imul(state, 0x2c9277b5) + 0xac564b05) | 0; n = (state ^ state >>> 18) >>> (state >>> 27 & 31); break;
        case 7: state = (state + 0x9e3779b9) | 0; n = Math.imul(state ^ state << 5, 0x7feb352d); n ^= n >>> 15; n = Math.imul(n, 0x846ca68b); break;
        default: return '';
      }
      out += String.fromCharCode(byte ^ (n & 255));
    }
    return out;
  };
  if (/^[a-f0-9]+$/i.test(value)) return decode(value);
  try {
    const u = new URL(value), parts = u.pathname.split('/');
    if (/^[a-f0-9]{12,}$/i.test(parts[1])) {
      const path = decode(parts[1]);
      if (!path) return '';
      parts[1] = path; u.pathname = parts.join('/');
    }
    return u.href;
  } catch { return ''; }
}

function mediaUrl(value, base) {
  const raw = text(value);
  if (!raw) return null;
  try {
    const url = new URL(raw, base);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null;
    return url.href;
  } catch { return null; }
}

export default function createPlugin(hg) {
  async function request(url, ctx, options = {}) {
    cancelled(hg, ctx);
    const response = await hg.http.fetch({
      url, method: 'GET',
      headers: { 'User-Agent': UA, Referer: options.referer || BASE + '/', ...(options.headers || {}) },
      responseType: options.json ? 'json' : 'text',
      signal: ctx && ctx.signal, timeoutMs: options.timeoutMs || 28000, maxBytes: 8 * 1024 * 1024, retry: 1, credentials: 'omit'
    });
    if (!response.ok) pluginError(hg, 'UPSTREAM_ERROR', 'TubeSafari 请求失败', { details: { status: response.status } });
    if (options.json) {
      const data = response.data;
      if (data && typeof data === 'object') return data;
      try { return JSON.parse(text(data)); } catch { pluginError(hg, 'PARSE', 'TubeSafari 回應格式錯誤'); }
    }
    return { body: text(response.data), url: text(response.url) || url };
  }
  async function categoriesFromPage(ctx) {
    const categories = [];
    const seen = new Set();
    const { body } = await request(BASE + '/categories', ctx);
    const segments = body.split(/<div\b[^>]*class=["']vid_li["']/i).slice(1);
    for (const segment of segments) {
      const match = /<a\b[^>]*href=["'](\/search\/[a-z0-9-]+)["']/i.exec(segment);
      if (!match) continue;
      const path = unescapeHTML(match[1]);
      if (seen.has(path) || !CATEGORY.test(path)) continue;
      const label = stripTags(/<div\b[^>]*class=["'][^"']*video_title[^"']*["'][^>]*>([\s\S]{0,200}?)<\/div>/i.exec(segment)?.[1] || '');
      if (!label || label.length > 60) continue;
      seen.add(path);
      categories.push({ id: path, label: truncate(label, 60) });
      if (categories.length >= 60) break;
    }
    return categories;
  }
  async function videoPage(id, ctx) {
    const work = parseMediaID(id);
    if (!work) pluginError(hg, 'INVALID_ARGUMENT', '无效的作品 ID');
    const { body } = await request(BASE + '/video?id=' + encodeURIComponent(work), ctx);
    return { work, html: body };
  }
  async function playerVariants(playerUrl, ctx) {
    let url;
    try { url = new URL(playerUrl); } catch { pluginError(hg, 'PARSE', '播放器地址无效'); }
    if (url.protocol !== 'https:' || url.username || url.password || url.port) pluginError(hg, 'PARSE', '播放器地址无效');
    const host = url.hostname.replace(/^www\./, '');
    const origin = url.origin;
    const { body, url: finalUrl } = await request(url.href, ctx, { referer: origin + '/' });
    const base = (() => { try { return new URL(finalUrl).origin; } catch { return origin; } })();
    const out = [];
    const add = (value, quality, label, format, referer) => {
      const media = mediaUrl(value, base);
      if (!media || out.some(entry => entry.url === media)) return;
      out.push({ url: media, kind: 'media', format, label: label || (quality ? quality + 'P' : format.toUpperCase()), ...(quality ? { height: quality } : {}), headers: { Referer: referer || origin + '/', 'User-Agent': UA } });
    };
    if (/pornhub\.com$/.test(host)) {
      const data = scriptObject(body, /"mediaDefinitions"\s*:\s*(?=\[)/);
      let definitions = [];
      try { definitions = JSON.parse(data); } catch { definitions = []; }
      const scored = [];
      for (const entry of Array.isArray(definitions) ? definitions : []) {
        const value = text(entry && entry.videoUrl);
        if (!value) continue;
        const height = Number(entry && entry.height) || Number(entry && entry.quality) || 0;
        const hls = entry.format === 'hls' && /\.m3u8/.test(value);
        if (!hls && (entry.format !== 'mp4' || entry.remote)) continue;
        scored.push({ value, height, hls });
      }
      scored.sort((a, b) => (b.hls - a.hls) || (b.height - a.height));
      for (const entry of scored) add(entry.value, entry.height, entry.height ? entry.height + 'P' : '', entry.hls ? 'hls' : 'progressive', 'https://www.pornhub.com/');
    } else if (/xvideos\.com$/.test(host)) {
      for (const [method, label] of [['setVideoUrlHigh', '高清'], ['setVideoUrlLow', '标清']]) {
        const match = new RegExp('html5player\\.' + method + '\\([\'"]([^\'"\\s]+)[\'"]\\)').exec(body);
        if (match) add(match[1].replace(/\\\//g, '/'), 0, label, /\.m3u8/.test(match[1]) ? 'hls' : 'progressive', origin + '/');
      }
    } else if (/xhamster\.com$|xh\.partners$|xh\.video$|xhsocial\.com$/.test(host)) {
      const initials = scriptObject(body, /window\.initials\s*=\s*(?=\{)/);
      let data = null;
      try { data = JSON.parse(initials); } catch { data = null; }
      const sources = data && data.xplayerSettings && data.xplayerSettings.sources;
      if (sources) {
        const standard = sources.standard && Array.isArray(sources.standard.h264) ? sources.standard.h264 : [];
        for (const entry of standard) {
          const quality = parseInt(entry && entry.quality, 10) || 0;
          for (const raw of [entry && entry.url, entry && entry.fallback]) {
            const decoded = decipherXh(text(raw));
            if (decoded) add(decoded, quality, quality ? quality + 'P' : '', /\.m3u8/.test(decoded) ? 'hls' : 'progressive', origin + '/');
          }
        }
        if (sources.hls && sources.hls.url) {
          const decoded = decipherXh(text(sources.hls.url));
          if (decoded) add(decoded, 0, 'HLS', 'hls', origin + '/');
        }
      }
    } else {
      const constants = (() => {
        const raw = scriptObject(body, /window\.constants\s*=\s*(?=\{)/);
        try { return JSON.parse(raw); } catch { return null; }
      })();
      const query = constants && constants.query ? constants.query : {};
      const videoId = text(query.video_id);
      if (!videoId) pluginError(hg, 'UNSUPPORTED', '此影片暂无可用播放地址');
      const lifetime = text(query.lifetime) || '8640000';
      const data = await request(base + '/api/videofile.php?video_id=' + encodeURIComponent(videoId) + '&lifetime=' + encodeURIComponent(lifetime), ctx, { json: true });
      const entries = Array.isArray(data) ? data.slice(0, 16) : [];
      const rank = format => format === '_hq.mp4' ? 3 : format === '.mp4' ? 2 : 1;
      const candidates = [];
      for (const entry of entries) {
        const format = Array.isArray(entry && entry.format) ? entry.format[0] : text(entry && entry.format);
        if (!['.mp4', '_hq.mp4', '_sd.mp4', '_lq.mp4'].includes(format)) continue;
        const decoded = decodeVideoFile(entry && entry.video_url);
        if (!decoded) continue;
        candidates.push({ decoded, rank: rank(format), label: format === '_hq.mp4' ? '高清' : format === '.mp4' ? 'MP4' : '标清' });
      }
      candidates.sort((a, b) => b.rank - a.rank);
      for (const entry of candidates) add(entry.decoded, 0, entry.label, /\.m3u8/.test(entry.decoded) ? 'hls' : 'progressive', base + '/');
    }
    if (!out.length) pluginError(hg, 'UNSUPPORTED', '此影片暂无可用播放地址');
    out[0].preferred = true;
    return out;
  }

  return {
    catalog: {
      async getCategories(params, ctx) {
        return categoriesFromPage(ctx);
      },
      async list({ categoryId }, ctx) {
        let category = text(categoryId);
        if (!CATEGORY.test(category)) {
          const categories = await categoriesFromPage(ctx);
          category = categories[0] ? categories[0].id : '';
        }
        if (!category) pluginError(hg, 'NOT_FOUND', 'TubeSafari 暂无分类');
        const { body } = await request(BASE + category, ctx);
        return { items: parseCards(body), next: null };
      }
    },
    search: {
      async search({ query, cursor }, ctx) {
        const keyword = truncate(query, 80).trim();
        if (!keyword) return { items: [], next: null, total: 0 };
        const state = cursor ? JSON.parse(cursor) : { page: 1 };
        if (state.page > 1) {
          const data = await request(BASE + '/api?method=search&query=' + encodeURIComponent(keyword) + '&sort=best&page=' + (state.page - 1), ctx, { json: true });
          const items = parseCards(text(data.html));
          const hasNext = Number(data.results_remaining) > 0;
          return { items, next: hasNext ? JSON.stringify({ page: state.page + 1, query: keyword }) : null, total: items.length };
        }
        const { body } = await request(BASE + '/search?query=' + encodeURIComponent(keyword) + '&sort=best', ctx);
        const items = parseCards(body);
        const hasNext = /class=["'][^"']*more_videos/i.test(body);
        return { items, next: hasNext ? JSON.stringify({ page: 2, query: keyword }) : null, total: items.length };
      }
    },
    media: {
      async getDetail({ id }, ctx) {
        const { work, html } = await videoPage(id, ctx);
        const title = stripTags(/<title>([\s\S]*?)<\/title>/i.exec(html)?.[1] || '').replace(/\s*-\s*Tubesafari\.com\s*$/i, '');
        const coverUrl = attr(/<meta\b[^>]*property=["']og:image["'][^>]*>/i.exec(html)?.[0] || '', 'content') || attr(/<meta\b[^>]*name=["']twitter:image["'][^>]*>/i.exec(html)?.[0] || '', 'content');
        const description = attr(/<meta\b[^>]*property=["']og:description["'][^>]*>/i.exec(html)?.[0] || '', 'content') || attr(/<meta\b[^>]*name=["']description["'][^>]*>/i.exec(html)?.[0] || '', 'content');
        return {
          id: work, title: truncate(title || work, 256), type: 'movie', category: '视频',
          cover: cover(unescapeHTML(coverUrl)),
          description: truncate(unescapeHTML(description), 1000),
          tags: [],
          playlists: [{ id: 'main', label: '正片', episodes: [{ id: work, index: 1, title: '正片' }] }],
          episodeCount: 1
        };
      },
      async resolvePlayback({ episodeId }, ctx) {
        const { work, html } = await videoPage(episodeId, ctx);
        const iframe = /<iframe\b[^>]*id=["']video2["'][^>]*>/i.exec(html)?.[0];
        const target = iframe ? unescapeHTML(attr(iframe, 'src')) : '';
        if (!target) pluginError(hg, 'UNSUPPORTED', '此影片暂无可用播放地址');
        const streams = await playerVariants(target, ctx);
        return { streams, expiresAt: Date.now() + 3600000, playPage: BASE + '/video?id=' + encodeURIComponent(work) };
      },
      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (!/(^|\.)tubesafari\.com$/i.test(parsed.hostname) || parsed.pathname !== '/video') return null;
          const id = parsed.searchParams.get('id');
          return id && ID.test(id) ? { mediaId: id } : null;
        } catch { return null; }
      }
    }
  };
}
