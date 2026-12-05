# v0.6.12／v0.6.13 皮果驗證兩段式、網果文案、牛果錯誤訊息與片源標籤改版

日期：2026-12-06  
外掛版本：v0.6.13（v0.6.12 只在裝置上驗證，未單獨發佈）  
宿主版本：HGhub 0.0.13（前端片源標籤改版需重打 APK）

## 症狀

- 皮果：分類頁只有灰色骨架卡片，沒有作品也沒有錯誤字樣；切到皮果要等很久。
- 網果：詳情可以打開，但標題帶著站點後綴（片名_高清完整版在线观看_爽文短剧），封面是站點 logo（顯示成「豆瓣」佔位圖）。
- 牛果：只有「牛牛短劇（djzy）」一條線路的片，播放時報文言錯誤，看不出是上游失效。
- 站源標籤：分類頁把 42 個片源全部平鋪，手機上要橫滑很久；需要「最近點擊 5 個 + 地球鈕彈出全部（每行 3 個）」。

## 原因

### 皮果 piguo — 卡在 CDNLah 工作量驗證

站點 ptt.red 對被風控的請求回 496「安全防御 - 工作量验证」。頁面提供兩個機制：

1. `POST /__cdnlah/fp`：指紋登記，回 204 並 `Set-Cookie: __cdnlah_fp=...`（Max-Age 3600）。
2. `__cdnlah_pow_config`：`seed`（90 字元）+ `difficulty: 4`，要求 sha256(seed + nonceHex16) 的前 4 個 hex 字元為 0（期望 65536 次），解出後 form POST 到 `verify_path`。

舊實作一次呼叫內把 PoW 算完。裝置實測 `hg.crypto.digest("sha256", 106 bytes)` 為 0.53 ms/次，65536 次約 35 秒；宿主 `hpp/src/model.rs` 的 budget() 對 read 類（含 `catalog.getCategories`、`catalog.list`、`media.getDetail`）預設 15 秒、上限 30 秒，插件的 `meta.timeouts` 也拉不上去。於是每次都被宿主中止，分區永遠停在骨架。

實測另兩個事實：

- 只有 `__cdnlah_fp` 時，多數路徑直接放行（同一個挑戰路徑仍 496，但下一個路徑 200），PoW 只在被點名時才需要。
- 完整做完 fp → PoW → verify 後拿到 `_chg_ab` Cookie（Expires 2027-12），一年內全站放行；同一個 seed 45 秒後仍可 verify，所以求解可以跨呼叫續算。

### 網果 wangguo — hero 模板

詳情頁是 `div.hero[data-bg]` + `div.img-box img[data-src]`，舊的 pic 容器類別抓不到封面，備援邏輯取整頁第一張 `img`，於是拿到站點 logo；標題只切了 `" - "`，`_` 之後的站點副標題留在字串裡。

### 牛果 niuguo — djzy-only

上游 48 個解析器逐一實測（含兩步鏈），只有 `djzy` 對「19 位純數字 episode id」這種片有效，而 `djzy` 的兩個硬編碼端點都已死（DNS ENOTFOUND／8 秒 timeout）。其他片都有直連 https 線路，能正常播；只有 djzy-only 的片必然失敗。

## 修正

### 皮果 src/zhenguojian/piguo.js（v0.6.12）

- 拆成 `cdnlahFingerprint()`（只打 `/__cdnlah/fp`）與 `cdnlahPow()`（求解 + verify）。
- `fetchText` 兩段式：命中 496 或頁面含 `__cdnlah_pow_config` → 先做指紋 → 重試請求；仍被擋才做 PoW → 再重試。
- PoW 可續算：狀態存 `cdnlah.pow`（`{cfg, seed, counter, savedAt}`，TTL 15 分鐘）；每次呼叫只給求解器約 `min(timeoutMs, 30000) - 6000` 毫秒預算，時間到就把 counter 存回去，下一次呼叫接著算；解出後清掉 counter 並 form POST verify（欄位 `seed` / `nonce`（16 位左補 0）/ `redirect` / `challenge_cookie` / `metadata_field`）。
- `meta.timeouts` 由 `{read: 30, detail: 30, playback: 30}` 改為 `{read: 30, playback: 60}`（`detail` 不是合法 kind）。
- 內嵌展開式 sha256（`powMid`／`powSolve`），並用 `sha256HexBytes` 驗算；非 90 字元 seed 走通用路徑。
- 全部失敗時回「皮果需要完成瀏覽器驗證，請再試一次」，標記 retryable。

### 網果 src/zhenguojian/wangguo.js（v0.6.13）

- `cleanTitle` 補一層：`/^([\s\S]+?)\s*[_|｜]\s*/` 命中且前段長度 ≥ 2 時取前段。
- 詳情封面容器清單改為 `[img-box, module-item-pic, detail-pic, video-info-pic, hero]`，候選 `img` 優先挑 `alt` 與標題相符者；全空時讀 `hero[data-bg]`。

### 牛果 src/zhenguojian/niuguo.js（v0.6.13）

- `resolveStream` 失敗訊息改為「牛果的線上解析線路已失效（jx 端點連線失敗），這一集只有該線路，請改選其他片源」，`retryable: false`；非 UPSTREAM_ERROR 仍保留「線路回傳異常」文案。

### 宿主前端片源標籤（HGhub，非插件）

- `src/plugins/BrowsePages.tsx`：`PluginCategory` 改用 `CategorySourceTabs`。`localStorage["hpp.recentSources"]` 記錄最近點擊（最多 12），顯示 `VISIBLE_SOURCES = 5` 顆（選中項優先，再補最近，再補預設）；右側地球鈕 `category-source-all` 開 `category-source-picker`，以 `.category-source-grid` 每行 3 個列出全部片源。
- `src/plugins/refined-pages.css`：chip 收緊到 gap 6px、padding 0 9px、font-size 12px、max-width 148px，讓 1080 寬螢幕放得下 5 顆；彈窗 3 欄在窄螢幕同樣生效。

## 驗證

插件：

- `node --test tests/*.test.mjs`：105/105 pass。
- `node scripts/check-plugin.mjs`：42/42 contract passed。
- `tests/zhenguo-fix.test.mjs` 兩個案例：只靠指紋放行時不送 PoW（catalogCalls 2、無 verify 請求）；指紋不足時補做 PoW（catalogCalls 3、verify form 欄位齊全、nonce 前綴為 0）。
- dev_host RPC：`.out/probe-wangguo-detail.mjs` 修前 cover 為 `https://www.duanju2.com/template/djw/ripro_static/logo.png`、修後為 `https://p.bfp261112.com/upload/pub2-media/upload/vod/20261205-1/bf77ec3d4ee617393a91521633537141.jpg`，標題後綴消失；`.out/probe-niuguo-djzy.mjs` 回 `{"code":"UPSTREAM_ERROR","message":"牛果的線上解析線路已失效（jx 端點連線失敗），這一集只有該線路，請改選其他片源","retryable":false}`；`.out/probe-faguo-play2.mjs` 五部作品各自解析出不同 m3u8，證明發果不是固定廣告源。

MI 8（Android 10，1080x2248）實機：

| 源 | 分類 | 詳情 | 播放 |
| --- | --- | --- | --- |
| 皮果 | 4 個分區有卡片 | 52 集 | 出畫面 |
| 網果 | 4 卡有封面 | 標題「仙尊落凡尘，烟火护家人」、真封面 | 出畫面 |
| 牛果 | 電影／電視劇／綜藝齊全 | 侠盗之星 1 集 | 出畫面；djzy-only 片顯示新文案 |
| 發果 | t片推薦 4 卡有封面 | 1 集 | 播放器出畫面（上游該片內容本身是廣告片） |

片源標籤：42 源下顯示 5 顆 chip（4k-av／網果／發果／AGE動漫／小苹果）＋地球鈕；彈窗標題「全部片源 42 个」，每行 3 個，選中後 chip 列把該源排到首位。

APK：`tauri android build` 在 Windows 未開開發者模式時會卡在建立 `jniLibs` 符號連結；繞法是手動複製 `src-tauri/target/aarch64-linux-android/release/libhuangguo_client_lib.so` 到 `gen/android/app/src/main/jniLibs/arm64-v8a/`，再 `gradlew assembleUniversalDebug -x rustBuildUniversalDebug -PabiList=arm64-v8a`。release 版 `isDebuggable=false` 會讓 `adb run-as` 失效、無法推插件，實機驗證請用 debug 版。
