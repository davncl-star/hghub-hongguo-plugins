import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/popkontv_recording.js';
import { createHost, context } from './helpers.mjs';

const BASE = 'https://www.popkontv.com';
const ID = '16898';
const VIDEO = 'https://vod2.popkontv.hscdn.com/CAST_VOD/POPCAST_CATE_VOD/group_1/cate_9/라엘츄츄_VOD.mp4';
const POSTER = 'https://vod2.popkontv.hscdn.com/CAST_VOD/POPCAST_CATE_VOD/group_1/cate_9/라엘츄츄.jpg';
const CTX = () => context();
const body = (data, status = 200) => ({ data, status, headers: {} });

function row(over = {}) {
  return { idx: 16898, vodTitle: '라엘츄츄_코로나가 MC에게 미치는 영향', thumbnailUrl: POSTER, viewCntComma: '18,140', ago: '6년 전', ...over };
}

function detailData(over = {}) {
  return {
    pk_code: ID,
    vodTitle: '라엘츄츄_코로나가 MC에게 미치는 영향',
    contentTxt: '코로나가 MC에게 미치는 영향',
    hashTags: ['예능', '토크'],
    nickName: '라엘츄츄',
    cast_signid: 'raelxoxo',
    rdate: '2020.03.02',
    ago: '6년 전',
    viewCnt: 18140,
    vodAddress: VIDEO,
    vodPoster: POSTER,
    ...over,
  };
}

function router(over = {}) {
  return (request) => {
    const url = new URL(request.url);
    if (url.hostname !== 'www.popkontv.com' || !url.pathname.startsWith('/api/proxy/vod/v1/')) return body('', 404);
    let payload;
    try { payload = JSON.parse(request.body); } catch (e) { return body('bad request', 400); }
    if (url.pathname.endsWith('/list')) {
      if (over.list) return over.list(request, payload);
      if (payload.groupCode !== 1 || payload.category !== 9 || payload.sortType !== 2 || payload.pageSize !== 20) {
        return body({ statusCd: 'E4004', data: null });
      }
      const totalCnt = payload.pageNum === 1 ? 21 : 21;
      const rows = payload.pageNum === 1
        ? [row(), row({ idx: 16899, vodTitle: ' 두번째 ', viewCntComma: '1,234' }), row({ idx: '', vodTitle: 'invalid' }), row({ idx: 16900, vodTitle: '   ' })]
        : [row({ idx: 16901, vodTitle: '페이지 2' })];
      return body({ statusCd: 'S2000', data: { totalCnt, vodList: rows } });
    }
    if (url.pathname.endsWith('/detail')) {
      if (over.detail) return over.detail(request, payload);
      return body({ statusCd: 'S2000', data: detailData() });
    }
    return body({ statusCd: 'E4005', data: null }, 400);
  };
}

test('meta declares identity and domains', () => {
  assert.equal(meta.id, 'zhenguojian.popkontvrecording');
  assert.equal(meta.name, 'PopkonTV 錄播');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.equal(meta.kind, 'source');
  assert.ok(meta.linkDomains.includes('popkontv.com'));
  assert.ok(meta.homepage.includes('popkontv.com'));
});

test('home lists recommended recordings with contract request', async () => {
  const { host, requests } = createHost(router());
  const source = plugin(host);
  const sections = await source.home.getSections({}, CTX());
  assert.deepEqual(sections.items.map(s => s.id), ['recommend']);
  assert.equal(sections.next, null);
  const section = sections.items[0];
  assert.equal(section.title, '推薦');
  assert.equal(section.layout, 'grid');
  assert.equal(section.imageAspect, 'portrait');
  assert.deepEqual(section.items.map(i => i.id), ['16898', '16899']);
  const first = section.items[0];
  assert.equal(first.title, '라엘츄츄_코로나가 MC에게 미치는 영향');
  assert.equal(first.type, 'movie');
  assert.equal(first.stats.plays, 18140);
  assert.equal(first.publishedAt, undefined);
  assert.equal(first.url, BASE + '/vod/' + ID);
  assert.equal(first.cover.url, 'https://vod2.popkontv.hscdn.com/CAST_VOD/POPCAST_CATE_VOD/group_1/cate_9/' + encodeURIComponent('라엘츄츄') + '.jpg');
  assert.deepEqual(first.cover.headers, { Referer: BASE + '/' });
  assert.equal(section.items[1].title, '두번째');
  assert.equal(section.items[1].stats.plays, 1234);
  const req = requests[0];
  assert.equal(req.method, 'POST');
  assert.equal(req.url, BASE + '/api/proxy/vod/v1/list');
  assert.equal(req.headers['Content-Type'], 'application/json');
  assert.equal(req.headers.Origin, BASE);
  assert.equal(req.headers.Referer, BASE + '/');
  const payload = JSON.parse(req.body);
  assert.deepEqual(payload, { partnerCode: 'P-00001', signId: '', category: 9, groupCode: 1, pageNum: 1, pageSize: 20, sortType: 2 });
});

test('pagination, section and catalog map to the recommend feed', async () => {
  const { host, requests } = createHost(router());
  const source = plugin(host);
  const page1 = await source.catalog.list({ categoryId: 'recommend' }, CTX());
  assert.equal(page1.next, '2');
  const page2 = await source.catalog.list({ categoryId: 'recommend', cursor: '2' }, CTX());
  assert.deepEqual(page2.items.map(i => i.id), ['16901']);
  assert.equal(page2.next, null);
  assert.equal(JSON.parse(requests[1].body).pageNum, 2);
  assert.deepEqual(await source.catalog.getCategories(), [{ id: 'recommend', label: '推薦' }]);
  const section = await source.home.listSection({ sectionId: 'recommend' }, CTX());
  assert.equal(section.next, '2');
  await assert.rejects(() => source.home.listSection({ sectionId: 'nope' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
  await assert.rejects(() => source.catalog.list({ categoryId: 'nope' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
  await assert.rejects(() => source.catalog.list({ categoryId: 'recommend', cursor: 'abc' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
});

test('search filters visible titles and skips empty queries', async () => {
  const { host, requests } = createHost(router());
  const source = plugin(host);
  const empty = await source.search.search({ query: '  ' }, CTX());
  assert.deepEqual(empty, { items: [], next: null });
  assert.equal(requests.length, 0);
  const hit = await source.search.search({ query: ' MC에게 ' }, CTX());
  assert.deepEqual(hit.items.map(i => i.id), ['16898']);
  assert.equal(hit.next, '2');
  const miss = await source.search.search({ query: '없는제목' }, CTX());
  assert.deepEqual(miss.items, []);
});

test('list errors map to typed codes', async () => {
  const badStatus = createHost(router({ list: () => body({ statusCd: 'E4005', data: null }, 200) }));
  await assert.rejects(() => plugin(badStatus.host).home.getSections({}, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  const badShape = createHost(router({ list: () => body({ statusCd: 'S2000', data: { totalCnt: 1, vodList: 'nope' } }) }));
  await assert.rejects(() => plugin(badShape.host).home.getSections({}, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  const allInvalid = createHost(router({ list: () => body({ statusCd: 'S2000', data: { totalCnt: 1, vodList: [row({ idx: 'x', vodTitle: 'a' })] } }) }));
  await assert.rejects(() => plugin(allInvalid.host).home.getSections({}, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  const failed = createHost(router({ list: () => body('error', 502) }));
  await assert.rejects(() => plugin(failed.host).home.getSections({}, CTX()), e => e.code === 'UPSTREAM_ERROR');
});

test('detail maps metadata and cover', async () => {
  const { host, requests } = createHost(router());
  const source = plugin(host);
  const detail = await source.media.getDetail({ id: ID }, CTX());
  assert.equal(detail.id, ID);
  assert.equal(detail.title, '라엘츄츄_코로나가 MC에게 미치는 영향');
  assert.equal(detail.type, 'movie');
  assert.equal(detail.description, '코로나가 MC에게 미치는 영향');
  assert.deepEqual(detail.tags, ['예능', '토크']);
  assert.deepEqual(detail.author, { id: 'raelxoxo', name: '라엘츄츄' });
  assert.equal(detail.publishedAt, Date.UTC(2020, 2, 2));
  assert.equal(detail.stats.plays, 18140);
  assert.equal(detail.cover.url, 'https://vod2.popkontv.hscdn.com/CAST_VOD/POPCAST_CATE_VOD/group_1/cate_9/' + encodeURIComponent('라엘츄츄') + '.jpg');
  assert.equal(detail.cover.headers.Referer, BASE + '/');
  assert.deepEqual(detail.playlists, [{ id: 'main', label: '預設', episodes: [{ id: ID, index: 1, episodeNumber: 1, label: '播放', title: '라엘츄츄_코로나가 MC에게 미치는 영향' }] }]);
  assert.equal(requests[0].url, BASE + '/api/proxy/vod/v1/detail');
  assert.equal(JSON.parse(requests[0].body).idx, 16898);
});

test('detail validates id and upstream payload', async () => {
  const source = plugin(createHost(router()).host);
  await assert.rejects(() => source.media.getDetail({ id: 'abc' }, CTX()), e => e.code === 'NOT_FOUND');
  await assert.rejects(() => source.media.getDetail({ id: '0' }, CTX()), e => e.code === 'NOT_FOUND');
  const mismatch = createHost(router({ detail: () => body({ statusCd: 'S2000', data: detailData({ pk_code: '999' }) }) }));
  await assert.rejects(() => plugin(mismatch.host).media.getDetail({ id: ID }, CTX()), e => e.code === 'NOT_FOUND');
  const noTitle = createHost(router({ detail: () => body({ statusCd: 'S2000', data: detailData({ vodTitle: '  ' }) }) }));
  await assert.rejects(() => plugin(noTitle.host).media.getDetail({ id: ID }, CTX()), e => e.code === 'NOT_FOUND');
  const broken = createHost(router({ detail: () => body({ statusCd: 'S2000', data: null }) }));
  await assert.rejects(() => plugin(broken.host).media.getDetail({ id: ID }, CTX()), e => e.code === 'UPSTREAM_CHANGED');
});

test('resolvePlayback returns the original mp4 with referer headers', async () => {
  const { host, requests } = createHost(router());
  const source = plugin(host);
  const res = await source.media.resolvePlayback({ mediaId: ID }, CTX());
  assert.equal(res.streams.length, 1);
  const stream = res.streams[0];
  assert.equal(stream.kind, 'media');
  assert.equal(stream.format, 'progressive');
  assert.equal(stream.label, '原畫');
  assert.equal(stream.url, 'https://vod2.popkontv.hscdn.com/CAST_VOD/POPCAST_CATE_VOD/group_1/cate_9/' + encodeURIComponent('라엘츄츄') + '_VOD.mp4');
  assert.equal(stream.headers.Referer, BASE + '/');
  assert.ok(stream.headers['User-Agent'].includes('Mozilla/5.0'));
  assert.equal(requests[0].url, BASE + '/api/proxy/vod/v1/detail');
  await assert.rejects(() => source.media.resolvePlayback({ mediaId: 'abc' }, CTX()), e => e.code === 'NOT_FOUND');
});

test('resolvePlayback rejects non-mp4 or private media urls', async () => {
  const notMp4 = createHost(router({ detail: () => body({ statusCd: 'S2000', data: detailData({ vodAddress: 'https://vod2.popkontv.hscdn.com/a.m3u8' }) }) }));
  await assert.rejects(() => plugin(notMp4.host).media.resolvePlayback({ mediaId: ID }, CTX()), e => e.code === 'UNSUPPORTED');
  const empty = createHost(router({ detail: () => body({ statusCd: 'S2000', data: detailData({ vodAddress: '' }) }) }));
  await assert.rejects(() => plugin(empty.host).media.resolvePlayback({ mediaId: ID }, CTX()), e => e.code === 'UNSUPPORTED');
  const privateHost = createHost(router({ detail: () => body({ statusCd: 'S2000', data: detailData({ vodAddress: 'http://192.168.1.5/a.mp4' }) }) }));
  await assert.rejects(() => plugin(privateHost.host).media.resolvePlayback({ mediaId: ID }, CTX()), e => e.code === 'UNSUPPORTED');
});

test('matchUrl recognises vod links', () => {
  const source = plugin(createHost(router()).host);
  assert.deepEqual(source.media.matchUrl({ url: BASE + '/vod/' + ID }), { mediaId: ID, episodeId: ID });
  assert.deepEqual(source.media.matchUrl({ url: 'https://m.popkontv.com/vod/' + ID + '/' }), { mediaId: ID, episodeId: ID });
  assert.equal(source.media.matchUrl({ url: BASE + '/vod/0012' }), null);
  assert.equal(source.media.matchUrl({ url: 'https://evil.example/vod/' + ID }), null);
  assert.equal(source.media.matchUrl({ url: BASE + '/live/123' }), null);
});
