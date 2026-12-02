import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/hongguo.js';
import { createHost, context } from './helpers.mjs';

const drama = { series_id_str: '1001', series_title: '測試短劇', series_cover: 'https://img.example/cover.jpg', series_intro: '一部測試短劇', episode_cnt: '2', category_name: '都市', series_status: '1' };
const detail = { series_id: '1001', series_name: '測試短劇', series_intro: '一部測試短劇', episode_cnt: 2, vid_list: ['v1_first', 'v1_second'] };
const identity = { 'identity.v1': { deviceId: '1234567890123456789', installId: '9876543210987654321' }, 'playbackIdentity.v1': { device_id: '1234567890123456789', iid: '9876543210987654321', cdid: '00000000-0000-4000-8000-000000000000' } };

function routerHtml(key, value) { return '<script>window._ROUTER_DATA = ' + JSON.stringify({ loaderData: { [key]: value } }) + ';</script>'; }

test('meta and categories match the HPP contract', () => {
  assert.equal(meta.id, 'zhenguojian.hongguo');
  assert.equal(meta.protocol, 1);
  const { host } = createHost(() => { throw new Error('no I/O expected'); });
  assert.deepEqual(plugin(host).catalog.getCategories().map(item => item.id), ['short_play', 'comic_series', 'ai_series']);
});

test('catalog uses the current web category route and durable page cursor', async () => {
  const html = routerHtml('category_$', { isSuccess: true, recommendList: [drama], pagination: { totalPages: 3 } });
  const { host, requests } = createHost(() => ({ data: html }));
  const source = plugin(host);
  const first = await source.catalog.list({ categoryId: 'short_play' }, context());
  assert.equal(first.items[0].id, 'hongguo:1001');
  assert.equal(JSON.parse(first.next).page, 2);
  const second = await source.catalog.list({ categoryId: 'short_play', cursor: first.next }, context());
  assert.match(requests[1].url, /page=2/);
  assert.equal(second.items[0].title, '測試短劇');
});

test('search survives a missing web router block by using suggestions', async () => {
  const { host } = createHost(request => {
    if (request.url.includes('/search/')) return { data: '<html>dynamic shell</html>' };
    if (request.url.includes('/incent_resource/suggestion')) return { data: { suggest_list: [{ word_type: 'short_play_name', name: '測試短劇', video_data: drama }] } };
    throw new Error('Unexpected URL');
  });
  const result = await plugin(host).search.search({ query: '測試' }, context());
  assert.equal(result.items[0].id, 'hongguo:1001');
});

test('detail accepts current opaque video IDs when App detail is unavailable', async () => {
  globalThis.__hghubHongguoSigner = undefined;
  const html = routerHtml('detail_page', { seriesDetail: detail });
  const { host } = createHost(() => ({ data: html }));
  const result = await plugin(host).media.getDetail({ id: 'hongguo:1001' }, context());
  assert.deepEqual(result.playlists[0].episodes.map(item => item.id), ['hongguo:1001:v1_first', 'hongguo:1001:v1_second']);
});

test('bundled playback adapter maps a standard media candidate', async () => {
  globalThis.__hghubHongguoSigner = { app: { fetchAppPlayUrl: async () => ({ url: 'https://v.qznovelvod.com/video.mp4', quality: '1080p', height: 1080, referer: 'https://novelquickapp.com/', userAgent: 'test-agent', expiresAt: 2000000000000 }) } };
  const { host } = createHost(() => { throw new Error('network must not run'); });
  const result = await plugin(host).media.resolvePlayback({ episodeId: 'hongguo:1001:2001', reason: 'play' }, context());
  assert.equal(result.streams[0].url, 'https://v.qznovelvod.com/video.mp4');
  assert.equal(result.streams[0].expiresAt, 2000000000000);
});

test('CENC playback returns host decryption metadata', async () => {
  globalThis.__hghubHongguoSigner = { app: { fetchAppPlayUrl: async () => ({ url: 'https://v.qznovelvod.com/encrypted.mp4', contentKey: '00112233445566778899aabbccddeeff', variants: [{ url: 'https://v.qznovelvod.com/encrypted.mp4', contentKey: '00112233445566778899aabbccddeeff' }] }) } };
  const { host } = createHost(() => { throw new Error('network must not run'); });
  const result = await plugin(host).media.resolvePlayback({ episodeId: 'hongguo:1001:2001', reason: 'play' }, context());
  assert.deepEqual(result.streams[0].decryption, { scheme: 'cenc', key: '00112233445566778899aabbccddeeff' });
});

test('cancelled calls stop before network access', async () => {
  const { host, requests } = createHost(() => { throw new Error('network must not run'); });
  const controller = new AbortController(); controller.abort();
  await assert.rejects(() => plugin(host).media.getDetail({ id: 'hongguo:1001' }, context(controller.signal)), error => error.code === 'CANCELLED');
  assert.equal(requests.length, 0);
});

test('matchUrl accepts numeric and opaque player IDs', () => {
  const { host } = createHost(() => ({}));
  const source = plugin(host);
  assert.deepEqual(source.media.matchUrl({ url: 'https://hongguoduanju.com/detail?series_id=1001' }), { mediaId: 'hongguo:1001' });
  assert.deepEqual(source.media.matchUrl({ url: 'https://hongguoduanju.com/player/1001/v1_first' }), { mediaId: 'hongguo:1001', episodeId: 'hongguo:1001:v1_first' });
  assert.equal(source.media.matchUrl({ url: 'https://example.com/player/1001/v1_first' }), null);
});
