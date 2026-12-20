import { stableImageRef } from './_shared/cache.js';

export const meta = {
  id: 'zhenguojian.swag',
  name: 'SWAG 短影片',
  version: '0.6.22',
  protocol: 1,
  kind: 'source',
  description: 'SWAG 站源：短影片推薦、詳情與 AES-HLS 原生播放',
  homepage: 'https://swag.live',
  defaultHeaders: { Referer: 'https://swag.live/' },
  timeouts: { read: 30, playback: 60 },
  linkDomains: ['swag.live', 'www.swag.live']
};

const API = 'https://api.swag.live';
const PUBLIC = 'https://public.swag.live';
const BASE = 'https://swag.live';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
const ID = /^[a-f0-9]{24}$/;
const WORK = /^\/[a-z0-9-]*\/?([a-f0-9]{24})\/?$/;
const KEY_PATH = /\/messages\/[^/]*\/assets\/([a-f0-9]{24})\/key/;
const CJK = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/;
const PLAYLIST = 'swag-playlist';
const KEY = 'swag-key';

function text(value) { return value == null ? '' : String(value).trim(); }
function truncate(value, limit) { const chars = [...text(value)]; return chars.length > limit ? chars.slice(0, limit).join('') : chars.join(''); }
function pluginError(hg, code, message, options) { throw new hg.PluginError(code, message, options); }
function cancelled(hg, ctx) { if (ctx && ctx.signal && ctx.signal.aborted) pluginError(hg, 'CANCELLED', '操作已取消'); }
function cover(value) {
  const url = text(value);
  return /^https?:\/\//i.test(url) ? { url: stableImageRef(url), headers: { Referer: BASE + '/' } } : undefined;
}
function parseMediaID(id) { const value = text(id); return ID.test(value) ? value : null; }
function captionText(row) {
  const caption = row && row.caption;
  if (caption && typeof caption === 'object') return text(caption.text);
  return text(caption) || text(row && (row.text || row.title));
}
function isFreeShort(row) {
  if (!row || !ID.test(text(row.id))) return false;
  if (Number(row.unlockPrice) > 0) return false;
  const asset = (row.assets || []).find(item => /^video\//.test(String(item['content-type'] || '')) && item.url);
  if (!asset) return false;
  const tags = [...(row.hashtags || []), ...(row.categories || []), captionText(row), text(row.text)].join(' ');
  return CJK.test(tags) || /taiwan|japan|korea|china|hong ?kong/i.test(tags);
}
function rowItem(row) {
  const thumbnail = text(row.metadata && row.metadata.thumbnail_url) || text(row.thumbnail_url);
  const item = { id: text(row.id), title: truncate(captionText(row) || 'SWAG', 256), type: 'movie', category: '视频' };
  const image = cover(thumbnail ? (thumbnail.startsWith('http') ? thumbnail : PUBLIC + thumbnail) : '');
  if (image) item.cover = image;
  const posted = text(row.postedAt);
  if (posted) item.badge = posted.slice(0, 10);
  return item;
}

export default function createPlugin(hg) {
  async function request(url, ctx, options = {}) {
    cancelled(hg, ctx);
    const response = await hg.http.fetch({
      url, method: 'GET',
      headers: { Referer: BASE + '/', 'User-Agent': UA, ...(options.headers || {}) },
      responseType: options.responseType || 'json',
      signal: ctx && ctx.signal, timeoutMs: 28000, maxBytes: 8 * 1024 * 1024, retry: 1, credentials: 'omit'
    });
    if (!response.ok) pluginError(hg, response.status === 401 || response.status === 403 ? 'AUTH_REQUIRED' : 'UPSTREAM_ERROR', 'SWAG 请求失败', { details: { status: response.status } });
    if (options.responseType === 'text') return response.data;
    if (typeof response.data !== 'string') return response.data;
    try { return JSON.parse(response.data); } catch { pluginError(hg, 'PARSE', 'SWAG 响应格式异常'); }
  }
  async function feed(page, ctx) {
    const rows = await request(API + '/feeds/shorts_curated?limit=20&page=' + page, ctx);
    if (!Array.isArray(rows)) pluginError(hg, 'PARSE', 'SWAG 列表格式异常');
    return rows;
  }
  function readCursor(cursor) {
    if (!cursor) return 1;
    try { const state = JSON.parse(cursor); return Number.isInteger(state.page) && state.page > 0 ? state.page : 1; }
    catch { pluginError(hg, 'INVALID_ARGUMENT', '分页游标无效'); }
  }
  async function detail(id, ctx) {
    const messageId = parseMediaID(id);
    if (!messageId) pluginError(hg, 'INVALID_ARGUMENT', '无效的作品 ID');
    const row = await request(API + '/messages/' + messageId, ctx);
    if (!row || text(row.id) !== messageId) pluginError(hg, 'UPSTREAM_ERROR', 'SWAG 详情不可用');
    return row;
  }
  function thumbnail(row) {
    const value = text(row.metadata && row.metadata.thumbnail_url) || text(row.thumbnail_url);
    if (value) return value.startsWith('http') ? value : PUBLIC + value;
    const asset = (row.assets || [])[0];
    return asset && asset.id ? PUBLIC + '/assets/' + asset.id + '/poster.jpg' : '';
  }

  return {
    home: {
      async getSections(params, ctx) {
        const items = (await feed(1, ctx)).filter(isFreeShort).map(rowItem).slice(0, 24);
        if (!items.length) return { items: [], next: null };
        return { items: [{ id: 'recommended', title: '推薦', layout: 'grid', imageAspect: 'portrait', more: false, items }], next: null };
      }
    },
    catalog: {
      async getCategories() { return [{ id: 'recommend', label: '推薦' }]; },
      async list({ categoryId, cursor }, ctx) {
        if (text(categoryId) && text(categoryId) !== 'recommend') pluginError(hg, 'INVALID_ARGUMENT', '未知分类');
        const page = readCursor(cursor);
        const rows = await feed(page, ctx);
        const items = rows.filter(isFreeShort).map(rowItem);
        return { items, next: rows.length >= 20 ? JSON.stringify({ page: page + 1 }) : null, total: items.length };
      }
    },
    media: {
      async getDetail({ id }, ctx) {
        const row = await detail(id, ctx);
        const title = truncate(captionText(row) || 'SWAG', 256);
        const tags = [...new Set([...(row.hashtags || []), ...(row.categories || [])].map(text).filter(Boolean))].slice(0, 20);
        const detailItem = {
          id: text(row.id), title, type: 'movie', category: '视频',
          cover: cover(thumbnail(row)),
          description: truncate(text(row.description), 1000),
          tags,
          playlists: [{ id: 'main', label: '正片', episodes: [{ id: text(row.id), index: 1, title: '正片' }] }],
          episodeCount: 1
        };
        if (Number(row.views) > 0) detailItem.stats = { views: Number(row.views) };
        return detailItem;
      },
      async resolvePlayback({ episodeId }, ctx) {
        const row = await detail(episodeId, ctx);
        if (Number(row.unlockPrice) > 0) pluginError(hg, 'CONTENT_LOCKED', '此影片需要付費解鎖');
        const asset = (row.assets || []).find(item => /^video\//.test(String(item['content-type'] || '')) && item.aes === true && item.url);
        if (!asset) pluginError(hg, 'UNSUPPORTED', '此影片暂無可用播放地址');
        const masterUrl = asset.url.startsWith('http') ? asset.url : PUBLIC + asset.url;
        const master = text(await request(masterUrl, ctx, { responseType: 'text' }));
        const lines = master.split(/\r?\n/);
        const variants = [];
        for (let index = 0; index < lines.length; index++) {
          if (!/^#EXT-X-STREAM-INF/i.test(lines[index])) continue;
          const target = text(lines[index + 1]);
          if (!target || target.startsWith('#')) continue;
          const resolution = /RESOLUTION=\d+x(\d+)/i.exec(lines[index]);
          variants.push({ url: new URL(target, masterUrl).href, height: resolution ? Number(resolution[1]) : 0 });
        }
        if (!variants.length) pluginError(hg, 'UNSUPPORTED', '此影片暂無可用播放地址');
        const clientId = hg.crypto.randomUUID();
        const sessionId = hg.crypto.randomUUID();
        let keyRef = null;
        for (const variant of variants.slice(0, 3)) {
          const playlist = text(await request(variant.url, ctx, { responseType: 'text' }));
          const uri = /#EXT-X-KEY:[^\r\n]*URI="([^"]+)"/i.exec(playlist)?.[1];
          const match = uri ? KEY_PATH.exec(uri) : null;
          if (match) { keyRef = { messageId: text(row.id), assetId: match[1] }; break; }
        }
        if (!keyRef) pluginError(hg, 'UNSUPPORTED', '此影片暂無可用播放地址');
        const wrapped = await request(API + '/messages/' + keyRef.messageId + '/assets/' + keyRef.assetId + '/key', ctx, {
          headers: { 'X-Client-ID': clientId, 'X-Session-ID': sessionId }
        });
        const kek = hg.crypto.digest('sha256', clientId + sessionId);
        const rawKey = hg.crypto.aesDecrypt({ mode: 'gcm', key: kek, iv: hg.codec.hexDecode(text(wrapped.nonce)) }, hg.codec.hexDecode(text(wrapped.wrapped_key)));
        const keyState = { key: hg.codec.base64Encode(rawKey) };
        const streams = variants
          .sort((a, b) => b.height - a.height)
          .map(variant => ({
            url: variant.url, kind: 'media', format: 'hls',
            label: variant.height ? variant.height + 'P' : 'HLS',
            headers: { Referer: BASE + '/', 'User-Agent': UA, 'X-Client-ID': clientId, 'X-Session-ID': sessionId },
            transforms: {
              playlist: { type: 'plugin', name: PLAYLIST, state: { messageId: text(row.id) } },
              key: { type: 'plugin', name: KEY, state: keyState }
            }
          }));
        if (streams.length) streams[0].preferred = true;
        return { streams, expiresAt: Date.now() + 3600000, playPage: BASE + '/p/' + text(row.id) };
      },
      matchUrl({ url }) {
        try {
          const parsed = new URL(url);
          if (!/(^|\.)swag\.live$/i.test(parsed.hostname)) return null;
          const match = /\/(?:p|m|message|post)\/([a-f0-9]{24})/.exec(parsed.pathname);
          return match ? { mediaId: match[1] } : null;
        } catch { return null; }
      }
    },
    transformResource({ kind, data, state }) {
      if (kind === 'playlist') {
        const playlist = new TextDecoder().decode(data);
        if (!playlist.includes('#EXTM3U')) return { data };
        const messageId = text(state && state.messageId);
        const rewritten = playlist.replace(/(#EXT-X-KEY:[^\r\n]*?URI=")([^"]+)(")/gi, (line, head, uri, tail) => {
          const match = KEY_PATH.exec(uri);
          if (!match || !ID.test(messageId)) return line;
          return head + API + '/messages/' + messageId + '/assets/' + match[1] + '/key' + tail;
        });
        return { data: new TextEncoder().encode(rewritten), contentType: 'application/vnd.apple.mpegurl' };
      }
      if (kind === 'key' && state && state.key) return { data: hg.codec.base64Decode(text(state.key)) };
      return { data };
    }
  };
}
