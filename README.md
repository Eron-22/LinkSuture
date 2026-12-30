# DSH Campus API Fix

[English](README.en.md) · [DSH 插件说明](plugins/dsh-campus-api-fix-plugin/README.md) · [提交材料](docs/SUBMISSION.md) · [安全](SECURITY.md) · [隐私](PRIVACY.md) · [贡献指南](CONTRIBUTING.md) · [更新记录](CHANGELOG.md)

**版本 0.2.3（早期预览）** · MIT · Windows 10/11 · Node.js 20+ · 零第三方运行时依赖

**封闭网络适用（如校园网，以及有认证门户或受限出口的企业内网）。** DSH Campus API Fix 是一个本地网络诊断与可回滚修复工具：区分 Wi‑Fi/DHCP 问题、认证门户、DNS 选到坏节点、单节点故障和共同上游故障；只在证据充分时修改自己标记的 `hosts` 段，让下一次或重试的 DeepSeek 连接使用经过真实请求验证的节点。附带一个 DeepSeek Harness（DSH）插件，**DSH 重新打开时会自动启动随包守护**。

> **非官方项目。** 与 DeepSeek、DSH、Microsoft、Apple、任何学校或运营商均无关联、合作、授权或背书；名称只用于说明兼容性，不使用第三方 Logo。仅用于你拥有或已获授权管理的设备与网络。
>
> **不绕过任何安全控制。** 本项目不破解、不绕过认证、审计、限速、付费墙或访问控制，不关闭安全软件，不修改 TLS 校验，不代填门户账号密码；也不以“加速外网”为用途。它只做本地连接诊断、可回滚的 `hosts` 修复和失败保护。请遵守学校、运营商及服务条款。

## 它解决什么、不解决什么

| 场景 | 行为 |
| --- | --- |
| 校园网/受限网络里 DNS 返回的 DeepSeek 地址部分不可用 | 向候选节点发真实 HTTPS 请求，只有鉴权成功的正常 API 响应才算健康；证据满足时才在受管 `hosts` 段固定一个可靠节点 |
| 固定节点后来变慢或失效 | 按 EWMA 可靠性、连续失败阈值、冷却和切换领先幅度决定是否切换；没有可靠备选时留在原地，避免来回抖动 |
| 短暂网络抖动导致 DSH 很快停止重试 | 在 DSH 内置两个 DeepSeek 提供方上提供有界重试保护（最多 60 次、退避上限 180 秒、流空闲超时 15 分钟）；不是无限重试 |
| 认证门户拦截、DHCP 地址异常、无线断开 | 明确区分并给出对应处理；不把这种情况误判为节点故障，也不乱改 `hosts` |
| 上游整体故障、账号登录/余额问题 | **不能修复**。报告会说明无法确认或共同上游异常，不保证服务可用性 |
| 已经断开的请求 | **不能迁移**已建立的 TCP 连接；修复只对下一次请求或重试生效 |
| 绕过门户、防火墙、限速、认证或付费墙 | **不支持，也不会实现**。本项目不是代理、VPN、加速器或破解工具 |

## 5 分钟上手

### 准备

- Windows 10/11 与 Node.js 20 或更高版本（`node --version`）。项目没有第三方 npm 依赖，不需要 `npm install`。
- 从 [Releases](https://github.com/Eron-22/LinkSuture/releases) 下载发布包并解压，或 `git clone` 本仓库后在项目根目录打开 PowerShell。

### 方式 A：只用命令行工具

```powershell
# 1) 只读诊断：不写 hosts、不改网络、不需要管理员
.\DSH-Campus-API-Fix.cmd diagnose

# 2) 预览恢复计划：仍然只读；先看清楚准备改什么
.\DSH-Campus-API-Fix.cmd repair --dry-run

# 3) 执行一次修复：终端里输入 y 确认；或者审阅 dry-run 后显式加 --yes
.\DSH-Campus-API-Fix.cmd repair

# 4) 单独持续守护：会打开管理员窗口（改 hosts 需要管理员权限）
.\Start-AutoFix.cmd
```

- 不想双击脚本时，可等价的直接运行 Node：`node src/cli.js diagnose`、`node src/cli.js repair --dry-run`、`node src/cli.js repair --yes`。
- `repair` 是一次性命令；非交互环境（管道、计划任务等）**必须**先看 `--dry-run`，再加 `--yes`，否则直接拒绝且不做任何更改。确认只表示允许执行，不保证每个系统动作成功。
- `repair --dry-run` 也会给出准备执行的动作；报告在 `reports/`，用 `.\DSH-Campus-API-Fix.cmd report --open` 打开最新 HTML 报告。

**输出示例**（字段与格式来自实际报告；下列主机名、IP 与网络均为虚构占位，不代表你的网络）：

```text
DSH Campus API Fix 0.2.3 · 校园网与网络间歇故障诊断
时间：2026-01-01 09:00:00    命令：repair（演练，不改动）
巡检节奏：健康时每 30 秒 · 连接失败/切换后每 15 秒复测

结论：当前固定节点健康
当前固定的 203.0.113.10 通过真实请求；健康周期仅巡检当前节点，守护会定期全量复检其他候选，并在当前节点失效时自动切换。
真实健康探测方式：models

本地网络与门户
  物理网卡在线：1 个；默认网关：192.0.2.1（ping 通 8.0ms）
  认证门户：未发现拦截

DNS 答案
  ✓ 系统 DNS（绕过 hosts）：203.0.113.10, 198.51.100.23
  ✓ AliDNS（223.5.5.5）：198.51.100.23, 203.0.113.10
  ...
逐节点真实探测
  IP               状态      耗时/响应           来源
  203.0.113.10     健康      320ms HTTP 200      public:AliDNS
  198.51.100.23    不健康    8002ms ETIMEDOUT   system-dns

hosts 与自动修复
  当前映射：203.0.113.10 → api.deepseek.com
  拟执行动作：无（本次为只读演练）
```

### 方式 B：在 DSH 里安装插件（推荐日常使用）

1. 从 Release 下载 `dsh-campus-api-fix-plugin-0.2.3.tgz`（或解压后的 `dsh-campus-api-fix-plugin` 目录）。插件包内已带完整守护运行时，**不依赖本仓库目录继续存在**。
2. DSH → 插件管理 → 添加插件 → 选择该 `.tgz` 或目录；安装或更新后重启 DSH。
3. 插件加载时会自动以当前用户权限启动随包守护，不弹出提权窗口，也不会重复启动已有存活守护。打开左侧“插件” → **DSH Campus API Fix 详情 → 设置**，应看到状态卡；首轮巡检前显示“守护启动中，等待首轮巡检”，完成后显示守护在线。
4. 当前用户权限的守护可以显示状态、执行轻量探测、生成报告和告警；**修改 `hosts` 等系统动作仍需要管理员权限**。若希望守护也能自动改 `hosts`，请以管理员运行 `Start-AutoFix.cmd`（守护已在运行时会被复用，因此先确保正在运行的守护具备管理员权限，或在 Windows 任务计划程序中以最高权限配置登录启动）。
5. 若一直显示未运行：先确认 DSH 能找到 `node.exe`（PATH 或 DSH 桌面自带运行时），再手动运行 `Start-AutoFix.cmd` 查看窗口输出。插件自动启动失败只写日志（`guard autostart: ...`），不会阻塞 DSH 启动。

- 插件只在设置页提供状态与 12 项守护参数表单，不挂载到会话/输入区，不后台轮询状态，不读取凭据、不通过 HTTP 改 `hosts`。方法与中英说明见[插件 README](plugins/dsh-campus-api-fix-plugin/README.md)。
- `diagnose` 与 `repair --dry-run` 不需要管理员；`repair` 真正执行、`guard` 改 `hosts` 时才需要。

## 它如何降低风险

- **真实探测**：只用本机已有 DeepSeek 凭据向 `api.deepseek.com` 发正常 TLS 请求，以真实鉴权结果判断；401、假 200、TCP 可达和超时不算健康。凭据值不写日志、状态或报告。
- **防抖**：每轮观测进入 EWMA（成功 α=0.25、失败 α=0.30）；默认至少 3 个样本且评分 ≥0.70 才是可靠；切换要求备选健康、不在冷却、可靠，并且领先当前节点至少 0.08。失败节点默认冷却 180 秒。
- **只改自己的段**：hosts 中只维护 `# >>> DSH Campus API Fix BEGIN ...` 到 `# <<< DSH Campus API Fix END` 之间的内容，保留段外行与其他程序的后续修改。首次写入前保存完整原文。
- **可回滚**：`rollback` 支持 `--dry-run` 预览；改动前自动备份，见下文。
- **失败保护**：证据不足、写入失败或动作后复测仍不健康时不当作成功；自动恢复有冷却、指数退避和每小时次数上限。
- **零第三方依赖**：运行时只用 Node.js 内置模块和仓库代码，无遥测、无项目服务器、无外部字体/图片/CDN。

## 常用命令

| 命令 | 作用 | 需要管理员 |
| --- | --- | --- |
| `DSH-Campus-API-Fix.cmd diagnose` | 只读诊断，生成报告 | 否 |
| `DSH-Campus-API-Fix.cmd repair --dry-run` | 预览修复动作，不写入 | 否 |
| `DSH-Campus-API-Fix.cmd repair` / `repair --yes` | 交互确认/显式确认后执行一次修复 | 修改系统时通常需要 |
| `DSH-Campus-API-Fix.cmd guard` | 持续巡检并自动修复 | 修改系统时通常需要 |
| `DSH-Campus-API-Fix.cmd status` | 查看固定节点、hosts 与最近报告 | 否 |
| `DSH-Campus-API-Fix.cmd rollback [--dry-run]` | 恢复接管前 hosts 或只移除受管段，并刷新 DNS | 修改系统时通常需要 |
| `DSH-Campus-API-Fix.cmd portal` / `portal --open` | 检查门户入口；`--open` 经校验后显式打开系统浏览器 | 否 |
| `DSH-Campus-API-Fix.cmd report --open` | 打开最新脱敏 HTML 报告 | 否 |

通用选项：`--config <文件>`、`--interval`、`--retry`、`--timeout`、`--auth api-key|none|account-message`、`--aggressive`、`--dry-run`、`--yes`、`--json`、`--no-color`、`--max-cycles`、`--quiet`。完整说明见 `DSH-Campus-API-Fix.cmd --help`。

## 数据、回滚与卸载

### 本地数据

- 默认在 `%LOCALAPPDATA%\dsh-campus-api-fix\data`（环境变量 `DSH_CAMPUS_API_FIX_DATA_DIR` 可重定向）。若新目录尚不存在，会自动沿用旧版 `%LOCALAPPDATA%\LinkSuture\data` 中的状态、配置和备份；旧 `hosts` 标记段可无损接管。
- 其中包含 `state.json`、`backups/`（原始及改写前 hosts 快照）、脱敏报告、`history.jsonl` 和轮转日志。均为本机私有数据，不随发布包分发，也不会发送到本项目（项目没有服务器）。日志和报告默认脱敏；详见[隐私说明](PRIVACY.md)。

### hosts 备份与回滚

- 常规修复只改自己标记的段，并保留无关行和其他程序之后的修改。
- `rollback` 若发现备份后其他程序改过 `hosts`，**只移除自己的段并保留其他新改动**；若没有第三方改动，则恢复为接管前的完整原文；若状态丢失但仍有标记段，则只移除该段。动作完成后刷新 DNS。
- 用 `DSH-Campus-API-Fix.cmd rollback --dry-run` 可先查看会恢复哪个备份（SHA‑256 摘要），确认后再运行 `rollback`。守护正常退出（Ctrl+C）默认也会撤销自己的改动；异常终止后请手动运行 `rollback`。

### 卸载插件与彻底移除

**卸载或停用 DSH 插件不会自动回滚 `hosts`，也不会删除本地数据或停止已经启动的后台守护。** 按以下顺序清理：

1. 在 DSH 插件管理中停用或移除 `dsh-campus-api-fix-plugin`，使以后打开 DSH 时不再自动拉起守护。
2. 停止仍在运行的守护。手动窗口按 Ctrl+C；由插件或后台启动的隐藏守护可在 PowerShell 中按其 PID 停止：

   ```powershell
   $lockPath = Join-Path $env:LOCALAPPDATA 'dsh-campus-api-fix\data\guard.lock'
   if (Test-Path $lockPath) {
     $lock = Get-Content $lockPath -Raw | ConvertFrom-Json
     if ($lock.pid) { Stop-Process -Id $lock.pid -ErrorAction SilentlyContinue }
   }
   ```

3. 在管理员 PowerShell 运行 `.\DSH-Campus-API-Fix.cmd rollback`，确认恢复或只移除受管段。
4. 确认不再需要备份后，删除 `%LOCALAPPDATA%\dsh-campus-api-fix`（以及仍在使用的旧版 `%LOCALAPPDATA%\LinkSuture\data` / `%LOCALAPPDATA%\NetRescue`）。

卸载插件会保留已保存的守护设置；想彻底移除时，请按上面顺序清理本地数据。

## 常见问题排查

| 现象 | 处理 |
| --- | --- |
| 提示拒绝访问或写入 hosts 失败 | 用“以管理员身份运行”打开终端后重试；`diagnose` 和 `--dry-run` 不需要管理员。若 hosts 文件被设为只读，先检查文件属性以及是否有其他安全软件占用 |
| 插件一直显示“守护未运行” | 确认插件已启用且版本为 0.2.3；确认 `node --version` 可用（或使用自带运行时的 DSH 桌面版）；重启 DSH 后等待首轮巡检；仍失败时运行 `Start-AutoFix.cmd` 看窗口输出，并检查 `%LOCALAPPDATA%\dsh-campus-api-fix\data\logs` |
| 自动启动的守护不改 hosts | 插件以当前用户权限启动，不提权。需要自动修复时让管理员守护运行（`Start-AutoFix.cmd`），不要同时开启多个守护或旧脚本 `deepseek-fix.py` |
| 提示脚本被禁止运行或被安全软件拦截 | `.cmd`/`.ps1` 可能触发未知发布者或误报。先审阅源码并用 `Get-FileHash` 对照 Release 的 `SHA256SUMS.txt`；在组织策略允许时按需调整 PowerShell 执行策略。**不要**为运行本项目关闭杀毒软件或 TLS 校验 |
| hosts 被其他程序同时修改 | 先关闭其他修改 hosts 的工具；本项目写入前会再次检查证据和受管段。回滚时若检测到第三方改动，只移除本项目自己的段 |
| 仍无法访问 DeepSeek | 先运行 `diagnose` 看结论；门户/DHCP/无线故障需按报告处理。上游整体故障或账号问题无法由本项目修复 |

## 已知限制

- 早期预览版本，优先在可接受短暂断网的场景使用；先运行 `diagnose` 和 `repair --dry-run`。
- 仅支持 Windows 10/11 与 Node.js 20+。不能修复上游整体不可用，不迁移已断开的请求，不保证第三方服务连续性，也不保证每个网络都能找到可用节点。
- 自动启动的守护不提权，只能做当前用户权限允许的动作；提权启动需用户通过 `Start-AutoFix.cmd` 或任务计划程序显式配置。
- 账号令牌的私有兼容探测默认关闭，不属于公开稳定接口，普通用户不建议启用；默认只用 API Key。
- 完整安全边界见[安全说明](SECURITY.md)；数据字段与脱敏范围见[隐私说明](PRIVACY.md)。

## 参与、许可与发布

- 欢迎提交不含凭据、真实学校名/账号、未脱敏报告或私人日志的最小复现 issue。漏洞请走私密报告渠道，见 [SECURITY.md](SECURITY.md)；开发与测试约定见 [CONTRIBUTING.md](CONTRIBUTING.md)。
- 项目使用 [MIT License](LICENSE)；第三方组件与许可说明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- DSH 插件提交说明、话题标签与社区发布模板见[提交材料](docs/SUBMISSION.md)；版本记录见 [CHANGELOG.md](CHANGELOG.md)。
