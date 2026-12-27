import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import plugin, { meta } from '../src/rouvideo-drama.js';
import { createHost, context } from './helpers.mjs';

const ID = 'cmy4nkuph0000s6s7ynkhnl28';
const EP1 = 'cmy4nl7z30001s6s714rfipod';
const EP2 = 'cmy4nl7z30002s6s714rfipoe';
const BASE = 'https://rou.video';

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
  host.html.parse = (html) => docs[html] || doc({});
  return { host, requests };
}
const CTX = () => context();
const body = (data) => ({ data, status: 200, headers: {} });

function card(id, title, opts = {}) {
  return el({ href: '/s/' + id }, ' ' + title + ' AI短劇 ' , {
    h3: [el({}, ' ' + title + ' ')],
    img: [el({ src: opts.cover || 'https://v.rn252.xyz/m/a.jpg' })],
  });
}
function mainNode(cards, opts = {}) {
  const links = opts.links || cards.map(c => el({ href: c.attr('href') }));
  return el({}, '', { 'a[href]': cards, ...opts.children });
}
function seriesDoc(cards, opts = {}) {
  const pages = opts.pageLinks || [];
  const links = [
    ...cards.map(c => el({ href: c.attr('href') })),
    ...pages.map(href => el({ href })),
  ];
  return doc({
    main: [el({}, '', { 'a[href]': cards })],
    'main a[href]': links,
  });
}
function homeDoc(cards) {
  const section = el({}, '', {
    h2: [el({}, 'AI短劇')],
    'a[href]': cards,
  });
  return doc({
    main: [el({}, '', { 'a[href]': cards })],
    'main section': [section],
  });
}

test('meta declares identity, domains and segment transform requirement', () => {
  assert.equal(meta.id, 'zhenguojian.rouvideodrama');
  assert.equal(meta.name, '肉視頻短劇');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.deepEqual(meta.linkDomains, ['rou.video']);
  assert.deepEqual(meta.requires, [{ type: 'feature', name: 'transform.segment' }]);
});

test('home sections parse recommend and latest with AI短劇 cards only', async () => {
  const cards = [
    card(ID, '叔叔不可以'),
    card(ID, 'dup'),
    el({ href: '/s/short' }, 'AI短劇', { h3: [el({}, 'bad id')], img: [el({ src: 'https://v.rn252.xyz/m/x.jpg' })] }),
    el({ href: '/v/' + EP1 }, 'AI短劇', { h3: [el({}, 'video')], img: [el({ src: 'https://v.rn252.xyz/m/x.jpg' })] }),
    el({ href: '/s/' + EP2 }, '不是短劇', { h3: [el({}, 'no tag')], img: [el({ src: 'https://v.rn252.xyz/m/x.jpg' })] }),
    el({ href: '/s/' + EP2 }, 'AI短劇', { h3: [el({}, 'no cover')], img: [] }),
  ];
  const { host, requests } = hostFor((req) => {
    if (req.url === BASE + '/home') return body('HOME');
    if (req.url === BASE + '/series?tag=' + encodeURIComponent('AI短劇') + '&page=1') return body('SERIES');
    return body('', 404);
  }, { HOME: homeDoc(cards), SERIES: seriesDoc(cards, { pageLinks: ['/series?tag=x&page=3'] }) });
  const source = plugin(host);
  const res = await source.home.getSections({}, CTX());
  assert.equal(requests[0].url, BASE + '/home');
  assert.deepEqual(res.items.map(s => s.id), ['recommend', 'latest']);
  assert.equal(res.items[0].items.length, 1);
  assert.equal(res.items[0].items[0].id, ID);
  assert.equal(res.items[0].items[0].title, '叔叔不可以');
  assert.equal(res.items[0].items[0].type, 'series');
  assert.equal(res.items[0].items[0].cover.url, 'https://v.rn252.xyz/m/a.jpg');
  assert.equal(res.items[0].items[0].cover.headers.Referer, BASE + '/');
  assert.equal(res.items[1].next, '2');
});

test('recommend fails when the AI短劇 section is missing or empty', async () => {
  const empty = hostFor(() => body('HOME'), { HOME: doc({ main: [el({})], 'main section': [] }) });
  await assert.rejects(plugin(empty.host).home.listSection({ sectionId: 'recommend' }, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  const later = await plugin(empty.host).home.listSection({ sectionId: 'recommend', cursor: '2' }, CTX());
  assert.deepEqual(later.items, []);
  assert.equal(later.next, null);
});

test('catalog exposes tag categories and paginates series lists', async () => {
  const cards = [card(ID, '叔叔不可以')];
  const { host, requests } = hostFor(() => body('SERIES'), {
    SERIES: seriesDoc(cards, { pageLinks: ['/series?tag=x&page=5'] }),
  });
  const source = plugin(host);
  const cats = await source.catalog.getCategories();
  assert.deepEqual(cats.map(c => c.id), ['latest', 'tag:AI短劇', 'tag:現代', 'tag:都市', 'tag:熟女']);
  const page2 = await source.catalog.list({ categoryId: 'tag:都市', cursor: '2' }, CTX());
  assert.equal(requests[0].url, BASE + '/series?tag=' + encodeURIComponent('都市') + '&page=2');
  assert.equal(page2.items.length, 1);
  assert.equal(page2.next, '3');
  await source.catalog.list({ categoryId: 'latest' }, CTX());
  assert.equal(requests[1].url, BASE + '/series?tag=' + encodeURIComponent('AI短劇') + '&page=1');
  await assert.rejects(source.catalog.list({ categoryId: 'tag:不存在' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
  await assert.rejects(source.catalog.list({ categoryId: 'latest', cursor: '0' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
});

test('list page 1 fails on empty results while later pages stay empty', async () => {
  const { host } = hostFor(() => body('EMPTY'), { EMPTY: seriesDoc([]) });
  const source = plugin(host);
  await assert.rejects(source.catalog.list({ categoryId: 'latest' }, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  const later = await source.catalog.list({ categoryId: 'latest', cursor: '2' }, CTX());
  assert.deepEqual(later.items, []);
  assert.equal(later.next, null);
});

test('search encodes query and keeps pagination', async () => {
  const cards = [card(ID, '叔叔不可以')];
  const { host, requests } = hostFor(() => body('SEARCH'), {
    SEARCH: seriesDoc(cards, { pageLinks: ['/search?q=x&tab=series&page=4'] }),
  });
  const source = plugin(host);
  const res = await source.search.search({ query: '叔叔' }, CTX());
  assert.equal(requests[0].url, BASE + '/search?q=' + encodeURIComponent('叔叔') + '&tab=series&page=1');
  assert.equal(res.items.length, 1);
  assert.equal(res.next, '2');
  const blank = await source.search.search({ query: '  ' }, CTX());
  assert.deepEqual(blank.items, []);
  assert.equal(blank.next, null);
  await assert.rejects(source.search.search({ query: 'x', cursor: 'abc' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
});

function detailDoc(opts = {}) {
  const chapters = opts.chapters || [
    { id: EP2, text: '第 2 集 12 分鐘' },
    { id: EP1, text: '第 1 集 11 分鐘' },
  ];
  const gridLinks = chapters.map(c => el({ href: '/v/' + c.id }, c.text));
  const grid = el({}, '', { h2: [el({}, '選集')], 'a[href^="/v/"]': gridLinks });
  return doc({
    h1: [el({}, ' 叔叔不可以 ')],
    'meta[property="og:image"]': [el({ content: opts.cover !== undefined ? opts.cover : 'https://v.rn252.1252.xyz/m/a.jpg?t=9' })],
    'meta[name="description"]': [el({ content: ' 簡介內容 ' })],
    'main section': opts.noGrid ? [] : [grid],
  });
}

test('detail parses metadata and contiguous sorted episodes', async () => {
  const { host, requests } = hostFor(() => body('DETAIL'), { DETAIL: detailDoc() });
  const item = await plugin(host).media.getDetail({ id: ID }, CTX());
  assert.equal(requests[0].url, BASE + '/s/' + ID);
  assert.equal(item.id, ID);
  assert.equal(item.title, '叔叔不可以');
  assert.equal(item.description, '簡介內容');
  assert.equal(item.cover.url, 'https://v.rn252.1252.xyz/m/a.jpg');
  assert.equal(item.episodeCount, 2);
  assert.deepEqual(item.playlists[0].episodes.map(e => e.id), [EP1, EP2]);
  assert.deepEqual(item.playlists[0].episodes.map(e => e.index), [1, 2]);
  assert.equal(item.playlists[0].episodes[0].episodeNumber, 1);
  assert.equal(item.playlists[0].episodes[0].title, '第 1 集');
  assert.equal(item.playlists[0].episodes[1].label, '2');
});

test('detail rejects bad ids and malformed pages', async () => {
  const ok = hostFor(() => body('DETAIL'), { DETAIL: detailDoc() });
  const source = plugin(ok.host);
  await assert.rejects(source.media.getDetail({ id: 'bad' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
  await assert.rejects(source.media.getDetail({}, CTX()), e => e.code === 'INVALID_ARGUMENT');

  const noGrid = hostFor(() => body('DETAIL'), { DETAIL: detailDoc({ noGrid: true }) });
  await assert.rejects(plugin(noGrid.host).media.getDetail({ id: ID }, CTX()), e => e.code === 'UPSTREAM_CHANGED');

  const gap = hostFor(() => body('DETAIL'), {
    DETAIL: detailDoc({ chapters: [{ id: EP1, text: '第 1 集' }, { id: EP2, text: '第 3 集' }] }),
  });
  await assert.rejects(plugin(gap.host).media.getDetail({ id: ID }, CTX()), e => e.code === 'UPSTREAM_CHANGED');

  const dup = hostFor(() => body('DETAIL'), {
    DETAIL: detailDoc({ chapters: [{ id: EP1, text: '第 1 集' }, { id: EP1, text: '第 2 集' }] }),
  });
  await assert.rejects(plugin(dup.host).media.getDetail({ id: ID }, CTX()), e => e.code === 'UPSTREAM_CHANGED');

  const badText = hostFor(() => body('DETAIL'), {
    DETAIL: detailDoc({ chapters: [{ id: EP1, text: '從第 1 集開始' }] }),
  });
  await assert.rejects(plugin(badText.host).media.getDetail({ id: ID }, CTX()), e => e.code === 'UPSTREAM_CHANGED');

  const noCover = hostFor(() => body('DETAIL'), { DETAIL: detailDoc({ cover: '' }) });
  await assert.rejects(plugin(noCover.host).media.getDetail({ id: ID }, CTX()), e => e.code === 'UPSTREAM_CHANGED');
});

test('playback returns PNG-HLS stream with transforms and referer', async () => {
  const { host } = hostFor(() => body(''));
  const res = await plugin(host).media.resolvePlayback({ episodeId: EP1 }, CTX());
  assert.equal(res.streams.length, 1);
  assert.equal(res.streams[0].url, BASE + '/api/hls/' + EP1);
  assert.equal(res.streams[0].format, 'hls');
  assert.equal(res.streams[0].kind, 'media');
  assert.equal(res.streams[0].headers.Referer, BASE + '/v/' + EP1);
  assert.deepEqual(res.streams[0].transforms, {
    playlist: { type: 'plugin', name: 'rou-png-hls' },
    segment: { type: 'plugin', name: 'rou-png-hls' },
  });
  assert.equal(typeof res.expiresAt, 'number');
  await assert.rejects(plugin(host).media.resolvePlayback({ episodeId: 'bad' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
  await assert.rejects(plugin(host).media.resolvePlayback({}, CTX()), e => e.code === 'INVALID_ARGUMENT');
});

test('matchUrl maps series URLs only', () => {
  const source = plugin(hostFor(() => body('')).host);
  assert.deepEqual(source.media.matchUrl({ url: BASE + '/s/' + ID }), { mediaId: ID });
  assert.deepEqual(source.media.matchUrl({ url: BASE + '/s/' + ID + '/' }), { mediaId: ID });
  assert.equal(source.media.matchUrl({ url: BASE + '/v/' + EP1 }), null);
  assert.equal(source.media.matchUrl({ url: 'https://example.com/s/' + ID }), null);
  assert.equal(source.media.matchUrl({ url: 'not a url' }), null);
});

function png(chunks) {
  const parts = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])];
  for (const [type, payload] of chunks) {
    const header = Buffer.alloc(8);
    header.writeUInt32BE(payload.length, 0);
    header.write(type, 4, 'latin1');
    parts.push(header, payload, Buffer.alloc(4));
  }
  return new Uint8Array(Buffer.concat(parts));
}

test('transformResource decodes PNG-wrapped playlist and segment', () => {
  const source = plugin(hostFor(() => body('')).host);
  const playlist = png([['roUd', Buffer.concat([Buffer.from([1]), deflateSync(Buffer.from('#EXTM3U\n#EXT-X-VERSION:3\n#EXTINF:6.29,\nhttps://v2.xajh79.xyz/hls/x/C-000.png?auth=abc\n'))])]]);
  const out = source.transformResource({ kind: 'playlist', data: playlist });
  const text = new TextDecoder().decode(out.data);
  assert.match(text, /^#EXTM3U/);
  assert.match(text, /C-000\.png/);
  assert.equal(out.contentType, 'application/vnd.apple.mpegurl');

  const tsPayload = Buffer.alloc(188 * 2 + 1);
  for (let i = 1; i < tsPayload.length; i += 188) tsPayload[i] = 0x47;
  const seg = source.transformResource({ kind: 'segment', data: png([['roUd', tsPayload]]) });
  assert.equal(seg.data[0], 0x47);
  assert.equal((seg.data.length % 188), 0);
  assert.equal(seg.contentType, 'video/mp2t');
  assert.throws(() => source.transformResource({ kind: 'playlist', data: png([['roUd', Buffer.from('junk')]]) }));
  const raw = new Uint8Array([1, 2, 3]);
  assert.deepEqual(Array.from(source.transformResource({ kind: 'unknown', data: raw }).data), [1, 2, 3]);
});
