# AI Clock Bridge

**AI Clock Bridge is a Token Monitor background plugin that exports a small, local status snapshot for a companion Windows taskbar clock.** It does not replace the taskbar, add a floating window, scan agent logs, or send network requests.

![Windows 11 taskbar clock showing an estimated AI rate](docs/images/taskbar-weighted.png)

The plugin reports a *recent-request, duration-weighted output estimate*. The `~` marker means this is not per-token streaming speed and is not total throughput across parallel requests.

## Compatibility and installation

- Token Monitor **0.109.0** on Windows 10/11 x64.
- The companion clock extension requires [Windhawk](https://windhawk.net/) and the source in [`windhawk/taskbar-clock-ai-local.wh.cpp`](windhawk/taskbar-clock-ai-local.wh.cpp).
- Import this plugin through **Settings → Plugins → Install from file**, review it, and enable both the plugin and **Run in background**. The first installation requires an explicit trust confirmation.

The Windhawk extension is a separate mod because a Token Monitor plugin cannot edit Explorer or the Windhawk taskbar directly. In Windhawk, create a local mod from the companion source, enable `AiClockEnabled`, and set `AiClockStateFile` to:

```text
%APPDATA%\Token Monitor\plugin-data\ai-clock-bridge\ai-status.json
```

Use placeholders such as `AI %ai_tps%`, `AI ~%ai_tps%`, or an optional `%ai_active_sessions%` in the clock format. Keep only one taskbar clock mod enabled. The source includes the original GPL notice and modification provenance.

## Reading the values

- `AI ~128 t/s` — recent output tokens divided by the accumulated timing duration of matching requests.
- `AI 0 t/s` — zero only when available session coverage confirms no supported active generation.
- `AI —` — the source is unavailable, stale, changing during a query, or has no usable timing sample.
- `%ai_active_sessions%` — explicitly observed running Claude, Codex, or Antigravity sessions within the activity lease.

The rate sample expires after 8 seconds. Session observations use a 30-second lease; the writer heartbeat is 4 seconds; the source is rejected after 120 seconds. Partial coverage is never presented as a confirmed idle state.

## Data and privacy

The backend calls only the Token Monitor `app.context` and cached `data.query` interfaces for today’s `usage` and `sessions` records. It does not inspect raw logs, initiate provider requests, write to Agent configuration, or send data off the computer.

The local JSON file is limited to fixed state fields, counters, sequence and time values. It excludes API keys, prompts, responses, session titles, device names, file paths, and host error text. The file is stored under Token Monitor’s plugin-data directory with local-user permissions.

## Limitations

Token Monitor’s current data source does not expose a per-token streaming counter or a normalized parallel aggregate. This plugin therefore cannot claim true instantaneous generation speed or cross-agent total throughput. Requests without throughput timing are excluded, and clients or activity whose current coverage is incomplete reduce the displayed state to unavailable or partial rather than being guessed.

## License and maintenance

AI Clock Bridge is a community integration maintained by Le0v1n, not an official Token Monitor or Windhawk product. Original plugin code is MIT licensed. The companion Windhawk derivative is GPL-3.0-only; attribution and license details are in [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md).

[Changelog](CHANGELOG.md) · [All plugins](../../README.md)
