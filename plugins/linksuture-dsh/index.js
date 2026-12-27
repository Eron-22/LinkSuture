/**
 * LinkSuture DSH Host half. It exposes one authenticated, read-only,
 * same-origin status resource. No write actions, credentials, or profile
 * changes are reachable through this route.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const here = path.dirname(fileURLToPath(import.meta.url))
const version = require('./package.json').version
const LEVEL_ORDER = { reliable: 3, watching: 2, unknown: 1, unreliable: 0 }
const DEFAULTS = {
  intervalSec: 30, retrySec: 15, failureThreshold: 2,
  reliableScore: 0.70, unreliableScore: 0.50, minSamples: 3, cooldownSec: 180,
  streamIdleTimeoutMs: 300000,
}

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
      streamIdleTimeoutMs: number('streamIdleTimeoutMs') ?? DEFAULTS.streamIdleTimeoutMs,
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

function levelOf(stats, score, samples) {
  if (samples === 0) return 'unknown'
  if (score >= DEFAULTS.reliableScore && samples >= DEFAULTS.minSamples) return 'reliable'
  if (score < DEFAULTS.unreliableScore) return 'unreliable'
  return 'watching'
}

/**
 * Build the complete JSON returned to the browser. Every field is explicitly
 * selected so a future change to state/report files cannot leak tokens, SSIDs,
 * hostnames, process command lines, or probe credentials.
 */
export function buildSnapshot(options = {}) {
  const now = options.now ?? Date.now()
  const dataRoot = options.dataDir || process.env.LINKSUTURE_DATA_DIR ||
    path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'LinkSuture', 'data')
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
    const level = levelOf(value, rawScore, samples)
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
    app: 'LinkSuture',
    version,
    capturedAt: new Date(now).toISOString(),
    available: Boolean(report || Object.keys(state).length),
    schedule: { intervalSec: DEFAULTS.intervalSec, retrySec: DEFAULTS.retrySec },
    guard: {
      alive,
      pid: Number.isInteger(lock.pid) ? lock.pid : null,
      startedAt: typeof lock.startedAt === 'string' ? lock.startedAt : null,
      reportAgeSec,
      fresh: alive && reportAgeSec !== null && reportAgeSec <= 95,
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
    } : null,
    candidates,
    totals,
    pinned,
    dsh: readDshProtection(profileDir),
  }
}

export const inject = ['webServer']

export function apply(ctx, config = {}) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/linksuture/status',
    resource: async (request) => {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method Not Allowed', { status: 405, headers: { allow: 'GET, HEAD' } })
      }
      const body = JSON.stringify(buildSnapshot({ dataDir: config?.dataDir || undefined }))
      const headers = {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      }
      return new Response(request.method === 'HEAD' ? null : body, { status: 200, headers })
    },
  }), 'linksuture: read-only status route')
}

export const _private = { here }
