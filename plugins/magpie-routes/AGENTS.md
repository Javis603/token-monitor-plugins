# Magpie Routes

Read-only view of Magpie's routing page for the page, Notch, Dock and rail. Repository-wide rules are in the root `AGENTS.md`; the surface design is in `docs/magpie-routes-design.md`.

## Where things live

- `gateway.cjs`: the only way data enters. It projects Magpie's trace and allowance cards onto an allowlist.
- `backend.cjs`, `history.cjs`: loopback reader; retained-day history and the day's account tallies.
- `ui.mjs`: state and actions. `views.mjs`: page, Notch, Dock and rail layouts.
- `request-list.mjs` and `request-list.css`: the Requests and Accounts-and-keys blocks, built from Magpie's own DOM and class names (`rt-*`).
- `model.mjs`, `story.mjs`, `routing-words.mjs`, `flight.mjs`, `context.mjs`: seat state, Magpie's wording, wires and flights, the context card.
- `locales.mjs`: `en`, `zh-TW`, `zh-CN`.

## Tripwires

- **Align read-only behaviour, not every upstream tag.** Use `SOURCE-NOTICE.md` to find the full revisions already adapted, then compare the upstream routing UI and gateway sources at the target release. Take changes that affect this plugin’s routing display, quota, request metadata or history; skip upstream editors and gateway controls. Record the new full revision and the scope it covers. Preserve account- versus model-level rests, manual lifts and day-tally semantics.
- **Read-only and metadata-only.** Nothing writes to Magpie. A new field in `gateway.cjs` must be display metadata (a count, a name, a time); never a prompt body, session text, masked value or credential. The projection tests in `tests/magpie-routes.test.mjs` pin this.
- **Follow upstream account-masking semantics while preserving the plugin's existing presentation.** Compare Magpie's masking scope when syncing upstream, including which account identifiers and sensitive display values are masked across text, tooltips and in-flight requests. Preserve the plugin's established visual treatment, layout, controls, defaults and cross-surface synchronization unless explicitly requested otherwise. Adapt the implementation to Token Monitor's host boundaries rather than copying Magpie's global DOM masking mechanism.
- **A request is its id and its time.** Ids repeat after a gateway restart: use `requestKey`, never the id alone, for selection, history points, rows and replay flights. History keeps the latest 2,000 by recorded time, not file order.
- **A seat belongs to its routing group.** A shared account can have separate rows, progress and flight targets under two group headings. Preserve pinned and nested member order without sending stable account pins to the renderer.
- **Numbered history files are part of the day.** When a plain file and its gzip counterpart overlap, count matching records once and retain late writes. Keep the selected day’s list, day count and account tally consistent.
- **A provider is one box.** Group a provider's accounts before drawing. Sorting the whole list by name split one provider across runs, and the later run replaced the earlier, so accounts vanished from the list.
- **One account key.** `accountKey` in `request-list.mjs` and `key` in `history.cjs` (provider, who and plan) must stay identical, or a day tally and its live rows count one account twice.
- **The request list caches its repaint.** A new input that rows or accounts depend on (the clock, `lifted`, tallies, cards) must be part of the cache key in `render()`, or the list shows stale data until something else changes.
- **The list wakes itself when it must.** The backend only repaints on a gateway push, so a rest that ends, and its countdown, would freeze on an idle gateway. `renderActs()` schedules `restTimer` for the earliest rest end, at most 30 seconds out, and `dispose()` clears it; a replay has its own clock and schedules none.
- **Pausing a replay freezes every loop.** The replay clock and the wire layer run separate animation frames; both must stop, resuming must not jump ahead, and a frame between recorded events still carries the plan's total duration or the slider stalls between them.
- **Interactive marks need the keyboard.** Context-history points and similar SVG targets keep their role, `tabindex`, label and Enter/Space handling.
- **New wording goes into all three dictionaries.** Add the key to `en` (value equal to the key), `zh-TW` and `zh-CN`; a test requires the same keys everywhere. Use Magpie's own English wording.
- **Base CSS must not outrank copied Magpie rules.** Glue rules in `request-list.css` are wrapped in `:where()`; Magpie's copied rules keep their selectors and take Token Monitor's theme through the `--rt-*` variables.
- **Decided look (keep unless asked):** the stage, caption and context sit flat on the page; the context card, request list and account list are the only cards. The request list is bounded to 216–420px by the window and draws 100 more rows as it scrolls; it has no sorting or paging. The page has no agent filter (Magpie has none); the Notch keeps its own. Numbers use K, M and B.
- **The Electron smoke test stops at the first failing check.** Fix them one at a time. A new regression check should fail on the code before the fix: confirm that by running it against the old file.
