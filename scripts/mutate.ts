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
// With --since, the modules whose code, tests or lines of tests/mutation/ changed since a commit, in the working tree
// as well, are judged whole. A module judged green is remembered by what its verdict depends on, the files its own load
// among others, and passed over the next time: at once, so that a run cut short keeps what it has judged. Without a
// filter, a line of tests/mutation/ whose fault is caught, or is no longer in the code, is
// refused too.
//
// Not seen: what scripts/lib/mutants.ts leaves alone; a fault of two changes; whether a reason given is true; and, for
// a module remembered as green, a file its tests read that is neither beside them nor in `READ_ELSEWHERE`.
//
// Exit status 0, or 1 when a fault is missed or a run says nothing. Usage: node scripts/mutate.ts [--since <commit>]
// [--all-faults] [--lines] [regex of `<file>:<line>`]; --lines prints, for each fault missed, its line of
// tests/mutation/, the reason left to write.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, globSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { REGISTRY_DIR } from './check-issue-codes.ts';
import { loadedFiles } from './lib/loaded-files.ts';
import { mutantsOf, type Mutant } from './lib/mutants.ts';
import { PLANTED, secondsOf, verdictOf, type Ending, type Planted, type Verdict } from './lib/mutation.ts';
import { describeError, repositoryRoot, report } from './lib/workspace.ts';

/** The packages whose modules are judged: the folders of their `src`, or `src` itself where none divides it. */
export const PACKAGES = ['packages/core', 'packages/temporal', 'packages/rules', 'packages/schema', 'packages/form'];
export const EQUIVALENTS = 'tests/mutation';
/** What a run may take: this many times the processor of the same file without a fault, and some seconds. */
const TIMES = 5;
const SECONDS = 3;
/**
 * The memory a run may ask for, in kibibytes. The limit of the heap leaves out the buffers and the long texts, by which
 * a fault that never ends filled the memory of the machine well before its time was over.
 */
const MEMORY = 2_500_000;
const HEAP = 512;
/** The folder of this script, as a module specifier. */
const TOOLS = pathToFileURL(import.meta.dirname).href;
/** What Node keeps of the code it compiled, most of it the same from one fault to the next. */
const COMPILED = 'node_modules/.cache/yaltaan-mutation';
/** What a verdict depends on that no file of the module loads: the judge, and what tests open by its path. */
const READ_ELSEWHERE = [
  'scripts/{mutate,test-env}.ts',
  'scripts/lib/mut*.ts',
  'tests/json-patch/*',
  `${REGISTRY_DIR}/*.md`,
  'package-lock.json',
];
/** The content of each module judged green the last time. */
const REMEMBERED = 'node_modules/.cache/yaltaan-mutation-green.json';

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
  return packages.flatMap((name) => {
    const src = `${name}/src`;
    const folders = readdirSync(path.join(root, src), { withFileTypes: true }).filter((entry) => entry.isDirectory());
    return (folders.length === 0 ? [src] : folders.map((entry) => `${src}/${entry.name}`)).map((dir) => {
      const files = globSync(`${dir}/**/*.ts`, { cwd: root }).sort();
      return {
        dir,
        sources: files.filter((file) => !file.endsWith('.test.ts')),
        tests: files.filter((file) => file.endsWith('.test.ts')),
      };
    });
  });
}

/** The files changed since a commit, in the commits after it and in the working tree. */
export function changedSince(root: string, commit: string): readonly string[] {
  // -z: a name outside ASCII comes quoted and escaped otherwise, and names no file. --no-renames: a file moved out of
  // its module changes the module it left.
  const options = ['--name-only', '--no-renames', '-z'];
  const diff = spawnSync('git', ['diff', ...options, commit, '--'], { cwd: root, encoding: 'utf8' });
  const others = ['ls-files', '--others', '--exclude-standard', '-z'];
  const untracked = spawnSync('git', others, { cwd: root, encoding: 'utf8' });
  if (diff.status !== 0 || untracked.status !== 0) {
    throw new Error(`git cannot compare with ${commit}: ${diff.stderr}${untracked.stderr}`);
  }
  return `${diff.stdout}${untracked.stdout}`.split('\0').filter((name) => name !== '');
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
      [
        '-c',
        `ulimit -c 0; ulimit -S -d ${MEMORY}; ulimit -S -t "$0"; exec "$@"`,
        `${seconds}`,
        process.execPath,
        ...node,
      ],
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

/** The verdict of `tests` on a fault, `outside` when none of them loads the file it is in. */
async function judge(root: string, fault: Fault, tests: readonly TestFile[]): Promise<Verdict> {
  const loading = tests.flatMap((test) => {
    const without = test.without.get(fault.file);
    return without === undefined ? [] : [{ test, without, worth: (test.caught + 1) / without.seconds }];
  });
  if (loading.length === 0) {
    return { kind: 'outside' };
  }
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

/** The file of tests/mutation/ for a module: `core-path.tsv` for `core/src/path`, `rules.tsv` for `rules/src`. */
const registerOf = (dir: string): string =>
  `${EQUIVALENTS}/${dir
    .replace(/^packages\//, '')
    .replace(/\/src$/, '')
    .replace('/src/', '-')}.tsv`;

/** What the verdicts on a module depend on: the files of its folder, what they load, and what tests read elsewhere. */
export function contentOf(root: string, dir: string): string {
  const hash = createHash('sha256').update(`${process.version} ${process.arch}`);
  const beside = readdirSync(path.join(root, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)));
  const elsewhere = globSync(READ_ELSEWHERE, { cwd: root });
  for (const file of new Set([...loadedFiles(root, beside), ...elsewhere.sort(), registerOf(dir)])) {
    const full = path.join(root, file);
    hash.update(`\n${file}\n`).update(existsSync(full) ? readFileSync(full) : '');
  }
  return hash.digest('hex');
}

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
  /** Whether a module is known to be green, and passed over. */
  readonly known?: ((dir: string) => boolean) | undefined;
  /** Only the faults whose `<file>:<line>` it matches: tests/mutation/ is then not searched for lines too many. */
  readonly wanted?: RegExp | undefined;
  /** Told of each fault as it is judged. */
  readonly tell?: ((fault: string, verdict: Verdict, key: string) => void) | undefined;
  /** Told of each module judged whole, as soon as it is, that has no fault missed and no line too many. */
  readonly green?: ((dir: string) => void) | undefined;
}

/** Judges each fault of the modules of `root` by the tests beside it. */
export async function judgeAll(root: string, judging: Judging): Promise<Judged> {
  const { packages, changed, wanted, tell } = judging;
  const { reasons, problems: unread } = judging.equivalents;
  const problems = [...unread];
  const every = modulesOf(root, packages);
  const modules = every.filter(
    ({ dir }) =>
      changed === undefined || changed.some((file) => file.startsWith(`${dir}/`) || file === registerOf(dir)),
  );
  // No test, no verdict: every reason written for such a module would be taken at its word.
  problems.push(...modules.filter(({ tests }) => tests.length === 0).map(({ dir }) => `${dir}: no test beside it`));
  const faults = modules.flatMap(({ dir, sources }) =>
    sources.flatMap((file) =>
      mutantsOf(readFileSync(path.join(root, file), 'utf8')).map((mutant) => ({ ...mutant, file, dir })),
    ),
  );
  // Every key before any filter, so that the rank of a fault does not depend on it.
  const keys = keysOf(faults);
  const over = new Set(modules.flatMap(({ dir }) => (judging.known?.(dir) === true ? [dir] : [])));
  const asked = faults.filter(
    (fault) => !over.has(fault.dir) && (wanted === undefined || wanted.test(`${fault.file}:${fault.line}`)),
  );
  const judged = modules.filter(({ dir }) => asked.some((fault) => fault.dir === dir));
  const tests = await runWithout(root, judged);
  const counts = new Map(judged.map(({ dir }) => [dir, { planted: 0, caught: 0, slow: 0, equivalent: 0, missed: 0 }]));
  const missed: string[] = [];
  const wrong = new Set<string>();
  const gone: string[] = [];
  const planted = new Set(keys.values());
  for (const key of wanted === undefined ? reasons.keys() : []) {
    const module = every.find(({ dir }) => key.startsWith(`${dir}/`));
    if (!planted.has(key) && (module === undefined || modules.includes(module))) {
      wrong.add(module?.dir ?? '');
      gone.push(`${EQUIVALENTS}: no longer in the code: ${key.replaceAll('\t', ' | ')}`);
    }
  }
  const whole = wanted === undefined && unread.length === 0;
  const left = new Map(judged.map(({ dir }) => [dir, asked.filter((fault) => fault.dir === dir).length]));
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
        wrong.add(fault.dir);
        problems.push(`${EQUIVALENTS} says that no test can catch it, and ${verdict.by} does: ${at}`);
      }
    } else if (verdict.kind === 'missed' && equivalent) {
      count.equivalent += 1;
    } else {
      count.missed += 1;
      wrong.add(fault.dir);
      const why =
        verdict.kind === 'broken' ? `the run says nothing (${verdict.why})` : 'no test beside it loads the file';
      missed.push(verdict.kind === 'missed' ? `no test catches ${at}` : `${at}: ${why}`);
    }
    left.set(fault.dir, left.get(fault.dir)! - 1);
    if (whole && left.get(fault.dir) === 0 && !wrong.has(fault.dir)) {
      judging.green?.(fault.dir);
    }
  });
  const collator = new Intl.Collator('en', { numeric: true });
  return {
    modules: [...counts].map(
      ([dir, { planted: all, caught, slow, equivalent, missed: through }]) =>
        `${dir}: ${all} faults, ${caught} caught by a test, ${slow} by their cost, ` +
        `${equivalent} equivalent, ${through} missed`,
    ),
    faults: asked.length,
    problems: [...problems, ...gone, ...missed.sort(collator.compare)],
  };
}

async function main(args: readonly string[]): Promise<void> {
  const root = repositoryRoot;
  const since = args.includes('--since') ? args[args.indexOf('--since') + 1] : undefined;
  const filter = args.find((arg, index) => !arg.startsWith('--') && args[index - 1] !== '--since');
  const memory = path.join(root, REMEMBERED);
  const greens = new Map(
    existsSync(memory) ? Object.entries(JSON.parse(readFileSync(memory, 'utf8')) as Record<string, string>) : [],
  );
  const over: string[] = [];
  const before = new Map(modulesOf(root, PACKAGES).map(({ dir }) => [dir, contentOf(root, dir)]));
  const { modules, faults, problems } = await judgeAll(root, {
    packages: PACKAGES,
    equivalents: parseEquivalents(
      readdirSync(path.join(root, EQUIVALENTS)).map((file) => readFileSync(path.join(root, EQUIVALENTS, file), 'utf8')),
    ),
    changed: since === undefined ? undefined : changedSince(root, since),
    known: (dir) => {
      const known = filter === undefined && greens.get(dir) === before.get(dir);
      if (known) {
        over.push(dir);
      }
      return known;
    },
    wanted: filter === undefined ? undefined : new RegExp(filter),
    tell: (fault, verdict, key) => {
      if (args.includes('--all-faults')) {
        process.stdout.write(`${fault}  [${verdict.kind}${'by' in verdict ? ` by ${verdict.by}` : ''}]\n`);
      } else if (args.includes('--lines') && verdict.kind === 'missed') {
        process.stdout.write(`${key}\t\n`);
      }
    },
    green: (dir) => {
      // A module edited while it was judged is judged again.
      if (contentOf(root, dir) === before.get(dir)) {
        greens.set(dir, before.get(dir)!);
        mkdirSync(path.dirname(memory), { recursive: true });
        writeFileSync(memory, JSON.stringify(Object.fromEntries(greens)));
      }
    },
  });
  process.stdout.write([...modules, ...over.map((dir) => `${dir}: green before, on the same content`)].join('\n'));
  process.stdout.write(modules.length + over.length === 0 ? '' : '\n');
  if (faults === 0 && filter !== undefined) {
    // A filter that names nothing is a mistake, unless nothing that it names has changed.
    const nothing = `no fault matches ${filter}`;
    report(since === undefined ? [...problems, nothing] : problems, `${nothing} in what changed since ${since}`);
  } else if (faults === 0 && over.length === 0) {
    report(problems, `no module changed since ${since}`);
  } else {
    report(problems, `${faults} faults planted, none missed; ${over.length} module(s) green before`);
  }
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    report([describeError(error)], '');
  }
}
