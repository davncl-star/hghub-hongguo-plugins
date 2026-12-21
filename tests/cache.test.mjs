import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCache, stableImageRef } from '../src/_shared/cache.js';
import { createHost } from './helpers.mjs';

function hostWithClock() {
  const { host, storage } = createHost(async () => ({ status: 200, data: '' }));
  let now = 1000000;
  return { host, storage, now: () => now, advance: ms => { now += ms; } };
}

test('cache: fresh hit does not call loader', async () => {
  const { host, now } = hostWithClock();
  const cache = createCache(host, 'test.fresh');
  let calls = 0;
  const loader = async () => { calls++; return { items: [1, 2] }; };
  const first = await cache.get('list', loader, { maxAgeMs: 5000, swrMs: 100000 });
  assert.equal(first.stale, false);
  const second = await cache.get('list', loader, { maxAgeMs: 5000, swrMs: 100000 });
  assert.equal(second.value.items.length, 2);
  assert.equal(calls, 1);
  void now;
});

test('cache: stale value returns immediately and background refresh updates storage', async () => {
  const { host, storage, advance, now } = hostWithClock();
  const cache = createCache(host, 'test.swr', { now });
  let calls = 0;
  const loader = async () => ({ n: ++calls });
  const first = await cache.get('k', loader, { maxAgeMs: 100, swrMs: 10000 });
  assert.equal(first.value.n, 1);
  advance(500);
  const stale = await cache.get('k', loader, { maxAgeMs: 100, swrMs: 10000 });
  assert.equal(stale.value.n, 1);
  assert.equal(stale.stale, true);
  assert.equal(stale.refreshing, true);
  // 等背景任務完成
  await new Promise(resolve => setTimeout(resolve, 20));
  const fresh = await cache.get('k', loader, { maxAgeMs: 100, swrMs: 10000 });
  assert.equal(fresh.value.n, 2);
  assert.equal(fresh.stale, false);
  assert.ok(storage.has('test.swr.k'));
});

test('cache: expired beyond swr window blocks and reloads', async () => {
  const { host, advance, now } = hostWithClock();
  const cache = createCache(host, 'test.expired', { now });
  let calls = 0;
  const loader = async () => ({ n: ++calls });
  await cache.get('k', loader, { maxAgeMs: 100, swrMs: 200 });
  advance(1000);
  const result = await cache.get('k', loader, { maxAgeMs: 100, swrMs: 200 });
  assert.equal(result.value.n, 2);
  assert.equal(result.stale, false);
});

test('cache: storage throws still works in memory', async () => {
  const { host } = hostWithClock();
  host.storage.get = async () => { throw new Error('denied'); };
  host.storage.set = async () => { throw new Error('denied'); };
  const cache = createCache(host, 'test.throw');
  const a = await cache.get('k', async () => 'value', { maxAgeMs: 1000, swrMs: 10000 });
  const b = await cache.get('k', async () => 'other', { maxAgeMs: 1000, swrMs: 10000 });
  assert.equal(a.value, 'value');
  assert.equal(b.value, 'value');
});

test('cache: invalidate removes stored value', async () => {
  const { host, storage } = hostWithClock();
  const cache = createCache(host, 'test.invalidate');
  await cache.set('a.b', { x: 1 });
  assert.ok(storage.has('test.invalidate.a.b'));
  await cache.invalidate('a.b');
  assert.equal(storage.has('test.invalidate.a.b'), false);
});

test('stableImageRef: strips cache-busting params but keeps signature', () => {
  const raw = 'https://img.example.com/pic.jpg?t=1234&sign=abc&nonce=x#frag';
  assert.equal(stableImageRef(raw), 'https://img.example.com/pic.jpg?sign=abc');
});

test('stableImageRef: keeps signed query bytes untouched', () => {
  const raw = 'https://cdn.example.com/v.mp4/plain/rs:fit:320:180?hash=wCzL-eMY884%3D&validto=1797841339';
  assert.equal(stableImageRef(raw), raw);
});

test('stableImageRef: keeps data uri and relative path unchanged', () => {
  assert.equal(stableImageRef('data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA');
  assert.equal(stableImageRef('/cover/1.jpg'), '/cover/1.jpg');
});
