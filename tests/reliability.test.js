'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { defaults, validateConfig } = require('../src/config');
const reliability = require('../src/reliability');
const { evaluate, chooseByReliability } = require('../src/policy');
const { updateCandidateStats, nextCheck } = require('../src/engine');
const { VERDICT_LABEL, renderHtml } = require('../src/report');

const cfg = defaults();
const NOW = 1_000_000;

function healthy(ip, stats = {}, priority = 2, ms = 120) {
  return { ip, priority, sources: [{ name: 'test', priority }], result: { kind: 'healthy', status: 200, ms }, stats: { consecutiveFailures: 0, consecutiveSuccesses: 1, successes: 1, failures: 0, ...stats } };
}
function failed(ip, stats = {}, fails = 2) {
  return { ip, priority: 0.5, sources: [{ name: 'current', priority: 0.5 }], result: { kind: 'degraded', status: 503, ms: 300 }, stats: { consecutiveFailures: fails, consecutiveSuccesses: 0, successes: 0, failures: fails, ...stats } };
}
function obs(candidates, pinned = '10.0.0.1') {
  return {
    now: NOW, candidates,
    network: { available: true, adaptersUp: 1, gatewayReachable: true },
    hosts: pinned ? { hasOwn: true, ownIps: [pinned], hasLegacy: false, legacyIps: [] } : { hasOwn: false, ownIps: [], hasLegacy: false, legacyIps: [] },
    conflicts: [],
    dns: { system: { ok: true, ips: candidates.filter((c) => c.priority === 0).map((c) => c.ip) } },
  };
}

test('默认 30 秒巡检、15 秒失败复测，并能拒绝非法配置或清理坏参数', () => {
  assert.equal(cfg.intervalSec, 30);
  assert.equal(cfg.retrySec, 15);
  assert.equal(cfg.reliability.cooldownSec, 180);
  const cleaned = validateConfig({ ...cfg, reliability: { ...cfg.reliability, alphaSuccess: null, cooldownSec: -5 } });
  assert.equal(cleaned.reliability.alphaSuccess, 0.25);
  assert.equal(cleaned.reliability.cooldownSec, 0);
  assert.throws(() => validateConfig({ ...cfg, retrySec: 0 }), /retrySec/);
});

test('每轮观测更新 EWMA 可靠性，旧统计格式无需迁移也能继续使用', () => {
  let state = { candidates: {} };
  let s;
  for (let i = 0; i < 3; i++) {
    s = updateCandidateStats(state, '1.1.1.1', { kind: 'healthy', status: 200, ms: 100, checkedAt: 't' }, NOW + i, cfg.reliability);
    assert.equal(s.reliabilitySamples, i + 1);
    state = { candidates: { '1.1.1.1': s } };
  }
  assert.ok(s.reliability > 0.78 && s.reliability < 0.79);
  assert.equal(reliability.levelOf(s, cfg.reliability), 'reliable');
  const legacy = updateCandidateStats({ candidates: {} }, '1.1.1.2', { kind: 'healthy', status: 200, ms: 100, checkedAt: 't' }, NOW, cfg.reliability);
  assert.equal(legacy.successes, 1);
  assert.ok(legacy.reliability >= 0.62 && legacy.reliability <= 0.63);
  assert.equal(legacy.reliabilitySamples, 1);
});

test('连续失败降低评分并进入冷却，冷却中的健康结果不会把它提前释放', () => {
  let s = { successes: 8, failures: 0, consecutiveFailures: 0, consecutiveSuccesses: 8, reliability: 0.86, reliabilitySamples: 12 };
  const first = updateCandidateStats({ candidates: { '1.1.1.1': s } }, '1.1.1.1', { kind: 'degraded', status: 503, ms: 200, checkedAt: 't' }, NOW, cfg.reliability);
  assert.ok(first.reliability < 0.61);
  assert.equal(first.avoidUntil, NOW + 180000);
  assert.ok(reliability.isCoolingDown(first, NOW + 1000));
  const second = updateCandidateStats({ candidates: { '1.1.1.1': first } }, '1.1.1.1', { kind: 'degraded', status: 503, ms: 200, checkedAt: 't2' }, NOW + 1000, cfg.reliability);
  assert.equal(reliability.levelOf(second, cfg.reliability), 'unreliable');
  const earlyRecovery = updateCandidateStats({ candidates: { '1.1.1.1': second } }, '1.1.1.1', { kind: 'healthy', status: 200, ms: 100, checkedAt: 't3' }, NOW + 2000, cfg.reliability);
  assert.ok(reliability.isCoolingDown(earlyRecovery, NOW + 3000));
  assert.ok(!reliability.isCoolingDown(earlyRecovery, NOW + 181000));
});

test('当前节点失败且候选都不可靠或冷却时，不切换也不来回抖动', () => {
  const pinned = failed('10.0.0.1', { reliability: 0.30, reliabilitySamples: 8, avoidUntil: NOW + 180000 });
  const flaky = healthy('20.0.0.2', { reliability: 0.48, reliabilitySamples: 10 });
  const cooling = healthy('20.0.0.3', { reliability: 0.80, reliabilitySamples: 10, avoidUntil: NOW + 50000 });
  const d = evaluate(obs([pinned, flaky, cooling]), {}, cfg);
  assert.equal(d.verdict, 'no_reliable_alternative');
  assert.deepEqual(d.actions, []);
  assert.ok(d.notes.some((n) => /防抖策略/.test(n)));
  assert.ok(d.suggestions.some((s) => /暂不切换/.test(s.title)));
  assert.equal(VERDICT_LABEL[d.verdict], '备选节点不稳定，暂不切换');
  assert.ok(renderHtml({ ...d, schema: 2, app: 'DSH Campus API Fix', version: '0.1.0', id: '1', generatedAt: new Date().toISOString(), command: 'diagnose', candidates: [pinned, flaky, cooling], network: {}, portal: {}, dns: {}, hosts: {}, schedule: { intervalSec: 30, retrySec: 15 } }, cfg).includes('可靠性'));
});

test('冷却结束且出现可靠候选后切换，并跳过仍在惩罚期的节点', () => {
  const pinned = failed('10.0.0.1', { reliability: 0.30, reliabilitySamples: 8, avoidUntil: NOW + 180000 });
  const cooling = healthy('20.0.0.2', { reliability: 0.90, reliabilitySamples: 20, avoidUntil: NOW + 50000 });
  const fresh = healthy('20.0.0.3', { reliability: 0.80, reliabilitySamples: 10 });
  const d = evaluate(obs([pinned, cooling, fresh]), {}, cfg);
  assert.equal(d.verdict, 'pinned_node_unhealthy');
  assert.equal(d.actions.length, 1);
  assert.equal(d.actions[0].ip, '20.0.0.3');
  assert.match(d.summary, /可靠性评分 0\.80/);
});

test('观察中的备选必须比故障节点高出切换裕量；只有不可靠节点时绝不主动固定', () => {
  const pinned = failed('10.0.0.1', { reliability: 0.45, reliabilitySamples: 5 });
  const marginal = healthy('20.0.0.2', { reliability: 0.51, reliabilitySamples: 2 });
  assert.equal(chooseByReliability(pinned, [marginal], cfg, NOW), null);
  assert.equal(chooseByReliability(pinned, [healthy('20.0.0.8', { reliability: 0.68, reliabilitySamples: 10 })], cfg, NOW), null);
  assert.equal(chooseByReliability(null, [healthy('20.0.0.9', { reliability: 0.49, reliabilitySamples: 5 })], cfg, NOW), null);
  const systemBad = failed('10.0.0.1', { reliability: 0.30, reliabilitySamples: 8 }, 2);
  systemBad.result.status = 503;
  // No pin: system answer is failing while the only healthy answer is flaky.
  const d = evaluate(obs([{ ...systemBad, priority: 0 }, healthy('20.0.0.2', { reliability: 0.48, reliabilitySamples: 8 })], null), {}, cfg);
  assert.equal(d.verdict, 'no_reliable_alternative');
  assert.deepEqual(d.actions, []);
});

test('只有达到可靠线且明显领先时才替换；两个勉强可靠或仍在观察的节点不会来回切', () => {
  const current = { ip: '10.0.0.1', stats: { reliability: 0.80, reliabilitySamples: 20 } };
  const slightlyBetter = healthy('20.0.0.2', { reliability: 0.85, reliabilitySamples: 12 });
  const clearlyBetter = healthy('20.0.0.3', { reliability: 0.90, reliabilitySamples: 20 });
  // 0.85 is reliable but only 0.05 ahead of the current node: below the 0.08 margin.
  assert.equal(chooseByReliability(current, [slightlyBetter], cfg, NOW), null);
  assert.equal(chooseByReliability(current, [clearlyBetter], cfg, NOW)?.ip, '20.0.0.3');
  // 0.68 is the best possible "watching" score here, yet it is not proven reliable.
  assert.equal(chooseByReliability(current, [healthy('20.0.0.4', { reliability: 0.68, reliabilitySamples: 20 })], cfg, NOW), null);
  const badCurrent = failed('10.0.0.1', { reliability: 0.30, reliabilitySamples: 20, avoidUntil: NOW + 180000 });
  const stillFlaky = [
    healthy('20.0.0.5', { reliability: 0.66, reliabilitySamples: 10 }),
    healthy('20.0.0.6', { reliability: 0.61, reliabilitySamples: 10 }),
  ];
  const d = evaluate(obs([badCurrent, ...stillFlaky]), {}, cfg);
  assert.equal(d.verdict, 'no_reliable_alternative');
  assert.deepEqual(d.actions, []);
});

test('健康巡检 30 秒，失败或修复失败后 15 秒复测，下一次恢复健康再回到 30 秒', () => {
  assert.deepEqual(nextCheck(cfg, 'healthy_pinned'), { ms: 30000, reason: 'regular_interval', waitSec: 30, intervalSec: 30, retrySec: 15 });
  assert.equal(nextCheck(cfg, 'pinned_node_unhealthy').ms, 15000);
  assert.equal(nextCheck(cfg, 'no_reliable_alternative').ms, 15000);
  assert.equal(nextCheck(cfg, 'pinned_probe_failed').ms, 15000);
  assert.equal(nextCheck(cfg, 'healthy_no_override', { failedAction: true }).ms, 15000);
  assert.equal(nextCheck(cfg, 'healthy_no_override').ms, 30000);
});
