// Plants faults in the code of a package, one at a time, and runs the tests of its module on each: a fault that every
// test lets through shows a law that is missing, or a change that changes nothing. The second kind is written in
// tests/mutation/, a file for each module, with its reason; every other one is refused.
//
// A fault is judged by the tests beside it, the files of its own folder: a law belongs next to what it judges, and a
// fault that only another module's tests see is a missing one here. No file changes: the fault is written as Node
// loads the module (scripts/lib/mutation-preload.ts). Each test file runs in a process of its own, as in `npm test`,
// until its first failing test. What a run may take is counted in seconds of processor, so that a loaded machine does
// not catch a fault that the tests miss.
//
// With --since, the modules whose code or tests changed since a commit, in the working tree as well, are judged whole.
// Without a filter, a line of tests/mutation/ whose fault is caught, or is no longer in the code, is refused too.
//
// Not seen: what scripts/lib/mutants.ts leaves alone; a fault of two changes; whether a reason given is true.
//
// Exit status 0, or 1 when a fault is missed or a run says nothing. Usage: node scripts/mutate.ts [--since <commit>]
// [--all-faults] [--lines] [regex of `<file>:<line>`]; --lines prints, for each fault missed, its line of
// tests/mutation/, the reason left to write.
import { spawn, spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { mutantsOf, type Mutant } from './lib/mutants.ts';
import { PLANTED, secondsOf, verdictOf, type Ending, type Planted, type Verdict } from './lib/mutation.ts';
import { describeError, repositoryRoot, report } from './lib/workspace.ts';

/** The packages whose modules are judged: the folders of their `src`. */
const PACKAGES = ['packages/core'];
export const EQUIVALENTS = 'tests/mutation';
/** What a run may take: this many times the processor of the same file without a fault, and some seconds. */
const TIMES = 5;
const SECONDS = 3;
const HEAP = 512;
/** The folder of this script, as a module specifier. */
const TOOLS = pathToFileURL(import.meta.dirname).href;
/** What Node keeps of the code it compiled, most of it the same from one fault to the next. */
const COMPILED = 'node_modules/.cache/yaltaan-mutation';

export interface Fault extends Mutant {
  /** Path of the file from the root, with forward slashes. */
  readonly file: string;
}

/**
 * The identity of each fault in tests/mutation/: its file, the function it is in, its line with the place it changes,
 * and what is planted there. It follows its line where the line goes, and not into another one; the second of two
 * same lines of a function is told by its rank.
 */
export function keysOf(faults: readonly Fault[]): ReadonlyMap<Fault, string> {
  const ranks = new Map<string, number>();
  return new Map(
    faults.map((fault) => {
      const parts = [fault.file, fault.within, fault.marked, fault.replacement.replaceAll(/\s+/g, ' ')];
      const key = parts.join('\t');
      const rank = (ranks.get(key) ?? 0) + 1;
      ranks.set(key, rank);
      return [fault, rank === 1 ? key : [fault.file, `${fault.within}#${rank}`, ...parts.slice(2)].join('\t')];
    }),
  );
}

export interface Equivalents {
  /** The reason of each fault, by its key. */
  readonly reasons: ReadonlyMap<string, string>;
  readonly problems: readonly string[];
}

const written = (text: string): readonly string[] =>
  text.split('\n').filter((line) => line !== '' && !line.startsWith('#'));

/** Reads the files of tests/mutation/: a header each, then the four parts of a key and a reason. */
export function parseEquivalents(files: readonly string[]): Equivalents {
  const reasons = new Map<string, string>();
  const problems: string[] = [];
  for (const line of files.flatMap((text) => written(text).slice(1))) {
    const fields = line.split('\t');
    const key = fields.slice(0, 4).join('\t');
    const reason = fields[4]?.trim() ?? '';
    if (fields.length !== 5 || reason === '') {
      problems.push(`${EQUIVALENTS}: four fields and a reason expected: ${line}`);
    } else if (reasons.has(key)) {
      problems.push(`${EQUIVALENTS}: written twice: ${key}`);
    }
    reasons.set(key, reason);
  }
  return { reasons, problems };
}

interface TestFile {
  readonly path: string;
  /** For each file of the module it loads, the tests that pass and the seconds of processor without a fault. */
  readonly without: ReadonlyMap<string, { readonly passing: number; readonly seconds: number }>;
  caught: number;
}

interface Module {
  readonly dir: string;
  readonly sources: readonly string[];
  readonly tests: readonly string[];
}

function modulesOf(root: string, packages: readonly string[]): readonly Module[] {
  return packages.flatMap((name) =>
    readdirSync(path.join(root, name, 'src'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => {
        const dir = `${name}/src/${entry.name}`;
        const files = readdirSync(path.join(root, dir)).filter((file) => file.endsWith('.ts'));
        return {
          dir,
          sources: files.filter((file) => !file.endsWith('.test.ts')).map((file) => `${dir}/${file}`),
          tests: files.filter((file) => file.endsWith('.test.ts')).map((file) => `${dir}/${file}`),
        };
      }),
  );
}

/** The files changed since a commit, in the commits after it and in the working tree. */
function changedSince(root: string, commit: string): readonly string[] {
  const diff = spawnSync('git', ['diff', '--name-only', commit, '--'], { cwd: root, encoding: 'utf8' });
  const untracked = spawnSync('git', ['ls-files', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' });
  if (diff.status !== 0 || untracked.status !== 0) {
    throw new Error(`git cannot compare with ${commit}: ${diff.stderr}${untracked.stderr}`);
  }
  return `${diff.stdout}${untracked.stdout}`.split('\n').filter((line) => line !== '');
}

function runTest(root: string, test: string, planted: Planted, seconds: number): Promise<Ending> {
  const node = [
    `--max-old-space-size=${HEAP}`,
    `--import=${TOOLS}/test-env.ts`,
    `--import=${TOOLS}/lib/mutation-preload.ts`,
    `--test-reporter=${TOOLS}/lib/mutation-reporter.ts`,
    test,
  ];
  // Under `node --test`, whose children report to it, a run would report there and not here.
  const { NODE_TEST_CONTEXT: _, ...inherited } = process.env;
  const compiled = path.join(repositoryRoot, COMPILED);
  const env = { ...inherited, [PLANTED]: JSON.stringify(planted), NODE_COMPILE_CACHE: compiled };
  return new Promise((resolve, reject) => {
    const child = spawn(
      'sh',
      ['-c', 'ulimit -c 0; ulimit -t "$0"; exec "$@"', `${seconds}`, process.execPath, ...node],
      {
        cwd: root,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
    child.on('error', reject);
    child.on('close', (status, signal) => {
      resolve({ status, signal, stdout, stderr });
    });
  });
}

/** Runs `work` on each item, as many at once as there are processors to run on. */
async function each<T>(items: readonly T[], work: (item: T) => Promise<void>): Promise<void> {
  const waiting = items.values();
  const worker = async (): Promise<void> => {
    for (const item of waiting) {
      await work(item);
    }
  };
  await Promise.all(Array.from({ length: os.availableParallelism() }, worker));
}

const plantedOf = (root: string, fault: Fault): Planted => ({
  url: pathToFileURL(path.join(root, fault.file)).href,
  start: fault.start,
  end: fault.end,
  original: fault.original,
  replacement: fault.replacement,
});

/** Runs each test file on each source of its module without a fault: what it loads, what passes, what it takes. */
async function runWithout(root: string, modules: readonly Module[]): Promise<ReadonlyMap<string, TestFile[]>> {
  const found = new Map<string, TestFile[]>();
  const pairs: { module: Module; test: string; source: string }[] = [];
  const maps = new Map<string, Map<string, { passing: number; seconds: number }>>();
  for (const module of modules) {
    found.set(
      module.dir,
      module.tests.map((test) => {
        const without = new Map<string, { passing: number; seconds: number }>();
        maps.set(test, without);
        return { path: test, without, caught: 0 };
      }),
    );
    pairs.push(...module.tests.flatMap((test) => module.sources.map((source) => ({ module, test, source }))));
  }
  await each(pairs, async ({ test, source }) => {
    const url = pathToFileURL(path.join(root, source)).href;
    const ending = await runTest(root, test, { url, start: 0, end: 0, original: '', replacement: '' }, 600);
    const verdict = verdictOf(ending, Number.NaN);
    if (verdict.kind === 'outside') {
      return;
    }
    const passing = Number(/^mutation: passed (\d+)$/m.exec(ending.stdout)?.[1]);
    if (ending.status !== 0 || Number.isNaN(passing) || passing === 0) {
      throw new Error(
        `${test} does not pass without a fault: ${ending.stdout.slice(-300)}${ending.stderr.slice(-500)}`,
      );
    }
    maps.get(test)?.set(source, { passing, seconds: secondsOf(ending.stderr) });
  });
  return found;
}

async function judge(root: string, fault: Fault, tests: readonly TestFile[]): Promise<Verdict> {
  const loading = tests.flatMap((test) => {
    const without = test.without.get(fault.file);
    return without === undefined ? [] : [{ test, without, worth: (test.caught + 1) / without.seconds }];
  });
  for (const { test, without } of loading.sort((a, b) => b.worth - a.worth)) {
    const seconds = Math.ceil(TIMES * without.seconds + SECONDS);
    const verdict = verdictOf(await runTest(root, test.path, plantedOf(root, fault), seconds), without.passing);
    if (verdict.kind === 'caught' || verdict.kind === 'slow') {
      test.caught += 1;
    }
    if (verdict.kind !== 'missed') {
      return verdict;
    }
  }
  return { kind: 'missed' };
}

const show = (text: string): string => {
  const short = text.replaceAll(/\s+/g, ' ');
  return short.length > 70 ? `${short.slice(0, 69)}…` : short;
};

export interface Judged {
  /** One line for each module: its faults, by what caught them. */
  readonly modules: readonly string[];
  readonly faults: number;
  readonly problems: readonly string[];
}

export interface Judging {
  /** The packages whose modules are judged, from the root. */
  readonly packages: readonly string[];
  readonly equivalents: Equivalents;
  /** The files changed: only their modules are judged; every one without it. */
  readonly changed?: readonly string[] | undefined;
  /** Only the faults whose `<file>:<line>` it matches: tests/mutation/ is then not searched for lines too many. */
  readonly wanted?: RegExp | undefined;
  /** Told of each fault as it is judged. */
  readonly tell?: ((fault: string, verdict: Verdict, key: string) => void) | undefined;
}

/** Judges each fault of the modules of `root` by the tests beside it. */
export async function judgeAll(root: string, judging: Judging): Promise<Judged> {
  const { packages, changed, wanted, tell } = judging;
  const { reasons, problems: unread } = judging.equivalents;
  const problems = [...unread];
  const modules = modulesOf(root, packages).filter(
    ({ dir }) => changed === undefined || changed.some((file) => file.startsWith(`${dir}/`)),
  );
  const faults = modules.flatMap(({ dir, sources }) =>
    sources.flatMap((file) =>
      mutantsOf(readFileSync(path.join(root, file), 'utf8')).map((mutant) => ({ ...mutant, file, dir })),
    ),
  );
  // Every key before any filter, so that the rank of a fault does not depend on it.
  const keys = keysOf(faults);
  const asked = faults.filter((fault) => wanted === undefined || wanted.test(`${fault.file}:${fault.line}`));
  const judged = modules.filter(({ dir }) => asked.some((fault) => fault.dir === dir));
  const tests = await runWithout(root, judged);
  const counts = new Map(judged.map(({ dir }) => [dir, { planted: 0, caught: 0, slow: 0, equivalent: 0, missed: 0 }]));
  const missed: string[] = [];
  await each(asked, async (fault) => {
    const verdict = await judge(root, fault, tests.get(fault.dir)!);
    const count = counts.get(fault.dir)!;
    const key = keys.get(fault)!;
    const equivalent = reasons.has(key);
    const place = `${fault.file}:${fault.line}:${fault.column}`;
    const at = `${place} ${fault.operator}: ${show(fault.original)} → ${show(fault.replacement)}`;
    tell?.(at, verdict, key);
    count.planted += 1;
    if (verdict.kind === 'caught' || verdict.kind === 'slow') {
      count[verdict.kind] += 1;
      if (equivalent) {
        problems.push(`${EQUIVALENTS} says that no test can catch it, and ${verdict.by} does: ${at}`);
      }
    } else if (verdict.kind === 'missed' && equivalent) {
      count.equivalent += 1;
    } else {
      count.missed += 1;
      missed.push(verdict.kind === 'broken' ? `${at}: the run says nothing (${verdict.why})` : `no test catches ${at}`);
    }
  });
  const known = new Set(keys.values());
  for (const key of wanted === undefined ? reasons.keys() : []) {
    if (!known.has(key) && modules.some(({ dir }) => key.startsWith(`${dir}/`))) {
      problems.push(`${EQUIVALENTS}: no longer in the code: ${key.replaceAll('\t', ' | ')}`);
    }
  }
  const collator = new Intl.Collator('en', { numeric: true });
  return {
    modules: [...counts].map(
      ([dir, { planted, caught, slow, equivalent, missed: left }]) =>
        `${dir}: ${planted} faults, ${caught} caught by a test, ${slow} by their cost, ` +
        `${equivalent} equivalent, ${left} missed`,
    ),
    faults: asked.length,
    problems: [...problems, ...missed.sort(collator.compare)],
  };
}

async function main(args: readonly string[]): Promise<void> {
  const since = args.includes('--since') ? args[args.indexOf('--since') + 1] : undefined;
  const filter = args.find((arg, index) => !arg.startsWith('--') && args[index - 1] !== '--since');
  const { modules, faults, problems } = await judgeAll(repositoryRoot, {
    packages: PACKAGES,
    equivalents: parseEquivalents(
      readdirSync(path.join(repositoryRoot, EQUIVALENTS)).map((file) =>
        readFileSync(path.join(repositoryRoot, EQUIVALENTS, file), 'utf8'),
      ),
    ),
    changed: since === undefined ? undefined : changedSince(repositoryRoot, since),
    wanted: filter === undefined ? undefined : new RegExp(filter),
    tell: (fault, verdict, key) => {
      if (args.includes('--all-faults')) {
        process.stdout.write(`${fault}  [${verdict.kind}${'by' in verdict ? ` by ${verdict.by}` : ''}]\n`);
      } else if (args.includes('--lines') && verdict.kind === 'missed') {
        process.stdout.write(`${key}\t\n`);
      }
    },
  });
  process.stdout.write(modules.map((line) => `${line}\n`).join(''));
  if (faults === 0 && filter !== undefined) {
    report([...problems, `no fault matches ${filter}`], '');
    return;
  }
  report(problems, faults === 0 ? `no module changed since ${since}` : `${faults} faults, none missed`);
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    report([describeError(error)], '');
  }
}
