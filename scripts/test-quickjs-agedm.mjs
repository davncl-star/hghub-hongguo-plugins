import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const devHost = process.env.HGHUB_DEV_HOST;
if (!devHost) throw new Error('Set HGHUB_DEV_HOST to the built dev_host executable');
const reply = data => JSON.stringify({ code: 200, ...data });
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (url.pathname.endsWith('/catalog')) return response.end(reply({ total: 50, videos: [{ id: 20260305, name: 'QuickJS AGE 測試', cover: 'https://img.example/c.jpg', tags_arr: ['日常'] }] }));
  if (url.pathname.includes('/detail/')) return response.end(reply({
    video: { id: 20260305, name: 'QuickJS AGE 測試', cover: 'https://img.example/c.jpg', playlists: { xigua: [['第01集', 'age_first'], ['第02集', 'age_second']] } },
    player_label_arr: { xigua: '西瓜' }, player_vip: '', player_jx: { zj: 'https://m3u8.example/?url=', vip: '' }
  }));
  if (url.pathname.includes('/search')) return response.end(reply({ data: { videos: [{ id: 20260305, name: 'QuickJS AGE 測試' }], total: 1 } }));
  if (url.pathname.includes('/recommend')) return response.end(reply({ total: 1, videos: [{ AID: 20260305, Title: 'QuickJS AGE 測試', PicSmall: 'https://img.example/c.jpg' }] }));
  response.statusCode = 404; response.end(JSON.stringify({ error: 'not found' }));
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

const dataDir = await mkdtemp(join(tmpdir(), 'hghub-agedm-quickjs-'));
const child = spawn(devHost, [dataDir, '--relaxed'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
const rpc = new Rpc(child);
try {
  await rpc.ready;
  await rpc.call('host.media.configure', { codecs: ['h264'], formats: ['progressive'] });
  let code = await readFile(join(resolve(fileURLToPath(new URL('..', import.meta.url))), 'dist/agedm.js'), 'utf8');
  code = code.replaceAll('https://api.agedm.io/v2/', base + '/v2/').replace('protocol: 1,', 'protocol: 1, allowInsecureHttp: true,');
  await rpc.call('import', { code, installOnly: false });
  const catalog = await rpc.call('call', { id: 'zhenguojian.agedm', method: 'catalog.list', args: {}, requestId: 'age-catalog' });
  assert.equal(catalog.items[0].id, 'agedm:20260305');
  const detail = await rpc.call('call', { id: 'zhenguojian.agedm', method: 'media.getDetail', args: { id: 'agedm:20260305' }, requestId: 'age-detail' });
  assert.equal(detail.playlists[0].episodes.length, 2);
  const playback = await rpc.call('call', { id: 'zhenguojian.agedm', method: 'media.resolvePlayback', args: { mediaId: 'agedm:20260305', episodeId: 'agedm:20260305:xigua:1', reason: 'play', codecs: ['h264'] }, requestId: 'age-playback' });
  assert.equal(playback.streams[0].url, 'https://m3u8.example/?url=age_first');
  console.log('AGE QuickJS integration passed');
} finally {
  child.kill();
  await new Promise(resolveExit => { if (child.exitCode != null) resolveExit(); else child.once('exit', resolveExit); });
  await new Promise(resolveClose => server.close(resolveClose));
  const absolute = resolve(dataDir);
  if (!absolute.startsWith(resolve(tmpdir()) + sep) || !basename(absolute).startsWith('hghub-agedm-quickjs-')) throw new Error('Refusing cleanup outside generated fixture directory');
  await rm(absolute, { recursive: true, force: true });
}
