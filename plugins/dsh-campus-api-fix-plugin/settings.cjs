'use strict';

/**
 * Settings bridge shared by the DSH plugin and its tests. It is deliberately
 * self-contained (Node built-ins only): DSH installs the plugin directory by
 * itself, so it cannot assume this checkout remains beside the profile.
 *
 * Only the numeric fields below are exposed. Unknown keys already present in
 * the user's file (credentials, DNS target, recovery permissions, …) are
 * preserved byte-for-byte at the JSON value level and stay CLI-managed.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const FIELDS = Object.freeze([
  { key: 'intervalSec', group: 'checks', labelKey: 'setIntervalSec', unit: 's', min: 10, max: 3600, default: 30 },
  { key: 'retrySec', group: 'checks', labelKey: 'setRetrySec', unit: 's', min: 1, max: 600, default: 15 },
  { key: 'probeTimeoutMs', group: 'checks', labelKey: 'setProbeTimeoutMs', unit: 'ms', min: 200, max: 120000, default: 8000 },
  { key: 'dns.queryTimeoutMs', group: 'checks', labelKey: 'setDnsQueryTimeoutMs', unit: 'ms', min: 100, max: 30000, default: 2500 },
  { key: 'portal.timeoutMs', group: 'checks', labelKey: 'setPortalTimeoutMs', unit: 'ms', min: 500, max: 60000, default: 2800 },
  { key: 'failureThreshold', group: 'checks', labelKey: 'setFailureThreshold', unit: 'count', min: 1, max: 20, default: 2 },
  { key: 'reliability.minSamples', group: 'reliability', labelKey: 'setMinSamples', unit: 'samples', min: 1, max: 1000, default: 3 },
  { key: 'reliability.cooldownSec', group: 'reliability', labelKey: 'setCooldownSec', unit: 's', min: 0, max: 86400, default: 180 },
  { key: 'repair.actionCooldownSec', group: 'repair', labelKey: 'setActionCooldownSec', unit: 's', min: 10, max: 86400, default: 180 },
  { key: 'repair.backoffMaxSec', group: 'repair', labelKey: 'setBackoffMaxSec', unit: 's', min: 10, max: 86400, default: 1800 },
  { key: 'repair.postActionCheckSec', group: 'repair', labelKey: 'setPostActionCheckSec', unit: 's', min: 2, max: 300, default: 8 },
  { key: 'repair.maxRecoveryAttemptsPerHour', group: 'repair', labelKey: 'setMaxRecoveryAttemptsPerHour', unit: 'count', min: 1, max: 60, default: 6 },
].map((field) => Object.freeze(field)));

const BY_KEY = new Map(FIELDS.map((field) => [field.key, field]));
const DEFAULTS = Object.freeze(Object.fromEntries(FIELDS.map((field) => [field.key, field.default])));

class SettingsError extends Error {
  constructor(code, field, message) {
    super(message || code);
    this.name = 'SettingsError';
    this.code = code;
    this.field = field || null;
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function exists(file) {
  try { return fs.existsSync(file); } catch { return false; }
}

/** Same location rules as src/config.js, including a safe upgrade from v0.1.x. */
function resolveDataRoot(dataDir) {
  if (dataDir) return path.resolve(dataDir);
  if (process.env.DSH_CAMPUS_API_FIX_DATA_DIR) return path.resolve(process.env.DSH_CAMPUS_API_FIX_DATA_DIR);
  const current = process.platform === 'win32' && process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'dsh-campus-api-fix', 'data')
    : path.join(os.homedir(), '.dsh-campus-api-fix', 'data');
  if (exists(current)) return current;
  const legacy = process.platform === 'win32' && process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'LinkSuture', 'data')
    : path.join(os.homedir(), '.LinkSuture', 'data');
  return exists(legacy) ? legacy : current;
}

function userConfigPath(dataDir) {
  if (dataDir) return path.join(path.resolve(dataDir), 'config.json');
  if (process.env.DSH_CAMPUS_API_FIX_USER_CONFIG) return path.resolve(process.env.DSH_CAMPUS_API_FIX_USER_CONFIG);
  return path.join(resolveDataRoot(), 'config.json');
}

function getPath(object, dotted) {
  let value = object;
  for (const part of dotted.split('.')) {
    if (!isPlainObject(value) || !Object.prototype.hasOwnProperty.call(value, part)) return undefined;
    value = value[part];
  }
  return value;
}

function setPath(object, dotted, value) {
  const parts = dotted.split('.');
  let at = object;
  for (const part of parts.slice(0, -1)) {
    if (!isPlainObject(at[part])) at[part] = {};
    at = at[part];
  }
  at[parts[parts.length - 1]] = value;
}

function removePath(object, dotted) {
  const parts = dotted.split('.');
  const chain = [];
  let at = object;
  for (const part of parts.slice(0, -1)) {
    if (!isPlainObject(at[part])) return;
    chain.push([at, part]);
    at = at[part];
  }
  delete at[parts[parts.length - 1]];
  // Drop only containers that our deletion made empty; preserve siblings.
  for (let i = chain.length - 1; i >= 0; i--) {
    const [parent, key] = chain[i];
    if (isPlainObject(parent[key]) && Object.keys(parent[key]).length === 0) delete parent[key];
  }
}

function readOverrides(dataDir) {
  const file = userConfigPath(dataDir);
  if (!exists(file)) return { raw: {}, error: null };
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!isPlainObject(raw)) return { raw: {}, error: 'CONFIG_NOT_OBJECT' };
    return { raw, error: null };
  } catch {
    // Never echo filesystem paths or parser excerpts through the web route.
    return { raw: {}, error: 'CONFIG_INVALID_JSON' };
  }
}

function clampField(field, value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  if (!Number.isInteger(value)) return undefined;
  return Math.min(field.max, Math.max(field.min, value));
}

function normalizeValues(raw) {
  const values = {};
  for (const field of FIELDS) {
    const candidate = clampField(field, getPath(raw, field.key));
    values[field.key] = candidate === undefined ? field.default : candidate;
  }
  // Mirrors validateConfig(): the exponential cap can never be lower than the
  // first repair action cooldown.
  values['repair.backoffMaxSec'] = Math.max(values['repair.actionCooldownSec'], values['repair.backoffMaxSec']);
  return values;
}

function fieldsForClient() {
  // Defensive copy so a consumer cannot mutate the frozen definitions.
  return FIELDS.map((field) => ({ ...field }));
}

function getSettings(dataDir) {
  const { raw, error } = readOverrides(dataDir);
  const values = normalizeValues(error ? {} : raw);
  const overridden = Object.fromEntries(FIELDS.map((field) => [field.key, !error && values[field.key] !== field.default]));
  const result = { valid: !error, values, defaults: { ...DEFAULTS }, overridden, fields: fieldsForClient() };
  if (error) result.error = { code: error, message: 'The user config file cannot be read as a JSON object.' };
  return result;
}

function validateUpdates(input, currentValues) {
  if (!isPlainObject(input)) throw new SettingsError('BAD_REQUEST', null, 'Expected a JSON object of settings.');
  const clean = {};
  const merged = { ...(currentValues || normalizeValues({})) };
  for (const [key, value] of Object.entries(input)) {
    const field = BY_KEY.get(key);
    if (!field) throw new SettingsError('UNKNOWN_FIELD', key, 'This setting cannot be changed here.');
    if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value)) {
      throw new SettingsError('INVALID_VALUE', key, 'This setting must be a whole number.');
    }
    if (value < field.min || value > field.max) {
      throw new SettingsError('OUT_OF_RANGE', key, `Allowed range is ${field.min}..${field.max}.`);
    }
    clean[key] = value;
    merged[key] = value;
  }
  if (merged['repair.backoffMaxSec'] < merged['repair.actionCooldownSec']) {
    throw new SettingsError('BACKOFF_LT_COOLDOWN', 'repair.backoffMaxSec', 'Maximum recovery backoff must be at least the repair action cooldown.');
  }
  return clean;
}

function writeRaw(file, raw) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = path.join(path.dirname(file), `.config-${process.pid}-${Date.now()}.tmp`);
  const body = JSON.stringify(raw, null, 2) + '\n';
  try {
    fs.writeFileSync(temp, body, { encoding: 'utf8', mode: 0o644 });
    try { fs.renameSync(temp, file); }
    catch { fs.writeFileSync(file, body, 'utf8'); }
  } finally {
    try { if (exists(temp)) fs.unlinkSync(temp); } catch {}
  }
}

function saveSettings(dataDir, input) {
  const { raw, error } = readOverrides(dataDir);
  if (error) throw new SettingsError('CONFIG_UNREADABLE', null, 'The existing user config is not valid JSON; repair or reset it first.');
  const values = normalizeValues(raw);
  const clean = validateUpdates(input, values);
  const next = JSON.parse(JSON.stringify(raw));
  for (const [key, value] of Object.entries(clean)) {
    // Keep the file minimal: values equal to the built-in default need no
    // override. An explicit reset removes only these managed paths.
    if (value === BY_KEY.get(key).default) removePath(next, key);
    else setPath(next, key, value);
  }
  writeRaw(userConfigPath(dataDir), next);
  return getSettings(dataDir);
}

function resetSettings(dataDir) {
  const { raw, error } = readOverrides(dataDir);
  if (error) throw new SettingsError('CONFIG_UNREADABLE', null, 'The existing user config is not valid JSON; repair it before resetting.');
  const next = JSON.parse(JSON.stringify(raw));
  for (const field of FIELDS) removePath(next, field.key);
  writeRaw(userConfigPath(dataDir), next);
  return getSettings(dataDir);
}

module.exports = {
  FIELDS, DEFAULTS, SettingsError, resolveDataRoot, userConfigPath, getSettings,
  validateUpdates, saveSettings, resetSettings, normalizeValues,
};
