'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const engine = require('../src/engine');
const { saveReport } = require('../src/report');
const { defaults } = require('../src/config');

const NOW = 1767000000000;
function cfg() {
  return { optimization: { adaptive: true, deepCheckSec: 300 }, reliability: { alphaSuccess: 0.25, alphaFailure: 0.30, minSamples: 3, reliableScore: 0.70, unreliableScore: 0.50, switchMargin: 0.08, cooldownSec: 180 } };
}
function healthyState() {
  return {
    candidates: { '203.0.113.8': { successes: 8, failures: 0, consecutiveFailures: 0, score: 1, lastKind: 'healthy', lastStatus: 200, lastMs: 80, lastCheckedAt: new Date(NOW).toISOString() } },
    pinnedIp: '203.0.113.8', lastVerdict: 'healthy_pinned', lastFullScanOk: true, lastDeepCheckAt: NOW - 1000, lastCheckMode: 'full',
  };
}
const pinnedHosts = { error: null, hasOwn: true, ownIps: ['203.0.113.8'], hasLegacy: false };

test('快巡仅在最近全量健康、当前映射完整且未到复检时间时启用', () => {
  const c = cfg(); const s = healthyState();
  assert.equal(engine.canQuickCheck(c, s, pinnedHosts, 'guard', {}, NOW), '203.0.113.8');
  assert.equal(engine.canQuickCheck(c, s, pinnedHosts, 'guard', { fullScan: true }, NOW), null);
  assert.equal(engine.canQuickCheck(c, s, pinnedHosts, 'diagnose', {}, NOW), null);
  assert.equal(engine.canQuickCheck(c, s, pinnedHosts, 'guard', {}, NOW + 301000), null, '到期必须全量');
  assert.equal(engine.canQuickCheck(c, { ...s, lastFullScanOk: false }, pinnedHosts, 'guard', {}, NOW), null, '上轮不健康不得快巡');
  assert.equal(engine.canQuickCheck(c, { ...s, lastVerdict: 'pinned_node_unhealthy' }, pinnedHosts, 'guard', {}, NOW), null);
  assert.equal(engine.canQuickCheck(c, { ...s, lastDeepCheckAt: NOW + 1000 }, pinnedHosts, 'guard', {}, NOW), null, '时钟倒退走全量');
  assert.equal(engine.canQuickCheck(c, s, { ...pinnedHosts, hasLegacy: true }, 'guard', {}, NOW), null);
  assert.equal(engine.canQuickCheck(c, s, { ...pinnedHosts, ownIps: ['203.0.113.8', '203.0.113.9'] }, 'guard', {}, NOW), null);
  assert.equal(engine.canQuickCheck(c, s, { ...pinnedHosts, error: 'denied' }, 'guard', {}, NOW), null);
  assert.equal(engine.canQuickCheck({ ...c, optimization: { adaptive: false, deepCheckSec: 300 } }, s, pinnedHosts, 'guard', {}, NOW), null);
});

test('快巡只记录当前节点一次结果，不伪造全量观测', () => {
  const c = cfg(); const s = healthyState();
  const result = { kind: 'healthy', status: 200, ms: 73, checkedAt: new Date(NOW + 1000).toISOString(), detail: 'HTTP 200' };
  const obs = engine.quickObservation(c, s, pinnedHosts, '203.0.113.8', result, NOW + 1000);
  assert.equal(obs.quick, true);
  assert.equal(obs.candidates.length, 1);
  assert.equal(obs.candidates[0].stats.successes, 9);
  assert.equal(obs.network.skipped, true);
  assert.equal(obs.portal.skipped, true);
  assert.equal(obs.dns.skipped, true);
  assert.equal(s.lastDeepCheckAt, NOW - 1000, '快巡不能推进全量复检时间');
});

test('轻量报告只更新 latest.json，不反复生成 HTML、归档或历史', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'campus-fix-light-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const reports = path.join(dir, 'reports');
  const c = { ...defaults(), paths: { root: dir, data: dir, reports, latestJson: path.join(reports, 'latest.json'), latestHtml: path.join(reports, 'latest.html'), history: path.join(dir, 'history.jsonl'), backups: path.join(dir, 'backups'), logs: path.join(dir, 'logs'), logFile: path.join(dir, 'logs', 'x.log') } };
  c.privacy = { includeHostname: false };
  const report = {
    schema: 2, app: 'DSH Campus API Fix', version: 'test', id: '1-2', generatedAt: new Date(NOW).toISOString(), command: 'guard', dryRun: false,
    elapsedMs: 75, checkMode: 'quick', verdict: 'healthy_pinned', summary: 'ok', notes: [], plannedActions: [], actionResults: [], suggestions: [],
    candidates: [{ ip: '203.0.113.8', priority: 0.5, sources: [{ name: 'current', kind: 'hosts' }], result: { kind: 'healthy', status: 200, ms: 70 }, stats: { successes: 9, failures: 0, consecutiveFailures: 0 } }],
    hosts: { path: 'hosts', hasOwn: true, ownIps: ['203.0.113.8'], hasLegacy: false, legacyIps: [] }, nextCheckMs: 30000,
  };
  const saved = saveReport(c, report, { light: true });
  assert.equal(saved.light, true);
  assert.equal(fs.existsSync(c.paths.latestJson), true);
  assert.equal(fs.existsSync(c.paths.latestHtml), false);
  assert.equal(fs.existsSync(c.paths.history), false);
  assert.deepEqual(fs.readdirSync(reports).filter((f) => /^report-/.test(f)), []);
  assert.equal(JSON.parse(fs.readFileSync(c.paths.latestJson, 'utf8')).checkMode, 'quick');
  const full = saveReport(c, { ...report, checkMode: 'full', elapsedMs: 4200 });
  assert.equal(fs.existsSync(full.html), true);
  assert.ok(full.archive && fs.existsSync(full.archive));
  assert.equal(fs.existsSync(c.paths.history), true);
});
