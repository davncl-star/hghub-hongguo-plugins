import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const upstream = 'C:/Users/davnc/AppData/Local/Temp/coderl98-hghub-plugins/plugins';
const outDir = resolve(root, 'src/coder98');
const pkg = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
const version = pkg.version;

const names = {
  '4kav': '4kav', anfuns: '動漫', aowu: 'aowu', apple: '小蘋果',
  avtoday: 'AVToday', duanjutt: '短劇TT', hanime: 'Hanime1', hdmoli: 'hdmoli',
  hjkk: '韓劇看看', hkdoll: 'HKDoll', huangguo: '黃果AI', jdys: 'jdys',
  jpyy: '金牌影視', madou: '麻豆', pornhub: 'Pornhub', saohuo: '燒火電影',
  tiantian: '天天影視', wwgz: '農民影視', xhamster: 'xHamster',
  xiaohys: 'xiaohys', xingya: '芽果'
};
const ids = Object.keys(names);
await mkdir(outDir, { recursive: true });
const catalog = {
  version,
  plugins: [
    { id: 'zhenguojian.hongguo', name: '真果鑑·紅果', source: 'hongguo', file: 'src/hongguo.js', dist: 'hongguo.js', special: 'hongguo' },
    { id: 'zhenguojian.qingkong', name: '真果鑑·青空', source: 'hongguo', file: 'src/qingkong.js', dist: 'qingkong.js' },
    { id: 'zhenguojian.agedm', name: '真果鑑·AGE動漫', source: 'agedm', file: 'src/agedm.js', dist: 'agedm.js' },
    { id: 'zhenguojian.cg51', name: '真果鑑·51吃瓜', source: 'cg51', file: 'src/cg51.js', dist: 'cg51.js' }
  ]
};
for (const id of ids) {
  let code = await readFile(upstream + '/' + id + '.js', 'utf8');
  const metaMatch = /export const meta = \{[\s\S]*?\r?\n\};/.exec(code);
  if (!metaMatch) throw new Error(id + ': meta block not found');
  const start = metaMatch.index;
  const end = start + metaMatch[0].length;
  let meta = metaMatch[0];
  meta = meta.replace(/id:\s*'[^']+'/, "id: 'zhenguojian." + id + "'");
  meta = meta.replace(/version:\s*'[^']+'/, "version: '" + version + "'");
  if (/author:/.test(meta)) meta = meta.replace(/author:\s*'[^']*'/, "author: 'CoderL98/hghub-plugins (adapted)'");
  if (!/homepage:/.test(meta)) meta = meta.replace(/,?\r?\n\};/, ",\n  homepage: 'https://github.com/CoderL98/hghub-plugins',\n};");
  code = code.slice(0, start) + meta + code.slice(end);
  await writeFile(resolve(outDir, id + '.js'), code);
  const mature = /\bmature:\s*true/.test(meta);
  const entry = { id: 'zhenguojian.' + id, name: '真果鑑·' + names[id], source: 'coder98', file: 'src/coder98/' + id + '.js', dist: id + '.js' };
  if (mature) entry.mature = true;
  catalog.plugins.push(entry);
}
await writeFile(resolve(root, 'src/catalog.json'), JSON.stringify(catalog, null, 2) + '\n');
console.log('Imported ' + ids.length + ' CoderL98 plugins; catalog total ' + catalog.plugins.length);
