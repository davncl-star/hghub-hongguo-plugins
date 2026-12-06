# FIXES v0.6.15（2026-12-06）

依使用者指示移除小紅影視（`zhenguojian.xiaohys`），站源 41 → 40。

## 移除原因

v0.6.14 已查清：該站對非瀏覽器請求全站啟用 JS 挑戰與廣告閘門。

- 首頁只回 477 bytes 的 `Loading...` 頁，內含 `window.location.replace('?ch=1&js=<HS256 JWT>')`。
- 跟隨該網址會 302 到廣告站（`backtorr.com` → `click-v4.junimedclk.com`），回應 body 0 bytes。
- 只帶 `sid` cookie 無法放行，API 仍 302 到 `survey-twist.com`；重試後全站 429。
- 上游沒有替代 API，CoderL98 上游倉庫也無新邏輯。

結論：純 HTTP 客戶端無法通過閘門，硬繞等於幫它刷廣告。保留插件只會讓使用者每次點選都看到錯誤，故移除。

## 變更

- 刪除 `src/coder98/xiaohys.js`、`dist/xiaohys.js`。
- `src/catalog.json` 移除 `zhenguojian.xiaohys`（41 → 40）。
- `scripts/import-coder98.mjs` 移除 `xiaohys` 映射。
- 文件同步：`README.md`（40 源、版本紀錄）、`SOURCES.md`（清單與受限表）、`TROUBLESHOOTING.md`（受限清單）。
- 重建 `dist/manifest.json`：40 個插件。

## 驗證

- `node --test tests/*.test.mjs`
- `node scripts/check-plugin.mjs`：40/40
- `dist/manifest.json` 不含 xiaohys
- 裝置 `hpp/zhenguojian.xiaohys` 與 index 條目同步移除

## 目前受限（如實記錄）

qingkong DNS 抖動、anfuns 廣告跳轉、aowu/hjkk/tiantian DNS、duanjutt 空列表、saohuo 522、yeguo 404、huaguo 不穩定、maoguo 代理 Timeout。絕對影視（v0.6.14）、小紅影視（v0.6.15）已依指示移除。
