'use strict';

const http = require('node:http');
const https = require('node:https');
const { nowIso } = require('./util');

const MAX_BODY = 65536;

/**
 * Keep only the scheme, host and path. Query strings on captive portals can
 * carry a session identifier or a client MAC; they should not be persisted in
 * reports. Credentials embedded in a URL are never accepted.
 */
function sanitizePortalUrl(value, base) {
  try {
    const u = new URL(value, base);
    if (!['http:', 'https:'].includes(u.protocol)) return null;
    if (u.username || u.password) return null;
    return `${u.origin}${u.pathname}`;
  } catch {
    return null;
  }
}

/**
 * Full URL kept only in memory for the explicit `portal --open` action. It can
 * contain session identifiers, so it is never returned from detection, logged,
 * or written into a report. Control characters and embedded credentials are
 * rejected; URL parsing percent-encodes the remaining characters safely.
 */
function portalOpenUrl(value, base) {
  try {
    if (/[\u0000-\u001f\u007f]/.test(String(value))) return null;
    const u = new URL(value, base);
    if (!['http:', 'https:'].includes(u.protocol)) return null;
    if (u.username || u.password) return null;
    if (u.href.length > 4096) return null;
    return u.href;
  } catch {
    return null;
  }
}

function classifyPortalResponse(spec, response) {
  const status = response.statusCode;
  const expectedStatus = Number(spec.status) || 200;
  const expectedText = spec.expect ? String(spec.expect) : '';
  const body = String(response.body || '');
  const target = response.location ? sanitizePortalUrl(response.location, spec.url) : null;
  const rawTarget = response.location ? portalOpenUrl(response.location, spec.url) : null;

  if (status >= 300 && status < 400) {
    return {
      state: 'portal',
      reason: target ? `HTTP ${status} 重定向到认证/拦截页面` : `HTTP ${status} 重定向，但目标地址不是安全的 HTTP(S) 页面`,
      loginUrl: target || undefined,
      loginUrlRaw: target ? rawTarget || undefined : undefined,
    };
  }
  if (status === expectedStatus && (!expectedText || body.toLowerCase().includes(expectedText.toLowerCase()))) {
    return { state: 'online', reason: '返回了预期的连通性内容' };
  }
  if ([511, 407, 220, 401].includes(status)) {
    const fallback = sanitizePortalUrl(spec.url) || undefined;
    return { state: 'portal', reason: `HTTP ${status}：网络要求先完成认证或接受使用条款`, loginUrl: fallback, loginUrlRaw: portalOpenUrl(spec.url) || undefined };
  }
  if (status >= 200 && status < 300) {
    // A transparent captive portal can answer 200 with its own login HTML on
    // the original connectivity URL. That is a mismatch, not proof of internet.
    const looksLikePortalPage = /<html|<form|登录|认证|上网|portal|login/i.test(body);
    return {
      state: looksLikePortalPage ? 'portal' : 'suspect',
      reason: `HTTP ${status}，但没有返回预期的连通性内容${looksLikePortalPage ? '，像是门户页面' : ''}`,
      loginUrl: looksLikePortalPage ? sanitizePortalUrl(spec.url) || undefined : undefined,
      loginUrlRaw: looksLikePortalPage ? portalOpenUrl(spec.url) || undefined : undefined,
    };
  }
  return { state: 'suspect', reason: `HTTP ${status}，与预期状态 ${expectedStatus} 不符` };
}

function requestPortalProbe(spec, timeoutMs) {
  return new Promise((resolve) => {
    let target;
    try { target = new URL(spec.url); } catch { resolve({ state: 'inconclusive', reason: '探测地址无效' }); return; }
    if (!['http:', 'https:'].includes(target.protocol)) { resolve({ state: 'inconclusive', reason: '探测地址必须是 HTTP(S)' }); return; }
    const started = Date.now();
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve({ ms: Date.now() - started, checkedAt: nowIso(), ...result });
    };
    const client = target.protocol === 'https:' ? https : http;
    const req = client.request({
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || undefined,
      path: `${target.pathname}${target.search}`,
      method: 'GET',
      agent: false,
      timeout: timeoutMs,
      headers: {
        host: target.host,
        connection: 'close',
        accept: 'text/html,text/plain;q=0.9,*/*;q=0.5',
        'cache-control': 'no-store',
        'user-agent': 'DSH Campus API Fix captive-portal-check',
      },
    }, (res) => {
      const chunks = [];
      let bytes = 0;
      res.on('data', (chunk) => {
        bytes += chunk.length;
        if (bytes <= MAX_BODY) chunks.push(chunk);
      });
      res.on('end', () => {
        const response = { statusCode: res.statusCode, location: res.headers.location, body: Buffer.concat(chunks).toString('utf8') };
        finish({ ...classifyPortalResponse(spec, response), statusCode: res.statusCode, contentType: String(res.headers['content-type'] || '').slice(0, 80) });
      });
      res.on('error', () => finish({ state: 'inconclusive', reason: '读取连通性响应失败' }));
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));
    req.on('error', (error) => finish({ state: 'inconclusive', reason: `无法完成无凭据 HTTP 探测（${error.code || error.message}）` }));
    req.end();
  });
}

async function detectCaptivePortal(cfg, { probes } = {}) {
  if (!cfg.portal?.enabled) return { checkedAt: nowIso(), state: 'disabled', probes: [], summary: '认证门户识别已关闭。' };
  const specs = Array.isArray(probes) ? probes : cfg.portal.probes || [];
  if (!specs.length) return { checkedAt: nowIso(), state: 'inconclusive', probes: [], summary: '没有配置连通性探测地址。' };
  const rows = await Promise.all(specs.map(async (spec) => {
    const result = await requestPortalProbe(spec, cfg.portal.timeoutMs);
    return { name: String(spec.name || 'HTTP probe').slice(0, 40), url: sanitizePortalUrl(spec.url) || '', ...result };
  }));
  const portals = rows.filter((x) => x.state === 'portal');
  const online = rows.filter((x) => x.state === 'online');
  let state = 'inconclusive';
  if (portals.length) state = 'portal';
  else if (online.length) state = 'online';
  else if (rows.some((x) => x.state === 'suspect')) state = 'suspect';
  const chosen = state === 'portal' ? portals.find((x) => x.loginUrl) : undefined;
  const loginUrl = chosen?.loginUrl;
  const loginUrlRaw = chosen?.loginUrlRaw;
  const summary = {
    online: '互联网连通性正常，没有发现认证门户拦截。',
    portal: 'HTTP 连通性探测被重定向或返回了认证页面：应先完成校园网/热点登录，不是 hosts 或 DeepSeek 节点问题。',
    suspect: '连通性响应异常，但还不能确认是认证门户；请结合浏览器访问结果判断。',
    inconclusive: '无法完成无凭据的连通性判断（可能是当前没有互联网，或这些探测地址被网络屏蔽）。',
  }[state];
  // Keep the full redirect URL out of structured results. Only the CLI portals
  // action consumes loginUrlRaw in memory after an explicit --open.
  const safeRows = rows.map(({ loginUrlRaw: _omit, ...row }) => row);
  return { checkedAt: nowIso(), state, summary, loginUrl, loginUrlRaw, probes: safeRows };
}

module.exports = { detectCaptivePortal, classifyPortalResponse, sanitizePortalUrl, portalOpenUrl, requestPortalProbe };
