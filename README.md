# LinkSuture

**把时好时坏的校园网，接成一条看得懂的链路。**

LinkSuture 是一个面向 Windows 的本地网络排障与安全自愈工具：从网卡、无线信号、默认网关、认证门户一路查到 DNS 多答案与 API 节点真实健康度。它不靠“改个 IP 试试”，而是**先证明哪一段坏了，再只修能修的那一段**。诊断与报告全部在本机完成，零第三方运行时依赖。

> **非官方声明**：LinkSuture 是独立开源项目，与 DeepSeek、DeepSeek Harness（DSH）、Microsoft、Apple 及各学校/运营商均无关联，未获其授权、合作或背书。DeepSeek、DSH 等名称仅作兼容性说明；本项目不使用其 Logo 或官方标识。请仅用于你拥有或获授权管理的设备与网络，并遵守相关服务条款。

## 为什么需要它

同一个 `api.deepseek.com` 可能被 DNS 轮询到多个 IP，不同节点的健康状态并不一样；锁死一个 IP 又会在它失效时继续报错。另外，“请求返回 503”“只有这个应用报错”并不总是同一件事：

| 现象 | 真正要验证的环节 | LinkSuture 的做法 |
| --- | --- | --- |
| Wi-Fi 时断时续、网页打不开 | 无线信号、网卡、DHCP、默认网关 | 读取 Windows 原生网络状态；只对已保存 Wi-Fi 做有限重连；拿不到有效地址时可按配置续租 DHCP |
| 浏览器能认证，但应用仍报错 | 是否被校园网/热点门户拦截 | 对多个公开连通性地址做**无凭据** HTTP 探测，识别重定向/认证页；不代填、不绕过 |
| 有时成功、有时连不上某个域名 | DNS 轮询与不同 API 节点 | 系统 DNS 与公共 DNS 对照；对每个候选做**真实认证探测**，返回 503 等失败不会当成健康 |
| 确实只有某个节点坏 | 当前固定节点/系统 DNS 的坏答案 | 有健康备选时，才通过受管理的 hosts 段固定到健康节点；持续监测并自动切换 |
| 所有节点同时失败、网关与门户正常 | 共同上游或整段出口 | 不甩锅给单个 IP、不反复改 hosts；显示失败状态并建议稍后重试/换出口 |

**诚实边界**：它不能修复 DeepSeek 上游整体故障，不能迁移已经建立的长连接（修复主要惠及下一次新连接/重试），不会绕过 TLS、证书、认证或付费墙，也不保证任何服务的可用性。自动修复目前面向 Windows；Linux/macOS 可运行部分纯逻辑测试，但不是支持的运行环境。

## 亮点

- **图形化诊断简报**：hero 结论、五段链路、无线信号环、节点实测延迟条、DNS 多答案、修复动作时间线与针对性建议；支持窄屏、打印和“减少动态效果”。
- **真实健康胜过玄学**：只有带鉴权的 API 请求成功且响应内容符合预期，才计为 `健康`；仅 TCP/401/HTTP 200 假页面都不算。
- **克制的自动修复**：网关、门户或 DHCP 有问题时不误改 hosts；本地恢复有冷却、指数退避、每小时上限，并在动作后独立复测。
- **可回滚的 hosts**：只改自己带标记的段；首次接管前保存完整原文与哈希；其他程序后来新增的 hosts 行不会被回滚覆盖。
- **隐私优先的报告**：默认隐藏主机名、SSID、内网网关/地址、适配器统计、进程命令行与连接明细；报告不写入任何凭据值。
- **零第三方依赖**：运行时只用 Node.js 内置模块与仓库代码；界面只有原创内联 SVG/CSS，无外部字体、图片、遥测或 CDN。

## 环境与获取

- Windows 10/11；Node.js **20 或更新**（本项目在 Node 24.18.0 上完成完整测试）。
- 运行 `diagnose` 通常不需要管理员；修改 hosts、重连受限接口或重启网卡需要管理员。
- 源码运行无需 `npm install`。从 GitHub 下载源码压缩包或 `git clone` 后即可使用；GitHub 上的源码压缩包不含私有运行数据。

## 快速开始

在项目目录打开终端（PowerShell / Windows Terminal 均可）：

```powershell
# 1) 只读诊断：不改 hosts、不断网，生成图形化报告
.\LinkSuture.cmd diagnose

# 2) 先看它准备做什么（演练）
.\LinkSuture.cmd repair --dry-run

# 3) 确认有管理员权限时，单次检测并修复
.\LinkSuture.cmd repair

# 4) 持续守护（推荐用包装脚本，会请求管理员权限）
.\Start-AutoFix.cmd
```

也可以直接运行 `node src/cli.js diagnose` 等命令（`node` 需在 PATH 中）。

**报告位置**：最新图形报告在 `%LOCALAPPDATA%\LinkSuture\data\reports\latest.html`，JSON 在同目录 `latest.json`，历史归档为 `report-*.json`。运行 `.\Open-Report.cmd` 或 `.\LinkSuture.cmd report --open` 会用默认浏览器打开最新报告。这里不需要 `data/` 子目录，也不应把运行时数据放回源码目录。

## 命令

| 命令 | 作用 | 会改系统吗 |
| --- | --- | --- |
| `LinkSuture.cmd diagnose` | 一次性完整检测并生成报告 | 否 |
| `LinkSuture.cmd repair` | 单次检测，有证据时按策略修复 | 可能改 hosts；本地恢复受限 |
| `LinkSuture.cmd repair --dry-run` | 展示本轮修复计划 | 否 |
| `LinkSuture.cmd guard` | 持续守护，默认每 60 秒一次 | 可能，见上 |
| `LinkSuture.cmd guard --max-cycles 1 --dry-run` | 有限轮守护/演练 | 否 |
| `LinkSuture.cmd portal` | 只探测是否被门户拦截并显示脱敏入口 | 否，不自动打开浏览器 |
| `LinkSuture.cmd portal --open` | 核对显示的域名后，显式请求系统浏览器打开完整入口 | 只调用默认浏览器 |
| `LinkSuture.cmd status` | 查看固定节点、hosts 接管情况、最近报告 | 否 |
| `LinkSuture.cmd rollback` | 恢复首次接管/写入前的 hosts 原文并刷新 DNS | 是（需管理员） |
| `LinkSuture.cmd report --open` | 打开最新 HTML 报告 | 否 |
| `LinkSuture.cmd version` | 显示版本 | 否 |

常用选项：`--config <私有JSON文件>`、`--auth api-key|auto|none`、`--interval <秒>`（最小 10）、`--timeout <毫秒>`（最小 200）、`--aggressive`（允许在已重连仍无效时尝试重启网卡）、`--json`、`--no-color`、`--quiet`、`--dry-run`、`--help`。`--auth account-message` 属高风险兼容选项，不能单独启用，见下文。

Windows 包装脚本：`Start-AutoFix.cmd` 启动守护并请求管理员权限；`Repair-Once.cmd` 单次修复；`Rollback.cmd` 恢复 hosts；`Open-Report.cmd` 打开报告。`Start-AutoFix.cmd` 会一直保持窗口运行；Ctrl+C 或正常退出时守护按配置恢复 hosts，直接强制结束进程/关机可能留下映射，需要时手动 `rollback`。

## 诊断逻辑

### 1. 本地链路与门户

读取物理网卡、Wi-Fi 状态/信号/速率、路由、IPv4、默认网关，并做少量网关 ping。ICMP 可能被网络过滤，所以不会只因为 ping 失败就判断断网。对配置的无凭据 HTTP 探针检查重定向、认证页与预期内容。检测到交互式门户时建议先登录；程序不自动打开重定向页面，唯恐不可信 Wi-Fi 用任意链接进行钓鱼。`portal --open` 仅在用户显式确认后打开完整地址；查询参数/会话标识只留在内存，不写日志或报告。

### 2. DNS 多答案

通过 Windows 原生查询（绕过 hosts，反映 DNS 轮询）和公共 DNS 收集 A 记录，同时把旧脚本/本工具已有的映射纳入候选，并维护有限的候选池。

### 3. 真实鉴权健康探测

- 首选 `GET /v1/models`：使用 API Key、固定候选 IP 同时用 `api.deepseek.com` 做 SNI/证书主机名校验，不跟随重定向。返回真正的 models 列表才算成功，正常情况下不消耗生成 token。
- 若 API Key 线路返回 404，才回退到最小消息接口；其他错误直接按失败/异常处理。
- **默认不读取或使用 DSH 账号令牌**。只有私有配置显式开启才可能走私有兼容消息接口，详见“凭据与兼容模式”。
- 对每个候选，只有 HTTP 200 且响应结构正确才是 `healthy`；500/502/503/504/429 记为 `degraded`。401/403 是 `auth_error`，无法证明节点可服务。没有凭据时默认仅作入口探测 `unverified`，不会自动修复。

### 4. 决策与自愈

纯规则决策在 `src/policy.js`：没有真实健康结论时不改路由；当前固定节点连续失败达阈值且有健康备选时切换；系统 DNS 答案含连续失败节点且存在健康候选时切到最佳健康候选。可选 `repair.proactivePin=true` 主动固定；默认关闭。

本地恢复只在链路明确异常时进行，默认允许重连上次成功的 Wi-Fi、允许续租 DHCP，默认**不**自动重启网卡；`--aggressive` 才临时允许。恢复动作受冷却、指数退避、每小时次数限制，之后独立重新采集并验证。`restoreOnCleanExit` 默认 `true`：守护正常退出（Ctrl+C、终止信号或达到 `--max-cycles`）都会尝试恢复接管前 hosts；只有强制结束进程或断电时才可能来不及恢复，需要时手动 `rollback`。`--dry-run` 从未写入，因此退出也不改动 hosts。

## 配置

公共默认值在 [config.json](config.json)。用户的私有覆盖放在 `%LOCALAPPDATA%\LinkSuture\data\config.json`（或 `--config` 指向的文件），与默认深度合并。**不要把私有覆盖文件提交到公开仓库。**

| 配置项 | 默认 | 说明 |
| --- | --- | --- |
| `intervalSec` | 60 | 守护检测间隔，最小 10 秒 |
| `probeTimeoutMs` | 8000 | 单节点探测超时 |
| `failureThreshold` | 2 | 连续失败多少次才把节点判定为坏/触发切换 |
| `dns.resolvers` | AliDNS/DNSPod/114DNS | 公共 DNS 候选来源；系统 DNS 始终查询 |
| `candidates.seed` / `.max` | 少量已知 IP / 14 | 补充候选和上限；从 DNS 得到的新健康节点可被纳入 |
| `portal.enabled` / `.probes` | true / NCSI、Apple Captive | 可选的无凭据连通性探针 |
| `repair.auto` | true | `guard` 是否自动执行修复 |
| `repair.manageHosts` | true | 允许写受管理的 hosts 段 |
| `repair.adoptLegacyBlock` | true | 允许接管旧 deepseek-auto-fix 静态段 |
| `repair.proactivePin` | false | 都健康时也主动固定最佳节点 |
| `repair.allowWifiReconnect` | true | 仅重连已保存 Wi-Fi 配置名 |
| `repair.allowDhcpRenew` | true | APIPA/续租异常时尝试续租 |
| `repair.allowAdapterRestart` | false | 重启网卡；`--aggressive` 可临时开启 |
| `repair.restoreOnCleanExit` | true | 守护正常退出时恢复接管前 hosts |
| `repair.actionCooldownSec` / `.backoffMaxSec` / `.maxRecoveryAttemptsPerHour` | 180 / 1800 / 6 | 本地恢复退避与预算 |
| `repair.postActionCheckSec` | 8 | 本地恢复后等待多久独立复测 |
| `credentials.mode` | auto | `auto`/`api-key` 用 API Key；`none` 仅入口检查；`account-message` 需显式风险确认 |
| `credentials.dshCredentialsPath` | `%USERPROFILE%\.dsh\.credentials.yaml` | 只读取其中已知纯量键；不执行 YAML、不导出文件 |
| `credentials.allowAccountTokenProbe` | **false** | 私有兼容接口的总开关；默认永远不用账号令牌 |
| `privacy.includeHostname` | false | 是否关闭报告脱敏（默认关闭，建议保持） |
| `reports.keep` | 20 | 本地归档保留份数 |

环境变量：`LINKSUTURE_DATA_DIR` 重定向运行数据；`LINKSUTURE_USER_CONFIG` 指定私有用户配置；`LINKSUTURE_HOSTS_FILE` 可用于测试/受控环境指定 hosts 文件（不要用它破坏真实网络配置）；`LINKSUTURE_DSH_CREDENTIALS` 指定凭据库；`DEEPSEEK_API_KEY` 优先作为 API Key 来源。

## 凭据与兼容模式

- API Key 来自环境变量 `DEEPSEEK_API_KEY` 或 DSH 凭据库中的 `DEEPSEEK_API_KEY`（仅 `auto`/`api-key` 模式）。程序只读取并保存在内存中；不打印完整请求头，不写报告/日志/状态。示例只写 `%USERPROFILE%\.dsh\.credentials.yaml`，真实仓库不应包含任何凭据文件。
- **账号令牌默认禁用。** 即便凭据库里有 `deepseek-account-platform/default` 的 `token`，`auto` 且 `allowAccountTokenProbe=false` 时也不会使用。该兼容路径请求 DSH 的私有 `/anthropic/v1/messages` 并带 `x-dsh-auth-token`，属于未公开接口，可能随上游变化、违反条款或影响账号，非必要不建议使用。
- 如果确有诊断需要并理解上述风险，只能在**私有配置**中同时设置 `credentials.allowAccountTokenProbe=true` 与 `credentials.mode="account-message"`（或 auto + allow）。只写 `--auth account-message` 或 `--auth account` 而不在私有配置启用总开关会被拒绝；CLI 选项不能绕过。兼容所需的 `accountClientPlatform`/`accountClientVersion` 由用户自行配置，默认是一般性 `unknown`，不会伪装某个官方版本。
- 任何凭据探测目标都必须是 `api.deepseek.com`。CLI 覆盖后会重新校验；凭据加载和探测函数也各自再做一次白名单检查。自定义 `targetHost` 只允许 `credentials.mode=none` 的入口可达性检查。

## 修复动作与回滚

- `pin_hosts`：仅当策略判定存在坏节点且已有真实健康备选/需要接管旧段时执行。写入前保存 `hosts-original-*.bak` 与哈希，替换旧静态段；写入后重新读 hosts 验证目标 IP 确实存在。刷新 DNS 缓存不会迁移已建立的 TCP 连接。日志/报告默认隐藏备份绝对路径。
- `reconnect_wifi` / `renew_dhcp` / `restart_adapter`：受策略与预算控制。重连只用程序中上次正常网络对应的已保存配置名/接口别名；不随意连接陌生 SSID。`restart_adapter` 默认禁用，显式 `--aggressive` 才可能用。
- `open_portal`：自动修复引擎不自动打开不可信链接。用户用 `portal --open` 显式确认。
- `rollback`：如果备份后其他程序也改过 hosts，仅移除 LinkSuture 自己的段并保留第三方新增内容；如果没有外部改动，逐字节恢复基线原文。若状态丢失但仍有受管理段，会仅移除该段并提示没有完整原始备份。回滚后刷新 DNS。

## 测试与项目结构

```powershell
npm test
# 等价于显式运行：
node --test tests/hosts-engine.test.js tests/policy.test.js tests/hardening.test.js
node --test tests
```

- `src/system.js`：Windows 原生只读采集与受限恢复命令；冲突观察只保留 PID/名称/匹配类型，不保留完整命令行。
- `src/portal.js`：门户分类、无凭据 HTTP 探测、URL 脱敏与显式打开用的内存 URL。
- `src/dns.js` / `src/probe.js` / `src/policy.js`：DNS 候选、真实鉴权探测、纯策略决策。
- `src/report.js`：默认脱敏、HTML/JSON 保存与中文终端输出。
- `tests/`：hosts 安全、策略分支以及门户、退避、凭据白名单、隐私、CLI 校验等强化测试。CI 在 Windows + Node 20/22 上运行（见 `.github/workflows/test.yml`）。
- 本地运行数据不会进入仓库（见 `.gitignore`）；公开仓库不包含真实报告、备份、截图或凭据。

## 安全、隐私与开源说明

- 本工具不能保证绝对安全或适用性；使用前先读 [SECURITY.md](SECURITY.md) 与 [PRIVACY.md](PRIVACY.md)。运行时数据包含本机配置，公开分享前请去除；公开版测试只用合成数据。
- 许可证：[MIT](LICENSE)。可自由使用、修改、分发，须保留版权和许可声明；不提供担保。项目在开发中使用了 AI 辅助编写，因此不声称“100% 无 AI 生成”或保证全球唯一/不侵权；发布者应自行复核代码、做目标市场商标检索并保存人工审查/测试记录。`LinkSuture` 只是当前选定的自有名称，未做正式商标注册检索，不保证可注册。
- 第三方服务：Microsoft NCSI、Apple Captive 仅作为默认连通性探测地址；AliDNS/DNSPod/114DNS 是公共 DNS。它们的名称/服务归各自权利人，本项目不打包其代码或素材。可在配置中关闭/调整门户探针。凭据探测明确不是官方 API 文档承诺的第三方诊断接口，兼容性可能变化。
- 项目没有服务器端遥测；唯一外发的是你主动运行诊断时的 DNS/HTTP/API 探测请求。详见 [PRIVACY.md](PRIVACY.md)。

## 卸载与清理

1. 退出所有 `LinkSuture.cmd guard` / `Start-AutoFix.cmd` 窗口；需要恢复原 hosts 时在管理员终端运行 `.\LinkSuture.cmd rollback`。
2. 删除解压出来的源码目录。
3. 删除 `%LOCALAPPDATA%\LinkSuture`（这会删除报告、日志、状态与备份；确认不需要回滚后再删）。旧版 `%LOCALAPPDATA%\NetRescue` 数据与旧任务在确认迁移/回滚后同样可删除；新脚本不会重新安装旧任务。

## 从旧脚本迁移

旧 `deepseek-campus-fix` 通过静态 hosts 将两个 IP 永久映射到 `api.deepseek.com`，只检查 TCP，节点变化后可能反复失效。LinkSuture 不调用也不依赖旧脚本；检测到遗留 `deepseek-auto-fix` 段且旧脚本进程仍在运行时，为避免争抢会暂缓改写。请先退出旧守护，再运行 `.\LinkSuture.cmd repair --dry-run` 查看接管计划；确认后 `repair` 会先完整备份再迁移。想回到旧状态可随时 `rollback`（但旧脚本可能重新写回它自己的段，需要一并停用/移除）。

若此前运行过未发布的实验版 NetRescue，升级前请先退出旧守护。新版本会把带有 `DSH-NetRescue` 标记的段视为自己的旧段并替换，不会再叠加第二条映射；首次运行请先 `--dry-run`，确认计划引用的是实际生效的 hosts 段。
