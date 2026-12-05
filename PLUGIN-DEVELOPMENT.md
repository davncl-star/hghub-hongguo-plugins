# HGhub 插件開發手冊

本手冊對應 **HGhub 0.0.13 / HPP protocol 1**，並以本倉庫 **0.6.10、42 支單檔插件**的實際實作為準。上游原始文件仍標記 0.0.6，涉及目前行為時以本手冊與宿主原始碼為準。

- 上游開發文件：<https://github.com/Minireel/HGhub/tree/main/docs/developers>
- 本倉庫完整範例：[`examples/demo-source.js`](examples/demo-source.js)
- 插件集清單：[`SOURCES.md`](SOURCES.md)
- 已知問題與修復：[`TROUBLESHOOTING.md`](TROUBLESHOOTING.md)
- 宿主 0.0.13 完整 patch：[`host-patch/hghub-v0013-complete.patch`](host-patch/hghub-v0013-complete.patch)

## 1. 先理解架構

HGhub 插件是**資料來源**，不是網頁，也不是可直接呼叫 `fetch` 的 Node 套件。一支插件就是一個 UTF-8 ES module：

```text
上游網站 / API
    ↓ hg.http.fetch
QuickJS 插件上下文（每支插件獨立）
    ↓ 可傳遞資料
HGhub 原生資料驗證、快取、媒體傳輸
    ↓
Android / 桌面 UI 與播放器
```

插件只 export 兩個東西：

```js
export const meta = { /* 元資訊 */ };
export default function (hg) { /* 工廠，回傳能力物件 */ }
```

硬性限制：

| 項目 | 限制 |
| --- | --- |
| 檔案 | 單一 UTF-8 ES module，≤ 2 MiB |
| import | 最終交付的 `dist` 不允許外部 `import`；本倉庫的 `src` 可用相對 import，但只有 `_shared/cache.js` 會由 `scripts/build.mjs` 自動內嵌，其他 import 仍會被擋下 |
| 引擎 | ES2022；每支插件獨立 QuickJS runtime |
| 全域 | 有 `URL`、`TextEncoder`、`AbortController` 等；沒有 `fetch`、`document`、`require`、`Buffer` |
| 生命週期 | 空閒 5 分鐘可能卸載；模組變數與閉包只能當快取 |
| 持久化 | 只能使用 `hg.storage`、`hg.cookies` 與宿主快取 |

## 2. 最小可用插件

點播源至少需要 `media.getDetail` 與 `media.resolvePlayback`。建議同時提供 `home`、`catalog` 或 `search` 其中一個內容入口。

```js
export const meta = {
  id: "demo.source",
  name: "示例影視",
  version: "1.0.0",
  protocol: 1,
  kind: "source"
};

export default function (hg) {
  return {
    media: {
      async getDetail({ id }, ctx) {
        const response = await hg.http.fetch({
          url: "https://example.com/api/detail/" + encodeURIComponent(id),
          responseType: "json",
          credentials: "omit",
          cache: { ttlSec: 300, staleIfErrorSec: 86400 },
          signal: ctx.signal
        });
        if (!response.ok) {
          throw new hg.PluginError("UPSTREAM_ERROR", "上游暫時無法提供資料");
        }
        const detail = response.data;
        if (!detail || !Array.isArray(detail.playlists) || detail.playlists.length === 0) {
          throw new hg.PluginError("UPSTREAM_CHANGED", "上游詳情格式已變更");
        }
        return detail;
      },

      async resolvePlayback({ mediaId, episodeId, reason }, ctx) {
        const query = new URLSearchParams({
          media: mediaId,
          episode: episodeId,
          reason
        });
        const response = await hg.http.fetch({
          url: "https://example.com/api/play?" + query,
          responseType: "json",
          credentials: "omit",
          signal: ctx.signal
        });
        if (!response.ok || !response.data?.url) {
          throw new hg.PluginError("CONTENT_LOCKED", "目前沒有可播放線路");
        }
        return {
          streams: [{
            url: response.data.url,
            kind: "media",
            format: "hls"
          }],
          expiresAt: response.data.expiresAt
        };
      }
    }
  };
}
```

完整可執行範例含首頁、分類、搜尋、分頁與錯誤映射，見 [`examples/demo-source.js`](examples/demo-source.js)。

## 3. meta 欄位

```ts
interface PluginMeta {
  id: string;                 // 必填，小寫英數與 . _ -，≤ 64 bytes
  name: string;               // 必填
  version: string;            // 必填，三段式，例如 1.2.3
  protocol: 1;                // 必填
  description?: string;
  author?: string;
  homepage?: string;
  updateUrl?: string;
  kind?: "source" | "resolver";
  matches?: string[];         // resolver 使用
  defaultHeaders?: Record<string, string>;
  timeouts?: {
    read?: number;            // 5–30 秒
    playback?: number;        // 5–60 秒
    login?: number;           // 5–60 秒
    transform?: number;       // 5–10 秒
  };
  features?: string[];
  requires?: string[];
  allowInsecureHttp?: boolean;
  linkDomains?: string[];
  mature?: boolean;
  settings?: unknown[];
}
```

注意：

- `id` 是插件身份，更新時不可更換。
- `timeouts.detail` 不是有效鍵；詳情屬於 `read`。
- `defaultHeaders` 會套用到媒體資源，但不會自動套用到 `hg.http.fetch`。需要時在請求內自行加入。
- 只有在真的需要 HTTP 測試站時才設 `allowInsecureHttp: true`；正式上游優先 HTTPS。
- `features` 是宣告，不代表裝置一定有該能力；執行時仍要用 `hg.env.features` 探測。

## 4. 方法、取消與截止時間

所有能力方法都是：

```ts
method(params: object, ctx: {
  requestId: string;
  deadline: number | null;
  signal: AbortSignal;
}): Value | Promise<Value>
```

```js
async getDetail({ id }, ctx) {
  return hg.http.fetch({
    url: hg.endpoint.url("/detail/" + encodeURIComponent(id)),
    signal: ctx.signal,       // 一定要透傳
    timeoutMs: 15000
  }).then(r => r.data);
}
```

規則：

- 每次呼叫都有總預算；排隊時間也算在內，連續多步請求不會重置預算。
- 非同步預算：read 15/30 秒、playback 20/60 秒、login 30/60 秒、transform 5/10 秒、factory 5/5 秒。
- 目前同步片段上限為 12 秒；`dispose` 為 1 秒。上游文件仍寫 1 秒，已與目前程式碼不同。
- `TIMEOUT.details` 會帶 `method`、`phase: "running" | "queued"` 與 `elapsedMs`，可用來診斷排隊型超時。
- 離開頁面、被新請求取代或超過 deadline 時，`ctx.signal` 會觸發。
- 不支援 `setInterval`；`setTimeout` 屬於本次呼叫，呼叫結束後會被清掉。
- 同一插件在途最多 8、排隊最多 32；不要自己再用無限 `Promise.all` 放大請求量。
- 工廠函式總預算 5 秒，且工廠期間只能使用環境、線路、設定、日誌、密碼學與編碼模組。不要在工廠聯網。
- 分頁游標必須可跨重載解析；不可把「第幾頁」只存在記憶體 Map。

### 4.1 可傳遞值

插件與宿主之間按值複製，只接受 `null`、布林、有限數字、字串、陣列、普通物件與 `Uint8Array`。`undefined` 的物件屬性會被丟棄；`Date`、`Map`、`Set`、function、Symbol、BigInt 不可傳。單次傳值上限 8 MiB、深度 32。大型媒體請回傳 URL／ImageRef，不要把整個檔案放進列表或詳情。

## 5. 資料模型

### 5.1 MediaItem

```ts
interface MediaItem {
  id: string;
  title: string;
  type?: "movie" | "series" | "anime" | "variety" | "documentary" | "short" | "live" | "other";
  cover?: string | ImageRef;
  backdrop?: string | ImageRef;
  description?: string;
  tags?: string[];
  score?: number;
  year?: number;
  status?: string;
  episodeCount?: number;
  totalEpisodes?: number;
  durationSec?: number;
  stats?: Record<string, number>;
  author?: Author;
  publishedAt?: number;
  updatedAt?: number;
  badge?: string[];          // 最多 8 個
  entryEpisodeId?: string;   // feed 直接播放很需要
}
```

### 5.2 詳情與劇集

```ts
interface MediaDetail {
  id?: string;
  title?: string;
  playlists: Playlist[];
}

interface Playlist {
  id: string;
  label?: string;
  kind?: string;
  episodes: Episode[];
  next?: string;
}

interface Episode {
  id: string;
  index: number;              // 從 1 開始，表達排序
  season?: number;
  episodeNumber?: number;
  label?: string;
  title?: string;
  durationSec?: number;
  airDate?: number;
  thumbnail?: ImageRef;
  locked?: boolean;
  lockReason?: string;
}
```

換源依賴穩定身份。請優先提供真實 `season` 與 `episodeNumber`，不要從「第 03 集」文字硬猜。

### 5.3 分頁

```ts
interface PageParams {
  cursor?: string;
  limit?: number;             // 1–100
}

interface Page<T> {
  items: T[];
  next?: string;
  total?: number;
}
```

游標可以是 base64 JSON、上游原始 token 或編碼後的頁碼。不要假設呼叫一定會照順序，也不要在進到下一頁時忘記上一頁的過濾條件。

### 5.4 播放結果

```ts
interface PlaybackInfo {
  streams: Stream[];
  servers?: Server[];
  subtitles?: Subtitle[];
  expiresAt?: number;         // Unix 毫秒
  durationSec?: number;
  resumeSec?: number;
  skip?: unknown;
}

interface Stream {
  url: string;
  kind?: "media" | "page" | "external";
  format?: "hls" | "dash" | "progressive";
  codec?: "h264" | "hevc" | "av1";
  label?: string;
  height?: number;
  bitrate?: number;
  serverId?: string;
  live?: boolean;
  headers?: Record<string, string>;
  resolverId?: string;
  transforms?: ResourceTransform[];
  external?: boolean;
  decryption?: { scheme: "cenc"; key: string }; // 32 hex；目前私有擴充
}
```

- `reason: "refresh"` 必須重新取得有效地址，不可回舊快取。
- `preload` 可能被取消，也可能直接拿去播放；要回傳完整可用結果。
- 拿不到媒體地址、只有播放頁時回 `kind: "page"`，交給解析器。
- `external` 流不會帶 headers 或 Cookie。
- 字幕使用 `srt` 或 `vtt`。

### 5.5 CENC 擴充

目前 0.0.13 支援普通 MP4 的固定 IV、無 subsample 的 CENC clear key 解密：

```js
{
  url: "https://example.com/movie.mp4",
  format: "progressive",
  decryption: { scheme: "cenc", key: "<32 hex chars>" }
}
```

- 使用前確認 `hg.env.features.includes("cenc")`，並在 `meta.requires` 宣告 `{ type: "feature", name: "cenc" }`。
- 不支援 `cbcs` / `cens`、可變 IV、跨 Range 狀態；媒體傳輸預算為 128 MiB。
- 這是目前工作樹的私有擴充，上游 `docs/plugin-protocol` 尚未完整記載；跨版本宿主要保留錯誤訊息。

## 6. 能力模組

### 6.1 點播 media

必做：

```ts
media: {
  getDetail({ id }, ctx): MediaDetail;
  resolvePlayback({ mediaId, episodeId, playlistId?, serverId?, reason, codecs, maxHeight? }, ctx): PlaybackInfo;
  listEpisodes?({ mediaId, playlistId, cursor?, limit? }, ctx): Page<Episode>;
  matchUrl?({ url }, ctx): { mediaId: string; episodeId?: string } | null;
}
```

`listEpisodes` 只在 `playlists[].next` 非空時使用。`matchUrl` 要搭配 `meta.linkDomains`。

### 6.2 首頁 home

```ts
home: {
  getSections({ cursor?, limit? }, ctx): Page<Section>;
  listSection?({ sectionId, cursor?, limit? }, ctx): Page<MediaItem>;
}

interface Section {
  id: string;
  title?: string;
  layout: "banner" | "row" | "grid" | "list";
  imageAspect?: "portrait" | "landscape";
  items: MediaItem[];
  more?: boolean;
}
```

0.0.13 的分類預覽每類只取最新 5 項，每源最多 3 個分類請求併發。首頁建議：

- 保持分區數量穩定。
- 單一分區失敗時，可回傳其他成功分區，不要讓整個首頁失敗。
- 不要一次回傳數百筆；分區內預覽 5–20 筆即可。
- 需要完整列表時設 `more: true` 並實作 `listSection`。

### 6.3 分類 catalog

```ts
catalog: {
  getCategories({}, ctx): Category[];
  list({ categoryId, filters?, sort?, cursor?, limit? }, ctx): Page<MediaItem>;
  getFilters?({ categoryId }, ctx): { filters?: Filter[]; sorts?: FilterOption[] };
}

interface Category {
  id: string;
  label: string;
  children?: Category[];
  filters?: Filter[];
  sorts?: FilterOption[];
}
```

分類 ID 必須穩定。上游分類很多時，分類預覽由宿主限流；插件本身也應避免在 `getCategories` 順便掃描全部分類內容。

### 6.4 搜尋 search

```ts
search: {
  search({ query, filters?, cursor?, limit? }, ctx): Page<MediaItem>;
  getFilters?({}, ctx): Filter[];
  suggest?({ query }, ctx): string[];
  trending?({}, ctx): string[];
}
```

聚合搜尋在數秒內完成很重要。搜尋词不可寫入日誌；`suggest` 由宿主防抖。

### 6.5 解析器 resolver

```js
export const meta = {
  id: "demo.resolver",
  name: "示例解析器",
  version: "1.0.0",
  protocol: 1,
  kind: "resolver",
  matches: ["*.video-host.example"]
};

export default function (hg) {
  return {
    resolver: {
      async resolve({ url, headers, reason }, ctx) {
        // 取得播放頁，解析出 m3u8 / mpd / mp4
        return { streams: [{ url: mediaUrl, kind: "media", format: "hls" }] };
      }
    }
  };
}
```

解析器拿不到資料源的 Cookie、storage 或 Authorization，只能取得播放頁 URL 與非憑據 headers。1.0 解析器不可再回 `page`，避免遞迴解析。

### 6.6 其他能力

| 能力 | 方法 |
| --- | --- |
| `feed` | `list` |
| `live` | `getGroups`、`listChannels`、`resolve`、`getProgrammes?` |
| `articles` | `list`、`getDetail` |
| `comments` | `list`、`send?`、`like?` |
| `interact` | `like?`、`favorite?`、`follow?` |
| `auth` | `getMethods`、`submit`、`getProfile`、`logout` |
| `library` | `listMedia`、`listFolders?`、`listFollowing?` |
| `progress` | `report` |
| `updates` | `check` |
| `endpoints` | `list` |
| `ui` | `getActions`、`submit` |

完整欄位定義以宿主 `docs/plugin-protocol/06-capabilities.md` 為準。

## 7. hg.http 與 0.0.13 請求管線

```ts
hg.http.fetch({
  url,
  method = "GET",
  headers?,
  query?,
  body?,
  responseType = "text",
  charset?,
  timeoutMs = 15000,
  redirect = "follow",
  maxBytes = 2 MiB,          // 實際 clamp 1..8 MiB；beabox 的 20 MiB 仍只會取到 8 MiB
  cache?: { ttlSec, staleIfErrorSec? },
  retry?: 0 | 1 | 2,
  credentials = "include",
  signal?
}): Promise<HttpResponse>
```

0.0.13 的管線行為：

- 接口預設速率 5 次/秒、突發 15；單插件併發 6，單主機 ≤ 4。
- 參數相同的匿名 GET 會合併；等待者取消不會中斷其他仍在等的請求。
- 429 / 503 依 `Retry-After` 冷卻主機，最長 10 分鐘。
- `retry` 只對 GET / HEAD 有效，間隔 400ms、1200ms。
- 重定向最多 5 跳，每跳重新檢查網路規則；禁止 HTTPS 降級 HTTP。
- 非 2xx 不會自動拋錯，插件要自己映射錯誤碼。
- `responseType: "json"` 解析失敗會拋 `UPSTREAM_CHANGED`。

### 7.1 正確使用快取

只有同時滿足以下條件才會進入宿主 HTTP cache：

```js
hg.http.fetch({
  url: "https://example.com/api/list",
  method: "GET",
  credentials: "omit",                  // 必須
  headers: { /* 不可有 Authorization、Cookie */ },
  cache: { ttlSec: 300, staleIfErrorSec: 86400 }
});
```

目前實作：

| 快取 | 位置 | 容量 / TTL | 清除方式 |
| --- | --- | --- | --- |
| 插件 HTTP | 各插件目錄 `http-cache.json` | 8 MiB / 插件；TTL ≤ 1 天；stale ≤ 7 天 | 設定 → 本地數據 → 緩存 |
| metadata | 前端 `localStorage["hpp.metadataCache.v1"]` | 2 MiB | 同上，前端同步清除 |
| 圖片 | `cache/images/<prefix>/<hash>.img` | 256 MiB；單張 ≤ 4 MiB；30 天 | 同上 |
| storage | 插件自己的持久儲存 | 5 MiB / 插件 | 移除插件或插件自行清；不隨「刪除緩存」清除 |

HTTP cache 已持久化，關閉程式後重開仍可命中。圖片 cache 以 provider revision + URL + headers + transforms 為 key，同 key 使用 singleflight；切換卡片 session 不會取消共享下載。

清除快取不會刪除收藏、觀看記錄、登入或設定。插件不應把「刪除緩存」當成「刪除業務資料」。

## 8. hg.storage 與身份狀態

```ts
hg.storage.get<T>(key): Promise<T | undefined>;
hg.storage.set(key, value, { ttlSec? }): Promise<void>;
hg.storage.delete(key): Promise<void>;
hg.storage.keys(prefix?): Promise<string[]>;
hg.storage.clear(): Promise<void>;
```

- 5 MiB / 插件；單值 ≤ 256 KiB；key ≤ 256 bytes。
- 明文保存在 app 內部資料目錄；不要存不必要的敏感資料。
- `set` 返回即已原子持久化，插件卸載不會遺失。
- 過期資料由 `ttlSec` 管理，適合可重建快取。
- 帳號 token、裝置隨機 ID、上游分類快取都應放這裡。
- 同 key 的讀後寫不是交易；並發更新要自行協調。
- 可重建快取的 loader 失敗時應拋錯，不要把 `null` 當成功結果寫入；否則 TTL 內會持續回傳失敗。既有裝置若已有 `null` 快取，讀到無效值時應立即清除並重試。

範例：

```js
async function getDeviceId(hg) {
  const existing = await hg.storage.get("device:id");
  if (existing) return existing;
  const id = hg.crypto.randomUUID();
  await hg.storage.set("device:id", id);
  return id;
}
```

## 9. 圖片與 transform

圖片可以是字串 URL，或帶 headers / transform 的 ImageRef：

```js
{
  cover: {
    url: "https://example.com/cover/123.jpg",
    headers: { Referer: "https://example.com/" },
    transform: { type: "plugin", name: "demo-cover", state: { version: 1 } }
  }
}
```

`transformResource`：

```ts
transformResource?({
  kind: "image" | "playlist" | "segment" | "key";
  name: string;
  state?: Json;
  url: string;
  contentType?: string;
  data: Uint8Array;
}, ctx): { data: Uint8Array; contentType?: string };
```

筆盒 v0.6.8 的教訓：大封面不要整份複製、UTF-8 解碼、regex 後再 base64。正確做法是只處理 header 區段，再用固定大小 chunk 轉 ASCII：

```js
function bytesToAscii(bytes) {
  const chunks = [];
  for (let i = 0; i < bytes.length; i += 8192) {
    chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)));
  }
  return chunks.join("");
}
```

`transformResource` 是熱路徑，保持純計算、不聯網。普通 MP4 由宿主處理 Range；HLS 子資源繼承資源提供者。

## 10. 登入、Cookie 與網頁登入

```ts
auth: {
  getMethods({}, ctx): { methods: AuthMethod[]; registerUrl?: string };
  submit({ methodId, values }, ctx): { status: "ok"; user: UserProfile }
    | { status: "next"; form: Form };
  getProfile({}, ctx): UserProfile | null;
  logout({}, ctx): void;
}
```

- Cookie 罐按插件隔離並持久保存；切換線路不會自動清空。
- `hg.http.fetch` 預設 `credentials: "include"`，自動保存與附加 Cookie。
- `credentials: "omit"` 不送也不存 Cookie，同時該站 `Set-Cookie` 對插件隱藏。
- 網頁登入只在 `auth.submit` 內可開；標準 `doneWhen` 至少給 URL 或 Cookie 條件。
- 目前 0.0.13 的 Android 另有私有擴充：`doneWhen.localStorageKey` 與回傳 `result.localStorage`，青空插件依此取得 Bearer token。Windows 的 `windows_login.rs` 仍回傳空 localStorage map，上游 protocol 文件也尚未記載這個擴充。跨平台插件不可把 localStorage 當成唯一登入憑據；使用前要以實測結果宣告支援邊界。
- `logout` 即使上游失敗也必須清本地登入態。

## 11. 錯誤碼

```js
throw new hg.PluginError("NOT_FOUND", "內容不存在");
throw new hg.PluginError("RATE_LIMITED", "請求過於頻繁", { retryAfterSec: 30 });
throw new hg.PluginError("UPSTREAM_CHANGED", "上游結構已變更，插件需要更新");
```

| 錯誤碼 | 用法 |
| --- | --- |
| `AUTH_REQUIRED` | 需要登入 |
| `AUTH_INVALID` | 帳號密碼或驗證碼錯誤 |
| `AUTH_EXPIRED` | 會話過期 |
| `NOT_FOUND` | 內容不存在 |
| `CONTENT_LOCKED` | 內容存在但不可播放 |
| `RATE_LIMITED` | 限流，附 `retryAfterSec` |
| `UPSTREAM_ERROR` | 5xx、上游業務失敗，可重試 |
| `UPSTREAM_CHANGED` | 回應成功但結構變了，重試無用 |
| `INTERACTION_REQUIRED` | 需要使用者完成驗證 |
| `NETWORK` | DNS / 連線 / TLS |
| `TIMEOUT` | 超過預算 |
| `CANCELLED` | 呼叫取消 |
| `INVALID_ARGUMENT` | 參數錯誤 |
| `STORAGE_FULL` | storage 配額不足 |
| `UNSUPPORTED` | 能力或組合不支援 |
| `INTERNAL` | 插件缺陷 |

普通 `Error` 或字串會被宿主視為 `INTERNAL`。使用者訊息要短、可讀、使用界面語言；診斷細節放 `details` 或日誌。

## 12. 效能清單

開發時逐項檢查：

- 首頁分類是否一次請求過多？分類預覽只需 5 項。
- 是否對同一個匿名 GET 漏掉 `credentials: "omit"` 與 `cache`？
- 是否把帶 token / Cookie 的私人資料誤加入 HTTP cache？
- 詳情與播放是否重打同一個慢 API？可在 60 秒內快取，但 `refresh` 必須繞過。
- 是否把整個大封面做多次 base64 / UTF-8 轉換？
- 分頁游標是否依賴記憶體？
- 是否用 `Promise.all` 同時打幾百個上游請求？
- 搜尋結果是否提供穩定的 id、title、year、type？
- 播放是否如實回報 `expiresAt`？
- 是否把 `ctx.signal` 透傳給每一個 HTTP 請求？

## 13. 測試

### 13.1 單元測試

用假 `hg` 直接呼叫工廠與能力方法，不需要啟動宿主：

```js
import test from "node:test";
import assert from "node:assert/strict";
import plugin, { meta } from "../examples/demo-source.js";

test("metadata", () => {
  assert.equal(meta.protocol, 1);
  assert.equal(meta.id, "demo.source");
});
```

本倉庫指令：

```powershell
npm test
npm run check
npm run build
npm run test:quickjs
```

`check-plugin.mjs` 會驗證檔案大小、禁止 import、export 形狀、meta 與 manifest 一致性。

### 13.2 真實宿主

使用 patched `dev_host.exe` 驗證：

1. 工廠能載入，能力通過校驗。
2. 列表、詳情、搜尋回傳可傳遞值。
3. 同 key 圖片第二次請求命中 cache。
4. 取消一個 waiter 不影響其他 waiter。
5. 清除 cache 後，下一次重新取得資料。
6. `refresh` 不回舊播放地址。

`dev_host` 仍不等同 Android 真機。播放、WebView 登入、背景恢復與大型 transform 必須在裝置驗收。

### 13.3 上游與真機分開記錄

報告中明確區分：

- mock 單元測試
- QuickJS / dev_host 整合
- 真實上游 HTTP 與播放串流
- Android 真機安裝與操作

不要把「curl 200」寫成「播放通過」，也不要把「dev_host 通過」寫成「真機通過」。

## 14. 打包與分發

本倉庫的 `scripts/build.mjs`：

1. 讀 `src/catalog.json`。
2. 逐源讀取 `src/**/*.js`。
3. 移除共用 helper import，內嵌 prelude / vendor signer。
4. 輸出 `dist/<dist>`。
5. 產生 `dist/manifest.json`。

新增一支源時：

1. 在 `src/<group>/<name>.js` 建立單檔插件。
2. 在 `src/catalog.json` 加 `id / name / file / dist`。
3. 在 `tests/` 加契約與行為測試。
4. 跑 `npm test && npm run check && npm run build`。
5. 回讀 `dist` 中的版本號與 export，不要只看工作樹。

分發限制：

- `manifest.json` ≤ 1 MiB、最多 500 條。
- 單支 JS ≤ 2 MiB。
- manifest 的相對路徑以列表所在目錄為基準。
- Android 透過「選擇列表所在目錄」匯入。
- manifest 與 JS 的 `meta.id/version` 不一致只會讓該條失敗。

## 15. AVToday 404 案例

AVToday 0.6.9 的問題不是網站壞掉，而是插件把作品頁當成播放頁：

```text
錯誤：/video/12345.html → 直接當成媒體地址
正確：/video/12345.html → 取 player?s=... → m3u8_url / video_link
```

修正原則：

1. 作品 ID 去掉 `.html`。
2. 進入真正的 `/player?s=...`。
3. 解析單引號或雙引號內的 `m3u8_url`、`video_link`。
4. 優先非空 MP4 `progressive`，否則 HLS。
5. Referer 使用播放頁 URL，不要留尾斜線。
6. 空 HLS 不可回傳；沒有可用位址時回 `CONTENT_LOCKED` 或 `UPSTREAM_CHANGED`。

完整案例見 [`FIXES-v069.md`](FIXES-v069.md)。

## 16. 發布前驗收清單

- [ ] `meta.id` 穩定，`version` 已更新。
- [ ] 單檔 ≤ 2 MiB，無外部 import。
- [ ] 只 export `meta` 與 `default`。
- [ ] 所有能力方法都是 `(params, ctx)`。
- [ ] 所有 HTTP 都透傳 `ctx.signal`。
- [ ] 匿名 GET 正確使用 `credentials: "omit"` + `cache`。
- [ ] 私人 GET、POST 不進 HTTP cache。
- [ ] 分頁游標可跨重載。
- [ ] `refresh` 重新解析，不回舊地址。
- [ ] 錯誤碼可預期，不用普通 Error 代替。
- [ ] 大型 transform 沒有整份重複複製。
- [ ] 單元測試、QuickJS、dev_host、真上游與裝置結果分開記錄。
- [ ] 回讀 `dist` 與 ZIP entry，確認版本和文件同步。

## 17. 目前版本差異與平台限制

本手冊記錄的是目前工作樹，不是上游文件的口徑。以下差異在開發時要特別注意：

1. **同步執行片段上限是 12 秒，不是上游文件寫的 1 秒。** 一般呼叫的兩次讓出之間允許 12 秒；`dispose` 通知仍是 1 秒。中斷後 runtime 會重建，真正超時仍以各方法的總預算為準。
2. **網頁登入 localStorage 擴充只在 Android 完整可用。** Android 支援 `doneWhen.localStorageKey` 並回傳 `localStorage`；Windows native login 回傳空 map。青空插件目前使用這個擴充，因此 Windows 不可視為已完整驗證。
3. **`hg.env.app.version` 目前固定回傳 `0.0.1`。** `prelude.js` 的 `configEnv()` 尚未帶入 package / Tauri 的實際版本。插件不可用 `app.version` 判斷是否具備 0.0.13 的快取能力；需要時以功能探測與實測為準。
4. **CENC 已有程式實作，但上游文件契約不完整。** `hg.env.features` 會包含 `cenc`，Stream 可使用 `decryption`；詳細限制見下文。
5. **上游文件的支援狀態落後。** 例如仍標 0.0.6，且未描述本倉庫的 CENC、圖片 singleflight、持久 HTTP cache 與分類預覽。
6. **私有擴充要保守使用。** `localStorageKey`、CENC decryption 等不是所有平台都有等價實作；插件應宣告需求、偵測能力並提供可理解錯誤。

## 18. 參考資料

- 上游開發文件：<https://github.com/Minireel/HGhub/tree/main/docs/developers>
- 上游 Quickstart：<https://github.com/Minireel/HGhub/blob/main/docs/developers/quickstart.md>
- 上游 Host API：<https://github.com/Minireel/HGhub/blob/main/docs/developers/host-api.md>
- 上游測試：<https://github.com/Minireel/HGhub/blob/main/docs/developers/testing.md>
- 上游分發：<https://github.com/Minireel/HGhub/blob/main/docs/developers/distribution.md>
- 本倉庫 42 源實作：[`src/catalog.json`](src/catalog.json)
