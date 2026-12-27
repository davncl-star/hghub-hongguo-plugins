import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const catalog = JSON.parse(await readFile(resolve(root, 'src/catalog.json'), 'utf8'));
const vendor = await readFile(resolve(root, 'vendor/thl-sign.js'), 'utf8');
const cacheHelper = await readFile(resolve(root, 'src/_shared/cache.js'), 'utf8')
  .then(source => source.replace(/^export\s+/gm, '').replace(/\bexport\s*\{[^}]*\}\s*;?/g, ''));
const signer = vendor.replace('module.exports = { sign };', 'return { sign, app: portableSign.app };');
const UPDATE_BASE = 'https://raw.githubusercontent.com/davncl-star/hghub-hongguo-plugins/main/dist/';
const CATEGORIES = new Set(['adult-short', 'adult-av', 'adult-live', 'adult-anime', 'drama', 'anime']);
const prelude = 'globalThis.fetch = globalThis.fetch || ((url, options) => globalThis.__hghubFetch ? globalThis.__hghubFetch(url, options) : Promise.reject(new Error("host fetch is not ready")));\n';
await mkdir(resolve(root, 'dist'), { recursive: true });
const manifest = {
  name: 'HGhub 真果鑑插件集',
  description: catalog.plugins.length + ' 個 HGhub HPP 站源插件（含社群移植源）',
  plugins: []
};
for (const entry of catalog.plugins) {
  const source = await readFile(resolve(root, entry.file), 'utf8');
  // 單檔外掛不能有 ESM import：移除 helper import，改為直接內嵌 helper 原始碼。
  const sourceNoImport = source.replace(/^import\s*\{[^}]*\}\s*from\s*['"]\.{1,2}\/_shared\/cache\.js['"];?\s*$/gm, '');
  if (/\bimport\s/.test(sourceNoImport)) throw new Error('bundle 仍有未移除的 ESM import: ' + entry.dist);
  let bundle = prelude + cacheHelper + '\n';
  if (entry.special === 'hongguo') {
    bundle += 'globalThis.__hghubHongguoSigner = (() => {\n' + signer + '\n})();\n';
  }
  bundle += sourceNoImport;
  if (!CATEGORIES.has(entry.category)) throw new Error('invalid category for ' + entry.id + ': ' + entry.category);
  // 宿主與更新檢查讀的是 dist 裡的 meta：站源分類、成人標記與更新地址在這裡注入，src 保持站點原始內容。
  const injected = [
    `  category: '${entry.category}',`,
    ...(entry.mature && !/\bmature\s*:/.test(bundle) ? ['  mature: true,'] : []),
    `  updateUrl: '${UPDATE_BASE}${entry.dist}',`,
  ].join('\n');
  if (!/export const meta = \{\r?\n/.test(bundle)) throw new Error('meta block not found: ' + entry.dist);
  bundle = bundle.replace(/export const meta = \{\r?\n/, match => match + injected + '\n');
  await writeFile(resolve(root, 'dist', entry.dist), bundle);
  manifest.plugins.push({ id: entry.id, name: entry.name, version: catalog.version, url: entry.dist });
  console.log('Built dist/' + entry.dist + ' (' + Buffer.byteLength(bundle) + ' bytes)');
}
const docs = ['README.md','LICENSE','NOTICE.md','HOST-PATCH.md','ANDROID-BUILD.md','ANDROID-ACCEPTANCE.md','QINGKONG-TEST.md','LOGIN-AND-AGEDM.md','FIXES-v013.md','LOGIN-FIX.md','PLAYBACK-FIX.md','AGEDM-HLS.md','CG51.md','TROUBLESHOOTING.md','SOURCES.md','FIXES-v040.md','FIXES-v050.md','FIXES-v060.md','FIXES-v061.md', 'FIXES-v062.md', 'FIXES-v063.md', 'FIXES-v064-cache.md', 'FIXES-v065.md', 'FIXES-v066.md', 'FIXES-v067.md', 'FIXES-v068.md', 'FIXES-v069.md', 'FIXES-v0610.md', 'FIXES-v0611.md', 'FIXES-v0613.md', 'FIXES-v0614.md', 'FIXES-v0615.md', 'FIXES-v0617.md', 'FIXES-v0618.md', 'FIXES-v0619.md', 'PLUGIN-DEVELOPMENT.md', 'examples/demo-source.js', 'FIXES-host-cancel-fault.md', 'FIXES-host-cache-home.md'];
await mkdir(resolve(root, 'dist/examples'), { recursive: true });
for (const file of docs) await copyFile(resolve(root, file), resolve(root, 'dist', file));
await mkdir(resolve(root, 'dist/host-patch'), { recursive: true });
await copyFile(resolve(root, 'host-patch/hghub-cenc.patch'), resolve(root, 'dist/host-patch/hghub-cenc.patch'));
await copyFile(resolve(root, 'host-patch/hghub-cancel-fault.patch'), resolve(root, 'dist/host-patch/hghub-cancel-fault.patch'));
await copyFile(resolve(root, 'host-patch/hghub-image-singleflight.patch'), resolve(root, 'dist/host-patch/hghub-image-singleflight.patch'));
await copyFile(resolve(root, 'host-patch/hghub-v0013-complete.patch'), resolve(root, 'dist/host-patch/hghub-v0013-complete.patch'));
await writeFile(resolve(root, 'dist/manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log('Built dist/manifest.json with ' + manifest.plugins.length + ' plugins (v' + catalog.version + ')');
