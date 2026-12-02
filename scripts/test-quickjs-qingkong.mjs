import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const devHost = process.env.HGHUB_DEV_HOST;
if (!devHost) throw new Error('Set HGHUB_DEV_HOST to the built dev_host executable');

const drama = { id: 4764, title: 'QuickJS 青空測試', categoryId: 1, categoryName: 'TV番剧', cover: '/cover.jpg', episodeCount: 2, tags: ['奇幻'], year: '2026' };
const episodes = [
  { episodeId: 66226, videoId: 4764, episodeLabel: '第01集', episodeOrder: 1, enabled: true },
  { episodeId: 66227, videoId: 4764, episodeLabel: '第02集', episodeOrder: 2, enabled: true }
];
const hls = 'https://vod.sorani.net/video/index.m3u8';
const reply = data => JSON.stringify({ code: 200, message: '操作成功', data });
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (url.pathname.endsWith('/video')) return response.end(reply({ records: [drama], total: 200 }));
  if (url.pathname.endsWith('/video/4764')) return response.end(reply({ ...drama, episodes }));
  if (url.pathname.endsWith('/play')) return response.end(reply({ episodeId: 66226, canPlay: true, playUrl: hls }));
  response.statusCode = 404;
  response.end(JSON.stringify({ error: 'not found' }));
});
await new Promise(resolveReady => server.listen(0, '127.0.0.1', resolveReady));
const base = 'http://127.0.0.1:' + server.address().port;

class Rpc {
  constructor(child) {
    this.child = child; this.pending = new Map(); this.sequence = 0; this.buffer = '';
    this.ready = new Promise((resolveReady, reject) => { this.readyResolve = resolveReady; this.readyReject = reject; });
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => this.onData(chunk));
    child.stderr.on('data', chunk => process.stderr.write(chunk));
    child.on('error', this.readyReject);
    child.on('exit', code => { for (const item of this.pending.values()) item.reject(new Error('dev_host exited ' + code)); });
  }
  onData(chunk) {
    this.buffer += chunk;
    for (;;) {
      const index = this.buffer.indexOf('\n'); if (index < 0) return;
      const line = this.buffer.slice(0, index).trim(); this.buffer = this.buffer.slice(index + 1);
      if (!line) continue;
      const message = JSON.parse(line);
      if (message.ready) { this.readyResolve(); continue; }
      const item = this.pending.get(message.id); if (!item) continue;
      this.pending.delete(message.id);
      if (message.ok) item.resolve(message.value); else item.reject(new Error(JSON.stringify(message.error)));
    }
  }
  call(action, params = {}) {
    const id = ++this.sequence;
    return new Promise((resolveCall, reject) => { this.pending.set(id, { resolve: resolveCall, reject }); this.child.stdin.write(JSON.stringify({ id, action, params }) + '\n'); });
  }
}

const dataDir = await mkdtemp(join(tmpdir(), 'hghub-qingkong-quickjs-'));
const child = spawn(devHost, [dataDir, '--relaxed'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
const rpc = new Rpc(child);
try {
  await rpc.ready;
  await rpc.call('host.media.configure', { codecs: ['h264'], formats: ['hls', 'progressive'] });
  let code = await readFile(join(resolve(fileURLToPath(new URL('..', import.meta.url))), 'dist/qingkong.js'), 'utf8');
  code = code.replaceAll('https://api.sorani.cc/sorani-cms/api', base).replace('protocol: 1,', 'protocol: 1, allowInsecureHttp: true,');
  await rpc.call('import', { code, installOnly: false });
  const categories = await rpc.call('call', { id: 'zhenguojian.qingkong', method: 'catalog.getCategories', args: {}, requestId: 'qk-cats' });
  assert.deepEqual(categories.map(item => item.id), ['1', '2', '5']);
  const catalog = await rpc.call('call', { id: 'zhenguojian.qingkong', method: 'catalog.list', args: { categoryId: '1' }, requestId: 'qk-catalog' });
  assert.equal(catalog.items[0].id, 'qingkong:4764');
  const detail = await rpc.call('call', { id: 'zhenguojian.qingkong', method: 'media.getDetail', args: { id: 'qingkong:4764' }, requestId: 'qk-detail' });
  assert.equal(detail.playlists[0].episodes.length, 2);
  const playback = await rpc.call('call', { id: 'zhenguojian.qingkong', method: 'media.resolvePlayback', args: { mediaId: 'qingkong:4764', episodeId: 'qingkong:4764:66226', reason: 'play', codecs: ['h264'] }, requestId: 'qk-playback' });
  assert.equal(playback.streams[0].url, hls);
  console.log('Qingkong QuickJS integration passed');
} finally {
  child.kill();
  await new Promise(resolveExit => { if (child.exitCode != null) resolveExit(); else child.once('exit', resolveExit); });
  await new Promise(resolveClose => server.close(resolveClose));
  const absolute = resolve(dataDir);
  if (!absolute.startsWith(resolve(tmpdir()) + sep) || !basename(absolute).startsWith('hghub-qingkong-quickjs-')) throw new Error('Refusing cleanup outside generated fixture directory');
  await rm(absolute, { recursive: true, force: true });
}


