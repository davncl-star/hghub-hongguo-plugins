import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/agedm.js';
import { createHost, context } from './helpers.mjs';

const row = { id: 20260305, name: '殺手旅店 第2期', cover: 'https://img.example/c.jpg', tags_arr: ['日常'], tags: '日常 動作', intro: '簡介', status: '連載', type: 'TV' };
const searchRow = { ...row, tagsArr: ['日常'] };
const updateRow = { AID: 20260351, Title: '业物语火怜·逢我', PicSmall: 'https://img.example/u.jpg', NewTitle: '第02集', Href: '/detail/20260351' };
const rankWeek = [{ NO: 1, AID: 20260293, CCnt: '8.83w', Title: '脑洞学生会' }];
const rankMonth = [{ NO: 1, AID: 20200256, CCnt: '8,861', Title: '不擅交际的未亡人雪女与诅咒戒指' }];
const rankAll = [{ NO: 1, AID: 20180062, CCnt: '1905.3w', Title: '斗罗大陆' }];
const detailRow = {
  ...row, cover: 'https://img.example/c.jpg',
  playlists: { xigua: [['第01集', 'age_first'], ['第02集', 'age_second']], ffm3u8: [['第01集', 'age_ff']] }
};
const detailPayload = {
  code: 200, video: detailRow, player_label_arr: { xigua: '西瓜', ffm3u8: '非凡' },
  player_vip: 'qq,iqiyi', player_jx: { zj: 'https://m3u8.example/?url=', vip: 'https://vip.example/?url=' }
};
function hostFor(routes) {
  return createHost(request => {
    const url = new URL(request.url);
    for (const [pattern, handler] of routes) if (pattern.test(url.pathname + url.search)) return handler(url);
    throw new Error('Unexpected upstream: ' + request.url);
  });
}
const wrap = data => ({ data: { code: 200, ...data } });

test('meta and categories match contract', () => {
  assert.equal(meta.id, 'zhenguojian.agedm');
  const { host } = hostFor([]);
  assert.deepEqual(plugin(host).catalog.getCategories().map(c => c.id), ['catalog', 'update', 'rank']);
});

test('catalog maps real-shaped records and advances cursor', async () => {
  const { host, requests } = hostFor([[/\/catalog/, () => wrap({ total: 50, videos: [row] })]]);
  const result = await plugin(host).catalog.list({}, context());
  assert.equal(result.items[0].id, 'agedm:20260305');
  assert.ok(result.items[0].tags.includes('動作'));
  assert.equal(JSON.parse(result.next).page, 2);
  assert.match(requests[0].url, /page=1/);
});

test('home renders catalog, update and rank sections', async () => {
  const { host } = hostFor([
    [/\/catalog/, () => wrap({ total: 5763, videos: [row] })],
    [/\/update/, () => wrap({ total: 5762, videos: [updateRow] })],
    [/\/rank$/, () => wrap({ total: 50, year: 'all', rank: [rankWeek, rankMonth, rankAll] })]
  ]);
  const result = await plugin(host).home.getSections({}, context());
  assert.deepEqual(result.items.map(section => section.title), ['目录', '一周更新', '排行榜 · 周榜', '排行榜 · 月榜', '排行榜 · 总榜']);
  assert.equal(result.items[0].items[0].id, 'agedm:20260305');
  assert.equal(result.items[1].items[0].id, 'agedm:20260351');
  assert.equal(result.items[1].items[0].badge, '第02集');
  assert.equal(result.items[2].items[0].id, 'agedm:20260293');
  assert.equal(result.items[2].items[0].badge, 'TOP1');
  assert.match(result.items[2].items[0].cover.url, /20260293\.jpg/);
});

test('home keeps available sections when one AGE endpoint fails', async () => {
  const { host } = hostFor([
    [/\/catalog/, () => wrap({ total: 5763, videos: [row] })],
    [/\/update/, () => ({ status: 503, data: 'down' })],
    [/\/rank$/, () => wrap({ total: 50, rank: [rankWeek, rankMonth, rankAll] })]
  ]);
  const result = await plugin(host).home.getSections({}, context());
  assert.deepEqual(result.items.map(section => section.id), ['catalog', 'rank-week', 'rank-month', 'rank-all']);
});

test('home reports an error when every AGE endpoint fails', async () => {
  const { host } = hostFor([[/./, () => ({ status: 503, data: 'down' })]]);
  await assert.rejects(() => plugin(host).home.getSections({}, context()), error => error.code === 'UPSTREAM_ERROR');
});

test('catalog update and rank categories map upstream rows', async () => {
  const { host, requests } = hostFor([
    [/\/update/, () => wrap({ total: 50, videos: [updateRow] })],
    [/\/rank$/, () => wrap({ total: 50, rank: [rankWeek, rankMonth, rankAll] })]
  ]);
  const update = await plugin(host).catalog.list({ categoryId: 'update' }, context());
  assert.equal(update.items[0].id, 'agedm:20260351');
  assert.equal(JSON.parse(update.next).page, 2);
  assert.match(requests[0].url, /\/update\?page=1/);
  const rank = await plugin(host).catalog.list({ categoryId: 'rank' }, context());
  assert.equal(rank.items[0].id, 'agedm:20260293');
  assert.equal(rank.next, null);
});

test('search maps data.videos response', async () => {
  const { host } = hostFor([[/\/search/, () => wrap({ data: { videos: [searchRow], total: 1 } })]]);
  const result = await plugin(host).search.search({ query: '殺手' }, context());
  assert.equal(result.items[0].id, 'agedm:20260305');
});

test('detail merges duplicate lines into one episode per number', async () => {
  const { host } = hostFor([[/\/detail\/20260305/, () => wrap(detailPayload)]]);
  const result = await plugin(host).media.getDetail({ id: 'agedm:20260305' }, context());
  assert.deepEqual(result.playlists[0].episodes.map(e => e.id), ['agedm:20260305:xigua:1', 'agedm:20260305:xigua:2']);
  assert.equal(result.episodeCount, 2);
  assert.equal(result.year, undefined);
  assert.equal(result.playlists[0].episodes[0].label, '第01集');
  assert.equal(result.playlists[0].episodes[0].serverId, 'xigua');
});

test('detail dedupes six lines of the same episodes', async () => {
  const playlists = {
    xigua: [['第01集', 'a1'], ['第02集', 'a2'], ['第03集', 'a3']],
    ffm3u8: [['第01集', 'b1'], ['第02集', 'b2'], ['第03集', 'b3']],
    hnm3u8: [['第1集', 'c1'], ['第2集', 'c2'], ['第3集', 'c3']],
    lzm3u8: [['第01集', 'd1']]
  };
  const payload = { code: 200, video: { ...detailRow, playlists }, player_jx: detailPayload.player_jx };
  const { host } = hostFor([[/\/detail\/20260305/, () => wrap(payload)]]);
  const result = await plugin(host).media.getDetail({ id: 'agedm:20260305' }, context());
  assert.equal(result.playlists[0].episodes.length, 3);
  assert.equal(result.episodeCount, 3);
  assert.deepEqual(result.playlists[0].episodes.map(e => e.index), [1, 2, 3]);
});

test('playback falls back to another line by episode number', async () => {
  const payload = { code: 200, video: { ...detailRow, playlists: { xigua: [['第01集', 'a1']], ffm3u8: [['第02集', 'b2']] } }, player_jx: detailPayload.player_jx };
  const html = "var Vurl = 'https://cdn.example/stream/index.m3u8';";
  const { host, requests } = hostFor([
    [/\/detail\/20260305/, () => wrap(payload)],
    [/^\/\?url=/, () => ({ data: html, ok: true, status: 200, headers: {} })]
  ]);
  const result = await plugin(host).media.resolvePlayback({ episodeId: 'agedm:20260305:xigua:2' }, context());
  assert.equal(result.streams[0].serverId, 'ffm3u8');
  assert.ok(requests.some(r => r.url.includes('url=b2')));
});

test('playback resolves native HLS from player page', async () => {
  const html = "var Vurl = 'https://cdn.example/stream/index.m3u8';";
  const { host, requests } = hostFor([
    [/\/detail\/20260305/, () => wrap(detailPayload)],
    [/^\/\?url=/, () => ({ data: html, ok: true, status: 200, headers: {} })]
  ]);
  const result = await plugin(host).media.resolvePlayback({ episodeId: 'agedm:20260305:xigua:1' }, context());
  assert.equal(result.streams[0].url, 'https://cdn.example/stream/index.m3u8');
  assert.equal(result.streams[0].format, 'hls');
  assert.equal(result.streams[0].serverId, 'xigua');
  assert.ok(requests.some(r => r.url.includes('url=age_first')));
});

test('episodeNumber keeps episode zero when a line has a prologue', async () => {
  const playlists = {
    xigua: [['第0集', 'a0'], ['第1集', 'a1']],
    ffm3u8: [['第1集', 'b1']]
  };
  const payload = { code: 200, video: { ...detailRow, playlists }, player_jx: detailPayload.player_jx };
  const { host } = hostFor([[/\/detail\/20260305/, () => wrap(payload)]]);
  const result = await plugin(host).media.getDetail({ id: 'agedm:20260305' }, context());
  assert.deepEqual(result.playlists[0].episodes.map(e => e.episodeNumber), [0, 1]);
  assert.equal(result.episodeCount, 2);
});

test('playback uses another line as primary when parsed line lacks the episode', async () => {
  const payload = { code: 200, video: { ...detailRow, playlists: { xigua: [['第01集', 'a1']], ffm3u8: [['第02集', 'b2']] } }, player_jx: detailPayload.player_jx };
  const { host, requests } = hostFor([
    [/\/detail\/20260305/, () => wrap(payload)],
    [/^\/\?url=/, () => ({ data: 'no Vurl here', ok: true, status: 200, headers: {} })]
  ]);
  const result = await plugin(host).media.resolvePlayback({ episodeId: 'agedm:20260305:xigua:2' }, context());
  assert.equal(result.streams[0].serverId, 'ffm3u8');
  assert.ok(result.streams[0].url.includes('b2'));
  assert.ok(requests.some(r => r.url.includes('url=b2')));
});
test('cancelled calls never reach upstream', async () => {
  const { host, requests } = hostFor([]);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(() => plugin(host).catalog.list({}, context(controller.signal)), error => error.code === 'CANCELLED');
  assert.equal(requests.length, 0);
});

test('matchUrl accepts agedm detail pages', () => {
  const { host } = hostFor([]);
  const source = plugin(host);
  assert.deepEqual(source.media.matchUrl({ url: 'https://m.agedm.io/detail/20260305' }), { mediaId: 'agedm:20260305' });
  assert.equal(source.media.matchUrl({ url: 'https://example.com/detail/20260305' }), null);
});
