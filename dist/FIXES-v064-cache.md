# v0.6.4 快取機制

日期：2026-12-04。範圍依使用者指定：helper + 既有 6 處重構 + SWR 背景更新 + 一般封面 ImageRef 穩定性。

## 檔案

- `src/_shared/cache.js`：新增 `createCache(hg, namespace, options)` 與 `stableImageRef(url, headers)`。
- `scripts/build.mjs`：單檔 bundle 內嵌 helper 原始碼，並移除來源檔的 `_shared/cache.js` import；若仍有殘留 ESM import 直接拋錯。
- `tests/cache.test.mjs`：新增 7 個 helper 單元測試（fresh、SWR、過期、storage 錯誤、invalidate、封面穩定、data URI／相對路徑）。

## createCache 契約

- storage 格式 `{ v, at }`，`ttlSec` 傳給 `hg.storage.set`。舊 `{ t, v }`／`{ value }` 包装值以 `at: 0` 相容讀取並直接使用，行為不改。
- `get(key, loader, { maxAgeMs, swrMs, ttlSec })`：新鮮直接回；過期但仍在 SWR 視窗時先回舊值、背景刷新，同 key 只有一個 inflight；超過 SWR 視窗才阻塞等待。
- `set` / `invalidate` / `invalidatePrefix` 皆 best-effort；storage.io 失敗時仍有記憶體快取。
- `options.now` 可注入時鐘，供測試驗證 SWR。

## 六處重構（行為不變）

| 檔案 | 舊快取 | namespace / key |
| --- | --- | --- |
| `src/hongguo.js` | playbackIdentity.v1 | `hongguo.identity.playbackIdentity` |
| `src/qingkong.js` | authToken.v1 | `qingkong.auth.token` |
| `src/coder98/xingya.js` | xingya-token | `xingya.token.jwt` |
| `src/guoapp/jinguoduanju.js` | base/token/device + listing (600s) | `guoapp.jinguoduanju.{base,token,device}` + `guoapp.jinguoduanju.listing.*` |
| `src/guoapp/ikanbot.js` | lines (600s) | `guoapp.ikanbot.lines.*` |
| `src/guoapp/beabox.js` | site + categories (30min) | SITE_KEY + `guoapp.beabox.categories.tags` |

jinguoduanju 的 key 前綴刻意沿用舊 storage key，確保既有 `{t,v}` 值仍被讀到（測試 `tests/guoapp6.test.mjs:341` 驗證）。

## 一般封面 ImageRef 穩定性

`stableImageRef` 移除 `t/_t/ts/_ts/timestamp/rand/random/nonce` 與 hash，保留其餘 query（可能是簽章或資源 ID），data URI 與相對路徑原樣回傳。套用在 4 個有集中 `cover()` helper 的來源：missav、ikanbot、heitao、jinguoduanju。不存二進位；加密封面（beabox `transformResource`）本輪不改，host 依 `09-media-transport.md` §4 快取變換結果。

## 驗證

- `node --test tests/*.test.mjs`：91/91 pass（原 84 + cache 7）。
- `node scripts/check-plugin.mjs`：42/42 contract passed。
- dynamic import `scripts/build.mjs` 重建 dist：42 檔 + manifest 0.6.4；回讀 `dist/beabox.js` 含 `function createCache`、無殘留 ESM import。
- `git diff --check`：無 whitespace 錯誤（LF→CRLF 僅 git 提示）。
- ZIP：`hghub-hongguo-0.6.4.zip`（SHA256 以交付時回報為準，README 本身也進 ZIP，寫死會自我失效）。Node 回讀 central directory 確認 manifest 42 個 0.6.4、`dist/beabox.js` 含 `function createCache` 與 `/vod/search`、`src/_shared/cache.js`、`FIXES-v064-cache.md` 皆在包內。
- ZIP：`hghub-hongguo-0.6.4.zip` 834179 bytes、SHA256 `FE1AAAE089997EAAC718D1754F6D4CB6AC39A25FF5C68972D5B15540E151FC05`、167 entries；Node 回讀 central directory 確認 manifest 42 個 0.6.4、`dist/beabox.js` 含 `function createCache` 與 `/vod/search`、`src/_shared/cache.js`、`FIXES-v064-cache.md` 皆在包內。
- Y700（HA2JDK5C / TB323FU / 1904x3040）：原本沒有 HGhub，先以 `android/HGhub-CENC-arm64-debug.apk` 安裝 app，再推 0.6.4 插件；install 回 43，`hpp/index.json` 42 個 0.6.4、0 個 0.6.3，beabox 插件含 `0.6.4` 與 `function createCache`，hpp 43 條目。實機截圖 `.out/y700-v064-live.png`：首頁「為你推薦 AGE動漫」、顯示「5 個片源暫不可用」、影片「人魚之森」正常播放且封面已顯示。