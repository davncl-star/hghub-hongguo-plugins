# v0.6.3 修正記錄：筆盒列表完整性與速度

日期：2026-12-04  
對應需求：使用者回報筆盒列表能顯示，但對比小果影視 app 影片列表不完整，而且讀取緩慢。

實機驗收：2026-12-04，使用者於 neo 7 測試後確認未發現問題。

## 結論

舊版不是「筆盒沒有資料」，而是分類抓取方式與官方小果不同：

1. 舊版先取全域最新 20 筆，再於前端用 `tags.includes(category)` 過濾。大多數分類在最新頁本來就沒有內容，因此分類頁必然缺漏。
2. 舊版把官方 `home_tags` 截成 24 個；本次上游實際回 37 個，等於少了 13 個分類。
3. 舊版首頁三個分類依序請求，搭配 20 秒 timeout、retry 1 與每次請求讀寫 storage，放慢慢速網路下的首頁載入。

## 官方實作對照

官方模組：https://github.com/guoapp-modules/beabox/blob/main/main.js

- `categories()` 讀 `/configs?platformType=h5` 的 `home_tags`，上限 64。
- 分類頁把分類當 keyword，打 `/vod/search?keyword=<tag>&sort=latest&page=N&limit=20`。
- 每頁 20 筆、12 秒 timeout、20 MiB body 上限、不重試。
- 搜尋也走同一分頁函式，並以 Set 去重。

HGhub 是不同宿主，因此只對齊上游請求與分頁語義，沒有直接貼上官方 CommonJS 模組。

## 真上游量化

探測時間：2026-12-04  
站點：`https://bh4066.top`

- `/api/configs?platformType=h5`：37 個 `home_tags`。
- `/api/vod/latest?page=1&limit=20`：20 筆，`total=388134`，`totalPages=19407`。
- 37 個標籤中，32 個在最新 20 筆完全沒有匹配；其餘只有 1–3 筆。最新頁匹配數：最小 0、中位數 0、最大 3。
- 37 個標籤逐一改打 `/vod/search?keyword=<tag>&sort=latest&page=1&limit=20`：全部回 20 筆，且每頁都是 20 個唯一 ID。
- 多數分類 `totalPages=50`；「性虐调教」為 27。
- 單次 API 實測約 80–176 ms。

解密使用上游既有 AES-128-CBC 協定；僅量測資料結構與分頁，不把任何憑證寫入文件。

## 程式修改

檔案：`src/guoapp/beabox.js`

- `catalog(page, category, keyword, ctx)`：有分類或關鍵字時打 `/vod/search`，否則打 `/vod/latest`；不再用最新頁過濾分類。
- 每頁以 ID 去重，回傳上游真實 `total`。
- `getCategories`：上限 24 → 64；30 分快取；快取移入 plugin instance，避免不同 instance 互相污染。
- `home.getSections`：三個分類以 `Promise.all` 並行。
- `catalog.list` 與 `search.search`：支援可重放的 page/query 游標與真實 total。
- `fetchRaw`：timeout 20 秒 → 12 秒，retry 1 → 0，body 上限 8 MiB → 20 MiB，補 `Accept-Language`，Referer 對齊官方 `/home`。
- 站點 storage 讀取改為 promise 快取，解開 HGhub `{t,v}`／`{value}` 包裝；寫入失敗不再把已成功的上游回應判成失敗。
- 文字清洗：先移除 `<em>` 不插入空格，再清其他 HTML 與 entity；title 200、description 5000、tags 20。

## 測試

`node --test tests/*.test.mjs`：84/84 pass，exit 0。

新增回歸案例：

- 分類直接查 `/vod/search`，不會誤打 `/vod/latest`。
- 一頁保留完整結果、重複 ID 去掉、HTML entity 與 `<em>` 清洗正確。
- 搜尋游標可連續取頁。
- 37 個官方標籤全部保留，首頁三個分類確實並行。
- storage 包裝值可直接使用，storage 寫入失敗不破壞列表。
- host 自動解壓 gzip 後仍可取得 `vodClass` 陣列分類。

- `node scripts/check-plugin.mjs`：42/42 contract check passed，exit 0。
- dev_host 真宿主：38 個分類；「黑丝」第一頁 20 筆、第二頁 20 筆且 ID 不重疊；首頁三區各 20 筆。
- 同機對照 v0.6.2：25 個分類；「黑丝」第一頁 0 筆、第二頁 3 筆；首頁三區為 0／0／1 筆。
- 速度：v0.6.3 首頁實測 643 ms、v0.6.2 為 666 ms。此機差異不大；主要 latency 對策是三區並行、12 秒 timeout、不重試與站點／分類快取，避免慢速網路下被 20 秒重試放大。
- ZIP 回讀：163 entries；`dist/beabox.js` 與 `src/guoapp/beabox.js` 均含 v0.6.3 與 `/vod/search`；無 `saohuo`／`tiantian` stale 條目。SHA256 以交付時回報為準。
