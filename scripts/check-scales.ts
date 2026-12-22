// Holds every cost the library publishes to a count: each size of each expression of a `@complexity` tag has a work in
// bench/perf/scales/ that makes this size grow alone, and the instructions of the work at n, 2n and 4n, counted under
// Callgrind, grow as the expression says. A quadratic cost hidden in a function said to be linear shows here, whatever
// the machine is doing meanwhile; so does a work that is refused at once, and proves nothing.
//
// The works of the bridge to Angular (packages/angular/bench/scales.ts) are matched with its tags, and judged by the
// time they take in packages/angular/src/scales.test.ts: nearly all they cost is Angular's, too much to count at each
// run.
//
// The works are found from the tags, not from a list: a new export, or a tag that changes, asks for its work; a work
// whose tag is gone is refused.
//
// The works run in the interpreter of Node, where a call costs the same instructions each time: two counts of a work
// that differ are refused, whatever its growth. What the compilers make faster stays out of the counts; how a cost
// grows does not depend on them.
//
// Two sizes that are added, as in O(n + m), are counted growing together as well: a cost of n × m is linear in each. A
// size that counts the parts of something nested, nodes or the records of a value, has two works: parts side by side,
// and one in the other, where a walk that starts again at each of them shows.
//
// Not seen: the cost of an O(1), which has no size to grow; the memory; a size the tag does not name, or that a work
// makes grow beside the one it names; a cost larger than promised by less than the fourth root of two each time the
// size doubles, a logarithm above all; one that only a larger size shows beside the promised one: from 128 elements, a
// cost for each pair of them under six ten-thousandths of what one element costs; one of three sizes multiplied, where
// each two of them are multiplied in the terms stated.
//
// A green count of the whole is remembered by what it ran, the code of the packages, the works, this check and the
// versions of Node and valgrind: the same again is not counted twice. A table, or a part, is always counted.
//
// Runs after the build. Exit status 0, 1 when a growth is not the promised one or has no work, 3 when valgrind is not
// installed: the works are then matched with the tags, and nothing is counted. Usage: node scripts/check-scales.ts
// [--table] [regex of `<specifier> <export>: <size> of O(…)`]
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { FROM, type Scales } from '../bench/perf/scale.ts';
import { checkContractTags } from './check-contract-tags.ts';
import { callgrindTotal, toJavaScript, v8Flags } from './lib/perf-count.ts';
import {
  besideCall,
  growthOf,
  judgeGrowth,
  promisedGrowths,
  unmatched,
  type Growth,
  type ScaleVerdict,
} from './lib/scales.ts';
import { describeError, repositoryRoot, report } from './lib/workspace.ts';

/** How many times each work is counted at each size: the least is kept, and a second one must confirm it. */
const ROUNDS = 3;
/** The works one process counts, few enough for the processes to end together, and for Node to start few times. */
const GROUP = 10;
/** The most the two least counts of one call may differ by: past it, something else than the call was counted. */
const SPREAD = 0.05;
/**
 * Node without its compilers, whose choices depend on what ran before and change what a call costs tenfold: each call
 * costs the same instructions in the interpreter, the first time as the hundredth.
 */
const INTERPRETED = [
  '--no-opt',
  '--no-maglev',
  '--no-sparkplug',
  '--no-regexp-tier-up',
  '--no-lazy-feedback-allocation',
  '--no-flush-bytecode',
];
/** The works, and the modules they import by a path of their own. */
const SOURCES = ['bench/perf/scale.ts', 'bench/perf/scenario.ts', 'bench/perf/scales/*.ts'];
const APART = 'packages/angular/bench/scales.ts';
const RUNNER = 'scripts/lib/scale-runner.ts';
const REMEMBERED = 'node_modules/.cache/yaltaan-scales.json';
const MARK = 'node::os::GetPriority*';

interface Counted extends Growth, ScaleVerdict {
  readonly counts: readonly [number, number, number];
}

/** Writes the JavaScript the counted processes load, where Node finds the packages of `root`; gives the folder. */
function convert(root: string): string {
  const parent = path.join(root, 'node_modules', '.cache');
  fs.mkdirSync(parent, { recursive: true });
  const folder = fs.mkdtempSync(path.join(parent, 'yaltaan-scales-'));
  for (const file of [...fs.globSync(SOURCES, { cwd: root }), RUNNER]) {
    const target = path.join(folder, file.replace(/\.ts$/, '.js'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, toJavaScript(fs.readFileSync(path.join(root, file), 'utf8')));
  }
  return folder;
}

interface FileCount {
  readonly name: string;
  readonly from: number;
  readonly counts: readonly [number, number, number];
  /** The most the two least counts of one of its calls differ by. */
  readonly spread: number;
}

/** Counts the works of one file named by `keys`: the instructions of each at its three sizes. */
async function countFile(folder: string, file: string, keys: readonly string[]): Promise<readonly FileCount[]> {
  const profiles = fs.mkdtempSync(path.join(os.tmpdir(), 'yaltaan-scales-'));
  try {
    const args = [
      '--tool=callgrind',
      '--dump-line=no',
      `--dump-before=${MARK}`,
      `--callgrind-out-file=${path.join(profiles, 'count')}`,
      process.execPath,
      ...v8Flags(0),
      ...INTERPRETED,
      path.join(folder, RUNNER.replace(/\.ts$/, '.js')),
      path.join(folder, file.replace(/\.ts$/, '.js')),
      JSON.stringify(keys),
      String(ROUNDS),
      String(FROM),
    ];
    const { status, stdout, stderr } = await new Promise<{ status: number | null; stdout: string; stderr: string }>(
      (resolve, reject) => {
        const child = spawn('valgrind', args, { cwd: folder, stdio: ['ignore', 'pipe', 'pipe'] });
        const output = { stdout: '', stderr: '' };
        child.stdout.on('data', (chunk: Buffer) => (output.stdout += chunk.toString()));
        child.stderr.on('data', (chunk: Buffer) => (output.stderr += chunk.toString()));
        child.on('error', reject);
        child.on('close', (code) => resolve({ status: code, ...output }));
      },
    );
    if (status !== 0) {
      throw new Error(`${file} exited with ${String(status)}:\n${stderr.slice(-2000)}`);
    }
    const { specifier, ran } = JSON.parse(stdout) as {
      readonly specifier: string;
      readonly ran: readonly { readonly key: string; readonly from: number }[];
    };
    const marks = fs.readdirSync(profiles).filter((name) => /^count\.\d+$/.test(name)).length;
    if (marks !== ran.length * ROUNDS * 3 * 2) {
      throw new Error(`${file}: ${marks} marks for ${ran.length} works: Callgrind does not see ${MARK} in this Node`);
    }
    // Two marks for each count: the profile the second one writes holds the work between them.
    const at = (index: number): number =>
      callgrindTotal(fs.readFileSync(path.join(profiles, `count.${String(2 * index + 2)}`), 'utf8'));
    return ran.map(({ key, from }, work) => {
      const rounds = [0, 1, 2].map((size) =>
        Array.from({ length: ROUNDS }, (_, round) => at((work * ROUNDS + round) * 3 + size)).sort((a, b) => a - b),
      );
      const [one = 0, two = 0, four = 0] = rounds.map(([least = 0]) => least);
      const spread = Math.max(...rounds.map(([least = 0, next = 0]) => next / least - 1));
      return { name: `${specifier} ${key}`, from, counts: [one, two, four], spread };
    });
  } finally {
    fs.rmSync(profiles, { recursive: true, force: true });
  }
}

async function countAll(
  root: string,
  promised: readonly Growth[],
  works: ReadonlyMap<string, readonly string[]>,
  filter: string,
): Promise<readonly Counted[]> {
  const folder = convert(root);
  try {
    const byName = new Map(promised.map((growth) => [`${growth.specifier} ${growth.key}`, growth]));
    const counted: Counted[] = [];
    const groups = [...works].flatMap(([file, keys]) => {
      const asked = keys.filter((key) => new RegExp(filter).test(key));
      return Array.from({ length: Math.ceil(asked.length / GROUP) }, (_, index) => ({
        file,
        keys: asked.slice(index * GROUP, (index + 1) * GROUP),
      }));
    });
    let next = 0;
    const worker = async (): Promise<void> => {
      for (let group = groups[next++]; group !== undefined; group = groups[next++]) {
        for (const { name, from, counts, spread } of await countFile(folder, group.file, group.keys)) {
          const growth = byName.get(growthOf(name));
          if (growth !== undefined) {
            const unsteady = `the two least counts of one call differ by ${(spread * 100).toFixed(1)} %`;
            const verdict = judgeGrowth(growth, from, counts);
            const key = name.slice(growth.specifier.length + 1);
            counted.push({ ...growth, ...verdict, key, counts, ...(spread > SPREAD && { problem: unsteady }) });
          }
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(8, os.availableParallelism()) }, worker));
    return counted;
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

/** What decides the counts: two runs of the same content give the same ones. */
function contentOf(root: string, valgrind: string): string {
  const hash = createHash('sha256').update(`${process.version} ${process.arch} ${valgrind}`);
  const checks = ['scripts/check-scales.ts', 'scripts/lib/scales.ts', 'scripts/lib/perf-count.ts', RUNNER];
  const files = fs.globSync([...SOURCES, ...checks, 'packages/*/{package.json,dist/**/*.js}'], { cwd: root }).sort();
  for (const file of [...files, 'package-lock.json']) {
    hash.update(`\n${file}\n`).update(fs.readFileSync(path.join(root, file)));
  }
  return hash.digest('hex');
}

function table(counted: readonly Counted[]): string {
  const sorted = counted.toSorted((a, b) => (`${a.specifier} ${a.key}` < `${b.specifier} ${b.key}` ? -1 : 1));
  return [
    '| Export | Size | n | 2n | 4n | Second increase over the first | Promised |',
    '|---|---|---:|---:|---:|---:|---:|',
    ...sorted.map(({ specifier, key, counts, ratio, expected }) => {
      const [name = '', ...growth] = key.split(': ');
      const cells = counts.map((count) => count.toLocaleString('en-US'));
      const row = [`\`${specifier}\` \`${name}\``, growth.join(': '), ...cells, ratio.toFixed(2), expected.toFixed(2)];
      return `| ${row.join(' | ')} |`;
    }),
    '',
  ].join('\n');
}

/** What a green count of the same content said; nothing when the last one ran another. */
function saidOf(memory: string, content: string): string | undefined {
  if (!fs.existsSync(memory)) {
    return undefined;
  }
  const last = JSON.parse(fs.readFileSync(memory, 'utf8')) as { readonly content?: string; readonly said?: string };
  return last.content === content ? last.said : undefined;
}

function wrongIn(counted: readonly Counted[]): string[] {
  return counted.flatMap(({ specifier, key, problem }) =>
    problem === undefined ? [] : [`${specifier} ${key}: ${problem}`],
  );
}

function summaryOf(counted: readonly Counted[], apart: number): string {
  const off = ({ ratio, expected }: Counted): number => Math.abs(Math.log(ratio / expected));
  const furthest = counted.toSorted((a, b) => off(b) - off(a))[0];
  const last =
    furthest === undefined
      ? ''
      : `; the furthest, ${furthest.specifier} ${furthest.key}, ${furthest.ratio.toFixed(2)} for ` +
        furthest.expected.toFixed(2);
  return (
    `${counted.length} growths counted as their @complexity says, ` +
    `${apart} of the bridge judged by its tests${last}`
  );
}

async function main(args: readonly string[]): Promise<void> {
  const { surface, problems: unread } = await checkContractTags(repositoryRoot);
  const promised = promisedGrowths(surface);
  const written: { specifier: string; key: string }[] = [];
  const works = new Map<string, readonly string[]>();
  const impure: string[] = [];
  let apart = 0;
  for (const file of [...fs.globSync('bench/perf/scales/*.ts', { cwd: repositoryRoot }).sort(), APART]) {
    const { default: scales } = (await import(pathToFileURL(path.join(repositoryRoot, file)).href)) as {
      default: Scales;
    };
    const keys = Object.keys(scales.works);
    if (file !== APART) {
      for (const [key, work] of Object.entries(scales.works)) {
        const { from, at } = typeof work === 'function' ? { from: FROM, at: work } : work;
        const made = at(from);
        const beside = besideCall(String(typeof made === 'function' ? made : made.call));
        if (beside !== undefined) {
          impure.push(`${scales.specifier} ${key}: the work counted ${beside}`);
        }
      }
      works.set(
        file,
        keys.map((key) => `${scales.specifier} ${key}`),
      );
    } else {
      apart = keys.length;
    }
    written.push(...keys.map((key) => ({ specifier: scales.specifier, key })));
  }
  const problems = [...unread, ...unmatched(promised, written), ...impure];
  const valgrind = spawnSync('valgrind', ['--version'], { encoding: 'utf8' });
  const memory = path.join(repositoryRoot, REMEMBERED);
  const content = valgrind.status === 0 ? contentOf(repositoryRoot, valgrind.stdout) : '';
  const whole = args.length === 0;
  const said = whole ? saidOf(memory, content) : undefined;
  if (problems.length > 0) {
    report(problems, '');
  } else if (valgrind.status !== 0) {
    process.stdout.write('valgrind is not installed: the works match the tags, and nothing is counted\n');
    process.exitCode = 3;
  } else if (said !== undefined) {
    report([], `${said} (counted before, on the same code)`);
  } else {
    let counted: readonly Counted[] = [];
    try {
      counted = await countAll(repositoryRoot, promised, works, args.find((arg) => arg !== '--table') ?? '');
      problems.push(...wrongIn(counted));
      const expected = [...works.values()].flat().length;
      if (counted.length === 0 || (whole && counted.length !== expected)) {
        problems.push(`${counted.length} growths counted, of ${expected} works`);
      }
    } catch (error) {
      problems.push(describeError(error));
    }
    if (args.includes('--table')) {
      process.stdout.write(table(counted));
    }
    const summary = summaryOf(counted, apart);
    report(problems, summary);
    if (whole && problems.length === 0) {
      fs.writeFileSync(memory, JSON.stringify({ content, said: summary }));
    }
  }
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    report([describeError(error)], '');
  }
}
