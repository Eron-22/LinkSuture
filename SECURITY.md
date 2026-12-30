# 安全说明 / Security Policy

[中文](#中文) · [English](#english)

## 中文

### 私下报告漏洞

请**不要**在公开 issue 中披露未修复漏洞的细节，也不要贴出 API Key、账号令牌、Cookie、学号、密码、完整 `hosts`、真实 Wi‑Fi 名称、内网地址或未脱敏报告。

优先使用 GitHub 私密漏洞报告：<https://github.com/Eron-22/LinkSuture/security/advisories/new>。如果该入口暂不可用，请只公开一个**不含敏感细节**的最小复现请求（受影响版本、操作系统、大致现象），由维护者提供私下沟通方式后再补充细节。不要在报告里附带真实凭据或原始日志。

### 定位与边界

- DSH Campus API Fix 是本地工具：没有项目服务器、没有遥测，也不代表 DeepSeek、DSH、Microsoft、Apple、任何学校或运营商。
- 仅用于你拥有或已获授权管理的 Windows 设备与网络，遵守适用的法律、学校/运营商及服务条款。
- 不关闭安全软件、不修改 TLS 校验、不绕过认证/审计/限速/付费墙/访问控制，不代填门户账号密码或验证码，不做代理或加速工具。`portal --open` 是显式动作，只打开经过校验的门户入口。
- `diagnose` 与 `repair --dry-run` 只读：不写 `hosts`、不重连网络、不重启网卡、不刷新租约。`repair` 真正执行前必须经过交互确认，或在非交互环境显式传入 `--yes`；缺少确认时退出且不修改任何设置。
- `repair`、`guard` 修改系统 `hosts` 通常需要管理员权限。插件自动启动守护时**不申请提权**，因此当前用户权限的守护只能执行该权限允许的动作。
- 凭据只允许发往 `api.deepseek.com`：使用正常 TLS 证书校验，不跟随重定向；配置加载后和探测前各做一次白名单检查，CLI 覆盖也会重新校验。默认仅使用环境变量 `DEEPSEEK_API_KEY` 或本地 DSH 凭据库中的 API Key 调 `GET /v1/models`；账号令牌与私有消息兼容探测默认关闭，需要私有配置双重显式启用，它不是公开稳定接口，不建议普通用户启用。

### 凭据、日志与报告

- 凭据只在内存中使用；不进入状态、日志、报告或浏览器存储。
- 日志在落盘前统一脱敏：Bearer/Authorization、`X-Api-Key`/`x_api_key`、`X-DSH-Auth-Token`、Cookie/Set-Cookie、`sk-` 令牌、URL 查询参数中的敏感字段、带“学号/账号/密码”等标签的值、Windows 用户目录、`/home` 用户名和 MAC 地址等会被替换。按敏感字段名递归处理对象；日志默认仍保留域名、IP、时间、错误码等排障所需字段。
- 报告默认隐藏主机名、SSID/profile、内网拓扑、Windows 用户/工作区路径、进程命令行和 DSH 连接明细；保存 HTML/JSON 时凭据脱敏始终启用。`privacy.includeHostname=true` 会关闭主机/网络拓扑隐藏以保留完整技术信息，但凭据脱敏仍不可关闭；只应在信任保存位置时启用。
- 运行时数据位于 `%LOCALAPPDATA%\dsh-campus-api-fix\data`。`state.json` 可能包含网络配置名与 `hosts` 回滚信息，`backups/` 包含 `hosts` 原文；它们是私密本机数据。分享前请再次检查，详见 [PRIVACY.md](PRIVACY.md)。

### `hosts` 修改与恢复

- 只维护自己的标记段；首次写入前保存完整原文；优先原子临时文件加替换写入，在不支持创建同目录临时文件时回退到直接覆盖目标文件。临时文件在失败或成功后都会清理。
- 常规修复保留段外行和其他程序之后的修改。`rollback` 发现备份后存在第三方改动时，只移除自己的段并保留第三方修改；没有第三方改动时才恢复完整基线原文；状态丢失但仍有受管段时只移除该段。`rollback --dry-run` 可先预览。守护正常退出默认恢复自己管理的改动，异常退出后请手动运行 `rollback`。
- 证据不足、写入失败或动作后复测不健康都不会被记为成功。已断开的连接不会被迁移。

### DSH 插件边界

- 仅在 **DSH 插件管理 → DSH Campus API Fix 详情 → 设置** 提供状态卡与 12 项守护参数表单，不注册会话或输入区组件。
- 路由：`GET`/`HEAD /dsh-campus-api-fix/status`；`GET /dsh-campus-api-fix/settings`；`POST /dsh-campus-api-fix/settings`（保存）；`POST /dsh-campus-api-fix/settings/reset`（恢复默认）。认证由 DSH `webServer` 提供，不新增匿名监听。
- 状态/设置 Host 只返回白名单字段，写请求只接受同源 `application/json` 及白名单整数字段，并在 Host 端校验范围与跨字段约束；跨源、未知键、越界、非整数或不满足约束的请求返回 4xx，错误响应不泄露本机路径。保存只更新受管键，恢复默认只移除这些键；不接收路径、命令、凭据、任意配置键或 `hosts` 内容，不修改 DSH 自身设置或重试保护。
- 浏览器客户端只访问同源接口；无外部字体、图片、CDN、遥测、Cookie 或 `localStorage`。状态只在打开设置页时读取一次，之后仅手动刷新，不创建定时器或后台轮询。
- 插件挂载时唯一会执行的进程操作，是调用随包固定入口 `guard/src/cli.js guard --quiet` 启动独立守护；已有存活锁时复用。自动启动失败只记日志，不阻塞 DSH。

### 供应链与发布

- 运行时只使用 Node.js 内置模块与仓库代码；无第三方 npm 运行时或开发依赖，无外部字体、图片或 CDN。CI 仅使用 GitHub 官方 actions 并运行语法检查和测试，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- 请从官方渠道获取 Node.js。发布前应运行 `npm run lint`、`npm test` 和凭据扫描；确认不把 `data/`、`release/` 私有产物、日志、备份或真实配置纳入版本控制。
- 发布包目前未签名；`.cmd`/`.ps1` 可能触发未知发布者或杀毒软件误报。请审阅源码、核对发布资产中的 SHA‑256，不要通过关闭安全软件来运行项目。

## English

### Report vulnerabilities privately

Do **not** disclose unrepaired vulnerabilities or attach API keys, tokens, cookies, student IDs, passwords, full `hosts`, real Wi‑Fi names, private addresses, or unredacted reports in a public issue.

Use GitHub private vulnerability reporting: <https://github.com/Eron-22/LinkSuture/security/advisories/new>. If that channel is unavailable, open a minimal reproduction request with **no sensitive detail** (affected version, OS, general symptom), then share details through a private channel provided by the maintainer. Never attach real credentials or raw logs.

### Scope and boundaries

- DSH Campus API Fix is local: there is no project-operated server or telemetry, and it is not affiliated with or endorsed by DeepSeek, DSH, Microsoft, Apple, schools, or carriers.
- Use it only on Windows devices and networks you own or are authorized to administer, subject to applicable law and network/service terms.
- It does not disable security software, change TLS verification, bypass authentication/auditing/rate limits/paywalls/access controls, fill in portal credentials or verification codes, or act as a proxy/accelerator. `portal --open` is explicit and opens only a validated portal entry.
- `diagnose` and `repair --dry-run` are read-only: no `hosts`, network reconnection, adapter restart, or lease renewal. Applying `repair` needs interactive confirmation, or an explicit `--yes` in a non-interactive environment; otherwise it exits without changing anything.
- Applying `repair` or a guard that edits `hosts` normally needs Administrator. The DSH plugin's autostart **never requests elevation**, so a current-user guard can only take actions that user is permitted to take.
- Credentials may be sent only to `api.deepseek.com`, with normal TLS verification and no redirects. Configuration and CLI overrides are rechecked against an allowlist. Public defaults read only `DEEPSEEK_API_KEY` from the environment or the local DSH store and call `GET /v1/models`. Private account-token compatibility probing is off by default, needs explicit private configuration, is not a stable public API, and is not recommended for ordinary users.

### Credentials, logs, and reports

- Credential values are used in memory only and never enter state, logs, reports, or browser storage.
- Logs are redacted before disk writes: Bearer/Authorization values, `X-Api-Key`/`x_api_key`, `X-DSH-Auth-Token`, Cookie/Set-Cookie, `sk-` tokens, sensitive URL query parameters, labeled account/password/student-ID values, Windows user-directory names, `/home` user names, and MAC addresses are replaced. Objects are handled recursively by sensitive field name. Domains, IPs, timestamps, and error codes remain for troubleshooting.
- Reports hide host names, SSIDs/profiles, private topology, Windows user/workspace paths, process command lines, and DSH connection details by default. Credential redaction is always applied when saving HTML/JSON. `privacy.includeHostname=true` disables host/topology hiding for fuller technical detail, but never disables credential redaction; use it only with a trusted destination.
- Runtime data lives under `%LOCALAPPDATA%\dsh-campus-api-fix\data`. `state.json` may contain network profile names and `hosts` rollback metadata; `backups/` contains original `hosts` text. Treat all of it as private local data and review before sharing. See [PRIVACY.md](PRIVACY.md).

### `hosts` edits and recovery

- Only the tool's own marked section is maintained; a complete original snapshot is saved before the first write. Writes prefer a sibling temporary file and replace, falling back to directly overwriting an already writable target when the directory forbids creating temporary files. Temporary files are cleaned up on success and failure.
- Regular repairs preserve lines outside the section and later third-party edits. `rollback` removes only its own section when third-party edits exist after the baseline; otherwise it restores the complete original baseline. With missing state but a remaining managed section, it removes only that section. `rollback --dry-run` previews the result. A clean guard exit restores its own changes by default; after an abnormal exit, run `rollback` manually.
- Insufficient evidence, failed writes, or an unhealthy recheck after an action are never reported as success. Established connections are not migrated.

### DSH plugin boundary

- Only a status card and a 12-field guard-settings form appear in **DSH plugin management → DSH Campus API Fix details → Settings**. No conversation or composer component is registered.
- Routes: `GET`/`HEAD /dsh-campus-api-fix/status`; `GET /dsh-campus-api-fix/settings`; `POST /dsh-campus-api-fix/settings` (save); `POST /dsh-campus-api-fix/settings/reset` (defaults). DSH `webServer` supplies authentication; no anonymous listener is added.
- The Host returns whitelisted fields only. Writes accept same-origin `application/json` with whitelisted whole-number fields and validate ranges and cross-field constraints server-side. Cross-origin, unknown, malformed, out-of-range, or invalid requests receive 4xx without leaking local paths. Saving changes only managed keys; reset removes only those keys. No paths, commands, credentials, arbitrary config keys, or `hosts` content are accepted, and DSH settings or retry protection are not modified.
- The browser client uses only same-origin routes: no external fonts, images, CDN, telemetry, cookies, or `localStorage`. It reads status once when Settings opens and afterwards only on manual refresh—no timers or background polling.
- The only process action taken on plugin mount starts the separate bundled guard through the fixed `guard/src/cli.js guard --quiet` entry, reusing a live lock. Autostart failure is logged only and never blocks DSH.

### Supply chain and releases

- Runtime uses Node.js built-ins and repository code only: no third-party npm runtime or development dependencies, and no external fonts, images, or CDNs. CI uses only official GitHub actions to run syntax checks and tests; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- Obtain Node.js from an official source. Before release, run `npm run lint`, `npm test`, and a credential scan; keep `data/`, private `release/` artifacts, logs, backups, and real configuration out of version control.
- Release archives are currently unsigned; `.cmd`/`.ps1` files may cause unknown-publisher or antivirus false positives. Review the source and compare SHA‑256 values in the release assets. Never disable security software to run this project.
