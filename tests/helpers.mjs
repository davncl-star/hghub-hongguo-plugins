import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

export class PluginError extends Error {
  constructor(code, message, options = {}) {
    super(message);
    this.name = 'PluginError';
    this.code = code;
    Object.assign(this, options);
  }
}

export function context(signal) {
  return { requestId: 'test-request', deadline: Date.now() + 30000, signal: signal || new AbortController().signal };
}

export function createHost(handler, options = {}) {
  const storage = new Map(Object.entries(options.storage || {}));
  const requests = [];
  const host = {
    PluginError,
    env: { protocol: '1.0.0', app: { name: 'test', version: '1' }, plugin: { id: 'zhenguojian.hongguo', version: '0.1.0' }, platform: 'android', locale: 'zh-CN', features: [], media: { codecs: ['h264'], formats: ['hls', 'progressive'] } },
    settings: { get() {}, getAll() { return {}; } },
    storage: {
      async get(key) { return storage.get(key); },
      async set(key, value) { storage.set(key, structuredClone(value)); },
      async delete(key) { storage.delete(key); },
      async keys(prefix = '') { return [...storage.keys()].filter(key => key.startsWith(prefix)); },
      async clear() { storage.clear(); }
    },
    crypto: {
      digest(algorithm, data) { return new Uint8Array(createHash(algorithm).update(data).digest()); },
      hmac(algorithm, key, data) { return new Uint8Array(createHmac(algorithm, key).update(data).digest()); },
      randomBytes(length) { return new Uint8Array(randomBytes(length)); },
      randomUUID() { return randomUUID(); },
      sha256(data) { return new Uint8Array(createHash('sha256').update(data).digest()); }
    },
    codec: {
      base64Encode(data) { return Buffer.from(data).toString('base64'); },
      base64Decode(value) { return new Uint8Array(Buffer.from(value, 'base64')); },
      hexEncode(data) { return Buffer.from(data).toString('hex'); },
      hexDecode(value) { return new Uint8Array(Buffer.from(value, 'hex')); },
      utf8Encode(value) { return new TextEncoder().encode(value); },
      utf8Decode(data) { return new TextDecoder().decode(data); },
      gunzip(data) { return new Uint8Array(gunzipSync(Buffer.from(data))); }
    },
    http: {
      async fetch(request) {
        requests.push(request);
        const result = await handler(request);
        const status = result.status || 200;
        let data = result.data;
        if (request.responseType === 'arrayBuffer') {
          if (typeof data === 'string') data = new TextEncoder().encode(data);
          else if (!(data instanceof Uint8Array) && !(data instanceof ArrayBuffer)) data = new TextEncoder().encode(JSON.stringify(data));
        } else if (typeof data !== 'string' && !(data instanceof Uint8Array) && !(data instanceof ArrayBuffer)) data = JSON.stringify(data);
        return { ok: status >= 200 && status < 300, status, url: request.url, headers: result.headers || {}, setCookies: [], data, fromCache: false };
      }
    },
    cookies: { async get() { return []; }, async set() {}, async clear() {} },
    html: { parse() { throw new Error('not used'); } },
    log: { debug() {}, info() {}, warn() {}, error() {} }
  };
  return { host, requests, storage };
}
