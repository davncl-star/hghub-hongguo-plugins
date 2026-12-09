import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/cg51.js';
import { createHost, context } from './helpers.mjs';

const html = [
  '<link rel="next" href="/category/wpcz/page/2/">',
  '<article itemscope itemtype="http://schema.org/BlogPosting">',
  '<meta itemprop="url mainEntityOfPage" content="/archives/285657/" />',
  '<meta itemprop="dateModified" content="2026-12-01T11:00:00+07:00">',
  '<a href="/archives/285657/"><div class="post-card" id="post-card-285657">',
  '<div class="blog-background" x-bg-loader-url="https://pic.example/a.jpeg" data-no-loading="1"></div>',
  '<div class="post-card-mask"><div class="post-card-container">',
  '<h2 class="post-card-title" itemprop="headline">測試標題 &amp; 吃瓜</h2>',
  '</div></div></div></a></article>'
].join('');

const config = JSON.stringify({ video: { url: 'https:\/\/hls.example\/index.m3u8', type: 'hls' } });
const article = [
  '<h1 class="post-title " itemprop="name headline">測試標題</h1>',
  '<div class="blog-background" x-bg-loader-url="https://pic.example/a.jpeg"></div>',
  '<div class="post-content" itemprop="articleBody">简介</div>',
  '<div class="dplayer" data-config=' + config + '></div>'
].join('');

function hostFor(routes) {
  return createHost(request => {
    const u = new URL(request.url);
    for (const [pattern, handler] of routes) if (pattern.test(u.pathname + u.search)) return handler(u);
    throw new Error('Unexpected upstream: ' + request.url);
  });
}
const page = body => ({ data: body, ok: true, status: 200, headers: {} });

test('meta and categories match contract', () => {
  assert.equal(meta.id, 'zhenguojian.cg51');
  const { host } = hostFor([]);
  assert.equal(plugin(host).catalog.getCategories().length, 6);
});

test('catalog maps cards and advances cursor', async () => {
  const { host, requests } = hostFor([[/\/category\//, () => page(html)]]);
  const result = await plugin(host).catalog.list({ categoryId: 'wpcz' }, context());
  assert.equal(result.items[0].id, 'cg51:285657');
  assert.equal(result.items[0].title, '測試標題 & 吃瓜');
  assert.equal(result.items[0].year, 2026);
  assert.ok(result.items[0].cover.url.startsWith('https://pic.example/'));
  assert.deepEqual(result.items[0].cover.transform, { type: 'aes-cbc', key: 'ZjVkOTY1ZGY3NTMzNjI3MA==', iv: 'OTdiNjAzOTRhYmMyZmJlMQ==', padding: 'pkcs7' });
  assert.deepEqual(JSON.parse(result.next), { categoryId: 'wpcz', next: 'https://51cg1.com/category/wpcz/page/2/' });
  assert.match(requests[0].url, /category\/wpcz\//);

  // 第二頁照游標存的 rel=next 真實網址走，不再自己拼 /page/N/（站方已改格式，舊寫法回 410）。
  const second = await plugin(host).catalog.list({ categoryId: 'wpcz', cursor: result.next }, context());
  assert.equal(second.items[0].id, 'cg51:285657');
  assert.match(requests[1].url, /category\/wpcz\/page\/2\/$/);

  // 換分類時游標失效，回到該分類首頁。
  const other = await plugin(host).catalog.list({ categoryId: 'sjb', cursor: result.next }, context());
  assert.ok(other.next);
  assert.match(requests[2].url, /category\/sjb\/$/);
});

test('home builds three section rows', async () => {
  const { host } = hostFor([[/\/category\//, () => page(html)]]);
  const result = await plugin(host).home.getSections({}, context());
  assert.equal(result.items.length, 3);
  assert.equal(result.items[0].items[0].id, 'cg51:285657');
});

test('search returns parsed cards', async () => {
  const { host } = hostFor([[/\/\?s=/, () => page(html)]]);
  const result = await plugin(host).search.search({ query: '測試' }, context());
  assert.equal(result.items[0].id, 'cg51:285657');
});

test('detail and playback resolve HLS from data-config', async () => {
  const { host } = hostFor([[/\/archives\/285657\//, () => page(article)]]);
  const source = plugin(host);
  const detail = await source.media.getDetail({ id: 'cg51:285657' }, context());
  assert.equal(detail.title, '測試標題');
  assert.equal(detail.cover.transform.type, 'aes-cbc');
  assert.equal(detail.cover.transform.key, 'ZjVkOTY1ZGY3NTMzNjI3MA==');
  assert.equal(detail.playlists[0].episodes[0].id, 'cg51:285657:1');
  const playback = await source.media.resolvePlayback({ episodeId: 'cg51:285657:1' }, context());
  assert.equal(playback.streams[0].url, 'https://hls.example/index.m3u8');
  assert.equal(playback.streams[0].format, 'hls');
});

test('matchUrl accepts article URLs', () => {
  const { host } = hostFor([]);
  const source = plugin(host);
  assert.deepEqual(source.media.matchUrl({ url: 'https://51cg1.com/archives/285657/' }), { mediaId: 'cg51:285657' });
  assert.equal(source.media.matchUrl({ url: 'https://example.com/archives/285657/' }), null);
});

const htmlWithAds = [
  '<article itemscope itemtype="http://schema.org/BlogPosting">',
  '<meta itemprop="url mainEntityOfPage" content="/archives/111/" />',
  '<div class="post-card" id="post-card-111"><div class="blog-background" x-bg-loader-url="https://pic.example/first.jpeg"></div>',
  '<div class="post-card-mask"><div class="post-card-container"><h2 class="post-card-title">第一篇</h2></div></div></div></article>',
  '<article class="ad-item"><a href="https://ad.example"><div class="post-card" id="ad-card-0">',
  '<div class="blog-background" x-bg-loader-url="https://pic.example/AD.gif"></div></div></a></article>',
  '<article itemscope itemtype="http://schema.org/BlogPosting">',
  '<meta itemprop="url mainEntityOfPage" content="/archives/222/" />',
  '<div class="post-card" id="post-card-222"><div class="blog-background" z-bg-loader-url="https://pic.example/second.jpeg"></div>',
  '<div class="post-card-mask"><div class="post-card-container"><h2 class="post-card-title">第二篇</h2></div></div></div></article>',
  '<article class="ad-item"><a href="https://ad.example"><div class="post-card" id="ad-card-1">',
  '<div class="blog-background" z-bg-loader-url="https://pic.example/AD2.gif"></div></div></a></article>',
  '<article itemscope itemtype="http://schema.org/BlogPosting">',
  '<meta itemprop="url mainEntityOfPage" content="/archives/333/" />',
  '<div class="post-card" id="post-card-333"><div class="blog-background" z-bg-loader-url="https://pic.example/third.jpeg"></div>',
  '<div class="post-card-mask"><div class="post-card-container"><h2 class="post-card-title">第三篇</h2></div></div></div></article>'
].join('');

test('catalog skips ad articles and reads both cover attribute variants', async () => {
  const { host } = hostFor([[/\/category\/wpcz\//, () => page(htmlWithAds)]]);
  const result = await plugin(host).catalog.list({ categoryId: 'wpcz' }, context());
  assert.deepEqual(result.items.map(item => item.id), ['cg51:111', 'cg51:222', 'cg51:333']);
  assert.deepEqual(result.items.map(item => item.cover?.url), [
    'https://pic.example/first.jpeg',
    'https://pic.example/second.jpeg',
    'https://pic.example/third.jpeg'
  ]);
});
