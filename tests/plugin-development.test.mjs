import test from "node:test";
import assert from "node:assert/strict";
import plugin, { meta } from "../examples/demo-source.js";

class PluginError extends Error {
  constructor(code, message, options) {
    super(message);
    this.code = code;
    this.details = options?.details;
  }
}

function harness(responses) {
  const calls = [];
  const signal = new AbortController().signal;
  const hg = {
    PluginError,
    http: {
      async fetch(options) {
        calls.push(options);
        const value = responses.shift();
        if (value instanceof Error) throw value;
        return value;
      }
    }
  };
  return { api: plugin(hg), calls, signal };
}

const ctx = { requestId: "test", deadline: null, signal: new AbortController().signal };

test("development example metadata is a valid source", () => {
  assert.equal(meta.id, "demo.source");
  assert.equal(meta.protocol, 1);
  assert.equal(meta.kind, "source");
  assert.equal(typeof plugin, "function");
});

test("home, categories, catalog and search return transferable pages", async () => {
  const { api, calls } = harness([
    { ok: true, status: 200, data: { sections: [{ id: "latest", title: "最新", layout: "row", items: [] }] } },
    { ok: true, status: 200, data: { categories: [{ id: "movie", label: "電影" }] } },
    { ok: true, status: 200, data: { items: [{ id: "1", title: "一" }], total: 1, nextPage: 2 } },
    { ok: true, status: 200, data: { items: [{ id: "2", title: "二" }], total: 1 } }
  ]);
  const home = await api.home.getSections({}, ctx);
  assert.equal(home.items[0].id, "latest");
  assert.deepEqual(await api.catalog.getCategories({}, ctx), [{ id: "movie", label: "電影" }]);
  const list = await api.catalog.list({ categoryId: "movie", cursor: "1", limit: 5 }, ctx);
  assert.equal(list.next, "2");
  assert.match(calls[2].url, /category=movie/);
  assert.match(calls[2].url, /limit=5/);
  const search = await api.search.search({ query: "關鍵詞", cursor: "2" }, ctx);
  assert.equal(search.next, undefined);
  assert.equal(calls[3].signal, ctx.signal);
  assert.equal(calls[3].credentials, "omit");
  assert.deepEqual(calls[3].cache, { ttlSec: 300, staleIfErrorSec: 86400 });
});

test("detail validates playlists and playback selects progressive", async () => {
  const { api, calls } = harness([
    { ok: true, status: 200, data: { id: "1", title: "一", playlists: [{ id: "main", episodes: [{ id: "e1", index: 1 }] }] } },
    { ok: true, status: 200, data: { url: "https://cdn.example/video.mp4", format: "progressive", expiresAt: 1234 } }
  ]);
  const detail = await api.media.getDetail({ id: "1" }, ctx);
  assert.equal(detail.playlists[0].episodes[0].id, "e1");
  const playback = await api.media.resolvePlayback({ mediaId: "1", episodeId: "e1", reason: "play" }, ctx);
  assert.equal(playback.streams[0].format, "progressive");
  assert.equal(playback.expiresAt, 1234);
  assert.equal(calls[1].cache, undefined);
  assert.match(calls[1].url, /reason=play/);
});

test("upstream errors map to PluginError and refresh bypasses cache", async () => {
  const { api, calls } = harness([
    { ok: false, status: 404, data: null },
    { ok: false, status: 503, data: null },
    { ok: true, status: 200, data: { url: "https://cdn.example/live.m3u8", format: "hls" } }
  ]);
  await assert.rejects(api.media.getDetail({ id: "missing" }, ctx), error => error.code === "NOT_FOUND");
  await assert.rejects(api.catalog.list({ categoryId: "movie" }, ctx), error => error.code === "UPSTREAM_ERROR");
  const result = await api.media.resolvePlayback({ mediaId: "1", episodeId: "e1", reason: "refresh" }, ctx);
  assert.equal(result.streams[0].format, "hls");
  assert.equal(calls[2].cache, undefined);
});
