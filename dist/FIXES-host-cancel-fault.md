# 宿主修復：「連續故障，已停止」不是插件崩潰，是取消被當成故障

適用：HGhub 宿主 0.0.6（base commit `9a2585e`）+ `host-patch/hghub-cenc.patch` 之後再套 `host-patch/hghub-cancel-fault.patch`。
插件集版本不變（v0.6.7）：本次沒有改任何插件程式碼。

## 症狀

在 neo 7（RMX5060 / Android，com.hghub.player）切換到筆盒（zhenguojian.beabox）時，列表區塊顯示「連續故障，已停止」，之後整個插件持續回 `INTERNAL 运行时连续故障，已停止；请重试或重新启用插件`，只能按重試或重啟插件才會恢復。4kav 等「秒失敗」的源不會出現。

## 定位證據

1. 插件自己的診斷日誌（`hpp/zhenguojian.beabox/storage.json`，v0.6.7 新增）在事發的 420 ms 內解出 27 筆：`call catalog.list` 9 次、`fetch.ok` 全部 HTTP 200、`api.ok` 正常、`catalog rows=20`；**沒有任何 `fetch.err` / `api.fail` / `fail`**。另外兩次成功之後就沒有 `done` 記錄，代表 JS 在執行中被外力中止，不是插件回錯。
2. 宿主日誌只有一筆 `运行时连续故障，已停止`（`native/logs.rs` 是記憶體 ring buffer，pump 失敗本身不寫日誌）。
3. 用真機 WebView CDP（`webview_devtools_remote_<pid>` → `Runtime.evaluate` → `window.__TAURI_INTERNALS__.invoke("hpp_manage", …)`）重現：8 個併發 `catalog.list`，180 ms 後全部 `cancel`，回傳是 `1 ok + 1 CANCELLED + 6 INTERNAL 插件运行时已重建`。一次 pump 失敗會把同一代（generation）所有在飛呼叫一起打死。
4. 對照組 4kav：同樣 8 併發取消，全部乾淨回 `CANCELLED`，沒有「已重建」。差別是 4kav 的請求秒失敗、沒有長時間在飛的工作可被中斷。
5. 關閉插件診斷（`settings.set diag=false`）後仍會出現「已重建」，排除診斷日誌的 detached promise。

## 根因

`src-tauri/crates/hpp/src/runtime.rs` 的 worker 迴圈（:571-593）：

- 前端切換片源／分頁時（`src/plugins/usePluginRequests.ts:13/18`、`metadataCache.ts:14/19`）會對所有 pending requestId 送 `cancel`。
- 取消讓 `CancellationToken` 變成 cancelled，引擎的 interrupt handler（:67-83）看到 `is_cancelled()` 就把 `interrupted` 設為 true 並中止正在執行的 JS job。
- 迴圈看到 `pump.is_err() || interrupted`，把該代所有呼叫 drain 掉、`generation += 1`，然後無條件 `failures += 1`。
- 連續 3 次 `failures` 就到達熔斷，寫入錯誤並 `break`，整個插件進入「已停止」。

取消是「呼叫方主動走人」，不是插件故障，卻被計入連續失敗。切換幾次分頁（每次取消一批在飛呼叫）就能在沒有任何真實錯誤的情況下把計數推到 3。這就是為什麼只有「請求會慢、切換會被取消」的筆盒中槍。

## 修法

`host-patch/hghub-cancel-fault.patch`（+18 / -1，單檔 `runtime.rs`）：在失敗分支先判斷被中止的 owner 呼叫是否已被呼叫方取消，取消就不計數。

```rust
let cancelled_owner = calls
    .get(&owner)
    .is_some_and(|c| c.cancel.is_cancelled())
    || token_map
        .lock()
        .unwrap()
        .get(&owner)
        .is_some_and(CancellationToken::is_cancelled);
…
generation += 1;
if !cancelled_owner {
    failures += 1;
}
```

保留原本的 3 次熔斷：真實的引擎例外（未處理 promise rejection、1 秒 slice 超時等）照舊累計，該熔斷的還是會熔斷。這樣「取消」既不累加、也不會把既有的真實失敗抹掉。

第一版曾把「取消」寫成 `failures = 0`（直接清空），語義太寬，已改成「不計數」。

## 驗證（同一工具鏈 A/B）

用 `cargo build --example dev_host -p hghub-hpp` 各編一份 baseline / patched 的 `dev_host.exe`，跑同一支 `.out/probe-cancel-fast.mjs`：6 個分類併發 `catalog.list`，60 ms 後全部 cancel，做 8 輪，最後再發一次正常呼叫當健康檢查。

| 版本 | 第 0-2 輪 | 第 3 輪起 | 健康檢查 | 宿主錯誤日誌 |
| --- | --- | --- | --- | --- |
| baseline | 1 CANCELLED + 5 REBUILT | 6 個全部 FUSED | FUSED（`INTERNAL 运行时连续故障`） | 1 筆 |
| patched | 1 CANCELLED + 5 REBUILT | 同樣每輪 1 CANCELLED + 5 REBUILT，8 輪不熔斷 | ok，rows=20、total=388210 | 0 筆 |

真機端要看的是：切換片源幾次之後不再出現「連續故障，已停止」；單次切換仍可能在宿主日誌看到「插件运行时已重建」的一次性重建，那是預期行為（中止的 JS 狀態不重用），但不會累積成熔斷。

## 套用與回退

```powershell
cd <HGhub 源碼根>
git apply host-patch/hghub-cenc.patch
git apply host-patch/hghub-cancel-fault.patch
```

建置步驟見 `ANDROID-BUILD.md`。回退只需 `git checkout -- src-tauri/crates/hpp/src/runtime.rs` 並重編。
