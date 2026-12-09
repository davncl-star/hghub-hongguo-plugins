# FIXES v0.6.16 / v0.6.17（2026-12-06）

使用者回報四項：星果 ID 無效且列表不完整、劇果媒體憑證、MissAV 請求失敗、宿主播放器缺左右邊緣亮度／音量手勢。前三項為插件（v0.6.16／v0.6.17），手勢為宿主（HGhub 0.0.13）。

## 星果（zhenguojian.xingguo，v0.6.16）

- ID 格式改為 `星果:<bookId>`：舊版把簡介塞進 ID（`<id>@<intro>`），宿主把整串當成作品 ID 回查，上游查無此書 → 「ID 無效」。列表改以原始筆數判斷 hasMore，映射失敗的項目不再讓下一頁提早結束。
- 詳情改抓 `/novel-api/basedata/book/getBookInfo` 取真實書名（原本顯示「第 N 部短劇」）。
- 實機：MI 8 分類與列表正常，首頁推薦可播放。

## 劇果（zhenguojian.huangju，v0.6.16）

- 宿主把重複的 `Set-Cookie` 收斂成單一 header，舊版只讀 headers 會漏掉 CloudFront 的 `CloudFront-Policy/Signature/Key-Pair-Id` cookie → 媒體 403。改為同時讀 `response.setCookies`。
- 實機：MI 8 打開作品、點立即播放，影片正常播放。

## MissAV（zhenguojian.missav，v0.6.16 + v0.6.17）

- v0.6.16：播放域名不再寫死 `surrit.com`，改為通用 m3u8 擷取（優先 `playlist.m3u8`／`index.m3u8`）；packed 函式改從 `function(p,a,c,k,e,d){` 起點取 20000 字元視窗解包，避免外層正則在第一個 `)` 截斷。
- v0.6.17：分類 genre 的 id 本來就是 URL-encoded（如 `%E9%AB%98%E6%B8%85`＝高清），舊版又 `encodeURIComponent` 一次變成 `%25E9...`，上游回 404／403 → 分區顯示「MissAV 請求失敗」。新增 `genrePath()`：先 decode 再 encode，只編一次。
- 驗證：`node --test tests/guoapp6.test.mjs`（新增雙重編碼回歸測試，斷言請求路徑不含 `%25`）。真站探測：5 個分區全部 200（new 8、VR 10、高清 10、獨家 11、中出 10）。實機：分區全部載入，詳情與播放正常。

## 宿主手勢（HGhub 0.0.13，見 HGhub repo）

- 播放器 Feed.tsx 新增左右邊緣上下滑手勢：左緣調亮度（最低 12%，遮罩顯示）、右緣調音量，HUD 顯示百分比。
- 實機（MI 8）：左緣下滑亮度 100%→49%、右緣下滑音量 70%→18%，HUD 與遮罩均正確。

## 驗證

- `node --test tests/*.test.mjs`
- `node scripts/check-plugin.mjs`
- MI 8（62e1d64c）實機：四源與手勢皆已當場驗證。

## 目前受限（如實記錄）

其餘上游限制與 v0.6.15 相同（qingkong DNS 抖動、anfuns 廣告跳轉、aowu/hjkk/tiantian DNS、duanjutt 空列表、saohuo 522、yeguo 404、huaguo 不穩定、maoguo 代理 Timeout）。
