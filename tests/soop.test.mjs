import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/soop.js';
import { createHost, context } from './helpers.mjs';

const CTX = () => context();
const body = (data, status = 200) => ({ data, status, headers: {} });
const PLAY = 'https://play.sooplive.co.kr/';

function row(over = {}) {
  return {
    user_id: 'sanaekcy', user_nick: 'Sana', broad_no: 299574501, broad_title: '섹시 댄스 방송',
    broad_cate_no: 130000, hash_tags: '렐리로즈,섹시댄스,여캠,댄스,리액션',
    is_password: 'N', subscription_only: 0, broad_grade: 0,
    broad_thumb: 'https://liveimg.sooplive.com/thumb/sana.jpg?type=1', broad_img: 'https://liveimg.sooplive.com/img/sana.jpg',
    ...over,
  };
}

function channel(over = {}) {
  return {
    RESULT: 1, BNO: '299574501', BJID: 'sanaekcy', BSTATUS: 'BROADING', BPWD: 'N', CDN: 'gcp_cdn',
    CATE: '00130000', HASH_TAGS: '섹시댄스,여캠',
    ...over,
  };
}

function handler(over = {}) {
  return (request) => {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.hostname === 'sch.sooplive.co.kr' && url.pathname === '/api.php') {
      if (over.search) return over.search(request, url);
      return body({ RESULT: '1', HAS_MORE_LIST: false, REAL_BROAD: [row()] });
    }
    if (request.method === 'POST' && url.hostname === 'live.sooplive.co.kr' && url.pathname === '/afreeca/player_live_api.php') {
      const form = new URLSearchParams(request.body);
      if (over.player) return over.player(form, request);
      if (form.has('bid')) return body({ CHANNEL: channel() });
      if (form.has('bno') && form.get('type') === 'aid') return body({ CHANNEL: { RESULT: 1, AID: '.abc123' } });
      return body({ CHANNEL: { RESULT: 0 } });
    }
    if (request.method === 'GET' && url.hostname === 'livestream-manager.sooplive.com' && url.pathname === '/broad_stream_assign.html') {
      if (over.assign) return over.assign(request, url);
      return body({ view_url: 'https://live-global-cdn-v02.sooplive.com/live-stm-11/auth_master_playlist.m3u8' });
    }
    return body('', 404);
  };
}

test('meta declares identity, version and domains', () => {
  assert.equal(meta.id, 'zhenguojian.sooplive');
  assert.equal(meta.name, 'SOOP');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.equal(meta.kind, 'source');
  assert.ok(meta.linkDomains.includes('sooplive.co.kr'));
});

test('groups map to the Korean search keywords', async () => {
  const { host, requests } = createHost(handler({
    search: (_request, url) => body({
      RESULT: '1', HAS_MORE_LIST: false,
      REAL_BROAD: [row({ broad_no: 100 + requests.length, user_id: 'user' + requests.length })],
    }),
  }));
  const source = plugin(host);
  assert.deepEqual(await source.live.getGroups({}, CTX()), [
    { id: 'sexy', label: '性感直播' },
    { id: 'sexyDance', label: '性感舞蹈' },
    { id: 'bikini', label: '比基尼' },
    { id: 'sexyCam', label: '性感女cam' },
  ]);
  await source.live.listChannels({}, CTX());
  await source.live.listChannels({ groupId: 'sexyDance', cursor: '3' }, CTX());
  await source.live.listChannels({ groupId: 'bikini' }, CTX());
  await source.live.listChannels({ groupId: 'sexyCam' }, CTX());
  const keywords = requests.map(r => new URL(r.url).searchParams.get('szKeyword'));
  assert.deepEqual(keywords, ['섹시', '섹시댄스', '비키니', '섹시여캠']);
  const first = new URL(requests[0].url);
  assert.equal(first.hostname, 'sch.sooplive.co.kr');
  assert.equal(first.searchParams.get('m'), 'liveSearch');
  assert.equal(first.searchParams.get('v'), '2.0');
  assert.equal(first.searchParams.get('szOrder'), 'view_cnt');
  assert.equal(first.searchParams.get('nListCnt'), '20');
  assert.equal(first.searchParams.get('nPageNo'), '1');
  assert.equal(new URL(requests[1].url).searchParams.get('nPageNo'), '3');
  assert.equal(requests[0].headers.Referer, PLAY);
});

test('lists only public focused rooms with stable ids', async () => {
  const rows = [
    row(),
    row({ user_id: 'blue', broad_no: 299574502, user_nick: 'Blue', broad_title: '비키니 여캠', broad_cate_no: 30001, hash_tags: '비키니,여캠' }),
    row({ user_id: 'mix', broad_no: 299574503, user_nick: 'Mix', broad_title: '섹시 댄스', broad_thumb: '', broad_img: 'https://liveimg.sooplive.com/img/mix.jpg', hash_tags: '여캠,섹시,댄스', broad_cate_no: 30001 }),
    row({ user_id: 'danceonly', broad_no: 299574509, hash_tags: '섹시,댄스', broad_cate_no: 30001 }),
    row({ user_id: 'plain', broad_no: 299574504, hash_tags: '일상,먹방' }),
    row({ user_id: 'wrongcate', broad_no: 299574505, broad_cate_no: 100, hash_tags: '섹시댄스' }),
    row({ user_id: 'adult', broad_no: 299574506, broad_grade: 19 }),
    row({ user_id: 'locked', broad_no: 299574507, is_password: 'Y' }),
    row({ user_id: 'sub', broad_no: 299574508, subscription_only: 1 }),
    row({ user_id: 'bad', broad_no: 'abc' }),
  ];
  const { host } = createHost(handler({ search: () => body({ RESULT: '1', HAS_MORE_LIST: true, REAL_BROAD: rows }) }));
  const page = await plugin(host).live.listChannels({}, CTX());
  assert.equal(page.next, '2');
  assert.deepEqual(page.items, [
    {
      id: 'sanaekcy/299574501', name: 'Sana', now: '섹시 댄스 방송', groupId: 'sexy',
      logo: { url: 'https://liveimg.sooplive.com/thumb/sana.jpg?type=1', headers: { Referer: PLAY } },
    },
    {
      id: 'blue/299574502', name: 'Blue', now: '비키니 여캠', groupId: 'sexy',
      logo: { url: 'https://liveimg.sooplive.com/thumb/sana.jpg?type=1', headers: { Referer: PLAY } },
    },
    {
      id: 'mix/299574503', name: 'Mix', now: '섹시 댄스', groupId: 'sexy',
      logo: { url: 'https://liveimg.sooplive.com/img/mix.jpg', headers: { Referer: PLAY } },
    },
  ]);
});

test('skips empty pages while paging live channels', async () => {
  const seen = [];
  const search = (_request, url) => {
    const page = url.searchParams.get('nPageNo');
    seen.push(page);
    if (page === '1') return body({ RESULT: '1', HAS_MORE_LIST: true, REAL_BROAD: [row({ user_id: 'plain', broad_no: 299574601, hash_tags: '일상' })] });
    return body({ RESULT: '1', HAS_MORE_LIST: true, REAL_BROAD: [row({ user_id: 'dancer', broad_no: 299574602 })] });
  };
  const { host } = createHost(handler({ search }));
  const page = await plugin(host).live.listChannels({}, CTX());
  assert.deepEqual(seen, ['1', '2']);
  assert.deepEqual(page.items.map(i => i.id), ['dancer/299574602']);
  assert.equal(page.next, '3');
});

test('uses broad_title as name when the nickname is missing or identical', async () => {
  const rows = [
    row({ user_nick: '', broad_title: '제목만' }),
    row({ user_id: 'same', broad_no: 299574511, user_nick: '같은제목', broad_title: '같은제목', broad_thumb: '', broad_img: '' }),
  ];
  const { host } = createHost(handler({ search: () => body({ RESULT: '1', HAS_MORE_LIST: false, REAL_BROAD: rows }) }));
  const page = await plugin(host).live.listChannels({}, CTX());
  assert.equal(page.items[0].name, '제목만');
  assert.equal(page.items[0].now, undefined);
  assert.equal(page.items[1].name, '같은제목');
  assert.equal(page.items[1].now, undefined);
  assert.equal(page.items[1].logo, undefined);
});

test('list rejects malformed search results, rows and parameters', async () => {
  const source = (search) => plugin(createHost(handler({ search })).host).live;
  await assert.rejects(source(() => body({ RESULT: '0', HAS_MORE_LIST: false, REAL_BROAD: [] })).listChannels({}, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  await assert.rejects(source(() => body({ RESULT: '1', REAL_BROAD: [] })).listChannels({}, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  await assert.rejects(source(() => body({ RESULT: '1', HAS_MORE_LIST: false })).listChannels({}, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  await assert.rejects(source(() => body({ RESULT: '1', HAS_MORE_LIST: false, REAL_BROAD: [row({ broad_title: '' })] })).listChannels({}, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  await assert.rejects(source(() => body('not json')).listChannels({}, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  await assert.rejects(source(() => body('', 502)).listChannels({}, CTX()), e => e.code === 'UPSTREAM_ERROR');
  const { host } = createHost(handler());
  await assert.rejects(plugin(host).live.listChannels({ groupId: 'unknown' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
  await assert.rejects(plugin(host).live.listChannels({ cursor: '0' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
});

test('resolves through channel, aid token and stream assignment', async () => {
  const { host, requests } = createHost(handler());
  const result = await plugin(host).live.resolve({ channelId: 'sanaekcy/299574501', codecs: ['h264'], reason: 'play' }, CTX());
  assert.equal(requests.length, 3);
  assert.equal(requests[0].url, 'https://live.sooplive.co.kr/afreeca/player_live_api.php');
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].body, 'bid=sanaekcy');
  assert.equal(requests[0].headers['Content-Type'], 'application/x-www-form-urlencoded');
  assert.equal(requests[0].headers.Referer, PLAY);
  assert.equal(requests[1].url, 'https://live.sooplive.co.kr/afreeca/player_live_api.php');
  assert.equal(requests[1].body, 'bno=299574501&stream_type=common&type=aid&quality=master');
  assert.equal(requests[2].url, 'https://livestream-manager.sooplive.com/broad_stream_assign.html?return_type=gcp_cdn&broad_key=299574501-common-master-hls');
  assert.deepEqual(result, {
    streams: [{
      url: 'https://live-global-cdn-v02.sooplive.com/live-stm-11/auth_master_playlist.m3u8?aid=.abc123',
      kind: 'media', format: 'hls', live: true, label: '直播',
      headers: { Referer: PLAY },
    }],
  });
});

test('resolve maps channel API refusal codes', async () => {
  const cases = [
    [{ RESULT: 0 }, 'NOT_FOUND'],
    [{ RESULT: -6 }, 'AUTH_REQUIRED'],
    [{ RESULT: -3 }, 'CONTENT_LOCKED'],
    [{ RESULT: 5 }, 'UPSTREAM_CHANGED'],
    [channel({ BPWD: 'Y' }), 'CONTENT_LOCKED'],
    [channel({ BNO: '123' }), 'NOT_FOUND'],
    [channel({ BJID: 'other' }), 'NOT_FOUND'],
    [channel({ BSTATUS: 'READY' }), 'CONTENT_LOCKED'],
    [channel({ CATE: '00100000' }), 'CONTENT_LOCKED'],
    [channel({ HASH_TAGS: '일상' }), 'CONTENT_LOCKED'],
  ];
  for (const [response, code] of cases) {
    const { host } = createHost(handler({ player: () => body({ CHANNEL: response }) }));
    await assert.rejects(plugin(host).live.resolve({ channelId: 'sanaekcy/299574501' }, CTX()), e => e.code === code);
  }
  const notObject = createHost(handler({ player: () => body({ CHANNEL: null }) }));
  await assert.rejects(plugin(notObject.host).live.resolve({ channelId: 'sanaekcy/299574501' }, CTX()), e => e.code === 'UPSTREAM_CHANGED');
});

test('resolve requires the aid token, CDN and an HLS view URL', async () => {
  const noAid = createHost(handler({ player: (form) => body({ CHANNEL: form.has('bid') ? channel() : { RESULT: 1, AID: '' } }) }));
  await assert.rejects(plugin(noAid.host).live.resolve({ channelId: 'sanaekcy/299574501' }, CTX()), e => e.code === 'CONTENT_LOCKED');
  const noCdn = createHost(handler({ player: (form) => body({ CHANNEL: form.has('bid') ? channel({ CDN: '' }) : { RESULT: 1, AID: '.abc123' } }) }));
  await assert.rejects(plugin(noCdn.host).live.resolve({ channelId: 'sanaekcy/299574501' }, CTX()), e => e.code === 'CONTENT_LOCKED');
  const notHls = createHost(handler({ assign: () => body({ view_url: 'https://live-global-cdn-v02.sooplive.com/live/index.html' }) }));
  await assert.rejects(plugin(notHls.host).live.resolve({ channelId: 'sanaekcy/299574501' }, CTX()), e => e.code === 'CONTENT_LOCKED');
  const missing = createHost(handler({ assign: () => body({}) }));
  await assert.rejects(plugin(missing.host).live.resolve({ channelId: 'sanaekcy/299574501' }, CTX()), e => e.code === 'CONTENT_LOCKED');
  const failed = createHost(handler({ assign: () => body('', 500) }));
  await assert.rejects(plugin(failed.host).live.resolve({ channelId: 'sanaekcy/299574501' }, CTX()), e => e.code === 'UPSTREAM_ERROR');
  const { host } = createHost(handler());
  for (const id of ['sanaekcy', 'sanaekcy/0', '/299574501', 'sanaekcy/abc']) {
    await assert.rejects(plugin(host).live.resolve({ channelId: id }, CTX()), e => e.code === 'INVALID_ARGUMENT');
  }
});

test('aborted requests are cancelled before network access', async () => {
  const { host, requests } = createHost(handler());
  const controller = new AbortController();
  controller.abort();
  const source = plugin(host);
  await assert.rejects(source.live.listChannels({}, context(controller.signal)), e => e.code === 'CANCELLED');
  await assert.rejects(source.live.resolve({ channelId: 'sanaekcy/299574501' }, context(controller.signal)), e => e.code === 'CANCELLED');
  assert.equal(requests.length, 0);
});