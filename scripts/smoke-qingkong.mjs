import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const devHost = process.env.HGHUB_DEV_HOST;
if (!devHost) throw new Error('Set HGHUB_DEV_HOST to the built dev_host executable');

class Rpc {
  constructor(child) {
    this.child = child; this.pending = new Map(); this.sequence = 0; this.buffer = '';
    this.ready = new Promise((resolveReady, reject) => { this.readyResolve = resolveReady; this.readyReject = reject; });
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => this.onData(chunk));
    child.stderr.on('data', chunk => process.stderr.write(chunk));
    child.on('error', this.readyReject);
    child.on('exit', code => { for (const item of this.pending.values()) item.reject(new Error('dev_host exited: ' + code)); });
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

const dataDir = await mkdtemp(join(tmpdir(), 'hghub-qingkong-smoke-'));
const child = spawn(devHost, [dataDir], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
const rpc = new Rpc(child);
try {
  await rpc.ready;
  const code = await readFile(join(root, 'dist/qingkong.js'), 'utf8');
  await rpc.call('host.media.configure', { codecs: ['h264'], formats: ['hls', 'progressive'] });
  await rpc.call('import', { code, installOnly: false });
  console.error('catalog...');
  const catalog = await rpc.call('call', { id: 'zhenguojian.qingkong', method: 'catalog.list', args: { categoryId: '1' }, requestId: 'qingkong-catalog' });
  if (!catalog.items?.length) throw new Error('Catalog returned no items');
  const media = catalog.items.find(item => item.episodeCount > 0) || catalog.items[0];
  console.error('detail ' + media.id + ' ' + media.title + '...');
  const detail = await rpc.call('call', { id: 'zhenguojian.qingkong', method: 'media.getDetail', args: { id: media.id }, requestId: 'qingkong-detail' });
  const episode = detail.playlists?.[0]?.episodes?.[0];
  if (!episode) throw new Error('Detail returned no episodes');
  console.error('playback ' + episode.id + '...');
  let playback;
  try {
    playback = await rpc.call('call', { id: 'zhenguojian.qingkong', method: 'media.resolvePlayback', args: { mediaId: media.id, episodeId: episode.id, reason: 'play', codecs: ['h264'] }, requestId: 'qingkong-playback' });
  } catch (error) {
    playback = { error: error.message };
  }
  console.log(JSON.stringify({
    catalogItems: catalog.items.length,
    mediaId: media.id,
    title: media.title,
    categories: catalog.items[0].category,
    episodes: detail.playlists[0].episodes.length,
    episodeId: episode.id,
    episodeTitle: episode.title,
    playback
  }, null, 2));
} finally {
  child.kill();
  await new Promise(resolveExit => { if (child.exitCode != null) resolveExit(); else child.once('exit', resolveExit); });
  const absolute = resolve(dataDir);
  if (!absolute.startsWith(resolve(tmpdir()) + sep) || !basename(absolute).startsWith('hghub-qingkong-smoke-')) throw new Error('Refusing cleanup outside generated fixture directory');
  await rm(absolute, { recursive: true, force: true });
}
