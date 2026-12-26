// Plays the tests of the packages on the engines the packages are for, and compares what each gives with what Node
// gives for the same bytes: the same tests, in the same order, with the same outcomes. Each engine plays them twice,
// under two time zones and two languages of the machine, so that a test that depends on either fails here whatever the
// machine; two witnesses of each, one that holds under the first only and one under the second only, show that the
// setting reached the engine.
//
// Usage: node scripts/check-engines.ts [options] [engine...], after scripts/build.sh
//   engine               node, node-22, node-26, deno, bun, chromium, firefox or webkit; all of them by default
//   --fetch              fetch the engines this machine lacks, pinned and checked (scripts/lib/engines/pins.ts)
//   --system-libraries   install what the browsers named need of Ubuntu; asks for root
//   --since <commit>     no engine: the test files changed since, played as the engines are given them by this Node
//                        alone, which shows the ones no engine could load; all of them when the stand-ins changed
//   --only <expression>  the test files whose path matches this regular expression
//   --keep <folder>      write the bundles there and leave them, to look at one or play it by hand
//
// An engine that is not on this machine is reported skipped. YALTAAN_ENGINE_<NAME> (YALTAAN_ENGINE_DENO) names another
// build of one. Exit status: 0 every engine named gives what Node gives, 1 one does not, or cannot start, 3 one was
// skipped and the others passed.
//
// The engine `node`, the one that runs this script, is compared with its own runner on the sources, which judges the
// stand-ins that every engine runs on (scripts/lib/engines/stand-ins/). What is tested is what the packages publish,
// under dist/; how the tests are bundled is told in scripts/lib/engines/bundle.ts.
//
// Not seen: what a test needs of Node (a process, a file, the collector, a second realm), counted as skipped with what
// it needs; how the time of a function grows with its input in a page, which is never told what its processor spent;
// the engines of Android, of iOS and of macOS, whose WebKit is not the one built for Linux; workers, pages alone being
// opened; and a language of the machine under Bun, which takes none.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { bundleTests, testFiles, WITNESS } from './lib/engines/bundle.ts';
import { fetched, located } from './lib/engines/pins.ts';
import {
  openBrowser,
  openCommand,
  openOwnRunner,
  SETTINGS,
  type Browser,
  type Command,
  type Engine,
  type Setting,
} from './lib/engines/play.ts';
import {
  count,
  differences,
  faults,
  OF_ENGINE,
  partings,
  unsettled,
  type Count,
  type Results,
} from './lib/engines/verdict.ts';
import { annotationsOf, describeError, repositoryRoot } from './lib/workspace.ts';
import { changedSince } from './mutate.ts';

type Kind = { readonly command: Command } | { readonly browser: Browser };

const ENGINES: Readonly<Record<string, Kind>> = {
  node: { command: 'node' },
  'node-22': { command: 'node' },
  'node-26': { command: 'node' },
  deno: { command: 'deno' },
  bun: { command: 'bun' },
  chromium: { browser: 'chromium' },
  firefox: { browser: 'firefox' },
  webkit: { browser: 'webkit' },
};
/** Bun formats in English whatever the language of the machine: no test can depend on it there. */
const LANGUAGE_FIXED: ReadonlySet<string> = new Set(['bun']);

/** Files played at the same time: each keeps a processor busy. */
const WORKERS = Math.max(1, Math.min(4, os.availableParallelism()));

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    fetch: { type: 'boolean', default: false },
    'system-libraries': { type: 'boolean', default: false },
    since: { type: 'string' },
    only: { type: 'string' },
    keep: { type: 'string' },
  },
});
const asked = positionals.length === 0 ? Object.keys(ENGINES) : positionals;
const names = values.since === undefined ? asked : [];
const strangers = asked.filter((name) => !Object.hasOwn(ENGINES, name));
if (strangers.length > 0) {
  throw new Error(`no engine is named ${strangers.join(', ')}: ${Object.keys(ENGINES).join(', ')}`);
}

async function playAll(engine: Engine, files: readonly string[], setting: Setting): Promise<Results> {
  const results = new Map<string, Awaited<ReturnType<Engine['play']>>>();
  const left = files.entries();
  const work = async (): Promise<void> => {
    for (const [, file] of left) {
      results.set(file, await engine.play(file, setting));
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, work));
  return new Map(files.map((file) => [file, results.get(file)!]));
}

/** Node 26 is the one the tests of test262 run on: one pin for both, and one place where it is fetched. */
function fetchedNode26(): string {
  const script = path.join(repositoryRoot, 'scripts', 'test262.sh');
  return execFileSync('bash', [script, '--print-node'], { encoding: 'utf8' }).trim();
}

/** Where the engine is, fetched when it may be; `undefined` when this machine lacks it. */
async function find(name: string): Promise<string | undefined> {
  if (name === 'node') {
    return process.execPath;
  }
  const there = located(name);
  if (there !== undefined || !values.fetch) {
    return there;
  }
  return name === 'node-26' ? fetchedNode26() : fetched(name);
}

async function open(name: string, kind: Kind, executable: string, bundles: string): Promise<Engine> {
  if ('command' in kind) {
    return openCommand(kind.command, executable, bundles);
  }
  const playwright = values.fetch ? await fetched('playwright') : located('playwright');
  if (playwright === undefined) {
    throw new Error(`${name} is driven by playwright-core, which is not on this machine: --fetch fetches it`);
  }
  if (values['system-libraries']) {
    const cli = path.join(path.dirname(playwright), 'cli.js');
    execFileSync(process.execPath, [cli, 'install-deps', kind.browser], { stdio: 'inherit' });
  }
  return openBrowser(kind.browser, executable, playwright, bundles);
}

const bundled = (file: string): string => file.replace(/\.ts$/, '.mjs');
const unbundled = (results: Results): Map<string, Awaited<ReturnType<Engine['play']>>> =>
  new Map([...results].map(([file, played]) => [file.replace(/\.mjs$/, '.ts'), played]));

function tell(name: string, version: string, { zone, language }: Setting, counted: Count, temporal: string): void {
  const { tests, passed, failed } = counted;
  console.log(
    `${name} ${version}, ${zone}, ${language}: ${tests} tests, ${passed} passed, ${failed} failed, ` +
      `${tests - passed - failed} skipped; Temporal ${temporal}`,
  );
  for (const [reason, times] of counted.skipped) {
    if (OF_ENGINE.test(reason)) {
      console.log(`  ${times} ${reason}`);
    }
  }
}

/** Plays the tests on one engine under both settings, against `reference`, what Node gave; gives what is wrong. */
async function check(name: string, engine: Engine, files: readonly string[], reference: Results): Promise<string[]> {
  const problems: string[] = [];
  for (const [index, setting] of SETTINGS.entries()) {
    const started = performance.now();
    const results = unbundled(await playAll(engine, [...files, WITNESS].map(bundled), setting));
    const witness = results.get(WITNESS);
    results.delete(WITNESS);
    const isNative = [...results.values()].some(({ temporal }) => temporal);
    tell(name, engine.version, setting, count(results), isNative ? 'native and polyfill' : 'polyfill');
    console.log(`  in ${((performance.now() - started) / 1000).toFixed(0)} s`);
    const found = [
      ...unsettled(witness, index === 0, LANGUAGE_FIXED.has(name)),
      ...faults(results),
      ...differences(reference, results),
    ];
    problems.push(...found.map((problem) => `${name}, ${setting.zone}, ${setting.language}: ${problem}`));
  }
  return problems;
}

/** What Node alone can run, said once: every engine skips the same. */
function tellReference(files: readonly string[], reference: Results): void {
  const { tests, skipped } = count(reference);
  console.log(`${files.length} test files, ${tests} tests asked of each engine; skipped by Node on the same bundles:`);
  for (const [reason, times] of [...skipped].sort(([, a], [, b]) => b - a)) {
    console.log(`  ${times} ${reason}`);
  }
  const alone = [...reference].filter(([, { stopped }]) => stopped !== undefined);
  console.log(`${alone.length} files that only Node loads:`);
  for (const [file, { stopped }] of alone) {
    console.log(`  ${file}: ${stopped}`);
  }
}

const bundles = path.resolve(values.keep ?? mkdtempSync(path.join(os.tmpdir(), 'engines-')));
const problems: string[] = [];
const skipped: string[] = [];
try {
  mkdirSync(bundles, { recursive: true });
  const only = new RegExp(values.only ?? '');
  const changed = values.since === undefined ? undefined : changedSince(repositoryRoot, values.since);
  const all = changed?.some((file) => /^scripts\/(check-engines|lib\/engines\/)/.test(file)) ?? true;
  const files = testFiles(repositoryRoot).filter((file) => only.test(file) && (all || changed!.includes(file)));
  if (files.length === 0 && all) {
    throw new Error('no test file is left to play');
  }
  await bundleTests(repositoryRoot, [...files, WITNESS], bundles);
  const node = await openCommand('node', process.execPath, bundles);
  const reference = unbundled(await playAll(node, files.map(bundled), SETTINGS[0]));
  tellReference(files, reference);
  // Of the files changed, all may be for Node alone: there is nothing to play then, which is no fault.
  const alone = values.since !== undefined && [...reference.values()].every(({ stopped }) => stopped !== undefined);
  problems.push(...(alone ? [] : faults(reference)).map((problem) => `node: ${problem}`));
  for (const name of names) {
    let engine: Engine | undefined;
    try {
      const executable = await find(name);
      if (executable === undefined) {
        skipped.push(name);
        console.log(`${name}: skipped, not found on this machine (--fetch looks further, and fetches it)`);
        continue;
      }
      engine = await open(name, ENGINES[name]!, executable, bundles);
      problems.push(...(await check(name, engine, files, reference)));
      if (name === 'node') {
        const own = await playAll(openOwnRunner(repositoryRoot), files, SETTINGS[1]);
        const { tests, passed } = count(own);
        console.log(`node ${engine.version}, its own runner on the sources: ${tests} tests, ${passed} passed`);
        problems.push(...partings(own, reference).map((problem) => `the stand-ins: ${problem}`));
      }
    } catch (error) {
      problems.push(`${name}: ${describeError(error)}`);
    } finally {
      await engine?.close();
    }
  }
} finally {
  if (values.keep === undefined) {
    rmSync(bundles, { recursive: true, force: true });
  }
}
if (problems.length > 0) {
  console.error([...problems, ...annotationsOf(problems)].join('\n'));
  console.error(
    `error: ${problems.length} ${values.since === undefined ? 'differences between the engines' : 'faults'}`,
  );
  process.exitCode = 1;
} else if (skipped.length > 0) {
  console.log(`skipped: ${skipped.join(', ')}; the others give what Node gives`);
  process.exitCode = 3;
} else if (values.since !== undefined) {
  console.log('ok: Node plays the test files changed as the engines are given them.');
} else {
  console.log(`ok: ${names.join(', ')} give the same tests with the same outcomes as Node.`);
}
