// 帝果回歸測試：詳情頁沒有 player_ 腳本時，不能把頁尾推薦圖當成主影片。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHost, context } from './helpers.mjs';
import createPlugin from '../src/zhenguojian/dsd.js';

const SITE = 'https://www.dsd.com.se';

function fixture() {
  const videos = { '9001': 'DSOD-144', '9002': 'DSOD-148', '9003': 'DSOD-169' };
  const card = (id, title) => '<a class="video-item" href="/index.php/vod/play/id/' + id + '/sid/1/nid/1.html" title="' + title + '"><img data-src="/video1/covers/' + videos[id] + '/1.jpg"></a>';
  return {
    videos,
    responder(request) {
      const url = request.url;
      if (url.includes('/addons/vplayer/')) return { status: 200, data: '<html><body></body></html>' };
      if (url === SITE + '/') return { status: 200, data: '<a href="/index.php/vod/type/id/1.html">獨家精選</a>' };
      if (url.includes('/index.php/vod/type/')) return { status: 200, data: Object.keys(videos).map(id => card(id, '影片' + id)).join('') };
      const match = /\/id\/(\d+)\/sid\/1\/nid\/1\.html/.exec(url);
      if (match) {
        const id = match[1];
        const code = videos[id];
        return { status: 200, data:
          '<html><body>' +
          '<div class="header" style="display: none !important; visibility: hidden !important"></div>' +
          '<img class="img lazyload" src="/MDassets/web/img/loading.png" data-src="/video1/AIwmzw/20261211/CJOD-551/1.jpg">' +
          '<div class="video-before-ad noVip" style="background-image: url(/video1/AIwmzw/20261211/' + code + '/1.jpg);">' +
          '<div class="ad-title">本视频为VIP会员专享</div></div>' +
          '<h2 class="ellipsis">影片' + id + ' ' + code + '</h2>' +
          '<div class="desc">測試描述 ' + id + '</div>' +
          '<a href="/index.php/vod/play/id/' + id + '/sid/1/nid/1.html">第1集</a>' +
          '</body></html>' };
      }
      return { status: 404, data: '' };
    }
  };
}

test('dsd：不同影片的詳情封面與播放地址各自對應，不會全部跳到第一支推薦影片', async () => {
  const data = fixture();
  const { host } = createHost(data.responder);
  const plugin = createPlugin(host);
  const ctx = context();
  const listing = await plugin.catalog.list({ categoryId: '1' }, ctx);
  assert.deepEqual(listing.items.map(item => item.id), ['dsd:9001', 'dsd:9002', 'dsd:9003']);
  const played = [];
  for (const item of listing.items) {
    const code = data.videos[item.id.split(':')[1]];
    const detail = await plugin.media.getDetail({ id: item.id }, ctx);
    assert.equal(detail.id, item.id);
    assert.equal(detail.title, '影片' + item.id.split(':')[1] + ' ' + code);
    assert.equal(detail.cover.url, SITE + '/video1/AIwmzw/20261211/' + code + '/1.jpg');
    const episode = detail.playlists[0].episodes[0];
    const playback = await plugin.media.resolvePlayback({ episodeId: episode.id }, ctx);
    played.push(playback.streams[0].url);
    assert.equal(playback.streams[0].url, SITE + '/video1/AIwmzw/20261211/' + code + '/1000k/index.m3u8');
  }
  assert.equal(new Set(played).size, 3, '三支影片的播放地址必須互不相同');
});

test('dsd：詳情頁有多個風格樣式時，以 main 影片區背景圖為準', async () => {
  const { host } = createHost(() => ({ status: 200, data:
    '<html><body>' +
    '<div style="background-image: url(/video1/banner/BOARD-001/1.jpg)">橫幅</div>' +
    '<div class="video-before-ad noVip" style="background-image: url(/video1/main/DSOD-148/1.jpg);">主影片</div>' +
    '<img data-src="/video1/AIwmzw/20261211/CJOD-551/1.jpg">' +
    '<h2>影片主標題</h2>' +
    '</body></html>' }));
  const plugin = createPlugin(host);
  const detail = await plugin.media.getDetail({ id: 'dsd:9002' }, context());
  assert.equal(detail.cover.url, SITE + '/video1/main/DSOD-148/1.jpg');
});

test('dsd：找不到主影片封面時寧可報錯，也不拿推薦圖當播放來源', async () => {
  const { host } = createHost(() => ({ status: 200, data:
    '<html><body>' +
    '<div style="background-image: url(/video1/banner/BOARD-001/1.jpg)">橫幅</div>' +
    '<img data-src="/video1/AIwmzw/20261211/CJOD-551/1.jpg">' +
    '<h2>影片主標題</h2>' +
    '<a href="/index.php/vod/play/id/9002/sid/1/nid/1.html">第1集</a>' +
    '</body></html>' }));
  const plugin = createPlugin(host);
  const detail = await plugin.media.getDetail({ id: 'dsd:9002' }, context());
  assert.equal(detail.cover, undefined);
  const episode = detail.playlists[0].episodes[0];
  await assert.rejects(
    () => plugin.media.resolvePlayback({ episodeId: episode.id }, context()),
    error => /帝果未提供該集播放地址/.test(error.message)
  );
});