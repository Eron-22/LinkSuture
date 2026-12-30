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
  fs.appendFileSync(file, JSON.stringify(redactValue(value)) + '\n', 'utf8');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const SENSITIVE_FIELD = /^(?:api[_-]?key|apikey|x[_-]?api[_-]?key|authorization|proxy-authorization|cookie|set-cookie|password|passwd|pwd|secret|client[_-]?secret|token|access[_-]?token|refresh[_-]?token|id[_-]?token|auth[_-]?token|x[_-]?dsh[_-]?auth[_-]?token|session[_-]?id|sessionid|jsessionid|phpsessid|student[_-]?id|student[_-]?number|student[_-]?no|studentid|studentnumber|xuehao|学号|账号|密码|密钥|account|username|user_name|mac|mac[_-]?address|bssid)$/i;
const SENSITIVE_KEY_TEXT = '(?:api[_-]?key|apikey|x[_-]?api[_-]?key|authorization|proxy-authorization|cookie|set-cookie|password|passwd|pwd|secret|client[_-]?secret|token|access[_-]?token|refresh[_-]?token|id[_-]?token|auth[_-]?token|x[_-]?dsh[_-]?auth[_-]?token|session[_-]?id|sessionid|jsessionid|phpsessid|student[_-]?id|student[_-]?number|student[_-]?no|studentid|studentnumber|xuehao|账号|学号|密码|密钥)';

// Never let a key, cookie, student ID or MAC address reach stdout, a report or
// a JSONL log line. Field-level object values are hidden wholesale first; the
// patterns below cover headers, query strings and free-form error messages.
function redact(value) {
  let s = String(value ?? '');
  s = s.replace(/sk-[A-Za-z0-9_-]{8,}/g, 'sk-[已隐藏]');
  s = s.replace(/\b(Bearer)\s+[A-Za-z0-9._~+\/=-]{8,}/gi, '$1 [已隐藏]');
  s = s.replace(/\b(Authorization|Proxy-Authorization|X-DSH-Auth-Token|X-Api-Key)\s*[:=]\s*(?:(?:Bearer|Basic)\s+)?[^\s,;]+/gi, '$1: [已隐藏]');
  s = s.replace(/\b(Cookie|Set-Cookie)\s*[:=]\s*[^\r\n]+/gi, '$1: [已隐藏]');
  try {
    s = s.replace(new RegExp(`("?${SENSITIVE_KEY_TEXT}"?\\s*[:=：]\\s*)"(?:\\\\.|[^"\\\\])*"`, 'gi'), '$1"[已隐藏]"');
    s = s.replace(new RegExp(`("?${SENSITIVE_KEY_TEXT}"?\\s*[:=：]\\s*)(?!["']?\\[已隐藏\\]["']?)[^\\s,;&}\\]]+`, 'gi'), '$1[已隐藏]');
    s = s.replace(/([?&](?:token|access_token|refresh_token|id_token|api_key|apikey|key|password|passwd|pwd|secret|cookie|sessionid|jsessionid|student_id|studentid|student_number|student_no|xuehao)=)[^&#\s"']+/gi, '$1[已隐藏]');
  } catch {
    // A failed pattern must never leak the original value through an error.
    return '[脱敏失败，已隐藏]';
  }
  s = s.replace(/(学号|账号|密码|密钥)(\s*(?:为|是)?\s*[:：=]?\s*)[A-Za-z0-9_.@-]{3,}/g, '$1$2[已隐藏]');
  s = s.replace(/([A-Za-z]:\\Users\\)[^\\\s"']+/gi, '$1[用户]');
  s = s.replace(/(\/home\/)[^/\s"']+/g, '$1[用户]');
  s = s.replace(/\b(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}\b/g, '[MAC已隐藏]');
  s = s.replace(/[A-Za-z0-9_-]{48,}/g, '[长字符串已隐藏]');
  return s;
}

function redactValue(value, seen = new WeakSet(), depth = 0) {
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return redact(value);
  if (typeof value === 'bigint') return redact(value.toString());
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) return redact(value.message);
  if (typeof value !== 'object') return undefined;
  if (seen.has(value) || depth > 16) return '[不可记录]';
  seen.add(value);
  if (Array.isArray(value)) return value.map((item) => redactValue(item, seen, depth + 1));
  const safe = {};
  for (const [key, item] of Object.entries(value)) {
    safe[key] = SENSITIVE_FIELD.test(key) && item !== null && item !== undefined
      ? '[已隐藏]'
      : redactValue(item, seen, depth + 1);
  }
  return safe;
}

function tail(text, max = 180) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? clean.slice(-max) : clean;
}

module.exports = {
  nowIso, sha256, localTime, stamp, ensureDir, readJson, writeJsonAtomic,
  appendJsonl, sleep, redact, redactValue, tail,
};
