# DSH Campus API Fix 0.2.3 — Implementation Notes

[Plugin README](../README.md) · [中文](DETAIL.zh.md) · [Project home](../../../README.md)

## Purpose and boundary

Give DSH users a compact view of whether network protection is working, with the most useful guard cadence, timeout, and cooldown thresholds close at hand. **The guard measures and recovers; the plugin reports status and safely updates the guard's user configuration.** With no data the plugin still loads and prompts you to start the guard.

## Components

| Part | Location | Responsibility |
| --- | --- | --- |
| Core guard | `src/reliability.js`, `src/engine.js`, `src/policy.js` | 30 s / 15 s default cadence, EWMA scores, cooldown, switch margin, reports, hosts rollback |
| Settings model | `plugins/dsh-campus-api-fix-plugin/settings.cjs` | Field metadata, defaults, whitelist validation, atomic user `config.json` save/reset, former data-directory compatibility |
| Host half | `plugins/dsh-campus-api-fix-plugin/index.js` | Reads whitelisted runtime data and DSH profile settings; registers same-origin status/settings routes |
| Web half | `plugins/dsh-campus-api-fix-plugin/client.js`, `locale/*.json` | Status card and settings form in the plugin detail Settings page, save/reset, Chinese/English, accessible state labels |
| Manifest | `plugins/dsh-campus-api-fix-plugin/package.json`, `cordis.patch.yml` | Declares the DSH bundle and Web client injection; DSH owns installation |

## Cadence and anti-flap

1. Each real authenticated result updates that node's EWMA: `score = score + α × (outcome − score)`, with α=0.25 for success and α=0.30 for failure. Initial score 0.5. After at least `reliability.minSamples` (default 3) samples, ≥0.70 is `reliable`, <0.50 is `unreliable`, and the rest is `watching`. Separate success/failure totals and consecutive failures feed diagnostics.
2. A healthy verdict schedules the next round in `intervalSec` (default 30 s); failed checks, failed recoveries, or cases needing another confirmation use `retrySec` (default 15 s). Failed nodes get `avoidUntil` `reliability.cooldownSec` (default 180 seconds) into the future and are not switch targets while cooling.
3. Automatic switching only upgrades to a **healthy, non-cooling, reliable** candidate whose score leads the current pinned node by at least 0.08. If none exists, stay put. The guard never proactively pins a `watching` or `unreliable` node, so two weak uplinks do not cause ping-ponging.
4. A failed probe, broken gateway, or shared-upstream failure is not reported as healthy, and hosts are not edited just to improve a report.

## Guard settings model and hot reload

- **Scope:** 12 integer keys across checks (`intervalSec`, `retrySec`, `probeTimeoutMs`, `dns.queryTimeoutMs`, `portal.timeoutMs`, `failureThreshold`), reliability (`reliability.minSamples`, `reliability.cooldownSec`), and recovery (`repair.actionCooldownSec`, `repair.backoffMaxSec`, `repair.postActionCheckSec`, `repair.maxRecoveryAttemptsPerHour`). Each has a default and bounds; `repair.backoffMaxSec` must be at least `repair.actionCooldownSec`.
- **Write:** defaults to `%LOCALAPPDATA%\dsh-campus-api-fix\data\config.json` (`DSH_CAMPUS_API_FIX_DATA_DIR` or `USER_CONFIG` can redirect it). Before saving, the Host re-reads existing JSON and only overwrites/adds managed keys, preserving credential fields, custom settings, and unknown fields. Defaults are not needlessly persisted. It writes a sibling temporary file and atomically renames it, with cleanup on failure; if atomic replacement is unavailable it falls back to a direct write. A failed write leaves the original untouched. Corrupt JSON is never overwritten; the API returns `CONFIG_UNREADABLE` until the file is repaired or moved.
- **Read/migration:** if the new data directory is absent but the former `%LOCALAPPDATA%\LinkSuture\data` (or matching redirected directory) exists, it is reused. Missing managed keys in an older config are displayed as defaults.
- **Reset:** removes only managed keys already persisted; sibling credentials, custom settings, and other fields remain. Corrupt JSON is likewise rejected for reset.
- **Apply:** `engine.js` re-reads effective configuration before each cycle and merges it into that cycle's snapshot (managed keys only). The next check uses the new `intervalSec` / `retrySec`, without resetting the pinned node, reliability history, hosts baseline, or recovery counters. A running guard applies changes on its next cycle; no restart is required.

## Plugin data flow

```text
local state/reports ──────────┐
                               ├─ Host buildSnapshot() ── whitelisted JSON ── GET /dsh-campus-api-fix/status ── Web Settings status card
DSH profile (read-only subset)┘                                                           (same-origin, read once on open + manual refresh)
local config.json ────────── GET /dsh-campus-api-fix/settings ── current form values/defaults
local config.json ────────── POST /dsh-campus-api-fix/settings (save) / reset ── validation + atomic write ── next-cycle guard reload
```

- Status route: `GET` and `HEAD` succeed; other methods return 405 with `Allow: GET, HEAD`; responses set `no-store` and `nosniff`. DSH `webServer` provides same-origin authentication; the bundle opens no anonymous network listener.
- Settings read: `GET /dsh-campus-api-fix/settings` returns current whitelisted values, defaults/limits as exposed by the Host, and validity information. A corrupt file is reported explicitly rather than being overwritten with fabricated defaults.
- Settings write: `POST /dsh-campus-api-fix/settings` accepts only same-origin JSON objects with managed integer keys; `POST /dsh-campus-api-fix/settings/reset` resets only managed keys. Cross-origin requests, non-JSON bodies, arrays, unknown keys, non-integers, out-of-range values, backoff below action cooldown, and oversized bodies are rejected; error responses do not leak system paths. Other methods return 405; `/status` accepts no writes.
- `buildSnapshot` explicitly selects version, capture time, cadence, guard liveness/report age, pinned node and latest verdict, run count, report summary, each candidate's IP/level/score/sample count/success-failure totals/cooldown, aggregate counts, and DSH retryPolicy whitelist plus `streamIdleTimeoutMs` for the two built-in DeepSeek providers.
- `readDshProtection(profileDir)` matches only top-level `llm-deepseek` and `llm-deepseek-account`; a `retryPolicy` field must be inside that provider's child block. It returns no full model config, environment values, secrets, or credentials.
- A guard is fresh only when the `guard.lock` PID exists and the latest report is at most 95 seconds old. Otherwise the UI distinguishes stopped, stale data, and an older guard. State from an older guard without reliability samples falls back to observing; the card does not fabricate a reliable score.
- The Web half registers the `dsh-campus-api-fix` locale namespace through `__ModuleLoader__` and contributes one combined status/settings component only to `plugins.bundle.settings`. The component checks `subject.kind === 'bundle'` and `subject.pkg.name === 'dsh-campus-api-fix-plugin'`, returning nothing for other bundles; it registers nothing in `conversation.composer.dock` or any conversation slot. The Web client declares the `@deepseek-ai/dsh-client-ui-plugin-manager` dependency. It uses only `React.createElement` and inline styles: no build step, CDN, or browser storage. It reads status once when mounted and again only on an explicit Refresh click; it creates no `setInterval`, `setTimeout`, `requestAnimationFrame`, or background stream. Chinese and English entries mirror the Host fields.

## Running in DSH

- Install through DSH → Plugins → Add plugin → the `plugins/dsh-campus-api-fix-plugin` directory, or the release's `dsh-campus-api-fix-plugin-0.2.3.tgz`. Do not hand-edit the profile's `package.json` or installation metadata; the DSH bundle mechanism resolves, enables, and reloads packages. A running DSH reloads local bundle changes or prompts for a refresh.
- Autostart: `apply(ctx, config)` in `index.js` calls `autostart.ensureGuard({ dataDir })` by default and uses only the bundled `guard/src/cli.js guard --quiet` (`sync-guard.cjs` copies root `src/` and `config.json` during `prepack`). A live PID lock is reused and a stale lock is ignored. Node is resolved from an explicit path, PATH, then DSH desktop's bundled runtime. Spawn errors only log a warning and never block DSH startup. The detached guard is not guaranteed to outlive DSH; the next DSH launch starts it again automatically. `Start-AutoFix.cmd` remains for standalone use or an elevated repair session. Do not run guards from two versions at once.
- Compatibility: DSH `0.4.0-rc.2` (desktop Web), Node ≥20. The form does not edit hosts, reconnect Wi-Fi, change DSH retry protection, execute commands, or edit arbitrary config keys.
- Upgrading from the former `linksuture-dsh`: disable/remove the old package in DSH plugin management, then install `dsh-campus-api-fix-plugin@0.2.3`. The new guard still reads the old status file format and adopts the former hosts markers on first write.

## DSH protection settings

For the two existing providers `llm-deepseek` and `llm-deepseek-account`, the `config` uses bounded retries: `mode: normal`, `maxRetries: 60`, `backoff.maxDelayMs: 180000`, `streamIdleTimeoutMs: 900000`. Existing `initialDelayMs: 2000` and `jitterRatio: 0.2` stay. `normal` still stops at its limit: this is longer handling, not an infinite loop. Back up the real profile into the workspace before edits; the plugin shows the effective values read-only and does not edit them in this form.

## Verification and release

- `npm test`: 63 tests covering scheduling, EWMA convergence and thresholds, cooldown/margin, report redaction, Host status/settings route methods and same-origin validation/error handling, settings metadata/bounds, atomic save/reset, migration, corrupt JSON, real subprocess hot reload, the Settings slot and subject filter, bilingual key parity, dangerous browser storage APIs, static guards against client timers, byte-for-byte bundled-guard sync, Node resolution, live-PID reuse, stale-lock launch, spawn failure degradation, default mount autostart, and direct hosts write fallback when temp-file creation fails.
- Live preview: install and load the plugin in a running DSH, confirm no DSH Campus API Fix composer card appears in conversations, open the DSH Campus API Fix detail in plugin management and verify the live status card, node details, and settings form on its Settings page; then check status JSON contains no credential fields. Archived screenshots are release evidence, not a substitute for a live test.
- The root archive contains CLI, DSH bundle, and Chinese/English docs; the namespaced plugin is packed separately with `npm pack` (its `prepack` script syncs `guard/`). Both are version `0.2.3`; release assets include SHA-256.
- MIT, unofficial, no warranty. Read-only does not remove authorization duties: use only on owned or authorized devices and redact reports before sharing.
