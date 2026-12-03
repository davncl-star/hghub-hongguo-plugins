# 48 源修復記錄（v0.4.0）

更新日期：2026-12-04
適用版本：v0.4.0
裝置：Neo 7（realme RMX5060，Android 10，arm64-v8a）、MI 8（62e1d64c）
宿主：HGhub com.hghub.player，已套用 host-patch/hghub-cenc.patch

本文件只記錄已有 unit test、dev_host 真上游 smoke、封面 proxy 探測或實機證據的結論。上游封鎖、DNS 失效、HTTP 403/429/522、第三方廣告驗證等非插件邏輯問題，明確列為限制，不偽裝成功。

## 1. 本輪修復範圍

共 17 個來源，分成三組：

| 組別 | 來源 | 數量 |
| --- | --- | --- |
| CoderL98 | 4kav、hanime、pornhub、anfuns、jdys、aowu、hjkk | 7 |
| 小果影視 | beabox、chaoliu、heitao、ikanbot、jinguoduanju、missav | 6 |
| 真果鑑 | guanguo、huaguo、huangdou、maoguo、piguo | 5 |

另外把 src/catalog.json 與全部 48 個外掛的 meta.name／meta.title 移除「真果鑑·」前綴；分類名稱不再出現舊前綴。

## 2. CoderL98 七源

### 2.1 已修復可達

| 來源 | 根因 | 修復 | 證據 |
| --- | --- | --- | --- |
| 4kav | 舊站域名與卡片結構過期 | src/coder98/4kav.js 加入 4k-av.com／www.4k-av.com，改解析 .virow .NTMitem、a[title]、.poster img，舊 endpoint 映射到新域名 | tests/coder98-fix.test.mjs；dev_host 真上游封面 200 image/jpeg；全量 smoke cats=3 items=30 |
| hanime | 舊域名失效、首頁導覽與卡片 selector 過期 | 改用 hanime1.com，改解析 .video-item-container、a.video-link、img.main-thumb，導覽改 #main-nav-home > a.nav-item | unit test；全量 smoke cats=10 items=59 |
| pornhub | HTML parser 例外直接讓列表空白 | src/coder98/pornhub.js 加非空檢查、正則 fallback、isPluginError 判別；PluginError 照常上報 | unit test 覆蓋 parser 拋錯與非 PluginError 降級；全量 smoke cats=5 items=35 |

### 2.2 上游限制，明確回錯

| 來源 | 觀測 | 插件行為 |
| --- | --- | --- |
| anfuns | 同源 JS 挑戰後仍跳第三方 click-v4.junimedclk.com；另有 HTTP 429 | 回 UPSTREAM_ERROR「上游跳轉到第三方廣告驗證…」，非重試 |
| jdys | 302 到第三方 click-v4.plarclck.com | 回 UPSTREAM_ERROR「上游跳轉到第三方廣告驗證…」，非重試 |
| aowu | 三個域名 ENOTFOUND | 回 NETWORK「嗷嗚動漫源站 DNS/連接失敗；備用入口：www.aowudm.com、www.moefun.net」 |
| hjkk | hanjukankan.com 等 ECONNREFUSED | 回 NETWORK「韓劇看看源站無法連接；備用入口：www.hanjukan.com」 |

md5 key 常數 DCC147D11943AF75 是上游公開常數、原插件既有，不是私密憑據。

## 3. 小果影視六源

### 3.1 beabox 封面 XOR data URL

- 根因：上游封面是加密後存成 .txt，raw magic 為 76736673287b7f7375773d78（ASCII vsfs({...）；host 依 text/plain 下載，縮圖失敗。
- 上游依據：beabox-main.js 的 coverAddress() 與前端 index-LnGg00DD.js 解密函式：前 4096 bytes 逐 byte XOR 18，解出 data:mime;base64,...。
- 修復：src/guoapp/beabox.js 加 COVER_TRANSFORM beabox-cover、COVER_XOR_KEY 18、COVER_DECRYPT_BYTES 4096，cover 宣告 transform:{type:'plugin',name:COVER_TRANSFORM}，並實作 transformResource()。
- 驗證：.out/probe-cover.mjs zhenguojian.beabox 回 status=200 contentType=image/jpeg bytes=73997 magic=ffd8ffe000104a4649460001。

### 3.2 chaoliu 絕對 detail URL

- 根因：舊 regex 只認相對 /?zh/..._content/...html；真 HTML .out/chaoliu-mjv011.com.html:205-210 是絕對 https://mjv011.com/zh/chinese_content/345258/PRED-864.html，所有分類 items=null。
- 修復：parseCards() 改以 <div class='post ...'> 區塊為錨點，接受絕對／相對 URL，標題取 h3 內 a，封面取 img src/data-original/data-src。
- 驗證：dev_host cats=10 items=24 category=chinese；封面 proxy status=200 image/jpeg bytes=41474 magic=ffd8ffe000104a4649460001。

### 3.3 jinguoduanju storage 包層

- 根因推斷：HGhub hg.storage.get 回傳 {t:'string',v:'JWT'}，舊 text() 把 token 變成 [object Object]；dev_host 新 storage 無包層所以本機正常。
- 修復：src/guoapp/jinguoduanju.js 加 unwrap()（最多 4 層，支援 {value,obj}／{t,v}），base、token、device、listing cache 全部解包。
- 驗證：unit test 注入包層後，/api/v1/dramas 的 Authorization 為 Bearer wrapped-token；dev_host cats=29 items=24。真機 storage 目前無法讀取，此項為與 qingkong 相同 host 行為的推斷修復，非實機證明。

### 3.4 missav 鏡像與中文 genre

- 根因：missav.live/.ws/.ai、missav123.com 回 Cloudflare Just a moment... 403；社群回報可用鏡像 missav.fans、missav.media。
- 修復：SITES 依序嘗試 missav.fans → missav.media → missav.live → missav.ai → missav.ws；fetchPage() 遇非 CANCELLED／INVALID_ARGUMENT 自動換鏡像並沿用該站封面。
- 第二層根因：.out/missav-genres.html 的分類 link 是絕對 URL，slug 為中文 percent-encode（如 %E9%AB%98%E6%B8%85）或大寫 VR；舊 SLUG 只認小寫 ASCII，所以 cats=0。
- 修復：新增 GENRE_SLUG /^[A-Za-z0-9%][A-Za-z0-9._~%-]{0,127}$/，parseCategories() 接受可選 https?://host/，detail tags 與 catalog.list category 驗證同步改用 GENRE_SLUG。
- 驗證：unit test 兩例（403 換鏡像、中文／VR genre）；dev_host cats=37 items=10 category=VR；封面 proxy status=200 image/jpeg bytes=35955 magic=ffd8ffe000104a4649460001。

### 3.5 heitao / ikanbot

- 初始移植已完成，本輪沒有新根因。全量 smoke：heitao cats=6 items=30、ikanbot cats=11 items=23。

## 4. 真果鑑五源

### 4.1 guanguo

- 根因：無效 subject（最新／玄幻仙侠 實測空陣列）；18 位 Snowflake oneId（例 110000042659853849）超過 MAX_SAFE_INTEGER，被 Number.isSafeInteger 當無效 ID 丟掉，30 筆全消失。
- 修復：CATEGORIES 改為 全部／都市／重生／愛情；validSeries 改 /^[0-9]{1,32}$/。
- 驗證：unit test 絕對封面與 id；.out/verify-run4.txt cats=4 items=30，封面 https://pic.cdn.drama.9ddm.com/...jpg，proxy fetch 200 / 76546 B。

### 4.2 huaguo

- 根因：上游 Xcdn 工作量驗證回 HTTP 408，原本直接失敗。
- 修復：timeouts=30；加入純 JS SHA-256；passXcdnChallenge() 走 GET /__xcdn/captcha/api/init → nonce PoW → verify，用宿主 Cookie 罐重試；fetchText() 遇 408／Bot detection 自動挑戰重試。
- 驗證：unit test 模擬 408→challenge→200，斷言 X-CDN-VERIFY-RESULT 等於 SHA-256(challenge + nonce)，items=1；.out/verify-run3.txt 曾取得 cats=1 items=36、封面 proxy 200 / 150100 B。
- 限制：不穩定。.out/verify-huaguo.txt 最後一次仍 408 / items=0；Xcdn Cookie 未在所有時段生效，不能宣稱已穩定修復。

### 4.3 huangdou

- 根因：舊主站 tideember.cc DNS 失效，xqjurgek.top TLS 憑證過期。
- 修復：官方選線主站改 hdaisp.com，備援 jfcwtmyp.cc／qwyyalez.cc，bases 依次降級，allowed hosts 同步更新。
- 驗證：unit test 兩例（主站 500→備援成功；新主站成功保留備援）；.out/verify-run4.txt cats=6 items=20，CloudFront 封面 proxy 200 / 131658 B；全量 smoke 亦通過。

### 4.4 maoguo

- 根因：官方 API 所有簽章請求回 44010120 验签失败（24 種公式實測皆失敗）。
- 修復：加入公開代理常數與 proxyJSON()；官方驗簽失敗或空 list 時降級到 api.suyanw.cn（鏡像 itapi.top、xiaoqi.icofun.cn），目錄／詳情／搜索都走同一降級路徑。
- 驗證：unit test 目錄＋分集＋播放全非空；.out/verify-run4.txt cats=1 items=10，封面 proxy 200 / 31071 B；全量 smoke 本次 TIMEOUT，但 verify-run4 有成功證據。
- 限制：官方簽章無解，依賴第三方代理；代理失效需再換來源。

### 4.5 piguo

- 根因：CDNLah HTTP 496 PoW 挑戰；真實卡片是純數字 href /644371，標題在 img alt，舊 selector 抓不到。
- 修復：CARD_CLASSES 加 card；passCdnlahChallenge() 做指紋 POST + 16 hex nonce PoW + verify；isDetailHref() 接受純數字；卡片標題回退 img alt；fetchText() 遇 496／CDNLah 挑戰重試。
- 驗證：unit test 兩例（496→PoW→200；真實純數字卡片）；.out/verify-run4.txt cats=9 items=48，首筆 piguo:644371，封面 https://ptt.red/images/node/64/644371.avif?1784187564，proxy 200 image/avif / 25957 B。

## 5. 全量驗證（2026-12-04）

- node --test tests/*.test.mjs：80/80 pass。
- node scripts/check-plugin.mjs：48/48 contract check passed，exit 0。
- scripts/smoke-all.mjs（dev_host 真上游）：48 個插件全部 import=ok；36 個來源取得非空目錄，其餘為已知上游限制或 Timeout。
- 四源修復 smoke：beabox cats=25 items=20、chaoliu cats=10 items=24、jinguoduanju cats=29 items=24、missav cats=37 items=10。
- 封面 proxy 探測：beabox／chaoliu／missav／guanguo／huangdou／maoguo／piguo 均回真實圖片 magic=ffd8ffe0 或 image/avif。

### 5.1 仍受限的來源（非插件邏輯可解）

| 來源 | 結果 | 性質 |
| --- | --- | --- |
| qingkong | NETWORK DNS 解析失敗 | 本次 smoke 時段 DNS 抖動；先前 MI 8 已實機驗證登入與播放 |
| anfuns / jdys | 第三方廣告驗證 302 | 非重試上游錯誤，插件已明確回報 |
| aowu / hjkk / tiantian | DNS／連線失敗 | 已提示備用入口 |
| duanjutt | 所有抽樣分類空列表 | 上游格式或內容為空 |
| saohuo | HTTP 522 | 上游暫時不可用 |
| xiaohys | HTTP 429，非合法 JSON | 上游限流 |
| yeguo | HTTP 404 | 上游介面不可用 |
| huaguo | 最後一次 408 / Timeout | Xcdn 挑戰不穩定，詳見 4.2 |
| maoguo | 本次全量 smoke Timeout | verify-run4 有代理成功證據，代理依賴風險見 4.4 |

## 6. Neo 7 安裝與插件導入

- 安裝 APK：adb -s EU55YLGEL75HAYYH install -r android/HGhub-CENC-arm64-debug.apk，exit 0。
- realme 未驗證應用提醒對話框：adb shell input tap 768 2166 點「仍然安裝」。
- 外部插件目錄：/sdcard/Android/data/com.hghub.player/files/hghub-hongguo/。
- HGhub 會把導入的 JS 複製到內部 hpp/plugin-id/plugin.js；只覆蓋外部檔案不會更新版本。
- 48 檔逐檔導入即可；manifest 預覽導入曾有舊版殘留，建議插件中心 → 導入與訂閱 → 選擇插件文件直接選單一 JS。

## 7. 證據檔案

- .out/verify-run3.txt、.out/verify-run4.txt、.out/verify-huaguo.txt：zhenguo-fix 真上游 dev_host 與封面 proxy 記錄。
- .out/smoke-all-20261204.txt：48 源抽樣列表結果。
- .out/probe-cover.mjs：dev_host import → catalog.getCategories → catalog.list → assets.prepare → fetch 的封面驗證腳本。
- tests/coder98-fix.test.mjs、tests/guoapp6.test.mjs、tests/zhenguo-fix.test.mjs：本輪 17 源回歸測試。
