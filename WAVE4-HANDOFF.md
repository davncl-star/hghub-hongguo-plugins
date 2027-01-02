# HGhub Wave 4 交接文件

- 日期：2026-12-27
- 專案：HGhub 真果鑑插件集（75 源，v0.6.22；Wave 4／5 已完成，見 §0）
- 插件倉：`E:\ObsidianProjects\ziyun\hghub-hongguo`
- 遠端：`origin` = `https://github.com/davncl-star/hghub-hongguo-plugins.git`，分支 `main`
- 主計畫：`E:\ObsidianProjects\ziyun\_analysis\HGhub-真果鑑插件移植計畫-20261130.md` 第 12 節
- HP 站源目錄：`E:\ObsidianProjects\ziyun\hp-build\assets\sources\`（`index.json` 約 101 條）
- 宿主 fork：`E:\ObsidianProjects\ziyun\hghub-hongguo\.out\upstream-hghub`


## 0. Wave 4／5 完成紀錄（2026-12-27）

- 狀態：Wave 4（3 站）＋ Wave 5（5 直播＋4 錄播）共 12 個新源全部實作、測試、部署 Mi 8 並實機驗收。插件集 75 源，catalog v0.6.22；`node scripts/build.mjs` 75 plugins、`node --test "tests/*.test.mjs"` 430/430（第二輪後 438/438）、`node scripts/check-plugin.mjs` 75/75。
- 新增 12 源：`zhenguojian.popkontvshortvideo`（PopkonTV 短视频）、`zhenguojian.drama91`（91短劇）、`zhenguojian.rouvideodrama`（肉視頻短劇）、`zhenguojian.koreanbjrecording`（KoreanBJ 錄播）、`zhenguojian.sooprecording`（SOOP 錄播）、`zhenguojian.popkontvrecording`（PopkonTV 錄播）、`zhenguojian.camwhoresbayrecording`（CamwhoresBay 亞洲錄播）、`zhenguojian.stripchatasia`（Stripchat 亞洲直播）、`zhenguojian.cam4`（CAM4）、`zhenguojian.sooplive`（SOOP）、`zhenguojian.xlovecam`（XloveCam）、`zhenguojian.sinparty`（SinParty）。分類：adult-short 11／adult-av 28／adult-anime 5／drama 29／anime 2，mature 45。
- 宿主：`.out/upstream-hghub/src-tauri/crates/hpp/src/manager.rs` 的 `requirements()` feature 白名單加入 `transform.segment`；重建 arm64 debug APK（264,180,933 bytes，2026-12-27 14:08:25）並安裝 Mi 8。RouVideo／肉視頻短劇因此可用。
- 載入失敗修正：PopkonTV 短视频、PopkonTV 錄播、肉視頻短劇的 `endpoints.list` 原本帶路徑，被宿主以「线路必须为纯 origin」拒絕（插件中心顯示「运行失败／线路列表为空」）；三檔改回純 origin。
- 資料契約修正：`popkontv_recording.js` 移除不合法字串 `publishedAt`（`ago`），詳情 `rdate` 轉 ms、作者 id 用 `cast_signid`；`soop_recording.js` 用 `timestamp`／`write_timestamp` 轉 ms；SOOP 短视频詳情 POST 表單的 `nApiLevel` 由數字改字串 `'10'`（宿主 form 驗證）。修正後皆於 Mi 8 實機驗收。
- 實機驗收（2026-12-27，CDP 讀可見 video，均 readyState 4 且 currentTime 遞增）：
  - 直播：SinParty ourjourneyxoxo 1920x1080；CAM4 OdetteAllenson 1280x720；SOOP 사나이♥ [렐리로즈] 핫한 섹시여캠 리액션 1920x1080；XloveCam Stefanni 640x480；Stripchat 亞洲直播 ShavianMonkfish 720x960。
  - 影片：91短劇「锁情咒」854x480；PopkonTV 短视频 720x1280；肉視頻短劇「叔叔不可以」1283x720（6 集）；KoreanBJ 錄播 1280x720；SOOP 錄播 960x540；PopkonTV 錄播 1920x1080；CamwhoresBay 亞洲錄播 480x360；SOOP 短视频 320x540。
  - 詳細限制（Stripchat 單間 /cam 被 Cloudflare 403、依賴 15 分鐘房間快取；XloveCam 房間可能下線；SOOP 密碼房 CONTENT_LOCKED；SinParty 固定 per_page=20 並逐間核對；91短劇首頁分區卡片需經 heading「全部」進 grid 再點開詳情）見 `SOURCES.md`「v0.6.22 Wave 4／5」。
- 文件：README.md、SOURCES.md 與主計畫 12.1／12.2／12.3／12.7／12.8 已更新。
- 未完成：consult_llm code-review 因瀏覽器 bridge 焦點超時未執行（標記未核驗）。
- Y700 已安裝新版 APK（2026-12-27 20:06，264,180,933 bytes）並部署 75 源；index 75 條全部 enabled／usable，插件中心顯示「已安装 75」、75／75 ready、0 failed（CDP 2026-12-27 20:14 驗證）。

### 0.1 第二輪修復（2026-12-27／28）

- 使用者回報五項：1) 新增「成人直播」分類，直播源選中後直接顯示頻道；2) SOOP 短视频只能看／分頁太少；3) 黃豆、黃果、禁果、帝果移到成人短片；4) RouVideo 不能播放；5) 91視頻讀不到。
- 插件倉結果：`node scripts/build.mjs` 75 plugins v0.6.22；`node --test "tests/*.test.mjs"` 438/438；`node scripts/check-plugin.mjs` 75/75。
- 分類（6 類、75 源、mature 47）：成人短片 15、成人AV 23、成人直播 5（Stripchat 亞洲直播、CAM4、SOOP、XloveCam、SinParty）、成人動漫 5、劇集 25、動漫 2；黃果AI、禁果短劇、黃豆、帝果已移入成人短片；`scripts/build.mjs` 的 `CATEGORIES` 新增 `adult-live`。
- SOOP 短视频：`matchesFocus(row, query)` 支援標題命中（上游 `란제리` 等為標題搜尋 `isHashSearch=0`），首頁分區補上 `more`，列表使用 cursor 分頁；上游實測 sexyDance p1 11／p2 8、bikini p1 17／p2 20、lingerie p1 17／p2 0、sexyCam p1 22／p2 21。
- 91視頻：`detailURL` 補 `&c=1`；`fetchPage` 偵測登入牆（「最新视频仅限登录用户观看…」）回 `INTERACTION_REQUIRED`。Mi 8 新片顯示提示；舊片 `b62165c79819dab1986e` 真機 `media.getDetail`／`resolvePlayback`／`media.prepare` 成功，注入 video 播放 5 秒後 720x402、readyState 4、duration 394.7、currentTime 5.35 遞增。
- 宿主（`.out/upstream-hghub`）：`wire.rs` 的 `Transfer::Bytes` 改 base64 字串、`prelude.js` 加 `bytesToBase64`／`base64ToBytes`；`manager.rs` 以 `stable_revision(dir,id,endpoint)` 取代隨機 uuid、`with_browser_transport`、requirements 加 `transform.segment`；新增 browser transport（`browser.rs`、`network.rs`、`network/api.rs`、`android_browser.rs`、`windows_browser.rs`、`BrowserWebViewPlugin.kt`、`docs/developers/browser-transport.md`）；`model.rs` Meta 新增 `category`／`network`；`media.rs` 圖片快取命中更新 mtime；前端 6 類分類 picker 與直播源直接顯示頻道（`sourceCategories.ts`、`BrowsePages.tsx`、`LiveBrowser.tsx`、`LivePage.tsx`、`refined-pages.css`）。
- 最新宿主 APK：`.out/upstream-hghub/src-tauri/gen/android/app/build/outputs/apk/arm64/debug/app-arm64-debug.apk`，264,114,029 bytes，2026-12-27 22:58:53；Mi 8 安裝時間 2026-12-27 23:00:06（0.0.13）。
- Mi 8 實機驗證：分類 picker 顯示 75 個與 6 類分組；選 CAM4 直接顯示 19 個頻道，點 Domm99 播放 720x1280、readyState 4、currentTime 55 秒、paused false；RouVideo 詳情「雲盤高質露臉洩密！山東青島極品大奶禦姐翟希瑤性愛日常」→ 播放 1280x720 HLS、readyState 4、currentTime 495.77 遞增、duration 592.12；91視頻新片登入牆提示、舊片可播（見上）。
 - 第二輪插件修改已提交（`4c3886b`、`b53f981`）；2027-01-01 的 AGE動漫／青空與 TB372FC 文件修改已提交為 `2e22f28`。

### 0.2 第三輪：連續播放與正式 release 部署（2027-01-02）

- 使用者需求：完全播放一次之後，下次再開要返回最開始。
- 實作（宿主 fork，`.out/upstream-hghub`）：新增 `src/plugins/playbackProgress.ts`；修改 `src/components/VideoSurface.tsx`、`src/plugins/PluginMediaDetail.tsx`、`src/plugins/LibraryPage.tsx`、`src/plugins/ImmersiveHome.tsx`。詳見 `HOST-PATCH.md`「Host 端：播放完成後從頭開始（2027-01-02）」。
- 驗證：`node --experimental-test-module-mocks --test tests/playbackProgress.test.ts tests/*.test.ts` 13/13；`node scripts/.run-playback-restart-dist.mjs` 連續兩次 exit 0（單集播完重開從 0、多集播完清歷史停 ep1/0、詳情頁顯示「立即播放」）。
- 正式 release APK：`hghub-0.0.13-release.apk`，14,693,001 bytes，2027-01-02 17:20:41，SHA-256 `DB82622FF7EABFE73DA6B562B976A30499BFF279FB8E34EB8F12FDA49D011C0F`（v2/v3 verified）；已於 2027-01-02 18:14（UTC 10:14:22Z）上傳覆蓋 GitHub Releases v0.0.13 的 `hghub-0.0.13-release.apk`（前版為 2027-01-01 的 `C64C220B1AEEC1F2110EDF0260FCBF7797F1EC93C4F6A7FAE8F1A9AC6F0E7C99`，Release asset digest 回讀 `sha256:db82622ff7eabfe73da6b562b976a30499bff279fb8e34eb8f12fda49d011c0f`）。README.md 與 HOST-PATCH.md 已更新。
- 部署與實機驗收（保留 App 資料）：Mi 8 `62e1d64c` 與 Y700 `HA2JDK5C` 均安裝官方 release 簽名 APK；兩台插件中心顯示「已安装 75」、v0.6.22，首頁正常載入，Mi 8 收藏仍保留；Y700 個人頁顯示 19 部作品與「插件中心 75 个来源已启用」。
- 插件建置／測試：`node scripts/build.mjs` 75 plugins v0.6.22；`node --test "tests/*.test.mjs"` 446/446 pass；`node scripts/check-plugin.mjs` 75/75。
- 文件更新後由 `node scripts/build.mjs` 同步到 `dist/README.md` 與 `dist/HOST-PATCH.md`。
## 1. 目前狀態：Wave 3 已完成

### 1.1 驗證基線（2026-12-27 實跑）

```powershell
cd E:\ObsidianProjects\ziyun\hghub-hongguo
node scripts/build.mjs           # Built dist/manifest.json with 63 plugins (v0.6.22)
node --test "tests/*.test.mjs"  # tests 305 / pass 305 / fail 0
node scripts/check-plugin.mjs   # 63 個插件合約檢查全過
```

- 插件集共 63 源，全部有 `meta.category`：`adult-short` 8、`adult-av` 19、`adult-anime` 5、`drama` 29、`anime` 2。
- 本文件之前的最新 commit：`60bb052` Fix Fyptt mp4 stream format to progressive、`4372a3c` Add source categories to plugin meta (63 sources)、`3b7bef0` Add SOOP short video source (63 sources)。
- 工作樹應保持乾淨；本文件所在 commit 已與上述本地 commit 一併 push 到 `origin/main`。

### 1.2 Wave 3 完成清單（8 個 HP 站源）

| 站源 | 插件 ID | 檔案 | commit | 驗收／已知限制 |
| --- | --- | --- | --- | --- |
| 123AV | `zhenguojian.av123` | `src/av123.js` | `e9fc43d` | Mi 8 搜尋已驗收。 |
| 91视频 | `zhenguojian.porn91` | `src/porn91.js` | `e8fcc6d` | 列表／分類／搜尋可用；新片站方登入牆回 `INTERACTION_REQUIRED`，14 天前舊片可讀取與播放（2026-12-28 Mi 8 驗證）；詳情 URL 需帶 `&c=1`。 |
| Fansly | `zhenguojian.fansly` | `src/fansly.js` | `0260228` | 搜尋→詳情→MP4 播放已驗收；匿名簽章 API，敏感／付費內容受限。 |
| Hanime.tv | `zhenguojian.hanimetv` | `src/hanime.js` | `044fd51` | 分類→詳情→HLS 720P 播放已驗收；與 Hanime1 是不同站。 |
| Rule34Video | `zhenguojian.rule34video` | `src/rule34video.js` | `8d0c251` | 列表→詳情→MP4 播放已驗收；DDoS-Guard 會因出口 IP 擋（503 wrongip，自簽憑證），見 `e46cc80`。 |
| Iwara | `zhenguojian.iwara` | `src/iwara.js` | `27d6412` | 分類→詳情→540P 播放已驗收；`fileUrl` 需 `X-Version` 簽章。 |
| HentaiHaven | `zhenguojian.hentaihaven` | `src/hentaihaven.js` | `12c0cc6` | 分類→詳情（7 集）→HLS 含音軌已驗收；master 的字幕軌會讓裝置端整個 HLS session 失敗，`transformResource` 已移除字幕 `EXT-X-MEDIA` 行與 `SUBTITLES=` 屬性，因此目前無字幕。 |
| Pornhub Shorties | `zhenguojian.shorties` | `src/shorties.js` | `c62ea1f`／`8bf5b1e` | 分類→信息流→詳情→HLS 含音軌（AAudio `state:started`）已驗收；首頁取 `JSON_SHORTIES` 與 `data-token`，續頁打 `/shorties/get`（需 cookie 與 `X-Request-Token`）。 |

### 1.3 其他已完成項目

- **SOOP 短视频（Wave 4 第 1 站）**：`zhenguojian.soopshortvideo`，`src/soop_shortvideo.js`，commit `3b7bef0`。分類頁「全部片源」→ 三分區（性感舞蹈／比基尼／內衣）載入已驗；詳情→播放尚未在裝置複驗。HP 記事：詳情 API 的 POST 表單必須用宿主 `body: { form: { nTitleNo: id, nApiLevel: 10 } }`，寫 `req.form` 或 URLSearchParams 字串都不會送出表單，SOOP 會回 `-6221`「影片不存在」。
- **小蘋果**：`zhenguojian.apple`，`src/coder98/apple.js`。`a3ff365` 改走 `su.haotv.site` API，`9be21b3` 改媒體主機為 `down.jsybox.com`；Mi 8 已驗收 HLS 播放（CDP 讀到 duration 5713.09s、3840x1636、readyState 4、非廣告）。
- **分類頁站源分組**：`4372a3c`，插件 `meta.category` + 宿主 `sourceCategories.ts`、`BrowsePages.tsx` picker 篩選與分組（詳見計畫 12.9）。分組：成人短片 8／成人AV 19／成人動漫 5／劇集 29／動漫 2；因為 RouVideo 為 incompatible，裝置 picker 只顯示 62 個。
- **Fyptt 播放修復**：`60bb052`，MP4 串流 `format` 由 `mp4` 改為 `progressive`。宿主 `media.playback` 白名單只有 `hls`／`progressive`／`dash`，不合格項目會被 `list()` 靜默丟棄，最後顯示「没有合法可播放流」；Mi 8 已驗收播放與音軌。

### 1.4 裝置、APK 與宿主

- **Mi 8**：`adb -s 62e1d64c`，`com.hghub.player`，63 源；有 Magisk root（`adb shell su -c ...`），App 私有資料可直接讀。
- **Y700**：`adb -s HA2JDK5C`（Lenovo TB323FU），`com.hghub.player`，75 源；無 root（`su` 不存在）。Y700 的 `run-as` 不能直接讀 `/sdcard/Android/data/com.hghub.player/files/hghub-hongguo`（Permission denied），要用 `/data/local/tmp/hghub/` 暫存再由 `run-as` 寫入 `hpp/<id>/plugin.js`。
- **APK**：`E:\ObsidianProjects\ziyun\hghub-hongguo\.out\upstream-hghub\src-tauri\gen\android\app\build\outputs\apk\arm64\debug\app-arm64-debug.apk`，264,212,429 bytes，2026-12-26 14:10:36。
  - Mi 8 已安裝並驗收分類頁與 Fyptt。
  - Y700 已於 2026-12-27 11:35:30 安裝舊 APK（versionName 0.0.13；63 源、RouVideo incompatible），並於 2026-12-27 20:06 更新為含 `transform.segment` 白名單的新 APK（264,180,933 bytes）與 75 源 index（77,282 bytes）；插件中心 75／75 ready、0 failed，分類分組 成人短片 11／成人AV 28／成人動漫 5／劇集 29／動漫 2。
- **宿主 fork**：`.out\upstream-hghub`，分類頁改動目前在工作樹（未提交）；上游宿主 fork 原本就有未提交補丁。只有需要改宿主時才重建，步驟見計畫 12.7。
- **版本提醒**：`src/catalog.json` 仍是 `0.6.22`；不 bump 版本，已安裝裝置不會透過 `updateUrl` 自動更新，只能手動匯入或 run-as 覆蓋。

## 2. Wave 4 範圍與順序

| 順位 | 站源 | HP 檔案 | 型態 | 目前進度 |
| --- | --- | --- | --- | --- |
| 4-1 | SOOP 短视频 | `soop_shortvideo.js` | 短影片 | 完成，2026-12-27 實機驗收（詳情→播放） |
| 4-2 | PopkonTV 短视频 | `popkontv_shortvideo.js` | 短影片 | 完成，2026-12-27 實機驗收 |
| 4-3 | 91短剧 | `drama91.js` | 短劇 | 完成，2026-12-27 實機驗收 |
| 4-4 | 肉视频短剧 | `rouvideo-drama.js` | 短劇 | 完成，2026-12-27 實機驗收（宿主已補 `transform.segment`） |

### 2.1 SOOP 短视频（剩餘：實機複驗）

- 插件：`zhenguojian.soopshortvideo`，`src/soop_shortvideo.js`，`dist/soop_shortvideo.js`。
- 首頁／搜尋：`https://vod.sooplive.co.kr/`、`https://sch.sooplive.co.kr/api.php`。
- 詳情 API：`https://api.m.sooplive.co.kr/station/video/a/view`，POST 用 `body: { form: { nTitleNo: id, nApiLevel: 10 } }`，Referer `https://vod.sooplive.co.kr/player/<id>`。
- 分區：性感舞蹈／比基尼／內衣；只收 CATCH 短影片；分集 ID 為 `影片ID:file_info_key`；輸出 HLS。
- 待做：在 Mi 8／Y700 走一次分類→詳情→播放，確認 POST 表單修正後不再回 -6221；驗收後更新 README／SOURCES 與計畫 12.1、12.2、12.3。

### 2.2 PopkonTV 短视频（下一站）

- HP 源檔案：`E:\ObsidianProjects\ziyun\hp-build\assets\sources\popkontv_shortvideo.js`（10,057 bytes，version 0.0.6，id `popkontv_shortvideo`）。
- 站點：`https://www.popkontv.com/`，API `https://www.popkontv.com/api/proxy/vod/v1`。
- 列表：POST `/api/proxy/vod/v1/list`，body `{ category: 1, groupCode: 20, pageNum, pageSize: 20, sortType: 2, partnerCode: 'P-00001', signId: '' }`；需 `Origin`／`Referer: https://www.popkontv.com`。回應 `statusCd === 'S2000'`，資料在 `data.vodList`（`idx`／`vodTitle`／`thumbnailUrl`／`ago`／`viewCntComma`），總數 `data.totalCnt`。
- 詳情：POST `/detail`，body `{ idx: Number(id) }`；id 為 `^[1-9]\d{0,8}$`，頁面 `https://www.popkontv.com/clip/<id>`。欄位：`pk_code`、`vodTitle`、`vodPoster`、`contentTxt`、`nickName`、`rdate`／`ago`、`viewCnt`、`hashTags`、`vodAddress`。
- 播放：`vodAddress` 必須是 `.mp4`；HP 回 `{ url, format: 'mp4', label: '原画', preferred: true, headers: { Referer: 'https://www.popkontv.com/' } }`。HPP 要注意宿主只接受 `hls`／`progressive`／`dash`，MP4 應回 `progressive`。
- 其他：HP 還有 `/comments`、`/recomments`；封面 `imageHeaders.Referer` 同站。實測時也檢查 CDN 是否需要 Referer。
- catalog 需新增條目，分類建議 `adult-short`（與其他短影片源一致），`mature: true`。

### 2.3 91短剧

- HP 源檔案：`E:\ObsidianProjects\ziyun\hp-build\assets\sources\drama91.js`（14,475 bytes，version 0.0.13，id `drama91`）。
- 站點：`https://91crdjai.com`（homepage／BASE）；作品 id 格式 `^((?:duanju|manju|zhenrenju|shipin)/[1-9]\d*)$`。
- 列表 feeds：`recommend`、`ranking`、`category`（類型 `duanju` 成人短剧／`manju` 成人漫剧／`zhenrenju` 真人剧／`shipin` 成人视频；排序 `hot`／`new`）；另有 `search`。
- 詳情：解析 HTML，主要節點 `.d-poster img`、`#viBody`、`.rv`、`.work-meta`，章節由頁面連結產生；封面使用 `imageDecrypt: { type: 'aes-cbc', key: 'f5d965df75336270', iv: '97b60394abc2fbe1' }`，`imageHeaders.Referer = https://91crdjai.com/`。
- 播放：POST `https://91crdjai.com/api/videos/<numericId>/episodes/<ep>/playback`，`json: {}`，headers `Referer`／`Origin: https://91crdjai.com`。回應需 `status === 1`、`data.id == numericId`、`String(data.n ?? data.ep) == ep`、`data.manifest_method === 'GET'`；取 `data.streams.main`。
  - 若 `data.cdn.m3u8Enabled` 為真，headers 要加 `x-cdn-auth = data.cdn.authKey`、`x-cdn-app = String(data.cdn.app)`（app 需為 1–12 位數字）。
  - 輸出 HLS，HP 的 `fallbackHosts` 為 `{ 'mts.hhjd.mobi': ['ts.zhixunkeji.xyz', 'tx.doudou520.online'] }`，media 的 `requestHeaders` 包含 `x-cdn-auth`／`x-cdn-app`（scope `playback-origin`）。
- HPP 實作時注意宿主沒有 HP 的 `fallbackHosts` 時要自行處理；先量真實上游確認主機是否可用。

### 2.4 肉视频短剧

- HP 源檔案：`E:\ObsidianProjects\ziyun\hp-build\assets\sources\rouvideo-drama.js`（11,129 bytes，version 0.0.3，id `rouvideo-drama`）。
- 站點：`https://rou.video`（homepage `https://rou.video/series`）；category `aiDrama`。
- feeds：`recommend`（只有首頁）、`latest`、`category`（tag 固定以 `AI短劇` 查詢）；search 打 `/search?q=<keyword>&tab=series&page=<page>`。
- 詳情：`https://rou.video/s/<id>`，取 `h1`、`meta[property="og:image"]`、`meta[name="description"]`，以及 `main section` 中 `h2` 為「選集」的容器內 `a[href^="/v/"]`。章節 id 為 10–40 位小寫英數（`/^[a-z0-9]{10,40}$/`），標題需匹配 `第 N 集` 且順序從 1 連續；輸出 chapters（id、title）。
- 播放：`url = https://rou.video/api/hls/<chapterId>`，`format: 'hls'`，headers `Referer: https://rou.video/v/<chapterId>`。
- 圖片：`imageNetwork: { mode: 'browser', origin: 'https://rou.video', domains: ['v.rn252.xyz'] }`，`imageHeaders.Referer = https://rou.video/`。
- **先決條件／風險**：現有 RouVideo 插件 `src/rouvideo.js` 使用 PNG-HLS transform（`TRANSFORM = 'rou-png-hls'`、`pngPayload(bytes)` 解析 PNG `roUd` chunk、內含 zlib/DEFLATE decoder，`meta.requires: [{ type: 'feature', name: 'transform.segment' }]`）。目前宿主 APK 不支援 `feature:transform.segment`，所以 `zhenguojian.rouvideo` 在兩台裝置都是 incompatible（「缺少必需能力 feature:transform.segment」）。若肉视频短剧的 `/api/hls/` 同樣回 PNG 包裝，先決定是否補宿主 `manager.rs` 的 `requirements()` 與 transform.segment 支援，否則插件無法啟用。先實測 `/api/hls/<id>` 的實際 response 再判斷。

## 3. 單站流程（每站照做）

1. 讀 HP 源 `hp-build/assets/sources/<file>.js`，確認站點、API 與登入需求。
2. 先用 curl／瀏覽器量真實上游（列表、詳情、播放位址），再寫程式。
3. 寫 `src/<name>.js`：站點專屬規則留在插件，通用網路／快取／transform 能力用框架。
4. `src/catalog.json` 加條目（`id`、`name`、`source`、`file`、`dist`、`mature`、`category`；目前版本 0.6.22，整包一起升版才 bump）。
5. 寫 `tests/<name>.test.mjs`（mockHost 合約：catalog／search／detail／playback）。
6. 跑 `node scripts/build.mjs` → `node --test "tests/*.test.mjs"` → `node scripts/check-plugin.mjs`。
7. 部署到 Mi 8（或 Y700），實機驗收列表 → 詳情 → 播放。
8. 把已知限制寫進 `README.md` 來源表與 `SOURCES.md`，commit 並 push。

**完成定義**：實機可播，或已記錄明確的上游限制（Cloudflare、登入、地區）。不接受只靠 mock 或靜態解析就宣稱通過。

## 4. 部署與驗證指令備忘

### 4.1 插件部署（Mi 8，有 root）

- App 資料根目錄：`/data/user/0/com.hghub.player`，index 在 `hpp/index.json`，各插件在 `hpp/<plugin-id>/plugin.js`。
- 外部插件檔：`/sdcard/Android/data/com.hghub.player/files/hghub-hongguo/`。
- index 條目形狀：`{ meta: { id, version, updateUrl, ... }, enabled, source, origin, usable, settings, endpoint }`；`source`／`origin` 指向 `content://com.android.externalstorage.documents/document/primary%3AAndroid%2Fdata%2Fcom.hghub.player%2Ffiles%2Fhghub-hongguo%2F<name>.js`。
- 寫入後執行 `adb -s 62e1d64c shell am force-stop com.hghub.player` 再開 App，於插件中心核對「已安裝 N」。
- 讀檔用 `adb exec-out run-as com.hghub.player cat <path>`；`index.json` 必須 UTF-8 無 BOM（PowerShell 重導向會變成 UTF-16LE 導致「插件索引損壞，原文件已保留」）。

### 4.2 插件部署（Y700，無 root）

- 沒有 `su`；`run-as com.hghub.player` 不能讀 `/sdcard/Android/data/...`。
- 做法：`adb -s HA2JDK5C push` dist 到 `/data/local/tmp/hghub/`，再以 `run-as com.hghub.player sh /data/local/tmp/hghub/deploy.sh` 寫入 `hpp/<id>/plugin.js` 與 `hpp/index.json`。
- Y700 目前為 75 條 index（`.local\y700-index-wave45.json`，77,282 bytes；舊 63 條備份於 `.local\y700-index-before-wave45.json` 與裝置 `hpp/index.json.bak-wave45`），部署腳本 `.local\deploy-y700.mjs`。
- 完成後清理 `/data/local/tmp/hghub`。

### 4.3 實機驗證

- 找 WebView pid 後：`adb -s <serial> shell ps -A | findstr com.hghub.player`，再 `adb -s <serial> forward tcp:9333 localabstract:webview_devtools_remote_<pid>`（Y700 本次用 9340；`E:\ObsidianProjects\ziyun\.local\cdp.mjs` 讀 `process.env.CDP_PORT || 9333`）。
- 從 `http://127.0.0.1:<port>/json` 找 `http://tauri.localhost/` 頁面。
- 播放判斷：CDP 讀可見的 `video` 元素（`offsetWidth/Height` 非 0）的 `currentTime` 兩次是否遞增、`duration`、`readyState`、`error`、`videoWidth/Height`；音軌用 `adb shell dumpsys audio` 看 AAudio `state:started`。影片圖層 `screencap` 可能全黑，可用 `screenrecord` 抽幀。
- 靜音鈕用 CDP 找 `[aria-label*="静音"]` 點擊；`uiautomator dump` 可能回舊畫面，不可信。

### 4.4 常見坑（與計畫 12.6 相同）

- 改檔一律用 edit／write 工具；PowerShell `Get-Content`／`Set-Content` 會弄壞中文編碼（U+FFFD）。
- adb 二進位輸出不要用 PowerShell `>` 重導向（會變 UTF-16 壞檔）：先 `adb shell screencap` 到裝置檔案再 pull。
- HLS master 內的字幕軌（`TYPE=SUBTITLES`）會讓裝置端整個 HLS session 失敗，必要時在 `transformResource` 移除。
- 真宿主 `HtmlNode` 沒有 `textContent`（只有 `text()`）；mockHost 較寬鬆，測試通過不代表實機可用。
- 宿主 `media.playback` 只接受 `hls`／`progressive`／`dash`，且 `list()` 會靜默丟棄不合格項目。
- 點擊若讓 SPA 換頁或重載，CDP `Runtime.evaluate` 可能永不回應；改用下一次 evaluate 讀狀態確認。
- 自動更新需要 `meta.updateUrl` 與版本號 bump；手動部署不會自動更新其他裝置。

## 5. 本輪開放問題（2026-12-27 後續）

- Wave 4／5 已完成：SOOP 短视频、91短剧、肉视频短剧、五個直播源與四個錄播源的實機驗收皆完成（見 §0）；肉视频短剧需要的宿主 `transform.segment` 已補進 manager.rs 白名單並重打 APK。
- 插件倉的最新 commit 已 push 到 `origin/main`（含 Wave 4／5、後續修復、連續播放文件與 2027-01-02 部署紀錄）。
- 是否需要 bump `catalog.version`（目前 0.6.22）讓已安裝裝置走 `updateUrl` 自動更新。
- Y700 已於 2026-12-27 更新為 75 源與新版 APK，插件中心 75／75 ready（未逐站重跑播放驗收）。
- 宿主 fork 的改動（分類頁與 `transform.segment` 白名單）目前在工作樹未提交；若要在其他機器重建 APK，需確認補丁位置（計畫 12.7／12.9）。
- Wave 6（推特 X、红迪、电报、myfans.jp、pixivFANBOX）多數需登入或 API 限制，先評估宿主能力。

## 6. 相關檔案

- 插件集說明：`README.md`
- 來源與已知限制：`SOURCES.md`
- 問題修復紀錄：`TROUBLESHOOTING.md`
- 主計畫與環境坑：`E:\ObsidianProjects\ziyun\_analysis\HGhub-真果鑑插件移植計畫-20261130.md`
- 記憶主題：`E:\MemoryVault\.dsh-topics\topics\hghub-hpp-站源遷移計劃-hentai-park.md`
