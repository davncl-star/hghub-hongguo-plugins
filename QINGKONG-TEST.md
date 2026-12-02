# 青空（sorani）站源 — 加入測試報告

日期：2026-11-30
來源：https://github.com/HankLiy/guoapp （`provider_sorani.go` / `provider_sorani_client.go`，README 標註「源碼移植，待驗證」）
基準 commit：`afd6cfdbe2284a23dbaaf31f57807807f7616292`

## 加入方式

青空作為 HGhub 插件包的第二條源：`src/qingkong.js` → `dist/qingkong.js`，id `zhenguojian.qingkong`，與紅果獨立 HPP。manifest 同時收錄兩條源。

## 上游協定（已證實）

- API：`https://api.sorani.cc/sorani-cms/api`，site `https://www.sorani.net`
- 目錄 `GET /video?page=&size=24&categoryId=`；分類 1=TV番剧、2=剧场动画、5=特摄剧场
- 搜尋 `GET /video/search?keyword=&page=&size=24`
- 詳情 `GET /video/{id}`（含 `episodes[]`）
- 播放 `GET /video/episode/{episodeId}/play?lineCode=anime_jp_m3u8`
- 成功碼 `code=200`；回應兼容 `{code,data:{records|list}}` 與裸陣列
- ID：純數字；插件 ID `qingkong:<videoId>` / `qingkong:<videoId>:<episodeId>`

## 驗證結果

| 項目 | 結果 | 證據 |
|---|---|---|
| 真實上游 API | 通過 | 目錄 24 筆、詳情 9 集；搜尋回傳 10MB 陣列 |
| 17 個 unit tests | 通過 | 含 catalog/search/detail/playback/取消/登入攔截/tag 回歸 |
| 合約檢查 | 通過 | 兩條源皆 2 exports、< 2MiB、版本一致 |
| QuickJS host | 通過 | `npm run test:quickjs:qingkong` |
| 真實上游 smoke | 通過 | `npm run smoke:qingkong`：catalog 24、詳情 9 集、播放如實回 `INTERACTION_REQUIRED`（「请先登录」） |
| Android 導入 | 通過 | `已安裝 2`、兩條源開關皆啟用 |
| Android 分類 | 通過 | `android/qingkong-catalog.png`：TV番剧/剧场动画/特摄剧场真實海報 |
| Android 詳情 | 通過 | `android/qingkong-detail.png`：女友的朋友、9 集、評分 4.6、標籤與簡介 |
| Android 搜尋範圍 | 通過 | `android/qingkong-v011-preview.png`：「全部 2 個來源」且兩源皆勾選 |

## 限制與已修復問題

1. **播放需登入**：上游 `canPlay=false, message=「请先登录」`；外掛回 `INTERACTION_REQUIRED`，不會假裝可播。此為上游限制，非插件缺陷。
2. **实机观測到的映射 bug（已修復並複測）**：v0.1.0 詳情頁出現 `[object Object]` 標籤。原因：上游 `tags` 是逗號字串、`actors` 是物件陣列。v0.1.1 已正規化，並加入回歸測試 `detail normalizes comma tags and object actors without object placeholders`。後續已導入 v0.1.14，青空登入、token 保存與播放均於 MI 8 實機驗證成功；使用者於 2026-12-02 確認問題已解決。
3. **部分封面灰底**：少數 `img.sorani.net` 圖片在裝置上未載入；不影響標題與分集資料。

## 重現

```powershell
npm test
npm run build
npm run check
$env:HGHUB_DEV_HOST = '<patched dev_host.exe>'
npm run test:quickjs:qingkong
npm run smoke:qingkong
```
