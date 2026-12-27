import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/soop_shortvideo.js';
import { createHost, context } from './helpers.mjs';

const VOD_ID = '210986513';
const FILE_KEY = 'clip_20261027_669_122fe77e-df3d-4dd8-8d08-9b82112b79b7_21554669';
const FILE_U = 'https://vod-normal-global-cdn-z02.sooplive.co.kr/spkt/clip/20261027/669/122fe77e-df3d-4dd8-8d08-9b82112b79b7/21554669.smil/manifest.m3u8?rp=o00&ut=1793110482';
const CTX = () => context();

function row(over = {}) {
  return {
    title_no: VOD_ID, title: '[캐치]테스트', file_type: 'CATCH', vod_category: '00130000',
    hash_tags: ['신입여캠', '섹시댄스'], grade: '0', ppv: false, fan_flag: 0, subs_flag: 0, auth: 'OPEN_ALL',
    thumbnail_path: 'https://iflv14.sooplive.com/save/a.jpg', duration: '0:30', view_cnt: '65991',
    user_nick: '알파뀨', user_id: 'alpha', reg_date: '2026-10-27 23:14:42', file_order: 1,
    ...over,
  };
}

function detailData(over = {}) {
  return {
    title_no: VOD_ID, title: '[캐치]測試', file_type: 'CATCH', vod_category: '00130000',
    hash_tags: ['섹시댄스'], grade: 0, flag: 'SUCCEED', is_public: 1, adult_status: 'pass',
    thumb: 'https://iflv14.sooplive.com/save/a.jpg', writer_nick: '알파뀨', write_tm: '2026-10-27 23:14:42',
    total_file_duration: 30000, files: [{ idx: 370994255, file_info_key: FILE_KEY, file_order: 1, hide: 'N', file: FILE_U }],
    ...over,
  };
}

function hostFor(handler) {
  const created = createHost(handler);
  const fetch = created.host.http.fetch;
  created.host.http.fetch = async (request) => {
    const response = await fetch(request);
    if (request.responseType === 'json' && typeof response.data === 'string') response.data = JSON.parse(response.data);
    return response;
  };
  return created;
}
const body = (data, status = 200) => ({ data, status, headers: {} });

function router(over = {}) {
  return (request) => {
    const url = new URL(request.url);
    if (url.hostname === 'sch.sooplive.co.kr') {
      if (over.search) return over.search(request, url);
      if (url.searchParams.get('szKeyword') === '란제리') return body({ RESULT: 1, DATA: [], HAS_MORE_LIST: false });
      return body({ RESULT: 1, DATA: [row(), row({ title_no: '210986514', title: '비키니', hash_tags: ['비키니'] }), row({ title_no: '210986515', title: ' 일반 ', hash_tags: ['일반'] }), row({ title_no: '210986516', title: ' 19+ ', grade: '19', hash_tags: ['섹시댄스'] }), row({ title_no: '210986517', title: ' 유료 ', ppv: true, hash_tags: ['섹시댄스'] })], HAS_MORE_LIST: true });
    }
    if (url.hostname === 'api.m.sooplive.co.kr' && url.pathname === '/station/video/a/view') {
      if (over.view) return over.view(url);
      return body({ result: 1, data: detailData() });
    }
    if (over.fallback) return over.fallback(request);
    return body('', 404);
  };
}

test('meta declares identity and domains', () => {
  assert.equal(meta.id, 'zhenguojian.soopshortvideo');
  assert.equal(meta.name, 'SOOP 短视频');
  assert.equal(meta.protocol, 1);
  assert.ok(meta.linkDomains.includes('vod.sooplive.co.kr'));
});

test('home sections filter by focus tags and drop blocked rows', async () => {
  const { host, requests } = hostFor(router());
  const source = plugin(host);
  const sections = await source.home.getSections({}, CTX());
  assert.deepEqual(sections.items.map(s => s.id), ['sexyDance', 'bikini', 'sexyCam']);
  assert.deepEqual(sections.items[0].items.map(i => i.id), ['210986513', '210986514']);
  const first = sections.items[0].items[0];
  assert.equal(first.type, 'short');
  assert.equal(first.cover, 'https://iflv14.sooplive.com/save/a.jpg');
  assert.equal(first.entryEpisodeId, VOD_ID);
  assert.equal(first.durationSec, 30);
  assert.equal(first.author.name, '알파뀨');
  assert.equal(requests[0].url.includes('szKeyword=' + encodeURIComponent('섹시댄스')), true);
  assert.equal(requests[0].url.includes('szFileType=CATCH'), true);
  assert.equal(requests[0].url.includes('isHashSearch=1'), true);
});

test('lingerie feed accepts title matches and home marks more pages', async () => {
  const search = (_request, url) => {
    if (url.searchParams.get('szKeyword') === '란제리') {
      return body({ RESULT: 1, HAS_MORE_LIST: true, DATA: [row({ title_no: '210986701', title: '[캐치] 란제리 룩', hash_tags: [] })] });
    }
    return body({ RESULT: 1, HAS_MORE_LIST: true, DATA: [row()] });
  };
  const { host } = hostFor(router({ search }));
  const source = plugin(host);
  const sections = await source.home.getSections({}, CTX());
  assert.ok(sections.items.every(s => s.more === true));
  const lingerie = sections.items.find(s => s.id === 'lingerie');
  assert.deepEqual(lingerie.items.map(i => i.id), ['210986701']);
  const scope = hostFor(router({ view: () => body({ result: 1, data: detailData({ title: '[캐치] 란제리', hash_tags: [] }) }) }));
  const item = await plugin(scope.host).media.getDetail({ id: VOD_ID }, CTX());
  assert.equal(item.title, '[캐치] 란제리');
});

test('skips sparse pages until content is found', async () => {
  const seen = [];
  const pages = {
    '1': [row({ title_no: '210986601', title: '차단', grade: '19' })],
    '2': [row({ title_no: '210986602', title: '비키니', hash_tags: ['비키니'], vod_category: '00740000' })],
  };
  const search = (_request, url) => {
    const page = url.searchParams.get('nPageNo');
    seen.push(page);
    return body({ RESULT: 1, HAS_MORE_LIST: page === '1', DATA: pages[page] || [] });
  };
  const { host } = hostFor(router({ search }));
  const res = await plugin(host).catalog.list({ categoryId: 'bikini' }, CTX());
  assert.deepEqual(seen, ['1', '2']);
  assert.deepEqual(res.items.map(i => i.id), ['210986602']);
  assert.equal(res.next, null);
});

test('catalog lists a feed by page and cursor', async () => {
  const { host } = hostFor(router());
  const source = plugin(host);
  const page1 = await source.catalog.list({ categoryId: 'bikini' }, CTX());
  assert.equal(page1.items.length, 2);
  assert.equal(page1.next, '2');
  const page2 = await source.catalog.list({ categoryId: 'bikini', cursor: '2' }, CTX());
  assert.equal(page2.items.length, 2);
});

test('search returns filtered items with query', async () => {
  const { host, requests } = hostFor(router());
  const source = plugin(host);
  const res = await source.search.search({ query: '비키니' }, CTX());
  assert.equal(res.items.length, 2);
  assert.equal(requests[0].url.includes(encodeURIComponent('비키니')), true);
  const empty = await source.search.search({ query: '  ' }, CTX());
  assert.deepEqual(empty.items, []);
});

test('detail returns one playlist episode with composite id', async () => {
  const { host, requests } = hostFor(router());
  const source = plugin(host);
  const item = await source.media.getDetail({ id: VOD_ID }, CTX());
  assert.equal(item.title, '[캐치]測試');
  assert.equal(item.type, 'short');
  assert.equal(item.cover, 'https://iflv14.sooplive.com/save/a.jpg');
  assert.equal(item.durationSec, 30);
  assert.equal(item.playlists[0].episodes.length, 1);
  assert.equal(item.playlists[0].episodes[0].id, VOD_ID + ':' + FILE_KEY);
  assert.equal(requests[0].method, 'POST');
  assert.deepEqual(requests[0].body.form, { nTitleNo: VOD_ID, nApiLevel: '10' });
  assert.ok(Object.values(requests[0].body.form).every(v => typeof v === 'string'));
});

test('detail rejects out-of-scope and paid videos', async () => {
  const scope = hostFor(router({ view: () => body({ result: 1, data: detailData({ hash_tags: ['일반'] }) }) }));
  await assert.rejects(plugin(scope.host).media.getDetail({ id: VOD_ID }, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  const paid = hostFor(router({ view: () => body({ result: 1, data: detailData({ is_paid: true }) }) }));
  await assert.rejects(plugin(paid.host).media.getDetail({ id: VOD_ID }, CTX()), e => e.code === 'AUTH_REQUIRED');
});

test('playback resolves the episode stream with referer', async () => {
  const { host } = hostFor(router());
  const source = plugin(host);
  const res = await source.media.resolvePlayback({ episodeId: VOD_ID + ':' + FILE_KEY }, CTX());
  assert.equal(res.streams.length, 1);
  assert.equal(res.streams[0].format, 'hls');
  assert.equal(res.streams[0].url, FILE_U);
  assert.equal(res.streams[0].headers.Referer, 'https://vod.sooplive.co.kr/player/' + VOD_ID);
});

test('playback requires an episode id and rejects non-HLS file', async () => {
  const { host } = hostFor(router());
  const source = plugin(host);
  await assert.rejects(source.media.resolvePlayback({}, CTX()), e => e.code === 'INVALID_ARGUMENT');
  const mp4 = hostFor(router({ view: () => body({ result: 1, data: detailData({ files: [{ idx: 1, file_info_key: 'k', file_order: 1, hide: 'N', file: 'https://cdn.example/x.mp4' }] }) }) }));
  await assert.rejects(plugin(mp4.host).media.resolvePlayback({ episodeId: VOD_ID + ':k' }, CTX()), e => e.code === 'UPSTREAM_CHANGED');
});
