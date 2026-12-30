# Changelog / 更新记录

## 0.2.3 — 2026-12-30

### Fixed / 修正

- The DSH plugin now actually starts the guard. Previously `dsh-campus-api-fix-plugin@0.2.2` only displayed the status card and settings; it never launched the guard, so reopening DSH naturally showed “未启动/守护未运行” until `Start-AutoFix.cmd` was run separately. `@0.2.3` bundles the complete guard runtime inside the plugin and calls the fixed `guard/src/cli.js guard --quiet` entry once when the plugin mounts. A live `guard.lock` PID is reused instead of spawning a duplicate; a stale lock is ignored. Node is located from an explicit path, PATH, or DSH desktop's bundled runtime, and a missing Node or failed spawn only logs `guard autostart: ...` without breaking DSH startup. Set `autoStart:false` only for tests or explicit opt-out. / 修复插件重开后显示未启动的根本原因：0.2.2 只展示状态卡和设置，从未真正拉起守护。0.2.3 在插件内打包完整守护运行时，挂载时调用固定入口自动启动；存活 PID 直接复用，过期锁不阻塞重启，支持 PATH 与 DSH 自带 Node；失败只记日志，不影响 DSH 启动。自动启动不申请管理员权限。
- Non-elevated hosts writes no longer fail just because `C:\Windows\System32\drivers\etc` does not allow creating a sibling temporary file. `writeHosts` still prefers atomic temp+rename, but when the temp file cannot be created it now falls back to overwriting the already writable `hosts` file directly; the temporary file is cleaned up in all cases. / 修正非管理员权限下 hosts 回退写入：etc 目录不可建临时文件时不再提前失败，而是直接覆盖已有写权限的 hosts 目标并清理残留临时文件。
- Added a “守护启动中，等待首轮巡检 / Guard starting” state for a freshly alive guard without a report yet, replacing the misleading immediate offline badge. Settings default to auto-start; `autoStart: false` remains an explicit opt-out. / 新增启动中状态，避免守护刚拉起但尚未完成首轮巡检时误报未运行。

### Changed / 调整

- Repositioned the root package, DSH plugin, settings card, and READMEs as **封闭网络适用（如校园网）/ built for closed networks** — campus Wi-Fi and similarly restricted networks with captive portals or gated egress. Version advanced to `0.2.3`; plugin packaging automatically syncs the bundled guard runtime before `npm pack`. / 根包、插件与管理页描述统一改为“封闭网络适用（如校园网）”，版本升至 0.2.3，打包前自动同步随包守护。
- Added 8 startup/hosts-fallback tests; full suite is now 63 passing tests. / 新增 8 项自动启动与 hosts 回退测试，完整套件共 63 项通过。

### Security / 安全

- Logs are now redacted before writing: Authorization/Bearer values, `X-Api-Key`/`x_api_key`, `X-DSH-Auth-Token`, Cookie/Set-Cookie, `sk-` tokens, sensitive URL query values, labeled student-ID/account/password values, Windows user-directory names, `/home` user names, and MAC addresses. `redactValue` handles nested objects and arrays recursively and hides whole values for sensitive field names. / 日志在落盘前统一脱敏凭据、Cookie、带标签的学号/账号/密码、用户目录与 MAC 地址，并递归处理嵌套对象。
- Saved HTML/JSON reports always redact credentials, including when `privacy.includeHostname=true` requests full technical detail. / 保存报告始终执行凭据脱敏，包括 `includeHostname=true` 时。
- `repair` now requires explicit confirmation: interactive yes, or `--yes` in non-interactive environments after reviewing `repair --dry-run`; without confirmation it exits without changing anything. / `repair` 新增显式确认：交互输入确认，或在审阅演练后于非交互环境传入 `--yes`，否则不做任何修改并退出。
- Added `SECURITY.md` private vulnerability-reporting link, credential/log/report redaction and hosts rollback descriptions; added PRIVACY, CONTRIBUTING, THIRD_PARTY_NOTICES and DSH submission materials; rewrote README quick start, troubleshooting, uninstall and rollback guidance. Added JavaScript/PowerShell syntax checks to CI and 6 submission tests; full suite is now 69 passing tests. / 补齐安全、隐私、贡献、第三方声明与提交材料，重写 5 分钟上手/排障/卸载回滚文档，CI 增加语法检查，新增 6 项提交相关测试，完整套件共 69 项通过。

## 0.2.2 — 2026-12-28

### Changed / 调整

- Reduced guard resource use with adaptive checking. While the pin selected by the last full scan is healthy and the hosts mapping is intact, a 30-second health cycle sends **one real HTTPS probe to that node** instead of re-enumerating every candidate, starting PowerShell network/WMI/DNS/ping helpers and probing every DNS answer. A full scan still runs every `optimization.deepCheckSec` seconds (default **300**) and is forced immediately after any failed, degraded, malformed or timed-out fast check. Quick observations are marked `checkMode:"quick"`; full reports remain `checkMode:"full"`. / 守护新增自适应快慢巡检：最近一次全量确认健康且 hosts 映射完整时，健康周期只对固定节点发一次真实 HTTPS 请求，不再枚举全部候选或启动 PowerShell/WMI/DNS/ping 辅助进程；全量扫描仍每 300 秒进行，任何快巡失败、异常或映射变化立即回退全量。快速观测标记 `checkMode:"quick"`。
- The idle guard now sleeps on a timer plus filesystem change events instead of checking the config file every 500 ms; Ctrl+C and settings edits still wake it immediately. Healthy fast checks update `latest.json` for the live UI but skip regenerating the full HTML, rotating archives and appending history until the next full/diagnostic/repair report. This removes repeated writes without hiding freshness from the plugin. / 空闲守护改用定时器与配置文件系统事件等待，不再每 500 毫秒轮询；热加载与中断仍即时响应。健康快巡只刷新界面所需的 `latest.json`，全量报告才重写大型 HTML、归档和历史。
- Added `optimization.adaptive` and `optimization.deepCheckSec` defaults (true / 300 s), pure fast-path/eligibility and lightweight-report tests. Also documented and installed a current-user Windows logon task with one-minute automatic restart so the guard no longer depends on the DSH process staying open. / 新增两项优化配置与 3 项针对性测试；记录并安装当前用户登录启动任务，异常退出后自动重启，不再依赖 DSH 会话存活。

## 0.2.1 — 2026-12-28

### Fixed / 修正

- Removed the DSH Web client's 10-second background polling of the status route. The card now reads once when its Settings detail view mounts and again only on an explicit Refresh click; no interval timer is created. Also updated the visible footer text, bilingual docs, and a regression assertion against timers/background streams. / 移除 DSH Web 客户端每 10 秒对状态路由的后台轮询：状态卡仅在设置详情挂载时读取一次，之后只在点击“刷新”时读取，不再创建定时器；同步更新页脚提示、双语文档与禁止定时器/后台流的回归断言。
- This corrects excessive local status requests in `dsh-campus-api-fix-plugin@0.2.0` that could continuously allocate memory while the plugin Settings page stayed open. The background guard's own configured network-check cadence is unchanged. / 修正在插件设置页保持打开时，0.2.0 客户端持续请求本地状态可能带来的内存压力；后台守护自身的可配置网络巡检节奏不变。

## 0.2.0 — 2026-12-28

### Added / 新增

- Configurable guard inside DSH: `dsh-campus-api-fix-plugin@0.2.0` adds a same-origin Settings form for 12 validated local guard parameters (cadence, probe/DNS/portal timeouts, failure/reliability thresholds, recovery cooldown/backoff and hourly limit). Save and reset-to-defaults touch only managed keys in the local `config.json`; a running guard reloads changes on its next cycle without resetting network state. DSH retry-protection values remain read-only. / DSH 插件新增守护设置表单：12 项带范围和约束校验的本地守护参数，只保存受管键、可恢复默认值；运行中的守护下一轮热加载，不重置网络状态；DSH 重试保护仍只读展示。
- Separate metadata/validation/storage model (`settings.cjs`), settings unit and same-origin route tests, subprocess hot-reload test, and updated bilingual setup/security/privacy documentation. / 拆分设置模型与存储模块，增加设置/路由/真实子进程热加载测试，并更新中英文档。

### Changed / 调整

- Renamed the user-facing project and DSH bundle to **DSH Campus API Fix** (`dsh-campus-api-fix-plugin`, routes under `/dsh-campus-api-fix/`, new default data directory `%LOCALAPPDATA%\dsh-campus-api-fix\data`). Existing `LinkSuture`/`DSH-NetRescue` state, former hosts markers, and custom settings are migrated or reused without duplication. / 对外名称统一为 DSH Campus API Fix；更新路由、数据目录与插件 ID，同时兼容旧数据目录、旧设置字段和旧 hosts 段标记。

## 0.1.1 — 2026-12-27

### Fixed / 修正

- `dsh-campus-api-fix-plugin@0.1.1`: remove the `conversation.composer.dock` registration completely. The read-only status card now uses `plugins.bundle.settings`, filters on the `dsh-campus-api-fix-plugin` bundle `subject`, and appears only in the DSH Campus API Fix bundle detail's Settings page in DSH plugin management. The Web client now declares the plugin-manager UI dependency instead of the conversation UI. / 彻底移除会话输入区注册；只在 DSH 插件管理的 DSH Campus API Fix 详情“设置”页显示只读状态卡，并改为声明插件管理 UI 依赖。功能、同源只读边界和轮询节奏不变。 Supersedes the misplaced card in 0.1.0. / 取代 0.1.0 中位置错误的卡片。

## 0.1.0 — 2026-12-27

First public preview. Supersedes the internal prototype drafts. / 首个公开预览版，取代内部实验稿。

### Added / 新增

- `dsh-campus-api-fix-plugin@0.1.0`: read-only DSH Web status card and Host route `GET /dsh-campus-api-fix/status`; bilingual Chinese/English UI; no credentials or write actions. / 只读 DSH 插件、双语界面与同源路由。
- Node reliability model and tests: EWMA (success α=0.25, failure α=0.30), min 3 samples, reliable ≥0.70, unreliable <0.50, switch margin 0.08, cooldown 180 s. / 节点可靠性模型与防抖测试。
- Bilingual concise README, plugin guide, implementation notes, security/privacy statements; release scripts and SHA-256 checksums. / 中英简明文档、发布脚本与校验和。

### Changed / 调整

- Healthy diagnostics run every **30 s**; failed diagnostics or recovery attempts retry after **15 s**. / 健康巡检 30 秒，失败重试 15 秒。
- Scheduling avoids pinning observing/unreliable nodes or bouncing between weak nodes; require a reliable healthy alternative with a score lead. / 避免在弱节点间反复切换。
- DSH built-in DeepSeek providers (`llm-deepseek`, `llm-deepseek-account`): max retries **60**, max backoff **180 s**, stream-idle timeout **15 min**; existing initial backoff and jitter retained. / 延长两类内置 DeepSeek 提供方的重试与超时。
- Public version number reset to semver **0.1.0** for the root tool and DSH bundle. / 版本号统一为 0.1.0。

### Kept / 保留

- Zero third-party runtime dependencies, read-only diagnosis, redacted reports, real authenticated health checks, marked-only hosts management, backups and reversible rollback; no security bypass or credential output. / 零第三方运行时依赖、脱敏报告、真实鉴权、仅管理自有 hosts 段、可回滚。
