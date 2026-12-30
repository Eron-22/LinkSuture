import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skipped = new Set(['.git', 'node_modules', 'release', '.work', 'coverage']);

function collect(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!skipped.has(entry.name)) collect(path.join(dir, entry.name), out);
    } else if (entry.isFile() && path.extname(entry.name).toLowerCase() === '.ps1') {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

const files = collect(root);
if (files.length === 0) {
  console.log('PowerShell syntax OK: 0 file(s)');
  process.exit(0);
}
const checker = path.join(root, 'scripts', 'check-powershell-syntax.ps1');
const candidates = process.platform === 'win32' ? ['powershell.exe', 'pwsh'] : ['pwsh', 'powershell'];
let executable;
for (const candidate of candidates) {
  const probe = spawnSync(candidate, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', 'exit 0'], { windowsHide: true });
  if (!probe.error) { executable = candidate; break; }
}
if (!executable) {
  console.error('PowerShell executable not found; cannot check .ps1 syntax.');
  process.exit(1);
}
const result = spawnSync(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', checker, ...files], {
  stdio: 'inherit',
  windowsHide: true,
});
if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
