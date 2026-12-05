# v0.6.5 修復與驗證：插件側 host HTTP cache

日期：2026-12-05。動機：使用者回報 v0.6.4「快取效果未有改善，舊有加載的縮圖和影片列表，在返回時仍然要重新下載，速度沒有改善。」

## 根因分層

v0.6.4 的 `src/_shared/cache.js` 只在插件 storage 層，無法讓 host 的 HTTP cache 命中。host 契約（`04-host-api.md` §fetch cache）要求：

- `method === 'GET'`
- `credentials: 'omit'`（不可帶 Cookie／Authorization）
- `cache: { ttlSec, staleIfErrorSec }`，ttlSec ≤ 86400、stale ≤ 604800
- 只快取 2xx，成功回 `fromCache` 布林

ImageRef 走 host media session，host cache 120 秒且 session 隔離，release() 後移除 session。本輪先做插件側（第 1 步），宿主／前端 session 重用（第 2 步）待跨倉庫授權。

## 改動

- 全部 41 個匿名只讀 GET 補 `credentials: 'omit', cache: { ttlSec: 300, staleIfErrorSec: 86400 }`：
  - 39 個純匿名 GET 直接在物件尾端插入。
  - hongguo webText() 與 fallback 的單行 fetch 補上。
  - beabox `fetchRaw` 為 GET/POST 共用封裝，改以 `const verb = method || 'GET'; const isAnonymousGet = verb === 'GET' && !body;` 條件展開 `...(isAnonymousGet ? { credentials: 'omit', cache: ... } : {})`。
- 4 個帶 token／cookie 的 GET、15 個 POST 不添加 cache，避免破壞鉴權或命中快取例外。
- 6 個動態 method 封裝（hongguo webText/fallback、fanguo、guanguo、maoguo、heguo、jinguoduanju、yeguo）以條件展開：只在实际為匿名 GET 時才帶 cache。
- 全部 42 源 + src/catalog.json 升 0.6.5；README/SOURCES/TROUBLESHOOTING 與 build.mjs 文件清單同步。

## 驗證

- `node --check`：43 個 src JS 全過。
- `node --test tests/*.test.mjs`：91/91 pass。
- `node scripts/check-plugin.mjs`：42/42 contract passed。
- 41 個匿名只讀 GET（含條件展開）覆蓋：源碼 39 個插件含 cache 參數；beabox／fanguo／guanguo／maoguo／heguo／jinguoduanju／yeguo 為條件展開。
- ZIP：以交付時回報為準（README 本身進 ZIP，寫死自身 hash 會自我失效）。

## 限制

- 本輪只讓 host HTTP cache 生效；前端返回時重建 media session 的問題仍需第 2 步（宿主／前端）處理。
- beabox 加密封面 transformResource 未動。
