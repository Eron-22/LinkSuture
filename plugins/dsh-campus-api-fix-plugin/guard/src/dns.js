'use strict';

const dns = require('node:dns');
const { spawnSync } = require('node:child_process');
const { nowIso } = require('./util');

async function queryWindowsDns(host, timeoutMs) {
  if (process.platform !== 'win32' || !/^[a-zA-Z0-9.-]+$/.test(host)) return { ok: false, error: 'NOT_WINDOWS', ips: [] };
  // Node's c-ares resolver can return ECONNREFUSED when one of the machine's
  // configured DNS servers is temporarily down, even while the Windows DNS
  // Client service still has a valid answer. Ask the OS resolver directly.
  const script = [
    '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8',
    "$ErrorActionPreference='Stop'",
    `$rows=@(Resolve-DnsName -Name '${host}' -Type A -DnsOnly -NoHostsFile -QuickTimeout | Where-Object { $_.Type -eq 'A' -or $_.QueryType -eq 'A' } | ForEach-Object { [string]$_.IPAddress })`,
    '@($rows) | ConvertTo-Json -Compress',
  ].join('; ');
  const r = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true, timeout: Math.max(4000, timeoutMs + 2500) });
  if (r.status !== 0) {
    const msg = (r.stderr || r.error?.message || 'Windows DNS 查询失败').replace(/\s+/g, ' ').trim().slice(0, 180);
    return { ok: false, error: msg, ips: [] };
  }
  try {
    const j = JSON.parse((r.stdout || '[]').trim() || '[]');
    const ips = (Array.isArray(j) ? j : [j]).filter((ip) => /^\d{1,3}(?:\.\d{1,3}){3}$/.test(String(ip)));
    if (!ips.length) return { ok: false, error: '系统 DNS 返回了空 A 记录', ips: [] };
    return { ok: true, ips: [...new Set(ips)], via: 'Windows Resolve-DnsName' };
  } catch (error) {
    return { ok: false, error: 'Windows DNS 输出解析失败: ' + error.message, ips: [] };
  }
}

function promiseResolve4(host, timeoutMs) {
  return new Promise((resolve, reject) => {
    let done = false;
    const timer = setTimeout(() => { if (!done) { done = true; reject(Object.assign(new Error('DNS timeout'), { code: 'ETIMEDOUT' })); } }, timeoutMs);
    dns.resolve4(host, (err, addresses) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (err) reject(err); else resolve(addresses || []);
    });
  });
}

function queryResolver(host, resolver, timeoutMs) {
  return new Promise((resolve) => {
    const r = new dns.Resolver({ timeout: timeoutMs, tries: 1 });
    let done = false;
    const started = Date.now();
    function finish(result) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { r.cancel(); } catch {}
      resolve({ ms: Date.now() - started, ...result });
    }
    const timer = setTimeout(() => finish({ ok: false, error: 'ETIMEDOUT', ips: [] }), timeoutMs + 250);
    try { r.setServers([resolver]); } catch (error) { finish({ ok: false, error: error.code || error.message, ips: [] }); return; }
    r.resolve4(host, (err, addresses) => {
      if (err) finish({ ok: false, error: err.code || err.message, ips: [] });
      else finish({ ok: true, ips: addresses || [] });
    });
  });
}

async function discoverDns(cfg) {
  const host = cfg.targetHost;
  const timeoutMs = cfg.dns.queryTimeoutMs;
  const systemPromise = queryWindowsDns(host, timeoutMs).then((win) => {
    if (win.ok) return win;
    // Keep the c-ares details for non-Windows systems or when PowerShell itself
    // is unavailable; never discard a valid Windows answer because of c-ares.
    return promiseResolve4(host, timeoutMs).then((ips) => ({ ok: true, ips, via: 'c-ares' })).catch((e) => ({ ok: false, error: win.error && win.error !== 'NOT_WINDOWS' ? `${win.error}；c-ares: ${e.code || e.message}` : (e.code || e.message), ips: [] }));
  });
  const [system, effective, ...publicResults] = await Promise.all([
    systemPromise,
    dns.promises.lookup(host, { all: true, verbatim: true }).then((rows) => rows.filter((r) => r.family === 4).map((r) => r.address)).catch(() => []),
    ...cfg.dns.resolvers.map(async (r) => ({ ...r, ...(await queryResolver(host, r.server, timeoutMs)) })),
  ]);
  const sources = [];
  if (system.ok) sources.push({ name: '系统 DNS（绕过 hosts）', server: system.via || '系统配置', ok: true, ips: system.ips, primary: true });
  else sources.push({ name: '系统 DNS（绕过 hosts）', server: '系统配置', ok: false, error: system.error, ips: [], primary: true });
  for (const r of publicResults) sources.push({ name: r.name, server: r.server, ok: r.ok, ips: r.ips, error: r.error, primary: false });
  return {
    host, checkedAt: nowIso(),
    system, public: publicResults, sources, effective: [...new Set(effective)],
  };
}

function candidateOrder(dnsInfo, cfg, extra = []) {
  const out = [];
  const seen = new Set();
  function add(ip, source, priority) {
    if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip) || seen.has(ip)) return;
    seen.add(ip);
    out.push({ ip, sources: [{ name: source, priority }], priority });
  }
  for (const ip of dnsInfo.system.ips || []) add(ip, 'system-dns', 0);
  for (const e of extra) add(e.ip, e.source || 'active-override', e.priority ?? 1);
  for (const src of dnsInfo.public || []) for (const ip of src.ips || []) add(ip, `public:${src.name}`, 2);
  for (const ip of cfg.candidates.seed || []) add(ip, 'seed', 3);
  return out.slice(0, cfg.candidates.max);
}

module.exports = { discoverDns, candidateOrder, promiseResolve4, queryResolver, queryWindowsDns };
