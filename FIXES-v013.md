# v0.1.3 修復報告（2026-11-30）

## 1. 青空「插件账号」選項

根因：設備 HGhub 內部仍安裝 v0.1.0（無 auth 方法），即使 JS 檔已更新到 v0.1.2。前端 PluginForms 以 `plugin.methods.includes("auth.getMethods")` 判定是否顯示「插件账号」。

Fix：重新導入 v0.1.3。dev_host `list` 實測青空 methods 包含 auth.getMethods/submit/getProfile/logout。Android app 有 AndroidLogin provider，webview feature 可用。

登录 API 實測：POST /auth/login 需圖形驗證碼（回「验证码错误或已过期」），無法純程式完成；WebView 登入讓使用者在官網自行輸入驗證碼，完成後 /user/profile 確認。

## 2. AGE 動漫沒有動畫列表

根因：getCategories() 回空陣列，分類頁只有推薦入口；日志则因 HGhub host 尚未将 log export 接入 UI（IMPLEMENTATION.md 记载），属宿主限制。

Fix：AGE 用 search?query=<type> 當分類來源，提供 TV番劇 / OVA / 劇場版 / 全部 四類，catalog.list 按 categoryId 分頁。实机分類頁已顯示真實動畫列表（截圖 v013-category.png）。

## 3. 推薦分區排列

根因：host CSS `.hpp-layout-row .hpp-media-card{min-width:155px;max-width:180px}` 讓 row 橫向擠很多卡片。

Fix：host patch 加 `.hpp-home-source .hpp-layout-row .hpp-cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}`，只作用推薦分區。实机一行 2 項（截圖 v013-recommend.png）。

## 交付
- hghub-hongguo-0.1.3.zip（三源 v0.1.3）
- host-patch/hghub-cenc.patch（含 CENC + 排版）
- android/HGhub-CENC-arm64-debug.apk（重建，含排版 fix）
