'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { ensureDir, sha256, localTime } = require('./util');

const BEGIN = '# >>> DSH Campus API Fix BEGIN (managed automatically)';
const END = '# <<< DSH Campus API Fix END';
const LEGACY_BEGIN = '# >>> deepseek-auto-fix BEGIN (do not edit this block manually)';
const LEGACY_END = '# <<< deepseek-auto-fix END';
// Blocks written by the earlier experimental name are still ours. Keeping
// their exact markers lets an upgrade take ownership and, just as importantly,
// avoids appending a second mapping while the first one is still effective.
const PREVIOUS_BEGIN = '# >>> DSH-NetRescue BEGIN (managed automatically)';
const PREVIOUS_END = '# <<< DSH-NetRescue END';
// v0.1.x shipped under this name. Treat its block as ours so an upgrade
// replaces it in place and never leaves two mappings or loses the baseline.
const FORMER_BEGIN = '# >>> LinkSuture BEGIN (managed automatically)';
const FORMER_END = '# <<< LinkSuture END';

function splitLinesKeepEnds(text) {
  const out = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') { out.push(text.slice(start, i + 1)); start = i + 1; }
  }
  if (start < text.length) out.push(text.slice(start));
  return out;
}

function removeMarkerBlock(content, begin = BEGIN, end = END) {
  let skipping = false;
  let removed = false;
  let block = [];
  const out = [];
  for (const line of splitLinesKeepEnds(content)) {
    const trimmed = line.trim();
    if (!skipping && trimmed === begin) {
      skipping = true;
      removed = true;
      block = [line];
      continue;
    }
    if (skipping) {
      block.push(line);
      if (trimmed === end) skipping = false;
      continue;
    }
    out.push(line);
  }
  // A truncated block (e.g. power loss during an edit) is still ours to remove.
  return { text: out.join(''), removed, block: block.join('') };
}

function inspectHosts(content) {
  const own = removeMarkerBlock(content, BEGIN, END);
  const previous = removeMarkerBlock(content, PREVIOUS_BEGIN, PREVIOUS_END);
  const former = removeMarkerBlock(content, FORMER_BEGIN, FORMER_END);
  const legacy = removeMarkerBlock(content, LEGACY_BEGIN, LEGACY_END);
  return {
    hasOwn: own.removed || previous.removed || former.removed,
    ownIps: parseIps(`${own.block}\n${previous.block}\n${former.block}`),
    hasLegacy: legacy.removed,
    legacyIps: parseIps(legacy.block),
  };
}

function parseIps(block) {
  const out = [];
  for (const raw of String(block || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^(\d{1,3}(?:\.\d{1,3}){3})\s+/);
    if (m) out.push(m[1]);
  }
  return [...new Set(out)];
}

/**
 * Remove only blocks owned by this tool (current or previous name).
 */
function stripOwn(content) {
  return removeMarkerBlock(removeMarkerBlock(removeMarkerBlock(content, BEGIN, END).text, PREVIOUS_BEGIN, PREVIOUS_END).text, FORMER_BEGIN, FORMER_END).text;
}

/**
 * Produce the desired hosts text. Only known DeepSeek blocks are eligible for
 * removal. Every other byte outside them is left untouched.
 */
function renderHosts(originalText, { primaryIp, host, adoptLegacy = false }) {
  if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(primaryIp)) throw new Error('无效的主 IP');
  if (!/^[a-zA-Z0-9.-]+$/.test(host)) throw new Error('无效的主机名');
  const eol = originalText.includes('\r\n') ? '\r\n' : '\n';
  let base = stripOwn(originalText);
  if (adoptLegacy) base = removeMarkerBlock(base, LEGACY_BEGIN, LEGACY_END).text;
  const trimmed = base.replace(/(?:\r?\n)+$/, '');
  const block = [
    BEGIN,
    `# 由 DSH Campus API Fix 在 ${localTime()} 写入；只影响 ${host}，监控心跳会检查节点并在失效时切换。`,
    `${primaryIp} ${host}`,
    END,
  ].join(eol);
  return `${trimmed}${trimmed ? eol + eol : ''}${block}${eol}`;
}

function readHosts(file) {
  return fs.readFileSync(file, 'utf8');
}

function writeHosts(file, content) {
  const tmp = path.join(path.dirname(file), `.dsh-campus-api-fix-${process.pid}.tmp`);
  const buf = Buffer.from(content, 'utf8');
  try {
    // The hosts file itself is often writable for standard users even when
    // its directory is not (e.g. authenticated users have R,W on hosts but
    // only RX on System32\drivers\etc). Try the atomic sibling-temp route
    // first; if the directory is not writable, overwrite the already
    // authorized target file directly. A failed temp write must not abort
    // before that fallback has been attempted.
    let tempReady = false;
    try {
      fs.writeFileSync(tmp, buf, { mode: 0o644 });
      tempReady = true;
    } catch {
      // Fall back to direct overwrite below.
    }
    if (tempReady) {
      try {
        fs.renameSync(tmp, file);
        return;
      } catch {
        // Cross-device or Windows sharing violations also fall back.
      }
    }
    fs.writeFileSync(file, buf);
  } finally {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch {}
  }
}

function backupHosts(dataDir, content) {
  const dir = path.join(dataDir, 'backups');
  ensureDir(dir);
  const file = path.join(dir, `hosts-${Date.now()}.bak`);
  fs.writeFileSync(file, content, 'utf8');
  return file;
}

function restoreHosts(file, baseline) {
  // Restore the original whole file. This is intentionally explicit: the
  // rollback command is the user's request to return to the pre-DSH Campus API Fix state.
  writeHosts(file, baseline);
  return { restored: true, sha256: sha256(baseline) };
}

function checkHostsWritable(file) {
  try {
    fs.accessSync(file, fs.constants.R_OK | fs.constants.W_OK);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.code || error.message };
  }
}

module.exports = {
  BEGIN, END, PREVIOUS_BEGIN, PREVIOUS_END, FORMER_BEGIN, FORMER_END, LEGACY_BEGIN, LEGACY_END,
  splitLinesKeepEnds, removeMarkerBlock, parseIps, inspectHosts, stripOwn, renderHosts,
  readHosts, writeHosts, backupHosts, restoreHosts, checkHostsWritable,
};
