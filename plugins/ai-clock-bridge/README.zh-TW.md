# AI 時鐘橋

**AI 時鐘橋是 Token Monitor 的背景外掛，用來向搭配的 Windows 工作列時鐘輸出小型本機狀態快照。** 它不取代工作列、不建立浮動視窗、不掃描 Agent 原始日誌，也不發送網路請求。

![顯示 AI 估算速率的工作列時鐘](docs/images/taskbar-weighted.png)

外掛顯示的是「近期請求依請求耗時加權的輸出估算」。`~` 表示這不是逐 Token 的即時串流速度，也不是並行請求的總吞吐量。

## 相容性與安裝

- Token Monitor **0.109.0**，Windows 10/11 x64。
- 時鐘部分需要 [Windhawk](https://windhawk.net/) 與 [`windhawk/taskbar-clock-ai-local.wh.cpp`](windhawk/taskbar-clock-ai-local.wh.cpp)。

在 **設定 → 外掛 → 從檔案安裝** 匯入本外掛，檢查後啟用外掛與「背景執行」。首次安裝必須由使用者明確確認信任。Token Monitor 外掛不能直接修改 Explorer；請在 Windhawk 從配套原始碼建立本機 mod，啟用 `AiClockEnabled`，並將 `AiClockStateFile` 設為 `%APPDATA%\Token Monitor\plugin-data\ai-clock-bridge\ai-status.json`。

格式可使用 `AI ~%ai_tps%`；`%ai_active_sessions%` 為選用變數。請勿同時啟用兩個工作列時鐘 mod。

## 數值、隱私與限制

速率為有效計時請求的輸出 Token 除以累計耗時；8 秒沒有新樣本後失效。只有覆蓋完整且確認沒有支援的作用中生成時才顯示 `0`，否則顯示 `—`。外掛只查詢本機 Token Monitor 快取，不讀取提示詞、回覆、API Key、日誌正文或檔案路徑，也不連線外部服務。

目前資料源沒有逐 Token 串流計數或並行總吞吐量，因此不宣稱真正即時速度。原創外掛程式使用 MIT；Windhawk 衍生原始碼使用 GPL-3.0-only，詳見 [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md)。

[版本記錄](CHANGELOG.zh-TW.md) · [所有外掛](../../README.zh-TW.md)
