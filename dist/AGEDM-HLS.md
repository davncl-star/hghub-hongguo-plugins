# AGE 原生 HLS 解析（2026-12-01）

## 逆向結論

播放器 https://m3u8.wuzhoupai.com:8443/?url=<encodedId> 回 HTML，內含 var Vurl。

- xigua 線回 zkzk_v1014... 加密 ID（37 字符），本機未能解出（非 charCode-2、非 base64/hex）
- ffm3u8 線直接回明文 m3u8 URL，例如 https://vip.ffzy-plays.com/20261004/59081_c84389bb/index.m3u8
- 該 m3u8可取（master playlist → 3000k/hls/mixed.m3u8）

另發現舊插件用 encodeURIComponent(encoded) 造成雙重編碼（%2B → %252B），後端解不開回空 Vurl。

## 實作

playback() 改為：對所有線逐個打播放器，解析 var Vurl；若為 http(s) m3u8 直接回 format=hls 的 stream；全部失敗才降級回外部瀏覽器 iframe。

## 驗證

- 25 unit tests 通過（含新測試 playback resolves native HLS from player page）
- dev_host 真實上游：resolvePlayback 回 format=hls, url=https://vip.ffzy-plays.com/.../index.m3u8, serverId=ffm3u8
- 實机導入曾受 Android 檔案選擇器崩潰阻塞（「檔案 不斷停止運作」）；後續導入完成，使用者於 2026-12-02 確認 AGE 可正常使用。

## 交付

hghub-hongguo-0.1.15.zip
