import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/fyptt.js';
import { createHost, context } from './helpers.mjs';

const card = (id, slug, title, cover, date) => [
  '<div class="fl-post-column"><div class="fl-post-grid-post fl-post-grid-image-above-title post-' + id + ' post type-post">',
  '<div class="fl-post-grid-image"> <a href="https://fyptt.to/' + id + '/' + slug + '/" rel="bookmark" title="' + title + '"> ',
  '<img decoding="async" width="396" height="704" src="' + cover + '" alt="' + title + '" /> </a></div>',
  '<div class="fl-post-grid-text"><h3 class="fl-post-grid-title" itemprop="headline"> <a href="https://fyptt.to/' + id + '/' + slug + '/" title="' + title + '">' + title + '</a></h3>',
  '<div class="fl-post-grid-meta"> <span class="fl-post-grid-date"> ' + date + ' </span></div></div></div></div>'
].join('');

const listingHTML = [
  card('24319', 'redhead-in-joker', 'Redhead In Joker Face Paint', 'https://fyptt.to/wp-content/uploads/2026/12/vid-1-396x704.webp', 'December 18, 2026'),
  card('24240', 'how-she-fucks', 'How She Fucks at Different Ages', 'https://fyptt.to/wp-content/uploads/2026/12/vid-2-396x704.webp', 'December 17, 2026'),
  '<a class="page-numbers" href="https://fyptt.to/page/2/">2</a>',
  '<a class="next page-numbers" href="https://fyptt.to/page/2/">Next &raquo;</a>'
].join('');

const homeHTML = [
  '<nav><ul id="menu-main-menu">',
  '<li><a href="https://fyptt.to/">Home</a></li><li><a href="https://fyptt.to/tiktok-nudes/">Nudes</a></li>',
  '<li><a href="https://fyptt.to/instagram-porn/">Instagram</a></li><li><a href="https://fyptt.to/contact-us/">Contact</a></li>',
  '</ul></nav>'
].join('');

const detailHTML = [
  '<h1 class="fl-heading"> <span class="fl-heading-text">Redhead In Joker Face Paint</span></h1>',
  '<meta property="og:title" content="Redhead In Joker Face Paint on TikTok - FYPTT" />',
  '<meta property="og:image" content="https://fyptt.to/wp-content/uploads/2026/12/vid-1.webp" />',
  '<meta property="og:description" content="Vertical clip" />',
  '<iframe src="https://fyptt.to/fypttstr.php?fileid=qBBamnlP&#038;mainurl=24319%2Fredhead-in-joker" allowfullscreen></iframe>'
].join('');

const embedHTML = [
  '<video-js id="my-video" class="vjs-big-play-centered">',
  '<source src="https://stream.fyptt.to/qBBamnlP.mp4?token=UGzWG&expires=1797735497" type="video/mp4" />',
  '</video-js>'
].join('');

function hostFor(routes, options) {
  return createHost(request => {
    for (const [pattern, handler] of routes) if (pattern.test(request.url)) return handler(new URL(request.url), request);
    throw new Error('Unexpected upstream: ' + request.url);
  }, options);
}
const page = body => ({ data: body, status: 200, headers: {} });

test('meta declares stable identity and domains', () => {
  assert.equal(meta.id, 'zhenguojian.fyptt');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.deepEqual(meta.linkDomains, ['fyptt.to', 'www.fyptt.to']);
});

test('home lists portrait cards with covers and dates', async () => {
  const { host, requests } = hostFor([[/^https:\/\/fyptt\.to\/$/, () => page(listingHTML)]]);
  const source = plugin(host);
  const result = await source.home.getSections({}, context());
  assert.equal(requests[0].url, 'https://fyptt.to/');
  const items = result.items[0].items;
  assert.deepEqual(items.map(item => item.id), ['24319', '24240']);
  assert.equal(items[0].title, 'Redhead In Joker Face Paint');
  assert.equal(items[0].badge, 'December 18, 2026');
  assert.match(items[1].cover.url, /vid-2-396x704\.webp$/);
  assert.equal(result.items[0].imageAspect, 'portrait');
});

test('home section paginates through the next link', async () => {
  const secondPage = listingHTML.replace(/https:\/\/fyptt\.to\/page\/2\//g, 'https://fyptt.to/page/3/');
  const { host, requests } = hostFor([
    [/^https:\/\/fyptt\.to\/page\/2\/$/, () => page(secondPage)],
    [/^https:\/\/fyptt\.to\/$/, () => page(listingHTML)]
  ]);
  const source = plugin(host);
  const first = await source.home.listSection({ sectionId: 'recommended' }, context());
  assert.deepEqual(JSON.parse(first.next), { page: 2, url: 'https://fyptt.to/page/2/', sectionId: 'recommended' });
  const second = await source.home.listSection({ sectionId: 'recommended', cursor: first.next }, context());
  assert.equal(requests[1].url, 'https://fyptt.to/page/2/');
  assert.equal(JSON.parse(second.next).page, 3);
});

test('catalog exposes categories from the menu and lists one', async () => {
  const { host, requests } = hostFor([
    [/^https:\/\/fyptt\.to\/$/, () => page(homeHTML)],
    [/^https:\/\/fyptt\.to\/tiktok-nudes\/$/, () => page(listingHTML)]
  ]);
  const source = plugin(host);
  const categories = await source.catalog.getCategories({}, context());
  assert.deepEqual(categories.map(category => category.id), ['/', '/tiktok-nudes/', '/instagram-porn/']);
  await source.catalog.list({ categoryId: '/tiktok-nudes/' }, context());
  assert.equal(requests[1].url, 'https://fyptt.to/tiktok-nudes/');
});

test('search uses the s parameter and keeps the cursor', async () => {
  const { host, requests } = hostFor([[/^https:\/\/fyptt\.to\/\?s=Test%20Clip$/, () => page(listingHTML)]]);
  const source = plugin(host);
  const result = await source.search.search({ query: 'Test Clip' }, context());
  assert.equal(requests[0].url, 'https://fyptt.to/?s=Test%20Clip');
  assert.deepEqual(JSON.parse(result.next), { page: 2, url: 'https://fyptt.to/page/2/', query: 'Test Clip' });
});

test('detail reads the heading and cover', async () => {
  const { host, requests } = hostFor([[/^https:\/\/fyptt\.to\/\?p=24319$/, () => page(detailHTML)]]);
  const source = plugin(host);
  const detail = await source.media.getDetail({ id: '24319' }, context());
  assert.equal(requests[0].url, 'https://fyptt.to/?p=24319');
  assert.equal(detail.title, 'Redhead In Joker Face Paint');
  assert.match(detail.cover.url, /vid-1\.webp$/);
  assert.equal(detail.episodeCount, 1);
});

test('playback follows the embed iframe to the stream source', async () => {
  const { host, requests } = hostFor([
    [/^https:\/\/fyptt\.to\/\?p=24319$/, () => page(detailHTML)],
    [/^https:\/\/fyptt\.to\/fypttstr\.php\?/, () => page(embedHTML)]
  ]);
  const source = plugin(host);
  const result = await source.media.resolvePlayback({ episodeId: '24319' }, context());
  assert.match(requests[1].url, /^https:\/\/fyptt\.to\/fypttstr\.php\?fileid=qBBamnlP&mainurl=/);
  assert.equal(result.streams.length, 1);
  assert.equal(result.streams[0].format, 'progressive');
  assert.match(result.streams[0].url, /^https:\/\/stream\.fyptt\.to\/qBBamnlP\.mp4\?/);
  assert.equal(result.streams[0].preferred, true);
  assert.match(result.streams[0].headers.Referer, /fypttstr\.php/);
});

test('playback rejects a detail page without an embed', async () => {
  const { host } = hostFor([[/^https:\/\/fyptt\.to\/\?p=24319$/, () => page(detailHTML.replace(/<iframe[\s\S]*?<\/iframe>/, ''))]]);
  const source = plugin(host);
  await assert.rejects(source.media.resolvePlayback({ episodeId: '24319' }, context()), error => error.code === 'UNSUPPORTED');
});

test('matchUrl accepts work links only', () => {
  const source = plugin(hostFor([]).host);
  assert.deepEqual(source.media.matchUrl({ url: 'https://fyptt.to/24319/redhead-in-joker/' }), { mediaId: '24319' });
  assert.equal(source.media.matchUrl({ url: 'https://fyptt.to/tiktok-nudes/' }), null);
  assert.equal(source.media.matchUrl({ url: 'https://example.com/24319/x/' }), null);
});
