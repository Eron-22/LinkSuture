'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { discoverDns, candidateOrder } = require('./dns');
const { createProber } = require('./probe');
const { loadCredentials } = require('./credentials');
const { detectCaptivePortal } = require('./portal');
const recovery = require('./recovery');
const { evaluate } = require('./policy');
const { applyReliability } = require('./reliability');
const hosts = require('./hosts');
const system = require('./system');
const { ensureDir, readJson, writeJsonAtomic, appendJsonl, nowIso, redact, sha256 } = require('./util');
const VERSION = require('../package.json').version;
const LOCAL_VERDICTS = new Set(['local_network_down', 'dhcp_lease_issue', 'captive_portal']);
const DEFAULT_DEEP_CHECK_SEC = 300;

function defaultState() {
  return {
    version: 2,
    candidates: {},
    pinnedIp: null,
    baseline: null,
    adoptedLegacy: false,
    wifiProfile: null,
    lastReconnectAt: 0,
    lastAdapterRestartAt: 0,
    lastActionAt: 0,
    lastDhcpRenewAt: 0,
    lastRecoveryAt: 0,
    lastRecoveryType: null,
    nextRecoveryAt: 0,
    consecutiveRecoveries: 0,
    recoveryAttempts: [],
    runCount: 0,
    lastVerdict: null,
    actionHistory: [],
  };
}

function loadState(cfg) {
  const saved = readJson(cfg.paths.state, {});
  return { ...defaultState(), ...(saved && typeof saved === 'object' ? saved : {}) };
}

function saveState(cfg, state) {
  writeJsonAtomic(cfg.paths.state, state);
}

function logEvent(cfg, level, event, data = {}) {
  try {
    ensureDir(cfg.paths.logs);
    const file = cfg.paths.logFile;
    try {
      const st = fs.statSync(file);
      const max = (cfg.logRetentionMb || 8) * 1024 * 1024;
      if (st.size > max) fs.renameSync(file, `${file}.1`);
    } catch {}
    appendJsonl(file, { time: nowIso(), level, event, ...data });
  } catch {
    // Logging must never stop the guard.
  }
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      try { out[i] = await fn(items[i]); } catch (error) { out[i] = { error: error.message }; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, worker));
  return out;
}

function updateCandidateStats(prev, ip, result, now, reliabilityPolicy) {
  const old = prev.candidates[ip] || { firstSeen: now, successes: 0, failures: 0, consecutiveFailures: 0, consecutiveSuccesses: 0 };
  const next = { ...old, lastSeen: now, lastKind: result.kind, lastStatus: result.status ?? null, lastMs: result.ms ?? null, lastDetail: result.detail || result.error || '', lastCheckedAt: result.checkedAt };
  if (result.kind === 'healthy') {
    next.successes++;
    next.consecutiveSuccesses++;
    next.consecutiveFailures = 0;
  } else if (result.kind === 'degraded') {
    next.failures++;
    next.consecutiveFailures++;
    next.consecutiveSuccesses = 0;
  }
  applyReliability(old, next, result.kind, now, reliabilityPolicy);
  // Unverified/auth errors keep prior counters but are never treated as a
  // healthy result or as proof that the node is down.
  return next;
}

function quickCheckPolicy(cfg) {
  const src = cfg && cfg.optimization ? cfg.optimization : {};
  const n = Number(src.deepCheckSec);
  return {
    adaptive: src.adaptive !== false,
    deepCheckSec: Number.isFinite(n) ? Math.min(3600, Math.max(60, Math.floor(n))) : DEFAULT_DEEP_CHECK_SEC,
  };
}

/**
 * A guard fast path is allowed only between two full scans and only while the
 * hosts file still contains exactly the healthy pin chosen by the last full
 * scan. Any malformed/legacy mapping, failure or timeout falls back to gather.
 */
function canQuickCheck(cfg, state, hostsInfo, command, options, now = Date.now()) {
  if (command !== 'guard' || !options || options.fullScan === true) return null;
  if (!quickCheckPolicy(cfg).adaptive) return null;
  if (!state || state.lastFullScanOk !== true || state.lastVerdict !== 'healthy_pinned') return null;
  const pinned = state.pinnedIp;
  if (!pinned || state.lastDeepCheckAt == null) return null;
  const age = now - Number(state.lastDeepCheckAt);
  const policy = quickCheckPolicy(cfg);
  if (!Number.isFinite(age) || age < 0 || age > policy.deepCheckSec * 1000) return null;
  if (!hostsInfo || hostsInfo.error || !hostsInfo.hasOwn || hostsInfo.hasLegacy) return null;
  if (!Array.isArray(hostsInfo.ownIps) || hostsInfo.ownIps.length !== 1 || hostsInfo.ownIps[0] !== pinned) return null;
  return pinned;
}

function quickObservation(cfg, state, hostsInfo, pinned, result, now) {
  const stats = updateCandidateStats(state, pinned, result, now, cfg.reliability);
  state.candidates[pinned] = stats;
  return {
    now,
    candidates: [{
      ip: pinned, priority: 0.5, sources: [{ name: 'DSH Campus API Fix 当前映射', kind: 'hosts' }],
      result, stats,
    }],
    network: { available: true, skipped: true, adapters: [], adaptersUp: 1, gatewayReachable: null, wifiInterfaces: [], ipv4Addresses: [], profiles: [] },
    portal: { checkedAt: nowIso(), state: 'inconclusive', skipped: true, loginUrl: null, summary: '快速巡检只验证当前固定节点；本轮未重复进行门户探测。', probes: [] },
    dns: { system: { ok: true, ips: [pinned], skipped: true }, sources: [], effective: [pinned], skipped: true },
    hosts: { ...hostsInfo, error: null },
    conflicts: [],
    quick: true,
  };
}

async function gather(cfg, state, { includeConnections = false, persistStats = false } = {}) {
  const started = Date.now();
  const portalPromise = cfg.portal?.enabled
    ? detectCaptivePortal(cfg).catch((error) => ({ checkedAt: nowIso(), state: 'inconclusive', loginUrl: null, summary: `门户检查失败：${redact(error.message)}`, probes: [] }))
    : Promise.resolve({ checkedAt: nowIso(), state: 'disabled', loginUrl: null, summary: '门户检查已在配置中关闭。', probes: [] });
  const wifiPromise = typeof system.collectWifiInterfaces === 'function'
    ? Promise.resolve().then(() => system.collectWifiInterfaces()).catch(() => [])
    : Promise.resolve([]);
  const [network, dns, portal, wifiInterfaces] = await Promise.all([
    system.collectNetworkSnapshot(), discoverDns(cfg), portalPromise, wifiPromise,
  ]);
  let hostsInfo;
  let hostsError = null;
  try { hostsInfo = hosts.inspectHosts(hosts.readHosts(cfg.hostsPath)); }
  catch (error) { hostsError = error.code || error.message; hostsInfo = { hasOwn: false, ownIps: [], hasLegacy: false, legacyIps: [] }; }
  const adapters = network.adapters || [];
  const adaptersUp = adapters.filter((a) => a.status === 'Up').length;
  const gatewayIp = network.routes?.[0]?.nextHop || null;
  const gatewayPing = gatewayIp && typeof system.pingHostDetailed === 'function'
    ? system.pingHostDetailed(gatewayIp, { count: 3, timeoutMs: 800 })
    : { reachable: false, sent: 0, received: 0, lossPercent: 100, avgMs: null };
  const gatewayReachable = gatewayIp ? gatewayPing.reachable : null;
  if (network.available) {
    network.adaptersUp = adaptersUp;
    network.gatewayIp = gatewayIp;
    network.gatewayReachable = gatewayReachable;
    network.gatewayPing = gatewayIp ? gatewayPing : null;
  }
  network.wifiInterfaces = Array.isArray(wifiInterfaces) ? wifiInterfaces : [];
  network.apipa = (network.ipv4Addresses || []).some((a) => String(a.address || '').startsWith('169.254.'));
  const extras = [];
  for (const ip of hostsInfo.ownIps) extras.push({ ip, source: 'DSH Campus API Fix 当前映射', priority: 0.5 });
  for (const ip of hostsInfo.legacyIps) extras.push({ ip, source: '旧脚本静态映射', priority: 1 });
  const ordered = candidateOrder(dns, cfg, extras);
  const prober = createProber(cfg);
  const results = await mapLimit(ordered, 4, (c) => prober.probe(c.ip));
  const now = Date.now();
  const statsCopy = { candidates: { ...state.candidates } };
  const candidates = ordered.map((c, i) => {
    const result = results[i] && results[i].kind
      ? results[i]
      : { ip: c.ip, kind: 'unverified', error: results[i]?.error || 'probe failed', detail: '探测程序内部错误', checkedAt: nowIso(), verified: false };
    statsCopy.candidates[c.ip] = updateCandidateStats(statsCopy, c.ip, result, now, cfg.reliability);
    return { ...c, result, stats: statsCopy.candidates[c.ip] };
  });
  const conflicts = system.findConflictingProcesses();
  const obs = { now, candidates, network, portal, dns: { ...dns, hostsFilePath: cfg.hostsPath }, hosts: { ...hostsInfo, error: hostsError }, conflicts };
  if (persistStats) {
    // Keep only recently seen candidates to stop the state file growing forever.
    for (const [ip, s] of Object.entries(statsCopy.candidates)) if (now - (s.lastSeen || 0) > 7 * 86400000) delete statsCopy.candidates[ip];
    state.candidates = statsCopy.candidates;
    const internetProfile = (network.profiles || []).find((p) => p.ipv4 === 'Internet');
    if (internetProfile?.name && internetProfile?.alias) state.wifiProfile = { name: internetProfile.name, alias: internetProfile.alias, updatedAt: nowIso() };
    state.version = 2;
  }
  let connections = null;
  if (includeConnections) connections = system.inspectDshConnections();
  return { obs, prober, connections, elapsedMs: Date.now() - started };
}

function executeActions(actions, obs, state, cfg, { dryRun = false } = {}) {
  const results = [];
  const localTypes = new Set(['reconnect_wifi', 'restart_adapter', 'renew_dhcp']);
  for (const action of actions) {
    const base = { type: action.type, reason: action.reason, at: nowIso() };
    if (dryRun) { results.push({ ...action, ...base, ok: true, dryRun: true, detail: '演练模式：没有执行改动' }); continue; }
    try {
      if (localTypes.has(action.type) && !recovery.canAttemptRecovery(state, cfg, Date.now())) {
        const waitMs = recovery.cooldownRemainingMs(state, cfg, Date.now());
        results.push({ ...base, ok: false, detail: waitMs > 0 ? `本地恢复仍在退避期，约 ${Math.ceil(waitMs / 1000)} 秒后再试` : '最近一小时本地恢复尝试已达上限，未执行' });
        continue;
      }
      if (action.type === 'pin_hosts') {
        if (!cfg.repair.manageHosts) { results.push({ ...base, ok: false, detail: '配置禁止修改 hosts' }); continue; }
        const access = hosts.checkHostsWritable(cfg.hostsPath);
        if (!access.ok) { results.push({ ...base, ok: false, detail: `无法写入 hosts（${access.error}）。请用管理员身份运行 Start-AutoFix.cmd。` }); continue; }
        const before = hosts.readHosts(cfg.hostsPath);
        const beforeInfo = hosts.inspectHosts(before);
        const now = Date.now();
        if (!state.baseline) {
          ensureDir(cfg.paths.backups);
          const backupFile = path.join(cfg.paths.backups, `hosts-original-${now}.bak`);
          fs.writeFileSync(backupFile, before, 'utf8');
          state.baseline = { content: before, sha256: sha256(before), capturedAt: nowIso(), backupFile };
        }
        const adoptedLegacy = cfg.repair.adoptLegacyBlock && beforeInfo.hasLegacy;
        if (adoptedLegacy) state.adoptedLegacy = true;
        const next = hosts.renderHosts(before, { primaryIp: action.ip, host: cfg.targetHost, adoptLegacy: cfg.repair.adoptLegacyBlock });
        const historyFile = path.join(cfg.paths.backups, `hosts-before-${now}.bak`);
        fs.writeFileSync(historyFile, before, 'utf8');
        hosts.writeHosts(cfg.hostsPath, next);
        const verify = hosts.inspectHosts(hosts.readHosts(cfg.hostsPath));
        const correct = verify.hasOwn && verify.ownIps[0] === action.ip;
        let dnsFlushed = false;
        if (cfg.repair.flushDns) dnsFlushed = system.flushDns().ok;
        const previous = state.pinnedIp;
        state.pinnedIp = action.ip;
        state.lastActionAt = now;
        state.actionHistory.unshift({ at: nowIso(), type: 'pin_hosts', from: previous, to: action.ip, reason: action.reason, adoptedLegacy, correct });
        state.actionHistory = state.actionHistory.slice(0, 100);
        const result = { ...base, ok: correct, from: previous, to: action.ip, primaryIp: action.ip, adoptedLegacy, dnsFlushed, hostsVerified: correct };
        results.push(result);
        logEvent(cfg, correct ? 'info' : 'error', 'repair_pin_hosts', { ok: correct, from: previous, to: action.ip, reason: action.reason, adoptedLegacy, dnsFlushed, historyFile });
      } else if (action.type === 'reconnect_wifi') {
        if (!cfg.repair.allowWifiReconnect || !action.profile || !action.alias) {
          results.push({ ...base, ok: false, detail: '未启用 Wi‑Fi 重连或缺少已保存的配置/接口名，未执行' });
          continue;
        }
        const now = Date.now();
        const budget = recovery.recordRecoveryAttempt(state, action.type, now, cfg);
        const r = system.reconnectWifi(action.profile, action.alias);
        state.lastActionAt = now;
        state.lastRecoveryOutcome = { at: nowIso(), type: action.type, ok: !!r.ok };
        results.push({ ...base, ok: !!r.ok, profile: action.profile, alias: action.alias, detail: r.detail || r.error, cooldownSec: budget.delaySec, attemptsLastHour: budget.attemptsLastHour });
        logEvent(cfg, r.ok ? 'info' : 'warn', 'repair_reconnect_wifi', { ok: !!r.ok, alias: action.alias, detail: safe(r.detail || r.error) });
      } else if (action.type === 'restart_adapter') {
        if (!cfg.repair.allowAdapterRestart) { results.push({ ...base, ok: false, detail: 'allowAdapterRestart=false，未重启网卡' }); continue; }
        const now = Date.now();
        const budget = recovery.recordRecoveryAttempt(state, action.type, now, cfg);
        const r = system.restartAdapter(action.name);
        state.lastActionAt = now;
        state.lastRecoveryOutcome = { at: nowIso(), type: action.type, ok: !!r.ok };
        results.push({ ...base, ok: !!r.ok, adapter: action.name, detail: r.error, cooldownSec: budget.delaySec, attemptsLastHour: budget.attemptsLastHour });
        logEvent(cfg, r.ok ? 'info' : 'warn', 'repair_restart_adapter', { ok: !!r.ok, adapter: action.name });
      } else if (action.type === 'renew_dhcp') {
        if (!cfg.repair.allowDhcpRenew) { results.push({ ...base, ok: false, detail: 'allowDhcpRenew=false，未刷新 DHCP 租约' }); continue; }
        const now = Date.now();
        const budget = recovery.recordRecoveryAttempt(state, action.type, now, cfg);
        const r = system.renewDhcp(action.alias);
        state.lastActionAt = now;
        state.lastRecoveryOutcome = { at: nowIso(), type: action.type, ok: !!r.ok };
        results.push({ ...base, ok: !!r.ok, alias: action.alias, detail: r.detail || r.error, cooldownSec: budget.delaySec, attemptsLastHour: budget.attemptsLastHour });
        logEvent(cfg, r.ok ? 'info' : 'warn', 'repair_renew_dhcp', { ok: !!r.ok, alias: action.alias, detail: safe(r.detail || r.error) });
      } else if (action.type === 'open_portal') {
        // Captive-portal redirects come from the local network. Automatic
        // browser launch is therefore disabled in the repair engine; the user
        // can run `portal --open` after inspecting the shown hostname.
        results.push({ ...base, ok: false, detail: '为防止不可信门户诱导打开钓鱼页，诊断/守护不自动打开登录地址；请核对域名后运行 portal --open。' });
      } else {
        results.push({ ...base, ok: false, detail: `未知修复动作：${action.type}` });
      }
    } catch (error) {
      results.push({ ...base, ok: false, detail: redact(error.code ? `${error.code}: ${error.message}` : error.message) });
      logEvent(cfg, 'error', 'repair_action_failed', { action: action.type, error: redact(error.message) });
    }
  }
  return results;
}

function safe(value) { return redact(value).slice(0, 300); }
function reportPortal(portal) {
  if (!portal || typeof portal !== 'object') return portal;
  const { loginUrlRaw: _doNotPersist, ...safePortal } = portal;
  return safePortal;
}

// A failed or repaired connection gets a quick independent confirmation.
// Stable operation stays on the slower regular inspection cadence.
const FAST_RETRY_VERDICTS = new Set([
  'dns_selects_bad_node', 'pinned_node_unhealthy', 'pinned_probe_failed',
  'no_reliable_alternative', 'system_dns_failed', 'local_network_down',
  'dhcp_lease_issue', 'captive_portal', 'upstream_or_path_outage',
]);

function nextCheck(cfg, verdict, { failedAction = false } = {}) {
  const fast = FAST_RETRY_VERDICTS.has(verdict) || failedAction;
  const intervalSec = Math.max(10, Number(cfg.intervalSec) || 30);
  const retrySec = Math.max(1, Number(cfg.retrySec) || 15);
  return { ms: (fast ? retrySec : intervalSec) * 1000, reason: fast ? 'retry_after_failure' : 'regular_interval', waitSec: fast ? retrySec : intervalSec, intervalSec, retrySec };
}

async function runOnce(cfg, command, options = {}) {
  const state = loadState(cfg);
  const dryRun = !!options.dryRun;
  const persistStats = ['repair', 'guard'].includes(command) && !dryRun;
  let gathered = null;
  let decision = null;
  let quick = false;
  if (command === 'guard' && persistStats && quickCheckPolicy(cfg).adaptive && options.fullScan !== true) {
    let hostsInfo = null;
    try { hostsInfo = hosts.inspectHosts(hosts.readHosts(cfg.hostsPath)); } catch {}
    const quickAt = Date.now();
    const pinned = canQuickCheck(cfg, state, hostsInfo, command, options, quickAt);
    if (pinned) {
      try {
        const prober = createProber(cfg);
        const result = await prober.probe(pinned);
        if (result && result.kind === 'healthy') {
          const obs = quickObservation(cfg, state, hostsInfo, pinned, result, Date.now());
          const quickDecision = evaluate(obs, state, cfg);
          if (quickDecision.verdict === 'healthy_pinned' && quickDecision.actions.length === 0) {
            gathered = { obs, prober, connections: null, elapsedMs: Date.now() - quickAt, quick: true };
            decision = quickDecision;
            quick = true;
          }
        }
      } catch {
        // A fast-path error is never a health conclusion. Gather full context.
      }
    }
  }
  if (!quick) {
    gathered = await gather(cfg, state, { includeConnections: command === 'diagnose', persistStats });
    decision = evaluate(gathered.obs, state, cfg);
  }
  const canAuto = command === 'repair' || (command === 'guard' && cfg.repair.auto);
  let actionResults = [];
  if (canAuto && !dryRun && decision.actions.length) {
    actionResults = executeActions(decision.actions, gathered.obs, state, cfg, { dryRun: false });
  } else if (decision.actions.length) {
    actionResults = executeActions(decision.actions, gathered.obs, state, cfg, { dryRun: true });
  }
  const healthyVerdict = (v) => v === 'healthy_no_override' || v === 'healthy_stable';
  if (healthyVerdict(decision.verdict) && (state.consecutiveRecoveries || 0) > 0) recovery.resetRecovery(state, Date.now());
  state.lastVerdict = decision.verdict;
  state.runCount = (state.runCount || 0) + 1;
  // Local recovery commands only acknowledge that a request was accepted.
  // Wait briefly, then independently re-check links, portal and real API
  // reachability. Never report "fixed" just because netsh/ipconfig returned 0.
  let verification = null;
  const attemptedLocal = actionResults.some((r) => r.dryRun !== true && ['reconnect_wifi', 'restart_adapter', 'renew_dhcp'].includes(r.type) && r.cooldownSec !== undefined);
  if (attemptedLocal) {
    if (persistStats) saveState(cfg, state);
    const waitMs = Math.max(0, Number(cfg.repair.postActionCheckSec) || 0) * 1000;
    if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
    const check = await gather(cfg, state, { includeConnections: false, persistStats });
    const after = evaluate(check.obs, state, cfg);
    if (healthyVerdict(after.verdict) && (state.consecutiveRecoveries || 0) > 0) recovery.resetRecovery(state, Date.now());
    verification = {
      checkedAt: nowIso(), elapsedMs: check.elapsedMs,
      verdict: after.verdict, summary: after.summary,
      recovered: !LOCAL_VERDICTS.has(after.verdict),
      notes: after.notes, suggestions: after.suggestions,
      plannedActions: after.actions,
      probe: { strategy: check.prober.strategy, mode: check.prober.getMode() },
      network: check.obs.network,
      portal: reportPortal(check.obs.portal),
      candidates: check.obs.candidates.map((c) => ({ ip: c.ip, priority: c.priority, sources: c.sources, result: c.result, stats: c.stats })),
    };
    state.lastRecoveryOutcome = { ...(state.lastRecoveryOutcome || {}), verifiedAt: verification.checkedAt, recovered: verification.recovered, verificationVerdict: after.verdict };
    state.lastVerdict = after.verdict;
  }
  const finalVerdict = verification ? verification.verdict : decision.verdict;
  if (persistStats) {
    if (command === 'guard') {
      state.lastCheckMode = quick ? 'quick' : 'full';
      if (quick) state.lastQuickCheckAt = Date.now();
      else {
        state.lastDeepCheckAt = Date.now();
        state.lastFullScanOk = finalVerdict === 'healthy_pinned' && actionResults.every((a) => a.ok !== false);
      }
    }
    saveState(cfg, state);
  }
  const failedAction = actionResults.some((r) => r.ok === false && r.type === 'pin_hosts');
  const wait = nextCheck(cfg, finalVerdict, { failedAction });
  const report = {
    schema: 2, app: 'DSH Campus API Fix', version: VERSION,
    id: `${Date.now()}-${process.pid}`,
    generatedAt: nowIso(),
    command, dryRun, elapsedMs: gathered.elapsedMs,
    checkMode: quick ? 'quick' : 'full',
    deepCheckSec: quickCheckPolicy(cfg).deepCheckSec,
    hostInfo: system.hostInfo(!!cfg.privacy?.includeHostname),
    probe: { strategy: gathered.prober.strategy, mode: gathered.prober.getMode(), credentialSource: loadCredentials(cfg).source },
    verdict: decision.verdict, summary: decision.summary, notes: decision.notes,
    plannedActions: decision.actions, actionResults,
    suggestions: decision.suggestions,
    portal: reportPortal(gathered.obs.portal),
    network: gathered.obs.network,
    dns: gathered.obs.dns,
    candidates: gathered.obs.candidates.map((c) => ({ ip: c.ip, priority: c.priority, sources: c.sources, result: c.result, stats: c.stats })),
    hosts: { path: cfg.hostsPath, ...gathered.obs.hosts },
    conflicts: gathered.obs.conflicts,
    dshConnections: gathered.connections,
    verification,
    nextCheckMs: wait.ms,
    schedule: {
      intervalSec: wait.intervalSec,
      retrySec: wait.retrySec,
      waitSec: wait.waitSec,
      reason: wait.reason,
    },
    state: {
      pinnedIp: state.pinnedIp, adoptedLegacy: state.adoptedLegacy, baselineCaptured: !!state.baseline,
      wifiProfile: state.wifiProfile?.name || null,
      recovery: {
        consecutive: state.consecutiveRecoveries || 0,
        attemptsLastHour: recovery.recentAttempts(state, Date.now()).length,
        nextAt: state.nextRecoveryAt || 0,
      },
    },
  };
  return { report, state, decision };
}

function rollbackHosts(cfg, { dryRun = false } = {}) {
  const state = loadState(cfg);
  const current = hosts.readHosts(cfg.hostsPath);
  const info = hosts.inspectHosts(current);
  if (!state.baseline) {
    if (info.hasOwn) {
      // A managed block exists without state (e.g. data directory was removed).
      const base = hosts.stripOwn(current);
      if (!dryRun) { hosts.writeHosts(cfg.hostsPath, base); if (cfg.repair.flushDns) system.flushDns(); }
      return { ok: true, restored: !dryRun, detail: '没有找到原始备份，已移除 DSH Campus API Fix 管理的 hosts 段，其余内容保持不变。', dryRun };
    }
    return { ok: true, restored: false, detail: '没有由 DSH Campus API Fix 管理的 hosts 改动，无需回滚。', dryRun };
  }
  if (dryRun) return { ok: true, restored: false, dryRun: true, detail: `将把 hosts 恢复为 ${state.baseline.capturedAt} 保存的原文（SHA-256 ${state.baseline.sha256.slice(0, 12)}…）。` };
  const currentWithoutOwn = hosts.stripOwn(current);
  // Ignore the old script's block on both sides when deciding whether some
  // third party edited hosts after our baseline. Adopting that block was our
  // known change, so the original baseline can still be restored byte-for-byte.
  // The managed block is separated by blank lines; trailing blank lines left
  // behind after removing it are formatting, not third-party edits.
  const residual = (text) => hosts.removeMarkerBlock(text, hosts.LEGACY_BEGIN, hosts.LEGACY_END).text.replace(/(?:\r?\n)+$/, '');
  const currentResidual = residual(currentWithoutOwn);
  const baselineResidual = residual(state.baseline.content);
  if (currentResidual !== baselineResidual) {
    // Someone else edited hosts after our baseline. Do not clobber their edits.
    hosts.writeHosts(cfg.hostsPath, currentWithoutOwn);
    if (cfg.repair.flushDns) system.flushDns();
    return { ok: true, restored: false, detail: 'hosts 在备份后还有别的程序改动；已只移除 DSH Campus API Fix 的段，保留其他新改动。原始完整备份仍保存在备份目录。', dryRun };
  }
  fs.writeFileSync(state.baseline.backupFile || path.join(cfg.paths.backups, 'hosts-original.bak'), state.baseline.content, 'utf8');
  hosts.restoreHosts(cfg.hostsPath, state.baseline.content);
  if (cfg.repair.flushDns) system.flushDns();
  state.pinnedIp = null;
  state.baseline = null;
  state.adoptedLegacy = false;
  state.lastActionAt = Date.now();
  state.actionHistory.unshift({ at: nowIso(), type: 'rollback_hosts', detail: 'restored baseline' });
  saveState(cfg, state);
  logEvent(cfg, 'info', 'rollback_hosts', { restored: true });
  return { ok: true, restored: true, detail: 'hosts 已恢复为 DSH Campus API Fix 接管前的完整原文，并刷新 DNS 缓存。', dryRun };
}

function acquireLock(cfg) {
  ensureDir(cfg.paths.data);
  const file = cfg.paths.lock;
  try {
    const old = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (old.pid && old.pid !== process.pid) {
      try { process.kill(old.pid, 0); return { ok: false, holder: old }; } catch {}
    }
  } catch {}
  fs.writeFileSync(file, JSON.stringify({ pid: process.pid, startedAt: nowIso() }), 'utf8');
  return { ok: true };
}

function releaseLock(cfg) {
  try {
    const cur = JSON.parse(fs.readFileSync(cfg.paths.lock, 'utf8'));
    if (cur.pid === process.pid) fs.unlinkSync(cfg.paths.lock);
  } catch {}
}

module.exports = {
  defaultState, loadState, saveState, logEvent, updateCandidateStats, mapLimit, gather, executeActions, runOnce,
  rollbackHosts, acquireLock, releaseLock, nextCheck, quickCheckPolicy, canQuickCheck, quickObservation, FAST_RETRY_VERDICTS,
};
