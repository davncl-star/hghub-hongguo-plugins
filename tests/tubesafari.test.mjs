import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/tubesafari.js';
import { createHost, context } from './helpers.mjs';

const card = (id, title, cover, length) => [
  '<div class="vid_li"><div class="inner_container"><div class="video_thumb_time">',
  '<a target="_blank" rel="nofollow" class="xktc opop trigger_pop" href="/video?id=' + id + '">',
  '<img class="trigger_pop vid_thumbnail roll" src="' + cover + '" /> </a>',
  '<div class="video_length">' + length + '</div> </div> <div class="video_info">',
  '<div class="video_title"> <a href="/video?id=' + id + '" class="vid_title trigger_pop vt"> ' + title + ' </a> </div>',
  '<div class="is_hd_widget"><i class="fa fa-calendar"></i>2 years ago</div>',
  '</div></div></div>'
].join('');

const listingHTML = [
  card('675bfee08ad50', 'On teste nos copains', 'https://ei.phncdn.com/videos/a.jpg', '19:54'),
  card('txxx_21810497', 'Txxx Clip', 'https://cdn.txxx.com/b.jpg', '06:12'),
  '<a href="#" class="more_videos">More</a>'
].join('');

const categoryCard = (slug, label) => [
  '<div class="vid_li"><div class="inner_container"><div class="video_thumb_time">',
  '<a class="video_link" href="/search/' + slug + '"><img class="vid_thumbnail" src="https://thumb-cdn77.others-cdn.com/x.jpg" /></a>',
  '</div><div class="video_info"><div class="video_title">',
  '<a href="/search/' + slug + '" class="vid vt"> ' + label + ' </a>',
  '</div></div></div></div>'
].join('');

const categoriesHTML = [
  categoryCard('yoga', 'Yoga'),
  categoryCard('feet', 'Feet'),
  '<a href="/contact">Contact</a>'
].join('');

const videoPage = (iframe) => [
  '<html><head><title>On teste nos copains - Tubesafari.com</title>',
  '<meta property="og:image" content="https://ei.phncdn.com/videos/a.jpg" />',
  '<meta property="og:description" content="A clip" /></head><body>',
  '<iframe style="width:100%" id="video2" src="' + iframe + '" frameborder=0 scrolling=no allowfullscreen=allowfullscreen></iframe>',
  '</body></html>'
].join('');

const pornhubEmbed = [
  '<script>var playerData = {"service":"","mediaPriority":"hls","mediaDefinitions":[',
  '{"group":1,"height":480,"format":"hls","videoUrl":"https:\\/\\/ee-h.phncdn.com\\/hls\\/videos\\/1\\/480P.m3u8?hash=abc","quality":"480"},',
  '{"group":1,"height":720,"format":"hls","videoUrl":"https:\\/\\/ee-h.phncdn.com\\/hls\\/videos\\/1\\/720P.m3u8?hash=def","quality":"720"},',
  '{"group":1,"height":1080,"format":"mp4","videoUrl":"https:\\/\\/www.pornhub.com\\/video\\/get_media?s=1&v=2","quality":[],"remote":true}',
  '],"other":1};</script>'
].join('');

const xvideosEmbed = [
  '<script>html5player.setVideoUrlHigh(\'https:\\/\\/mp4-cdn.xvideos-cdn.com\\/x\\/mp4_sd.mp4?secure=abc,1797747394\');</script>',
  '<script>html5player.setVideoUrlLow(\'https:\\/\\/mp4-cdn.xvideos-cdn.com\\/x\\/mp4_ld.mp4?secure=def,1797747394\');</script>'
].join('');

const KVS_MAP = { 'S': 'Ѕ', 'I': 'І', 'J': 'Ј', 'A': 'А', 'B': 'В', 'E': 'Е', 'K': 'К', 'M': 'М', 'H': 'Н', 'O': 'О', 'P': 'Р', 'C': 'С', 'X': 'Х', '/': ',', '+': '.', '=': '~' };
const encodeVideoFile = (plain) => Buffer.from(plain).toString('base64').replace(/[SIJABEKMHOPCX,+.=]/g, (c) => KVS_MAP[c]);
const kvsEmbed = '<script>window.constants = {"host_root":"txxx.me","query":{"video_id":"21810497","lifetime":"86400","promo":"10954"}};</script>';
const kvsApi = JSON.stringify([{ format: '_hq.mp4', video_url: encodeVideoFile('/get_file/25/eb881/21810497/21810497_hq.mp4/?d=2405&br=202') }]);

function hostFor(routes) {
  return createHost(request => {
    for (const [pattern, handler] of routes) if (pattern.test(request.url)) return handler(new URL(request.url), request);
    throw new Error('Unexpected upstream: ' + request.url);
  });
}
const page = body => ({ data: body, status: 200, headers: {} });

test('meta declares stable identity and domains', () => {
  assert.equal(meta.id, 'zhenguojian.tubesafari');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.deepEqual(meta.linkDomains, ['tubesafari.com', 'www.tubesafari.com']);
});

test('video cards keep covers and durations', async () => {
  const { host } = hostFor([[/^https:\/\/tubesafari\.com\/search\/public$/, () => page(listingHTML)]]);
  const source = plugin(host);
  const result = await source.catalog.list({ categoryId: '/search/public' }, context());
  assert.deepEqual(result.items.map(item => item.id), ['675bfee08ad50', 'txxx_21810497']);
  assert.equal(result.items[0].title, 'On teste nos copains');
  assert.equal(result.items[0].badge, '19:54');
  assert.match(result.items[1].cover.url, /b\.jpg$/);
});

test('search walks the html listing and the api pages', async () => {
  const apiHTML = JSON.stringify({ html: listingHTML, results_remaining: 360 });
  const { host, requests } = hostFor([
    [/^https:\/\/tubesafari\.com\/search\?query=test&sort=best$/, () => page(listingHTML)],
    [/^https:\/\/tubesafari\.com\/api\?method=search&query=test&sort=best&page=1$/, () => page(apiHTML)]
  ]);
  const source = plugin(host);
  const first = await source.search.search({ query: 'test' }, context());
  assert.equal(requests[0].url, 'https://tubesafari.com/search?query=test&sort=best');
  assert.equal(first.items.length, 2);
  assert.deepEqual(JSON.parse(first.next), { page: 2, query: 'test' });
  const second = await source.search.search({ query: 'test', cursor: first.next }, context());
  assert.equal(requests[1].url, 'https://tubesafari.com/api?method=search&query=test&sort=best&page=1');
  assert.equal(second.items.length, 2);
  assert.deepEqual(JSON.parse(second.next), { page: 3, query: 'test' });
});

test('catalog exposes dynamic categories from the categories page', async () => {
  const { host, requests } = hostFor([
    [/^https:\/\/tubesafari\.com\/categories$/, () => page(categoriesHTML)],
    [/^https:\/\/tubesafari\.com\/search\/yoga$/, () => page(listingHTML)]
  ]);
  const source = plugin(host);
  const categories = await source.catalog.getCategories({}, context());
  assert.deepEqual(categories.map(category => category.id), ['/search/yoga', '/search/feet']);
  await source.catalog.list({ categoryId: '/search/yoga' }, context());
  assert.equal(requests[1].url, 'https://tubesafari.com/search/yoga');
});

test('detail reads title, cover and description from the video page', async () => {
  const { host, requests } = hostFor([[/^https:\/\/tubesafari\.com\/video\?id=675bfee08ad50$/, () => page(videoPage('https://www.pornhub.com/embed/675bfee08ad50'))]]);
  const source = plugin(host);
  const detail = await source.media.getDetail({ id: '675bfee08ad50' }, context());
  assert.equal(requests[0].url, 'https://tubesafari.com/video?id=675bfee08ad50');
  assert.equal(detail.title, 'On teste nos copains');
  assert.equal(detail.description, 'A clip');
  assert.match(detail.cover.url, /a\.jpg$/);
  assert.equal(detail.episodeCount, 1);
});

test('playback resolves a PornHub embed to HLS streams', async () => {
  const { host, requests } = hostFor([
    [/^https:\/\/tubesafari\.com\/video\?id=675bfee08ad50$/, () => page(videoPage('https://www.pornhub.com/embed/675bfee08ad50'))],
    [/^https:\/\/www\.pornhub\.com\/embed\/675bfee08ad50$/, () => page(pornhubEmbed)]
  ]);
  const source = plugin(host);
  const result = await source.media.resolvePlayback({ episodeId: '675bfee08ad50' }, context());
  assert.equal(requests[1].url, 'https://www.pornhub.com/embed/675bfee08ad50');
  assert.equal(result.streams.length, 2);
  assert.equal(result.streams[0].format, 'hls');
  assert.equal(result.streams[0].height, 720);
  assert.equal(result.streams[0].preferred, true);
  assert.match(result.streams[1].url, /480P\.m3u8/);
});

test('playback resolves an XVideos embed', async () => {
  const { host } = hostFor([
    [/^https:\/\/tubesafari\.com\/video\?id=xv92842339$/, () => page(videoPage('https://www.xvideos.com/embedframe/ollavpkf09f'))],
    [/^https:\/\/www\.xvideos\.com\/embedframe\/ollavpkf09f$/, () => page(xvideosEmbed)]
  ]);
  const source = plugin(host);
  const result = await source.media.resolvePlayback({ episodeId: 'xv92842339' }, context());
  assert.equal(result.streams.length, 2);
  assert.equal(result.streams[0].url, 'https://mp4-cdn.xvideos-cdn.com/x/mp4_sd.mp4?secure=abc,1797747394');
  assert.equal(result.streams[0].label, '高清');
});

test('playback resolves a KVS embed through the videofile api', async () => {
  const { host, requests } = hostFor([
    [/^https:\/\/tubesafari\.com\/video\?id=txxx_21810497$/, () => page(videoPage('https://videotxxx.com/embed/21810497/?promo=10954'))],
    [/^https:\/\/videotxxx\.com\/embed\/21810497\/\?promo=10954$/, () => page(kvsEmbed)],
    [/^https:\/\/videotxxx\.com\/api\/videofile\.php\?video_id=21810497&lifetime=86400$/, () => page(kvsApi)]
  ]);
  const source = plugin(host);
  const result = await source.media.resolvePlayback({ episodeId: 'txxx_21810497' }, context());
  assert.equal(requests[2].url, 'https://videotxxx.com/api/videofile.php?video_id=21810497&lifetime=86400');
  assert.equal(result.streams[0].url, 'https://videotxxx.com/get_file/25/eb881/21810497/21810497_hq.mp4/?d=2405&br=202');
  assert.equal(result.streams[0].format, 'progressive');
  assert.equal(result.streams[0].label, '高清');
});

test('playback rejects a video page without a player iframe', async () => {
  const { host } = hostFor([[/^https:\/\/tubesafari\.com\/video\?id=dead000000000$/, () => page(videoPage(''))]]);
  const source = plugin(host);
  await assert.rejects(source.media.resolvePlayback({ episodeId: 'dead000000000' }, context()), /暂无可用播放地址/);
});

test('matchUrl maps tubesafari video links', () => {
  const source = plugin(hostFor([]).host);
  assert.deepEqual(source.media.matchUrl({ url: 'https://tubesafari.com/video?id=675bfee08ad50' }), { mediaId: '675bfee08ad50' });
  assert.equal(source.media.matchUrl({ url: 'https://tubesafari.com/categories' }), null);
  assert.equal(source.media.matchUrl({ url: 'https://example.com/video?id=abc' }), null);
});
