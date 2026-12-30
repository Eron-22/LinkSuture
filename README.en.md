# DSH Campus API Fix

[中文](README.md) · [DSH plugin](plugins/dsh-campus-api-fix-plugin/README.md) · [Submission kit](docs/SUBMISSION.md) · [Security](SECURITY.md) · [Privacy](PRIVACY.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)

**Version 0.2.3 (early preview)** · MIT · Windows 10/11 · Node.js 20+ · zero third-party runtime dependencies

**Built for closed networks such as campus Wi‑Fi and restricted enterprise networks with captive portals or gated egress.** DSH Campus API Fix is a local diagnostics and reversible recovery tool. It distinguishes Wi‑Fi/DHCP faults, captive portals, bad DNS answers, single-node failures, and a failing upstream. Only when the evidence supports it does it edit its own marked `hosts` section, so new or retried DeepSeek connections can use an endpoint verified by a real authenticated request. Its DeepSeek Harness (DSH) plugin **starts the bundled guard automatically whenever DSH opens**.

> **Unofficial project.** Not affiliated with, authorized by, sponsored by, or endorsed by DeepSeek, DSH, Microsoft, Apple, any school, or any carrier. Names identify compatibility only; no third-party logos are used. Use it only on devices and networks you own or are authorized to administer.
>
> **No security-control bypass.** It does not crack or bypass authentication, auditing, rate limits, paywalls, or access controls; does not disable security products or TLS verification; does not fill in portal credentials; and is not an “accelerate the open internet” tool. It provides local connection diagnostics, a reversible `hosts` repair, and failure protection only. Follow your school, carrier, and service terms.

## What it solves — and what it does not

| Situation | Behavior |
| --- | --- |
| Some DNS answers for DeepSeek are unusable on a campus or restricted network | Sends real HTTPS requests to candidates; only a normal API response with successful authentication counts as healthy. Pins a reliable node in the managed `hosts` section only when evidence is sufficient |
| The pinned node later becomes slow or fails | Uses EWMA reliability, a consecutive-failure threshold, cooldown, and a lead margin before switching. Stays put when no reliable alternative exists, avoiding flapping |
| Brief network jitter makes DSH stop retrying quickly | Bounded retry protection for both built-in DeepSeek providers: at most 60 retries, 180 s maximum backoff, 15 min stream-idle timeout. Retries are not unbounded |
| Captive portal, bad DHCP lease, or Wi‑Fi disconnection | Distinguishes these from a bad API node and gives the matching guidance or limited recovery; does not blindly edit `hosts` |
| Global upstream outage or account/login/billing problem | **Cannot be fixed.** The report avoids claiming success and does not guarantee service availability |
| An already-broken request | **Cannot migrate** an established TCP connection; a repair affects the next request or retry |
| Bypass a portal, firewall, rate limit, authentication, or paywall | **Not supported and not implemented.** This is not a proxy, VPN, accelerator, or cracking tool |

## Five-minute quick start

### Prerequisites

- Windows 10/11 and Node.js 20 or newer (`node --version`). There are no third-party npm dependencies and no `npm install` step.
- Download a release archive from [Releases](https://github.com/Eron-22/LinkSuture/releases) and unpack it, or `git clone` the repository, then open PowerShell in its root directory.

### Option A: command-line tool

```powershell
# 1) Read-only diagnosis: no hosts/network changes, no Administrator needed
.\DSH-Campus-API-Fix.cmd diagnose

# 2) Preview the recovery plan: still read-only
.\DSH-Campus-API-Fix.cmd repair --dry-run

# 3) Apply once: type y at the prompt, or explicitly add --yes after reviewing dry-run
.\DSH-Campus-API-Fix.cmd repair

# 4) Standalone continuous guard: opens an Administrator window (hosts edits normally need it)
.\Start-AutoFix.cmd
```

- Direct Node equivalents: `node src/cli.js diagnose`, `node src/cli.js repair --dry-run`, `node src/cli.js repair --yes`.
- `repair` is one-shot. In a non-interactive session (pipe, scheduled task, and so on) it **requires** `--yes`; without it the command refuses and changes nothing. Confirmation permits execution; it does not guarantee every system action succeeds.
- `repair --dry-run` also lists the actions it would take. Reports live under `reports/`; open the latest HTML with `.\DSH-Campus-API-Fix.cmd report --open`.

**Example output** (field layout follows a real report; host names, IPs, and network details below are synthetic placeholders):

```text
DSH Campus API Fix 0.2.3 · campus-network and intermittent-fault diagnosis
Time: 2026-01-01 09:00:00    Command: repair (dry run, no changes)
Cadence: every 30 s when healthy · retry after 15 s following failure/switch

Verdict: the currently pinned node is healthy
Pinned 203.0.113.10 passed a real request; healthy cycles check only this node, with periodic full rescans and an automatic switch if it fails.
Authenticated health check: models

Local network and portal
  Physical adapters online: 1; default gateway: 192.0.2.1 (ping OK, 8.0 ms)
  Captive portal: no interception detected

DNS answers
  OK  System DNS (bypassing hosts): 203.0.113.10, 198.51.100.23
  OK  AliDNS (223.5.5.5): 198.51.100.23, 203.0.113.10
  ...
Per-node real probes
  IP               Status     Latency/response     Source
  203.0.113.10     healthy    320 ms HTTP 200      public:AliDNS
  198.51.100.23    unhealthy  8002 ms ETIMEDOUT    system-dns

Hosts and automatic repair
  Current mapping: 203.0.113.10 -> api.deepseek.com
  Planned actions: none (read-only dry run)
```

### Option B: install the DSH plugin (recommended for daily use)

1. Download `dsh-campus-api-fix-plugin-0.2.3.tgz` (or the unpacked `dsh-campus-api-fix-plugin` directory) from Releases. The plugin bundles the complete guard runtime; it **does not require this checkout to stay on disk**.
2. DSH → plugin management → add plugin → choose that `.tgz` or directory, then restart DSH after installing or updating.
3. When the plugin loads, it starts the bundled guard at the current user's privilege level without an elevation prompt and reuses an existing live guard. Open **Plugins → DSH Campus API Fix details → Settings** to see the status card. Before the first check it shows **Guard starting**; afterwards it shows the guard online.
4. A current-user guard can display status, run lightweight probes, write reports, and alert. **System actions such as modifying `hosts` still need Administrator rights.** For automatic `hosts` repair, run `Start-AutoFix.cmd` as Administrator (a live guard is reused, so make sure the running one is elevated), or configure an elevated logon task in Windows Task Scheduler.
5. If it stays offline, verify that DSH can find `node.exe` (on PATH or in DSH desktop's bundled runtime), then run `Start-AutoFix.cmd` to inspect its console. Autostart failures only log `guard autostart: ...` and never block DSH startup.

- The plugin contributes only a Settings-page status card and a form for 12 guard parameters. It is not mounted in conversations or the composer, does not poll in the background, and its HTTP routes never read credentials or edit `hosts`. See the [plugin README](plugins/dsh-campus-api-fix-plugin/README.md).
- `diagnose` and `repair --dry-run` do not need Administrator; applying `repair` or running a guard that edits `hosts` normally does.

## How risk is reduced

- **Real probes:** uses an existing local DeepSeek credential for a normal TLS request to `api.deepseek.com` and judges by the real authentication result. A 401, fake 200, TCP reachability, or timeout is not healthy. Credential values never enter logs, state, or reports.
- **Anti-flap:** each round updates an EWMA score (success α=0.25, failure α=0.30); by default a node needs at least 3 samples and a score ≥0.70 to be reliable. Switching requires a healthy, non-cooling, reliable alternative that leads the current node by at least 0.08. Failed nodes cool down for 180 s by default.
- **Only its own section:** edits only the lines between `# >>> DSH Campus API Fix BEGIN ...` and `# <<< DSH Campus API Fix END`, preserving lines outside it and later edits by other programs. A full original snapshot is saved before the first write.
- **Reversible:** `rollback` supports a `--dry-run` preview; backups are automatic.
- **Failure protection:** insufficient evidence, failed writes, or an unhealthy recheck after an action are never reported as success. Automatic recovery has cooldown, exponential backoff, and an hourly attempt cap.
- **Zero third-party dependencies:** runtime uses only Node.js built-ins and repository code. No telemetry, no project-operated server, and no external fonts, images, or CDN.

## Common commands

| Command | Purpose | Administrator normally needed |
| --- | --- | --- |
| `DSH-Campus-API-Fix.cmd diagnose` | Read-only diagnosis and report | No |
| `DSH-Campus-API-Fix.cmd repair --dry-run` | Preview repair actions, no writes | No |
| `DSH-Campus-API-Fix.cmd repair` / `repair --yes` | One-shot repair after interactive or explicit consent | Yes for system changes |
| `DSH-Campus-API-Fix.cmd guard` | Continuous checks and automatic repair | Yes for system changes |
| `DSH-Campus-API-Fix.cmd status` | Pinned node, hosts state, latest report | No |
| `DSH-Campus-API-Fix.cmd rollback [--dry-run]` | Restore pre-takeover hosts or remove only the managed block, then flush DNS | Yes for system changes |
| `DSH-Campus-API-Fix.cmd portal` / `portal --open` | Check portal entry; `--open` explicitly opens a validated entry in the system browser | No |
| `DSH-Campus-API-Fix.cmd report --open` | Open the latest redacted HTML report | No |

Shared options: `--config <file>`, `--interval`, `--retry`, `--timeout`, `--auth api-key|none|account-message`, `--aggressive`, `--dry-run`, `--yes`, `--json`, `--no-color`, `--max-cycles`, `--quiet`. Run `DSH-Campus-API-Fix.cmd --help` for the full reference.

## Data, rollback, and uninstall

### Local data

- Default location: `%LOCALAPPDATA%\dsh-campus-api-fix\data` (redirect with `DSH_CAMPUS_API_FIX_DATA_DIR`). When the new directory does not exist yet, state, config, and backups are reused from `%LOCALAPPDATA%\LinkSuture\data`, and former marked `hosts` sections are adopted without data loss.
- It holds `state.json`, `backups/` (original and pre-edit `hosts` snapshots), redacted reports, `history.jsonl`, and rotating logs. This is private local data, excluded from release archives and never sent to the project (there is no project server). Logs and reports are redacted by default; see [Privacy](PRIVACY.md).

### `hosts` backup and rollback

- Regular repairs touch only the managed section and preserve unrelated lines and later edits by other programs.
- `rollback` first checks for third-party edits after the backup. If it finds any, it **removes only its own section and keeps the other new edits**. If there are none, it restores the complete pre-takeover original. If state is missing but a marked section remains, it removes only that section. DNS is flushed afterwards.
- Use `DSH-Campus-API-Fix.cmd rollback --dry-run` to preview which backup would be restored (with a SHA‑256 prefix) before running `rollback`. A normal guard exit (Ctrl+C) restores its own changes by default; after an abnormal exit run `rollback` manually.

### Uninstall the plugin and remove everything

**Disabling or uninstalling the DSH plugin does not automatically roll back `hosts`, delete local data, or stop a guard that is already running.** Clean up in this order:

1. Disable or remove `dsh-campus-api-fix-plugin` in DSH plugin management so reopening DSH no longer starts the guard.
2. Stop any remaining guard. Press Ctrl+C in a manual window. For a hidden guard started by the plugin or in the background, stop its PID from PowerShell:

   ```powershell
   $lockPath = Join-Path $env:LOCALAPPDATA 'dsh-campus-api-fix\data\guard.lock'
   if (Test-Path $lockPath) {
     $lock = Get-Content $lockPath -Raw | ConvertFrom-Json
     if ($lock.pid) { Stop-Process -Id $lock.pid -ErrorAction SilentlyContinue }
   }
   ```

3. In an Administrator PowerShell run `.\DSH-Campus-API-Fix.cmd rollback` and verify the restore or removal of the managed section.
4. Once backups are no longer needed, delete `%LOCALAPPDATA%\dsh-campus-api-fix` (and any still-used legacy `%LOCALAPPDATA%\LinkSuture\data` or `%LOCALAPPDATA%\NetRescue`).

Uninstalling the plugin keeps saved guard settings; follow the sequence above to remove local data completely.

## Troubleshooting

| Symptom | What to do |
| --- | --- |
| Access denied or failure writing `hosts` | Open the terminal with **Run as administrator** and retry. `diagnose` and `--dry-run` never need it. Check whether `hosts` is read-only or held by other security software |
| Plugin keeps showing “guard not running” | Confirm the plugin is enabled and version 0.2.3; confirm `node --version` works (or use DSH desktop with its bundled runtime); restart DSH and allow the first check; if it still fails, run `Start-AutoFix.cmd` to read the console and inspect `%LOCALAPPDATA%\dsh-campus-api-fix\data\logs` |
| The autostarted guard does not edit `hosts` | The plugin starts it without elevation. For automatic repair, let an Administrator guard run (`Start-AutoFix.cmd`). Do not run multiple guards or the old `deepseek-fix.py` at the same time |
| Script is blocked or flagged by security software | Unsigned `.cmd`/`.ps1` files can trigger unknown-publisher warnings or false positives. Review the source and compare `Get-FileHash` with the release's `SHA256SUMS.txt`; adjust PowerShell execution policy only as your organization allows. **Never** disable antivirus or TLS verification to run this project |
| Another program edits `hosts` at the same time | Close other `hosts`-editing tools first. The tool rechecks evidence and its managed section before writing; on rollback, third-party edits are preserved by removing only the project's own section |
| DeepSeek is still unreachable | Run `diagnose` and follow its verdict. Portal, DHCP, and Wi‑Fi faults need the matching remedy. A global upstream or account problem cannot be fixed by this project |

## Known limitations

- Early preview: prefer environments where a brief network interruption is acceptable; start with `diagnose` and `repair --dry-run`.
- Windows 10/11 and Node.js 20+ only. Cannot fix a global upstream outage, migrate an already-broken request, guarantee third-party availability, or guarantee that a working node exists on every network.
- An autostarted guard is not elevated and can only do what the current user may do. Elevation must be configured explicitly by the user through `Start-AutoFix.cmd` or Task Scheduler.
- Private account-token compatibility probing is off by default and is not a stable public API; ordinary users should leave it off. Only API keys are used by default.
- Full boundaries are in [Security](SECURITY.md); data fields and redaction are in [Privacy](PRIVACY.md).

## Contributing, license, and releases

- Issues with a minimal, sanitized reproduction are welcome. Never include credentials, real school names/accounts, unredacted reports, or private logs. Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md); development and test conventions are in [CONTRIBUTING.md](CONTRIBUTING.md).
- Licensed under the [MIT License](LICENSE); third-party components and licenses are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- DSH plugin submission notes, topics, and a community post template are in [docs/SUBMISSION.md](docs/SUBMISSION.md); release history is in [CHANGELOG.md](CHANGELOG.md).
