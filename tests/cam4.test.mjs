import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/cam4.js';
import { createHost, context } from './helpers.mjs';

const CTX = () => context();
const body = (data, status = 200) => ({ data, status, headers: {} });
const USER = 'DevinKubasch';
const POSTER = 'https://snapshots.xcdnpro.com/thumbnails/DevinKubasch?s=abc123';

function row(over = {}) {
  return {
    id: 1, username: USER, showType: 'PUBLIC_SHOW', viewers: 78,
    preview: { src: 'https://stackvaults-hls.xcdnpro.com/x.m3u8', poster: POSTER },
    ...over,
  };
}

function graph(over = {}) {
  return { data: { broadcasts: { total: 25, items: [row()], ...over } } };
}

function handler(over = {}) {
  return (request) => {
    const url = new URL(request.url);
    if (request.method === 'POST' && url.pathname === '/graph') {
      if (over.graph) return over.graph(request, JSON.parse(request.body));
      return body(graph());
    }
    if (request.method === 'GET' && url.pathname === `/rest/v1.0/profile/${encodeURIComponent(USER)}/streamInfo`) {
      if (over.stream) return over.stream(request);
      return body({ cdnURL: 'https://stackvaults-hls.xcdnpro.com/2055/hls/index.m3u8' });
    }
    if (request.method === 'GET' && url.pathname === '/rest/v1.0/profile/edgeOnly/streamInfo') {
      return body({ edgeURL: 'https://edge.example.com/live/edgeOnly/playlist.m3u8' });
    }
    return body('', 404);
  };
}

test('meta declares identity, version and domains', () => {
  assert.equal(meta.id, 'zhenguojian.cam4');
  assert.equal(meta.name, 'CAM4');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.equal(meta.kind, 'source');
  assert.ok(meta.linkDomains.includes('cam4.com'));
});

test('groups cover the upstream gender filter', async () => {
  const source = plugin(createHost(handler()).host);
  assert.deepEqual(await source.live.getGroups({}, CTX()), [
    { id: 'female', label: '女主播' },
    { id: 'male', label: '男主播' },
    { id: 'transgender', label: '跨性別' },
    { id: 'couple', label: '情侶' },
  ]);
});

test('lists trending channels for the default female group', async () => {
  const items = [
    row(),
    row({ id: 2, username: 'PrivateShow', showType: 'PRIVATE_SHOW' }),
    row({ id: 3, username: 'bad-name', showType: 'PUBLIC_SHOW' }),
    row({ id: 4, username: 'NoPoster', preview: { src: '', poster: '' } }),
  ];
  const { host, requests } = createHost(handler({ graph: () => body(graph({ items, total: 627 })) }));
  const page = await plugin(host).live.listChannels({}, CTX());
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].url, 'https://www.cam4.com/graph');
  const payload = JSON.parse(requests[0].body);
  assert.equal(payload.readOnly, true);
  assert.ok(payload.query.includes('broadcasts(input: $input)'));
  assert.deepEqual(payload.variables.input, {
    cursor: { first: 20, offset: 0 }, filters: [], gender: 'female', orderBy: 'trending',
  });
  assert.equal(requests[0].headers['Content-Type'], 'application/json');
  assert.deepEqual(page.items, [
    {
      id: USER, name: USER, groupId: 'female',
      logo: { url: POSTER, headers: { Referer: 'https://www.cam4.com/' } },
    },
    { id: 'NoPoster', name: 'NoPoster', groupId: 'female' },
  ]);
  assert.equal(page.next, '2');
});

test('paginates with offset and chosen gender, stopping at the total', async () => {
  const { host, requests } = createHost(handler({ graph: () => body(graph({ total: 25 })) }));
  const source = plugin(host);
  const page2 = await source.live.listChannels({ groupId: 'male', cursor: '2' }, CTX());
  assert.equal(page2.items[0].groupId, 'male');
  assert.equal(page2.next, null);
  const input = JSON.parse(requests[0].body).variables.input;
  assert.equal(input.gender, 'male');
  assert.equal(input.cursor.offset, 20);
  const page1 = await source.live.listChannels({ groupId: 'couple' }, CTX());
  assert.equal(page1.next, '2');
});

test('rejects unknown groups, bad cursors and malformed responses', async () => {
  const { host } = createHost(handler());
  const source = plugin(host);
  await assert.rejects(source.live.listChannels({ groupId: 'other' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
  await assert.rejects(source.live.listChannels({ cursor: 'abc' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
  const changed = createHost(handler({ graph: () => body({ data: { broadcasts: { total: 1 } } }) }));
  await assert.rejects(plugin(changed.host).live.listChannels({}, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  const failed = createHost(handler({ graph: () => body('', 503) }));
  await assert.rejects(plugin(failed.host).live.listChannels({}, CTX()), e => e.code === 'UPSTREAM_ERROR');
  const invalidJson = createHost(handler({ graph: () => body('not json') }));
  await assert.rejects(plugin(invalidJson.host).live.listChannels({}, CTX()), e => e.code === 'UPSTREAM_CHANGED');
});

test('resolves streamInfo cdnURL with referer', async () => {
  const { host, requests } = createHost(handler());
  const result = await plugin(host).live.resolve({ channelId: USER, codecs: ['h264'], reason: 'refresh' }, CTX());
  assert.equal(requests[0].url, 'https://www.cam4.com/rest/v1.0/profile/DevinKubasch/streamInfo');
  assert.deepEqual(result, {
    streams: [{
      url: 'https://stackvaults-hls.xcdnpro.com/2055/hls/index.m3u8',
      kind: 'media', format: 'hls', live: true, label: '直播',
      headers: { Referer: 'https://www.cam4.com/' },
    }],
  });
});

test('resolve falls back to edgeURL and URL-encodes the id', async () => {
  const { host, requests } = createHost(handler());
  const source = plugin(host);
  const result = await source.live.resolve({ channelId: 'edgeOnly' }, CTX());
  assert.equal(result.streams[0].url, 'https://edge.example.com/live/edgeOnly/playlist.m3u8');
  await source.live.resolve({ channelId: USER }, CTX());
  assert.equal(requests[1].url, 'https://www.cam4.com/rest/v1.0/profile/DevinKubasch/streamInfo');
});

test('resolve rejects unknown, offline and malformed rooms', async () => {
  const missing = createHost(handler());
  await assert.rejects(plugin(missing.host).live.resolve({ channelId: 'Nobody' }, CTX()), e => e.code === 'NOT_FOUND');
  const offline = createHost(handler({ stream: () => body({ canUseCDN: false }) }));
  await assert.rejects(plugin(offline.host).live.resolve({ channelId: USER }, CTX()), e => e.code === 'CONTENT_LOCKED');
  const badUrl = createHost(handler({ stream: () => body({ cdnURL: 'javascript:alert(1)' }) }));
  await assert.rejects(plugin(badUrl.host).live.resolve({ channelId: USER }, CTX()), e => e.code === 'CONTENT_LOCKED');
  const failed = createHost(handler({ stream: () => body('', 500) }));
  await assert.rejects(plugin(failed.host).live.resolve({ channelId: USER }, CTX()), e => e.code === 'UPSTREAM_ERROR');
  const badJson = createHost(handler({ stream: () => body('<html>') }));
  await assert.rejects(plugin(badJson.host).live.resolve({ channelId: USER }, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  const { host } = createHost(handler());
  await assert.rejects(plugin(host).live.resolve({ channelId: 'bad name!' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
});

test('aborted requests are cancelled before network access', async () => {
  const { host, requests } = createHost(handler());
  const controller = new AbortController();
  controller.abort();
  const source = plugin(host);
  await assert.rejects(source.live.listChannels({}, context(controller.signal)), e => e.code === 'CANCELLED');
  await assert.rejects(source.live.resolve({ channelId: USER }, context(controller.signal)), e => e.code === 'CANCELLED');
  assert.equal(requests.length, 0);
});
