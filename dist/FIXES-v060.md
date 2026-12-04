# FIXES-v060.md — v0.6.0 修正記錄

更新日期：2026-12-04 17:30（Asia/Shanghai）

## 本輪五項需求（使用者 m00898）

1. 野果顯示介面不可用 → 已修：上游 API host 從已失效的 analyze.buxefaex.cc / analyze.ukbitjmg.cc 換到 `https://www.yeguodj.com/api.php`；分類改由 `/api/theater/exploreList` 的 `filters`（新格式 `[{key,title,options:[{value,name}]}]`）讀取，舊 contentOptions 作 fallback。證據：2026-12-04 實測舊 host 404／連線中斷；新端點 POST 回 `{"errcode":0,"data":<AES-CBC>}`，用既有 YEGUO_KEY/YEGUO_IV 成功解密出 `filters`、`list`（1666 筆）。
2. 網果顯示無法連接服務器 → 已修：真站 `https://www.duanju2.com/show/duanju-----------.html` 回 200 HTML（24 張 `col-lg-2` 卡片、48 個 `/vod/N.html`），插件 DOM selector 已能匹配；更新測試夾具為真站卡片結構，新增首頁/catalog 測試。
3. 刪除燒火電影、天天影視 → 已執行：catalog 從 44 源降到 42，移除 `src/coder98/saohuo.js`、`src/coder98/tiantian.js`。
4. hanime1 泡面番分類未能讀取 → 已修：FALLBACK_TABS 換成真 nav 九項，含 `泡麵番 /search?genre=%E6%B3%A1%E9%BA%BB%E7%95%AA`；證據 `https://hanime1.com/` 200 HTML nav。
5. 筆盒分類在主頁面無法讀取 → 已修：`home.getSections` 改呼叫 `plugin.catalog.getCategories(ctx)`，與分類頁共用 `/configs → /vod/latest → 快取` 的分類清單；不再只靠 `config.home_tags`。

## 版本

catalog.json 與四個修改源（yeguo/wangguo/hanime/beabox）升至 0.6.0；其餘源維持 0.5.0。

## 驗證

- `node --test tests/*.test.mjs`：79/79 pass
- `node scripts/check-plugin.mjs`：contract 全部 passed
- 真上游佐證：curl/Invoke-WebRequest + Python cryptography 解密，未使用 dev_host（本環境 import 回「插件检查失败」不稳定）

## 未跟上次 v0.5.0 push

v0.5.0 commit 628a29dd79ab70730012dbc522e3d87f240ea3fc 尚未 push，等待明確授權。
