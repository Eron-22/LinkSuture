# DSH Campus API Fix

[English](README.en.md) · [插件说明](plugins/dsh-campus-api-fix-plugin/README.md) · [实现细节](plugins/dsh-campus-api-fix-plugin/docs/DETAIL.zh.md) · [安全](SECURITY.md) · [隐私](PRIVACY.md) · [更新记录](CHANGELOG.md)

**版本 0.2.2** · MIT · Windows 10/11 · Node.js 20+ · 零第三方运行时依赖

DSH Campus API Fix 是一个本地网络排障与可回滚自愈工具：区分无线/DHCP 问题、认证门户、DNS 选到坏节点、单节点故障和共同上游故障；只在证据充分时修改自己管理的 hosts 段。它附带一个 **DeepSeek Harness（DSH）状态与守护设置插件**。

> 非官方项目，与 DeepSeek、DSH、Microsoft、Apple、学校或运营商无关联，未获授权、合作或背书。名称仅用于说明兼容性；本项目不使用其 Logo。仅用于你拥有或获授权的设备与网络。

## 0.2 做了什么

| 模块 | 当前行为 |
| --- | --- |
| 巡检节奏 | 默认健康时每 **30 秒**一轮；失败或修复失败后 **15 秒**复测；恢复健康后回到 30 秒。可在 DSH 插件设置页调整 |
| 节点可靠性 | 每轮观测进入 EWMA 评分：成功 α=0.25、失败 α=0.30；默认至少 3 个样本且评分 ≥0.70 才是 `reliable`，<0.50 为 `unreliable`，其余为观察中 |
| 防抖 | 连续失败先观察；不主动固定观察中或不可靠节点；备选必须健康、非冷却、达到可靠线，并比当前固定节点高至少 0.08 才切换；失败节点默认冷却 180 秒；无可靠备选就留在原地 |
| 真实探测 | 只用本机已有 DeepSeek 凭据向 `api.deepseek.com` 发正常 TLS 请求，以真实鉴权结果判断；401、假 200、TCP 可达和超时不算健康。凭据值不写日志、状态或报告 |
| DSH 保护 | 对内置两个 DeepSeek 模型提供方延长有界重试：`normal` 模式，最多 **60** 次、退避上限 **180 秒**、流空闲超时 **15 分钟**；不再因短暂抖动很快停止，也不无限重试 |
| DSH 插件 | `dsh-campus-api-fix-plugin@0.2.2` 只在 **DSH 插件管理 → DSH Campus API Fix 插件详情 → 设置** 显示本地状态卡和参数表单，不出现在对话界面：守护新鲜度、固定节点、节奏、可靠性、DSH 重试保护、可展开节点明细，以及可保存/恢复默认的守护设置。只在打开时读取，之后仅手动刷新，不后台轮询 |
| 报告与发布 | HTML/JSON 报告脱敏、最多保留 20 份；根项目与插件均可独立打包，发布物含校验和 |

## 快速开始

```powershell
# 只读诊断（不写 hosts；运行与测试均无需安装第三方依赖）
.\DSH-Campus-API-Fix.cmd diagnose

# 先预览恢复计划，再启动持续守护（修改 hosts 需要管理员）
.\DSH-Campus-API-Fix.cmd repair --dry-run
.\Start-AutoFix.cmd

# 需要时撤销 DSH Campus API Fix 管理的 hosts 段
.\DSH-Campus-API-Fix.cmd rollback
```

- 也可用 Node 直接运行：`node src/cli.js guard --max-cycles 1`；完整选项见 `node src/cli.js --help`。
- `Start-AutoFix.cmd` 会打开管理员窗口；请保持窗口运行。旧静态脚本 `deepseek-fix.py` 若仍在运行，先退出，避免两个程序争写 hosts。
- **低耗守护**：正常健康周期（30 秒）只向当前固定节点发一次真实 HTTPS 请求，不启动 PowerShell/WMI/DNS 辅助扫描；每 300 秒全量复检一次，失败或 host 映射变化时立即全量诊断。空闲等待采用定时器和配置目录事件，不空转轮询。自动修复守护建议配置为 Windows 任务计划程序的登录启动任务（最高权限、禁止因电池停止、单实例、异常退出每分钟重启），这样关闭 DSH 窗口也不会失去守护。当前用户权限创建的任务可显示状态、轻量探测与告警；修改 hosts 等系统动作仍需要管理员权限。
- 修改前自动保存原文；只操作带标记的 hosts 段，保留无关行和其他程序后续修改。无法确认证据或写入失败时不当作成功。
- 不关闭安全软件、不绕过证书/认证/付费墙、不代填门户密码；`portal --open` 是显式动作，且只打开经过校验的门户入口。

## DSH 插件

插件位于 [`plugins/dsh-campus-api-fix-plugin`](plugins/dsh-campus-api-fix-plugin)，安装方法、预览步骤和中英说明见[插件 README](plugins/dsh-campus-api-fix-plugin/README.md)。它是一个普通 DSH bundle，安装后自动注册同源 Host 路由 `/dsh-campus-api-fix/status` 与 `/dsh-campus-api-fix/settings`，并通过 `plugins.bundle.settings` 只为自己的插件详情“设置”页提供状态与设置组件；不注册会话或输入区组件。

- **状态**：Host 只返回白名单字段；浏览器只在打开设置页时读取一次，之后仅在点击“刷新”时读取，不创建定时器或后台轮询；中英文跟随 DSH 语言。卡片无数据时提示先启动守护。
- **可编辑设置**：设置页可调整巡检间隔、失败重试间隔、探测超时、连续失败阈值、可靠性样本数/冷却、修复冷却与退避等 12 项守护参数。数值在浏览器和 Host 两端校验，Host 通过同目录临时文件原子替换（不支持时回退直接写入）保存到本地 `config.json`，只修改受管字段；正在运行的守护会在下一轮开始前热加载，不重置当前固定节点、可靠性与 hosts 状态，也不修改 DSH 自身设置。
- **边界**：这里设置的是本地守护的节奏和保护阈值，不改变 DSH 的重试保护参数，不提供任意配置编辑、命令执行、hosts 直接改写或 Wi-Fi/门户操作。插件不是守护进程，不替代 `Start-AutoFix.cmd`。
- **安全**：写接口只接受同源、JSON、白名单内的整数；拒绝跨源、未知键、越界值和不满足约束的组合。凭据、DSH 配置全文和系统路径不会进入响应或浏览器存储；Client 不依赖 CDN、外部字体或图片，不写 localStorage/Cookie。
- 开发和验收方式见[实现细节（中文）](plugins/dsh-campus-api-fix-plugin/docs/DETAIL.zh.md) / [English](plugins/dsh-campus-api-fix-plugin/docs/DETAIL.en.md)。

## 数据、回滚与边界

- 运行数据默认在 `%LOCALAPPDATA%\dsh-campus-api-fix\data`（`DSH_CAMPUS_API_FIX_DATA_DIR` 可重定向）。新目录不存在时自动沿用旧版 `%LOCALAPPDATA%\LinkSuture\data` 中的状态、配置与备份；旧 hosts 段标记可在首次接管时无损迁移。状态、备份、日志属于私密本机数据，不随发布包分发。
- `DSH-Campus-API-Fix.cmd rollback` 恢复原 hosts；守护正常退出（Ctrl+C）默认撤销自己管理的段。异常终止后先运行 `rollback`。
- 不能修复 DeepSeek 上游整体不可用，也不能迁移已经断开的请求；自动修复面向 Windows，不保证第三方服务连续性。
- 默认仅允许读取 API Key；账号令牌兼容探测默认关闭。完整边界见[安全](SECURITY.md)与[隐私](PRIVACY.md)。
- MIT 许可，可按许可证使用、修改与分发；不提供任何明示或默示担保。提交问题请勿附带真实凭据、未脱敏报告或私人日志。

## 仓库结构

```text
DSH Campus API Fix/
├─ src/                     核心：探测、DNS、可靠性、策略、hosts、报告
├─ plugins/dsh-campus-api-fix-plugin/  DSH 0.2.2 插件（Host、Web Client、设置、i18n、文档）
├─ tests/                   策略、恢复、隐私、设置、热加载与插件测试
├─ Start-AutoFix.cmd        管理员守护入口
└─ release/                 可选的本地产物目录（压缩包、校验和；不纳入版本控制）
```
