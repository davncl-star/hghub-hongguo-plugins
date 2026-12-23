import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/coder98/apple.js';
import { createHost, context } from './helpers.mjs';

const VOD = 132416;
const TOKEN = 'aGNweGZzT2thMDdITXFwcFBmVUhQK2JaTnpyS010VEs=';
const TOKEN2 = 'ZGJzTDdhUEFDaHowcjhyYzRFamhVNXo3b0FscnBudnM=';
const MEDIA = 'http://s1.xpgtv.netnb.suadio.store/m3u8';

const detail = {
  code: 200,
  data: {
    name: '冻土追击',
    pic: 'http://jpg.jsy666.xyz/file2/a.gif',
    content: '简介',
    urls: [
      { type: 1, key: '蓝光', url: TOKEN },
      { type: 1, key: '及时雨', url: 'http://ad.example/x.m3u8' },
      { type: 2, key: '02', url: TOKEN2 }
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
  assert.deepEqual(meta.linkDomains, ['su.haotv.site', 's1.xpgtv.netnb.suadio.store']);
});

test('detail reads episode tokens from androiddetail2', async () => {
  const { host, requests } = hostFor([[/androiddetail2\?vod_id=132416$/, () => body(detail)]]);
  const item = await plugin(host).media.getDetail({ id: String(VOD) }, context());
  assert.equal(requests[0].url, 'http://su.haotv.site/api.php/v3.vod/androiddetail2?vod_id=132416');
  assert.equal(item.title, '冻土追击');
  assert.equal(item.playlists[0].episodes.length, 2);
  assert.deepEqual(item.playlists[0].episodes.map(e => e.id), [TOKEN, TOKEN2]);
});

test('detail reports an upstream change when no episode is usable', async () => {
  const { host } = hostFor([[/androiddetail2\?/, () => body({ code: 200, data: { name: 'x', urls: [] } })]]);
  await assert.rejects(plugin(host).media.getDetail({ id: '1' }, context()), error => error.code === 'UPSTREAM_CHANGED');
});

test('playback keeps an absolute upstream URL', async () => {
  const { host } = hostFor([]);
  const url = 'http://cdn.example/x.m3u8';
  const result = await plugin(host).media.resolvePlayback({ episodeId: url }, context());
  assert.equal(result.streams.length, 1);
  assert.equal(result.streams[0].url, url);
  assert.equal(result.streams[0].format, 'hls');
});

test('playback builds the media URL from a bare token', async () => {
  const { host } = hostFor([]);
  const result = await plugin(host).media.resolvePlayback({ episodeId: TOKEN }, context());
  assert.equal(result.streams[0].url, MEDIA + '/' + TOKEN + '.m3u8');
});

test('playback rejects an unsupported yangshipin episode', async () => {
  const { host } = hostFor([]);
  await assert.rejects(plugin(host).media.resolvePlayback({ episodeId: 'JBN_abc123' }, context()), error => error.code === 'UPSTREAM_CHANGED');
});

test('playback rejects a token with unexpected characters', async () => {
  const { host } = hostFor([]);
  await assert.rejects(plugin(host).media.resolvePlayback({ episodeId: '../secret' }, context()), error => error.code === 'UPSTREAM_CHANGED');
});

test('playback requires an episode id', async () => {
  const { host } = hostFor([]);
  await assert.rejects(plugin(host).media.resolvePlayback({}, context()), error => error.code === 'INVALID_ARGUMENT');
});
