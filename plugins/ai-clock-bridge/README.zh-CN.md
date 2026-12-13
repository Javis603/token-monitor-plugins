# AI 时钟桥

**AI 时钟桥是 Token Monitor 的后台插件，用于向配套的 Windows 任务栏时钟导出一个小型本地状态快照。** 它不替换任务栏、不创建悬浮窗口、不扫描 Agent 原始日志，也不发起网络请求。

![显示 AI 估算速率的 Windows 11 任务栏时钟](docs/images/taskbar-weighted.png)

插件报告的是“近期请求按请求耗时加权的输出估算”。`~` 表示它不是逐 Token 的实时流式速度，也不是多个并行请求的总吞吐。

## 兼容性与安装

- Token Monitor **0.109.0**，Windows 10/11 x64。
- 配套时钟需要 [Windhawk](https://windhawk.net/) 和 [`windhawk/taskbar-clock-ai-local.wh.cpp`](windhawk/taskbar-clock-ai-local.wh.cpp) 中的源码。
- 在 **设置 → 插件 → 从文件安装** 导入本插件，审查后同时启用插件和“后台运行”。首次安装必须由用户明确确认信任。

Token Monitor 插件不能直接修改 Explorer 或 Windhawk 时钟，所以任务栏部分由独立时钟 mod 完成。在 Windhawk 中从上述源码创建本地 mod，打开 `AiClockEnabled`，并将 `AiClockStateFile` 设置为：

```text
%APPDATA%\Token Monitor\plugin-data\ai-clock-bridge\ai-status.json
```

时钟格式可使用 `AI %ai_tps%`、`AI ~%ai_tps%`，活跃会话数量可选显示为 `%ai_active_sessions%`。不要同时启用两个任务栏时钟 mod。源码保留原作者信息和完整修改来源。

## 数值含义

- `AI ~128 t/s`：匹配请求的新增输出 Token 数除以这些请求累计计时时长。
- `AI 0 t/s`：只有在可用会话覆盖能够确认没有受支持的活跃生成时才显示零。
- `AI —`：数据不可用、过期、查询期间发生快照变化，或没有可用计时样本。
- `%ai_active_sessions%`：在活动租约内明确观测到正在运行的 Claude、Codex 或 Antigravity 会话数。

速率样本有效 8 秒；会话观测租约 30 秒；写入心跳 4 秒；数据源超过 120 秒即拒绝。覆盖不完整时不会假装已经空闲。

## 数据与隐私

后台只调用 Token Monitor 的 `app.context` 和缓存 `data.query` 接口，读取当天的 `usage` 与 `sessions`。它不读取原始日志、不触发供应商请求、不修改 Agent 配置，也不向电脑外发送数据。

本地 JSON 只包含固定状态字段、计数器、序号和时间值，不包含 API Key、提示词、回复正文、会话标题、设备名、文件路径或宿主错误文本。文件位于 Token Monitor 的插件数据目录，使用本机用户权限。

## 限制

Token Monitor 当前数据源没有逐 Token 流式计数器，也没有可直接读取的并行归一化总吞吐。因此本插件不能宣称真正瞬时生成速度或跨 Agent 总吞吐。没有吞吐计时的请求会被排除；客户端或活动覆盖不完整时显示不可用或部分覆盖，不进行猜测。

## 许可证与维护

AI 时钟桥是由 Le0v1n 维护的社区集成，不是 Token Monitor 或 Windhawk 的官方产品。插件原创代码使用 MIT；配套 Windhawk 衍生源码使用 GPL-3.0-only。署名与许可见 [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md)。

[版本记录](CHANGELOG.zh-CN.md) · [全部插件](../../README.zh-CN.md)
