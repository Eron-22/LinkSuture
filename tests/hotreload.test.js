'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const rootDir = path.join(__dirname, '..');

function waitFor(check, timeoutMs) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const timer = setInterval(() => {
      let value;
      try { value = check(); } catch (error) { clearInterval(timer); reject(error); return; }
      if (value) { clearInterval(timer); resolve(value); }
      else if (Date.now() - started > timeoutMs) { clearInterval(timer); reject(new Error('Timed out waiting for guard output')); }
    }, 40);
  });
}

test('守护运行中保存设置会在下一轮热加载，并按新间隔安排巡检', { timeout: 45000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dcaf-reload-'));
  const data = path.join(root, 'data');
  const userConfig = path.join(root, 'config.json');
  const hostsFile = path.join(root, 'hosts');
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(hostsFile, '127.0.0.1 localhost\r\n', 'utf8');
  const initial = {
    targetHost: '127.0.0.1', port: 1, intervalSec: 10, retrySec: 1, probeTimeoutMs: 200,
    portal: { enabled: false }, dns: { queryTimeoutMs: 100, resolvers: [] },
    candidates: { seed: ['127.0.0.1'], max: 1 }, credentials: { mode: 'none' },
  };
  fs.writeFileSync(userConfig, JSON.stringify(initial, null, 2), 'utf8');
  let child;
  let stderr = '';
  try {
    child = spawn(process.execPath, [path.join(rootDir, 'src', 'cli.js'), 'guard', '--dry-run', '--quiet', '--json', '--max-cycles', '2'], {
      cwd: rootDir,
      env: {
        ...process.env, DSH_CAMPUS_API_FIX_DATA_DIR: data, DSH_CAMPUS_API_FIX_USER_CONFIG: userConfig,
        DSH_CAMPUS_API_FIX_HOSTS_FILE: hostsFile,
      },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    const exit = new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code) => resolve(code));
    });
    await waitFor(() => stdout.includes('"cycle":1'), 22000);
    // The guard is now sleeping between cycles. Saving the same user file the
    // plugin Settings page writes must wake it and apply all supported fields.
    const changed = {
      ...initial, intervalSec: 42, retrySec: 3, probeTimeoutMs: 333,
      failureThreshold: 5, dns: { queryTimeoutMs: 222, resolvers: [] },
      portal: { enabled: false, timeoutMs: 555 },
      reliability: { minSamples: 7, cooldownSec: 60 },
      repair: { actionCooldownSec: 30, backoffMaxSec: 900, postActionCheckSec: 4, maxRecoveryAttemptsPerHour: 4 },
    };
    fs.writeFileSync(userConfig, JSON.stringify(changed, null, 2), 'utf8');
    const code = await exit;
    assert.equal(code, 0, stderr || stdout);
    const lines = stdout.trim().split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
    assert.deepEqual(lines.map((line) => line.cycle), [1, 2]);

    const logFile = path.join(data, 'logs', 'dsh-campus-api-fix.log');
    const events = fs.readFileSync(logFile, 'utf8').trim().split(/\r?\n/).map((line) => JSON.parse(line));
    const reload = events.find((event) => event.event === 'guard_settings_reloaded');
    assert.ok(reload, 'missing guard_settings_reloaded event');
    assert.equal(reload.intervalSec, 42);
    assert.equal(reload.retrySec, 3);
    assert.equal(reload.probeTimeoutMs, 333);
    assert.equal(reload.dnsQueryTimeoutMs, 222);
    assert.equal(reload.portalTimeoutMs, 555);
    assert.equal(reload.failureThreshold, 5);
    assert.equal(reload.reliableMinSamples, 7);
    assert.equal(reload.cooldownSec, 60);
    assert.equal(reload.actionCooldownSec, 30);
    assert.equal(reload.backoffMaxSec, 900);
    assert.equal(reload.postActionCheckSec, 4);
    assert.equal(reload.maxRecoveryAttemptsPerHour, 4);
    const second = events.find((event) => event.event === 'cycle_complete' && event.cycle === 2);
    assert.ok(second, 'second cycle did not run');
    assert.ok([3000, 42000].includes(second.nextCheckMs), 'second cycle did not use the reloaded pacing: ' + second.nextCheckMs);
    assert.equal(fs.readFileSync(hostsFile, 'utf8'), '127.0.0.1 localhost\r\n');
  } finally {
    if (child && child.exitCode === null) child.kill();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
