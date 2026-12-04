# v0.6.2 修正記錄

## 筆盒（zhenguojian.beabox）標籤分類讀取失敗

- 根因：`fetchRaw` 先前加了 `Accept-Encoding: identity`，讓 `/api/vod/latest` 直接回原始 gzip bytes；host JS host 不解密，`JSON.parse` 失敗，`getCategories` fallback 取不到 `vodClass`。
- 修正：移除 `Accept-Encoding: identity`，由 host HTTP 代理主動要求 gzip 並自動解壓，JS 層只收純文字 JSON。
- 佐證：Python 模擬 host 以 `Accept-Encoding: gzip, deflate` 請求，`Content-Encoding: gzip`，手動解壓後 `json.loads` 成功，`code=200`、`data` 為 hex 字串加密 envelope；以 identity 請求 `/vod/latest` 回 `1f 8b` gzip magic，JS 無法直接解析。
- dev_host 以 `catalog.getCategories` 真 host 呼叫仍回 `UPSTREAM_ERROR / 笔盒介面暫時不可用`，但 details 已補 `reason` / `latest` 供後續追蹤；此版本為移除 identity 後的第一版，待 neo 7 實機驗證。
