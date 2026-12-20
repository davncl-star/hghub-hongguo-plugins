import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/tikporn.js';
import { createHost, context } from './helpers.mjs';

const video = (id, title, poster) => ({
  id: Number(id), metadata: { title, description: title + ' description', duration: 'PT17S' },
  poster, duration: 17, tags: [{ name: 'Brunette' }, { name: 'Nude' }], action: { name: 'Striptease' },
  source: { src: 'https://video-cdn.tik.porn/v/' + id + '/clip.mp4', type: 'video/mp4' },
  sources: [
    { src: 'https://video-cdn.tik.porn/v/' + id + '/master.m3u8', type: 'application/x-mpegURL' },
    { src: 'https://video-cdn.tik.porn/v/' + id + '/master.mpd', type: 'application/dash+xml' },
    { src: 'https://video-cdn.tik.porn/v/' + id + '/clip.mp4', type: 'video/mp4' }
  ]
});
const nextData = props => '<html><script id="__NEXT_DATA__" type="application/json">' + JSON.stringify({ props: { pageProps: props } }) + '</script></html>';
const homeProps = {
  videos: { data: [video('1565572', 'First Clip', 'https://image-cdn.tik.porn/poster-1.jpg')] },
  initialRelatedVideos: { data: [video('1565500', 'Second Clip', 'https://image-cdn.tik.porn/poster-2.jpg'), video('1565572', 'First Clip', 'https://image-cdn.tik.porn/poster-1.jpg')] }
};
const detailProps = id => ({ pageType: 'video', firstVideo: video(id, 'First Clip', 'https://image-cdn.tik.porn/poster-1.jpg') });
const searchProps = { initialVideoResults: { data: [video('1565572', 'First Clip', 'https://image-cdn.tik.porn/poster-1.jpg')], pagination: { page: 1, hasMore: true, totalItems: 62, totalPages: 2 } } };

function hostFor(routes, options) {
  return createHost(request => {
    for (const [pattern, handler] of routes) if (pattern.test(request.url)) return handler(new URL(request.url), request);
    throw new Error('Unexpected upstream: ' + request.url);
  }, options);
}
const page = body => ({ data: body, status: 200, headers: {} });

test('meta declares stable identity and domains', () => {
  assert.equal(meta.id, 'zhenguojian.tikporn');
  assert.equal(meta.version, '0.6.22');
  assert.deepEqual(meta.linkDomains, ['tik.porn', 'www.tik.porn']);
});

test('home reads Next data cards and deduplicates', async () => {
  const { host, requests } = hostFor([[/^https:\/\/tik\.porn\/$/, () => page(nextData(homeProps))]]);
  const source = plugin(host);
  const result = await source.home.getSections({}, context());
  assert.equal(requests[0].url, 'https://tik.porn/');
  assert.deepEqual(result.items[0].items.map(item => item.id), ['1565572', '1565500']);
  assert.equal(result.items[0].imageAspect, 'portrait');
  assert.match(result.items[0].items[0].cover.url, /poster-1\.jpg$/);
});

test('home paginates related videos with a cursor', async () => {
  const related = { initialRelatedVideos: { data: [video('1565400', 'Third Clip', 'https://image-cdn.tik.porn/poster-3.jpg')] } };
  const { host, requests } = hostFor([
    [/^https:\/\/tik\.porn\/video\/1565500$/, () => page(nextData(related))],
    [/^https:\/\/tik\.porn\/$/, () => page(nextData(homeProps))]
  ]);
  const source = plugin(host);
  const first = await source.home.listSection({ sectionId: 'recommend' }, context());
  assert.deepEqual(JSON.parse(first.next), { ids: ['1565572', '1565500'], next: '1565500' });
  const second = await source.home.listSection({ sectionId: 'recommend', cursor: first.next }, context());
  assert.equal(requests[1].url, 'https://tik.porn/video/1565500');
  assert.deepEqual(second.items.map(item => item.id), ['1565400']);
});

test('home rejects a malformed cursor', async () => {
  const { host } = hostFor([[/^https:\/\/tik\.porn\/$/, () => page(nextData(homeProps))]]);
  const source = plugin(host);
  await assert.rejects(source.home.listSection({ sectionId: 'recommend', cursor: '{"ids":["x"],"next":"x"}' }, context()), error => error.code === 'INVALID_ARGUMENT');
});

test('search uses the s parameter and maps pagination', async () => {
  const { host, requests } = hostFor([[/^https:\/\/tik\.porn\/\?s=Test%20Clip$/, () => page(nextData(searchProps))]]);
  const source = plugin(host);
  const result = await source.search.search({ query: 'Test Clip' }, context());
  assert.equal(requests[0].url, 'https://tik.porn/?s=Test%20Clip');
  assert.equal(result.items.length, 1);
  assert.deepEqual(JSON.parse(result.next), { page: 2 });
  assert.equal(result.total, 62);
});

test('detail maps title, cover, duration and tags', async () => {
  const { host, requests } = hostFor([[/^https:\/\/tik\.porn\/video\/1565572$/, () => page(nextData(detailProps('1565572')))]]);
  const source = plugin(host);
  const detail = await source.media.getDetail({ id: '1565572' }, context());
  assert.equal(requests[0].url, 'https://tik.porn/video/1565572');
  assert.equal(detail.title, 'First Clip');
  assert.equal(detail.duration, 17);
  assert.deepEqual(detail.tags, ['Striptease', 'Brunette', 'Nude']);
  assert.match(detail.cover.url, /poster-1\.jpg$/);
});

test('detail rejects a mismatched video id', async () => {
  const { host } = hostFor([[/^https:\/\/tik\.porn\/video\/1565572$/, () => page(nextData(detailProps('1565500')))]]);
  const source = plugin(host);
  await assert.rejects(source.media.getDetail({ id: '1565572' }, context()), error => error.code === 'NOT_FOUND');
});

test('playback prefers HLS and skips DASH', async () => {
  const { host } = hostFor([[/^https:\/\/tik\.porn\/video\/1565572$/, () => page(nextData(detailProps('1565572')))]]);
  const source = plugin(host);
  const result = await source.media.resolvePlayback({ episodeId: '1565572' }, context());
  assert.deepEqual(result.streams.map(stream => stream.format), ['hls', 'mp4']);
  assert.equal(result.streams[0].preferred, true);
  assert.equal(result.streams[0].headers.Referer, 'https://tik.porn/');
});

test('matchUrl accepts video links only', () => {
  const source = plugin(hostFor([]).host);
  assert.deepEqual(source.media.matchUrl({ url: 'https://tik.porn/video/1565572' }), { mediaId: '1565572' });
  assert.equal(source.media.matchUrl({ url: 'https://tik.porn/action/striptease.ijif' }), null);
  assert.equal(source.media.matchUrl({ url: 'https://example.com/video/1565572' }), null);
});
