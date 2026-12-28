'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { defaults } = require('../src/config');
const hosts = require('../src/hosts');
const engine = require('../src/engine');
const { renderHtml, saveReport } = require('../src/report');

function tempConfig(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-campus-api-fix-test-'));
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} });
  const cfg = defaults();
  cfg.hostsPath = path.join(dir, 'hosts');
  cfg.paths.data = dir;
  cfg.paths.state = path.join(dir, 'state.json');
  cfg.paths.logs = path.join(dir, 'logs');
  cfg.paths.logFile = path.join(cfg.paths.logs, 'dsh-campus-api-fix.log');
  cfg.paths.backups = path.join(dir, 'backups');
  cfg.paths.reports = path.join(dir, 'reports');
  cfg.paths.latestJson = path.join(cfg.paths.reports, 'latest.json');
  cfg.paths.latestHtml = path.join(cfg.paths.reports, 'latest.html');
  cfg.paths.history = path.join(dir, 'history.jsonl');
  cfg.repair.flushDns = false; // tests must not flush the real machine's DNS cache
  cfg.repair.allowWifiReconnect = false;
  return cfg;
}

const ORIGINAL = [
  '# Copyright (c) Microsoft Corp.',
  '127.0.0.1 localhost',
  '# GitHub Start',
  '140.82.114.4 github.com',
  '# GitHub End',
  '',
].join('\r\n');
const LEGACY = [
  '# >>> deepseek-auto-fix BEGIN (do not edit this block manually)',
  '183.131.191.171 api.deepseek.com',
  '61.170.66.121 api.deepseek.com',
  '# <<< deepseek-auto-fix END',
  '',
].join('\r\n');
const PREVIOUS = [
  '# >>> DSH-NetRescue BEGIN (managed automatically)',
  '# 由 NetRescue 在 2026-12-27 20:13:17 写入；只影响 api.deepseek.com。',
  '116.169.184.167 api.deepseek.com',
  '# <<< DSH-NetRescue END',
  '',
].join('\r\n');

test('渲染 hosts 只动自己的段：保留无关行与 CRLF，重复写入不叠加', () => {
  const first = hosts.renderHosts(`${ORIGINAL}${LEGACY}`, { primaryIp: '119.188.175.46', host: 'api.deepseek.com', adoptLegacy: true });
  const info = hosts.inspectHosts(first);
  assert.equal(info.hasOwn, true);
  assert.equal(info.hasLegacy, false);
  assert.deepEqual(info.ownIps, ['119.188.175.46']);
  assert.ok(first.startsWith(ORIGINAL.replace(/\r\n$/, '')));
  assert.match(first, /140\.82\.114\.4 github\.com\r\n/);
  assert.ok(!first.includes('183.131.191.171'));
  const second = hosts.renderHosts(first, { primaryIp: '116.196.150.245', host: 'api.deepseek.com', adoptLegacy: true });
  assert.equal((second.match(/DSH Campus API Fix BEGIN/g) || []).length, 1);
  assert.deepEqual(hosts.inspectHosts(second).ownIps, ['116.196.150.245']);
  assert.ok(second.startsWith(ORIGINAL.replace(/\r\n$/, '')));
});

test('接管旧静态段：先保存完整备份，再写验证过的健康节点；回滚逐字节恢复原文', (t) => {
  const cfg = tempConfig(t);
  const original = `${ORIGINAL}${LEGACY}`;
  fs.writeFileSync(cfg.hostsPath, original, 'utf8');
  const state = engine.defaultState();
  const results = engine.executeActions([{ type: 'pin_hosts', ip: '119.188.175.46', reason: '测试：旧映射接管' }], {}, state, cfg);
  assert.equal(results[0].ok, true);
  assert.equal(results[0].hostsVerified, true);
  assert.equal(results[0].adoptedLegacy, true);
  assert.equal(state.pinnedIp, '119.188.175.46');
  assert.equal(state.baseline.content, original);
  assert.ok(fs.existsSync(state.baseline.backupFile));
  assert.equal(fs.readFileSync(state.baseline.backupFile, 'utf8'), original);
  const after = hosts.inspectHosts(fs.readFileSync(cfg.hostsPath, 'utf8'));
  assert.deepEqual(after.ownIps, ['119.188.175.46']);
  assert.equal(after.hasLegacy, false);
  assert.ok(fs.readFileSync(cfg.hostsPath, 'utf8').includes('140.82.114.4 github.com'));
  engine.saveState(cfg, state);
  const rolled = engine.rollbackHosts(cfg);
  assert.equal(rolled.restored, true);
  assert.equal(fs.readFileSync(cfg.hostsPath, 'utf8'), original);
  assert.equal(engine.loadState(cfg).pinnedIp, null);
  assert.equal(engine.loadState(cfg).baseline, null);
});

test('升级接管实验版 DSH-NetRescue 段：识别为自有、替换而非并列追加，可按原备份回滚', (t) => {
  const cfg = tempConfig(t);
  const original = ORIGINAL;
  fs.mkdirSync(cfg.paths.backups, { recursive: true });
  const backupFile = path.join(cfg.paths.backups, 'hosts-original-legacy-v1.bak');
  fs.writeFileSync(backupFile, original, 'utf8');
  fs.writeFileSync(cfg.hostsPath, `${original}${PREVIOUS}`, 'utf8');
  const info = hosts.inspectHosts(fs.readFileSync(cfg.hostsPath, 'utf8'));
  assert.equal(info.hasOwn, true);
  assert.deepEqual(info.ownIps, ['116.169.184.167']);
  const state = engine.defaultState();
  state.pinnedIp = '116.169.184.167';
  state.baseline = {
    content: original,
    sha256: crypto.createHash('sha256').update(original, 'utf8').digest('hex'),
    capturedAt: new Date().toISOString(),
    backupFile,
  };
  engine.saveState(cfg, state);
  const results = engine.executeActions([{ type: 'pin_hosts', ip: '119.188.175.46', reason: '升级演练' }], {}, state, cfg);
  assert.equal(results[0].ok, true);
  assert.equal(results[0].hostsVerified, true);
  const updated = fs.readFileSync(cfg.hostsPath, 'utf8');
  assert.ok(!updated.includes('DSH-NetRescue'));
  assert.ok(!updated.includes('116.169.184.167 api.deepseek.com'));
  assert.equal((updated.match(/DSH Campus API Fix BEGIN/g) || []).length, 1);
  assert.deepEqual(hosts.inspectHosts(updated).ownIps, ['119.188.175.46']);
  engine.saveState(cfg, state);
  const rolled = engine.rollbackHosts(cfg);
  assert.equal(rolled.restored, true);
  assert.equal(fs.readFileSync(cfg.hostsPath, 'utf8'), original);
  assert.equal(fs.readFileSync(backupFile, 'utf8'), original);
});

test('无法识别滚动更新前的旧段时也能移除实验版块而不碰其他内容', () => {
  const updated = hosts.renderHosts(`${ORIGINAL}${PREVIOUS}`, { primaryIp: '119.188.175.46', host: 'api.deepseek.com' });
  assert.ok(!updated.includes('DSH-NetRescue'));
  assert.ok(!updated.includes('116.169.184.167 api.deepseek.com'));
  assert.ok(updated.includes('140.82.114.4 github.com'));
  assert.equal((updated.match(/DSH Campus API Fix BEGIN/g) || []).length, 1);
  assert.equal(hosts.stripOwn(`${ORIGINAL}${PREVIOUS}`), ORIGINAL);
});

test('回滚时若其他程序在备份后又改了 hosts：只撤销自己的段，不覆盖第三方新改动', (t) => {
  const cfg = tempConfig(t);
  fs.writeFileSync(cfg.hostsPath, ORIGINAL, 'utf8');
  const state = engine.defaultState();
  const results = engine.executeActions([{ type: 'pin_hosts', ip: '116.196.150.245', reason: '测试' }], {}, state, cfg);
  assert.equal(results[0].ok, true);
  engine.saveState(cfg, state);
  fs.appendFileSync(cfg.hostsPath, '# another program added this\r\n10.1.2.3 example.test\r\n', 'utf8');
  const rolled = engine.rollbackHosts(cfg);
  assert.equal(rolled.ok, true);
  assert.equal(rolled.restored, false);
  const content = fs.readFileSync(cfg.hostsPath, 'utf8');
  assert.ok(content.includes('10.1.2.3 example.test'));
  assert.ok(!content.includes('DSH Campus API Fix'));
  assert.ok(!content.includes('116.196.150.245 api.deepseek.com'));
});

test('仅演练不写 hosts 且动作结果保留目标 IP', (t) => {
  const cfg = tempConfig(t);
  fs.writeFileSync(cfg.hostsPath, ORIGINAL, 'utf8');
  const state = engine.defaultState();
  const results = engine.executeActions([{ type: 'pin_hosts', ip: '119.188.175.46', reason: '演练' }], {}, state, cfg, { dryRun: true });
  assert.equal(results[0].ok, true);
  assert.equal(results[0].dryRun, true);
  assert.equal(results[0].ip, '119.188.175.46');
  assert.equal(fs.readFileSync(cfg.hostsPath, 'utf8'), ORIGINAL);
  assert.equal(state.baseline, null);
});

test('节点统计：成功清零连败；失败累加；未验证不误计为节点故障', () => {
  let state = engine.defaultState();
  const now = 123456;
  state.candidates['10.0.0.1'] = engine.updateCandidateStats(state, '10.0.0.1', { kind: 'degraded', status: 503 }, now);
  assert.equal(state.candidates['10.0.0.1'].consecutiveFailures, 1);
  state.candidates['10.0.0.1'] = engine.updateCandidateStats(state, '10.0.0.1', { kind: 'degraded', status: 503 }, now + 1);
  assert.equal(state.candidates['10.0.0.1'].consecutiveFailures, 2);
  state.candidates['10.0.0.1'] = engine.updateCandidateStats(state, '10.0.0.1', { kind: 'unverified', status: 401 }, now + 2);
  assert.equal(state.candidates['10.0.0.1'].consecutiveFailures, 2);
  assert.equal(state.candidates['10.0.0.1'].lastKind, 'unverified');
  state.candidates['10.0.0.1'] = engine.updateCandidateStats(state, '10.0.0.1', { kind: 'healthy', status: 200, ms: 88 }, now + 3);
  assert.equal(state.candidates['10.0.0.1'].consecutiveFailures, 0);
  assert.equal(state.candidates['10.0.0.1'].successes, 1);
  assert.equal(state.candidates['10.0.0.1'].lastMs, 88);
});

test('报告输出包含中文诊断、节点与安全提示，且不嵌入凭据值', (t) => {
  const cfg = tempConfig(t);
  const report = {
    schema: 1, id: '100-1', generatedAt: new Date().toISOString(), command: 'diagnose', dryRun: false, elapsedMs: 500,
    hostInfo: { hostname: 'TEST-PC', node: 'v24.0.0' }, probe: { mode: 'models', strategy: 'api-key' },
    verdict: 'dns_selects_bad_node', summary: '系统 DNS 返回坏节点，自动避开。', notes: [],
    plannedActions: [{ type: 'pin_hosts', ip: '119.188.175.46', reason: '测试' }], actionResults: [],
    suggestions: [{ title: '稍后重试', text: '新请求才会走新线路。' }],
    network: { available: true, adaptersUp: 1, gatewayIp: '192.168.77.1', gatewayReachable: true, adapters: [{ name: 'Intel Wi-Fi SECRET', status: 'Up', linkSpeed: '1Gbps', description: 'SECRET adapter model' }] },
    dns: { host: 'api.deepseek.com', sources: [{ name: '系统 DNS', server: '系统', ok: true, ips: ['10.0.0.1'] }], effective: ['10.0.0.1'] },
    candidates: [{ ip: '10.0.0.1', priority: 0, sources: [{ name: 'system-dns' }], result: { kind: 'degraded', status: 503, detail: 'HTTP 503' }, stats: { successes: 0, failures: 2, consecutiveFailures: 2 } }, { ip: '119.188.175.46', priority: 2, sources: [{ name: 'public:AliDNS' }], result: { kind: 'healthy', status: 200, ms: 120 }, stats: { successes: 5, failures: 0, consecutiveFailures: 0 } }],
    hosts: { path: cfg.hostsPath, hasOwn: false, ownIps: [], hasLegacy: false, legacyIps: [] }, state: { pinnedIp: null, wifiProfile: 'SSID-SECRET' },
    dshConnections: { available: true, connections: [{ pid: 1234, remote: '203.0.113.77', remotePort: 443, localPort: 50000 }] },
  };
  const html = renderHtml(report, cfg);
  assert.match(html, /DSH Campus API Fix/);
  assert.match(html, /119\.188\.175\.46/);
  assert.ok(!html.includes('203.0.113.77'));
  assert.ok(!html.includes('50000'));
  assert.ok(!html.includes('Intel Wi-Fi SECRET'));
  assert.ok(!html.includes('SSID-SECRET'));
  assert.ok(!html.includes('192.168.77.1'));
  assert.ok(!html.includes('sk-test-secret'));
  const saved = saveReport(cfg, report);
  assert.ok(fs.existsSync(saved.html));
  assert.ok(fs.existsSync(saved.json));
  assert.equal(JSON.parse(fs.readFileSync(saved.json, 'utf8')).verdict, 'dns_selects_bad_node');
  assert.equal(JSON.parse(fs.readFileSync(saved.json, 'utf8')).dshConnections.redacted, true);
  assert.ok(fs.readFileSync(cfg.paths.history, 'utf8').includes('dns_selects_bad_node'));
});
