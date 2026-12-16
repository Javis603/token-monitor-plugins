# 任务速度与纯白悬浮球

在 Token Monitor 中统计 Codex 与 Antigravity 的任务平均输出速度（tok/s），在悬浮球或托盘展示按最近活跃工具切换的白底单图标与实时上下文环形占比，并在会话列表显示 Antigravity 子代理真实角色名。

## 兼容性与安装

- **Token Monitor**：`>=0.81.0`（已在 Linux x64 的 Token Monitor `0.100.0` 上实测）。
- **平台**：已在 Linux x64 上验证；代码中已兼容 macOS 与 Windows 的标准数据目录，但尚未在这两个平台上完成手动实机验收。
- **适用工具**：读取本机 Codex（`~/.codex` 或 `$CODEX_HOME`）与 Antigravity（`~/.gemini/antigravity` / `~/.gemini/antigravity-ide`）本地数据，无需额外安装 Node.js。

在 **设置 → 插件 → 从文件安装** 中导入完整插件文件夹或 `.tmplugin`（或在发布后从 **探索** 安装），审阅提示后选择 **信任、安装并启用**（或选择 **仅安装** 保持停用）。

## 视图与组件

- **任务速度**（主页面、主页，首次安装默认建议放主页面）：按“本轮任务 / 当前会话 / 全部会话”展示平均输出速度（输出 Token ÷ 执行耗时，计入工具等待，不含用户发下一条消息前的空闲时间），支持按模型筛选，并包含面向插件面板的 Linux `<select>` 下拉框暗色对比度修复。
- **当前活跃 App 图标（白底）**（托盘 / 悬浮球）：按最近活跃工具自动切换 Codex / Antigravity 白底圆角图标。
- **当前对话上下文占比**（托盘 / 悬浮球）：实时展示当前活跃主对话的上下文环形进度、百分比与 `已用/上限` Token 数（`≥70%` 黄色预警、`≥85%` 红色告警，已排除子代理并兼容 Antigravity 压缩后检查点估算）。
- **Codex 任务速度（纯白）**、**Antigravity 任务速度（纯白）**、**Codex + Antigravity 双速（纯白）**（托盘 / 悬浮球）：纯白文字与徽章样式的任务速度显示项。
- **Antigravity 子代理名称**（会话内容装饰器）：将 Antigravity 子代理会话的默认名称替换为记录的真实角色名。

首次安装仅建议启用“任务速度”主页面；悬浮球组件、会话装饰与后台运行均可在安装确认页或 **设置 → 插件** 中按需勾选。

## 设置

- **自动切换悬浮球布局**（默认关闭）：开启后，后端会根据最近活跃的工具（Antigravity 或 Codex）自动把 Token Monitor 的自定义悬浮球切换为 **「活跃工具图标 + 对应配额 · 实时上下文环 · 实时输出速率」** 三段式紧凑布局。若你希望自行编排悬浮球内容，保持关闭即可。

界面支持英文、简体中文与繁体中文，其他应用语言默认显示英文。

## 数据与权限说明

插件以当前操作系统用户权限在本地运行，**不发起任何网络请求**。

- **仅以只读方式读取本地文件**：
  - Token Monitor 本地会话归档数据库（`session-usage-archive.sqlite`）。
  - Codex 本地会话记录与 SQLite 状态/耗时库（`~/.codex` 或 `$CODEX_HOME`）。
  - Antigravity 本地对话数据库、模型目录与摘要库（`~/.gemini/antigravity`、`~/.gemini/antigravity-ide`、`~/.antigravity` 或 `$ANTIGRAVITY_HOME` / `$ANTIGRAVITY_DATA_DIR`）。
- **本地写入**：
  - 仅在插件自有托管数据目录 `dataDirectory` 内写入最近活跃工具记录（`active-client-state.json`）。
  - 仅在用户主动开启 **自动切换悬浮球布局** 时，通过宿主 `app.updateSettings` 接口更新 `floatingBubbleContent` 与 `floatingBubbleCustomLayout`。
- **无外传**：不会向设备外部发送任何数据。

## 授权与维护

由 Elexs126 维护的 Token Monitor 社区插件，**并非 OpenAI Codex 或 Google Antigravity 官方产品**。原创代码与文档采用 [MIT](LICENSE) 协议，第三方品牌标识说明见 [SOURCE-NOTICE.md](SOURCE-NOTICE.md)。

[版本记录](CHANGELOG.zh-CN.md) · [全部插件](../../README.zh-CN.md)
