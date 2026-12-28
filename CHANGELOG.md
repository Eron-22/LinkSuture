# Changelog / 更新记录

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
