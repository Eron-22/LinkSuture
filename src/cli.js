#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const readline = require('node:readline/promises');
const { loadConfig, validateConfig, ROOT, userConfigFile } = require('./config');
const engine = require('./engine');
const hosts = require('./hosts');
const system = require('./system');
const { detectCaptivePortal } = require('./portal');
const { renderText, saveReport, VERDICT_LABEL } = require('./report');
const { localTime, redact, readJson } = require('./util');

const VERSION = require('../package.json').version;
const HELP = `DSH Campus API Fix ${VERSION} — 校园网 / Wi‑Fi 间歇故障诊断与安全自愈

用法（在项目目录下）：
  DSH-Campus-API-Fix.cmd diagnose       只检测、不改任何设置；生成中文报告
  DSH-Campus-API-Fix.cmd repair         检测一次；交互确认后修复（或用 --yes 显式确认）
  DSH-Campus-API-Fix.cmd repair --dry-run   只显示准备修复什么，不实际写入
  DSH-Campus-API-Fix.cmd repair --yes   已阅读 dry-run 结果后，显式确认执行修复（非交互环境必需）
  DSH-Campus-API-Fix.cmd guard          持续守护，检测到问题自动修复（推荐配合管理员运行）
  DSH-Campus-API-Fix.cmd portal         检查是否被校园网/热点登录门户拦截（只显示入口，不自动打开）
  DSH-Campus-API-Fix.cmd portal --open  核对入口域名后，显式让系统浏览器打开完整登录地址
  DSH-Campus-API-Fix.cmd status         查看固定节点、hosts、最近一次报告
  DSH-Campus-API-Fix.cmd rollback       恢复接管/首次写入前的 hosts 原文并刷新 DNS
  DSH-Campus-API-Fix.cmd report --open  打开最新的图形化 HTML 报告
  DSH-Campus-API-Fix.cmd version        显示版本

也可以直接：node src/cli.js <命令> [选项]

选项：
  --config <文件>   使用额外的 JSON 配置（与 config.json 深度合并）
  --interval <秒>   常规巡检间隔：健康时默认 30 秒（最小 10 秒）
  --retry <秒>      连接失败/切换后的复测间隔：默认 15 秒（最小 1 秒）
  --timeout <毫秒>  临时覆盖单节点真实请求超时
  --auth <模式>     api-key（默认，公开 API）| account-message（需另在私有配置设 allowAccountTokenProbe=true）| none
  --aggressive      本地恢复一次无效后允许尝试重启网卡（需要管理员；可能造成短暂断网）
  --dry-run         演练：不改 hosts、不重连网络、不重启网卡、不刷新租约
  --yes             显式确认 repair 执行；非交互环境缺少 --yes 时直接拒绝，不修改任何设置
  --json            输出机器可读 JSON
  --no-color        禁用终端颜色
  --max-cycles <N>  仅守护模式：跑 N 轮后退出（测试用）
  --quiet           仅守护模式：每轮只输出结论与修复动作
  --help, --version

安全边界：
  * 凭据只允许发往 api.deepseek.com；TLS 校验证书，不跟随重定向，日志与报告不包含密钥。
  * 账号令牌的私有消息接口探测默认关闭，必须显式选择 account-message 并配置兼容头，可能随 DSH 更新失效。
  * 被认证门户拦截、DHCP 拿到 169.254.x.x、本地网卡/Gateway 故障时，不误改 hosts，先给出对应恢复方案。
  * 自动恢复有指数退避与每小时次数上限，动作后重新探测验证；不会代填校园网账号、密码或验证码。
  * 只在“真实认证请求”确认节点不健康/当前固定节点失效时改 hosts；401/仅 TCP 可达不算健康。
  * 只改自己标记的 hosts 段；默认接管旧脚本的 deepseek-auto-fix 段，首次写入前完整备份。
  * 已建立的 TCP 连接不会被迁移；修复对下一次/重试的新连接生效，不保证救活已断的请求。
  * 退出守护或运行 rollback 可恢复接管前的 hosts。
`;

function parseArgs(argv) {
  const flags = { _: [] };
  const valueFlags = new Set(['--config', '--interval', '--retry', '--timeout', '--auth', '--max-cycles']);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (valueFlags.has(a)) { flags[a.slice(2)] = argv[++i]; }
    else if (a === '--dry-run') flags.dryRun = true;
    else if (a === '--json') flags.json = true;
    else if (a === '--no-color') flags.noColor = true;
    else if (a === '--aggressive') flags.aggressive = true;
    else if (a === '--quiet') flags.quiet = true;
    else if (a === '--open') flags.open = true;
    else if (a === '--yes' || a === '-y') flags.yes = true;
    else if (a === '--help' || a === '-h') flags.help = true;
    else if (a === '--version') flags.version = true;
    else if (a.startsWith('-')) throw new Error(`未知选项：${a}`);
    else flags._.push(a);
  }
  return flags;
}

function configure(flags) {
  const cfg = loadConfig(flags.config);
  if (flags.auth) {
    if (!['auto', 'api-key', 'account', 'account-message', 'none'].includes(flags.auth)) throw new Error('--auth 只能是 auto、api-key、account、account-message 或 none');
    cfg.credentials.mode = flags.auth === 'account' ? 'account-message' : flags.auth;
  }
  if (flags.interval) {
    const n = Number(flags.interval);
    if (!Number.isFinite(n) || n <= 0) throw new Error('--interval 必须为正数');
    cfg.intervalSec = Math.max(10, n);
  }
  if (flags.retry) {
    const n = Number(flags.retry);
    if (!Number.isFinite(n) || n <= 0) throw new Error('--retry 必须为正数');
    cfg.retrySec = Math.max(1, n);
  }
  if (flags.timeout) {
    const n = Number(flags.timeout);
    if (!Number.isFinite(n) || n < 200) throw new Error('--timeout 至少 200 毫秒');
    cfg.probeTimeoutMs = n;
  }
  if (flags.aggressive) cfg.repair.allowAdapterRestart = true;
  // --auth and the other flags change security-relevant values after
  // loadConfig() validated the file. Validate the effective configuration,
  // not just the file that happened to be loaded before CLI overrides.
  return validateConfig(cfg);
}

async function confirmRepair(flags, io = {}) {
  if (flags.dryRun || flags.yes) return true;
  const input = io.input || process.stdin;
  const output = io.output || process.stderr;
  if (!input.isTTY || !output.isTTY) {
    output.write('[DSH Campus API Fix] repair 可能修改 hosts 或网络适配器。非交互环境请先运行 repair --dry-run，再显式加 --yes 确认执行；本次未执行。\n');
    return false;
  }
  const createInterface = io.createInterface || ((options) => readline.createInterface(options));
  const rl = createInterface({ input, output });
  try {
    const answer = await rl.question('[DSH Campus API Fix] repair 可能修改 hosts 或网络适配器。确认执行？输入 y 确认，其他输入取消：');
    return /^(?:y|yes|是|确认)$/i.test(String(answer).trim());
  } finally {
    rl.close();
  }
}

function printHuman(report, cfg, flags, saved) {
  process.stdout.write(renderText(report, cfg, { color: !flags.noColor && !!process.stdout.isTTY && !process.env.NO_COLOR }) + '\n');
  if (saved) process.stdout.write(`\n报告：${saved.html}\n`);
}

function openPath(file) {
  if (process.platform === 'win32') {
    const child = spawn('cmd.exe', ['/c', 'start', '', file], { detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
  } else if (process.platform === 'darwin') {
    spawn('open', [file], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('xdg-open', [file], { detached: true, stdio: 'ignore' }).unref();
  }
}

async function commandWithReport(command, cfg, flags) {
  const result = await engine.runOnce(cfg, command, { dryRun: !!flags.dryRun });
  const saved = saveReport(cfg, result.report);
  if (flags.json) process.stdout.write(JSON.stringify(result.report, null, 2) + '\n');
  else printHuman(result.report, cfg, flags, saved);
  engine.logEvent(cfg, 'info', 'cycle_complete', { command, dryRun: !!flags.dryRun, verdict: result.report.verdict, actionCount: result.report.plannedActions.length, actions: result.report.actionResults.map((a) => ({ type: a.type, ok: a.ok, dryRun: !!a.dryRun })) });
  return result;
}

async function commandPortal(cfg, flags) {
  const portal = await detectCaptivePortal(cfg);
  let opened = null;
  // A Wi-Fi captive portal is untrusted network input. Never launch a browser
  // automatically; --open is the user's explicit confirmation for this run.
  if (portal.state === 'portal' && portal.loginUrlRaw && flags.open) opened = system.openUrl(portal.loginUrlRaw);
  engine.logEvent(cfg, 'info', 'portal_check', { state: portal.state, opened: !!opened?.ok });
  if (flags.json) {
    const { loginUrlRaw, ...safePortal } = portal;
    process.stdout.write(JSON.stringify({ ...safePortal, opened }, null, 2) + '\n');
  } else {
    process.stdout.write(`校园网门户检查：${portal.summary}\n`);
    for (const p of portal.probes || []) {
      const result = p.state === 'online' ? '直连正常' : p.state === 'portal' ? '被拦截/需认证' : p.error ? `不确定（${p.error}）` : '响应不符合预期';
      process.stdout.write(`  ${p.label || p.name || '连通性探针'}：${result}\n`);
    }
    if (portal.loginUrl) {
      process.stdout.write(`疑似登录入口（仅显示到路径，可能省略了登录所需参数）：${portal.loginUrl}\n`);
      if (opened?.ok) process.stdout.write('已按 --open 请求默认浏览器打开完整入口。请先核对地址栏是学校/运营商的官方域名，再自行登录；不要输入密码到仿冒页面。\n');
      else if (opened) process.stdout.write(`无法安全打开：${opened.error || '系统调用失败'}。可手动访问学校官方认证页。\n`);
      else process.stdout.write('为防钓鱼，程序不会自动打开来源不明的重定向。先核对域名；确认可信后运行 DSH-Campus-API-Fix.cmd portal --open 打开完整地址（可能包含会话参数，程序不会把它写入日志/报告）。\n');
    }
    else process.stdout.write('本次未识别到可安全打开的门户地址；如果浏览器能上网、其他应用不行，请直接访问学校认证页或运行 diagnose 区分本地/DNS/API 问题。\n');
  }
  return 0;
}

async function commandGuard(cfg, flags) {
  const lock = engine.acquireLock(cfg);
  if (!lock.ok) {
    process.stderr.write(`[DSH Campus API Fix] 已有守护进程在运行（PID ${lock.holder.pid}，启动于 ${lock.holder.startedAt}）。本次不重复启动。\n`);
    return 1;
  }
  let stopping = false;
  let exitCode = 0;
  let wakeWait = null;
  const stop = (signal) => {
    if (!stopping) {
      stopping = true;
      process.stderr.write(`\n[DSH Campus API Fix] 收到 ${signal}，本轮结束后安全退出。\n`);
      if (wakeWait) wakeWait();
    }
  };
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));
  // The guard is long-lived, so read the settings file again when it changes.
  // The UI route and this loop share the same user file; clamping/validation is
  // identical. A failed reload keeps the last known-good config and is logged
  // once per file version rather than retried every tick.
  const configFiles = () => flags.config ? [userConfigFile(), path.resolve(flags.config)] : [userConfigFile()];
  const configFingerprint = () => {
    const files = configFiles();
    return files.map((file) => {
      try { const st = fs.statSync(file); return `${file}|${st.mtimeMs}|${st.size}`; }
      catch (error) { return `${file}|${error.code || 'missing'}`; }
    }).join(';');
  };
  let configStamp = configFingerprint();
  const reloadIfChanged = () => {
    const nextStamp = configFingerprint();
    if (nextStamp === configStamp) return false;
    configStamp = nextStamp;
    try {
      cfg = configure(flags);
      const snapshot = {
        intervalSec: cfg.intervalSec, retrySec: cfg.retrySec, probeTimeoutMs: cfg.probeTimeoutMs,
        dnsQueryTimeoutMs: cfg.dns.queryTimeoutMs, portalTimeoutMs: cfg.portal.timeoutMs,
        failureThreshold: cfg.failureThreshold, reliableMinSamples: cfg.reliability.minSamples,
        cooldownSec: cfg.reliability.cooldownSec, actionCooldownSec: cfg.repair.actionCooldownSec,
        backoffMaxSec: cfg.repair.backoffMaxSec, postActionCheckSec: cfg.repair.postActionCheckSec,
        maxRecoveryAttemptsPerHour: cfg.repair.maxRecoveryAttemptsPerHour,
      };
      engine.logEvent(cfg, 'info', 'guard_settings_reloaded', snapshot);
      if (!flags.quiet && !flags.json) process.stdout.write(`[DSH Campus API Fix] 已热加载设置：常规巡检 ${cfg.intervalSec}s · 失败后复测 ${cfg.retrySec}s；下一轮立即生效。\n`);
      return true;
    } catch (error) {
      engine.logEvent(cfg, 'error', 'guard_settings_reload_failed', { error: redact(error.message) });
      process.stderr.write(`[DSH Campus API Fix] 新设置无效，继续使用上一份有效配置：${redact(error.message)}\n`);
      return false;
    }
  };
  const maxCycles = flags['max-cycles'] ? Math.max(1, Number(flags['max-cycles'])) : Infinity;
  let cycle = 0;
  let waitMs = cfg.retrySec * 1000;
  try {
    if (!flags.quiet && !flags.json) process.stdout.write(`DSH Campus API Fix 守护已启动 · 健康时每 ${cfg.intervalSec}s 巡检 · 连接失败后 ${cfg.retrySec}s 复测 · ${flags.dryRun ? '演练模式（不写入）' : '自动修复已启用'} · PID ${process.pid}\n按 Ctrl+C 停止。\n\n`);
    engine.logEvent(cfg, 'info', 'guard_started', { pid: process.pid, intervalSec: cfg.intervalSec, retrySec: cfg.retrySec, dryRun: !!flags.dryRun, maxCycles: Number.isFinite(maxCycles) ? maxCycles : null });
    while (!stopping && cycle < maxCycles) {
      cycle++;
      reloadIfChanged();
      try {
        const result = await engine.runOnce(cfg, 'guard', { dryRun: !!flags.dryRun });
        const saved = saveReport(cfg, result.report, { light: result.report.checkMode === 'quick' });
        waitMs = Number.isFinite(result.report.nextCheckMs) ? result.report.nextCheckMs : cfg.intervalSec * 1000;
        if (flags.json) process.stdout.write(JSON.stringify({ cycle, at: result.report.generatedAt, verdict: result.report.verdict, summary: result.report.summary, actions: result.report.actionResults, ok: !result.report.actionResults.some((a) => a.ok === false) }) + '\n');
        else if (flags.quiet) process.stdout.write(`${localTime(result.report.generatedAt)} [${result.report.verdict}] ${result.report.summary}${result.report.actionResults.length ? ' 动作：' + result.report.actionResults.map((a) => `${a.type}:${a.ok ? '成功' : '失败'}`).join(',') : ''}\n`);
        else printHuman(result.report, cfg, flags, saved);
        engine.logEvent(cfg, 'info', 'cycle_complete', { command: 'guard', cycle, dryRun: !!flags.dryRun, checkMode: result.report.checkMode, verdict: result.report.verdict, actionCount: result.report.plannedActions.length, actions: result.report.actionResults.map((a) => ({ type: a.type, ok: a.ok, dryRun: !!a.dryRun })), nextCheckMs: waitMs });
      } catch (error) {
        exitCode = 1;
        waitMs = cfg.retrySec * 1000;
        engine.logEvent(cfg, 'error', 'guard_cycle_failed', { error: redact(error.message) });
        process.stderr.write(`[DSH Campus API Fix] 本轮检测出错：${redact(error.message)}\n`);
      }
      if (stopping || cycle >= maxCycles) break;
      if (stopping) break;
      // Sleep on a timer and the config directory's filesystem events. No
      // 500 ms stat loop: idle CPU is zero, Ctrl+C and edits wake us at once.
      await new Promise((resolve) => {
        let settled = false;
        const watchers = [];
        let timer = null;
        const finish = () => {
          if (settled) return;
          settled = true;
          if (timer) clearTimeout(timer);
          for (const watcher of watchers) { try { watcher.close(); } catch {} }
          wakeWait = null;
          resolve();
        };
        wakeWait = finish;
        timer = setTimeout(finish, Math.max(0, waitMs));
        const dirs = new Set(configFiles().map((file) => path.dirname(file)));
        for (const dir of dirs) {
          try {
            const watcher = fs.watch(dir, { persistent: false }, () => {
              if (configFingerprint() !== configStamp) finish();
            });
            watcher.on('error', () => {});
            watchers.push(watcher);
          } catch {}
        }
        if (configFingerprint() !== configStamp) finish();
      });
    }
  } finally {
    if (cfg.repair.restoreOnCleanExit && !flags.dryRun) {
      try {
        const state = engine.loadState(cfg);
        if (state.baseline || state.pinnedIp) {
          const r = engine.rollbackHosts(cfg);
          if (!flags.json) process.stdout.write(`\n[DSH Campus API Fix] 守护退出，已恢复接管前的 hosts：${r.detail}\n`);
          engine.logEvent(cfg, 'info', 'guard_exit_restore', { restored: r.restored });
        }
      } catch (error) {
        exitCode = 1;
        process.stderr.write(`[DSH Campus API Fix] 退出时恢复 hosts 失败：${redact(error.message)}；请手动运行 DSH-Campus-API-Fix.cmd rollback。\n`);
      }
    }
    engine.releaseLock(cfg);
    engine.logEvent(cfg, 'info', 'guard_stopped', { pid: process.pid, cycles: cycle });
  }
  return exitCode;
}

function commandStatus(cfg, flags) {
  const state = engine.loadState(cfg);
  let info;
  try { info = hosts.inspectHosts(hosts.readHosts(cfg.hostsPath)); } catch (error) { info = { error: error.message, hasOwn: false, ownIps: [], hasLegacy: false, legacyIps: [] }; }
  const latest = readJson(cfg.paths.latestJson, null);
  const status = {
    now: new Date().toISOString(),
    targetHost: cfg.targetHost,
    hosts: { path: cfg.hostsPath, ...info },
    state: { pinnedIp: state.pinnedIp, adoptedLegacy: state.adoptedLegacy, baselineCaptured: !!state.baseline, runCount: state.runCount, lastVerdict: state.lastVerdict, lastActionAt: state.lastActionAt || null, wifiProfile: state.wifiProfile, recentActions: state.actionHistory.slice(0, 8) },
    candidates: Object.entries(state.candidates || {}).map(([ip, s]) => ({
      ip, lastKind: s.lastKind, lastStatus: s.lastStatus, lastMs: s.lastMs,
      successes: s.successes, failures: s.failures, consecutiveFailures: s.consecutiveFailures,
      reliability: s.reliability, reliabilitySamples: s.reliabilitySamples,
      avoidUntil: s.avoidUntil, lastSeen: s.lastSeen,
    })),
    latestReport: latest ? { generatedAt: latest.generatedAt, verdict: latest.verdict, summary: latest.summary, html: cfg.paths.latestHtml } : null,
  };
  if (flags.json) { process.stdout.write(JSON.stringify(status, null, 2) + '\n'); return 0; }
  process.stdout.write(`DSH Campus API Fix 状态 · ${localTime()}\n`);
  process.stdout.write(`目标：${cfg.targetHost}:${cfg.port}\n`);
  process.stdout.write(`巡检：健康时每 ${cfg.intervalSec} 秒 · 连接失败后每 ${cfg.retrySec} 秒复测\n`);
  process.stdout.write(`hosts：${info.error ? '读取失败 ' + info.error : `管理段 ${info.hasOwn ? info.ownIps.join(', ') : '未写入'}；旧脚本段 ${info.hasLegacy ? info.legacyIps.join(', ') : '不存在'}`}\n`);
  process.stdout.write(`状态：${state.lastVerdict ? (VERDICT_LABEL[state.lastVerdict] || state.lastVerdict) : '尚未运行过诊断'}；固定节点：${info.hasOwn ? info.ownIps.join(', ') : '无'}；可回滚原文：${state.baseline ? '有' : '无'}\n`);
  if (latest) process.stdout.write(`最近报告：${localTime(latest.generatedAt)} · ${latest.summary}\nHTML：${cfg.paths.latestHtml}\nJSON：${cfg.paths.latestJson}\n`);
  else process.stdout.write('尚无报告；运行 DSH-Campus-API-Fix.cmd diagnose 开始检测。\n');
  return 0;
}

async function main() {
  const flags = parseArgs(process.argv.slice(2));
  if (flags.help || flags._.includes('help')) { process.stdout.write(HELP); return 0; }
  if (flags.version || flags._.includes('version')) { process.stdout.write(`DSH Campus API Fix ${VERSION}\n`); return 0; }
  const command = flags._[0] || 'help';
  if (command === 'help') { process.stdout.write(HELP); return 0; }
  if (command === 'repair' && !(await confirmRepair(flags))) return 2;
  const cfg = configure(flags);
  if (command === 'portal') return await commandPortal(cfg, flags);
  if (command === 'diagnose') { await commandWithReport('diagnose', cfg, flags); return 0; }
  if (command === 'repair') { const r = await commandWithReport('repair', cfg, flags); return r.report.actionResults.some((a) => a.ok === false) ? 1 : 0; }
  if (command === 'guard') return await commandGuard(cfg, flags);
  if (command === 'rollback') {
    const r = engine.rollbackHosts(cfg, { dryRun: !!flags.dryRun });
    engine.logEvent(cfg, 'info', 'rollback_command', { ok: r.ok, restored: r.restored, dryRun: !!r.dryRun });
    if (flags.json) process.stdout.write(JSON.stringify(r, null, 2) + '\n'); else process.stdout.write((r.ok ? '✓ ' : '✗ ') + r.detail + '\n');
    return r.ok ? 0 : 1;
  }
  if (command === 'status') return commandStatus(cfg, flags);
  if (command === 'report' || command === 'show-report') {
    if (!fs.existsSync(cfg.paths.latestHtml)) { process.stderr.write('还没有报告；请先运行 diagnose。\n'); return 1; }
    if (flags.open) openPath(cfg.paths.latestHtml);
    if (flags.json) process.stdout.write(JSON.stringify({ html: cfg.paths.latestHtml, json: cfg.paths.latestJson }) + '\n');
    else process.stdout.write(`HTML 报告：${cfg.paths.latestHtml}\nJSON 报告：${cfg.paths.latestJson}${flags.open ? '\n已请求浏览器打开。' : ''}\n`);
    return 0;
  }
  process.stderr.write(`未知命令：${command}\n\n${HELP}`);
  return 2;
}

module.exports = { parseArgs, configure, confirmRepair, main };

if (require.main === module) {
  main().then((code) => { process.exitCode = code || 0; }).catch((error) => {
    process.stderr.write(`[DSH Campus API Fix] 错误：${redact(error.stack || error.message)}\n`);
    process.exitCode = 1;
  });
}
