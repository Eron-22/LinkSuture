/**
 * DSH Campus API Fix DSH Host half. The status resource is read-only. A
 * separate same-origin JSON route edits only the guard's twelve numeric
 * pacing fields in its own user config; credentials, DSH profile settings and
 * host networking are never reachable through these routes.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const here = path.dirname(fileURLToPath(import.meta.url))
const version = require('./package.json').version
const settingsStore = require('./settings.cjs')
const autostart = require('./autostart.cjs')
const LEVEL_ORDER = { reliable: 3, watching: 2, unknown: 1, unreliable: 0 }
const SCORE = { reliable: 0.70, unreliable: 0.50 }
const STREAM_IDLE_TIMEOUT_DEFAULT_MS = 300000
const MAX_SETTINGS_BODY = 4096

const clamp = (n, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n))
const isoAgeSec = (iso, now) => {
  const at = Date.parse(iso)
  return Number.isFinite(at) ? Math.max(0, Math.round((now - at) / 1000)) : null
}

function readJson(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null }
}

function readText(file) {
  try { return readFileSync(file, 'utf8') } catch { return '' }
}

function latestReport(reportsDir) {
  try {
    // The guard's healthy fast path refreshes latest.json without rotating a
    // new archive. Prefer it so freshness reflects those lightweight checks.
    const latest = readJson(path.join(reportsDir, 'latest.json'))
    if (latest && typeof latest === 'object') return latest
    const files = readdirSync(reportsDir)
      .filter((name) => /^report-.*\.json$/.test(name))
      .map((name) => ({ name, mtime: statSync(path.join(reportsDir, name)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime)
    return files.length ? readJson(path.join(reportsDir, files[0].name)) : null
  } catch { return null }
}

function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try { process.kill(pid, 0); return true } catch (error) { return error.code === 'EPERM' }
}

/** Read only safe fields of the two model-provider entries from the profile patch. */
export function readDshProtection(profileDir) {
  const raw = readText(path.join(profileDir || '', 'cordis.patch.yml'))
  if (!raw) return { profile: process.env.DSH_PROFILE || null, providers: [] }
  const lines = raw.replace(/\r\n/g, '\n').split('\n')
  const ids = new Set(['llm-deepseek', 'llm-deepseek-account'])
  const providers = []
  for (let i = 0; i < lines.length; i++) {
    const match = /^- id: (\S+)\s*$/.exec(lines[i])
    if (!match || !ids.has(match[1])) continue
    let end = i + 1
    while (end < lines.length && !/^- /.test(lines[end])) end++
    const chunk = lines.slice(i, end)
    const fieldIndent = (line) => /^\s*/.exec(line)[0].length
    const retryAt = chunk.findIndex((line) => /^\s+retryPolicy:\s*$/.test(line))
    let retryLines = []
    if (retryAt >= 0) {
      const parentIndent = fieldIndent(chunk[retryAt])
      let endRetry = retryAt + 1
      while (endRetry < chunk.length && (chunk[endRetry].trim() === '' || fieldIndent(chunk[endRetry]) > parentIndent)) endRetry++
      retryLines = chunk.slice(retryAt + 1, endRetry)
    }
    const read = (key, source = chunk) => {
      const line = source.find((l) => new RegExp(`^\\s+${key}:\\s*\\S+`).test(l))
      return line ? line.replace(new RegExp(`^\\s+${key}:\\s*`), '').trim() : undefined
    }
    const number = (key, source = chunk) => {
      const n = Number(read(key, source))
      return Number.isFinite(n) ? n : undefined
    }
    const retry = {}
    const mode = read('mode', retryLines)
    const maxRetries = number('maxRetries', retryLines)
    const maxDelayMs = number('maxDelayMs', retryLines)
    if (mode !== undefined) retry.mode = mode
    if (maxRetries !== undefined) retry.maxRetries = maxRetries
    if (maxDelayMs !== undefined) retry.maxDelayMs = maxDelayMs
    providers.push({
      id: match[1],
      retry,
      streamIdleTimeoutMs: number('streamIdleTimeoutMs') ?? STREAM_IDLE_TIMEOUT_DEFAULT_MS,
    })
    i = end - 1
  }
  return { profile: process.env.DSH_PROFILE || null, providers }
}

function scoreOf(stats) {
  if (Number.isFinite(stats.reliability)) return clamp(stats.reliability)
  const s = Math.max(0, Number(stats.successes) || 0)
  const f = Math.max(0, Number(stats.failures) || 0)
  return (s + 1) / (s + f + 2)
}

function samplesOf(stats) {
  if (Number.isFinite(stats.reliabilitySamples)) return Math.max(0, Math.floor(stats.reliabilitySamples))
  return Math.max(0, (Number(stats.successes) || 0) + (Number(stats.failures) || 0))
}

function levelOf(stats, score, samples, minSamples) {
  if (samples === 0) return 'unknown'
  if (score >= SCORE.reliable && samples >= minSamples) return 'reliable'
  if (score < SCORE.unreliable) return 'unreliable'
  return 'watching'
}

/**
 * Build the complete JSON returned to the browser. Every field is explicitly
 * selected so a future change to state/report files cannot leak tokens, SSIDs,
 * hostnames, process command lines, or probe credentials.
 */
export function buildSnapshot(options = {}) {
  const now = options.now ?? Date.now()
  const dataRoot = options.dataDir || settingsStore.resolveDataRoot()
  const guardSettings = settingsStore.getSettings(options.dataDir || undefined)
  const values = guardSettings.values
  const profileDir = options.profileDir || process.env.DSH_PROFILE_DIR || path.join(os.homedir(), '.dsh', 'profiles', process.env.DSH_PROFILE || 'desktop')
  const state = readJson(path.join(dataRoot, 'state.json')) || {}
  const report = latestReport(path.join(dataRoot, 'reports'))
  const lock = readJson(path.join(dataRoot, 'guard.lock')) || {}
  const reportAgeSec = report ? isoAgeSec(report.generatedAt, now) : null
  const alive = processAlive(lock.pid)
  const candidates = Object.entries(state.candidates || {}).map(([ip, stats]) => {
    const value = stats && typeof stats === 'object' ? stats : {}
    const rawScore = scoreOf(value)
    const samples = samplesOf(value)
    const level = levelOf(value, rawScore, samples, values['reliability.minSamples'])
    const avoid = Number(value.avoidUntil) || 0
    const coolingSec = Math.max(0, Math.ceil((avoid - now) / 1000))
    return {
      ip, level, score: Number(rawScore.toFixed(3)), samples,
      kind: typeof value.lastKind === 'string' ? value.lastKind : 'unknown',
      lastStatus: Number.isFinite(value.lastStatus) ? value.lastStatus : null,
      lastMs: Number.isFinite(value.lastMs) ? value.lastMs : null,
      successes: Math.max(0, Number(value.successes) || 0),
      failures: Math.max(0, Number(value.failures) || 0),
      consecutiveFailures: Math.max(0, Number(value.consecutiveFailures) || 0),
      coolingSec: coolingSec > 0 ? coolingSec : 0,
      lastCheckedAt: typeof value.lastCheckedAt === 'string' ? value.lastCheckedAt : null,
      pinned: state.pinnedIp === ip,
    }
  }).sort((a, b) => Number(b.pinned) - Number(a.pinned) ||
    (LEVEL_ORDER[b.level] - LEVEL_ORDER[a.level]) || b.score - a.score || a.ip.localeCompare(b.ip))

  const totals = { reliable: 0, watching: 0, unreliable: 0, unknown: 0, cooling: 0 }
  for (const c of candidates) { totals[c.level]++; if (c.coolingSec > 0) totals.cooling++ }
  const pinned = candidates.find((c) => c.pinned) || null
  return {
    ok: true,
    app: 'DSH Campus API Fix',
    version,
    capturedAt: new Date(now).toISOString(),
    available: Boolean(report || Object.keys(state).length),
    schedule: { intervalSec: values.intervalSec, retrySec: values.retrySec },
    guard: {
      alive,
      pid: Number.isInteger(lock.pid) ? lock.pid : null,
      startedAt: typeof lock.startedAt === 'string' ? lock.startedAt : null,
      reportAgeSec,
      // A guard sleeping for a long configured interval is still healthy.
      fresh: alive && reportAgeSec !== null && reportAgeSec <= Math.max(95, Math.max(values.intervalSec, values.retrySec) + 30),
    },
    state: {
      pinnedIp: typeof state.pinnedIp === 'string' ? state.pinnedIp : null,
      lastVerdict: typeof state.lastVerdict === 'string' ? state.lastVerdict : null,
      runCount: Math.max(0, Number(state.runCount) || 0),
      lastActionAt: Number.isFinite(state.lastActionAt) && state.lastActionAt > 0 ? state.lastActionAt : null,
    },
    report: report ? {
      id: typeof report.id === 'string' ? report.id : null,
      generatedAt: typeof report.generatedAt === 'string' ? report.generatedAt : null,
      verdict: typeof report.verdict === 'string' ? report.verdict : null,
      elapsedMs: Number.isFinite(report.elapsedMs) ? report.elapsedMs : null,
      nextCheckMs: Number.isFinite(report.nextCheckMs) ? report.nextCheckMs : null,
      checkMode: report.checkMode === 'quick' || report.checkMode === 'full' ? report.checkMode : null,
      deepCheckSec: Number.isFinite(report.deepCheckSec) ? report.deepCheckSec : null,
    } : null,
    candidates,
    totals,
    pinned,
    dsh: readDshProtection(profileDir),
  }
}

export const inject = ['webServer']

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
}

function json(status, value, extraHeaders = {}) {
  return new Response(JSON.stringify(value), { status, headers: { ...JSON_HEADERS, ...extraHeaders } })
}

function sameOrigin(request) {
  if (request.headers.get('sec-fetch-site') === 'cross-site') return false
  const origin = request.headers.get('origin')
  if (!origin) return true
  try { return new URL(origin).origin === new URL(request.url).origin } catch { return false }
}

/** Only these codes are returned to the browser; internal paths never are. */
const SETTINGS_STATUS = {
  BAD_REQUEST: 400, UNKNOWN_FIELD: 400, PAYLOAD_TOO_LARGE: 413, UNSUPPORTED_MEDIA_TYPE: 415,
  INVALID_VALUE: 422, OUT_OF_RANGE: 422, BACKOFF_LT_COOLDOWN: 422, CONFIG_UNREADABLE: 409,
}

async function settingsResponse(request, dataDir) {
  if (request.method === 'GET') {
    return json(200, { ok: true, ...settingsStore.getSettings(dataDir) })
  }
  if (request.method !== 'POST') return json(405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED' } }, { allow: 'GET, POST' })
  if (!sameOrigin(request)) return json(403, { ok: false, error: { code: 'CROSS_ORIGIN_FORBIDDEN' } })
  if ((request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase() !== 'application/json') {
    return json(415, { ok: false, error: { code: 'UNSUPPORTED_MEDIA_TYPE' } })
  }
  const raw = await request.text()
  if (raw.length > MAX_SETTINGS_BODY) return json(413, { ok: false, error: { code: 'PAYLOAD_TOO_LARGE' } })
  let body
  try { body = JSON.parse(raw) } catch { return json(400, { ok: false, error: { code: 'BAD_REQUEST' } }) }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json(400, { ok: false, error: { code: 'BAD_REQUEST' } })
  try {
    let saved
    if (body.reset === true) saved = settingsStore.resetSettings(dataDir)
    else saved = settingsStore.saveSettings(dataDir, Object.prototype.hasOwnProperty.call(body, 'values') ? body.values : body)
    return json(200, { ok: true, ...saved })
  } catch (error) {
    const code = error instanceof settingsStore.SettingsError ? error.code : 'SETTINGS_WRITE_FAILED'
    return json(SETTINGS_STATUS[code] || 500, { ok: false, error: { code, field: error instanceof settingsStore.SettingsError ? error.field : null } })
  }
}

/**
 * Read at most `limit` bytes from an IncomingMessage. Oversized bodies are
 * drained (never buffered further) so the 413 response can be delivered on the
 * same connection. Returns a UTF-8 string only when within the limit.
 */
function readBoundedBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0
    let done = false
    const chunks = []
    const finish = (fn, value) => { if (!done) { done = true; fn(value) } }
    req.on('data', (chunk) => {
      if (done) return
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      size += buffer.length
      if (size > limit) finish(resolve, { tooLarge: true })
      else chunks.push(buffer)
    })
    req.on('end', () => finish(resolve, { tooLarge: false, raw: Buffer.concat(chunks).toString('utf8') }))
    req.on('error', (error) => finish(reject, error))
    req.on('aborted', () => finish(reject, new Error('request aborted')))
  })
}

async function writeNodeResponse(res, response) {
  res.statusCode = response.status
  for (const [name, value] of response.headers) {
    if (name.toLowerCase() === 'set-cookie') continue
    res.setHeader(name, value)
  }
  res.end(Buffer.from(await response.arrayBuffer()))
}

/**
 * DSH's WebResource routes only deliver GET/HEAD; a Fetch resource cannot
 * receive POST. Settings are therefore a full HTTP handler, while GET still
 * runs through the same strict Fetch-side logic used by the unit tests.
 */
async function settingsHandler(req, res, dataDir) {
  try {
    const method = String(req.method || 'GET').toUpperCase()
    if (method !== 'GET' && method !== 'POST') {
      return writeNodeResponse(res, json(405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED' } }, { allow: 'GET, POST' }))
    }
    let raw
    if (method === 'POST') {
      const body = await readBoundedBody(req, MAX_SETTINGS_BODY)
      if (body.tooLarge) return writeNodeResponse(res, json(413, { ok: false, error: { code: 'PAYLOAD_TOO_LARGE' } }))
      raw = body.raw
    }
    const headers = new Headers()
    for (const [key, value] of Object.entries(req.headers || {})) {
      if (Array.isArray(value)) for (const item of value) headers.append(key, item)
      else if (value !== undefined) headers.set(key, String(value))
    }
    const host = req.headers?.host || 'localhost'
    const request = new Request(new URL(req.url || '/dsh-campus-api-fix/settings', 'http://' + host), {
      method, headers, ...(method === 'POST' ? { body: raw } : {}),
    })
    return await writeNodeResponse(res, await settingsResponse(request, dataDir))
  } catch {
    if (!res.headersSent) {
      res.statusCode = 500
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.setHeader('cache-control', 'no-store')
      res.setHeader('x-content-type-options', 'nosniff')
    }
    res.end(JSON.stringify({ ok: false, error: { code: 'SETTINGS_WRITE_FAILED' } }))
  }
}

export function apply(ctx, config = {}) {
  const dataDir = config?.dataDir || undefined
  // The plugin is the autostart entry point: when DSH opens, launch the
  // bundled guard if no live guard owns the PID lock. Already-running guards
  // (including a manual Start-AutoFix window) are reused, never duplicated.
  // Set autoStart:false only for tests or an explicit operator opt-out;
  // ensureGuard never throws, so a missing Node cannot break DSH startup.
  if (config?.autoStart !== false) {
    const launch = autostart.ensureGuard({ dataDir })
    if (!launch.ok) console.warn(`[dsh-campus-api-fix] guard autostart: ${launch.status}`)
  }
  ctx.effect(() => {
    const disposeStatus = ctx.webServer.register({
      kind: 'exact',
      path: '/dsh-campus-api-fix/status',
      resource: async (request) => {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          return new Response('Method Not Allowed', { status: 405, headers: { allow: 'GET, HEAD' } })
        }
        const body = JSON.stringify(buildSnapshot({ dataDir }))
        return new Response(request.method === 'HEAD' ? null : body, { status: 200, headers: JSON_HEADERS })
      },
    })
    const disposeSettings = ctx.webServer.register({
      kind: 'exact',
      path: '/dsh-campus-api-fix/settings',
      handler: (req, res) => settingsHandler(req, res, dataDir),
    })
    return () => {
      if (typeof disposeStatus === 'function') disposeStatus()
      if (typeof disposeSettings === 'function') disposeSettings()
    }
  }, 'dsh-campus-api-fix: status and scoped settings routes')
}

export const _private = { here }
