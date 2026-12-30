'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { ensureDir, writeJsonAtomic, appendJsonl, localTime, redactValue } = require('./util');
const { version: VERSION } = require('../package.json');
const { profileOf, isCoolingDown } = require('./reliability');

const VERDICT_LABEL = {
  healthy_no_override: '当前健康，无需改动',
  healthy_stable: '固定线路持续稳定',
  healthy_pinned: '当前固定节点健康',
  dns_selects_bad_node: 'DNS 轮询到不健康节点',
  pinned_node_unhealthy: '当前节点失效，自动切换',
  no_reliable_alternative: '备选节点不稳定，暂不切换',
  pinned_probe_failed: '固定节点探测失败，继续观察',
  system_dns_failed: '系统 DNS 没给出可用答案',
  legacy_override_adoption: '接管旧脚本的静态 hosts',
  proactive_pin: '主动固定最佳健康节点',
  local_network_down: '本地网络断开',
  dhcp_lease_issue: 'DHCP 没有拿到有效地址',
  captive_portal: '需要先登录校园网 / 热点门户',
  upstream_or_path_outage: '上游或整段出口不可达',
  probe_unverified: '真实健康度未验证',
  auth_or_quota_problem: '凭据、额度或接口配置异常',
  repair_blocked_due_conflict: '旧修复脚本仍在运行',
};

const PORTAL_LABEL = {
  online: '互联网直连正常',
  portal: '检测到认证门户拦截',
  suspect: 'HTTP 探针响应异常',
  inconclusive: '门户状态未能确认',
  disabled: '门户识别已关闭',
};

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function padVisible(value, width) {
  const s = String(value ?? '');
  // CJK glyphs occupy roughly two columns in a Windows terminal.
  let cols = 0;
  for (const ch of s) cols += /[\u1100-\uffff]/.test(ch) ? 2 : 1;
  return s + ' '.repeat(Math.max(0, width - cols));
}

function humanCandidateStatus(c, threshold) {
  const kind = c.result?.kind;
  if (kind === 'healthy') return '健康';
  if (kind === 'degraded') return (c.stats?.consecutiveFailures || 0) >= threshold ? '不健康' : '待确认';
  if (kind === 'unverified') return '未验证';
  if (kind === 'auth_error') return '凭据被拒';
  if (kind === 'config_error') return '响应异常';
  return '未知';
}

function reliabilityOf(candidate, cfg, now = Date.now()) {
  return {
    ...profileOf(candidate.stats || {}, cfg.reliability),
    coolingDown: isCoolingDown(candidate.stats, now),
  };
}

/**
 * Reports are saved and shared much more often than raw logs. Keep the rich
 * network snapshot in memory for decisions, but remove personal and local
 * identifiers before writing JSON/HTML. Techs can explicitly opt in with
 * privacy.includeHostname=true when they need the original host/path.
 */
function sanitizeReport(report, cfg = {}) {
  const clean = JSON.parse(JSON.stringify(report || {}));
  const reveal = cfg.privacy?.includeHostname === true;
  if (reveal) return redactValue(clean);
  if (clean.hostInfo) delete clean.hostInfo.hostname;
  if (clean.hosts) { delete clean.hosts.path; delete clean.hosts.backupFile; }
  if (clean.dns) delete clean.dns.hostsFilePath;
  delete clean.state?.wifiProfile;
  // Repair actions use the real SSID / adapter alias as their execution
  // target. Keep enough outcome information for the report without echoing
  // those identifiers or raw command output back to disk.
  const sanitizeActions = (list) => Array.isArray(list) ? list.map((a) => {
    if (!a || typeof a !== 'object') return a;
    const { profile: _profile, alias: _alias, name: _adapterName, detail: _detail, error: _error, ...safe } = a;
    return safe;
  }) : list;
  clean.plannedActions = sanitizeActions(clean.plannedActions);
  clean.actionResults = sanitizeActions(clean.actionResults);
  if (clean.verification) clean.verification.plannedActions = sanitizeActions(clean.verification.plannedActions);
  const sanitizeNetwork = (net) => {
    if (!net || typeof net !== 'object') return;
    delete net.gatewayIp;
    delete net.routes;
    delete net.dnsServers;
    delete net.ipv4Addresses;
    delete net.profiles;
    delete net.statistics;
    delete net.error; // can contain localized command output with interface names
    if (Array.isArray(net.wifiInterfaces)) {
      net.wifiInterfaces = net.wifiInterfaces.map((w) => ({
        state: w.state, signalPercent: w.signalPercent, radioType: w.radioType, channel: w.channel,
        receiveRate: w.receiveRate, transmitRate: w.transmitRate,
      }));
    }
    if (Array.isArray(net.adapters)) {
      // Localized adapter names/models can identify the machine and its
      // hardware. Preserve only a neutral ordinal plus link-level status.
      net.adapters = net.adapters.map((a, i) => ({ name: `网卡 ${i + 1}`, status: a.status, linkSpeed: a.linkSpeed, description: '' }));
    }
  };
  sanitizeNetwork(clean.network);
  if (clean.verification) sanitizeNetwork(clean.verification.network);
  // Portal redirects are untrusted. Keep only scheme+host+path in persisted
  // output; strip session parameters/fragments and never retain the raw URL.
  for (const p of [clean.portal, clean.verification?.portal]) {
    if (!p || typeof p !== 'object') continue;
    delete p.loginUrlRaw;
    if (p.loginUrl) p.loginUrl = sanitizeReportUrl(p.loginUrl);
    for (const key of ['probes', 'checks']) {
      if (!Array.isArray(p[key])) continue;
      for (const row of p[key]) {
        if (!row || typeof row !== 'object') continue;
        delete row.loginUrlRaw;
        delete row.loginUrl;
        // A configured probe URL may itself carry a token/query string.
        if (typeof row.url === 'string') {
          const safeUrl = sanitizeReportUrl(row.url);
          if (safeUrl) row.url = safeUrl;
          else delete row.url;
        }
      }
    }
  }
  // Conflict observation is useful without command-line arguments. DSH
  // socket observations are opt-in technical detail, hidden in saved reports.
  if (Array.isArray(clean.conflicts)) clean.conflicts = clean.conflicts.map((c) => ({ name: c?.name || 'unknown', kind: c?.kind || 'other', legacy: c?.legacy === true }));
  if (clean.dshConnections && Array.isArray(clean.dshConnections.connections) && clean.dshConnections.connections.length) {
    clean.dshConnections = { available: clean.dshConnections.available === true, connections: [], redacted: true };
  }
  clean.privacy = { ...(clean.privacy || {}), networkIdentifiersRedacted: true };
  return redactValue(clean);
}

function sanitizeReportUrl(value) {
  try {
    const u = new URL(value);
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return undefined;
    return `${u.origin}${u.pathname}`;
  } catch { return undefined; }
}

function renderText(report, cfg, { color = false } = {}) {
  const c = (code, text) => color ? `\x1b[${code}m${text}\x1b[0m` : text;
  const out = [];
  out.push(c('1;36', `DSH Campus API Fix ${VERSION} · 校园网与网络间歇故障诊断`));
  out.push(`时间：${localTime(report.generatedAt)}    命令：${report.command}${report.dryRun ? '（演练，不改动）' : ''}`);
  out.push(`巡检节奏：健康时每 ${report.schedule?.intervalSec ?? cfg.intervalSec} 秒 · 连接失败/切换后每 ${report.schedule?.retrySec ?? cfg.retrySec} 秒复测`);
  out.push('');
  out.push(c('1', `结论：${VERDICT_LABEL[report.verdict] || report.verdict}`));
  out.push(report.summary);
  if (report.probe?.mode) out.push(`真实健康探测方式：${report.probe.mode}${report.probe.strategy === 'unverified' ? '（只验证入口，不自动修复）' : ''}`);
  out.push('');
  out.push(c('1', '本地网络与门户'));
  const net = report.network || {};
  if (net.available === false) out.push(`  Windows 网络状态不可用：${net.error || net.reason || '未知原因'}`);
  else {
    out.push(`  物理网卡在线：${net.adaptersUp ?? 0} 个；默认网关：${net.gatewayIp || '无'}（ping ${net.gatewayReachable === true ? `通 ${net.gatewayPing?.avgMs ?? '—'}ms` : net.gatewayReachable === false ? '不通/被过滤' : '未测试'}）`);
    for (const a of net.adapters || []) out.push(`  - ${a.name}：${a.status}，${a.linkSpeed || ''}，${a.description || ''}`);
    for (const w of net.wifiInterfaces || []) out.push(`  - Wi‑Fi：${w.state || '未知状态'}，信号 ${w.signalPercent ?? '—'}%，${w.radioType || ''}，信道 ${w.channel ?? '—'}，接收 ${w.receiveRate ?? '—'} Mbps`);
    if (report.state?.wifiProfile) out.push(`  上次成功的 Wi‑Fi：${report.state.wifiProfile}`);
  }
  if (report.portal) {
    out.push(`  认证门户（${PORTAL_LABEL[report.portal.state] || report.portal.state}）：${report.portal.summary}`);
    if (report.portal.loginUrl) out.push(`  疑似登录入口：${report.portal.loginUrl}`);
  }
  out.push('');
  out.push(c('1', 'DNS 答案'));
  for (const src of report.dns?.sources || []) {
    out.push(`  ${src.ok ? '✓' : '✗'} ${src.name}（${src.server}）：${src.ok ? (src.ips?.join(', ') || '空答案') : (src.error || '失败')}`);
  }
  if (report.dns?.effective?.length) out.push(`  本机当前实际解析（受 hosts 影响）：${report.dns.effective.join(', ')}`);
  if (!(report.candidates || []).length) {
    out.push('');
    out.push('  本轮没有进行 API 节点健康探测：本地链路/认证存在前置问题，先修复它；此时改 hosts 没有依据。');
  } else {
    out.push('');
    out.push(c('1', '逐节点真实探测'));
    out.push(`  ${padVisible('IP', 17)}${padVisible('状态', 10)}${padVisible('耗时/响应', 20)}来源`);
    for (const x of report.candidates) {
      const r = x.result || {};
      const stat = humanCandidateStatus(x, cfg.failureThreshold);
      const response = r.status ? `HTTP ${r.status}` : (r.error || '—');
      const latency = r.ms != null ? `${r.ms}ms ` : '';
      out.push(`  ${padVisible(x.ip, 17)}${padVisible(stat, 10)}${padVisible(latency + response, 20)}${(x.sources || []).map((s) => s.name).join(' + ')}`);
      const rel = reliabilityOf(x, cfg);
      out.push(`    可靠性 ${Math.round(rel.score * 100)}%（${rel.label}，${rel.samples} 个样本${rel.coolingDown ? '，失败冷却中' : ''}）`);
      if (r.detail && stat !== '健康') out.push(`    └ ${r.detail}`);
    }
  }
  out.push('');
  out.push(c('1', 'hosts 与自动修复'));
  const hi = report.hosts || {};
  out.push(`  ${hi.path || '系统 hosts'}：${hi.error ? '读取失败 ' + hi.error : `DSH Campus API Fix ${hi.hasOwn ? '正在管理 ' + (hi.ownIps || []).join(', ') : '未写入'}；旧脚本段 ${hi.hasLegacy ? '存在 ' + (hi.legacyIps || []).join(', ') : '不存在'}`}`);
  const actions = report.actionResults?.length ? report.actionResults : report.plannedActions || [];
  if (!actions.length) out.push('  本轮没有计划本地恢复或 hosts 改动。');
  for (const a of actions) {
    let text = `  - ${a.type}`;
    if (a.type === 'pin_hosts') text += ` → ${a.ip || a.to}`;
    if (a.type === 'reconnect_wifi') text += ` → ${a.profile}`;
    if (a.type === 'restart_adapter') text += ` → ${a.name}`;
    if (a.type === 'renew_dhcp') text += ` → ${a.alias || '当前接口'}`;
    const status = a.dryRun ? '计划/演练' : (a.ok === true ? '命令已执行' : a.ok === false ? '失败' : '计划');
    out.push(`${text} [${status}]${a.reason ? '：' + a.reason : ''}`);
    if (a.detail) out.push(`    ${a.detail}`);
    if (a.cooldownSec) out.push(`    下次本地恢复将至少等待 ${a.cooldownSec} 秒；近一小时已尝试 ${a.attemptsLastHour} 次。`);
    if (a.type === 'pin_hosts' && a.ok && !a.dryRun) out.push('    已刷新 DNS 缓存；只影响之后新建的连接，已经断开或仍复用旧节点的调用不会被迁移。');
  }
  if (report.verification) {
    const v = report.verification;
    out.push('');
    out.push(c('1', `动作后独立复测（${localTime(v.checkedAt)}）`));
    out.push(`  结果：${VERDICT_LABEL[v.verdict] || v.verdict}${v.recovered ? ' ✓ 本地连接/认证已恢复' : ' — 仍需处理'}`);
    out.push(`  ${v.summary}`);
  }
  for (const n of report.notes || []) out.push(`  注：${n}`);
  out.push('');
  out.push(c('1', '原因与解决方法'));
  for (const s of report.suggestions || []) out.push(`  • ${s.title}：${s.text}`);
  if (report.dshConnections?.available) {
    const rows = report.dshConnections.connections || [];
    if (rows.length) {
      out.push('');
      out.push(c('1', 'DSH 当前已建立的 443 连接（被动观察）'));
      for (const x of rows) out.push(`  PID ${x.pid} → ${x.remote}:${x.remotePort}（本地端口 ${x.localPort}）`);
      out.push('  已建立的连接会继续使用原节点；改 hosts 不会迁移它，这也是修复后当前调用仍可能报错一次的原因。');
    }
  }
  out.push('');
  out.push('隐私：图形报告默认隐藏主机名、SSID、内网 IP/Gateway 等标识；凭据与密钥从不写入报告。');
  return out.join('\n');
}

function badge(text, kind) {
  return `<span class="badge ${esc(kind)}">${esc(text)}</span>`;
}

function htmlShell(report, cfg) {
  const net = report.network || {};
  const wifi = (net.wifiInterfaces || [])[0] || null;
  const candidates = report.candidates || [];
  const healthy = candidates.filter((x) => x.result?.kind === 'healthy').length;
  const degraded = candidates.filter((x) => x.result?.kind === 'degraded').length;
  const other = candidates.length - healthy - degraded;
  const portal = report.portal || { state: 'inconclusive', summary: '本次没有门户探测结果。', probes: [] };
  const portalTone = portal.state === 'online' ? 'ok' : portal.state === 'portal' ? 'bad' : portal.state === 'disabled' ? 'neutral' : 'warn';
  const vTone = ['healthy_no_override', 'healthy_stable', 'healthy_pinned'].includes(report.verdict)
    ? 'good' : ['local_network_down', 'upstream_or_path_outage', 'dhcp_lease_issue', 'auth_or_quota_problem', 'config_error', 'repair_blocked_due_conflict'].includes(report.verdict)
      ? 'danger' : 'warning';
  const actions = report.actionResults?.length ? report.actionResults : report.plannedActions || [];
  const executed = (report.actionResults || []).filter((a) => a.ok && !a.dryRun);
  const verification = report.verification || null;
  const topTone = verification ? (verification.recovered ? 'good' : 'danger') : (executed.length ? 'good' : vTone === 'good' ? 'good' : 'warning');
  const heroPill = verification ? (verification.recovered ? '恢复后复测通过' : '恢复后仍需处理') : executed.length ? '已执行恢复动作' : (report.dryRun && actions.length ? '修复计划预览' : '实时诊断快照');
  const label = VERDICT_LABEL[report.verdict] || report.verdict;
  const generated = localTime(report.generatedAt);
  const signal = Number.isFinite(wifi?.signalPercent) ? Number(wifi.signalPercent) : null;
  const signalTone = signal == null ? 'neutral' : signal >= 70 ? 'good' : signal >= 45 ? 'warning' : 'danger';
  const ping = net.gatewayPing || {};
  const gatewayText = net.gatewayReachable === true ? `可达 · ${ping.avgMs ?? '—'} ms` : net.gatewayReachable === false ? '未响应 ICMP' : '未测试';
  const gatewayDetail = ping.sent ? `发送 ${ping.sent} · 收到 ${ping.received} · 丢包 ${ping.lossPercent}%` : 'ICMP 也可能被校园网过滤，需结合门户与网关 ARP';
  const nodeTotal = candidates.length;
  const maxMs = Math.max(1, ...candidates.map((x) => Number(x.result?.ms) || 0));
  const isReveal = cfg.privacy?.includeHostname === true;

  const pipeline = [];
  const step = (kind, title, value, detail) => pipeline.push({ kind, title, value, detail });
  const adaptersUp = net.adaptersUp ?? (net.adapters || []).filter((a) => a.status === 'Up').length;
  step(adaptersUp > 0 ? 'ok' : 'bad', '设备网卡', adaptersUp > 0 ? `${adaptersUp} 个在线` : '没有在线网卡', adaptersUp > 0 ? 'Windows 检测到物理链路' : '先确认飞行模式、硬件开关或网线');
  if (wifi) {
    const good = signal != null && signal >= 70;
    step(signal == null ? 'neutral' : good ? 'ok' : signal >= 45 ? 'warn' : 'bad', '无线接入', signal == null ? '状态未知' : `信号 ${signal}%`, `${wifi.state || '状态未知'}${wifi.radioType ? ' · ' + wifi.radioType : ''}${wifi.receiveRate ? ' · ' + wifi.receiveRate + ' Mbps' : ''}`);
  } else {
    step(adaptersUp > 0 ? 'ok' : 'neutral', '无线接入', adaptersUp > 0 ? '未报告 Wi‑Fi 指标' : '无连接', '可能使用有线网络或无线接口未返回数据');
  }
  step(net.gatewayReachable === true ? 'ok' : net.gatewayReachable === false ? 'warn' : 'neutral', '默认网关', gatewayText, net.gatewayReachable === true ? '本地到出口的第一跳可达' : gatewayDetail);
  step(portal.state === 'online' ? 'ok' : portal.state === 'portal' ? 'bad' : portal.state === 'disabled' ? 'neutral' : 'warn', '认证 / 互联网', PORTAL_LABEL[portal.state] || portal.state, portal.state === 'online' ? '无凭据 HTTP 探测返回预期内容' : portal.state === 'portal' ? '真实请求可能被门户拦截，应先登录' : '请结合实际浏览器访问判断');
  step(healthy > 0 ? 'ok' : degraded > 0 ? 'bad' : other > 0 ? 'warn' : 'neutral', 'DeepSeek 健康', healthy > 0 ? `${healthy} 个节点已验证` : degraded > 0 ? `${degraded} 个节点失败` : '尚未形成结论', healthy > 0 ? '真实鉴权请求成功，可走自动修复' : '只有真实鉴权成功才算健康节点');

  const pipelineHtml = pipeline.map((p, i) => `<li class="hop ${esc(p.kind)}"><span class="hop-dot">${p.kind === 'ok' ? '✓' : p.kind === 'bad' ? '×' : p.kind === 'warn' ? '!' : '·'}</span><span class="hop-index">0${i + 1}</span><strong>${esc(p.title)}</strong><b>${esc(p.value)}</b><span>${esc(p.detail)}</span></li>`).join('');

  const verifyHtml = verification ? `<section class="verify ${verification.recovered ? 'passed' : 'failed'}">
    <div class="verify-mark">${verification.recovered ? '✓' : '!'}</div>
    <div class="verify-copy"><span class="eyebrow">动作后独立复测 · ${esc(localTime(verification.checkedAt))}</span>
    <h2>${verification.recovered ? '这一步已恢复，但服务是否可用以节点结果为准' : '动作已尝试，但复测仍未恢复'}</h2>
    <p>修复前：<b>${esc(label)}</b><span class="arrow">→</span>复测：<b>${esc(VERDICT_LABEL[verification.verdict] || verification.verdict)}</b></p>
    <p class="muted">${esc(verification.summary)}</p></div></section>` : '';

  const degradedNote = healthy === 0 && degraded > 0 && !['local_network_down', 'dhcp_lease_issue', 'captive_portal'].includes(report.verdict)
    ? `<aside class="notice warn"><span>!</span><div><strong>关键校验失败：HTTP 503 ≠ 节点可用</strong><p>本轮通过真实鉴权到达了上游，但健康校验未通过。程序不会据此改 hosts；请按下方建议处理线路/服务状态，稍后重试。</p></div></aside>` : '';

  const portalBanner = portal.state === 'portal' ? `<aside class="notice portal"><span>↗</span><div><strong>先完成校园网 / 热点认证，再诊断 DeepSeek</strong><p>${esc(portal.summary)}${portal.loginUrl ? ` 疑似入口：<code>${esc(portal.loginUrl)}</code>，也可以运行 <code>DSH-Campus-API-Fix.cmd portal</code> 由系统浏览器打开（地址已去除查询参数）。` : ' 请手动打开浏览器访问学校认证页。'}</p><p class="fine">DSH Campus API Fix 不会填写账号、密码或验证码，也不会绕过认证。</p></div></aside>`
    : portal.state === 'suspect' || portal.state === 'inconclusive' ? `<aside class="notice"><span>?</span><div><strong>门户识别未能下结论</strong><p>${esc(portal.summary)}</p></div></aside>` : '';

  const wifiCard = wifi ? `<div class="wifi-card"><div class="signal-ring ${signalTone}" style="--signal:${signal == null ? 0 : signal * 3.6}deg"><div><b>${signal == null ? '—' : signal + '%'}</b><span>信号强度</span></div></div><div class="wifi-meta"><span class="eyebrow">无线链路</span><h3>${wifi.ssid ? esc(wifi.ssid) : (signal == null ? '接口未提供信号强度' : 'Wi‑Fi 已连接')}</h3><p>${esc(wifi.state || '状态未知')}${wifi.authentication ? ' · ' + esc(wifi.authentication) : ''}</p><div class="chips">${wifi.radioType ? `<span>${esc(wifi.radioType)}</span>` : ''}${wifi.channel ? `<span>信道 ${esc(wifi.channel)}</span>` : ''}${wifi.receiveRate ? `<span>接收 ${esc(wifi.receiveRate)} Mbps</span>` : ''}${wifi.transmitRate ? `<span>发送 ${esc(wifi.transmitRate)} Mbps</span>` : ''}</div></div></div>` : '';

  const probeRows = candidates.map((x) => {
    const r = x.result || {};
    const stat = humanCandidateStatus(x, cfg.failureThreshold);
    const rel = reliabilityOf(x, cfg);
    const relTone = rel.coolingDown ? 'warn' : rel.tone;
    const kind = stat === '健康' ? 'ok' : ['待确认', '未验证'].includes(stat) ? 'warn' : 'bad';
    const ms = Number(r.ms);
    const width = Number.isFinite(ms) ? Math.max(4, Math.min(100, Math.round((ms / maxMs) * 100))) : 0;
    return `<tr><td><span class="ip-dot ${kind}"></span><code>${esc(x.ip)}</code></td><td>${badge(stat, kind)}</td><td>${badge(rel.label, relTone)}${rel.coolingDown ? ' ' + badge('冷却', 'warn') : ''}<div class="fine">${Math.round(rel.score * 100)}% · ${esc(rel.samples)} 个样本</div></td><td>${r.status ? 'HTTP ' + esc(r.status) : esc(r.error || '—')}</td><td><div class="latency"><span>${Number.isFinite(ms) ? esc(Math.round(ms)) + ' ms' : '—'}</span><i><em class="${kind}" style="width:${width}%"></em></i></div></td><td class="detail-cell">${esc(r.detail || '')}</td><td>${esc((x.sources || []).map((s) => s.name).join(' + '))}</td><td class="num">${esc(x.stats?.successes ?? 0)} <span>/</span> ${esc(x.stats?.failures ?? 0)} <span>/</span> ${esc(x.stats?.consecutiveFailures ?? 0)}</td></tr>`;
  }).join('');
  const nodeTable = probeRows ? `<div class="card table-card"><table><thead><tr><th>节点</th><th>健康判定</th><th>可靠性</th><th>响应</th><th>耗时</th><th>说明</th><th>发现来源</th><th>成功 / 失败 / 连败</th></tr></thead><tbody>${probeRows}</tbody></table></div>` : `<div class="empty-state"><span>∅</span><h3>本轮未探测 API 节点</h3><p>本地链路或认证尚未通过，程序不把这种情况误判为某个 DeepSeek 节点故障，也不会修改 hosts。</p></div>`;

  const dnsRows = (report.dns?.sources || []).map((s) => `<tr><td><strong>${esc(s.name)}</strong></td><td><code>${esc(s.server)}</code></td><td>${s.ok ? badge('解析成功', 'ok') : badge('解析失败', 'bad')}</td><td>${s.ok ? `<div class="ip-list">${(s.ips || []).map((ip) => `<code>${esc(ip)}</code>`).join('') || '<span class="muted">空答案</span>'}</div>` : esc(s.error || '失败')}</td></tr>`).join('');
  const effective = (report.dns?.effective || []).map((ip) => `<code>${esc(ip)}</code>`).join('');
  const portalProbeRows = (portal.probes || []).map((p) => `<div class="probe-result"><span class="probe-dot ${p.state === 'online' ? 'ok' : p.state === 'portal' ? 'bad' : 'warn'}"></span><div><strong>${esc(p.name || 'HTTP 探针')}</strong><span>${p.state === 'online' ? '返回预期内容' : p.state === 'portal' ? esc(p.reason || '需要认证') : esc(p.reason || '未形成结论')} · ${esc(p.ms ?? '—')} ms</span></div></div>`).join('');

  const actionList = actions.length ? actions.map((a) => {
    const status = a.dryRun ? '计划 / 演练' : (a.ok === true ? '命令已执行，待复测' : a.ok === false ? '执行失败' : '计划');
    const tone = a.dryRun ? 'warn' : a.ok === false ? 'bad' : 'ok';
    const target = a.type === 'pin_hosts' ? a.ip || a.to : a.type === 'reconnect_wifi' ? a.profile : a.type === 'restart_adapter' ? a.name : a.type === 'renew_dhcp' ? a.alias : '';
    const actionLabel = { pin_hosts: '固定健康节点', reconnect_wifi: '重连 Wi‑Fi', restart_adapter: '重启网卡', renew_dhcp: '刷新 DHCP 租约', open_portal: '打开门户' }[a.type] || a.type;
    return `<li><span class="action-icon ${tone}">${tone === 'ok' ? '✓' : tone === 'bad' ? '×' : '→'}</span><div><div class="action-head"><strong>${esc(actionLabel)}</strong>${target ? `<code>${esc(target)}</code>` : ''}${badge(status, tone === 'ok' ? 'ok' : tone === 'bad' ? 'bad' : 'warn')}</div>${a.reason ? `<p>${esc(a.reason)}</p>` : ''}${a.detail ? `<p class="fine">${esc(a.detail)}</p>` : ''}${a.cooldownSec ? `<p class="fine">退避 ${esc(a.cooldownSec)} 秒 · 近一小时第 ${esc(a.attemptsLastHour)} 次尝试</p>` : ''}</div></li>`;
  }).join('') : '<li class="quiet"><span class="action-icon neutral">✓</span><div><strong>本轮无需本地恢复或 hosts 改动</strong><p>只做无创检测；出现明确证据时才会执行修复。</p></div></li>';

  const advice = (report.suggestions || []).map((s, i) => `<article class="tip"><span class="tip-num">${String(i + 1).padStart(2, '0')}</span><div><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p></div></article>`).join('');

  const wifiDetails = (net.wifiInterfaces || []).map((w) => `<tr><td>${w.ssid ? esc(w.ssid) : '未显示名称'}</td><td>${esc(w.state || '—')}</td><td>${w.signalPercent != null ? esc(w.signalPercent) + '%' : '—'}</td><td>${esc(w.radioType || '—')}</td><td>${esc(w.channel ?? '—')}</td><td>${esc(w.receiveRate ?? '—')} / ${esc(w.transmitRate ?? '—')} Mbps</td></tr>`).join('');
  const adapterRows = (net.adapters || []).map((a) => `<tr><td>${esc(a.name)}</td><td>${esc(a.status)}</td><td>${esc(a.linkSpeed || '—')}</td><td>${esc(a.description || '')}</td></tr>`).join('');
  const hi = report.hosts || {};
  const ownText = hi.hasOwn ? '正在管理：' + (hi.ownIps || []).join(', ') : '未写入';
  const legacyText = hi.hasLegacy ? '存在：' + (hi.legacyIps || []).join(', ') : '不存在';
  const connectRows = (report.dshConnections?.connections || []).map((x) => `<tr><td>PID ${esc(x.pid)}</td><td><code>${esc(x.remote)}</code></td><td>${esc(x.remotePort)}</td><td>${esc(x.localPort)}</td></tr>`).join('');
  const notes = (report.notes || []).map((n) => `<li>${esc(n)}</li>`).join('');
  const hostMeta = !isReveal ? (report.hostInfo?.hostname ? `主机 ${esc(report.hostInfo.hostname)}` : '主机标识已隐藏') : `主机 ${esc(report.hostInfo?.hostname || '')}`;

  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(report.verdict)} · DSH Campus API Fix 网络诊断简报</title>
<style>
:root{--ink:#eff6ff;--muted:#94a9c4;--faint:#64809f;--line:rgba(151,184,224,.14);--card:rgba(13,29,50,.78);--card2:rgba(16,36,61,.64);--cyan:#62d9ff;--mint:#4ce0b3;--gold:#ffd166;--coral:#ff7a85;--violet:#9e9bff;--mono:"Cascadia Mono","SFMono-Regular",Consolas,monospace;--sans:"Microsoft YaHei UI","PingFang SC","Noto Sans SC","Segoe UI",sans-serif}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;color:var(--ink);font:15px/1.7 var(--sans);background:#06101e;background-image:radial-gradient(ellipse 70% 48% at 10% -10%,rgba(45,144,219,.28),transparent 70%),radial-gradient(ellipse 55% 42% at 100% 8%,rgba(84,72,190,.22),transparent 72%),radial-gradient(ellipse 60% 45% at 50% 110%,rgba(16,124,121,.18),transparent 70%);background-attachment:fixed;min-height:100vh}
body:before{content:"";position:fixed;inset:0;pointer-events:none;opacity:.22;background-image:linear-gradient(rgba(158,195,235,.09) 1px,transparent 1px),linear-gradient(90deg,rgba(158,195,235,.09) 1px,transparent 1px);background-size:52px 52px;mask-image:linear-gradient(to bottom,#000,transparent 82%)}
.page{position:relative;max-width:1220px;margin:0 auto;padding:30px 24px 48px}
.topbar{display:flex;align-items:center;justify-content:space-between;gap:18px;margin-bottom:24px}.brand{display:flex;align-items:center;gap:12px;text-decoration:none;color:var(--ink)}.logo{width:42px;height:42px;filter:drop-shadow(0 0 14px rgba(98,217,255,.32))}.brand b{font-size:19px;letter-spacing:.8px}.brand small{display:block;color:var(--faint);font-size:10px;letter-spacing:2.4px;text-transform:uppercase;line-height:1.3}.meta{display:flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:flex-end}.chip{display:inline-flex;align-items:center;gap:6px;padding:5px 11px;border-radius:100px;border:1px solid var(--line);background:rgba(11,25,44,.68);color:#bed3ea;font-size:12px;white-space:nowrap}.chip i{width:6px;height:6px;border-radius:50%;background:var(--cyan);box-shadow:0 0 8px var(--cyan);font-style:normal}
.hero{position:relative;overflow:hidden;border:1px solid rgba(133,187,236,.22);border-radius:26px;padding:34px 36px 30px;background:linear-gradient(135deg,rgba(20,48,79,.90),rgba(11,26,47,.91) 56%,rgba(21,29,65,.88));box-shadow:0 28px 80px rgba(0,0,0,.34),inset 0 1px 0 rgba(255,255,255,.06);animation:rise .55s ease both}
.hero:after{content:"";position:absolute;right:-100px;top:-140px;width:380px;height:380px;border-radius:50%;border:1px solid rgba(115,196,255,.12);box-shadow:0 0 0 40px rgba(115,196,255,.025),0 0 0 82px rgba(115,196,255,.02)}.hero.good{--tone:var(--mint);--tone-soft:rgba(76,224,179,.13);border-color:rgba(76,224,179,.26)}.hero.warning{--tone:var(--gold);--tone-soft:rgba(255,209,102,.13);border-color:rgba(255,209,102,.27)}.hero.danger{--tone:var(--coral);--tone-soft:rgba(255,122,133,.12);border-color:rgba(255,122,133,.27)}.hero-top{position:relative;z-index:1;display:flex;align-items:flex-start;justify-content:space-between;gap:24px}.eyebrow{display:block;color:var(--faint);font-size:10px;font-weight:700;letter-spacing:2px;text-transform:uppercase;margin-bottom:7px}.hero h1{position:relative;z-index:1;font-size:clamp(29px,4.3vw,48px);line-height:1.24;letter-spacing:-.8px;margin:13px 0 12px;font-weight:800}.hero .summary{position:relative;z-index:1;font-size:16px;color:#c9dbed;max-width:830px;margin:0 0 23px}.hero-pills{display:flex;gap:8px;flex-wrap:wrap}.pill{display:inline-flex;align-items:center;gap:7px;padding:5px 12px;border-radius:99px;font-size:12px;font-weight:600;background:var(--tone-soft);color:var(--tone);border:1px solid color-mix(in srgb,var(--tone) 30%,transparent)}.pill.dark{background:rgba(4,14,28,.42);border-color:var(--line);color:#a9c1dc}.status-orb{position:relative;flex:0 0 auto;width:92px;height:92px;display:grid;place-items:center;border-radius:50%;color:var(--tone);background:radial-gradient(circle at 35% 30%,rgba(255,255,255,.13),transparent 44%),var(--tone-soft);border:1px solid color-mix(in srgb,var(--tone) 40%,transparent);box-shadow:0 0 42px var(--tone-soft);font-size:34px;font-weight:700}.status-orb:before,.status-orb:after{content:"";position:absolute;inset:-11px;border:1px solid var(--tone);border-radius:50%;opacity:.18}.status-orb:after{inset:-23px;opacity:.06}.hero-foot{position:relative;z-index:1;display:flex;gap:18px;flex-wrap:wrap;margin-top:22px;padding-top:18px;border-top:1px solid var(--line);color:var(--faint);font-size:12px}.hero-foot b{color:#b9d1e8;font-weight:500}
.metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:13px;margin-top:17px}.metric{position:relative;padding:18px 19px;border:1px solid var(--line);border-radius:17px;background:var(--card);box-shadow:inset 0 1px 0 rgba(255,255,255,.035);overflow:hidden}.metric:after{content:"";position:absolute;right:-22px;bottom:-34px;width:88px;height:88px;border-radius:50%;background:var(--mint);opacity:.045}.metric .k{display:flex;align-items:center;gap:7px;font-size:11px;color:var(--muted);letter-spacing:.5px}.metric .k i{width:5px;height:5px;border-radius:50%;background:var(--cyan)}.metric b{display:block;font-size:27px;line-height:1.35;margin:5px 0 2px;font-weight:700;letter-spacing:-.5px}.metric small{font-size:11px;color:var(--faint)}.metric.good b{color:var(--mint)}.metric.warn b{color:var(--gold)}.metric.bad b{color:var(--coral)}
section{margin-top:30px}.section-head{display:flex;align-items:flex-end;justify-content:space-between;gap:14px;margin:0 3px 13px}.section-head h2{font-size:21px;letter-spacing:-.2px;margin:0;font-weight:700}.section-head p{margin:0;color:var(--faint);font-size:12px}.eyeline{display:flex;align-items:center;gap:8px}.eyeline:before{content:"";width:19px;height:2px;border-radius:2px;background:var(--cyan)}
.card{border:1px solid var(--line);border-radius:17px;background:var(--card);overflow:hidden;box-shadow:0 13px 38px rgba(0,0,0,.15)}.table-card{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:13px}th,td{padding:12px 14px;text-align:left;vertical-align:middle;border-bottom:1px solid var(--line)}th{font-size:10px;color:#91accb;letter-spacing:.8px;font-weight:600;background:rgba(4,15,29,.45);white-space:nowrap;text-transform:uppercase}tr:last-child td{border-bottom:0}tbody tr{transition:background .2s}tbody tr:hover{background:rgba(101,180,244,.035)}code{font-family:var(--mono);font-size:12px;color:#b8dcff;word-break:break-all}.num{font-family:var(--mono);font-size:12px;white-space:nowrap}.num span{color:#4e6b88}.badge{display:inline-flex;align-items:center;justify-content:center;padding:2px 9px;border-radius:99px;font-size:11px;font-weight:600;white-space:nowrap}.badge.ok{color:var(--mint);background:rgba(76,224,179,.115);border:1px solid rgba(76,224,179,.2)}.badge.bad{color:var(--coral);background:rgba(255,122,133,.11);border:1px solid rgba(255,122,133,.2)}.badge.warn{color:var(--gold);background:rgba(255,209,102,.105);border:1px solid rgba(255,209,102,.19)}.badge.neutral{color:#a7bdd5;background:rgba(152,180,215,.09);border:1px solid var(--line)}
.pipeline{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:0;overflow:hidden}.hop{position:relative;padding:21px 17px 20px;border-right:1px solid var(--line);display:flex;flex-direction:column;gap:3px;min-height:142px;background:linear-gradient(180deg,rgba(15,35,58,.4),transparent)}.hop:last-child{border-right:0}.hop:not(:last-child):after{content:"";position:absolute;right:-4px;top:31px;width:7px;height:7px;border-top:1px solid #6385a8;border-right:1px solid #6385a8;transform:rotate(45deg);background:#0d2038;z-index:2}.hop-dot{display:grid;place-items:center;width:24px;height:24px;border-radius:8px;font-size:12px;font-weight:800;margin-bottom:7px;background:rgba(162,189,220,.09);color:#a4bfdb;border:1px solid var(--line)}.hop.ok .hop-dot{color:#052117;background:var(--mint);border-color:transparent;box-shadow:0 0 18px rgba(76,224,179,.24)}.hop.bad .hop-dot{color:#2d080d;background:var(--coral);border-color:transparent;box-shadow:0 0 18px rgba(255,122,133,.24)}.hop.warn .hop-dot{color:#2e2002;background:var(--gold);border-color:transparent}.hop-index{font:10px var(--mono);color:#496684;letter-spacing:1px}.hop strong{font-size:12px;color:#c6dbef;font-weight:600}.hop b{font-size:15px;line-height:1.4}.hop>span:last-child{font-size:11px;color:var(--faint);line-height:1.55;margin-top:3px}
.notice{margin:15px 0 0;display:flex;gap:13px;align-items:flex-start;padding:15px 17px;border:1px solid var(--line);border-radius:15px;background:rgba(16,34,56,.6);color:#c2d6ea;font-size:13px}.notice>span{flex:0 0 28px;width:28px;height:28px;display:grid;place-items:center;border-radius:9px;background:rgba(255,209,102,.14);color:var(--gold);font-weight:800}.notice strong{display:block;font-size:14px;margin-bottom:2px;color:#e9f2fc}.notice p{margin:0}.notice.warn{border-color:rgba(255,209,102,.3);background:rgba(255,209,102,.06)}.notice.portal{border-color:rgba(255,122,133,.3);background:rgba(255,122,133,.06)}.notice.portal>span{background:rgba(255,122,133,.15);color:var(--coral)}.notice code{color:#d5eaff}.fine{font-size:11px!important;color:var(--faint)!important;line-height:1.6;margin-top:4px!important}
.verify{margin-top:17px;padding:20px 22px;border-radius:18px;display:flex;align-items:center;gap:18px;border:1px solid rgba(76,224,179,.25);background:linear-gradient(120deg,rgba(23,76,68,.34),rgba(13,34,49,.64))}.verify.failed{border-color:rgba(255,122,133,.28);background:linear-gradient(120deg,rgba(85,36,50,.31),rgba(28,29,48,.66))}.verify-mark{width:49px;height:49px;flex:0 0 auto;display:grid;place-items:center;border-radius:50%;font-size:23px;font-weight:800;color:var(--mint);background:rgba(76,224,179,.12);border:1px solid rgba(76,224,179,.31)}.verify.failed .verify-mark{color:var(--coral);background:rgba(255,122,133,.1);border-color:rgba(255,122,133,.3)}.verify h2{font-size:17px;margin:0 0 4px}.verify p{margin:1px 0;font-size:13px}.verify .arrow{margin:0 9px;color:var(--faint)}.verify b{color:#e7f8ff}.verify .eyebrow{margin-bottom:3px}
.two-col{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);gap:15px}.panel{padding:21px 22px}.panel h3{font-size:16px;margin:0 0 10px}.wifi-card{display:flex;align-items:center;gap:24px;padding:8px 4px}.signal-ring{--c:var(--cyan);width:125px;height:125px;flex:0 0 auto;border-radius:50%;display:grid;place-items:center;background:conic-gradient(var(--c) var(--signal),rgba(139,172,208,.11) 0);position:relative}.signal-ring:before{content:"";position:absolute;inset:8px;border-radius:50%;background:#0c1d33;box-shadow:inset 0 0 28px rgba(0,0,0,.24)}.signal-ring>div{position:relative;text-align:center}.signal-ring b{display:block;font:700 29px/1.1 var(--sans);color:#f4faff}.signal-ring span{font-size:10px;color:var(--faint);letter-spacing:.5px}.signal-ring.good{--c:var(--mint)}.signal-ring.warning{--c:var(--gold)}.signal-ring.danger{--c:var(--coral)}.signal-ring.neutral{--c:#6f8aa8}.wifi-meta h3{font-size:21px;letter-spacing:-.2px;margin:0 0 2px}.wifi-meta p{margin:0;color:var(--muted);font-size:13px}.chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:13px}.chips span{padding:4px 9px;border-radius:7px;background:rgba(131,172,217,.075);border:1px solid var(--line);font-size:11px;color:#acc6e1}.probe-list{display:flex;flex-direction:column;gap:4px;margin-top:6px}.probe-result{display:flex;align-items:flex-start;gap:10px;padding:8px 0;border-bottom:1px dashed var(--line)}.probe-result:last-child{border-bottom:0}.probe-dot{flex:0 0 auto;width:8px;height:8px;margin-top:6px;border-radius:50%;background:#8fa9c4}.probe-dot.ok{background:var(--mint);box-shadow:0 0 7px rgba(76,224,179,.5)}.probe-dot.bad{background:var(--coral)}.probe-dot.warn{background:var(--gold)}.probe-result strong{display:block;font-size:12px;color:#d5e7f9}.probe-result span:not(.probe-dot){font-size:11px;color:var(--faint);line-height:1.55}
.ip-dot{display:inline-block;width:6px;height:6px;border-radius:50%;margin-right:8px;vertical-align:2px;background:var(--faint)}.ip-dot.ok{background:var(--mint)}.ip-dot.warn{background:var(--gold)}.ip-dot.bad{background:var(--coral)}.latency{display:flex;align-items:center;gap:8px;white-space:nowrap;font:12px var(--mono);color:#c1d7ec}.latency i{display:block;width:46px;height:3px;border-radius:4px;background:rgba(140,171,210,.13);overflow:hidden}.latency em{display:block;height:100%;background:var(--cyan);border-radius:4px}.latency em.ok{background:var(--mint)}.latency em.warn{background:var(--gold)}.latency em.bad{background:var(--coral)}.detail-cell{min-width:180px;color:#a8c0da;line-height:1.55}.ip-list{display:flex;flex-wrap:wrap;gap:5px}.ip-list code{padding:2px 7px;background:rgba(111,178,239,.07);border:1px solid rgba(127,178,229,.11);border-radius:6px}.dns-foot{display:flex;flex-wrap:wrap;align-items:center;gap:7px;color:var(--faint);font-size:12px;margin:11px 3px 0}.dns-foot code{color:#a9d1f6;background:rgba(107,173,245,.08);border:1px solid var(--line);border-radius:6px;padding:1px 7px}.empty-state{padding:38px 24px;text-align:center;border:1px dashed rgba(145,179,218,.24);border-radius:17px;background:rgba(13,29,50,.43)}.empty-state>span{display:inline-grid;place-items:center;width:45px;height:45px;border-radius:50%;background:rgba(137,172,215,.09);color:var(--muted);font-size:24px}.empty-state h3{margin:11px 0 3px;font-size:16px}.empty-state p{margin:0 auto;color:var(--faint);font-size:13px;max-width:590px}
.action-list{list-style:none;margin:0;padding:6px 20px}.action-list li{display:flex;align-items:flex-start;gap:13px;padding:15px 0;border-bottom:1px solid var(--line)}.action-list li:last-child{border-bottom:0}.action-icon{flex:0 0 27px;width:27px;height:27px;border-radius:9px;display:grid;place-items:center;font-size:12px;font-weight:800;background:rgba(138,168,208,.09);color:#a7bdd6}.action-icon.ok{background:rgba(76,224,179,.12);color:var(--mint)}.action-icon.bad{background:rgba(255,122,133,.12);color:var(--coral)}.action-icon.warn{background:rgba(255,209,102,.12);color:var(--gold)}.action-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.action-head strong{font-size:14px}.action-list p{font-size:12px;color:var(--muted);margin:3px 0 0}.action-list .fine{margin-top:2px}.quiet p{margin-top:0!important}
.tips{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.tip{display:flex;gap:14px;align-items:flex-start;padding:17px 18px;border:1px solid var(--line);border-left:2px solid rgba(98,217,255,.58);border-radius:4px 15px 15px 4px;background:linear-gradient(120deg,rgba(16,37,62,.82),rgba(12,28,49,.62))}.tip-num{font:11px var(--mono);color:var(--cyan);letter-spacing:1px;margin-top:3px;opacity:.88}.tip h3{font-size:14px;margin:0 0 5px;color:#e3f0fe}.tip p{font-size:12.5px;line-height:1.75;margin:0;color:#a8c0d8}
details{margin-top:30px;border:1px solid var(--line);border-radius:16px;background:rgba(10,24,42,.52);overflow:hidden}summary{cursor:pointer;list-style:none;padding:16px 19px;font-size:13px;color:#bbd2e9;display:flex;justify-content:space-between;align-items:center;font-weight:600}summary::-webkit-details-marker{display:none}summary:after{content:"＋";font-size:17px;color:var(--faint);font-weight:400}details[open] summary:after{content:"−"}details[open] summary{border-bottom:1px solid var(--line)}.detail-body{padding:8px 19px 17px}.detail-body h4{font-size:12px;color:var(--muted);font-weight:600;margin:17px 0 7px;letter-spacing:.3px}.detail-body table{font-size:12px}.kv{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 20px;font-size:12px;color:#aac1da}.kv div{display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:4px 0}.kv b{color:#e1edf9;font-weight:500}.notes{margin:15px 2px 0;color:var(--faint);font-size:12px}.notes li{margin:3px 0}
footer{margin-top:32px;padding-top:17px;border-top:1px solid var(--line);display:flex;justify-content:space-between;gap:15px;flex-wrap:wrap;color:#5e7b9c;font-size:11px}footer b{color:#90aecf;font-weight:500}@keyframes rise{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}@media print{body{background:#fff;color:#111}body:before{display:none}.hero,.card,.metric,.tip,.notice{background:#fff;color:#111;box-shadow:none}.hero p,.muted,.tip p,.hero-foot{color:#333}.hero h1{color:#111}.page{padding:0}}
@media(max-width:940px){.metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.two-col{grid-template-columns:1fr}.pipeline{grid-template-columns:repeat(2,minmax(0,1fr))}.hop{border-bottom:1px solid var(--line)}.hop:nth-child(even){border-right:0}.hop:not(:last-child):after{display:none}.tips{grid-template-columns:1fr}}
@media(max-width:590px){.page{padding:19px 13px 32px}.topbar{align-items:flex-start}.meta{justify-content:flex-start}.hero{padding:25px 21px 22px;border-radius:21px}.hero-top{gap:12px}.status-orb{width:64px;height:64px;font-size:24px}.hero .summary{font-size:14px}.metrics{gap:9px}.metric{padding:14px}.metric b{font-size:22px}.pipeline{grid-template-columns:1fr}.hop{min-height:0;border-right:0}.section-head{align-items:flex-start;flex-direction:column;gap:2px}.panel{padding:20px 17px}.wifi-card{gap:17px}.signal-ring{width:108px;height:108px}.verify{align-items:flex-start;padding:18px}.kv{grid-template-columns:1fr}.tip{padding:15px}th,td{padding:10px 12px}}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
</style></head><body><main class="page">
<header class="topbar"><div class="brand"><svg class="logo" viewBox="0 0 48 48" fill="none" aria-hidden="true"><defs><linearGradient id="ng" x1="5" y1="3" x2="43" y2="45" gradientUnits="userSpaceOnUse"><stop stop-color="#62D9FF"/><stop offset="1" stop-color="#6789FF"/></linearGradient></defs><rect x="2" y="2" width="44" height="44" rx="14" fill="url(#ng)" opacity=".14"/><rect x="2.6" y="2.6" width="42.8" height="42.8" rx="13.5" stroke="url(#ng)" stroke-opacity=".6"/><path d="M10 28c4.3-5.4 8.5-5.4 12.8 0s8.5 5.4 12.8 0l2.4 2.8c-5.2 6.4-10.4 6.4-15.6 0-3.2-3.8-6.2-3.8-9.6 0L10 28Z" fill="url(#ng)"/><path d="M15 20.2c3-3.3 6-3.3 9 0s6 3.3 9 0" stroke="#B8F1FF" stroke-width="2.1" stroke-linecap="round"/><circle cx="24" cy="13" r="2.1" fill="#B8F1FF"/></svg><span><b>DSH Campus API Fix</b><small>Network Health Brief</small></span></div><div class="meta"><span class="chip"><i></i>本地生成 · 不上传遥测</span><span class="chip">v${esc(VERSION)} · ${esc(report.command)}${report.dryRun ? ' · 演练' : ''}</span></div></header>

<section class="hero ${esc(topTone)}" aria-label="诊断结论">
<div class="hero-top"><div><span class="eyebrow">DIAGNOSIS / ${esc(report.verdict)}</span><div class="hero-pills"><span class="pill">${esc(heroPill)}</span><span class="pill dark">${esc(generated)}</span></div><h1>${esc(label)}</h1><p class="summary">${esc(report.summary)}</p></div><div class="status-orb" aria-hidden="true">${topTone === 'good' ? '✓' : topTone === 'danger' ? '!' : '↗'}</div></div>
<div class="hero-foot"><span>真实探测 <b>${esc(report.probe?.mode || '未知')}</b></span><span>策略 <b>${esc(report.probe?.strategy || '未知')}</b></span><span>巡检节奏 <b>${esc(report.schedule?.intervalSec ?? cfg.intervalSec)}s / 失败 ${esc(report.schedule?.retrySec ?? cfg.retrySec)}s 复测</b></span><span>耗时 <b>${esc(report.elapsedMs ?? '—')} ms</b></span><span>${hostMeta}</span><span>Node <b>${esc(report.hostInfo?.node || '—')}</b></span></div>
</section>

<div class="metrics">
<div class="metric ${adaptersUp > 0 ? 'good' : 'bad'}"><div class="k"><i></i>本地链路</div><b>${esc(adaptersUp)} 个网卡在线</b><small>${net.available === false ? 'Windows 网络查询不可用' : esc(gatewayDetail)}</small></div>
<div class="metric ${signalTone === 'good' ? 'good' : signalTone === 'warning' ? 'warn' : signalTone === 'danger' ? 'bad' : ''}"><div class="k"><i></i>无线信号</div><b>${signal == null ? '未报告' : esc(signal) + '%'}</b><small>${wifi ? esc([wifi.radioType, wifi.channel ? '信道 ' + wifi.channel : ''].filter(Boolean).join(' · ') || wifi.state || 'Wi‑Fi') : '未检测到无线接口指标'}</small></div>
<div class="metric ${healthy > 0 ? 'good' : degraded > 0 ? 'bad' : ''}"><div class="k"><i></i>DeepSeek 真实探测</div><b>${healthy} 个节点健康</b><small>${nodeTotal} 个候选 · ${degraded} 个失败 · ${other} 个待确认/未验证</small></div>
<div class="metric ${portalTone === 'ok' ? 'good' : portalTone === 'bad' ? 'bad' : portalTone === 'warn' ? 'warn' : ''}"><div class="k"><i></i>认证门户</div><b>${esc(PORTAL_LABEL[portal.state] || '未检查')}</b><small>优先排除本地认证，再判断 DNS / 上游</small></div>
</div>

${verifyHtml}
${portalBanner}
${degradedNote}

<section><div class="section-head"><h2>从网卡到 DeepSeek：五段链路</h2><p>先看哪一段断，再决定是否需要改 DNS / hosts</p></div><ol class="card pipeline">${pipelineHtml}</ol></section>

<section><div class="section-head"><h2>无线接入健康</h2><p>信号强度、协商速率与门户检查均不会修改网络设置</p></div><div class="two-col">
<div class="card panel">${wifiCard || '<div class="wifi-card"><div class="signal-ring neutral" style="--signal:0deg"><div><b>—</b><span>无 Wi‑Fi 指标</span></div></div><div class="wifi-meta"><span class="eyebrow">无线链路</span><h3>未报告无线接口</h3><p>可能使用有线连接、无线服务未返回数据，或当前系统不是 Windows。</p></div></div>'}</div>
<div class="card panel"><span class="eyebrow">CAPTIVE PORTAL CHECK</span><h3>${esc(PORTAL_LABEL[portal.state] || '认证门户检查')}</h3><p class="muted" style="font-size:12px;margin:0 0 4px">${esc(portal.summary || '')}</p><div class="probe-list">${portalProbeRows || '<p class="fine">本次没有可展示的无凭据探针结果。</p>'}</div></div>
</div></section>

<section><div class="section-head"><h2>逐节点真实探测</h2><p>只有鉴权真实成功才算「健康」；可靠性综合历史成功/失败，失败节点短暂冷却，避免在抖动节点间来回切换</p></div>${nodeTable}</section>

<section><div class="section-head"><h2>DNS：同一个域名可能得到不同节点</h2><p>系统解析绕过 hosts 单独查询；下面才是各解析器的回答</p></div><div class="card table-card"><table><thead><tr><th>解析器</th><th>服务器</th><th>结果</th><th>A 记录</th></tr></thead><tbody>${dnsRows || '<tr><td colspan="4">没有 DNS 结果</td></tr>'}</tbody></table></div><div class="dns-foot">本机实际解析（受 hosts 影响）：${effective || '<span>—</span>'}</div></section>

<section><div class="section-head"><h2>本轮恢复动作</h2><p>${actions.length ? '每个动作都受权限、退避和复测约束' : '证据不足时，克制比乱修更重要'}</p></div><div class="card"><ol class="action-list">${actionList}</ol></div></section>

<section><div class="section-head"><h2>为什么会这样，以及怎么处理</h2><p>按当前结论生成的针对性建议</p></div><div class="tips">${advice || '<article class="tip"><span class="tip-num">01</span><div><h3>暂无额外建议</h3><p>当前没有需要特别处理的事项。</p></div></article>'}</div></section>

<details><summary>技术详情 · hosts、网卡与连接观察</summary><div class="detail-body">
<div class="kv"><div><b>hosts</b><span>${isReveal ? esc(hi.path || '系统 hosts') : '系统 hosts（路径已隐藏）'}: ${hi.error ? '读取失败 ' + esc(hi.error) : `DSH Campus API Fix ${esc(ownText)}；旧脚本段 ${esc(legacyText)}`}</span></div><div><b>回滚备份</b><span>${report.state?.baselineCaptured ? '已保存，可用 rollback 恢复' : '尚未接管，无需备份'}</span></div><div><b>上次成功网络</b><span>${esc(report.state?.wifiProfile || '未记录')}</span></div><div><b>本地恢复计数</b><span>连续 ${esc(report.state?.recovery?.consecutive ?? 0)} 次 · 近一小时 ${esc(report.state?.recovery?.attemptsLastHour ?? 0)} 次</span></div></div>
${adapterRows ? `<h4>物理网卡</h4><div class="card table-card"><table><thead><tr><th>名称</th><th>状态</th><th>速率</th><th>型号</th></tr></thead><tbody>${adapterRows}</tbody></table></div>` : ''}
${wifiDetails ? `<h4>无线接口明细</h4><div class="card table-card"><table><thead><tr><th>网络 / 接口</th><th>状态</th><th>信号</th><th>制式</th><th>信道</th><th>接收 / 发送</th></tr></thead><tbody>${wifiDetails}</tbody></table></div>` : ''}
${connectRows ? `<h4>DSH 已建立的 443 连接（被动观察）</h4><div class="card table-card"><table><thead><tr><th>进程</th><th>目的节点</th><th>目的端口</th><th>本地端口</th></tr></thead><tbody>${connectRows}</tbody></table></div><p class="fine">已建立的 TCP 连接不会因为改 hosts 自动迁移。修复帮助之后的新请求；当前等待中的请求可能已经失败。</p>` : ''}
${notes ? `<ul class="notes">${notes}</ul>` : ''}
</div></details>
<footer><span><b>DSH Campus API Fix ${esc(VERSION)}</b> · 只为诊断读取最低限度信息，不保存密码/API Key/账号令牌。</span><span>凭据只允许发往 <b>${esc(report.dns?.host || 'api.deepseek.com')}</b> 的 TLS 验证连接 · 报告不包含凭据值。</span></footer>
</main></body></html>`;
}

function renderHtml(report, cfg) {
  return htmlShell(sanitizeReport(report, cfg), cfg || {});
}

function saveReport(cfg, report, options = {}) {
  const clean = sanitizeReport(report, cfg);
  ensureDir(cfg.paths.reports);
  // Between full scans a healthy guard can run many identical lightweight
  // checks. The UI reads latest.json, so do not regenerate the full HTML,
  // archive and history for every one of those checks.
  if (options.light === true) {
    writeJsonAtomic(cfg.paths.latestJson, clean);
    return { json: cfg.paths.latestJson, html: null, archive: null, light: true };
  }
  writeJsonAtomic(cfg.paths.latestJson, clean);
  const html = htmlShell(clean, cfg || {});
  const tmp = `${cfg.paths.latestHtml}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, html, 'utf8');
  try { fs.renameSync(tmp, cfg.paths.latestHtml); } catch { fs.copyFileSync(tmp, cfg.paths.latestHtml); try { fs.unlinkSync(tmp); } catch {} }
  const archive = path.join(cfg.paths.reports, `report-${localTime(report.generatedAt).replace(/[-: ]/g, '')}-${String(report.id).split('-').pop()}.json`);
  try { writeJsonAtomic(archive, clean); } catch {}
  try {
    const files = fs.readdirSync(cfg.paths.reports).filter((f) => /^report-\d+-\d+\.json$/.test(f)).sort();
    const keep = Math.max(1, cfg.reports?.keep || 20);
    for (const f of files.slice(0, Math.max(0, files.length - keep))) { try { fs.unlinkSync(path.join(cfg.paths.reports, f)); } catch {} }
  } catch {}
  try { appendJsonl(cfg.paths.history, { at: report.generatedAt, verdict: report.verdict, repaired: (report.actionResults || []).some((a) => a.ok && !a.dryRun), planned: report.plannedActions?.map((a) => a.type) || [], summary: report.summary }); } catch {}
  return { json: cfg.paths.latestJson, html: cfg.paths.latestHtml, archive };
}

module.exports = { VERDICT_LABEL, PORTAL_LABEL, esc, renderText, renderHtml, saveReport, humanCandidateStatus, reliabilityOf, sanitizeReport };
