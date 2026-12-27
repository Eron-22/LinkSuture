'use strict';

const fs = require('node:fs');

function unquote(value) {
  value = value.trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1);
  }
  return value;
}

// DSH stores the two supported credentials as plain YAML scalars in the local
// credential store. This deliberately parses only those known keys: it never
// expands YAML, executes tags, or serializes the store anywhere.
function parseDshCredentials(text) {
  const lines = String(text).split(/\r?\n/);
  const refs = {};
  const account = {};
  let section = '';
  let record = '';
  for (const line of lines) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    const indent = line.length - line.trimStart().length;
    const trimmed = line.trim();
    if (indent === 0) {
      section = trimmed.endsWith(':') ? trimmed.slice(0, -1) : '';
      record = '';
    } else if (section === 'refs' && indent === 2 && trimmed.includes(':')) {
      const at = trimmed.indexOf(':');
      const key = trimmed.slice(0, at).trim();
      const raw = unquote(trimmed.slice(at + 1));
      if (raw) refs[key] = raw;
    } else if (section === 'records' && indent === 2 && trimmed.endsWith(':')) {
      record = trimmed.slice(0, -1);
    } else if (section === 'records' && record === 'deepseek-account-platform/default' && indent >= 4 && trimmed.startsWith('token:')) {
      const raw = unquote(trimmed.slice('token:'.length));
      if (raw) account.token = raw;
    }
  }
  return { apiKey: refs.DEEPSEEK_API_KEY, accountToken: account.token };
}

function loadCredentials(cfg) {
  const mode = cfg.credentials.mode || 'auto';
  // Defence in depth: config validation is not the only gate. Probe code must
  // never hand a credential to any other host, even if a future caller skips
  // validateConfig() or mutates the config after loading.
  if (mode !== 'none' && cfg.targetHost !== 'api.deepseek.com') {
    throw new Error('凭据探测仅允许 targetHost=api.deepseek.com；已拒绝向其他主机发送凭据。');
  }
  const source = [];
  let parsed = {};
  if (mode !== 'none') {
    try {
      parsed = parseDshCredentials(fs.readFileSync(cfg.credentials.dshCredentialsPath, 'utf8'));
    } catch {
      // Missing/unreadable credential store is a normal unverified condition.
    }
  }
  const envKey = mode === 'account-message' ? undefined : process.env.DEEPSEEK_API_KEY || undefined;
  const apiKey = envKey || (mode === 'api-key' || mode === 'auto' ? parsed.apiKey : undefined);
  if (apiKey) source.push(envKey ? '环境变量 DEEPSEEK_API_KEY' : 'DSH 凭据库（API Key）');
  // Account tokens are long-lived credentials for DSH's private message
  // endpoint. They are never used merely because auto mode found them: the
  // private endpoint is an explicit, documented opt-in.
  // Both conditions are required for the private compatibility endpoint. The
  // CLI flag is an additional opt-in, never a bypass around the config guard.
  const allowAccountToken = cfg.credentials.allowAccountTokenProbe === true
    && (mode === 'account-message' || mode === 'auto');
  const accountToken = allowAccountToken ? parsed.accountToken : undefined;
  if (accountToken) source.push('DSH 凭据库（账号令牌，私有消息接口，仅直连 api.deepseek.com）');
  return { apiKey, accountToken, source, mode };
}

module.exports = { parseDshCredentials, loadCredentials };
