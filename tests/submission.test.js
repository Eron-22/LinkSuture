'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { redact, redactValue, appendJsonl } = require('../src/util');
const { sanitizeReport } = require('../src/report');
const engine = require('../src/engine');
const { parseArgs, confirmRepair } = require('../src/cli');

function withTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-campus-api-fix-submission-'));
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} });
  return dir;
}

test('日志默认脱敏：Key、Cookie、学号、MAC 不落盘，域名/IP/时间/错误码可保留', (t) => {
  const dir = withTempDir(t);
  const cfg = {
    paths: { logs: dir, logFile: path.join(dir, 'dsh-campus-api-fix.log') },
    logRetentionMb: 8,
  };
  const fixtures = {
    apiKey: 'sk-FIXTUREKEY1234567890',
    cookie: 'JSESSIONID=FIXTURE-COOKIE-123',
    studentId: '202312345678',
    mac: 'AA:BB:CC:DD:EE:FF',
    bearer: 'eyJhbGciOiJIUzI1NiJ9.FIXTUREPAYLOAD.SIGNATURE123',
    nestedCookie: 'SESSION=FIXTURE-SESSION',
    password: 'FIXTURE-PASSWORD-9876',
  };
  engine.logEvent(cfg, 'error', 'probe_failed', {
    detail: `Authorization: Bearer ${fixtures.bearer}; Cookie: ${fixtures.cookie}; 学号: ${fixtures.studentId}; MAC ${fixtures.mac}; 密码: ${fixtures.password}`,
    apiKey: fixtures.apiKey,
    cookie: fixtures.cookie,
    nested: { student_id: fixtures.studentId, password: fixtures.password },
    allowed: { host: 'api.deepseek.com', ip: '183.1.2.3', status: 401, at: '2026-12-30T00:00:00.000Z' },
  });

  const raw = fs.readFileSync(cfg.paths.logFile, 'utf8');
  for (const secret of Object.values(fixtures)) assert.ok(!raw.includes(secret), `leaked fixture: ${secret}`);
  const row = JSON.parse(raw.trim());
  assert.equal(row.event, 'probe_failed');
  assert.equal(row.level, 'error');
  assert.equal(row.detail, 'Authorization: [已隐藏]; Cookie: [已隐藏]');
  assert.deepEqual(row.allowed, { host: 'api.deepseek.com', ip: '183.1.2.3', status: 401, at: '2026-12-30T00:00:00.000Z' });
  assert.equal(row.nested.password, '[已隐藏]');
});

test('redactValue 递归隐藏敏感字段并保留诊断字段，appendJsonl 同样兜底', (t) => {
  const dir = withTempDir(t);
  const value = {
    apiKey: 'sk-FIXTUREKEY1234567890',
    x_api_key: 'fixture-x-api-key',
    Cookie: 'a=fixture-cookie',
    'set-cookie': 'sid=fixture-set-cookie',
    student_id: '202312345678',
    mac: 'AA:BB:CC:DD:EE:FF',
    password: 'fixture-password',
    密码: 'fixture-cn-password',
    账号: 'fixture-account',
    nested: [{ authorization: 'Bearer fixture-bearer', status: 503, ip: '183.1.2.3' }],
    error: '学号202312345678 账号: fixture-account 密码是fixture-cn-password MAC aa-bb-cc-dd-ee-ff C:\\Users\\fixture-user\\AppData\\token',
    summary: '固定节点失败；目标 api.deepseek.com:443，HTTP 502，节点 183.1.2.3',
  };
  const clean = redactValue(value);
  const serialized = JSON.stringify(clean);
  for (const secret of ['FIXTUREKEY', 'fixture-x-api-key', 'fixture-cookie', 'fixture-set-cookie', '202312345678', 'AA:BB:CC:DD:EE:FF', 'fixture-password', 'fixture-cn-password', 'fixture-account', 'fixture-bearer', 'fixture-user']) {
    assert.ok(!serialized.includes(secret), `leaked fixture: ${secret}`);
  }
  assert.equal(clean.nested[0].status, 503);
  assert.equal(clean.nested[0].ip, '183.1.2.3');
  assert.ok(clean.summary.includes('api.deepseek.com:443'));
  assert.ok(clean.summary.includes('HTTP 502'));
  assert.ok(clean.summary.includes('183.1.2.3'));

  // A second defensive path writes JSONL directly, without going through engine.logEvent.
  const jsonl = path.join(dir, 'direct.jsonl');
  fs.writeFileSync(jsonl, '', 'utf8');
  appendJsonl(jsonl, [value, { cookie: 'JSESSIONID=fixture-direct-cookie' }]);
  const raw = fs.readFileSync(jsonl, 'utf8');
  assert.ok(!raw.includes('fixture-direct-cookie'));
  assert.ok(!raw.includes('202312345678'));
  assert.ok(raw.includes('183.1.2.3'));
});

test('redact 覆盖请求头、查询串、中文标签、Windows 用户目录与 MAC', () => {
  const cases = [
    ['Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.FIXTUREPAYLOAD.SIGNATURE123', 'eyJhbGciOiJIUzI1NiJ9'],
    ['Cookie: SESSION=FIXTURE-COOKIE; theme=dark', 'FIXTURE-COOKIE'],
    ['Set-Cookie: sid=FIXTURE-SET-COOKIE; HttpOnly', 'FIXTURE-SET-COOKIE'],
    ['https://portal.example/login?token=FIXTURE-QUERY&next=1', 'FIXTURE-QUERY'],
    ['学号202312345678 账号: fixture-account 密码是fixture-cn-password', '2023123456'],
    ['C:\\Users\\fixture-user\\AppData\\Local\\x.json', 'fixture-user'],
    ['MAC AA:BB:CC:DD:EE:FF', 'AA:BB:CC:DD:EE:FF'],
    ['{"api_key":"fixture-json-key","student_id":"202312345678"}', 'fixture-json-key'],
  ];
  for (const [input, secret] of cases) {
    const output = redact(input);
    assert.ok(!output.includes(secret), `${input} -> ${output}`);
  }
  assert.ok(redact('目标 api.deepseek.com:443，IP 183.1.2.3，时间 2026-12-30T00:00:00.000Z，错误码 401').includes('183.1.2.3'));
});

test('保存的报告在默认和显式 includeHostname 模式下都不泄露凭据与个人标识', () => {
  const secret = 'FIXTURE-COOKIE-VALUE';
  const bearer = 'eyJhbGciOiJIUzI1NiJ9.FIXTUREPAYLOAD.SIGNATURE123';
  const student = '202312345678';
  const mac = 'AA:BB:CC:DD:EE:FF';
  const report = {
    summary: '目标 api.deepseek.com:443 返回 401',
    hostInfo: { hostname: 'HOST_FIXTURE' },
    hosts: { path: 'C:\\Users\\fixture-user\\hosts' },
    actionResults: [{ type: 'repair_pin_hosts', ok: true, alias: 'SSID_FIXTURE', detail: `Cookie: SESSION=${secret}; Authorization: Bearer ${bearer}` }],
    extra: { apiKey: 'sk-FIXTUREKEY1234567890', cookie: `sid=${secret}`, student_id: student, mac },
  };
  const hidden = sanitizeReport(report, { privacy: { includeHostname: false } });
  const hiddenJson = JSON.stringify(hidden);
  for (const value of ['HOST_FIXTURE', 'SSID_FIXTURE', 'fixture-user', secret, bearer, student, mac, 'FIXTUREKEY']) {
    assert.ok(!hiddenJson.includes(value), `leaked in default report: ${value}`);
  }
  assert.ok(hiddenJson.includes('api.deepseek.com:443'));

  const revealed = sanitizeReport(report, { privacy: { includeHostname: true } });
  const revealedJson = JSON.stringify(revealed);
  assert.ok(revealedJson.includes('HOST_FIXTURE'));
  for (const value of [secret, bearer, student, mac, 'FIXTUREKEY']) assert.ok(!revealedJson.includes(value), `leaked in revealed report: ${value}`);
  assert.equal(hidden.privacy.networkIdentifiersRedacted, true);
});

test('repair 交互确认：TTY 下只接受明确肯定，dry-run 和 --yes 直接放行，非交互默认拒绝', async () => {
  assert.equal(parseArgs(['repair', '--yes']).yes, true);
  assert.equal(await confirmRepair({ dryRun: true }, { input: { isTTY: false }, output: { isTTY: false, write() {} } }), true);
  assert.equal(await confirmRepair({ yes: true }, { input: { isTTY: false }, output: { isTTY: false, write() {} } }), true);

  const warnings = [];
  const output = { isTTY: true, write: (line) => warnings.push(line) };
  let asked = 0;
  let closed = 0;
  const fakeIo = (answer) => ({
    input: { isTTY: true },
    output,
    createInterface: () => ({
      question: async () => { asked++; return answer; },
      close: () => { closed++; },
    }),
  });
  assert.equal(await confirmRepair({}, fakeIo('y')), true);
  assert.equal(await confirmRepair({}, fakeIo('是')), true);
  assert.equal(await confirmRepair({}, fakeIo('n')), false);
  assert.equal(await confirmRepair({}, fakeIo('')), false);
  assert.equal(asked, 4);
  assert.equal(closed, 4);

  const denied = { isTTY: false, write: (line) => warnings.push(line) };
  assert.equal(await confirmRepair({}, { input: denied, output: denied }), false);
  assert.ok(warnings.some((line) => line.includes('--dry-run') && line.includes('--yes')));
});

test('repair 在非交互环境缺少 --yes 时由 CLI 直接拒绝且不改任何文件', (t) => {
  const dir = withTempDir(t);
  const result = spawnSync(process.execPath, [path.join(__dirname, '..', 'src', 'cli.js'), 'repair', '--json'], {
    env: {
      ...process.env,
      DSH_CAMPUS_API_FIX_DATA_DIR: dir,
      DSH_CAMPUS_API_FIX_USER_CONFIG: path.join(dir, 'private-config.json'),
      DSH_CAMPUS_API_FIX_HOSTS_FILE: path.join(dir, 'hosts'),
      DSH_CAMPUS_API_FIX_DSH_CREDENTIALS: path.join(dir, 'absent-credentials.yaml'),
      DEEPSEEK_API_KEY: '',
    },
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /--dry-run/);
  assert.match(result.stderr, /--yes/);
  assert.equal(fs.existsSync(path.join(dir, 'hosts')), false);
  assert.deepEqual(fs.readdirSync(dir), []);
});
