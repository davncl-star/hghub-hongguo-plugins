import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/spankbang.js';
import { createHost, context } from './helpers.mjs';

const listingHTML = [
  '<div class="video-item"><a href="/abc12345/video/test_video_title" title="Test Video Title">',
  '<img data-src="https://cdn.spankbang.com/thumb/abc12345/1.jpg" alt="Test Video Title"></a></div>',
  '<div class="video-item"><a href="https://spankbang.com/def67890/video/second_clip">',
  '<img src="https://cdn.spankbang.com/thumb/def67890/1.jpg" alt="Second Clip"></a></div>',
  '<div class="video-item"><a href="/abc12345/video/test_video_title"><img data-src="https://cdn.spankbang.com/thumb/abc12345/2.jpg"></a></div>',
  '<ul class="pagination"><li><a href="/trending_videos/2">2</a></li><li><a href="/trending_videos/5">5</a></li></ul>'
].join('');

const searchHTML = listingHTML.replace(/\/trending_videos\//g, '/s/test+clip/');

const detailHTML = [
  '<meta property="og:image" content="https://cdn.spankbang.com/thumb/abc12345/1.jpg">',
  '<meta property="og:description" content="A test clip">',
  '<div id="new-video-page"><h1>Test Video Title</h1>',
  '<img id="player_cover_img" src="https://cdn.spankbang.com/thumb/abc12345/cover.jpg">',
  '<a href="/s/amateur/">Amateur</a><a href="/s/hd/">HD</a></div>'
].join('');

const playerHTML = [
  '<script>var stream_data = {"1080p": ["https:\\/\\/video.spankbang.com\\/1080.mp4?token=a&amp;b=1"],',
  '"720p": ["https:\\/\\/video.spankbang.com\\/720.mp4?token=a"],',
  '"480p": ["https:\\/\\/video.spankbang.com\\/480.mp4"]};</script>'
].join('');

function hostFor(routes, options) {
  return createHost(request => {
    for (const [pattern, handler] of routes) if (pattern.test(request.url)) return handler(new URL(request.url), request);
    throw new Error('Unexpected upstream: ' + request.url);
  }, options);
}
const page = body => ({ data: body, status: 200, headers: {} });

test('meta declares stable identity and quality setting', () => {
  assert.equal(meta.id, 'zhenguojian.spankbang');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.deepEqual(meta.linkDomains, ['spankbang.com', 'www.spankbang.com']);
  assert.equal(meta.settings[0].key, 'quality');
});

test('home lists recommended cards and dedupes by code', async () => {
  const { host, requests } = hostFor([[/^https:\/\/spankbang\.com\/$/, () => page(listingHTML)]]);
  const source = plugin(host);
  const result = await source.home.getSections({}, context());
  assert.equal(requests[0].url, 'https://spankbang.com/');
  assert.equal(result.items[0].id, 'recommended');
  assert.deepEqual(result.items[0].items.map(item => item.id), ['abc12345/test_video_title', 'def67890/second_clip']);
  assert.equal(result.items[0].items[0].title, 'Test Video Title');
  assert.equal(result.items[0].items[0].cover.url, 'https://cdn.spankbang.com/thumb/abc12345/1.jpg');
});

test('home section paginates through the numeric anchor', async () => {
  const secondPageHTML = listingHTML.replace('<a href="/trending_videos/2">2</a>', '<a href="/trending_videos/3">3</a>');
  const { host, requests } = hostFor([
    [/^https:\/\/spankbang\.com\/trending_videos\/2$/, () => page(secondPageHTML)],
    [/^https:\/\/spankbang\.com\//, () => page(listingHTML)]
  ]);
  const source = plugin(host);
  const first = await source.home.listSection({ sectionId: 'recommended' }, context());
  assert.deepEqual(JSON.parse(first.next), { page: 2, url: 'https://spankbang.com/trending_videos/2', sectionId: 'recommended' });
  const second = await source.home.listSection({ sectionId: 'recommended', cursor: first.next }, context());
  assert.equal(requests[1].url, 'https://spankbang.com/trending_videos/2');
  assert.equal(JSON.parse(second.next).page, 3);
});

test('catalog offers tags and lists them', async () => {
  const tagsHTML = '<a href="/s/amateur/">Amateur</a><a href="/s/asian/">Asian</a>';
  const { host, requests } = hostFor([
    [/^https:\/\/spankbang\.com\/tags\/$/, () => page(tagsHTML)],
    [/^https:\/\/spankbang\.com\/s\/amateur\/$/, () => page(listingHTML)]
  ]);
  const source = plugin(host);
  const categories = await source.catalog.getCategories({}, context());
  assert.deepEqual(categories.map(category => category.id), ['/', '/s/amateur/', '/s/asian/']);
  await source.catalog.list({ categoryId: '/s/amateur/' }, context());
  assert.equal(requests[1].url, 'https://spankbang.com/s/amateur/');
});

test('search builds keyword path and paginates with cursor', async () => {
  const { host, requests } = hostFor([[/^https:\/\/spankbang\.com\/s\/test\+clip\//, () => page(searchHTML)]]);
  const source = plugin(host);
  const result = await source.search.search({ query: 'Test Clip' }, context());
  assert.equal(requests[0].url, 'https://spankbang.com/s/test+clip/');
  assert.deepEqual(JSON.parse(result.next), { page: 2, url: 'https://spankbang.com/s/test+clip/2', query: 'Test Clip' });
  await source.search.search({ query: 'Test Clip', cursor: result.next }, context());
  assert.equal(requests[1].url, 'https://spankbang.com/s/test+clip/2');
});

test('detail reads heading, cover and tags', async () => {
  const { host, requests } = hostFor([[/^https:\/\/spankbang\.com\/abc12345\/video\//, () => page(detailHTML)]]);
  const source = plugin(host);
  const detail = await source.media.getDetail({ id: 'abc12345/test_video_title' }, context());
  assert.equal(requests[0].url, 'https://spankbang.com/abc12345/video/test_video_title');
  assert.equal(detail.title, 'Test Video Title');
  assert.equal(detail.cover.url, 'https://cdn.spankbang.com/thumb/abc12345/cover.jpg');
  assert.deepEqual(detail.tags, ['Amateur', 'HD']);
  assert.equal(detail.playlists[0].episodes[0].id, 'abc12345/test_video_title');
});

test('playback parses stream_data and prefers 720P by default', async () => {
  const { host } = hostFor([[/^https:\/\/spankbang\.com\//, () => page(playerHTML)]]);
  const source = plugin(host);
  const result = await source.media.resolvePlayback({ episodeId: 'abc12345/test_video_title' }, context());
  assert.deepEqual(result.streams.map(stream => stream.label), ['720P', '1080P', '480P']);
  assert.equal(result.streams[0].url, 'https://video.spankbang.com/720.mp4?token=a');
  assert.equal(result.streams[1].url, 'https://video.spankbang.com/1080.mp4?token=a&b=1');
  assert.equal(result.streams[0].format, 'progressive');
  assert.ok(result.expiresAt > Date.now());
});

test('quality setting switches the preferred stream', async () => {
  const { host } = hostFor([[/^https:\/\/spankbang\.com\//, () => page(playerHTML)]]);
  host.settings.get = key => (key === 'quality' ? 'high' : undefined);
  const source = plugin(host);
  const high = await source.media.resolvePlayback({ episodeId: 'abc12345/test_video_title' }, context());
  assert.equal(high.streams[0].label, '1080P');
  host.settings.get = key => (key === 'quality' ? 'low' : undefined);
  const low = await source.media.resolvePlayback({ episodeId: 'abc12345/test_video_title' }, context());
  assert.equal(low.streams[0].label, '480P');
});

test('matchUrl maps work pages to media ids', () => {
  const { host } = hostFor([]);
  const source = plugin(host);
  assert.deepEqual(source.media.matchUrl({ url: 'https://spankbang.com/abc12345/video/test_video_title' }), { mediaId: 'abc12345/test_video_title' });
  assert.deepEqual(source.media.matchUrl({ url: 'https://www.spankbang.com/abc12345/video/test_video_title/?ref=1' }), { mediaId: 'abc12345/test_video_title' });
  assert.equal(source.media.matchUrl({ url: 'https://spankbang.com/trending_videos/' }), null);
  assert.equal(source.media.matchUrl({ url: 'https://example.com/abc12345/video/x' }), null);
});

test('age gate surfaces an auth error', async () => {
  const { host } = hostFor([[/^https:\/\/spankbang\.com\//, () => page('<div id="av-wrapper">confirm age</div>')]]);
  const source = plugin(host);
  await assert.rejects(() => source.media.getDetail({ id: 'abc12345/test_video_title' }, context()), error => error.code === 'AUTH_REQUIRED');
});
