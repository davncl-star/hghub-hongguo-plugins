export const meta = {
  id: "demo.source",
  name: "示例影視",
  version: "1.0.0",
  protocol: 1,
  kind: "source",
  homepage: "https://example.com",
  defaultHeaders: { Referer: "https://example.com/" },
  timeouts: { read: 20, playback: 30, transform: 10 }
};

export default function (hg) {
  const ROOT = "https://example.com";

  async function getJson(path, ctx, cache = true) {
    const response = await hg.http.fetch({
      url: ROOT + path,
      responseType: "json",
      credentials: "omit",
      cache: cache ? { ttlSec: 300, staleIfErrorSec: 86400 } : undefined,
      timeoutMs: 15000,
      signal: ctx.signal
    });
    if (response.status === 404) throw new hg.PluginError("NOT_FOUND", "內容不存在");
    if (response.status === 401 || response.status === 403) {
      throw new hg.PluginError("AUTH_REQUIRED", "請先登入");
    }
    if (!response.ok) {
      throw new hg.PluginError("UPSTREAM_ERROR", "上游暫時無法提供資料", {
        details: { status: response.status }
      });
    }
    return response.data;
  }

  function page(value) {
    return {
      items: Array.isArray(value.items) ? value.items : [],
      total: typeof value.total === "number" ? value.total : undefined,
      next: Number.isInteger(value.nextPage) && value.nextPage > 0 ? String(value.nextPage) : undefined
    };
  }

  return {
    home: {
      async getSections(params, ctx) {
        const data = await getJson("/api/home", ctx);
        return page({ items: data.sections, total: data.sections.length });
      }
    },

    catalog: {
      async getCategories(_params, ctx) {
        const data = await getJson("/api/categories", ctx);
        return data.categories;
      },

      async list(params, ctx) {
        const query = new URLSearchParams({
          category: params.categoryId,
          page: params.cursor || "1",
          limit: String(params.limit || 20)
        });
        const data = await getJson("/api/list?" + query.toString(), ctx);
        return page(data);
      }
    },

    search: {
      async search(params, ctx) {
        const query = new URLSearchParams({
          q: params.query,
          page: params.cursor || "1",
          limit: String(params.limit || 20)
        });
        const data = await getJson("/api/search?" + query.toString(), ctx);
        return page(data);
      }
    },

    media: {
      async getDetail(params, ctx) {
        const data = await getJson("/api/detail/" + encodeURIComponent(params.id), ctx);
        if (!data || !Array.isArray(data.playlists) || data.playlists.length === 0) {
          throw new hg.PluginError("UPSTREAM_CHANGED", "上游詳情格式已變更");
        }
        return data;
      },

      async resolvePlayback(params, ctx) {
        const query = new URLSearchParams({
          media: params.mediaId,
          episode: params.episodeId,
          reason: params.reason
        });
        const data = await getJson("/api/play?" + query.toString(), ctx, false);
        if (!data || typeof data.url !== "string" || data.url.length === 0) {
          throw new hg.PluginError("CONTENT_LOCKED", "目前沒有可播放線路");
        }
        const format = ["hls", "dash", "progressive"].includes(data.format)
          ? data.format
          : data.url.includes(".m3u8") ? "hls"
          : data.url.includes(".mpd") ? "dash"
          : "progressive";
        return {
          streams: [{
            url: data.url,
            kind: "media",
            format,
            headers: { Referer: ROOT + "/" }
          }],
          expiresAt: typeof data.expiresAt === "number" ? data.expiresAt : undefined
        };
      }
    }
  };
}
