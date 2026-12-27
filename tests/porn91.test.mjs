import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/porn91.js';
import { createHost, context } from './helpers.mjs';

const listingHTML = [
  '<div class="videopaging">Videos 1 - 24 of 14101</div>',
  '<article class="vitem well-sm well">',
  '<a href="https://91porn.com/view_video.php?viewkey=abc12345&page=1&viewtype=basic">',
  '<div class="thumb-overlay" id="playvthumb_111"><img class="img-responsive" src="https://cdn.example.com/thumb/111.jpg"><span class="duration">00:08:19</span></div>',
  '<div class="tc5fa04"><bdi>測試影片 A</bdi></div>',
  '</a>',
  '</article>',
  '<article class="vitem well-sm well">',
  '<a href="https://91porn.com/view_video.php?viewkey=def67890&viewtype=basic">',
  '<div class="thumb-overlay" id="playvthumb_222"><img class="img-responsive" src="https://cdn.example.com/thumb/222.jpg"><span class="duration">00:03:00</span></div>',
  '<div class="teca946"><bdi>測試影片 B</bdi></div>',
  '</a>',
  '</article>',
  '<article class="vitem well-sm well">',
  '<a href="https://91porn.com/view_video.php?viewkey=promo01&viewtype=basic">',
  '<div class="thumb-overlay" id="playvthumb_333"><img class="img-responsive" src="https://cdn.example.com/thumb/444.jpg"></div>',
  '<div class="teca946"><bdi>推廣卡</bdi></div>',
  '</a>',
  '</article>',
  '<div class="pagingnav"><span class="pagingnav">1</span><a href="?category=rf&amp;viewtype=basic&page=2">2</a></div>'
].join('');

const searchHTML = [
  '<div class="well well-sm">',
  '<a href="view_video.php?viewkey=srch12345&c=token">',
  '<div class="thumb-overlay" id="playvthumb_555"><img class="img-responsive" src="https://cdn.example.com/thumb/555.jpg"><span class="duration">00:00:56</span></div>',
  '<span class="video-title title-truncate m-t-5">Search Result One</span>',
  '</a>',
  '</div>'
].join('');

const playerMarkup = '<source src="https://video.example.com/path/abc.mp4" type="video/mp4">';
const playerBlock = 'document.write(strencode2("' + [...Buffer.from(playerMarkup)].map(byte => '%' + byte.toString(16).padStart(2, '0')).join('') + '"))';

const detailHTML = [
  '<meta property="og:image" content="https://cdn.example.com/thumb/111.jpg">',
  '<div id="videodetails"><h4>測試影片 A 的標題</h4></div>',
  '<video poster="https://cdn.example.com/thumb/111.jpg"></video>',
  '<div id="v_desc">這裡是 <b>簡介</b> 內容。</div>',
  '<div id="videodetails-content"><a href="/user.php?UID=123"><span class="title">作者甲</span></a></div>',
  '<script>' + playerBlock + '</script>'
].join('');

function hostFor(options) {
  return createHost(request => {
    const u = new URL(request.url);
    if (u.pathname === '/v.php') return { data: listingHTML, status: 200, headers: {} };
    if (u.pathname === '/search_result.php') return { data: searchHTML, status: 200, headers: {} };
    if (u.pathname === '/view_video.php') {
      const html = options && options.detailHTML ? options.detailHTML : options && options.loginOnly ? '<div id="videodetails"><h4>new</h4></div><b>New videos are for logged-in members only. Please log in or register for free to watch. Guests can watch videos older than 14 days.</b>' : detailHTML;
      return { data: html, status: 200, headers: {} };
    }
    throw new Error('Unexpected upstream: ' + request.url);
  }, options);
}

test('meta declares browser network and stable identity', () => {
  assert.equal(meta.id, 'zhenguojian.porn91');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.deepEqual(meta.network, { mode: 'browser', origin: 'https://91porn.com', vpnHint: true });
});

test('catalog parses both card layouts and advances cursor', async () => {
  const { host, requests } = hostFor();
  const source = plugin(host);
  const result = await source.catalog.list({ categoryId: 'hot' }, context());
  assert.deepEqual(result.items.map(item => item.id), ['porn91:abc12345', 'porn91:def67890', 'porn91:promo01']);
  assert.equal(result.items[0].title, '測試影片 A');
  assert.equal(result.items[0].cover.url, 'https://cdn.example.com/thumb/111.jpg');
  assert.equal(result.items[0].duration, '00:08:19');
  assert.equal(requests[0].url, 'https://91porn.com/v.php?category=hot&viewtype=basic');
  const second = await source.catalog.list({ categoryId: 'hot', cursor: result.next }, context());
  assert.equal(requests[1].url, 'https://91porn.com/v.php?category=hot&viewtype=basic&page=2');
  assert.equal(second.items.length, 3);
});

test('search reads the legacy well layout and encodes keyword', async () => {
  const { host, requests } = hostFor();
  const found = await plugin(host).search.search({ query: '測試 關鍵字' }, context());
  assert.equal(found.items.length, 1);
  assert.equal(found.items[0].id, 'porn91:srch12345');
  assert.equal(found.items[0].title, 'Search Result One');
  assert.ok(requests[0].url.includes('/search_result.php?search_type=search_videos&search_id=' + encodeURIComponent('測試 關鍵字')));
});

test('home builds sections from real feeds', async () => {
  const { host } = hostFor();
  const sections = await plugin(host).home.getSections({}, context());
  assert.deepEqual(sections.items.map(section => section.id), ['recommend', 'hot', 'top', 'long']);
  assert.equal(sections.items[0].items.length, 3);
});

test('detail keeps title, cover, description and single episode', async () => {
  const { host, requests } = hostFor();
  const detail = await plugin(host).media.getDetail({ id: 'porn91:abc12345' }, context());
  assert.equal(requests[0].url, 'https://91porn.com/view_video.php?viewkey=abc12345&c=1');
  assert.equal(detail.title, '測試影片 A 的標題');
  assert.equal(detail.cover.url, 'https://cdn.example.com/thumb/111.jpg');
  assert.equal(detail.description, '這裡是 簡介 內容。');
  assert.deepEqual(detail.authors, ['作者甲']);
  assert.equal(detail.episodeCount, 1);
  assert.deepEqual(detail.playlists[0].episodes.map(episode => episode.id), ['porn91:abc12345:1']);
});

test('resolvePlayback decodes strencode2 and returns progressive stream', async () => {
  const { host, requests } = hostFor();
  const playback = await plugin(host).media.resolvePlayback({ episodeId: 'porn91:abc12345:1' }, context());
  assert.equal(requests[0].url, 'https://91porn.com/view_video.php?viewkey=abc12345&c=1');
  assert.equal(playback.streams.length, 1);
  assert.equal(playback.streams[0].format, 'progressive');
  assert.equal(playback.streams[0].url, 'https://video.example.com/path/abc.mp4');
  assert.equal(playback.streams[0].headers.Referer, 'https://91porn.com/view_video.php?viewkey=abc12345&c=1');
});

test('new videos gated to logged-in members report INTERACTION_REQUIRED', async () => {
  const { host } = hostFor({ loginOnly: true });
  await assert.rejects(
    () => plugin(host).media.getDetail({ id: 'porn91:abc12345' }, context()),
    error => error.code === 'INTERACTION_REQUIRED' && /14 天/.test(error.message),
  );
});

test('Chinese login wall also reports INTERACTION_REQUIRED', async () => {
  const { host } = hostFor({
    detailHTML: '<div id="videodetails"><h4>测试</h4></div><b>最新视频仅限登录用户观看，请登录或免费注册后观看。游客可以观看 14 天前的视频。</b>',
  });
  await assert.rejects(
    () => plugin(host).media.getDetail({ id: 'porn91:abc12345' }, context()),
    error => error.code === 'INTERACTION_REQUIRED' && /14 天/.test(error.message),
  );
});

test('normal page with Cloudflare injected script is not mistaken for a challenge', async () => {
  const { host } = hostFor({ detailHTML: detailHTML + '<script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script>' });
  const detail = await plugin(host).media.getDetail({ id: 'porn91:abc12345' }, context());
  assert.equal(detail.title, '測試影片 A 的標題');
});

test('Cloudflare managed challenge still reports INTERACTION_REQUIRED', async () => {
  const { host } = hostFor({ detailHTML: '<title>Just a moment...</title><div id="cf-chl-widget"></div>' });
  await assert.rejects(
    () => plugin(host).media.getDetail({ id: 'porn91:abc12345' }, context()),
    error => error.code === 'INTERACTION_REQUIRED' && /Cloudflare/.test(error.message),
  );
});

test('matchUrl accepts viewkey links only', () => {
  const source = plugin(hostFor().host);
  assert.deepEqual(source.media.matchUrl({ url: 'https://91porn.com/view_video.php?viewkey=abc12345&viewtype=basic' }), { id: 'porn91:abc12345' });
  assert.equal(source.media.matchUrl({ url: 'https://91porn.com/v.php?category=rf' }), null);
});
