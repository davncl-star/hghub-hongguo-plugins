import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/soop_recording.js';
import { createHost, context } from './helpers.mjs';

const ID = '208203297';
const CTX = () => context();
const body = (data, status = 200) => ({ data, status, headers: {} });

function row(over = {}) {
  return {
    title_no: Number(ID),
    title: '섹시댄스 직캠',
    file_type: 'REVIEW',
    vod_category: '00130000',
    hash_tags: ['섹시댄스', '직캠'],
    v_thumb: 'http://thumb.sooplive.co.kr/v.jpg?type=vertical&t=123456',
    user_nick: '댄서',
    user_id: 'dancer1',
    view_cnt: 1200,
    reg_date: '2026-09-26 10:00:00',
    total_file_duration: 723000,
    grade: 0,
    ...over,
  };
}

function file(over = {}) {
  return {
    file_info_key: '20260926_F9D7E79A_297400233_4',
    file_order: 1,
    hide: 'N',
    file: 'https://vod-archive-global-cdn-z02.sooplive.co.kr/spkt/vod/20260926/233/297400233/manifest.m3u8?rp=p02&ut=179',
    file_name: '1부',
    file_duration: 60000,
    ...over,
  };
}

function viewData(over = {}, files) {
  return {
    title_no: ID,
    title: '섹시댄스 직캠',
    file_type: 'REVIEW',
    vod_category: '00130000',
    hash_tags: ['섹시댄스', '직캠'],
    thumb: 'http://thumb.sooplive.co.kr/detail.jpg',
    writer_nick: '댄서',
    writer_id: 'dancer1',
    view_cnt: 1200,
    write_tm: '2026-09-26 10:00:00',
    total_file_duration: 723000,
    content: '설명',
    flag: 'SUCCEED',
    is_public: 1,
    grade: 0,
    files: files || [file()],
    ...over,
  };
}

function router(over = {}) {
  return (request) => {
    const url = new URL(request.url);
    if (url.hostname === 'sch.sooplive.co.kr' && url.pathname === '/api.php') {
      if (over.search) return over.search(request, url);
      const rows = [
        row(),
        row({ title_no: 208203298, title: '  여캠 챌린지  ', hash_tags: ['여캠', '섹시', '댄스'], v_thumb: '', use_vertical_thumbnail: true, vertical_thumbnail_path: 'https://thumb.sooplive.co.kr/vertical.jpg' }),
        row({ title_no: 208203299, title: '필터 대상', file_type: 'VOD' }),
        row({ title_no: 208203300, title: '성인물', grade: 19 }),
        row({ title_no: 208203301, title: '보일 금액', ppv_yn: 'Y' }),
        row({ title_no: 208203302, title: '팬 구독', subs_flag: '3' }),
        row({ title_no: 208203303, title: '인증 필요', auth: 'LOGIN' }),
        row({ title_no: 208203304, title: ' ', hash_tags: ['섹시댄스'] }),
        row({ title_no: 208203305, title: '중복', hash_tags: ['섹시댄스'], v_thumb: 'https://thumb.sooplive.co.kr/a.jpg' }),
        row({ title_no: 208203305, title: '중복2', hash_tags: ['섹시댄스'], v_thumb: 'https://thumb.sooplive.co.kr/b.jpg' }),
      ];
      return body({ RESULT: 1, HAS_MORE_LIST: url.searchParams.get('nPageNo') === '1', DATA: rows });
    }
    if (url.hostname === 'api.m.sooplive.co.kr' && url.pathname === '/station/video/a/view') {
      if (over.view) return over.view(request, url);
      return body({ code: 0, result: 1, data: viewData() });
    }
    return body('', 404);
  };
}

test('meta declares identity and domains', () => {
  assert.equal(meta.id, 'zhenguojian.sooprecording');
  assert.equal(meta.name, 'SOOP 錄播');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.equal(meta.kind, 'source');
  assert.ok(meta.linkDomains.includes('sooplive.co.kr'));
  assert.ok(meta.homepage.includes('sooplive.co.kr'));
});

test('home lists theme sections filtered by focus tags', async () => {
  const { host, requests } = createHost(router());
  const source = plugin(host);
  const sections = await source.home.getSections({}, CTX());
  assert.deepEqual(sections.items.map(s => s.id), ['sexyDance', 'bikini', 'lingerie', 'sexyCam']);
  assert.equal(sections.items[0].title, '性感舞蹈');
  assert.equal(sections.items[0].imageAspect, 'portrait');
  const items = sections.items[0].items;
  assert.deepEqual(items.map(i => i.id), [ID, '208203298', '208203305']);
  const first = items[0];
  assert.equal(first.title, '섹시댄스 직캠');
  assert.equal(first.type, 'movie');
  assert.equal(first.coverAspect, 9 / 16);
  assert.deepEqual(first.cover, {
    url: 'https://thumb.sooplive.co.kr/v.jpg?type=vertical',
    headers: { Referer: 'https://vod.sooplive.co.kr/' },
  });
  assert.deepEqual(first.tags, ['섹시댄스', '직캠']);
  assert.deepEqual(first.author, { id: 'dancer1', name: '댄서' });
  assert.equal(first.durationSec, 723);
  assert.equal(first.stats.plays, 1200);
  assert.equal(first.publishedAt, Date.UTC(2026, 8, 26, 1, 0, 0));
  assert.equal(first.url, 'https://vod.sooplive.co.kr/player/' + ID);
  assert.equal(items[1].title, '여캠 챌린지');
  assert.equal(items[1].coverAspect, 9 / 16);
  assert.equal(items[1].cover.url, 'https://thumb.sooplive.co.kr/vertical.jpg');
  assert.equal(items[2].coverAspect, 9 / 16);
  assert.equal(items[2].cover.url, 'https://thumb.sooplive.co.kr/a.jpg');
  assert.equal(requests.length, 4);
  const searchUrl = new URL(requests[0].url);
  assert.equal(searchUrl.hostname, 'sch.sooplive.co.kr');
  assert.equal(searchUrl.searchParams.get('szKeyword'), '섹시댄스');
  assert.equal(searchUrl.searchParams.get('szFileType'), 'REVIEW');
  assert.equal(searchUrl.searchParams.get('nPageNo'), '1');
  assert.equal(searchUrl.searchParams.get('szOrder'), 'view_cnt');
  assert.equal(searchUrl.searchParams.get('isHashSearch'), '1');
  assert.equal(requests[0].headers.Referer, 'https://vod.sooplive.co.kr/player/');
  assert.equal(new URL(requests[1].url).searchParams.get('szKeyword'), '비키니');
  assert.equal(new URL(requests[2].url).searchParams.get('szKeyword'), '란제리');
  assert.equal(new URL(requests[2].url).searchParams.get('isHashSearch'), '0');
  assert.equal(new URL(requests[3].url).searchParams.get('szKeyword'), '섹시여캠');
});

test('section paging and catalog categories reuse search', async () => {
  const { host, requests } = createHost(router());
  const source = plugin(host);
  const cats = await source.catalog.getCategories();
  assert.deepEqual(cats.map(c => c.id), ['sexyDance', 'bikini', 'lingerie', 'sexyCam']);
  const page1 = await source.catalog.list({ categoryId: 'bikini' }, CTX());
  assert.equal(page1.next, '2');
  assert.equal(new URL(requests[0].url).searchParams.get('szKeyword'), '비키니');
  const page2 = await source.catalog.list({ categoryId: 'bikini', cursor: '2' }, CTX());
  assert.equal(page2.next, null);
  assert.equal(new URL(requests[1].url).searchParams.get('nPageNo'), '2');
  const section = await source.home.listSection({ sectionId: 'sexyDance', cursor: '2' }, CTX());
  assert.equal(section.next, null);
  await assert.rejects(() => source.home.listSection({ sectionId: 'nope' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
  await assert.rejects(() => source.home.listSection({ sectionId: 'sexyDance', cursor: '0' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
});

test('skips sparse pages until content is found and survives relaxed categories', async () => {
  const seen = [];
  const pages = {
    '1': [row({ title_no: 208203401, title: '차단', grade: 19 })],
    '2': [row({ title_no: 208203402, title: '비키니 여행', vod_category: '00740000', hash_tags: ['여캠', '비키니'] })],
  };
  const search = (_request, url) => {
    const page = url.searchParams.get('nPageNo');
    seen.push(page);
    return body({ RESULT: 1, HAS_MORE_LIST: page === '1', DATA: pages[page] || [] });
  };
  const { host } = createHost(router({ search }));
  const res = await plugin(host).catalog.list({ categoryId: 'bikini' }, CTX());
  assert.deepEqual(seen, ['1', '2']);
  assert.deepEqual(res.items.map(i => i.id), ['208203402']);
  assert.equal(res.next, null);
});

test('search rejects broken structure and handles empty query', async () => {
  const { host, requests } = createHost(router());
  const source = plugin(host);
  const empty = await source.search.search({ query: '  ' }, CTX());
  assert.deepEqual(empty, { items: [], next: null });
  assert.equal(requests.length, 0);
  const res = await source.search.search({ query: '댄스' }, CTX());
  assert.equal(res.items.length, 3);
  assert.equal(res.next, '2');
  const malformed = createHost(router({ search: () => body({ RESULT: 1, DATA: [] }) }));
  await assert.rejects(() => plugin(malformed.host).search.search({ query: '댄스' }, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  const failed = createHost(router({ search: () => body('nope', 500) }));
  await assert.rejects(() => plugin(failed.host).search.search({ query: '댄스' }, CTX()), e => e.code === 'UPSTREAM_ERROR');
});

test('detail maps metadata and multi-part playlist', async () => {
  const files = [
    file({ file_info_key: 'part-b', file_order: 2, file_name: '2부', file: 'https://cdn.sooplive.co.kr/b/manifest.m3u8?x=1' }),
    file({ file_info_key: 'part-a', file_order: 1, file_name: '', file: 'https://cdn.sooplive.co.kr/a/manifest.m3u8?x=1' }),
  ];
  const { host, requests } = createHost(router({ view: () => body({ result: 1, data: viewData({}, files) }) }));
  const source = plugin(host);
  const detail = await source.media.getDetail({ id: ID }, CTX());
  assert.equal(detail.id, ID);
  assert.equal(detail.title, '섹시댄스 직캠');
  assert.equal(detail.type, 'series');
  assert.equal(detail.description, '설명');
  assert.equal(detail.durationSec, 723);
  assert.deepEqual(detail.tags, ['섹시댄스', '직캠']);
  assert.deepEqual(detail.author, { id: 'dancer1', name: '댄서' });
  assert.equal(detail.stats.plays, 1200);
  assert.deepEqual(detail.cover, { url: 'https://thumb.sooplive.co.kr/detail.jpg', headers: { Referer: 'https://vod.sooplive.co.kr/' } });
  const playlist = detail.playlists[0];
  assert.equal(playlist.id, 'main');
  assert.deepEqual(playlist.episodes.map(e => e.id), ['part-a', 'part-b']);
  assert.equal(playlist.episodes[0].index, 1);
  assert.equal(playlist.episodes[0].episodeNumber, 1);
  assert.equal(playlist.episodes[0].title, '第 1 段');
  assert.equal(playlist.episodes[0].durationSec, 60);
  assert.equal(playlist.episodes[1].index, 2);
  assert.equal(playlist.episodes[1].episodeNumber, 2);
  assert.equal(playlist.episodes[1].title, '2부');
  const req = requests[0];
  assert.equal(req.method, 'POST');
  assert.equal(req.url, 'https://api.m.sooplive.co.kr/station/video/a/view');
  assert.deepEqual(req.body.form, { nTitleNo: ID, nApiLevel: '10' });
  assert.equal(req.headers.Referer, 'https://vod.sooplive.co.kr/player/' + ID);
});

test('detail errors map to contract codes', async () => {
  const create = (handler) => plugin(createHost(router({ view: handler })).host);
  await assert.rejects(() => create(() => body({ code: -6221 })).media.getDetail({ id: ID }, CTX()), e => e.code === 'NOT_FOUND');
  await assert.rejects(() => create(() => body({ code: -6205 })).media.getDetail({ id: ID }, CTX()), e => e.code === 'AUTH_REQUIRED');
  await assert.rejects(() => create(() => body({ result: 1, data: null })).media.getDetail({ id: ID }, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  await assert.rejects(() => create(() => body({ result: 1, data: viewData({ code: -1 }) })).media.getDetail({ id: ID }, CTX()), e => e.code === 'UNSUPPORTED');
  await assert.rejects(() => create(() => body({ result: 1, data: viewData({ title_no: '999' }) })).media.getDetail({ id: ID }, CTX()), e => e.code === 'NOT_FOUND');
  await assert.rejects(() => create(() => body({ result: 1, data: viewData({ hash_tags: ['일반'] }) })).media.getDetail({ id: ID }, CTX()), e => e.code === 'UNSUPPORTED');
  await assert.rejects(() => create(() => body({ result: 1, data: viewData({ adult_status: 'notLogin' }) })).media.getDetail({ id: ID }, CTX()), e => e.code === 'AUTH_REQUIRED');
  await assert.rejects(() => create(() => body({ result: 1, data: viewData({ is_ppv: true }) })).media.getDetail({ id: ID }, CTX()), e => e.code === 'AUTH_REQUIRED');
  await assert.rejects(() => create(() => body({ result: 1, data: viewData({ flag: 'FAIL' }) })).media.getDetail({ id: ID }, CTX()), e => e.code === 'UNSUPPORTED');
  await assert.rejects(() => create(() => body({ result: 1, data: viewData({}, [file({ hide: 'Y' })]) })).media.getDetail({ id: ID }, CTX()), e => e.code === 'UNSUPPORTED');
  await assert.rejects(() => create(() => body({ result: 1, data: viewData({}, []) })).media.getDetail({ id: ID }, CTX()), e => e.code === 'UNSUPPORTED');
  const dup = [file({ file_info_key: 'p', file_order: 1 }), file({ file_info_key: 'q', file_order: 1 })];
  await assert.rejects(() => create(() => body({ result: 1, data: viewData({}, dup) })).media.getDetail({ id: ID }, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  await assert.rejects(() => plugin(createHost(router()).host).media.getDetail({ id: 'abc' }, CTX()), e => e.code === 'NOT_FOUND');
});

test('resolvePlayback picks the requested part and builds HLS stream', async () => {
  const files = [
    file({ file_info_key: 'part-a', file_order: 1, file: 'https://cdn.sooplive.co.kr/a/manifest.m3u8?x=1' }),
    file({ file_info_key: 'part-b', file_order: 2, file: 'https://cdn.sooplive.co.kr/b/manifest.m3u8?x=1' }),
  ];
  const { host, requests } = createHost(router({ view: () => body({ result: 1, data: viewData({}, files) }) }));
  const source = plugin(host);
  const res = await source.media.resolvePlayback({ mediaId: ID, episodeId: 'part-b' }, CTX());
  assert.equal(res.streams.length, 1);
  assert.deepEqual(res.streams[0], {
    url: 'https://cdn.sooplive.co.kr/b/manifest.m3u8?x=1',
    kind: 'media',
    format: 'hls',
    label: '原畫',
    headers: {
      Referer: 'https://vod.sooplive.co.kr/player/' + ID,
      'User-Agent': res.streams[0].headers['User-Agent'],
      Origin: 'https://vod.sooplive.co.kr',
    },
  });
  assert.ok(res.streams[0].headers['User-Agent'].includes('Mozilla/5.0'));
  assert.equal(requests.length, 1);
  const fallback = await source.media.resolvePlayback({ mediaId: ID }, CTX());
  assert.equal(fallback.streams[0].url, 'https://cdn.sooplive.co.kr/a/manifest.m3u8?x=1');
  await assert.rejects(() => source.media.resolvePlayback({ mediaId: ID, episodeId: 'missing' }, CTX()), e => e.code === 'NOT_FOUND');
});

test('resolvePlayback rejects non-m3u8 or unsupported urls', async () => {
  const notHls = createHost(router({ view: () => body({ result: 1, data: viewData({}, [file({ file: 'https://cdn.sooplive.co.kr/a/video.mp4' })]) }) }));
  await assert.rejects(() => plugin(notHls.host).media.resolvePlayback({ mediaId: ID }, CTX()), e => e.code === 'UNSUPPORTED');
  const privateHost = createHost(router({ view: () => body({ result: 1, data: viewData({}, [file({ file: 'https://127.0.0.1/a/manifest.m3u8' })]) }) }));
  await assert.rejects(() => plugin(privateHost.host).media.resolvePlayback({ mediaId: ID }, CTX()), e => e.code === 'UNSUPPORTED');
});

test('matchUrl recognises SOOP player links', () => {
  const source = plugin(createHost(router()).host);
  assert.deepEqual(source.media.matchUrl({ url: 'https://vod.sooplive.co.kr/player/' + ID }), { mediaId: ID, episodeId: ID });
  assert.deepEqual(source.media.matchUrl({ url: 'https://www.sooplive.com/vod/' + ID + '/' }), { mediaId: ID, episodeId: ID });
  assert.equal(source.media.matchUrl({ url: 'https://vod.sooplive.co.kr/player/0012' }), null);
  assert.equal(source.media.matchUrl({ url: 'https://evil.example/player/' + ID }), null);
  assert.equal(source.media.matchUrl({ url: 'https://vod.sooplive.co.kr/other/' + ID }), null);
});
