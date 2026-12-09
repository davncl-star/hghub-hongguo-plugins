# FIXES v0.6.19（2026-12-09）

使用者回報：花果顯示暫時不可用。另要求把 51cg 吃瓜榜單貼文內的貼文連結視為集數、取消 MissAV 的「獨家」分類。

## 1. 花果（zhenguojian.huaguo）

- 重現：上游「花生短劇」全站由 Xcdn 機器人驗證保護，未帶驗證 Cookie 時回 HTTP 408（Bot detection 頁）。
- 驗證機制（頁面內嵌腳本）：GET `/__xcdn/captcha/api/init` 回 `challenge` 與 `difficulty`，要求 `SHA-256(challenge + 十進位 nonce)` 前 `difficulty` 個 hex 字元為 0；解出後帶 `X-CDN-VERIFY-NONCE`、`X-CDN-VERIFY-RESULT` 與 init 票據呼叫 `/__xcdn/captcha/api/verify`，換得 1 天期驗證 Cookie。
- 為何需要改寫：difficulty 4 期望 65536 次雜湊。dev_host（x86 debug）原生 `hg.crypto.digest` 約 0.4 ms／次、純 JS 約 1.5 ms／次，單次方法上限 30 秒內算不完；宿主另有 12 秒同步 slice 中斷器，長時間阻塞會被砍。
- 修改 `src/zhenguojian/huaguo.js`：
  - 求解分塊執行（每 6 秒讓出一次宿主呼叫），進度寫入 storage `xcdn.pow`（TTL 30 分鐘），下一次呼叫續算；首次會各試 64 次，選原生摘要或純 JS 較快的一個。
  - 驗證未完成時回可重試訊息「花果需要完成一次瀏覽器驗證，請再試一次」，不再只說暫時不可用。
  - 詳情頁改版同步：分集連結改為 `/zywplay/{id}-{line}-{n}.html`（集號取 n+1，同集號只留第一條線路）、標題取 `h1.title`、封面取 `content__thumb`、分類取 `/zywtype/` 連結。
  - 未完成驗證時 Xcdn 有時不是 408，而是把非首頁請求導回站點首頁外殼；偵測到（含「最近热播」且無「播放地址」）就先完成驗證再重抓。
- 證據（dev_host，2026-12-09）：首次 `catalog.list` 需兩次呼叫完成驗證後回傳目錄；`media.getDetail huaguo:20523` 成功；`resolvePlayback` 第 1 集回 HLS（`v11.ppqrrs.com/.../index.m3u8`）。

## 2. 51cg（zhenguojian.cg51）

- 吃瓜榜單的「合集貼文」本身沒有影片，內文才列出各篇貼文。
- 新增 `innerPostLinks()`：只取 class 含 `btn-primary` 的 `/archives/<id>/` 錨點、去重、去掉「点击查看详情」尾；詳情先試自身影片，沒有就把每篇內文貼文變成集數（id `cg51:<parent>:<n>:<child>`），播放時解析子貼文。
- 證據（dev_host）：吃瓜榜單 list OK；合集貼文 detail 回 10 集且標題正確；第 1 集 `resolvePlayback` 回 HLS（`hls.ksfwni.cn`）。

## 3. MissAV（zhenguojian.missav）

- `parseCategories` 跳過「獨家／独家」（slug `%E7%8B%AC%E5%AE%B6`），不再顯示該分類。
- 證據：`dist/missav.js` 於 dev_host 實測分類列表已無獨家。
