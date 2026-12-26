// Counts what each import scenario of bench/size/, and each sub-path published that none of them imports, costs an
// application that starts: the instructions V8 takes to compile its minified bundle, then those of its first run, in a
// process of Node under Callgrind. The bytes do not tell
// the second: a module that works when it is loaded makes every start pay, however short its code.
//
// Both are given in thousandths of what compiling the polyfill of Temporal takes (56 kB minified), counted in the same
// process: the unit moves with Node as the counts do. docs/load-baseline.tsv records them, and a count that leaves the
// recorded one by more than a tenth and two units is refused, up or down, until `--update` records it, in a commit
// that says why.
//
// Not seen: the download and the disk, which the bytes tell; the time of a browser, whose engine may not be V8 and
// whose machine is slower; what the application does later; Angular's own load, left out of the scenario that has it.
//
// Counted once for the same bundles, versions and records: a green count is remembered. Runs after the build. Exit
// status 0, 1 when a count is not the recorded one, 3 when valgrind is not installed. Usage:
// node scripts/check-load.ts [--update [scenario...]]; a scenario named is recorded however little it moved, when the
// change that moved it is known: it would be refused on another machine, or for the next change
import { stop } from 'esbuild-wasm';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { listPublishedPackages } from './check-package-contents.ts';
import { bundleWithEsbuild, directImports } from './lib/bundle.ts';
import { countMarked } from './lib/marked-count.ts';
import { PackageIndex, splitBareSpecifier } from './lib/packages.ts';
import { toJavaScript, valgrindVersion } from './lib/perf-count.ts';
import { describeError, repositoryRoot, report } from './lib/workspace.ts';
import { listScenarios } from './size-report.ts';

export const BASELINE_FILE = 'docs/load-baseline.tsv';
/** The scenario whose compilation is the unit. */
export const UNIT = 'references/temporal-polyfill';
const RUNNER = 'scripts/lib/load-runner.ts';
const REMEMBERED = 'node_modules/.cache/yaltaan-load.json';
/** Where the entry of a sub-path that no scenario imports is written, and what its name starts with in the record. */
const ALONE = 'node_modules/.cache/yaltaan-load';
export const WHOLE = 'whole/';
/** The least of the counts is kept: the first load of all also pays for what Node does once. */
const ROUNDS = 2;
/** How far a count may stand from the recorded one: a tenth, and two units, which a small one moves by for nothing. */
const [SHARE, FLOOR] = [0.1, 2];

/** What a scenario costs to load, in thousandths of the unit. */
export interface Load {
  readonly compile: number;
  readonly run: number;
}

const HEADER = [
  '# What each import scenario of bench/size/ costs to load, in thousandths of the instructions that compiling',
  `# ${UNIT} takes: V8 compiling its minified bundle, then its first run. Written by`,
  '# `node scripts/check-load.ts --update`, never by hand: the gate refuses a count more than a tenth and 2 away.',
  'scenario\tcompile\trun',
];

export function formatBaseline(loads: ReadonlyMap<string, Load>): string {
  const rows = [...loads].map(([name, { compile, run }]) => [name, compile.toFixed(1), run.toFixed(1)].join('\t'));
  return `${[...HEADER, ...rows].join('\n')}\n`;
}

/** A count as `formatBaseline` writes it; anything else is no number, from which every count has moved. */
const countIn = (cell = ''): number => (/^\d+\.\d$/.test(cell) ? Number(cell) : Number.NaN);

export function parseBaseline(text: string): ReadonlyMap<string, Load> {
  const rows = text.split('\n').filter((line) => /^\w+\//.test(line));
  return new Map(
    rows.map((row) => {
      const [name = '', compile, run] = row.split('\t');
      return [name, { compile: countIn(compile), run: countIn(run) }];
    }),
  );
}

const PARTS = ['compile', 'run'] as const;

/** How much of what may separate a count from the recorded one it takes: all, and more, beside no finite number. */
const partOf = (counted: number, recorded: number): number =>
  Number.isFinite(recorded) ? Math.abs(counted - recorded) / (recorded * SHARE + FLOOR) : Number.POSITIVE_INFINITY;
const isMoved = (counted: number, recorded: number): boolean => !(partOf(counted, recorded) <= 1);

/** The count nearest to being refused, which another machine, or the next change, may well refuse. */
export function nearestLoad(recorded: ReadonlyMap<string, Load>, counted: ReadonlyMap<string, Load>): string {
  const parts = [...counted].flatMap(([name, load]) =>
    PARTS.map((part) => ({ name, part, taken: partOf(load[part], recorded.get(name)?.[part] ?? Number.NaN) })),
  );
  const { name, part, taken } = parts.reduce((most, one) => (one.taken > most.taken ? one : most));
  return `${name}, ${part}, at ${(100 * taken).toFixed(0)} % of what is allowed`;
}

/**
 * What to record: each count that moved, those of the scenarios `named`, and for any other the one recorded, so that no
 * rise is taken in by steps.
 */
export function recordOf(
  before: ReadonlyMap<string, Load>,
  loads: ReadonlyMap<string, Load>,
  named: readonly string[] = [],
): Map<string, Load> {
  return new Map(
    [...loads].map(([name, load]) => {
      const old = (named.includes(name) ? undefined : before.get(name)) ?? load;
      const part = (one: (typeof PARTS)[number]): number => (isMoved(load[one], old[one]) ? load[one] : old[one]);
      return [name, { compile: part('compile'), run: part('run') }];
    }),
  );
}

/** Every count away from the recorded one, and every scenario that only one side holds. */
export function movedLoads(recorded: ReadonlyMap<string, Load>, counted: ReadonlyMap<string, Load>): readonly string[] {
  const moved = [...counted].flatMap(([name, load]) => {
    const before = recorded.get(name);
    if (before === undefined) {
      return [`${name}: not recorded, compile ${load.compile.toFixed(1)}, run ${load.run.toFixed(1)}`];
    }
    return PARTS.filter((part) => isMoved(load[part], before[part])).map(
      (part) => `${name}: ${part} ${before[part].toFixed(1)} -> ${load[part].toFixed(1)}`,
    );
  });
  const gone = [...recorded.keys()].filter((name) => !counted.has(name));
  return [...moved, ...gone.map((name) => `${name}: recorded, and no longer a scenario`)];
}

/** The sub-paths of the packages published, as an application imports them. */
export function publishedSubpaths(root: string): readonly string[] {
  return listPublishedPackages(root).packages.flatMap(({ dir }) => {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, dir, 'package.json'), 'utf8')) as {
      readonly name: string;
      readonly exports: object;
    };
    return Object.keys(manifest.exports)
      .filter((key) => key !== './package.json')
      .map((key) => `${manifest.name}${key.slice(1)}`);
  });
}

/**
 * The minified bundle of each scenario under `root`, by esbuild, as scripts/size-report.ts weighs it, then of each
 * sub-path that no scenario imports, whole: one that works when it is loaded would show nowhere.
 */
async function bundleAll(root: string): Promise<ReadonlyMap<string, string>> {
  const packages = new PackageIndex();
  const bundles = new Map<string, string>();
  const entries = listScenarios(root);
  const imported = new Set<string>();
  for (const { file } of entries) {
    (await directImports(root, file)).forEach((specifier) => imported.add(specifier));
  }
  for (const subpath of publishedSubpaths(root).filter((each) => !imported.has(each))) {
    const file = path.join(root, ALONE, `${subpath.replaceAll('/', '-')}.js`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `export * from '${subpath}';\n`);
    entries.push({ name: `${WHOLE}${subpath}`, file });
  }
  for (const { name, file } of entries) {
    const imports = await directImports(root, file);
    const subjects = imports.map((specifier) =>
      packages.find(splitBareSpecifier(specifier)?.name ?? specifier, path.dirname(file)),
    );
    const external = packages.closure(subjects).peers;
    bundles.set(name, (await bundleWithEsbuild({ root, entry: file, external, packages })).code);
  }
  return bundles;
}

/** Counts the load of each bundle, whose imports are resolved from `root`. */
export async function countLoads(root: string, bundles: ReadonlyMap<string, string>): Promise<Map<string, Load>> {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'yaltaan-load-'));
  try {
    const names = [...bundles.keys()];
    names.forEach((name, index) => fs.writeFileSync(path.join(folder, `${index}.mjs`), bundles.get(name)!));
    const runner = path.join(folder, 'runner.mjs');
    fs.writeFileSync(runner, toJavaScript(fs.readFileSync(path.join(repositoryRoot, RUNNER), 'utf8')));
    const files = JSON.stringify(names.map((_, index) => `${index}.mjs`));
    const args = ['--experimental-vm-modules', '--no-warnings', runner, folder, files, String(ROUNDS), root];
    const { counts } = await countMarked(folder, args);
    if (counts.length !== names.length * ROUNDS * 2) {
      throw new Error(`${counts.length} counts for ${names.length} scenarios`);
    }
    // For each scenario, each round gives two counts: the compilation, then the run.
    const least = (scenario: number, part: 0 | 1): number =>
      Math.min(...Array.from({ length: ROUNDS }, (_, round) => counts[(scenario * ROUNDS + round) * 2 + part]!));
    const unit = least(names.indexOf(UNIT), 0) / 1000;
    if (!(unit > 0)) {
      throw new Error(`${UNIT} is no scenario: there is no unit to count in`);
    }
    return new Map(
      names.map((name, index) => [name, { compile: least(index, 0) / unit, run: least(index, 1) / unit }]),
    );
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

/** What decides the counts and their verdict. */
function contentOf(bundles: ReadonlyMap<string, string>, recorded: string, valgrind: string): string {
  const hash = createHash('sha256').update(`${process.version} ${process.arch} ${valgrind}\n${recorded}`);
  for (const file of [RUNNER, 'scripts/check-load.ts', 'scripts/lib/marked-count.ts', 'scripts/lib/perf-count.ts']) {
    hash.update(fs.readFileSync(path.join(repositoryRoot, file)));
  }
  for (const [name, code] of bundles) {
    hash.update(`\n${name}\n${code}`);
  }
  return hash.digest('hex');
}

async function main(update: boolean, named: readonly string[]): Promise<void> {
  const valgrind = valgrindVersion();
  if (valgrind === undefined) {
    process.stdout.write('valgrind is not installed: the load of the import scenarios is not counted\n');
    process.exitCode = update ? 1 : 3;
    return;
  }
  const baseline = path.join(repositoryRoot, BASELINE_FILE);
  const memory = path.join(repositoryRoot, REMEMBERED);
  const read = (file: string): string => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');
  const bundles = await bundleAll(repositoryRoot);
  const recorded = read(baseline);
  const content = contentOf(bundles, recorded, valgrind);
  if (!update && read(memory) === content) {
    report([], `the load of ${bundles.size} scenarios is the recorded one (counted before, on the same bundles)`);
    return;
  }
  const loads = await countLoads(repositoryRoot, bundles);
  const moved = movedLoads(parseBaseline(recorded), loads);
  if (update) {
    const unknown = named.filter((name) => !loads.has(name));
    if (unknown.length > 0) {
      report([`no scenario is named ${unknown.join(', ')}`], '');
      return;
    }
    const record = recordOf(parseBaseline(recorded), loads, named);
    fs.writeFileSync(baseline, formatBaseline(record));
    const again = named.map((name) => `${name}: compile ${record.get(name)!.compile.toFixed(1)}`);
    report([], [`${moved.length + named.length} recorded in ${BASELINE_FILE}`, ...moved, ...again].join('\n  '));
    return;
  }
  const nearest = `the farthest: ${nearestLoad(parseBaseline(recorded), loads)}`;
  const how = `run node scripts/check-load.ts --update, and explain each change in the commit message`;
  report(
    moved.length === 0 ? [] : [`${BASELINE_FILE} differs from this count: ${how}`, ...moved],
    `the load of ${bundles.size} scenarios is the recorded one, within a tenth; ${nearest}`,
  );
  if (moved.length === 0) {
    fs.mkdirSync(path.dirname(memory), { recursive: true });
    fs.writeFileSync(memory, content);
  }
}

if (import.meta.main) {
  try {
    const [flag, ...named] = process.argv.slice(2);
    await main(flag === '--update', named);
  } catch (error) {
    report([describeError(error)], '');
  } finally {
    await stop();
  }
}
