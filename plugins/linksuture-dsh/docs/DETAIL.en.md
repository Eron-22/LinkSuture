# LinkSuture 0.1.1 — Implementation Notes

[Plugin README](../README.md) · [中文](DETAIL.zh.md) · [Project home](../../../README.md)

## Purpose and boundary

A compact view of whether network protection is working, without putting recovery operations into chat. **The guard measures and recovers; the plugin only reports.** With no data the plugin still loads and prompts you to start the guard.

## Components

| Part | Location | Responsibility |
| --- | --- | --- |
| Core guard | `src/reliability.js`, `src/engine.js`, `src/policy.js` | 30 s / 15 s cadence, EWMA scores, cooldown, switch margin, reports, hosts rollback |
| Host half | `plugins/linksuture-dsh/index.js` | Reads whitelisted runtime data and DSH profile settings; registers a read-only same-origin route |
| Web half | `plugins/linksuture-dsh/client.js`, `locale/*.json` | Status card in the plugin detail Settings page, automatic/manual refresh, Chinese/English, accessible state labels |
| Manifest | `plugins/linksuture-dsh/package.json`, `cordis.patch.yml` | Declares the DSH bundle and Web client injection; DSH owns installation |

## Cadence and anti-flap

1. Each real authenticated result updates that node's EWMA: `score = score + α × (outcome − score)`, with α=0.25 for success and α=0.30 for failure. Initial score 0.5. After at least 3 samples, ≥0.70 is `reliable`, <0.50 is `unreliable`, and the rest is `watching`. Separate success/failure totals and consecutive failures feed diagnostics.
2. A healthy verdict schedules the next round in `intervalSec=30`; failed checks, failed recoveries, or cases needing another confirmation use `retrySec=15`. Failed nodes get `avoidUntil` 180 seconds into the future and are not switch targets while cooling.
3. Automatic switching only upgrades to a **healthy, non-cooling, reliable** candidate whose score leads the current pinned node by at least 0.08. If none exists, stay put. The guard never proactively pins a `watching` or `unreliable` node, so two weak uplinks do not cause ping-ponging.
4. A failed probe, broken gateway, or shared-upstream failure is not reported as healthy, and hosts are not edited just to improve a report.

## Plugin data flow

```text
local state/reports ─┐
                     ├─ Host buildSnapshot() ── whitelisted JSON ── GET /linksuture/status ── Web Settings card
DSH profile ─────────┘                                                                      (same-origin, 10 s refresh)
```

- Route: `GET` and `HEAD` succeed; other methods return 405 with `Allow: GET, HEAD`; responses set `no-store` and `nosniff`. DSH `webServer` provides same-origin authentication; the bundle opens no anonymous network listener.
- `buildSnapshot` explicitly selects version, capture time, cadence, guard liveness/report age, pinned node and latest verdict, run count, report summary, each candidate's IP/level/score/sample count/success-failure totals/cooldown, aggregate counts, and DSH retryPolicy whitelist plus `streamIdleTimeoutMs` for the two built-in DeepSeek providers.
- `readDshProtection(profileDir)` matches only top-level `llm-deepseek` and `llm-deepseek-account`; a `retryPolicy` field must be inside that provider's child block. It returns no full model config, environment values, secrets, or credentials.
- A guard is fresh only when the `guard.lock` PID exists and the latest report is at most 95 seconds old. Otherwise the UI distinguishes stopped, stale data, and an older guard. State from an older guard without reliability samples falls back to observing; the card does not fabricate a reliable score.
- The Web half registers the `linksuture` locale namespace through `__ModuleLoader__` and contributes one status card only to `plugins.bundle.settings`. The component checks `subject.kind === 'bundle'` and `subject.pkg.name === 'linksuture-dsh'`, returning nothing for other bundles; it registers nothing in `conversation.composer.dock` or any conversation slot. The Web client declares the `@deepseek-ai/dsh-client-ui-plugin-manager` dependency. It uses only `React.createElement` and inline styles: no build step, CDN, or browser storage. Chinese and English entries mirror the Host response fields.

## Running in DSH

- Install through DSH → Plugins → Add plugin → the `plugins/linksuture-dsh` directory, or the release's `linksuture-dsh-0.1.1.tgz`. Do not hand-edit the profile's `package.json` or installation metadata; the DSH bundle mechanism resolves, enables, and reloads packages. A running DSH reloads local bundle changes or prompts for a refresh.
- Start `.\Start-AutoFix.cmd` before previewing. If the card says data is stale, check the guard console and report time. The plugin does not launch the guard.
- Compatibility: DSH `0.4.0-rc.1` (desktop Web), Node ≥20. The card is read-only; it has no buttons that write hosts, reconnect Wi-Fi, or change retry settings.

## DSH protection settings

For the two existing providers `llm-deepseek` and `llm-deepseek-account`, the `config` uses bounded retries: `mode: normal`, `maxRetries: 60`, `backoff.maxDelayMs: 180000`, `streamIdleTimeoutMs: 900000`. Existing `initialDelayMs: 2000` and `jitterRatio: 0.2` stay. `normal` still stops at its limit: this is longer handling, not an infinite loop. Back up the real profile into the workspace before edits; the plugin only shows the effective values it reads.

## Verification and release

- `npm test`: 44 tests covering 30/15 scheduling, EWMA convergence and thresholds, cooldown/margin, report redaction, Host route methods/response handling, the Settings slot and subject filter, bilingual key parity, and dangerous browser storage APIs.
- Live preview: install and load the plugin in a running DSH, confirm no LinkSuture composer card appears in conversations, open the LinkSuture detail in plugin management and verify the live status card and node details on its Settings page; then check the Host JSON contains no credential fields. Archived screenshots are release evidence, not a substitute for a live test.
- The root archive contains CLI, DSH bundle, and Chinese/English docs; the namespaced plugin is packed separately with `npm pack`. Both are version `0.1.1`; release assets include SHA-256.
- MIT, unofficial, no warranty. Read-only does not remove authorization duties: use only on owned or authorized devices and redact reports before sharing.
