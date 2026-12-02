import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const devHost = process.env.HGHUB_DEV_HOST;
if (!devHost) throw new Error('Set HGHUB_DEV_HOST to the built dev_host executable');

const drama = { series_id_str: '1001', series_title: 'QuickJS 測試短劇', series_intro: '測試', episode_cnt: '2', category_name: '都市', series_status: '1' };
const detail = { series_id: '1001', series_name: 'QuickJS 測試短劇', episode_cnt: 2, vid_list: ['v1_first', 'v1_second'] };
const hls = 'https://v.qznovelvod.com/quickjs.m3u8';
const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (url.pathname.startsWith('/category/')) {
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    return response.end('<script>window._ROUTER_DATA = ' + JSON.stringify({ loaderData: { 'category_$': { isSuccess: true, recommendList: [drama], pagination: { totalPages: 2 } } } }) + ';</script>');
  }
  if (url.pathname === '/detail') {
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    return response.end('<script>window._ROUTER_DATA = ' + JSON.stringify({ loaderData: { detail_page: { seriesDetail: detail } } }) + ';</script>');
  }
  if (url.pathname === '/service/2/device_register/') return response.end(JSON.stringify({ device_id_str: '1234567890123456789', install_id_str: '9876543210987654321' }));
  if (url.pathname === '/novel/player/video_detail/v1/') return response.end(JSON.stringify({ data: { video_data: { ...drama, video_list: [{ vid: '2001', vid_index: '1' }, { vid: '2002', vid_index: '2' }] } } }));
  if (url.pathname === '/novel/player/video_model/v1/') return response.end(JSON.stringify({ data: { video_model: { video_duration: '90', video_list: [{ main_url: hls, video_meta: { codec_type: 'h264', vheight: '1080' } }] } } }));
  if (url.pathname.startsWith('/search/')) {
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    return response.end('<script>window._ROUTER_DATA = ' + JSON.stringify({ loaderData: { 'search_QuickJS/page': { isSuccess: true, query: 'QuickJS', totalCount: 1, searchList: [drama] } } }) + ';</script>');
  }
  if (url.pathname === '/incent_resource/suggestion') return response.end(JSON.stringify({ suggest_list: [{ word_type: 'short_play_name', name: 'QuickJS 測試短劇', video_data: drama }] }));
  response.statusCode = 404;
  response.end(JSON.stringify({ error: 'not found' }));
});
await new Promise(resolveReady => server.listen(0, '127.0.0.1', resolveReady));
const base = 'http://127.0.0.1:' + server.address().port;

class Rpc {
  constructor(child) {
    this.child = child;
    this.pending = new Map();
    this.sequence = 0;
    this.buffer = '';
    this.ready = new Promise((resolveReady, reject) => {
      this.readyResolve = resolveReady;
      this.readyReject = reject;
    });
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => this.onData(chunk));
    child.stderr.on('data', chunk => process.stderr.write(chunk));
    child.on('error', this.readyReject);
    child.on('exit', code => { for (const item of this.pending.values()) item.reject(new Error('dev_host exited: ' + code)); });
  }
  onData(chunk) {
    this.buffer += chunk;
    for (;;) {
      const index = this.buffer.indexOf('\n');
      if (index < 0) return;
      const line = this.buffer.slice(0, index).trim();
      this.buffer = this.buffer.slice(index + 1);
      if (!line) continue;
      const message = JSON.parse(line);
      if (message.ready) { this.readyResolve(); continue; }
      const item = this.pending.get(message.id);
      if (!item) continue;
      this.pending.delete(message.id);
      if (message.ok) item.resolve(message.value);
      else item.reject(new Error(JSON.stringify(message.error)));
    }
  }
  call(action, params = {}) {
    const id = ++this.sequence;
    return new Promise((resolveCall, reject) => {
      this.pending.set(id, { resolve: resolveCall, reject });
      this.child.stdin.write(JSON.stringify({ id, action, params }) + '\n');
    });
  }
}

const dataDir = await mkdtemp(join(tmpdir(), 'hghub-hongguo-'));
const child = spawn(devHost, [dataDir, '--relaxed'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
const rpc = new Rpc(child);
try {
  await rpc.ready;
  let code = 'globalThis.__hghubAllowLoopback = true;\n' + await readFile(join(root, 'dist/hongguo.js'), 'utf8');
  code = code.replaceAll('https://hongguoduanju.com', base).replaceAll('https://log.snssdk.com', base).replaceAll('https://reading.snssdk.com', base).replaceAll('https://api5-normal-sinfonlineb.fqnovel.com', base).replaceAll('https://api5-normal-sinfonlinea.fqnovel.com', base).replace('protocol: 1,', 'protocol: 1, allowInsecureHttp: true,');
  await rpc.call('host.media.configure', { codecs: ['h264'], formats: ['hls', 'progressive'] });
  await rpc.call('import', { code, installOnly: false });
  const categories = await rpc.call('call', { id: 'zhenguojian.hongguo', method: 'catalog.getCategories', args: {}, requestId: 'categories' });
  assert.deepEqual(categories.map(item => item.id), ['short_play', 'comic_series', 'ai_series']);
  const catalog = await rpc.call('call', { id: 'zhenguojian.hongguo', method: 'catalog.list', args: { categoryId: 'short_play' }, requestId: 'catalog' });
  assert.equal(catalog.items[0].id, 'hongguo:1001');
  const search = await rpc.call('call', { id: 'zhenguojian.hongguo', method: 'search.search', args: { query: 'QuickJS' }, requestId: 'search' });
  assert.equal(search.items[0].id, 'hongguo:1001');
  const detail = await rpc.call('call', { id: 'zhenguojian.hongguo', method: 'media.getDetail', args: { id: 'hongguo:1001' }, requestId: 'detail' });
  assert.equal(detail.playlists[0].episodes.length, 2);
  const playback = await rpc.call('call', { id: 'zhenguojian.hongguo', method: 'media.resolvePlayback', args: { mediaId: 'hongguo:1001', episodeId: 'hongguo:1001:2001', reason: 'play', codecs: ['h264'] }, requestId: 'playback' });
  assert.equal(playback.streams[0].url, hls);
  assert.equal(playback.streams[0].format, 'hls');
  console.log('QuickJS host integration passed');
} finally {
  child.kill();
  await new Promise(resolveExit => { if (child.exitCode != null) resolveExit(); else child.once('exit', resolveExit); });
  await new Promise(resolveClose => server.close(resolveClose));
  const absolute = resolve(dataDir);
  if (!absolute.startsWith(resolve(tmpdir()) + sep) || !basename(absolute).startsWith('hghub-hongguo-')) throw new Error('Refusing cleanup outside generated fixture directory');
  await rm(absolute, { recursive: true, force: true });
}

