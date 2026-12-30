'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const pluginDir = path.join(__dirname, '..', 'plugins', 'dsh-campus-api-fix-plugin');
const pluginUrl = pathToFileURL(path.join(pluginDir, 'index.js')).href;

function fixtureData() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-campus-api-fix-plugin-'));
  const data = path.join(root, 'data');
  fs.mkdirSync(path.join(data, 'reports'), { recursive: true });
  const now = Date.parse('2026-12-27T13:00:00.000Z');
  fs.writeFileSync(path.join(data, 'state.json'), JSON.stringify({
    version: 2,
    pinnedIp: '192.0.2.10',
    candidates: {
      '192.0.2.10': {
        reliability: 0.94, reliabilitySamples: 24, successes: 20, failures: 0, consecutiveFailures: 0,
        lastKind: 'healthy', lastStatus: 200, lastMs: 170, lastCheckedAt: '2026-12-27T12:59:58.000Z',
        lastDetail: 'Bearer MUST_NOT_LEAK_STATE',
      },
      '192.0.2.11': {
        reliability: 0.38, reliabilitySamples: 14, successes: 3, failures: 8, consecutiveFailures: 3,
        lastKind: 'degraded', lastStatus: 503, lastMs: 16000, avoidUntil: now + 90000,
        lastCheckedAt: '2026-12-27T12:59:50.000Z',
      },
      '192.0.2.12': {
        reliability: 0.62, reliabilitySamples: 4, successes: 4, failures: 0, consecutiveFailures: 0,
        lastKind: 'healthy', lastStatus: 200, lastMs: 420,
      },
    },
    runCount: 12, lastVerdict: 'healthy_pinned',
    wifiProfile: 'MUST_NOT_LEAK_SSID', hostname: 'MUST_NOT_LEAK_HOSTNAME',
  }), 'utf8');
  fs.writeFileSync(path.join(data, 'guard.lock'), JSON.stringify({
    pid: process.pid, startedAt: '2026-12-27T12:50:00.000Z', commandLine: 'MUST_NOT_LEAK_COMMAND',
  }), 'utf8');
  fs.writeFileSync(path.join(data, 'reports', 'report-20261227210000-1.json'), JSON.stringify({
    id: 'fixture', generatedAt: '2026-12-27T12:59:45.000Z', verdict: 'healthy_pinned', elapsedMs: 3120,
    summary: 'MUST_NOT_LEAK_REPORT', dshConnections: ['192.0.2.10:443'],
  }), 'utf8');
  return { root, data, now }
}

test('DSH 插件快照只暴露白名单字段，正确显示固定节点、可靠性与冷却时间', async () => {
  const { buildSnapshot } = await import(pluginUrl)
  const fixture = fixtureData()
  try {
    const snapshot = buildSnapshot({ dataDir: fixture.data, profileDir: fixture.root, now: fixture.now })
    assert.equal(snapshot.version, '0.2.3')
    assert.equal(snapshot.available, true)
    assert.deepEqual(snapshot.schedule, { intervalSec: 30, retrySec: 15 })
    assert.equal(snapshot.guard.alive, true)
    assert.equal(snapshot.guard.fresh, true)
    assert.equal(snapshot.guard.reportAgeSec, 15)
    assert.equal(snapshot.pinned.ip, '192.0.2.10')
    assert.equal(snapshot.pinned.level, 'reliable')
    const cooling = snapshot.candidates.find((c) => c.ip === '192.0.2.11')
    assert.ok(cooling.coolingSec >= 89 && cooling.coolingSec <= 91)
    assert.equal(cooling.level, 'unreliable')
    assert.equal(snapshot.candidates.find((c) => c.ip === '192.0.2.12').level, 'watching')
    assert.equal(snapshot.candidates[0].pinned, true)
    assert.deepEqual(snapshot.totals, { reliable: 1, watching: 1, unreliable: 1, unknown: 0, cooling: 1 })
    assert.equal(snapshot.dsh.providers.length, 0)
    const body = JSON.stringify(snapshot)
    for (const marker of ['MUST_NOT_LEAK', 'commandLine', 'wifiProfile', '192.0.2.10:443']) assert.equal(body.includes(marker), false)
  } finally { fs.rmSync(fixture.root, { recursive: true, force: true }) }
})

test('DSH 插件优先读取轻量快巡刷新的 latest.json，不误报守护过期', async () => {
  const { buildSnapshot } = await import(pluginUrl)
  const fixture = fixtureData()
  try {
    fs.writeFileSync(path.join(fixture.data, 'reports', 'latest.json'), JSON.stringify({
      id: 'quick-fixture', generatedAt: new Date(fixture.now - 5000).toISOString(), verdict: 'healthy_pinned',
      elapsedMs: 378, nextCheckMs: 30000, checkMode: 'quick', deepCheckSec: 300,
    }), 'utf8')
    const snapshot = buildSnapshot({ dataDir: fixture.data, profileDir: fixture.root, now: fixture.now })
    assert.equal(snapshot.guard.reportAgeSec, 5)
    assert.equal(snapshot.guard.fresh, true)
    assert.equal(snapshot.report.id, 'quick-fixture')
    assert.equal(snapshot.report.elapsedMs, 378)
    assert.equal(snapshot.report.checkMode, 'quick')
    assert.equal(snapshot.report.deepCheckSec, 300)
  } finally { fs.rmSync(fixture.root, { recursive: true, force: true }) }
})

test('DSH 保护参数只取 retryPolicy 子块与流空闲超时字段', async () => {
  const { readDshProtection } = await import(pluginUrl)
  const fixture = fixtureData()
  try {
    fs.writeFileSync(path.join(fixture.root, 'cordis.patch.yml'), [
      '- id: llm-deepseek',
      '  name: "@deepseek-ai/dsh-llm-deepseek"',
      '  config:',
      '    mode: unrelated-mode-must-be-ignored',
      '    retryPolicy:',
      '      mode: normal',
      '      maxRetries: 60',
      '      initialDelayMs: 2000',
      '      maxDelayMs: 180000',
      '      jitterRatio: 0.2',
      '    streamIdleTimeoutMs: 900000',
      '    apiKey: MUST_NOT_LEAK_API_KEY',
      '- id: llm-deepseek-account',
      '  config:',
      '    retryPolicy:',
      '      mode: normal',
      '      maxRetries: 60',
      '      maxDelayMs: 180000',
      '- id: unrelated',
      '  config:',
      '    retryPolicy:',
      '      maxRetries: 1',
      '- id: llm-deepseek',
      '  config:',
      '    retryPolicy:',
      '      mode: normal',
      '      maxRetries: 60',
      '      maxDelayMs: 180000',
    ].join('\n'), 'utf8')
    const result = readDshProtection(fixture.root)
    assert.equal(result.providers.length, 3)
    assert.deepEqual(result.providers[0], {
      id: 'llm-deepseek', retry: { mode: 'normal', maxRetries: 60, maxDelayMs: 180000 }, streamIdleTimeoutMs: 900000,
    })
    assert.deepEqual(result.providers[1], {
      id: 'llm-deepseek-account', retry: { mode: 'normal', maxRetries: 60, maxDelayMs: 180000 }, streamIdleTimeoutMs: 300000,
    })
    assert.equal(result.providers[2].id, 'llm-deepseek')
    assert.equal(result.providers[2].retry.mode, 'normal')
    assert.equal(JSON.stringify(result).includes('MUST_NOT_LEAK'), false)
  } finally { fs.rmSync(fixture.root, { recursive: true, force: true }) }
})

test('状态路由只接受 GET/HEAD；设置路由与状态路由同时注册且状态仍为只读 JSON', async () => {
  const { apply } = await import(pluginUrl)
  const fixture = fixtureData()
  try {
    const routes = new Map()
    const ctx = {
      effect: (fn) => fn(),
      webServer: { register: (value) => { routes.set(value.path, value); return () => routes.delete(value.path) } },
    }
    apply(ctx, { dataDir: fixture.data, autoStart: false })
    assert.deepEqual(Array.from(routes.keys()).sort(), ['/dsh-campus-api-fix/settings', '/dsh-campus-api-fix/status'])
    const route = routes.get('/dsh-campus-api-fix/status')
    assert.equal(route.kind, 'exact')
    assert.equal(route.path, '/dsh-campus-api-fix/status')
    const settingsRoute = routes.get('/dsh-campus-api-fix/settings')
    // DSH WebResource only dispatches GET/HEAD (POST gets a framework 405).
    // Settings need the full HTTP handler contract to accept same-origin POST.
    assert.equal(settingsRoute.kind, 'exact')
    assert.equal(typeof settingsRoute.handler, 'function')
    assert.equal(settingsRoute.resource, undefined)
    const get = await route.resource(new Request('http://localhost/dsh-campus-api-fix/status'))
    assert.equal(get.status, 200)
    assert.match(get.headers.get('content-type'), /^application\/json/)
    assert.equal(get.headers.get('cache-control'), 'no-store')
    const json = await get.json()
    assert.equal(json.app, 'DSH Campus API Fix')
    assert.equal(json.version, '0.2.3')
    assert.equal(json.schedule.intervalSec, 30)
    const head = await route.resource(new Request('http://localhost/dsh-campus-api-fix/status', { method: 'HEAD' }))
    assert.equal(head.status, 200)
    assert.equal(await head.text(), '')
    const post = await route.resource(new Request('http://localhost/dsh-campus-api-fix/status', { method: 'POST' }))
    assert.equal(post.status, 405)
  } finally { fs.rmSync(fixture.root, { recursive: true, force: true }) }
})

test('网页模块只向 DSH Campus API Fix 插件详情的设置页注册状态卡，双语文案完整且不依赖外部资源', () => {
  const source = fs.readFileSync(path.join(pluginDir, 'client.js'), 'utf8')
  let loaded
  const sandbox = {
    window: { __ModuleLoader__: { load(definition) { loaded = definition } } },
  }
  vm.runInNewContext(source, sandbox, { filename: 'client.js' })
  assert.equal(loaded.id, 'dsh-campus-api-fix-plugin')
  const fakeReact = {
    createElement(type, props, ...children) { return { type, props, children } },
    useState(initial) { return [initial, () => {}] },
    useEffect() {},
  }
  const client = loaded.factory((name) => { if (name === 'react') return fakeReact; throw new Error('unexpected require: ' + name) })
  assert.deepEqual(Array.from(client.inject), ['slots', 'locale'])
  let dictionaries
  let slot
  client.apply({
    effect: (fn) => fn(),
    locale: {
      register(namespace, values) { dictionaries = { namespace, values }; return () => {} },
      bind(_namespace) { return (key) => dictionaries.values.zh[key] ?? key },
      subscribe() { return () => {} },
      getLocale() { return { active: 'zh-CN' } },
    },
    slots: { inject(_name, callback) { return callback() }, register(definition, component) { slot = { definition, component }; return () => {} } },
  })
  assert.equal(dictionaries.namespace, 'dsh-campus-api-fix')
  assert.deepEqual(Object.keys(dictionaries.values.zh).sort(), Object.keys(dictionaries.values.en).sort())
  assert.equal(dictionaries.values.zh.refresh, '刷新')
  assert.equal(dictionaries.values.en.refresh, 'Refresh')
  assert.equal(dictionaries.values.en.verdict_healthy_pinned, 'Pinned node is healthy')
  const ownDict = (value) => JSON.parse(JSON.stringify(value))
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(pluginDir, 'locale', 'zh.json'), 'utf8')), ownDict(dictionaries.values.zh))
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(pluginDir, 'locale', 'en.json'), 'utf8')), ownDict(dictionaries.values.en))
  assert.equal(slot.definition.name, 'plugins.bundle.settings')
  assert.equal(slot.definition.id, 'dsh-campus-api-fix-status')
  assert.equal(slot.component({ subject: { kind: 'item', id: 'dsh-campus-api-fix-plugin' } }), null)
  assert.equal(slot.component({ subject: { kind: 'bundle', pkg: { name: 'another-plugin' } } }), null)
  const wrapper = slot.component({ subject: { kind: 'bundle', pkg: { name: 'dsh-campus-api-fix-plugin' } } })
  assert.equal(wrapper.type.name, 'DshCampusApiFixStatusCard')
  const tree = wrapper.type()
  assert.equal(tree.type, 'section')
  assert.equal(tree.props['data-dsh-campus-api-fix-section'], 'settings')
  assert.equal(tree.props['data-dsh-campus-api-fix-dock'], undefined)
  assert.equal(tree.children[0].children[0].children[1].children[0], 'DSH Campus API Fix')
  assert.equal(source.includes('conversation.composer.dock'), false)
  assert.equal(source.includes('plugins.bundle.settings'), true)
  const pkg = JSON.parse(fs.readFileSync(path.join(pluginDir, 'package.json'), 'utf8'))
  assert.equal(pkg.version, '0.2.3')
  assert.equal(pkg.files.includes('settings.cjs'), true)
  assert.deepEqual(pkg.dsh.client.inject, ['@deepseek-ai/dsh-client-ui-plugin-manager'])
  assert.equal(/https?:\/\//.test(source), false)
  assert.equal(/localStorage|document\.cookie|dangerouslySetInnerHTML/.test(source), false)
  assert.equal(/\bsetInterval\s*\(|\bsetTimeout\s*\(|requestAnimationFrame|EventSource/.test(source), false)
  assert.equal(dictionaries.values.zh.localOnly.includes('不后台轮询'), true)
  assert.equal(dictionaries.values.en.localOnly.includes('no background polling'), true)
})
