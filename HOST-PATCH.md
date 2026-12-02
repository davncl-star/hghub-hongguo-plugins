# HGhub 宿主 patch（CENC 解密 + WebView 登入 + 排版）

Base commit: `9a2585edd21ed6117625d97894290d6c6558f2b5` (HGhub 0.0.6).
Patch SHA256: `297EAC9EEE40DEBE7319F09A8CAF7E357AA8ADD49F06BAB3AE97428DF056B725`（17 檔，384 insertions / 30 deletions）。

本插件集曾修改 HGhub host：原版不會啟用 `cenc`，青空 WebView 登入也需要把 `localStorage` token 透傳給插件。公開倉庫只附 patch 與本說明，不含修改後的 APK。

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

## Apply

```powershell
git apply --check host-patch/hghub-cenc.patch
git apply host-patch/hghub-cenc.patch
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
