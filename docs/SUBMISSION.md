# DSH 插件提交与社区发布材料

本文件面向准备把 `dsh-campus-api-fix-plugin@0.2.3` 提交到 DSH 插件渠道或在社区介绍的维护者。所有材料均可直接取用；发布前请按清单完成验证，**不要**在公开材料中写入真实学校名、账号、API Key、内网拓扑或未脱敏日志。

## 1. 插件身份与清单

| 项目 | 内容 |
| --- | --- |
| 插件名称 | DSH Campus API Fix（包名 `dsh-campus-api-fix-plugin`，当前版本 `0.2.3`） |
| 定位 | **封闭网络适用（如校园网、有认证门户或受限出口的企业内网）**的本地 DeepSeek 连接诊断与可回滚修复 |
| 仓库 | <https://github.com/Eron-22/LinkSuture> |
| 插件目录/发布资产 | `plugins/dsh-campus-api-fix-plugin`；Release 资产 `dsh-campus-api-fix-plugin-0.2.3.tgz`（自包含，内含随包 `guard/` 运行时） |
| 插件入口 | `package.json` 指向 `index.js`；`cordis.patch.yml` 注册 bundle 与 Web 插件；Host 在 `apply(ctx, config)` 挂载；客户端入口为 `client.js` |
| 运行前置 | Windows 10/11、DSH 桌面版；DSH 能通过 PATH 或桌面自带运行时找到 Node.js 20+。插件已自带完整守护代码，不需要用户保留源码目录 |
| 自动启动 | 插件挂载时调用随包 `guard/src/cli.js guard --quiet`；已有存活 PID 锁则复用，不重复启动；缺失 Node 或启动失败只记日志，不阻塞 DSH |
| 状态展示位置 | 仅 **DSH 插件管理 → DSH Campus API Fix 插件详情 → 设置**。通过 `plugins.bundle.settings` 注册，按 bundle subject 过滤；不注册会话、输入区或侧栏组件 |
| 状态卡内容 | 守护存活/新鲜度、启动中状态、当前固定节点、巡检节奏、节点可靠性统计与可展开明细、DSH 两个内置 DeepSeek 提供方的重试保护只读值 |
| 可编辑设置 | 12 项整型守护参数：巡检间隔、失败重试间隔、探测超时、DNS 查询超时、门户探测超时、连续失败阈值、最少样本数、失败冷却、修复动作冷却、退避上限、动作后复测等待、每小时恢复上限；保存/恢复默认只操作受管键并热加载到守护下一轮 |
| 设置页与交互 | 打开设置页时读取一次状态，之后仅手动“刷新”；不创建定时器、不后台轮询；中英文随 DSH locale；无数据、过期、旧守护、未启用保护有明确提示 |
| 自动启动与权限 | **自动启动不提权**。当前用户权限的守护用于持续巡检、探测、状态、报告与告警；修改 `hosts`、重连无线、重启网卡等系统动作通常需要管理员。需要自动修复时由用户显式以管理员运行 `Start-AutoFix.cmd` 或配置最高权限任务计划程序。管理员权限只用于守护/修复动作，**诊断与 `repair --dry-run` 永远只读且不需要管理员** |
| 插件数据访问 | Host 只读取白名单状态字段、非敏感 DSH 重试保护字段与本地用户 `config.json`；设置写接口只接受同源 JSON 白名单整数字段。HTTP 路由不读取凭据、不编辑 `hosts`、不接受路径/命令/任意键 |
| 外网与存储 | 浏览器不加载 CDN/远程字体/图片，不写 Cookie/localStorage，不发遥测；插件无项目服务器 |
| 许可 | MIT（见 `LICENSE`）；无第三方 npm 依赖；第三方与外部前置说明见 `THIRD_PARTY_NOTICES.md` |
| 卸载后的 `hosts` | **停用/卸载插件不会自动回滚 `hosts`**，也不会停止已运行的后台守护或删除本地数据。完整清理：停用/移除插件 → 停止守护 → 管理员运行 `DSH-Campus-API-Fix.cmd rollback` 并确认 → 按需删除 `%LOCALAPPDATA%\dsh-campus-api-fix` |
| 已知限制 | 早期预览版本；Windows + Node 20+；不修上游整体故障、不迁移已断请求、不绕过认证/审计/限速/付费墙；自动启动守护不改 `hosts` 除非用户以管理员启动；不保证每个网络存在可用节点 |

### 提交前核对清单

- [ ] `node plugins/dsh-campus-api-fix-plugin/sync-guard.cjs` 已运行，根 `src/` 与插件 `guard/src/` 内容一致。
- [ ] `npm run lint` 与 `npm test` 全部通过（69 项，mock 网络）。
- [ ] 根包与插件包已重新打包，`SHA256SUMS.txt` 已更新。
- [ ] 在干净 DSH profile 中安装插件并重启两次：两次都能自动启动守护、状态先显示“守护启动中”再显示在线、没有重复守护；非管理员会话下不会错误宣称已完成 `hosts` 修复。
- [ ] 设置页只在插件详情“设置”出现，不在会话/输入区出现；保存、恢复默认、非法值拒绝与热加载正常。
- [ ] 按 README 演练 `diagnose`、`repair --dry-run`、非交互无 `--yes` 拒绝、`rollback --dry-run`。
- [ ] 在测试机或备份后验证 `rollback`；确认卸载说明与实际行为一致（不会自动回滚）。
- [ ] 发布包/截图/日志中没有真实凭据、学校名、学号、账号、SSID、内网 IP 或用户目录名。
- [ ] 不提交 `data/`、`release/` 本地历史产物、`.env`、`*.local.json`、备份或日志。

## 2. 建议的仓库 topics

`dsh-plugin`、`deepseek-harness`、`network-diagnostics`、`campus-network`、`closed-network`、`captive-portal`、`windows`、`dns`、`hosts`、`network-troubleshooting`、`privacy`。

简介建议（GitHub About）：

> 封闭网络适用（如校园网）的 DeepSeek 本地网络诊断、可回滚 hosts 修复与 DSH 自动启动守护插件。Built for closed networks: local DeepSeek diagnostics, reversible hosts recovery, and a DSH autostart guard.

## 3. 可提交的渠道与方式

1. **DSH 官方/社区插件目录或提交入口（若当前版本开放）**：先确认目标渠道要求（包格式、清单字段、截图与审核流程），附 Release 资产、安装/预览步骤、权限边界与卸载行为；不向不接受第三方提交的渠道重复投递。
2. **项目 GitHub Releases**：用 `--prerelease` 发布 0.2.3 早期预览，上传根包、插件 `.tgz`、校验和与发布说明；在仓库 README 放置入口。
3. **DSH 中文/英文社区、Issue 讨论区**：在允许分享自建插件的板块发布，使用下方模板；优先回复可复现问题，不群发、不刷屏。
4. **校园网/Windows 排障社区**：只介绍“本地诊断 + 可回滚 hosts”技术方案，不提“破解/绕过/加速”；不点名真实学校或收集他人网络拓扑，不鼓励绕过学校网络政策。
5. **开源聚合/目录**：提交前确认对方收录规则，使用不含敏感信息的简短说明与 MIT 许可声明。

发布前请确认 GitHub 仓库已开启 Private vulnerability reporting（或写明可用的私下联系渠道），并勾选 Release 的 pre-release 标记。

## 4. 社区发布帖模板（中文）

> **标题：** DSH Campus API Fix 0.2.3 早期预览 —— 封闭网络（校园网）下的 DeepSeek 连接诊断与自动启动插件
>
> 最近在校园网/受限网络中使用 DSH 时，偶尔会遇到 `api.deepseek.com` 部分 DNS 地址不可用、连接抖动，之前每次重开 DSH 还要手动启动守护。整理了一个本地小工具和 DSH 插件，分享给有类似需求的人。
>
> **它做什么**
> - `diagnose` 只读检查本地网络、认证门户、DNS 和候选节点，用真实鉴权请求判断节点是否健康，输出脱敏报告。
> - 证据充分时，在 **自己的标记段** 内可回滚地修复 `hosts`，自动避开不可靠节点；有冷却、退避与切换阈值，不会乱跳。
> - DSH 插件安装后，**重开 DSH 会自动拉起随包守护**，只在插件详情“设置”里显示状态和 12 项可调参数，不占对话区。
> - 提供 `rollback` 与备份；默认隐藏主机名、SSID、内网拓扑和凭据，日志与报告落盘前脱敏。
>
> **它不做什么**
> 不是代理、VPN 或加速器；不绕过认证、审计、限速、付费墙或访问控制，不关闭安全软件，不修改 TLS 校验，不代填校园网账号密码。不能修复 DeepSeek 上游整体故障，也不能迁移已经断开的请求。仅用于你有权使用的设备和网络，并遵守学校与运营商规定。
>
> **5 分钟试用**
> 前置：Windows 10/11 + Node.js 20+。
> 1. 从 Releases 下载并解压 0.2.3 预览包。
> 2. PowerShell 运行 `.\DSH-Campus-API-Fix.cmd diagnose` 与 `.\DSH-Campus-API-Fix.cmd repair --dry-run`。
> 3. 审阅输出后，终端交互执行 `.\DSH-Campus-API-Fix.cmd repair`，或在非交互环境显式加 `--yes`。改 `hosts` 需要管理员权限。
> 4. 想在 DSH 里自动启动：安装 `dsh-campus-api-fix-plugin-0.2.3.tgz` 并重启 DSH，在插件详情“设置”查看状态。自动启动不提权；如希望后台守护也能自动改 `hosts`，请管理员运行 `Start-AutoFix.cmd` 或自行配置最高权限登录任务。不要让旧脚本同时写 `hosts`。
> 5. 不需要时先停用/卸载插件并停止守护，再以管理员运行 `.\DSH-Campus-API-Fix.cmd rollback`。**卸载插件不会自动回滚 `hosts` 或删除本地数据。**
>
> **说明**
> - 0.2.3 是早期预览版，建议先 `diagnose` 和 `--dry-run`，在可接受短暂网络中断的环境试用。
> - Windows `.cmd`/`.ps1` 未签名，可能出现未知发布者或杀毒软件误报。请先审阅源码并对照 Release 的 SHA‑256，不要为运行它关闭安全软件。
> - 报告问题请附版本、系统版本、Node 版本和脱敏后的最小复现；**不要**贴 API Key、账号、学号、真实学校名、原始日志或完整 `hosts`。安全问题请走仓库私密漏洞报告。
> - MIT，与 DeepSeek、DSH、Microsoft、Apple、任何学校或运营商无关联。欢迎反馈与代码审查。

## 5. Scheduled English community post template

> **Title:** DSH Campus API Fix 0.2.3 (early preview) — local DeepSeek diagnostics and a DSH autostart guard for closed networks
>
> On closed networks such as campus Wi‑Fi, some DNS answers for `api.deepseek.com` can be unusable or intermittently slow. I packaged a small local diagnostic tool and a DSH plugin for this situation. It is **not** a proxy, VPN, accelerator, or bypass tool.
>
> **What it does:** read-only `diagnose` checks local adapters/portal/DNS/endpoints and uses a real authenticated request to judge node health. With sufficient evidence it pins a verified node only in its own marked `hosts` section, using reliability scoring, cooldowns, and anti-flap thresholds. Reports and logs are redacted, and `rollback` is available with a dry-run preview.
>
> **DSH plugin:** installing `dsh-campus-api-fix-plugin-0.2.3.tgz` starts the bundled guard automatically on DSH load. A status card and 12 guard settings appear only under the plugin details → Settings. Autostart does **not** elevate: status, probes, reports, and alerts work at current-user privilege, while editing `hosts` normally requires launching the guard as Administrator. It does not touch credentials, DSH settings, or hosts through its HTTP routes.
>
> **Try it (5 minutes):** Node.js 20+ on Windows 10/11. Download the 0.2.3 preview from Releases, run `.\DSH-Campus-API-Fix.cmd diagnose`, then `.\DSH-Campus-API-Fix.cmd repair --dry-run`, and only after reviewing run `repair` (interactive, or explicit `--yes`). Install the plugin archive to get automatic startup. **Uninstalling the plugin does not automatically roll back `hosts`.** Stop the guard, run `rollback` as Administrator, and remove local data only when appropriate.
>
> **Limits:** early preview; cannot repair a global upstream outage, migrate broken connections, or bypass authentication/auditing/rate limits/paywalls. Never post API keys, real school/account details, raw logs, or unredacted reports. Unsigned `.cmd`/`.ps1` entry points may trigger antivirus false positives—review source and check SHA‑256 from Releases. MIT; unofficial and unaffiliated with DeepSeek, DSH, Microsoft, Apple, schools, or carriers.

## 6. 杀毒软件误报与签名说明

项目当前不提供代码签名证书。Windows 对下载的 `.cmd`/`.ps1` 或未签名可执行包装可能显示“未知发布者/Windows 已保护你的电脑”，个别杀毒软件也可能把修改 `hosts`、启动后台守护或探测网络的脚本标记为可疑。这是此类本地网络工具的常见误报，**但用户仍应自行验证，而不是无条件信任**：

- 只从本仓库 Releases 下载；核对发布页 `SHA256SUMS.txt`，用 `Get-FileHash <文件> -Algorithm SHA256` 比对。
- 可直接审阅 `DSH-Campus-API-Fix.cmd`、`Start-AutoFix.cmd`、`src/*.js` 与 `scripts/*.ps1`；没有混淆、没有第三方依赖，也不需要联网下载额外代码。
- 组织策略允许时，可解除单个下载文件的“来自 Internet”标记（文件属性 → 解除锁定），或按需对单个文件使用 `Unblock-File`；不要全局关闭执行策略、杀毒软件或 SmartScreen。
- 不要在公开 issue 附完整杀毒软件检测日志（可能含用户名/路径）；如需反馈只提供产品名称、检出名称与对应文件哈希。

## 7. 发布说明与提交信

向渠道维护者提交时可直接使用：

> DSH Campus API Fix 0.2.3 is an MIT-licensed, local-only Windows diagnostic and reversible `hosts` recovery tool for closed networks, with a DSH plugin providing a Settings-page status card, validated guard settings, and self-contained guard autostart. No third-party npm dependencies, no telemetry, no credential exposure through HTTP routes, and no elevation during autostart. The plugin contributes no conversation/composer UI. Uninstalling it stops future autostart only: a running guard must be stopped and `hosts` rolled back explicitly. Release archives include SHA‑256 checksums and are marked as an early pre-release; review notes, security boundary, privacy behavior, and limitation notes are included in the repository.

## 8. 提交后跟进

- 记录发布链接、渠道、日期与反馈问题（不记录用户隐私）。
- 对可复现问题优先给出脱敏诊断步骤；对安全报告转到私密渠道；不要求用户发送真实 API Key 或完整 `hosts` 来“调试”。
- 修复后按 CONTRIBUTING 的发布前检查更新版本与校验和，避免覆盖已发布归档。
