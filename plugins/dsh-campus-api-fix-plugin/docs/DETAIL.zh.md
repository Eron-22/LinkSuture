# DSH Campus API Fix 0.2.3 — 实现说明

[插件说明](../README.md) · [English](DETAIL.en.md) · [项目主页](../../../README.md)

## 目的与边界

给 DSH 用户一个“当前网络保护是否在工作”的窗口，并把最常用的守护节奏、超时和冷却阈值放回它旁边。**guard 负责测量与修复；插件显示状态并安全地更新 guard 的用户配置。** 没有数据时插件仍可用，并提示启动守护。

## 组成

| 部分 | 位置 | 职责 |
| --- | --- | --- |
| 核心守护 | `src/reliability.js`、`src/engine.js`、`src/policy.js` | 30s/15s 默认节奏、EWMA 评级、冷却、切换裕量、报告与 hosts 恢复 |
| 设置模型 | `plugins/dsh-campus-api-fix-plugin/settings.cjs` | 字段元数据、默认值、白名单校验、用户 `config.json` 原子保存/重置、旧数据目录兼容 |
| Host 半 | `plugins/dsh-campus-api-fix-plugin/index.js` | 读取运行数据与 DSH profile 白名单字段；注册同源状态/设置路由 |
| Web 半 | `plugins/dsh-campus-api-fix-plugin/client.js`、`locale/*.json` | 插件详情设置页状态卡、设置表单、保存/恢复默认、中英文、可访问状态标识 |
| 清单 | `plugins/dsh-campus-api-fix-plugin/package.json`、`cordis.patch.yml` | 声明 DSH bundle 与 Web client 注入；由 DSH 安装管理 |

## 调度与防抖

1. 每轮完成后按真实鉴权结果更新每个候选节点的 EWMA：`score = score + α × (outcome − score)`；成功 α=0.25、失败 α=0.30。初值 0.5，至少 `reliability.minSamples`（默认 3）个样本后评分 ≥0.70 为 `reliable`，评分 <0.50 为 `unreliable`，其余为 `watching`。成功/失败计数与连续失败另存，便于显示和诊断。
2. 报告结论为健康时下一轮 `intervalSec`（默认 30 秒）；失败、恢复失败或需要再次验证时用 `retrySec`（默认 15 秒）。失败节点进入 `avoidUntil`，冷却 `reliability.cooldownSec`（默认 180 秒）；冷却中的节点不作为切换目标。
3. 自动切换只提升到**健康、非冷却、可靠**的候选；候选评分须至少高于当前固定评分 0.08。没有这样的候选就保持当前节点，不主动固定 `watching` 或 `unreliable` 节点。因此不会在两条时好时坏的线路之间来回摆动。
4. 节点探测失败、网关故障或共同上游失败时不会伪装成健康，也不会为“让报告好看”而改 hosts。

## 守护设置模型与热加载

- **范围**：12 个整数键，分为巡检（`intervalSec`、`retrySec`、`probeTimeoutMs`、`dns.queryTimeoutMs`、`portal.timeoutMs`、`failureThreshold`）、可靠性（`reliability.minSamples`、`reliability.cooldownSec`）、修复（`repair.actionCooldownSec`、`repair.backoffMaxSec`、`repair.postActionCheckSec`、`repair.maxRecoveryAttemptsPerHour`）。每项有默认值、上下界；`repair.backoffMaxSec` 不得小于 `repair.actionCooldownSec`。
- **写入**：默认写 `%LOCALAPPDATA%\dsh-campus-api-fix\data\config.json`（`DSH_CAMPUS_API_FIX_DATA_DIR` 或 `USER_CONFIG` 可重定向）。保存前重新读取现有 JSON，只覆盖/加入受管字段，保留凭据字段、自定义设置及未知字段；默认值不冗余落盘。使用同目录临时文件与原子重命名，并在失败时清理临时文件；若原子替换不可用则回退直接写入。写入失败不改动原文件。损坏的 JSON 不会被覆盖，返回 `CONFIG_UNREADABLE`，需手动修复或移走。
- **读取/迁移**：新数据目录不存在而旧 `%LOCALAPPDATA%\LinkSuture\data`（或对应重定向）存在时沿用旧目录；旧配置缺省键用默认值补全显示。
- **恢复默认**：只删除已写入的受管键；同级凭据、自定义设置和其他字段保留；损坏 JSON 同样拒绝重置。
- **应用**：`engine.js` 每轮开始读取有效配置，与本轮已有快照合并（只覆盖受管键），下一轮按新 `intervalSec` / `retrySec` 排程；不改固定节点、可靠性统计、hosts 接管基线或恢复计数。实际守护进程下一轮即生效，无需重启。

## 插件数据流

```text
本地状态/报告 ───────────────┐
                              ├─ Host buildSnapshot() ── 白名单 JSON ── GET /dsh-campus-api-fix/status ── Web 设置页状态卡
DSH profile（只读白名单）───┘                                                               （同源，打开时读取一次 + 手动刷新）
本地 config.json ─────────── GET /dsh-campus-api-fix/settings ── 表单当前值/默认值
本地 config.json ─────────── POST /dsh-campus-api-fix/settings（保存）/ reset（恢复默认）── 校验后原子写入 ── guard 下一轮热加载
```

- 状态路由：`GET` 与 `HEAD` 成功；其他方法 405 且 `Allow: GET, HEAD`；响应 `no-store`、`nosniff`。同源认证由 DSH `webServer` 提供，不新增匿名网络监听。
- 设置读取：`GET /dsh-campus-api-fix/settings` 返回白名单字段的当前值、默认值/范围（如 Host 实现提供）和有效性；文件损坏时明确报错，不伪造默认值覆盖。
- 设置写入：`POST /dsh-campus-api-fix/settings` 只接受同源、JSON 对象、受管整数键；`POST /dsh-campus-api-fix/settings/reset` 只重置受管键。拒绝跨源、非 JSON、数组、未知键、非整数、越界、退避小于冷却、过大请求体；错误响应不回传系统路径。其他方法 405；`/status` 不提供写入。
- `buildSnapshot` 明确挑选输出字段：版本、抓取时间、调度、守护存活/报告年龄、当前固定节点/结论/运行次数、最近报告摘要、候选节点的 IP/等级/评分/样本数/成功失败计数/冷却、汇总、DSH 两个内置提供方的 retryPolicy 白名单字段与 `streamIdleTimeoutMs`。
- `readDshProtection(profileDir)` 只匹配顶层 `llm-deepseek` 和 `llm-deepseek-account`；`retryPolicy` 字段必须位于该子块内。不返回模型配置全文、环境变量、密钥或凭据。
- 守护 `guard.lock` 的 PID 存在且最近报告年龄不超过 95 秒才算 `fresh`；否则界面显示“已停止/数据过期/旧版守护”。旧版状态没有可靠性样本时降级为观察中，不伪造可靠评分。
- Web 端由 `__ModuleLoader__` 注册 `dsh-campus-api-fix` 文案命名空间，只向 `plugins.bundle.settings` 注册一个状态+设置组件。组件核对 `subject.kind === 'bundle'` 且 `subject.pkg.name === 'dsh-campus-api-fix-plugin'`，其他插件包返回空；不向 `conversation.composer.dock` 或任何会话槽位注册。Web 客户端声明 `@deepseek-ai/dsh-client-ui-plugin-manager` 依赖。只用 `React.createElement` 和内联样式，无构建步骤、无 CDN、无 localStorage/Cookie。状态只在组件挂载时读取一次，并仅在用户明确点击“刷新”时重新读取；不使用 `setInterval`、`setTimeout`、`requestAnimationFrame` 或后台流。中文和英文词条与 Host 字段一一对应。

## 在 DSH 中运行

- 安装：DSH → Plugins → Add plugin → 选择 `plugins/dsh-campus-api-fix-plugin`；或使用发布包中的 `dsh-campus-api-fix-plugin-0.2.3.tgz`。不要手改 profile 的 `package.json` 或安装清单；DSH 的 bundle 机制负责解析、启用与重载。已运行的 DSH 会在插件安装或本地代码变更后重载/提示刷新。
- 自动启动：`index.js` 的 `apply(ctx, config)` 默认调用 `autostart.ensureGuard({ dataDir })`，仅使用随包的 `guard/src/cli.js guard --quiet`（`sync-guard.cjs` 在 `prepack` 时从根 `src/`、`config.json` 同步）。存活 PID 锁直接复用，过期锁不阻止启动；Node 依次查显式路径、PATH、DSH 桌面自带运行时；spawn 错误只记警告，不拖垮 DSH 启动。守护是分离的后台进程，关闭 DSH 后不保证继续存在，下次打开 DSH 会再次自动拉起。`Start-AutoFix.cmd` 保留用于独立运行或需要管理员权限的修复场景。不要同时运行两个版本的守护。
- 兼容性：DSH `0.4.0-rc.2`（Web desktop），Node ≥20。表单不提供按钮去写 hosts、重连 Wi-Fi、修改 DSH 重试保护、运行命令或编辑任意配置。
- 更新旧版 `linksuture-dsh`：先在 DSH 插件管理中停用/移除旧包，再安装 `dsh-campus-api-fix-plugin@0.2.3`；旧版守护输出的状态文件格式仍被读取，新 guard 首次写入时接管旧 hosts 标记。

## DSH 保护参数

对 `llm-deepseek` 与 `llm-deepseek-account` 两个现有提供方，把其 `config` 中的有界重试设为：`mode: normal`、`maxRetries: 60`、`backoff.maxDelayMs: 180000`、`streamIdleTimeoutMs: 900000`；保留原 `initialDelayMs: 2000` 与 `jitterRatio: 0.2`。`normal` 仍会到上限后停止；这是“更长处置/重试”，不是无限循环。修改真实 profile 前先备份工作区副本；插件的“DSH 模型保护”行只读显示生效值，不在表单内修改。

## 验证与发布

- `npm test`：63 项。覆盖 30/15 调度、EWMA 收敛与阈值、冷却/切换裕量、报告脱敏、Host 状态与设置路由方法/同源校验/错误处理、设置元数据与范围、原子保存/重置、迁移、损坏 JSON、真实子进程热加载、设置页槽位与 subject 过滤、双语文案完整性、危险存储 API 与禁止客户端定时器的静态检查，以及随包 guard 与根源码逐字节同步、Node 路径解析、存活 PID 复用、过期 PID 锁启动、spawn 失败降级、插件默认挂载拉起守护和 hosts 临时文件失败时的直接写入回退。
- 实际预览：在正在运行的 DSH 中安装并加载插件，确认对话区没有 DSH Campus API Fix 输入区卡片，打开插件管理中的 DSH Campus API Fix 详情“设置”页可以看到实时状态卡、展开节点与设置表单；核对状态 JSON 不含凭据。截图属于发布留档，不代替真实运行验证。
- 根项目发布包含 CLI、DSH 插件目录与中英文文档；插件命名空间包单独运行 `npm pack`（自动执行 `prepack` 同步 `guard/`）。两者版本均为 `0.2.3`，发布资产附 SHA-256。
- 许可证 MIT；非官方、无担保。只读不等于无权限：仅在自有或获授权设备上使用，提交问题时先给报告脱敏。
