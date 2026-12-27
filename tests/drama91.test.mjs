import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/drama91.js';
import { createHost, context } from './helpers.mjs';

function el(attrs = {}, text = '', children = {}) {
  return {
    attr(name) { return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null; },
    text() { return text; },
    first(sel) { return (children[sel] || [])[0] || null; },
    select(sel) { return children[sel] || []; },
  };
}
function doc(map = {}) {
  return {
    select(sel) { return map[sel] || []; },
    first(sel) { return (map[sel] || [])[0] || null; },
  };
}
function hostFor(handler, docs = {}) {
  const { host, requests } = createHost(handler);
  host.html.parse = (html) => (typeof docs === 'function' ? docs(html) : docs[html] || doc({}));
  return { host, requests };
}
const CTX = () => context();
const BASE = 'https://91crdjai.com';
const M3U8 = 'https://yd-zhqr-hls.bustvg.cn/m3m/abc.m3u8?auth_key=1';
const body = (data, status = 200) => ({ data, status, headers: {} });

function card(href, title, opts = {}) {
  return el({ href }, '', {
    h3: [el({}, ' ' + title + ' ')],
    '.p-img': [el({ 'data-src': opts.pic || 'https://pic.bnghgs.cn/a.jpg?auth_key=1-2' })],
    '.eps-flag': [el({}, opts.badge || '更新中 · 7集')],
    '.score': [el({}, opts.score || '★ 8.5')],
  });
}
function listDoc(cards, opts = {}) {
  return doc({
    '.grid': [el({}, '', { 'a.card': cards })],
    '.pager[data-pages]': [el({ 'data-pages': String(opts.pages || 1), 'data-page': opts.page ? String(opts.page) : null }, '', {
      '.pg.cur': opts.cur == null ? [] : [el({}, String(opts.cur))],
    })],
  });
}

test('meta declares identity, domains and no unsupported requirements', () => {
  assert.equal(meta.id, 'zhenguojian.drama91');
  assert.equal(meta.name, '91短劇');
  assert.equal(meta.protocol, 1);
  assert.ok(meta.linkDomains.includes('91crdjai.com'));
  assert.equal(meta.requires, undefined);
});

test('catalog lists category feed, decrypts covers and validates pager', async () => {
  const cards = [
    card('/duanju/10813-suoqingzhou1/', '锁情咒'),
    card('/duanju/10813-suoqingzhou1/', 'dup'),
    card('/ad/1/', 'skip'),
    card('/duanju/8172-x/', ' '),
    card('/manju/9001-m/', '漫劇一', { badge: '連載中第8集超長角標', score: '★ 9.2' }),
  ];
  const { host, requests } = hostFor(() => body('LIST'), { LIST: listDoc(cards, { pages: 3, page: 2 }) });
  const source = plugin(host);
  const page = await source.catalog.list({ categoryId: 'duanju:hot', cursor: '2' }, CTX());
  assert.equal(requests[0].url, BASE + '/api/list/fragment?scope=category&key=duanju&sort=hot&page=2');
  assert.equal(page.items.length, 2);
  assert.equal(page.items[0].id, 'duanju/10813');
  assert.equal(page.items[0].title, '锁情咒');
  assert.equal(page.items[0].type, 'series');
  assert.equal(page.items[0].cover.url, 'https://pic.bnghgs.cn/a.jpg?auth_key=1-2');
  assert.equal(page.items[0].cover.headers.Referer, BASE + '/');
  assert.equal(page.items[0].cover.transform.type, 'aes-cbc');
  assert.equal(page.items[0].cover.transform.key, 'ZjVkOTY1ZGY3NTMzNjI3MA==');
  assert.equal(page.items[0].badge.length <= 8, true);
  assert.equal(page.items[0].score, 8.5);
  assert.equal(page.items[1].id, 'manju/9001');
  assert.equal(page.items[1].badge.length <= 8, true);
  assert.equal(page.next, '3');
});

test('catalog maps channels and rejects unknown categories', async () => {
  const { host, requests } = hostFor(() => body('LIST'), { LIST: listDoc([card('/manju/1-a/', 'a')], { pages: 1, page: 1 }) });
  const source = plugin(host);
  const page = await source.catalog.list({ categoryId: 'manju:new', cursor: '1' }, CTX());
  assert.equal(requests[0].url, BASE + '/api/list/fragment?scope=category&key=dongman-sm&sort=new&page=1');
  assert.equal(page.next, null);
  const zr = hostFor(() => body('LIST'), { LIST: listDoc([card('/zhenrenju/2-b/', 'b')]) });
  await plugin(zr.host).catalog.list({ categoryId: 'zhenrenju:hot' }, CTX());
  assert.equal(zr.requests[0].url, BASE + '/api/list/fragment?scope=category&key=zhibo-huifang&sort=hot&page=1');
  await assert.rejects(source.catalog.list({ categoryId: 'bogus' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
  const cats = await source.catalog.getCategories();
  assert.equal(cats.length, 8);
  assert.ok(cats.some(c => c.id === 'shipin:new'));
});

test('home sections include recommend hero, ranking and category', async () => {
  const hero = el({}, '', {
    '.sh-slide': [
      el({}, '', {
        '.sh-title': [el({}, ' 推薦劇 ')],
        '.sh-poster': [el({ 'data-src': 'https://pic.bnghgs.cn/h.jpg' })],
        '.sh-meta strong': [el({}, '★ 9.1')],
        '.sh-more': [el({ href: '/duanju/6666-hero/' })],
      }),
      el({}, '', {
        '.sh-title': [el({}, '無連結')],
        '.sh-poster': [el({ 'data-src': 'https://pic.bnghgs.cn/x.jpg' })],
      }),
    ],
  });
  const recommendDoc = doc({ 'main .shelf-hero': [hero] });
  const rankDoc = listDoc([card('/duanju/7001-rank/', '排行劇')], { pages: 1, page: 1 });
  const catDoc = listDoc([card('/duanju/7002-cat/', '分類劇')], { pages: 1, page: 1 });
  const { host, requests } = hostFor((req) => {
    if (req.url === BASE + '/') return body('REC');
    if (req.url === BASE + '/paihang/') return body('RANK');
    if (req.url.includes('/api/list/fragment')) return body('CAT');
    return body('', 404);
  }, { REC: recommendDoc, RANK: rankDoc, CAT: catDoc });
  const source = plugin(host);
  const res = await source.home.getSections({}, CTX());
  assert.deepEqual(res.items.map(s => s.id), ['recommend', 'ranking', 'duanju:hot']);
  assert.equal(res.items[0].layout, 'hero');
  assert.equal(res.items[0].items.length, 1);
  assert.equal(res.items[0].items[0].id, 'duanju/6666');
  assert.equal(res.items[0].items[0].title, '推薦劇');
  assert.equal(res.items[1].items[0].id, 'duanju/7001');
  assert.equal(res.items[2].items[0].id, 'duanju/7002');
  assert.equal(requests.length, 3);
});

test('listSection handles ranking pagination and unknown section', async () => {
  const { host, requests } = hostFor(() => body('RANK'), { RANK: listDoc([card('/duanju/7001-rank/', '排行劇')], { pages: 4, page: 2 }) });
  const source = plugin(host);
  const page = await source.home.listSection({ sectionId: 'ranking', cursor: '2' }, CTX());
  assert.equal(requests[0].url, BASE + '/paihang/page/2/');
  assert.equal(page.next, '3');
  await assert.rejects(source.home.listSection({ sectionId: 'nope' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
});

function detailDoc(opts = {}) {
  const slug = opts.slug || 'duanju/16717-nvjiaoliandebidiantebiexunlian/';
  const playBase = opts.playBase || BASE + '/' + slug;
  const data = opts.data || { id: '16717', playBase, likesNum: 88 };
  return doc({
    '#videoInitialData': [el({}, JSON.stringify(data))],
    '.detail-title': [el({}, ' 女教练的闭店特别训练 ')],
    '.d-poster': [el({}, '', { img: [el({ 'data-src': 'https://pic.bnghgs.cn/p.jpg?auth_key=1&t=2' })] })],
    '#viBody': [el({}, ' 深夜閉店後 ')],
    '.rv': [el({}, '9.3')],
    '.d-tags a': [el({}, '现代'), el({}, '都市'), el({}, '现代')],
    '.work-meta > div': [
      el({}, '', { dt: [el({}, '热度')], dd: [el({}, '1.2万')] }),
      el({}, '', { dt: [el({}, '发布')], dd: [el({}, '2026-12-01')] }),
    ],
    '.ep-grid a[href]': opts.eps || [
      el({ href: '/' + slug + '2/' }, '2'),
      el({ href: '/' + slug + '1/' }, '1'),
    ],
    '.ep-panel .sec-head': [el({}, opts.count || '共 2 集')],
    '.section': [el({}, '', { 'a.card': opts.related || [card('/duanju/16717-x/', 'same'), card('/duanju/8888-rel/', '相關')] })],
  });
}

test('detail parses metadata, episodes and related works', async () => {
  const slug = 'duanju/16717-nvjiaoliandebidiantebiexunlian/';
  const { host, requests } = hostFor(() => body('DETAIL'), { DETAIL: detailDoc({ slug }) });
  const source = plugin(host);
  const item = await source.media.getDetail({ id: 'duanju/16717' }, CTX());
  assert.equal(requests[0].url, BASE + '/duanju/16717/');
  assert.equal(item.id, 'duanju/16717');
  assert.equal(item.title, '女教练的闭店特别训练');
  assert.equal(item.description, '深夜閉店後\n發布：2026-12-01');
  assert.deepEqual(item.tags, ['现代', '都市']);
  assert.equal(item.score, 9.3);
  assert.deepEqual(item.stats, { hot: 12000, likes: 88 });
  assert.equal(item.cover.url, 'https://pic.bnghgs.cn/p.jpg?auth_key=1');
  assert.equal(item.cover.transform.type, 'aes-cbc');
  assert.deepEqual(item.playlists[0].episodes.map(e => e.id), ['duanju/16717:1', 'duanju/16717:2']);
  assert.equal(item.playlists[0].episodes[0].index, 1);
  assert.equal(item.playlists[0].episodes[1].episodeNumber, 2);
  assert.deepEqual(item.related.map(r => r.id), ['duanju/8888']);
});

test('detail accepts legacy numeric id and rejects upstream mismatches', async () => {
  const ok = hostFor(() => body('DETAIL'), { DETAIL: detailDoc({}) });
  const item = await plugin(ok.host).media.getDetail({ id: '16717' }, CTX());
  assert.equal(item.id, 'duanju/16717');
  assert.equal(ok.requests[0].url, BASE + '/duanju/16717/');

  const badBase = hostFor(() => body('DETAIL'), { DETAIL: detailDoc({ data: { id: '16717', playBase: BASE + '/duanju/9999-x/' } }) });
  await assert.rejects(plugin(badBase.host).media.getDetail({ id: 'duanju/16717' }, CTX()), e => e.code === 'UPSTREAM_CHANGED');

  const badCount = hostFor(() => body('DETAIL'), { DETAIL: detailDoc({ count: '共 3 集' }) });
  await assert.rejects(plugin(badCount.host).media.getDetail({ id: 'duanju/16717' }, CTX()), e => e.code === 'UPSTREAM_CHANGED');

  const badWrap = hostFor(() => body('DETAIL'), { DETAIL: detailDoc({ eps: [el({ href: '/duanju/9999/1/' }, '1')] }) });
  await assert.rejects(plugin(badWrap.host).media.getDetail({ id: 'duanju/16717' }, CTX()), e => e.code === 'UPSTREAM_CHANGED');

  const noTitle = hostFor(() => body('DETAIL'), { DETAIL: detailDoc({}) });
  noTitle.host.html.parse = () => doc({ '#videoInitialData': [el({}, JSON.stringify({ id: '16717', playBase: BASE + '/duanju/16717/' }))] });
  await assert.rejects(plugin(noTitle.host).media.getDetail({ id: 'duanju/16717' }, CTX()), e => e.code === 'UPSTREAM_CHANGED');

  await assert.rejects(plugin(ok.host).media.getDetail({ id: 'bad' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
});

test('playback posts episode request, returns HLS and forwards CDN headers', async () => {
  const payload = {
    status: 1,
    data: {
      id: '16717', n: '4', manifest_method: 'GET', streams: { main: M3U8 },
      cdn: { m3u8Enabled: true, authKey: 'x-cdn-auth', authValue: 'secret-token', app: 3 },
    },
  };
  const { host, requests } = hostFor(() => body(JSON.stringify(payload)));
  const source = plugin(host);
  const res = await source.media.resolvePlayback({ episodeId: 'duanju/16717:4' }, CTX());
  assert.equal(requests[0].url, BASE + '/api/videos/16717/episodes/4/playback');
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].body, '{}');
  assert.equal(requests[0].headers.Origin, BASE);
  assert.equal(requests[0].headers.Referer, BASE + '/');
  assert.equal(res.streams[0].format, 'hls');
  assert.equal(res.streams[0].url, M3U8);
  assert.equal(res.streams[0].headers.Referer, BASE + '/');
  assert.equal(res.streams[0].headers['x-cdn-auth'], 'secret-token');
  assert.equal(res.streams[0].headers['x-cdn-app'], '3');
  assert.equal(typeof res.expiresAt, 'number');
});

test('playback accepts legacy episode id and omits CDN headers when disabled', async () => {
  const payload = { status: 1, data: { id: '16717', ep: 2, manifest_method: 'GET', streams: { main: M3U8 } } };
  const { host, requests } = hostFor(() => body(JSON.stringify(payload)));
  const res = await plugin(host).media.resolvePlayback({ episodeId: '16717:2' }, CTX());
  assert.equal(requests[0].url, BASE + '/api/videos/16717/episodes/2/playback');
  assert.equal(res.streams[0].headers['x-cdn-auth'], undefined);
});

test('playback rejects invalid params and inconsistent upstream responses', async () => {
  const ok = hostFor(() => body(JSON.stringify({ status: 1, data: { id: '16717', n: '1', manifest_method: 'GET', streams: { main: M3U8 } } })));
  const source = plugin(ok.host);
  await assert.rejects(source.media.resolvePlayback({}, CTX()), e => e.code === 'INVALID_ARGUMENT');
  await assert.rejects(source.media.resolvePlayback({ episodeId: 'abc' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
  await assert.rejects(source.media.resolvePlayback({ episodeId: 'duanju/16717:x' }, CTX()), e => e.code === 'INVALID_ARGUMENT');

  const cases = [
    { payload: { status: 0, data: {} }, code: 'NOT_FOUND' },
    { payload: { status: 1, data: { id: '16717', n: '1', manifest_method: 'GET', streams: {} } }, code: 'NOT_FOUND' },
    { payload: { status: 1, data: { id: '9999', n: '1', manifest_method: 'GET', streams: { main: M3U8 } } }, code: 'UPSTREAM_CHANGED' },
    { payload: { status: 1, data: { id: '16717', n: '2', manifest_method: 'GET', streams: { main: M3U8 } } }, code: 'UPSTREAM_CHANGED' },
    { payload: { status: 1, data: { id: '16717', n: '1', manifest_method: 'POST', streams: { main: M3U8 } } }, code: 'UPSTREAM_CHANGED' },
    { payload: { status: 1, data: { id: '16717', n: '1', manifest_method: 'GET', streams: { main: 'not-a-url' } } }, code: 'UPSTREAM_CHANGED' },
  ];
  for (const c of cases) {
    const h = hostFor(() => body(JSON.stringify(c.payload)));
    await assert.rejects(plugin(h.host).media.resolvePlayback({ episodeId: 'duanju/16717:1' }, CTX()), e => e.code === c.code);
  }
  const badCdn = hostFor(() => body(JSON.stringify({ status: 1, data: { id: '16717', n: '1', manifest_method: 'GET', streams: { main: M3U8 }, cdn: { m3u8Enabled: true, authKey: 'wrong', authValue: 'x', app: 1 } } })));
  await assert.rejects(plugin(badCdn.host).media.resolvePlayback({ episodeId: 'duanju/16717:1' }, CTX()), e => e.code === 'UPSTREAM_CHANGED');
});

test('search parses HTML result pages and validates pager', async () => {
  const cards = [card('/duanju/16717-nv/', '女教练的闭店特别训练'), card('/duanju/16717-nv/', 'dup'), card('/manju/200-a/', '漫劇')];
  const searchDoc = doc({
    '.grid[data-search-result-count]': [el({}, '', { 'a.card': cards })],
    '.pager[data-pages]': [el({ 'data-pages': '5', 'data-page': '1' })],
  });
  const { host, requests } = hostFor(() => body('SEARCH'), { SEARCH: searchDoc });
  const source = plugin(host);
  const res = await source.search.search({ query: '女教练' }, CTX());
  assert.equal(requests[0].url, BASE + '/search/' + encodeURIComponent('女教练') + '/');
  assert.equal(res.items.length, 2);
  assert.equal(res.items[0].id, 'duanju/16717');
  assert.equal(res.next, '2');

  const page2 = hostFor(() => body('SEARCH2'), {
    SEARCH2: doc({
      '.grid[data-search-result-count]': [el({}, '', { 'a.card': [card('/duanju/3-a/', 'c')] })],
      '.pager[data-pages]': [el({ 'data-pages': '5', 'data-page': '2' })],
    }),
  });
  const res2 = await plugin(page2.host).search.search({ query: '女教练', cursor: '2' }, CTX());
  assert.equal(page2.requests[0].url, BASE + '/search/' + encodeURIComponent('女教练') + '/2/');
  assert.equal(res2.next, '3');

  const page5 = hostFor(() => body('SEARCH5'), {
    SEARCH5: doc({
      '.grid[data-search-result-count]': [el({}, '', { 'a.card': [card('/duanju/3-a/', 'c')] })],
      '.pager[data-pages]': [el({ 'data-pages': '5', 'data-page': '5' })],
    }),
  });
  const last = await plugin(page5.host).search.search({ query: 'x', cursor: '5' }, CTX());
  assert.equal(last.next, null);

  const blank = await source.search.search({ query: '  ' }, CTX());
  assert.deepEqual(blank.items, []);
  assert.equal(blank.next, null);

  const mismatch = hostFor(() => body('SEARCH'), {
    SEARCH: doc({
      '.grid[data-search-result-count]': [el({}, '', { 'a.card': [card('/duanju/3-a/', 'c')] })],
      '.pager[data-pages]': [el({ 'data-pages': '5', 'data-page': '1' })],
    }),
  });
  await assert.rejects(plugin(mismatch.host).search.search({ query: 'x', cursor: '2' }, CTX()), e => e.code === 'UPSTREAM_CHANGED');
});
