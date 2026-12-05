// 針對 2026-12-03 Neo 7 實機回報的五個 zhenguojian 來源修復做回歸測試。
// 不寫入任何真實帳號、API key 或簽章密鑰；模擬資料全為公開協定 or 捏造值。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, createHash } from 'node:crypto';
import { createHost, context } from './helpers.mjs';

const PLUGINS = Object.fromEntries(await Promise.all(
  ['guanguo', 'huaguo', 'huangdou', 'maoguo', 'piguo'].map(async (id) => [id, (await import('../src/zhenguojian/' + id + '.js')).default])
));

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
function sha256(value) { return createHash('sha256').update(value).digest('hex'); }
const CARD = '<li class="module-item"><a href="/zywview/7001.html" title="花果劇"><img data-src="/cover.jpg"></a></li>';
const PI_CARD = '<li class="module-item"><a href="/movie/7004" title="皮果劇"><img data-src="/cover.jpg"></a></li>';

test('guanguo：只暴露有資料的分類，且沿用上游絕對封面 URL', async () => {
  const cover = 'https://pic.cdn.drama.9ddm.com/cp-platform/fixture.jpg';
  const { host, requests } = makeHost((request) => {
    if (request.url.includes('/drama/home/search?')) {
      // 真實上游 oneId 為 18 位 Snowflake，超過 MAX_SAFE_INTEGER。
      return json({ code: 200, data: [{ oneId: '110000044555935694', title: '觀果劇', horzPoster: cover, shortPlayTag: ['都市'] }] });
    }
    return json({ data: [] });
  });
  const plugin = PLUGINS.guanguo(host);
  const categories = await plugin.catalog.getCategories();
  assert.deepEqual(categories.map((entry) => entry.id), ['全部', '都市', '重生', '愛情']);
  assert.ok(!categories.some((entry) => ['最新', '玄幻仙侠'].includes(entry.id)));
  const listing = await plugin.catalog.list({ categoryId: '都市' }, context());
  assert.equal(listing.items.length, 1);
  assert.equal(listing.items[0].id, 'guanguo:110000044555935694');
  assert.equal(listing.items[0].cover.url, cover);
  const search = requests.find((request) => request.url.includes('/drama/home/search?'));
  assert.equal(JSON.parse(search.body).subject, '都市');
});

test('huaguo：遇到 Xcdn 408 完成 SHA-256 PoW 後重試並回傳卡片', async () => {
  let catalogCalls = 0;
  const { host, requests } = makeHost((request) => {
    if (request.url.includes('/__xcdn/captcha/api/init')) return { data: { challenge: 'fixture-challenge', difficulty: 1 }, status: 200 };
    if (request.url.includes('/__xcdn/captcha/api/verify')) return { data: 'OK', status: 200 };
    if (request.url.includes('/search.html')) {
      catalogCalls++;
      if (catalogCalls === 1) return { data: '__xcdn_pow_config = {}; Bot detection', status: 408 };
      return { data: CARD, status: 200 };
    }
    return { data: '', status: 404 };
  });
  const plugin = PLUGINS.huaguo(host);
  const listing = await plugin.catalog.list({ categoryId: '27' }, context());
  assert.equal(listing.items.length, 1);
  assert.equal(listing.items[0].id, 'huaguo:7001');
  assert.equal(listing.items[0].cover.url, 'https://www.zywest263.com/cover.jpg');
  assert.equal(catalogCalls, 2, '挑戰後確實重試目錄');
  const verify = requests.find((request) => request.url.includes('/__xcdn/captcha/api/verify'));
  assert.ok(verify, '送出 X-CDN-VERIFY');
  assert.match(verify.headers['X-CDN-VERIFY-RESULT'], /^0/);
  assert.equal(verify.headers['X-CDN-VERIFY-RESULT'], sha256('fixture-challenge' + verify.headers['X-CDN-VERIFY-NONCE']));
});

test('piguo：CDNLah 496 只靠指紋放行時不送 PoW', async () => {
  const config = {
    seed: 'fixture-seed', difficulty: 1, verify_path: '/__cdnlah/pow/verify', redirect: '/p/66/c/67',
    challenge_cookie: '_chg_ab', metadata_field: 'challenge_metadata', metadata_token: 'meta-fixture'
  };
  const challenge = '<script id="__cdnlah_pow_config" type="application/json">' + JSON.stringify(config) + '</script>' +
    '<script src="/__cdnlah/fp.js?n=fixture-n&t=123&s=fixture-s"></script>';
  let catalogCalls = 0;
  const { host, requests } = makeHost((request) => {
    if (request.url.includes('/__cdnlah/fp')) return { data: '', status: 204 };
    if (request.url.includes('/__cdnlah/pow/verify')) return { data: '', status: 302 };
    if (request.url.includes('/p/66/c/67')) {
      catalogCalls++;
      if (catalogCalls === 1) return { data: challenge, status: 496 };
      return { data: PI_CARD, status: 200 };
    }
    return { data: '', status: 404 };
  });
  const plugin = PLUGINS.piguo(host);
  const listing = await plugin.catalog.list({ categoryId: '67' }, context());
  assert.equal(listing.items.length, 1);
  assert.equal(catalogCalls, 2, '指紋後確實重試目錄');
  const fp = requests.find((request) => request.url.includes('/__cdnlah/fp'));
  assert.equal(fp.body.json._n, 'fixture-n');
  assert.equal(fp.body.json._t, 123);
  assert.equal(fp.body.json._s, 'fixture-s');
  assert.ok(!requests.some((request) => request.url.includes('/__cdnlah/pow/verify')), '指紋已放行就不該再算 PoW');
});

test('piguo：指紋不足以放行時補做 PoW，解出後目錄可見', async () => {
  const config = {
    seed: 'fixture-seed', difficulty: 1, verify_path: '/__cdnlah/pow/verify', redirect: '/p/66/c/67',
    challenge_cookie: '_chg_ab', metadata_field: 'challenge_metadata', metadata_token: 'meta-fixture'
  };
  const challenge = '<script id="__cdnlah_pow_config" type="application/json">' + JSON.stringify(config) + '</script>' +
    '<script src="/__cdnlah/fp.js?n=fixture-n&t=123&s=fixture-s"></script>';
  let catalogCalls = 0;
  const { host, requests } = makeHost((request) => {
    if (request.url.includes('/__cdnlah/fp')) return { data: '', status: 204 };
    if (request.url.includes('/__cdnlah/pow/verify')) return { data: '', status: 302 };
    if (request.url.includes('/p/66/c/67')) {
      catalogCalls++;
      if (catalogCalls <= 2) return { data: challenge, status: 496 };
      return { data: PI_CARD, status: 200 };
    }
    return { data: '', status: 404 };
  });
  const plugin = PLUGINS.piguo(host);
  const listing = await plugin.catalog.list({ categoryId: '67' }, context());
  assert.equal(listing.items.length, 1);
  assert.equal(catalogCalls, 3, '指紋、PoW 各重試一次');
  const verify = requests.find((request) => request.url.includes('/__cdnlah/pow/verify'));
  assert.ok(verify, '送出 PoW 驗證');
  assert.equal(verify.body.form.seed, config.seed);
  assert.equal(verify.body.form.challenge_metadata, config.metadata_token);
  assert.match(sha256(config.seed + verify.body.form.nonce), /^0/);
});

test('piguo：真實卡片為純數字連結與 img alt 標題時仍解析成功', async () => {
  const realCard = '<div class="row"><div class="col-xl-2 item"><div class="card">' +
    '<div class="embed-responsive"><a class="visited" href="/644371">' +
    '<img class="card-img-top" src="/images/node/64/644371.avif" alt="荒島求生AI真人版"></a></div></div></div></div>';
  const { host } = makeHost((request) => request.url.includes('/p/66/c/67')
    ? { data: realCard, status: 200 }
    : { data: '', status: 404 });
  const listing = await PLUGINS.piguo(host).catalog.list({ categoryId: '67' }, context());
  assert.equal(listing.items.length, 1);
  assert.equal(listing.items[0].id, 'piguo:644371');
  assert.equal(listing.items[0].title, '荒島求生AI真人版');
  assert.equal(listing.items[0].cover.url, 'https://ptt.red/images/node/64/644371.avif');
});

test('maoguo：官方驗簽失敗時降級公開代理，目錄與分集都非空', async () => {
  const { host, requests } = makeHost((request) => {
    if (request.url.includes('/api/v1/playlet/index?')) return json({ errors: { code: '44010120', title: '验签失败' }, data: { list: [] } });
    if (request.url.includes('/player/api/v1/playlet/info?')) return json({ data: {} });
    if (request.url.includes('/api/qimao_duanju.php?')) {
      const url = new URL(request.url);
      if (url.searchParams.has('id')) return json({ data: {
        playlet_id: '4575', title: '代理劇', image_link: 'https://cdn.example.test/fallback.jpg',
        play_list: [{ sort: 1, video_url: 'https://cdn.example.test/fallback-1.m3u8' }]
      } });
      return json({ data: { list: [{ id: '4575', title: '代理劇', image_link: 'https://cdn.example.test/fallback.jpg' }] } });
    }
    return json({ data: {} });
  });
  const plugin = PLUGINS.maoguo(host);
  const ctx = context();
  const listing = await plugin.catalog.list({ categoryId: '0' }, ctx);
  assert.equal(listing.items.length, 1);
  assert.equal(listing.items[0].id, 'maoguo:4575');
  assert.equal(listing.items[0].cover.url, 'https://cdn.example.test/fallback.jpg');
  const detail = await plugin.media.getDetail({ id: 'maoguo:4575' }, ctx);
  assert.equal(detail.playlists[0].episodes.length, 1);
  const playback = await plugin.media.resolvePlayback({ episodeId: detail.playlists[0].episodes[0].id }, ctx);
  assert.equal(playback.streams[0].url, 'https://cdn.example.test/fallback-1.m3u8');
  assert.ok(requests.some((request) => request.url.includes('api.suyanw.cn')));
});

test('huangdou：主站不可用時依序嘗试公開備援域名', async () => {
  const row = { id: 'hd1001', name: '黃豆劇', img_y: '/hd.jpg', episode_count: 2, category: '短劇' };
  const { host, requests } = makeHost((request) => {
    if (request.url.startsWith('https://hdaisp.com/')) return { data: JSON.stringify({ status: 'n', errorCode: 'NETWORK' }), status: 500 };
    if (request.url.startsWith('https://jfcwtmyp.cc/')) return json({ status: 'y', data: { list: [row] } });
    return json({ status: 'y', data: { list: [] } });
  });
  const plugin = PLUGINS.huangdou(host);
  const listing = await plugin.catalog.list({ categoryId: 'latest' }, context());
  assert.equal(listing.items.length, 1);
  assert.equal(listing.items[0].id, 'huangdou:hd1001');
  assert.equal(listing.items[0].cover.url, 'https://jfcwtmyp.cc/hd.jpg');
  assert.ok(requests.some((request) => request.url.startsWith('https://hdaisp.com/api')));
  assert.ok(requests.some((request) => request.url.startsWith('https://jfcwtmyp.cc/api')));
});

test('huangdou：新主站成功時不再淘汰備援域名，封面仍為絕對 https URL', async () => {
  const row = { id: 'hd1002', name: '黃豆劇二', img_y: '/hd2.jpg', episode_count: 1, category: '短劇' };
  const { host, requests } = makeHost((request) => json({ status: 'y', data: { list: [row] } }));
  const plugin = PLUGINS.huangdou(host);
  const categories = await plugin.catalog.getCategories();
  assert.ok(categories.length >= 6);
  const listing = await plugin.catalog.list({ categoryId: 'all' }, context());
  assert.equal(listing.items[0].cover.url, 'https://hdaisp.com/hd2.jpg');
  assert.ok(requests.every((request) => request.url.startsWith('https://hdaisp.com/api')));
});
