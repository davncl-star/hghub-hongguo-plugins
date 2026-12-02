# 青空播放修復（2026-12-01）

## 最後根因

登入成功後插件帳號可顯示 測試帳號（JWT 解出），但播放仍回「請先登入」。本機用 HGhub 真實 storage 內的 token 打播放端回 canPlay=true 且有 playUrl，證明 token 有效，問題在 plugin 沒把 token 送出。

HGhub storage 對每個 value 包 {t,v}，外層再有 {value,expires}。插件 hg.storage.get 回傳的 token 是 {t:"string",v:"JWT"}，firstText() 拿到物件變空字串。

## 修復

savedToken() 加 unwrap()，遞迴解開 value / {t,v} 包裹；api() 每次呼叫前還原 token，確保播放器 instance 也帶 Bearer。

## 驗證

v0.1.14 直接從檔案選擇器導入（index.json 顯示 0.1.14），MI 8 播放 Dreamland 第 1 集成功，畫面有青空浮水印與進度條。25 unit tests 通過。

## 注意

先前多次導入後仍顯示舊版，是 manifest 預覽未實際替換；改用「選擇插件文件」直接導入單一 js 才能可靠更新。
