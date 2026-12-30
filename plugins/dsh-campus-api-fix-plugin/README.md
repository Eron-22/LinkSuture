# dsh-campus-api-fix-plugin 0.2.3

[中文](#中文) · [English](#english) · [Root README](../../README.md) · [细节 / Details](docs/DETAIL.zh.md)

## 中文

**封闭网络适用（如校园网、企业内网等有认证门户或受限出口的网络）**：在 DeepSeek Harness（DSH）的 **插件管理 → DSH Campus API Fix 插件详情 → 设置** 中显示 **DSH Campus API Fix 网络状态卡和守护设置表单**。它不挂载到会话或输入区；状态是只读汇总，设置表单只修改本机守护的节奏与保护阈值。**插件加载时会自动启动随包附带的守护，无需再手动运行脚本**；已有存活守护（包括手动打开的修复窗口）会被复用，不会重复启动。

### 安装与预览

- **图形界面**：DSH → Plugins（插件）→ Add plugin（添加插件）→ 选择本地目录 `plugins/dsh-campus-api-fix-plugin`。安装会在当前 profile 生效，所有会话共享。
- **发布包**：在 Release 资产中解压后，选择其中的 `.tgz` 或解压目录安装。发布包含完整的随包守护运行时，不依赖原项目目录仍存在。
- **看效果**：安装或更新后重启 DSH。插件加载时会自动拉起守护，首轮巡检完成后状态自动变为“守护在线”；刚启动时显示“守护启动中，等待首轮巡检”。打开左侧“插件”，找到并打开 `dsh-campus-api-fix-plugin`，在“设置”标签页查看状态卡与设置表单；对话区和输入区不应出现该卡片。若仍是“守护未运行”，请确认 DSH 能找到 Node.js（PATH 中或 DSH 桌面自带运行时）；独立使用时可手动运行根目录的 `Start-AutoFix.cmd`。
- **管理员权限边界**：自动启动的守护以当前用户权限运行，只用于持续巡检、状态展示、探测与告警，**不提权**；修改 `hosts`、重连无线或重启网卡等系统修复动作通常需要管理员权限。需要自动修复时，请用管理员身份运行根目录的 `Start-AutoFix.cmd`，或在 Windows 任务计划程序中显式配置最高权限的登录启动。不要让旧脚本 `deepseek-fix.py` 与守护同时写 `hosts`。
- **卸载**：在 DSH 插件管理中停用或移除 `dsh-campus-api-fix-plugin`，以后打开 DSH 时不再自动启动守护。**停用或卸载插件不会停止已经运行的后台守护，不会自动回滚 `hosts`，也不会删除本地配置、状态、备份或日志**；已保存的守护设置仍留在本地 `config.json` 中。若不再使用，请先停止守护，再在管理员 PowerShell 运行 `DSH-Campus-API-Fix.cmd rollback` 并确认恢复结果，最后按需删除 `%LOCALAPPDATA%\dsh-campus-api-fix`。完整顺序见[根目录 README](../../README.md#数据回滚与卸载)。

### 显示与可调内容

- 守护是否存活、报告是否新鲜、当前固定节点与最近一轮结论。
- 只在打开插件设置页时读取一次状态，之后仅在点击“刷新”时读取；不创建定时器、不做后台轮询。后台守护仍按自己的巡检节奏工作。
- 当前生效的巡检节奏，节点总数、可靠/观察/不可靠数量；展开后看 IP、评分、等级、冷却状态。报告不带凭据。
- DSH 两个内置 DeepSeek 提供方的保护参数：模式、最大重试、最大退避、流空闲超时。这些是 DSH 保护配置的只读展示，不在本表单修改。
- 中英文跟随 DSH locale；无数据、数据过期、旧守护或 DSH 参数未启用都有明确文案。

设置表单只接受以下 12 项整数，保存后立即生效到守护的**下一轮**（不要求重启 DSH 或守护，也不重置当前固定节点、可靠性历史、hosts 或恢复计数）：

| 分组 | 字段 | 默认 | 允许范围 | 含义 |
| --- | --- | ---: | ---: | --- |
| 巡检 | `intervalSec` | 30 | 10–3600 秒 | 健康时巡检间隔 |
| 巡检 | `retrySec` | 15 | 1–600 秒 | 失败/恢复后复测间隔 |
| 巡检 | `probeTimeoutMs` | 8000 | 200–120000 ms | 单节点探测超时 |
| 巡检 | `dns.queryTimeoutMs` | 2500 | 100–30000 ms | DNS 查询超时 |
| 巡检 | `portal.timeoutMs` | 2800 | 500–60000 ms | 门户探测超时 |
| 巡检 | `failureThreshold` | 2 | 1–20 次 | 连续失败触发观察/恢复的阈值 |
| 可靠性 | `reliability.minSamples` | 3 | 1–1000 | 评级前最少样本数 |
| 可靠性 | `reliability.cooldownSec` | 180 | 0–86400 秒 | 失败节点冷却 |
| 修复 | `repair.actionCooldownSec` | 180 | 10–86400 秒 | 两次恢复动作的最小间隔 |
| 修复 | `repair.backoffMaxSec` | 1800 | 10–86400 秒，且不小于修复动作冷却 | 恢复指数退避上限 |
| 修复 | `repair.postActionCheckSec` | 8 | 2–300 秒 | 恢复后等待验证的时间 |
| 修复 | `repair.maxRecoveryAttemptsPerHour` | 6 | 1–60 | 每小时最多恢复次数 |

“保存设置”写入本地用户 `config.json`；“恢复默认值”只移除这些受管键，保留凭据、自定义设置及其他字段。表单不会创建重复键或把默认值无谓写回。非法输入由 Host 原子拒绝，不会留下半写入配置。

### 安全边界

- **状态读取**：`GET`/`HEAD /dsh-campus-api-fix/status`。**设置读取**：`GET /dsh-campus-api-fix/settings`。**设置写入**：`POST /dsh-campus-api-fix/settings`（保存）与 `POST /dsh-campus-api-fix/settings/reset`（恢复默认）。其他方法返回 405；写请求必须是同源、`application/json`、白名单整数字段，跨源、未知字段、越界、非整数或不满足退避约束都返回 4xx。认证由 DSH 的 webServer 提供，不新增匿名监听。
- 状态/设置 Host 只读写本地 DSH Campus API Fix 状态/用户配置和 DSH profile 的非敏感白名单字段，不接收任意路径、命令或任意配置键，不通过 HTTP 路由读写凭据或 hosts。它在插件挂载时唯一会做的进程操作是调用随包的固定守护入口 `guard/src/cli.js guard --quiet`（PID 锁存活时只复用，不重复启动）；真正的网络探测、hosts 可逆修复与凭据使用由该独立守护按根项目安全边界执行。自动启动不会申请管理员权限，也不会修改 DSH 自身配置。
- 浏览器端不请求外网、不加载 CDN、不写 localStorage/Cookie；只请求同源接口，且没有后台轮询。无遥测。
- MIT；仅用于自有或获授权设备。详见根目录 [SECURITY.md](../../SECURITY.md) 与 [PRIVACY.md](../../PRIVACY.md)。

### 构建与验证

```powershell
# 在 DSH Campus API Fix 根目录
npm test                         # 69 项，含自动启动、随包运行时同步、hosts 回退写入、守护设置、热加载、Host 路由、状态解析、界面、日志/报告脱敏与确认测试
cd plugins\dsh-campus-api-fix-plugin
npm pack                         # 先同步随包守护运行时，再生成 dsh-campus-api-fix-plugin-0.2.3.tgz
```

开发细节与验收清单见 [DETAIL.zh.md](docs/DETAIL.zh.md)。

## English

**Built for closed networks such as campus Wi-Fi and restricted enterprise networks with captive portals or gated egress.** A **DSH Campus API Fix network status card and guard-settings form** in **DeepSeek Harness (DSH) plugin management → DSH Campus API Fix plugin details → Settings**. It is not mounted in conversations or the composer. Status is a read-only summary; the form edits only local guard cadence and protection thresholds. **The plugin starts its bundled guard automatically when DSH loads it, so no manual script launch is required**; a live guard, including one started by the manual repair window, is reused rather than duplicated.

### Install and preview

- **GUI**: DSH → Plugins → Add plugin → choose the local `plugins/dsh-campus-api-fix-plugin` directory. Installation applies to the current profile across sessions.
- **Release archive**: unpack it and choose the included `.tgz` or unpacked directory. The release is self-contained with the complete guard runtime; the original checkout does not need to remain in place.
- **Preview**: install or update, then restart DSH. The guard starts when the plugin loads, and the badge becomes **Guard online** after the first check (it shows **Guard starting** in the meantime). Open **Plugins** in the sidebar, open `dsh-campus-api-fix-plugin`, and view the status card and settings form on the **Settings** tab. It must not appear in conversations or the composer. If it stays offline, make sure DSH can find Node.js (on PATH or in DSH desktop's bundled runtime); `Start-AutoFix.cmd` remains available for standalone use.
- **Administrator boundary**: the autostarted guard runs at the current user's privilege for continuous checks, status, probes, and alerts and **never elevates itself**. System repairs such as editing `hosts`, reconnecting Wi‑Fi, or restarting an adapter normally need Administrator rights. For automatic repair, run the root `Start-AutoFix.cmd` as Administrator, or explicitly configure an elevated logon task in Windows Task Scheduler. Do not let the old `deepseek-fix.py` write `hosts` at the same time.
- **Uninstall**: disabling or removing `dsh-campus-api-fix-plugin` in DSH plugin management stops future autostarts. **It does not stop a guard that is already running, automatically roll back `hosts`, or delete local configuration, state, backups, or logs**; saved guard settings remain in the local `config.json`. If you no longer need the tool, stop the guard, run `DSH-Campus-API-Fix.cmd rollback` in an Administrator PowerShell and verify the result, then remove `%LOCALAPPDATA%\dsh-campus-api-fix` when appropriate. See the [root README (English)](../../README.en.md#data-rollback-and-uninstall) for the full sequence.

### What it shows and edits

- Guard liveness and report freshness, current pinned node, latest verdict.
- Reads status once when the plugin Settings page opens, then only when you click **Refresh**; it creates no timer and performs no background polling. The background guard keeps its own configured check cadence.
- Active cadence, candidate counts for reliable / observing / unreliable nodes, with expandable IP, score, grade, and cooldown details. No credential values.
- Read-only DSH protection for both built-in DeepSeek providers: mode, maximum retries, maximum backoff, stream-idle timeout. These DSH values are not changed by this form.
- Chinese and English follow the DSH locale. Clear copy covers missing/stale data, an old guard, and disabled DSH protection.

The form accepts only these 12 whole-number settings. Saved values apply to the guard's **next cycle** without restarting DSH or the guard, and without resetting the pinned node, reliability history, hosts state, or recovery counters:

| Group | Field | Default | Allowed | Meaning |
| --- | --- | ---: | ---: | --- |
| Checks | `intervalSec` | 30 | 10–3600 s | Healthy check interval |
| Checks | `retrySec` | 15 | 1–600 s | Retry interval after failure/recovery |
| Checks | `probeTimeoutMs` | 8000 | 200–120000 ms | Per-node probe timeout |
| Checks | `dns.queryTimeoutMs` | 2500 | 100–30000 ms | DNS query timeout |
| Checks | `portal.timeoutMs` | 2800 | 500–60000 ms | Portal probe timeout |
| Checks | `failureThreshold` | 2 | 1–20 | Consecutive failures before observing/recovering |
| Reliability | `reliability.minSamples` | 3 | 1–1000 | Minimum samples before grading |
| Reliability | `reliability.cooldownSec` | 180 | 0–86400 s | Failed-node cooldown |
| Repair | `repair.actionCooldownSec` | 180 | 10–86400 s | Minimum interval between recovery actions |
| Repair | `repair.backoffMaxSec` | 1800 | 10–86400 s and at least repair action cooldown | Recovery exponential-backoff cap |
| Repair | `repair.postActionCheckSec` | 8 | 2–300 s | Wait after a recovery action before verification |
| Repair | `repair.maxRecoveryAttemptsPerHour` | 6 | 1–60 | Maximum recovery attempts per hour |

“Save settings” writes the local user `config.json`; “Reset to defaults” removes only these managed keys, preserving credentials, custom settings, and other fields. The form neither creates duplicate keys nor needlessly persists defaults. Invalid input is rejected atomically by the Host, leaving no partial config behind.

### Security boundary

- **Status read:** `GET`/`HEAD /dsh-campus-api-fix/status`. **Settings read:** `GET /dsh-campus-api-fix/settings`. **Settings write:** `POST /dsh-campus-api-fix/settings` (save) and `POST /dsh-campus-api-fix/settings/reset` (restore defaults). Other methods return 405. Writes must be same-origin JSON with whitelisted whole-number fields; cross-origin requests, unknown fields, out-of-range/non-integer values, and invalid backoff combinations return 4xx. DSH webServer supplies authentication; no anonymous listener is added.
- The status/settings Host reads/writes only local DSH Campus API Fix state/user configuration and whitelisted non-sensitive fields from the DSH profile. It never accepts arbitrary paths, commands, or config keys, and its HTTP routes never access credential values or hosts. Its only process action, taken once when the plugin mounts, is starting the bundled fixed guard entry (`guard/src/cli.js guard --quiet`); an existing live PID lock is reused. Network probes, reversible hosts repairs, and credential use happen only inside that separate guard under the root project's security boundary. Autostart never requests elevation and never edits DSH settings.
- The browser client makes only same-origin requests and does not poll in the background: no external network, CDN, localStorage, cookies, or telemetry.
- MIT; use only on devices you own or are authorized to administer. See [SECURITY.md](../../SECURITY.md) and [PRIVACY.md](../../PRIVACY.md).

### Build and verify

```powershell
# From the DSH Campus API Fix root
npm test                         # 69 tests: autostart, bundled-runtime sync, hosts fallback write, guard settings, hot reload, Host routes, state parsing, UI, i18n, log/report redaction, and consent
cd plugins\dsh-campus-api-fix-plugin
npm pack                         # syncs the bundled guard runtime, then creates dsh-campus-api-fix-plugin-0.2.3.tgz
```

See [DETAIL.en.md](docs/DETAIL.en.md) for the development contract and acceptance checklist.

## License / 许可

MIT License. This is an unofficial community project, not affiliated with DeepSeek or DSH. See [LICENSE](LICENSE).
