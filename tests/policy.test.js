'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { defaults } = require('../src/config');
const { evaluate, pickHealthy } = require('../src/policy');
const { candidateOrder } = require('../src/dns');
const { parseDshCredentials } = require('../src/credentials');

const cfg = defaults();

function good(ip, priority = 2, ms = 120) {
  return { ip, priority, sources: [{ name: 'test', priority }], result: { kind: 'healthy', status: 200, ms }, stats: { consecutiveFailures: 0, consecutiveSuccesses: 3, successes: 3, failures: 0 } };
}
function bad(ip, priority = 2, fails = 2, status = 503) {
  return { ip, priority, sources: [{ name: 'test', priority }], result: { kind: 'degraded', status, error: status ? `HTTP ${status}` : 'ETIMEDOUT', detail: status === 503 ? '上游返回 503' : '连接超时', ms: 8000 }, stats: { consecutiveFailures: fails, consecutiveSuccesses: 0, successes: 0, failures: fails } };
}
function scenario(candidates, overrides = {}) {
  return {
    now: 1000000,
    candidates,
    network: { available: true, adaptersUp: 1, gatewayReachable: true },
    hosts: { hasOwn: false, ownIps: [], hasLegacy: false, legacyIps: [] },
    conflicts: [],
    dns: { system: { ok: true, ips: candidates.filter((c) => c.priority === 0).map((c) => c.ip) } },
    ...overrides,
  };
}

test('坏节点在系统 DNS 答案里，且另有健康候选：固定到健康候选', () => {
  const d = evaluate(scenario([bad('10.0.0.1', 0), good('20.0.0.2', 2)]), {}, cfg);
  assert.equal(d.verdict, 'dns_selects_bad_node');
  assert.deepEqual(d.actions, [{ type: 'pin_hosts', ip: '20.0.0.2', reason: '系统 DNS 答案中包含不健康节点' }]);
  assert.ok(d.suggestions.length >= 3);
});

test('系统 DNS 返回的节点都健康：不修改 hosts', () => {
  const d = evaluate(scenario([good('10.0.0.1', 0), good('10.0.0.3', 0)]), {}, cfg);
  assert.equal(d.verdict, 'healthy_no_override');
  assert.deepEqual(d.actions, []);
});

test('公共 DNS 里有个坏节点但系统 DNS 健康：不做多余改动', () => {
  const d = evaluate(scenario([good('10.0.0.1', 0), bad('30.0.0.9', 2)]), {}, cfg);
  assert.equal(d.verdict, 'healthy_no_override');
  assert.deepEqual(d.actions, []);
});

test('固定节点第一轮失败仅观察，不会因单次抖动立刻切换', () => {
  const obs = scenario([bad('10.0.0.1', 0.5, 1), good('20.0.0.2', 2)], { hosts: { hasOwn: true, ownIps: ['10.0.0.1'], hasLegacy: false, legacyIps: [] } });
  const d = evaluate(obs, {}, cfg);
  assert.equal(d.verdict, 'pinned_node_unhealthy');
  assert.deepEqual(d.actions, []);
  assert.match(d.summary, /还没达到连续 2 次/);
});

test('固定节点连续失败达到阈值且备选健康：切换到最佳健康节点', () => {
  const obs = scenario([bad('10.0.0.1', 0.5, 2), good('20.0.0.9', 2, 450), good('20.0.0.2', 2, 120)], { hosts: { hasOwn: true, ownIps: ['10.0.0.1'], hasLegacy: false, legacyIps: [] } });
  const d = evaluate(obs, {}, cfg);
  assert.equal(d.verdict, 'pinned_node_unhealthy');
  assert.equal(d.actions.length, 1);
  assert.equal(d.actions[0].type, 'pin_hosts');
  assert.equal(d.actions[0].ip, '20.0.0.2');
});

test('所有经过真实请求的节点都失败但本地网卡在线：判断上游/出口整体故障，不乱改 hosts', () => {
  const d = evaluate(scenario([bad('10.0.0.1', 0, 2), bad('20.0.0.2', 2, 2, 0)]), {}, cfg);
  assert.equal(d.verdict, 'upstream_or_path_outage');
  assert.deepEqual(d.actions, []);
  assert.ok(d.suggestions.some((s) => /远端整体故障/.test(s.title)));
});

test('只有 401/未验证，没有真实凭据结果：不把入口可达当健康，也不自动改 hosts', () => {
  const unverified = { ip: '10.0.0.1', priority: 0, sources: [], result: { kind: 'unverified', error: 'HTTP 401', detail: '入口可达，但凭据无效' }, stats: { consecutiveFailures: 0 } };
  const d = evaluate(scenario([unverified]), {}, cfg);
  assert.equal(d.verdict, 'probe_unverified');
  assert.deepEqual(d.actions, []);
});

test('固定节点本轮未验证：不因探测凭据故障切换，也不给出健康假象', () => {
  const u = { ip: '10.0.0.1', priority: 0.5, sources: [], result: { kind: 'unverified', error: 'HTTP 401' }, stats: { consecutiveFailures: 0 } };
  const d = evaluate(scenario([u, good('20.0.0.2')], { hosts: { hasOwn: true, ownIps: ['10.0.0.1'], hasLegacy: false, legacyIps: [] } }), {}, cfg);
  assert.equal(d.verdict, 'probe_unverified');
  assert.deepEqual(d.actions, []);
});

test('旧脚本段存在且未固定：备份后接管为程序管理的单节点段', () => {
  const obs = scenario([good('10.0.0.1', 0), good('183.131.191.171', 1), good('61.170.66.121', 1)], { hosts: { hasOwn: false, ownIps: [], hasLegacy: true, legacyIps: ['183.131.191.171', '61.170.66.121'] } });
  const d = evaluate(obs, {}, cfg);
  assert.equal(d.verdict, 'legacy_override_adoption');
  assert.equal(d.actions[0].type, 'pin_hosts');
  assert.equal(d.actions[0].ip, '10.0.0.1');
});

test('旧脚本进程仍在运行：拒绝同时写 hosts', () => {
  const obs = scenario([good('10.0.0.1', 0)], { hosts: { hasOwn: false, ownIps: [], hasLegacy: true, legacyIps: ['183.131.191.171'] }, conflicts: [{ pid: 4242, name: 'python.exe', kind: 'legacy-fix-script', legacy: true }] });
  const d = evaluate(obs, {}, cfg);
  assert.equal(d.verdict, 'repair_blocked_due_conflict');
  assert.deepEqual(d.actions, []);
  assert.match(d.summary, /4242/);
});

test('没有可用真实结果且网卡全断：判断本地网络问题；没有保存的 Wi-Fi 时不贸然改网络', () => {
  const obs = scenario([], { network: { available: true, adaptersUp: 0, gatewayReachable: false } });
  const d = evaluate(obs, {}, cfg);
  assert.equal(d.verdict, 'local_network_down');
  assert.deepEqual(d.actions, []);
});

test('本地断网且有上次成功的 Wi-Fi：计划重连并遵守冷却时间', () => {
  const network = { available: true, adaptersUp: 0, gatewayReachable: false };
  const state = { wifiProfile: { name: 'Campus', alias: 'WLAN' }, lastReconnectAt: 0 };
  const d = evaluate(scenario([], { network }), state, cfg);
  assert.equal(d.verdict, 'local_network_down');
  assert.deepEqual(d.actions.map((a) => a.type), ['reconnect_wifi']);
  const cooling = evaluate(scenario([], { network, now: 1000000 }), { ...state, lastReconnectAt: 999500 }, cfg);
  assert.deepEqual(cooling.actions, []);
});

test('系统 DNS 失败但备用 DNS 找到健康节点：临时固定已验证节点', () => {
  const obs = scenario([good('20.0.0.2')], { dns: { system: { ok: false, ips: [], error: 'ECONNREFUSED' } } });
  const d = evaluate(obs, {}, cfg);
  assert.equal(d.verdict, 'system_dns_failed');
  assert.equal(d.actions[0].type, 'pin_hosts');
  assert.equal(d.actions[0].ip, '20.0.0.2');
});

test('挑健康节点先看来源优先级，再看延迟', () => {
  const picked = pickHealthy([good('30.0.0.3', 2, 20), good('10.0.0.1', 0, 300), good('10.0.0.2', 0, 100)]);
  assert.equal(picked.ip, '10.0.0.2');
});

test('候选排序：系统 DNS → 当前/旧映射 → 公共解析 → 种子，去重并限量', () => {
  const dns = { system: { ips: ['10.0.0.1'] }, public: [{ name: 'Ali', ips: ['10.0.0.2', '10.0.0.1'] }] };
  const list = candidateOrder(dns, cfg, [{ ip: '183.131.191.171', source: '旧脚本静态映射', priority: 1 }]);
  assert.deepEqual(list.map((x) => x.ip).slice(0, 4), ['10.0.0.1', '183.131.191.171', '10.0.0.2', '61.170.66.121']);
  assert.equal(list[0].priority, 0);
  assert.equal(list[1].priority, 1);
  assert.equal(list[2].priority, 2);
  assert.equal(new Set(list.map((x) => x.ip)).size, list.length);
  assert.ok(list.length <= cfg.candidates.max);
});

test('DSH 凭据解析只提取已知字段且支持单双引号', () => {
  const fakeKey = 'unit-test-not-a-real-key';
  const fakeToken = 'unit-test-account-token';
  const parsed = parseDshCredentials(`# comment\nrefs:\n  DEEPSEEK_API_KEY: '${fakeKey}'\nother:\n  nested: value\nrecords:\n  deepseek-account-platform/default:\n    token: "${fakeToken}"\n`);
  assert.equal(parsed.apiKey, fakeKey);
  assert.equal(parsed.accountToken, fakeToken);
  assert.deepEqual(parseDshCredentials('refs:\n  OTHER: nope\n'), { apiKey: undefined, accountToken: undefined });
});
