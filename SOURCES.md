# HGhub 真果鑑插件集收錄來源

版本：v0.3.0。移植規則（使用者 2026-12-02 指示）：

1. 黃果相關使用 CoderL98 版本；黃果視頻與黃果舊版暫緩。
2. 限制級來源照樣加入。
3. 黃豆、劇果、野果、帝果、鬼片、韓小圈使用真果鑑版本。
4. 三邊獨有的來源全部加入。
5. 其餘重複來源使用 CoderL98 版本。

同站合併：CoderL98 的 huangguo 對應黃果 AI、xingya 對應芽果、hanime 對應 Hanime1；真果鑑 cloudfront 與小果 huangguo-old 為同一站，本次暫緩。

## 來源清單（本次新增 44 + 既有 4 = 48）

| id | 顯示名稱 | 來源專案 | mature |
| --- | --- | --- | --- |
| zhenguojian.hongguo | 真果鑑·紅果 | 真果鑑 | |
| zhenguojian.qingkong | 真果鑑·青空 | 真果鑑 | |
| zhenguojian.agedm | 真果鑑·AGE動漫 | AGE | |
| zhenguojian.cg51 | 真果鑑·51吃瓜 | 51cg | |
| zhenguojian.4kav | 真果鑑·4kav | CoderL98 | ✓ |
| zhenguojian.anfuns | 真果鑑·動漫 | CoderL98 | |
| zhenguojian.aowu | 真果鑑·aowu | CoderL98 | |
| zhenguojian.apple | 真果鑑·小蘋果 | CoderL98 | |
| zhenguojian.avtoday | 真果鑑·AVToday | CoderL98 | ✓ |
| zhenguojian.duanjutt | 真果鑑·短劇TT | CoderL98 | |
| zhenguojian.hanime | 真果鑑·Hanime1 | CoderL98 | ✓ |
| zhenguojian.hdmoli | 真果鑑·hdmoli | CoderL98 | |
| zhenguojian.hjkk | 真果鑑·韓劇看看 | CoderL98 | |
| zhenguojian.hkdoll | 真果鑑·HKDoll | CoderL98 | ✓ |
| zhenguojian.huangguo | 真果鑑·黃果AI | CoderL98 | ✓ |
| zhenguojian.jdys | 真果鑑·jdys | CoderL98 | |
| zhenguojian.jpyy | 真果鑑·金牌影視 | CoderL98 | |
| zhenguojian.madou | 真果鑑·麻豆 | CoderL98 | ✓ |
| zhenguojian.pornhub | 真果鑑·Pornhub | CoderL98 | ✓ |
| zhenguojian.saohuo | 真果鑑·燒火電影 | CoderL98 | |
| zhenguojian.tiantian | 真果鑑·天天影視 | CoderL98 | |
| zhenguojian.wwgz | 真果鑑·農民影視 | CoderL98 | |
| zhenguojian.xhamster | 真果鑑·xHamster | CoderL98 | ✓ |
| zhenguojian.xiaohys | 真果鑑·xiaohys | CoderL98 | |
| zhenguojian.xingya | 真果鑑·芽果 | CoderL98 | |
| zhenguojian.huangdou | 真果鑑·黃豆 | 真果鑑 | ✓ |
| zhenguojian.huangju | 真果鑑·劇果 | 真果鑑 | ✓ |
| zhenguojian.yeguo | 真果鑑·野果 | 真果鑑 | ✓ |
| zhenguojian.dsd | 真果鑑·帝果 | 真果鑑 | ✓ |
| zhenguojian.guipian | 真果鑑·鬼片 | 真果鑑 | |
| zhenguojian.hanxiaoquan | 真果鑑·韓小圈 | 真果鑑 | |
| zhenguojian.maoguo | 真果鑑·貓果 | 真果鑑 | |
| zhenguojian.fanguo | 真果鑑·飯果 | 真果鑑 | |
| zhenguojian.guanguo | 真果鑑·觀果 | 真果鑑 | |
| zhenguojian.heguo | 真果鑑·河果 | 真果鑑 | |
| zhenguojian.xingguo | 真果鑑·星果 | 真果鑑 | |
| zhenguojian.huaguo | 真果鑑·花果 | 真果鑑 | |
| zhenguojian.niuguo | 真果鑑·牛果 | 真果鑑 | |
| zhenguojian.wangguo | 真果鑑·網果 | 真果鑑 | |
| zhenguojian.faguo | 真果鑑·發果 | 真果鑑 | |
| zhenguojian.piguo | 真果鑑·皮果 | 真果鑑 | |
| zhenguojian.wuguo | 真果鑑·伍果 | 真果鑑 | |
| zhenguojian.beabox | 真果鑑·筆盒 | 小果影視 | ✓ |
| zhenguojian.chaoliu | 真果鑑·潮流AV | 小果影視 | ✓ |
| zhenguojian.heitao | 真果鑑·黑桃 | 小果影視 | ✓ |
| zhenguojian.ikanbot | 真果鑑·愛看機器人 | 小果影視 | |
| zhenguojian.jinguoduanju | 真果鑑·禁果短劇 | 小果影視 | ✓ |
| zhenguojian.missav | 真果鑑·MissAV | 小果影視 | ✓ |

暫緩：huangguo-video（黃果視頻）、huangguo-old（黃果舊版）— CoderL98 無對應插件，使用者選擇暫緩。

## 驗證層級

- Node unit tests：node --test tests/*.test.mjs
- 合約：node scripts/check-plugin.mjs（manifest 與 dist 一致性）
- 真實宿主 QuickJS：HGHUB_DEV_HOST=<dev_host.exe> node scripts/smoke-all.mjs [id...]
- Android 實機：插件放 /sdcard/Android/data/com.hghub.player/files/hghub-hongguo/，再從插件中心「選擇插件文件」逐檔導入；manifest 預覽只更新 index.json，不會取代已匯入的 plugin.js，更新時需 run-as 覆蓋 hpp/<plugin id>/plugin.js。

## v0.3.0 真實上游抽測（2026-12-02，dev_host + QuickJS）

- 通過（32）：hongguo、qingkong、agedm、cg51；avtoday（切 `https://avtoday.io/cht/catalog/無碼.html`）、beabox（修復後 25 類／20 條）、heitao、ikanbot、jinguoduanju；huangju、dsd、guipian、hanxiaoquan、fanguo、heguo、huaguo、niuguo、wangguo、faguo、wuguo、xingguo（修復後）等。
- 未通過（16）：aowu、hanime、hjkk、saohuo、tiantian、xiaohys、anfuns、duanjutt、jdys、chaoliu、missav、huangdou、yeguo、maoguo、guanguo、piguo。原因為上游 DNS／403／404／496／522／302、验签失败或占位頁，詳細錯誤見 `.out/smoke-25.txt`、`.out/smoke-retry.txt`、`.out/smoke-guoapp6.txt`、`.out/smoke-zhenguo17.txt`（xingguo／beabox 修復後另以單源重測通過）。
- 修復記錄：xingguo（http→https）、beabox（非同步抓分類）見 `TROUBLESHOOTING.md` 第 7 節。
- unit tests 58/58、48 源合約檢查全過；真機仍以逐檔導入 `plugin.js` 為準，manifest 預覽不會取代已安裝外掛。
