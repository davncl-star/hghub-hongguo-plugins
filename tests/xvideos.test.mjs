import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/xvideos.js';
import { createHost, context } from './helpers.mjs';

const listingHTML = [
  '<div class="thumb-block ">',
  '<div class="thumb-inside"><div class="thumb"><a href="/video.abc12345/test_video_title">',
  '<img data-src="https://cdn77.xvideos.com/videos/thumbs/ab/c1/23/abc12345/abc12345.1.jpg">',
  '<span class="duration">12:34</span></a></div></div>',
  '<div class="thumb-under"><p class="title"><a href="/video.abc12345/test_video_title" title="Test Video Title">Test Video Title</a></p>',
  '<p class="metadata"><span class="duration">12 min</span> <span class="views-count">1,234</span> views <a class="name" href="/amateur/uploader">Uploader</a></p></div>',
  '</div>',
  '<div class="thumb-block ">',
  '<div class="thumb-inside"><div class="thumb"><a href="/video.def67890/second_clip">',
  '<img src="https://cdn77.xvideos.com/videos/thumbs/de/f6/78/def67890/def67890.1.jpg">',
  '<span class="duration">3:21</span></a></div></div>',
  '<div class="thumb-under"><p class="title"><a href="/video.def67890/second_clip">Second Clip</a></p></div>',
  '</div>',
  '<ul class="pagination"><li><a href="/best/2">2</a></li><li><a href="/best/5">5</a></li></ul>'
].join('');

const detailHTML = [
  '<meta property="og:title" content="Test Video Title &period; 36 - XVIDEOS.COM">',
  '<meta property="og:image" content="https://cdn77.xvideos.com/videos/thumbs/ab/c1/23/abc12345/abc12345.1.jpg">',
  '<a href="/tags/amateur">Amateur</a><a href="/tags/hd-porn">HD Porn</a>',
  '<h2 class="page-title"><span class="duration">12 min</span></h2>',
  "<script>html5player.setVideoUrlHigh('/videos/abc12345/video.hd.mp4?e=123');",
  "html5player.setVideoUrlLow('https://cdn77-vid.xvideos.com/videos/abc12345/video.low.mp4?e=123');</script>"
].join('');

function hostFor(routes, options) {
  return createHost(request => {
    for (const [pattern, handler] of routes) if (pattern.test(request.url)) return handler(new URL(request.url), request);
    throw new Error('Unexpected upstream: ' + request.url);
  }, options);
}
const page = body => ({ data: body, status: 200, headers: {} });

test('meta declares stable identity and native network', () => {
  assert.equal(meta.id, 'zhenguojian.xvideos');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.equal(meta.settings[0].key, 'quality');
});

test('catalog parses cards and advances cursor', async () => {
  const { host, requests } = hostFor([[/^https:\/\/www\.xvideos\.com\/best/ , () => page(listingHTML)]]);
  const source = plugin(host);
  const result = await source.catalog.list({ categoryId: '/best' }, context());
  assert.deepEqual(result.items.map(item => item.id), ['video.abc12345/test_video_title', 'video.def67890/second_clip']);
  assert.equal(result.items[0].title, 'Test Video Title');
  assert.equal(result.items[0].cover.url, 'https://cdn77.xvideos.com/videos/thumbs/ab/c1/23/abc12345/abc12345.1.jpg');
  assert.equal(result.items[0].badge, '12:34');
  assert.deepEqual(result.items[0].stats, { views: 1234 });
  assert.equal(requests[0].url, 'https://www.xvideos.com/best');
  assert.deepEqual(JSON.parse(result.next), { page: 2, categoryId: '/best' });
  const second = await source.catalog.list({ categoryId: '/best', cursor: result.next }, context());
  assert.equal(requests[1].url, 'https://www.xvideos.com/best/2');
  assert.equal(JSON.parse(second.next).page, 3);
});

test('tag category keeps its path', async () => {
  const { host, requests } = hostFor([[/^https:\/\/www\.xvideos\.com\/tags\/amateur/, () => page(listingHTML)]]);
  const source = plugin(host);
  await source.catalog.list({ categoryId: '/tags/amateur' }, context());
  assert.equal(requests[0].url, 'https://www.xvideos.com/tags/amateur');
});

test('category list skips the A-Z index links', async () => {
  const tagsHTML = '<a href="/tags/09">#</a><a href="/tags/a">A</a><a href="/tags/amateur">Amateur</a><a href="/tags/z">Z</a>';
  const { host } = hostFor([[/^https:\/\/www\.xvideos\.com\/tags$/, () => page(tagsHTML)]]);
  const source = plugin(host);
  const categories = await source.catalog.getCategories({}, context());
  assert.deepEqual(categories.map(category => category.label), ['排行榜', 'Amateur']);
  assert.deepEqual(categories.map(category => category.id), ['/best', '/tags/amateur']);
});

test('search builds keyword query and paginates with p', async () => {
  const { host, requests } = hostFor([[/xvideos\.com\/\?k=/, () => page(listingHTML)]]);
  const source = plugin(host);
  const result = await source.search.search({ query: 'test clip' }, context());
  assert.equal(requests[0].url, 'https://www.xvideos.com/?k=test%20clip');
  assert.deepEqual(JSON.parse(result.next), { page: 2, query: 'test clip' });
  await source.search.search({ query: 'test clip', cursor: result.next }, context());
  assert.equal(requests[1].url, 'https://www.xvideos.com/?k=test%20clip&p=2');
});

test('detail reads og metadata and tags', async () => {
  const { host } = hostFor([[/video\.abc12345/, () => page(detailHTML)]]);
  const source = plugin(host);
  const detail = await source.media.getDetail({ id: 'video.abc12345/test_video_title' }, context());
  assert.equal(detail.title, 'Test Video Title . 36 - XVIDEOS.COM');
  assert.deepEqual(detail.tags, ['Amateur', 'HD Porn']);
  assert.equal(detail.playlists[0].episodes[0].id, 'video.abc12345/test_video_title');
});

test('playback resolves high and low MP4 streams', async () => {
  const { host } = hostFor([[/video\.abc12345/, () => page(detailHTML)]]);
  const source = plugin(host);
  const result = await source.media.resolvePlayback({ episodeId: 'video.abc12345/test_video_title' }, context());
  assert.deepEqual(result.streams.map(s => s.label), ['高清', '标清']);
  assert.equal(result.streams[0].url, 'https://www.xvideos.com/videos/abc12345/video.hd.mp4?e=123');
  assert.equal(result.streams[0].format, 'progressive');
  assert.equal(result.streams[1].url, 'https://cdn77-vid.xvideos.com/videos/abc12345/video.low.mp4?e=123');
  assert.equal(result.streams[0].headers.Referer, 'https://www.xvideos.com/video.abc12345/test_video_title');
});

test('matchUrl accepts xvideos video links only', () => {
  const source = plugin(createHost(() => page('')).host);
  assert.deepEqual(source.media.matchUrl({ url: 'https://www.xvideos.com/video.abc12345/test_video_title' }), { mediaId: 'video.abc12345/test_video_title' });
  assert.equal(source.media.matchUrl({ url: 'https://www.xvideos.com/tags/amateur' }), null);
  assert.equal(source.media.matchUrl({ url: 'https://evil.example/video.abc12345/x' }), null);
});
