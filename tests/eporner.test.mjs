import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/eporner.js';
import { createHost, context } from './helpers.mjs';

const listingHTML = [
  '<div class="mb" data-id="19198978"><div class="mbimg"><div class="mbcontent"><a href="/video-FvNAfXSV8A3/habis-dijajani/">',
  '<img src="https://static-sg-cdn.eporner.com/thumbs/static4/1/19/191/19198978/15_240.jpg" alt="Habis Dijajani"></a>',
  '<div class="mvhdico" title="Quality"><span>720p</span></div></div></div>',
  '<div class="mbunder"><p class="mbtit"><a href="/video-FvNAfXSV8A3/habis-dijajani/">Habis Dijajani</a></p>',
  '<p class="mbstats"><span class="mbtim" title="Duration">2:08</span><span class="mbvie" title="Views">163,385</span></p></div></div>',
  '<div class="mb hdy" data-id="19135864"><div class="mbimg"><div class="mbcontent"><a href="/video-lgGpgDWUZrl/sayuri-un/">',
  '<img class="lazyimg" data-src="https://static-sg-cdn.eporner.com/thumbs/static4/1/19/191/19135864/13_240.jpg" alt="Sayuri Un"></a></div></div>',
  '<div class="mbunder"><p class="mbtit"><a href="/video-lgGpgDWUZrl/sayuri-un/">Sayuri Un</a></p></div></div>',
  "<span class='nmhere'>1</span><a href='/2/' title='Page 2'><span>2</span></a>"
].join('');

const detailHTML = [
  '<meta property="og:image" content="https://static-sg-cdn.eporner.com/thumbs/static4/1/19/191/19198978/15_360.jpg">',
  '<meta property="og:description" content="A test clip">',
  '<h1 style="font-size:1.91em;">Habis Dijajani <span class="vid-length">2min</span><span class="vid-quality">720p</span></h1>',
  '<a href="/tag/amateur/">Amateur</a><a href="/tag/hd-porn/">HD Porn</a>'
].join('');

const playerHTML = [
  '<script type="application/ld+json">{"contentUrl": "https://gvideo.eporner.com/FvNAfXSV8A3/FvNAfXSV8A3.mp4"}</script>',
  '<a href="/dload/FvNAfXSV8A3/240/19198978-240p.mp4">Download MP4 (240p)</a>',
  '<a href="/dload/FvNAfXSV8A3/720/19198978-720p.mp4">Download MP4 (720p)</a>',
  '<a href="/dload/FvNAfXSV8A3/1080/19198978-1080p.mp4">Download MP4 (1080p)</a>'
].join('');

function hostFor(routes, options) {
  return createHost(request => {
    for (const [pattern, handler] of routes) if (pattern.test(request.url)) return handler(new URL(request.url), request);
    throw new Error('Unexpected upstream: ' + request.url);
  }, options);
}
const page = body => ({ data: body, status: 200, headers: {} });

test('meta declares stable identity and quality setting', () => {
  assert.equal(meta.id, 'zhenguojian.eporner');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.deepEqual(meta.linkDomains, ['eporner.com', 'www.eporner.com']);
  assert.equal(meta.settings[0].key, 'quality');
});

test('home lists recommended cards with badge and stats', async () => {
  const { host, requests } = hostFor([[/^https:\/\/www\.eporner\.com\/$/, () => page(listingHTML)]]);
  const source = plugin(host);
  const result = await source.home.getSections({}, context());
  assert.equal(requests[0].url, 'https://www.eporner.com/');
  assert.deepEqual(result.items[0].items.map(item => item.id), ['FvNAfXSV8A3/habis-dijajani', 'lgGpgDWUZrl/sayuri-un']);
  assert.equal(result.items[0].items[0].title, 'Habis Dijajani');
  assert.equal(result.items[0].items[1].cover.url, 'https://static-sg-cdn.eporner.com/thumbs/static4/1/19/191/19135864/13_240.jpg');
  assert.equal(result.items[0].items[0].badge, '2:08');
  assert.deepEqual(result.items[0].items[0].stats, { views: 163385 });
});

test('home section paginates through numeric page anchors', async () => {
  const secondPage = listingHTML.replace("/2/' title='Page 2'><span>2", "/3/' title='Page 3'><span>3");
  const { host, requests } = hostFor([
    [/^https:\/\/www\.eporner\.com\/2\/$/, () => page(secondPage)],
    [/^https:\/\/www\.eporner\.com\/$/, () => page(listingHTML)]
  ]);
  const source = plugin(host);
  const first = await source.home.listSection({ sectionId: 'recommended' }, context());
  assert.deepEqual(JSON.parse(first.next), { page: 2, url: 'https://www.eporner.com/2/', sectionId: 'recommended' });
  const second = await source.home.listSection({ sectionId: 'recommended', cursor: first.next }, context());
  assert.equal(requests[1].url, 'https://www.eporner.com/2/');
  assert.equal(JSON.parse(second.next).page, 3);
});

test('catalog offers categories and lists a category', async () => {
  const homeHTML = '<a data-nav-item="categories.category" href="/cat/japanese/" title="Japanese Porn">Japanese</a><a href="/cat/anal/">Anal</a>';
  const { host, requests } = hostFor([
    [/^https:\/\/www\.eporner\.com\/$/, () => page(homeHTML)],
    [/^https:\/\/www\.eporner\.com\/cat\/japanese\/$/, () => page(listingHTML)]
  ]);
  const source = plugin(host);
  const categories = await source.catalog.getCategories({}, context());
  assert.deepEqual(categories.map(category => category.id), ['/', '/cat/japanese/', '/cat/anal/']);
  await source.catalog.list({ categoryId: '/cat/japanese/' }, context());
  assert.equal(requests[1].url, 'https://www.eporner.com/cat/japanese/');
});

test('search builds a keyword path and carries the cursor', async () => {
  const searchHTML = listingHTML.replace(/href='\/2\//, "href='/tag/test-clip/2/'");
  const { host, requests } = hostFor([[/^https:\/\/www\.eporner\.com\/search\/test-clip\//, () => page(searchHTML)]]);
  const source = plugin(host);
  const result = await source.search.search({ query: 'Test Clip' }, context());
  assert.equal(requests[0].url, 'https://www.eporner.com/search/test-clip/');
  assert.deepEqual(JSON.parse(result.next), { page: 2, url: 'https://www.eporner.com/tag/test-clip/2/', query: 'Test Clip' });
});

test('detail reads the heading without duration badges and tags', async () => {
  const { host, requests } = hostFor([[/^https:\/\/www\.eporner\.com\/video-FvNAfXSV8A3\//, () => page(detailHTML)]]);
  const source = plugin(host);
  const detail = await source.media.getDetail({ id: 'FvNAfXSV8A3/habis-dijajani' }, context());
  assert.equal(requests[0].url, 'https://www.eporner.com/video-FvNAfXSV8A3/habis-dijajani/');
  assert.equal(detail.title, 'Habis Dijajani');
  assert.equal(detail.cover.url, 'https://static-sg-cdn.eporner.com/thumbs/static4/1/19/191/19198978/15_360.jpg');
  assert.deepEqual(detail.tags, ['Amateur', 'HD Porn']);
});

test('playback prefers 720P and honours the quality setting', async () => {
  const { host } = hostFor([[/^https:\/\/www\.eporner\.com\//, () => page(playerHTML)]]);
  const source = plugin(host);
  const auto = await source.media.resolvePlayback({ episodeId: 'FvNAfXSV8A3/habis-dijajani' }, context());
  assert.deepEqual(auto.streams.map(stream => stream.label), ['720P', '1080P', '240P']);
  assert.equal(auto.streams[0].url, 'https://www.eporner.com/dload/FvNAfXSV8A3/720/19198978-720p.mp4');
  host.settings.get = key => (key === 'quality' ? 'high' : undefined);
  const high = await source.media.resolvePlayback({ episodeId: 'FvNAfXSV8A3/habis-dijajani' }, context());
  assert.equal(high.streams[0].label, '1080P');
});

test('playback falls back to the direct content URL', async () => {
  const { host } = hostFor([[/^https:\/\/www\.eporner\.com\//, () => page('<span data-vid="FvNAfXSV8A3/FvNAfXSV8A3.mp4"></span>')]]);
  const source = plugin(host);
  const result = await source.media.resolvePlayback({ episodeId: 'FvNAfXSV8A3/habis-dijajani' }, context());
  assert.equal(result.streams[0].url, 'https://gvideo.eporner.com/FvNAfXSV8A3/FvNAfXSV8A3.mp4');
});

test('matchUrl maps work pages to media ids', () => {
  const { host } = hostFor([]);
  const source = plugin(host);
  assert.deepEqual(source.media.matchUrl({ url: 'https://www.eporner.com/video-FvNAfXSV8A3/habis-dijajani/' }), { mediaId: 'FvNAfXSV8A3/habis-dijajani' });
  assert.equal(source.media.matchUrl({ url: 'https://www.eporner.com/cat/japanese/' }), null);
  assert.equal(source.media.matchUrl({ url: 'https://example.com/video-FvNAfXSV8A3/x/' }), null);
});
