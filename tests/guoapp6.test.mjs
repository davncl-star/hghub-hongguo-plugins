import test from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { createHost, context } from './helpers.mjs';

const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
import beabox, { meta as beaboxMeta } from '../src/guoapp/beabox.js';
import chaoliu, { meta as chaoliuMeta } from '../src/guoapp/chaoliu.js';
import heitao, { meta as heitaoMeta } from '../src/guoapp/heitao.js';
import ikanbot, { meta as ikanbotMeta } from '../src/guoapp/ikanbot.js';
import jinguoduanju, { meta as jinguoduanjuMeta } from '../src/guoapp/jinguoduanju.js';
import missav, { meta as missavMeta } from '../src/guoapp/missav.js';

const PLUGINS = { beabox, chaoliu, heitao, ikanbot, jinguoduanju, missav };
const METAS = { beabox: beaboxMeta, chaoliu: chaoliuMeta, heitao: heitaoMeta, ikanbot: ikanbotMeta, jinguoduanju: jinguoduanjuMeta, missav: missavMeta };
const IDS = Object.keys(PLUGINS);

function withAES(handler) {
  const built = createHost(handler);
  built.host.crypto.aesDecrypt = function (options, data) {
    const algorithm = 'aes-' + (options.key.length * 8) + '-' + options.mode;
    const decipher = createDecipheriv(algorithm, options.key, options.iv);
    decipher.setAutoPadding(false);
    const plain = Buffer.concat([decipher.update(data), decipher.final()]);
    const use = options.padding === 'none' ? plain : plain.subarray(0, plain.length - plain[plain.length - 1]);
    return new Uint8Array(use);
  };
  return built;
}

function encryptedBeabox(payload) {
  const iv = Buffer.from('00112233445566778899aabbccddeeff', 'hex');
  const key = Buffer.from('f6322fa1c064370ea40c8cdc20649f8e', 'hex');
  const cipher = createCipheriv('aes-128-cbc', key, iv);
  return iv.toString('hex') + Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]).toString('hex');
}

function encryptedChaoliu(playId) {
  const key = Buffer.from('0123456789abcdef', 'utf8');
  const cipher = createCipheriv('aes-128-cbc', key, key);
  const b64 = Buffer.concat([cipher.update(playId, 'utf8'), cipher.final()]).toString('base64');
  return [...b64].map(ch => ((ch.charCodeAt(0) ^ 18).toString(11))).join('l');
}

test('六個名稱空間都能 import 且 meta 符合合約', () => {
  for (const id of IDS) {
    const plugin = PLUGINS[id];
    assert.equal(typeof plugin, 'function', id);
    const meta = METAS[id];
    assert.equal(meta.id, 'zhenguojian.' + id);
    assert.equal(meta.protocol, 1);
    assert.equal(meta.version, VERSION);
    assert.equal(meta.kind, 'source');
  }
});

test('beabox：catalog / detail / playback 映射與 AES payload', async () => {
  const detail = {
    vodId: 'bb1', vodName: '筆盒範例', vodPic: '/cover.jpg', vodClass: '動作,科幻',
    vodPlaySource: { 'beabox-app': [{ url: 'https://cdn.example.com/bb.m3u8', from: 'beabox-app', flag: '第1集' }] }
  };
  let detailCalls = 0;
  const { host, requests } = withAES(async request => {
    const url = new URL(request.url);
    if (url.pathname === '/api/configs') return { data: { code: 200, data: { home_tags: '動作,科幻' } } };
    if (url.pathname === '/api/vod/latest') return { data: { code: 200, data: { list: [detail], totalPages: 1 } } };
    if (url.pathname === '/api/vod/detail/bb1') { detailCalls++; return { data: { code: 200, data: encryptedBeabox(detail) } }; }
    return { status: 404, data: {} };
  });
  const plugin = beabox(host);
  const list = await plugin.catalog.list({ categoryId: '' }, context());
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].id, 'beabox:bb1');
  assert.equal(list.items[0].title, '筆盒範例');
  assert.deepEqual(list.items[0].cover.transform, { type: 'plugin', name: 'beabox-cover' });
  assert.equal(list.next, null);
  const item = await plugin.media.getDetail({ id: 'beabox:bb1' }, context());
  assert.equal(item.playlists[0].id, 'main');
  assert.deepEqual(item.playlists[0].episodes.map(episode => episode.id), ['beabox:bb1:1']);
  const playback = await plugin.media.resolvePlayback({ episodeId: 'beabox:bb1:1' }, context());
  assert.equal(playback.streams[0].url, 'https://cdn.example.com/bb.m3u8');
  assert.equal(playback.streams[0].format, 'hls');
  assert.equal(playback.servers[0].id, 'beabox-app');
  assert.equal(detailCalls, 1, '詳情與播放應共用 60 秒詳情快取，避免重打慢介面');
  assert.equal(beaboxMeta.timeouts.read, 25);
  assert.equal(beaboxMeta.timeouts.playback, 25);
  assert.ok(requests.some(request => request.url.includes('/api/vod/latest')));
  assert.deepEqual(plugin.media.matchUrl({ url: 'https://bh4066.top/detail/bb1' }), { mediaId: 'beabox:bb1' });
});

test('beabox：home.getSections 與 catalog.getCategories 共用分類，不再只靠 home_tags', async () => {
  const detail = { vodId: 'bb1', vodName: '動作片', vodPic: '/cover.jpg', vodClass: '動作,科幻', vodPlaySource: {} };
  let configsCall = 0;
  const { host } = withAES(async request => {
    const url = new URL(request.url);
    if (url.pathname === '/api/configs') { configsCall++; return { data: { code: 200, data: {} } }; }
    if (url.pathname === '/api/vod/latest') return { data: { code: 200, data: { list: [detail], totalPages: 1 } } };
    if (url.pathname === '/api/vod/search') return { data: { code: 200, data: { list: [detail], totalPages: 1 } } };
    return { status: 404, data: {} };
  });
  const plugin = beabox(host);
  const sections = await plugin.home.getSections({}, context());
  assert.equal(configsCall >= 1, true);
  assert.ok(sections.items.some(section => section.id === '動作' || section.id === '科幻' || section.id === 'latest'));
});

test('beabox：host 自動解壓 gzip 後仍能取得 vodClass 陣列分類', async () => {
  const detail = { vodId: 'gz1', vodName: 'gzip 片', vodPic: '/c.jpg', vodClass: ['黑丝', '制服'], vodPlaySource: {} };
  const gz = gzipSync(Buffer.from(JSON.stringify({ code: 200, data: { total: 1, page: 1, limit: 20, totalPages: 1, data: [detail] } }), 'utf8'));
  const { host } = withAES(async request => {
    const url = new URL(request.url);
    if (url.pathname === '/api/configs') return { data: { code: 200, data: {} } };
    if (url.pathname === '/api/vod/latest') return { data: gunzipSync(gz).toString('utf8') };
    return { status: 404, data: {} };
  });
  const plugin = beabox(host);
  const cats = await plugin.catalog.getCategories(context());
  assert.ok(cats.some(c => c.id === '黑丝'), '需從 gzip 回應的 vodClass 取得分類');
  assert.ok(cats.some(c => c.id === '制服'));
});

test('beabox：分類直接查上游搜尋，保留完整一頁並清洗 em 標籤', async () => {
  const rows = [
    { vodId: 'bbA', vodName: '<em>黑</em><em>丝</em> &amp; 制服', vodClass: ['<em>黑</em><em>丝</em>', '制服'], vodContent: 'A &amp; B' },
    { vodId: 'bbA', vodName: '重複項目', vodClass: ['黑丝'] },
    { vodId: 'bbB', vodName: '同一分類第二片', vodClass: ['黑丝'] }
  ];
  const { host, requests } = withAES(async request => {
    const url = new URL(request.url);
    if (url.pathname === '/api/vod/search') return { data: { code: 200, data: { list: rows, total: 1000, totalPages: 50 } } };
    return { status: 404, data: {} };
  });
  const plugin = beabox(host);
  const first = await plugin.catalog.list({ categoryId: '黑丝' }, context());
  assert.deepEqual(first.items.map(item => item.id), ['beabox:bbA', 'beabox:bbB']);
  assert.equal(first.items[0].title, '黑丝 & 制服');
  assert.equal(first.items[0].description, 'A & B');
  assert.deepEqual(first.items[0].tags, ['黑丝', '制服']);
  assert.equal(first.total, 1000);
  assert.equal(JSON.parse(first.next).page, 2);
  const searchRequest = requests.find(request => new URL(request.url).pathname === '/api/vod/search');
  assert.equal(searchRequest.url.includes('keyword=%E9%BB%91%E4%B8%9D'), true);
  assert.equal(searchRequest.url.includes('sort=latest'), true);
  assert.equal(requests.some(request => new URL(request.url).pathname === '/api/vod/latest'), false);
  const second = await plugin.catalog.list({ categoryId: '黑丝', cursor: first.next }, context());
  assert.equal(requests.filter(request => new URL(request.url).pathname === '/api/vod/search').at(-1).url.includes('page=2'), true);
  assert.equal(second.total, 1000);
});

test('beabox：搜尋游標可連續取頁且不依賴記憶', async () => {
  const { host, requests } = withAES(async request => {
    const url = new URL(request.url);
    if (url.pathname === '/api/vod/search') return { data: { code: 200, data: { list: [{ vodId: 's' + url.searchParams.get('page'), vodName: '搜尋結果', vodClass: [] }], total: 40, totalPages: 2 } } };
    return { status: 404, data: {} };
  });
  const plugin = beabox(host);
  const first = await plugin.search.search({ query: '關鍵詞' }, context());
  assert.equal(first.items[0].id, 'beabox:s1');
  assert.equal(first.total, 40);
  const second = await plugin.search.search({ query: '關鍵詞', cursor: first.next }, context());
  assert.equal(second.items[0].id, 'beabox:s2');
  assert.equal(second.next, null);
  const last = requests.filter(request => new URL(request.url).pathname === '/api/vod/search').at(-1);
  assert.equal(new URL(last.url).searchParams.get('page'), '2');
  assert.equal(new URL(last.url).searchParams.get('keyword'), '關鍵詞');
});

test('beabox：首頁三個分類並行請求，分類清單保留全部 37 個官方標籤', async () => {
  const tags = Array.from({ length: 37 }, (_, index) => '標籤' + index);
  let active = 0;
  let maxActive = 0;
  let configsCalls = 0;
  const { host } = withAES(async request => {
    const url = new URL(request.url);
    if (url.pathname === '/api/configs') { configsCalls++; return { data: { code: 200, data: { home_tags: tags.join(',') } } }; }
    if (url.pathname === '/api/vod/search') {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise(resolve => setTimeout(resolve, 15));
      active--;
      return { data: { code: 200, data: { list: [{ vodId: 'p' + url.searchParams.get('page'), vodName: url.searchParams.get('keyword'), vodClass: [] }], totalPages: 1 } } };
    }
    return { status: 404, data: {} };
  });
  const plugin = beabox(host);
  const categories = await plugin.catalog.getCategories(context());
  assert.equal(categories.length, 38);
  assert.equal(categories.at(-1).id, '標籤36');
  const sections = await plugin.home.getSections({}, context());
  assert.equal(sections.items.length, 3);
  assert.equal(maxActive, 3);
  assert.equal(configsCalls, 1, '首頁應沿用分類快取，不重打 /configs');
});

test('beabox：首頁單一標籤失敗仍回傳成功分區，避免整個首頁超時', async () => {
  const { host } = withAES(async request => {
    const url = new URL(request.url);
    if (url.pathname === '/api/configs') return { data: { code: 200, data: { home_tags: '壞標籤,好標籤' } } };
    if (url.pathname === '/api/vod/search') {
      if (url.searchParams.get('keyword') === '壞標籤') throw new Error('slow upstream');
      return { data: { code: 200, data: { list: [{ vodId: 'ok1', vodName: '可用分區', vodClass: [] }], totalPages: 1 } } };
    }
    return { status: 404, data: {} };
  });
  const plugin = beabox(host);
  const sections = await plugin.home.getSections({}, context());
  assert.deepEqual(sections.items.map(section => section.id), ['好標籤']);
  assert.equal(sections.items[0].items[0].id, 'beabox:ok1');
});

test('beabox：storage 包裝值與寫入失敗不會拖慢或破壞列表', async () => {
  const seen = [];
  const { host } = withAES(async request => {
    const url = new URL(request.url);
    seen.push(request);
    if (url.pathname === '/api/vod/latest') return { data: { code: 200, data: { list: [{ vodId: 'store1', vodName: '儲存範例', vodClass: [] }], totalPages: 1 } } };
    return { status: 404, data: {} };
  }, { storage: { 'guoapp.beabox.site': { t: 'string', v: 'https://bh4066.top' } } });
  host.storage.set = async () => { throw new Error('storage unavailable'); };
  const plugin = beabox(host);
  const first = await plugin.catalog.list({ categoryId: '' }, context());
  const second = await plugin.catalog.list({ categoryId: '' }, context());
  assert.equal(first.items[0].id, 'beabox:store1');
  assert.equal(second.items[0].id, 'beabox:store1');
  assert.equal(seen.length, 2, '包裝網址應直接命中，且第二次沿用 activeSite');
});

test('beabox：舊版 null 分類快取會立即清除並重試，不再鎖死 30 分鐘', async () => {
  const cachedAt = Date.now();
  const { host, storage } = withAES(async request => {
    const url = new URL(request.url);
    if (url.pathname === '/api/configs') return { data: { code: 200, data: { home_tags: '動作,科幻' } } };
    return { status: 404, data: {} };
  }, { storage: {
    'guoapp.beabox.site': { t: 'string', v: 'https://bh4066.top' },
    'guoapp.beabox.categories.tags': { at: cachedAt, v: null }
  } });
  const plugin = beabox(host);
  const categories = await plugin.catalog.getCategories(context());
  assert.deepEqual(categories.map(category => category.id), ['all', '動作', '科幻']);
  const saved = storage.get('guoapp.beabox.categories.tags');
  assert.equal(Array.isArray(saved.v), true, '重試成功後應寫入有效分類而非 null');
});

test('beabox：分類載入失敗不寫入 null，下次呼叫會重新連上游', async () => {
  let fail = true;
  let configsCalls = 0;
  const { host, storage } = withAES(async request => {
    const url = new URL(request.url);
    if (url.pathname === '/api/configs') {
      configsCalls++;
      if (fail) return { status: 503, data: {} };
      return { data: { code: 200, data: { home_tags: '動作,科幻' } } };
    }
    if (url.pathname === '/api/vod/latest' && fail) return { status: 503, data: {} };
    return { status: 404, data: {} };
  }, { storage: { 'guoapp.beabox.site': { t: 'string', v: 'https://bh4066.top' } } });
  const plugin = beabox(host);
  await assert.rejects(() => plugin.catalog.getCategories(context()), /笔盒標籤分類讀取失敗/);
  assert.equal(storage.has('guoapp.beabox.categories.tags'), false, ' transient failure 不可寫入分類快取');
  fail = false;
  const categories = await plugin.catalog.getCategories(context());
  assert.deepEqual(categories.map(category => category.id), ['all', '動作', '科幻']);
  assert.equal(configsCalls >= 2, true, '恢復後必須再次請求 /configs');
});

test('beabox：封面 transformResource 解開 XOR data URL', () => {
  const { host } = createHost(async () => ({ data: '' }));
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
  const armored = Buffer.from('data:image/jpeg;base64,' + jpeg.toString('base64'), 'utf8');
  const encrypted = Buffer.from(armored);
  // 真上游 XOR 前 4096 bytes，包含 data URI 前綴與鄰近 base64 內容。
  for (let index = 0; index < Math.min(4096, encrypted.length); index++) encrypted[index] ^= 18;
  const result = beabox(host).transformResource({ name: 'beabox-cover', data: new Uint8Array(encrypted), contentType: 'text/plain' });
  assert.deepEqual(Buffer.from(result.data), jpeg);
  assert.equal(result.contentType, 'image/jpeg');
  const untouched = beabox(host).transformResource({ name: 'other', data: new Uint8Array([1, 2]), contentType: 'x' });
  assert.deepEqual([...untouched.data], [1, 2]);

  const large = Buffer.alloc(512 * 1024);
  for (let index = 0; index < large.length; index++) large[index] = index % 251;
  const largeArmored = Buffer.from('data:image/jpeg;base64,' + large.toString('base64'), 'utf8');
  for (let index = 0; index < Math.min(4096, largeArmored.length); index++) largeArmored[index] ^= 18;
  const largeResult = beabox(host).transformResource({ name: 'beabox-cover', data: new Uint8Array(largeArmored), contentType: 'text/plain' });
  assert.deepEqual(Buffer.from(largeResult.data), large, '大封面也必須完整解碼');
});

test('chaoliu：HTML 卡片、mvarr 解密與播放線路', async () => {
  const playId = 'abcdefghijklmnopqrstuvwxyz12';
  const enc = encryptedChaoliu(playId);
  const detailHTML = '<html><head><script type="application/ld+json">{"name":"潮流範例","description":"d"}</script>' +
    '<script>var argdeqweqweqwe="0123456789abcdef";var hdddedg252="0123456789abcdef";var hcdeedg252=11;var hadeedg252=18;' +
    'var mvarr=new Array();mvarr["1080"]=["' + enc + '"];</script></head><body></body></html>';
  const { host, requests } = withAES(async request => {
    const url = new URL(request.url);
    if (url.pathname === '/zh/chinese_list/all/1.html') return { data: '<div class="post"><a href="/zh/chinese_content/123/abc.html"><img src="/i.jpg"><h3>潮流範例</h3></a></div>' };
    if (url.pathname === '/zh/chinese_content/123/abc.html') return { data: detailHTML };
    if (url.pathname === '/js/player/play.php') {
      assert.equal(url.searchParams.get('id'), playId);
      return { data: '<script>var player={src:"https://cdn.example.com/cl.m3u8",size:100};</script>' };
    }
    return { status: 404, data: '' };
  });
  const plugin = chaoliu(host);
  const list = await plugin.catalog.list({ categoryId: 'chinese' }, context());
  assert.equal(list.items[0].id, 'chaoliu:chinese_content%2F123%2Fabc');
  const item = await plugin.media.getDetail({ id: list.items[0].id }, context());
  assert.equal(item.title, '潮流範例');
  assert.deepEqual(item.playlists[0].episodes.map(episode => episode.id), ['chaoliu:chinese_content%2F123%2Fabc:1']);
  const playback = await plugin.media.resolvePlayback({ episodeId: item.playlists[0].episodes[0].id }, context());
  assert.equal(playback.streams[0].url, 'https://cdn.example.com/cl.m3u8');
  assert.equal(playback.streams[0].format, 'hls');
  assert.ok(requests.some(request => request.url.startsWith('https://mjv011.com/js/player/play.php')));
  assert.deepEqual(plugin.media.matchUrl({ url: 'https://mjv011.com/zh/chinese_content/123/abc.html' }), { mediaId: list.items[0].id });
});

test('chaoliu：绝对 detail URL 与巢状卡片结构仍正确取标题与封面', async () => {
  const html = `<div class="posts"><div class='post video_9s'><figure><a href="https://mjv011.com/zh/chinese_content/345258/PRED-864.html"><img src='https://fchost1.imgstream1.com/s/censored/a.jpg' class='thumb'></a></figure><div class='con'><h3 itemprop='name headline'><a href="https://mjv011.com/zh/chinese_content/345258/PRED-864.html">第一片</a></h3></div></div><div class='post video_9s'><figure><a href="https://mjv011.com/zh/chinese_content/345257/PRWF-011.html"><img src='https://fbhost1.imgstream1.com/s/censored/b.jpg' class='thumb'></a></figure><div class='con'><h3 itemprop='name headline'><a href="https://mjv011.com/zh/chinese_content/345257/PRWF-011.html">第二片</a></h3></div></div></div>`;
  const { host } = createHost(async request => {
    const url = new URL(request.url);
    if (url.pathname === '/zh/chinese_list/all/1.html') return { data: html };
    return { status: 404, data: '' };
  });
  const plugin = chaoliu(host);
  const list = await plugin.catalog.list({ categoryId: 'chinese' }, context());
  assert.deepEqual(list.items.map(item => item.id), ['chaoliu:chinese_content%2F345258%2FPRED-864', 'chaoliu:chinese_content%2F345257%2FPRWF-011']);
  assert.deepEqual(list.items.map(item => item.title), ['第一片', '第二片']);
  assert.deepEqual(list.items.map(item => item.cover.url), ['https://fchost1.imgstream1.com/s/censored/a.jpg', 'https://fbhost1.imgstream1.com/s/censored/b.jpg']);
});

test('heitao：分類、卡片、分集分組與 player_aaaa', async () => {
  const { host } = createHost(async request => {
    const url = new URL(request.url);
    if (url.pathname === '/') return { data: '<a href="/index.php/vod/type/id/1.html">電影</a>' };
    if (url.pathname === '/index.php/vod/show/id/1/page/1.html') return { data: '<a class="thumb" href="/index.php/vod/detail/id/123.html"><img src="/i.jpg" alt="黑桃範例"><h3>黑桃範例</h3><span class="note">2集</span></a>' };
    if (url.pathname === '/index.php/vod/detail/id/123.html') return { data: '<script type="application/ld+json">{"name":"黑桃範例","image":"/i.jpg","description":"desc"}</script><a href="/index.php/vod/play/id/123/sid/1/nid/1.html">第1集</a><a href="/index.php/vod/play/id/123/sid/1/nid/2.html">第2集</a>' };
    if (url.pathname === '/index.php/vod/player/id/123/nid/1/sid/1.html') return { data: 'var player_aaaa={"url":"https://cdn.example.com/ht.m3u8","encrypt":0};' };
    return { status: 404, data: '' };
  });
  const plugin = heitao(host);
  const cats = await plugin.catalog.getCategories(context());
  assert.equal(cats[0].id, 'free');
  assert.equal(cats[1].id, '1');
  const list = await plugin.catalog.list({ categoryId: '1' }, context());
  assert.equal(list.items[0].id, 'heitao:123');
  const item = await plugin.media.getDetail({ id: 'heitao:123' }, context());
  assert.deepEqual(item.playlists[0].episodes.map(episode => episode.id), ['heitao:123:1', 'heitao:123:2']);
  const playback = await plugin.media.resolvePlayback({ episodeId: 'heitao:123:1' }, context());
  assert.equal(playback.streams[0].url, 'https://cdn.example.com/ht.m3u8');
  assert.equal(playback.streams[0].format, 'hls');
});

test('ikanbot：簽名線路 API、詳情與兩集播放', async () => {
  const token = '0123456789abcdef0123456789abcdef0123456789abcdef';
  const resData = JSON.stringify([{ flag: 'xlm3u8', url: '正片$https://cdn.example.com/ik.m3u8#第2集$https://cdn.example.com/ik2.mp4' }]);
  const pageHTML = '<h1 id="video_title">ikan 範例</h1><img class="cover" data-src="/cover.jpg">' +
    '<input type="hidden" id="current_id" value="123456"><input type="hidden" id="e_token" value="' + token + '">' +
    '<input type="hidden" id="mtype" value="1"><h3 class="meta">動作</h3>';
  const { host } = createHost(async request => {
    const url = new URL(request.url);
    const pathname = decodeURIComponent(url.pathname);
    if (pathname === '/hot/index-movie-热门.html') return { data: '<div class="item"><a href="/play/555.html"><img src="/i.jpg"><h3>ikan 範例</h3></a></div>' };
    if (url.pathname === '/play/555') return { data: pageHTML };
    if (url.pathname === '/api/getResN') {
      assert.equal(url.searchParams.get('videoId'), '123456');
      assert.equal(url.searchParams.get('token').length, 32);
      return { data: { state: 1, payload: { data: { list: [{ resData }] } } } };
    }
    return { status: 404, data: '' };
  });
  const plugin = ikanbot(host);
  const cats = plugin.catalog.getCategories();
  assert.equal(cats.length, 11);
  const list = await plugin.catalog.list({ categoryId: 'movie-热门' }, context());
  assert.equal(list.items[0].id, 'ikanbot:555');
  const item = await plugin.media.getDetail({ id: 'ikanbot:555' }, context());
  assert.deepEqual(item.playlists[0].episodes.map(episode => episode.id), ['ikanbot:555:1', 'ikanbot:555:2']);
  const playback = await plugin.media.resolvePlayback({ episodeId: 'ikanbot:555:1' }, context());
  assert.equal(playback.streams[0].url, 'https://cdn.example.com/ik.m3u8');
  assert.equal(playback.streams[0].format, 'hls');
});

test('jinguoduanju：裝置授權、劇集列表與播放映射', async () => {
  const { host } = createHost(async request => {
    const url = new URL(request.url);
    if (url.pathname === '/api/v1/auth/device') {
      assert.equal(request.method, 'POST');
      return { data: { token: 'test-token' } };
    }
    if (url.pathname === '/api/v1/dramas') return { data: { dramas: [{ id: '123', title: '禁果範例', coverUrl: '/c.jpg', episodeCount: 2, tags: ['逆襲'] }] } };
    if (url.pathname === '/api/v1/top-navigation') return { data: [{ id: '10', frontendName: '甜寵', active: true, valid: true }] };
    if (url.pathname === '/api/v1/filter-config') return { data: [{ active: true, frontendVisible: true, tags: [{ id: '20', name: '逆襲', active: true, frontendVisible: true }] }] };
    if (url.pathname === '/api/v1/dramas/123') return { data: { drama: { id: '123', title: '禁果範例', coverUrl: '/c.jpg', episodeCount: 2 }, episodes: [{ id: 'ep1', number: 1, title: '第1集' }, { id: 'ep2', number: 2 }] } };
    if (url.pathname === '/api/v1/episodes/ep1/play') return { data: { episodeId: 'ep1', videoUrl: 'https://cdn.example.com/jgd.m3u8' } };
    return { status: 404, data: {} };
  });
  const plugin = jinguoduanju(host);
  const cats = await plugin.catalog.getCategories(context());
  assert.ok(cats.some(category => category.id === 'nav:10'));
  assert.ok(cats.some(category => category.id === 'tag:20'));
  const list = await plugin.catalog.list({ categoryId: 'home' }, context());
  assert.equal(list.items[0].id, 'jinguoduanju:123');
  const item = await plugin.media.getDetail({ id: 'jinguoduanju:123' }, context());
  assert.deepEqual(item.playlists[0].episodes.map(episode => episode.id), ['jinguoduanju:123:ep1', 'jinguoduanju:123:ep2']);
  const playback = await plugin.media.resolvePlayback({ episodeId: 'jinguoduanju:123:ep1' }, context());
  assert.equal(playback.streams[0].url, 'https://cdn.example.com/jgd.m3u8');
  assert.equal(playback.streams[0].format, 'hls');
});

test('jinguoduanju：HGhub storage 的 {t,v} 包装值不会污染 token', async () => {
  const seen = [];
  const { host } = createHost(async request => {
    const url = new URL(request.url);
    seen.push(request);
    if (url.pathname === '/api/v1/dramas') return { data: { dramas: [{ id: '456', title: '包装範例', coverUrl: '/c.jpg' }] } };
    if (url.pathname === '/api/v1/auth/device') return { data: { token: 'new-token' } };
    return { status: 404, data: {} };
  }, { storage: {
    'guoapp.jinguoduanju.token': { t: 'string', v: 'wrapped-token' },
    'guoapp.jinguoduanju.base': { t: 'string', v: 'https://jinguoduanju.app/api/v1' },
    'guoapp.jinguoduanju.device': { t: 'string', v: 'device-1' }
  } });
  const plugin = jinguoduanju(host);
  const list = await plugin.catalog.list({ categoryId: 'home' }, context());
  assert.equal(list.items[0].id, 'jinguoduanju:456');
  const dramaRequest = seen.find(request => new URL(request.url).pathname === '/api/v1/dramas');
  assert.equal(dramaRequest.headers.Authorization, 'Bearer wrapped-token');
  assert.ok(!seen.some(request => new URL(request.url).pathname === '/api/v1/auth/device'));
});

test('missav：镜像 403 时自动切换并沿用可用站封面', async () => {
  const seen = [];
  const { host } = createHost(async request => {
    const url = new URL(request.url);
    seen.push(url.hostname);
    if (url.hostname === 'missav.fans') return { status: 403, data: '' };
    if (url.pathname === '/cn/new') return { data: '<div class="thumbnail group"><a href="/cn/x"><img src="/i.jpg"><h6 class="my-2">镜像範例</h6></a></div>' };
    return { status: 404, data: '' };
  });
  const plugin = missav(host);
  const list = await plugin.catalog.list({}, context());
  assert.equal(list.items[0].id, 'missav:x');
  assert.equal(list.items[0].cover.url, 'https://missav.media/i.jpg');
  assert.ok(seen.includes('missav.fans'));
  assert.ok(seen.includes('missav.media'));
});

test('missav：绝对域名与中文编码 genre slug 仍能列出分类', async () => {
  const genreHTML = '<a href="https://missav.fans/cn/genres/%E9%AB%98%E6%B8%85" class="text-nord13">高清</a><p><a href="https://missav.fans/cn/genres/%E9%AB%98%E6%B8%85">294261 条影片</a></p>' +
    '<a href="https://missav.fans/cn/genres/VR" class="text-nord13">VR</a>';
  const card = '<div class="thumbnail group"><a href="/cn/abc-123"><img data-src="/i.jpg"><h6 class="my-2">X</h6></a></div>';
  const seen = [];
  const { host } = createHost(async request => {
    const url = new URL(request.url);
    seen.push(decodeURI(url.pathname));
    if (url.pathname === '/cn/genres') return { data: genreHTML };
    if (url.pathname === '/cn/new') return { data: card };
    if (url.pathname === '/cn/genres/%E9%AB%98%E6%B8%85') return { data: card };
    if (url.pathname.startsWith('/cn/genres/')) return { data: card };
    return { status: 404, data: '' };
  });
  const plugin = missav(host);
  const cats = await plugin.catalog.getCategories(context());
  assert.deepEqual(cats, [{ id: '%E9%AB%98%E6%B8%85', label: '高清' }, { id: 'VR', label: 'VR' }]);
  const list = await plugin.catalog.list({ categoryId: 'VR' }, context());
  assert.equal(list.items[0].id, 'missav:abc-123');
  // 中文 genre id 已在 href 內編碼，不得再編一次（否則上游 404/403）
  const zh = await plugin.catalog.list({ categoryId: '%E9%AB%98%E6%B8%85' }, context());
  assert.equal(zh.items[0].id, 'missav:abc-123');
  assert.ok(seen.includes('/cn/genres/高清'));
  assert.ok(!seen.some(path => path.includes('%25')));
  const sections = await plugin.home.getSections({}, context());
  assert.ok(sections.items.some(section => section.id === '%E9%AB%98%E6%B8%85'));
});

test('missav：卡片、詳情與 surrit m3u8 映射', async () => {
  const card = '<div class="thumbnail group"><a href="/cn/abc-123"><img data-src="/i.jpg"><h6 class="my-2">Miss 範例</h6></a><span class="absolute">字幕</span></div>';
  const video = 'https://surrit.com/123e4567-e89b-12d3-a456-426614174000/playlist.m3u8';
  const detailHTML = '<meta property="og:title" content="Miss 範例"><meta property="og:image" content="/p.jpg">' +
    '<meta property="og:description" content="描述"><video data-poster="/p.jpg"></video><script>' + video + '</script>';
  const { host } = createHost(async request => {
    const url = new URL(request.url);
    if (url.pathname === '/cn/new') return { data: card };
    if (url.pathname === '/cn/genres') return { data: '<a href="/cn/genres/action">動作</a>' };
    if (url.pathname === '/cn/genres/action') return { data: card };
    if (url.pathname === '/cn/abc-123') return { data: detailHTML };
    return { status: 404, data: '' };
  });
  const plugin = missav(host);
  const cats = await plugin.catalog.getCategories(context());
  assert.equal(cats[0].id, 'action');
  const list = await plugin.catalog.list({}, context());
  assert.equal(list.items[0].id, 'missav:abc-123');
  const item = await plugin.media.getDetail({ id: 'missav:abc-123' }, context());
  assert.equal(item.title, 'Miss 範例');
  assert.deepEqual(item.playlists[0].episodes.map(episode => episode.id), ['missav:abc-123:1']);
  const playback = await plugin.media.resolvePlayback({ episodeId: 'missav:abc-123:1' }, context());
  assert.equal(playback.streams[0].url, video);
  assert.equal(playback.streams[0].format, 'hls');
  assert.deepEqual(plugin.media.matchUrl({ url: 'https://missav.live/cn/abc-123' }), { mediaId: 'missav:abc-123' });
});

test('beabox：診斷日誌寫入 storage，保留失敗原因且不含金鑰', async () => {
  const { host, storage } = withAES(async request => {
    const url = new URL(request.url);
    if (url.pathname === '/api/configs') return { status: 500, data: 'boom' };
    if (url.pathname === '/api/vod/latest') {
      return { data: { code: 200, data: encryptedBeabox({ list: [{ vodId: 'bb9', vodName: '診斷片', vodClass: ['黑丝'] }], total: 1, totalPages: 1 }) } };
    }
    return { status: 404, data: '' };
  });
  const plugin = beabox(host);
  const categories = await plugin.catalog.getCategories(context());
  assert.ok(categories.length > 1);
  let log = [];
  for (let attempt = 0; attempt < 80 && !log.length; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 25));
    log = storage.get('guoapp.beabox.diag') || [];
  }
  assert.ok(log.length > 0, '診斷日誌應寫入 storage');
  assert.ok(log.some(entry => entry.e === 'boot'), '應有啟動記錄');
  assert.ok(log.some(entry => entry.e === 'api.fail' && /HTTP 500/.test(entry.err || '')), '應記錄 500 失敗原因');
  assert.ok(log.some(entry => entry.e === 'call' && entry.m === 'catalog.getCategories'), '應記錄入口呼叫');
  assert.ok(log.some(entry => entry.e === 'cats.fallback' && entry.tags > 0), '應記錄分類 fallback 結果');
  assert.ok(!JSON.stringify(log).includes('f6322fa1'), '不得把金鑰寫進日誌');
  assert.equal(beaboxMeta.settings[0].key, 'diag');
});
