# v0.6.10 筆盒分類失敗快取修正

日期：2026-12-05  
外掛版本：v0.6.10  
宿主版本：HGhub 0.0.13（無需升級）

## 問題

Y700 的筆盒顯示「笔盒標籤分類讀取失敗」，MI 8 正常。兩機插件程式碼與版本完全相同，問題位於 Y700 的持久化分類快取。

## 原因

`src/_shared/cache.js` 的 `get()` 在 TTL 內直接回傳快取值，包含 `null`；loader 回傳 `null` 也會寫入 storage。舊版筆盒在 `/configs` 與 `/vod/latest` 都失敗時回傳 `null`，於是把失敗結果快取 30 分鐘。

Y700 實機 storage：

```json
{"guoapp.beabox.categories.tags":{"at":1796472286700,"v":null}}
```

因此後續呼叫不連上游，立即失敗。只移除該 storage key 並重啟後，`/api/configs` 986ms／HTTP 200 回 37 個標籤，首頁三個 `/vod/search` 全成功，分類恢復。

## 修正

- 分類 loader 在兩種來源都失敗時直接拋 `UPSTREAM_ERROR`，不再回傳 `null`。
- 失敗不寫入分類快取；下一次呼叫會重新連上游。
- 遇到舊版已寫入的 `null`／空陣列，立即 `invalidate('tags')` 後重試，不必等 TTL 或手動清緩存。
- 修正僅限筆盒 `getCategories()`，不改變共用快取 helper 語義。

## 驗證

- 新增回歸：舊 `null` 快取立即清除並重試；載入失敗不寫入 `null`，恢復後能重新取得分類。
- `node --test tests/guoapp6.test.mjs`：22/22 pass；全套 `npm test` 104/104 pass。
- `npm run check`：42/42 contract passed，exit 0。
- 實機同步：MI 8（62e1d64c）與 Y700（HA2JDK5C）各 42 個插件、版本全為 0.6.10，兩機 `hpp/index.json` 回讀同為 51289 bytes、SHA256 `1000adc0b16ec9bf15be1042b9035f0f9beff27505e5bce37a930461cbc6d571`。
- Y700 舊插件組先備份再刪除重建：`.out/y700-compare/y700-hpp-before-v0610.tar`（4,583,424 bytes，120 entries）。
- 實機分類：MI 8 與 Y700 筆盒儲存的分類快取各 38 筆、`v` 為陣列而非 `null`，`at` 分別 2026-12-05T13:07:17.607Z（21:07 本地）與 2026-12-05T12:35:32.184Z（20:35 本地）。
- 畫面：Y700 切到筆盒後「全部／黑絲／戶外／白虎」等分區有內容，不再顯示「筆盒標籤分類讀取失敗」。

## 證據

- `.out/y700-compare/beabox-storage-before-clear.json`
- `.out/y700-compare/beabox-storage-after-clear2.json`
- `.out/y700-compare/y700-screen2.png`
- `.out/y700-compare/y700-v0610-beabox-loaded.png`（修復後分類有內容）
- `.out/y700-compare/mi8-index-v0610-installed.json`、`.out/y700-compare/y700-index-v0610-installed.json`（兩機回讀索引）
- `.out/y700-compare/mi8-beabox-storage.json`、`.out/y700-compare/y700-beabox-storage.json`（兩機分類快取）
