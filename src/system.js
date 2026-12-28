'use strict';

const { spawn, spawnSync } = require('node:child_process');
const os = require('node:os');

const PS = 'powershell.exe';

function run(file, args, timeout = 15000) {
  const r = spawnSync(file, args, { encoding: 'utf8', windowsHide: true, timeout });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', error: r.error ? (r.error.code || r.error.message) : null };
}

function asArray(value) {
  return Array.isArray(value) ? value : (value == null ? [] : [value]);
}

async function collectNetworkSnapshot() {
  if (process.platform !== 'win32') {
    return { available: false, reason: '本程序的自动修复只支持 Windows；诊断逻辑仍可运行。', adapters: [], profiles: [], routes: [], dnsServers: [], ipv4Addresses: [], statistics: [] };
  }
  const script = [
    "$ErrorActionPreference='SilentlyContinue'",
    '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8',
    '$adapters=@(Get-NetAdapter -Physical | ForEach-Object {[pscustomobject]@{name=$_.Name;description=$_.InterfaceDescription;status=[string]$_.Status;linkSpeed=[string]$_.LinkSpeed;ifIndex=[int]$_.ifIndex}})',
    '$profiles=@(Get-NetConnectionProfile | ForEach-Object {[pscustomobject]@{name=$_.Name;alias=$_.InterfaceAlias;ipv4=[string]$_.IPv4Connectivity;ipv6=[string]$_.IPv6Connectivity}})',
    "$routes=@(Get-NetRoute -AddressFamily IPv4 -DestinationPrefix '0.0.0.0/0' | Sort-Object RouteMetric,InterfaceMetric | ForEach-Object {[pscustomobject]@{ifIndex=[int]$_.ifIndex;nextHop=[string]$_.NextHop;routeMetric=[int]$_.RouteMetric;interfaceMetric=[int]$_.InterfaceMetric}})",
    '$dns=@(Get-DnsClientServerAddress -AddressFamily IPv4 | ForEach-Object {[pscustomobject]@{alias=$_.InterfaceAlias;ifIndex=[int]$_.InterfaceIndex;servers=@($_.ServerAddresses)}})',
    '$ipv4Addresses=@(Get-NetIPAddress -AddressFamily IPv4 | ForEach-Object {[pscustomobject]@{alias=[string]$_.InterfaceAlias;ifIndex=[int]$_.InterfaceIndex;address=[string]$_.IPAddress;prefixLength=[int]$_.PrefixLength}})',
    '$statistics=@(Get-NetAdapterStatistics | ForEach-Object {[pscustomobject]@{name=[string]$_.Name;receivedBytes=[long]$_.ReceivedBytes;sentBytes=[long]$_.SentBytes;receivedDiscards=[long]$_.ReceivedDiscardedPackets;sentDiscards=[long]$_.OutboundDiscardedPackets;receiveErrors=[long]$_.ReceivedPacketErrors;sendErrors=[long]$_.OutboundPacketErrors}})',
    '[pscustomobject]@{available=$true;collectedAt=(Get-Date).ToString("o");adapters=$adapters;profiles=$profiles;routes=$routes;dnsServers=$dns;ipv4Addresses=$ipv4Addresses;statistics=$statistics} | ConvertTo-Json -Depth 6 -Compress',
  ].join('; ');
  const r = run(PS, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], 18000);
  if (r.status !== 0 || !r.stdout.trim()) return { available: false, error: r.error || r.stderr.slice(0, 200) || 'PowerShell 网络查询失败', adapters: [], profiles: [], routes: [], dnsServers: [], ipv4Addresses: [], statistics: [] };
  try {
    const j = JSON.parse(r.stdout.trim());
    return {
      available: true,
      collectedAt: j.collectedAt,
      adapters: asArray(j.adapters),
      profiles: asArray(j.profiles),
      routes: asArray(j.routes),
      dnsServers: asArray(j.dnsServers),
      ipv4Addresses: asArray(j.ipv4Addresses),
      statistics: asArray(j.statistics),
    };
  } catch (error) {
    return { available: false, error: `网络状态解析失败：${error.message}`, adapters: [], profiles: [], routes: [], dnsServers: [], ipv4Addresses: [], statistics: [] };
  }
}

/**
 * Normalize the human-readable `netsh wlan show interfaces` output. Windows
 * localizes the labels, so both the English and Simplified Chinese labels are
 * mapped to stable keys. MAC/BSSID/GUID are deliberately not retained.
 */
function parseWifiInterfaces(text) {
  const labels = new Map([
    ['name', 'name'], ['名称', 'name'],
    ['state', 'state'], ['状态', 'state'],
    ['ssid', 'ssid'],
    ['signal', 'signal'], ['信号', 'signal'],
    ['radio type', 'radioType'], ['无线电类型', 'radioType'],
    ['channel', 'channel'], ['信道', 'channel'],
    ['receive rate', 'receiveRate'], ['receive rate (mbps)', 'receiveRate'], ['接收速率', 'receiveRate'], ['接收速率 (mbps)', 'receiveRate'],
    ['transmit rate', 'transmitRate'], ['transmit rate (mbps)', 'transmitRate'], ['传输速率', 'transmitRate'], ['传输速率 (mbps)', 'transmitRate'],
    ['authentication', 'authentication'], ['身份验证', 'authentication'],
    ['profile', 'profile'], ['配置文件', 'profile'],
  ]);
  const rows = [];
  let current = null;
  const flush = () => {
    if (current && current.name) rows.push(current);
    current = null;
  };
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.match(/^\s{2,}([^:]+?)\s+:\s*(.*)$/);
    if (!m) continue;
    const key = labels.get(m[1].trim().toLowerCase());
    if (!key) continue;
    if (key === 'name' && current && Object.keys(current).length) flush();
    if (!current) current = {};
    let value = m[2].trim();
    if (key === 'signal') {
      const n = parseInt(value, 10);
      if (Number.isFinite(n)) current.signalPercent = Math.max(0, Math.min(100, n));
    } else if (['receiveRate', 'transmitRate'].includes(key)) {
      const n = parseFloat(value);
      if (Number.isFinite(n)) current[key] = n;
    } else if (key === 'channel') {
      const n = parseInt(value, 10);
      current[key] = Number.isFinite(n) ? n : value;
    } else {
      current[key] = value;
    }
  }
  flush();
  return rows;
}

function collectWifiInterfaces() {
  if (process.platform !== 'win32') return [];
  const r = run(PS, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; netsh.exe wlan show interfaces"], 8000);
  if (r.status !== 0) return [];
  return parseWifiInterfaces(r.stdout);
}

function pingHostDetailed(host, { count = 3, timeoutMs = 1000 } = {}) {
  if (!host || process.platform !== 'win32') return { reachable: null, sent: 0, received: 0, lossPercent: null, avgMs: null };
  if (!/^[a-zA-Z0-9.:-]+$/.test(host)) return { reachable: null, sent: 0, received: 0, lossPercent: null, avgMs: null };
  const script = [
    '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8',
    `$p=New-Object System.Net.NetworkInformation.Ping; $times=@(); 1..${Math.max(1, Math.min(10, count))} | ForEach-Object { try { $r=$p.Send('${host}',${Math.max(200, timeoutMs)}); if ($r.Status -eq 'Success') { $times += [double]$r.RoundtripTime } } catch {} }`,
    '$received=$times.Count; $avg=if($received){($times|Measure-Object -Average).Average}else{$null}; [pscustomobject]@{sent=' + Math.max(1, Math.min(10, count)) + ';received=$received;avgMs=$avg} | ConvertTo-Json -Compress',
  ].join('; ');
  const r = run(PS, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], Math.max(5000, count * timeoutMs + 5000));
  if (r.status !== 0) return { reachable: null, sent: count, received: 0, lossPercent: null, avgMs: null };
  try {
    const j = JSON.parse(r.stdout.trim());
    const sent = Number(j.sent) || count;
    const received = Number(j.received) || 0;
    return {
      reachable: received > 0,
      sent,
      received,
      lossPercent: Math.round(((sent - received) / sent) * 100),
      avgMs: j.avgMs == null ? null : Math.round(Number(j.avgMs) * 10) / 10,
    };
  } catch {
    return { reachable: null, sent: count, received: 0, lossPercent: null, avgMs: null };
  }
}

function pingHost(host, timeoutMs = 1000) {
  return pingHostDetailed(host, { count: 1, timeoutMs }).reachable;
}

function flushDns() {
  if (process.platform !== 'win32') return { ok: false, error: '仅支持 Windows' };
  const r = run('ipconfig.exe', ['/flushdns'], 10000);
  return { ok: r.status === 0, status: r.status, error: r.status === 0 ? undefined : (r.error || 'ipconfig /flushdns 失败') };
}

function reconnectWifi(profile, alias) {
  if (process.platform !== 'win32') return { ok: false, error: '仅支持 Windows' };
  if (!profile || !alias) return { ok: false, error: '缺少上次成功的 Wi-Fi 配置名或接口名' };
  // Use the saved WLAN profile by name. Passing `ssid=<profile name>` breaks
  // when Windows stores a profile whose display name differs from the SSID.
  const r = run('netsh.exe', ['wlan', 'connect', `name=${profile}`, `interface=${alias}`], 12000);
  const text = `${r.stdout}\n${r.stderr}`;
  return { ok: r.status === 0, status: r.status, detail: text.replace(/\s+/g, ' ').trim().slice(0, 180) };
}

function restartAdapter(adapterName) {
  if (process.platform !== 'win32') return { ok: false, error: '仅支持 Windows' };
  // adapterName comes from Get-NetAdapter, never from an HTTP/DNS response.
  const safe = String(adapterName || '').replace(/'/g, "''");
  if (!safe) return { ok: false, error: '缺少网卡名称' };
  const r = run(PS, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', `Restart-NetAdapter -Name '${safe}' -Confirm:$false`], 25000);
  return { ok: r.status === 0, status: r.status, error: r.status === 0 ? undefined : ('重启网卡失败（通常需要管理员权限）') };
}

function renewDhcp(alias) {
  if (process.platform !== 'win32') return { ok: false, error: '仅支持 Windows' };
  if (!alias) return { ok: false, error: '缺少接口名' };
  const r = run('ipconfig.exe', ['/renew', String(alias)], 25000);
  return { ok: r.status === 0, status: r.status, error: r.status === 0 ? undefined : '重新获取 DHCP 租约失败或超时（可能需要管理员权限）' };
}

function findConflictingProcesses() {
  if (process.platform !== 'win32') return [];
  const script = [
    '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8',
    "$p=@(Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -match 'deepseek-fix\\.py|deepseek-force-backup\\.py|src[\\\\/]cli\\.js.*guard' -and $_.Name -match 'python|node' } | ForEach-Object { $isLegacy=($_.CommandLine -match 'deepseek-fix\\.py|deepseek-force-backup\\.py'); [pscustomobject]@{pid=[int]$_.ProcessId;name=$_.Name;kind=$(if($isLegacy){'legacy-fix-script'}else{'other-dsh-campus-api-fix-guard'});legacy=$isLegacy} }) ",
    '@($p) | ConvertTo-Json -Depth 4 -Compress',
  ].join('; ');
  const r = run(PS, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], 12000);
  if (r.status !== 0) return [];
  try {
    const j = JSON.parse(r.stdout.trim() || '[]');
    // Deliberately keep only PID, process name and match kind. The full command
    // line can contain private paths or arguments and must never reach reports.
    return asArray(j).filter((x) => x && x.pid !== process.pid).map((x) => ({ pid: x.pid, name: x.name, kind: x.kind, legacy: x.legacy === true }));
  } catch { return []; }
}

function inspectDshConnections() {
  if (process.platform !== 'win32') return { available: false, connections: [] };
  const script = [
    '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8',
    "$out=@(); Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match 'billion-context' } | ForEach-Object { $p=$_; Get-NetTCPConnection -OwningProcess $p.ProcessId -State Established -ErrorAction SilentlyContinue | Where-Object { $_.RemotePort -eq 443 } | ForEach-Object { $out += [pscustomobject]@{pid=[int]$p.ProcessId;remote=[string]$_.RemoteAddress;remotePort=[int]$_.RemotePort;localPort=[int]$_.LocalPort} } }; @($out) | ConvertTo-Json -Depth 3 -Compress",
  ].join('; ');
  const r = run(PS, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], 12000);
  if (r.status !== 0) return { available: false, connections: [] };
  try {
    const j = JSON.parse(r.stdout.trim() || '[]');
    return { available: true, connections: asArray(j) };
  } catch { return { available: false, connections: [] }; }
}

function hostInfo(includeHostname = false) {
  const info = { platform: process.platform, release: os.release(), node: process.version };
  if (includeHostname) info.hostname = os.hostname();
  return info;
}

function openUrl(url) {
  if (process.platform !== 'win32') return { ok: false, error: '自动打开浏览器仅支持 Windows' };
  if (typeof url !== 'string' || url.length > 4096 || /[\u0000-\u001f\u007f]/.test(url)) return { ok: false, error: '登录入口地址无效或过长' };
  let parsed;
  try { parsed = new URL(url); } catch { return { ok: false, error: '登录入口地址无效' }; }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) return { ok: false, error: '只允许打开不含凭据的 HTTP(S) 地址' };
  try {
    const child = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', parsed.href], { detached: true, stdio: 'ignore', windowsHide: false });
    child.on('error', () => {});
    child.unref();
    return { ok: true, detail: '已请求系统默认浏览器打开无凭据的门户地址' };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

module.exports = {
  run, collectNetworkSnapshot, parseWifiInterfaces, collectWifiInterfaces, pingHost, pingHostDetailed,
  flushDns, reconnectWifi, restartAdapter, renewDhcp, findConflictingProcesses, inspectDshConnections, hostInfo, openUrl,
};
