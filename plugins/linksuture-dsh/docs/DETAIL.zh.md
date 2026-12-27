# LinkSuture 0.1.1 实现说明

[插件说明](../README.md) · [English](DETAIL.en.md) · [项目主页](../../../README.md)

## 目的与边界

给 DSH 用户一个“当前网络保护是否在工作”的窗口，不把复杂的运维操作塞进聊天界面。**guard 负责测量与修复；插件只读展示。** 没有数据时插件仍可用，并提示启动守护。

## 组成

| 部分 | 位置 | 职责 |
| --- | --- | --- |
| 核心守护 | `src/reliability.js`、`src/engine.js`、`src/policy.js` | 30s/15s 节奏、EWMA 评级、冷却、切换裕量、报告与 hosts 恢复 |
| Host 半 | `plugins/linksuture-dsh/index.js` | 读取运行数据与 DSH profile 白名单字段，注册只读同源路由 |
| Web 半 | `plugins/linksuture-dsh/client.js`、`locale/*.json` | 插件详情设置页状态卡、自动/手动刷新、中英文、可访问的状态标识 |
| 清单 | `plugins/linksuture-dsh/package.json`、`cordis.patch.yml` | 声明 DSH bundle 与 Web client 注入；由 DSH 安装管理 |

## 调度与防抖

1. 每轮完成后按真实鉴权结果更新每个候选节点的 EWMA：`score = score + α × (outcome − score)`；成功 α=0.25、失败 α=0.30。初值 0.5，至少 3 个样本后评分 ≥0.70 为 `reliable`，评分 <0.50 为 `unreliable`，其余为 `watching`。成功/失败计数与连续失败另存，便于显示和诊断。
2. 报告结论为健康时下一轮 `intervalSec=30`；失败、恢复失败或需要再次验证时用 `retrySec=15`。失败节点进入 `avoidUntil`，冷却 180 秒；冷却中的节点不作为切换目标。
3. 自动切换只提升到**健康、非冷却、可靠**的候选；候选评分须至少高于当前固定评分 0.08。没有这样的候选就保持当前节点，不主动固定 `watching` 或 `unreliable` 节点。因此不会在两条时好时坏的线路之间来回摆动。
4. 节点探测失败、网关故障或共同上游失败时不会伪装成健康，也不会为“让报告好看”而改 hosts。

## 插件数据流

```text
本地状态/报告 ─┐
                ├─ Host buildSnapshot() ── 白名单 JSON ── GET /linksuture/status ── Web 设置页状态卡
DSH profile ───┘                                                               （同源，10 秒刷新）
```

- 路由：`GET` 与 `HEAD` 成功；其他方法 405 且 `Allow: GET, HEAD`；响应 `no-store`、`nosniff`。同源认证由 DSH `webServer` 提供，不新增匿名网络监听。
- `buildSnapshot` 明确挑选输出字段：版本、抓取时间、调度、守护存活/报告年龄、当前固定节点/结论/运行次数、最近报告摘要、候选节点的 IP/等级/评分/样本数/成功失败计数/冷却、汇总、DSH 两个内置提供方的 retryPolicy 白名单字段与 `streamIdleTimeoutMs`。
- `readDshProtection(profileDir)` 只匹配顶层 `llm-deepseek` 和 `llm-deepseek-account`；`retryPolicy` 字段必须位于该子块内。不返回模型配置全文、环境变量、密钥或凭据。
- 守护 `guard.lock` 的 PID 存在且最近报告年龄不超过 95 秒才算 `fresh`；否则界面显示“已停止/数据过期/旧版守护”。旧版状态没有可靠性样本时降级为观察中，不伪造可靠评分。
- Web 端由 `__ModuleLoader__` 注册 `linksuture` 文案命名空间，只向 `plugins.bundle.settings` 注册一个状态卡组件。组件核对 `subject.kind === 'bundle'` 且 `subject.pkg.name === 'linksuture-dsh'`，其他插件包返回空；不向 `conversation.composer.dock` 或任何会话槽位注册。Web 客户端声明 `@deepseek-ai/dsh-client-ui-plugin-manager` 依赖。只用 `React.createElement` 和内联样式，无构建步骤、无 CDN、无本地存储。中文和英文词条与 Host 返回字段一一对应。

## 在 DSH 中运行

- 安装：DSH → Plugins → Add plugin → 选择 `plugins/linksuture-dsh`；或使用发布包中的 `linksuture-dsh-0.1.1.tgz`。不要手改 profile 的 `package.json` 或安装清单；DSH 的 bundle 机制负责解析、启用与重载。已运行的 DSH 会在插件安装或本地代码变更后重载/提示刷新。
- 预览前启动：`.\Start-AutoFix.cmd`。卡片数据不新鲜时先看守护窗口是否仍在运行，再看报告时间。插件不负责拉起守护进程。
- 兼容性：DSH `0.4.0-rc.1`（Web desktop），Node ≥20。卡片是只读诊断，不提供按钮去写 hosts、重连 Wi-Fi 或修改重试次数。

## DSH 保护参数

对 `llm-deepseek` 与 `llm-deepseek-account` 两个现有提供方，把其 `config` 中的有界重试设为：`mode: normal`、`maxRetries: 60`、`backoff.maxDelayMs: 180000`、`streamIdleTimeoutMs: 900000`；保留原 `initialDelayMs: 2000` 与 `jitterRatio: 0.2`。`normal` 仍会到上限后停止；这是“更长处置/重试”，不是无限循环。修改真实 profile 前先备份工作区副本；插件只读显示生效值。

## 验证与发布

- `npm test`：44 项。覆盖 30/15 调度、EWMA 收敛与阈值、冷却/切换裕量、报告脱敏、Host 路由方法/同源数据处理、设置页槽位与 subject 过滤、双语文案完整性和危险存储 API 检查。
- 实际预览：在正在运行的 DSH 中安装并加载插件，确认对话区没有 LinkSuture 输入区卡片，打开插件管理中的 LinkSuture 详情“设置”页可以看到实时状态卡并展开节点；再核对 Host JSON 不包含凭据字段。截图属于发布留档，不代替真实运行验证。
- 根项目发布包含 CLI、DSH 插件目录与中英文文档；插件命名空间包单独运行 `npm pack`。两者版本均为 `0.1.1`，发布资产附 SHA-256。
- 许可证 MIT；非官方、无担保。只读不等于无权限：仅在自有或获授权设备上使用，提交问题时先给报告脱敏。
