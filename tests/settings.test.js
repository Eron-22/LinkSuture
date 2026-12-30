'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const settings = require('../plugins/dsh-campus-api-fix-plugin/settings.cjs');
const pluginDir = path.join(__dirname, '..', 'plugins', 'dsh-campus-api-fix-plugin');
const pluginUrl = pathToFileURL(path.join(pluginDir, 'index.js')).href;

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'dcaf-settings-'));
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', 'utf8');
}

function post(values, headers = {}) {
  return {
    method: 'POST',
    headers: { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', ...headers },
    body: JSON.stringify(values),
  };
}

// DSH only passes GET/HEAD to a WebResource. Settings are registered as an
// HTTP handler, so exercise the real Node IncomingMessage/ServerResponse path
// over a loopback socket rather than calling a handler with toy objects.
async function startRoute(route) {
  const server = http.createServer((req, res) => {
    Promise.resolve(route.handler(req, res)).catch(() => {
      if (!res.headersSent) res.statusCode = 500;
      res.end('unexpected handler failure');
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
  };
}

test('设置元数据、双语标签与默认值一致，没有暴露任意配置字段', () => {
  assert.equal(settings.FIELDS.length, 12);
  assert.equal(new Set(settings.FIELDS.map((field) => field.key)).size, 12);
  const zh = JSON.parse(fs.readFileSync(path.join(pluginDir, 'locale', 'zh.json'), 'utf8'));
  const en = JSON.parse(fs.readFileSync(path.join(pluginDir, 'locale', 'en.json'), 'utf8'));
  for (const field of settings.FIELDS) {
    assert.ok(Number.isInteger(field.default) && field.default >= field.min && field.default <= field.max);
    assert.ok(Object.prototype.hasOwnProperty.call(zh, field.labelKey), field.labelKey);
    assert.ok(Object.prototype.hasOwnProperty.call(en, field.labelKey), field.labelKey);
    assert.equal(Object.prototype.hasOwnProperty.call(settings.DEFAULTS, 'credentials'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(settings.DEFAULTS, 'auth'), false);
  }
});

test('新数据目录优先；新目录不存在时继承旧 LinkSuture 数据目录', () => {
  const root = tempDir();
  const previous = { LOCALAPPDATA: process.env.LOCALAPPDATA, DSH_CAMPUS_API_FIX_DATA_DIR: process.env.DSH_CAMPUS_API_FIX_DATA_DIR };
  try {
    delete process.env.DSH_CAMPUS_API_FIX_DATA_DIR;
    process.env.LOCALAPPDATA = root;
    const current = path.join(root, 'dsh-campus-api-fix', 'data');
    const legacy = path.join(root, 'LinkSuture', 'data');
    assert.equal(settings.resolveDataRoot(), current);
    fs.mkdirSync(legacy, { recursive: true });
    assert.equal(settings.resolveDataRoot(), legacy);
    fs.mkdirSync(current, { recursive: true });
    assert.equal(settings.resolveDataRoot(), current);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('保存只更新受管设置，保留未知键和同级字段；默认值不写冗余覆盖', () => {
  const dir = tempDir();
  try {
    const file = settings.userConfigPath(dir);
    writeJson(file, {
      apiKey: 'do-not-touch',
      custom: { untouched: [1, 2, 3] },
      repair: { actionCooldownSec: 240, customFlag: 'keep-me' },
    });
    const saved = settings.saveSettings(dir, { intervalSec: 45, 'dns.queryTimeoutMs': 1200, retrySec: 15 });
    assert.equal(saved.valid, true);
    assert.equal(saved.values.intervalSec, 45);
    assert.equal(saved.values['dns.queryTimeoutMs'], 1200);
    assert.equal(saved.overridden.intervalSec, true);
    assert.equal(saved.overridden.retrySec, false);
    let raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(raw.apiKey, 'do-not-touch');
    assert.deepEqual(raw.custom, { untouched: [1, 2, 3] });
    assert.equal(raw.repair.actionCooldownSec, 240);
    assert.equal(raw.repair.customFlag, 'keep-me');
    assert.equal(raw.intervalSec, 45);
    assert.equal(raw.retrySec, undefined);
    assert.equal(fs.readdirSync(dir).some((name) => name.includes('.tmp')), false);

    settings.saveSettings(dir, { intervalSec: 30, 'repair.actionCooldownSec': 180 });
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(raw.intervalSec, undefined);
    assert.equal(raw.repair.actionCooldownSec, undefined);
    assert.equal(raw.repair.customFlag, 'keep-me');
    assert.equal(raw.apiKey, 'do-not-touch');

    const reset = settings.resetSettings(dir);
    assert.deepEqual(reset.values, settings.DEFAULTS);
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(raw['dns.queryTimeoutMs'], undefined);
    assert.equal(raw.apiKey, 'do-not-touch');
    assert.equal(raw.repair.customFlag, 'keep-me');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('设置校验拒绝未知键、非整数、越界、非法对象和退避小于冷却；失败不写入', () => {
  const dir = tempDir();
  try {
    const file = settings.userConfigPath(dir);
    writeJson(file, { intervalSec: 50, keep: 'safe' });
    const before = fs.readFileSync(file, 'utf8');
    const cases = [
      [[], 'BAD_REQUEST'], ['nope', 'BAD_REQUEST'], [null, 'BAD_REQUEST'],
      [{ cookie: 'x' }, 'UNKNOWN_FIELD'], [{ 'dsh.retryPolicy': { mode: 'always' } }, 'UNKNOWN_FIELD'],
      [{ intervalSec: '45' }, 'INVALID_VALUE'], [{ intervalSec: 45.5 }, 'INVALID_VALUE'],
      [{ retrySec: NaN }, 'INVALID_VALUE'], [{ retrySec: null }, 'INVALID_VALUE'],
      [{ intervalSec: 9 }, 'OUT_OF_RANGE'], [{ intervalSec: 3601 }, 'OUT_OF_RANGE'],
      [{ 'repair.backoffMaxSec': 100 }, 'BACKOFF_LT_COOLDOWN'],
    ];
    for (const [input, code] of cases) {
      assert.throws(() => settings.saveSettings(dir, input), (error) => error instanceof settings.SettingsError && error.code === code, JSON.stringify(input));
      assert.equal(fs.readFileSync(file, 'utf8'), before);
    }
    const both = settings.saveSettings(dir, { 'repair.actionCooldownSec': 300, 'repair.backoffMaxSec': 3600 });
    assert.equal(both.values['repair.actionCooldownSec'], 300);
    for (const [input, code] of [
      [{ 'repair.actionCooldownSec': 5000 }, 'BACKOFF_LT_COOLDOWN'],
      [{ 'repair.backoffMaxSec': 200 }, 'BACKOFF_LT_COOLDOWN'],
    ]) {
      assert.throws(() => settings.saveSettings(dir, input), (error) => error.code === code);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('坏 JSON 配置返回不可用状态且保存/重置不会覆盖原文件', () => {
  const dir = tempDir();
  try {
    const file = settings.userConfigPath(dir);
    fs.writeFileSync(file, '{ broken', 'utf8');
    const state = settings.getSettings(dir);
    assert.equal(state.valid, false);
    assert.equal(state.error.code, 'CONFIG_INVALID_JSON');
    assert.deepEqual(state.values, settings.DEFAULTS);
    assert.equal(state.fields.length, 12);
    assert.throws(() => settings.saveSettings(dir, { intervalSec: 40 }), (error) => error.code === 'CONFIG_UNREADABLE');
    assert.throws(() => settings.resetSettings(dir), (error) => error.code === 'CONFIG_UNREADABLE');
    assert.equal(fs.readFileSync(file, 'utf8'), '{ broken');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('插件设置路由同源写入、状态快照随设置变化，拒绝跨源/越界/超大请求并支持重置', async () => {
  const { apply } = await import(pluginUrl);
  const dir = tempDir();
  let running;
  try {
    writeJson(settings.userConfigPath(dir), { intervalSec: 36, keep: 'unknown' });
    const routes = new Map();
    apply({ effect: (fn) => fn(), webServer: { register: (value) => { routes.set(value.path, value); return () => {}; } } }, { dataDir: dir, autoStart: false });
    const route = routes.get('/dsh-campus-api-fix/settings');
    assert.equal(route.kind, 'exact');
    assert.equal(typeof route.handler, 'function');
    assert.equal(route.resource, undefined);
    running = await startRoute(route);
    const { base } = running;
    const settingsUrl = base + '/dsh-campus-api-fix/settings';
    const sameSitePost = (values, headers = {}) => fetch(settingsUrl, post(values, { origin: base, ...headers }));
    const rawPost = (body, headers = {}) => fetch(settingsUrl, {
      method: 'POST', headers: { origin: base, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', ...headers }, body,
    });

    const before = await (await fetch(settingsUrl)).json();
    assert.equal(before.ok, true);
    assert.equal(before.valid, true);
    assert.equal(before.values.intervalSec, 36);
    assert.equal(before.fields.length, 12);
    assert.equal(JSON.stringify(before).includes('unknown') || JSON.stringify(before).includes('keep'), false);

    const savedResponse = await sameSitePost({ values: { intervalSec: 51, 'repair.postActionCheckSec': 12 } });
    assert.equal(savedResponse.status, 200);
    assert.match(savedResponse.headers.get('content-type'), /^application\/json/);
    assert.equal(savedResponse.headers.get('cache-control'), 'no-store');
    const saved = await savedResponse.json();
    assert.equal(saved.values.intervalSec, 51);
    assert.equal(saved.values['repair.postActionCheckSec'], 12);
    const snapshot = await (await routes.get('/dsh-campus-api-fix/status').resource(new Request('http://localhost/dsh-campus-api-fix/status'))).json();
    assert.equal(snapshot.schedule.intervalSec, 51);
    assert.equal(snapshot.version, '0.2.3');

    const beforeRejects = fs.readFileSync(settings.userConfigPath(dir), 'utf8');
    const rejects = [
      [() => sameSitePost({ intervalSec: 60 }, { origin: 'https://evil.example' }), 403, 'CROSS_ORIGIN_FORBIDDEN'],
      [() => sameSitePost({ intervalSec: 60 }, { 'sec-fetch-site': 'cross-site' }), 403, 'CROSS_ORIGIN_FORBIDDEN'],
      [() => sameSitePost({ intervalSec: 60 }, { 'content-type': 'text/plain' }), 415, 'UNSUPPORTED_MEDIA_TYPE'],
      [() => rawPost('{bad'), 400, 'BAD_REQUEST'],
      [() => rawPost('[]'), 400, 'BAD_REQUEST'],
      [() => sameSitePost({ intervalSec: 60, auth: 'token' }), 400, 'UNKNOWN_FIELD'],
      [() => sameSitePost({ intervalSec: 9 }), 422, 'OUT_OF_RANGE'],
      [() => sameSitePost({ intervalSec: 22.5 }), 422, 'INVALID_VALUE'],
      [() => sameSitePost({ 'repair.actionCooldownSec': 999, 'repair.backoffMaxSec': 100 }), 422, 'BACKOFF_LT_COOLDOWN'],
      [() => rawPost(JSON.stringify({ intervalSec: 45, pad: 'x'.repeat(5000) })), 413, 'PAYLOAD_TOO_LARGE'],
    ];
    for (const [send, status, code] of rejects) {
      const response = await send();
      assert.equal(response.status, status, code);
      const body = await response.json();
      assert.equal(body.ok, false);
      assert.equal(body.error.code, code);
      assert.equal(JSON.stringify(body).includes(dir), false);
    }
    assert.equal(fs.readFileSync(settings.userConfigPath(dir), 'utf8'), beforeRejects);

    const wrongMethod = await fetch(settingsUrl, { method: 'PUT' });
    assert.equal(wrongMethod.status, 405);
    assert.equal(wrongMethod.headers.get('allow'), 'GET, POST');
    const resetResponse = await sameSitePost({ reset: true });
    assert.equal(resetResponse.status, 200);
    const reset = await resetResponse.json();
    assert.deepEqual(reset.values, settings.DEFAULTS);
    const raw = JSON.parse(fs.readFileSync(settings.userConfigPath(dir), 'utf8'));
    assert.equal(raw.keep, 'unknown');
    assert.equal(raw.intervalSec, undefined);

    fs.writeFileSync(settings.userConfigPath(dir), '{ broken', 'utf8');
    const invalid = await fetch(settingsUrl);
    assert.equal(invalid.status, 200);
    assert.equal((await invalid.json()).valid, false);
    const refused = await sameSitePost({ intervalSec: 45 });
    assert.equal(refused.status, 409);
    assert.equal((await refused.json()).error.code, 'CONFIG_UNREADABLE');
  } finally {
    if (running) await running.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
