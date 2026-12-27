import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/camwhoresbay_recording.js';
import { createHost, context } from './helpers.mjs';

const BASE = 'https://www.camwhoresbay.com';
const ID = '1162446/korean-webcam-solo';
const VIDEO = 'https://www.camwhoresbay.com/get_file/12/885ac9950b2144aaad84652664fa9ca0d3a293f8fe/1162000/1162446/1162446.mp4/';
const CTX = () => context();
const body = (data, status = 200) => ({ data, status, headers: {} });

function listHtml(cards, opts = {}) {
  const next = opts.next === false ? '' : '<li class="next"><a href="#search" data-action="ajax" data-block-id="list_videos_videos_list_search_result" data-parameters="q:korean;from_videos+from_albums:2">Next <i class="fa fa-chevron-right"></i></a></li>';
  const title = opts.title || 'Search Results for korean - CamwhoresBay';
  return '<html><head><title>' + title + '</title></head><body>'
    + '<div class="video-list">'
    + cards.map(c => '<div class="video-item ">'
      + '<a href="' + (c.href || BASE + '/videos/' + c.id + '/') + '" title="' + c.title + '" class="thumb">'
      + '<img class="cover lazy-load" src="data:image/gif;base64,R0lGOD" data-original="' + (c.cover === undefined ? '//cwb.cdntrex.com/contents/videos_screenshots/1162000/' + String(c.id).split('/')[0] + '/300x168/1.jpg' : c.cover) + '" alt="' + (c.alt === undefined ? c.title : c.alt) + '" />'
      + '</a></div>').join('')
    + '</div>'
    + (opts.pagination === false ? '' : '<ul class="pagination">' + next + '</ul>')
    + '</body></html>';
}

function detailHtml(opts = {}) {
  const title = opts.title === undefined ? 'Korean Webcam Solo' : opts.title;
  const image = opts.image === undefined ? '//cwb.cdntrex.com/contents/videos_screenshots/1162000/1162446/preview.jpg' : opts.image;
  const video = opts.video === undefined ? VIDEO : opts.video;
  return '<html><head>'
    + (image ? '<meta property="og:image" content="' + image + '">' : '')
    + '</head><body>'
    + (title ? '<h1>' + title + '</h1>' : '')
    + '<div class="tags"><a href="/tags/korean/">Korean</a><a href="/tags/webcam/">Webcam</a></div>'
    + (video ? '<script>var video_url: \'' + video + '\';</script>' : '')
    + '</body></html>';
}

function router(over = {}) {
  return (request) => {
    const url = new URL(request.url);
    if (url.hostname !== 'www.camwhoresbay.com') return body('', 404);
    if (url.pathname.startsWith('/videos/')) {
      if (over.detail) return over.detail(request, url);
      return body(detailHtml());
    }
    if (url.pathname.startsWith('/search/')) {
      if (over.list) return over.list(request, url);
      if (url.pathname === '/search/zzzzqqqqxyz/') {
        return body('<html><head><title>Search Results for zzzzqqqqxyz</title></head><body><div class="video-list"></div></body></html>');
      }
      if (url.searchParams.get('mode') === 'async') {
        return body(listHtml([{ id: '1162999/page-two-clip', title: 'Page Two Clip' }], { next: false }));
      }
      return body(listHtml([
        { id: ID, title: 'Korean Webcam Solo' },
        { id: '1162447/another-clip', title: '  Another Clip  ' },
        { id: '1162448/external', href: 'https://evil.example/videos/1162448/external/', title: 'excluded' },
        { id: 'bad', title: 'invalid' },
      ]));
    }
    return body('', 404);
  };
}

test('meta declares identity and domains', () => {
  assert.equal(meta.id, 'zhenguojian.camwhoresbayrecording');
  assert.equal(meta.name, 'CamwhoresBay 亞洲錄播');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.equal(meta.kind, 'source');
  assert.ok(meta.linkDomains.includes('camwhoresbay.com'));
  assert.ok(meta.homepage.includes('camwhoresbay.com'));
});

test('home lists korean, japanese and chinese sections', async () => {
  const { host, requests } = createHost(router());
  const source = plugin(host);
  const sections = await source.home.getSections({}, CTX());
  assert.deepEqual(sections.items.map(s => s.id), ['korean', 'japanese', 'chinese']);
  assert.equal(sections.items[1].title, '日本');
  assert.equal(sections.items[0].layout, 'grid');
  assert.equal(sections.items[0].imageAspect, 'landscape');
  const items = sections.items[0].items;
  assert.deepEqual(items.map(i => i.id), [ID, '1162447/another-clip']);
  const first = items[0];
  assert.equal(first.title, 'Korean Webcam Solo');
  assert.equal(first.type, 'movie');
  assert.equal(first.url, BASE + '/videos/' + ID + '/');
  assert.deepEqual(first.cover, {
    url: 'https://cwb.cdntrex.com/contents/videos_screenshots/1162000/1162446/300x168/1.jpg',
    headers: { Referer: BASE + '/' },
  });
  assert.equal(items[1].title, 'Another Clip');
  assert.equal(requests[0].url, BASE + '/search/korean/');
  assert.equal(requests[0].headers.Referer, BASE + '/');
  assert.equal(new URL(requests[1].url).pathname, '/search/japanese/');
  assert.equal(new URL(requests[2].url).pathname, '/search/chinese/');
});

test('pagination issues the async block request with padded counters', async () => {
  const { host, requests } = createHost(router());
  const source = plugin(host);
  const page1 = await source.home.listSection({ sectionId: 'korean' }, CTX());
  assert.equal(page1.items.length, 2);
  assert.equal(page1.next, '2');
  const page2 = await source.home.listSection({ sectionId: 'korean', cursor: '2' }, CTX());
  assert.deepEqual(page2.items.map(i => i.id), ['1162999/page-two-clip']);
  assert.equal(page2.next, null);
  const url = new URL(requests[1].url);
  assert.equal(url.pathname, '/search/korean/');
  assert.equal(url.searchParams.get('mode'), 'async');
  assert.equal(url.searchParams.get('function'), 'get_block');
  assert.equal(url.searchParams.get('block_id'), 'list_videos_videos_list_search_result');
  assert.equal(url.searchParams.get('q'), 'korean');
  assert.equal(url.searchParams.get('category_ids'), '');
  assert.equal(url.searchParams.get('sort_by'), '');
  assert.equal(url.searchParams.get('from_videos'), '02');
  assert.equal(url.searchParams.get('from_albums'), '02');
  assert.equal(requests[1].headers['X-Requested-With'], 'XMLHttpRequest');
  await assert.rejects(() => source.home.listSection({ sectionId: 'nope' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
});

test('catalog exposes asian feeds and falls back to korean', async () => {
  const { host, requests } = createHost(router());
  const source = plugin(host);
  assert.deepEqual(await source.catalog.getCategories(), [
    { id: 'korean', label: '韓國' },
    { id: 'japanese', label: '日本' },
    { id: 'chinese', label: '中國' },
  ]);
  const page = await source.catalog.list({ categoryId: 'unknown' }, CTX());
  assert.equal(page.items.length, 2);
  assert.equal(new URL(requests[0].url).pathname, '/search/korean/');
});

test('search encodes keywords and treats empty results as valid', async () => {
  const { host, requests } = createHost(router());
  const source = plugin(host);
  const empty = await source.search.search({ query: '  ' }, CTX());
  assert.deepEqual(empty, { items: [], next: null });
  assert.equal(requests.length, 0);
  const spaced = await source.search.search({ query: 'korean webcam' }, CTX());
  assert.equal(spaced.items.length, 2);
  assert.equal(requests[0].url, BASE + '/search/korean+webcam/');
  const none = await source.search.search({ query: 'zzzzqqqqxyz' }, CTX());
  assert.deepEqual(none, { items: [], next: null });
  const paged = await source.search.search({ query: 'korean', cursor: '2' }, CTX());
  assert.deepEqual(paged.items.map(i => i.id), ['1162999/page-two-clip']);
  assert.equal(new URL(requests[2].url).searchParams.get('q'), 'korean');
});

test('challenge or broken pages raise UPSTREAM_CHANGED', async () => {
  const challenge = '<html><head><title>Just a moment...</title></head><body>cf</body></html>';
  const blocked = createHost(() => body(challenge));
  await assert.rejects(() => plugin(blocked.host).home.listSection({ sectionId: 'korean' }, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  const failed = createHost(() => body('error', 503));
  await assert.rejects(() => plugin(failed.host).home.getSections({}, CTX()), e => e.code === 'UPSTREAM_ERROR');
});

test('detail maps title, cover, description and tags', async () => {
  const { host, requests } = createHost(router());
  const source = plugin(host);
  const detail = await source.media.getDetail({ id: ID }, CTX());
  assert.equal(detail.id, ID);
  assert.equal(detail.title, 'Korean Webcam Solo');
  assert.equal(detail.type, 'movie');
  assert.deepEqual(detail.tags, ['Korean', 'Webcam']);
  assert.deepEqual(detail.cover, {
    url: 'https://cwb.cdntrex.com/contents/videos_screenshots/1162000/1162446/preview.jpg',
    headers: { Referer: BASE + '/' },
  });
  assert.deepEqual(detail.playlists, [{ id: 'main', label: '預設', episodes: [{ id: ID, index: 1, episodeNumber: 1, label: '播放', title: 'Korean Webcam Solo' }] }]);
  assert.equal(requests[0].url, BASE + '/videos/' + ID + '/');
});

test('detail rejects invalid ids and missing titles', async () => {
  const source = plugin(createHost(router()).host);
  await assert.rejects(() => source.media.getDetail({ id: 'abc' }, CTX()), e => e.code === 'NOT_FOUND');
  await assert.rejects(() => source.media.getDetail({ id: '1/UPPER' }, CTX()), e => e.code === 'NOT_FOUND');
  const noTitle = createHost(() => body(detailHtml({ title: '' })));
  await assert.rejects(() => plugin(noTitle.host).media.getDetail({ id: ID }, CTX()), e => e.code === 'NOT_FOUND');
  const gone = createHost(() => body('nope', 404));
  await assert.rejects(() => plugin(gone.host).media.getDetail({ id: ID }, CTX()), e => e.code === 'NOT_FOUND');
  const forbidden = createHost(() => body('403 Forbidden', 403));
  await assert.rejects(() => plugin(forbidden.host).media.getDetail({ id: ID }, CTX()), e => e.code === 'UPSTREAM_ERROR');
});

test('resolvePlayback extracts single-quoted video_url as progressive', async () => {
  const { host, requests } = createHost(router());
  const source = plugin(host);
  const res = await source.media.resolvePlayback({ mediaId: ID }, CTX());
  assert.equal(res.streams.length, 1);
  const stream = res.streams[0];
  assert.equal(stream.kind, 'media');
  assert.equal(stream.format, 'progressive');
  assert.equal(stream.label, '原畫');
  assert.equal(stream.url, VIDEO);
  assert.equal(stream.headers.Referer, BASE + '/');
  assert.ok(stream.headers['User-Agent'].includes('Mozilla/5.0'));
  assert.equal(requests[0].url, BASE + '/videos/' + ID + '/');
});

test('resolvePlayback rejects missing or unexpected media urls', async () => {
  const missing = createHost(() => body(detailHtml({ video: '' })));
  await assert.rejects(() => plugin(missing.host).media.resolvePlayback({ mediaId: ID }, CTX()), e => e.code === 'UNSUPPORTED');
  const doubleQuoted = createHost(() => body(detailHtml({ video: '' }).replace('</body>', '<script>video_url: "https://www.camwhoresbay.com/a.mp4"</script></body>')));
  await assert.rejects(() => plugin(doubleQuoted.host).media.resolvePlayback({ mediaId: ID }, CTX()), e => e.code === 'UNSUPPORTED');
  const notMp4 = createHost(() => body(detailHtml({ video: 'https://www.camwhoresbay.com/get_file/1/a/index.m3u8' })));
  await assert.rejects(() => plugin(notMp4.host).media.resolvePlayback({ mediaId: ID }, CTX()), e => e.code === 'UNSUPPORTED');
  const privateHost = createHost(() => body(detailHtml({ video: 'http://10.0.0.1/a.mp4' })));
  await assert.rejects(() => plugin(privateHost.host).media.resolvePlayback({ mediaId: ID }, CTX()), e => e.code === 'UNSUPPORTED');
  const source = plugin(createHost(router()).host);
  await assert.rejects(() => source.media.resolvePlayback({ mediaId: 'bad' }, CTX()), e => e.code === 'NOT_FOUND');
});

test('matchUrl recognises video pages', () => {
  const source = plugin(createHost(router()).host);
  assert.deepEqual(source.media.matchUrl({ url: BASE + '/videos/' + ID + '/' }), { mediaId: ID, episodeId: ID });
  assert.deepEqual(source.media.matchUrl({ url: 'https://camwhoresbay.com/videos/' + ID }), { mediaId: ID, episodeId: ID });
  assert.deepEqual(source.media.matchUrl({ url: BASE + '/videos/' + ID + '/?x=1' }), { mediaId: ID, episodeId: ID });
  assert.equal(source.media.matchUrl({ url: BASE + '/videos/1162446/' }), null);
  assert.equal(source.media.matchUrl({ url: 'https://evil.example/videos/' + ID + '/' }), null);
  assert.equal(source.media.matchUrl({ url: BASE + '/search/korean/' }), null);
});
