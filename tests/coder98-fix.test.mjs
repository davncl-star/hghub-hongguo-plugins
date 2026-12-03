import test from 'node:test';
import assert from 'node:assert/strict';
import { createHost, context, PluginError } from './helpers.mjs';

const MODS = Object.fromEntries(await Promise.all([
  '4kav', 'anfuns', 'aowu', 'hanime', 'hjkk', 'jdys', 'pornhub',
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

test('hanime：改用 hanime1.com，導覽標籤與 .video-item-container 卡片可解析', async () => {
  const nav = doc({
    '#main-nav-home > a.nav-item': [
      el({ href: '/search?genre=Motion%20Anime' }, ' Motion Anime '),
      el({ href: '/tag/x' }, '新番預告'),
      el({ href: '/tag/y' }, 'H漫畫'),
      el({ href: '/tag/z' }, '里番'),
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
  assert.deepEqual(cats.map((c) => c.label), ['Motion Anime', '里番']);
  assert.equal(s.requests[0].url, 'https://hanime1.com/');
  const { items } = await s.plugin.catalog.list({ categoryId: cats[0].id }, ctx());
  assert.equal(items.length, 1);
  assert.equal(items[0].title, '元アイドル系ユー〇ューバー');
  assert.equal(items[0].cover, 'https://vdownload.hembed.com/image/thumbnail/409131l.jpg?secure=abc==,1797310237');
  assert.equal(items[0].badge, '02:06');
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

test('anfuns：HTTP 429 明確回報限流，不再靜默回空列表', async () => {
  const s = setup('anfuns', () => ({ data: '', status: 429 }));
  await assert.rejects(s.plugin.catalog.list({ categoryId: '0' }, ctx()), (e) => {
    assert.equal(e.code, 'UPSTREAM_ERROR');
    assert.equal(e.retryable, true);
    assert.match(e.message, /429/);
    return true;
  });
});

test('anfuns：同源 JS 挑戰會自動跟隨一次，第三方廣告跳轉明確拒絕', async () => {
  const page = doc({ '.hl-list-item, li.hl-list-item': [el({}, '', {
    '.hl-item-thumb': [el({ href: '/v/1.html', 'data-original': '/cover.jpg' })],
    '.hl-item-title': [el({}, '動漫一')],
  })] });
  const steps = [
    () => ({ data: "<script>window.location.replace('https://www.anfuns.org/?ch=1&js=abc&sid=1')</script>", status: 200 }),
    () => ({ data: 'ok', status: 200 }),
  ];
  let n = 0;
  const s = setup('anfuns', () => steps[n++](), { parse: () => page });
  const { items } = await s.plugin.catalog.list({ categoryId: '0' }, ctx());
  assert.equal(s.requests.length, 2);
  assert.match(s.requests[1].url, /ch=1&js=abc/);
  assert.equal(items[0].title, '動漫一');
  const bad = setup('anfuns', () => ({ data: '', status: 302,
    headers: { location: 'http://click-v4.junimedclk.com/click?i=x' } }));
  await assert.rejects(bad.plugin.catalog.list({ categoryId: '0' }, ctx()), (e) => {
    assert.equal(e.code, 'UPSTREAM_ERROR');
    assert.equal(e.retryable, false);
    assert.match(e.message, /click-v4.junimedclk.com/);
    return true;
  });
});

test('jdys：廣告站 302 不被跟随，回報非重試的上游錯誤而非空白資料', async () => {
  const s = setup('jdys', () => ({ data: '', status: 302,
    headers: { location: 'http://click-v4.junimedclk.com/click?i=token' } }));
  await assert.rejects(s.plugin.catalog.list({ categoryId: '/' }, ctx()), (e) => {
    assert.equal(e.code, 'UPSTREAM_ERROR');
    assert.equal(e.retryable, false);
    assert.match(e.message, /第三方广告验证.*click-v4.junimedclk.com/);
    return true;
  });
});

test('aowu：DNS 失敗明確提示備用入口，endpoints 列出可用候選網域', async () => {
  const s = setup('aowu', () => { throw new PluginError('NETWORK', 'DNS 解析失敗'); });
  const eps = s.plugin.endpoints.list();
  assert.deepEqual(eps.map((e) => e.url), ['https://www.aowu.tv', 'https://www.aowudm.com', 'https://www.moefun.net']);
  await assert.rejects(s.plugin.catalog.list({ categoryId: '20' }, ctx()), (e) => {
    assert.equal(e.code, 'NETWORK');
    assert.equal(e.retryable, true);
    assert.match(e.message, /www.aowudm.com.*www.moefun.net/);
    return true;
  });
});

test('hjkk：連線失敗明確提示備用入口，endpoints 與分類表仍可用', async () => {
  const s = setup('hjkk', () => { throw new PluginError('NETWORK', 'ECONNREFUSED'); });
  assert.deepEqual(s.plugin.endpoints.list().map((e) => e.url),
    ['https://www.hanjukankan.com', 'https://www.hanjukan.com']);
  assert.deepEqual((await s.plugin.catalog.getCategories()).map((c) => c.id), ['1', '2', '3']);
  await assert.rejects(s.plugin.catalog.list({ categoryId: '1' }, ctx()), (e) => {
    assert.equal(e.code, 'NETWORK');
    assert.equal(e.retryable, true);
    assert.match(e.message, /www.hanjukan.com/);
    return true;
  });
});
