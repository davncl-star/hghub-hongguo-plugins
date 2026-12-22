import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import plugin, { meta } from '../src/iwara.js';
import { createHost, context } from './helpers.mjs';

const ctx = () => context();
const ROW = {
  id: 'zwkobu5eevi17m309', slug: '14', title: 'Test video', body: 'A body', rating: 'ecchi',
  file: { id: '3ce2c476-9ca8-4857-bfd8-2b93a6fff448', duration: 187 },
  user: { id: 'u-1', name: 'Artist', username: 'artist' },
  tags: [{ id: 'mmd' }, { id: 'dance' }], createdAt: '2023-03-01T11:59:07.000Z', numViews: 42,
  fileUrl: 'https://filesq.iwara.tv/file/fid?expires=1797933949232&hash=x'
};
const FILES = [
  { name: '720', src: { view: '//mikoto.iwara.tv/view?hash=1' } },
  { name: 'Source', src: { view: '//hime.iwara.tv/view?hash=2' } },
  { name: '360', src: { view: '//mikoto.iwara.tv/view?hash=3' } },
];

function hostFor(handler) {
  const { host, requests } = createHost(handler);
  return { host, requests };
}
function router(overrides = {}) {
  return request => {
    const url = new URL(request.url);
    if (url.hostname === 'api.iwara.tv') {
      if (url.pathname === '/videos') return { data: { count: 1, limit: 20, page: 0, results: [ROW] }, status: 200 };
      if (url.pathname === '/search') return { data: { count: 1, limit: 20, page: 0, results: [ROW] }, status: 200 };
      if (url.pathname === '/video/' + ROW.id) return { data: ROW, status: 200 };
    }
    if (url.hostname === 'filesq.iwara.tv') return { data: FILES, status: 200 };
    if (overrides.fallback) return overrides.fallback(request);
    return { data: '', status: 404 };
  };
}

test('meta declares identity and domains', () => {
  assert.equal(meta.id, 'zhenguojian.iwara');
  assert.equal(meta.name, 'Iwara');
  assert.equal(meta.protocol, 1);
  assert.deepEqual(meta.linkDomains, ['iwara.tv', 'www.iwara.tv']);
});

test('home sections list popular and latest videos', async () => {
  const { host, requests } = hostFor(router());
  const source = plugin(host);
  const sections = await source.home.getSections({}, ctx());
  assert.deepEqual(sections.items.map(s => s.id), ['popular', 'latest']);
  assert.equal(sections.items[0].items[0].id, 'iwara:' + ROW.id);
  assert.equal(sections.items[0].items[0].cover.url, 'https://files.iwara.tv/image/thumbnail/3ce2c476-9ca8-4857-bfd8-2b93a6fff448/thumbnail-00.jpg');
  assert.equal(sections.items[0].items[0].author.name, 'Artist');
  assert.deepEqual(sections.items[0].items[0].tags, ['mmd', 'dance']);
  assert.equal(sections.items[0].items[0].durationSec, 187);
  assert.match(requests[0].url, /sort=views/);
});

test('catalog lists a page and builds the next cursor', async () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({ ...ROW, id: 'abcdefgh' + String(i).padStart(4, '0') }));
  const { host, requests } = hostFor(request => {
    const url = new URL(request.url);
    if (url.hostname === 'api.iwara.tv' && url.pathname === '/videos') return { data: { count: 20, results: url.searchParams.get('page') === '0' ? rows : [] }, status: 200 };
    return { data: '', status: 404 };
  });
  const source = plugin(host);
  const first = await source.catalog.list({ categoryId: 'latest' }, ctx());
  assert.equal(first.items.length, 20);
  assert.equal(first.next, JSON.stringify({ page: 2 }));
  assert.match(requests[0].url, /sort=date/);
  assert.match(requests[0].url, /page=0/);
  const second = await source.catalog.list({ categoryId: 'latest', cursor: first.next }, ctx());
  assert.equal(second.next, null);
  assert.match(requests[1].url, /page=1/);
});

test('search sends the keyword and skips blank queries', async () => {
  const { host, requests } = hostFor(router());
  const source = plugin(host);
  const blank = await source.search.search({ query: '  ' }, ctx());
  assert.deepEqual(blank, { items: [], next: null });
  assert.equal(requests.length, 0);
  const result = await source.search.search({ query: 'mmd dance' }, ctx());
  assert.equal(result.items.length, 1);
  const url = new URL(requests[0].url);
  assert.equal(url.pathname, '/search');
  assert.equal(url.searchParams.get('type'), 'videos');
  assert.equal(url.searchParams.get('query'), 'mmd dance');
});

test('detail exposes metadata and one playable episode', async () => {
  const { host } = hostFor(router());
  const source = plugin(host);
  const detail = await source.media.getDetail({ id: 'iwara:' + ROW.id }, ctx());
  assert.equal(detail.title, 'Test video');
  assert.equal(detail.description, 'A body\n分級：ecchi');
  assert.equal(detail.playlists[0].episodes[0].id, 'iwara:' + ROW.id + ':1');
  assert.equal(detail.playlists[0].episodes[0].durationSec, 187);
});

test('playback signs the file list request and resolves every quality', async () => {
  const { host, requests } = hostFor(router());
  const source = plugin(host);
  const playback = await source.media.resolvePlayback({ episodeId: 'iwara:' + ROW.id + ':1' }, ctx());
  const expected = createHash('sha1').update('fid_1797933949232_mSvL05GfEmeEmsEYfGCnVpEjYgTJraJN').digest('hex');
  const fileRequest = requests.find(r => r.url.startsWith('https://filesq.iwara.tv/'));
  assert.equal(fileRequest.headers['X-Version'], expected);
  assert.deepEqual(playback.streams.map(s => s.height), [720, 360, undefined]);
  assert.deepEqual(playback.streams.map(s => s.label), ['720P', '360P', 'Source']);
  assert.equal(playback.streams[0].url, 'https://mikoto.iwara.tv/view?hash=1');
  assert.equal(playback.streams[0].format, 'progressive');
});

test('playback reports UNSUPPORTED when the file list is empty', async () => {
  const { host } = hostFor(request => {
    const url = new URL(request.url);
    if (url.hostname === 'api.iwara.tv' && url.pathname === '/video/' + ROW.id) return { data: ROW, status: 200 };
    if (url.hostname === 'filesq.iwara.tv') return { data: [], status: 200 };
    return { data: '', status: 404 };
  });
  const source = plugin(host);
  await assert.rejects(source.media.resolvePlayback({ episodeId: 'iwara:' + ROW.id + ':1' }, ctx()), e => e.code === 'UNSUPPORTED');
});

test('matchUrl accepts Iwara video pages only', () => {
  const { host } = hostFor(router());
  const source = plugin(host);
  assert.deepEqual(source.media.matchUrl({ url: 'https://www.iwara.tv/video/' + ROW.id + '/14' }), { mediaId: 'iwara:' + ROW.id });
  assert.equal(source.media.matchUrl({ url: 'https://www.iwara.tv/profile/artist' }), null);
  assert.equal(source.media.matchUrl({ url: 'https://example.com/video/' + ROW.id }), null);
});
