'use strict';

/**
 * Per-node EWMA reliability. Counts stay available for the legacy report,
 * while these fields remember older failures instead of forgetting them after
 * one good response. A short penalty box prevents A -> B -> A flapping.
 */
const DEFAULTS = Object.freeze({
  alphaSuccess: 0.25,
  alphaFailure: 0.30,
  minSamples: 3,
  reliableScore: 0.70,
  unreliableScore: 0.50,
  switchMargin: 0.08,
  cooldownSec: 180,
});

const clamp = (n, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));

function policyOf(input) {
  const p = input || {};
  return {
    alphaSuccess: clamp(Number.isFinite(p.alphaSuccess) ? p.alphaSuccess : DEFAULTS.alphaSuccess, 0.01, 1),
    alphaFailure: clamp(Number.isFinite(p.alphaFailure) ? p.alphaFailure : DEFAULTS.alphaFailure, 0.01, 1),
    minSamples: Math.max(1, Math.floor(Number.isFinite(p.minSamples) ? p.minSamples : DEFAULTS.minSamples)),
    reliableScore: clamp(Number.isFinite(p.reliableScore) ? p.reliableScore : DEFAULTS.reliableScore, 0.01, 1),
    unreliableScore: clamp(Number.isFinite(p.unreliableScore) ? p.unreliableScore : DEFAULTS.unreliableScore, 0, 0.99),
    switchMargin: clamp(Number.isFinite(p.switchMargin) ? p.switchMargin : DEFAULTS.switchMargin, 0, 1),
    cooldownSec: Math.max(0, Number.isFinite(p.cooldownSec) ? p.cooldownSec : DEFAULTS.cooldownSec),
  };
}

function legacyScore(stats) {
  const s = Math.max(0, Number(stats?.successes) || 0);
  const f = Math.max(0, Number(stats?.failures) || 0);
  return (s + 1) / (s + f + 2);
}

function scoreOf(stats, policy = policyOf()) {
  if (Number.isFinite(stats?.reliability)) return clamp(stats.reliability);
  return legacyScore(stats);
}

function samplesOf(stats) {
  if (Number.isFinite(stats?.reliabilitySamples)) return Math.max(0, Math.floor(stats.reliabilitySamples));
  return Math.max(0, (Number(stats?.successes) || 0) + (Number(stats?.failures) || 0));
}

function levelOf(stats, input) {
  const policy = policyOf(input);
  const samples = samplesOf(stats);
  if (samples === 0) return 'unknown';
  const score = scoreOf(stats, policy);
  if (score >= policy.reliableScore && samples >= policy.minSamples) return 'reliable';
  if (score < policy.unreliableScore) return 'unreliable';
  return 'watching';
}

const LEVELS = {
  reliable: { label: '可靠', tone: 'ok' },
  watching: { label: '观察中', tone: 'warn' },
  unreliable: { label: '不稳定', tone: 'bad' },
  unknown: { label: '待评估', tone: 'neutral' },
};

function profileOf(stats, input) {
  const policy = policyOf(input);
  const level = levelOf(stats, policy);
  return {
    score: Number(scoreOf(stats, policy).toFixed(3)),
    samples: samplesOf(stats),
    level,
    ...LEVELS[level],
  };
}

function isCoolingDown(stats, now) {
  return Number.isFinite(stats?.avoidUntil) && stats.avoidUntil > now;
}

/**
 * Update the reliability fields of the NEXT stats object. `previous` must be
 * the stats from before the current observation. Legacy state without EWMA
 * fields starts from the Beta-smoothed hit rate of its existing counters.
 */
function applyReliability(previous, next, kind, now, input) {
  const policy = policyOf(input);
  if (kind !== 'healthy' && kind !== 'degraded') return next;
  const prior = Number.isFinite(previous?.reliability) || Number(previous?.successes) > 0 || Number(previous?.failures) > 0
    ? scoreOf(previous, policy) : 0.5;
  next.reliabilitySamples = samplesOf(previous) + 1;
  next.reliability = Number((kind === 'healthy'
    ? prior + (1 - prior) * policy.alphaSuccess
    : prior * (1 - policy.alphaFailure)).toFixed(6));
  if (kind === 'degraded') {
    next.lastFailureAt = new Date(now).toISOString();
    next.avoidUntil = Math.max(Number(previous?.avoidUntil) || 0, now + policy.cooldownSec * 1000);
  } else if (Number(previous?.avoidUntil) > now) {
    next.avoidUntil = previous.avoidUntil;
  }
  return next;
}

module.exports = { DEFAULTS, LEVELS, policyOf, legacyScore, scoreOf, samplesOf, levelOf, profileOf, isCoolingDown, applyReliability };
