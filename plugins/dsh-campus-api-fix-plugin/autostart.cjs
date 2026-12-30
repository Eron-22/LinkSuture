'use strict';

/**
 * Starts the bundled guard once when DSH loads this plugin. A guard that is
 * already running (for example from a previous DSH window or the manual
 * Start-AutoFix.cmd entry) is reused through its existing PID lock.
 *
 * This module only launches the local, bundled CLI. It never edits hosts,
 * credentials, or settings, and it never requests elevation.
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const settings = require('./settings.cjs');

function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return Boolean(error && error.code === 'EPERM');
  }
}

function lockHolder(dataRoot) {
  try {
    const lock = JSON.parse(fs.readFileSync(path.join(dataRoot, 'guard.lock'), 'utf8'));
    return processAlive(lock && lock.pid) ? lock.pid : null;
  } catch {
    return null;
  }
}

function exists(file) {
  try { return Boolean(file) && fs.statSync(file).isFile(); } catch { return false; }
}

function envPath(env) {
  if (!env) return '';
  return env.PATH || env.Path || env.path || '';
}

/**
 * Electron's process.execPath is the DSH executable, not Node. Prefer an
 * explicit Node path, a PATH lookup, then the Node shipped with DSH desktop.
 */
function resolveNodeExecutable({ nodeExecutable, env = process.env, execPath = process.execPath } = {}) {
  const candidates = [];
  if (nodeExecutable) candidates.push(nodeExecutable);
  if (execPath && /^node(?:\.exe)?$/i.test(path.basename(execPath))) candidates.push(execPath);
  const names = process.platform === 'win32' ? ['node.exe', 'node.cmd'] : ['node'];
  for (const dir of String(envPath(env)).split(path.delimiter)) {
    if (!dir) continue;
    const cleaned = dir.replace(/^"(.*)"$/, '$1');
    for (const name of names) candidates.push(path.join(cleaned, name));
  }
  if (execPath) {
    const appDir = path.dirname(execPath);
    candidates.push(path.join(appDir, 'resources', 'runtime', 'primary-runtime', 'dependencies', 'node', 'bin',
      process.platform === 'win32' ? 'node.exe' : 'node'));
  }
  if (process.platform === 'win32' && env) {
    for (const key of ['ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA']) {
      if (env[key]) candidates.push(path.join(env[key], 'nodejs', 'node.exe'));
    }
  }
  return candidates.find(exists) || null;
}

/**
 * Ensure one bundled guard process is running for this data directory.
 * Returns a small status object instead of throwing so a broken optional
 * autostart can never prevent DSH or the status card from loading.
 */
function ensureGuard(options = {}) {
  const {
    dataDir,
    nodeExecutable,
    guardEntry,
    env = process.env,
    execPath = process.execPath,
    spawnImpl = spawn,
    platform = process.platform,
  } = options;
  if (platform !== 'win32') return { ok: false, status: 'unsupported-platform' };

  const dataRoot = dataDir ? path.resolve(dataDir) : settings.resolveDataRoot();
  const runningPid = lockHolder(dataRoot);
  if (runningPid) return { ok: true, status: 'already-running', pid: runningPid };

  const entry = guardEntry ? path.resolve(guardEntry) : path.join(__dirname, 'guard', 'src', 'cli.js');
  if (!exists(entry)) return { ok: false, status: 'guard-missing' };
  const node = resolveNodeExecutable({ nodeExecutable, env, execPath });
  if (!node) return { ok: false, status: 'node-not-found' };

  const childEnv = { ...env };
  if (dataDir) {
    // Keep the spawned guard and the plugin's status/settings routes on the
    // same explicitly configured store.
    childEnv.DSH_CAMPUS_API_FIX_DATA_DIR = dataRoot;
    childEnv.DSH_CAMPUS_API_FIX_USER_CONFIG = path.join(dataRoot, 'config.json');
  }
  try {
    const child = spawnImpl(node, [entry, 'guard', '--quiet'], {
      cwd: path.resolve(path.dirname(entry), '..'),
      env: childEnv,
      detached: true,
      windowsHide: true,
      stdio: 'ignore',
    });
    if (child && typeof child.on === 'function') child.on('error', () => {});
    if (child && typeof child.unref === 'function') child.unref();
    return { ok: true, status: 'started', pid: child && Number.isInteger(child.pid) ? child.pid : null };
  } catch (error) {
    return { ok: false, status: 'spawn-failed', error: error && error.code ? error.code : 'SPAWN_FAILED' };
  }
}

module.exports = { ensureGuard, resolveNodeExecutable, lockHolder, processAlive };
