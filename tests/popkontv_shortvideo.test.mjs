import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/popkontv_shortvideo.js';
import { createHost, context } from './helpers.mjs';

const ID = '21300';
const VIDEO = 'https://vod2.popkontv.hscdn.com/CAST_VOD/POPCAST_CATE_VOD/group_20/cate_1/숏.mp4';
const COVER = 'https://vod2.popkontv.hscdn.com/CAST_VOD/POPCAST_CATE_VOD/group_20/cate_1/숏.jpg';
const CTX = () => context();

function row(over = {}) {
  return { idx: 21300, vodTitle: '레전드 화이트 숏팬츠', thumbnailUrl: COVER, viewCnt: 56458, ago: '2년 전', ...over };
}

function detailData(over = {}) {
  return {
    pk_code: ID, vodTitle: '레전드 화이트 숏팬츠', contentTxt: '냅다 트월킹 갈겨버리는 여캠', groupCode: '20',
    category: '1', nickName: '청아', cast_signid: 'eunstar47k', hashTags: ['댄스', '여캠'], viewCnt: 56458,
    vodAddress: VIDEO, vodPoster: COVER, rdate: '2024.06.25', ...over,
  };
}
const body = (data, status = 200) => ({ data, status, headers: {} });

function router(over = {}) {
  return (request) => {
    const url = new URL(request.url);
    if (url.hostname === 'www.popkontv.com' && url.pathname === '/api/proxy/vod/v1/list') {
      const payload = JSON.parse(request.body);
      if (payload.groupCode !== 20 || payload.category !== 1) return body({ statusCd: 'E4004', data: null });
      if (payload.sortType === 2) return body({ statusCd: 'S2000', data: { totalCnt: 21, vodList: [row(), row({ idx: 21352, vodTitle: ' 리액션 ' }), row({ idx: '', vodTitle: 'invalid' }), row({ idx: 999, vodTitle: '  ' })] } });
      if (payload.sortType === 4) return body({ statusCd: 'S2000', data: { totalCnt: 1, vodList: [row({ idx: 23511, vodTitle: '최신' })] } });
      return body({ statusCd: 'S2000', data: { totalCnt: 0, vodList: [] } });
    }
    if (url.hostname === 'www.popkontv.com' && url.pathname === '/api/proxy/vod/v1/detail') {
      if (over.detail) return over.detail(request);
      return body({ statusCd: 'S2000', data: detailData() });
    }
    return body('', 404);
  };
}

test('meta declares identity and domains', () => {
  assert.equal(meta.id, 'zhenguojian.popkontvshortvideo');
  assert.equal(meta.name, 'PopkonTV 短视频');
  assert.equal(meta.protocol, 1);
  assert.ok(meta.linkDomains.includes('popkontv.com'));
});

test('home sections list hot and latest clips', async () => {
  const { host, requests } = createHost(router());
  const source = plugin(host);
  const sections = await source.home.getSections({}, CTX());
  assert.deepEqual(sections.items.map(s => s.id), ['popular', 'latest']);
  assert.deepEqual(sections.items[0].items.map(i => i.id), ['21300', '21352']);
  const first = sections.items[0].items[0];
  assert.equal(first.type, 'short');
  assert.equal(first.entryEpisodeId, ID);
  assert.equal(first.cover, 'https://vod2.popkontv.hscdn.com/CAST_VOD/POPCAST_CATE_VOD/group_20/cate_1/%EC%88%8F.jpg');
  assert.equal(first.stats.plays, 56458);
  assert.equal(requests[0].method, 'POST');
  assert.equal(JSON.parse(requests[0].body).groupCode, 20);
});

test('catalog paginates by total count and unknown category falls back', async () => {
  const { host } = createHost(router());
  const source = plugin(host);
  const page1 = await source.catalog.list({ categoryId: 'popular' }, CTX());
  assert.equal(page1.items.length, 2);
  assert.equal(page1.next, '2');
  const page2 = await source.catalog.list({ categoryId: 'popular', cursor: '2' }, CTX());
  assert.equal(page2.next, null);
  const fallback = await source.catalog.list({ categoryId: 'unknown' }, CTX());
  assert.equal(fallback.items.length, 2);
  const cats = await source.catalog.getCategories();
  assert.deepEqual(cats.map(c => c.id), ['popular', 'latest', 'views']);
});

test('detail maps the clip and one episode', async () => {
  const { host, requests } = createHost(router());
  const source = plugin(host);
  const item = await source.media.getDetail({ id: ID }, CTX());
  assert.equal(item.title, '레전드 화이트 숏팬츠');
  assert.equal(item.type, 'short');
  assert.equal(item.description, '냅다 트월킹 갈겨버리는 여캠');
  assert.equal(item.author.name, '청아');
  assert.deepEqual(item.tags, ['댄스', '여캠']);
  assert.equal(item.playlists[0].episodes.length, 1);
  assert.equal(item.playlists[0].episodes[0].id, ID);
  assert.equal(requests[0].url, 'https://www.popkontv.com/api/proxy/vod/v1/detail');
});

test('detail rejects missing clips', async () => {
  const { host } = createHost(router({ detail: () => body({ statusCd: 'S2000', data: detailData({ pk_code: '99999' }) }) }));
  const source = plugin(host);
  await assert.rejects(source.media.getDetail({ id: ID }, CTX()), e => e.code === 'NOT_FOUND');
  await assert.rejects(source.media.getDetail({ id: 'bad' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
});

test('playback resolves the MP4 with referer', async () => {
  const { host } = createHost(router());
  const source = plugin(host);
  const res = await source.media.resolvePlayback({ episodeId: ID }, CTX());
  assert.equal(res.streams.length, 1);
  assert.equal(res.streams[0].format, 'progressive');
  assert.equal(res.streams[0].url, 'https://vod2.popkontv.hscdn.com/CAST_VOD/POPCAST_CATE_VOD/group_20/cate_1/%EC%88%8F.mp4');
  assert.equal(res.streams[0].headers.Referer, 'https://www.popkontv.com/');
});

test('playback rejects empty and non-video addresses', async () => {
  const empty = createHost(router({ detail: () => body({ statusCd: 'S2000', data: detailData({ vodAddress: '' }) }) }));
  await assert.rejects(plugin(empty.host).media.resolvePlayback({ episodeId: ID }, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  const html = createHost(router({ detail: () => body({ statusCd: 'S2000', data: detailData({ vodAddress: 'https://www.popkontv.com/clip/1' }) }) }));
  await assert.rejects(plugin(html.host).media.resolvePlayback({ episodeId: ID }, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  const { host } = createHost(router());
  await assert.rejects(plugin(host).media.resolvePlayback({}, CTX()), e => e.code === 'INVALID_ARGUMENT');
});