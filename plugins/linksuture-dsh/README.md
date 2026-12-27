# linksuture-dsh 0.1.1

[中文](#中文) · [English](#english) · [Root README](../../README.md) · [细节 / Details](docs/DETAIL.zh.md)

## 中文

在 DeepSeek Harness（DSH）的 **插件管理 → LinkSuture 插件详情 → 设置** 中显示一张 **LinkSuture 网络状态卡**。它不挂载到会话或输入区；只读本机状态，不代替后台守护进程。

### 安装与预览

- **图形界面**：DSH → Plugins（插件）→ Add plugin（添加插件）→ 选择本地目录 `plugins/linksuture-dsh`。安装会在当前 profile 生效，所有会话共享。
- **发布包**：在 Release 资产中解压后，选择其中的 `.tgz` 或解压目录安装；插件本身不依赖 LinkSuture 主程序即可显示“未启动”状态。
- **看效果**：先运行 `Start-AutoFix.cmd` 并保持窗口开启；安装后按提示重启或刷新 DSH。打开左侧“插件”，找到并打开 `linksuture-dsh`，在“设置”标签页查看 LinkSuture 状态卡；对话区和输入区不应出现该卡片。若没有，先确认插件已启用、页面已重载。
- **卸载**：在 DSH 插件管理中停用或移除 `linksuture-dsh`。插件不修改 DSH 配置、不写系统设置。

### 显示内容

- 守护是否存活、报告是否新鲜、当前固定节点与最近一轮结论。
- 健康/失败后的下一轮节奏：30 秒 / 15 秒。
- 节点总数、可靠/观察/不可靠数量；展开后看 IP、评分、等级、冷却状态。报告不带凭据。
- DSH 两个内置 DeepSeek 提供方的保护参数：模式、最大重试、最大退避、流空闲超时。
- 中英文跟随 DSH locale；无数据、数据过期、旧守护或 DSH 参数未启用都有明确文案。

### 安全边界

- Host 注册的是**只读** `GET /linksuture/status`（HEAD 也可）；POST/PUT/PATCH/DELETE 返回 405。认证由 DSH 的 webServer 提供，插件只读本机 LinkSuture 状态与 DSH profile 的非敏感白名单字段。
- 插件不读取 API Key、令牌、cookie 或凭据文件内容，不写 hosts，不启动/停止进程，不接收任意路径。
- 浏览器端不请求外网、不加载 CDN、不写 localStorage/cookie；只请求同源接口。无遥测。
- MIT；仅用于自有或获授权设备。详见根目录 [SECURITY.md](../../SECURITY.md) 与 [PRIVACY.md](../../PRIVACY.md)。

### 构建与验证

```powershell
# 在 LinkSuture 根目录
npm test                         # 44 项，含 Host 路由、状态解析、界面与双语测试
cd plugins\linksuture-dsh
npm pack                         # 生成 linksuture-dsh-0.1.1.tgz
```

开发细节与验收清单见 [DETAIL.zh.md](docs/DETAIL.zh.md)。

## English

A **read-only LinkSuture network status card** in **DeepSeek Harness (DSH) plugin management → LinkSuture plugin details → Settings**. It is not mounted in conversations or the composer, reports local state only, and is not the guard itself.

### Install and preview

- **GUI**: DSH → Plugins → Add plugin → choose the local `plugins/linksuture-dsh` directory. Installation applies to the current profile across sessions.
- **Release archive**: unpack it and choose the included `.tgz` or unpacked directory. Without the main LinkSuture guard the card still loads and says it is not running.
- **Preview**: start `Start-AutoFix.cmd` and keep its window open, then restart or refresh DSH when prompted. Open **Plugins** in the sidebar, open `linksuture-dsh`, and view the LinkSuture card on the **Settings** tab. It must not appear in conversations or the composer. If it is absent from Settings, check the bundle is enabled and reload once.
- **Uninstall**: disable or remove `linksuture-dsh` in DSH plugin management. It does not edit DSH settings or system configuration.

### What it shows

- Guard liveness and report freshness, current pinned node, latest verdict.
- Healthy/failed cadence: 30 s / 15 s.
- Candidate counts for reliable / observing / unreliable nodes, with expandable IP, score, grade, and cooldown details. No credential values.
- DSH protection for both built-in DeepSeek providers: mode, maximum retries, maximum backoff, stream-idle timeout.
- Chinese and English follow the DSH locale. Clear copy covers missing/stale data, an old guard, and disabled DSH protection.

### Security boundary

- The Host exposes only read-only `GET /linksuture/status` (HEAD also allowed); POST/PUT/PATCH/DELETE return 405. DSH webServer supplies authentication. Only whitelisted non-sensitive fields from local LinkSuture state and the DSH profile are read.
- It never reads API keys, tokens, cookies, or credential-file contents; never edits hosts; never starts/stops processes; never accepts arbitrary paths.
- The browser client makes only same-origin requests: no external network, CDN, localStorage, cookies, or telemetry.
- MIT; use only on devices you own or are authorized to administer. See [SECURITY.md](../../SECURITY.md) and [PRIVACY.md](../../PRIVACY.md).

### Build and verify

```powershell
# From the LinkSuture root
npm test                         # 44 tests: Host route, state parsing, UI, i18n
cd plugins\linksuture-dsh
npm pack                         # creates linksuture-dsh-0.1.1.tgz
```

See [DETAIL.en.md](docs/DETAIL.en.md) for the development contract and acceptance checklist.
