'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.join(__dirname, '..');
const pluginDir = path.join(root, 'plugins', 'dsh-campus-api-fix-plugin');
const autostart = require(path.join(pluginDir, 'autostart.cjs'));
const hosts = require('../src/hosts');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcaf-startup-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function touch(file, text = '') {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

test('发布插件自带与根源码一致的守护运行时和版本号', () => {
  const rootPkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const pluginPkg = JSON.parse(fs.readFileSync(path.join(pluginDir, 'package.json'), 'utf8'));
  const guardPkg = JSON.parse(fs.readFileSync(path.join(pluginDir, 'guard', 'package.json'), 'utf8'));
  assert.equal(pluginPkg.version, rootPkg.version);
  assert.equal(guardPkg.version, rootPkg.version);
  assert.ok(pluginPkg.files.includes('guard'));
  assert.ok(pluginPkg.files.includes('autostart.cjs'));
  assert.equal(pluginPkg.scripts.prepack, 'node sync-guard.cjs');
  const rootFiles = fs.readdirSync(path.join(root, 'src')).filter((name) => name.endsWith('.js')).sort();
  const guardFiles = fs.readdirSync(path.join(pluginDir, 'guard', 'src')).filter((name) => name.endsWith('.js')).sort();
  assert.deepEqual(guardFiles, rootFiles);
  for (const name of rootFiles) {
    assert.ok(fs.readFileSync(path.join(root, 'src', name)).equals(fs.readFileSync(path.join(pluginDir, 'guard', 'src', name))), name);
  }
  assert.ok(fs.readFileSync(path.join(root, 'config.json')).equals(fs.readFileSync(path.join(pluginDir, 'guard', 'config.json'))));
});

test('Node 解析优先显式路径和 PATH，并能找到 DSH 桌面自带运行时', (t) => {
  const dir = tempDir(t);
  const explicit = path.join(dir, 'explicit', 'node.exe');
  const fromPath = path.join(dir, 'on-path', 'node.exe');
  touch(explicit);
  touch(fromPath);
  assert.equal(autostart.resolveNodeExecutable({ nodeExecutable: explicit, env: { Path: path.dirname(fromPath) }, execPath: 'X:\\app.exe' }), explicit);
  assert.equal(autostart.resolveNodeExecutable({ env: { Path: '"' + path.dirname(fromPath) + '"' }, execPath: 'X:\\app.exe' }), fromPath);
  const app = path.join(dir, 'DeepSeek Harness.exe');
  const bundled = path.join(dir, 'resources', 'runtime', 'primary-runtime', 'dependencies', 'node', 'bin', 'node.exe');
  touch(bundled);
  assert.equal(autostart.resolveNodeExecutable({ env: { PATH: '', ProgramFiles: path.join(dir, 'none') }, execPath: app }), bundled);
});

test('没有可用 Node 时返回 node-not-found，且不尝试启动', (t) => {
  const dataDir = tempDir(t);
  let spawned = false;
  const result = autostart.ensureGuard({
    dataDir,
    env: { PATH: '', Path: '', ProgramFiles: path.join(dataDir, 'no1'), 'ProgramFiles(x86)': path.join(dataDir, 'no2'), LOCALAPPDATA: path.join(dataDir, 'no3') },
    execPath: path.join(dataDir, 'missing', 'DeepSeek Harness.exe'),
    spawnImpl: () => { spawned = true; throw new Error('should not spawn'); },
  });
  assert.deepEqual(result, { ok: false, status: 'node-not-found' });
  assert.equal(spawned, false);
});

test('PID 锁存活时复用守护，不重复启动', (t) => {
  const dataDir = tempDir(t);
  fs.writeFileSync(path.join(dataDir, 'guard.lock'), JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
  let spawned = false;
  const result = autostart.ensureGuard({ dataDir, nodeExecutable: process.execPath, spawnImpl: () => { spawned = true; } });
  assert.deepEqual(result, { ok: true, status: 'already-running', pid: process.pid });
  assert.equal(spawned, false);
});

test('过期锁存在时以分离后台进程启动随包守护，并传递一致的数据目录', (t) => {
  const dataDir = tempDir(t);
  fs.writeFileSync(path.join(dataDir, 'guard.lock'), JSON.stringify({ pid: 2147483647, startedAt: '2026-01-01T00:00:00.000Z' }));
  const calls = [];
  const child = new EventEmitter();
  child.pid = 43210;
  let unreferenced = 0;
  child.unref = () => { unreferenced += 1; };
  const result = autostart.ensureGuard({
    dataDir,
    nodeExecutable: process.execPath,
    env: { PATH: process.env.PATH || process.env.Path || '' },
    spawnImpl: (command, args, options) => {
      calls.push({ command, args, options });
      return child;
    },
  });
  assert.deepEqual(result, { ok: true, status: 'started', pid: 43210 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, process.execPath);
  assert.deepEqual(calls[0].args, [path.join(pluginDir, 'guard', 'src', 'cli.js'), 'guard', '--quiet']);
  assert.equal(calls[0].options.detached, true);
  assert.equal(calls[0].options.windowsHide, true);
  assert.equal(calls[0].options.stdio, 'ignore');
  assert.equal(calls[0].options.env.DSH_CAMPUS_API_FIX_DATA_DIR, dataDir);
  assert.equal(calls[0].options.env.DSH_CAMPUS_API_FIX_USER_CONFIG, path.join(dataDir, 'config.json'));
  assert.equal(unreferenced, 1);
  // A late process error must be swallowed by ensureGuard's listener.
  child.emit('error', Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' }));
});

test('spawn 同步抛错时降级为失败结果，不拖垮宿主启动', (t) => {
  const dataDir = tempDir(t);
  const result = autostart.ensureGuard({
    dataDir,
    nodeExecutable: process.execPath,
    spawnImpl: () => { throw Object.assign(new Error('denied'), { code: 'EACCES' }); },
  });
  assert.deepEqual(result, { ok: false, status: 'spawn-failed', error: 'EACCES' });
});

test('DSH 插件默认在挂载时拉起守护，显式关闭时不启动', async () => {
  const pluginUrl = pathToFileURL(path.join(pluginDir, 'index.js')).href;
  const { apply } = await import(pluginUrl);
  const original = autostart.ensureGuard;
  const seen = [];
  autostart.ensureGuard = (options) => { seen.push(options); return { ok: true, status: 'started', pid: 1 }; };
  const ctx = {
    effect: (fn) => fn(),
    webServer: { register: () => () => {} },
  };
  try {
    apply(ctx, { dataDir: path.join(root, 'tests', 'nonexistent-data') });
    assert.equal(seen.length, 1);
    assert.equal(seen[0].dataDir, path.join(root, 'tests', 'nonexistent-data'));
    apply(ctx, { dataDir: path.join(root, 'tests', 'other-data'), autoStart: false });
    assert.equal(seen.length, 1);
  } finally {
    autostart.ensureGuard = original;
  }
});

test('hosts 目录不可创建临时文件时回退直接覆盖目标文件并清理临时文件', (t) => {
  const dir = tempDir(t);
  const target = path.join(dir, 'hosts');
  fs.writeFileSync(target, '127.0.0.1 localhost\n');
  const originalWrite = fs.writeFileSync;
  const tmp = path.join(dir, `.dsh-campus-api-fix-${process.pid}.tmp`);
  fs.writeFileSync = function patched(file, ...rest) {
    if (String(file) === tmp) throw Object.assign(new Error('EACCES: temp directory not writable'), { code: 'EACCES' });
    return originalWrite.call(this, file, ...rest);
  };
  try {
    hosts.writeHosts(target, '# managed\n127.0.0.1 localhost\n');
  } finally {
    fs.writeFileSync = originalWrite;
  }
  assert.equal(fs.readFileSync(target, 'utf8'), '# managed\n127.0.0.1 localhost\n');
  assert.equal(fs.existsSync(tmp), false);
  assert.deepEqual(fs.readdirSync(dir), ['hosts']);
});
