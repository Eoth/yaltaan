// Runs the Temporal tests of test262 on the native Temporal and on two polyfills, and those of the methods of iterators
// on the functions of @yaltaan/core/collection that follow them, and compares each result with its table in
// docs/test262/. Called by scripts/test262.sh, which fetches and checks what this needs.
//
// Usage: node scripts/test262.ts --root <test262> --commit <sha> [options]
//   --write                   rewrite the tables
//   --falsify <test>          make one test false before the run: the comparison must then fail
//   --implementation <name>   native, polyfill, polyfill-full, js-temporal or iterator; all by default
//   --js-temporal <folder>    the folder whose node_modules holds @js-temporal/polyfill, which js-temporal needs
//   --sloppy                  run in sloppy mode the tests that allow both modes
//   --table <folder>          where the tables are; docs/test262 by default
//   --print-code              print what is judged of this repository, as it is built, and run nothing
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import {
  compareTables,
  formatSummary,
  formatTable,
  listTests,
  type Implementation,
  type Outcome,
  type Setup,
} from './lib/test262.ts';
import { DIFFERENCES, ITERATOR_TESTS, iteratorScript, unexplained } from './lib/test262-iterator.ts';
import { jsTemporalScript, jsTemporalVersion } from './lib/test262-js-temporal.ts';

const { values } = parseArgs({
  options: {
    root: { type: 'string' },
    commit: { type: 'string' },
    write: { type: 'boolean', default: false },
    table: { type: 'string' },
    threads: { type: 'string' },
    implementation: { type: 'string' },
    'js-temporal': { type: 'string' },
    falsify: { type: 'string' },
    sloppy: { type: 'boolean', default: false },
    'print-code': { type: 'boolean', default: false },
  },
});
const repository = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
if (values['print-code']) {
  process.stdout.write(await iteratorScript(repository));
  process.exit();
}
if (values.root === undefined || values.commit === undefined) {
  throw new Error('usage: node scripts/test262.ts --root <test262> --commit <sha> [--write]');
}
const root = values.root;
const tables = values.table ?? path.join(repository, 'docs', 'test262');
const TEMPORAL_TESTS = ['built-ins/Temporal', 'intl402/Temporal'];
const threads = Number(values.threads ?? Math.min(8, os.availableParallelism()));
const BATCH = 40;

const POLYFILL_FILES: Readonly<Partial<Record<Implementation, string>>> = {
  polyfill: 'global.js',
  'polyfill-full': 'full/global.js',
};
const ALL: readonly Implementation[] = ['native', 'polyfill', 'polyfill-full', 'js-temporal', 'iterator'];

function polyfillVersion(): string {
  const manifest = path.join(repository, 'node_modules', 'temporal-polyfill', 'package.json');
  return (JSON.parse(fs.readFileSync(manifest, 'utf8')) as { version: string }).version;
}

function jsTemporalFolder(): string {
  const folder = values['js-temporal'];
  if (folder === undefined) {
    throw new Error('js-temporal needs --js-temporal <folder>: scripts/test262.sh fetches it');
  }
  return path.resolve(folder);
}

/** What an implementation is of, and its version. */
function describe(implementation: Implementation): { readonly subject: string; readonly implementation: string } {
  if (implementation === 'iterator') {
    return { subject: 'the methods of iterators', implementation: '@yaltaan/core/collection, chunks, windows and zip' };
  }
  if (implementation === 'js-temporal') {
    return { subject: 'Temporal', implementation: jsTemporalVersion(jsTemporalFolder()) };
  }
  const entry = POLYFILL_FILES[implementation];
  const version = `temporal-polyfill ${polyfillVersion()}, ${entry}`;
  return { subject: 'Temporal', implementation: entry === undefined ? 'native Temporal' : version };
}

function runAll(setup: Setup, tests: readonly string[]): Promise<Outcome[]> {
  const outcomes: Outcome[] = [];
  let next = 0;
  return new Promise((resolve, reject) => {
    let running = 0;
    for (let i = 0; i < threads; i += 1) {
      const worker = new Worker(new URL('./lib/test262-worker.ts', import.meta.url), { workerData: setup });
      const send = (): void => {
        if (next >= tests.length) {
          void worker.terminate();
          running -= 1;
          if (running === 0) {
            resolve(outcomes.sort((a, b) => (a.test < b.test ? -1 : a.test > b.test ? 1 : 0)));
          }
          return;
        }
        const batch = tests.slice(next, next + BATCH);
        next += BATCH;
        worker.postMessage(batch);
      };
      running += 1;
      worker.on('message', (done: Outcome[]) => {
        outcomes.push(...done);
        send();
      });
      worker.on('error', reject);
      send();
    }
  });
}

const { node, v8, icu, tz } = process.versions as Record<string, string>;
const runtime = `node ${node}, v8 ${v8}, icu ${icu}, tz ${tz}`;
const implementations = values.implementation === undefined ? ALL : ALL.filter((one) => one === values.implementation);
if (implementations.length === 0) {
  throw new Error(`unknown implementation ${values.implementation}`);
}
let different = false;
/** What is built for this run. */
const made = fs.mkdtempSync(path.join(os.tmpdir(), 'yaltaan-test262-'));
process.on('exit', () => fs.rmSync(made, { recursive: true, force: true }));
const runs = new Map<Implementation, readonly Outcome[]>();
for (const implementation of implementations) {
  if (implementation === 'native' && typeof (globalThis as { Temporal?: unknown }).Temporal === 'undefined') {
    throw new Error(`node ${process.versions.node} has no Temporal: the native implementation cannot run`);
  }
  const started = Date.now();
  const tests = listTests(root, implementation === 'iterator' ? ITERATOR_TESTS : TEMPORAL_TESTS);
  if (tests.length === 0) {
    throw new Error(`no test found under ${root}`);
  }
  const entry = POLYFILL_FILES[implementation];
  let polyfill = entry && path.join(repository, 'node_modules', 'temporal-polyfill', entry);
  if (implementation === 'iterator' || implementation === 'js-temporal') {
    polyfill = path.join(made, `${implementation}.js`);
    const script = implementation === 'iterator' ? iteratorScript(repository) : jsTemporalScript(jsTemporalFolder());
    fs.writeFileSync(polyfill, await script);
  }
  const setup: Setup = {
    root,
    sloppy: values.sloppy,
    ...(polyfill === undefined ? {} : { polyfill }),
    ...(values.falsify === undefined ? {} : { falsify: values.falsify }),
  };
  const outcomes = await runAll(setup, tests);
  const header = { commit: values.commit, runtime, ...describe(implementation) };
  if (header.subject === 'Temporal') {
    runs.set(implementation, outcomes);
  }
  const table = formatTable(header, outcomes);
  const file = path.join(tables, `${implementation}.tsv`);
  const failures = outcomes.filter((outcome) => outcome.error !== '');
  const failed = failures.length;
  console.log(
    `${implementation}: ${outcomes.length} tests, ${outcomes.length - failed} passed, ${failed} not passed, ` +
      `${((Date.now() - started) / 1000).toFixed(1)} s`,
  );
  const reasons = implementation === 'iterator' ? unexplained(failures.map(({ test }) => test)) : [];
  if (reasons.length > 0) {
    different = true;
    console.error(`error: scripts/lib/test262-iterator.ts:\n${reasons.join('\n')}`);
  }
  if (values.write) {
    fs.mkdirSync(tables, { recursive: true });
    fs.writeFileSync(file, table);
    continue;
  }
  const differences = fs.existsSync(file)
    ? compareTables(fs.readFileSync(file, 'utf8'), table)
    : [`+ ${file} does not exist: run with --write`];
  if (differences.length > 0) {
    different = true;
    console.error(`error: ${implementation} differs from ${path.relative(repository, file)}:`);
    console.error(differences.slice(0, 40).join('\n'));
    if (differences.length > 40) {
      console.error(`... and ${differences.length - 40} more`);
    }
  }
}
if (implementations.length === ALL.length) {
  const summary = formatSummary(values.commit, runtime, runs, DIFFERENCES);
  const file = path.join(tables, 'README.md');
  if (values.write) {
    fs.writeFileSync(file, summary);
  } else if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== summary) {
    different = true;
    console.error(`error: ${path.relative(repository, file)} differs: run scripts/test262.sh --write`);
  }
}
process.exitCode = different ? 1 : 0;
