import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/stripchat_asia.js';
import { createHost, context } from './helpers.mjs';

const ID = '197467228';
const HLS = 'https://edge-hls.doppiocdn.media/hls/197467228/master/197467228_240p.m3u8';
const CTX = () => context();
const body = (data, status = 200) => ({ data, status, headers: {} });

function row(over = {}) {
  return {
    id: Number(ID), username: 'winter11', status: 'public', isLive: true, broadcastGender: 'female', country: 'cn',
    streamName: ID, hlsPlaylist: HLS, previewUrlThumbSmall: 'https://static-proxy.strpst.com/winter11.jpg?t=123',
    ...over,
  };
}

function roomData(over = {}) {
  return {
    user: { tags: ['chinese'], user: { id: ID, username: 'winter11', status: 'public', isLive: true, broadcastGender: 'female', country: 'us', streamName: '197467228' } },
    cam: { streamName: '197467228', isCamAvailable: true },
    ...over,
  };
}

function handler(over = {}) {
  return (request) => {
    const url = new URL(request.url);
    if (url.pathname === '/api/front/models') {
      const tag = JSON.parse(url.searchParams.get('filterGroupTags'))[0][0];
      if (over.models) return over.models(tag, url, request);
      if (tag === 'tagLanguageChinese') return body({ models: [row()], totalCount: 1 });
      return body({ models: [], totalCount: 0 });
    }
    if (url.pathname === '/api/front/v2/models/197467228/cam') {
      if (over.room) return over.room(request);
      return body(roomData());
    }
    if (url.pathname === '/api/front/v3/config/static') {
      if (over.config) return over.config(request);
      return body({ fallbackDomains: ['doppiocdn.org', 'sample-cdn.net', 'bad domain'], other: true });
    }
    return body('', 404);
  };
}

test('meta declares identity, version and domains', () => {
  assert.equal(meta.id, 'zhenguojian.stripchatasia');
  assert.equal(meta.name, 'Stripchat 亞洲直播');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.equal(meta.kind, 'source');
  assert.ok(meta.linkDomains.includes('stripchat.com'));
});

test('lists asia channels from the three language tags and filters rows', async () => {
  const { host, requests, storage } = createHost(handler());
  const source = plugin(host);
  const groups = await source.live.getGroups({}, CTX());
  assert.deepEqual(groups, [{ id: 'asia', label: '亞洲' }]);
  const page = await source.live.listChannels({}, CTX());
  assert.deepEqual(page, {
    items: [{
      id: ID, name: 'winter11', groupId: 'asia',
      logo: { url: 'https://static-proxy.strpst.com/winter11.jpg', headers: { Referer: 'https://zh.stripchat.com/' } },
    }],
    next: null,
  });
  assert.equal(requests.length, 3);
  assert.ok(requests.every(r => r.url.startsWith('https://zh.stripchat.com/api/front/models?limit=20&offset=0&primaryTag=girls&filterGroupTags=')));
  const tags = requests.map(r => JSON.parse(new URL(r.url).searchParams.get('filterGroupTags'))[0][0]).sort();
  assert.deepEqual(tags, ['tagLanguageChinese', 'tagLanguageJapanese', 'tagLanguageKorean']);
  const saved = storage.get('rooms');
  assert.equal(saved[ID].stream, ID);
  assert.equal(saved[ID].hls, HLS);
});

test('isAsian uses gender, country, explicit tags and feed context', async () => {
  const models = (tag) => {
    if (tag === 'tagLanguageChinese') {
      return body({ models: [
        row({ id: 111111, username: 'cn_ok' }),
        row({ id: 222222, username: 'us_no_tags', country: 'us', previewUrlThumbSmall: '' }),
        row({ id: 333333, username: 'us_chinese_tag', country: 'us', tags: ['Chinese'] }),
        row({ id: 444444, username: 'male_cn', broadcastGender: 'male', country: 'cn' }),
        row({ id: 555555, username: 'offline_cn', isLive: false }),
        row({ id: 666666, username: 'private_cn', status: 'private' }),
        row({ id: 777777, username: 'cn_ok' }),
      ], totalCount: 7 });
    }
    if (tag === 'tagLanguageJapanese') {
      return body({ models: [row({ id: 888888, username: 'us_in_jp_feed', country: 'us' })], totalCount: 1 });
    }
    return body({ models: [row({ id: 999999, username: 'kr_ok', country: 'kr', broadcastGender: 'females' })], totalCount: 1 });
  };
  const { host } = createHost(handler({ models }));
  const page = await plugin(host).live.listChannels({ groupId: 'asia' }, CTX());
  assert.deepEqual(page.items.map(item => item.id), ['111111', '222222', '333333', '777777', '888888', '999999']);
  assert.equal(page.items.find(item => item.id === '222222').logo, undefined);
});

test('paginates when any language feed returns a full page', async () => {
  const full = (tag) => {
    if (tag === 'tagLanguageChinese') {
      return body({ models: Array.from({ length: 20 }, (_, i) => row({ id: 200000001 + i, username: 'user' + i })), totalCount: 40 });
    }
    return body({ models: [], totalCount: 0 });
  };
  const { host, requests } = createHost(handler({ models: full }));
  const page1 = await plugin(host).live.listChannels({ cursor: '1' }, CTX());
  assert.equal(page1.items.length, 20);
  assert.equal(page1.next, '2');
  for (const request of requests) assert.ok(request.url.includes('offset=0'));
});

test('deduplicates channels across tags and uses the offset for later pages', async () => {
  const models = (tag) => {
    if (tag === 'tagLanguageChinese') return body({ models: [row({ id: 111111, username: 'same' })], totalCount: 100 });
    if (tag === 'tagLanguageJapanese') return body({ models: [row({ id: 111111, username: 'same' })], totalCount: 100 });
    return body({ models: [row({ id: 222222, username: 'other' })], totalCount: 100 });
  };
  const { host, requests } = createHost(handler({ models }));
  const page = await plugin(host).live.listChannels({ cursor: '3' }, CTX());
  assert.deepEqual(page.items.map(item => item.id), ['111111', '222222']);
  assert.ok(requests.every(r => r.url.includes('offset=40')));
});

test('upstream structure changes and bad cursors are rejected', async () => {
  const changed = createHost(handler({ models: () => body({ rows: [] }) }));
  await assert.rejects(plugin(changed.host).live.listChannels({}, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  const { host } = createHost(handler());
  await assert.rejects(plugin(host).live.listChannels({ cursor: '0' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
  await assert.rejects(plugin(host).live.listChannels({ groupId: 'europe' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
  const http = createHost(handler({ models: () => body('', 500) }));
  await assert.rejects(plugin(http.host).live.listChannels({}, CTX()), e => e.code === 'UPSTREAM_ERROR');
});

test('resolves a listed channel from the remembered room and fallback domains', async () => {
  const { host, requests, storage } = createHost(handler());
  const source = plugin(host);
  await source.live.listChannels({}, CTX());
  requests.length = 0;
  const result = await source.live.resolve({ channelId: ID, codecs: ['h264'], reason: 'play' }, CTX());
  assert.equal(requests.some(r => r.url.includes('/cam')), false);
  const streams = result.streams;
  assert.equal(streams[0].url, 'https://edge-hls.doppiocdn.media/hls/197467228/master/197467228_auto.m3u8?pkey=B0p93vi8Uj6AYyZb');
  assert.deepEqual(streams.map(s => new URL(s.url).hostname), [
    'edge-hls.doppiocdn.media', 'edge-hls.doppiocdn.org', 'edge-hls.sample-cdn.net',
  ]);
  assert.ok(streams.every(s => s.format === 'hls' && s.live === true && s.kind === 'media' && s.label === '直播'));
  assert.ok(streams.every(s => s.headers.Referer === 'https://zh.stripchat.com/'));
  assert.deepEqual(storage.get('hlsDomains').domains, ['doppiocdn.org', 'sample-cdn.net']);
});

test('falls back to the default host when config static fails', async () => {
  const storage = { rooms: { [ID]: { stream: ID, hls: HLS, at: Date.now() } } };
  const created = createHost(handler({ config: () => body('', 500) }), { storage });
  const result = await plugin(created.host).live.resolve({ channelId: ID }, CTX());
  assert.deepEqual(result.streams.map(s => new URL(s.url).hostname), ['edge-hls.doppiocdn.media', 'edge-hls.doppiocdn.org']);
});

test('resolve fetches the room API when no cached room is fresh', async () => {
  const { host, requests } = createHost(handler());
  const result = await plugin(host).live.resolve({ channelId: ID }, CTX());
  assert.equal(requests[0].url, 'https://zh.stripchat.com/api/front/v2/models/197467228/cam');
  assert.equal(result.streams[0].url, 'https://edge-hls.doppiocdn.org/hls/197467228/master/197467228_auto.m3u8?pkey=B0p93vi8Uj6AYyZb');
});

test('resolve ignores stale cached rooms and rechecks the room API', async () => {
  const stale = { rooms: { [ID]: { stream: ID, hls: HLS, at: Date.now() - 16 * 60 * 1000 } } };
  const { host, requests } = createHost(handler(), { storage: stale });
  await plugin(host).live.resolve({ channelId: ID }, CTX());
  assert.equal(requests[0].url, 'https://zh.stripchat.com/api/front/v2/models/197467228/cam');
});

test('resolve maps room errors and unavailable rooms', async () => {
  const cases = [
    [body('', 403), 'UPSTREAM_ERROR'],
    [body('', 404), 'NOT_FOUND'],
    [body(roomData({ user: { user: { id: 123456, status: 'public', isLive: true } } })), 'NOT_FOUND'],
    [body(roomData({ user: { user: { id: ID, isDeleted: true, status: 'public', isLive: true } } })), 'NOT_FOUND'],
    [body(roomData({ cam: { streamName: ID, isCamAvailable: false } })), 'CONTENT_LOCKED'],
    [body(roomData({ user: { user: { id: ID, status: 'public', isLive: false, broadcastGender: 'female', country: 'cn' } } })), 'CONTENT_LOCKED'],
    [body(roomData({ user: { tags: [], user: { id: ID, status: 'public', isLive: true, broadcastGender: 'female', country: 'us' } } })), 'CONTENT_LOCKED'],
  ];
  for (const [response, code] of cases) {
    const { host } = createHost(handler({ room: () => response }));
    await assert.rejects(plugin(host).live.resolve({ channelId: ID }, CTX()), e => e.code === code);
  }
});

test('resolve validates channel id and JSON shape', async () => {
  const { host } = createHost(handler());
  await assert.rejects(plugin(host).live.resolve({ channelId: 'abc' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
  const changed = createHost(handler({ room: () => body('not json') }));
  await assert.rejects(plugin(changed.host).live.resolve({ channelId: ID }, CTX()), e => e.code === 'UPSTREAM_CHANGED');
});

test('aborted requests are cancelled before network access', async () => {
  const { host, requests } = createHost(handler());
  const controller = new AbortController();
  controller.abort();
  const source = plugin(host);
  await assert.rejects(source.live.listChannels({}, context(controller.signal)), e => e.code === 'CANCELLED');
  await assert.rejects(source.live.resolve({ channelId: ID }, context(controller.signal)), e => e.code === 'CANCELLED');
  assert.equal(requests.length, 0);
});