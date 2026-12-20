import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import plugin, { meta } from '../src/rouvideo.js';
import { createHost, context } from './helpers.mjs';

const ID = 'cmxoydmel0000s6ah010qzrjn';
const card = (id, title, cover, badge) => [
  '<a href="/v/' + id + '" class="group block min-w-0"><div class="relative aspect-16/10">',
  '<img src="' + cover + '" alt="' + title + '" loading="lazy" />',
  '<span class="absolute">720P</span><span class="absolute">' + badge + '</span></div>',
  '<h3 class="mt-2.5 mb-1">' + title + '</h3><div class="hidden">' + title + '</div>',
  '<div class="flex items-center gap-2 text-xs"><span class="truncate max-w-[10em]">JVID</span>',
  '<span>·</span><span>1.4 萬次觀看</span><span>·</span><span>2天前</span></div></a>'
].join('');

const listingHTML = [
  card(ID, '性癮妹妹和哥哥的秘密 小痛仰', 'https://v.rn252.xyz/m/cover-a.jpg', '19分56秒'),
  card('cmxv5a80o000smurgatx4jm1q', '黑絲淫女', 'https://v.rn252.xyz/m/cover-b.jpg', '44分53秒'),
  '<a href="/v/' + ID + '" class="inline-flex"><svg></svg>開始觀看</a>',
  '<a class="inline-flex" rel="next" href="/v?order=createdAt&amp;page=3">下一頁</a>'
].join('');

const homeHTML = [
  '<h2 class="text-[23px]">大家正在看</h2>',
  card(ID, '性癮妹妹和哥哥的秘密 小痛仰', 'https://v.rn252.xyz/m/cover-a.jpg', '19分56秒'),
  '<h2 class="text-[23px]">國產AV</h2>',
  card('cmxv5a80o000smurgatx4jm1q', '黑絲淫女', 'https://v.rn252.xyz/m/cover-b.jpg', '44分53秒'),
  '<nav><a href="/t/%E8%87%AA%E6%8B%8D%E6%B5%81%E5%87%BA">自拍流出</a>',
  '<a href="/t/OnlyFans">OnlyFans</a><a href="/v?order=createdAt">最新</a></nav>'
].join('');

const detailHTML = [
  '<h1 class="text-2xl">性癮妹妹和哥哥的秘密 小痛仰</h1>',
  '<meta name="keywords" content="國產AV, 糖心Vlog, 国产AV" />',
  '<script type="application/ld+json">' + JSON.stringify({
    '@context': 'https://schema.org', '@type': 'VideoObject', name: '性癮妹妹和哥哥的秘密 小痛仰',
    description: '性癮妹妹和哥哥的秘密 小痛仰', thumbnailUrl: ['https://v.rn252.xyz/m/cover-a.jpg'],
    uploadDate: '2026-12-15T17:05:57.933Z', duration: 'PT2693S', embedUrl: 'https://rou.video/v/' + ID
  }) + '</script>'
].join('');

function png(chunks) {
  const parts = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])];
  for (const [type, payload] of chunks) {
    const header = Buffer.alloc(8);
    header.writeUInt32BE(payload.length, 0);
    header.write(type, 4, 'latin1');
    parts.push(header, payload, Buffer.alloc(4));
  }
  return new Uint8Array(Buffer.concat(parts));
}
const playlistBytes = () => png([['roUd', Buffer.concat([Buffer.from([1]), deflateSync(Buffer.from('#EXTM3U\n#EXT-X-VERSION:3\n#EXTINF:6.29,\nhttps://v2.xajh79.xyz/hls/x/C-000.png?auth=abc\n'))])]]);
const tsPayload = Buffer.alloc(188 * 2 + 1);
for (let i = 1; i < tsPayload.length; i += 188) tsPayload[i] = 0x47;
const segmentBytes = () => png([['roUd', tsPayload]]);

function hostFor(routes) {
  return createHost(request => {
    for (const [pattern, handler] of routes) if (pattern.test(request.url)) return handler(new URL(request.url), request);
    throw new Error('Unexpected upstream: ' + request.url);
  });
}
const page = body => ({ data: body, status: 200, headers: {} });

test('meta declares identity, domains and segment transform requirement', () => {
  assert.equal(meta.id, 'zhenguojian.rouvideo');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.deepEqual(meta.linkDomains, ['rou.video']);
  assert.deepEqual(meta.requires, [{ type: 'feature', name: 'transform.segment' }]);
});

test('home lists landscape cards with badges and cover headers', async () => {
  const { host, requests } = hostFor([[/^https:\/\/rou\.video\/home$/, () => page(homeHTML)]]);
  const source = plugin(host);
  const result = await source.home.getSections({}, context());
  assert.equal(requests[0].url, 'https://rou.video/home');
  const section = result.items[0];
  assert.equal(section.imageAspect, 'landscape');
  assert.deepEqual(section.items.map(item => item.id), [ID, 'cmxv5a80o000smurgatx4jm1q']);
  assert.equal(section.items[0].title, '性癮妹妹和哥哥的秘密 小痛仰');
  assert.equal(section.items[0].badge, '19分56秒 · JVID');
  assert.match(section.items[0].cover.url, /cover-a\.jpg$/);
});

test('catalog exposes tag categories plus latest and lists them', async () => {
  const { host, requests } = hostFor([
    [/^https:\/\/rou\.video\/home$/, () => page(homeHTML)],
    [/^https:\/\/rou\.video\/v\?order=createdAt$/, () => page(listingHTML)],
    [/^https:\/\/rou\.video\/t\/OnlyFans$/, () => page(listingHTML)]
  ]);
  const source = plugin(host);
  const categories = await source.catalog.getCategories({}, context());
  assert.deepEqual(categories.map(category => category.id), ['latest', '/t/%E8%87%AA%E6%8B%8D%E6%B5%81%E5%87%BA', '/t/OnlyFans']);
  assert.equal(categories[2].label, 'OnlyFans');
  const latest = await source.catalog.list({ categoryId: 'latest' }, context());
  assert.equal(requests[1].url, 'https://rou.video/v?order=createdAt');
  assert.equal(latest.items.length, 2);
  assert.deepEqual(JSON.parse(latest.next), { page: 2, url: 'https://rou.video/v?order=createdAt&page=3', categoryId: 'latest' });
  await source.catalog.list({ categoryId: '/t/OnlyFans' }, context());
  assert.equal(requests[2].url, 'https://rou.video/t/OnlyFans');
});

test('search encodes the query and keeps the cursor', async () => {
  const { host, requests } = hostFor([[/^https:\/\/rou\.video\/search\?q=%E8%87%AA%E6%8B%8D$/, () => page(listingHTML)]]);
  const source = plugin(host);
  const result = await source.search.search({ query: '自拍' }, context());
  assert.equal(requests[0].url, 'https://rou.video/search?q=%E8%87%AA%E6%8B%8D');
  assert.deepEqual(JSON.parse(result.next), { page: 2, url: 'https://rou.video/v?order=createdAt&page=3', query: '自拍' });
});

test('detail reads the JSON-LD object, keywords and cover', async () => {
  const { host, requests } = hostFor([[/^https:\/\/rou\.video\/v\/cmxoydmel0000s6ah010qzrjn$/, () => page(detailHTML)]]);
  const source = plugin(host);
  const detail = await source.media.getDetail({ id: ID }, context());
  assert.equal(requests[0].url, 'https://rou.video/v/' + ID);
  assert.equal(detail.title, '性癮妹妹和哥哥的秘密 小痛仰');
  assert.match(detail.cover.url, /cover-a\.jpg$/);
  assert.deepEqual(detail.tags, ['國產AV', '糖心Vlog', '国产AV']);
  assert.equal(detail.episodeCount, 1);
});

test('playback returns HLS with playlist and segment transforms', async () => {
  const { host } = hostFor([[/^https:\/\/rou\.video\/v\/cmxoydmel0000s6ah010qzrjn$/, () => page(detailHTML)]]);
  const source = plugin(host);
  const result = await source.media.resolvePlayback({ episodeId: ID }, context());
  assert.equal(result.streams.length, 1);
  const stream = result.streams[0];
  assert.equal(stream.url, 'https://rou.video/api/hls/' + ID);
  assert.equal(stream.format, 'hls');
  assert.deepEqual(stream.transforms, {
    playlist: { type: 'plugin', name: 'rou-png-hls' },
    segment: { type: 'plugin', name: 'rou-png-hls' }
  });
  assert.equal(stream.headers.Referer, 'https://rou.video/v/' + ID);
  assert.equal(result.playPage, 'https://rou.video/v/' + ID);
});

test('transformResource inflates a PNG-wrapped playlist', () => {
  const source = plugin(hostFor([]).host);
  const result = source.transformResource({ kind: 'playlist', name: 'rou-png-hls', url: 'https://x/index.png', data: playlistBytes() });
  assert.equal(result.contentType, 'application/vnd.apple.mpegurl');
  const playlist = new TextDecoder().decode(result.data);
  assert.match(playlist, /^#EXTM3U/);
  assert.match(playlist, /C-000\.png\?auth=abc/);
});

test('transformResource unwraps a PNG segment to MPEG-TS', () => {
  const source = plugin(hostFor([]).host);
  const result = source.transformResource({ kind: 'segment', name: 'rou-png-hls', url: 'https://x/C-000.png', data: segmentBytes() });
  assert.equal(result.contentType, 'video/mp2t');
  assert.equal(result.data.length, 376);
  assert.equal(result.data[0], 0x47);
  assert.equal(result.data[188], 0x47);
});

test('transformResource round-trips a long dynamic Huffman playlist', () => {
  const sample = '#EXTM3U\n' + Array.from({ length: 4000 }, (_, i) => '#EXTINF:6.291667,\nhttps://v2.xajh79.xyz/hls/x/C-' + String(i).padStart(3, '0') + '.png?auth=abcdef\n').join('');
  const source = plugin(hostFor([]).host);
  const wrapped = png([['roUd', Buffer.concat([Buffer.from([1]), deflateSync(Buffer.from(sample))])]]);
  const result = source.transformResource({ kind: 'playlist', name: 'rou-png-hls', url: 'https://x/index.png', data: wrapped });
  assert.equal(new TextDecoder().decode(result.data), sample);
});

test('matchUrl maps rou.video watch URLs', () => {
  const source = plugin(hostFor([]).host);
  assert.deepEqual(source.media.matchUrl({ url: 'https://rou.video/v/' + ID }), { mediaId: ID });
  assert.equal(source.media.matchUrl({ url: 'https://rou.video/home' }), null);
  assert.equal(source.media.matchUrl({ url: 'https://example.com/v/' + ID }), null);
});
