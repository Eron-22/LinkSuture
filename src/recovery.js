'use strict';

const HOUR_MS = 3600000;

function recentAttempts(state, now) {
  return (Array.isArray(state.recoveryAttempts) ? state.recoveryAttempts : [])
    .map(Number)
    .filter((t) => Number.isFinite(t) && t <= now && t > now - HOUR_MS);
}

function cooldownMs(state, cfg) {
  const base = Math.max(10, Number(cfg.repair?.actionCooldownSec) || 180) * 1000;
  const cap = Math.max(base, (Number(cfg.repair?.backoffMaxSec) || 1800) * 1000);
  // First attempt waits the base cooldown; later consecutive attempts double
  // it (capped), without an unnecessary extra 2x on the very first retry.
  const exponent = Math.min(6, Math.max(0, (Number(state.consecutiveRecoveries) || 0) - 1));
  return Math.min(cap, base * (2 ** exponent));
}

/**
 * Local recovery is deliberately rate-limited and exponentially backed off.
 * Old state files only had lastReconnectAt/lastAdapterRestartAt; keep honoring
 * those fields so upgrades cannot immediately repeat an earlier action.
 */
function canAttemptRecovery(state, cfg, now) {
  if (!state || !cfg?.repair) return false;
  if ((Number(state.nextRecoveryAt) || 0) > now) return false;
  const latest = Math.max(
    Number(state.lastRecoveryAt) || 0,
    Number(state.lastReconnectAt) || 0,
    Number(state.lastAdapterRestartAt) || 0,
    Number(state.lastDhcpRenewAt) || 0,
  );
  if (latest && now - latest < cooldownMs(state, cfg)) return false;
  const max = Math.max(1, Number(cfg.repair.maxRecoveryAttemptsPerHour) || 6);
  return recentAttempts(state, now).length < max;
}

function recordRecoveryAttempt(state, type, now, cfg) {
  if (!Array.isArray(state.recoveryAttempts)) state.recoveryAttempts = [];
  state.recoveryAttempts = recentAttempts(state, now).concat(now);
  state.consecutiveRecoveries = Math.min(10, (Number(state.consecutiveRecoveries) || 0) + 1);
  state.lastRecoveryAt = now;
  state.lastRecoveryType = type;
  if (type === 'reconnect_wifi') state.lastReconnectAt = now;
  if (type === 'restart_adapter') state.lastAdapterRestartAt = now;
  if (type === 'renew_dhcp') state.lastDhcpRenewAt = now;
  const delayMs = cooldownMs(state, cfg);
  state.nextRecoveryAt = now + delayMs;
  return { delaySec: Math.round(delayMs / 1000), attemptsLastHour: state.recoveryAttempts.length };
}

function resetRecovery(state, now = Date.now()) {
  state.consecutiveRecoveries = 0;
  state.recoveryAttempts = [];
  state.nextRecoveryAt = 0;
  state.lastRecoveryHealthyAt = now;
}

function cooldownRemainingMs(state, cfg, now) {
  if (!state) return 0;
  const base = Math.max(
    (Number(state.nextRecoveryAt) || 0) - now,
    (Number(state.lastReconnectAt) || 0) + cooldownMs(state, cfg) - now,
    (Number(state.lastAdapterRestartAt) || 0) + cooldownMs(state, cfg) - now,
    (Number(state.lastDhcpRenewAt) || 0) + cooldownMs(state, cfg) - now,
    (Number(state.lastRecoveryAt) || 0) + cooldownMs(state, cfg) - now,
  );
  return Math.max(0, base);
}

module.exports = { HOUR_MS, recentAttempts, cooldownMs, canAttemptRecovery, recordRecoveryAttempt, resetRecovery, cooldownRemainingMs };
