# 隐私说明

## 本地保存什么

运行数据默认在 `%LOCALAPPDATA%\dsh-campus-api-fix\data`（可用环境变量 `DSH_CAMPUS_API_FIX_DATA_DIR` 重定向）：

- 私有配置 `config.json`（可选）；从 DSH 插件设置页保存的 12 项守护节奏、超时和阈值也写在这里，只更新受管键并保留其余字段。
- `state.json`：最近网络配置名、候选健康统计、hosts 接管基线与回滚信息、有限的恢复尝试记录。
- `backups/`：接管前 hosts 原文与每次改写前的快照，用于无损回滚。
- `logs/dsh-campus-api-fix.log`：轮转的结构化本地日志，可能包含本机路径、接口名与诊断结论。
- `reports/`：默认脱敏的 HTML/JSON 报告与最多 20 份归档；`history.jsonl` 只记录结论摘要。

这些文件不上传到 DSH Campus API Fix 的服务器（项目没有服务器）。发送报告或提交 issue 前仍请检查内容。

## 保存的报告默认隐藏

- 主机名、Windows 用户/工作区路径、进程 PID 与完整命令行。
- Wi-Fi SSID、profile、内网 IPv4、默认网关、路由、DNS 服务器、适配器统计。
- DSH 已建立的连接地址、端口与 PID（诊断仍在内存里使用这些信息判断，但不落盘）。
- 认证门户重定向的查询字符串、片段与原始登录地址。报告仅保留协议、域名与路径。

报告仍包含主机系统版本、公网 DNS 回答和候选节点、HTTP 状态、延迟、建议与动作结果。这些是排障所需的网络测量数据。`privacy.includeHostname=true` 会关闭保存时的脱敏；仅在信任保存位置时使用。

## 会访问哪些外部服务

诊断期间会直接向网络发出最小必要请求：系统 DNS，以及配置里的公共 DNS（默认 AliDNS、DNSPod、114DNS）、Microsoft NCSI 与 Apple Captive 的无凭据 HTTP 连通性探针、候选节点的 TLS 探测。可把 `portal.enabled` 设为 `false` 或清空 `portal.probes` 关闭门户探针；DNS 与节点探测是核心功能，无法同时保持诊断能力又联网。

## 凭据

- API Key 可来自环境变量 `DEEPSEEK_API_KEY` 或本机 DSH 凭据库中的 `DEEPSEEK_API_KEY`。只在内存中使用，不写入报告、日志、状态或浏览器存储。
- 默认不会启用 DSH 账号令牌。只有私有配置同时设置 `credentials.allowAccountTokenProbe=true` 与 `credentials.mode="account-message"` 才可能读取并用于明示的私有兼容探测；公共默认配置始终为 `false`。不建议在共享/公共仓库配置中启用。
- 门户登录由用户自己在浏览器完成，DSH Campus API Fix 不读取浏览器 Cookie，不代填、保存或提交校园网账号密码/验证码。

## 删除数据

停止守护并运行 `DSH-Campus-API-Fix.cmd rollback` 恢复 hosts，然后退出并删除整个 `%LOCALAPPDATA%\dsh-campus-api-fix` 目录即可移除状态、设置、备份、日志和报告。升级后若仍在使用旧目录 `%LOCALAPPDATA%\LinkSuture\data`，确认已停止守护、完成回滚与迁移后再删除旧目录；更早的实验版 `%LOCALAPPDATA%\NetRescue` 同理。删除前请确认不再需要回滚。

---

## Privacy (English)

### Local data only

Runtime data defaults to `%LOCALAPPDATA%\dsh-campus-api-fix\data` and can be redirected with `DSH_CAMPUS_API_FIX_DATA_DIR`. It contains optional private `config.json`, `state.json` (candidate health, guard/hosts baseline, bounded recovery history), `backups/` (original and pre-edit hosts snapshots for rollback), rotating `logs/dsh-campus-api-fix.log` (may include local paths/interfaces), and `reports/` (redacted HTML/JSON, at most 20 retained, plus a verdict summary). Nothing is uploaded to a DSH Campus API Fix server; the project has none. Treat runtime files as private and remove secrets or personal details before sharing.

### Redaction in saved reports

By default saved reports hide host name, Windows user/workspace paths, process IDs and full command lines, SSIDs/profiles, private IPv4 addresses, gateway/routes/DNS servers, adapter counters, established DSH connection endpoints, and portal query strings/fragments. System version, public DNS answers, candidate node IPs, HTTP statuses, latency, advice, and action results remain for troubleshooting. `privacy.includeHostname=true` turns off save-time redaction; use only when the destination is trusted.

### Network requests and credentials

Diagnostics make minimal requests to system DNS, configured public DNS resolvers (AliDNS, DNSPod, 114DNS by default), credential-free portal probes (Microsoft NCSI, Apple Captive), and candidate API endpoints over TLS. Disable `portal.enabled` or clear `portal.probes` to stop portal probes. API keys come only from `DEEPSEEK_API_KEY` or the local DSH store as configured and are kept in memory only. Private account-token probing is off by default and requires explicit private configuration plus the compatibility mode. DSH Campus API Fix does not read browser cookies or fill/save/submit portal passwords or verification codes.

### DSH plugin

`dsh-campus-api-fix-plugin` reads only whitelisted status fields from the local DSH Campus API Fix state/report and non-secret retry fields from the DSH profile through its Host. Its Settings form reads and writes the 12 whitelisted integer guard parameters in the local user `config.json` via same-origin JSON; saves update only managed keys and preserve other fields, and resets remove only managed keys. It does not return API keys, tokens, cookies, SSIDs, hostname, or command lines. The browser receives that same-origin JSON; it uses no cookies, localStorage, telemetry, or external assets. Removing the DSH plugin deletes only the plugin files; remove `%LOCALAPPDATA%\dsh-campus-api-fix` separately as described above.

### Deletion

Stop the guard, run `DSH-Campus-API-Fix.cmd rollback` to restore hosts, exit, then delete `%LOCALAPPDATA%\dsh-campus-api-fix`. Confirm rollback is no longer needed first. Do not delete the folder while a guard is still running. If an upgraded installation still uses the former `%LOCALAPPDATA%\LinkSuture\data` directory, remove it only after the guard is stopped, rollback and migration are confirmed; the same applies to the earlier experimental `%LOCALAPPDATA%\NetRescue` directory.
