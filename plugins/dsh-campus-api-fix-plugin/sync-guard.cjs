'use strict';

/**
 * Copies the engine into the plugin before packing so the published DSH
 * plugin is self-contained and does not depend on this checkout's path.
 * Run automatically by `npm pack` (prepack); the generated guard/ directory
 * is kept in the source tree for directory-based plugin installs.
 */
const fs = require('node:fs');
const path = require('node:path');

const pluginDir = __dirname;
const root = path.resolve(pluginDir, '..', '..');
const rootPkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const out = path.join(pluginDir, 'guard');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'src'), { recursive: true });
for (const entry of fs.readdirSync(path.join(root, 'src'))) {
  if (!entry.endsWith('.js')) continue;
  fs.copyFileSync(path.join(root, 'src', entry), path.join(out, 'src', entry));
}
fs.copyFileSync(path.join(root, 'config.json'), path.join(out, 'config.json'));
fs.writeFileSync(path.join(out, 'package.json'), JSON.stringify({
  name: 'dsh-campus-api-fix-guard',
  version: rootPkg.version,
  private: true,
  description: 'Bundled guard runtime for dsh-campus-api-fix-plugin.',
  license: rootPkg.license || 'MIT',
  main: 'src/cli.js',
}, null, 2) + '\n', 'utf8');
console.log(`Synced bundled guard ${rootPkg.version} into ${out}`);
