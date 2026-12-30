# DSH Campus API Fix 0.2.3 — 早期预览 / Early preview

> 非官方开源项目，与 DeepSeek、DSH、Microsoft、Apple、任何学校或运营商无关联。MIT License。
> Unofficial, unaffiliated, MIT-licensed. Built for closed networks such as campus Wi‑Fi.

## 本次重点 / Highlights

- **重开 DSH 自动启动守护**：`dsh-campus-api-fix-plugin@0.2.3` 内置完整守护运行时，加载时自动拉起；已有存活守护复用不重复启动；缺失 Node 或启动失败只记日志，不阻塞 DSH。首轮完成前显示“守护启动中，等待首轮巡检”，不再立即误报未运行。
- **封闭网络定位**：项目、插件、设置页与文档统一改为“封闭网络适用（如校园网、有认证门户或受限出口的企业内网）”。
- **更稳妥的 hosts 写入与回滚**：无法在 `etc` 目录创建临时文件时，已可写 hosts 文件回退为直接覆盖并清理临时文件；`rollback` 检测到第三方改动时只移除受管段。
- **安全加固**：日志落盘前脱敏，保存报告始终对凭据脱敏；`repair` 需交互确认或显式 `--yes`，非交互环境缺失确认时直接拒绝且不改任何设置。
- **文档与发布材料**：重写中英文 README（5 分钟上手、输出示例、排障、卸载回滚），新增 SECURITY/PRIVACY/CONTRIBUTING/THIRD_PARTY_NOTICES 与 `docs/SUBMISSION.md` 提交材料；CI 增加 JS/PowerShell 语法检查；测试共 **69** 项通过。

## 安装 / Install

**命令行**：Windows 10/11 + Node.js 20+，无需安装第三方依赖。

```powershell
.\DSH-Campus-API-Fix.cmd diagnose
.\DSH-Campus-API-Fix.cmd repair --dry-run
# 审阅后二选一
.\DSH-Campus-API-Fix.cmd repair            # 终端交互输入 y
.\DSH-Campus-API-Fix.cmd repair --yes      # 非交互环境显式确认
# 需要时
.\DSH-Campus-API-Fix.cmd rollback --dry-run
.\DSH-Campus-API-Fix.cmd rollback
```

**DSH 插件**：安装 `dsh-campus-api-fix-plugin-0.2.3.tgz`（或解压目录）后重启 DSH，在 **插件详情 → 设置** 查看状态卡与 12 项守护参数。

## 重要边界 / Important boundaries

- 插件自动启动**不提权**：当前用户守护可巡检、探测、显示状态与告警；修改 `hosts`、重连无线或重启网卡通常需要管理员权限。需要自动修复时请以管理员运行 `Start-AutoFix.cmd`，或自行配置最高权限登录任务；不要同时运行旧脚本 `deepseek-fix.py`。
- 不绕过认证、审计、限速、付费墙或访问控制，不关闭安全软件、不修改 TLS 校验，不是代理或加速器。不修复上游整体故障，不迁移已断开的连接。
- **卸载插件不会自动回滚 `hosts`、停止已运行守护或删除本地数据**。请按 README 顺序：停用/移除插件 → 停止守护 → 管理员运行 `rollback` → 按需删除 `%LOCALAPPDATA%\dsh-campus-api-fix`。
- 发布包未签名，`.cmd`/`.ps1` 可能触发未知发布者或杀毒软件误报。请审阅源码，核对 `SHA256SUMS.txt`，不要关闭安全软件。
- 这是早期预览版本，请在可接受短暂断网的场景先 `diagnose` 与 `--dry-run`。

完整说明：英文 / 中文 README、SECURITY、PRIVACY、插件 README、CHANGELOG。
