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
// A work whose growth is not the one promised is counted again with four times its calls: what the engine compiles or
// collects during a count spreads over more calls and fades, a cost does not. The last count is the verdict.
//
// Two sizes that are added, as in O(n + m), are counted growing together as well: a cost of n × m is linear in each.
//
// Not seen: the cost of an O(1), which has no size to grow; the memory; a size the tag does not name, or that a work
// makes grow beside the one it names; a cost larger than promised by less than the square root of two each time the
// size doubles, a logarithm above all; one that only a larger size shows beside the promised one: from 128 elements, a
// cost for each pair of them under two thousandths of what one element costs.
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

import type { Scales } from '../bench/perf/scale.ts';
import { checkContractTags } from './check-contract-tags.ts';
import { callgrindTotal, toJavaScript, v8Flags } from './lib/perf-count.ts';
import { besideCall, judgeGrowth, promisedGrowths, unmatched, type Growth, type ScaleVerdict } from './lib/scales.ts';
import { describeError, repositoryRoot, report } from './lib/workspace.ts';

const ROUNDS = 4;
/** How many times the calls of a work each count makes, the second one for the works the first did not settle. */
const TIMES = [1, 4];
/** The works, and the modules they import by a path of their own. */
const SOURCES = ['bench/perf/scale.ts', 'bench/perf/scenario.ts', 'bench/perf/scales/*.ts'];
const APART = 'packages/angular/bench/scales.ts';
const RUNNER = 'scripts/lib/scale-runner.ts';
const REMEMBERED = 'node_modules/.cache/yaltaan-scales.json';
const MARK = 'node::os::GetPriority*';

interface Counted extends Growth, ScaleVerdict {
  readonly counts: readonly [number, number, number];
  /** How many times the usual calls gave this count. */
  readonly times: number;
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

/** Counts the works of one file that match `filter`: the instructions of each at its three sizes. */
async function countFile(
  folder: string,
  file: string,
  filter: string,
  times: number,
): Promise<readonly { readonly name: string; readonly from: number; readonly counts: [number, number, number] }[]> {
  const profiles = fs.mkdtempSync(path.join(os.tmpdir(), 'yaltaan-scales-'));
  try {
    const args = [
      '--tool=callgrind',
      '--dump-line=no',
      `--dump-before=${MARK}`,
      `--callgrind-out-file=${path.join(profiles, 'count')}`,
      process.execPath,
      ...v8Flags(0),
      path.join(folder, RUNNER.replace(/\.ts$/, '.js')),
      path.join(folder, file.replace(/\.ts$/, '.js')),
      filter,
      String(ROUNDS),
      String(times),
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
      readonly ran: readonly { readonly key: string; readonly from: number; readonly windows: number }[];
    };
    const marks = fs.readdirSync(profiles).filter((name) => /^count\.\d+$/.test(name)).length;
    if (marks !== ran.reduce((sum, { windows }) => sum + windows * ROUNDS * 3 * 2, 0)) {
      throw new Error(`${file}: ${marks} marks for ${ran.length} works: Callgrind does not see ${MARK} in this Node`);
    }
    // Two marks for each count: the profile the second one writes holds the work between them.
    const at = (index: number): number =>
      callgrindTotal(fs.readFileSync(path.join(profiles, `count.${String(2 * index + 2)}`), 'utf8'));
    let first = 0;
    return ran.map(({ key, from, windows }) => {
      const start = first;
      first += windows * ROUNDS * 3;
      const total = (run: number): number =>
        Array.from({ length: windows }, (_, window) => at(start + run * windows + window)).reduce((a, b) => a + b, 0);
      const least = [0, 1, 2].map((size) =>
        Math.min(...Array.from({ length: ROUNDS }, (_, round) => total(round * 3 + size))),
      );
      return { name: `${specifier} ${key}`, from, counts: least as [number, number, number] };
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
    const counted = new Map<string, Counted>();
    let left = [...works].flatMap(([file, names]) =>
      names.some((name) => new RegExp(filter).test(name)) ? [{ file, filter }] : [],
    );
    for (const times of TIMES) {
      const again: { readonly file: string; readonly filter: string }[] = [];
      let next = 0;
      const worker = async (): Promise<void> => {
        for (let job = left[next++]; job !== undefined; job = left[next++]) {
          const { file } = job;
          for (const { name, from, counts } of await countFile(folder, file, job.filter, times)) {
            const growth = byName.get(name);
            if (growth !== undefined) {
              const verdict = judgeGrowth(growth, from, counts);
              counted.set(name, { ...growth, ...verdict, counts, times });
              if (verdict.problem !== undefined) {
                again.push({ file, filter: `^${name.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}$` });
              }
            }
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(8, os.availableParallelism()) }, worker));
      left = again;
    }
    return [...counted.values()];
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
    '| Export | Size | n | 2n | 4n | Second increase over the first | Promised | Times the calls |',
    '|---|---|---:|---:|---:|---:|---:|---:|',
    ...sorted.map(({ specifier, key, counts, ratio, expected, times }) => {
      const [name = '', growth = ''] = key.split(': ');
      const cells = counts.map((count) => count.toLocaleString('en-US'));
      const row = [
        `\`${specifier}\` \`${name}\``,
        growth,
        ...cells,
        ratio.toFixed(2),
        expected.toFixed(2),
        String(times),
      ];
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
  const again = counted.filter(({ times }) => times > 1).length;
  return (
    `${counted.length} growths counted as their @complexity says, ${again} of them twice, ` +
    `${apart} of the bridge judged by its tests${last}`
  );
}

async function main(args: readonly string[]): Promise<void> {
  const { surface, problems: unread } = await checkContractTags(repositoryRoot);
  const promised = promisedGrowths(surface);
  const written: { specifier: string; key: string }[] = [];
  const works = new Map<string, readonly string[]>();
  const impure: string[] = [];
  for (const file of [...fs.globSync('bench/perf/scales/*.ts', { cwd: repositoryRoot }).sort(), APART]) {
    const { default: scales } = (await import(pathToFileURL(path.join(repositoryRoot, file)).href)) as {
      default: Scales;
    };
    const keys = Object.keys(scales.works);
    if (file !== APART) {
      for (const [key, work] of Object.entries(scales.works)) {
        const { from = 128, at } = typeof work === 'function' ? { at: work } : work;
        const made = at(from);
        const beside = besideCall(String(typeof made === 'function' ? made : made.call));
        if (beside !== undefined) {
          impure.push(`${scales.specifier} ${key}: the work counted ${beside}`);
        }
      }
    }
    written.push(...keys.map((key) => ({ specifier: scales.specifier, key })));
    if (file !== APART) {
      works.set(
        file,
        keys.map((key) => `${scales.specifier} ${key}`),
      );
    }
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
      if (whole && counted.length !== expected) {
        problems.push(`${counted.length} growths counted, of ${expected} works`);
      }
    } catch (error) {
      problems.push(describeError(error));
    }
    if (args.includes('--table')) {
      process.stdout.write(table(counted));
    }
    const summary = summaryOf(counted, promised.length - [...works.values()].flat().length);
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
