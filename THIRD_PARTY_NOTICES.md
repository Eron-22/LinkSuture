# 第三方组件与许可说明 / Third-Party Notices

本文件说明 DSH Campus API Fix 及其 DSH 插件的许可、外部前置和开发/CI 工具，便于评估再分发与供应链。**项目不随发布包分发第三方源代码或二进制文件，也没有第三方 npm 依赖。**

## 1. 项目自身

- **DSH Campus API Fix**（根包 `dsh-campus-api-fix`）与 **dsh-campus-api-fix-plugin**：MIT License，版权与完整条款见 [LICENSE](LICENSE)。
- 根包内 `plugins/dsh-campus-api-fix-plugin/guard/` 是同一项目的构建副本（由 `sync-guard.cjs` 同步，用于让插件自包含），不属于第三方组件。
- 插件 `icon.svg`、界面与脚本为本项目原创；不包含 DeepSeek、DSH 或其他第三方的 Logo、字体、图片或品牌素材。“DeepSeek”“DeepSeek Harness (DSH)”等名称仅用于说明兼容性，相关商标归各自权利人所有。

## 2. 运行时依赖与外部前置

| 组件 | 是否随包分发 | 用途 | 许可 / 条款 |
| --- | --- | --- | --- |
| Node.js 20+ | **否**，用户需另行安装，或使用 DSH 桌面自带运行时 | 运行 CLI、守护和插件 Host | Node.js 采用 MIT License；完整声明见 Node.js 官方发行包中的 `LICENSE` |
| PowerShell（`pwsh` 或 Windows PowerShell） | **否**，Windows 系统组件 | 部分 Windows 网络诊断与 hosts 写入辅助 | 属于 Microsoft Windows / PowerShell 的适用许可 |
| Windows `cmd.exe` 等系统工具 | **否**，Windows 系统组件 | 启动 `.cmd` 入口及网络/系统操作 | 属于 Microsoft Windows 的适用许可 |
| DeepSeek Harness（DSH） | **否**，由用户自行安装 | 宿主应用；插件运行于其插件机制之上 | 属于 DSH 权利人的许可与条款 |

运行时只使用 Node.js 内置模块（如 `fs`、`path`、`child_process`、`http`、`https`、`tls` 等）和本仓库代码；`package.json` 没有 `dependencies`、`devDependencies` 或 `optionalDependencies`，因此没有需要随包再分发的第三方 npm 代码。

## 3. 开发与持续集成工具

以下工具不随发布包分发，仅在开发、测试或 CI 中使用：

| 工具 | 位置 | 许可说明 |
| --- | --- | --- |
| `actions/checkout@v4` | GitHub Actions CI | MIT License（GitHub, Inc.）；仅在 CI 中检出仓库 |
| `actions/setup-node@v4` | GitHub Actions CI | MIT License（GitHub, Inc.）；仅在 CI 中安装指定 Node.js 版本 |
| GitHub Actions 运行器（`windows-latest`） | CI 平台 | GitHub 服务条款；不属于项目发布物 |
| Node.js 内置测试运行器 `node --test` 与 `node --check` | Node.js | Node.js 自身 MIT License |

项目没有引入第三方 linter 或格式化器；JavaScript 语法检查和 PowerShell 解析器检查脚本均位于 `scripts/`，由本项目维护。CI 的 `npm install` 步骤被刻意省略，因为不存在需要安装的 npm 依赖。

## 4. 网络端点与下载

- 诊断会连接配置中的公共 DNS、Microsoft NCSI、Apple Captive 及 DeepSeek API 候选节点，这只是网络请求，不表示项目分发或内置了这些服务的代码、商标素材或字体。
- 浏览器端插件不加载 CDN、远程字体、远程图片或分析脚本。
- 仓库和 Release 不包含用户运行数据、日志、备份、报告、私钥或真实凭据。

## 5. 再分发检查清单

1. 保留本项目的 [LICENSE](LICENSE) 与本说明。
2. 若将 Node.js 作为便携包一并分发，请附上所选 Node.js 发行版的许可文本；本项目默认不分发 Node.js。
3. 若修改或再分发第三方名称、图标或链接，请自行确认不造成官方背书或商标误用。
4. 发布或提交 issue 前检查没有带入真实凭据、私人日志、未脱敏报告、学校名称/账号或内网拓扑。

---

## English summary

**DSH Campus API Fix** and **dsh-campus-api-fix-plugin** are MIT-licensed (see [LICENSE](LICENSE)). The plugin's `guard/` directory is a build copy of this project's own code, not a third-party component. No third-party source or binaries are included in the release archives, and the project has no third-party npm dependencies.

External prerequisites are **not distributed**: Node.js 20+ (MIT; user-installed or supplied by DSH desktop), PowerShell and Windows system tools (Microsoft terms), and DeepSeek Harness itself. Development/CI uses only GitHub's `actions/checkout@v4` and `actions/setup-node@v4` (MIT) on GitHub-hosted runners, plus Node's built-in test runner and syntax checker. Network endpoints contacted during diagnostics (public DNS resolvers, Microsoft NCSI, Apple Captive, DeepSeek API candidates) are requests only—not bundled code or assets. If you bundle Node.js with a redistribution, include that Node.js distribution's license text. Keep `LICENSE` and this notice with redistributed copies, and never publish real credentials or unredacted local data.
