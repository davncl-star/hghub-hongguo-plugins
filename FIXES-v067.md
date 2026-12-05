# FIXES v0.6.7：筆盒（beabox）診斷日誌

適用版本：42 源插件集 v0.6.7
範圍：`src/guoapp/beabox.js` 的觀測層；不改請求語意、不改上游路由。

## 為什麼要加

v0.6.6 已把 `fetchRaw` 改成「匿名 GET 才帶 `cache`，POST 恢復 `body`」，本機 dev_host 與 unit test 都過，但使用者在 neo 7 實機切換到筆盒時仍看到「連續故障，已停止」。宿主端熔斷條件在 `hpp/src/runtime.rs:594-605`：`engine.pump()` 失敗或 `engine.interrupted` 就 `failures += 1`，連續 3 次直接回 `PluginError::internal`，成功呼叫在 `runtime.rs:638` 才重置。宿主的 plugin 日誌只是記憶體 ring buffer（`native/logs.rs`，2000 筆、單筆 2048 bytes、每分鐘 240 筆上限），app 重啟即消失，且 WebView 的錯誤 toast 只給一句話。

所以在插件內自己記一份可拉取的日誌，是唯一能在事後定位「哪一個呼叫、什麼錯誤、耗時多少」的辦法。

## 加了什麼

- 設定項 `diag`（switch，預設開）：插件中心 → 筆盒 → 設定可關閉。關閉後 `record()` 直接跳過，不寫 storage。
- 診斷環形記錄，storage key `guoapp.beabox.diag`，最多 150 筆、TTL 7 天。每筆 `{ t, e, ...欄位 }`：
  - `boot`：版本、app、os、proto、media 能力。
  - `fetch` / `fetch.ok` / `fetch.err`：主機、方法、body 長度、HTTP 狀態、耗時、回應位元組數、是否命中宿主快取（`response.fromCache`）、錯誤碼與訊息。
  - `api.ok` / `api.fail`：上游路由、主機、耗時、回應鍵、錯誤碼。
  - `site.discover`、`catalog`、`cats.config`、`cats.fallback`：站點探測、列表參數（page / search|latest / keyword / rows / items / total）、分類來源。
  - `call` / `done` / `fail`：宿主入口（`catalog.list`、`catalog.getCategories`、`home.getSections`、`media.getDetail` 等），失敗時多記 `code`、`err` 與 `details` 前 240 字。
- URL 只記 `host + pathname`，丟掉 query，避免把 token 寫進日誌；值超過 300 字元截斷。
- 寫入以 Promise chain 序列化，避免並行覆寫；`set` 失敗吞掉，不影響播放。
- 入口失敗時同步輸出一行 `hg.log.warn`，內容含最近 5 筆診斷，方便在宿主日誌面板即時看到。

## 怎麼拉

app 私有目錄（需 `run-as`）：

```powershell
adb -s <serial> exec-out run-as com.hghub.player cat hpp/zhenguojian.beabox/storage.json > storage.json
```

檔案是 `{ "guoapp.beabox.diag": { "t": <到期秒>, "v": [ ... ] } }` 形式（HGhub storage 的 `{t,v}` 包裝）；`v` 就是記錄陣列。若只想看最近幾筆：

```powershell
adb -s <serial> exec-out run-as com.hghub.player cat hpp/zhenguojian.beabox/storage.json |
  node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const v=JSON.parse(s)['guoapp.beabox.diag'].v;console.log(v.slice(-15))})"
```

也可以只看宿主日誌面板（即時，重啟即清空）。

## 驗證

- `node --test tests/guoapp6.test.mjs`：19/19 pass，含新增案例——`/api/configs` 回 500、`/api/vod/latest` 回 AES envelope，斷言寫入 `boot`、`api.fail`（含 `HTTP 500`）、`call`、`cats.fallback`，且日誌不含 AES 金鑰。
- `node --test tests/*.test.mjs`：92/92 pass。
- `node scripts/check-plugin.mjs`：42/42 合約通過。
- 尚未在 neo 7 實機取得真實熔斷日誌；這是下一步，需使用者下次操作後拉 `storage.json` 回傳。

## 誠實邊界

- 這版只加觀測，沒有修掉熔斷本身。熔斷的真因（是哪個入口、哪個錯誤觸發 `pump` 失敗）目前沒有實機證據，不臆測。
- 宿主日誌不落盤，重啟即失；持久記錄只在插件 storage 內，受 256 KiB / 5 MiB 限制，150 筆 × 截斷 300 字元不會逼近上限。
- 若 storage 無法寫入（例如配額已滿），診斷只在記憶體與 `hg.log.warn` 可見，拉檔會是空的。
