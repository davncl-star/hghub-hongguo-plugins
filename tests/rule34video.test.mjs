import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/rule34video.js';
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
function hostFor(handler, map = {}) {
  const { host, requests } = createHost(handler);
  host.html.parse = () => doc(map);
  host.endpoint = { current: { id: 'main', url: 'https://rule34video.com' } };
  return { host, requests };
}
const ctx = () => context();
const VIDEO = 'https://rule34video.com/video/4792094/falling-undercover-nox-syndicate-episode-11-official-teaser/';
const ID = '/video/4792094/falling-undercover-nox-syndicate-episode-11-official-teaser';

function card(href = VIDEO, title = 'Falling Undercover') {
  return el({ href }, '', {
    '.thumb_title': [el({}, title)],
    img: [el({ 'data-rd-src': 'https://rule34video.com/contents/videos_screenshots/4792000/4792094/336x189/1.jpg' })],
    '.time': [el({}, '12:34')],
  });
}
function pagination(block, parameters) {
  return el({ 'data-block-id': block, 'data-parameters': parameters });
}

test('meta declares identity and domains', () => {
  assert.equal(meta.id, 'zhenguojian.rule34video');
  assert.equal(meta.name, 'Rule34Video');
  assert.equal(meta.protocol, 1);
  assert.deepEqual(meta.linkDomains, ['rule34video.com', 'www.rule34video.com']);
});

test('catalog parses cards and paginates through the async block', async () => {
  const map = {
    'a.th[href]': [card()],
    '.pagination a[data-parameters]': [pagination('custom_list_videos_most_recent_videos', 'sort_by:rating;from:02')],
  };
  const { host, requests } = hostFor(() => ({ data: '<html></html>', status: 200 }), map);
  const source = plugin(host);
  const first = await source.catalog.list({ categoryId: 'rating' }, ctx());
  assert.equal(first.items.length, 1);
  assert.equal(first.items[0].id, ID);
  assert.equal(first.items[0].title, 'Falling Undercover');
  assert.equal(first.items[0].cover.url, 'https://rule34video.com/contents/videos_screenshots/4792000/4792094/336x189/1.jpg');
  assert.equal(first.next, '2');
  assert.equal(requests[0].url, 'https://rule34video.com/?sort_by=rating');

  const second = await source.catalog.list({ categoryId: 'rating', cursor: '2' }, ctx());
  const url = new URL(requests[1].url);
  assert.equal(url.searchParams.get('mode'), 'async');
  assert.equal(url.searchParams.get('function'), 'get_block');
  assert.equal(url.searchParams.get('block_id'), 'custom_list_videos_most_recent_videos');
  assert.equal(url.searchParams.get('sort_by'), 'rating');
  assert.equal(url.searchParams.get('from'), '02');
  assert.equal(second.next, null);
});

test('latest category uses the latest-updates page', async () => {
  const { host, requests } = hostFor(() => ({ data: '', status: 200 }), {});
  const source = plugin(host);
  await source.catalog.list({ categoryId: 'latest' }, ctx());
  assert.equal(requests[0].url, 'https://rule34video.com/latest-updates');
});

test('search builds the search URL and skips blank keywords', async () => {
  const map = { 'a.th[href]': [card()] };
  const { host, requests } = hostFor(() => ({ data: '', status: 200 }), map);
  const source = plugin(host);
  const blank = await source.search.search({ query: '   ' }, ctx());
  assert.deepEqual(blank, { items: [], next: null });
  assert.equal(requests.length, 0);
  const result = await source.search.search({ query: 'necron' }, ctx());
  assert.equal(result.items.length, 1);
  assert.equal(requests[0].url, 'https://rule34video.com/search/?q=necron');
});

test('detail reads title, cover and flashvars tags', async () => {
  const html = "var flashvars = { video_categories: 'Hentai, original', video_tags: 'big breasts, milf, big breasts' };";
  const map = {
    'h1.title_video': [el({}, 'Falling Undercover')],
    'meta[property="og:image"]': [el({ content: 'https://rule34video.com/contents/1.jpg' })],
    'script[type="application/ld+json"]': [],
  };
  const { host } = hostFor(() => ({ data: html, status: 200 }), map);
  const source = plugin(host);
  const detail = await source.media.getDetail({ id: ID }, ctx());
  assert.equal(detail.title, 'Falling Undercover');
  assert.equal(detail.cover.url, 'https://rule34video.com/contents/1.jpg');
  assert.deepEqual(detail.tags, ['Hentai', 'original', 'big breasts', 'milf']);
  assert.equal(detail.playlists[0].episodes[0].id, ID);
});

test('playback extracts every MP4 quality and ignores foreign URLs', async () => {
  const html = [
    "video_url: 'https://rule34video.com/get_file/51/aa/4792000/4792094/4792094_360.mp4/?v-acctoken=x',",
    "video_url_text: '360p',",
    "video_alt_url: 'https://rule34video.com/get_file/51/bb/4792000/4792094/4792094_720p.mp4/?v-acctoken=y',",
    "video_alt_url_text: '720p',",
    "video_alt_url2: 'https://rule34video.com/get_file/51/cc/4792000/4792094/4792094_1080p.mp4/?v-acctoken=z',",
    "video_alt_url2_text: '1080p',",
    "video_alt_url3: 'https://cdn.example/4792094_480.mp4',",
    "video_alt_url3_text: '480p',",
    "video_alt_url4: 'https://rule34video.com/get_file/51/ee/4792000/4792094/4792094_2160p.mp4/?v-acctoken=k',",
    "video_alt_url4_text: '4k',",
    "event_reporting2: 'https://rule34video.com/get_file/51/dd/4792000/4792094/4792094.mp4/?v-acctoken=w',",
  ].join('\n');
  const { host } = hostFor(() => ({ data: html, status: 200 }), {});
  const source = plugin(host);
  const playback = await source.media.resolvePlayback({ episodeId: ID }, ctx());
  assert.deepEqual(playback.streams.map(s => s.height), [2160, 1080, 720, 360]);
  assert.deepEqual(playback.streams.map(s => s.label), ['2160P', '1080P', '720P', '360P']);
  assert.equal(playback.streams[0].format, 'progressive');
  assert.equal(playback.streams[0].kind, 'media');
  assert.equal(playback.streams[0].headers.Referer, VIDEO);
});

test('playback reports UNSUPPORTED when no MP4 quality exists', async () => {
  const { host } = hostFor(() => ({ data: 'nothing here', status: 200 }), {});
  const source = plugin(host);
  await assert.rejects(source.media.resolvePlayback({ episodeId: ID }, ctx()), e => e.code === 'UNSUPPORTED');
});

test('matchUrl accepts Rule34Video pages only', () => {
  const { host } = hostFor(() => ({ data: '', status: 200 }), {});
  const source = plugin(host);
  assert.deepEqual(source.media.matchUrl({ url: VIDEO }), { mediaId: ID });
  assert.equal(source.media.matchUrl({ url: 'https://example.com/video/4792094/x/' }), null);
  assert.equal(source.media.matchUrl({ url: 'https://rule34video.com/' }), null);
});
