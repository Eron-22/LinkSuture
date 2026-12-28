'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');
const { defaults, validateConfig } = require('../src/config');
const { parseDshCredentials, loadCredentials } = require('../src/credentials');
const { createProber } = require('../src/probe');
const portal = require('../src/portal');
const recovery = require('../src/recovery');
const hosts = require('../src/hosts');
const engine = require('../src/engine');
const { sanitizeReport, renderHtml, saveReport } = require('../src/report');

const CLI = path.join(__dirname, '..', 'src', 'cli.js');
const API_HOST = 'api.deepseek.com';
const HOSTS_FIXTURE = '# fixture hosts\r\n127.0.0.1 localhost\r\n';

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-campus-api-fix-hardening-'));
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} });
  return dir;
}

function tempConfig(t) {
  const dir = tempDir(t);
  const cfg = defaults();
  cfg.hostsPath = path.join(dir, 'hosts');
  cfg.paths.data = dir;
  cfg.paths.state = path.join(dir, 'state.json');
  cfg.paths.logs = path.join(dir, 'logs');
  cfg.paths.logFile = path.join(path.join(dir, 'logs'), 'dsh-campus-api-fix.log');
  cfg.paths.backups = path.join(dir, 'backups');
  cfg.paths.reports = path.join(dir, 'reports');
  cfg.paths.latestJson = path.join(cfg.paths.reports, 'latest.json');
  cfg.paths.latestHtml = path.join(cfg.paths.reports, 'latest.html');
  cfg.paths.history = path.join(dir, 'history.jsonl');
  cfg.repair.flushDns = false;
  cfg.repair.allowWifiReconnect = false;
  return cfg;
}

function childEnv(dir) {
  return {
    ...process.env,
    DSH_CAMPUS_API_FIX_DATA_DIR: dir,
    DSH_CAMPUS_API_FIX_USER_CONFIG: path.join(dir, 'private-config.json'),
    DSH_CAMPUS_API_FIX_HOSTS_FILE: path.join(dir, 'hosts'),
    DSH_CAMPUS_API_FIX_DSH_CREDENTIALS: path.join(dir, 'absent-credentials.yaml'),
    DEEPSEEK_API_KEY: '',
    NO_COLOR: '1',
  };
}

function runCli(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, ...args], { env, windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

test('默认关闭账号令牌兼容路径；CLI 的 --auth 覆盖不能绕过配置校验', (t) => {
  const base = defaults();
  assert.equal(base.credentials.mode, 'auto');
  assert.equal(base.credentials.allowAccountTokenProbe, false);

  base.credentials.mode = 'account-message';
  assert.throws(() => validateConfig(base), /默认禁用/);

  const explicit = defaults({ credentials: { mode: 'account-message', allowAccountTokenProbe: true } });
  assert.equal(validateConfig(explicit).credentials.mode, 'account-message');

  assert.throws(() => defaults({ targetHost: 'api.example.invalid' }), /只允许 targetHost=api\.deepseek\.com/);

  const dir = tempDir(t);
  const env = childEnv(dir);
  for (const mode of ['account', 'account-message']) {
    const r = spawnSync(process.execPath, [CLI, 'status', '--json', '--auth', mode], { env, encoding: 'utf8', windowsHide: true });
    assert.notEqual(r.status, 0);
    assert.match(`${r.stdout}\n${r.stderr}`, /默认禁用|非公开兼容接口/);
  }
});

test('凭据加载与探测层各自强制主机白名单，并默认忽略凭据库里的账号令牌', (t) => {
  const dir = tempDir(t);
  const store = path.join(dir, 'fixture-credentials.yaml');
  fs.writeFileSync(store, [
    'refs:',
    '  DEEPSEEK_API_KEY: API_KEY_FIXTURE_ONLY',
    'records:',
    '  deepseek-account-platform/default:',
    '    token: ACCOUNT_TOKEN_FIXTURE_ONLY',
    '',
  ].join('\n'), 'utf8');
  const parsed = parseDshCredentials(fs.readFileSync(store, 'utf8'));
  assert.equal(parsed.apiKey, 'API_KEY_FIXTURE_ONLY');
  assert.equal(parsed.accountToken, 'ACCOUNT_TOKEN_FIXTURE_ONLY');

  const oldKey = process.env.DEEPSEEK_API_KEY;
  delete process.env.DEEPSEEK_API_KEY;
  t.after(() => { if (oldKey === undefined) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = oldKey; });

  const cfg = defaults();
  cfg.targetHost = API_HOST;
  cfg.credentials.dshCredentialsPath = store;
  cfg.credentials.mode = 'auto';
  cfg.credentials.allowAccountTokenProbe = false;
  let loaded = loadCredentials(cfg);
  assert.equal(loaded.apiKey, 'API_KEY_FIXTURE_ONLY');
  assert.equal(loaded.accountToken, undefined);

  cfg.credentials.mode = 'account-message';
  loaded = loadCredentials(cfg);
  assert.equal(loaded.accountToken, undefined, '仅改模式、未显式打开风险开关仍不能读取账号令牌');

  cfg.credentials.allowAccountTokenProbe = true;
  loaded = loadCredentials(cfg);
  assert.equal(loaded.accountToken, 'ACCOUNT_TOKEN_FIXTURE_ONLY');

  cfg.targetHost = 'api.example.invalid';
  assert.throws(() => loadCredentials(cfg), /targetHost=api\.deepseek\.com/);

  const probeCfg = defaults();
  probeCfg.targetHost = 'api.example.invalid';
  assert.throws(() => createProber(probeCfg, { mode: 'api-key', apiKey: 'API_KEY_FIXTURE_ONLY' }), /拒绝向非 api\.deepseek\.com/);
});

test('门户分类与打开地址校验：保留脱敏入口，原始会话参数只允许留在内存', () => {
  const spec = { name: 'fixture', url: 'http://connectivity.example.invalid/check', status: 200, expect: 'ok' };
  const redirect = portal.classifyPortalResponse(spec, {
    statusCode: 302,
    location: 'https://portal.school.example/login?token=PORTAL_TOKEN_FIXTURE&client=AA-BB',
    body: '',
  });
  assert.equal(redirect.state, 'portal');
  assert.equal(redirect.loginUrl, 'https://portal.school.example/login');
  assert.match(redirect.loginUrlRaw, /^https:\/\/portal\.school\.example\/login\?/);
  assert.match(redirect.loginUrlRaw, /PORTAL_TOKEN_FIXTURE/);

  const unsafe = portal.classifyPortalResponse(spec, { statusCode: 302, location: 'javascript:alert(1)', body: '' });
  assert.equal(unsafe.state, 'portal');
  assert.equal(unsafe.loginUrl, undefined);
  assert.equal(unsafe.loginUrlRaw, undefined);

  assert.equal(portal.portalOpenUrl('ftp://portal.school.example/a'), null);
  assert.equal(portal.portalOpenUrl('https://user:pass@portal.school.example/a'), null);
  assert.equal(portal.portalOpenUrl('file:///etc/passwd'), null);
  assert.equal(portal.portalOpenUrl('https://portal.school.example/login?x=1\r\nnext'), null);
  assert.equal(portal.portalOpenUrl(`https://portal.school.example/${'a'.repeat(4100)}`), null);
  assert.match(portal.portalOpenUrl('https://portal.school.example/login?token=abc'), /token=abc/);
});

test('CLI portal 默认不自动打开来源不明的重定向，报告/日志不落原始 URL', async (t) => {
  const dir = tempDir(t);
  const server = http.createServer((req, res) => {
    res.writeHead(302, {
      Location: 'https://portal.school.example/login?token=PORTAL_TOKEN_FIXTURE&client=AA-BB',
      Connection: 'close',
    });
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const port = server.address().port;
  const configFile = path.join(dir, 'portal-fixture.json');
  fs.writeFileSync(configFile, JSON.stringify({
    portal: {
      timeoutMs: 2000,
      probes: [{ name: '本地文档示例', url: `http://127.0.0.1:${port}/probe`, status: 200, expect: 'ok' }],
    },
    credentials: { mode: 'none' },
  }), 'utf8');

  const r = await runCli(['portal', '--json', '--config', configFile], childEnv(dir));
  assert.equal(r.code, 0, r.stderr);
  const parsed = JSON.parse(r.stdout);
  assert.equal(parsed.state, 'portal');
  assert.equal(parsed.opened, null);
  assert.equal(parsed.loginUrl, 'https://portal.school.example/login');
  assert.ok(!r.stdout.includes('PORTAL_TOKEN_FIXTURE'));
  assert.ok(!r.stderr.includes('PORTAL_TOKEN_FIXTURE'));
  const log = fs.readFileSync(path.join(dir, 'logs', 'dsh-campus-api-fix.log'), 'utf8');
  assert.ok(!log.includes('PORTAL_TOKEN_FIXTURE'));
  assert.ok(!log.includes('loginUrlRaw'));
});

test('本地恢复遵守冷却、指数退避与每小时上限，健康后重置', () => {
  const cfg = defaults();
  cfg.repair.actionCooldownSec = 10;
  cfg.repair.backoffMaxSec = 40;
  cfg.repair.maxRecoveryAttemptsPerHour = 3;
  const state = engine.defaultState();
  const t0 = 1_000_000_000;
  assert.equal(recovery.canAttemptRecovery(state, cfg, t0), true);

  let budget = recovery.recordRecoveryAttempt(state, 'reconnect_wifi', t0, cfg);
  assert.equal(budget.delaySec, 10);
  assert.equal(recovery.canAttemptRecovery(state, cfg, t0 + 9_999), false);
  assert.ok(recovery.cooldownRemainingMs(state, cfg, t0 + 9_000) > 0);
  assert.equal(recovery.canAttemptRecovery(state, cfg, t0 + 10_000), true);

  budget = recovery.recordRecoveryAttempt(state, 'renew_dhcp', t0 + 10_000, cfg);
  assert.equal(budget.delaySec, 20);
  assert.equal(recovery.canAttemptRecovery(state, cfg, t0 + 19_999), false);
  assert.equal(recovery.canAttemptRecovery(state, cfg, t0 + 30_000), true);

  budget = recovery.recordRecoveryAttempt(state, 'reconnect_wifi', t0 + 30_000, cfg);
  assert.equal(budget.delaySec, 40);
  assert.equal(budget.attemptsLastHour, 3);
  assert.equal(recovery.canAttemptRecovery(state, cfg, t0 + 30_000), false, '达到每小时上限后即使退避到期也不能再执行');
  // At the hour boundary the oldest attempt leaves the sliding window.
  assert.equal(recovery.canAttemptRecovery(state, cfg, t0 + recovery.HOUR_MS + 1), true);

  recovery.resetRecovery(state, t0 + 50_000);
  assert.equal(state.consecutiveRecoveries, 0);
  assert.deepEqual(state.recoveryAttempts, []);
  assert.equal(recovery.cooldownMs(state, cfg), 10_000);
});

test('执行层在实际动手前拦截退避、预算与自动打开门户；hosts 写入异常明确返回失败', (t) => {
  const cfg = tempConfig(t);
  cfg.repair.maxRecoveryAttemptsPerHour = 3;
  const now = Date.now();
  let state = engine.defaultState();
  state.lastRecoveryAt = now;
  state.nextRecoveryAt = now + 10_000;
  state.consecutiveRecoveries = 1;
  let [r] = engine.executeActions([{ type: 'reconnect_wifi', profile: 'SSID_FIXTURE', alias: 'ALIAS_FIXTURE', reason: 'fixture' }], {}, state, cfg);
  assert.equal(r.ok, false);
  assert.match(r.detail, /退避期/);

  state = engine.defaultState();
  state.recoveryAttempts = [now - 3000, now - 2000, now - 1000];
  [r] = engine.executeActions([{ type: 'renew_dhcp', alias: 'ALIAS_FIXTURE', reason: 'fixture' }], {}, state, cfg);
  assert.equal(r.ok, false);
  assert.match(r.detail, /上限/);

  [r] = engine.executeActions([{ type: 'open_portal', reason: 'fixture' }], {}, state, cfg);
  assert.equal(r.ok, false);
  assert.match(r.detail, /不自动打开|portal --open/);

  fs.writeFileSync(cfg.hostsPath, HOSTS_FIXTURE, 'utf8');
  const originalWrite = hosts.writeHosts;
  hosts.writeHosts = () => { const error = new Error('simulated hosts write failure'); error.code = 'EACCES'; throw error; };
  t.after(() => { hosts.writeHosts = originalWrite; });
  const hostState = engine.defaultState();
  [r] = engine.executeActions([{ type: 'pin_hosts', ip: '119.188.175.46', reason: 'fixture' }], {}, hostState, cfg);
  assert.equal(r.ok, false);
  assert.match(r.detail, /EACCES.*simulated hosts write failure/);
  assert.equal(hostState.pinnedIp, null);
  assert.equal(hostState.actionHistory.length, 0);
  assert.equal(fs.readFileSync(cfg.hostsPath, 'utf8'), HOSTS_FIXTURE);
});

function privacyFixture(cfg) {
  const network = {
    available: true, adaptersUp: 1, gatewayIp: '192.168.77.1', gatewayReachable: true,
    routes: [{ nextHop: '192.168.77.1' }], dnsServers: ['192.168.77.53'], ipv4Addresses: ['192.168.77.24'],
    profiles: [{ name: 'SSID_FIXTURE', alias: 'WLAN_ALIAS_FIXTURE', ipv4: 'Internet' }],
    statistics: [{ description: 'STATS_FIXTURE' }], error: 'ERROR_FIXTURE',
    apipa: false,
    adapters: [{ name: 'ADAPTER_FIXTURE', status: 'Up', linkSpeed: '1Gbps', description: 'ADAPTER_DESC_FIXTURE' }],
    wifiInterfaces: [{ ssid: 'SSID_FIXTURE', name: 'WIFI_INTERFACE_FIXTURE', guid: 'GUID_FIXTURE', state: 'connected', signalPercent: 88, radioType: '802.11ax', channel: 36, receiveRate: 1200, transmitRate: 1200 }],
  };
  const rawPortal = {
    checkedAt: new Date().toISOString(), state: 'portal', summary: '检测到认证门户拦截',
    loginUrl: 'https://portal.school.example/login?token=PORTAL_TOKEN_FIXTURE',
    loginUrlRaw: 'https://portal.school.example/login?token=PORTAL_TOKEN_FIXTURE&client=AA-BB',
    probes: [{ name: 'fixture', state: 'portal', url: 'https://portal.school.example/login?token=PORTAL_TOKEN_FIXTURE', loginUrlRaw: 'https://portal.school.example/login?token=PORTAL_TOKEN_FIXTURE' }],
  };
  return {
    schema: 2, app: 'DSH Campus API Fix', version: '2.1.0', id: '1000-1', generatedAt: new Date().toISOString(), command: 'diagnose', dryRun: false, elapsedMs: 500,
    hostInfo: { hostname: 'HOSTNAME_FIXTURE', platform: 'win32', release: 'fixture', node: 'v24.18.0' },
    probe: { mode: 'models', strategy: 'api-key', credentialSource: ['环境变量 DEEPSEEK_API_KEY'] },
    verdict: 'captive_portal', summary: '需要先登录校园网。', notes: ['fixture note'],
    plannedActions: [{ type: 'reconnect_wifi', profile: 'SSID_FIXTURE', alias: 'WLAN_ALIAS_FIXTURE', reason: '恢复上次成功的网络' }],
    actionResults: [{ type: 'reconnect_wifi', profile: 'SSID_FIXTURE', alias: 'WLAN_ALIAS_FIXTURE', ok: true, detail: 'DETAIL_FIXTURE SSID_FIXTURE', cooldownSec: 10, attemptsLastHour: 1 }],
    suggestions: [{ title: '先登录门户', text: '请手动在浏览器中认证。' }],
    portal: rawPortal,
    network,
    dns: { host: API_HOST, hostsFilePath: 'C:\\Users\\USERPROFILE_FIXTURE\\hosts', sources: [{ name: '系统 DNS', server: '系统', ok: true, ips: ['198.51.100.10'] }], effective: ['119.188.175.46'] },
    candidates: [
      { ip: '198.51.100.10', priority: 0, sources: [{ name: 'system-dns' }], result: { kind: 'degraded', status: 503, detail: 'HTTP 503' }, stats: { successes: 0, failures: 2, consecutiveFailures: 2 } },
      { ip: '119.188.175.46', priority: 2, sources: [{ name: 'public:AliDNS' }], result: { kind: 'healthy', status: 200, ms: 120 }, stats: { successes: 5, failures: 0, consecutiveFailures: 0 } },
    ],
    hosts: { path: 'C:\\Users\\USERPROFILE_FIXTURE\\hosts', backupFile: 'C:\\Users\\USERPROFILE_FIXTURE\\BACKUP_FIXTURE.bak', hasOwn: true, ownIps: ['119.188.175.46'], hasLegacy: false, legacyIps: [] },
    conflicts: [{ pid: 4012, name: 'python.exe', kind: 'legacy-fix-script', legacy: true, commandLine: 'python C:\\Users\\USERPROFILE_FIXTURE\\deepseek-fix.py --token CMD_FIXTURE' }],
    dshConnections: { available: true, connections: [{ pid: 5555, remote: '203.0.113.77', remotePort: 443, localPort: 50000 }] },
    state: { pinnedIp: '119.188.175.46', adoptedLegacy: false, baselineCaptured: true, wifiProfile: 'SSID_FIXTURE', recovery: { consecutive: 0, attemptsLastHour: 0, nextAt: 0 } },
    verification: {
      checkedAt: new Date().toISOString(), recovered: false, verdict: 'captive_portal', summary: '仍需认证',
      plannedActions: [{ type: 'renew_dhcp', alias: 'ALIAS_FIXTURE', reason: 'fixture' }],
      network: JSON.parse(JSON.stringify(network)),
      portal: JSON.parse(JSON.stringify(rawPortal)),
    },
  };
}

test('默认报告/归档脱敏主机名、SSID、内网拓扑、命令行、连接与动作目标，同时保留故障诊断数据', (t) => {
  const cfg = tempConfig(t);
  const raw = privacyFixture(cfg);
  const rawCopy = JSON.stringify(raw);
  const saved = saveReport(cfg, raw);
  const jsonText = fs.readFileSync(saved.json, 'utf8');
  const html = fs.readFileSync(saved.html, 'utf8');
  const archive = fs.readFileSync(saved.archive, 'utf8');
  assert.equal(JSON.stringify(raw), rawCopy, '脱敏不能修改内存里的原始报告');
  assert.equal(cfg.privacy.includeHostname, false);
  assert.equal(JSON.parse(jsonText).privacy.networkIdentifiersRedacted, true);

  const secrets = [
    'HOSTNAME_FIXTURE', 'SSID_FIXTURE', 'WLAN_ALIAS_FIXTURE', 'ALIAS_FIXTURE', 'WIFI_INTERFACE_FIXTURE', 'GUID_FIXTURE',
    'ADAPTER_FIXTURE', 'ADAPTER_DESC_FIXTURE', 'STATS_FIXTURE', 'ERROR_FIXTURE', 'USERPROFILE_FIXTURE', 'BACKUP_FIXTURE',
    'DETAIL_FIXTURE', 'CMD_FIXTURE', 'PORTAL_TOKEN_FIXTURE', 'client=AA-BB', '203.0.113.77', '50000',
    '192.168.77.1', '192.168.77.24', '192.168.77.53', '4012', '5555',
  ];
  for (const [name, text] of [['JSON', jsonText], ['HTML', html], ['archive', archive]]) {
    for (const secret of secrets) assert.ok(!text.includes(secret), `${name} 不应包含 ${secret}`);
  }

  const savedJson = JSON.parse(jsonText);
  assert.equal(savedJson.hostInfo.hostname, undefined);
  assert.equal(savedJson.hosts.path, undefined);
  assert.equal(savedJson.hosts.backupFile, undefined);
  assert.equal(savedJson.state.wifiProfile, undefined);
  assert.equal(savedJson.network.gatewayIp, undefined);
  assert.equal(savedJson.network.routes, undefined);
  assert.equal(savedJson.network.error, undefined);
  assert.deepEqual(savedJson.network.adapters, [{ name: '网卡 1', status: 'Up', linkSpeed: '1Gbps', description: '' }]);
  assert.deepEqual(Object.keys(savedJson.network.wifiInterfaces[0]).sort(), ['channel', 'radioType', 'receiveRate', 'signalPercent', 'state', 'transmitRate']);
  assert.equal(savedJson.network.wifiInterfaces[0].signalPercent, 88, '通用信号指标仍可用于诊断');
  assert.deepEqual(savedJson.conflicts, [{ name: 'python.exe', kind: 'legacy-fix-script', legacy: true }]);
  assert.deepEqual(savedJson.dshConnections, { available: true, connections: [], redacted: true });
  assert.equal(savedJson.plannedActions[0].type, 'reconnect_wifi');
  assert.equal(savedJson.plannedActions[0].profile, undefined);
  assert.equal(savedJson.plannedActions[0].alias, undefined);
  assert.equal(savedJson.actionResults[0].ok, true);
  assert.equal(savedJson.actionResults[0].detail, undefined);
  assert.equal(savedJson.verification.plannedActions[0].alias, undefined);
  assert.equal(savedJson.verification.network.gatewayIp, undefined);
  assert.equal(savedJson.verification.portal.loginUrlRaw, undefined);
  assert.equal(savedJson.portal.loginUrlRaw, undefined);
  assert.equal(savedJson.portal.loginUrl, 'https://portal.school.example/login');
  assert.deepEqual(savedJson.portal.probes[0], { name: 'fixture', state: 'portal', url: 'https://portal.school.example/login' });

  // Public DNS answers, public candidate IPs and measurements remain useful.
  assert.equal(savedJson.dns.host, API_HOST);
  assert.deepEqual(savedJson.dns.sources[0].ips, ['198.51.100.10']);
  assert.equal(savedJson.candidates[1].ip, '119.188.175.46');
  assert.equal(savedJson.candidates[1].result.kind, 'healthy');
  assert.match(html, /119\.188\.175\.46/);
  assert.match(html, /网卡 1/);
});

test('隐私脱敏可通过私有配置显式关闭（includeHostname=true）', () => {
  const cfg = defaults({ privacy: { includeHostname: true } });
  const raw = privacyFixture(cfg);
  const out = sanitizeReport(raw, cfg);
  assert.equal(out.hostInfo.hostname, 'HOSTNAME_FIXTURE');
  assert.equal(out.state.wifiProfile, 'SSID_FIXTURE');
  assert.equal(out.network.adapters[0].name, 'ADAPTER_FIXTURE');
  assert.equal(out.dshConnections.connections[0].remote, '203.0.113.77');
  const html = renderHtml(raw, cfg);
  assert.match(html, /HOSTNAME_FIXTURE/);
});
