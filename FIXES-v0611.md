# v0.6.11 四源（網果／發果／皮果／牛果）解析修復

日期：2026-12-05  
外掛版本：v0.6.11  
宿主版本：HGhub 0.0.13（無需升級）

## 症狀

- 牛果：播放時報「資源地址協議或信息不合法」（使用者轉述為「連接不合規」）。
- 網果：目錄正常，點進作品詳情即報「网果詳情無法解析：网果暫時不可用」。
- 發果：首頁／分類列表報「发果目錄格式無效或為空」。
- 皮果：分區列表只有灰色骨架卡片，沒有作品、沒有錯誤字樣。

## 原因與修正

### 牛果 niuguo

舊 `PARSE_BASES` 是明文 `http://ccs.jshh.gzbaoxian.com` 與 `http://101.42.92.211:5560`。宿主對每個 `hg.http.fetch` 目標先過 `hpp/src/model.rs` 的 URL 校驗（第 182-207 行）：非 `https` 且 `allowInsecureHttp=false`、或 URL 帶帳密，直接回 `PluginError::invalid`，所以看起來像連線失敗，其實是政策擋下。

- `resolveStream` 的 jx fetch 改為 try/catch：`code==='CANCELLED'` 照樣拋出，其餘錯誤跳過該線路；全部失敗時回明確文案「牛果線上解析服務已停用（jx 端點 DNS 或連線失敗），此片暫時無法播放」。
- 詳情頁 11 條 source 每條只有 1 個 episode（標題是「搶先／高清中字」線路名，不是集數），舊邏輯會產生 11 個假分集且第 1 集是 jx id。新增 `movieLike` 判定：多條 source、每條只剩 1 集、標題都不含數字 → 只回單一「全集」，優先取第一條 https 直鏈。

### 網果 wangguo

站點換成單檔播放模板：詳情頁沒有分集清單，播放位址以 base64 放在 `data-umbra-source`，標題在 `<h1 id="umbra-video-title">`，連結形如 `/fastplay/60350823m1.html`。

- `sourceIDFromURL` 加 `/fastplay/(\d+)(?:m\d+)?\.html` 取 id。
- `containerBlocks` 允許 `article` 容器。
- `episodeLinks` 在命中容器但沒有播放錨點時改整頁重找，並把「立即播放」標題正規化為「全集」。
- `playerURL` 先解 `data-umbra-source` 的 base64（走 `hg.codec`），失敗才退回 `player_aaaa`。
- 無分集但頁面有 `data-umbra-source` → 視為單檔劇，回 1 集「全集」。
- 標題補抓 `h1#umbra-video-title`。

### 發果 faguo

- 該站 2026-12 起對桌面 UA 一律回 403（nginx，body 0 byte），只有行動版 UA 拿得到頁面 → UA 改 Android Chrome。
- 卡片 class 被混淆成 `brocade-karst-anemometer`，加入 `CARD_CLASSES`。
- 詳情改走 `/fastplay/{id}m1.html` 並排在 `detailPaths` 首位。
- 播放位址同樣是 `data-umbra-source` 的 base64 m3u8。

### 皮果 piguo

- 詳情路徑由 `/movie/{id}`（改版後 496→404）改為根路徑 `/{id}`；`detailPaths` 為 `["/{id}","/p/66/d/{id}","/movie/{id}"]`。
- 分集錨點改版為 `<a class="seq border" href="/644371/2/96">2</a>`；新增 `episodeLinks(html, pageURL, seriesID)`，用 `seriesID/(\d{1,6})(?:/\d+)?` 取集數，同集多線路以集數去重取第一條，純數字標題改「第N集」。
- 播放源新增 `<source src="…index.m3u8">` 解析，排在 `playerURL` fields 首位。
- 站點的 `__cdnlah` 工作量驗證仍沿用既有求解器；實測挑戰觸發時宿主端純 JS PoW 會拖慢（曾量到 537 秒），未觸發時 detail 約 189ms、playback 約 245ms。此為站點對 IP 的風控，不是解析錯誤。

## 驗證

以宿主 `dev_host.exe`（HGhub `hpp/target/debug/examples/dev_host.exe`）走 RPC：`import → catalog.getCategories → catalog.list → media.getDetail → media.resolvePlayback`。

| 源 | list | detail | playback |
| --- | --- | --- | --- |
| 網果 wangguo | 24 | 1 集 | hls |
| 發果 faguo | 有卡片 | 1 集 | hls |
| 皮果 piguo | 有卡片 | 52 集 | hls |
| 牛果 niuguo | 12 | 1 集「全集」 | hls |

- `npm test`：104/104 pass，exit 0。
- `npm run check`：42 個插件 contract 全通過，exit 0。
- 版本升為 0.6.11（`scripts/bump-version.mjs`，42 個插件檔 + `catalog.json` + `package.json`）；兩個測試原本硬寫版本號，已改為讀 `package.json` 的 `version`。
- 部署：MI 8（62e1d64c）與 Y700（HA2JDK5C）各 42 個插件、`hpp/index.json` 的 42 筆 `version` 全為 0.6.11，`hpp/zhenguojian.piguo/plugin.js` 與本機 `dist/piguo.js` 同 SHA256 `ecbe051cb239d700d4ccec79d1a51d005159e09d867f7348c5e6cb3dbcbbe0cf`。

## 未修

- 伍果 wuguo：上游 `duanju55.com` 回 HTTP 502，屬站點側故障，未列入本次修復。
