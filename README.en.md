# LinkSuture

[中文](README.md) · [DSH plugin](plugins/linksuture-dsh/README.md) · [Implementation notes](plugins/linksuture-dsh/docs/DETAIL.en.md) · [Security](SECURITY.md) · [Privacy](PRIVACY.md) · [Changelog](CHANGELOG.md)

**Version 0.1.1** · MIT · Windows 10/11 · Node.js 20+ · zero third-party runtime dependencies

LinkSuture is a local network diagnostics and reversible recovery tool. It distinguishes Wi-Fi/DHCP faults, captive portals, bad DNS choices, single-node failures, and a failing upstream. It edits only its own marked `hosts` section and only when the evidence supports it. It includes a **read-only DeepSeek Harness (DSH) status plugin**.

> Unofficial project. Not affiliated with, authorized by, sponsored by, or endorsed by DeepSeek, DSH, Microsoft, Apple, any school, or any carrier. Names identify compatibility only; no third-party logos are used. Use it only on devices and networks you own or are authorized to administer.

## What version 0.1 does

| Area | Behavior |
| --- | --- |
| Cadence | Healthy checks every **30 s**; failed checks and failed recoveries retry after **15 s**; return to 30 s when healthy again |
| Node reliability | Per-round observations update an EWMA score: success α=0.25, failure α=0.30. At least 3 samples and score ≥0.70 means `reliable`; <0.50 means `unreliable`; otherwise observing |
| Anti-flap | Observe consecutive failures before switching. Never proactively pin an observing or unreliable node. A replacement must be healthy, not cooling down, reliable, and ahead of the current pinned node by at least 0.08. Failed nodes cool down for 180 s. Stay put when no reliable replacement exists |
| Real probes | A normal TLS request to `api.deepseek.com`, authenticated with a credential already on this machine. Only a valid authenticated response is healthy; TCP reachability, 401, a fake 200, and timeouts do not count. Credential values never enter logs, state, or reports |
| DSH protection | Bounded longer retries for both built-in DeepSeek model providers: `normal` mode, up to **60** retries, **180 s** maximum backoff, **15 min** stream-idle timeout. Brief outages no longer stop work almost immediately, but retries are not unbounded |
| DSH plugin | `linksuture-dsh@0.1.1` shows its local status card only in **DSH plugin management → LinkSuture plugin details → Settings**, never in the conversation UI: guard freshness, pinned node and reliability, next cadence, reliability counts, DSH protection, and expandable node details. Same-origin read-only; no write route and no credential access |
| Reports and releases | Redacted HTML/JSON reports, last 20 kept; root project and plugin can be packed independently; release artifacts have checksums |

## Quick start

```powershell
# Read-only diagnosis; does not edit hosts or require third-party dependencies
.\LinkSuture.cmd diagnose

# Preview a recovery plan, then start the continuous guard (hosts changes need Administrator)
.\LinkSuture.cmd repair --dry-run
.\Start-AutoFix.cmd

# Undo the hosts section managed by LinkSuture when needed
.\LinkSuture.cmd rollback
```

- Node entry point: `node src/cli.js guard --max-cycles 1`; see `node src/cli.js --help` for all options.
- `Start-AutoFix.cmd` opens an Administrator console; keep it running. Exit an older static `deepseek-fix.py` first so two tools do not compete for `hosts`.
- The original file is backed up. Only marked sections are changed, preserving unrelated lines and later edits by other programs. Uncertain evidence or a failed write is reported as failure, never success.
- It does not disable security software, bypass TLS/authentication/paywalls, or fill in portal passwords. `portal --open` is explicit and opens only a validated portal entry.

## DSH plugin

The bundle lives in [`plugins/linksuture-dsh`](plugins/linksuture-dsh). Installation, preview, and bilingual notes are in the [plugin README](plugins/linksuture-dsh/README.md). It is a normal DSH bundle: installing it registers `GET /linksuture/status` on the Host and contributes the status card through `plugins.bundle.settings` only to its own plugin detail Settings page. It registers no conversation or composer component.

- The Host returns only whitelisted fields and accepts no writes; DSH supplies same-origin authentication.
- The client uses no CDN, remote fonts, or images, and writes no localStorage or cookies. It refreshes every 10 s and follows the DSH language for Chinese/English.
- With no data it asks you to start the guard; the card reports status and does not replace `Start-AutoFix.cmd`.
- See [implementation notes](plugins/linksuture-dsh/docs/DETAIL.en.md) for development and acceptance.

## Data, rollback, and limits

- Runtime data defaults to `%LOCALAPPDATA%\LinkSuture\data` and can be redirected with `LINKSUTURE_DATA_DIR`. State, backups, and logs are private local data and are not shipped in release archives.
- `LinkSuture.cmd rollback` restores the original `hosts`. A normal guard exit (Ctrl+C) removes its own managed section. After an abnormal exit, run `rollback` first.
- LinkSuture cannot repair a global DeepSeek upstream outage or migrate an already-broken request. Automatic recovery targets Windows and does not guarantee service availability.
- API-key-only reads are the default; private account-token compatibility probing is disabled by default. See [Security](SECURITY.md) and [Privacy](PRIVACY.md) for the full boundaries.
- MIT licensed; no express or implied warranty. Never attach real credentials, unredacted reports, or private logs to an issue.

## Layout

```text
LinkSuture/
├─ src/                     Probes, DNS, reliability, policy, hosts, reports
├─ plugins/linksuture-dsh/  DSH 0.1.1 bundle (Host, Web client, i18n, docs)
├─ tests/                   Policy, recovery, privacy, UI binding, plugin tests
├─ Start-AutoFix.cmd        Administrator guard entry
└─ release/                 Optional local artifacts directory (archives, checksums; not versioned)
```
