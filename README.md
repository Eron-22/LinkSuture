# LinkSuture

[English](README.en.md) · [插件说明](plugins/linksuture-dsh/README.md) · [实现细节](plugins/linksuture-dsh/docs/DETAIL.zh.md) · [安全](SECURITY.md) · [隐私](PRIVACY.md) · [更新记录](CHANGELOG.md)

**版本 0.1.1** · MIT · Windows 10/11 · Node.js 20+ · 零第三方运行时依赖

LinkSuture 是一个本地网络排障与可回滚自愈工具：区分无线/DHCP 问题、认证门户、DNS 选到坏节点、单节点故障和共同上游故障；只在证据充分时修改自己管理的 hosts 段。它附带一个 **DeepSeek Harness（DSH）只读状态插件**。

> 非官方项目，与 DeepSeek、DSH、Microsoft、Apple、学校或运营商无关联，未获授权、合作或背书。名称仅用于说明兼容性；本项目不使用其 Logo。仅用于你拥有或获授权的设备与网络。

## 0.1 做了什么

| 模块 | 当前行为 |
| --- | --- |
| 巡检节奏 | 健康时每 **30 秒**一轮；失败或修复失败后 **15 秒**复测；恢复健康后回到 30 秒 |
| 节点可靠性 | 每轮观测进入 EWMA 评分：成功 α=0.25、失败 α=0.30；至少 3 个样本且评分 ≥0.70 才是 `reliable`，<0.50 为 `unreliable`，其余为观察中 |
| 防抖 | 连续失败先观察；不主动固定观察中或不可靠节点；备选必须健康、非冷却、达到可靠线，并比当前固定节点高至少 0.08 才切换；失败节点冷却 180 秒；无可靠备选就留在原地 |
| 真实探测 | 只用本机已有 DeepSeek 凭据向 `api.deepseek.com` 发正常 TLS 请求，以真实鉴权结果判断；401、假 200、TCP 可达和超时不算健康。凭据值不写日志、状态或报告 |
| DSH 保护 | 对内置两个 DeepSeek 模型提供方延长有界重试：`normal` 模式，最多 **60** 次、退避上限 **180 秒**、流空闲超时 **15 分钟**；不再因短暂抖动很快停止，也不无限重试 |
| DSH 插件 | `linksuture-dsh@0.1.1` 只在 **DSH 插件管理 → LinkSuture 插件详情 → 设置** 显示本地状态卡，不出现在对话界面：守护新鲜度、固定节点及评分、下一轮节奏、可靠性统计、DSH 参数、可展开节点明细；仅同源只读，不提供写操作、不读凭据 |
| 报告与发布 | HTML/JSON 报告脱敏、最多保留 20 份；根项目与插件均可独立打包，发布物含校验和 |

## 快速开始

```powershell
# 只读诊断（不写 hosts；运行与测试均无需安装第三方依赖）
.\LinkSuture.cmd diagnose

# 先预览恢复计划，再启动持续守护（修改 hosts 需要管理员）
.\LinkSuture.cmd repair --dry-run
.\Start-AutoFix.cmd

# 需要时撤销 LinkSuture 管理的 hosts 段
.\LinkSuture.cmd rollback
```

- 也可用 Node 直接运行：`node src/cli.js guard --max-cycles 1`；完整选项见 `node src/cli.js --help`。
- `Start-AutoFix.cmd` 会打开管理员窗口；请保持窗口运行。旧静态脚本 `deepseek-fix.py` 若仍在运行，先退出，避免两个程序争写 hosts。
- 修改前自动保存原文；只操作带标记的 hosts 段，保留无关行和其他程序后续修改。无法确认证据或写入失败时不当作成功。
- 不关闭安全软件、不绕过证书/认证/付费墙、不代填门户密码；`portal --open` 是显式动作，且只打开经过校验的门户入口。

## DSH 插件

插件位于 [`plugins/linksuture-dsh`](plugins/linksuture-dsh)，安装方法、预览步骤和中英说明见[插件 README](plugins/linksuture-dsh/README.md)。它是一个普通 DSH bundle，安装后自动注册 Host 路由 `GET /linksuture/status`，并通过 `plugins.bundle.settings` 只为自己的插件详情“设置”页提供状态卡；不注册会话或输入区组件。

- Host 仅返回白名单字段，不接受写入；同源认证由 DSH 自带。
- Client 不依赖 CDN、外部字体或图片，不写 localStorage/Cookie；每 10 秒刷新一次，中英文跟随 DSH 语言。
- 卡片无数据时提示先启动守护；这是状态展示，不替代 `Start-AutoFix.cmd`。
- 开发和验收方式见[实现细节（中文）](plugins/linksuture-dsh/docs/DETAIL.zh.md) / [English](plugins/linksuture-dsh/docs/DETAIL.en.md)。

## 数据、回滚与边界

- 运行数据默认在 `%LOCALAPPDATA%\LinkSuture\data`（`LINKSUTURE_DATA_DIR` 可重定向）；其中状态、备份、日志属于私密本机数据，不随发布包分发。
- `LinkSuture.cmd rollback` 恢复原 hosts；守护正常退出（Ctrl+C）默认撤销自己管理的段。异常终止后先运行 `rollback`。
- 不能修复 DeepSeek 上游整体不可用，也不能迁移已经断开的请求；自动修复面向 Windows，不保证第三方服务连续性。
- 默认仅允许读取 API Key；账号令牌兼容探测默认关闭。完整边界见[安全](SECURITY.md)与[隐私](PRIVACY.md)。
- MIT 许可，可按许可证使用、修改与分发；不提供任何明示或默示担保。提交问题请勿附带真实凭据、未脱敏报告或私人日志。

## 仓库结构

```text
LinkSuture/
├─ src/                     核心：探测、DNS、可靠性、策略、hosts、报告
├─ plugins/linksuture-dsh/  DSH 0.1.1 插件（Host、Web Client、i18n、文档）
├─ tests/                   策略、恢复、隐私、界面绑定与插件测试
├─ Start-AutoFix.cmd        管理员守护入口
└─ release/                 可选的本地产物目录（压缩包、校验和；不纳入版本控制）
```
