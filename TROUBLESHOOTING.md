# HGhub 真果鑑插件集：問題與修復記錄

更新日期：2026-12-05
適用版本：40 源插件集 v0.6.17／宿主 0.0.13
裝置：MI 8（62e1d64c）、Neo 7（realme RMX5060）、Android 10、arm64-v8a、`com.hghub.player`

本文件整理移植、建置、登入、播放與實機驗收期間遇到的問題。只記錄已有程式碼、測試或實機證據的結論；未定位的機制明確標為未定位。

## 1. 建置與 Android 安裝

### 1.1 缺少 libclang shared library

- 現象：HGhub Android cross-check 在 `rquickjs-sys` 階段停止。
- 原因：本機沒有 libclang shared library。
- 處置：安裝 portable `libclang==18.1.1` 到 `.build-deps/python`，建置時設定 `LIBCLANG_PATH`。
- 結果：Rust target、NDK 與 Gradle 組裝通過。
- 詳細步驟：`ANDROID-BUILD.md`。

### 1.2 Windows 無 Developer Mode，Tauri 建立 jniLibs symlink 失敗

- 現象：Rust library 已編譯，Tauri 在建立 `jniLibs/arm64-v8a` symlink 時失敗。
- 處置：把 `libhuangguo_client_lib.so` 直接複製到 `src-tauri/gen/android/app/src/main/jniLibs/arm64-v8a/`，再執行 Gradle 並排除 `:app:rustBuildArm64Debug`。
- 結果：ARM64 debug APK 建置成功。

### 1.3 MIUI 拒絕 USB 安裝

- 現象：`INSTALL_FAILED_USER_RESTRICTED: Install canceled by user`。
- 處置：保持螢幕喚醒，確認 MIUI 安裝對話框。
- 結果：APK 安裝成功。

### 1.4 插件目錄權限不足

- 現象：插件放在 `/sdcard/Download/` 時，app 回 `Permission denied (os error 13)`。
- 正確位置：`/sdcard/Android/data/com.hghub.player/files/hghub-hongguo/`。
- 結果：app 可讀取插件檔。

## 2. Host 與插件合約

### 2.1 紅果 CENC 影片在 stock HGhub 無法播放

- 現象：紅果上游回傳 AES-128-CENC MP4，HGhub 原本沒有等價的媒体解密協定。
- 處置：新增 `host-patch/hghub-cenc.patch`，在 host proxy 解密 MP4 sample、neutralize encryption box，並宣告 `cenc` feature。
- 結果：真實 CENC fixture 解密後為 HEVC 1080×1920、AAC、158.104671 秒；MI 8 實機播放、切集、拖動、背景恢復與連播通過。
- 證據：`ANDROID-ACCEPTANCE.md`。

### 2.2 51cg 詳情回傳型別不符合 host 合約

- 現象：實機點詳情報「返回值应为数组」。
- 原因：`src/cg51.js` 最初回傳 `stream` 物件；HGhub host 要求 `playlists` 為陣列，且每個 playlist 的 `episodes` 也必須為陣列。
- 處置：`detail()` 改回 `playlists:[{id:'main',episodes:[...]}]`；播放解析拆到 `resolveStream()`。
- 結果：實機顯示「选集 1 集」，播放成功。
- 回歸測試：`tests/cg51.test.mjs` 斷言 `playlists[0].episodes[0].id === 'cg51:285657:1'`。

### 2.3 插件更新後仍顯示舊版

- 現象：外部插件目錄已更新，app 仍使用舊版；manifest 預覽導入不可靠。
- 原因：HGhub 導入時會把 JS 複製到內部 `hpp/<plugin-id>/plugin.js`，只覆蓋外部目錄不會生效。
- 可靠處置：
  1. 用「插件中心 → 導入與訂閱 → 選擇插件文件」直接导入單一 JS；或
  2. 用 `adb shell run-as com.hghub.player cp ...` 覆蓋內部 `plugin.js`，然後重啟 app。
- 驗證：讀取內部檔案前 8 行確認 `meta.version`，不要只看外部檔案。

## 3. 青空（sorani）

### 3.1 詳情標籤出現 `[object Object]`

- 原因：上游 `tags` 可能是逗號字串，`actors` 可能是物件陣列。
- 處置：`src/qingkong.js` 增加 `tagText()`，統一處理字串與物件；逗號字串依 `[,，]` 拆分。
- 回歸測試：`detail normalizes comma tags and object actors without object placeholders`。

### 3.2 guoapp 沒有可移植的青空登入設計

- 調查基準：guoapp commit `afd6cfdbe2284a23dbaaf31f57807807f7616292`。
- 結果：只有匿名 JSON API；播放端在未登入時回 `canPlay=false, message=请先登录`。
- 處置：依使用者指示，改用 HGhub WebView 開啟青空登入頁，讓使用者自行完成帳密與驗證碼。

### 3.3 網頁登入後秒跳回 app

- 原因：WebView 完成條件 `urlPrefix` 太寬。
- 處置：改為監聽 localStorage key `sorani_auth_token`。

### 3.4 登入成功但 app 仍顯示未登入

- 原因：青空 token 存在 localStorage，HGhub WebView 原本只回傳 cookie。
- 處置：host 的 `LoginCompletion` 增加 `localStorage`；Android `LoginWebViewActivity.kt` 用 `evaluateJavascript` 讀取指定 key；插件完成條件使用 camelCase `localStorageKey`。

### 3.5 取得 token 後呼叫 profile 仍回 403

- 現象：`/api/user/profile` 回 `{"code":403,"message":"接口权限未配置，请联系管理员"}`。
- 原因：上游前端不呼叫此端點；登入回應的 user 直接存 Svelte store。
- 處置：插件直接解 JWT payload 的 `sub`／`username` 構造 `UserProfile`，不再依賴未配置的 profile API。

### 3.6 token 已存在但播放仍要求登入

- 原因：HGhub storage 會包裝 value；插件拿到 `{t:"string",v:"JWT"}`，`firstText()` 把物件轉成空字串。
- 處置：`src/qingkong.js` 增加 `unwrap()`，遞迴解開 `value`／`{t,v}`；每次 API 呼叫前重新還原 token 並帶 `Authorization: Bearer`。
- 結果：MI 8 播放青空影片成功，畫面有浮水印與進度條。
- 詳細記錄：`LOGIN-FIX.md`、`PLAYBACK-FIX.md`。

## 4. AGE 動漫

### 4.1 沒有分類欄位

- 現象：`getCategories()` 回空陣列，分類頁只有推薦入口。
- 處置：用 `search?query=<type>` 作為分類來源，提供 TV番劇、OVA、劇場版、全部。

### 4.2 播放器 URL 雙重編碼

- 原因：舊實作對 already-encoded ID 再呼叫 `encodeURIComponent`，例如 `+` 變成 `%252B`，後端無法解析。
- 處置：使用上游已編碼的 `encodedId`，不再重複編碼。

### 4.3 第三方播放器頁需要解析真正 HLS

- 現象：播放器 `m3u8.wuzhoupai.com:8443/?url=...` 回 HTML，內含 `var Vurl`。
- 處置：逐線解析 `Vurl`；若為明文 m3u8 即回 `format=hls`，全部失敗才降級為外部 iframe。
- 結果：dev_host 真實上游回 `format=hls`；使用者於 2026-12-02 確認 AGE 問題已解決。
- 詳細記錄：`AGEDM-HLS.md`。

### 4.4 Android 檔案選擇器曾崩潰

- 現象：導入時「文件不斷停止運作」。
- 狀態：後續導入流程已完成，使用者確認 AGE 可正常使用；本次沒有保留足夠證據判定系統檔案選擇器崩潰的確切根因，因此不寫推測性結論。

## 5. 51吃瓜（51cg）

### 5.1 封面內容是加密位元組

- 現象：封面 URL 回 `Content-Type: binary/octet-stream`，app 無法直接顯示。
- 原因：封面 bytes 是 AES-128-CBC（PKCS7）密文。
- 處置：`cover` 使用宿主原生 `transform:{type:'aes-cbc',key,iv,padding:'pkcs7'}`。
- 結果：dev_host 解密後回 JPEG magic；實機分類封面正常顯示。

### 5.2 只有第一張縮圖正確，後續抓到廣告圖

- 現象：分類列表第一篇文章封面正確，之後文章顯示廣告 GIF。
- 根因：
  1. 舊正則 `/<article[\s\S]*?<h2 class="post-card-title".../` 從第一篇真實 article 開始，跨過中間 `article.ad-item` 廣告，直到下一篇真實文章標題；因此後續卡片把範圍內的廣告封面當成自己的封面。
  2. 上游封面屬性除了 `x-bg-loader-url`，實際還有 `z-bg-loader-url`；舊程式只認前者。
- 修復：
  - 列表匹配錨定每个 `article[itemtype="http://schema.org/BlogPosting"]`，不再跨 article 取欄位。
  - 明確跳過 `ad-item`／`ad-card-*`。
  - 封面解析同時接受 `x-bg-loader-url` 與 `z-bg-loader-url`。
- 回歸測試：真實 article、廣告 article、x/z 屬性交錯，斷言三篇文章各自取得正確封面。
- 真實上游驗證：分類頁 25 篇文章全部有封面，0 條廣告圖；dev_host 列表 25 條，封面經宿主解密後 magic 為 `ffd8ffdb0084`。
- 實機結果：使用者於 2026-12-02 測試確認問題成功解決。
- 詳細記錄：`CG51.md`。

## 6. 最終驗證命令

```powershell
npm test
npm run build
npm run check
$env:HGHUB_DEV_HOST = '<patched dev_host.exe>'
node scripts/test-cg51-live.mjs
node scripts/test-cg51-cover-host.mjs
```

v0.2.2 結果：32 個 unit tests 全過；四源合約檢查通過；51cg 真實上游列表與封面 host 變換通過。

## 7. v0.3.0 新增來源的合約與上游問題（現況 40 源）

註：本節記錄 v0.3.0 時點的抽測結果。第 8 節列出 v0.4.0 已修復的 17 源；舊的限制清單僅供追溯。

### 7.1 星果（xingguo）資源被宿主丟棄

- 現象：分類可達但每頁條目為 0，宿主回 `INVALID_ARGUMENT: 资源地址协议或认证信息不合法`。
- 根因：上游 API 與封面／m3u8 皆為 `http://`；宿主 `model::url` 對非 external 資源只接受 https，`model::list` 又以 `filter_map` 靜默丟棄不合格條目。
- 修復：`src/zhenguojian/xingguo.js` 的 API base、Referer、封面與播放 URL 全面升級 https；實測 `img.novel.wsljf.xyz` 的 jpg 與 m3u8 均回 200。
- 驗證：dev_host 真實上游分類回 2 條（1288），unit tests 58/58。

### 7.2 筆盒（beabox）沒有分類

- 現象：`catalog.getCategories` 回空；宿主過濾掉 id 為空字串的「全部」分類。
- 根因：分類標籤只在 `home.getSections` 時由 `/api/configs` 載入，`getCategories` 回的是尚未初始化的快取。
- 修復：`getCategories` 改為非同步並主動抓 `/api/configs`；「全部」用有效 id `all`，`catalog.list` 將其映射回空標籤。
- 驗證：dev_host 回 25 個分類、20 條節目。

### 7.3 上游不可用（非插件缺陷）

- DNS／連線：huangdou（tideember.cc 無法解析）、aowu、hjkk、tiantian。
- HTTP 403／404／496／522：hanime、missav、yeguo、guanguo、piguo、saohuo。
- 302 非 JSON：無（xiaohys 已於 v0.6.15 移除）。
- 上游回空或占位頁：chaoliu（mjv011.com 回 1814 bytes 占位頁）、maoguo（验签失败）、anfuns、duanjutt、jdys。
- 處置：保留插件並在 `SOURCES.md` 標記真實抽測結果；待上游恢復或改版後再調整解析器。

## 8. v0.4.0 的 17 源修復

完整根因、修復與證據見 `FIXES-v040.md`。此處只列新增問題類型與通用教訓。

### 8.1 封面transform 而非單純 URL

- beabox 上游把 JPEG 加密後存成 `.txt`，host 依 `text/plain` 下載，縮圖失敗。
- 修復：從上游前端還原 XOR 18 + base64 data URL 解密，宣告 `transform:{type:'plugin',name:'beabox-cover'}`，由 `transformResource()` 在 QuickJS 內解密。
- 教訓：封面 content-type 不是圖片時，先檢查上游是否有前端解密邏輯，別急著換 URL。

### 8.2 storage 包層污染 token

- jinguoduanju 的 dev_host 正常、實機失敗，與 qingkong 同一類：HGhub `hg.storage.get` 回 `{t:'string',v:'JWT'}`，直接轉字串會得到 `[object Object]`。
- 修復：新增 `unwrap()` 遞迴解開 `value`／`{t,v}`，所有 token、device 與 cache 讀取統一解包。
- 教訓：dev_host 新 storage 無包層，不能拿本機正常當實機正常的證明。

### 8.3 上游 DOM 與 URL 型態改版

- chaoliu：detail href 從相對 `/?zh/..._content/...html` 改成絕對 URL，舊 regex 全部漏抓。
- missav：genre slug 從小寫 ASCII 改成中文 percent-encode／大寫 `VR`，舊 `^[a-z0-9]` 全部檔掉。
- 4kav／hanime／pornhub：域名、卡片 class 與 parser 例外處置更新。
- 教訓：解析器要用真實 HTML 建立錨點，不要靠猜測的相對路徑與小寫 slug。

### 8.4 上游鏡像與降級

- missav：主域 Cloudflare 403，依序切到 `missav.fans`／`missav.media`。
- huangdou：舊域 DNS／TLS 失效，換 `hdaisp.com` 並保留備援域。
- maoguo：官方 API 驗簽失敗 44010120，降級公開代理 `api.suyanw.cn`。
- 教訓：鏡像與代理是降級路徑，不是永久保證；上游恢復後要回測官方路徑。

### 8.5 PoW 與非重試上游挑戰

- huaguo：Xcdn 408 + nonce PoW + verify，unit test 通過但仍不稳定，最後一次真上游仍 408。
- piguo：CDNLah 496 + 指紋 POST + 16 hex nonce PoW + verify，verify-run4 成功。
- anfuns／jdys：302 到第三方廣告驗證，插件明確回非重試 `UPSTREAM_ERROR`。
- 教訓：PoW 失敗要如實回錯，不能宣稱穩定修復；第三方跳轉不是可用來源。

### 8.6 全量驗證結果

- `node --test tests/*.test.mjs`：80/80 pass。
- `node scripts/check-plugin.mjs`：48/48 contract check passed。
- `scripts/smoke-all.mjs`：48 個插件全部 import=ok；36 源非空目錄。
- 封面 proxy：beabox、chaoliu、missav、guanguo、huangdou、maoguo、piguo 皆回真實圖片 magic。
- 仍受限：qingkong DNS 抖動、anfuns 广告跳轉、aowu/hjkk/tiantian DNS、duanjutt 空列表、saohuo 522、yeguo 404、huaguo 不穩定、maoguo 代理Timeout。jdys 已於 v0.6.14、xiaohys 已於 v0.6.15 依使用者要求移除。

## 9. v0.6.2 變更（2026-12-04）

- 依使用者要求移除 anfuns／aowu／duanjutt／hjkk 四源；總數 48 → 42（v0.6.2 再移除 saohuo/tiantian）。
- Hanime1（hanime）：上游 Cloudflare 403/5xx 時 getCategories 改回 FALLBACK_TABS，不再只回單一「首页」；selector 增加多組候選。catalog.list 仍照樣上報真實錯誤。
- 筆盒（beabox）：getCategories 抓 /configs 失敗或無 tags 時改抓 /vod/latest 的 vodClass 推導分類；仍失敗才回 UPSTREAM_ERROR 附 details.reason。api 呼叫約定 api(route, ctx, params, body) 已核對正確。
- 燒火電影（saohuo）：HTTP 522 回明確 Cloudflare 逾時診斷並標 retryable；上游仍不可用。
- 天天影視（tiantian）：DNS 失敗回明確診斷；op.ysdqjs.cn 無法解析且無真實備用域名，未改 http→https 假裝修復。
- v0.6.2：80/80 unit test 與合約全過；dev_host 不穩定，真上游以 curl/Python 解密佐證。詳見 `FIXES-v060.md`。

## 10. v0.6.3 筆盒列表不完整與讀取緩慢（2026-12-04）

- 根因一：舊 `catalog()` 先取全域 `/vod/latest` 再於前端比對 `tags.includes(category)`。實測 37 個官方標籤中 32 個在最新 20 筆完全沒有匹配，其餘也只有 1–3 筆；分類頁必然缺漏。
- 根因二：`getCategories` 把官方 `home_tags` 截成 24 個，37 個標籤少顯示 13 個。
- 根因三：首頁三個分類依序等待，加上 20 秒 timeout、retry 1、每次请求都讀寫 storage，放大慢速網路下的等待。
- 修復：分類直接打 `/vod/search?keyword=<tag>&sort=latest&page=N&limit=20`；分類上限改 64；首頁三區 `Promise.all`；timeout 12 秒、retry 0；站點 promise 快取、storage 寫入 best-effort；分類 30 分快取；搜尋與分類游標可連續取頁。
- 清洗：移除 `<em>` 不插入空格，解 HTML entity，title/description/tags 依協定截斷。
- 驗證：84/84 unit tests、42/42 合約檢查；dev_host 實測 38 個分類，「黑丝」第一頁與第二頁各 20 筆且 ID 不重疊，首頁三區各 20 筆。
- 實機驗收：使用者於 2026-12-04 在 neo 7 測試後確認未發現問題。
- 完整量化與官方模組對照見 `FIXES-v063.md`。

## 11. v0.6.7 筆盒熔斷的診斷日誌（2026-12-05）

背景：v0.6.6 修掉 `fetchRaw` 對 POST 誤帶 cache 的問題後，本機 dev_host 與 91 個 unit test 全過，但 neo 7 實機切換到筆盒仍出現「連續故障，已停止」。宿主熔斷條件是 `runtime.rs:594-605` 連續 3 次 `pump` 失敗，錯誤訊息被壓成一句話，沒有呼叫堆疊。

v0.6.7 在 `src/guoapp/beabox.js` 內加持久化診斷：storage key `guoapp.beabox.diag`，環形 150 筆、TTL 7 天，記錄 `boot`／`fetch`／`fetch.ok`／`fetch.err`／`api.ok`／`api.fail`／`catalog`／`cats.*`／`call`／`done`／`fail`。URL 只留 host + pathname；插件設定 `diag` 可關。

拉取（app 私有目錄，需 `run-as`）：

```powershell
adb -s <serial> exec-out run-as com.hghub.player cat hpp/zhenguojian.beabox/storage.json > storage.json
```

內容是 `{ "guoapp.beabox.diag": { "t": 到期秒, "v": [...] } }`，`v` 為記錄陣列。宿主日誌面板可見即時版本（記憶體 ring buffer，重啟清空）。

注意：本版只加觀測，未修熔斷；真因待實機日誌。

## 12. 「連續故障，已停止」的真因：取消被當成插件故障（2026-12-05）

v0.6.7 的診斷日誌把問題釘死在宿主端：事發 420 ms 內 9 次 `catalog.list` 的 `fetch.ok`／`api.ok`／`catalog` 全正常，**沒有任何 `fetch.err`／`api.fail`**，只有 2 次寫到 `done` —— JS 是被外力中止的，不是插件回錯。

根因在 `src-tauri/crates/hpp/src/runtime.rs:571-593`：前端切換片源／分頁會對所有 pending request 送 `cancel`（`src/plugins/usePluginRequests.ts:13/18`、`metadataCache.ts:14/19`），取消觸發引擎 interrupt（`:67-83`），`pump` 因此失敗；失敗分支無條件 `failures += 1`，連續 3 次就熔斷。取消是呼叫方主動走人，不是插件故障。請求慢、切換時有東西可取消的筆盒因此中槍；4kav 這類秒失敗的源不會。

修法在宿主：`host-patch/hghub-cancel-fault.patch` 讓失敗分支先判斷 owner 呼叫是否已被取消，取消則不累計，真實例外與 1 秒 slice 超時照舊計數。插件程式碼不變。

A/B（同一工具鏈的 `dev_host.exe`，8 輪「6 併發 + 60 ms 後全取消」）：baseline 在第 3 輪熔斷、健康檢查 `INTERNAL 运行时连续故障`；patched 8 輪不熔斷、健康檢查 rows=20 total=388210、宿主錯誤日誌 0 筆。完整證據見 `FIXES-host-cancel-fault.md`。

症狀與修法都要跟 APK 綁定：只換插件 ZIP 不會好，必須重裝套了 patch 的 host APK（`ANDROID-BUILD.md`）。

## 13. 首頁「N 個片源暫不可用」與縮圖重複下載（2026-12-05，host 0.0.8 → 0.0.11）

兩個症狀都在宿主，不在插件：

1. **逾時是 slice 中斷造成的誤報。** CDP 直接呼叫 `catalog.list` 回 `code=TIMEOUT`、`details.engine` 帶 `Exception { message: Some("interrupted") }`；同一插件 `catalog.getCategories` 只要 14–549ms。引擎每個 job 的 slice 原本是 1 秒（`runtime.rs` interrupt handler），手機上解析 20 筆列表就超過，42 源同時載入時成批失敗。改 12 秒後逾時歸零。
2. **縮圖沒有磁碟快取。** 每次滾動都重打上游。`media.rs` 新增 `image_cache`（4 MiB/檔、256 MiB 總量、30 天 TTL）。實測 `.img` 滾動前後 37 → 37 不變，重啟 App 仍命中。

另外首頁載入改 5 併發池 + 單次失敗重試一次 + 橫幅 15 秒自動收起，避免整排片源同時開引擎互搶。

剩餘仍報錯的源屬上游本身。Hanime1 的 hanime1.me／hanime1.com 已被 Cloudflare 403，v0.6.18 起改走可訪問鏡像 hanimeone.me；劇果的分類錯誤是上游分類成長到 438 筆、超過舊版 300 上限，v0.6.18 已放寬。絕對影視（v0.6.14）、小紅影視（v0.6.15）已依使用者要求移除。

## 14. 筆盒縮圖超時與切源重下（2026-12-05，v0.6.8／host 0.0.12）

實機 60 張封面有 9 張失敗，其中大封面原始體 3.43 MB，單獨重試仍 502。根因是舊 transform 把整份 body 解密成 UTF-8 再做 regex／base64，在 MI 8 上觸發 transform 例外或超過 5 秒預算。v0.6.8 只 XOR 前 4096 bytes，並把 base64 本體分段轉 ASCII；首頁改 `Promise.allSettled`，詳情增加 60 秒快取，timeout 為 read／playback 25 秒、transform 10 秒。

切源重下則是宿主圖片下載與卡片 session 綁定：卡片 release 會取消在飛下載，來不及寫入磁碟快取。host 0.0.12 增加 singleflight 與 detached session，同 key 只下載一次，卡片取消不影響背景下載。真上游實測第二張併發封面共用同一次下載，暖快取 24ms 回傳。完整證據與誠實邊界見 `FIXES-v068.md`。

## 15. Y700 筆盒分類被 null 快取鎖死（2026-12-05，v0.6.10）

- 現象：Y700 筆盒分類失敗，MI 8 正常；兩機 `beabox.js` 位元碼與版本完全相同。
- 根因：Y700 storage 的 `guoapp.beabox.categories.tags` 是 `{at:1796472286700,v:null}`。共用 cache helper 在 TTL 內直接回傳 `null`，舊版筆盒又把上游失敗寫成 `null`，後續呼叫不再聯網。
- 修正：loader 失敗直接拋錯且不寫快取；讀到舊 `null`／空陣列時立即清除並重試。
- 實機佐證：只移除該 key 並重啟後，`/api/configs` 986ms／200、37 tags，首頁三個 `/vod/search` 全成功。
- 回歸測試：舊 `null` 快取重試、失敗不寫 `null` 兩項；完整結果見 `FIXES-v0610.md`。
