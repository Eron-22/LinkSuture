'use strict';

const https = require('node:https');
const { redact, tail, nowIso } = require('./util');
const { loadCredentials } = require('./credentials');
const VERSION = require('../package.json').version;

const JSON_LIMIT = 262144;

function safeDetail(value, max = 160) {
  return tail(redact(value), max);
}

function requestOnce({ ip, hostname, port = 443, path: urlPath, method = 'POST', headers = {}, body, timeoutMs }) {
  return new Promise((resolve) => {
    const started = Date.now();
    let settled = false;
    function finish(result) {
      if (settled) return;
      settled = true;
      resolve({ ms: Date.now() - started, ...result });
    }
    const req = https.request({
      hostname, family: 4, port, path: urlPath, method, headers,
      lookup: (_host, _opts, cb) => cb(null, ip, 4),
      agent: false,
      timeout: timeoutMs,
    }, (res) => {
      const chunks = [];
      let bytes = 0;
      res.on('data', (chunk) => {
        bytes += chunk.length;
        if (bytes <= JSON_LIMIT) chunks.push(chunk);
      });
      res.on('end', () => finish({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks).toString('utf8'),
        bytes,
        remoteAddress: String(res.socket.remoteAddress || '').replace(/^::ffff:/, ''),
      }));
      res.on('error', (error) => finish({ error: error.code || error.message, bytes }));
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('request timeout'), { code: 'ETIMEDOUT' })));
    req.on('error', (error) => finish({ error: error.code || error.message }));
    if (body !== undefined) req.write(body);
    req.end();
  });
}

function classify(status) {
  if (status === 200) return 'healthy';
  if ([500, 502, 503, 504, 429].includes(status)) return 'degraded';
  if ([401, 403].includes(status)) return 'auth_error';
  return 'config_error';
}

function detailForStatus(status, body) {
  try {
    const j = JSON.parse(body);
    return safeDetail(j?.error?.type || j?.error?.code || j?.error?.message || j?.message || `HTTP ${status}`);
  } catch {
    return `HTTP ${status}`;
  }
}

function looksLikeModels(body) {
  try {
    const j = JSON.parse(body);
    return j !== null && typeof j === 'object' && (Array.isArray(j.data) || Array.isArray(j.models));
  } catch {
    return false;
  }
}

function looksLikeSuccessfulSse(body) {
  return /event:\s*message_stop|"type"\s*:\s*"message_stop"|event:\s*message_delta/.test(body);
}

function looksLikeSuccessfulMessageJson(body) {
  try {
    const j = JSON.parse(body);
    return j?.type === 'message' && Array.isArray(j.content);
  } catch {
    return false;
  }
}

/**
 * Create a probe function for one run. `auto` uses the zero-generation
 * GET /v1/models call with an API key. Account-token probing of the private
 * DSH message endpoint is a separate, explicit opt-in (account-message mode or
 * allowAccountTokenProbe); it is never selected just because a token exists.
 */
function createProber(cfg, credentials = loadCredentials(cfg)) {
  const timeoutMs = cfg.probeTimeoutMs;
  const hostname = cfg.targetHost;
  const port = cfg.port;
  let strategy;
  if (credentials.mode === 'none') strategy = 'unverified';
  else if (credentials.apiKey && ['auto', 'api-key'].includes(credentials.mode)) strategy = 'models';
  else if (credentials.accountToken) strategy = 'account-message';
  else strategy = 'unverified';
  if (strategy !== 'unverified' && hostname !== 'api.deepseek.com') {
    throw new Error('拒绝向非 api.deepseek.com 的目标发送任何凭据。');
  }

  async function one(ip) {
    const started = Date.now();
    let r;
    let mode = strategy;
    if (strategy === 'models') {
      r = await requestOnce({
        ip, hostname, port, path: '/v1/models', method: 'GET', timeoutMs,
        headers: {
          authorization: `Bearer ${credentials.apiKey}`,
          accept: 'application/json',
          'user-agent': `DSH Campus API Fix/${VERSION} (read-only health probe)`,
        },
      });
      if (!r.error && r.status === 200 && looksLikeModels(r.body)) {
        return { ip, kind: 'healthy', status: r.status, ms: r.ms, bytes: r.bytes, detail: 'models 列表正常（未消耗生成额度）', mode, checkedAt: nowIso(), verified: true, remoteAddress: r.remoteAddress };
      }
      if (!r.error && r.status === 404) {
        // Some gateways only expose the message endpoint.
        strategy = 'api-key-message';
        return one(ip);
      }
    }
    if (mode === 'api-key-message' || strategy === 'api-key-message') {
      mode = 'api-key-message';
      const body = JSON.stringify({ model: 'deepseek-chat', max_tokens: 1, stream: true, messages: [{ role: 'user', content: 'Reply OK.' }] });
      r = await requestOnce({
        ip, hostname, port, path: '/anthropic/v1/messages', method: 'POST', timeoutMs,
        headers: {
          authorization: `Bearer ${credentials.apiKey}`,
          'content-type': 'application/json', 'content-length': Buffer.byteLength(body),
          accept: 'text/event-stream', 'anthropic-version': '2023-06-01',
          'user-agent': `DSH Campus API Fix/${VERSION} (minimal authenticated health probe)`,
        },
        body,
      });
      if (!r.error && r.status === 200 && looksLikeSuccessfulSse(r.body)) {
        return { ip, kind: 'healthy', status: r.status, ms: r.ms, bytes: r.bytes, detail: '最小消息请求成功', mode, checkedAt: nowIso(), verified: true, remoteAddress: r.remoteAddress };
      }
    } else if (strategy === 'account-message') {
      mode = 'account-message';
      const body = JSON.stringify({ model: 'deepseek-chat', max_tokens: 1, stream: true, messages: [{ role: 'user', content: 'Reply OK.' }] });
      r = await requestOnce({
        ip, hostname, port, path: '/anthropic/v1/messages', method: 'POST', timeoutMs,
        headers: {
          'x-dsh-auth-token': credentials.accountToken,
          // This is an explicitly opted-in compatibility probe, not the
          // official API. These headers come from explicit user configuration;
          // code defaults are deliberately non-identifying rather than
          // silently impersonating a particular DSH release.
          'x-client-platform': cfg.credentials.accountClientPlatform || 'unknown',
          'x-client-version': cfg.credentials.accountClientVersion || 'unknown',
          'content-type': 'application/json', 'content-length': Buffer.byteLength(body),
          accept: 'text/event-stream', 'anthropic-version': '2023-06-01',
          'user-agent': `DSH Campus API Fix/${VERSION} (minimal authenticated health probe)`,
        },
        body,
      });
      if (!r.error && r.status === 200 && looksLikeSuccessfulSse(r.body)) {
        return { ip, kind: 'healthy', status: r.status, ms: r.ms, bytes: r.bytes, detail: '最小消息请求成功（账号线路）', mode, checkedAt: nowIso(), verified: true, remoteAddress: r.remoteAddress };
      }
    } else {
      mode = 'unverified';
      r = await requestOnce({
        ip, hostname, port, path: '/v1/models', method: 'GET', timeoutMs,
        headers: { accept: 'application/json', 'user-agent': `DSH Campus API Fix/${VERSION} (reachability only)` },
      });
    }
    const latency = r?.ms ?? (Date.now() - started);
    if (r?.error) {
      const kind = strategy === 'unverified' ? 'unverified' : 'degraded';
      return { ip, kind, status: null, ms: latency, error: r.error, detail: r.error === 'ETIMEDOUT' ? '请求超时' : `连接失败：${r.error}`, mode, checkedAt: nowIso(), verified: false };
    }
    if (strategy === 'unverified') {
      // 401 proves only that the edge answered TLS/HTTP, not that an authenticated request can reach a healthy backend.
      return { ip, kind: 'unverified', status: r.status, ms: latency, bytes: r.bytes, detail: `仅确认入口可达（HTTP ${r.status}）；未验证真实 API，不用于自动修复`, mode, checkedAt: nowIso(), verified: false, remoteAddress: r.remoteAddress };
    }
    let kind = classify(r.status);
    let detail = detailForStatus(r.status, r.body);
    if (kind === 'healthy') {
      // An intercepting portal/proxy can return 200 HTML. Only a response that
      // actually looks like the expected API payload is a verified success.
      kind = 'config_error';
      detail = strategy === 'models' ? 'HTTP 200，但返回内容不是预期的 models 列表' : 'HTTP 200，但返回内容不是预期的消息流';
    }
    return { ip, kind, status: r.status, ms: latency, bytes: r.bytes, detail: safeDetail(detail), mode, checkedAt: nowIso(), verified: kind === 'healthy', remoteAddress: r.remoteAddress };
  }

  return {
    strategy,
    getMode: () => strategy,
    probe: one,
  };
}

module.exports = { requestOnce, createProber, classify, looksLikeModels, looksLikeSuccessfulSse };
