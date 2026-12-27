import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/sinparty.js';
import { createHost, context } from './helpers.mjs';

const CTX = () => context();
const body = (data, status = 200) => ({ data, status, headers: {} });
const API = 'https://api.sinparty.com/v2/web/live-cams/web-rtc';
const ID1 = 'user67ec3a8da1d3a';
const ID2 = 'user69746c6e1b380';
const THUMB = 'https://preview.streamparty.online/uJG2YtTunbMa93yf5023986285965550.webp';
const PLAY = 'https://edge-cdn2.streamparty.online/LiveApp/streams/user67ec3a8da1d3a/uJG2YtTunbMa93yf5023986285965550_adaptive.m3u8';

function row(over = {}) {
  return {
    model_id: 1, slug: 'ourjourneyxoxo', user_id: 1234, model_hash: 'model67ec3a8db2357',
    creator_user_hash: ID1, title: 'Our Journey', live_url: '/ourjourneyxoxo',
    poster_set_template: '', country: 'ZA', viewers: 222, type: 'public', live_status: true,
    is_vip: false, thumbnail_url: THUMB, playback_url: PLAY,
    ...over,
  };
}

function detail(over = {}) {
  return {
    id: 1, user_id: 1234, user_hash: ID1, stream_id: 'x', prices: [],
    type: 'public', isLive: true, playback_url: PLAY, thumbnail_url: THUMB,
    snapshot: THUMB, viewers: 222, live_url: '/ourjourneyxoxo',
    ...over,
  };
}

function handler(over = {}) {
  return (request) => {
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.hostname !== 'api.sinparty.com' || !url.pathname.startsWith('/v2/web/live-cams/web-rtc')) {
      return body('', 404);
    }
    const suffix = url.pathname.slice('/v2/web/live-cams/web-rtc'.length);
    if (suffix === '') {
      if (over.list) return over.list(request, url);
      return body({ status: 'Success', data: { total: 1346, items: [row()] } });
    }
    if (suffix.startsWith('/user')) {
      const id = decodeURIComponent(suffix.slice(1));
      if (over.detail) return over.detail(request, id);
      if (id === ID1) return body({ status: 'Success', data: detail() });
      if (id === ID2) return body({ status: 'Success', data: detail({ user_hash: ID2, playback_url: '' }) });
      return body('', 404);
    }
    return body('', 404);
  };
}

test('meta declares identity, version and domains', () => {
  assert.equal(meta.id, 'zhenguojian.sinparty');
  assert.equal(meta.name, 'SinParty');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.equal(meta.kind, 'source');
  assert.ok(meta.linkDomains.includes('sinparty.com'));
});

test('groups expose the popular feed', async () => {
  const source = plugin(createHost(handler()).host).live;
  assert.deepEqual(await source.getGroups({}, CTX()), [{ id: 'popular', label: '熱門' }]);
});

test('list requests the legacy shape with per_page and verifies candidates in batches', async () => {
  const rows = [
    row(),
    row({ creator_user_hash: ID2, slug: 'second', title: '' }),
    row({ creator_user_hash: 'user1234567890abcdef', slug: 'third' }),
    row({ creator_user_hash: 'useraaaaaaaaaaaaaaaa', slug: 'fourth' }),
    row({ creator_user_hash: 'userbbbbbbbbbbbbbbbb', slug: 'fifth' }),
    row({ creator_user_hash: 'usercccccccccccccccc', slug: 'sixth', type: 'private' }),
    row({ creator_user_hash: 'userdddddddddddddddd', slug: 'seventh', live_status: false }),
    row({ creator_user_hash: 'usereeeeeeeeeeeeeeee', slug: 'eighth', thumbnail_url: '' }),
    { PerformerId: 143607979, Nickname: 'NewShape', LiveStatus: 'live', type: 'public', Thumbnail: THUMB },
  ];
  rows.push(...Array.from({ length: 11 }, (_, i) => row({ creator_user_hash: 'user' + (0x10000000 + i).toString(16).padStart(8, '0'), slug: 'extra' + i, type: 'private' })));
  const rooms = {
    'user1234567890abcdef': body({ status: 'Success', data: detail({ user_hash: 'user1234567890abcdef', playback_url: PLAY }) }),
    'useraaaaaaaaaaaaaaaa': body({ status: 'Success', data: detail({ user_hash: 'userbbbbbbbbbbbbbbbb', playback_url: PLAY }) }),
    'userbbbbbbbbbbbbbbbb': body('', 404),
    'usercccccccccccccccc': body({ status: 'Success', data: detail({ user_hash: 'usercccccccccccccccc', isLive: false }) }),
  };
  const { host, requests } = createHost(handler({
    list: () => body({ status: 'Success', data: { total: 30, items: rows } }),
    detail: (_request, id) => {
      if (id === ID1) return body({ status: 'Success', data: detail() });
      if (id === ID2) return body({ status: 'Success', data: detail({ user_hash: ID2, playback_url: PLAY }) });
      return rooms[id] || body('', 404);
    },
  }));
  const page = await plugin(host).live.listChannels({}, CTX());
  assert.equal(requests[0].url, API + '?page=1&per_page=20');
  assert.equal(requests[0].headers.Referer, 'https://sinparty.com/');
  assert.equal(requests[0].headers.Origin, 'https://sinparty.com');
  assert.equal(requests.length, 1 + 5);
  assert.deepEqual(page.items.map(item => item.id), [ID1, ID2, 'user1234567890abcdef']);
  assert.deepEqual(page.items[0], {
    id: ID1, name: 'Our Journey', groupId: 'popular',
    logo: { url: THUMB, headers: { Referer: 'https://sinparty.com/' } },
  });
  assert.equal(page.items[1].name, 'second');
  assert.equal(page.next, '2');
});

test('verification drops rooms that are offline, mismatched or lack a playback URL', async () => {
  const rows = [row({ creator_user_hash: ID2, slug: 'second' })];
  const { host } = createHost(handler({ list: () => body({ status: 'Success', data: { total: 1, items: rows } }) }));
  const page = await plugin(host).live.listChannels({}, CTX());
  assert.deepEqual(page, { items: [], next: null });
  const noUrl = createHost(handler({ list: () => body({ status: 'Success', data: { total: 1, items: rows } }), detail: () => body({ status: 'Success', data: detail({ user_hash: ID2, playback_url: '' }) }) }));
  assert.deepEqual((await plugin(noUrl.host).live.listChannels({}, CTX())).items, []);
});

test('pagination uses the page cursor and the reported total', async () => {
  const rows = Array.from({ length: 20 }, (_, i) => row({ creator_user_hash: 'user' + (10000000 + i).toString(16).padStart(8, '0'), slug: 'u' + i }));
  const requests = [];
  const { host } = createHost(handler({
    list: (request, url) => {
      requests.push(url);
      return body({ status: 'Success', data: { total: 40, items: rows } });
    },
    detail: (_request, id) => body({ status: 'Success', data: detail({ user_hash: id }) }),
  }));
  const source = plugin(host).live;
  const page2 = await source.listChannels({ cursor: '2' }, CTX());
  assert.equal(requests[0].searchParams.get('page'), '2');
  assert.equal(requests[0].searchParams.get('per_page'), '20');
  assert.equal(page2.items.length, 20);
  assert.equal(page2.next, null);
  const page1 = await source.listChannels({}, CTX());
  assert.equal(page1.next, '2');
});

test('list rejects bad parameters, upstream errors and malformed responses', async () => {
  const source = (list) => plugin(createHost(handler({ list })).host).live;
  await assert.rejects(plugin(createHost(handler()).host).live.listChannels({ groupId: 'other' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
  await assert.rejects(plugin(createHost(handler()).host).live.listChannels({ cursor: '0' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
  await assert.rejects(source(() => body({ status: 'Success', data: { total: 1, items: {} } })).listChannels({}, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  await assert.rejects(source(() => body({ status: 'Success', data: {} })).listChannels({}, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  await assert.rejects(source(() => body({ status: 'Error' })).listChannels({}, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  await assert.rejects(source(() => body('not json')).listChannels({}, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  await assert.rejects(source(() => body('', 500)).listChannels({}, CTX()), e => e.code === 'UPSTREAM_ERROR');
});

test('resolve reads the room detail and returns HLS with referer', async () => {
  const { host, requests } = createHost(handler());
  const result = await plugin(host).live.resolve({ channelId: ID1, codecs: ['h264'], reason: 'refresh' }, CTX());
  assert.equal(requests[0].url, API + '/' + ID1);
  assert.deepEqual(result, {
    streams: [{
      url: PLAY,
      kind: 'media', format: 'hls', live: true, label: '直播',
      headers: { Referer: 'https://sinparty.com/' },
    }],
  });
});

test('resolve rejects invalid ids, missing rooms and unavailable streams', async () => {
  const source = (detailHandler) => plugin(createHost(handler({ detail: detailHandler })).host).live;
  for (const id of ['', 'user123', 'userXYZ12345678', 'user12345678901g']) {
    await assert.rejects(source(() => body({ status: 'Success', data: detail() })).resolve({ channelId: id }, CTX()), e => e.code === 'INVALID_ARGUMENT');
  }
  await assert.rejects(plugin(createHost(handler()).host).live.resolve({ channelId: 'user1234567890abcdef' }, CTX()), e => e.code === 'NOT_FOUND');
  await assert.rejects(source(() => body({ status: 'Success', data: detail({ user_hash: 'user1234567890abcdef' }) })).resolve({ channelId: ID1 }, CTX()), e => e.code === 'NOT_FOUND');
  await assert.rejects(source(() => body({ status: 'Success', data: detail({ isLive: false }) })).resolve({ channelId: ID1 }, CTX()), e => e.code === 'NOT_FOUND');
  await assert.rejects(source(() => body({ status: 'Success', data: detail({ type: 'private' }) })).resolve({ channelId: ID1 }, CTX()), e => e.code === 'NOT_FOUND');
  await assert.rejects(source(() => body({ status: 'Success', data: detail({ playback_url: '' }) })).resolve({ channelId: ID1 }, CTX()), e => e.code === 'CONTENT_LOCKED');
  await assert.rejects(source(() => body({ status: 'Success', data: detail({ playback_url: 'javascript:alert(1)' }) })).resolve({ channelId: ID1 }, CTX()), e => e.code === 'CONTENT_LOCKED');
  await assert.rejects(source(() => body({ status: 'Success' })).resolve({ channelId: ID1 }, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  await assert.rejects(source(() => body('not json')).resolve({ channelId: ID1 }, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  await assert.rejects(source(() => body('', 503)).resolve({ channelId: ID1 }, CTX()), e => e.code === 'UPSTREAM_ERROR');
});

test('aborted requests are cancelled before network access', async () => {
  const { host, requests } = createHost(handler());
  const controller = new AbortController();
  controller.abort();
  const source = plugin(host).live;
  await assert.rejects(source.listChannels({}, context(controller.signal)), e => e.code === 'CANCELLED');
  await assert.rejects(source.resolve({ channelId: ID1 }, context(controller.signal)), e => e.code === 'CANCELLED');
  assert.equal(requests.length, 0);
});