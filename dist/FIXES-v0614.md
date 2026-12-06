# FIXES v0.6.14（2026-12-06）

本版處理使用者 m09787 點名的五項：農民影視 DNS、黑桃影視播放地址缺失、小紅影視非合法 JSON、ikanbot 請求失敗、刪除絕對影視。站源數 42 → 41。

## 1. 農民影視（zhenguojian.wwgz）DNS 解析失敗

**根因**：分集 id 本身就是 URL-encoded 的 m3u8 位址（例：`https%3A%2F%2Fsvip.xgplay20.com%2F...%2Findex.m3u8`）。舊版 `resolvePlayback` 一律先打 `https://api.nmvod.me:520/player/?url=…` 取 `config.url`，但 `api.nmvod.me` 已無法解析（PC 與裝置皆 `NETWORK DNS 解析失敗`），所有分集因此必失敗。

**修法**：`resolvePlayback` 先判斷 playParam 是否已是 http(s) 媒體位址（`/\.(?:m3u8|mp4)(?:[?#]|$)/i`）。是則直接回傳 stream（kind media、帶 UA 與站點 Referer），僅在不是時才走 `api.nmvod.me`。

**驗證**（dev_host，真實宿主）：list 30 筆；detail 正常；resolvePlayback 回 `ok`、kind `hls`，直連 m3u8 回應 200 且為真 `#EXTM3U`（1920x804）。

## 2. 黑桃影視（zhenguojian.heitao）播放地址缺失

**根因**：上游把主目錄整體改成會員專享。播放頁（`/index.php/vod/player/id/<vid>/nid/<nid>/sid/<sid>.html`）2485 bytes，只有 pw-gate 文案「本片为会员专享…」，沒有 `player_aaaa` 設定；抽查 6 個首頁 id 全部如此。但 `/index.php/vod/free.html` 免費專區仍可播（30 條/頁、共 23 頁）。

**修法**：
- `getCategories` 最前面加「免費專區」（id `free`）；`catalog.list` 在 `free` 分類走 `/index.php/vod/free/page/N.html`。
- `home.getSections` 先取免費專區前 20 筆做「免費專區」區塊。
- `resolvePlayback` 找不到 url 且頁面命中 `pw-gate|会员专享|開通會員|开通会员|请先登录` 時，回報明確文案並 `retryable:false`：「黑桃影視主目錄已改為會員專享，這一集需開通會員才能播放；可改看「免費專區」分類」。

**驗證**：分類首項為 `free`；`free` list 30 筆（首筆 龙门镖局）；免費專區詳情 2 集；播放回 `hls`（play.djqiepian.app）。主目錄 id 1152 播放回上述付費牆文案。

## 3. 小紅影視（zhenguojian.xiaohys）回應不是合法 JSON

**根因**：全站上了 JS 挑戰＋廣告閘門。首頁只回 477 bytes 的 `Loading...` 頁與 `window.location.replace('?ch=1&js=<HS256 JWT>')`；跟隨該網址會 302 到廣告站（backtorr.com → click-v4.junimedclk.com，body 0 bytes），cookie 只有 `sid`，再打 API 仍 302 到 survey-twist.com。帶 `sid` 重試無效；觸發限流後全站 429。

**判定**：純 HTTP 客戶端無法通過閘門，上游沒有替代 API，CoderL98 上游分支也無新邏輯。屬上游反爬，不是插件解析缺陷。

**修法**：加 `assertNotGated(body)`，遇到空頁／`Redirecting`／廣告站特徵即回報「小紅影視目前對非瀏覽器請求啟用廣告驗證（上游反爬），暫時取不到資料；請改用其他片源」並 `retryable:false`；列表改以 text 取回再 `JSON.parse`，失敗時給「列表回應不是合法 JSON（上游已改版）」；429 單獨文案。

## 4. ikanbot 請求失敗

**根因（兩層）**：
1. 詳情頁路徑改版：`/play/<id>.html` 已回 404，新版是 `/play/<id>`。
2. 頁面 token 演算法改為「漸進消耗」：取 id 末 4 位，逐位 d，`start=d%3+1`，每輪取 8 字元後 rest 必須砍掉已用段。舊實作沒有砍段，算出的 token 無效。
3. 線路介面回傳的 `resData` 由物件改成 JSON 陣列字串，每項 `url` 為「名稱$連結」，多集以 `#` 分隔。
4. `decodeResData` 收到的 wrapper 已是 `{list:[...]}`，舊碼取 `wrapper.data.list` 永遠 undefined，導致分集數 0。

**修法**：改用新路徑；重寫 token 計算；`decodeResData` 同時接受 `{data:{list}}` 與 `{list}` 兩種形狀；分集標題取最大線路的 entry 名稱（沒有則「第 N 集」）。

**驗證**：detail「可能的爱」2 集；resolvePlayback 回 16 條 streams，首條為 `hls`（play.xluuss.com），狀態 `ok`。外部 curl 對照：`/play/1032566` 200，token 回應 4.4KB `state:1`。

## 5. 刪除絕對影視（zhenguojian.jdys）

依使用者指示移除：`src/coder98/jdys.js`、`dist/jdys.js`、`src/catalog.json` 條目、`tests/coder98-fix.test.mjs` 對應測試、`scripts/import-coder98.mjs` 映射。重建後 `dist/manifest.json` 為 41 個插件且不含 jdys。

## 驗證摘要

- `node --test tests/*.test.mjs`
- `node scripts/check-plugin.mjs`
- `dist/manifest.json`：41 plugins，版本 0.6.14
- dev_host：wwgz / heitao / ikanbot 播放成功；xiaohys 明確回報上游閘門

## 仍受限（如實記錄）

- xiaohys：全站 JS 挑戰＋廣告閘門，需瀏覽器指紋才能放行，暫時不可用。
- 其餘見 `TROUBLESHOOTING.md` 第 7 節。
