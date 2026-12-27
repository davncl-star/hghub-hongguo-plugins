import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/koreanbj_recording.js';
import { createHost, context } from './helpers.mjs';

const BASE = 'https://koreanbj.club';
const CTX = () => context();
const body = (data, status = 200) => ({ data, status, headers: {} });

function feedHtml(cards, opts = {}) {
  const next = opts.next ? '<a class="next page-numbers" href="' + opts.nextHref + '">Next</a>' : '';
  return '<html><head><title>' + (opts.title || 'Korean BJ - KBJ recordings') + '</title></head><body>'
    + '<form id="searchform"></form><div class="videos-list">'
    + cards.map(c => '<article class="loop-video">'
      + '<a href="' + (c.href || '/video/' + c.id + '/') + '"' + (c.anchorTitle === undefined ? ' title="' + c.title + '"' : c.anchorTitle === '' ? '' : ' title="' + c.anchorTitle + '"') + '>'
      + '<div class="post-thumbnail"><img src="/placeholder.png" data-src="' + (c.cover === undefined ? 'https://img.koreanbj.club/' + c.id + '.webp' : c.cover) + '" /></div></a>'
      + (c.useHeader ? '<header class="entry-header">' + c.useHeader + '</header>' : '')
      + '<span class="duration">' + (c.duration || '33:08') + '</span>'
      + '<span class="views">' + (c.views || '341K') + '</span>'
      + '</article>').join('')
    + '</div><div class="pagination">' + next + '</div></body></html>';
}

function detailHtml(opts = {}) {
  const title = opts.title === undefined ? 'KBJ 테스트 영상' : opts.title;
  const image = opts.image === undefined ? 'https://img.koreanbj.club/cover.jpg' : opts.image;
  const embed = opts.embed === undefined
    ? '<iframe src="https://31cek.xyz/embed/kbj.php?url=https://kbj.31cek.xyz/self/data/195566.mp4&amp;poster=x"></iframe>'
    : opts.embed;
  return '<html><head>'
    + (title ? '<meta property="og:title" content="' + title + '">' : '')
    + (image ? '<meta property="og:image" content="' + image + '">' : '')
    + '<meta property="og:description" content="설명 텍스트">'
    + '</head><body>'
    + (title ? '<h2 class="entry-title" itemprop="name">' + title + '</h2>' : '')
    + '<div class="tags-list">' + (opts.tags || ['Korean', 'BJ']).map(t => '<a href="/tag/' + t + '/">' + t + '</a>').join('') + '</div>'
    + (embed || '') + (opts.video || '')
    + '</body></html>';
}

function rot13(value) {
  return value.replace(/[a-zA-Z]/g, ch => {
    const code = ch.charCodeAt(0);
    const base = code >= 97 ? 97 : 65;
    return String.fromCharCode(((code - base + 13) % 26) + base);
  });
}

function encodeLegacy(config) {
  const first = Buffer.from(JSON.stringify(config), 'utf8').toString('base64');
  const shifted = [...first].reverse().map(ch => String.fromCharCode(ch.charCodeAt(0) + 3)).join('');
  const second = Buffer.from(shifted, 'utf8').toString('base64');
  return rot13(second.slice(0, 4) + '!!' + second.slice(4));
}

function router(over = {}) {
  return (request) => {
    const url = new URL(request.url);
    if (url.hostname === '31cek.xyz' || url.hostname === 'kbj.31cek.xyz' || url.hostname === 'io12379storege.xyz') {
      return body(over.embed ? over.embed(request, url) : '<html><body>plyr</body></html>');
    }
    if (url.hostname !== 'koreanbj.club') return body('', 404);
    if (url.pathname.startsWith('/video/')) {
      if (over.detail) return over.detail(request, url);
      return body(detailHtml());
    }
    return body(feedHtml([{ id: 'kbj-001', title: '첫번째 영상' }, { id: 'kbj-002', title: '두번째 영상', views: '12.5K', duration: '1:02:03' }], {
      next: url.pathname === '/' && url.searchParams.get('filter') === 'most-viewed' && !url.searchParams.get('paged') && !url.searchParams.get('s'),
      nextHref: '/page/2/',
    }));
  };
}

test('meta declares identity and domains', () => {
  assert.equal(meta.id, 'zhenguojian.koreanbjrecording');
  assert.equal(meta.name, 'KoreanBJ 錄播');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.equal(meta.kind, 'source');
  assert.ok(meta.linkDomains.includes('koreanbj.club'));
  assert.ok(meta.homepage.includes('koreanbj.club'));
});

test('home lists popular and latest feeds with parsed cards', async () => {
  const { host, requests } = createHost(router());
  const source = plugin(host);
  const sections = await source.home.getSections({}, CTX());
  assert.deepEqual(sections.items.map(s => s.id), ['popular', 'latest']);
  assert.equal(sections.next, null);
  const first = sections.items[0];
  assert.equal(first.layout, 'grid');
  assert.equal(first.imageAspect, 'landscape');
  assert.deepEqual(first.items.map(i => i.id), ['kbj-001', 'kbj-002']);
  const card = first.items[0];
  assert.equal(card.title, '첫번째 영상');
  assert.equal(card.type, 'movie');
  assert.deepEqual(card.cover, { url: 'https://img.koreanbj.club/kbj-001.webp', headers: { Referer: BASE + '/' } });
  assert.equal(card.durationSec, 1988);
  assert.equal(card.stats.plays, 341000);
  assert.equal(first.items[1].durationSec, 3723);
  assert.equal(first.items[1].stats.plays, 12500);
  assert.ok(requests.some(r => r.url === BASE + '/?filter=most-viewed'));
  assert.ok(requests.some(r => r.url === BASE + '/?filter=latest'));
  assert.ok(requests.every(r => r.headers.Referer === BASE + '/'));
});

test('feed pagination follows next page cursor', async () => {
  const { host, requests } = createHost((request) => {
    const url = new URL(request.url);
    if (url.pathname === '/page/2/') {
      return body(feedHtml([{ id: 'kbj-003', title: '셋째' }]));
    }
    return body(feedHtml([{ id: 'kbj-001', title: '첫째' }], { next: true, nextHref: '/page/2/' }));
  });
  const source = plugin(host);
  const page1 = await source.home.listSection({ sectionId: 'popular' }, CTX());
  assert.deepEqual(page1.items.map(i => i.id), ['kbj-001']);
  assert.equal(page1.next, '2');
  const page2 = await source.home.listSection({ sectionId: 'popular', cursor: '2' }, CTX());
  assert.deepEqual(page2.items.map(i => i.id), ['kbj-003']);
  assert.equal(page2.next, null);
  assert.equal(requests[1].url, BASE + '/page/2/?filter=most-viewed');
  await assert.rejects(() => source.home.listSection({ sectionId: 'nope' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
  await assert.rejects(() => source.home.listSection({ sectionId: 'popular', cursor: 'x' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
});

test('catalog exposes feeds and defaults to popular', async () => {
  const { host, requests } = createHost(router());
  const source = plugin(host);
  const cats = await source.catalog.getCategories();
  assert.deepEqual(cats, [{ id: 'popular', label: '熱門' }, { id: 'latest', label: '最新' }]);
  const page = await source.catalog.list({ categoryId: 'unknown' }, CTX());
  assert.equal(page.items.length, 2);
  assert.equal(page.next, '2');
  assert.equal(requests[0].url, BASE + '/?filter=most-viewed');
});

test('search handles empty query, sort filter and paging', async () => {
  const { host, requests } = createHost(router());
  const source = plugin(host);
  const empty = await source.search.search({ query: '   ' }, CTX());
  assert.deepEqual(empty, { items: [], next: null });
  assert.equal(requests.length, 0);
  assert.deepEqual(source.search.getFilters()[0].options.map(o => o.id), ['latest', 'most-viewed', 'longest']);
  const res = await source.search.search({ query: ' Korean ', filters: { sort: 'most-viewed' } }, CTX());
  assert.equal(res.items.length, 2);
  assert.equal(requests[0].url, BASE + '/?s=Korean&filter=most-viewed');
  assert.equal(requests[0].headers.Referer, BASE + '/');
  await source.search.search({ query: 'Korean', cursor: '2' }, CTX());
  assert.equal(requests[1].url, BASE + '/?s=Korean&filter=latest&paged=2');
  await assert.rejects(() => source.search.search({ query: 'Korean', filters: { sort: 'bogus' } }, CTX()), e => e.code === 'INVALID_ARGUMENT');
});

test('card skips placeholder covers and falls back to header title', async () => {
  const html = feedHtml([
    { id: 'kbj-010', cover: '/placeholder.png', anchorTitle: '', useHeader: '제목 <span>보강</span>' },
    { id: 'kbj-011', href: 'https://evil.example/video/kbj-012/', title: 'excluded' },
    { id: 'kbj-013', title: 'keep', anchorTitle: '앵커 제목' },
  ]);
  const { host } = createHost((request) => {
    const url = new URL(request.url);
    if (url.pathname !== '/video/kbj-010/') return body(html);
    return body(feedHtml([]));
  });
  const source = plugin(host);
  const page = await source.home.listSection({ sectionId: 'popular' }, CTX());
  assert.deepEqual(page.items.map(i => i.id), ['kbj-010', 'kbj-013']);
  assert.equal(page.items[0].cover, undefined);
  assert.equal(page.items[0].title, '제목 보강');
  assert.equal(page.items[1].title, '앵커 제목');
});

test('non-site pages and HTTP failures raise typed errors', async () => {
  const challenge = '<html><head><title>Just a moment...</title></head><body>cf</body></html>';
  const { host } = createHost(() => body(challenge));
  const source = plugin(host);
  await assert.rejects(() => source.home.listSection({ sectionId: 'popular' }, CTX()), e => e.code === 'UPSTREAM_CHANGED');
  const failed = createHost(() => body('error', 503));
  const source2 = plugin(failed.host);
  await assert.rejects(() => source2.home.getSections({}, CTX()), e => e.code === 'UPSTREAM_ERROR');
});

test('detail maps title, cover, description and tags', async () => {
  const { host, requests } = createHost(router());
  const source = plugin(host);
  const detail = await source.media.getDetail({ id: 'kbj-001' }, CTX());
  assert.equal(detail.id, 'kbj-001');
  assert.equal(detail.title, 'KBJ 테스트 영상');
  assert.equal(detail.type, 'movie');
  assert.equal(detail.description, '설명 텍스트');
  assert.deepEqual(detail.tags, ['Korean', 'BJ']);
  assert.deepEqual(detail.cover, { url: 'https://img.koreanbj.club/cover.jpg', headers: { Referer: BASE + '/' } });
  assert.deepEqual(detail.playlists, [{ id: 'main', label: '預設', episodes: [{ id: 'kbj-001', index: 1, episodeNumber: 1, label: '播放', title: 'KBJ 테스트 영상' }] }]);
  assert.equal(requests[0].url, BASE + '/video/kbj-001/');
  await assert.rejects(() => source.media.getDetail({ id: 'bad/id' }, CTX()), e => e.code === 'INVALID_ARGUMENT');
});

test('detail 404 and missing title are NOT_FOUND', async () => {
  const notFound = createHost((request) => {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/video/')) return body('nope', 404);
    return body(detailHtml());
  });
  await assert.rejects(() => plugin(notFound.host).media.getDetail({ id: 'kbj-001' }, CTX()), e => e.code === 'NOT_FOUND');
  const noTitle = createHost(() => body(detailHtml({ title: '', image: '' })));
  await assert.rejects(() => plugin(noTitle.host).media.getDetail({ id: 'kbj-001' }, CTX()), e => e.code === 'NOT_FOUND');
});

test('resolvePlayback resolves kbj.php embed mp4 as progressive', async () => {
  const { host, requests } = createHost(router());
  const source = plugin(host);
  const res = await source.media.resolvePlayback({ mediaId: 'kbj-001' }, CTX());
  assert.equal(res.streams.length, 1);
  const stream = res.streams[0];
  assert.equal(stream.kind, 'media');
  assert.equal(stream.format, 'progressive');
  assert.equal(stream.label, '原畫');
  assert.equal(stream.url, 'https://kbj.31cek.xyz/self/data/195566.mp4');
  assert.equal(stream.headers.Referer, BASE + '/video/kbj-001/');
  assert.equal(requests.length, 2);
  const embedReq = requests[1];
  assert.ok(embedReq.url.startsWith('https://31cek.xyz/embed/kbj.php?'));
  assert.equal(embedReq.headers.Referer, BASE + '/video/kbj-001/');
  assert.equal(embedReq.responseType, 'text');
});

test('resolvePlayback supports direct mp4 video player', async () => {
  const html = detailHtml({ embed: '', video: '<video id="player"><source src="https://cdn.other.example/videos/777.mp4"></video>' });
  const { host } = createHost((request) => body(html));
  const source = plugin(host);
  const res = await source.media.resolvePlayback({ mediaId: 'kbj-001' }, CTX());
  assert.deepEqual({ format: res.streams[0].format, url: res.streams[0].url, ref: res.streams[0].headers.Referer }, {
    format: 'progressive',
    url: 'https://cdn.other.example/videos/777.mp4',
    ref: BASE + '/video/kbj-001/',
  });
});

test('resolvePlayback decodes legacy io12379storege embed config', async () => {
  const config = { source: 'https://cdn.legacy.example/hls/master.m3u8?token=abc' };
  const html = detailHtml({
    embed: '',
    video: '<script>document.querySelector("#player").setAttribute("src", "https://io12379storege.xyz/e/ab12cd/")</script>',
  });
  const embedHtml = '<html><body><script type="application/json">' + JSON.stringify([encodeLegacy(config)]) + '</script></body></html>';
  const { host } = createHost((request) => {
    if (request.url.startsWith('https://io12379storege.xyz/e/ab12cd/')) return body(embedHtml);
    return body(html);
  });
  const source = plugin(host);
  const res = await source.media.resolvePlayback({ mediaId: 'kbj-001' }, CTX());
  assert.equal(res.streams.length, 1);
  assert.equal(res.streams[0].format, 'hls');
  assert.equal(res.streams[0].url, config.source);
  assert.equal(res.streams[0].headers.Referer, 'https://io12379storege.xyz/e/ab12cd/');
});

test('resolvePlayback rejects unsupported and missing playable media', async () => {
  const plain = createHost(() => body(detailHtml({ embed: '', video: '' })));
  await assert.rejects(() => plugin(plain.host).media.resolvePlayback({ mediaId: 'kbj-001' }, CTX()), e => e.code === 'UNSUPPORTED');
  const bad = createHost(() => body(detailHtml({ embed: '<iframe src="https://evil.example/embed/other.php?url=https://x.example/a.mp4"></iframe>' })));
  await assert.rejects(() => plugin(bad.host).media.resolvePlayback({ mediaId: 'kbj-001' }, CTX()), e => e.code === 'UNSUPPORTED');
});

test('matchUrl recognises video links', () => {
  const { host } = createHost(router());
  const source = plugin(host);
  assert.deepEqual(source.media.matchUrl({ url: 'https://koreanbj.club/video/kbj-001/' }), { mediaId: 'kbj-001', episodeId: 'kbj-001' });
  assert.deepEqual(source.media.matchUrl({ url: 'https://www.koreanbj.club/video/kbj-001?x=1' }), { mediaId: 'kbj-001', episodeId: 'kbj-001' });
  assert.equal(source.media.matchUrl({ url: 'https://evil.example/video/kbj-001/' }), null);
  assert.equal(source.media.matchUrl({ url: 'https://koreanbj.club/tag/foo/' }), null);
  assert.equal(source.media.matchUrl({ url: 'not a url' }), null);
});
