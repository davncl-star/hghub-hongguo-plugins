# FIXES：宿主圖片快取與首頁載入（HGhub host 0.0.8 → 0.0.11）

日期：2026-12-05
適用：HGhub host APK（`com.hghub.player`）；插件集仍為 v0.6.7，未變動。

## 問題

1. 縮圖每次來回滾動都重新下載。
2. 停留在首頁會出現「N 個片源暫不可用」，點進分類才恢復；首頁載入期間大量片源報逾時。

## 量測（mi8，Android，adb）

- v0.0.7：首頁同時載入 42 個片源，錯誤 23 筆。
- v0.0.8（首頁 5 併發 + 圖片磁碟快取）：錯誤 9–10 筆。
- v0.0.10（失敗重試一次 + slice 中斷 1s→5s）：錯誤 7 筆，逾時由 4 筆降到 1 筆。
- v0.0.11（slice 5s→12s）：首頁穩定後錯誤 3 筆，逾時 0 筆。

## 根因（有出處）

- 插件呼叫逾時不是上游慢。hpp 引擎以 1 秒為 slice 執行 JS，單一 job 超過 1 秒就被中斷，錯誤以 `TIMEOUT` 回報，`details.engine` 帶 `Exception { message: Some("interrupted") }`。
- 實機以 CDP 直接呼叫可重現：禁果短劇 `listMs=5708`、皮果 `1103`、Pornhub `3059`，全部 `interrupted`；同一插件單獨呼叫 `catalog.getCategories` 只要 14–549ms，證明不是網路。
- 42 個片源同時載入時，行動裝置的 QuickJS 解析 20 筆列表就會超過 1 秒，於是成批誤報逾時。

## 修正（host 端）

1. **圖片磁碟快取**（`src-tauri/crates/hpp/src/media.rs`）：`kind == "image"` 且非 HEAD 的資源，以 `sha256(provider/url/headers/transforms)` 為 key 落盤 `<app根>/hpp/cache/images/<前2字>/<key>.img` 與 `.ct`；上限 4 MiB/檔、256 MiB 總量、30 天 TTL，每 64 次寫入清一次到 3/4 預算；命中直接回 `cache-control: public, max-age=86400, immutable`。
2. **圖片併發**（`media.rs`）：`IMAGE_TRANSFERS` 2 → 6，避免縮圖排隊拖慢首屏。
3. **首頁併發池**（`src/plugins/ImmersiveHome.tsx`）：`Promise.all` 全量 fan-out 改為 5 個 worker 輪詢佇列。
4. **失敗重試一次**（`ImmersiveHome.tsx`）：單次失敗自動重試（250ms 後），仍失敗才記入橫幅。
5. **slice 中斷 1s → 12s**（`src-tauri/crates/hpp/src/runtime.rs` 的 interrupt handler）：單一 JS job 允許 12 秒；呼叫預算（read 15s）照舊，因此不會無限等待。
6. **錯誤橫幅**（`ImmersiveHome.tsx` + `shell.css`）：改為較淡、字級更小，15 秒無新錯誤後自動收起；新錯誤出現會重新顯示。

## 驗證

- 縮圖快取：滾動前後 `hpp/cache/images` 的 `.img` 數量不變（37 → 37），分類頁封面立即顯示；重啟 App 後仍命中。
- 首頁：v0.0.11 冷啟動 14 秒時「3 個片源暫不可用」，逾時 0 筆；載入結束後橫幅自動消失（CDP 查 `.hpp-home-errors` 回 `no-block`）。
- 剩餘錯誤皆為上游本身：絕對影視（第三方廣告驗證 302）、小紅影視（302 非 JSON）、發果（目錄格式無效）、Hanime1（HTTP 403），以及載入期偶發的劇果／MissAV（單獨呼叫成功）。

## 尚未處理

- 劇果／MissAV 在首頁偶發失敗（單獨呼叫正常），要清零需在插件端對分類逐一容錯。
- 絕對影視、小紅影視、發果、Hanime1 屬上游變更，需另案修插件。
