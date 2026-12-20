import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/redgifs.js';
import { createHost, context } from './helpers.mjs';

const G1 = {
  id: 'awkwardsoupyyellowjacket', description: 'Test Clip One', duration: 13.995, views: 1200, width: 1080, height: 1918,
  tags: ['Anal', 'POV'], niches: ['adorable-porn', 'curvy-chicks'], userName: 'dream_girl22',
  urls: {
    thumbnail: 'https://media.redgifs.com/AwkwardSoupyYellowjacket-mobile.jpg',
    poster: 'https://media.redgifs.com/AwkwardSoupyYellowjacket-poster.jpg',
    hd: 'https://media.redgifs.com/AwkwardSoupyYellowjacket.mp4',
    sd: 'https://media.redgifs.com/AwkwardSoupyYellowjacket-mobile.mp4'
  }
};
const G2 = { ...G1, id: 'secondclipid', description: null, urls: { ...G1.urls, poster: 'https://media.redgifs.com/Second-poster.jpg' } };

function hostFor(routes, options) {
  const { host, requests } = createHost(request => {
    for (const [pattern, handler] of routes) if (pattern.test(request.url)) return handler(new URL(request.url), request);
    throw new Error('Unexpected upstream: ' + request.url);
  }, options);
  return { host, requests };
}
const json = body => ({ data: body, status: 200, headers: {} });
const auth = { data: { token: 'tok-1' }, status: 200, headers: {} };
const feed = order => json({ gifs: [G1, G2], page: 1, pages: 2, total: 10, order });

test('meta declares identity and domains', () => {
  assert.equal(meta.id, 'zhenguojian.redgifs');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.deepEqual(meta.linkDomains, ['redgifs.com', 'www.redgifs.com']);
});

test('home fetches sections with a temporary token', async () => {
  const { host, requests } = hostFor([
    [/^https:\/\/api\.redgifs\.com\/v2\/auth\/temporary$/, () => auth],
    [/^https:\/\/api\.redgifs\.com\/v2\/gifs\/search\?order=top/, () => feed('top')],
    [/^https:\/\/api\.redgifs\.com\/v2\/gifs\/search\?order=latest/, () => feed('latest')]
  ]);
  const source = plugin(host);
  const result = await source.home.getSections({}, context());
  assert.equal(requests[0].url, 'https://api.redgifs.com/v2/auth/temporary');
  assert.ok(result.items.length >= 1);
  assert.equal(result.items[0].items[0].title, 'Test Clip One');
  assert.equal(result.items[0].items[1].title, 'secondclipid');
  assert.equal(requests[1].headers.Authorization, 'Bearer tok-1');
});

test('home section paginates using page counts', async () => {
  const { host, requests } = hostFor([
    [/^https:\/\/api\.redgifs\.com\/v2\/auth\/temporary$/, () => auth],
    [/^https:\/\/api\.redgifs\.com\/v2\/gifs\/search\?order=top&count=24&page=2$/, () => json({ gifs: [G2], page: 2, pages: 2, total: 10 })]
  ]);
  const source = plugin(host);
  const result = await source.home.listSection({ sectionId: 'top', cursor: JSON.stringify({ page: 2 }) }, context());
  assert.equal(requests[1].url, 'https://api.redgifs.com/v2/gifs/search?order=top&count=24&page=2');
  assert.equal(result.next, null);
  assert.equal(result.items[0].id, 'secondclipid');
});

test('catalog lists niches and their gifs', async () => {
  const { host, requests } = hostFor([
    [/^https:\/\/api\.redgifs\.com\/v2\/auth\/temporary$/, () => auth],
    [/^https:\/\/api\.redgifs\.com\/v2\/niches\?count=60&page=1$/, () => json({ niches: [{ id: 'just-boobs', name: 'Just Boobs', gifs: 10 }], page: 1, pages: 31 })],
    [/^https:\/\/api\.redgifs\.com\/v2\/niches\/just-boobs\/gifs\?count=24&page=1$/, () => json({ gifs: [G1], page: 1, pages: 5, total: 100 })]
  ]);
  const source = plugin(host);
  const categories = await source.catalog.getCategories({}, context());
  assert.deepEqual(categories.map(category => category.id), ['top', 'latest', 'just-boobs']);
  const result = await source.catalog.list({ categoryId: 'just-boobs' }, context());
  assert.equal(requests[2].url, 'https://api.redgifs.com/v2/niches/just-boobs/gifs?count=24&page=1');
  assert.equal(result.items.length, 1);
  assert.deepEqual(JSON.parse(result.next), { page: 2, categoryId: 'just-boobs' });
});

test('search encodes the query and reuses the auth token', async () => {
  const { host, requests } = hostFor([
    [/^https:\/\/api\.redgifs\.com\/v2\/auth\/temporary$/, () => auth],
    [/^https:\/\/api\.redgifs\.com\/v2\/gifs\/search\?search_text=Test%20Clip&order=top&count=24&page=1$/, () => json({ gifs: [G1], page: 1, pages: 1, total: 1 })]
  ]);
  const source = plugin(host);
  await source.search.search({ query: 'Test Clip' }, context());
  await source.search.search({ query: 'Test Clip' }, context());
  assert.equal(requests.filter(request => request.url.endsWith('/auth/temporary')).length, 1);
  assert.equal(requests[1].url, 'https://api.redgifs.com/v2/gifs/search?search_text=Test%20Clip&order=top&count=24&page=1');
});

test('detail reads tags, credits and cover', async () => {
  const { host, requests } = hostFor([
    [/^https:\/\/api\.redgifs\.com\/v2\/auth\/temporary$/, () => auth],
    [/^https:\/\/api\.redgifs\.com\/v2\/gifs\/awkwardsoupyyellowjacket$/, () => json({ gif: G1 })]
  ]);
  const source = plugin(host);
  const detail = await source.media.getDetail({ id: 'awkwardsoupyyellowjacket' }, context());
  assert.equal(requests[1].url, 'https://api.redgifs.com/v2/gifs/awkwardsoupyyellowjacket');
  assert.equal(detail.title, 'Test Clip One');
  assert.equal(detail.duration, 13.995);
  assert.deepEqual(detail.tags.slice(0, 2), ['Anal', 'POV']);
  assert.deepEqual(detail.credits, [{ role: 'uploader', name: 'dream_girl22' }]);
  assert.match(detail.cover.url, /-poster\.jpg$/);
});

test('playback returns HD then SD progressive streams', async () => {
  const { host } = hostFor([
    [/^https:\/\/api\.redgifs\.com\/v2\/auth\/temporary$/, () => auth],
    [/^https:\/\/api\.redgifs\.com\/v2\/gifs\/awkwardsoupyyellowjacket$/, () => json({ gif: G1 })]
  ]);
  const source = plugin(host);
  const result = await source.media.resolvePlayback({ episodeId: 'awkwardsoupyyellowjacket' }, context());
  assert.deepEqual(result.streams.map(stream => stream.label), ['HD', 'SD']);
  assert.equal(result.streams[0].format, 'progressive');
  assert.equal(result.streams[0].headers.Referer, 'https://www.redgifs.com/watch/awkwardsoupyyellowjacket');
});

test('expired token is refreshed after a 401', async () => {
  const { host, requests } = hostFor([
    [/^https:\/\/api\.redgifs\.com\/v2\/auth\/temporary$/, () => ({ data: { token: 'fresh' }, status: 200, headers: {} })],
    [/^https:\/\/api\.redgifs\.com\/v2\/gifs\/awkwardsoupyyellowjacket$/, (url, request) => request.headers.Authorization === 'Bearer fresh' ? json({ gif: G1 }) : ({ data: { error: { code: 'InvalidToken' } }, status: 401, headers: {} })]
  ], { storage: { auth: JSON.stringify({ token: 'stale', expiresAt: Date.now() + 60000 }) } });
  const source = plugin(host);
  const detail = await source.media.getDetail({ id: 'awkwardsoupyyellowjacket' }, context());
  assert.equal(detail.id, 'awkwardsoupyyellowjacket');
  assert.equal(requests.filter(request => request.url.endsWith('/auth/temporary')).length, 1);
  assert.equal(requests[requests.length - 1].headers.Authorization, 'Bearer fresh');
});

test('matchUrl maps watch and iframe pages', () => {
  const { host } = hostFor([]);
  const source = plugin(host);
  assert.deepEqual(source.media.matchUrl({ url: 'https://www.redgifs.com/watch/awkwardsoupyyellowjacket' }), { mediaId: 'awkwardsoupyyellowjacket' });
  assert.deepEqual(source.media.matchUrl({ url: 'https://www.redgifs.com/ifr/awkwardsoupyyellowjacket/' }), { mediaId: 'awkwardsoupyyellowjacket' });
  assert.equal(source.media.matchUrl({ url: 'https://www.redgifs.com/gifs/awkwardsoupyyellowjacket/' }), null);
  assert.equal(source.media.matchUrl({ url: 'https://example.com/watch/awkwardsoupyyellowjacket' }), null);
});
