import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/ixxx.js';
import { createHost, context } from './helpers.mjs';

const BASE = 'https://www.ixxx.com';
const page = (body, extra = {}) => ({ data: body, status: 200, headers: {}, ...extra });

const card = (id, title, cover, badge) => [
  '<a href="/out/?l=' + Buffer.from('https://txxx.me/videos/' + id).toString('base64') + '" class="item-link" title="' + title + '">',
  '<img data-src="' + cover + '" alt="' + title + '">',
  badge ? '<span class="badge">' + badge + '</span>' : '',
  '</a>'
].join('');

const listing = [
  '<div class="item">', card('111', 'First Clip', 'https://cdn.example.com/1.jpg', '12:34'), '</div>',
  '<div class="item">', card('222', 'Second Clip', 'https://cdn.example.com/2.jpg', 'preview'), '</div>',
  '<nav><a href="/rating?page=2">2</a></nav>'
].join('');

const directory = '<div><a href="/c/asian/">Asian</a><a href="/c/milf/">MILF</a><a href="/a-z/">A-Z</a></div>';

function hostFor(routes, options) {
  return createHost(request => {
    for (const [pattern, handler] of routes) {
      if (pattern.test(request.url) && (!handler.method || handler.method === request.method)) return handler(new URL(request.url), request);
    }
    throw new Error('Unexpected upstream: ' + request.method + ' ' + request.url);
  }, options);
}
const reply = handler => Object.assign(handler, {});

test('meta declares stable identity and domains', () => {
  assert.equal(meta.id, 'zhenguojian.ixxx');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.deepEqual(meta.linkDomains, ['ixxx.com', 'www.ixxx.com']);
  assert.equal(meta.network.mode, 'browser');
});

test('catalog exposes dynamic category filters', async () => {
  const { host, requests } = hostFor([
    [/^https:\/\/www\.ixxx\.com\/rating$/, () => page(directory)],
    [/^https:\/\/www\.ixxx\.com\/a-z\/$/, () => page('<a href="/c/anal/">Anal</a>')]
  ]);
  const source = plugin(host);
  const result = await source.catalog.getFilters({ categoryId: 'all' }, context());
  assert.equal(requests[0].url, BASE + '/rating');
  assert.equal(requests.length, 1);
  assert.deepEqual(result.filters[0].options.map(option => option.id), ['', '/c/asian/', '/c/milf/']);
});

test('catalog lists a category and follows numeric pagination', async () => {
  const { host, requests } = hostFor([
    [/^https:\/\/www\.ixxx\.com\/rating\?page=2$/, () => page(listing)],
    [/^https:\/\/www\.ixxx\.com\/c\/asian\/$/, () => page(listing)]
  ]);
  const source = plugin(host);
  const first = await source.catalog.list({ categoryId: 'all', filters: { category: '/c/asian/' } }, context());
  assert.equal(requests[0].url, BASE + '/c/asian/');
  assert.deepEqual(first.items.map(item => item.id), ['https://txxx.me/videos/111', 'https://txxx.me/videos/222']);
  assert.equal(first.items[0].title, 'First Clip');
  assert.equal(first.items[0].badge, '12:34');
  assert.equal(first.items[1].badge, undefined);
  assert.deepEqual(JSON.parse(first.next), { page: 2, url: BASE + '/rating?page=2' });
  const second = await source.catalog.list({ categoryId: 'all', cursor: first.next }, context());
  assert.equal(requests[1].url, BASE + '/rating?page=2');
});

test('search posts the site form and follows a 303 redirect', async () => {
  const home = '<form action="/search/" method="post"><input name="search_query[query]" value=""></form>';
  const { host, requests } = hostFor([
    [/^https:\/\/www\.ixxx\.com\/$/, () => page(home)],
    [/^https:\/\/www\.ixxx\.com\/search\/$/, () => ({ data: '', status: 303, headers: { location: '/search/results/?q=test' } })],
    [/^https:\/\/www\.ixxx\.com\/search\/results\//, () => page(listing)]
  ]);
  const source = plugin(host);
  const first = await source.search.search({ query: 'test clip' }, context());
  assert.equal(requests[1].url, BASE + '/search/');
  assert.equal(requests[1].method, 'POST');
  assert.deepEqual(requests[1].body, { form: { 'search_query[query]': 'test clip' } });
  assert.equal(requests[2].url, BASE + '/search/results/?q=test');
  assert.equal(requests[2].method, 'GET');
  assert.equal(requests[2].body, undefined);
  assert.equal(first.items.length, 2);
  assert.equal(JSON.parse(first.next).page, 2);
});

test('detail keeps the external URL as the media id', async () => {
  const source = plugin(createHost(() => { throw new Error('no upstream'); }).host);
  const detail = await source.media.getDetail({ id: 'https://txxx.me/videos/12345' }, context());
  assert.equal(detail.id, 'https://txxx.me/videos/12345');
  assert.equal(detail.playlists[0].episodes[0].id, 'https://txxx.me/videos/12345');
  await assert.rejects(() => source.media.getDetail({ id: 'http://txxx.me/videos/1#x' }, context()), error => error.code === 'NOT_FOUND');
});

test('matchUrl resolves ixxx out links', () => {
  const source = plugin(createHost(() => { throw new Error('no upstream'); }).host);
  const encoded = Buffer.from('https://txxx.me/videos/12345').toString('base64');
  assert.deepEqual(source.media.matchUrl({ url: BASE + '/out/?l=' + encoded }), { mediaId: 'https://txxx.me/videos/12345' });
  assert.equal(source.media.matchUrl({ url: 'https://example.com/out/?l=' + encoded }), null);
  assert.equal(source.media.matchUrl({ url: BASE + '/out/?l=%%%' }), null);
});

test('KVS playback resolves the videofile API and probes HEAD', async () => {
  const encodeVideoFile = plain => Buffer.from(plain).toString('base64').replace(/[\/+ =]/g, c => ({ '/': ',', '+': '.', '=': '~' }[c]));
  const data = [{ format: '_hq.mp4', video_url: encodeVideoFile('https://txxx.me/get_file/1/abc/720.mp4') }];
  const { host, requests } = hostFor([
    [/^https:\/\/txxx\.me\/api\/videofile\.php\?/, () => page(JSON.stringify(data))],
    [/^https:\/\/txxx\.me\/get_file\//, Object.assign(() => ({ data: '', status: 200, headers: { 'content-type': 'video/mp4' } }), { method: 'HEAD' })]
  ]);
  const source = plugin(host);
  const playback = await source.media.resolvePlayback({ episodeId: 'https://txxx.me/videos/12345' }, context());
  assert.equal(requests[0].url, 'https://txxx.me/api/videofile.php?video_id=12345&lifetime=8640000');
  assert.equal(playback.streams[0].url, 'https://txxx.me/get_file/1/abc/720.mp4');
  assert.equal(playback.streams[0].format, 'progressive');
  assert.equal(playback.streams[0].label, '高清');
  assert.equal(requests[1].method, 'HEAD');
});

test('xhamster playback deciphers window.initials', async () => {
  const plain = 'https://media.xhcdn.com/video/720p.mp4';
  const seed = 123456789;
  const bytes = [1, seed & 255, seed >>> 8 & 255, seed >>> 16 & 255, seed >>> 24 & 255];
  let state = seed;
  for (const ch of plain) {
    state = (Math.imul(state, 1664525) + 1013904223) | 0;
    bytes.push(ch.charCodeAt(0) ^ (state & 255));
  }
  const hex = bytes.map(b => b.toString(16).padStart(2, '0')).join('');
  const html = '<script>window.initials = {"xplayerSettings":{"sources":{"standard":{"h264":[{"quality":"720","url":"' + hex + '"}]}}}};</script>';
  const { host } = hostFor([
    [/^https:\/\/xhamster\.com\/videos\//, () => page(html)],
    [/^https:\/\/media\.xhcdn\.com\/video\/720p\.mp4$/, Object.assign(() => ({ data: '', status: 200, headers: { 'content-type': 'video/mp4' } }), { method: 'HEAD' })]
  ]);
  const source = plugin(host);
  const playback = await source.media.resolvePlayback({ episodeId: 'https://xhamster.com/videos/test-123' }, context());
  assert.equal(playback.streams[0].url, plain);
  assert.equal(playback.streams[0].height, 720);
  assert.equal(playback.streams[0].format, 'progressive');
});

test('eporner playback uses the hash API and sorts by quality', async () => {
  const hash = '0123456789abcdef0123456789abcdef';
  const { host, requests } = hostFor([
    [/^https:\/\/www\.eporner\.com\/api\/v2\/video\/id\/\?/, () => page(JSON.stringify({ video: { hash, url: 'https://www.eporner.com/video-abc/title/' } }))],
    [/^https:\/\/www\.eporner\.com\/xhr\/video\/abc\?/, () => page(JSON.stringify({ sources: { mp4: { '480': { src: 'https://www.eporner.com/hd/480.mp4' }, '720': 'https://www.eporner.com/hd/720.mp4' } } }))]
  ]);
  const source = plugin(host);
  const playback = await source.media.resolvePlayback({ episodeId: 'https://www.eporner.com/video-abc/title/' }, context());
  assert.equal(requests[1].url.startsWith('https://www.eporner.com/xhr/video/abc?hash='), true);
  assert.deepEqual(playback.streams.map(stream => stream.height), [720, 480]);
});

test('unknown upstreams are unsupported', async () => {
  const source = plugin(createHost(() => { throw new Error('no upstream'); }).host);
  await assert.rejects(() => source.media.resolvePlayback({ episodeId: 'https://example.com/video/1' }, context()), error => error.code === 'UNSUPPORTED');
});
