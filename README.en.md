# DSH Campus API Fix

[中文](README.md) · [DSH plugin](plugins/dsh-campus-api-fix-plugin/README.md) · [Implementation notes](plugins/dsh-campus-api-fix-plugin/docs/DETAIL.en.md) · [Security](SECURITY.md) · [Privacy](PRIVACY.md) · [Changelog](CHANGELOG.md)

**Version 0.2.2** · MIT · Windows 10/11 · Node.js 20+ · zero third-party runtime dependencies

DSH Campus API Fix is a local network diagnostics and reversible recovery tool. It distinguishes Wi-Fi/DHCP faults, captive portals, bad DNS choices, single-node failures, and a failing upstream. It edits only its own marked `hosts` section and only when the evidence supports it. It includes a **DeepSeek Harness (DSH) status and guard-settings plugin**.

> Unofficial project. Not affiliated with, authorized by, sponsored by, or endorsed by DeepSeek, DSH, Microsoft, Apple, any school, or any carrier. Names identify compatibility only; no third-party logos are used. Use it only on devices and networks you own or are authorized to administer.

## What version 0.2 does

| Area | Behavior |
| --- | --- |
| Cadence | Default: healthy checks every **30 s**; failed checks and failed recoveries retry after **15 s**; return to 30 s when healthy again. Adjustable from the DSH plugin settings page |
| Node reliability | Per-round observations update an EWMA score: success α=0.25, failure α=0.30. By default, at least 3 samples and score ≥0.70 means `reliable`; <0.50 means `unreliable`; otherwise observing |
| Anti-flap | Observe consecutive failures before switching. Never proactively pin an observing or unreliable node. A replacement must be healthy, not cooling down, reliable, and ahead of the current pinned node by at least 0.08. Failed nodes cool down for 180 s by default. Stay put when no reliable replacement exists |
| Real probes | A normal TLS request to `api.deepseek.com`, authenticated with a credential already on this machine. Only a valid authenticated response is healthy; TCP reachability, 401, a fake 200, and timeouts do not count. Credential values never enter logs, state, or reports |
| DSH protection | Bounded longer retries for both built-in DeepSeek model providers: `normal` mode, up to **60** retries, **180 s** maximum backoff, **15 min** stream-idle timeout. Brief outages no longer stop work almost immediately, but retries are not unbounded |
| DSH plugin | `dsh-campus-api-fix-plugin@0.2.2` shows its local status card and settings form only in **DSH plugin management → DSH Campus API Fix plugin details → Settings**, never in the conversation UI: guard freshness, pinned node, cadence, reliability, DSH retry protection, expandable node details, and guard settings that can be saved or reset. It reads once on open, then only on manual refresh: no background polling |
| Reports and releases | Redacted HTML/JSON reports, last 20 kept; root project and plugin can be packed independently; release artifacts have checksums |

## Quick start

```powershell
# Read-only diagnosis; does not edit hosts or require third-party dependencies
.\DSH-Campus-API-Fix.cmd diagnose

# Preview a recovery plan, then start the continuous guard (hosts changes need Administrator)
.\DSH-Campus-API-Fix.cmd repair --dry-run
.\Start-AutoFix.cmd

# Undo the hosts section managed by DSH Campus API Fix when needed
.\DSH-Campus-API-Fix.cmd rollback
```

- Node entry point: `node src/cli.js guard --max-cycles 1`; see `node src/cli.js --help` for all options.
- `Start-AutoFix.cmd` opens an Administrator console; keep it running. Exit an older static `deepseek-fix.py` first so two tools do not compete for `hosts`.
- **Low-overhead guard:** a healthy 30 s cycle sends one real HTTPS request to the current pinned node, without starting PowerShell/WMI/DNS helper scans. A full scan runs every 300 s, and any failed fast check or changed hosts mapping falls back to a full diagnosis immediately. Idle waits use a timer plus config-directory events, not a busy poll. For unattended recovery, register a Windows Task Scheduler logon task for the guard (highest privileges, never stop on battery, single instance, restart after failure). A task created at the current user's privilege level can still show status, run lightweight checks and alert; system actions such as changing hosts require Administrator rights.
- The original file is backed up. Only marked sections are changed, preserving unrelated lines and later edits by other programs. Uncertain evidence or a failed write is reported as failure, never success.
- It does not disable security software, bypass TLS/authentication/paywalls, or fill in portal passwords. `portal --open` is explicit and opens only a validated portal entry.

## DSH plugin

The bundle lives in [`plugins/dsh-campus-api-fix-plugin`](plugins/dsh-campus-api-fix-plugin). Installation, preview, and bilingual notes are in the [plugin README](plugins/dsh-campus-api-fix-plugin/README.md). It is a normal DSH bundle: installing it registers same-origin Host routes `/dsh-campus-api-fix/status` and `/dsh-campus-api-fix/settings` and contributes the status-and-settings component through `plugins.bundle.settings` only to its own plugin detail Settings page. It registers no conversation or composer component.

- **Status:** the Host returns only whitelisted fields. The browser reads once when the Settings page opens and afterwards only when you click Refresh; it creates no timer or background polling. It follows the DSH language for Chinese/English. With no data it asks you to start the guard.
- **Editable settings:** the Settings page adjusts 12 guard parameters: check interval, retry interval, probe timeout, failure threshold, reliability sample count/cooldown, recovery cooldown and backoff, and more. Values are validated in both browser and Host; the Host replaces the local `config.json` atomically through a sibling temporary file (falling back to a direct write if needed) and touches only managed fields. A running guard reloads them before the next cycle without resetting the pinned node, reliability history, or hosts state. DSH's own settings are never changed.
- **Boundary:** these are local guard cadence and protection thresholds, not the DSH retry-protection settings. There is no arbitrary config editor, command execution, direct hosts editing, or Wi-Fi/portal action. The plugin is not the guard and does not replace `Start-AutoFix.cmd`.
- **Security:** write requests must be same-origin JSON with whitelisted integer fields. Cross-origin requests, unknown keys, out-of-range values, and incompatible combinations are rejected. Credentials, full DSH config, and system paths never enter responses or browser storage. The client uses no CDN, remote fonts, or images and writes no localStorage/cookies.
- See [implementation notes](plugins/dsh-campus-api-fix-plugin/docs/DETAIL.en.md) for development and acceptance.

## Data, rollback, and limits

- Runtime data defaults to `%LOCALAPPDATA%\dsh-campus-api-fix\data` and can be redirected with `DSH_CAMPUS_API_FIX_DATA_DIR`. If the new directory does not exist yet, the old `%LOCALAPPDATA%\LinkSuture\data` state, config, and backups are reused. Former marked hosts sections are adopted without data loss. State, backups, and logs are private local data and are not shipped in release archives.
- `DSH-Campus-API-Fix.cmd rollback` restores the original `hosts`. A normal guard exit (Ctrl+C) removes its own managed section. After an abnormal exit, run `rollback` first.
- DSH Campus API Fix cannot repair a global DeepSeek upstream outage or migrate an already-broken request. Automatic recovery targets Windows and does not guarantee service availability.
- API-key-only reads are the default; private account-token compatibility probing is disabled by default. See [Security](SECURITY.md) and [Privacy](PRIVACY.md) for the full boundaries.
- MIT licensed; no express or implied warranty. Never attach real credentials, unredacted reports, or private logs to an issue.

## Layout

```text
DSH Campus API Fix/
├─ src/                     Probes, DNS, reliability, policy, hosts, reports
├─ plugins/dsh-campus-api-fix-plugin/  DSH 0.2.2 bundle (Host, Web client, settings, i18n, docs)
├─ tests/                   Policy, recovery, privacy, settings, hot reload, plugin tests
├─ Start-AutoFix.cmd        Administrator guard entry
└─ release/                 Optional local artifacts directory (archives, checksums; not versioned)
```
