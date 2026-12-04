# HGhub 插件集收錄來源

版本：v0.5.0。移植規則（使用者 2026-12-02 指示）：

1. 黃果相關使用 CoderL98 版本；黃果視頻與黃果舊版暫緩。
2. 限制級來源照樣加入。
3. 黃豆、劇果、野果、帝果、鬼片、韓小圈使用真果鑑版本。
4. 三邊獨有的來源全部加入。
5. 其餘重複來源使用 CoderL98 版本。

同站合併：CoderL98 的 huangguo 對應黃果 AI、xingya 對應芽果、hanime 對應 Hanime1；真果鑑 cloudfront 與小果 huangguo-old 為同一站，本次暫緩。

v0.4.0 已移除全部外掛 meta.name／meta.title 與分類名稱的「真果鑑·」前綴，下表顯示名稱與 app 插件中心一致。

## 來源清單（既有 4 + 新增 40 = 44）

| id | 顯示名稱 | 來源專案 | mature |
| --- | --- | --- | --- |
| zhenguojian.hongguo | 紅果 | 真果鑑 | |
| zhenguojian.qingkong | 青空 | 真果鑑 | |
| zhenguojian.agedm | AGE動漫 | AGE | |
| zhenguojian.cg51 | 51吃瓜 | 51cg | |
| zhenguojian.4kav | 4kav | CoderL98 | ✓ |
| zhenguojian.apple | 小蘋果 | CoderL98 | |
| zhenguojian.avtoday | AVToday | CoderL98 | ✓ |
| zhenguojian.hanime | Hanime1 | CoderL98 | ✓ |
| zhenguojian.hdmoli | hdmoli | CoderL98 | |
| zhenguojian.hkdoll | HKDoll | CoderL98 | ✓ |
| zhenguojian.huangguo | 黃果AI | CoderL98 | ✓ |
| zhenguojian.jdys | jdys | CoderL98 | |
| zhenguojian.jpyy | 金牌影視 | CoderL98 | |
| zhenguojian.madou | 麻豆 | CoderL98 | ✓ |
| zhenguojian.pornhub | Pornhub | CoderL98 | ✓ |
| zhenguojian.saohuo | 燒火電影 | CoderL98 | |
| zhenguojian.tiantian | 天天影視 | CoderL98 | |
| zhenguojian.wwgz | 農民影視 | CoderL98 | |
| zhenguojian.xhamster | xHamster | CoderL98 | ✓ |
| zhenguojian.xiaohys | xiaohys | CoderL98 | |
| zhenguojian.xingya | 芽果 | CoderL98 | |
| zhenguojian.huangdou | 黃豆 | 真果鑑 | ✓ |
| zhenguojian.huangju | 劇果 | 真果鑑 | ✓ |
| zhenguojian.yeguo | 野果 | 真果鑑 | ✓ |
| zhenguojian.dsd | 帝果 | 真果鑑 | ✓ |
| zhenguojian.guipian | 鬼片 | 真果鑑 | |
| zhenguojian.hanxiaoquan | 韓小圈 | 真果鑑 | |
| zhenguojian.maoguo | 貓果 | 真果鑑 | |
| zhenguojian.fanguo | 飯果 | 真果鑑 | |
| zhenguojian.guanguo | 觀果 | 真果鑑 | |
| zhenguojian.heguo | 河果 | 真果鑑 | |
| zhenguojian.xingguo | 星果 | 真果鑑 | |
| zhenguojian.huaguo | 花果 | 真果鑑 | |
| zhenguojian.niuguo | 牛果 | 真果鑑 | |
| zhenguojian.wangguo | 網果 | 真果鑑 | |
| zhenguojian.faguo | 發果 | 真果鑑 | |
| zhenguojian.piguo | 皮果 | 真果鑑 | |
| zhenguojian.wuguo | 伍果 | 真果鑑 | |
| zhenguojian.beabox | 筆盒 | 小果影視 | ✓ |
| zhenguojian.chaoliu | 潮流AV | 小果影視 | ✓ |
| zhenguojian.heitao | 黑桃 | 小果影視 | ✓ |
| zhenguojian.ikanbot | 愛看機器人 | 小果影視 | |
| zhenguojian.jinguoduanju | 禁果短劇 | 小果影視 | ✓ |
| zhenguojian.missav | MissAV | 小果影視 | ✓ |

暫緩：huangguo-video（黃果視頻）、huangguo-old（黃果舊版）— CoderL98 無對應插件，使用者選擇暫緩。

## 驗證層級

- Node unit tests：`node --test tests/*.test.mjs`
- 合約：`node scripts/check-plugin.mjs`（manifest 與 dist 一致性）
- 真實宿主 QuickJS：`HGHUB_DEV_HOST=<dev_host.exe> node scripts/smoke-all.mjs [id...]`
- Android 實機：插件放 `/sdcard/Android/data/com.hghub.player/files/hghub-hongguo/`，再從插件中心「選擇插件文件」逐檔导入；manifest 預覽只更新 index.json，不會取代已匯入的 plugin.js，更新時需 run-as 覆蓋 hpp/<plugin id>/plugin.js。

## v0.5.0 驗證結果（2026-12-04）

- `node --test tests/*.test.mjs`：76/76 pass。
- `node scripts/check-plugin.mjs`：44/44 contract check passed，exit 0。
- v0.4.0 `scripts/smoke-all.mjs`（dev_host 真上游）：48 個插件全部 import=ok；36 個來源取得非空目錄，其餘為已知上游限制或 Timeout。
- v0.4.0 四源修復 smoke：beabox cats=25 items=20、chaoliu cats=10 items=24、jinguoduanju cats=29 items=24、missav cats=37 items=10。
- v0.4.0 封面 proxy 探測：beabox／chaoliu／missav／guanguo／huangdou／maoguo／piguo 均回真實圖片 magic。
- v0.4.0 完整根因、修復與證據見 `FIXES-v040.md`，問題索引見 `TROUBLESHOOTING.md` 第 8 節。
- v0.5.0 源碼修復（hanime 分類 fallback、beabox 標籤 fallback、saohuo 522 診斷、tiantian DNS 診斷）只有 unit test 與合約驗證；dev_host.exe 不在可見路徑，未重跑真上游煙測。

## v0.3.0 的「16 個未通過」現況（2026-12-02 → 2026-12-04）

舊版 `SOURCES.md` 與舊 ZIP 仍顯示 v0.3.0 的 16 源未通過。這是 2026-12-02 的時點快照，v0.4.0 已逐源處理。下表是對照表，不是目前可用性清單：

| 來源 | v0.3.0 失敗原因 | v0.4.0 處置與目前狀態 |
| --- | --- | --- |
| hanime | 舊域名失效、selector 過期 | 修復：改 hanime1.com、更新卡片與導覽 selector。unit test 通過；全量 smoke 曾回 HTTP 403，屬上游波動，插件已修復。 |
| chaoliu | 上游占位頁 | 修復：詳細頁 href 由相對改絕對，parser 改用 `<div class='post'>` 錨點。dev_host cats=10 items=24，封面 200 image/jpeg。 |
| missav | 上游 403／驗證 | 修復：鏡像降級 missav.fans/media 與中文／VR genre slug。dev_host cats=37 items=10，封面 200 image/jpeg。 |
| huangdou | 舊域 DNS 失效 | 修復：主站改 hdaisp.com 並保留備援域。verify-run4 cats=6 items=20，封面 200 image/jpeg。 |
| maoguo | 官方 API 验签失败 44010120 | 修復：官方驗簽失敗時降級公開代理 api.suyanw.cn。verify-run4 cats=1 items=10，封面 200 image/jpeg；代理為依賴風險。 |
| guanguo | 上游回空 | 修復：有效 subject 改為 全部／都市／重生／愛情，id 放寬到 32 位數字。verify-run4 cats=4 items=30，封面 200。 |
| piguo | HTTP 496 PoW 挑戰 | 修復：CDNLah 指紋＋nonce PoW，純數字 href 與 img alt 標題。verify-run4 cats=9 items=48，封面 200 image/avif。 |
| anfuns | 驗證／跳轉 | v0.5.0 依使用者要求刪除，不再收錄。 |
| jdys | 驗證／跳轉 | 上游 302 到第三方 click-v4.plarclck.com；插件明確回非重試 `UPSTREAM_ERROR`，非插件邏輯缺陷。 |
| aowu | DNS／連線 | v0.5.0 依使用者要求刪除，不再收錄。 |
| hjkk | DNS／連線 | v0.5.0 依使用者要求刪除，不再收錄。 |
| tiantian | DNS／連線 | v0.5.0 加明確 DNS 診斷；op.ysdqjs.cn 仍無法解析，無真實備用域名，不偽造。 |
| duanjutt（短劇天堂） | 上游回空 | v0.5.0 依使用者要求刪除，不再收錄。 |
| saohuo | HTTP 522 | v0.5.0 回明確 522/Cloudflare 診斷並標 retryable；上游仍不可用。 |
| xiaohys | 302 非 JSON | 上游回 302 且內容非合法 JSON；插件回 `UPSTREAM_CHANGED`，非重試。 |
| yeguo | HTTP 404 | 上游介面不可用；插件回 `UPSTREAM_ERROR`，非重試。 |

另有 `huaguo` 不在此 16 源清單，但 v0.4.0 加入 Xcdn 408 PoW 挑戰處理；最後一次真上游仍 408 / items=0，列為不穩定，不宣稱修復完成。

## 仍受限來源（非插件邏輯可解，2026-12-04 驗證）

| 來源 | 結果 | 性質 |
| --- | --- | --- |
| qingkong | NETWORK DNS 解析失敗 | 該時段 DNS 抖動；先前 MI 8 已實機驗證登入與播放。 |
| jdys | 第三方廣告驗證 302 | 非重試上游錯誤，插件已明確回報。 |
| tiantian | DNS／連線失敗 | op.ysdqjs.cn 無法解析；無真實備用域名。aowu/hjkk 已於 v0.5.0 刪除。 |

| saohuo | HTTP 522 | 上游暫時不可用。 |
| xiaohys | HTTP 429／302，非合法 JSON | 上游限流／跳轉。 |
| yeguo | HTTP 404 | 上游介面不可用。 |
| huaguo | 最後一次 408 / Timeout | Xcdn 挑戰不穩定。 |
| maoguo | 全量 smoke 曾有 Timeout | verify-run4 有代理成功證據，代理依賴風險見 `FIXES-v040.md`。 |

插件本體皆保留；上游恢復後無需改插件即可重新取得內容。