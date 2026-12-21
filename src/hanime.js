import { stableImageRef } from './_shared/cache.js';

export const meta = {
  id: 'zhenguojian.hanimetv', name: 'Hanime.tv', version: '0.6.22', protocol: 1, kind: 'source',
  description: '裏番目錄、排行與搜尋；支援應用內 HLS 多畫質播放',
  homepage: 'https://hanime.tv',
  defaultHeaders: { Referer: 'https://hanime.tv/' },
  timeouts: { read: 30, playback: 60 },
  linkDomains: ['hanime.tv', 'www.hanime.tv'],
  network: { mode: 'native', vpnHint: true }
};

const BASE = 'https://hanime.tv';
const API = 'https://guest.freeanimehentai.net/api/v11';
const AUTH = 'https://auth.hanime.tv';
const CSRF = 'https://ct.hanime.tv/csrf-token';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
const SLUG = /^[a-z0-9][a-z0-9-]{1,160}$/;
const PAGE_SIZE = 24;
const DATABASE_TTL = 15 * 60 * 1000;
const HANDSHAKE_KEY = 'htv-insecure-handshake-v1';
const HANDSHAKE_AAD = 'htv-insecure-v1';
const SIGNATURE_SALT = 'Xkdi29';

function text(value) { return typeof value === 'string' ? value : value == null ? '' : String(value); }
function truncate(value, limit) { const out = text(value).trim(); return out.length > limit ? out.slice(0, limit - 1) + '…' : out; }
function stripTags(html) {
  return text(html).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ').trim();
}
function pluginError(hg, code, message, options) { throw new hg.PluginError(code, message, options); }
function cancelled(hg, ctx) { if (ctx && ctx.signal && ctx.signal.aborted) throw new hg.PluginError('CANCELLED', '请求已取消'); }
function mediaID(slug) { return 'hanime:' + slug; }
function parseMediaID(id) {
  const match = /^hanime:([a-z0-9][a-z0-9-]{1,160})(?::(\d+))?$/i.exec(text(id));
  if (!match) return null;
  const part = Number(match[2] || 1);
  return { slug: match[1].toLowerCase(), part: Number.isInteger(part) && part > 0 ? part : 1 };
}
function cover(value) {
  const url = text(value).trim();
  return /^https?:\/\//i.test(url) ? { url: stableImageRef(url) } : undefined;
}
function seconds(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number * 1000) : undefined;
}
function tagsOf(row) {
  const out = [];
  for (const raw of Array.isArray(row && row.tags) ? row.tags : []) {
    const name = text(raw && typeof raw === 'object' ? raw.name : raw).trim();
    if (name) out.push(name);
  }
  return [...new Set(out)];
}
function headerOf(headers, name) {
  for (const key of Object.keys(headers || {})) if (key.toLowerCase() === name) return headers[key];
  return '';
}
function readCursor(hg, cursor, fallback) {
  if (!cursor) return fallback;
  try {
    const state = JSON.parse(cursor);
    return Number.isInteger(state.page) && state.page > 0 ? state : fallback;
  } catch { pluginError(hg, 'INVALID_ARGUMENT', '分页游标无效'); }
}

export default function createPlugin(hg) {
  function b64url(bytes) {
    return hg.codec.base64Encode(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function unb64url(value) {
    const raw = text(value).replace(/-/g, '+').replace(/_/g, '/');
    if (!raw || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) pluginError(hg, 'UPSTREAM_CHANGED', 'Hanime 播放 token 格式已變更');
    return hg.codec.base64Decode(raw + '='.repeat((4 - raw.length % 4) % 4));
  }
  function hex(bytes) { return hg.codec.hexEncode(bytes); }

  async function request(url, ctx, options) {
    cancelled(hg, ctx);
    const settings = options || {};
    const request = {
      url, method: settings.method || 'GET', headers: settings.headers || {}, responseType: 'text',
      signal: ctx && ctx.signal, timeoutMs: settings.timeoutMs || 28000,
      maxBytes: settings.maxBytes || 2 * 1024 * 1024, retry: settings.retry == null ? 1 : settings.retry, credentials: 'omit'
    };
    if (settings.body != null) request.body = settings.body;
    if (settings.cache) request.cache = settings.cache;
    const response = await hg.http.fetch(request);
    if (!response.ok) {
      if (response.status === 404) pluginError(hg, 'NOT_FOUND', '内容不存在', { details: { status: 404 } });
      if (response.status === 429) pluginError(hg, 'RATE_LIMITED', '请求过于频繁', { details: { status: 429 } });
      if (response.status === 403) pluginError(hg, 'INTERACTION_REQUIRED', '上游要求人机验证', { details: { status: 403 } });
      pluginError(hg, 'UPSTREAM_ERROR', 'Hanime 请求失败', { details: { status: response.status } });
    }
    return response;
  }
  async function page(slug, ctx) {
    const url = BASE + '/videos/hentai/' + slug;
    const response = await request(url, ctx, { headers: { Referer: BASE + '/', 'User-Agent': UA }, maxBytes: 4 * 1024 * 1024 });
    const html = text(response.data);
    if (!html) pluginError(hg, 'UPSTREAM_CHANGED', 'Hanime 返回空页面');
    return { url, html };
  }

  let database = null, databaseAt = 0, loading = null;
  async function records(ctx) {
    if (database && Date.now() - databaseAt < DATABASE_TTL) return database;
    if (!loading) {
      loading = (async () => {
        const response = await request(API + '/search_hvs', ctx, {
          headers: { Referer: BASE + '/', 'User-Agent': UA }, maxBytes: 6 * 1024 * 1024, cache: { ttlSec: 900 }
        });
        let payload = null;
        try { payload = JSON.parse(text(response.data)); } catch { payload = null; }
        const rows = Array.isArray(payload) ? payload : payload && payload.data;
        if (!Array.isArray(rows)) pluginError(hg, 'UPSTREAM_CHANGED', 'Hanime 目录格式已变更');
        database = rows.filter(row => row && SLUG.test(text(row.slug)) && text(row.name));
        databaseAt = Date.now();
        return database;
      })().finally(() => { loading = null; });
    }
    return loading;
  }

  function searchable(row) {
    const values = [row.name, row.search_titles, row.description, row.brand, row.tags]
      .map(value => Array.isArray(value) ? value.map(entry => text(entry && typeof entry === 'object' ? entry.name : entry)).join(' ') : text(value));
    return values.join(' ').toLowerCase();
  }
  function select(rows, options) {
    const tag = text(options && options.tag), brand = text(options && options.brand);
    return rows.filter(row => (!tag || tagsOf(row).includes(tag)) && (!brand || text(row.brand) === brand));
  }
  function item(row) {
    const slug = text(row.slug);
    const result = { id: mediaID(slug), title: truncate(row.name, 256), type: 'anime', cover: cover(row.cover_url) };
    const tags = tagsOf(row).slice(0, 8);
    if (tags.length) result.tags = tags;
    if (row.brand) result.author = { id: 'hanime-brand:' + text(row.brand), name: text(row.brand) };
    const published = seconds(row.released_at_unix) || seconds(row.created_at_unix);
    if (published) result.publishedAt = published;
    return result;
  }
  function listing(rows, page, state) {
    const total = rows.length, totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const current = Math.min(Math.max(1, page), totalPages);
    const items = rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE).map(item);
    return {
      items, total,
      next: current < totalPages ? JSON.stringify({ page: current + 1, ...state }) : null
    };
  }
  const SORTERS = {
    popular: (a, b) => Number(b.views || 0) - Number(a.views || 0),
    latest: (a, b) => Number(b.created_at_unix || 0) - Number(a.created_at_unix || 0),
    recent: (a, b) => Number(b.released_at_unix || 0) - Number(a.released_at_unix || 0)
  };

  async function handshake(slug, pageURL, ctx) {
    const csrfResponse = await request(CSRF, ctx, { headers: { Referer: pageURL, Origin: BASE, 'User-Agent': UA }, maxBytes: 64 * 1024, retry: 0 });
    let csrf = '';
    try { csrf = text(JSON.parse(text(csrfResponse.data)).csrf_token); } catch { csrf = ''; }
    if (!csrf) pluginError(hg, 'UPSTREAM_CHANGED', 'Hanime 缺少 CSRF token');
    const key = hg.crypto.digest('sha256', hg.codec.utf8Encode(HANDSHAKE_KEY));
    const aad = hg.codec.utf8Encode(HANDSHAKE_AAD);
    const iv = hg.crypto.randomBytes(12);
    const payload = hg.codec.utf8Encode(JSON.stringify({
      timestamp_unix: Math.floor(Date.now() / 1000), directive: 'htv_player_handshake', slug
    }));
    const sealed = hg.crypto.aesEncrypt({ mode: 'gcm', key, iv, aad }, payload);
    const token = b64url(hg.codec.utf8Encode(JSON.stringify({
      v: 1, alg: 'AES-256-GCM', iv: b64url(iv), tag: b64url(sealed.slice(-16)), data: b64url(sealed.slice(0, -16))
    })));
    let response;
    for (let attempt = 0; attempt < 2; attempt++) {
      const time = String(Math.floor(Date.now() / 1000));
      const signature = hex(hg.crypto.digest('sha256', hg.codec.utf8Encode(time + ',' + SIGNATURE_SALT + ',' + BASE + ',mn2,' + time)));
      response = await hg.http.fetch({
        url: AUTH + '/api/v11/handshake', method: 'POST',
        headers: {
          'Content-Type': 'application/json', Accept: 'application/json', Referer: pageURL, Origin: BASE,
          'User-Agent': UA, 'x-signature-version': 'web2', 'x-time': time, 'x-signature': signature, 'x-csrf-token': csrf
        },
        body: JSON.stringify({ token }), responseType: 'text', signal: ctx && ctx.signal,
        timeoutMs: 30000, maxBytes: 256 * 1024, retry: 0, credentials: 'omit'
      });
      if (response.ok) break;
      let errorId = '';
      try { errorId = text(JSON.parse(text(response.data)).error_id); } catch { errorId = ''; }
      if (attempt || !/^CSRF_ERROR_[1-4]$/.test(errorId)) {
        if (response.status === 403) pluginError(hg, 'INTERACTION_REQUIRED', 'Hanime 要求人机验证', { details: { status: 403 } });
        pluginError(hg, 'UPSTREAM_ERROR', 'Hanime 握手失败', { details: { status: response.status, errorId } });
      }
      const retryCsrf = await request(CSRF, ctx, { headers: { Referer: pageURL, Origin: BASE, 'User-Agent': UA }, maxBytes: 64 * 1024, retry: 0 });
      try { csrf = text(JSON.parse(text(retryCsrf.data)).csrf_token) || csrf; } catch { /* 保留舊 token */ }
    }
    const xtoken = headerOf(response.headers, 'x-token');
    if (!xtoken) pluginError(hg, 'UPSTREAM_CHANGED', 'Hanime 未回传播放 token');
    let envelope = null;
    try { envelope = JSON.parse(hg.codec.utf8Decode(unb64url(xtoken))); } catch { envelope = null; }
    if (!envelope || envelope.v !== 1 || envelope.alg !== 'AES-256-GCM') pluginError(hg, 'UPSTREAM_CHANGED', 'Hanime 播放 token 格式已变更');
    const ciphertext = new Uint8Array([...unb64url(envelope.data), ...unb64url(envelope.tag)]);
    let plain = null;
    try { plain = hg.crypto.aesDecrypt({ mode: 'gcm', key, iv: unb64url(envelope.iv), aad }, ciphertext); } catch { plain = null; }
    if (!plain) pluginError(hg, 'UPSTREAM_CHANGED', 'Hanime 播放资料无法解密');
    let data = null;
    try { data = JSON.parse(hg.codec.utf8Decode(plain)); } catch { data = null; }
    if (!data) pluginError(hg, 'UPSTREAM_CHANGED', 'Hanime 播放资料无法解析');
    return data;
  }

  return {
    home: {
      async getSections(params, ctx) {
        const rows = await records(ctx);
        const sections = [];
        for (const [id, title] of [['popular', '热门'], ['latest', '最新'], ['recent', '最近更新']]) {
          const items = [...rows].sort(SORTERS[id]).slice(0, 12).map(item);
          if (items.length) sections.push({ id, title, layout: 'row', imageAspect: 'portrait', more: true, items });
        }
        return { items: sections, next: null };
      },
      async listSection({ sectionId, cursor }, ctx) {
        if (!SORTERS[sectionId]) pluginError(hg, 'INVALID_ARGUMENT', '未知分区');
        const state = readCursor(hg, cursor, { page: 1 });
        const rows = [...await records(ctx)].sort(SORTERS[sectionId]);
        return listing(rows, state.page, { sectionId });
      }
    },
    catalog: {
      async getCategories() {
        return [{ id: 'all', label: '全部' }, { id: 'popular', label: '热门' }, { id: 'latest', label: '最新' }, { id: 'recent', label: '最近更新' }];
      },
      async getFilters({ categoryId }, ctx) {
        if (categoryId && !['all', 'popular', 'latest', 'recent'].includes(categoryId)) pluginError(hg, 'INVALID_ARGUMENT', '未知分类');
        const rows = await records(ctx);
        const counts = new Map(), brands = new Map();
        for (const row of rows) {
          for (const tag of tagsOf(row)) counts.set(tag, (counts.get(tag) || 0) + 1);
          if (row.brand) brands.set(text(row.brand), (brands.get(text(row.brand)) || 0) + 1);
        }
        const ranking = map => [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 300).map(([value]) => ({ id: value, label: value }));
        return {
          filters: [
            { id: 'tag', label: '标签', multiple: false, options: [{ id: '', label: '全部' }, ...ranking(counts)] },
            { id: 'brand', label: '制作商', multiple: false, options: [{ id: '', label: '全部' }, ...ranking(brands)] }
          ],
          sorts: []
        };
      },
      async list({ categoryId, filters, cursor }, ctx) {
        const key = categoryId || 'all';
        if (!['all', 'popular', 'latest', 'recent'].includes(key)) pluginError(hg, 'INVALID_ARGUMENT', '未知分类');
        const state = readCursor(hg, cursor, { page: 1 });
        const tag = text(filters && filters.tag), brand = text(filters && filters.brand);
        const rows = select(await records(ctx), { tag, brand });
        rows.sort(key === 'all' ? SORTERS.latest : SORTERS[key]);
        return listing(rows, state.page, { categoryId: key, tag, brand });
      }
    },
    search: {
      async search({ query, filters, cursor }, ctx) {
        const keyword = truncate(query, 80).trim().toLowerCase();
        const tag = text(filters && filters.tag), brand = text(filters && filters.brand);
        if (!keyword && !tag && !brand) return { items: [], next: null, total: 0 };
        const words = keyword.split(/\s+/).filter(Boolean);
        const state = readCursor(hg, cursor, { page: 1 });
        const rows = select(await records(ctx), { tag, brand })
          .filter(row => words.every(word => searchable(row).includes(word)));
        rows.sort(SORTERS.latest);
        return listing(rows, state.page, { query: keyword, tag, brand });
      }
    },
    media: {
      async getDetail({ id }, ctx) {
        const parsed = parseMediaID(id);
        if (!parsed) pluginError(hg, 'INVALID_ARGUMENT', 'Hanime ID 无效');
        const fetched = await page(parsed.slug, ctx);
        let meta = null;
        for (const match of fetched.html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
          try {
            const value = JSON.parse(match[1].trim());
            if (value && value['@type'] === 'VideoObject') { meta = value; break; }
          } catch { /* 尝试下一个 ld+json */ }
        }
        const row = (await records(ctx)).find(entry => text(entry.slug) === parsed.slug) || {};
        const title = truncate(meta && meta.name || row.name, 256);
        if (!title) pluginError(hg, 'NOT_FOUND', '影片不存在');
        const tags = [], seen = new Set();
        for (const match of fetched.html.matchAll(/<a[^>]+href=["'][^"']*\/browse\/tags\/[^"']*["'][^>]*>([\s\S]{1,300}?)<\/a>/gi)) {
          const name = stripTags(match[1]);
          if (!name || seen.has(name)) continue;
          seen.add(name);
          tags.push(name);
          if (tags.length >= 32) break;
        }
        const detail = {
          id: mediaID(parsed.slug), title, type: 'anime', category: '动画',
          cover: cover(meta && meta.thumbnailUrl || row.cover_url),
          tags: [...new Set([...tags, ...tagsOf(row)])].slice(0, 32),
          description: truncate(meta && meta.description || stripTags(row.description), 1000),
          playlists: [{ id: 'main', label: '播放', episodes: [{ id: mediaID(parsed.slug) + ':1', index: 1, title: '正片' }] }],
          episodeCount: 1
        };
        if (row.brand) detail.author = { id: 'hanime-brand:' + text(row.brand), name: text(row.brand) };
        const published = seconds(row.released_at_unix) || seconds(row.created_at_unix);
        if (published) detail.publishedAt = published;
        return detail;
      },
      async resolvePlayback({ episodeId }, ctx) {
        const parsed = parseMediaID(episodeId);
        if (!parsed || parsed.part !== 1) pluginError(hg, 'INVALID_ARGUMENT', 'Hanime 分集 ID 无效');
        const fetched = await page(parsed.slug, ctx);
        const data = await handshake(parsed.slug, fetched.url, ctx);
        const streams = [], seen = new Set();
        for (const source of Array.isArray(data.sources) ? data.sources : []) {
          if (!source || source.kind !== 'normal' || typeof source.src !== 'string' || !/^\/hls\/\d+\/[A-Za-z0-9]{1,1024}$/.test(source.src)) continue;
          const height = Number(source.height);
          if (!Number.isInteger(height) || height <= 0 || height > 4320) continue;
          const url = BASE + source.src;
          if (seen.has(url)) continue;
          seen.add(url);
          streams.push({ url, kind: 'media', format: 'hls', label: height + 'P', height, headers: { Referer: fetched.url, Origin: BASE } });
        }
        if (!streams.length) pluginError(hg, 'UNSUPPORTED', '此作品暂无可用播放线路');
        streams.sort((a, b) => b.height - a.height);
        return { streams, expiresAt: Date.now() + 3600000 };
      },
      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (!/^(?:www\.)?hanime\.tv$/.test(parsed.hostname)) return null;
          const match = /^\/videos\/hentai\/([a-z0-9][a-z0-9-]{1,160})\/?$/i.exec(parsed.pathname);
          return match ? { mediaId: mediaID(match[1].toLowerCase()) } : null;
        } catch { return null; }
      }
    }
  };
}
