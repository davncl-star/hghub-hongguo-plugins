# FIXES v0.6.18（2026-12-09）

使用者回報：Hanime1 顯示 403、劇果顯示分類錯誤。兩者都在真上游重現並修正。

## 1. Hanime1（zhenguojian.hanime）

- 重現：`https://hanime1.me/` 與 `https://hanime1.com/` 對 Chrome、Android、iPhone、curl 四種 UA 全回 HTTP 403（Cloudflare `Attention Required!` 頁，約 5661 bytes），不是 selector 問題。
- 可用鏡像：`https://hanimeone.me/` 回 200，標題同為「Hanime1.me - H動漫/裏番/線上看」，首頁 144 張 `.video-item-container`、13 個 `a.nav-item`，與原模板一致。
- 修改 `src/coder98/hanime.js`：
  - `SITE` 改為 `https://hanimeone.me`；`mirrorUrl()` 把 hanime1.me／hanime1.com／www／hanimeone.me 全部歸一，`origin()` 與 `absUrl()` 都套用（分類 id、詳情 URL、封面都走同一規則）。
  - `parseCards()` 新增搜尋頁模板備援：搜尋／分類頁不是 `.video-item-container`，而是 `<a href="/watch?v=…">` 內含 `.home-rows-videos-title` 與 `img`；以 `doc.select('a')` 過濾 watch 連結、按 id 去重。
  - `resolvePlayback()`：鏡像播放頁是 plyr 的 `<source src="…mp4" size="720">`（含 480p／1080p），改為解析所有 source 取最大 size，保留舊 `contentUrl` 作為備援。
- 證據（2026-12-09）：dev_host 實測 cats=10，list 41 項，detail 成功，playback 回 progressive mp4；搜尋頁 `/search?genre=泡麵番` 回 41 個 watch 連結。
- 回歸測試：`tests/coder98-fix.test.mjs` 的 hanime 案例改斷言鏡像 `https://hanimeone.me/`，並新增「搜尋頁模板解析並去重」案例。

## 2. 劇果（zhenguojian.huangju）

- 重現：`https://api.huangju.net/categories`（訪客 token）回 200 陣列共 **438 筆**（成人、都市、青春…，多數是逐劇的分類）。舊版 `loadCategories()` 有 `rows.length > 300` 的守衛，超過即丟 `UPSTREAM_CHANGED`「劇果分類資料格式無效」，使用者看到的就是分類錯誤。
- 修改：上限放寬到 5000（只防失控回應，不是 UI 容量）；其餘逐筆驗證（slug 合法、名稱長度、重複）保留。
- 證據：dev_host 實測 home sections=3、分類載入成功；catalog.list 20 項、detail 2 集、playback 回 HLS 並帶 CloudFront 媒體憑證；Node 端 getCategories 回 439 項（@new + 438）。

## 驗證

- `node --test tests/*.test.mjs`：105/105 pass。
- `node scripts/check-plugin.mjs`：40/40 contract passed。
- 真上游探測腳本：`.out/probe-devhost-1209.mjs`（dev_host RPC）、`.out/probe-huangju-cats.mjs`。
