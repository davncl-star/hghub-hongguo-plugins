import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/hentaihaven.js';
import { createHost, context } from './helpers.mjs';

const ctx = () => context();
const SLUG = 'sample-title';
const ROW = {
  id: 1, date: '2026-11-23T17:29:05', slug: SLUG,
  title: { rendered: 'Sample Title' },
  meta: { vraven_remote_thumbnail: 'images/c/z/i/s_0a94ce85036558e6.jpg' }
};

function el(attrs = {}, text = '') {
  return {
    attr(name) { return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null; },
    text() { return text; },
    textContent: text
  };
}
function doc(map = {}) {
  return {
    select(sel) { return map[sel] || []; },
    first(sel) { return (map[sel] || [])[0] || null; }
  };
}
const WATCH_DOC = doc({
  'h1': [el({}, 'Sample Title')],
  'meta[property="og:image"]': [el({ content: 'https://coverlanyvd.org/storage/x/thumbnail.webp' })],
  ['a[href*="/watch/' + SLUG + '/episode-"]']: [
    el({ href: '/watch/' + SLUG + '/episode-2/' }),
    el({ href: '/watch/' + SLUG + '/episode-1/' }),
    el({ href: '/watch/' + SLUG + '/episode-1/' })
  ]
});
const EPISODE_DOC = doc({
  'script[type="application/ld+json"]': [el({}, JSON.stringify({ '@type': 'VideoObject', contentUrl: 'https://octopusmanifest.org/abc/playlist.m3u8' }))]
});

const MASTER = ['#EXTM3U',
  '#EXT-X-MEDIA:URI="snd/a.m3u8",TYPE=AUDIO,GROUP-ID="audio",NAME="English",DEFAULT=YES',
  '#EXT-X-STREAM-INF:BANDWIDTH=2077570,RESOLUTION=1280x720,AUDIO="audio"',
  '720/v.m3u8',
  '#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360,AUDIO="audio"',
  '360/v.m3u8'].join('\n');

function hostFor(handler) {
  const { host, requests } = createHost(handler);
  host.html.parse = html => String(html).includes('VideoObject') ? EPISODE_DOC : WATCH_DOC;
  host.endpoint = { current: { id: 'main', url: 'https://hentaihaven.xxx' } };
  return { host, requests };
}
function router(overrides = {}) {
  return request => {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/manga/')) {
      if (overrides.api) return overrides.api(url);
      return { data: { data: [ROW] }, status: 200 };
    }
    if (url.hostname === 'octopusmanifest.org') return { data: MASTER, status: 200 };
    if (url.pathname.startsWith('/watch/' + SLUG + '/episode-')) return { data: '<html>VideoObject</html>', status: 200 };
    if (url.pathname.startsWith('/watch/' + SLUG + '/')) return { data: '<html>watch</html>', status: 200 };
    if (overrides.fallback) return overrides.fallback(url);
    return { data: '', status: 404 };
  };
}

test('meta declares identity and domains', () => {
  assert.equal(meta.id, 'zhenguojian.hentaihaven');
  assert.equal(meta.name, 'HentaiHaven');
  assert.equal(meta.protocol, 1);
  assert.deepEqual(meta.linkDomains, ['hentaihaven.xxx']);
});

test('home sections list trending and latest', async () => {
  const { host, requests } = hostFor(router());
  const source = plugin(host);
  const sections = await source.home.getSections({}, ctx());
  assert.deepEqual(sections.items.map(s => s.id), ['trending', 'latest']);
  assert.equal(sections.items[0].items[0].id, 'hentaihaven:' + SLUG);
  assert.equal(sections.items[0].items[0].cover.url, 'https://img.hentaihaven.xxx/images/c/z/i/s_0a94ce85036558e6.jpg');
  assert.match(requests[0].url, /trending_period=monthly/);
  assert.match(requests[1].url, /orderby=date/);
});

test('catalog paginates by row count', async () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({ ...ROW, slug: 'title-' + String(i).padStart(3, '0') }));
  const { host, requests } = hostFor(router({ api: url => ({ data: { data: url.searchParams.get('page') === '1' ? rows : [] }, status: 200 }) }));
  const source = plugin(host);
  const first = await source.catalog.list({ categoryId: 'latest' }, ctx());
  assert.equal(first.items.length, 20);
  assert.equal(first.next, '2');
  assert.match(requests[0].url, /orderby=date/);
  const second = await source.catalog.list({ categoryId: 'latest', cursor: first.next }, ctx());
  assert.equal(second.next, null);
  assert.match(requests[1].url, /page=2/);
});

test('search sends keyword and skips blank queries', async () => {
  const { host, requests } = hostFor(router());
  const source = plugin(host);
  assert.deepEqual(await source.search.search({ query: '  ' }, ctx()), { items: [], next: null });
  assert.equal(requests.length, 0);
  const result = await source.search.search({ query: 'snow woman' }, ctx());
  assert.equal(result.items.length, 1);
  assert.equal(new URL(requests[0].url).searchParams.get('search'), 'snow woman');
});

test('detail exposes sorted episodes and cover', async () => {
  const { host } = hostFor(router());
  const source = plugin(host);
  const detail = await source.media.getDetail({ id: 'hentaihaven:' + SLUG }, ctx());
  assert.equal(detail.title, 'Sample Title');
  assert.equal(detail.cover.url, 'https://coverlanyvd.org/storage/x/thumbnail.webp');
  assert.deepEqual(detail.playlists[0].episodes.map(e => e.id), ['hentaihaven:' + SLUG + ':1', 'hentaihaven:' + SLUG + ':2']);
  assert.equal(detail.episodeCount, 2);
});

test('playback extracts the HLS contentUrl from JSON-LD', async () => {
  const { host, requests } = hostFor(router());
  const source = plugin(host);
  const playback = await source.media.resolvePlayback({ episodeId: 'hentaihaven:' + SLUG + ':1' }, ctx());
  assert.equal(playback.streams.length, 1);
  assert.equal(playback.streams[0].url, 'https://octopusmanifest.org/abc/playlist.m3u8');
  assert.equal(playback.streams[0].format, 'hls');
  assert.equal(playback.streams[0].transforms.playlist.name, 'hh-master');
  assert.equal(playback.streams[0].headers.Referer, 'https://hentaihaven.xxx/watch/' + SLUG + '/episode-1/');
});

test('master transform drops subtitle tracks but keeps audio and video', async () => {
  const { host } = hostFor(router());
  const source = plugin(host);
  const out = source.transformResource({ kind: 'playlist', name: 'hh-master', data: new TextEncoder().encode(MASTER) });
  const text = new TextDecoder().decode(out.data);
  assert.ok(!/TYPE=SUBTITLES/.test(text));
  assert.ok(!/SUBTITLES=/.test(text));
  assert.match(text, /snd\/a\.m3u8/);
  assert.match(text, /720\/v\.m3u8/);
});

test('playback reports UNSUPPORTED without an HLS URL', async () => {
  const { host } = hostFor(router());
  host.html.parse = html => String(html).includes('VideoObject') ? doc({ 'script[type="application/ld+json"]': [el({}, JSON.stringify({ '@type': 'VideoObject', contentUrl: 'https://octopusmanifest.org/abc/file.mp4' }))] }) : WATCH_DOC;
  const source = plugin(host);
  await assert.rejects(source.media.resolvePlayback({ episodeId: 'hentaihaven:' + SLUG + ':1' }, ctx()), e => e.code === 'UNSUPPORTED');
});

test('Cloudflare challenge becomes INTERACTION_REQUIRED', async () => {
  const { host } = hostFor(() => ({ data: '<html><title>Just a moment...</title></html>', status: 403 }));
  const source = plugin(host);
  await assert.rejects(source.home.getSections({}, ctx()), e => e.code === 'INTERACTION_REQUIRED');
});

test('matchUrl accepts watch pages only', () => {
  const { host } = hostFor(router());
  const source = plugin(host);
  assert.deepEqual(source.media.matchUrl({ url: 'https://hentaihaven.xxx/watch/' + SLUG + '/' }), { mediaId: 'hentaihaven:' + SLUG });
  assert.deepEqual(source.media.matchUrl({ url: 'https://hentaihaven.xxx/watch/' + SLUG + '/episode-1/' }), { mediaId: 'hentaihaven:' + SLUG });
  assert.equal(source.media.matchUrl({ url: 'https://example.com/watch/' + SLUG + '/' }), null);
});
