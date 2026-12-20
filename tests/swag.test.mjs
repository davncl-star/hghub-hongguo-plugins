import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createCipheriv, createDecipheriv } from 'node:crypto';
import plugin, { meta } from '../src/swag.js';
import { createHost, context } from './helpers.mjs';

const ID = '64b54b4e3f5bdfe819c98bb9';
const ASSET = '64b546ce3f5bdfe819c983a1';
const CLIENT = 'client-uuid-1';
const SESSION = 'session-uuid-2';
const RAW_KEY = Buffer.from('2ca68ae2c1109fdc16a76da3fd5e2815', 'hex');
const NONCE = Buffer.from('7287e8636b2200c1f4ca5371', 'hex');
const KEK = createHash('sha256').update(CLIENT + SESSION).digest();
const cipher = createCipheriv('aes-256-gcm', KEK, NONCE);
const WRAPPED = Buffer.concat([cipher.update(RAW_KEY), cipher.final(), cipher.getAuthTag()]).toString('hex');

const row = (id, caption, price, thumb) => ({
  id, caption, unlockPrice: price, postedAt: '2026-12-15T08:00:00.000Z', metadata: { thumbnail_url: thumb },
  assets: [{ 'content-type': 'video/mp4', url: '/assets/' + id + '/manifest.m3u8', aes: true, id }]
});
const feedJSON = [
  row('64ce2baec4fb8f61a89d687a', '喜歡這樣讓你看光光 #美乳 #巨乳', 0, '/assets/64ce2baec4fb8f61a89d687a/poster.jpg'),
  row('64ce2afbc4fb8f61a89d65c6', 'Cậu nhỏ liên tục ra vào cơ thể em', 0, '/assets/64ce2afbc4fb8f61a89d65c6/poster.jpg'),
  row('64ce2b2bc4fb8f61a89d6682', '黑絲淫女 劇情', 50, '/assets/64ce2b2bc4fb8f61a89d6682/poster.jpg')
];
const detailJSON = {
  id: ID, type: 'short', sfw: false, unlockPrice: 0, views: 401,
  categories: ['japan', 'big_tits'], hashtags: ['美乳', '巨乳'],
  caption: { text: '喜歡這樣讓你看光光💋 #美乳 #巨乳' },
  metadata: { thumbnail_url: '/assets/' + ASSET + '/poster.jpg' },
  assets: [{ 'content-type': 'video/mp4', url: '/assets/' + ASSET + '/manifest.m3u8', aes: true, id: ASSET }]
};
const master = ['#EXTM3U', '#EXT-X-STREAM-INF:BANDWIDTH=1629902,RESOLUTION=960x540,CODECS="avc1.64001f,mp4a.40.2"', 'ld-aes.m3u8', '#EXT-X-STREAM-INF:BANDWIDTH=796463,RESOLUTION=640x360', 'sd-aes.m3u8'].join('\n');
const variant = ['#EXTM3U', '#EXT-X-VERSION:5', '#EXT-X-KEY:METHOD=AES-128,URI="https://mock.url/messages/<message_id>/assets/' + ASSET + '/key",IV=0x2000000b25aa3671fadeff40ce4c1d08', '#EXTINF:3.033,', 'ld-aes0000000000.ts', '#EXT-X-ENDLIST'].join('\n');

function hostFor(routes) {
  return createHost(request => {
    for (const [pattern, handler] of routes) if (pattern.test(request.url)) return handler(new URL(request.url), request);
    throw new Error('Unexpected upstream: ' + request.url);
  });
}
const json = body => ({ data: JSON.stringify(body), status: 200, headers: {} });
const page = body => ({ data: body, status: 200, headers: {} });
function fixedUUIDs(host) {
  let count = 0;
  host.crypto.randomUUID = () => (++count === 1 ? CLIENT : SESSION);
  host.crypto.aesDecrypt = (params, data) => {
    const buffer = Buffer.from(data);
    const decipher = createDecipheriv('aes-256-gcm', Buffer.from(params.key), Buffer.from(params.iv));
    decipher.setAuthTag(buffer.subarray(buffer.length - 16));
    return new Uint8Array(Buffer.concat([decipher.update(buffer.subarray(0, buffer.length - 16)), decipher.final()]));
  };
}

test('meta declares identity and swag domains', () => {
  assert.equal(meta.id, 'zhenguojian.swag');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.deepEqual(meta.linkDomains, ['swag.live', 'www.swag.live']);
});

test('home lists free Asian shorts with covers', async () => {
  const { host, requests } = hostFor([[/^https:\/\/api\.swag\.live\/feeds\/shorts_curated\?limit=20&page=1$/, () => json(feedJSON)]]);
  const source = plugin(host);
  const result = await source.home.getSections({}, context());
  assert.equal(requests[0].url, 'https://api.swag.live/feeds/shorts_curated?limit=20&page=1');
  const section = result.items[0];
  assert.equal(section.imageAspect, 'portrait');
  assert.deepEqual(section.items.map(item => item.id), ['64ce2baec4fb8f61a89d687a']);
  assert.match(section.items[0].cover.url, /public\.swag\.live|poster\.jpg/);
  assert.equal(section.items[0].badge, '2026-12-15');
});

test('catalog lists the recommend feed and paginates by cursor', async () => {
  const rows = Array.from({ length: 20 }, (_, i) => row('a'.repeat(20) + String(i).padStart(4, '0'), '美乳 測試 ' + i, 0, '/assets/x/poster.jpg'));
  const { host, requests } = hostFor([
    [/^https:\/\/api\.swag\.live\/feeds\/shorts_curated\?limit=20&page=1$/, () => json(rows)],
    [/^https:\/\/api\.swag\.live\/feeds\/shorts_curated\?limit=20&page=2$/, () => json(rows.slice(0, 2))]
  ]);
  const source = plugin(host);
  assert.deepEqual(await source.catalog.getCategories({}, context()), [{ id: 'recommend', label: '推薦' }]);
  const first = await source.catalog.list({ categoryId: 'recommend' }, context());
  assert.equal(first.items.length, 20);
  assert.equal(JSON.parse(first.next).page, 2);
  const second = await source.catalog.list({ categoryId: 'recommend', cursor: first.next }, context());
  assert.equal(requests[1].url, 'https://api.swag.live/feeds/shorts_curated?limit=20&page=2');
  assert.equal(second.next, null);
});

test('detail maps caption, cover, tags and stats', async () => {
  const { host, requests } = hostFor([[/^https:\/\/api\.swag\.live\/messages\/64b54b4e3f5bdfe819c98bb9$/, () => json(detailJSON)]]);
  const source = plugin(host);
  const result = await source.media.getDetail({ id: ID }, context());
  assert.equal(requests[0].url, 'https://api.swag.live/messages/' + ID);
  assert.equal(result.title, '喜歡這樣讓你看光光💋 #美乳 #巨乳');
  assert.deepEqual(result.tags, ['美乳', '巨乳', 'japan', 'big_tits']);
  assert.deepEqual(result.stats, { views: 401 });
  assert.equal(result.episodeCount, 1);
});

test('playback decrypts the key and declares playlist and key transforms', async () => {
  const { host, requests } = hostFor([
    [/^https:\/\/api\.swag\.live\/messages\/64b54b4e3f5bdfe819c98bb9$/, () => json(detailJSON)],
    [/^https:\/\/public\.swag\.live\/assets\/64b546ce3f5bdfe819c983a1\/manifest\.m3u8$/, () => page(master)],
    [/^https:\/\/public\.swag\.live\/assets\/64b546ce3f5bdfe819c983a1\/ld-aes\.m3u8$/, () => page(variant)],
    [/^https:\/\/api\.swag\.live\/messages\/64b54b4e3f5bdfe819c98bb9\/assets\/64b546ce3f5bdfe819c983a1\/key$/, () => json({ nonce: NONCE.toString('hex'), wrapped_key: WRAPPED })]
  ]);
  fixedUUIDs(host);
  const source = plugin(host);
  const result = await source.media.resolvePlayback({ episodeId: ID }, context());
  assert.equal(result.streams.length, 2);
  const preferred = result.streams[0];
  assert.equal(preferred.url, 'https://public.swag.live/assets/' + ASSET + '/ld-aes.m3u8');
  assert.equal(preferred.label, '540P');
  assert.equal(preferred.transforms.playlist.name, 'swag-playlist');
  assert.equal(preferred.transforms.key.name, 'swag-key');
  assert.equal(Buffer.from(preferred.transforms.key.state.key, 'base64').toString('hex'), RAW_KEY.toString('hex'));
  assert.equal(preferred.headers['X-Client-ID'], CLIENT);
  assert.equal(preferred.headers['X-Session-ID'], SESSION);
  const keyRequest = requests.find(request => /\/key$/.test(request.url));
  assert.equal(keyRequest.headers['X-Client-ID'], CLIENT);
});

test('playback refuses paid content', async () => {
  const { host } = hostFor([[/^https:\/\/api\.swag\.live\/messages\/64b54b4e3f5bdfe819c98bb9$/, () => json({ ...detailJSON, unlockPrice: 90 })]]);
  const source = plugin(host);
  await assert.rejects(source.media.resolvePlayback({ episodeId: ID }, context()), error => error.code === 'CONTENT_LOCKED');
});

test('playlist transform rewrites the mock key URI', () => {
  const source = plugin(hostFor([]).host);
  const result = source.transformResource({ kind: 'playlist', name: 'swag-playlist', state: { messageId: ID }, url: 'https://public.swag.live/x.m3u8', data: new TextEncoder().encode(variant) });
  const text = new TextDecoder().decode(result.data);
  assert.match(text, new RegExp('URI="https://api\\.swag\\.live/messages/' + ID + '/assets/' + ASSET + '/key"'));
  assert.doesNotMatch(text, /mock\.url/);
  assert.match(text, /IV=0x2000000b25aa3671fadeff40ce4c1d08/);
});

test('key transform returns the raw 16-byte key from state', () => {
  const source = plugin(hostFor([]).host);
  const state = { key: RAW_KEY.toString('base64') };
  const result = source.transformResource({ kind: 'key', name: 'swag-key', state, url: 'https://api.swag.live/x/key', data: new TextEncoder().encode('{"nonce":"x"}') });
  assert.equal(Buffer.from(result.data).toString('hex'), RAW_KEY.toString('hex'));
});

test('matchUrl maps swag message URLs', () => {
  const source = plugin(hostFor([]).host);
  assert.deepEqual(source.media.matchUrl({ url: 'https://swag.live/p/' + ID }), { mediaId: ID });
  assert.equal(source.media.matchUrl({ url: 'https://swag.live/feeds' }), null);
  assert.equal(source.media.matchUrl({ url: 'https://example.com/p/' + ID }), null);
});
