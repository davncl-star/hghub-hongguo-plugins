import test from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import plugin, { meta } from '../src/hanime.js';
import { createHost, context } from './helpers.mjs';

const KEY = new Uint8Array(createHash('sha256').update('htv-insecure-handshake-v1').digest());
const AAD = new TextEncoder().encode('htv-insecure-v1');

function gcmEncrypt(options, data) {
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(options.key), Buffer.from(options.iv));
  if (options.aad) cipher.setAAD(Buffer.from(options.aad));
  const body = Buffer.concat([cipher.update(Buffer.from(data)), cipher.final()]);
  return new Uint8Array(Buffer.concat([body, cipher.getAuthTag()]));
}
function gcmDecrypt(options, data) {
  const bytes = Buffer.from(data);
  const decipher = createDecipheriv('aes-256-gcm', Buffer.from(options.key), Buffer.from(options.iv));
  if (options.aad) decipher.setAAD(Buffer.from(options.aad));
  decipher.setAuthTag(bytes.subarray(bytes.length - 16));
  return new Uint8Array(Buffer.concat([decipher.update(bytes.subarray(0, bytes.length - 16)), decipher.final()]));
}
function seal(value) {
  const iv = randomBytes(12);
  const sealed = gcmEncrypt({ key: KEY, iv, aad: AAD }, Buffer.from(JSON.stringify(value)));
  const envelope = {
    v: 1, alg: 'AES-256-GCM', iv: Buffer.from(iv).toString('base64url'),
    tag: Buffer.from(sealed.subarray(sealed.length - 16)).toString('base64url'),
    data: Buffer.from(sealed.subarray(0, sealed.length - 16)).toString('base64url')
  };
  return Buffer.from(JSON.stringify(envelope)).toString('base64url');
}
function unseal(token) {
  const envelope = JSON.parse(Buffer.from(token, 'base64url').toString());
  const sealed = Buffer.concat([Buffer.from(envelope.data, 'base64url'), Buffer.from(envelope.tag, 'base64url')]);
  return JSON.parse(Buffer.from(gcmDecrypt({ key: KEY, iv: Buffer.from(envelope.iv, 'base64url'), aad: AAD }, sealed)).toString());
}

const ROW1 = {
  slug: 'test-anime', name: 'Test Anime', brand: 'Test Brand', cover_url: 'https://hanime-cdn.com/images/posters/1.jpg',
  views: 100, created_at_unix: 1700000000, released_at_unix: 1700100000, description: 'A test description',
  tags: [{ name: 'Tag A' }, { name: 'Tag B' }], search_titles: 'Test Anime Alt'
};
const ROW2 = {
  slug: 'second-anime', name: 'Second Anime', brand: 'Other Brand', cover_url: 'https://hanime-cdn.com/images/posters/2.jpg',
  views: 500, created_at_unix: 1700200000, released_at_unix: 1700300000, description: 'Second description',
  tags: [{ name: 'Tag C' }], search_titles: ''
};
const DETAIL_HTML = '<html><head><script type="application/ld+json">' +
  JSON.stringify({ '@type': 'VideoObject', name: 'Test Anime', thumbnailUrl: 'https://hanime-cdn.com/images/posters/1.jpg', description: 'Long description' }) +
  '</script></head><body><main><a href="/browse/tags/action">Action</a><a href="/browse/tags/romance">Romance</a></main></body></html>';

function hostFor(rows, options = {}) {
  const { host, requests } = createHost(request => {
    const url = request.url;
    if (/^https:\/\/guest\.freeanimehentai\.net\/api\/v11\/search_hvs/.test(url)) return { data: { data: rows }, status: 200, headers: {} };
    if (/^https:\/\/hanime\.tv\/videos\/hentai\//.test(url)) return { data: DETAIL_HTML, status: 200, headers: {} };
    if (/^https:\/\/ct\.hanime\.tv\/csrf-token/.test(url)) return { data: { csrf_token: 'csrf-test' }, status: 200, headers: {} };
    if (/^https:\/\/auth\.hanime\.tv\/api\/v11\/handshake/.test(url)) {
      const sent = unseal(JSON.parse(request.body).token);
      assert.equal(sent.slug, 'test-anime');
      assert.equal(sent.directive, 'htv_player_handshake');
      return {
        data: { ok: true }, status: 200,
        headers: { 'x-token': seal({ sources: [
          { kind: 'promotion', src: '/hls/1/promo', height: 1080 },
          { kind: 'normal', src: '/hls/720/abc123', height: 720 },
          { kind: 'normal', src: '/hls/1080/def456', height: 1080 }
        ] }) }
      };
    }
    throw new Error('Unexpected upstream: ' + url);
  }, options);
  host.crypto.aesEncrypt = gcmEncrypt;
  host.crypto.aesDecrypt = gcmDecrypt;
  return { host, requests };
}

test('meta declares identity and domains', () => {
  assert.equal(meta.id, 'zhenguojian.hanimetv');
  assert.equal(meta.name, 'Hanime.tv');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.deepEqual(meta.linkDomains, ['hanime.tv', 'www.hanime.tv']);
});

test('home builds sections from the cached database', async () => {
  const { host, requests } = hostFor([ROW1, ROW2]);
  const source = plugin(host);
  const result = await source.home.getSections({}, context());
  assert.deepEqual(result.items.map(section => section.id), ['popular', 'latest', 'recent']);
  assert.equal(result.items[0].items[0].title, 'Second Anime');
  assert.equal(result.items[0].items[0].id, 'hanime:second-anime');
  assert.match(requests[0].url, /search_hvs$/);
  await source.home.getSections({}, context());
  assert.equal(requests.length, 1);
});

test('catalog pagination advances the cursor', async () => {
  const rows = Array.from({ length: 30 }, (_, index) => ({
    slug: 'anime-' + index, name: 'Anime ' + index, views: index, created_at_unix: index, tags: [{ name: 'Tag A' }]
  }));
  const { host } = hostFor(rows);
  const source = plugin(host);
  const first = await source.catalog.list({ categoryId: 'popular' }, context());
  assert.equal(first.items.length, 24);
  assert.equal(first.total, 30);
  const second = await source.catalog.list({ categoryId: 'popular', cursor: first.next }, context());
  assert.equal(second.items.length, 6);
  assert.equal(second.next, null);
});

test('search matches tags and keywords', async () => {
  const { host } = hostFor([ROW1, ROW2]);
  const source = plugin(host);
  const byKeyword = await source.search.search({ query: 'alt' }, context());
  assert.equal(byKeyword.items.length, 1);
  assert.equal(byKeyword.items[0].title, 'Test Anime');
  const byTag = await source.search.search({ filters: { tag: 'Tag C' } }, context());
  assert.equal(byTag.items.length, 1);
  assert.equal(byTag.items[0].title, 'Second Anime');
  const byBrand = await source.search.search({ filters: { brand: 'Other Brand' } }, context());
  assert.equal(byBrand.items.length, 1);
  assert.equal(byBrand.items[0].title, 'Second Anime');
});

test('detail reads JSON-LD metadata and tags', async () => {
  const { host } = hostFor([ROW1]);
  const source = plugin(host);
  const detail = await source.media.getDetail({ id: 'hanime:test-anime' }, context());
  assert.equal(detail.title, 'Test Anime');
  assert.equal(detail.description, 'Long description');
  assert.deepEqual(detail.tags, ['Action', 'Romance', 'Tag A', 'Tag B']);
  assert.deepEqual(detail.playlists[0].episodes.map(episode => episode.id), ['hanime:test-anime:1']);
});

test('playback performs the handshake and returns HLS streams', async () => {
  const { host, requests } = hostFor([ROW1]);
  const source = plugin(host);
  const playback = await source.media.resolvePlayback({ episodeId: 'hanime:test-anime:1' }, context());
  assert.deepEqual(playback.streams.map(stream => stream.height), [1080, 720]);
  assert.equal(playback.streams[0].url, 'https://hanime.tv/hls/1080/def456');
  assert.equal(playback.streams[0].format, 'hls');
  assert.equal(playback.streams[0].headers.Referer, 'https://hanime.tv/videos/hentai/test-anime');
  const handshake = requests.find(request => /auth\.hanime\.tv/.test(request.url));
  assert.equal(handshake.headers['x-signature-version'], 'web2');
  assert.equal(handshake.headers['x-csrf-token'], 'csrf-test');
  assert.match(handshake.headers['x-signature'], /^[0-9a-f]{64}$/);
  assert.equal(handshake.method, 'POST');
});

test('matchUrl accepts Hanime video pages', () => {
  const { host } = hostFor([ROW1]);
  const source = plugin(host);
  assert.deepEqual(source.media.matchUrl({ url: 'https://hanime.tv/videos/hentai/test-anime' }), { mediaId: 'hanime:test-anime' });
  assert.equal(source.media.matchUrl({ url: 'https://example.com/videos/hentai/test-anime' }), null);
});
