import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/qingkong.js';
import { createHost, context } from './helpers.mjs';

const drama = {
  id: 4764, title: '黑暗召唤师在地下恋爱中', alias: 'Dark Summoner',
  categoryId: 1, categoryName: 'TV番剧', cover: 'https://img.sorani.net/media-thu/test.jpg',
  summary: '测试简介', episodeCount: 9, tags: ['奇幻'], year: '2026', actors: '声优A', bangumiRating: '8.5'
};
const second = { ...drama, id: 4765, title: '第二部作品', episodeCount: 3 };
const episodes = [
  { episodeId: 66226, videoId: 4764, episodeLabel: '第01集', episodeOrder: 1, enabled: true },
  { episodeId: 66227, videoId: 4764, episodeLabel: '第02集', episodeOrder: 2, enabled: true },
  { episodeId: 66228, videoId: 4764, episodeLabel: '第03集', episodeOrder: 3, enabled: false }
];
const detail = { ...drama, episodes };

function reply(data) { return { data: { code: 200, message: '操作成功', data } }; }
function hostFor(routes) {
  return createHost(request => {
    const url = new URL(request.url);
    for (const [pattern, handler] of routes) {
      if (pattern.test(url.pathname + url.search)) return handler(request, url);
    }
    throw new Error('Unexpected upstream request: ' + request.url);
  });
}

test('meta and categories describe the Qingkong HPP contract', () => {
  assert.equal(meta.id, 'zhenguojian.qingkong');
  assert.equal(meta.protocol, 1);
  const { host } = hostFor([]);
  assert.deepEqual(plugin(host).catalog.getCategories().map(item => item.id), ['1', '2', '5']);
});

test('catalog maps real-shaped records and returns a durable page cursor', async () => {
  const { host, requests } = hostFor([
    [/\/video\?/, () => reply({ records: [drama, second], total: 100 })]
  ]);
  const source = plugin(host);
  const first = await source.catalog.list({ categoryId: '1' }, context());
  assert.equal(first.items.length, 2);
  assert.equal(first.items[0].id, 'qingkong:4764');
  assert.equal(first.items[0].episodeCount, 9);
  assert.ok(first.items[0].tags.includes('2026年'));
  assert.equal(JSON.parse(first.next).page, 2);
  assert.match(requests[0].url, /categoryId=1/);
  assert.match(requests[0].url, /size=24/);
  assert.match(requests[0].url, /enabled=true/);
  assert.match(requests[0].url, /sortMode=latest/);
  assert.match(requests[0].url, /sortDesc=true/);
  const next = await source.catalog.list({ categoryId: '1', cursor: first.next }, context());
  assert.match(requests[1].url, /page=2/);
});

test('home requests the latest list and keeps available sections when one category fails', async () => {
  const { host, requests } = hostFor([
    [/categoryId=1/, () => reply({ records: [drama], total: 100 })],
    [/categoryId=2/, () => { throw new Error('upstream connect timeout'); }],
    [/categoryId=5/, () => reply({ records: [second], total: 2 })]
  ]);
  const result = await plugin(host).home.getSections({}, context());
  assert.deepEqual(result.items.map(section => section.id), ['1', '5']);
  assert.equal(result.items[0].items[0].id, 'qingkong:4764');
  assert.equal(result.items[1].items[0].id, 'qingkong:4765');
  const first = requests.find(request => /categoryId=1/.test(request.url));
  assert.match(first.url, /enabled=true/);
  assert.match(first.url, /sortMode=latest/);
  assert.match(first.url, /sortDesc=true/);
});

test('home reports a clear upstream error when Sorani is unreachable', async () => {
  const { host } = hostFor([[/./, () => { throw new Error('connect timeout'); }]]);
  await assert.rejects(
    () => plugin(host).home.getSections({}, context()),
    error => error.code === 'UPSTREAM_ERROR' && /無法連線/.test(error.message) && error.retryable === true
  );
});

test('detail normalizes comma tags and object actors without object placeholders', async () => {
  const row = {
    ...drama,
    tags: '校园,后宫,恋爱,肉番',
    tagList: ['校园', '后宫'],
    actors: [
      { actorName: '永池瑠雅', displayName: '永池瑠雅(日高タケル)' },
      { actorName: '羽紫さや花', displayName: '羽紫さや花(小林)' }
    ],
    episodes
  };
  const { host } = hostFor([[/\/video\/4764$/, () => reply(row)]]);
  const result = await plugin(host).media.getDetail({ id: 'qingkong:4764' }, context());
  assert.ok(result.tags.includes('肉番'));
  assert.ok(result.tags.some(tag => tag.includes('永池瑠雅')));
  assert.ok(result.tags.some(tag => tag.includes('羽紫さや花')));
  assert.ok(!result.tags.some(tag => tag.includes('[object Object]')));
});

test('search uses the search route and maps a bare-array response', async () => {
  const { host, requests } = hostFor([
    [/\/video\/search/, () => reply([drama])]
  ]);
  const result = await plugin(host).search.search({ query: '番剧' }, context());
  assert.equal(result.items[0].id, 'qingkong:4764');
  assert.match(requests[0].url, /keyword=/);
});

test('detail skips disabled episodes and preserves numeric episode IDs', async () => {
  const { host } = hostFor([
    [/\/video\/4764$/, () => reply(detail)]
  ]);
  const result = await plugin(host).media.getDetail({ id: 'qingkong:4764' }, context());
  assert.deepEqual(result.playlists[0].episodes.map(item => item.id), ['qingkong:4764:66226', 'qingkong:4764:66227']);
  assert.equal(result.playlists[0].episodes[0].title, '第01集');
});

test('playback maps a direct HLS URL from the play endpoint', async () => {
  const hls = 'https://vod.sorani.net/video/index.m3u8';
  const { host, requests } = hostFor([
    [/\/play\?/, () => reply({ episodeId: 66226, canPlay: true, playUrl: hls })]
  ]);
  const result = await plugin(host).media.resolvePlayback({ episodeId: 'qingkong:4764:66226' }, context());
  assert.equal(result.streams[0].url, hls);
  assert.equal(result.streams[0].format, 'hls');
  assert.match(requests[0].url, /lineCode=anime_jp_m3u8/);
});

test('playback reports login requirement without pretending success', async () => {
  const { host } = hostFor([
    [/\/play\?/, () => reply({ episodeId: 66226, canPlay: false, playUrl: null, message: '请先登录' })]
  ]);
  await assert.rejects(
    () => plugin(host).media.resolvePlayback({ episodeId: 'qingkong:4764:66226' }, context()),
    error => error.code === 'AUTH_REQUIRED' && error.details.message === '请先登录'
  );
});

test('cancelled calls never reach upstream', async () => {
  const { host, requests } = hostFor([]);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(() => plugin(host).catalog.list({ categoryId: '1' }, context(controller.signal)), error => error.code === 'CANCELLED');
  assert.equal(requests.length, 0);
});

test('matchUrl accepts only Sorani video pages', () => {
  const { host } = hostFor([]);
  const source = plugin(host);
  assert.deepEqual(source.media.matchUrl({ url: 'https://www.sorani.net/video/4764' }), { mediaId: 'qingkong:4764' });
  assert.equal(source.media.matchUrl({ url: 'https://example.com/video/4764' }), null);
});
