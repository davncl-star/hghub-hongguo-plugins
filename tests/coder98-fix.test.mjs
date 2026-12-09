import test from 'node:test';
import assert from 'node:assert/strict';
import { createHost, context, PluginError } from './helpers.mjs';

const MODS = Object.fromEntries(await Promise.all([
  '4kav', 'hanime', 'pornhub', 'avtoday',
].map(async (id) => [id, await import('../src/coder98/' + id + '.js')])));

// 極簡 DOM stub：只實作插件實際用到的 select/first/attr/text。
function el(attrs = {}, text = '', children = {}, tag = '') {
  return {
    tag,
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
function setup(id, handler, options = {}) {
  const created = createHost(handler);
  created.host.html.parse = options.parse || (() => doc({}));
  created.host.endpoint = { current: { id: 'main', url: options.endpointUrl } };
  const plugin = MODS[id].default(created.host);
  return { ...created, plugin };
}
const ctx = () => context();


test('avtoday：语言占位路径归一化，列表与首页不请求 404 根路径', async () => {
  const a = el({ href: '/*/video/DLDSS-592.html' }, 'DLDSS-592');
  const card = el({}, '', {
    '.video-title a': [a],
    '.preview-video': [el({ style: "background-image:url('https://avtoday.io/pic/DLDSS-592.jpg')" })],
    '.video-tag': [el({}, 'HD')],
  });
  const page = doc({ '.thumbnail': [card] });
  const s = setup('avtoday', (req) => ({ data: req.url.endsWith('/catalog') ? 'catalog' : 'page', status: 200 }),
    { parse: () => page, endpointUrl: 'https://avtoday.io' });
  const home = await s.plugin.home.getSections({}, ctx());
  assert.equal(s.requests[0].url, 'https://avtoday.io/catalog');
  assert.equal(home.items[0].items[0].id, '/video/DLDSS-592.html');
  const listed = await s.plugin.catalog.list({ categoryId: 'https://avtoday.io/catalog' }, ctx());
  assert.equal(listed.items[0].id, '/video/DLDSS-592.html');
  assert.equal(listed.items[0].cover, 'https://avtoday.io/pic/DLDSS-592.jpg');
});

test('avtoday：空 HLS 时回退签名 MP4，并修正 .html 作品编号', async () => {
  const html = "var m3u8_url = ''; var video_link = 'https://video.example/DLDSS-592.mp4?exp=1&sig=x';";
  const s = setup('avtoday', (req) => ({ data: html, status: 200 }), { endpointUrl: 'https://avtoday.io' });
  const result = await s.plugin.media.resolvePlayback({ episodeId: '/video/DLDSS-592.html' }, ctx());
  assert.equal(s.requests[0].url, 'https://avtoday.io/player?s=DLDSS-592');
  assert.equal(s.requests[0].headers.Referer, 'https://avtoday.io/video/DLDSS-592.html');
  assert.deepEqual(result.streams, [{
    url: 'https://video.example/DLDSS-592.mp4?exp=1&sig=x',
    kind: 'media',
    format: 'progressive',
    headers: { 'User-Agent': MODS.avtoday.meta.defaultHeaders['User-Agent'], Referer: 'https://avtoday.io/player?s=DLDSS-592' },
  }]);
});

test('avtoday：video_link 优先于 HLS，双引号变量也能解析', async () => {
  const html = 'var m3u8_url = "https://cdn.example/master.m3u8"; var video_link = "https://cdn.example/a.mp4";';
  const s = setup('avtoday', () => ({ data: html, status: 200 }), { endpointUrl: 'https://avtoday.io' });
  const result = await s.plugin.media.resolvePlayback({ episodeId: 'https://avtoday.io/video/DLDSS-592.html' }, ctx());
  assert.equal(result.streams[0].format, 'progressive');
  assert.equal(result.streams[0].url, 'https://cdn.example/a.mp4');
});

test('avtoday：legacy HLS-only 播放仍回传 hls', async () => {
  const html = "var m3u8_url = 'https://cdn.example/master.m3u8'; var video_link = '';";
  const s = setup('avtoday', () => ({ data: html, status: 200 }), { endpointUrl: 'https://avtoday.io' });
  const result = await s.plugin.media.resolvePlayback({ episodeId: '/cht/video/DLDSS-592.html' }, ctx());
  assert.equal(result.streams[0].format, 'hls');
  assert.equal(result.streams[0].url, 'https://cdn.example/master.m3u8');
});

test('avtoday：两种播放地址都为空时明确报上游变更', async () => {
  const s = setup('avtoday', () => ({ data: "var m3u8_url = ''; var video_link = '';", status: 200 }), { endpointUrl: 'https://avtoday.io' });
  await assert.rejects(s.plugin.media.resolvePlayback({ episodeId: '/video/DLDSS-592.html' }, ctx()), (e) => e.code === 'UPSTREAM_CHANGED');
});

test('4kav：meta Referer 指向有效域名，新舊域名都能 matchUrl', () => {
  assert.equal(MODS['4kav'].meta.defaultHeaders.Referer, 'https://4k-av.com/');
  assert.ok(MODS['4kav'].meta.linkDomains.includes('4k-av.com'));
  assert.ok(MODS['4kav'].meta.linkDomains.includes('4kmp.com'));
  const s = setup('4kav', () => ({ data: '' }));
  for (const u of ['https://4k-av.com/tv/1', 'https://www.4k-av.com/tv/1', 'https://4kmp.com/tv/1']) {
    assert.deepEqual(s.plugin.media.matchUrl({ url: u }), { mediaId: '/tv/1' });
  }
  assert.equal(s.plugin.media.matchUrl({ url: 'https://other.test/tv/1' }), null);
});

test('4kav：真卡片 .virow .NTMitem 解析出標題與 https 封面，舊 endpoint 自動映射到新域名', async () => {
  const a = el({ href: '/tv/211040-the-great-long-march-ep01', title: '偉大的長徵 第1集' });
  const card = el({}, '', {
    '.poster a[href]': [a],
    '.poster img': [el({ src: 'http://www.4k-av.com/tv/211040-the-great-long-march-ep01/poster_nail.jpg' })],
    label: [el({ title: '分辨率' }, '4K HDR/1080P')],
  });
  const page = doc({
    '.virow .NTMitem': [card],
    '#MainContent_header_nav .page-number': [el({}, '1/1')],
  });
  const s = setup('4kav', (req) => ({ data: 'page', status: 200, url: req.url }),
    { parse: () => page, endpointUrl: 'https://4kmp.com' });
  const { items } = await s.plugin.catalog.list({ categoryId: 'home' }, ctx());
  assert.equal(items.length, 1);
  assert.equal(items[0].title, '偉大的長徵 第1集');
  assert.equal(items[0].cover, 'https://4k-av.com/tv/211040-the-great-long-march-ep01/poster_nail.jpg');
  assert.equal(items[0].badge, '4K HDR');
  assert.match(s.requests[0].url, /^https:\/\/4k-av\.com(?:\/|$)/);
  assert.equal(s.requests[0].headers.Referer, 'https://4k-av.com/');
});

test('hanime：改用 hanimeone.me 鏡像，導覽標籤與 .video-item-container 卡片可解析', async () => {
  const nav = doc({
    '#main-nav-home > a.nav-item': [
      el({ href: '/search?genre=%E8%A3%9D%E7%95%AA' }, ' 裏番 '),
      el({ href: '/search?genre=%E6%B3%A1%E9%BA%BB%E7%95%AA' }, ' 泡麵番 '),
      el({ href: '/search?genre=Motion%20Anime' }, ' Motion Anime '),
      el({ href: '/tag/x' }, '新番預告'),
      el({ href: '/tag/y' }, 'H漫畫'),
    ],
  });
  const card = el({}, '', {
    'a.video-link': [el({ href: 'https://hanime1.com/watch?v=409131' })],
    '.title': [el({}, '元アイドル系ユー〇ューバー')],
    'img.main-thumb': [el({ src: 'https://vdownload.hembed.com/image/thumbnail/409131l.jpg?secure=abc==,1797310237' })],
    '.duration': [el({}, '02:06')],
  });
  const page = doc({ '.video-item-container': [card] });
  const s = setup('hanime', () => ({ data: 'page', status: 200 }),
    { parse: (html) => (html === 'nav' ? nav : page), endpointUrl: 'https://hanime1.me' });
  // 以 endpointUrl 觸發舊域名映射，並讓第一次請求回 nav，之後回卡片頁。
  let calls = 0;
  s.host.html.parse = () => (calls++ === 0 ? nav : page);
  const cats = await s.plugin.catalog.getCategories({}, ctx());
  assert.deepEqual(cats.map((c) => c.label), ['裏番', '泡麵番', 'Motion Anime']);
  assert.ok(cats.some((c) => c.label === '泡麵番'));
  assert.equal(s.requests[0].url, 'https://hanimeone.me/');
  const { items } = await s.plugin.catalog.list({ categoryId: cats[0].id }, ctx());
  assert.equal(items.length, 1);
  assert.equal(items[0].title, '元アイドル系ユー〇ューバー');
  assert.equal(items[0].cover, 'https://vdownload.hembed.com/image/thumbnail/409131l.jpg?secure=abc==,1797310237');
  assert.equal(items[0].badge, '02:06');
});

test('hanime：搜尋頁模板（a[href*=watch] + .home-rows-videos-title）也能解析並去重', async () => {
  const anchor = el({ href: 'https://hanimeone.me/watch?v=1' }, '', {
    '.home-rows-videos-title': [el({}, ' 作品 A ')],
    img: [el({ src: 'https://vdownload.hembed.com/image/cover/1.jpg?secure=x' })],
  });
  const ad = el({ href: 'https://l.erodalabs.com/s/x' }, '', { img: [el({ src: 'https://x/ad.jpg' })] });
  const page = doc({ a: [ad, anchor, anchor] });
  const s = setup('hanime', () => ({ data: 'page', status: 200 }), { parse: () => page, endpointUrl: 'https://hanime1.me' });
  const listed = await s.plugin.catalog.list({ categoryId: 'https://hanime1.me/search?genre=x' }, ctx());
  assert.equal(s.requests[0].url, 'https://hanimeone.me/search?genre=x');
  assert.equal(listed.items.length, 1);
  assert.equal(listed.items[0].id, 'https://hanimeone.me/watch?v=1');
  assert.equal(listed.items[0].title, '作品 A');
  assert.equal(listed.items[0].cover, 'https://vdownload.hembed.com/image/cover/1.jpg?secure=x');
});

test('pornhub：HTML 解析器拋錯時 catalog.list 以正則兜底回傳普通物件，不拋例外', async () => {
  const html = '<li class="videoBox"><div class="phimage"><a class="img" href="/view_video.php?viewkey=abc"><img data-src="https://ei.phncdn.com/a.jpg"></a></div><a class="title" title="Video One">Video One</a><span class="duration">12:34</span></li>';
  const s = setup('pornhub', () => ({ data: html, status: 200 }),
    { parse: () => { throw new Error('parser crashed'); } });
  const page = await s.plugin.catalog.list({ categoryId: 'sy' }, ctx());
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0].title, 'Video One');
  assert.equal(page.items[0].cover, 'https://ei.phncdn.com/a.jpg');
  assert.equal(page.next, '2');
});

test('pornhub：非 PluginError 例外降級空頁，PluginError 仍正常上報', async () => {
  const s1 = setup('pornhub', () => { throw new TypeError('weird object'); });
  assert.deepEqual(await s1.plugin.catalog.list({ categoryId: 'cm' }, ctx()), { items: [], next: null });
  const s2 = setup('pornhub', () => { throw new PluginError('UPSTREAM_ERROR', 'HTTP 500'); });
  await assert.rejects(s2.plugin.catalog.list({ categoryId: 'cm' }, ctx()), (e) => e.code === 'UPSTREAM_ERROR');
});


