import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'src/catalog.json'), 'utf8'));
const allowed = new Set(['adult-short', 'adult-av', 'adult-live', 'adult-anime', 'drama', 'anime']);

test('every catalog entry has a valid category', () => {
  assert.equal(catalog.plugins.length, 75);
  assert.equal(new Set(catalog.plugins.map(p => p.id)).size, catalog.plugins.length);
  for (const entry of catalog.plugins) {
    assert.ok(allowed.has(entry.category), entry.id + ' category=' + entry.category);
  }
});

test('every built plugin injects its catalog category into meta', () => {
  for (const entry of catalog.plugins) {
    const file = path.join(root, 'dist', entry.dist);
    assert.ok(fs.existsSync(file), 'missing dist/' + entry.dist);
    const code = fs.readFileSync(file, 'utf8');
    assert.ok(code.includes("category: '" + entry.category + "',"), entry.id + ' missing category ' + entry.category);
  }
});
