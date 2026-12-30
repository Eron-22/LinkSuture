'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function deepMerge(base, override) {
  const out = { ...base };
  for (const [key, value] of Object.entries(override || {})) {
    if (isPlainObject(value) && isPlainObject(out[key])) out[key] = deepMerge(out[key], value);
    else out[key] = value;
  }
  return out;
}

function defaultDataRoot() {
  if (process.env.DSH_CAMPUS_API_FIX_DATA_DIR) return path.resolve(process.env.DSH_CAMPUS_API_FIX_DATA_DIR);
  const current = process.platform === 'win32' && process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'dsh-campus-api-fix', 'data')
    : path.join(os.homedir(), '.dsh-campus-api-fix', 'data');
  // Upgrading from the old name must keep the original hosts backup, state,
  // reports and lock visible. On a fresh install only the new directory is used.
  if (fs.existsSync(current)) return current;
  const legacy = process.platform === 'win32' && process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'LinkSuture', 'data')
    : path.join(os.homedir(), '.LinkSuture', 'data');
  return fs.existsSync(legacy) ? legacy : current;
}

function defaultCredentialStore() {
  if (process.env.DSH_CAMPUS_API_FIX_DSH_CREDENTIALS) return path.resolve(process.env.DSH_CAMPUS_API_FIX_DSH_CREDENTIALS);
  return path.join(os.homedir(), '.dsh', '.credentials.yaml');
}

function userConfigFile() {
  return process.env.DSH_CAMPUS_API_FIX_USER_CONFIG
    ? path.resolve(process.env.DSH_CAMPUS_API_FIX_USER_CONFIG)
    : path.join(defaultDataRoot(), 'config.json');
}

function validateConfig(cfg) {
  if (!/^[a-zA-Z0-9.-]+$/.test(cfg.targetHost)) throw new Error('targetHost 不是合法主机名');
  if (!Number.isInteger(cfg.port) || cfg.port < 1 || cfg.port > 65535) throw new Error('port 必须在 1..65535');
  for (const key of ['intervalSec', 'retrySec', 'probeTimeoutMs', 'failureThreshold']) {
    if (!Number.isFinite(cfg[key]) || cfg[key] <= 0) throw new Error(`${key} 必须为正数`);
  }
  cfg.intervalSec = Math.min(3600, Math.max(10, cfg.intervalSec));
  cfg.retrySec = Math.min(600, Math.max(1, Number(cfg.retrySec) || 15));
  cfg.probeTimeoutMs = Math.min(120000, Math.max(200, cfg.probeTimeoutMs));
  cfg.failureThreshold = Math.min(20, Math.max(1, Math.floor(cfg.failureThreshold)));
  cfg.optimization = cfg.optimization || {};
  cfg.optimization.adaptive = cfg.optimization.adaptive !== false;
  cfg.optimization.deepCheckSec = Math.min(3600, Math.max(60, Math.floor(Number(cfg.optimization.deepCheckSec) || 300)));
  cfg.reports = cfg.reports || {};
  cfg.reports.keep = Math.min(500, Math.max(1, Math.floor(Number(cfg.reports.keep) || 20)));
  // Keep scoring parameters inside useful bounds even if a user config has
  // missing, negative, or unusually large values.
  const r = cfg.reliability = { ...(cfg.reliability || {}) };
  const ratio = (key, fallback) => {
    const value = typeof r[key] === 'number' ? r[key] : Number.NaN;
    r[key] = Number.isFinite(value) ? Math.min(1, Math.max(0.01, value)) : fallback;
  };
  ratio('alphaSuccess', 0.25);
  ratio('alphaFailure', 0.30);
  r.minSamples = Math.min(1000, Math.max(1, Math.floor(Number(r.minSamples) || 3)));
  ratio('reliableScore', 0.70);
  const finiteNumber = (value, fallback) => typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  r.unreliableScore = Math.min(r.reliableScore - 0.01, Math.max(0, finiteNumber(r.unreliableScore, 0.50)));
  r.switchMargin = Math.min(1, Math.max(0, finiteNumber(r.switchMargin, 0.08)));
  r.cooldownSec = Math.min(86400, Math.max(0, finiteNumber(r.cooldownSec, 180)));
  cfg.candidates.max = Math.max(1, Math.floor(cfg.candidates.max));
  cfg.repair = cfg.repair || {};
  cfg.repair.actionCooldownSec = Math.min(86400, Math.max(10, Number(cfg.repair.actionCooldownSec) || 180));
  cfg.repair.maxRecoveryAttemptsPerHour = Math.min(60, Math.max(1, Math.floor(Number(cfg.repair.maxRecoveryAttemptsPerHour) || 6)));
  cfg.repair.backoffMaxSec = Math.min(86400, Math.max(cfg.repair.actionCooldownSec, Number(cfg.repair.backoffMaxSec) || 1800));
  cfg.repair.postActionCheckSec = Math.min(300, Math.max(2, Number(cfg.repair.postActionCheckSec) || 8));
  cfg.dns = cfg.dns || {};
  cfg.dns.queryTimeoutMs = Math.min(30000, Math.max(100, Number(cfg.dns.queryTimeoutMs) || 2500));
  cfg.portal = cfg.portal || {};
  cfg.portal.timeoutMs = Math.min(60000, Math.max(500, Number(cfg.portal.timeoutMs) || 2800));
  cfg.portal.probes = Array.isArray(cfg.portal.probes) ? cfg.portal.probes : [];
  cfg.credentials = cfg.credentials || {};
  if (!['auto', 'api-key', 'account-message', 'none'].includes(cfg.credentials.mode)) throw new Error('credentials.mode 只能是 auto、api-key、account-message 或 none');
  cfg.credentials.allowAccountTokenProbe = cfg.credentials.allowAccountTokenProbe === true;
  if (cfg.credentials.mode === 'account-message' && cfg.credentials.allowAccountTokenProbe !== true) {
    throw new Error('账号令牌走的是非公开兼容接口，默认禁用。确需诊断时，请仅在私有配置中同时设置 credentials.mode="account-message" 与 credentials.allowAccountTokenProbe=true，并自行评估账号与条款风险。');
  }
  if (cfg.credentials.mode !== 'none' && cfg.targetHost !== 'api.deepseek.com') {
    throw new Error('为避免把凭据发给非预期主机，凭据探测只允许 targetHost=api.deepseek.com；自定义目标请使用 credentials.mode=none（仅入口可达性检查）');
  }
  if (!cfg.credentials.dshCredentialsPath) cfg.credentials.dshCredentialsPath = defaultCredentialStore();
  else if (cfg.credentials.dshCredentialsPath.startsWith('~/')) cfg.credentials.dshCredentialsPath = path.join(os.homedir(), cfg.credentials.dshCredentialsPath.slice(2));
  cfg.privacy = cfg.privacy || {};
  cfg.privacy.includeHostname = cfg.privacy.includeHostname === true;
  return cfg;
}

function defaults(overrides = {}) {
  const file = path.join(ROOT, 'config.json');
  const base = JSON.parse(fs.readFileSync(file, 'utf8'));
  const cfg = deepMerge(base, overrides);
  const dataRoot = defaultDataRoot();
  cfg.paths = {
    root: ROOT,
    data: dataRoot,
    state: path.join(dataRoot, 'state.json'),
    lock: path.join(dataRoot, 'guard.lock'),
    logs: path.join(dataRoot, 'logs'),
    logFile: path.join(dataRoot, 'logs', 'dsh-campus-api-fix.log'),
    reports: path.join(dataRoot, 'reports'),
    latestJson: path.join(dataRoot, 'reports', 'latest.json'),
    latestHtml: path.join(dataRoot, 'reports', 'latest.html'),
    history: path.join(dataRoot, 'history.jsonl'),
    backups: path.join(dataRoot, 'backups'),
  };
  cfg.hostsPath = process.env.DSH_CAMPUS_API_FIX_HOSTS_FILE || 'C:\\Windows\\System32\\drivers\\etc\\hosts';
  return validateConfig(cfg);
}

function loadConfig(configPath) {
  let overrides = {};
  // Per-user overrides live with runtime data, never in the public checkout.
  const userFile = userConfigFile();
  try {
    if (fs.existsSync(userFile)) overrides = JSON.parse(fs.readFileSync(userFile, 'utf8'));
  } catch (error) {
    throw new Error(`无法读取用户配置 ${userFile}：${error.message}`);
  }
  if (configPath) {
    overrides = deepMerge(overrides, JSON.parse(fs.readFileSync(path.resolve(configPath), 'utf8')));
  }
  return defaults(overrides);
}

module.exports = { ROOT, deepMerge, defaults, loadConfig, validateConfig, defaultDataRoot, defaultCredentialStore, userConfigFile };
