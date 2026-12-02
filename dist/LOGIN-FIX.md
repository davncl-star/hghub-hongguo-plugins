# 青空登入修復記錄（2026-12-01）

## 根因鏈

1. 網頁登入秒跳回：完成條件 urlPrefix 太寬 → 改 localStorageKey
2. 登入後 app 顯示未登入：sorani token 存 localStorage 而非 cookie，HGhub WebView 只回 cookie → host 擴充 LoginCompletion.localStorage + Android evaluateJavascript 抓取
3. 抓到 token 但 403：上游 `/api/user/profile` 回 `{"code":403,"message":"接口权限未配置，请联系管理员"}`。前端從不呼叫此端點——登入回傳的 user 直接存 Svelte store，不進 localStorage。

## 最終解法

plugin 直接從 JWT payload 解出 sub/username 構造 UserProfile，不打未配置的 /user/profile。WebView 完成後抓 sorani_auth_token 存 hg.storage，所有 API 帶 Authorization: Bearer。

## 實機驗證

v0.1.10 在 MI 8 上「插件帳號」顯示 測試帳號、出現退出登錄按鈕，無 403。25 unit tests 通過。

## 交付
- hghub-hongguo-0.1.10.zip
- android/HGhub-CENC-arm64-debug.apk（含 localStorage 透傳）
