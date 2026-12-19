import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/supjav.js';
import { createHost, context } from './helpers.mjs';

const token = 'A'.repeat(48);
const reverseToken = token.split('').reverse().join('');

const listingHTML = [
  '<div class="post type-post status-publish">',
  '<a href="https://supjav.com/zh/123456.html"><h3>[中文字幕] IPX-999 測試影片</h3>',
  '<img class="img" src="https://pics.supjav.com/cover.jpg"></a></div>',
  '<a class="nextpostslink" href="/zh/page/2/">next</a>'
].join('');

const detailHTML = [
  '<div class="archive-title"><h1>[中文字幕] IPX-999 測試影片</h1></div>',
  '<img class="img" src="https://pics.supjav.com/cover.jpg">',
  '<a href="/zh/category/chinese-subtitles/">中文字幕</a>',
  '<div class="cd-server">播放列表',
  '<a data-link="' + token + '">VAS</a><a data-link="' + token + '">EVS</a>',
  '</div>',
  '<div class="cd-server">播放列表 2<a data-link="' + token + '">VAS</a></div>'
].join('');

const resolverHTML = "var OLID = '" + token + "'; OLID = OLID.split('').reverse().join(''); document.write('<iframe src=\"?c=' + OLID + '\"></iframe>');";

function hostFor(routes, options) {
  return createHost(request => {
    const u = new URL(request.url);
    if (u.hostname === 'supjav.com' && /^\/zh\/\d+\.html$/.test(u.pathname)) return { data: detailHTML };
    if (u.hostname === 'supjav.com' && /\.jpg$/.test(u.pathname)) return { data: 'image' };
    for (const [pattern, handler] of routes) if (pattern.test(u.pathname + u.search) || pattern.test(request.url)) return handler(u, request);
    throw new Error('Unexpected upstream: ' + request.url);
  }, options);
}
const page = body => ({ data: body, status: 200, headers: {} });
const playbackRoutes = [
  [/supjav\.php\?l=/, () => page(resolverHTML)],
  // 上游 ?c= 會 302 到各線路自己的 embed 網域（不再限定 lk1），只驗 https 與路徑形狀。
  [/supjav\.php\?c=/, () => ({ data: '', status: 302, headers: { Location: 'https://vvaassjjav.xyz/e/abc12345/' } })],
  [/\/api\/stream$/, () => page(JSON.stringify({ streaming_url: 'https://cdn.example/index.m3u8' }))],
  [/\/e\/abc12345\//, () => page('<script type="application/json">["' + 'x'.repeat(200) + '"]</script>')],
  [/\.m3u8$/, () => page('#EXTM3U\n#EXTINF:10,\nseg.ts\n')],
  [/seg\.ts$/, () => page('binary')]
];

test('meta declares browser network and stable identity', () => {
  assert.equal(meta.id, 'zhenguojian.supjav');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.deepEqual(meta.network, { mode: 'browser', origin: 'https://supjav.com', vpnHint: true });
});

test('catalog parses cards, categories and advances cursor', async () => {
  const { host, requests } = hostFor([[/^\/zh\/popular\//, () => page(listingHTML)]]);
  const source = plugin(host);
  const result = await source.catalog.list({ categoryId: 'hot' }, context());
  assert.deepEqual(result.items.map(item => item.id), ['supjav:123456']);
  assert.equal(result.items[0].title, '[中文字幕] IPX-999 測試影片');
  assert.equal(result.items[0].cover.url, 'https://pics.supjav.com/cover.jpg');
  assert.deepEqual(result.items[0].tags, ['IPX-999']);
  assert.match(requests[0].url, /^https:\/\/supjav\.com\/zh\/popular\/\?sort=week$/);
  const second = await source.catalog.list({ categoryId: 'hot', cursor: result.next }, context());
  assert.match(requests[1].url, /^https:\/\/supjav\.com\/zh\/popular\/page\/2\/\?sort=week$/);
  assert.equal(second.next, null);
});

test('home and search build sections and parse keyword results', async () => {
  const { host } = hostFor([[/^\/zh\//, () => page(listingHTML)]]);
  const source = plugin(host);
  const sections = await source.home.getSections({}, context());
  assert.deepEqual(sections.items.map(section => section.id), ['today-hot', 'hot', 'new']);
  const found = await source.search.search({ query: 'IPX-999' }, context());
  assert.equal(found.items[0].id, 'supjav:123456');
  assert.match(JSON.parse(found.next).query, /IPX-999/);
});

test('detail expands cd-server chapters and keeps tags', async () => {
  const { host } = hostFor([]);
  const detail = await plugin(host).media.getDetail({ id: 'supjav:123456' }, context());
  assert.equal(detail.title, '[中文字幕] IPX-999 測試影片');
  assert.equal(detail.episodeCount, 2);
  assert.deepEqual(detail.playlists.map(list => list.id), ['main']);
  assert.deepEqual(detail.playlists[0].episodes.map(episode => episode.id), ['supjav:123456:1', 'supjav:123456:2']);
  assert.ok(detail.tags.includes('中文字幕'));
  assert.ok(detail.tags.includes('无码') === false);
});

test('resolvePlayback follows resolver, validates HLS and labels streams', async () => {
  const { host, requests } = hostFor(playbackRoutes, { storage: { quality: '1080' } });
  const source = plugin(host);
  const playback = await source.media.resolvePlayback({ episodeId: 'supjav:123456:1' }, context());
  assert.ok(playback.streams.length >= 1);
  assert.equal(playback.streams[0].format, 'hls');
  assert.equal(playback.streams[0].serverId, 'VAS');
  assert.equal(playback.streams[0].url, 'https://cdn.example/index.m3u8');
  assert.equal(playback.streams[0].headers.Referer, 'https://supjav.com/');
  assert.ok(requests.some(request => request.method === 'POST' && request.url.endsWith('/api/stream')));
  assert.ok(requests.some(request => (request.headers || {}).Range === 'bytes=0-15'));
});

test('matchUrl recognises only SupJav detail URLs', () => {
  const { host } = hostFor([]);
  const source = plugin(host);
  assert.deepEqual(source.media.matchUrl({ url: 'https://supjav.com/zh/123456.html' }), { mediaId: 'supjav:123456' });
  assert.equal(source.media.matchUrl({ url: 'https://missav.ai/dm339' }), null);
});
