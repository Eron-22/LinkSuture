'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function nowIso() {
  return new Date().toISOString();
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function pad(n) {
  return String(n).padStart(2, '0');
}

function localTime(value = new Date()) {
  const d = value instanceof Date ? value : new Date(value);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function stamp(value = new Date()) {
  const d = value instanceof Date ? value : new Date(value);
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function readJson(file, fallback = undefined) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(file, value) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', 'utf8');
  try {
    fs.renameSync(tmp, file);
  } catch {
    fs.copyFileSync(tmp, file);
    try { fs.unlinkSync(tmp); } catch {}
  }
}

function appendJsonl(file, value) {
  ensureDir(path.dirname(file));
  fs.appendFileSync(file, JSON.stringify(value) + '\n', 'utf8');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Never let a key/token reach stdout, a JSON report or a log file.
function redact(value) {
  let s = String(value ?? '');
  s = s.replace(/sk-[A-Za-z0-9_-]{8,}/g, 'sk-[已隐藏]');
  s = s.replace(/(authorization\s*[:=]\s*bearer\s+)[^\s,;]+/gi, '$1[已隐藏]');
  s = s.replace(/(x-dsh-auth-token\s*[:=]\s*)[^\s,;]+/gi, '$1[已隐藏]');
  s = s.replace(/(token\s*[:=]\s*)[^\s,;]+/gi, '$1[已隐藏]');
  s = s.replace(/[A-Za-z0-9_-]{48,}/g, '[长字符串已隐藏]');
  return s;
}

function tail(text, max = 180) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? clean.slice(-max) : clean;
}

module.exports = {
  nowIso, sha256, localTime, stamp, ensureDir, readJson, writeJsonAtomic,
  appendJsonl, sleep, redact, tail,
};
