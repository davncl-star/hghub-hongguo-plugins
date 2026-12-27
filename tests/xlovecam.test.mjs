import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/xlovecam.js';
import { createHost, context } from './helpers.mjs';

const CTX = () => context();
const body = (data, status = 200) => ({ data, status, headers: {} });
const HLS = 'https://spg1-eu-nl.wlresources.com/live-g10/eu-nl/g256/3s/playlist/2331649/free/1100709729/playlist.m3u8?xpb=70b&xpa=70a';
const PROFILE = 'https://img-as-sg.xlovecam.com/thumbprofilemodels/49/2331649/profile.jpg?v=31216326';

function html(data) {
  return '<!doctype html><html><head></head><body><script id="app-data" type="application/json">' + JSON.stringify(data) + '</script></body></html>';
}

function performerRow(over = {}) {
  return { nickname: 'Euphorias', profileImg: PROFILE, hlsPlaylist: HLS, showType: 1, rating: 5, ...over };
}

function filters() {
  return [
    { id: 10, title: 'Categories', itemList: [
      { title: 'Girls', uri: '/en/models/girls/' },
      { title: 'Ladies', uri: '/en/models/ladies/' },
      { title: 'No link' },
    ] },
    { id: 112, title: 'Body Type', itemList: [
      { title: 'BBW', uri: '/en/models/bbw/' },
      { title: 'Duplicate', uri: '/en/models/girls/' },
    ] },
  ];
}

function appData(over = {}) {
  return {
    Config: { csrfProtectionToken: 'tok123' },
    online: {
      filter: { selected: [], data: filters() },
      sort: { selected: 35 },
      performerList: {
        performerList: [performerRow()],
        moreItemAvailable: true,
        nextQuery: { from: 25, time: 1798350573, off: null },
      },
    },
    ...over,
  };
}

function handler(over = {}) {
  return (request) => {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/en/') {
      if (over.index) return over.index(request);
      return body(html(appData()));
    }
    if (url.pathname.startsWith('/en/models/')) {
      if (over.category) return over.category(request);
      return body(html(appData()));
    }
    if (request.method === 'POST' && url.pathname === '/performerAction/onlineList/') {
      if (over.more) return over.more(request, url);
      return body({
        content: {
          performerList: [performerRow({ nickname: 'SecondPage' })],
          moreItemAvailable: true,
          nextQuery: { from: 50, time: 1798350580, off: null },
        },
      });
    }
    if (request.method === 'GET' && url.pathname.startsWith('/en/model/')) {
      if (over.model) return over.model(request, url);
      return body(html(appData({
        chat: { performerInfo: { performer: {
          nickname: 'Euphorias', profileImg: PROFILE,
          liveStreamInfo: { hlsPlaylist: HLS, showType: 1 },
          online: 1,
        } } },
      })));
    }
    return body('', 404);
  };
}

test('meta declares identity, version and domains', () => {
  assert.equal(meta.id, 'zhenguojian.xlovecam');
  assert.equal(meta.name, 'XloveCam');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.equal(meta.kind, 'source');
  assert.ok(meta.linkDomains.includes('xlovecam.com'));
});

test('groups are read dynamically from the index app-data', async () => {
  const { host, requests } = createHost(handler());
  const groups = await plugin(host).live.getGroups({}, CTX());
  assert.deepEqual(groups, [
    { id: '/en/', label: '全部' },
    { id: '/en/models/girls/', label: 'Categories · Girls' },
    { id: '/en/models/ladies/', label: 'Categories · Ladies' },
    { id: '/en/models/bbw/', label: 'Body Type · BBW' },
  ]);
  assert.equal(requests[0].url, 'https://www.xlovecam.com/en/');
  const missing = createHost(handler({ index: () => body(html(appData({ online: {} }))) }));
  await assert.rejects(plugin(missing.host).live.getGroups({}, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  const blocked = createHost(handler({ index: () => body('<html>captcha</html>') }));
  await assert.rejects(plugin(blocked.host).live.getGroups({}, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  const failed = createHost(handler({ index: () => body('', 403) }));
  await assert.rejects(plugin(failed.host).live.getGroups({}, CTX()), e => e.code === 'UPSTREAM_ERROR');
});

test('page one lists live public performers and emits an opaque cursor', async () => {
  const rows = [
    performerRow(),
    performerRow({ nickname: 'A' }),
    performerRow({ nickname: 'NoStream', hlsPlaylist: '' }),
    performerRow({ nickname: 'Private', showType: 2 }),
    performerRow({ nickname: 'NoCover', profileImg: '' }),
    performerRow({ nickname: 'BadName!', profileImg: PROFILE, hlsPlaylist: HLS }),
  ];
  const data = appData();
  data.online.performerList.performerList = rows;
  const { host, requests } = createHost(handler({ index: () => body(html(data)) }));
  const page = await plugin(host).live.listChannels({}, CTX());
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, 'GET');
  assert.equal(requests[0].url, 'https://www.xlovecam.com/en/');
  assert.deepEqual(page.items, [{
    id: 'Euphorias', name: 'Euphorias', groupId: '/en/',
    logo: { url: PROFILE, headers: { Referer: 'https://www.xlovecam.com/en/' } },
  }]);
  assert.deepEqual(JSON.parse(page.next), { page: 2, path: '/en/', from: 25, time: 1798350573, off: null });
});

test('category groups fetch their own model page and cursor path is validated', async () => {
  const { host, requests } = createHost(handler());
  const source = plugin(host).live;
  const page = await source.listChannels({ groupId: '/en/models/bbw/' }, CTX());
  assert.equal(requests[0].url, 'https://www.xlovecam.com/en/models/bbw/');
  assert.equal(page.items[0].groupId, '/en/models/bbw/');
  const cursor = JSON.parse(page.next);
  cursor.path = '/en/models/bbw/';
  const bad = await (async () => {
    try { await source.listChannels({ groupId: '/en/', cursor: JSON.stringify(cursor) }, CTX()); } catch (e) { return e.code; }
    return null;
  })();
  assert.equal(bad, 'INVALID_ARGUMENT');
  for (const groupId of ['https://evil.example/', '/en/models/x/y/', '/en/models/a b/']) {
    await assert.rejects(source.listChannels({ groupId }, CTX()), e => e.code === 'INVALID_ARGUMENT');
  }
});

test('rejects malformed cursors and unknown groups', async () => {
  const { host } = createHost(handler());
  const source = plugin(host).live;
  const base = { page: 2, path: '/en/', from: 25, time: 1798350573, off: null };
  const badCursors = [
    'not json',
    JSON.stringify({ ...base, page: 1 }),
    JSON.stringify({ ...base, page: 2.5 }),
    JSON.stringify({ ...base, from: 24 }),
    JSON.stringify({ ...base, from: 10001 }),
    JSON.stringify({ ...base, time: 'x' }),
    JSON.stringify({ ...base, path: '/en/models/bbw/' }),
  ];
  for (const cursor of badCursors) {
    await assert.rejects(source.listChannels({ cursor }, CTX()), e => e.code === 'INVALID_ARGUMENT');
  }
  await assert.rejects(source.listChannels({ groupId: 'bad' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
  await assert.rejects(source.listChannels({ cursor: '0' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
});

test('later pages post the cursor and config as nested urlencoded form data', async () => {
  const first = createHost(handler());
  const page1 = await plugin(first.host).live.listChannels({}, CTX());
  const cursor = page1.next;
  const p2 = createHost(handler());
  const page2 = await plugin(p2.host).live.listChannels({ cursor }, CTX());
  assert.equal(p2.requests.length, 2);
  assert.equal(p2.requests[0].method, 'GET');
  assert.equal(p2.requests[0].url, 'https://www.xlovecam.com/en/');
  const request = p2.requests[1];
  assert.equal(request.method, 'POST');
  assert.equal(request.url, 'https://www.xlovecam.com/performerAction/onlineList/?x-req=2&x-off-s=25');
  assert.equal(request.headers['Content-Type'], 'application/x-www-form-urlencoded');
  assert.equal(request.headers['X-Requested-With'], 'XMLHttpRequest');
  assert.equal(request.headers.Referer, 'https://www.xlovecam.com/en/');
  const form = new URLSearchParams(request.body);
  assert.equal(form.get('config[nickname]'), '');
  assert.equal(form.get('config[favorite]'), '0');
  assert.equal(form.get('config[recent]'), '0');
  assert.equal(form.get('config[vip]'), '0');
  assert.equal(form.get('config[sort][id]'), '35');
  assert.equal(form.get('offset[from]'), '25');
  assert.equal(form.get('offset[length]'), '25');
  assert.equal(form.get('origin'), 'btn-more');
  assert.equal(form.get('stat'), '0');
  assert.equal(form.get('data[from]'), '25');
  assert.equal(form.get('data[time]'), '1798350573');
  assert.equal(form.get('data[off]'), '');
  assert.equal(form.get('csrfProtectionToken'), 'tok123');
  assert.equal(form.get('config[filter]'), null);
  assert.equal(form.get('data[path]'), null);
  assert.equal(form.get('data[page]'), null);
  assert.deepEqual(page2.items.map(item => item.id), ['SecondPage']);
  assert.deepEqual(JSON.parse(page2.next), { page: 3, path: '/en/', from: 50, time: 1798350580, off: null });
});

test('later page errors and missing nextQuery are handled', async () => {
  const first = createHost(handler());
  const cursor = (await plugin(first.host).live.listChannels({}, CTX())).next;
  const noToken = createHost(handler({ index: () => body(html(appData({ Config: {} }))), more: () => body({ content: { performerList: [], moreItemAvailable: false, nextQuery: null } }) }));
  await assert.rejects(plugin(noToken.host).live.listChannels({ cursor }, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  const failed = createHost(handler({ more: () => body('', 500) }));
  await assert.rejects(plugin(failed.host).live.listChannels({ cursor }, CTX()), e => e.code === 'UPSTREAM_ERROR');
  const noList = createHost(handler({ more: () => body({ content: {} }) }));
  await assert.rejects(plugin(noList.host).live.listChannels({ cursor }, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  const badJson = createHost(handler({ more: () => body('<html>') }));
  await assert.rejects(plugin(badJson.host).live.listChannels({ cursor }, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  const done = createHost(handler({ more: () => body({ content: { performerList: [], moreItemAvailable: false, nextQuery: { from: 50, time: 1 } } }) }));
  const page = await plugin(done.host).live.listChannels({ cursor }, CTX());
  assert.equal(page.next, null);
  const partial = createHost(handler({ index: () => body(html(appData({ online: { ...appData().online, performerList: { performerList: [], moreItemAvailable: true, nextQuery: null } } }))) }));
  const page1 = await plugin(partial.host).live.listChannels({}, CTX());
  assert.equal(page1.next, null);
});

test('page one rejects malformed app-data and upstream HTTP failures', async () => {
  const noScript = createHost(handler({ index: () => body('<html></html>') }));
  await assert.rejects(plugin(noScript.host).live.listChannels({}, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  const badPerformer = createHost(handler({ index: () => body(html({ Config: {}, online: { performerList: { performerList: null } } })) }));
  await assert.rejects(plugin(badPerformer.host).live.listChannels({}, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  const failed = createHost(handler({ index: () => body('', 502) }));
  await assert.rejects(plugin(failed.host).live.listChannels({}, CTX()), e => e.code === 'UPSTREAM_ERROR');
  const missing = createHost(handler({ index: () => body('', 404) }));
  await assert.rejects(plugin(missing.host).live.listChannels({}, CTX()), e => e.code === 'NOT_FOUND');
});

test('resolve reads the model page and returns the HLS stream', async () => {
  const { host, requests } = createHost(handler());
  const result = await plugin(host).live.resolve({ channelId: 'Euphorias', codecs: ['h264'], reason: 'play' }, CTX());
  assert.equal(requests[0].url, 'https://www.xlovecam.com/en/model/euphorias/');
  assert.deepEqual(result, {
    streams: [{
      url: HLS,
      kind: 'media', format: 'hls', live: true, label: '直播',
      headers: { Referer: 'https://www.xlovecam.com/en/' },
    }],
  });
});

test('resolve falls back to bioPageData and hlsPlaylistFree', async () => {
  const data = appData({
    bioPageData: { performer: {
      nickname: 'Fallback', profileImg: PROFILE,
      streamInfo: { hlsPlaylist: HLS, showType: 1 }, hlsPlaylistFree: HLS, isOnline: true, online: true,
    } },
  });
  const { host, requests } = createHost(handler({ model: () => body(html(data)) }));
  const result = await plugin(host).live.resolve({ channelId: 'Fallback' }, CTX());
  assert.equal(requests[0].url, 'https://www.xlovecam.com/en/model/fallback/');
  assert.equal(result.streams[0].url, HLS);
});

test('resolve maps missing, offline and malformed rooms', async () => {
  const source = (model) => plugin(createHost(handler({ model })).host).live;
  const perf = (data) => body(html(appData({ chat: { performerInfo: { performer: data } } })));
  await assert.rejects(source(() => body(html(appData()))).resolve({ channelId: 'Euphorias' }, CTX()), e => e.code === 'NOT_FOUND');
  await assert.rejects(source(() => perf({ nickname: 'Other', showType: 1, online: 1, hlsPlaylist: HLS })).resolve({ channelId: 'Euphorias' }, CTX()), e => e.code === 'NOT_FOUND');
  await assert.rejects(source(() => perf({ nickname: 'Euphorias', showType: 1, online: 0, hlsPlaylist: HLS })).resolve({ channelId: 'Euphorias' }, CTX()), e => e.code === 'CONTENT_LOCKED');
  await assert.rejects(source(() => perf({ nickname: 'Euphorias', showType: 2, online: 1, hlsPlaylist: HLS })).resolve({ channelId: 'Euphorias' }, CTX()), e => e.code === 'CONTENT_LOCKED');
  await assert.rejects(source(() => perf({ nickname: 'Euphorias', showType: 1, online: 1, hlsPlaylist: '' })).resolve({ channelId: 'Euphorias' }, CTX()), e => e.code === 'CONTENT_LOCKED');
  await assert.rejects(source(() => perf({ nickname: 'Euphorias', showType: 1, online: 1, hlsPlaylist: 'javascript:alert(1)' })).resolve({ channelId: 'Euphorias' }, CTX()), e => e.code === 'CONTENT_LOCKED');
  await assert.rejects(source(() => body('<html></html>')).resolve({ channelId: 'Euphorias' }, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  await assert.rejects(source(() => body('', 500)).resolve({ channelId: 'Euphorias' }, CTX()), e => e.code === 'UPSTREAM_ERROR');
  await assert.rejects(source(() => body('', 404)).resolve({ channelId: 'Euphorias' }, CTX()), e => e.code === 'NOT_FOUND');
  for (const id of ['a', 'bad name!', 'x'.repeat(81)]) {
    await assert.rejects(source(() => body(html(appData()))).resolve({ channelId: id }, CTX()), e => e.code === 'INVALID_ARGUMENT');
  }
});

test('aborted requests are cancelled before network access', async () => {
  const { host, requests } = createHost(handler());
  const controller = new AbortController();
  controller.abort();
  const source = plugin(host).live;
  const ctx = context(controller.signal);
  await assert.rejects(source.getGroups({}, ctx), e => e.code === 'CANCELLED');
  await assert.rejects(source.listChannels({}, ctx), e => e.code === 'CANCELLED');
  await assert.rejects(source.resolve({ channelId: 'Euphorias' }, ctx), e => e.code === 'CANCELLED');
  assert.equal(requests.length, 0);
});