import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/jable.js';
import { createHost, context } from './helpers.mjs';

const listingHTML = [
  '<div class="video-img-box mb-4">',
  '<div class="img-box"><a href="https://jable.tv/videos/ipzz-961/"><img class="lazyload" data-src="https://assets-cdn.jable.tv/cover/ipzz-961.jpg"></a></div>',
  '<div class="detail"><h6 class="title"><a href="https://jable.tv/videos/ipzz-961/">IPZZ-961 測試影片 中文字幕</a></h6></div>',
  '</div>',
  '<div class="video-img-box mb-4">',
  '<div class="img-box"><a href="https://jable.tv/videos/abcd-123-uncensored/"><img class="lazyload" data-src="https://assets-cdn.jable.tv/cover/abcd-123.jpg"></a></div>',
  '<div class="detail"><h6 class="title"><a href="https://jable.tv/videos/abcd-123-uncensored/">ABCD-123 第二部</a></h6></div>',
  '</div>',
  '<ul class="pagination"><li><a href="https://jable.tv/hot/2/">2</a></li><li><a href="https://jable.tv/hot/5/">5</a></li></ul>'
].join('');

const detailHTML = [
  '<meta property="og:image" content="https://assets-cdn.jable.tv/cover/ipzz-961.jpg">',
  '<section class="video-info pb-3">',
  '<h4 class="h3-md mb-1">IPZZ-961 測試影片 中文字幕</h4>',
  '<div class="tags">',
  '<a href="https://jable.tv/categories/chinese-subtitle/"><span class="badge">中文字幕</span></a>',
  '<a href="https://jable.tv/models/misa/"><span data-original-title="真田美沙">Misa</span></a>',
  '</div>',
  '<h5 class="desc h6-md">描述文字</h5>',
  '</section>',
  "<script>var hlsUrl = 'https://cdn.jable.tv/manifest/ipzz-961/master.m3u8';</script>"
].join('');

function hostFor(routes, options) {
  return createHost(request => {
    const u = new URL(request.url);
    if (u.hostname === 'jable.tv' && /^\/videos\/[a-z0-9-]+\/$/.test(u.pathname)) return { data: detailHTML };
    for (const [pattern, handler] of routes) if (pattern.test(u.pathname + u.search) || pattern.test(request.url)) return handler(u, request);
    throw new Error('Unexpected upstream: ' + request.url);
  }, options);
}
const page = body => ({ data: body, status: 200, headers: {} });

test('meta declares browser network and stable identity', () => {
  assert.equal(meta.id, 'zhenguojian.jable');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.deepEqual(meta.network, { mode: 'browser', origin: 'https://jable.tv', vpnHint: true });
});

test('catalog parses cards and advances cursor', async () => {
  const { host, requests } = hostFor([[/^\/hot\//, () => page(listingHTML)]]);
  const source = plugin(host);
  const result = await source.catalog.list({ categoryId: 'hot' }, context());
  assert.deepEqual(result.items.map(item => item.id), ['jable:ipzz-961', 'jable:abcd-123-uncensored']);
  assert.equal(result.items[0].title, 'IPZZ-961 測試影片 中文字幕');
  assert.equal(result.items[0].cover.url, 'https://assets-cdn.jable.tv/cover/ipzz-961.jpg');
  assert.deepEqual(result.items[0].tags, ['IPZZ-961']);
  assert.equal(requests[0].url, 'https://jable.tv/hot/');
  const second = await source.catalog.list({ categoryId: 'hot', cursor: result.next }, context());
  assert.equal(requests[1].url, 'https://jable.tv/hot/2/');
  assert.equal(second.next, JSON.parse(result.next).page < 5 ? JSON.stringify({ page: 3, categoryId: 'hot' }) : null);
});

test('home builds sections and search encodes keyword', async () => {
  const { host, requests } = hostFor([[/^\/hot\/|^\/latest-updates\/|^\/new-release\/|^\/search\//, () => page(listingHTML)]]);
  const source = plugin(host);
  const sections = await source.home.getSections({}, context());
  assert.deepEqual(sections.items.map(section => section.id), ['hot', 'new', 'release']);
  const found = await source.search.search({ query: 'IPZZ-961' }, context());
  assert.equal(found.items.length, 2);
  assert.ok(requests.some(request => request.url === 'https://jable.tv/search/IPZZ-961/'));
});

test('detail keeps title, cover, tags and single episode', async () => {
  const { host } = hostFor([]);
  const detail = await plugin(host).media.getDetail({ id: 'jable:ipzz-961' }, context());
  assert.equal(detail.title, 'IPZZ-961 測試影片 中文字幕');
  assert.equal(detail.cover.url, 'https://assets-cdn.jable.tv/cover/ipzz-961.jpg');
  assert.ok(detail.tags.includes('中文字幕'));
  assert.ok(detail.tags.includes('真田美沙'));
  assert.equal(detail.episodeCount, 1);
  assert.deepEqual(detail.playlists[0].episodes.map(episode => episode.id), ['jable:ipzz-961:1']);
});

test('resolvePlayback validates hlsUrl and labels stream', async () => {
  const { host } = hostFor([]);
  host.settings.get = key => key === 'quality' ? '720' : undefined;
  const playback = await plugin(host).media.resolvePlayback({ episodeId: 'jable:ipzz-961:1' }, context());
  assert.equal(playback.streams.length, 1);
  assert.equal(playback.streams[0].format, 'hls');
  assert.equal(playback.streams[0].height, 720);
  assert.equal(playback.streams[0].url, 'https://cdn.jable.tv/manifest/ipzz-961/master.m3u8');
  assert.equal(playback.streams[0].headers.Referer, 'https://jable.tv/videos/ipzz-961/');
});

test('matchUrl recognises only Jable detail URLs', () => {
  const { host } = hostFor([]);
  const source = plugin(host);
  assert.deepEqual(source.media.matchUrl({ url: 'https://jable.tv/videos/ipzz-961/' }), { mediaId: 'jable:ipzz-961' });
  assert.equal(source.media.matchUrl({ url: 'https://supjav.com/zh/123456.html' }), null);
});
