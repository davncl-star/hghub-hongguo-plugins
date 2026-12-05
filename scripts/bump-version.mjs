import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const next = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(next || '')) {
  console.error('usage: node scripts/bump-version.mjs 0.6.11');
  process.exit(1);
}
const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const pkgPath = join(root, 'package.json');
const pkg = JSON.parse(await readFile(pkgPath, 'utf8'));
const prev = pkg.version;
pkg.version = next;
await writeFile(pkgPath, JSON.stringify(pkg, null, 2) + '\n');

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await walk(full));
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}
let changed = 0;
for (const file of await walk(join(root, 'src'))) {
  const source = await readFile(file, 'utf8');
  const updated = source.replace(new RegExp("(version:\\s*')" + prev.replace(/\./g, '\\.') + "(')"), '$1' + next + '$2');
  if (updated !== source) { await writeFile(file, updated); changed += 1; }
}
const catalogPath = join(root, 'src', 'catalog.json');
const catalog = JSON.parse(await readFile(catalogPath, 'utf8'));
catalog.version = next;
await writeFile(catalogPath, JSON.stringify(catalog, null, 2) + '\n');
console.log('bumped ' + prev + ' -> ' + next + ', plugin files changed ' + changed);
