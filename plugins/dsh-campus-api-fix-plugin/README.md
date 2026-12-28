# dsh-campus-api-fix-plugin 0.2.2

[中文](#中文) · [English](#english) · [Root README](../../README.md) · [细节 / Details](docs/DETAIL.zh.md)

## 中文

在 DeepSeek Harness（DSH）的 **插件管理 → DSH Campus API Fix 插件详情 → 设置** 中显示 **DSH Campus API Fix 网络状态卡和守护设置表单**。它不挂载到会话或输入区；状态是只读汇总，设置表单只修改本机守护的节奏与保护阈值，不代替后台守护进程。

### 安装与预览

- **图形界面**：DSH → Plugins（插件）→ Add plugin（添加插件）→ 选择本地目录 `plugins/dsh-campus-api-fix-plugin`。安装会在当前 profile 生效，所有会话共享。
- **发布包**：在 Release 资产中解压后，选择其中的 `.tgz` 或解压目录安装；插件本身不依赖主程序即可显示“未启动”状态。
- **看效果**：先运行 `Start-AutoFix.cmd` 并保持窗口开启；安装后按提示重启或刷新 DSH。打开左侧“插件”，找到并打开 `dsh-campus-api-fix-plugin`，在“设置”标签页查看状态卡与设置表单；对话区和输入区不应出现该卡片。若没有，先确认插件已启用、页面已重载。
- **卸载**：在 DSH 插件管理中停用或移除 `dsh-campus-api-fix-plugin`。插件不修改 DSH 自身配置、不写系统设置；已保存的守护设置留在本地 `config.json` 中。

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
- Host 只读写本地 DSH Campus API Fix 状态/用户配置和 DSH profile 的非敏感白名单字段。不会读取 API Key、令牌、Cookie 或凭据文件内容，不写 hosts，不启动/停止进程，不接收任意路径、命令或任意配置键。
- 浏览器端不请求外网、不加载 CDN、不写 localStorage/Cookie；只请求同源接口，且没有后台轮询。无遥测。
- MIT；仅用于自有或获授权设备。详见根目录 [SECURITY.md](../../SECURITY.md) 与 [PRIVACY.md](../../PRIVACY.md)。

### 构建与验证

```powershell
# 在 DSH Campus API Fix 根目录
npm test                         # 51 项，含守护设置、热加载、Host 路由、状态解析、界面与双语测试
cd plugins\dsh-campus-api-fix-plugin
npm pack                         # 生成 dsh-campus-api-fix-plugin-0.2.2.tgz
```

开发细节与验收清单见 [DETAIL.zh.md](docs/DETAIL.zh.md)。

## English

A **DSH Campus API Fix network status card and guard-settings form** in **DeepSeek Harness (DSH) plugin management → DSH Campus API Fix plugin details → Settings**. It is not mounted in conversations or the composer. Status is a read-only summary; the form edits only local guard cadence and protection thresholds. It is not the guard itself.

### Install and preview

- **GUI**: DSH → Plugins → Add plugin → choose the local `plugins/dsh-campus-api-fix-plugin` directory. Installation applies to the current profile across sessions.
- **Release archive**: unpack it and choose the included `.tgz` or unpacked directory. Without the main guard the card still loads and says it is not running.
- **Preview**: start `Start-AutoFix.cmd` and keep its window open, then restart or refresh DSH when prompted. Open **Plugins** in the sidebar, open `dsh-campus-api-fix-plugin`, and view the status card and settings form on the **Settings** tab. It must not appear in conversations or the composer. If it is absent from Settings, check the bundle is enabled and reload once.
- **Uninstall**: disable or remove `dsh-campus-api-fix-plugin` in DSH plugin management. DSH settings and system configuration are untouched; saved guard settings remain in the local `config.json`.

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
- The Host reads/writes only local DSH Campus API Fix state/user configuration and whitelisted non-sensitive fields from the DSH profile. It never reads API keys, tokens, cookies, or credential-file contents; never edits hosts; never starts/stops processes; never accepts arbitrary paths, commands, or config keys.
- The browser client makes only same-origin requests and does not poll in the background: no external network, CDN, localStorage, cookies, or telemetry.
- MIT; use only on devices you own or are authorized to administer. See [SECURITY.md](../../SECURITY.md) and [PRIVACY.md](../../PRIVACY.md).

### Build and verify

```powershell
# From the DSH Campus API Fix root
npm test                         # 51 tests: guard settings, hot reload, Host routes, state parsing, UI, i18n
cd plugins\dsh-campus-api-fix-plugin
npm pack                         # creates dsh-campus-api-fix-plugin-0.2.2.tgz
```

See [DETAIL.en.md](docs/DETAIL.en.md) for the development contract and acceptance checklist.
