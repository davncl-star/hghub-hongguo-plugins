# FIXES-v061.md — v0.6.1 修正記錄

更新日期：2026-12-04 20:30（Asia/Shanghai）

## 本輪修正

1. 筆盒（beabox）首頁分類仍讀不到：根因是上游 `/api/vod/latest` 回 gzip 二進位，`fetchRaw` 以 `responseType:text` 收取後 `JSON.parse` 失敗，分類 fallback 取不到標籤。修正：`fetchRaw` 改 `arrayBuffer`，加 `Accept-Encoding: identity`，對 gzip magic `1f 8b` 用 `hg.codec.gunzip` 解壓；`tagList()` 補 `vodClass` 為陣列的解析。證據：`curl https://bh4066.top/api/vod/latest?...` 無 Accept-Encoding 回 `1f 8b`；解壓 AES 解密得 `total=388110`、40 個 `home_tags`；官方 guoapp beabox 模組只有單一 `categories()`，首頁與分類頁共用。
2. 花果（huaguo）Xcdn PoW 測試修復：`passXcdnChallenge` 的 `/api/init` 在以 `responseType:json` 請求時，host 可能回字串包裹的 JSON；改成 `typeof init.data === "string" ? JSON.parse(...) : object(...)`。證據：除錯顯示 `init.data` 為字串包裹的 JSON，`object()` 取不到 challenge 造成 PoW 提前 return false。
3. 全源版本統一升 0.6.1（42 源 + catalog.json）；新增 gzip 分類回歸測試。

## 驗證

- `node --test tests/*.test.mjs`：80/80 pass
- 真上游佐證：curl + Python cryptography 解密；官方 guoapp beabox 模組原始碼比對

## 未 push

v0.5.0 commit 628a29dd79ab70730012dbc522e3d87f240ea3fc、v0.6.0、v0.6.1 皆等待明確授權。
