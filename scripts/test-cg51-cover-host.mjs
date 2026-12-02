import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
const devHost = process.env.HGHUB_DEV_HOST;
if (!devHost) throw new Error('set HGHUB_DEV_HOST');
const dir = await mkdtemp(join(tmpdir(), 'hghub-cg51-cover-'));
const child = spawn(devHost, [dir, '--relaxed'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
let buf = ''; const pending = new Map(); let seq = 0;
child.stdout.setEncoding('utf8'); child.stderr.on('data', c => process.stderr.write(c));
const ready = new Promise((res, rej) => { child.stdout.on('data', c => { buf += c; for (;;) { const i = buf.indexOf('\n'); if (i < 0) break; const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue; const m = JSON.parse(line); if (m.ready) { res(); continue; } const p = pending.get(m.id); if (p) { pending.delete(m.id); m.ok ? p.res(m.value) : p.rej(m.error); } } }); child.on('exit', rej); });
function call(action, params = {}) { const id = ++seq; return new Promise((r, rej) => { pending.set(id, { res: r, rej }); child.stdin.write(JSON.stringify({ id, action, params }) + '\n'); }); }
try {
  await ready;
  await call('import', { code: await readFile('E:/ObsidianProjects/ziyun/hghub-hongguo/dist/cg51.js', 'utf8'), installOnly: false });
  const list = await call('call', { id: 'zhenguojian.cg51', method: 'catalog.list', args: { categoryId: 'wpcz' }, requestId: 'cg-cover-list' });
  const cover = list.items?.[0]?.cover;
  assert.ok(cover?.url, 'catalog cover missing');
  assert.equal(cover.transform?.type, 'aes-cbc');
  const prepared = await call('assets.prepare', { id: 'zhenguojian.cg51', assets: [cover] });
  assert.equal(prepared.urls.length, 1);
  const response = await fetch(prepared.urls[0]);
  assert.equal(response.status, 200, 'asset proxy status');
  const bytes = Buffer.from(await response.arrayBuffer());
  const magic = bytes.subarray(0, 6).toString('hex');
  const ok = magic.startsWith('ffd8ff') || magic.startsWith('4749463839');
  console.log('COVER', JSON.stringify({ url: cover.url.slice(0, 90), bytes: bytes.length, magic, ok, contentType: response.headers.get('content-type') }));
  assert.ok(ok, 'decrypted bytes are not an image');
} catch (e) { console.error('ERR', e.message); process.exitCode = 1; }
finally { child.kill(); await new Promise(r => { if (child.exitCode != null) r(); else child.once('exit', r); }); const a = resolve(dir); if (!a.startsWith(resolve(tmpdir()) + sep) || !basename(a).startsWith('hghub-cg51-cover-')) throw new Error('unsafe'); await rm(a, { recursive: true, force: true }); }
