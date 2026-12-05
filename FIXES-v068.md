# v0.6.8 筆盒縮圖、詳情與快取修正

日期：2026-12-05  
外掛版本：v0.6.8  
宿主版本：HGhub 0.0.12

## 問題

1. 首頁部分縮圖未載入，顯示「插件調用超時」。
2. 點進同樣的影片，詳情頁仍顯示「插件調用超時」。
3. 切換其他站源再回到筆盒，縮圖重新下載。

## 實機證據（MI 8，HGhub 0.0.11）

- 首屏一次 `assets.prepare` 60 張封面：51 成功、9 失敗；5 張約 6.5 秒、4 張約 15 秒。9 張併發重試仍有 5 張約 12.14 秒回 502，逐張重試後 4 張恢復，屬於 transient／併發失敗。
- `beabox:oPK1wa` 的封面原始體 3,432,843 bytes；同一 URL 用裝置 curl 0.348444 秒取得，離線 XOR 前 4096 bytes 後可解出 2,574,614 bytes JPEG。單獨重試仍回 502「插件调用超时」。
- 當次 9 個 `media.getDetail` 全部成功（523–1300ms），沒有重現獨立詳情缺陷；因此詳情修正以「避免重複請求」為主，不宣稱當時已證實單一詳情端點故障。
- 切源前後磁碟快取 46/60 hit → 59/60 hit；既有 46 張未被淘汰或重下，唯一缺項仍是上述大封面。證明跨 session 磁碟快取本身已存在，問題集中在轉換失敗與在飛下載被取消。

## 外掛修正

- `transformResource` 不再把整份大封面解碼成 UTF-8。只 XOR 前 4096 bytes，從已解密前綴取得 data URI 標頭，base64 本體分 8192 bytes 轉 ASCII 後解碼。
- 修正前 4096 bytes 的拼接：真实上游 XOR 範圍包含 data URI 前綴與鄰近 base64 內容，不能只 XOR 標頭後直接使用原始 body。
- `home.getSections` 使用 `Promise.allSettled`；單一標籤失敗時保留成功分區，全部失敗才向外拋錯。
- 詳情增加 60 秒、128 筆記憶體快取，讓 `media.getDetail` 與播放解析共用同一份 detail。
- beabox timeout 設為 `read:25`、`playback:25`、`transform:10`。

## 宿主修正

- 圖片快取增加 singleflight。同一個 provider／URL／headers／transforms 只允許一個上游下載與 transform。
- 共享下載使用 detached session，卡片 release 只讓該卡片立即返回 cancelled，不取消背景下載；完成後寫入 30 天磁碟快取。
- 等待端改用 Tokio `watch` channel，避免 `OnceCell::get_or_init(|| pending())` 在釋放場景下不喚醒等待者。
- runtime timeout 錯誤補充 `method`、`phase`、`elapsedMs`，保留排隊與執行階段的診斷能力。

## 驗證

- 插件 unit tests：93/93 pass。
- 插件合約檢查：42/42 pass。
- 真上游封面回歸：第二張併發請求共用同一次下載；解除第一張卡片後背景下載仍完成並落盤。
- 暖快取：24ms 回傳 193,956 bytes JPEG；快取目錄新增 `.img` 與 `.ct` 兩個檔案。
- 宿主 Rust：`cargo check` 通過；`cargo test --manifest-path crates/hpp/Cargo.toml --lib` 33/34 通過，唯一失敗為既有生命周期測試 `healthy_runtime_disposes_once_with_no_io_and_failed_hook_does_not_block_stop`（舊插件尚未停止），未假報全過。

## 交付

- 外掛包：`hghub-hongguo-0.6.8.zip`（534272 bytes，74 entries）
  - SHA256 以交付時回報為準（文件本身包含於 ZIP，避免自我失效）
- 宿主補丁：`host-patch/hghub-image-singleflight.patch`
  - SHA256：`36870FAE5F580762E384F95C28A89F6DDA1CEFF74BA80FE7974EAC73353D6AC6`
- Android APK：`android/HGhub-image-singleflight-arm64-debug.apk`（0.0.12／versionCode 12，241518696 bytes）
  - SHA256：`4D252B394076E3C3EE449E45D6EE4B63EDA81331D2B30537C05A2BFE23AEC65E`
