import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/coder98/apple.js';
import { createHost, context } from './helpers.mjs';

const VOD = 132416;
const REAL = 'http://tipu.xjqxz.top/m3u8/UmhrQ3FjNGR0SlkxclZzZmNOTi9uWno3b0FscnBudnM=.m3u8';
const REAL2 = 'http://tipu.xjqxz.top/m3u8/ZGJzTDdhUEFDaHowcjhyYzRFamhVNXo3b0FscnBudnM=.m3u8';

const detail = {
  code: 200,
  data: {
    name: '冻土追击',
    pic: 'http://jpg.jsy666.xyz/file2/a.gif',
    content: '简介',
    urls: [
      { type: 1, key: '蓝光', url: REAL },
      { type: 1, key: '及时雨', url: 'http://ad.example/x.m3u8' },
      { type: 2, key: '02', url: REAL2 }
    ]
  }
};

function hostFor(routes) {
  const created = createHost(request => {
    for (const [pattern, handler] of routes) if (pattern.test(request.url)) return handler(new URL(request.url), request);
    throw new Error('Unexpected upstream: ' + request.url);
  });
  const fetch = created.host.http.fetch;
  created.host.http.fetch = async request => {
    const response = await fetch(request);
    if (request.responseType === 'json' && typeof response.data === 'string') response.data = JSON.parse(response.data);
    return response;
  };
  return created;
}
const body = data => ({ data, status: 200, headers: {} });

test('meta declares stable identity and domains', () => {
  assert.equal(meta.id, 'zhenguojian.apple');
  assert.deepEqual(meta.linkDomains, ['c.xpgtv.net', 'item.xpgcom.com']);
});

test('detail reads the full play URLs from androiddetail', async () => {
  const { host, requests } = hostFor([[/androiddetail\?vod_id=132416$/, () => body(detail)]]);
  const item = await plugin(host).media.getDetail({ id: String(VOD) }, context());
  assert.equal(requests[0].url, 'http://c.xpgtv.net/api.php/v3.vod/androiddetail?vod_id=132416');
  assert.equal(item.title, '冻土追击');
  assert.equal(item.playlists[0].episodes.length, 2);
  assert.deepEqual(item.playlists[0].episodes.map(e => e.id), [REAL, REAL2]);
});

test('detail reports an upstream change when no episode is usable', async () => {
  const { host } = hostFor([[/androiddetail\?/, () => body({ code: 200, data: { name: 'x', urls: [] } })]]);
  await assert.rejects(plugin(host).media.getDetail({ id: '1' }, context()), error => error.code === 'UPSTREAM_CHANGED');
});

test('playback uses the upstream URL as the HLS stream', async () => {
  const { host } = hostFor([]);
  const result = await plugin(host).media.resolvePlayback({ episodeId: REAL }, context());
  assert.equal(result.streams.length, 1);
  assert.equal(result.streams[0].url, REAL);
  assert.equal(result.streams[0].format, 'hls');
});

test('playback rejects a bare token instead of building a guessed URL', async () => {
  const { host } = hostFor([]);
  await assert.rejects(plugin(host).media.resolvePlayback({ episodeId: 'UmhrQ3FjNGR0SlkxclZzZmNOTi9uWno3b0FscnBudnM=' }, context()), error => error.code === 'UPSTREAM_CHANGED');
});

test('playback requires an episode id', async () => {
  const { host } = hostFor([]);
  await assert.rejects(plugin(host).media.resolvePlayback({}, context()), error => error.code === 'INVALID_ARGUMENT');
});
