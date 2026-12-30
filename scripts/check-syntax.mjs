import { readdirSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skipped = new Set(['.git', 'node_modules', 'release', '.work', 'coverage']);
const extensions = new Set(['.js', '.cjs', '.mjs']);

function collect(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!skipped.has(entry.name)) collect(path.join(dir, entry.name), out);
    } else if (entry.isFile() && extensions.has(path.extname(entry.name))) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

const files = collect(root);
let failed = 0;
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { stdio: 'inherit' });
  if (result.status !== 0) {
    failed++;
    console.error(`Syntax check failed: ${path.relative(root, file)}`);
  }
}
const shown = files.map((file) => path.relative(root, file));
console.log(`JavaScript syntax OK: ${shown.length} file(s)`);
if (failed > 0) process.exit(1);
