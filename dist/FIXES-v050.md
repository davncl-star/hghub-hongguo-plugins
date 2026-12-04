# v0.5.0 修復與移除記錄（2026-12-04）

本文件只記錄實際源碼改動、unit test 與合約驗證結果。dev_host.exe 不在可見路徑，v0.5.0 未重跑真上游煙測；上游可用性結論沿用 2026-12-03/04 既有紀錄（FIXES-v040.md、.out/smoke-all-20261203.txt、.out/smoke-25.txt、.out/probe-hanime.html），不冒充新驗證。

## 1. 依使用者要求移除四源

| 來源 | id | 依據 |
| --- | --- | --- |
| Anfuns（動漫） | zhenguojian.anfuns | 使用者 m00111 明確要求刪除。 |
| 嗷呜动漫（aowu） | zhenguojian.aowu | 同上。 |
| 短劇天堂（推斷為 catalog 的「短劇TT」） | zhenguojian.duanjutt | 同上；catalog 無「短劇天堂」这个精確名稱，按最接近的短劇源推斷，交付時標註。 |
| 韓劇看看（hjkk） | zhenguojian.hjkk | 同上。 |

移除範圍：src/catalog.json、src/coder98/*.js、dist/*.js、tests/coder98-fix.test.mjs、scripts/import-coder98.mjs、SOURCES.md、dist/manifest.json。來源總數 48 → 44。

## 2. Hanime1 標籤分類讀取失敗

- 證據：.out/probe-hanime.html 是 Cloudflare 挑戰頁；.out/smoke-all-20261203.txt:17 回 HTTP 403 + cats=null。碰擊點是上游 Cloudflare，不是單一 selector。
- 修改 src/coder98/hanime.js loadTabs()：
  - fetchHtml 失敗時回 FALLBACK_TABS（Motion Anime、里番、3D、VR），讓分類頁不再空白；catalog.list 仍照樣上報真實上游錯誤，不偽造內容。
  - selector 依序試 #main-nav-home > a.nav-item、nav a.nav-item、#main-nav a、header nav a，並對 id 去重。
- 驗證：unit test 既有 hanime 案例通過；真上游未重跑。

## 3. 筆盒（beabox）標籤分類讀取失敗

- 背景：TROUBLESHOOTING.md:172-177 與 FIXES-v040.md:115 記錄舊修法（getCategories 主動抓 /api/configs、id='all'）曾在 dev_host 回 25 分類；使用者仍回報失敗，故不沿用舊結論。
- api 呼叫約定核對：api(route, ctx, params, body)，src/guoapp/beabox.js:250 的 api('/configs', ctx, {platformType:'h5'}) 正確；先前「簽名寫反」是誤讀，已排除。
- 修改 src/guoapp/beabox.js getCategories()：先抓 home_tags/homeTags/tags；無 tags 或抓取失敗時改抓 /vod/latest，從 vodClass/class/tags 推導分類；仍無則沿用快取，快取只有「全部」時回 UPSTREAM_ERROR「笔盒標籤分類讀取失敗」附 details.reason。
- 驗證：unit test 既有 beabox 案例通過；真上游未重跑。

## 4. 燒火電影（saohuo）連線失敗

- 證據：.out/smoke-25.txt:26、.out/smoke-all-20261203.txt:26 多次 HTTP 522；FIXES-v040.md:126 列為上游暫時不可用。
- 修改 src/coder98/saohuo.js fetchHtml()：HTTP 522 回明確「烧火电影上游連線逾時（HTTP 522，Cloudflare）；請稍後重試或切換備用入口」，標 retryable:true。
- 誠實邊界：查無真實備用域名，未編造 endpoints；上游 522 属 Cloudflare 超時，插件層无法修好源站。

## 5. 天天影視（tiantian）連線失敗

- 證據：.out/smoke-25.txt:27、.out/smoke-all-20261203.txt:27 回 NETWORK「DNS 解析失敗」；本機 [System.Net.Dns]::GetHostAddresses('op.ysdqjs.cn') 回「不知道这样的主机」，https 同樣未能解析。上游 CoderL98 原始 plugins/tiantian.js 也只寫 op.ysdqjs.cn，無備用域名。
- 修改 src/coder98/tiantian.js post()：捕獲 fetch 例外，DNS 類錯誤回明確「天天影視源站 op.ysdqjs.cn DNS 解析失敗；目前無可用備用域名，請稍後重試或切換其他線路」，保留 NETWORK + retryable。
- 誠實邊界：allowInsecureHttp 不是这次根因；不把 http 改 https 假裝修復。

## 6. 全域版本

- src/catalog.json、package.json、44 個插件 meta.version 升 0.5.0，符合 scripts/check-plugin.mjs:18 的版本一致性要求。

## 7. 驗證結果

- node --test tests/*.test.mjs：76/76 pass，exit 0。
- node scripts/check-plugin.mjs：44/44 contract check passed，exit 0。
- 以上為本機源碼與合約驗證，真上游與 Android 實機待使用者檢查。
