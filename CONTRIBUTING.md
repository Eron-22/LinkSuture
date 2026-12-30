# 贡献指南 / Contributing

感谢愿意改进 DSH Campus API Fix。参与前请阅读 [README.md](README.md)、[SECURITY.md](SECURITY.md) 与 [PRIVACY.md](PRIVACY.md)。提交 issue、日志或补丁即表示你同意遵守下述边界，并确认内容不含真实凭据或未获授权的网络数据。

## 开发环境

- Windows 10/11、Node.js 20 或 22（`node --version`）、PowerShell 5.1+ 或 PowerShell 7+。
- **不需要 `npm install`**：项目没有第三方 npm 依赖，请保持这一性质；新增依赖前先在 issue 中说明必要性与许可。
- 获取代码后直接在仓库根目录运行命令：

```powershell
node src/cli.js --help
npm run lint          # JS 语法检查 + PowerShell 解析器检查
npm test              # 69 项测试；mock 网络，不真实请求 api.deepseek.com
```

CI 位于 `.github/workflows/test.yml`，在 `windows-latest` 上以 Node.js 20/22 运行 `lint:js`、`lint:ps` 与 `test`。测试必须可离线、可重复，不写系统真实 `hosts`，不读取或输出真实 DSH 凭据。若某个测试需要临时文件，请用测试目录并在结束后清理。

## 修改约定

- **安全边界优先**：`diagnose` 与 `repair --dry-run` 保持只读；真正执行 `repair` 必须确认（或显式 `--yes`）；凭据只允许发往 `api.deepseek.com`；不引入绕过认证/审计/限速/付费墙/访问控制、关闭安全软件或 TLS 校验的功能。
- **不泄露秘密**：日志、状态、报告与插件响应不得包含 API Key、令牌、Cookie、学号、密码或未脱敏主机信息。新增字段时同步更新脱敏逻辑与测试，不要通过放宽断言让测试通过。
- **hosts 只改自己的段**：保留段外内容与其他程序的新修改；改动回滚、备份或写入回退逻辑时，必须增加相应测试并更新文档。
- **根代码与随包 guard 一致**：插件运行时由 `plugins/dsh-campus-api-fix-plugin/sync-guard.cjs` 从根 `src/`、`config.json` 复制。修改根代码后运行：

  ```powershell
  node plugins\dsh-campus-api-fix-plugin\sync-guard.cjs
  npm test
  ```

  不要把插件目录改成依赖本机绝对路径；插件发布包应保持自包含。
- **版本与文档同步**：更新根/插件 `package.json`、`CHANGELOG.md`、中英文 README 及受影响的 SECURITY/PRIVACY/插件说明。版本策略使用语义化版本；早期预览发布请在 GitHub Release 勾选 **pre-release**，并保留“先 dry-run”的提示。
- **界面与国际化**：DSH 插件只在插件详情“设置”页出现，不挂载会话或输入区；中英文文案、状态解析与设置校验需同步修改。
- **提交信息**：使用简短祈使句说明改动目的，例如 `fix(guard): ...`、`docs: ...`；一个提交尽量聚焦一件事。

## 测试覆盖清单

提交前请确保以下方面没有被破坏（现有测试位于 `tests/`）：

- hosts 标记段解析、只管理自有段、备份与回滚（含第三方修改、无状态等分支）。
- 节点可靠性 EWMA、最少样本、可靠/不可靠阈值、切换领先幅度、冷却、防抖。
- 恢复动作退避、每小时次数上限、动作后复测和失败不宣告成功。
- 日志与报告的凭据脱敏、递归对象脱敏、`includeHostname` 边界。
- `repair` 确认逻辑：交互确认、非交互缺少 `--yes` 拒绝、`--dry-run`/`--yes` 放行。
- DSH 插件自动启动、随包运行时同步、设置范围与组合校验、热加载、Host 路由同源/白名单/原子写。
- 全部测试 mock 网络；不要在单元测试中使用真实凭据或请求 `api.deepseek.com`。

## 报告问题与提交 PR

- **普通问题**：使用 issue 模板/最小复现，包含版本、Windows 版本、Node 版本、期望与实际结果。请先对日志/报告脱敏；**不要**贴真实学校名、学号、账号、MAC、内网拓扑、原始 `hosts` 或完整 DSH 配置。
- **安全漏洞**：不要在公开 issue 披露细节，请按 [SECURITY.md](SECURITY.md) 走私密报告渠道。
- **Pull Request**：先说明动机与影响范围；保持改动小而聚焦；在描述中列出已运行的 `npm run lint`、`npm test` 结果及任何未覆盖的 Windows 环境差异。涉及 `hosts`、回滚、自动启动或凭据路径的改动需要附带测试或明确的手工验证记录。
- 维护者合并前应检查 diff 中是否意外包含配置、日志、备份、报告、发布产物或真实网络信息。

## 发布前检查

1. 确认工作区干净，版本号、CHANGELOG、README 与插件 README 一致，随包 `guard/` 已同步。
2. 运行 `npm run lint` 与 `npm test`，并用关键词扫描（如 `sk-`、`Bearer `、真实用户名/路径、学校名称）确认没有秘密被提交。
3. 根目录与 `plugins/dsh-campus-api-fix-plugin` 分别执行 `npm pack`；检查包内不包含 `.git`、`data/`、日志、备份或本机私有配置。
4. 生成并核对 `SHA256SUMS.txt`；在 GitHub Releases 上传产物、勾选 pre-release（早期版本）、附上发布说明与已知限制。
5. 发布后从干净目录按 README 的 5 分钟流程走一遍：`diagnose` → `repair --dry-run` → 确认执行/演练不会误写 → `rollback --dry-run`；安装插件验证自动启动与设置页。

## 许可

贡献的代码与文档按 [MIT License](LICENSE) 授权。请只提交你有权贡献的内容；若引入或复制第三方代码，请先确认许可兼容并在 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 中说明。
