# Task Speeds & Pure-White Bubble

Measure Codex and Antigravity task output speed (tok/s), monitor live active-conversation context usage and active-tool white icons in Token Monitor's Floating Bubble or Tray, and display Antigravity subagent role names.

## Compatibility and installation

- **Token Monitor**: `>=0.81.0` (manually tested on Token Monitor `0.100.0`).
- **Platforms**: tested on Linux x64; macOS and Windows config paths are handled in code but not yet manually verified on those platforms.
- **Tools**: reads local Codex (`~/.codex` or `$CODEX_HOME`) and Antigravity (`~/.gemini/antigravity` / `~/.gemini/antigravity-ide`) data on the same computer. No separate Node.js installation is needed.

Import the complete plugin folder or `.tmplugin` through **Settings → Plugins → Install from file** (or install from **Discover** once published), review the code warning, and choose **Trust, install and enable** (or **Install only** to keep it disabled).

## Views

- **Task speeds** (`page`, `home`, suggested on `page`): shows average output speed (`output tokens ÷ execution time`, including tool waits and excluding user idle time) for the current task, current conversation, or all conversations, with per-model filtering and a scoped dark-theme `<select>` dropdown contrast fix for Linux.
- **Active App Icon (White)** (`tray`): compact white-rounded-badge icon that automatically switches between Codex and Antigravity based on recent local activity.
- **Active Context Usage** (`tray`): live context-window ring gauge with percentage and compact `used/limit` token readout (switches color to amber at `≥70%` and red at `≥85%`, handles Antigravity post-compaction checkpoints, and excludes subagent threads).
- **Codex Task Speed (White)**, **Antigravity Task Speed (White)**, **Codex + Antigravity Speed (White)** (`tray`): pure-white task speed readouts for Floating Bubble / Tray layouts.
- **Antigravity Subagent Names** (`main.session.content`, `decorate`): replaces generic Antigravity subagent session labels in the Sessions view with their recorded role names.

First install suggests the main **Task speeds** page only; Tray / Floating Bubble widgets, session decoration and background execution can be chosen in the installation review or **Settings → Plugins**.

## Settings

- **Auto-switch Floating Bubble layout** (default: off): when enabled, the backend automatically updates Token Monitor's custom Floating Bubble layout (`floatingBubbleContent` / `floatingBubbleCustomLayout`) into a compact 3-part strip (**active tool icon + quota · live context ring · live token rate**) following the most recently active tool (Antigravity or Codex). Leave it off if you prefer to arrange bubble items manually.

The interface supports English, Traditional Chinese and Simplified Chinese; other app languages use English.

## Data and execution

This plugin runs with the local OS user's permissions and performs **no network requests**.

- **Read-only local files**:
  - Token Monitor's local session archive (`session-usage-archive.sqlite`).
  - Codex session rollouts and SQLite state/history databases (`~/.codex` or `$CODEX_HOME`).
  - Antigravity conversation SQLite databases, model catalog and summary database (`~/.gemini/antigravity`, `~/.gemini/antigravity-ide`, `~/.antigravity`, or `$ANTIGRAVITY_HOME` / `$ANTIGRAVITY_DATA_DIR`).
- **Local writes**:
  - Stores the last active client name (`active-client-state.json`) inside the plugin's own managed `dataDirectory`.
  - Only when **Auto-switch Floating Bubble layout** is explicitly enabled, updates Token Monitor's `floatingBubbleContent` and `floatingBubbleCustomLayout` settings through the host `app.updateSettings` API.
- **No external transmission**: nothing is sent off-device.

## License and maintenance

Community plugin maintained by Elexs126; **not an official OpenAI Codex or Google Antigravity product**. Original code and documentation use [MIT](LICENSE). Vendor mark notices are documented in [SOURCE-NOTICE.md](SOURCE-NOTICE.md).

[Changelog](CHANGELOG.md) · [All plugins](../../README.md)
