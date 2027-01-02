# HGhub 真果鑑插件集

75 條站源（v0.6.22）的 HGhub HPP 單檔插件集：真果鑑、CoderL98、小果影視移植，加上自建的 DramasQ、SupJav、JableTV、XVideos 與由 Hentai-Park 站源遷移的英文站源（Wave 4／5 已補齊 PopkonTV 短視頻／錄播、91短劇、肉視頻短劇、KoreanBJ 錄播、SOOP 錄播、CamwhoresBay 亞洲錄播，以及 Stripchat 亞洲直播、CAM4、SOOP、XloveCam、SinParty 五個直播源）。移植規則與完整清單見 `SOURCES.md`。目標平台為 Android。

## 站源與實際網址

每個站源的實際入口（2026-12-21 依插件內 `meta.homepage`、`PROFILE.base` 與主機常量核對）。未特別註明者，上游可達性以 `SOURCES.md` 的對照表為準。

| 站源 | 插件 ID | 實際網址 | 已知限制 |
| --- | --- | --- | --- |
| 紅果 | `zhenguojian.hongguo` | hongguoduanju.com | CENC 加密片需宿主 `cenc` feature 與 host patch，否則插件保持停用。 |
| 青空 | `zhenguojian.qingkong` | www.sorani.net（API api.sorani.cc） | 首次播放前必須在 WebView 完成登入（宿主需支援 `webview` 與 `localStorageKey`）。目錄查詢傳 `enabled=true`、`sortMode=latest`、`sortDesc=true`；首頁三分類各自容錯。上游主機連線逾時時回「青空次元伺服器目前無法連線（api.sorani.cc），請稍後重試」。 |
| AGE動漫 | `zhenguojian.agedm` | m.agedm.io（API api.agedm.io） | 第三方播放器頁只給明文 `Vurl`，需解析成原生 HLS。首頁與分類讀 `/v2/catalog`（目录）、`/v2/update`（一周更新）、`/v2/rank`（排行榜：周榜／月榜／总榜）；排行榜封面以 Baidu gimg proxy 指向 `cdn.aqdstatic.com:966/age/covers/<id>.jpg`。 |
| 51吃瓜 | `zhenguojian.cg51` | 51cg1.com | 分頁只能用站方 `rel=next`；自拼 `/category/<id>/page/N/` 會被站方回 HTTP 410。吃瓜榜單合集貼文的集數以內文貼文計。 |
| 4kav | `zhenguojian.4kav` | 4k-av.com | 移植自 CoderL98/hghub-plugins；上游可達性見 `SOURCES.md`。 |
| 小蘋果 | `zhenguojian.apple` | c.xpgtv.net | 移植自 CoderL98/hghub-plugins；上游可達性見 `SOURCES.md`。 |
| AVToday | `zhenguojian.avtoday` | avtoday.io | v0.6.9 修播放：`episodeId` 去掉 `.html`、空 `m3u8_url` 回退簽名 MP4、列表改打 `/catalog`。 |
| Hanime1 | `zhenguojian.hanime` | hanimeone.me（鏡像） | hanime1.me／hanime1.com 已被 Cloudflare 403，v0.6.18 起改走鏡像。 |
| hdmoli | `zhenguojian.hdmoli` | hdmoli.pro（播放 v.damoli.pro） | 移植自 CoderL98/hghub-plugins；上游可達性見 `SOURCES.md`。 |
| HKDoll | `zhenguojian.hkdoll` | hongkongdollvideo.com | 移植自 CoderL98/hghub-plugins；CDN 常只開 http（https 憑證過期或握手失敗，實測 cdn2020、lj20250710new），插件宣告 `allowInsecureHttp`，播放前先探測原址、失敗才改走 http。 |
| 黃果AI | `zhenguojian.huangguo` | huangguoai.com | 移植自 CoderL98/hghub-plugins；封面主機輪替（pic.jshdwz.cn／pic.hfdqcn.cn 等），全部是同一組 AES-CBC 加密圖，插件對所有 `pic.*` 主機解密。 |
| 金牌影視 | `zhenguojian.jpyy` | www.jiabaide.cn | 移植自 CoderL98/hghub-plugins；上游可達性見 `SOURCES.md`。 |
| 麻豆 | `zhenguojian.madou` | madou.club | 移植自 CoderL98/hghub-plugins；上游可達性見 `SOURCES.md`。 |
| Pornhub | `zhenguojian.pornhub` | cn.pornhub.com | 移植自 CoderL98/hghub-plugins；上游可達性見 `SOURCES.md`。 |
| Pornhub Shorties | `zhenguojian.shorties` | www.pornhub.com/shorties | 移植自 Hentai-Park 的 `shorties.js`；首頁取 `JSON_SHORTIES` 與 `data-token`，續頁打 `/shorties/get`（需 cookie 與 `X-Request-Token`），只收原生 HLS 並優先 720P。 |
| SOOP 短视频 | `zhenguojian.soopshortvideo` | vod.sooplive.co.kr | 移植自 Hentai-Park 的 `soop_shortvideo.js`；目錄／搜尋走 `sch.sooplive.co.kr` 與 `api.m.sooplive.co.kr/station/video/a/view`（POST body 必須用宿主 `body: { form: {...} }` 契約，否則表單不會送出而回 -6221「影片不存在」）；分區性感舞蹈／比基尼／內衣，只收 CATCH 短影片標籤，分集 ID 為 `影片ID:file_info_key`，輸出 HLS。 |
| 農民影視 | `zhenguojian.wwgz` | vip.wwgz.cn | `api.nmvod.me` 已停止解析；v0.6.14 改直連 URL-encoded m3u8。 |
| xHamster | `zhenguojian.xhamster` | zh.xhamster.com | 移植自 CoderL98/hghub-plugins；上游可達性見 `SOURCES.md`。 |
| 芽果 | `zhenguojian.xingya` | app.whjzjx.cn | 移植自 CoderL98/hghub-plugins；上游可達性見 `SOURCES.md`。 |
| 笔盒 | `zhenguojian.beabox` | bh4066.top（beabox.cc、beabox.live） | 需宿主 HTTP cache 且保留 POST body；分類 loader 失敗要拋錯，不能把 `null` 寫進快取。 |
| 潮流AV | `zhenguojian.chaoliu` | mjv011.com | 移植自 CoderL98/hghub-plugins；上游可達性見 `SOURCES.md`。 |
| 黑桃影视 | `zhenguojian.heitao` | heitaodj.com | 主目錄被上游改為會員專享，只保留「免費專區」並給明確付費牆文案。 |
| ikanbot | `zhenguojian.ikanbot` | www.ikanbot.com | v0.6.14 改新版 `/play/<id>`，token 需漸進消耗。 |
| 禁果短剧 | `zhenguojian.jinguoduanju` | jinguoduanju.app | 分類上限由 300 放寬到 5000（上游已 438 筆）。 |
| MissAV | `zhenguojian.missav` | missav.live（missav.fans、missav.media） | genre id 只能編碼一次（中文分區雙重編碼會 404／403）；已移除「獨家」分類。 |
| SupJav | `zhenguojian.supjav` | supjav.com（解析器 lk1.supremejav.com） | 站方 Cloudflare 是 Turnstile managed challenge，需 WebView 通過；播放以 `?l=` token／`?c=` OLID 取線路，並逐線驗證 m3u8。 |
| JableTV | `zhenguojian.jable` | jable.tv | 解析器依真實頁面標記取標題與簡介。 |
| XVideos | `zhenguojian.xvideos` | www.xvideos.com | 排行榜／標籤／搜尋；已過濾 `/tags` 的 A-Z 索引；播放為 progressive MP4。 |
| SpankBang | `zhenguojian.spankbang` | spankbang.com | 直連被 Cloudflare 擋，插件宣告 browser network mode（由 WebView 取頁）。 |
| Eporner | `zhenguojian.eporner` | www.eporner.com | 卡片 slug 用懶惰匹配（貪婪會把結尾斜線吃進 id）；搜尋分頁以 slug 判斷。 |
| Thumbzilla | `zhenguojian.thumbzilla` | www.thumbzilla.com | CDN 逐位元組比對簽章，圖片 URL 不可重新序列化（`=` 變 `%3D` 就 403）；播放清單端點需展開成真正的 HLS。 |
| RedGifs | `zhenguojian.redgifs` | www.redgifs.com | 匿名 temporary token 存 storage（55 分鐘），401 時重取一次。 |
| Fyptt | `zhenguojian.fyptt` | fyptt.to | 短影片 feed 與搜尋，原生播放。 |
| Tik.Porn | `zhenguojian.tikporn` | tik.porn | Next.js feed／搜尋，HLS 播放。 |
| RouVideo | `zhenguojian.rouvideo` | rou.video | HLS 包在 PNG 裡（自訂 chunk `roUd`），playlist／segment 由插件解壓。 |
| SWAG 短影片 | `zhenguojian.swag` | swag.live | HLS AES-128 金鑰被 AES-GCM 包裹，需帶 client／session header 才能解出金鑰。 |
| 黃豆 | `zhenguojian.huangdou` | hdaisp.com | 封面圖床主機輪替：hzlld56.com 回 AES-CBC 密文（插件省略 cover、顯示標題佔位），CloudFront 主機回正常 JPEG。見 `SOURCES.md`。 |
| 劇果 | `zhenguojian.huangju` | huangju.net | 見 `SOURCES.md`。 |
| 野果 | `zhenguojian.yeguo` | ygdj7.com（www.yeguodj.com） | v0.6.2 修新 API host。 |
| 帝果 | `zhenguojian.dsd` | www.dsd.com.se | 見 `SOURCES.md`。 |
| 鬼片 | `zhenguojian.guipian` | guipianwu.com | 見 `SOURCES.md`。 |
| 韓小圈 | `zhenguojian.hanxiaoquan` | www.jennyhow.com | 見 `SOURCES.md`。 |
| 貓果 | `zhenguojian.maoguo` | api-store.qmplaylet.com | 見 `SOURCES.md`。 |
| 飯果 | `zhenguojian.fanguo` | xifan-api-cn.youlishipin.com | 見 `SOURCES.md`。 |
| 觀果 | `zhenguojian.guanguo` | api.drama.9ddm.com | 見 `SOURCES.md`。 |
| 河果 | `zhenguojian.heguo` | www.kuaikaw.cn | 見 `SOURCES.md`。 |
| 星果 | `zhenguojian.xingguo` | read.api.duodutek.com | ID 為 `星果:<bookId>`，以 `getBookInfo` 取真實書名。 |
| 花果 | `zhenguojian.huaguo` | www.zywest263.com | Xcdn PoW（1 天期 Cookie）；`cdn.yddsha2.com` 在部分網路解析到 127.0.0.1，需宿主 DNS fallback；部分片是上游 VIP 廣告佔位，插件直接報「上游僅提供廣告」。 |
| 牛果 | `zhenguojian.niuguo` | ccc.chaojichaojichanga.com:35620 | jx 明文 http 端點會被宿主 URL 政策擋；多線路假分集收斂成單集；djzy-only 片回白話錯誤。 |
| 網果 | `zhenguojian.wangguo` | www.duanju2.com | 新版單檔播放模板：抓 `data-umbra-source` 的 base64 m3u8 與 `/fastplay/<id>m1.html`；詳情讀 `img-box`／`hero[data-bg]`。 |
| 發果 | `zhenguojian.faguo` | www.xzyx168.com | 桌面 UA 被 403，必須用行動版 UA。 |
| 皮果 | `zhenguojian.piguo` | ptt.red | CDNLah 兩段式驗證（先 `/__cdnlah/fp`，被擋才做 PoW）；詳情用根路徑 `/{id}`。 |
| 伍果 | `zhenguojian.wuguo` | www.duanju55.com | 見 `SOURCES.md`。 |
| DramasQ | `zhenguojian.dramasq` | dramasq.com.tr | maccms 模板站：分類 `/vodtype/<id>.html`、詳情 `/voddetail/<id>.html`、播放頁取 `player_aaaa.url`；10 個分類（陸劇／台劇／韓劇／日劇／泰劇／港劇／美劇／电影／綜藝／動漫）。 |
| TubeSafari | `zhenguojian.tubesafari` | tubesafari.com | 聚合站：把多個第三方播放器解析成原生流。 |
| iXXX | `zhenguojian.ixxx` | www.ixxx.com | 聚合站：搜尋表單 POST 後的 303 轉址需手動跟隨；分類只取評分頁的 `/c/` 目錄。 |
| 123AV | `zhenguojian.av123` | 123av.com（播放 sadie-shop.site） | 移植自 Hentai-Park 的 `av123.js`；詳情頁播放清單內嵌在 `x-data`，HLS 先向 sadie 取 token 再選解析度變體。首頁 rec2 推薦（客戶端簽章）與 vtt 字幕未移植。 |
| 91视频 | `zhenguojian.porn91` | 91porn.com | 移植自 Hentai-Park 的 `porn91.js`；列表／分類／搜尋可用，詳情 URL 帶 `&c=1`。站方對新片顯示登入牆「最新视频仅限登录用户观看（發佈超過 14 天後可免登入）」，插件回 `INTERACTION_REQUIRED`「91视频新影片僅開放登入會員觀看（發佈超過 14 天後可免登入）」；14 天前舊片可讀取並可播（Mi 8 實機：720x402 progressive，`readyState` 4、`currentTime` 遞增）。 |
| Fansly | `zhenguojian.fansly` | fansly.com | 移植自 Hentai-Park 的 `fansly.js`；匿名使用 `apiv3` 簽章 API（`clientCheck`／`clientTimestamp`），敏感內容顯示「需登入」、付費內容「需訂閱」，未授權播放回 `CONTENT_LOCKED`／`AUTH_REQUIRED`。 |
| Hanime.tv | `zhenguojian.hanimetv` | hanime.tv | 移植自 Hentai-Park 的 `hanime.js`；目錄一次抓 `guest.freeanimehentai.net/api/v11/search_hvs`（約 3491 部，15 分鐘快取），播放向 `auth.hanime.tv` 握手（AES-256-GCM），取得 HLS 多畫質線路。與既有的 Hanime1 站源並存。 |
| Iwara | `zhenguojian.iwara` | iwara.tv | 移植自 Hentai-Park 的 `iwara.js`；列表／搜尋走 `api.iwara.tv`，播放清單的 `fileUrl` 需以 `X-Version`（最後路徑段＋expires＋鹽值的 SHA-1）簽章後取得，輸出 HLS 多畫質。 |
| HentaiHaven | `zhenguojian.hentaihaven` | hentaihaven.xxx | 移植自 Hentai-Park 的 `hentaihaven.js`；列表／搜尋走 WordPress 風格 `api/manga/`，分集頁由 JSON-LD 取 HLS master。上游字幕軌會讓裝置端 HLS 載入失敗，插件以 `transformResource` 移除字幕軌，只保留影音。 |
| Rule34Video | `zhenguojian.rule34video` | rule34video.com | 移植自 Hentai-Park 的 `rule34video.js`；HTML 服務端渲染，詳情頁標籤取自 flashvars，播放頁收集 `video_url`／`video_url_text` 各畫質變體（只收 `/get_file/*.mp4`），輸出 progressive MP4 並帶 Referer；站點目前由 DDoS-Guard 回 503（wrongip，出口 IP 被封），需換網路或等放行。 |
| PopkonTV 短视频 | `zhenguojian.popkontvshortvideo` | www.popkontv.com/clip | 移植自 Hentai-Park 的 `popkontv_shortvideo.js`；列表／詳情走 POST `/api/proxy/vod/v1/list`、`/detail`（需 Origin／Referer），MP4 以 `progressive` 輸出；熱門／最新／觀看最多三排行。 |
| 91短劇 | `zhenguojian.drama91` | 91crdjai.com | 移植自 Hentai-Park 的 `drama91.js`；封面 AES-128-CBC 解密，四類型 channel（成人短劇／成人漫劇／真人劇／成人影片），播放 POST `/api/videos/<id>/episodes/<n>/playback`，部分線路需帶 `x-cdn-auth`／`x-cdn-app`。 |
| 肉視頻短劇 | `zhenguojian.rouvideodrama` | rou.video/series | 移植自 Hentai-Park 的 `rouvideo-drama.js`；AI 短劇推薦／分類／搜尋，選集 `/v/<id>`，HLS 以 PNG 包裝（`rou-png-hls` transform）；需宿主支援 `feature:transform.segment`。 |
| KoreanBJ 錄播 | `zhenguojian.koreanbjrecording` | koreanbj.club | 移植自 Hentai-Park 的 `koreanbj_recording.js`；`ww1` 域名被 Cloudflare 403，改走 `koreanbj.club`；熱門／最新、搜尋與 MP4／HLS 播放。 |
| SOOP 錄播 | `zhenguojian.sooprecording` | vod.sooplive.co.kr | 移植自 Hentai-Park 的 `soop_recording.js`；以性感舞蹈／比基尼／內衣等主題查詢 `sch.sooplive.co.kr`，詳情走 `api.m.sooplive.co.kr`，只收 REVIEW 類型 VOD，輸出 HLS。 |
| PopkonTV 錄播 | `zhenguojian.popkontvrecording` | www.popkontv.com/vod | 移植自 Hentai-Park 的 `popkontv_recording.js`；推薦錄播列表與搜尋，POST `/api/proxy/vod/v1/list`／`/detail`，原畫 MP4 `progressive` 播放；部分錄像片段很短（實測 8.9 秒）。 |
| CamwhoresBay 亞洲錄播 | `zhenguojian.camwhoresbayrecording` | www.camwhoresbay.com | 移植自 Hentai-Park 的 `camwhoresbay_recording.js`；韓國／日本／中國分類、搜尋與 MP4 播放；不存在的 ID 上游回 403（非 404），插件無法區分時回 `UPSTREAM_ERROR`。 |
| Stripchat 亞洲直播 | `zhenguojian.stripchatasia` | zh.stripchat.com | 移植自 Hentai-Park 的 `stripchat_asia.js`；列表 `/api/front/models` 併三語言 tag，播放解析取 doppiocdn HLS；單間 `/api/front/v2/models/{id}/cam` 會被 Cloudflare 403，解析依賴列表時寫入的 15 分鐘房間快取，過期後需重新列列表。 |
| CAM4 | `zhenguojian.cam4` | www.cam4.com | 移植自 Hentai-Park 的 `cam4.js`；GraphQL POST `/graph` 取直播列表與 cdnURL，HLS 播放。 |
| SOOP | `zhenguojian.sooplive` | play.sooplive.co.kr | 移植自 Hentai-Park 的 `soop.js`；直播解析為 player_live_api 取 token 後 broad_stream_assign，無需 WebSocket；密碼房與非 focus 類別回 `CONTENT_LOCKED`／`AUTH_REQUIRED`。 |
| XloveCam | `zhenguojian.xlovecam` | www.xlovecam.com/en/ | 移植自 Hentai-Park 的 `xlovecam.js`；getGroups 動態分組、onlineList 分頁與 HLS 播放，房間 ID 解析時轉小寫。 |
| SinParty | `zhenguojian.sinparty` | sinparty.com | 移植自 Hentai-Park 的 `sinparty.js`；列表固定帶 `per_page=20`，每頁候選逐間詳情核對（4 併發）後取 edge-cdn2 HLS。 |

### 插件更新來源

自 v0.6.21 建置起，每個 `dist/*.js` 的 `meta` 都帶 `updateUrl`，指向本倉庫：`https://raw.githubusercontent.com/davncl-star/hghub-hongguo-plugins/main/dist/<file>.js`。

- 宿主解析更新地址的順序：`meta.updateUrl` → 導入時的來源 URL → 無（本地導入不檢查）。
- 只接受同 ID、版本更高的更新；`updateUrl` 只決定下載位元組，不換安裝來源。
- 自動檢查同一地址至少間隔 24 小時；「自動安裝」需在設定開啟，播放中會延後到播放結束（`hpp.playback.idle`）。
- `updateUrl` 是 build 時注入的：已裝舊版（無此欄位）的裝置不會自動更新，需先手動導入一次新檔，之後才走這條更新鏈。`raw.githubusercontent.com` 在中國網路可能不可達，需宿主代理設定。

## 站源分類與成人內容標記

`src/catalog.json` 每條站源都有 `category`，build 時寫入 `meta.category`，宿主分類頁的「全部片源」選擇器會依此分成 6 類並可篩選（缺失或未知值歸入「其他」）。目前 75 個：成人短片 15、成人AV 23、成人直播 5、成人動漫 5、劇集 25、動漫 2。五個直播源選中後直接在分類頁顯示頻道列表，不需再點「直播」內容入口。

`mature` 標記的站源會在 build 時寫入 `meta.mature`；宿主「設定 → 顯示成人內容」關閉時，會同時從來源列表與搜尋／分類中隱藏。目前 47 個：51吃瓜、AVToday、Hanime1、HKDoll、黃果AI、黃豆、帝果、麻豆、Pornhub、xHamster、筆盒、潮流AV、黑桃影視、禁果短劇、MissAV、SupJav、JableTV、XVideos、SpankBang、Eporner、Thumbzilla、RedGifs、Fyptt、Tik.Porn、RouVideo、SWAG 短影片、123AV、91视频、Fansly、Hanime.tv、Rule34Video、Iwara、HentaiHaven、Pornhub Shorties、SOOP 短视频、PopkonTV 短视频、91短劇、肉視頻短劇、KoreanBJ 錄播、SOOP 錄播、PopkonTV 錄播、CamwhoresBay 亞洲錄播、Stripchat 亞洲直播、CAM4、SOOP、XloveCam、SinParty。

分類沿用 catalog 的既有標記（由早期上游 meta 累積），不是即時內容掃描；要調整就改 `src/catalog.json` 後重新 `npm run build`。

## 跨源限制（插件端無法修）

- **CDN DNS 被劫持到回環位址**：花果的影片 CDN `cdn.yddsha2.com` 曾以系統 DNS、AliDNS、Cloudflare、doh.pub、8.8.8.8、1.1.1.1 都解析成 `127.0.0.1`，只有 114.114.114.114 回真實公網 IP。宿主 `network_policy.rs` 已加 DNS fallback（解析出回環／未指定位址時改問 114.114.114.114、223.5.5.5）；沒有這個 host patch 的宿主會顯示「連接失敗」。
- **VIP 廣告佔位**：花果部分片的上游詳情只有一個「全集」，播放器指向同一支廣告 m3u8（路徑 `/share/<id>/0/…`）。這是上游行為；插件現在明確報「花果上游僅提供廣告，無法播放」，不播廣告。
- **上游 403／522／302／改版**：部分站源被 Cloudflare 或站方限制，插件只能如實回錯。
- **上游主機連線逾時（青空）**：2027-01-01 22:00–23:07 實測 `api.sorani.cc`、`www.sorani.net` 解析到 `189.24.119.119／189.24.119.120`，從 PC 與 Mi 8 對 TCP 443 皆逾時（curl exit 28、HTTP 000）；其他公開客戶端也使用同一組 API 網域。此為站方／網路可達性問題，插件只能如實回錯。
- **已移除**：小紅影視（全站廣告閘門，純 HTTP 客戶端無法通過）、絕對影視（依指示刪除）。
- **宿主前提**：CENC、WebView 登入、圖片 singleflight、取消熔斷的 patch 見 `HOST-PATCH.md`；未套用時相應能力不可用。

## 需求

- 已套用 `host-patch/hghub-cenc.patch`、`host-patch/hghub-cancel-fault.patch` 與 `host-patch/hghub-image-singleflight.patch` 的 HGhub；三者分別處理 CENC／WebView／首頁排版、取消請求誤熔斷，以及圖片重複下載與在飛下載被取消。
- 宿主須宣告 `cenc` feature；未套用 host patch 時，紅果外掛會保持停用。
 - RouVideo 與肉視頻短劇需要宿主宣告 `transform.segment` feature；宿主 fork 已在 `hpp/src/manager.rs` 的 requirements 白名單加入 `transform.segment`，另含 base64 位元組橋接、browser transport、`stable_revision`、`meta.category`／`meta.network`、分類頁 6 類（含成人直播）、直播源直接顯示頻道與「完全播放一次後，下次從頭開始」的連續播放邏輯。正式簽名 release APK（0.0.13，arm64，14,693,001 bytes）見 https://github.com/davncl-star/hghub-hongguo-plugins/releases/tag/v0.0.13；未包含此改動的舊宿主會顯示不兼容。
- 青空登入須宿主支援 `webview` 與 `localStorageKey` 完成條件。
- 分類首頁每類 5 項、每源 3 併發與跨重啟緩存／缓存清理需 HGhub 0.0.13；AVToday 播放修正只依 HPP 1.0。

## HGhub 宿主修改

本插件集曾修改 HGhub host。修改基於 commit `9a2585edd21ed6117625d97894290d6c6558f2b5`（HGhub 0.0.6），共 17 個檔案（384 insertions / 30 deletions）；完整 diff 見 `host-patch/hghub-cenc.patch`，逐檔說明見 `HOST-PATCH.md`。正式簽名的修改版 APK 見 GitHub Releases：https://github.com/davncl-star/hghub-hongguo-plugins/releases/tag/v0.0.13（`hghub-0.0.13-release.apk`，SHA-256 `DB82622FF7EABFE73DA6B562B976A30499BFF279FB8E34EB8F12FDA49D011C0F`）。此為 2027-01-02 重新簽發、含「播放完成後從頭開始」修正的版本，已於 2027-01-02 18:14（UTC 10:14:22Z）上傳覆蓋 Release asset（前版為 `C64C220B1AEEC1F2110EDF0260FCBF7797F1EC93C4F6A7FAE8F1A9AC6F0E7C99`）。

- **CENC 解密（紅果）**：`src-tauri/crates/hpp/src/media/cenc.rs`（新增 AES-128-CTR 解密）、`media.rs`（128 MiB CENC 緩衝與 proxy 分支）、`model.rs`（`decryption` 欄位驗證）、`manager.rs`（`cenc` feature）、`Cargo.toml` / 兩份 `Cargo.lock`、`src/plugins/protocol.ts`、`src-tauri/crates/hpp/src/prelude.js`、`docs/plugin-protocol/09-media-transport.md`、`docs/developers/status.md`。
- **WebView 登入（青空）**：`src-tauri/crates/hpp/src/web_login.rs`（`local_storage_key` / `local_storage`）、`src-tauri/crates/hpp/src/runtime.rs`（回傳 `localStorage`）、`src-tauri/src/windows_login.rs`、`src-tauri/android/LoginWebViewActivity.kt`（`evaluateJavascript` 抓取 `sorani_auth_token`）。
- **排版**：`docs/plugin-protocol/05-content-model.md` §3.1 與 `src/plugins/plugins.css`（推薦分區每行最多 2 張卡片）。
- **取消請求不再算故障**：`host-patch/hghub-cancel-fault.patch`（單檔 `src-tauri/crates/hpp/src/runtime.rs`，+18 / -1）。前端切換片源／分頁會批量取消在飛請求，宿主把「取消造成的中斷」誤計為插件故障，連續 3 次就熔斷成「运行时连续故障，已停止」。修補後取消不計數，真實例外照舊熔斷。根因與 A/B 證據見 `FIXES-host-cancel-fault.md`。
- **圖片 singleflight**：`host-patch/hghub-image-singleflight.patch`。同 key 封面只下載／transform 一次，共享下載脫離卡片 session，切源不取消落盤；等待端用 Tokio `watch` channel。根因與實測見 `FIXES-v068.md`。
- **0.0.13 瀏覽與緩存**：`host-patch/hghub-v0013-complete.patch` 是相對 0.0.6 的完整工作樹 diff，已包含上述三個 patch，切勿重複套用。內容包含分類每類 5 項、每源 3 併發 FIFO、跨重啟 HTTP／metadata 緩存、設置緩存清理與 AVToday 配套 host 修正。
 - **播完從頭開始**：`src/plugins/playbackProgress.ts`、`src/components/VideoSurface.tsx`、`src/plugins/PluginMediaDetail.tsx`、`src/plugins/LibraryPage.tsx`、`src/plugins/ImmersiveHome.tsx`。單集或隊列播完後清除續播進度並回到首集 0 秒，片庫顯示「从头开始」；詳見 `HOST-PATCH.md`。

## 安裝

1. 安裝宿主：從 https://github.com/davncl-star/hghub-hongguo-plugins/releases/tag/v0.0.13 下載 `hghub-0.0.13-release.apk`（arm64-v8a）。若手機上已有舊的 Android Debug 金鑰簽名版，因簽名不同必須先卸載（會清除 App 內資料、插件與登入狀態）再安裝。
2. 建置插件：`npm run build`
3. 一次導入全部 75 個插件：在 HGhub「插件中心 → 导入与订阅」的「从网址导入插件或订阅列表」輸入 `https://raw.githubusercontent.com/davncl-star/hghub-hongguo-plugins/main/dist/manifest.json`，按「读取列表或插件」，預覽後勾選「全选可安装条目」及「导入所选插件（75）」。此清單的 `url` 為相對路徑，會相對於 `dist/manifest.json` 解析到同目錄的 75 個 JS，無須逐檔導入。
4. 無法連 `raw.githubusercontent.com` 時，改用可達的代理／鏡像，或將 `dist` 目錄整體傳到 Android 裝置，在「插件中心 → 导入与订阅 → 选择列表所在目录」授權 dist 目錄後選擇 `manifest.json`；也可用「选择插件文件」逐檔選擇單一 JS。
5. 新手機安裝後預設關閉「显示成人内容」，47 個 `mature` 站源會被隱藏；到「設定 → 显示成人内容」開啟後即可看到全部 75 個來源。
6. 確認所需來源（例如 `紅果`、`青空`、`AGE動漫`、`51吃瓜`）狀態為已就緒。
7. 青空第一次播放前，從插件頁完成 WebView 登入。

若 manifest 預覽顯示舊版殘留或條目錯誤，可用「选择插件文件」直接選擇單一 JS。若更新後仍顯示舊版，依 `TROUBLESHOOTING.md` 覆蓋 app 內部 `hpp/<plugin-id>/plugin.js`。

Android app-specific 路徑：`/sdcard/Android/data/com.hghub.player/files/hghub-hongguo/`。

### Lenovo TB372FC 黑屏（DuraSpeed）

TB372FC（Lenovo，Android 14，`HA1VQM1G`）解鎖後開啟 HGhub 只有黑屏時，先確認是否為系統 DuraSpeed 把 `com.hghub.player` 放進 suppress list，導致 WebView 的 `SandboxedProcessService` 無法啟動。2027-01-02 實機成功的處理序列：

```powershell
adb -s HA1VQM1G shell "dumpsys duraspeed addwhitelist com.hghub.player"
adb -s HA1VQM1G shell "input keyevent KEYCODE_HOME"
adb -s HA1VQM1G shell "monkey -p com.hghub.player -c android.intent.category.LAUNCHER 1"
adb -s HA1VQM1G shell "am force-stop com.hghub.player"
adb -s HA1VQM1G shell "monkey -p com.hghub.player -c android.intent.category.LAUNCHER 1"
```

`dumpsys duraspeed addwhitelist` 只寫入 system_server 記憶體（此機沒有 `/system/etc/duraspeed/configuration.xml`，也無 root），重開機後白名單會消失；若再次黑屏，重跑上述指令即可。完整根因、logcat 證據與限制見 `HOST-PATCH.md`。

## 驗證

```powershell
npm test
npm run build
npm run check
npm run test:quickjs
```

CENC host 整合測試需額外提供真實 fixture：

```powershell
$env:HGHUB_DEV_HOST = '<patched dev_host.exe>'
$env:HGHUB_CENC_FIXTURE = '<encrypted.mp4>'
$env:HGHUB_CENC_EXPECTED = '<decrypted.mp4>'
$env:HGHUB_CENC_KEY = '<32 hex key>'
npm run test:cenc-host
```

## 已驗證

- 真實上游：紅果 24 部目錄、78 集詳情、2 個 HEVC CENC variant。
- QuickJS：工廠、catalog/search/detail/playback 與 host fetch bridge。
- Rust host：真實 CENC MP4 解密、Range 206、全檔 SHA256。
- FFprobe／FFmpeg：HEVC 1080x1920、AAC、158.104671 秒，前 2 秒解碼無錯誤。
- Android ARM64 建置：NDK 28.2、Rust target、workspace portable libclang 與 Gradle 組裝通過。
- Android 實機播放：MI 8 / Android 10 / arm64-v8a 通過，含播放、切集、拖動、背景恢復與自動連播，詳見 `ANDROID-ACCEPTANCE.md`。
- 青空：WebView 登入、localStorage token 保存與播放已於 MI 8 實機驗證，詳見 `LOGIN-FIX.md`、`PLAYBACK-FIX.md`。
- AGE：第三方播放器頁的明文 `Vurl` 解析為原生 HLS，使用者於 2026-12-02 確認問題已解決，詳見 `AGEDM-HLS.md`。
- 51吃瓜：v0.2.2 修復分類縮圖誤抓廣告封面，並實機確認成功，詳見 `CG51.md`。
- v0.2.2 回歸：32 個 unit tests、四源合約檢查、51cg 真實上游列表與封面 host 變換全過。
- v0.3.0：58 個 unit tests、48 源合約檢查全過；真實上游 QuickJS 抽測見 `.out/smoke-*.txt`。多數新增來源可達，部分受限於上游 DNS／403／522／302 或站點改版，插件端無法修復。舊版的「16 源未通過」清單只適用 2026-12-02 時點，v0.4.0 現況見 `SOURCES.md`。
- v0.4.0：80 個 unit tests、48/48 合約檢查全過；17 個來源的根因與修復見 `FIXES-v040.md`。48 個插件全部 import=ok，36 源取得非空目錄；其餘受限於上游 DNS／403／429／522／302、廣告跳轉或 PoW 挑戰，插件已明確回錯。全部分類名稱已移除「真果鑑·」前綴。
- v0.6.2：再移除 saohuo／tiantian 兩源（42 源）；修復 yeguo 新 API host、wangguo 真站 DOM、hanime 泡麵番、beabox 主頁分類。80/80 unit tests、合約全過；改動見 `FIXES-v060.md`。真上游以 curl/Python 解密佐證；後續筆盒列表問題由 v0.6.3 修正並完成實機驗收。
- v0.6.3：筆盒分類改打上游 `/vod/search`，不再用全域最新頁過濾；分類上限 24 → 64，首頁三區並行，補游標分頁與 HTML 清洗。84/84 unit tests、42/42 合約檢查；dev_host 實測 38 個分類、分類頁 20 筆。使用者於 2026-12-04 在 neo 7 實機測試後確認未發現問題。量化證據見 `FIXES-v063.md`。
- v0.6.4：新增共用快取 helper 與 SWR 背景更新，重構六處既有快取，一般封面 ImageRef 穩定性（4 源）。91/91 unit tests、42/42 合約檢查；改動與驗證見 `FIXES-v064-cache.md`。
- v0.6.5：41 個匿名只讀 GET 補宿主 HTTP cache 參數（`credentials: omit` + `cache` 300 秒、500 秒 SWR，stale 24 小時）；帶 token／cookie 的 GET 與 POST 不動。42 源升 0.6.5；改動見 `FIXES-v065.md`。
- v0.6.6：修復切換到筆盒後「連續故障，已停止」—— `fetchRaw` 改為匿名 GET 才帶 cache，beabox 的 `/api/*` POST 恢復 `body`，避免宿主 runtime 連續 pump 失敗計數。91/91 unit tests、42/42 合約檢查；改動見 `FIXES-v066.md`。
- v0.6.7：筆盒新增持久化診斷日誌（`guoapp.beabox.diag`，環形保留 150 筆、7 天 TTL），記錄請求、耗時、錯誤碼、入口呼叫與最近 5 筆上下文；插件設定可關閉。92/92 unit tests、42/42 合約檢查；改動見 `FIXES-v067.md`。
- v0.6.8：筆盒大封面 transform 改為只解密前 4096 bytes 並分段轉 ASCII，首頁單標籤失敗不再拖垮全首頁，詳情 60 秒快取；宿主 0.0.12 增加圖片 singleflight 與 detached 下載。93/93 unit tests、42/42 合約檢查；真上游暖快取 24ms。改動見 `FIXES-v068.md`。
- v0.6.9：AVToday 播放修正——`episodeId` 移除 `.html`、空 `m3u8_url` 回退簽名 MP4、列表改打 `/catalog` 並歸一化 `/*/` 路徑。98/98 unit tests、42/42 合約檢查；真上游 `/cht/video/DLDSS-592.html` 詳情成功、播放回 progressive MP4，HEAD 200。42 源同步 0.6.9。改動見 `FIXES-v069.md`；宿主 0.0.13 同步加入分類首頁每類 5 項、每源 3 併發與跨重啟 HTTP 緩存。
- v0.6.10：Y700 筆盒分類修復——分類 loader 兩路來源都失敗時改拋 `UPSTREAM_ERROR`，不再把 `null` 寫進快取；讀到舊 `null`／空陣列立即 `invalidate('tags')` 後重試。104/104 unit tests、42/42 合約檢查；MI 8 與 Y700 實機均為 42 插件 v0.6.10，兩機筆盒分類各取回 38 筆（storage `at` 分別為 2026-12-05 21:07 與 20:35），Y700 舊插件組備份後刪除重建。改動見 `FIXES-v0610.md`。
- v0.6.11：四源解析修復——牛果 jx 明文 http 端點被宿主 URL 政策擋下（報「資源地址協議或信息不合法」），改為吞掉該錯誤並把多線路假分集收斂成單集「全集」；網果換新版單檔播放模板，改抓 `data-umbra-source` 的 base64 m3u8 與 `/fastplay/<id>m1.html`；發果桌面 UA 被 403、卡片 class 被混淆，UA 改行動版並補新 class 與 base64 播放源；皮果詳情改根路徑 `/{id}`、分集錨點改 `/<id>/<line>/<ep>`。104/104 unit tests、42/42 合約檢查；dev_host 四源 list→detail→playback 全通，MI 8 與 Y700 已裝 42 插件 v0.6.11。改動見 `FIXES-v0611.md`。
- v0.6.13：皮果 CDNLah 驗證拆兩段——先只打指紋 `/__cdnlah/fp`，被擋才做工作量驗證，且 PoW 狀態可跨呼叫續算（`cdnlah.pow`，TTL 15 分鐘，單次最多 24 秒預算），`meta.timeouts` 改 `{read: 30, playback: 60}`；網果詳情改抓 `img-box`／`hero[data-bg]` 並以 `_` 切掉站點後綴；牛果 djzy-only 片改白話錯誤並標 `retryable: false`。附帶宿主前端片源標籤改版（最近 5 顆 chip + 地球鈕每行 3 個的彈窗，APK 0.0.13 重打）。105/105 unit tests、42/42 合約檢查；MI 8 實機四源 list→detail→play 全通，djzy-only 片顯示新文案。改動見 `FIXES-v0613.md`。
- v0.6.14：農民影視改為直連 URL-encoded m3u8（不再依賴已停止解析的 `api.nmvod.me`）；黑桃影視主目錄被上游改會員專享，新增「免費專區」分類與首頁區塊並給明確付費牆文案；ikanbot 改新版 `/play/<id>`、漸進消耗 token、`resData` 陣列解析；小紅影視判定為上游 JS 挑戰＋廣告閘門（插件如實報錯、停用重試）；依指示刪除絕對影視（42→41 源）。104/104 unit tests、41/41 合約檢查；MI 8 實機黑桃免費專區可播。改動見 `FIXES-v0614.md`。
- v0.6.15：依指示刪除小紅影視（上游全站廣告閘門，純 HTTP 客戶端無法通過，保留只會持續報錯），站源 41→40。改動見 `FIXES-v0615.md`。
- v0.6.16：星果 ID 改 `星果:<bookId>`（不再把簡介塞進 ID）並以 `getBookInfo` 取真實書名、hasMore 以原始筆數判斷；劇果 CloudFront cookie 改讀 `response.setCookies`；MissAV 播放改通用 m3u8 擷取。
- v0.6.17：MissAV 分類 genre id 雙重編碼修正（`genrePath()` 只編一次，中文分區不再 404／403）。改動見 `FIXES-v0617.md`。
- v0.6.19：花果 Xcdn 驗證改為分塊續算（進度存 storage，跨呼叫完成後取得 1 天期 Cookie），詳情頁改版同步（`/zywplay/` 分集、`h1.title`、`content__thumb`）；51cg 吃瓜榜單合集貼文把內文貼文視為集數；MissAV 移除「獨家」分類。改動見 `FIXES-v0619.md`。
- v0.6.21：花果卡片集數角標改嚴格解析（「更221集」→221；「已完结」不再顯示 1 集）；花果 VIP 廣告佔位改明確報錯「上游僅提供廣告」不播廣告；51cg 分頁改用站方 `rel=next`（自拼 page/N 會 410）。105/105 unit tests。
- v0.6.21（2026-12-12）三源修復：玩偶姐姐的 CDN `t33.cdn2020.com` https 握手失敗、同路徑 http 回 200（PC 與裝置都實測），插件宣告 `allowInsecureHttp` 並改寫成 http；黃豆的播放流誤宣告 `decryption: {scheme: "aes-128"}`，宿主只接受 `cenc`，整條流被丟棄而顯示「沒有合法可播放流」，移除宣告後恢復（標準 HLS AES-128 由播放器處理、宿主代理密鑰）；黃果封面主機新增 `pic.hfdqcn.cn` 等輪替，規則改為所有 `pic.*` 主機都套同一組 AES-CBC。驗證：dev_host 與 MI 8／Y700 WebView 回讀，黃果封面實際載入 1086x1448，黃豆／玩偶 `media.prepare` 成功。
- v0.6.21 設定頁站源管理與成人屏蔽（2026-12-10）：宿主設定頁新增「內容源」清單，可直接開關既有站源（走 `hpp_manage` 的 `enable`）；插件 meta 由 build 注入 `updateUrl`（本倉庫 raw dist）與 `mature`（catalog 12 源）。MI 8 實機：Hanime1 開關切換顯示已停用／已啟用；關閉「顯示成人內容」後 mature 源從清單消失，重開恢復。
- v0.6.18：Hanime1 改走可訪問鏡像 `hanimeone.me`（hanime1.me／hanime1.com 已被 Cloudflare 403），並補搜尋頁卡片解析與 `<source>` 播放解析；劇果分類上限由 300 放寬到 5000（上游已 438 筆，原本直接報分類錯誤）。改動見 `FIXES-v0618.md`。
- 2026-12-13 → 12-21（v0.6.22 版本線，未再 bump 版本）：站源 41 → 54，新增 DramasQ、SupJav、JableTV、XVideos、SpankBang、Eporner、Thumbzilla、RedGifs、Fyptt、Tik.Porn、RouVideo、SWAG 短影片、TubeSafari 與 iXXX。期間修正：iXXX 搜尋 303 需手動跟隨、Thumbzilla 播放清單端點展開為 HLS 且縮圖簽章 URL 不可重新序列化（`=` → `%3D` 會 403）、SpankBang 改 browser network mode、XVideos 移除 A-Z 標籤索引。Thumbzilla 列表／詳情縮圖與上述站源已在 MI 8 實機驗收，全倉 223 unit tests 通過。
- 2026-12-21 → 12-24（v0.6.22 版本線）：站源 54 → 63，新增 123AV、91视频、Fansly、Hanime.tv、Rule34Video、Iwara、HentaiHaven、Pornhub Shorties、SOOP 短视频；小蘋果改走 `su.haotv.site` API 與 `down.jsybox.com` HLS（`s1.xpgtv.netnb.suadio.store` 是 195.5s 廣告誘餌）。303/303 unit tests、63/63 合約檢查；Mi 8 已裝 63 插件。HentaiHaven 以 `transformResource` 移除字幕軌才能在裝置播放；Pornhub Shorties 為 feed 信息流，需 cookie 與 `X-Request-Token`；SOOP 短视频詳情依賴宿主 POST `body: { form }` 契約，修正後待實機複驗。改動見 `SOURCES.md`。
- 2026-12-26（v0.6.22 版本線）：63 個站源加上分類標記（`adult-short` 成人短片 8、`adult-av` 成人AV 19、`adult-anime` 成人動漫 5、`drama` 劇集 29、`anime` 動漫 2），build 注入 `meta.category`；宿主分類頁「全部片源」分組與篩選。305/305 unit tests、63/63 合約檢查；Mi 8 實機驗證。站源分類見 `SOURCES.md`。
- 2026-12-27（v0.6.22 版本線）：修正 Fyptt 播放串流 `format` 由無效的 `mp4` 改為 `progressive`（宿主 `media.playback` 只接受 `hls`／`progressive`／`dash`，無效流會被靜默丟棄，使用者端顯示「没有合法可播放流」）。305/305 unit tests、63/63 合約檢查；Mi 8 實機詳情→播放含音軌已驗收。改動見 `SOURCES.md`。
- 2026-12-27 Wave 4／5（v0.6.22 版本線）：站源 63 → 75；新增 PopkonTV 短视频、91短劇、肉視頻短劇、KoreanBJ 錄播、SOOP 錄播、PopkonTV 錄播、CamwhoresBay 亞洲錄播、Stripchat 亞洲直播、CAM4、SOOP、XloveCam、SinParty。430/430 unit tests、75/75 合約檢查；宿主 fork 補 `transform.segment` 白名單並重建 APK，Mi 8 已裝 75 插件並完成五個直播源、91短劇、PopkonTV 短视频／錄播、肉視頻短劇、KoreanBJ 錄播、SOOP 錄播、CamwhoresBay 亞洲錄播、SOOP 短视频的實機播放驗收（詳見 `SOURCES.md` 與 `WAVE4-HANDOFF.md`）。
- 2026-12-28 第二輪修復（v0.6.22 版本線）：新增「成人直播」分類（6 類、75 源：成人短片 15／成人AV 23／成人直播 5／成人動漫 5／劇集 25／動漫 2），直播源選中後直接顯示頻道；黃果AI、禁果短劇、黃豆、帝果移入成人短片；SOOP 短视频改用標題搜尋與 cursor 分頁；91視頻詳情補 `&c=1`、新片登入牆改回 `INTERACTION_REQUIRED`、舊片可播；RouVideo 在新 APK 可播。438/438 unit tests、75/75 合約檢查；最新宿主 APK 264,114,029 bytes（0.0.13）已安裝 Mi 8 並實機驗證，詳見 `SOURCES.md`、`HOST-PATCH.md` 與 `WAVE4-HANDOFF.md`。
- 2027-01-01（v0.6.22 版本線）：AGE動漫改讀 `/v2/catalog`、`/v2/update`、`/v2/rank`，首頁改為「目录」「一周更新」「排行榜 · 周榜／月榜／总榜」五段，分類與分頁同步改造；真實上游驗證五段筆數 10／24／50／50／50，446/446 unit tests、75/75 合約檢查通過，QuickJS 整合測試通過，Mi 8 實機畫面確認。青空目錄查詢補 `enabled=true`、`sortMode=latest`、`sortDesc=true`，首頁三分類獨立容錯，並將 HTTP timeoutMs 調為 8000 以在宿主 20 秒上限前回報上游超時；因 `api.sorani.cc`／`www.sorani.net` TCP 443 逾時，目前無法驗證列表成功。插件已部署至 Mi 8 `62e1d64c`、Y700 `HA2JDK5C` 與 TB372FC `HA1VQM1G`（75 插件、index 75 筆全部啟用）。
 - 2027-01-02（v0.6.22 版本線）：修正宿主連續播放邏輯——完全播放一次後，下次再開從最開始（0 秒），片庫已播完項目顯示「从头开始」並清除續播進度；前端單元測試 13/13、瀏覽器實測 3 項通過。重新簽發正式 release APK `hghub-0.0.13-release.apk`（14,693,001 bytes，SHA-256 `DB82622FF7EABFE73DA6B562B976A30499BFF279FB8E34EB8F12FDA49D011C0F`）並部署至 Mi 8 `62e1d64c`、Y700 `HA2JDK5C`：兩台均保留 App 資料，插件中心顯示 75 個來源已啟用、v0.6.22；同日 18:14 已上傳覆蓋 GitHub Releases v0.0.13 的 APK asset。446/446 unit tests、75/75 合約檢查通過。詳見 `HOST-PATCH.md`。

## 文件

- `PLUGIN-DEVELOPMENT.md`：結合 HGhub 0.0.13／HPP protocol 1 的插件開發手冊，含最小範例、資料模型、能力、快取、CENC、平台限制與驗收清單；完整範例見 [`examples/demo-source.js`](examples/demo-source.js)。
- `SOURCES.md`：75 源清單、移植規則、驗證層級，以及 v0.3.0「16 源未通過」的逐源現況對照表。
- `WAVE4-HANDOFF.md`：Wave 4／5（2026-12-27）完成紀錄、實機驗證證據與接手注意事項。
- `TROUBLESHOOTING.md`：完整問題根因與修復記錄。
- `FIXES-v040.md`：v0.4.0 的 17 源修復、全量驗證與限制清單。
- `FIXES-v050.md · FIXES-v060.md · FIXES-v061.md · FIXES-v062.md · FIXES-v063.md`：v0.6.2 四源移除與四源修復、筆盒分類與 gzip／PoW 修正、v0.6.3 筆盒列表完整性與速度的源碼改動、證據與誠實邊界。
- `FIXES-v064-cache.md`：v0.6.4 快取 helper 與 SWR；`FIXES-v065.md`：41 個匿名只讀 GET 補 host HTTP cache 參數；`FIXES-v066.md`：筆盒熔斷修復；`FIXES-v067.md`：筆盒診斷日誌與拉取方法；`FIXES-v068.md`：筆盒縮圖／詳情修正與宿主圖片 singleflight；`FIXES-v069.md`：AVToday 播放修正；`FIXES-v0610.md`：Y700 筆盒分類 null 快取修正；`FIXES-v0611.md`：網果／發果／皮果／牛果四源解析修復；`FIXES-v0613.md`：皮果 CDNLah 兩段式驗證、網果標題／封面、牛果錯誤文案與片源標籤改版；`FIXES-v0614.md`：農民／黑桃／ikanbot 修復與絕對影視移除；`FIXES-v0615.md`：小紅影視移除。
- `QINGKONG-TEST.md`：青空站源測試。
- `LOGIN-AND-AGEDM.md`：青空登入設計搜尋與 AGE 加入記錄。
- `LOGIN-FIX.md`、`PLAYBACK-FIX.md`：青空登入與播放修復。
- `AGEDM-HLS.md`：AGE 原生 HLS 解析。
- `CG51.md`：51吃瓜站源與封面修復。
- `ANDROID-BUILD.md`：Android 建置。
- `ANDROID-ACCEPTANCE.md`：實機驗收。
- `HOST-PATCH.md`：HGhub host patch 說明（CENC、WebView 登入、排版 17 檔 + 取消熔斷 1 檔 + 圖片快取／首頁載入）。
- `FIXES-host-cancel-fault.md`：宿主「連續故障，已停止」的根因、真機證據與 baseline/patched A/B 結果。
- `FIXES-host-cache-home.md`：宿主圖片磁碟快取與首頁載入（APK 0.0.8 → 0.0.11）；`FIXES-v068.md`：圖片 singleflight 與大封面 transform（APK 0.0.12）。

## 公開倉庫

https://github.com/davncl-star/hghub-hongguo-plugins

可直接從倉庫下載 `dist/*.js` 逐檔導入；宿主 APK 見 GitHub Releases v0.0.13。首次安裝後，若限制級來源未出現在插件中心，請到「設定 → 顯示成人內容」開啟；插件安裝後會寫入 app 內部 `hpp/<plugin-id>/plugin.js`。

## 分發

`dist` 包含 75 個單檔 JS、`manifest.json`、README、SOURCES、TROUBLESHOOTING、插件開發手冊與範例、FIXES 文件、LICENSE、NOTICE 與 host patch。交付包為 `hghub-hongguo-<version>.zip`（`python scripts/package.py` 產生），SHA256 以交付時回報為準（README 本身也進 ZIP，寫死 hash 會自我失效）。ZIP 內 `SOURCES.md` 已同步現行口徑，不再顯示 v0.3.0 的「16 個片源不可用」舊快照。宿主 APK 已於 2027-01-01 手動發佈到 GitHub Releases v0.0.13；插件 ZIP 不自動上傳。
