# 青空登入設計搜尋 + AGE 站源測試（2026-11-30）

## 1. 青空（sorani）登入設計搜尋

搜尋範圍：HankLiy/guoapp commit afd6cfd（native/core 與 lib 全數 grep）。

結果：沒有青空專屬登入設計。找到的只有：
- provider_sorani.go / provider_sorani_client.go：純匿名 JSON API、固定 UA、無 Cookie/Authorization/token
- models.dart:44 僅定義 SourceSite(sorani, 青空, 番剧 · 剧场动画 · 特摄)
- 播放端 /video/episode/{id}/play 在未登入時回 code=200, canPlay=false, message=请先登录
- 真實上游另有 POST /sorani-cms/api/auth/login（identifier + password）與 GET /sorani-cms/api/user/profile（401 未認證）

判定：搜尋失敗（無可移植的登入設計）。

### 處置：轉到登入頁面讓使用者登入

青空 HPP 加入 auth 能力：
- getMethods：探測 hg.env.features.includes("webview")，回傳網頁登入方式
- 初版 submit：hg.webview.open 開啟 https://www.sorani.net/，doneWhen 用 urlPrefix，完成後嘗試以 /user/profile 取 UserProfile
- 初版 getProfile：200 回 user，401 回 null；logout 清 cookies
- 後續實機修正：doneWhen 改監聽 localStorageKey `sorani_auth_token`；host 回傳 localStorage；JWT 解 sub/username 構造 profile，詳見 `LOGIN-FIX.md`
- 播放遇 canPlay=false 改拋 AUTH_REQUIRED，提示至插件頁選網頁登入

後續狀態：流程已在 MI 8 完成真實登入與播放驗證；token 保存修復詳見 `PLAYBACK-FIX.md`。

## 2. AGE 動漫（m.agedm.io）站源測試

協定（已證實）：
- API https://api.agedm.io/v2/，site https://m.agedm.io（Vue SPA，bundle app.96599f49.js）
- 目錄 /catalog?page=N、推薦 /recommend、搜尋 /search?query=
- 詳情 /detail/{id} → video.playlists、player_jx、player_label_arr、player_vip
- 播放 player_jx.zj + encodedId → 第三方雲播放器頁；encodedId 已編碼，不可再次 encodeURIComponent
- 播放器頁 `var Vurl` 為明文 m3u8 時直接回 HLS，否則降級 iframe，詳見 `AGEDM-HLS.md`

驗證：
- 25 個 unit tests 通過
- 三插件合約檢查通過
- AGE QuickJS host 通過
- AGE 真實上游 smoke：目錄 10、詳情 52 集、播放器 URL m3u8.wuzhoupai.com:8443
- Android：已安裝 3 源、AGE v0.1.2 啟用、分類 tab 三源並列、推薦分區可點開

後續狀態：
- AGE 已補充分類來源，提供 TV番劇、OVA、劇場版、全部。
- 已實作 `Vurl` 原生 HLS 解析；dev_host 回 `format=hls`。
- 使用者於 2026-12-02 確認青空與 AGE 問題已解決。

## 交付

- hghub-hongguo-0.1.2.zip：紅果 + 青空（含 WebView 登入）+ AGE 三源
