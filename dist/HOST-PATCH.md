# HGhub 宿主 patch（CENC 解密 + WebView 登入 + 排版）

Base commit: `9a2585edd21ed6117625d97894290d6c6558f2b5` (HGhub 0.0.6).
Patch SHA256: `297EAC9EEE40DEBE7319F09A8CAF7E357AA8ADD49F06BAB3AE97428DF056B725`（17 檔，384 insertions / 30 deletions）。
Cancel-fault patch SHA256: `B981C88CE6DEECE919A2513107E515041E9461CB0EC61EB77A1ECE44337CD1C7`（1 檔，18 insertions / 1 deletion）。
Image-singleflight patch SHA256: `36870FAE5F580762E384F95C28A89F6DDA1CEFF74BA80FE7974EAC73353D6AC6`（以 v0.0.11 的 `media.rs` 為基準）。

本插件集曾修改 HGhub host：原版不會啟用 `cenc`，青空 WebView 登入也需要把 `localStorage` token 透傳給插件。完整 patch 見 `host-patch/`，正式簽名的修改版 APK 見 GitHub Releases：https://github.com/davncl-star/hghub-hongguo-plugins/releases/tag/v0.0.13（`hghub-0.0.13-release.apk`）。

## 修改範圍

### 1. ClearKey CENC MP4 解密（紅果）

- `src-tauri/crates/hpp/src/media/cenc.rs`（新增，202 行）：解析 MP4 sample table，用每 sample 的 8/16 位元組 IV 做 AES-128-CTR 解密，並把 encryption signalling box 改為 `free`。
- `src-tauri/crates/hpp/src/media.rs`：新增 `MAX_CENC_RESOURCE` 128 MiB；CENC 資源跳過密文快取、走獨立 proxy 緩衝、解密後 `content_type = video/mp4`。
- `src-tauri/crates/hpp/src/model.rs`：`playback()` 接受 `decryption: { scheme: "cenc", key: "<32 hex>" }` 並驗證 key。
- `src-tauri/crates/hpp/src/manager.rs`：`meta.requires` 承認 `feature: cenc`。
- `src-tauri/crates/hpp/Cargo.toml`、`src-tauri/Cargo.lock`、`src-tauri/crates/hpp/Cargo.lock`：加入 `aes` / `cipher` 依賴。
- `src/plugins/protocol.ts`：`StreamBase.decryption?: { scheme: "cenc"; key: string }`。
- `src-tauri/crates/hpp/src/prelude.js`、`docs/plugin-protocol/09-media-transport.md` §4.1、`docs/developers/status.md`：feature 宣告與協定文件。

### 2. WebView 登入 localStorage 透傳（青空）

- `src-tauri/crates/hpp/src/web_login.rs`：`LoginConditions` 加 `local_storage_key: Option<String>`；`LoginCompletion` 加 `local_storage: BTreeMap<String, String>`；完成條件納入 `local_storage_key`。
- `src-tauri/crates/hpp/src/runtime.rs`：`webview.open` 回傳 `{ finalUrl, localStorage }`。
- `src-tauri/src/windows_login.rs`：Windows 完成時回傳空的 `local_storage`。
- `src-tauri/android/LoginWebViewActivity.kt`：用 `evaluateJavascript` 檢查完成鍵並抓取 `localStorage`（含 `sorani_auth_token` / `sorani_guest_key`），寫入 `hpp-login-$session.json` 後回到插件。

> 注意：Android 登入修改必須改 `src-tauri/android/LoginWebViewActivity.kt` 原始檔；改 `gen/android` 會被 Tauri build 覆蓋。

### 3. 首頁推薦分區排版

- `docs/plugin-protocol/05-content-model.md` §3.1：`layout: "row"` 在推薦分區每行最多 2 張卡片。
- `src/plugins/plugins.css`：對應樣式調整。

### 4. 取消請求不再計入熔斷（`hghub-cancel-fault.patch`）

`host-patch/hghub-cancel-fault.patch`（單檔 `src-tauri/crates/hpp/src/runtime.rs`，+18 / -1）：

- `runtime.rs:571-593` 的失敗分支原本無條件 `failures += 1`。前端切換片源／分頁會對所有 pending request 送 `cancel`，取消使引擎中斷（interrupt handler `:67-83`）→ `pump` 失敗 → 被當成插件故障；連續 3 次即「运行时连续故障，已停止」，整個插件停擺。
- 修法：失敗分支先判定 owner 呼叫是否已被呼叫方取消，取消則不累加 `failures`；真實例外與 1 秒 slice 超時照舊累計，3 次熔斷保留。
- 驗證：同一工具鏈編 baseline / patched 兩份 `dev_host.exe`，各跑 8 輪「6 併發 `catalog.list`，60 ms 後全部 cancel」。baseline 第 3 輪熔斷、健康檢查 `INTERNAL 运行时连续故障`；patched 8 輪全部 1 CANCELLED + 5 REBUILT、健康檢查 rows=20 total=388210、宿主錯誤日誌 0 筆。
- 詳細根因、證據與現場表現見 `FIXES-host-cancel-fault.md`。

## Apply

```powershell
git apply --check host-patch/hghub-cenc.patch
git apply host-patch/hghub-cenc.patch
git apply --check host-patch/hghub-cancel-fault.patch
git apply host-patch/hghub-cancel-fault.patch
git apply --check host-patch/hghub-image-singleflight.patch
git apply host-patch/hghub-image-singleflight.patch
cargo test --manifest-path src-tauri/crates/hpp/Cargo.toml --lib
cargo build --manifest-path src-tauri/crates/hpp/Cargo.toml --example dev_host
```

Android 請在一般 Tauri Android build 前套用完整 patch（含 `LoginWebViewActivity.kt`）。不需要伴隨伺服器或外部進程。

## Verified scope

- 以 `git apply --check` 在 base commit 的乾淨 worktree 驗證通過；目前修改中的 clone 以 `git apply --check --reverse` 驗證通過。
- 真實 Hongguo HEVC/AAC CENC MP4 由 Rust host 解密；FFprobe .report HEVC 1080x1920、AAC、158.104671 秒；FFmpeg 解碼前兩秒無錯誤。
- Host proxy 回傳正確 206 Range 與全檔 SHA256。
- Android ARM64 APK 以 NDK 28.2、Rust aarch64 target、workspace-local libclang wheel 建置通過。
- Android 實機（MI 8 / Android 10 / arm64-v8a）驗證真實 HEVC CENC 播放、切集、拖動、背景恢復；青空 WebView 登入與 token 保存亦於實機驗證。

## Host 端：圖片磁碟快取與首頁載入（APK 0.0.8 → 0.0.11，2026-12-05）

這一段改動也在 host，不在插件；只換插件 ZIP 不會生效，必須重裝 APK。

- `src-tauri/crates/hpp/src/media.rs`：新增 `mod image_cache`。`kind == "image"` 且非 HEAD 的資源以 `sha256(provider\0url\0headers\0transforms)` 為 key 落盤 `<app根>/hpp/cache/images/<前2字>/<key>.img` 與 `.ct`（先寫 .tmp 再 rename）。`MAX_BYTES = 4 MiB`、`BUDGET = 256 MiB`、`TTL = 30 天`，每 64 次寫入掃目錄按 mtime 刪到 3/4 預算；命中回 `content-type`、`content-length`、`cache-control: public, max-age=86400, immutable`。`IMAGE_TRANSFERS` 由 2 提到 6。
- `src-tauri/crates/hpp/src/manager.rs`：新增 `pub(crate) fn root(&self) -> &std::path::Path` 供 image_cache 取得 App 根目錄。
- `src-tauri/crates/hpp/src/runtime.rs`：interrupt handler 的 slice 由 `Duration::from_secs(1)` 改 `Duration::from_secs(12)`。1 秒 slice 會把「解析 20 筆列表」這種正常工作量誤判為逾時（`error()` 一律轉成 `PluginError::timeout()`），42 源同時載入時成批中箭。呼叫預算（read 15s）不變。
- `src/plugins/ImmersiveHome.tsx`：首頁載入由 `Promise.all` 全量 fan-out 改為 5 個 worker 輪詢佇列；單次失敗自動重試一次（250ms 後），仍失敗才記入錯誤橫幅；橫幅 15 秒無新錯誤後自動收起（`showErrors` state）。
- `src/plugins/shell.css`：`.hpp-home-errors` 背景改 `#242426cc`、`padding:8px 10px`、`font-size:10px`、`opacity:.85`。

驗證：mi8 首頁錯誤由 23 筆降到 3 筆、逾時 0 筆；縮圖 `hpp/cache/images` 滾動前後 37 → 37 不變，重啟仍命中。細節見 `FIXES-host-cache-home.md`。

## Host 端：圖片 singleflight 與 detached 下載（APK 0.0.12，2026-12-05）

`host-patch/hghub-image-singleflight.patch` 以已含 v0.0.11 圖片磁碟快取的 `media.rs` 為基準，不能套在原始 0.0.6。

- `MediaSessions` 新增 `image_flights`，以 `Weak<watch::Sender<Option<FlightResult>>>` 記錄同 key 的在飛下載。
- `image_cache::load` 只讓一個 task 執行上游 GET、transform、body 讀取與落盤；其他消費者共用結果。
- 共享 task 使用 `shutdown.child_token()` 的 detached session，不再綁卡片 session。卡片 release 時等待端立即回 cancelled，背景下載繼續填快取。
- 等待端使用 `watch::Receiver::borrow_and_update`／`changed`，避開 `OnceCell::get_or_init(|| pending())` 在 release 場景下不喚醒等待者的問題。
- runtime timeout 錯誤另補 `method`、`phase`、`elapsedMs`，用於區分排队與執行逾時。

真上游回歸：兩張併發封面只出現一次 spawn／proxy；第一張 release 後第二張仍取得 200，暖快取 24ms。完整數據見 `FIXES-v068.md`。

## Host 端：第二輪改動（APK 0.0.13，2026-12-27）

這一段改動也在 host，不在插件；只換插件 ZIP 不會生效，必須重裝 APK。

- `src-tauri/crates/hpp/src/wire.rs`：新增 `mod base64_bytes`，`Transfer::Bytes` 改為以 base64 字串序列化（仍可接受舊的數字陣列）。
- `src-tauri/crates/hpp/src/prelude.js`：新增 `bytesToBase64`／`base64ToBytes`，`pack` 的 `Uint8Array` 改回 `{t:'bytes',v:base64}`，`unpack` 以 base64 還原。
- `src-tauri/crates/hpp/src/manager.rs`：新增 `stable_revision(dir,id,endpoint)`（sha256 of id + plugin.js + endpoint）取代隨機 uuid；新增 `with_browser_transport`；`requirements()` feature 白名單加入 `transform.segment`；spawn 前以 `p.network.set_browser(self.browser.clone())` 注入瀏覽器傳輸。
- Browser transport（`browser.rs`、`network.rs`、`network/api.rs`、`src-tauri/src/android_browser.rs`、`src-tauri/src/windows_browser.rs`、`src-tauri/android/BrowserWebViewPlugin.kt`、`docs/developers/browser-transport.md`）：同源 bodyless GET/HEAD 可在原生存取受限時回退到隱藏瀏覽器。
- `src-tauri/crates/hpp/src/model.rs`：Meta 新增 `category: Option<String>` 與 `network: Option<NetworkMeta>`（mode auto/browser/native、origin 必須 HTTPS origin、vpnHint）。
- `src-tauri/crates/hpp/src/media.rs`：圖片磁碟快取命中時若 age > 24h 更新 mtime，使 TTL／淘汰按最後使用時間。
- 前端：`BrowsePages.tsx` 分類 picker 使用 `sourceCategories.ts` 的 6 類分組（adult-short 成人短片、adult-av 成人AV、adult-live 成人直播、adult-anime 成人動漫、drama 劇集、anime 動漫，未知歸其他）；`LiveBrowser.tsx`／`LivePage.tsx` 在分類頁對直播源直接顯示頻道列表（移除「直播」入口）；`protocol.ts` 新增 `category`／`network`；`refined-pages.css` 對應樣式。
- 建置與安裝：arm64 debug APK 264,114,029 bytes（2026-12-27 22:58:53），Mi 8 安裝時間 2026-12-27 23:00:06（versionName 0.0.13）。實機驗證：分類 picker 6 類（75 源）可篩選；CAM4 直接顯示 19 個頻道並可播（720x1280）；RouVideo 可播（1280x720 HLS）；91視頻新片登入牆提示、舊片可播。

## 正式 release APK（0.0.13，2027-01-01）

- 資產：`hghub-0.0.13-release.apk`（14,693,001 bytes，arm64-v8a，minSdk 24，targetSdk 36，package `com.hghub.player`，versionName `0.0.13`，versionCode `13`）。
- 建置：Rust release profile（LTO、opt-level `s`、strip、panic abort）＋ Gradle `assembleArm64Release`（R8，`isMinifyEnabled = true`）；非 debuggable、`usesCleartextTraffic=false`。
- 簽名憑證：`CN=HGhub Hongguo, OU=Release, O=davncl-star, C=TW`，SHA-256 `65:74:8F:32:2D:FD:E6:A5:BD:84:70:1C:E0:2A:89:DB:B0:8E:40:01:F0:97:72:B8:72:72:2A:C6:A8:22:63:32`。
- APK SHA-256：`DB82622FF7EABFE73DA6B562B976A30499BFF279FB8E34EB8F12FDA49D011C0F`（2027-01-02 17:20:41 重新簽發，包含下方「播放完成後從頭開始」修正；取代 2027-01-01 的 `C64C220B1AEEC1F2110EDF0260FCBF7797F1EC93C4F6A7FAE8F1A9AC6F0E7C99`）。
- 已於 2027-01-02 18:14（UTC 10:14:22Z）將 2027-01-02 重新簽發、含「播放完成後從頭開始」修正的 `DB826...` 版本上傳覆蓋 GitHub Releases v0.0.13 的 `hghub-0.0.13-release.apk`（舊版為 2027-01-01 的 `C64C220B1AEEC1F2110EDF0260FCBF7797F1EC93C4F6A7FAE8F1A9AC6F0E7C99`）；Release asset digest 回讀為 `sha256:db82622ff7eabfe73da6b562b976a30499bff279fb8e34eb8f12fda49d011c0f`。
- 與既有 Android Debug 金鑰版本簽名不同，不能覆蓋安裝；需先卸載舊版。
- 實機驗證：同一顆 unsigned release APK 以 debug 憑證簽成測試版（904 個非 META-INF 條目與正式 APK 逐一比對 0 差異），在 Mi 8 以 `adb install -r` 成功安裝、保留資料並啟動；插件中心顯示「75 個來源已啟用」，無 FATAL EXCEPTION。正式簽名 APK 已用 `apksigner verify`（v2/v3）與 `zipalign -c -v 4` 驗證通過。

## Host 端：播放完成後從頭開始（2027-01-02）

這一段改動在宿主前端，不在插件；舊 APK 更新插件仍會保留舊的續播行為。

- 新增 `src/plugins/playbackProgress.ts`：`NEAR_END_SECONDS = 1`；`isResumableProgress({ positionSec, durationSec })` 要求位置為有限正數，且若時長有效、位置已到 `durationSec - 1` 以內則視為已播完、不再續播；`resumePosition()`、`firstPlayableEpisode()`、`hasPlayableNextEpisode()`、`afterPlaybackEnded(hasNextPlayable, autoNext)`（回傳 `restart`／`stay`／`advance`）。
- `src/components/VideoSurface.tsx`：metadata 的 `position > 0` 且時長有效時，若位置在結尾 1 秒內從 `0` 開始，否則續播位置限制在 `duration - 0.15`。
- `src/plugins/PluginMediaDetail.tsx`：加入 `completed` ref 與 `restartWorkProgress()`；初始位置改用 `resumePosition()`。播完時先 `library.progress.end` 並把位置歸零：沒有下一可播集（或 `fullPlayback` 佇列結尾）呼叫 `restartWorkProgress()`（移除歷史、寫回首集與 `positionSec: 0`）；有下一集且自動連播開啟則前進下一集。單集作品播完後退回片庫／重開都從 0 開始，不再停在結尾。
- `src/plugins/LibraryPage.tsx`：歷史列表用 `isResumableProgress()` 判斷，已播完顯示「从头开始」而非「看到 mm:ss」。
- `src/plugins/ImmersiveHome.tsx`：首頁佇列播到最後一項時，`presentation.onNext` 回到佇列第一項。
- 驗證：`tests/playbackProgress.test.ts` 等前端單元測試 13/13 pass；瀏覽器端對真 dev_host 的 `scripts/test-playback-restart.mjs` 連續兩次 exit 0，涵蓋單集播完重開從 0（首次播放時間 0.2091 秒）、多集播完清除歷史停在 ep1/0、詳情頁顯示「立即播放」不再顯示「继续观看」。

## 裝置相容性：Lenovo TB372FC 黑屏（DuraSpeed，2027-01-02）

- 現象：TB372FC（Lenovo，Android 14，serial `HA1VQM1G`）解鎖後開啟 HGhub 只有黑屏（截圖只有狀態欄）；`MainActivity` 是 `mCurrentFocus`、uiautomator 看得到全螢幕 `android.webkit.WebView`，CDP target `http://tauri.localhost/` 存在但 `Runtime.evaluate` 全部逾時，WebView renderer 沒有啟動。
- logcat 每次啟動都出現：`ActivityManager: bringUpServiceLocked, suppress to start service!`、`ActivityManager: Unable to launch app com.hghub.player/10212 for service Intent { cmp=com.hghub.player/org.chromium.content.app.SandboxedProcessService0:0 }: process is bad`（`SandboxedProcessService0:1`、`1:0`、`1:1` 相同）、`cr_ChildProcessConn: Failed to establish the service connection.`；沒有 App crash 或 FATAL EXCEPTION。
- 根因（反編譯 `/system/framework/services.jar` 與 `/system_ext/framework/duraspeed.jar`）：`ActiveServices.bringUpServiceLocked` 在 `persist.vendor.duraspeed.support=1` 時呼叫 `mAmsExt.onReadyToStartComponent(pkg, uid, "service", action)`；`com.mediatek.duraspeed.suppress.SuppressAction.onReadyToStartComponent` 在 `suppress.b.f(pkg, uid)`（即記憶體清單 `suppress.b.b` 含該套件）時回 `"skipped"`，系統因此不啟動 WebView 沙盒服務並把 process 標成 bad。裝置 DuraSpeed 狀態為 `persist.vendor.duraspeed.app.on=1`、`ScreenOffClean=true`、`CleanDelayTime=300000`（5 分鐘）、`PolicyLevel=6`；`dumpsys duraspeed suppress_list` 當時含 `com.hghub.player`、`com.adobe.reader`、`com.microsoft.office.onenote`、`com.android.vending`、`com.adguard.android`、`com.tblenovo.center`。
- 修復（實測成功序列）：`dumpsys duraspeed addwhitelist com.hghub.player`（PlatformWhitelist 加入該套件）→ `input keyevent KEYCODE_HOME`（觸發 `manager.c.f` 的 `removeFromSuppressRestartList`）→ `monkey -p com.hghub.player -c android.intent.category.LAUNCHER 1`（此時 suppress list 已不含 `com.hghub.player`）→ `am force-stop com.hghub.player` → 再 `monkey` 啟動。之後 logcat 出現 `Start proc 30329:com.google.android.webview:sandboxed_process0:org.chromium.content.app.SandboxedProcessService0:0/u0i312 for {com.hghub.player/org.chromium.content.app.SandboxedProcessService0:0}`，不再有 `suppress to start service!`／`process is bad`；實機截圖顯示 HGhub UI 正常（當時開在牛果「洪城小巷」詳情頁，頁面顯示片源線路失效，與黑屏無關）。
- 休眠複測：螢幕關閉超過 6 分鐘後 `suppress_list` 仍不含 `com.hghub.player`，`PlatformWhitelist` 保留 `com.hghub.player`。
- 限制：`dumpsys duraspeed addwhitelist` 只寫入 system_server 的 `utils.c.n`（PlatformWhitelist）；`utils.c.y()` 開機讀取的 `/system/etc/duraspeed/configuration.xml` 在此機不存在，且裝置無 root（`adb root` 回 `adbd cannot run as root in production builds`、`which su` 無輸出）。重開機後白名單不會保留，若再出現黑屏，重跑上述指令；DuraSpeed 目前沒有公開的「從 suppress list 移除」shell 指令。
- 證據檔案（本機工作目錄，非倉庫）：`.local/tb-services-classes.dex`、`.local/tb-duraspeed-classes.dex.dex.txt`、`.local/tb-after-switch.png`（黑屏 35,048 bytes）、`.local/tb-after-switch2.png`（正常 UI 193,281 bytes）。
