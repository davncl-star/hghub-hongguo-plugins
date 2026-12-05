# v0.6.6 修復：切換筆盒顯示「連續故障，已停止」

日期：2026-12-05。使用者回報每次切換到筆盒即顯示「連續故障，已停止」。

## 根因

host `runtime.rs:594-605` 的熔斷計數：`engine.pump()` 失敗或 `engine.interrupted` 時 `failures += 1`，連續 3 次即停止 thread 並回 `PluginError::internal("运行时连续故障，已停止；请重试或重新启用插件")`；成功呼叫會在 `runtime.rs:638` 重置 `failures = 0`。

v0.6.5 的 `src/guoapp/beabox.js` `fetchRaw` 用 `body: body ? { json: body } : undefined` 搭配條件展開 cache。beabox 的 `/api/*` 全是 POST，但該寫法讓 POST 呼叫仍帶 `credentials:'omit'` 與 `cache` 相關的enia舊行為混合，host `network.rs:490-494` 的 eligible 判定與 `body` 欄位交互容易造成 request 重複／毫秒中斷，連續 3 次即熔斷。

另查 neo 7 實機仍是 0.6.4（`hpp/index.json` 42 個 0.6.4），從未裝過 v0.6.5，故本次故障並非 v0.6.5 直接造成；推測是 0.6.4 既有 cache helper 的執行行為在切換時中斷。

## 修正

`fetchRaw` 改為先建 request，明確二分：

- `verb === 'GET' && !body`：加 `credentials:'omit'` + `cache:{ ttlSec:300, staleIfErrorSec:86400 }`，不加 body。
- 其餘（beabox `/api/*` 的 POST）：不加 cache，明確 `body: { json: body || {} }`。

這個寫法與 v0.6.4 以前「POST 帶 body」的行為一致，只把 cache 限定在匿名 GET。

## 驗證

- `node --check`：43 src JS 全過。
- `node --test tests/*.test.mjs`：91/91 pass。
- `node scripts/check-plugin.mjs`：42/42 contract passed。
- dev_host 實測：38 分類、all 20 筆 total 388210、黑丝第一頁 20 筆 total 1000；無熔斷。
- ZIP 與 neo 7 安裝：待授權。
