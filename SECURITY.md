# 安全说明

## 报告漏洞

请优先使用代码托管平台的私密漏洞报告功能；不要在公开 issue 中贴出 API Key、账号令牌、完整 hosts、Wi-Fi 名称、内网地址或未脱敏报告。仓库尚未配置安全公告地址时，先公开一个不含敏感细节的最小复现请求即可。

## 信任边界

- DSH Campus API Fix 是本地工具，不提供服务器、不收集遥测，也不代表 DeepSeek、Microsoft、Apple 或任何学校/运营商。
- 仅用于你拥有或已获授权管理的 Windows 设备与网络。请遵守学校网络、运营商、DeepSeek 及第三方服务条款。
- `diagnose` 默认只读。`repair`、`guard` 修改系统 hosts 需要管理员权限；先运行 `repair --dry-run` 预览。修改前保存基线，可用 `rollback` 恢复。
- 不关闭安全软件、不改 TLS 校验、不绕过认证或付费墙、不提交校园网密码或验证码。只有显式 `portal --open` 才调用默认浏览器，且不会自动打开来源不明的重定向。
- 凭据只允许发往 `api.deepseek.com`，使用正常 TLS 证书校验，不跟随重定向。配置加载后与探测前各有一次白名单检查；CLI 覆盖也会重新校验。
- 默认只用 `DEEPSEEK_API_KEY` 或本地 DSH 凭据库里的 API Key 调 `GET /v1/models`。账号令牌与私有消息兼容探测默认关闭，需私有配置双重显式启用；它不是官方公开接口，可能失效或带来账号风险，不建议普通用户启用。
- 运行时数据位于 `%LOCALAPPDATA%\dsh-campus-api-fix\data`，是私密数据：状态/备份可能含 hosts 原文与 Wi-Fi 配置名，日志可能含本机路径。不要提交、打包或发给不可信的人。
- 保存或展示的报告默认脱敏：隐藏主机名、SSID、内网拓扑、进程命令行与 DSH 连接明细。公网 API 候选 IP 与 DNS 回答仍保留用于故障分析。需要完整技术信息时由用户在私有配置里显式设置 `privacy.includeHostname=true`。
- DSH 插件可经同源 JSON 接口修改本地用户 `config.json` 中的 12 项守护参数（有范围与组合校验）。它不能提交路径、命令、任意配置键、凭据或 hosts 内容，也不能修改 DSH 自身设置或重试保护；其余状态字段仍只读。

## 依赖与供应链

运行时仅有 Node.js 内置模块与仓库内代码，无第三方 npm 包、无外部字体/图片。CI 仅运行测试。请只从可信来源获取 Node.js，并在发布前运行完整测试与秘密扫描。

---

## Security (English)

- **Scope.** DSH Campus API Fix is a local tool with no project-operated server or telemetry. It is not affiliated with or endorsed by DeepSeek, DSH, Microsoft, Apple, schools, or carriers. Use it only on Windows devices and networks you own or are authorized to administer, subject to applicable terms and law.
- **Privilege and recovery.** `diagnose` is read-only. `repair` and `guard` may edit the system hosts file and therefore need Administrator. Preview with `repair --dry-run`; backups are kept and `rollback` restores them. The guard removes only its marked section and preserves unrelated edits.
- **No security bypass.** The tool does not disable security products or TLS verification, bypass captive portals or payment, or fill in school/carrier passwords or codes. `portal --open` is explicit and opens only a validated entry.
- **Credentials and network destinations.** Credential data is sent only to `api.deepseek.com` over normal TLS without following redirects. Public defaults read only API keys from the environment or the local DSH store. Private account-token compatibility probing is disabled by default and needs explicit private configuration; it is not an official public API. Never put real keys, tokens, unredacted reports, or private logs in a public issue.
- **Reporting.** Prefer the repository host's private vulnerability-reporting channel. Until one is configured, open a minimal reproduction request containing no sensitive detail. Reports and runtime data are private; verify redaction before sharing. Runtime locations and file contents are described in [PRIVACY.md](PRIVACY.md).
- **DSH plugin.** `dsh-campus-api-fix-plugin` exposes authenticated same-origin `GET`/`HEAD /dsh-campus-api-fix/status`, `GET /dsh-campus-api-fix/settings`, and `POST /dsh-campus-api-fix/settings` (save) or `/settings/reset` (restore defaults). Writes accept only JSON with whitelisted integer guard fields, enforce ranges and cross-field constraints, and atomically update only managed keys in the local user `config.json`. Cross-origin, unknown, malformed, or out-of-range requests are rejected; server errors do not disclose paths. It accepts no filesystem paths, credentials, commands, or DSH retry-policy edits, and does not alter DSH settings. The browser client loads no external assets and stores no cookies/localStorage.
- **Supply chain.** Runtime code is Node.js built-ins plus repository files, with no third-party npm packages, remote fonts, or images. Install Node.js from a trusted source and run the full tests and secret scan before release. MIT license; no warranty.
