# v0.6.9 AVToday 播放修正

日期：2026-12-05  
外掛版本：v0.6.9  
宿主版本：HGhub 0.0.13

## 問題

AVToday 首頁、縮圖與影片列表正常，但播放回 404。

## 原因

- `episodeId` 含 `.html`，舊解析直接拼進 `/player?s=...`，作品編號不正確。
- 播放頁的 `m3u8_url` 可能為空字串，舊解析仍把空值當成有效 HLS；同時 `video_link` 已有可播放的簽名 MP4。
- 列表路徑殘留 `/*/` 語言佔位前綴。

## 修正

- 作品編號移除 `.html`／`.htm`。
- 相容單引號、雙引號與空白，優先非空 `video_link` MP4，否則回退 `m3u8_url` HLS；兩者皆空時回 `UPSTREAM_CHANGED`。
- 列表與首頁改用 `/catalog`，归一化 `/*/` 路徑；Referer 移除多餘尾斜線。

## 驗證

- 新增 5 個 AVToday 回歸：路徑與首頁、空 HLS 回退 MP4、MP4 優先、legacy HLS、兩者皆空。
- 插件 unit tests 98/98；42 源合約檢查 42/42。
- 真上游 `/cht/video/DLDSS-592.html`：詳情成功，播放回 progressive MP4，HEAD 200。
- 全部 42 源版本同步為 0.6.9，避免 manifest 與單檔插件版本不一致。

## 宿主配套

HGhub 0.0.13 同步加入分類首頁每類 5 項、每源 3 併發 FIFO、跨重啟 HTTP／metadata 緩存、設置緩存統計與清理。詳見宿主 `docs/releases/v0.0.13.md`。

- 完整宿主 diff：`host-patch/hghub-v0013-complete.patch`（基準 0.0.6，已包含先前 patch，勿重複套用）
- SHA256：`7D21A8598F57E4B9FD6900BBA1CBCAB0F962F8B5AEC17C90DEB26B7E22ADF1E9`

