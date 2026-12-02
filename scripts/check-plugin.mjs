import { readFile, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(await readFile(resolve(root, 'dist/manifest.json'), 'utf8'));
for (const entry of manifest.plugins) {
  const file = resolve(root, 'dist', entry.url);
  const info = await stat(file);
  if (info.size > 2 * 1024 * 1024) throw new Error(entry.id + ' exceeds 2 MiB');
  const code = await readFile(file, 'utf8');
  if (/^\s*import\s/m.test(code) || /\bimport\s*\(/.test(code)) throw new Error(entry.id + ': external import is not allowed');
  const mod = await import(pathToFileURL(file).href + '?check=' + Date.now() + entry.id.replace(/\W/g, ''));
  const exports = Object.keys(mod).sort();
  if (JSON.stringify(exports) !== JSON.stringify(['default', 'meta'])) throw new Error(entry.id + ': unexpected exports ' + exports.join(', '));
  const meta = mod.meta;
  if (!meta || meta.id !== entry.id || meta.protocol !== 1) throw new Error(entry.id + ': invalid meta identity');
  if (meta.version !== entry.version || !/^\d+\.\d+\.\d+$/.test(meta.version)) throw new Error(entry.id + ': version mismatch');
  if (typeof mod.default !== 'function') throw new Error(entry.id + ': default export must be a factory');
  console.log(entry.id + ' contract check passed (' + info.size + ' bytes)');
}
