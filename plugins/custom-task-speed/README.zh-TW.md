# 任務速度與純白懸浮球

在 Token Monitor 統計 Codex 與 Antigravity 的任務平均輸出速度（tok/s），於懸浮球或托盤顯示依最近活躍工具切換的白底單圖示與即時上下文環形佔比，並在對話列表顯示 Antigravity 子代理角色名稱。

## 相容性與安裝

- **Token Monitor**：`>=0.81.0`（已於 Linux x64 的 Token Monitor `0.100.0` 實測）。
- **平台**：已於 Linux x64 驗證；程式已處理 macOS 與 Windows 的標準資料路徑，但尚未於這兩個平台進行手動實機驗收。
- **適用工具**：讀取本機 Codex（`~/.codex` 或 `$CODEX_HOME`）與 Antigravity（`~/.gemini/antigravity` / `~/.gemini/antigravity-ide`）本機資料，無須另裝 Node.js。

在 **設定 → 外掛 → 從檔案安裝** 匯入完整外掛資料夾或 `.tmplugin`（或於發版後自 **探索** 安裝），檢視程式碼提示後選擇 **信任、安裝並啟用**（或 **僅安裝** 維持停用）。

## 檢視與元件

- **任務速度**（主頁面、主頁，首次安裝預設建議放主頁面）：依「本輪任務 / 目前對話 / 全部對話」顯示平均輸出速度（輸出 Token ÷ 執行耗時，包含工具等待，不含使用者送出下一則訊息前的閒置時間），支援依模型篩選，並內建限定於外掛面板的 Linux `<select>` 下拉選單深色對比修正。
- **目前活躍 App 圖示（白底）**（托盤 / 懸浮球）：依最近活躍工具自動切換 Codex / Antigravity 白底圓角圖示。
- **目前對話上下文佔比**（托盤 / 懸浮球）：即時顯示目前活躍主對話的上下文環形進度、百分比與 `已用/上限` Token 數（`≥70%` 黃色預警、`≥85%` 紅色警示，排除子代理並支援 Antigravity 壓縮後檢查點估算）。
- **Codex 任務速度（純白）**、**Antigravity 任務速度（純白）**、**Codex + Antigravity 雙速（純白）**（托盤 / 懸浮球）：純白字體與徽章樣式的任務速度顯示項目。
- **Antigravity 子代理名稱**（對話內容裝飾器）：將 Antigravity 子代理對話的預設標籤替換為記錄的角色名稱。

首次安裝僅建議啟用「任務速度」主頁面；懸浮球元件、對話裝飾與背景執行皆可在安裝確認或 **設定 → 外掛** 中自行調整。

## 設定

- **自動切換懸浮球版面**（預設關閉）：啟用後，後端會依最近活躍工具（Antigravity 或 Codex）自動將 Token Monitor 的自訂懸浮球切換為 **「活躍工具圖示 + 對應配額 · 即時上下文環 · 即時輸出速率」** 三段式精簡版面。若偏好手動編排懸浮球內容，維持關閉即可。

介面支援英文、繁體中文與簡體中文，其他 App 語言預設顯示英文。

## 資料與執行

本外掛以目前作業系統使用者權限於本機執行，**不發起任何網路請求**。

- **唯讀本機檔案**：
  - Token Monitor 本機對話歸檔資料庫（`session-usage-archive.sqlite`）。
  - Codex 本機對話記錄與 SQLite 狀態／耗時資料庫（`~/.codex` 或 `$CODEX_HOME`）。
  - Antigravity 本機對話資料庫、模型目錄與摘要資料庫（`~/.gemini/antigravity`、`~/.gemini/antigravity-ide`、`~/.antigravity` 或 `$ANTIGRAVITY_HOME` / `$ANTIGRAVITY_DATA_DIR`）。
- **本機寫入**：
  - 僅於外掛受管理的 `dataDirectory` 寫入最近活躍工具紀錄（`active-client-state.json`）。
  - 僅於使用者主動啟用 **自動切換懸浮球版面** 時，透過宿主 `app.updateSettings` 介面更新 `floatingBubbleContent` 與 `floatingBubbleCustomLayout`。
- **不外傳**：不會將任何資料傳送至裝置外部。

## 授權與維護

由 Elexs126 維護的 Token Monitor 社群外掛，**並非 OpenAI Codex 或 Google Antigravity 官方產品**。原創程式與文件採 [MIT](LICENSE) 授權，第三方品牌標誌說明見 [SOURCE-NOTICE.md](SOURCE-NOTICE.md)。

[版本記錄](CHANGELOG.zh-TW.md) · [全部外掛](../../README.zh-TW.md)
