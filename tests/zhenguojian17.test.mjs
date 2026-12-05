import test from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createHost, context } from './helpers.mjs';

const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

const IDS = [
  'huangdou', 'huangju', 'yeguo', 'dsd', 'guipian', 'hanxiaoquan',
  'maoguo', 'fanguo', 'guanguo', 'heguo', 'xingguo', 'huaguo', 'niuguo',
  'wangguo', 'faguo', 'piguo', 'wuguo',
];
const PLUGINS = Object.fromEntries(await Promise.all(IDS.map(async (id) => {
  const mod = await import('../src/zhenguojian/' + id + '.js');
  return [id, mod];
})));

// helpers.mjs 是共享檔案，不在這裡改；自行補上 host API 的 AES 與 decodeText。
function makeHost(handler) {
  const created = createHost(handler);
  const { host } = created;
  function transform(params, data, encrypt) {
    const mode = (params && params.mode) || 'cbc';
    const key = params && params.key;
    const iv = mode === 'ecb' ? null : params.iv;
    const algorithm = 'aes-' + key.length * 8 + '-' + mode;
    const cipher = encrypt ? createCipheriv(algorithm, key, iv) : createDecipheriv(algorithm, key, iv);
    if (params && params.padding === 'none') cipher.setAutoPadding(false);
    const buffer = Buffer.from(data);
    return new Uint8Array(Buffer.concat([cipher.update(buffer), cipher.final()]));
  }
  host.crypto.aesEncrypt = (params, data) => transform(params, data, true);
  host.crypto.aesDecrypt = (params, data) => transform(params, data, false);
  host.codec.decodeText = (data, charset) => new TextDecoder(charset || 'utf-8').decode(data);
  return created;
}

function json(data, status) { return { data: JSON.stringify(data), status }; }
function html(data, status) { return { data, status }; }

const FIXTURES = {};

FIXTURES.maoguo = {
  categoryId: '0', mediaId: 'maoguo:1001', episodeId: 'maoguo:1001:1',
  matchUrl: 'https://api-store.qmplaylet.com/detail?playlet_id=1001',
  streamUrl: 'https://cdn.example.test/mao-1.mp4',
  responder(request) {
    const url = request.url;
    if (url.includes('/api/v1/playlet/index?')) return json({ data: { list: [
      { playlet_id: '1001', title: '貓果劇', image_link: '/cover.jpg', total_episode_num: 2, tags: ['甜宠'] }
    ] } });
    if (url.includes('/api/v1/playlet/search?')) return json({ data: { list: [
      { playlet_id: '1001', title: '貓果劇', cover: 'https://cdn.example.test/mao.jpg' }
    ] } });
    if (url.includes('/player/api/v1/playlet/info?')) return json({ data: {
      playlet_id: '1001', title: '貓果劇', intro: '測試劇情',
      play_list: [
        { sort: 1, video_url: 'https://cdn.example.test/mao-1.mp4' },
        { sort: 2, video_url: 'https://cdn.example.test/mao-2.mp4' }
      ]
    } });
    return json({ data: { list: [] } });
  }
};

FIXTURES.fanguo = {
  categoryId: '都市', mediaId: 'fanguo:2001#src', episodeId: 'fanguo:2001#src:1',
  matchUrl: 'https://xifan-api-cn.youlishipin.com/xifan/drama/getDuanjuInfo?duanjuId=2001&source=src',
  streamUrl: 'https://cdn.example.test/fan-1.m3u8',
  responder(request) {
    const url = request.url;
    if (url.includes('/xifan/search/getSearchList?')) return json({ result: { elements: [{ contents: [
      { duanjuVo: { duanjuId: '2001', source: 'src', title: '飯果劇', coverImageUrl: '/fan.jpg', categories: ['都市'] } }
    ] }] } });
    if (url.includes('/xifan/drama/getDuanjuInfo?')) return json({ result: {
      duanjuId: '2001', source: 'src', title: '飯果劇', description: '測試劇情',
      episodeList: [
        { index: 1, playUrl: 'https://cdn.example.test/fan-1.m3u8' },
        { index: 2, playUrl: 'https://cdn.example.test/fan-2.m3u8' }
      ]
    } });
    return json({ result: { elements: [] } });
  }
};

FIXTURES.guanguo = {
  categoryId: '最新', mediaId: 'guanguo:3001', episodeId: 'guanguo:3001:1',
  matchUrl: 'https://api.drama.9ddm.com/drama/home/shortVideoDetail?oneId=3001',
  streamUrl: 'https://cdn.example.test/guan-1.mp4',
  responder(request) {
    const url = request.url;
    if (url.includes('/drama/home/search?')) return json({ data: [
      { oneId: '3001', title: '觀果劇', horzPoster: '/guan.jpg', shortPlayTag: ['逆襲'] }
    ] });
    if (url.includes('/drama/home/shortVideoDetail?')) return json({
      oneId: '3001', title: '觀果劇', description: '測試劇情', totalEpisodeCount: 2,
      data: [
        { playOrder: 1, playUrl: 'https://cdn.example.test/guan-1.mp4' },
        { playOrder: 2, videoClarityList: [{ clarity: 720, playUrl: 'https://cdn.example.test/guan-2.mp4' }] }
      ]
    });
    return json({ data: [] });
  }
};

FIXTURES.guipian = {
  categoryId: '3', mediaId: 'guipian:4001', episodeId: 'guipian:4001:1',
  matchUrl: 'https://guipianwu.com/nv/4001.html',
  streamUrl: 'https://cdn.example.test/gui-1.m3u8',
  responder(request) {
    const url = request.url;
    if (url.includes('/list/')) return html('<ul class="row video-list video-film-list"><li><a class="video-link" href="/nv/4001.html" title="鬼片劇"><img data-original="/gui.jpg"></a></li></ul>');
    if (url.includes('/xml/rss.xml')) return html('<rss><item><title>測試鬼片劇</title><link>https://guipianwu.com/nv/4001.html</link></item></rss>');
    if (url.includes('/nv/4001.html')) return html([
      '<h1 class="media-title">鬼片劇</h1>',
      '<div class="detail-img"><img src="/gui.jpg"></div>',
      '<li class="swiper-slide ewave-tab" data-target="#ewave-playlist-1">線路一</li>',
      '<div id="ewave-playlist-1">',
      "<li><a title='第1集' href='/play/4001-1-1.html'>第1集</a></li>",
      "<li><a title='第2集' href='/play/4001-1-2.html'>第2集</a></li>",
      '</div></section>'
    ].join(''));
    if (url.includes('/play/4001-1-1.html')) return html('<script>var now="https://cdn.example.test/gui-1.m3u8";</script>');
    return html('');
  }
};

FIXTURES.hanxiaoquan = {
  categoryId: '1', mediaId: 'hanxiaoquan:5001', episodeId: 'hanxiaoquan:5001:1',
  matchUrl: 'https://www.jennyhow.com/hanxiaoquan/5001.html',
  streamUrl: 'https://cdn.example.test/hxq-1.m3u8',
  responder(request) {
    const url = request.url;
    if (url.includes('/hxq/') || url.includes('/search.php')) return html('<a href="/hanxiaoquan/5001.html" title="韓劇測試" class="module-item-pic"><img data-src="/hxq.jpg"></a>');
    if (url.includes('/hanxiaoquan/5001.html')) return html([
      '<h1 class="page-title">韓劇測試</h1>',
      '<meta property="og:image" content="/hxq.jpg">',
      '<a href="#playlist1"><i class="icon"></i>線路一</a>',
      '<div id="playlist1">',
      '<a title="第1集" href="/play/5001-1-1.html">第1集</a>',
      '<a title="第2集" href="/play/5001-1-2.html">第2集</a>',
      '</div><div class="module-footer"></div>'
    ].join(''));
    if (url.includes('/play/5001-1-1.html')) return html('<script>var now="https://cdn.example.test/hxq-1.m3u8";</script>');
    return html('');
  }
};

FIXTURES.xingguo = {
  categoryId: '1287', mediaId: 'xingguo:6001', episodeId: 'xingguo:6001:1',
  matchUrl: 'http://read.api.duodutek.com/novel-api/basedata/book/getChapterList?bookId=6001',
  streamUrl: 'https://cdn.example.test/xing-1.mp4',
  responder(request) {
    const url = request.url;
    if (url.includes('/getResourceById?')) return json({ data: { datalist: [
      { id: '6001', name: '星果劇', icon: '/xing.jpg', chapterCount: 2 }
    ] } });
    if (url.includes('/searchBook?')) return json({ data: { datalist: [
      { id: '6001', name: '星果劇', cover: 'https://cdn.example.test/xing.jpg' }
    ] } });
    if (url.includes('/getChapterList?')) return json({ data: [
      { chapterNum: 1, title: '第1集', shortPlayUrl: 'https://cdn.example.test/xing-1.mp4' },
      { chapterNum: 2, title: '第2集', playUrl: 'https://cdn.example.test/xing-2.mp4' }
    ] });
    return json({ data: { datalist: [] } });
  }
};

function maccmsFixture({ source, categoryId, seriesId, detailPath, matchUrl, streamUrl }) {
  const mediaId = source + ':' + seriesId;
  const card = '<li class="module-item"><a href="' + detailPath + '" title="' + source + '劇"><img data-src="/cover.jpg"></a></li>';
  const detail = [
    '<h1 class="page-title">' + source + '劇</h1>',
    '<div class="content__playlist">',
    '<a href="/play/' + seriesId + '-1.html">第1集</a>',
    '<a href="/play/' + seriesId + '-2.html">第2集</a>',
    '</div>'
  ].join('');
  return {
    categoryId, mediaId, episodeId: mediaId + ':1', matchUrl, streamUrl,
    responder(request) {
      const url = request.url;
      if (url.includes('/play/' + seriesId + '-1.html')) return html('<script>var player_aaaa = {"url":"' + streamUrl + '"}</script>');
      if (url.endsWith(detailPath)) return html(detail);
      return html(card);
    }
  };
}

FIXTURES.huaguo = maccmsFixture({
  source: 'huaguo', categoryId: '27', seriesId: '7001',
  detailPath: '/zywview/7001.html', matchUrl: 'https://www.zywest263.com/zywview/7001.html',
  streamUrl: 'https://cdn.example.test/hua-1.m3u8'
});
test('wangguo：主頁與 catalog 使用真站 col-lg-2 卡片，不再「無法連接服務器」', async () => {
  const fixture = FIXTURES.wangguo;
  const { host, requests } = makeHost(fixture.responder);
  const plugin = PLUGINS.wangguo.default(host);
  const sections = await plugin.home.getSections({}, { signal: null });
  assert.ok(sections.items.length > 0, '首頁要有分類內容');
  const cats = await plugin.catalog.getCategories({ signal: null });
  assert.deepEqual(cats, [{ id: 'default', label: '推荐' }]);
  const list = await plugin.catalog.list({ categoryId: 'default' }, { signal: null });
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].id, 'wangguo:7002');
  assert.ok(requests.some(request => request.url.includes('duanju2.com')));
});

FIXTURES.wangguo = (() => {
  const base = maccmsFixture({
    source: 'wangguo', categoryId: 'default', seriesId: '7002',
    detailPath: '/vod/7002.html', matchUrl: 'https://www.duanju2.com/vod/7002.html',
    streamUrl: 'https://cdn.example.test/wang-1.m3u8'
  });
  // 2026-12-04 真站 HTML：卡片是 <div class='col-lg-2 col-md-4 col-6'><article><div class='entry-media'><a href='/vod/N.html'>...
  const realCard = '<div class="col-lg-2 col-md-4 col-6"><article class="post"><div class="entry-media"><a href="/vod/7002.html" title="wangguo劇"><img data-src="/cover.jpg"><span class="meta-post-type2">全集</span></a></div><header class="entry-header"><a href="/vod/7002.html">wangguo劇</a></header></article></div>';
  const realDetail = '<h1 class="page-title">wangguo劇</h1><div class="content__playlist"><a href="/play/7002-1.html">第1集</a><a href="/play/7002-2.html">第2集</a></div>';
  return {
    ...base,
    responder(request) {
      const url = request.url;
      if (url.includes('/play/7002-1.html')) return html('<script>var player_aaaa = {"url":"' + base.streamUrl + '"}</script>');
      if (url.endsWith('/vod/7002.html')) return html(realDetail);
      return html(realCard);
    }
  };
})();
FIXTURES.faguo = maccmsFixture({
  source: 'faguo', categoryId: 'default', seriesId: '7003',
  detailPath: '/xzyxvd/7003.html', matchUrl: 'https://www.xzyx168.com/xzyxvd/7003.html',
  streamUrl: 'https://cdn.example.test/fa-1.mp4'
});
FIXTURES.piguo = maccmsFixture({
  source: 'piguo', categoryId: '67', seriesId: '7004',
  detailPath: '/movie/7004', matchUrl: 'https://ptt.red/movie/7004',
  streamUrl: 'https://cdn.example.test/pi-1.m3u8'
});
FIXTURES.wuguo = maccmsFixture({
  source: 'wuguo', categoryId: 'default', seriesId: '7005',
  detailPath: '/index.php/vod/detail/id/7005.html', matchUrl: 'https://www.duanju55.com/index.php/vod/detail/id/7005.html',
  streamUrl: 'https://cdn.example.test/wu-1.mp4'
});

FIXTURES.huangdou = {
  categoryId: 'latest', mediaId: 'huangdou:hd1001', episodeId: 'huangdou:hd1001:1',
  matchUrl: 'https://tideember.cc/detail/hd1001',
  streamUrl: 'https://cdn.example.test/hd-1.m3u8',
  responder(request) {
    const url = request.url;
    const row = { id: 'hd1001', name: '黃豆劇', img_y: '/hd.jpg', episode_count: 2, category: '短劇' };
    if (url.includes('/api/drama/detail')) return json({ status: 'y', data: { ...row, episodes: [
      { seq: 1, name: '第1集' }, { seq: 2, name: '第2集' }
    ] } });
    if (url.includes('/api/drama/play')) return json({ status: 'y', data: { m3u8: 'https://cdn.example.test/hd-1.m3u8', duration: 60 } });
    return json({ status: 'y', data: { list: [row] } });
  }
};

FIXTURES.huangju = {
  categoryId: '@new', mediaId: 'huangju:ju-1001', episodeId: 'huangju:ju-1001:ep1',
  matchUrl: 'https://huangju.net/drama/ju-1001',
  streamUrl: 'https://cdn.example.test/hj-1.m3u8',
  responder(request) {
    const url = request.url;
    if (url.includes('/auth/guest')) return json({ token: 'guest-test-token' });
    if (url.includes('/categories')) return json([{ slug: 'romance', name: '愛情' }]);
    if (url.includes('/play/')) return {
      data: JSON.stringify({ url: 'https://cdn.example.test/hj-1.m3u8' }),
      headers: { 'set-cookie': [
        'CloudFront-Policy=policy1',
        'CloudFront-Signature=sig1',
        'CloudFront-Key-Pair-Id=key1'
      ] }
    };
    if (url.includes('/dramas/')) return json({
      id: '1001', slug: 'ju', title: '劇果劇', totalEpisodes: 2,
      episodes: [{ id: 'ep1' }, { id: 'ep2' }]
    });
    if (url.includes('/dramas?')) return json({
      items: [{ id: '1001', slug: 'ju', title: '劇果劇', coverUrl: '/hj.jpg', totalEpisodes: 2 }],
      page: 1, pageSize: 20, total: 1
    });
    return json({ items: [], page: 1, pageSize: 20, total: 0 });
  }
};

function nextData(pageProps) {
  return html('<script id="__NEXT_DATA__" type="application/json">' + JSON.stringify({ props: { pageProps } }) + '</script>');
}

FIXTURES.heguo = {
  categoryId: '462', mediaId: 'heguo:b-1', episodeId: 'heguo:b-1:1',
  matchUrl: 'https://www.kuaikaw.cn/drama/b-1',
  streamUrl: 'https://cdn.example.test/he-1.mp4',
  responder(request) {
    const url = request.url;
    const book = { bookId: 'b-1', bookName: '河果劇', coverWap: '/he.jpg', totalChapterNum: 2 };
    if (url.includes('/seo/video/6007')) return json({ data: { bookList: [book] } });
    if (url.includes('/episode/b-1/')) return nextData({ chapterInfo: { chapterVideoVo: { mp4: 'https://cdn.example.test/he-1.mp4' } } });
    if (url.includes('/drama/b-1')) return nextData({ bookInfoVo: book, chapterList: [
      { chapterId: 'c1', chapterNum: 1, chapterName: '第1集' },
      { chapterId: 'c2', chapterNum: 2, chapterName: '第2集' }
    ] });
    return nextData({ bookList: [book] });
  }
};

function niuEncrypted(data, url) {
  const parsed = new URL(url);
  const key = Buffer.from(parsed.pathname + parsed.search, 'utf8').subarray(0, 16);
  const cipher = createCipheriv('aes-128-ecb', key, null);
  const body = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final()]);
  return { data: body.toString('base64') };
}

FIXTURES.niuguo = {
  categoryId: '1', mediaId: 'niuguo:niu1001', episodeId: 'niuguo:niu1001:1',
  matchUrl: 'https://ccc.chaojichaojichanga.com:35620/detail/niu1001',
  streamUrl: 'https://cdn.example.test/niu-1.m3u8',
  responder(request) {
    const url = request.url;
    if (url.includes('/jx/')) return json({ url: 'https://cdn.example.test/niu-1.m3u8' });
    if (url.includes('/detail?')) return niuEncrypted({
      vod_id: 'niu1001', vod_name: '牛果劇', vod_pic: '/niu.jpg', vod_total: 2,
      sources: [{ episodes: [
        { name: '第1集', url: 'playid1' }, { name: '第2集', url: 'playid2' }
      ] }]
    }, url);
    return niuEncrypted({ list: [
      { vod_id: 'niu1001', vod_name: '牛果劇', vod_pic: '/niu.jpg', vod_total: 2 }
    ] }, url);
  }
};

FIXTURES.dsd = {
  categoryId: '1', mediaId: 'dsd:8001', episodeId: 'dsd:8001:1-1',
  matchUrl: 'https://www.dsd.com.se/index.php/vod/play/id/8001/sid/1/nid/1.html',
  streamUrl: 'https://cdn.example.test/dsd-1.m3u8',
  responder(request) {
    const url = request.url;
    if (url.includes('/addons/vplayer/')) return html('<html><body></body></html>');
    if (url === 'https://www.dsd.com.se/') return html('<a href="/index.php/vod/type/id/1.html">精選</a><a href="/index.php/vod/type/id/2.html">字幕</a>');
    if (url.includes('/index.php/vod/search.html')) return html('<a class="video-item" href="/index.php/vod/play/id/8001/sid/1/nid/1.html" title="帝果劇"><span class="video-desc">帝果劇</span><img data-src="/dsd.jpg"></a>');
    if (url.includes('/index.php/vod/type/')) return html('<a class="video-item" href="/index.php/vod/play/id/8001/sid/1/nid/1.html" title="帝果劇"><span class="video-desc">帝果劇</span><img data-src="/dsd.jpg"></a>');
    if (url.includes('/index.php/vod/play/')) return html('<h1>帝果劇</h1>' +
      '<div class="labels"><a>劇集</a></div>' +
      '<a href="/index.php/vod/play/id/8001/sid/1/nid/1.html">第1集</a>' +
      '<a href="/index.php/vod/play/id/8001/sid/1/nid/2.html">第2集</a>' +
      '<script>var player_aaaa = {"id":"8001","sid":1,"nid":1,"url":"https://cdn.example.test/dsd-1.m3u8","encrypt":"0","poster":"https://cdn.example.test/dsd.jpg","vod_data":{"vod_name":"帝果劇","vod_class":"劇集"}}</script>');
    return html('');
  }
};

const yeguoEnvelope = (data) => json({ data, sign: '0'.repeat(32) });
FIXTURES.yeguo = {
  categoryId: 'theme:1', mediaId: 'yeguo:9001', episodeId: 'yeguo:9001:91001',
  matchUrl: 'https://ygdj7.com/drama/video/9001/',
  streamUrl: 'https://cdn.example.test/yg-1.m3u8',
  responder(request) {
    const url = request.url;
    if (url.includes('/api/home/contentOptions')) return yeguoEnvelope({
      video_filter: { theme: { list: [{ name: '懸疑', value: '1' }] }, setting: { list: [{ name: '都市', value: '2' }] } }
    });
    if (url.includes('/api/playlet/play')) return yeguoEnvelope({ episode_sort: 1, video_url: 'https://cdn.example.test/yg-1.m3u8' });
    if (url.includes('/api/playlet/detail')) return yeguoEnvelope({
      video_id: 9001, title: '野果劇', episode_count: 2,
      episodes: [{ id: 91001, sort: 1, title: '第1集' }, { id: 91002, sort: 2, title: '第2集' }]
    });
    if (url.includes('/api/search/result')) return yeguoEnvelope({
      list: [{ video_id: 9001, title: '測試野果劇', episode_count: 2, cover: 'https://cdn.example.test/yg.jpg' }], total: 1, has_more: false
    });
    if (url.includes('/api/theater/exploreList')) return yeguoEnvelope({
      list: [{ video_id: 9001, title: '野果劇', episode_count: 2, cover: 'https://cdn.example.test/yg.jpg' }], total: 1, has_more: false,
      filters: [{ key: 'theme', title: '題材', options: [{ value: 7, name: '野果原創' }] }, { key: 'setting', title: '設定', options: [{ value: 23, name: '都市日常' }] }]
    });
    return json({ data: {} });
  }
};

test('yeguo：新 api.php host 與 filters 分類可用', async () => {
  const { host, requests } = makeHost(FIXTURES.yeguo.responder);
  const plugin = PLUGINS.yeguo.default(host);
  const cats = await plugin.catalog.getCategories({ signal: {} });
  assert.deepEqual(cats, [{ id: 'theme:7', label: '野果原創' }, { id: 'setting:23', label: '都市日常' }]);
  assert.ok(requests.every(request => request.url.includes('yeguodj.com/api.php')));
  assert.ok(requests.some(request => request.url.includes('/api/theater/exploreList')));
});

test('17 個外掛均可 import，且只 export meta 與 default', () => {
  for (const id of IDS) {
    const mod = PLUGINS[id];
    assert.deepEqual(Object.keys(mod).sort(), ['default', 'meta'], id + ' exports');
    assert.equal(typeof mod.createPlugin, 'undefined', id + ' 不應 export createPlugin');
    assert.equal(typeof mod.default, 'function', id + ' default factory');
    assert.equal(mod.meta.id, 'zhenguojian.' + id, id + ' meta.id');
    assert.equal(mod.meta.protocol, 1, id + ' meta.protocol');
    assert.equal(mod.meta.version, VERSION, id + ' meta.version');
    const plugin = mod.default(createHost(() => ({})).host);
    for (const key of ['home', 'catalog', 'search', 'media']) {
      assert.ok(plugin[key], id + ' 缺少 ' + key);
    }
    const matchUrl = plugin.matchUrl
      ? plugin.matchUrl.bind(plugin)
      : (typeof plugin.media.matchUrl === 'function' ? plugin.media.matchUrl.bind(plugin.media) : null);
    assert.equal(typeof matchUrl, 'function', id + ' matchUrl');
  }
});

test('測試夾具涵蓋全部 17 個站源', () => {
  assert.deepEqual(Object.keys(FIXTURES).sort(), [...IDS].sort());
});

for (const id of IDS) {
  if (!FIXTURES[id]) continue;
  test(id + '：catalog / search / detail / playback 映射', async (t) => {
    const fixture = FIXTURES[id];
    const { host, requests } = makeHost(fixture.responder);
    const plugin = PLUGINS[id].default(host);
    const matchUrl = plugin.matchUrl
      ? plugin.matchUrl.bind(plugin)
      : plugin.media.matchUrl.bind(plugin.media);
    const ctx = context();

    const categories = await plugin.catalog.getCategories();
    assert.ok(Array.isArray(categories) && categories.length > 0, id + ' getCategories');
    assert.ok(categories.every((entry) => entry.id && entry.label), id + ' category 形狀');

    const listing = await plugin.catalog.list({ categoryId: fixture.categoryId }, ctx);
    assert.ok(Array.isArray(listing.items) && listing.items.length >= 1, id + ' catalog.list');
    assert.equal(listing.items[0].id, fixture.mediaId, id + ' catalog id 映射');
    assert.ok(listing.items[0].title, id + ' catalog title');

    const found = await plugin.search.search({ query: '測試' }, ctx);
    assert.ok(Array.isArray(found.items) && found.items.length >= 1, id + ' search.search');
    assert.equal(found.items[0].id, fixture.mediaId, id + ' search id 映射');

    const detail = await plugin.media.getDetail({ id: fixture.mediaId }, ctx);
    assert.equal(detail.id, fixture.mediaId, id + ' detail.id');
    assert.deepEqual(detail.playlists.map((item) => item.id), ['main'], id + ' playlists');
    const episodes = detail.playlists[0].episodes;
    assert.ok(episodes.length >= 2, id + ' episodes 數量');
    assert.equal(episodes[0].id, fixture.episodeId, id + ' episode.id 格式');
    assert.ok(episodes.every((episode) => episode.id.startsWith(fixture.mediaId + ':') && episode.index > 0), id + ' episode 前綴');

    const playback = await plugin.media.resolvePlayback({ episodeId: fixture.episodeId }, ctx);
    assert.equal(playback.streams[0].url, fixture.streamUrl, id + ' 播放 URL');
    assert.ok(['hls', 'progressive'].includes(playback.streams[0].format), id + ' 播放格式');
    assert.ok(Array.isArray(playback.servers) && playback.servers.length >= 1, id + ' servers');
    assert.ok(requests.length >= 4, id + ' 實際發出請求');

    assert.deepEqual(matchUrl({ url: fixture.matchUrl }), { mediaId: fixture.mediaId }, id + ' matchUrl');
    assert.equal(matchUrl({ url: 'https://example.invalid/video/123' }), null, id + ' matchUrl 外站');
    assert.equal(matchUrl({ url: 'not-a-url' }), null, id + ' matchUrl 無效輸入');
  });
}
