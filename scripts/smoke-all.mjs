import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const devHost = process.env.HGHUB_DEV_HOST;
if (!devHost) throw new Error('Set HGHUB_DEV_HOST to the built dev_host executable');
const manifest = JSON.parse(await readFile(join(root, 'dist/manifest.json'), 'utf8'));
const only = process.argv.slice(2);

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

const dataDir = await mkdtemp(join(tmpdir(), 'hghub-smoke-all-'));
const child = spawn(devHost, [dataDir], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
const rpc = new Rpc(child);
const results = [];
try {
  await rpc.ready;
  await rpc.call('host.media.configure', { codecs: ['h264'], formats: ['hls', 'progressive'] });
  for (const entry of manifest.plugins) {
    if (only.length && !only.some(term => entry.id.includes(term))) continue;
    const id = entry.id;
    const result = { id, import: 'ok', categories: null, catalog: null, error: null };
    try {
      const code = await readFile(join(root, 'dist', entry.url), 'utf8');
      await rpc.call('import', { code, installOnly: false });
    } catch (error) { result.import = 'failed'; result.error = error.message; results.push(result); console.error(id + ' import failed: ' + error.message); continue; }
    try {
      const cats = await rpc.call('call', { id, method: 'catalog.getCategories', args: {}, requestId: id + '-cats' });
      result.categories = Array.isArray(cats) ? cats.length : null;
      const catsList = Array.isArray(cats) ? cats : [];
      if (!catsList.length) throw new Error('no categories');
      const errors = [];
      for (const cat of catsList.slice(0, 3)) {
        try {
          const list = await rpc.call('call', { id, method: 'catalog.list', args: { categoryId: String(cat.id ?? cat) }, requestId: id + '-catalog-' + String(cat.id ?? cat) });
          if (list.items?.length) { result.catalog = list.items.length; result.category = String(cat.id ?? cat); break; }
        } catch (error) { errors.push(error.message); }
      }
      if (!result.catalog) throw new Error(errors.length ? errors[0] : 'all sampled categories returned no items');
    } catch (error) { result.error = error.message; }
    results.push(result);
    console.error(id + ' cats=' + result.categories + ' items=' + result.catalog + (result.error ? ' ERROR ' + result.error.slice(0, 180) : ''));
  }
  console.log(JSON.stringify(results, null, 2));
} finally {
  child.kill();
  await new Promise(resolveExit => { if (child.exitCode != null) resolveExit(); else child.once('exit', resolveExit); });
  const absolute = resolve(dataDir);
  if (!absolute.startsWith(resolve(tmpdir()) + sep) || !basename(absolute).startsWith('hghub-smoke-all-')) throw new Error('Refusing cleanup outside generated fixture directory');
  await rm(absolute, { recursive: true, force: true });
}
