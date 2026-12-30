# 隐私说明 / Privacy

[中文](#中文) · [English](#english)

## 中文

### 本地保存什么

运行数据默认在 `%LOCALAPPDATA%\dsh-campus-api-fix\data`（可用环境变量 `DSH_CAMPUS_API_FIX_DATA_DIR` 重定向；新目录不存在时会沿用旧版 `%LOCALAPPDATA%\LinkSuture\data`）：

- 可选私有配置 `config.json`；从 DSH 插件设置页保存的 12 项守护参数也写入这里，保存只更新受管键，恢复默认只移除受管键。
- `state.json`：最近网络配置名、候选节点健康统计、`hosts` 接管基线与回滚信息、有限的恢复尝试记录。它不是脱敏报告，可能包含网络标识，请按私密文件保管。
- `backups/`：接管前 `hosts` 原文与每次改写前的快照，用于无损回滚。
- `logs/dsh-campus-api-fix.log`：轮转的结构化本地日志。**落盘前统一脱敏凭据、Cookie、Authorization、带标签的账号/密码/学号、用户目录名与 MAC 地址**；仍可能保留域名、IP、时间、错误码、接口名与诊断结论。
- `reports/`：默认脱敏的 HTML/JSON 报告及最多 20 份归档；`history.jsonl` 只记录结论摘要。

这些文件不会上传到 DSH Campus API Fix 的服务器（项目没有服务器），也不会随发布包分发。发送报告或提交 issue 前仍请检查内容。

### 日志与报告默认隐藏的内容

**日志（写盘前脱敏）：** Bearer/Authorization 值、`X-Api-Key`/`x_api_key`、`X-DSH-Auth-Token`、Cookie/Set-Cookie、`sk-` 令牌、URL 查询串中的敏感键值、带“账号/学号/密码”等标签的值、Windows 用户目录、`/home/用户名` 和 MAC 地址。按敏感字段名递归处理对象。域名、IP、时间与错误码可保留用于排障。

**保存的报告默认隐藏：**

- 主机名、Windows 用户/工作区路径、进程 PID 与完整命令行。
- Wi‑Fi SSID、profile、内网 IPv4、默认网关、路由、DNS 服务器、适配器统计。
- DSH 已建立的连接地址、端口与 PID（诊断仍在内存中使用这些信息，但不落盘）。
- 认证门户重定向的查询字符串、片段与原始登录地址；报告仅保留协议、域名与路径。

报告仍包含系统版本、公网 DNS 回答与候选节点、HTTP 状态、延迟、建议与动作结果。**凭据脱敏在保存报告时始终启用。** 私有配置 `privacy.includeHostname=true` 会关闭保存时的主机名/网络拓扑/路径隐藏以保留更完整技术信息，但不会关闭凭据脱敏；仅应在信任保存位置时使用。

### 会访问哪些外部服务

诊断期间直接向网络发出最小必要请求：系统 DNS、配置里的公共 DNS（默认 AliDNS、DNSPod、114DNS）、Microsoft NCSI 与 Apple Captive 的无凭据 HTTP 连通性/门户探针，以及候选 DeepSeek 节点的 TLS 探测。可把 `portal.enabled` 设为 `false` 或清空 `portal.probes` 关闭门户探针；DNS 与节点探测是核心功能，关闭后无法完成诊断。项目自身不发起遥测、更新检查或广告请求。

### 凭据

- API Key 可来自环境变量 `DEEPSEEK_API_KEY` 或本机 DSH 凭据库中的 `DEEPSEEK_API_KEY`，仅在内存中使用并只发往 `api.deepseek.com`（正常 TLS 校验、不跟随重定向）；不写入报告、日志、状态或浏览器存储。
- 默认不启用 DSH 账号令牌。只有私有配置同时设置 `credentials.allowAccountTokenProbe=true` 与 `credentials.mode="account-message"` 才可能读取并用于明示的私有兼容探测；公共默认配置始终为 `false`。它不是官方稳定接口，不建议普通用户启用。
- 门户登录由用户自己在浏览器完成。本工具不读取浏览器 Cookie，不代填、保存或提交校园网账号密码/验证码；`portal --open` 只在用户显式执行时打开经校验的门户入口。

### DSH 插件

`dsh-campus-api-fix-plugin` 的 Host 只读取白名单状态字段和 DSH profile 的非敏感重试参数，并在设置页读写本地用户 `config.json` 的 12 项整型守护参数。响应不含 API Key、令牌、Cookie、SSID、主机名或命令行；浏览器只接收同源 JSON，不使用 Cookie、`localStorage`、遥测或外部资源。插件不后台轮询状态。其自动启动只负责在当前用户权限下拉起独立守护。

### 卸载、删除数据与回滚

**停用或卸载 DSH 插件本身不会自动回滚 `hosts`，也不会停止已经启动的后台守护或删除以下本地数据。** 请按顺序处理：

1. 在 DSH 中停用或移除插件，让以后打开 DSH 时不再自动启动守护。
2. 停止仍存活的守护（手动窗口 Ctrl+C；后台守护可按 `%LOCALAPPDATA%\dsh-campus-api-fix\data\guard.lock` 中的 PID 用 `Stop-Process` 停止）。
3. 在管理员 PowerShell 运行 `DSH-Campus-API-Fix.cmd rollback`，按提示确认 `hosts` 已恢复或只移除了受管段。
4. 确认不再需要回滚后，退出守护并删除整个 `%LOCALAPPDATA%\dsh-campus-api-fix` 目录，即可移除状态、设置、备份、日志和报告。升级后若仍在使用旧目录 `%LOCALAPPDATA%\LinkSuture\data`，请确认已停止守护、完成回滚和迁移后再删除；更早的实验版 `%LOCALAPPDATA%\NetRescue` 同理。

删除前请确认不再需要回滚备份或历史报告。卸载插件会保留已保存的守护设置，直到按上述步骤删除数据目录。

---

## English

### What is stored locally

Runtime data defaults to `%LOCALAPPDATA%\dsh-campus-api-fix\data` (redirect with `DSH_CAMPUS_API_FIX_DATA_DIR`; if the new directory does not exist, `%LOCALAPPDATA%\LinkSuture\data` is reused):

- Optional private `config.json`; the 12 guard settings saved from the DSH plugin Settings page also go here. Saving updates only managed keys and reset removes only those keys.
- `state.json`: recent network profile names, candidate health history, `hosts` baseline/rollback metadata, and bounded recovery attempts. It is not a redacted report and may hold network identifiers; treat it as private.
- `backups/`: original `hosts` and pre-edit snapshots for lossless rollback.
- `logs/dsh-campus-api-fix.log`: rotating structured local logs. **Credentials, cookies, Authorization values, labeled account/password/student-ID values, user-directory names, and MAC addresses are redacted before disk writes**; domains, IPs, timestamps, error codes, interface names, and verdicts may remain.
- `reports/`: redacted HTML/JSON reports, at most 20 retained, plus `history.jsonl` with verdict summaries only.

Nothing is uploaded to a project server (there is none) or included in release archives. Treat runtime files as private and review them before sharing.

### Hidden by default

**Logs (redacted before writing):** Bearer/Authorization values, `X-Api-Key`/`x_api_key`, `X-DSH-Auth-Token`, Cookie/Set-Cookie, `sk-` tokens, sensitive URL query keys, labeled account/password/student-ID values, Windows user directories, `/home/<user>`, and MAC addresses. Objects are processed recursively by sensitive field name. Domains, IPs, timestamps, and error codes may remain for diagnosis.

**Saved reports hide by default:**

- Host names, Windows user/workspace paths, process IDs, and full command lines.
- Wi‑Fi SSID/profile, private IPv4 addresses, default gateway, routes, DNS servers, and adapter counters.
- Established DSH connection endpoints and PIDs (used in memory for diagnosis, not persisted).
- Portal redirect query strings, fragments, and original login URLs; only scheme, host, and path remain.

Reports still contain OS version, public DNS answers and candidates, HTTP statuses, latency, advice, and action results. **Credential redaction is always active when saving reports.** Private `privacy.includeHostname=true` disables host-name/topology/path hiding for fuller technical detail, but never disables credential redaction; use it only with a trusted destination.

### External requests

Diagnostics make minimal necessary requests to system DNS, configured public DNS (AliDNS, DNSPod, 114DNS by default), credential-free Microsoft NCSI and Apple Captive connectivity/portal probes, and candidate DeepSeek endpoints over TLS. Disable portal probes with `portal.enabled=false` or by clearing `portal.probes`; DNS and endpoint probes are core functions. The project itself sends no telemetry, update checks, or ads.

### Credentials

- API keys come from `DEEPSEEK_API_KEY` or the local DSH credential store, are used in memory only, and are sent only to `api.deepseek.com` with normal TLS verification and no redirects. They never enter reports, logs, state, or browser storage.
- DSH account tokens are disabled by default. Only private configuration with both `credentials.allowAccountTokenProbe=true` and `credentials.mode="account-message"` can read and use them for explicit private compatibility probing. It is not an official stable API and is not recommended for ordinary users.
- Portal login is completed by the user in their own browser. The tool does not read browser cookies or fill, save, or submit portal passwords/codes. `portal --open` only opens a validated entry when explicitly requested.

### DSH plugin

The `dsh-campus-api-fix-plugin` Host reads whitelisted status fields and non-secret DSH retry fields, and reads/writes the 12 integer guard parameters in the local user `config.json` from Settings. Responses contain no API keys, tokens, cookies, SSIDs, host names, or command lines. The browser receives same-origin JSON only and uses no cookies, `localStorage`, telemetry, or external assets. It does not poll status in the background. Autostart only launches the separate guard at current-user privilege.

### Uninstall, deletion, and rollback

**Disabling or removing the DSH plugin does not automatically roll back `hosts`, stop an already-running background guard, or delete the local data below.** In order:

1. Disable or remove the plugin in DSH so later DSH launches no longer start the guard.
2. Stop any live guard (Ctrl+C in a manual window; for a background guard, stop the PID in `%LOCALAPPDATA%\dsh-campus-api-fix\data\guard.lock` with `Stop-Process`).
3. In an Administrator PowerShell run `DSH-Campus-API-Fix.cmd rollback` and confirm `hosts` was restored or only the managed section was removed.
4. Once rollback backups are no longer needed, exit the guard and delete `%LOCALAPPDATA%\dsh-campus-api-fix` to remove state, settings, backups, logs, and reports. If an upgraded installation still uses `%LOCALAPPDATA%\LinkSuture\data`, remove it only after stopping the guard and confirming rollback/migration; the same applies to the earlier experimental `%LOCALAPPDATA%\NetRescue`.

Confirm backups and reports are no longer needed before deleting them. Uninstalling the plugin keeps saved guard settings until you remove the data directory as above.
