import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/thumbzilla.js';
import { createHost, context } from './helpers.mjs';

const listingHTML = [
  '<a href="/watch/318953101/" data-testid="plw_video_thumbnail_link" class=" tm_video_link video-box-image js_video-box-url">',
  '<div data-testid="video-thumbnail" class="thumb-image-container"><img class="thumb-image" data-testid="video-thumb"',
  ' data-src="https://pix-cdn77.ypncdn.com/c6531/videos/202612/19/73362415/original_73362415.mp4/plain/rs:fit:320:180/vts:689?hash=w-sV3H6nB0TUH0l4Sld_pjRE8dU=&amp;validto=1797698480"',
  ' src="data:image/png;base64,iVBORw0KGgo=" data-poster="https://pix-cdn77.ypncdn.com/c6531/videos/202612/19/73362415/original_73362415.mp4/plain/rs:fit:320:180/vts:689?hash=w-sV3H6nB0TUH0l4Sld_pjRE8dU=&amp;validto=1797698480"',
  ' alt="I Ride Him Cowgirl While My Tattooed Girl Watches Close"></div>',
  '<div class="video-properties"><div class="video-duration tm_video_duration"><span>15:19</span></div></div></a>',
  '<a href="/watch/318952801/" class=" tm_video_link video-box-image">',
  '<img class="thumb-image" data-src="https://pix-cdn77.ypncdn.com/c6531/videos/202612/19/73362416/preview.mp4" data-poster="https://pix-cdn77.ypncdn.com/c6531/videos/202612/19/73362416/thumb.jpg" alt="Second Video"></a>',
  '<link rel="next" href="https://www.thumbzilla.com/?page=2" />'
].join('');

const detailHTML = [
  '<meta property="og:image" content="https://pix-cdn77.ypncdn.com/c6531/videos/202612/19/73362415/original_73362415.mp4/plain/rs:fit:1280:720/vts:689?hash=g8Yn&amp;validto=1797699880" />',
  '<meta name="description" content="Watch a test clip online on Thumbzilla.com." />',
  '<meta property="video:duration" content="919" />',
  '<h1 class="videoTitle tm_videoTitle" data-testid="video_title"> I Ride Him Cowgirl While My Tattooed Girl Watches Close </h1>',
  '<a class="button bubble-button bubble-porntag tm_carousel_tag" href="/porntags/blowjob/">blowjob</a>',
  '<a class="button bubble-button bubble-porntag tm_carousel_tag" href="/porntags/cowgirl/">cowgirl</a>',
  '<a class="author-title-text " href="/channel/mofos/">MofosNetwork</a>'
].join('');

const playerHTML = [
  'mediaPriority: \'hls\',',
  'mediaDefinition: [{"format":"hls","videoUrl":"https:\/\/www.thumbzilla.com\/media\/hls\/?s=token","remote":true},{"format":"mp4","videoUrl":"https:\/\/www.thumbzilla.com\/media\/mp4\/?s=token","remote":true}],',
  'poster: \'https://pix-cdn77.ypncdn.com/x.jpg\',',
  'videoUrl: \'https://www.thumbzilla.com/watch/318953101/\','
].join('');

function hostFor(routes, options) {
  return createHost(request => {
    for (const [pattern, handler] of routes) if (pattern.test(request.url)) return handler(new URL(request.url), request);
    throw new Error('Unexpected upstream: ' + request.url);
  }, options);
}
const page = body => ({ data: body, status: 200, headers: {} });

test('meta declares stable identity and domains', () => {
  assert.equal(meta.id, 'zhenguojian.thumbzilla');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.deepEqual(meta.linkDomains, ['thumbzilla.com', 'www.thumbzilla.com']);
});

test('home lists cards using poster images and duration badges', async () => {
  const { host, requests } = hostFor([[/^https:\/\/www\.thumbzilla\.com\/$/, () => page(listingHTML)]]);
  const source = plugin(host);
  const result = await source.home.getSections({}, context());
  assert.equal(requests[0].url, 'https://www.thumbzilla.com/');
  const items = result.items[0].items;
  assert.deepEqual(items.map(item => item.id), ['318953101', '318952801']);
  assert.equal(items[0].title, 'I Ride Him Cowgirl While My Tattooed Girl Watches Close');
  assert.equal(items[0].badge, '15:19');
  assert.match(items[1].cover.url, /thumb\.jpg$/);
  assert.doesNotMatch(items[0].cover.url, /&amp;/);
  assert.match(items[0].cover.url, /&validto=\d+$/);
});

test('home section paginates through rel=next', async () => {
  const secondPage = listingHTML.replace('https://www.thumbzilla.com/?page=2', 'https://www.thumbzilla.com/?page=3');
  const { host, requests } = hostFor([
    [/^https:\/\/www\.thumbzilla\.com\/\?page=2$/, () => page(secondPage)],
    [/^https:\/\/www\.thumbzilla\.com\/$/, () => page(listingHTML)]
  ]);
  const source = plugin(host);
  const first = await source.home.listSection({ sectionId: 'recommended' }, context());
  assert.deepEqual(JSON.parse(first.next), { page: 2, url: 'https://www.thumbzilla.com/?page=2', sectionId: 'recommended' });
  const second = await source.home.listSection({ sectionId: 'recommended', cursor: first.next }, context());
  assert.equal(requests[1].url, 'https://www.thumbzilla.com/?page=2');
  assert.equal(JSON.parse(second.next).page, 3);
});

test('catalog exposes categories and lists one', async () => {
  const homeHTML = '<a class="menu_elem_text" href="/categories/">Categories</a><a class="menu_elem_text" href="/category/anal/">Anal</a><a class="menu_elem_text" href="/category/amateur/">Amateur</a>';
  const { host, requests } = hostFor([
    [/^https:\/\/www\.thumbzilla\.com\/$/, () => page(homeHTML)],
    [/^https:\/\/www\.thumbzilla\.com\/category\/anal\/$/, () => page(listingHTML)]
  ]);
  const source = plugin(host);
  const categories = await source.catalog.getCategories({}, context());
  assert.deepEqual(categories.map(category => category.id), ['/', '/category/anal/', '/category/amateur/']);
  await source.catalog.list({ categoryId: '/category/anal/' }, context());
  assert.equal(requests[1].url, 'https://www.thumbzilla.com/category/anal/');
});

test('search uses the query parameter and keeps the cursor', async () => {
  const { host, requests } = hostFor([[/^https:\/\/www\.thumbzilla\.com\/search\/\?query=Test%20Clip/, () => page(listingHTML)]]);
  const source = plugin(host);
  const result = await source.search.search({ query: 'Test Clip' }, context());
  assert.equal(requests[0].url, 'https://www.thumbzilla.com/search/?query=Test%20Clip');
  assert.deepEqual(JSON.parse(result.next), { page: 2, url: 'https://www.thumbzilla.com/?page=2', query: 'Test Clip' });
});

test('detail reads title, cover, duration, tags and uploader', async () => {
  const { host, requests } = hostFor([[/^https:\/\/www\.thumbzilla\.com\/watch\/318953101\/$/, () => page(detailHTML)]]);
  const source = plugin(host);
  const detail = await source.media.getDetail({ id: '318953101' }, context());
  assert.equal(requests[0].url, 'https://www.thumbzilla.com/watch/318953101/');
  assert.equal(detail.title, 'I Ride Him Cowgirl While My Tattooed Girl Watches Close');
  assert.equal(detail.duration, 919);
  assert.deepEqual(detail.tags, ['blowjob', 'cowgirl']);
  assert.deepEqual(detail.credits, [{ role: 'uploader', name: 'MofosNetwork' }]);
  assert.equal(detail.cover.url, 'https://pix-cdn77.ypncdn.com/c6531/videos/202612/19/73362415/original_73362415.mp4/plain/rs:fit:1280:720/vts:689?hash=g8Yn&validto=1797699880');
});

test('playback expands the HLS manifest endpoint and prefers 720P', async () => {
  const variants = JSON.stringify([
    { format: 'hls', quality: '720', height: 404, videoUrl: 'https://ev-h-ph.ypncdn.com/hls/c6541/720P_4000K_1.mp4/master.m3u8?validto=1&hash=a' },
    { format: 'hls', quality: '1080', height: 404, videoUrl: 'https://ev-h-ph.ypncdn.com/hls/c6541/1080P_4000K_1.mp4/master.m3u8?validto=1&hash=b' },
    { format: 'hls', quality: '480', height: 404, videoUrl: 'https://ev-h-ph.ypncdn.com/hls/c6541/480P_2000K_1.mp4/master.m3u8?validto=1&hash=c' }
  ]);
  const { host, requests } = hostFor([
    [/^https:\/\/www\.thumbzilla\.com\/watch\/318953101\/$/, () => page(playerHTML)],
    [/^https:\/\/www\.thumbzilla\.com\/media\/hls\//, () => page(variants)]
  ]);
  const source = plugin(host);
  const result = await source.media.resolvePlayback({ episodeId: '318953101' }, context());
  assert.equal(requests[1].url, 'https://www.thumbzilla.com/media/hls/?s=token');
  assert.deepEqual(result.streams.map(stream => stream.label), ['720P', '1080P', '480P']);
  assert.equal(result.streams[0].format, 'hls');
  assert.match(result.streams[0].url, /720P_4000K/);
  assert.equal(result.streams[0].headers.Referer, 'https://www.thumbzilla.com/watch/318953101/');
});

test('matchUrl maps watch pages and rejects other paths', () => {
  const { host } = hostFor([]);
  const source = plugin(host);
  assert.deepEqual(source.media.matchUrl({ url: 'https://www.thumbzilla.com/watch/318953101/' }), { mediaId: '318953101' });
  assert.equal(source.media.matchUrl({ url: 'https://www.thumbzilla.com/category/anal/' }), null);
  assert.equal(source.media.matchUrl({ url: 'https://example.com/watch/318953101/' }), null);
});
