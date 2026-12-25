// Measures what the library's public types cost the type check of an application, through `--extendedDiagnostics`,
// under TypeScript 7 (`tsc`) and 6.0 (`tsc6`), with and without `exactOptionalPropertyTypes`. Checks:
// - that the reference project (scripts/lib/type-project.ts) and every usage fixture check with no error;
// - that each instantiation count equals the one recorded in docs/type-cost-baseline.tsv: counts are deterministic,
//   so any count that moves fails until `--update` records it, and the commit that does explains the difference;
// - that each usage of bench/types/usages/ adds at most its ceiling of bench/types/ceilings.tsv to a fixture of
//   FIXTURE_FILES files, under each compiler (the two compilers count differently);
// - that a file with a usage costs TypeScript 7 at most its ceiling, in files of the reference project: instructions of
//   the compiler, counted by valgrind's cachegrind on projects of two sizes, whose difference is the work of the files
//   added. A count does not move with what the machine does meanwhile, where the check time of the same code
//   ran from +706 to +895 %.
// The work is what an instantiation count leaves out: relations between types, the overloads of a call. Check time and
// memory are printed, not judged: everything runs side by side. A project with a usage in each of its REFERENCE_FILES
// files is checked under TypeScript 7 with exactOptionalPropertyTypes only: a cost that appears only at that size, only
// under 6.0, is not seen; nor is a work that only a larger project than the counted ones shows. Projects are written
// under node_modules/.cache/, where module resolution finds the workspace packages, and removed afterwards.
//
// Exit status 0, 1 when a check fails, 3 when valgrind is not installed: all but the work is then checked.
//
// Usage: node scripts/type-cost.ts [--update]
import { execFile, type ExecFileException } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { valgrindVersion } from './lib/perf-count.ts';
import type { Checked } from './lib/type-count-ts6.ts';
import { generateProject, type Usage } from './lib/type-project.ts';
import { describeError, repositoryRoot } from './lib/workspace.ts';

export const MODEL_FILE = 'bench/types/model.ts';
export const USAGE_DIR = 'bench/types/usages';
export const CEILING_FILE = 'bench/types/ceilings.tsv';
export const BASELINE_FILE = 'docs/type-cost-baseline.tsv';
export const WORK_DIR = 'node_modules/.cache/yaltaan-type-cost';
/** From 10 files to 2,000, each file added counts for as many instantiations: more files say nothing more. */
export const REFERENCE_FILES = 400;
export const FIXTURE_FILES = 10;
/**
 * The two sizes of the projects whose instructions are counted. A file of the reference project costs the compiler
 * seven times less than one with a usage: its projects differ by more files, for a difference as sure.
 */
export const COUNTED_FILES = { reference: [10, 210], usage: [10, 40] } as const;
const TS6_CHECK = path.join(repositoryRoot, 'scripts', 'lib', 'type-count-ts6.ts');

export const COMPILERS = ['ts7', 'ts6'] as const;
export type CompilerName = (typeof COMPILERS)[number];
export const OPTION_SETS = ['exact', 'loose'] as const;
export type OptionSet = (typeof OPTION_SETS)[number];

export interface Compiler {
  readonly name: CompilerName;
  readonly version: string;
  /** The JavaScript file of the command, run by the Node that runs this script. */
  readonly bin: string;
}

export interface Diagnostics {
  readonly instantiations: number;
  /** Seconds. */
  readonly checkTime: number;
  /** Kilobytes. */
  readonly memory: number;
}

export interface CountRow {
  /** `reference`, `reference+<name>`, `fixture` or `usage/<name>`. */
  readonly subject: string;
  readonly compiler: CompilerName;
  readonly options: OptionSet;
  readonly instantiations: number;
}

export interface UsageWork {
  readonly usage: string;
  /** The instructions of the compiler for one file with the usage. */
  readonly instructions: number;
  /** How many files of the reference project they would check. */
  readonly files: number;
}

export interface TypeCostReport {
  readonly rows: readonly CountRow[];
  /** The work of each usage, `undefined` when valgrind is not installed. */
  readonly works: readonly UsageWork[] | undefined;
  /** One line per measurement, for the log. */
  readonly lines: readonly string[];
  readonly problems: readonly string[];
  readonly changes: readonly string[];
  /** Ceilings whose usage does not exist yet. */
  readonly awaiting: readonly string[];
  readonly written: boolean;
}

/** The measure of a ceiling on the work of a usage, beside those on its instantiations under each compiler. */
const WORK = 'work';

/** The two compilers, found from this script's own dependencies (a fixture root has none). */
export function findCompilers(): Compiler[] {
  const require = createRequire(import.meta.url);
  const ts7 = path.dirname(require.resolve('typescript/package.json'));
  const wrapper = path.dirname(require.resolve('@typescript/typescript6/package.json'));
  // The wrapper's version is its own; the compiler's is that of the aliased package it loads.
  const ts6 = path.dirname(createRequire(path.join(wrapper, 'package.json')).resolve('@typescript/old/package.json'));
  const version = (dir: string): string =>
    String(JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')).version);
  return [
    { name: 'ts7', version: version(ts7), bin: path.join(ts7, 'bin', 'tsc') },
    { name: 'ts6', version: version(ts6), bin: path.join(wrapper, 'bin', 'tsc6') },
  ];
}

/** The three figures of an `--extendedDiagnostics` output, or `undefined` if one is missing. */
export function parseDiagnostics(output: string): Diagnostics | undefined {
  const read = (label: string, unit: string): number | undefined => {
    const match = new RegExp(`^${label}:\\s+([0-9.]+)${unit}\\s*$`, 'm').exec(output);
    return match?.[1] === undefined ? undefined : Number(match[1]);
  };
  const instantiations = read('Instantiations', '');
  const checkTime = read('Check time', 's');
  const memory = read('Memory used', 'K');
  if (instantiations === undefined || checkTime === undefined || memory === undefined) {
    return undefined;
  }
  return { instantiations, checkTime, memory };
}

/** The instructions of one file, from the counts of two projects that differ by their number of files. */
export function workOf([small, large]: readonly [number, number], [few, many]: readonly [number, number]): number {
  if (!(small > 0 && large > small)) {
    throw new Error(`${small} instructions for ${few} files and ${large} for ${many}: the compiler was not counted`);
  }
  return (large - small) / (many - few);
}

const BASELINE_HEADER = [
  '# Instantiations of the type-check of each subject of scripts/type-cost.ts, under each compiler and option set',
  '# (exact: exactOptionalPropertyTypes on). Written by `node scripts/type-cost.ts --update`, never by hand: the gate',
  '# fails on any difference, and the commit that records one explains it.',
  'subject\tcompiler\toptions\tinstantiations',
];

export function formatBaseline(rows: readonly CountRow[]): string {
  const lines = rows.map((row) => [row.subject, row.compiler, row.options, row.instantiations].join('\t'));
  return `${[...BASELINE_HEADER, ...lines].join('\n')}\n`;
}

/** Recorded counts keyed `<subject> <compiler> <options>`; lines that are not rows are ignored. */
export function parseBaseline(text: string): Map<string, number> {
  const rows = new Map<string, number>();
  for (const line of text.split('\n')) {
    const [subject, compiler, options, count, ...rest] = line.split('\t');
    if (subject === undefined || subject.startsWith('#') || subject === 'subject' || rest.length > 0) {
      continue;
    }
    if (count !== undefined && /^[0-9]+$/.test(count)) {
      rows.set(`${subject} ${compiler} ${options}`, Number(count));
    }
  }
  return rows;
}

export function describeChanges(recorded: ReadonlyMap<string, number>, rows: readonly CountRow[]): string[] {
  const changes: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const key = `${row.subject} ${row.compiler} ${row.options}`;
    seen.add(key);
    const before = recorded.get(key);
    if (before === undefined) {
      changes.push(`${key}: new, ${row.instantiations} instantiations`);
    } else if (before !== row.instantiations) {
      const delta = row.instantiations - before;
      changes.push(`${key}: ${before} -> ${row.instantiations} (${delta > 0 ? '+' : ''}${delta})`);
    }
  }
  for (const key of recorded.keys()) {
    if (!seen.has(key)) {
      changes.push(`${key}: removed`);
    }
  }
  return changes;
}

/** Ceilings keyed `<usage> <measure>`, and the problems of the file. */
export function parseCeilings(text: string): { ceilings: Map<string, number>; problems: string[] } {
  const ceilings = new Map<string, number>();
  const problems: string[] = [];
  for (const [index, line] of text.split('\n').entries()) {
    if (line === '' || line.startsWith('#') || line === 'usage\tmeasure\tceiling\tbasis') {
      continue;
    }
    const [usage, measure, count, basis, ...rest] = line.split('\t');
    const where = `${CEILING_FILE}:${index + 1}`;
    if (
      usage === undefined ||
      !(measure === WORK || COMPILERS.some((name) => name === measure)) ||
      count === undefined ||
      !(measure === WORK ? /^[1-9][0-9]*\.[0-9]$/ : /^[1-9][0-9]*$/).test(count) ||
      basis === undefined ||
      basis === '' ||
      rest.length > 0
    ) {
      problems.push(`${where}: expected "<usage>\\t<${[...COMPILERS, WORK].join('|')}>\\t<ceiling>\\t<basis>"`);
      continue;
    }
    const key = `${usage} ${measure}`;
    if (ceilings.has(key)) {
      problems.push(`${where}: a second ceiling for ${key}`);
    }
    ceilings.set(key, Number(count));
  }
  return { ceilings, problems };
}

/** Problems of the usage counts against their ceilings, and the ceilings that await their usage. */
export function checkCeilings(
  ceilings: ReadonlyMap<string, number>,
  usages: readonly string[],
  rows: readonly CountRow[],
): { problems: string[]; awaiting: string[] } {
  const problems: string[] = [];
  const count = (subject: string, compiler: CompilerName, options: OptionSet): number | undefined =>
    rows.find((row) => row.subject === subject && row.compiler === compiler && row.options === options)?.instantiations;
  for (const usage of usages) {
    for (const compiler of COMPILERS) {
      const ceiling = ceilings.get(`${usage} ${compiler}`);
      if (ceiling === undefined) {
        problems.push(`usage ${usage} has no ceiling under ${compiler} in ${CEILING_FILE}`);
        continue;
      }
      for (const options of OPTION_SETS) {
        const used = count(`usage/${usage}`, compiler, options);
        const base = count('fixture', compiler, options);
        if (used !== undefined && base !== undefined && used - base > ceiling) {
          problems.push(
            `usage ${usage} adds ${used - base} instantiations under ${compiler} (${options}), over its ceiling of ` +
              `${ceiling}`,
          );
        }
      }
    }
  }
  const awaiting = [...ceilings.keys()]
    .map((key) => key.slice(0, key.lastIndexOf(' ')))
    .filter((usage, index, all) => !usages.includes(usage) && all.indexOf(usage) === index);
  return { problems, awaiting };
}

/** Problems of the work of the usages against their ceilings. */
export function checkWorks(ceilings: ReadonlyMap<string, number>, works: readonly UsageWork[]): string[] {
  return works.flatMap(({ usage, files }) => {
    const ceiling = ceilings.get(`${usage} ${WORK}`);
    return ceiling === undefined
      ? [`usage ${usage} has no ceiling of work in ${CEILING_FILE}`]
      : files > ceiling
        ? [
            `a file with ${usage} costs ts7 ${files.toFixed(2)} files of the reference project, over its ceiling of ` +
              ceiling.toFixed(1),
          ]
        : [];
  });
}

function readUsages(root: string): Usage[] {
  const dir = path.join(root, USAGE_DIR);
  if (!existsSync(dir)) {
    return [];
  }
  return readdirSync(dir)
    .filter((entry) => entry.endsWith('.ts'))
    .sort()
    .map((entry) => ({ name: entry.slice(0, -'.ts'.length), source: readFileSync(path.join(dir, entry), 'utf8') }));
}

/** Writes a project and its settings, one file for each set of options. */
export function writeProject(dir: string, files: ReadonlyMap<string, string>): void {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of files) {
    writeFileSync(path.join(dir, name), text);
  }
  for (const options of OPTION_SETS) {
    // The settings of a strict application. skipLibCheck as most applications set it: the library's own declarations
    // are checked by its build.
    const compilerOptions = {
      target: 'es2023',
      lib: ['es2023'],
      module: 'nodenext',
      strict: true,
      exactOptionalPropertyTypes: options === 'exact',
      noEmit: true,
      allowImportingTsExtensions: true,
      skipLibCheck: true,
      types: [],
    };
    writeFileSync(path.join(dir, `tsconfig.${options}.json`), JSON.stringify({ compilerOptions, include: ['*.ts'] }));
  }
}

const run = promisify(execFile);

/** Runs a compiler to its end, whatever its exit status. */
async function outputOf(command: string, args: readonly string[], dir: string): Promise<[string, number | string]> {
  try {
    const { stdout } = await run(command, args, { cwd: dir, maxBuffer: 64 * 1024 * 1024 });
    return [stdout, 0];
  } catch (error) {
    const { stdout, stderr, code, signal } = error as ExecFileException & { stdout?: string; stderr?: string };
    return [`${stdout ?? ''}${stderr ?? ''}`, code ?? signal ?? describeError(error)];
  }
}

const refusal = (status: number | string, lines: readonly string[]): string =>
  `the compiler exited with ${status}: ${lines.slice(0, 3).join(' | ')}`;

export const configOf = (dir: string, options: OptionSet): string => path.join(dir, `tsconfig.${options}.json`);

async function checkWithTs7(native: string, dir: string, options: OptionSet): Promise<Diagnostics | string> {
  const [output, status] = await outputOf(native, ['-p', configOf(dir, options), '--extendedDiagnostics'], dir);
  const diagnostics = parseDiagnostics(output);
  if (status !== 0 || diagnostics === undefined) {
    const errors = output.split('\n').filter((line) => line.includes('error TS'));
    return refusal(status, errors.length > 0 ? errors : output.trim().split('\n'));
  }
  return diagnostics;
}

/** Checks projects with one TypeScript 6.0, one after the other. */
export async function checkWithTs6(configs: readonly string[]): Promise<(Diagnostics | string)[]> {
  const [output, status] = await outputOf(process.execPath, [TS6_CHECK, ...configs], repositoryRoot);
  const lines = output.trim().split('\n');
  return configs.map((_, index) => {
    if (status !== 0) {
      return refusal(status, lines.slice(-3));
    }
    const checked = JSON.parse(lines[index] ?? '{"errors":[]}') as Checked;
    return 'errors' in checked ? refusal(2, checked.errors) : checked;
  });
}

/** The native compiler that `tsc` of TypeScript 7 runs. */
function nativeOf(compiler: Compiler): string {
  const require = createRequire(compiler.bin);
  const folder = path.dirname(
    require.resolve(`@typescript/typescript-${process.platform}-${process.arch}/package.json`),
  );
  return path.join(folder, 'lib', 'tsc');
}

/**
 * The instructions of the compiler on the project of `dir`. On one thread, without a collection nor the preemption of
 * the Go runtime, whose moments follow the clock; what is left, the seeds of its hash tables, moves a count by 2 %.
 */
async function countInstructions(native: string, dir: string): Promise<number> {
  const args = ['--tool=cachegrind', '--cache-sim=no', '--cachegrind-out-file=/dev/null', native];
  const { stderr } = await run('valgrind', [...args, '-p', path.join(dir, 'tsconfig.exact.json'), '--singleThreaded'], {
    cwd: dir,
    env: { ...process.env, GOGC: 'off', GOMAXPROCS: '1', GODEBUG: 'asyncpreemptoff=1' },
  });
  const count = /I\s+refs:\s+([\d,]+)/.exec(stderr)?.[1];
  if (count === undefined) {
    throw new Error(`cachegrind gave no count: ${stderr.slice(-500)}`);
  }
  return Number(count.replaceAll(',', ''));
}

/** Starts tasks in the order they come, `slots` at most at once. */
function sideBySide(slots: number): <T>(task: () => Promise<T>) => Promise<T> {
  const waiting: (() => void)[] = [];
  let free = slots;
  return async (task) => {
    if (free > 0) {
      free -= 1;
    } else {
      // The task that ends hands its slot over.
      await new Promise<void>((start) => waiting.push(start));
    }
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next === undefined) {
        free += 1;
      } else {
        next();
      }
    }
  };
}

type Start = ReturnType<typeof sideBySide>;

/** The work of a file with each usage, in files of the reference project. */
async function countWorks(start: Start, work: string, native: string, model: string, usages: readonly Usage[]) {
  const countOf = async (files: number, usage?: Usage): Promise<number> => {
    const dir = path.join(work, `counted-${files}-${usage?.name ?? 'reference'}`);
    writeProject(dir, generateProject(files, model, usage === undefined ? [] : [usage]));
    return await start(async () => await countInstructions(native, dir));
  };
  const workOfFile = async (sizes: readonly [number, number], usage?: Usage): Promise<number> => {
    // The longer one first: it is what the others wait for at the end.
    const [large, small] = await Promise.all([countOf(sizes[1], usage), countOf(sizes[0], usage)]);
    return workOf([small, large], sizes);
  };
  const [reference, ...works] = await Promise.all([
    workOfFile(COUNTED_FILES.reference),
    ...usages.map(async (usage) => await workOfFile(COUNTED_FILES.usage, usage)),
  ]);
  return usages.map(({ name }, index): UsageWork => ({
    usage: name,
    instructions: works[index]!,
    files: works[index]! / reference,
  }));
}

interface Subject {
  readonly name: string;
  readonly dir: string;
}

/** What each compiler says of each subject, under each set of options, side by side. */
async function checkAll(start: Start, compilers: readonly Compiler[], subjects: readonly Subject[]) {
  const checks = compilers.flatMap((compiler) =>
    OPTION_SETS.flatMap((options) =>
      subjects
        .filter(({ name }) => !name.startsWith('reference+') || (compiler.name === 'ts7' && options === 'exact'))
        .map((subject) => ({ compiler, options, subject })),
    ),
  );
  const measured = new Map<(typeof checks)[number], Diagnostics | string>();
  const of = (name: CompilerName) => checks.filter(({ compiler }) => compiler.name === name);
  await Promise.all([
    // One TypeScript 6.0 for each set of options.
    ...OPTION_SETS.map(async (options) => {
      const group = of('ts6').filter((check) => check.options === options);
      if (group.length > 0) {
        const configs = group.map(({ subject }) => configOf(subject.dir, options));
        const results = await start(async () => await checkWithTs6(configs));
        group.forEach((check, index) => measured.set(check, results[index]!));
      }
    }),
    ...of('ts7').map(async (check) => {
      const { compiler, options, subject } = check;
      measured.set(check, await start(async () => await checkWithTs7(nativeOf(compiler), subject.dir, options)));
    }),
  ]);
  return checks.map((check) => ({ ...check, measured: measured.get(check)! }));
}

export interface TypeCostOptions {
  readonly update?: boolean;
  readonly referenceFiles?: number;
  readonly fixtureFiles?: number;
  /** Whether to count the work of the usages, where valgrind is installed. */
  readonly works?: boolean;
  /** The compilers to run, all by default; the tests run TypeScript 7 alone where the compiler does not matter. */
  readonly compilers?: readonly CompilerName[];
}

/** Measures every subject under `root` and judges it; with `update`, writes the baseline instead of comparing. */
export async function runTypeCost(root: string, options: TypeCostOptions = {}): Promise<TypeCostReport> {
  const problems: string[] = [];
  const lines: string[] = [];
  const rows: CountRow[] = [];
  // A folder of its own: two runs at once would overwrite each other's projects.
  mkdirSync(path.join(root, WORK_DIR), { recursive: true });
  const work = mkdtempSync(path.join(root, WORK_DIR, 'run-'));
  let works: readonly UsageWork[] | undefined;
  try {
    const compilers = findCompilers().filter((compiler) => options.compilers?.includes(compiler.name) ?? true);
    const model = readFileSync(path.join(root, MODEL_FILE), 'utf8');
    const usages = readUsages(root);
    const referenceFiles = options.referenceFiles ?? REFERENCE_FILES;
    const fixtureFiles = options.fixtureFiles ?? FIXTURE_FILES;
    const subjects = new Map<string, ReadonlyMap<string, string>>([
      ['reference', generateProject(referenceFiles, model, [])],
    ]);
    if (usages.length > 0) {
      for (const usage of usages) {
        subjects.set(`reference+${usage.name}`, generateProject(referenceFiles, model, [usage]));
      }
      subjects.set('fixture', generateProject(fixtureFiles, model, []));
      for (const usage of usages) {
        subjects.set(`usage/${usage.name}`, generateProject(fixtureFiles, model, [usage]));
      }
    }
    const written = [...subjects].map(([name, files]): Subject => {
      const dir = path.join(work, name.replace('/', '-'));
      writeProject(dir, files);
      return { name, dir };
    });

    const start = sideBySide(os.availableParallelism());
    const ts7 = compilers.find((compiler) => compiler.name === 'ts7');
    const counted = ts7 !== undefined && options.works !== false && valgrindVersion() !== undefined;
    const [counts, checks] = await Promise.all([
      counted && usages.length > 0 ? countWorks(start, work, nativeOf(ts7), model, usages) : [],
      checkAll(start, compilers, written),
    ]);
    works = counted ? counts : undefined;
    for (const { compiler, options: optionSet, subject, measured } of checks) {
      if (typeof measured === 'string') {
        problems.push(`${subject.name} under ${compiler.name} ${compiler.version} (${optionSet}): ${measured}`);
        continue;
      }
      rows.push({
        subject: subject.name,
        compiler: compiler.name,
        options: optionSet,
        instantiations: measured.instantiations,
      });
      lines.push(
        [
          subject.name.padEnd(24),
          compiler.name,
          optionSet.padEnd(5),
          `${String(measured.instantiations).padStart(10)} instantiations`,
          ` check ${measured.checkTime.toFixed(3)} s`,
          ` memory ${Math.round(measured.memory / 1024)} MB`,
        ].join(' '),
      );
    }

    const ceilingPath = path.join(root, CEILING_FILE);
    const parsed = existsSync(ceilingPath)
      ? parseCeilings(readFileSync(ceilingPath, 'utf8'))
      : { ceilings: new Map<string, number>(), problems: [`${CEILING_FILE} is missing`] };
    const ceilingCheck = checkCeilings(
      parsed.ceilings,
      usages.map((usage) => usage.name),
      rows,
    );
    problems.push(...parsed.problems, ...ceilingCheck.problems, ...checkWorks(parsed.ceilings, works ?? []));

    const baselinePath = path.join(root, BASELINE_FILE);
    const recorded = existsSync(baselinePath) ? readFileSync(baselinePath, 'utf8') : '';
    const actual = formatBaseline(rows);
    const changes = describeChanges(parseBaseline(recorded), rows);
    let recordedNow = false;
    if (actual !== recorded) {
      if (options.update === true && problems.length === 0) {
        mkdirSync(path.dirname(baselinePath), { recursive: true });
        writeFileSync(baselinePath, actual);
        recordedNow = true;
      } else if (options.update !== true) {
        problems.push(
          `${BASELINE_FILE} differs from this measurement: run node scripts/type-cost.ts --update, then explain each ` +
            'change in the commit message',
        );
      }
    }
    lines.push(`compilers: ${compilers.map((compiler) => `${compiler.name} ${compiler.version}`).join(', ')}`);
    return { rows, works, lines, problems, changes, awaiting: ceilingCheck.awaiting, written: recordedNow };
  } catch (error) {
    problems.push(describeError(error));
    return { rows, works, lines, problems, changes: [], awaiting: [], written: false };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== '--update')) {
    console.error('usage: node scripts/type-cost.ts [--update]');
    process.exit(2);
  }
  const result = await runTypeCost(repositoryRoot, { update: args[0] === '--update' });
  console.log(result.lines.join('\n'));
  for (const { usage, instructions, files } of result.works ?? []) {
    console.log(
      `work of ts7 for a file with ${usage}: ${(instructions / 1e6).toFixed(2)} million instructions, ` +
        `${files.toFixed(2)} files of the reference project`,
    );
  }
  if (result.awaiting.length > 0) {
    console.log(`${result.awaiting.length} ceiling(s) await their usage: ${result.awaiting.join(', ')}.`);
  }
  if (result.changes.length > 0) {
    console.log(`${result.written ? 'Recorded in' : 'Differences with'} ${BASELINE_FILE}:`);
    console.log(result.changes.map((change) => `  ${change}`).join('\n'));
  }
  for (const problem of result.problems) {
    console.error(`error: ${problem}`);
  }
  if (result.problems.length > 0) {
    console.error(`${result.problems.length} problem(s) found.`);
    process.exitCode = 1;
  } else if (result.works === undefined) {
    console.log(`${result.rows.length} type check(s) counted; valgrind is not installed: the work is not`);
    process.exitCode = 3;
  } else {
    console.log(`ok: ${result.rows.length} type check(s) counted.`);
  }
}
