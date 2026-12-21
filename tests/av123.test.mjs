import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/av123.js';
import { createHost, context } from './helpers.mjs';

const listingHTML = [
  '<div class="cards">',
  '<div class="card" x-data="save(1)">',
  '<div class="card__poster"><a class="card__cover" href="/cn/v/snos-464"><img class="card__img" src="https://icdn.123av.me/img2/s360/34/snos-464/cover.jpg?6b28fbc4"><span class="card__dur">3:17:01</span></a></div>',
  '<h3 class="card__title"><a class="card__link" href="/cn/v/snos-464">SNOS-464 測試影片</a></h3>',
  '</div>',
  '<div class="card" x-data="save(2)">',
  '<a class="card__cover" href="https://123av.com/cn/v/abcd-123-uncensored-leaked"><img class="card__img" src="https://icdn.123av.me/img2/s360/ab/abcd-123/cover.jpg"><span class="card__dur">1:02:03</span></a>',
  '<h3 class="card__title"><a class="card__link" href="/cn/v/abcd-123-uncensored-leaked">ABCD-123 第二部</a></h3>',
  '</div>',
  '</div>',
  '<div class="pager"><a href="https://123av.com/cn/hot?page=2">2</a><a href="https://123av.com/cn/hot?page=5">5</a><a rel="next" href="https://123av.com/cn/hot?page=2">›</a><span class="pager__total">/ 5000</span></div>'
].join('');

const detailHTML = "<h1 class=\"watch__title\">SNOS-464 — 一位严肃认真的新晋Ol，有男朋友，却在出差期间与年迈的老板（年纪足以做她父亲）同住一间房……她被老板不知餍足的性器整夜蹂躏，纯洁的爱情就此终结！她从此沉沦于享乐之中！</h1>\n<div class=\"watch__main\" x-data=\"player(JSON.parse('[{\\u0022number\\u0022:1,\\u0022name\\u0022:\\u00221\\u0022,\\u0022url\\u0022:\\u0022https:\\\\\\/\\\\\\/sadie-shop.site\\\\\\/e\\\\\\/39KKK0?poster=https%3A%2F%2Ficdn.123av.me%2Fimg2%2Fs500%2F34%2Fsnos-464%2Fcover.jpg%3F6b28fbc4\\u0022}]'), 1173223, 'snos-464', 'https:\\/\\/rec2.123av.com', 'e8bcc533-bc38-4a33-af0e-678d38237754')\">\n<div class=\"watch\">\n<dl class=\"watch__info\">\n<div class=\"watch__info-row\"> <dt>代码</dt> <dd>SNOS-464</dd> </div>\n<div class=\"watch__info-row\"> <dt>类型</dt> <dd><a href=\"/cn/censored\">有码</a></dd> </div>\n<div class=\"watch__info-row\"> <dt>发布日期</dt> <dd>2026-12-17</dd> </div>\n<div class=\"watch__info-row\"> <dt>时长</dt> <dd>1:58:47</dd> </div>\n<div class=\"watch__info-row\"> <dt>演员</dt> <dd class=\"chips\"> <a class=\"chip\" href=\"/cn/actresses/mitsu-konoha\">Mitsu Konoha</a> </dd> </div>\n</dl>\n<p class=\"watch__desc-text\" :class=\"!expanded && 'is-clamped'\" x-ref=\"text\">刚入职的上班族木叶美津与家乡的男友维持着异地恋。第一次出差时，她订错了房间，结果和年长许多的男上司同住一间房。出于对男友的愧疚，她无法抗拒酒精和上司高超的技巧，体验到了性爱的乐趣。随着一次又一次的高潮，她不再理会男友的电话，被这位精力旺盛的成年人的欲望所深深吸引，这是她从未在男友身上体验过的感觉。这是一部NTR题材的剧，讲述了一位端庄的上班族在禁忌的快感中唤醒了内心深处的欲望，并最终释放了自己内心深处的渴望！</p>\n<div class=\"watch__versions\"> <span class=\"watch__versions-label\">其他版本:</span> <a class=\"watch__version\" href=\"/cn/v/snos-464-uncensored-leaked\">无码泄露</a> </div>\n</div>";

const streamJSON = JSON.stringify({ status: 'ok', media: { stream: 'https://8vpr.truefreespirit.site/oo5/master.m3u8', vtt: 'https://8vpr.truefreespirit.site/oo5/preview.vtt' } });
const masterManifest = ['#EXTM3U', '#EXT-X-STREAM-INF:BANDWIDTH=2816000,RESOLUTION=1280x720', 'qc/v.m3u8', '#EXT-X-STREAM-INF:BANDWIDTH=5600000,RESOLUTION=1920x1080', 'hd/v.m3u8'].join('\n');

function hostFor(routes, options) {
  return createHost(request => {
    const u = new URL(request.url);
    if (u.hostname === '123av.com' && /^\/cn\/v\//.test(u.pathname)) return { data: detailHTML };
    for (const [pattern, handler] of routes) if (pattern.test(u.pathname + u.search) || pattern.test(request.url)) return handler(u, request);
    throw new Error('Unexpected upstream: ' + request.url);
  }, options);
}
const page = body => ({ data: body, status: 200, headers: {} });

test('meta declares browser network and 123AV identity', () => {
  assert.equal(meta.id, 'zhenguojian.av123');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.deepEqual(meta.network, { mode: 'browser', origin: 'https://123av.com', vpnHint: true });
  assert.deepEqual(meta.linkDomains, ['123av.com', 'www.123av.com']);
});

test('catalog parses cards and advances cursor', async () => {
  const { host, requests } = hostFor([[/^\/cn\/hot(?:\?|$)/, () => page(listingHTML)]]);
  const source = plugin(host);
  const result = await source.catalog.list({ categoryId: '/cn/hot' }, context());
  assert.deepEqual(result.items.map(item => item.id), ['av123:snos-464', 'av123:abcd-123-uncensored-leaked']);
  assert.equal(result.items[0].title, 'SNOS-464 測試影片');
  assert.equal(result.items[0].cover.url, 'https://icdn.123av.me/img2/s360/34/snos-464/cover.jpg?6b28fbc4');
  assert.deepEqual(result.items[0].tags, ['SNOS-464']);
  assert.equal(requests[0].url, 'https://123av.com/cn/hot');
  const second = await source.catalog.list({ categoryId: '/cn/hot', cursor: result.next }, context());
  assert.equal(requests[1].url, 'https://123av.com/cn/hot?page=2');
  assert.equal(JSON.parse(second.next).page, 3);
});

test('home builds three sections and search encodes keyword', async () => {
  const { host, requests } = hostFor([
    [/^\/cn\/(?:hot|new|recent)(?:\?|$)/, () => page(listingHTML)],
    [/^\/cn\/search\?/, () => page(listingHTML)]
  ]);
  const source = plugin(host);
  const sections = await source.home.getSections({}, context());
  assert.deepEqual(sections.items.map(section => section.id), ['hot', 'new', 'recent']);
  const found = await source.search.search({ query: 'SNOS' }, context());
  assert.equal(found.items.length, 2);
  assert.ok(requests.some(request => request.url === 'https://123av.com/cn/search?keyword=SNOS'));
});

test('detail decodes player JSON into cover and episode', async () => {
  const { host } = hostFor([]);
  const detail = await plugin(host).media.getDetail({ id: 'av123:snos-464' }, context());
  assert.match(detail.title, /^SNOS-464/);
  assert.equal(detail.cover.url, 'https://icdn.123av.me/img2/s500/34/snos-464/cover.jpg?6b28fbc4');
  assert.ok(detail.tags.includes('Mitsu Konoha'));
  assert.ok(detail.tags.includes('无码泄露'));
  assert.equal(detail.episodeCount, 1);
  assert.deepEqual(detail.playlists[0].episodes.map(episode => episode.id), ['av123:snos-464:1']);
});

test('resolvePlayback reads stream endpoint and picks quality variant', async () => {
  const { host, requests } = hostFor([
    [/^\/stream\?/, () => page(streamJSON)],
    [/^\/oo5\/master\.m3u8$/, () => page(masterManifest)]
  ]);
  host.settings.get = key => key === 'quality' ? '720' : undefined;
  const playback = await plugin(host).media.resolvePlayback({ episodeId: 'av123:snos-464:1' }, context());
  assert.equal(playback.streams.length, 1);
  assert.equal(playback.streams[0].format, 'hls');
  assert.equal(playback.streams[0].height, 720);
  assert.equal(playback.streams[0].url, 'https://8vpr.truefreespirit.site/oo5/qc/v.m3u8');
  assert.equal(playback.streams[0].headers.Referer, 'https://sadie-shop.site/e/39KKK0');
  assert.equal(playback.streams[0].headers.Origin, 'https://sadie-shop.site');
  assert.ok(requests.some(request => request.url === 'https://sadie-shop.site/stream?id=39KKK0'));
});

test('matchUrl recognises only 123AV detail URLs', () => {
  const { host } = hostFor([]);
  const source = plugin(host);
  assert.deepEqual(source.media.matchUrl({ url: 'https://123av.com/cn/v/snos-464' }), { mediaId: 'av123:snos-464' });
  assert.deepEqual(source.media.matchUrl({ url: 'https://www.123av.com/en/v/snos-464/' }), { mediaId: 'av123:snos-464' });
  assert.equal(source.media.matchUrl({ url: 'https://jable.tv/videos/ipzz-961/' }), null);
});
