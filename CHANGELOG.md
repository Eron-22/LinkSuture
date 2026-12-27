# Changelog / 更新记录

## 0.1.1 — 2026-12-27

### Fixed / 修正

- `linksuture-dsh@0.1.1`: remove the `conversation.composer.dock` registration completely. The read-only status card now uses `plugins.bundle.settings`, filters on the `linksuture-dsh` bundle `subject`, and appears only in the LinkSuture bundle detail's Settings page in DSH plugin management. The Web client now declares the plugin-manager UI dependency instead of the conversation UI. / 彻底移除会话输入区注册；只在 DSH 插件管理的 LinkSuture 详情“设置”页显示只读状态卡，并改为声明插件管理 UI 依赖。功能、同源只读边界和轮询节奏不变。 Supersedes the misplaced card in 0.1.0. / 取代 0.1.0 中位置错误的卡片。

## 0.1.0 — 2026-12-27

First public preview. Supersedes the internal prototype drafts. / 首个公开预览版，取代内部实验稿。

### Added / 新增

- `linksuture-dsh@0.1.0`: read-only DSH Web status card and Host route `GET /linksuture/status`; bilingual Chinese/English UI; no credentials or write actions. / 只读 DSH 插件、双语界面与同源路由。
- Node reliability model and tests: EWMA (success α=0.25, failure α=0.30), min 3 samples, reliable ≥0.70, unreliable <0.50, switch margin 0.08, cooldown 180 s. / 节点可靠性模型与防抖测试。
- Bilingual concise README, plugin guide, implementation notes, security/privacy statements; release scripts and SHA-256 checksums. / 中英简明文档、发布脚本与校验和。

### Changed / 调整

- Healthy diagnostics run every **30 s**; failed diagnostics or recovery attempts retry after **15 s**. / 健康巡检 30 秒，失败重试 15 秒。
- Scheduling avoids pinning observing/unreliable nodes or bouncing between weak nodes; require a reliable healthy alternative with a score lead. / 避免在弱节点间反复切换。
- DSH built-in DeepSeek providers (`llm-deepseek`, `llm-deepseek-account`): max retries **60**, max backoff **180 s**, stream-idle timeout **15 min**; existing initial backoff and jitter retained. / 延长两类内置 DeepSeek 提供方的重试与超时。
- Public version number reset to semver **0.1.0** for the root tool and DSH bundle. / 版本号统一为 0.1.0。

### Kept / 保留

- Zero third-party runtime dependencies, read-only diagnosis, redacted reports, real authenticated health checks, marked-only hosts management, backups and reversible rollback; no security bypass or credential output. / 零第三方运行时依赖、脱敏报告、真实鉴权、仅管理自有 hosts 段、可回滚。
