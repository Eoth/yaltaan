// Runs the laws of @yaltaan/temporal on @js-temporal/polyfill, the second polyfill, which no lockfile holds (ADR 0078):
// scripts/test262.sh fetches it, and the Node this runs on, and checks both. Comparing two dates costs it about twenty
// times what it costs temporal-polyfill, so the run is skipped when nothing it reads has changed since the last green
// run on this machine; CI, with an empty cache, always runs it.
//
// Usage: node scripts/temporal-laws.ts
// Exit status: 0 every law holds, 1 one does not or another Temporal was judged, 3 it could not run.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild-wasm';

const repository = path.join(import.meta.dirname, '..');
const read = (file: string): string => fs.readFileSync(path.join(repository, file), 'utf8');

/** The path that scripts/test262.sh prints for this option; its message and its exit status when there is none. */
function fetched(option: string): string {
  const { status, stdout } = spawnSync('bash', ['scripts/test262.sh', option], {
    cwd: repository,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  if (status !== 0) {
    console.log(stdout.trim());
    process.exit(status ?? 1);
  }
  return stdout.trim();
}

const node = fetched('--print-node');
const polyfill = fetched('--print-js-temporal');
const folder = 'packages/temporal/src';
const tests = fs
  .readdirSync(path.join(repository, folder))
  .filter((file) => file.endsWith('.test.ts'))
  .map((file) => `${folder}/${file}`);

// The tests as they are built, with all they import: the package, what it takes from the core, fast-check.
const { outputFiles } = await build({
  entryPoints: tests,
  absWorkingDir: repository,
  outdir: 'built',
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
});
const hash = createHash('sha256');
for (const { text } of outputFiles) {
  hash.update(text);
}
for (const file of ['scripts/temporal-laws.ts', 'scripts/test262.sh', 'scripts/test-env.ts']) {
  hash.update(read(file));
}
const key = hash.digest('hex');
const cache = path.join(process.env['XDG_CACHE_HOME'] || path.join(os.homedir(), '.cache'), 'yaltaan');
const stamp = path.join(cache, 'temporal-laws-green');
if (fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === key) {
  console.log('ok: the laws of @yaltaan/temporal on @js-temporal/polyfill, same inputs as the last green run here.');
  process.exit();
}

// Whatever the caller asks of Node by its environment: one law run alone would count for all of them.
const { NODE_OPTIONS: _, ...env } = process.env;
const { status, stdout } = spawnSync(
  node,
  ['--import', './scripts/test-env.ts', '--test', '--test-reporter=spec', ...tests],
  {
    cwd: repository,
    encoding: 'utf8',
    env: { ...env, YALTAAN_TEMPORAL: polyfill },
    maxBuffer: 2 ** 28,
    stdio: ['ignore', 'pipe', 'inherit'],
  },
);
const held = stdout.match(/^✔ .* \(given\) /gm)?.length ?? 0;
const others = stdout.match(/^. .* \((?:polyfill|native)\) /gm)?.length ?? 0;
if (status !== 0) {
  console.log(stdout.slice(Math.max(0, stdout.indexOf('✖ failing tests:'))));
  process.exit(1);
}
if (held === 0 || others > 0) {
  console.log(`error: ${held} laws ran on the second polyfill, and ${others} on another Temporal`);
  process.exit(1);
}
fs.writeFileSync(stamp, key);
console.log(`ok: ${held} laws of @yaltaan/temporal hold on @js-temporal/polyfill.`);
