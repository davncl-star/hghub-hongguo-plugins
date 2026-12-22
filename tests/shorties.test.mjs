import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/shorties.js';
import { createHost, context } from './helpers.mjs';

const ID = '6952a47d9ca5f';
const OTHER = '660d58e017308';
const definitions = [
  { format: 'hls', quality: '1080', videoUrl: 'https://ev-h.phncdn.com/hls/1080/index.m3u8?hash=a' },
  { format: 'hls', quality: '720', videoUrl: 'https://ev-h.phncdn.com/hls/720/index.m3u8?hash=b' },
  { format: 'hls', quality: '480', videoUrl: 'https://ev-h.phncdn.com/hls/480/index.m3u8?hash=c' },
  { format: 'mp4', quality: [], videoUrl: 'https://www.pornhub.com/video/get_media?x=1' }
];
const row = (id, title, extra = {}) => ({
  videoId: 1, vkey: id, videoTitle: title, likeNumber: 9385, name: 'Uploader', entityId: '42',
  imageUrl: 'https://ei.phncdn.com/' + id + '.jpg',
  largePreviewUrl: 'https://ei.phncdn.com/large-' + id + '.jpg',
  intro: title + ' intro', mediaDefinitions: definitions, ...extra
});
const page = (rows, token = 'token-abc') => '<html><div class="slider-container" id="shorties" data-token="' + token + '"></div>'
  + '<script>ddSeed = 123, ddOffset = 10; JSON_SHORTIES = insertAfterNthPosition(' + JSON.stringify(rows) + ');</script></html>';

function hostFor(routes) {
  return createHost(request => {
    for (const [pattern, handler] of routes) if (pattern.test(request.url)) return handler(new URL(request.url), request);
    throw new Error('Unexpected upstream: ' + request.url);
  });
}
const body = data => ({ data, status: 200, headers: {} });

test('meta declares stable identity and domains', () => {
  assert.equal(meta.id, 'zhenguojian.shorties');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.mature, true);
  assert.deepEqual(meta.linkDomains, ['pornhub.com', 'www.pornhub.com']);
});

test('feed reads the first page and returns a session cursor', async () => {
  const { host, requests } = hostFor([[/^https:\/\/www\.pornhub\.com\/shorties$/, () => body(page([row(ID, 'First'), row(OTHER, 'Second'), { vkey: 'bad' }]))]]);
  const source = plugin(host);
  const result = await source.feed.list({ limit: 20 }, context());
  assert.equal(requests[0].url, 'https://www.pornhub.com/shorties');
  assert.deepEqual(result.items.map(item => item.id), [ID, OTHER]);
  assert.equal(result.items[0].type, 'short');
  assert.equal(result.items[0].entryEpisodeId, ID);
  assert.deepEqual(JSON.parse(result.next), { seed: 123, offset: 10, session: 1, batch: 1 });
});

test('feed paginates with the page token', async () => {
  const next = { seed: 456, offset: 20, isEmpty: false, videos: [row(OTHER, 'Second')] };
  const { host, requests } = hostFor([
    [/^https:\/\/www\.pornhub\.com\/shorties$/, () => body(page([row(ID, 'First')]))],
    [/^https:\/\/www\.pornhub\.com\/shorties\/get\?/, () => body(JSON.stringify(next))]
  ]);
  const source = plugin(host);
  const first = await source.feed.list({}, context());
  const second = await source.feed.list({ cursor: first.next }, context());
  assert.match(requests[1].url, /\/shorties\/get\?seed=123&offset=10&token=token-abc&orientation=straight$/);
  assert.equal(requests[1].headers['X-Request-Token'], 'token-abc');
  assert.deepEqual(second.items.map(item => item.id), [OTHER]);
  assert.deepEqual(JSON.parse(second.next), { seed: 456, offset: 20, session: 1, batch: 2 });
});

test('feed stops when the upstream page is empty', async () => {
  const { host } = hostFor([
    [/^https:\/\/www\.pornhub\.com\/shorties$/, () => body(page([row(ID, 'First')]))],
    [/^https:\/\/www\.pornhub\.com\/shorties\/get\?/, () => body(JSON.stringify({ seed: 1, offset: 2, isEmpty: true, videos: [] }))]
  ]);
  const source = plugin(host);
  const first = await source.feed.list({}, context());
  const second = await source.feed.list({ cursor: first.next }, context());
  assert.equal(second.next, null);
});

test('feed rejects a malformed cursor', async () => {
  const { host } = hostFor([]);
  const source = plugin(host);
  await assert.rejects(source.feed.list({ cursor: '{"seed":1}' }, context()), error => error.code === 'INVALID_ARGUMENT');
});

test('feed asks for a refresh when the session is gone', async () => {
  const { host } = hostFor([[/^https:\/\/www\.pornhub\.com\/shorties$/, () => body(page([row(ID, 'First')]))]]);
  const first = await plugin(host).feed.list({}, context());
  await assert.rejects(plugin(host).feed.list({ cursor: first.next }, context()), error => error.code === 'CONFIG');
});

test('detail maps title, cover, author and playlist', async () => {
  const { host, requests } = hostFor([[/^https:\/\/www\.pornhub\.com\/shorties\/6952a47d9ca5f$/, () => body(page([row(ID, 'First')]))]]);
  const source = plugin(host);
  const detail = await source.media.getDetail({ id: ID }, context());
  assert.equal(requests[0].url, 'https://www.pornhub.com/shorties/' + ID);
  assert.equal(detail.title, 'First');
  assert.equal(detail.author.name, 'Uploader');
  assert.equal(detail.description, 'First intro');
  assert.equal(detail.playlists[0].episodes[0].id, ID);
  assert.match(detail.cover.url, /large-6952a47d9ca5f\.jpg$/);
});

test('detail rejects a mismatched id', async () => {
  const { host } = hostFor([[/^https:\/\/www\.pornhub\.com\/shorties\/6952a47d9ca5f$/, () => body(page([row(OTHER, 'Second')]))]]);
  await assert.rejects(plugin(host).media.getDetail({ id: ID }, context()), error => error.code === 'NOT_FOUND');
});

test('playback keeps HLS streams and prefers 720P', async () => {
  const { host } = hostFor([[/^https:\/\/www\.pornhub\.com\/shorties\/6952a47d9ca5f$/, () => body(page([row(ID, 'First')]))]]);
  const result = await plugin(host).media.resolvePlayback({ episodeId: ID }, context());
  assert.deepEqual(result.streams.map(stream => stream.label), ['1080P', '720P', '480P']);
  assert.equal(result.streams[1].preferred, true);
  assert.equal(result.streams[0].headers.Referer, 'https://www.pornhub.com/shorties');
  assert.equal(result.playPage, 'https://www.pornhub.com/shorties/' + ID);
});

test('matchUrl accepts shortie links only', () => {
  const source = plugin(hostFor([]).host);
  assert.deepEqual(source.media.matchUrl({ url: 'https://www.pornhub.com/shorties/' + ID }), { mediaId: ID });
  assert.equal(source.media.matchUrl({ url: 'https://www.pornhub.com/view_video.php?viewkey=' + ID }), null);
  assert.equal(source.media.matchUrl({ url: 'https://example.com/shorties/' + ID }), null);
});
