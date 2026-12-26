// A campaign over the laws of the packages: their tests again, each property drawing many more inputs, from seeds never
// tried before. On a commit, a law draws a few hundred inputs, the same ones in a declared category or a comparison;
// what is rarer than that waits for this. The laws, their generators and their judges (es-toolkit, valibot, Temporal,
// Intl, the model of a module) are those of the tests: a parser has no other set of rules to hold here.
//
// The readers of texts and of values from outside come first in each round (`READERS`), then every other file that
// draws, the types of the paths included, which TypeScript judges. A run is told by its seed and its factor alone, so
// that it is played again as it was, for as long as neither the test nor its generator changes: what a campaign finds
// becomes a test that holds the input itself, shrunk by fast-check, and tests/fuzz/seeds.tsv keeps the seed, played
// before anything new.
//
// Blind spots: an input that no generator draws; one both a law and its judge take wrongly; an input that takes too
// long without holding the whole run, since the clocks stand still; a run that waits, without computing, for what never
// comes and keeps the process alive.
//
// Usage: node scripts/fuzz.ts [--minutes <n>] [--factor <n>] [part of a file name...]
//        node scripts/fuzz.ts --seed <n> [--factor <n>] <part of a file name>     that run alone, again
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { FACTOR, SEED } from './lib/fuzz-preload.ts';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

/** Where what comes from outside is read: paths and numbers as texts, dates in a format, any value by a schema. */
const READERS = ['core/src/path', 'core/src/number', 'core/src/string', 'temporal/src/parse', 'schema/src'];

/**
 * The seconds of computing after which a run is one that an input holds: about ten times the longest, at the default
 * factor. Not the time that passes: beside other work, a run gets a tenth of a core and ends all the same.
 */
const LONGEST = 900;
const DEFAULT_FACTOR = 20;

/** A run: what its file draws depends on nothing else. */
export interface Run {
  readonly file: string;
  readonly seed: number;
  readonly factor: number;
}

/** What a test file that draws its inputs calls. */
const DRAWS = /\b(?:fc\.(?:assert|sample)|declareAdversarial|createJudge)\(/;

/** The test files that draw, the readers first; not those of the generators, which count what they draw. */
export function drawingFiles(repository: string): readonly string[] {
  const files = fs
    .globSync(['packages/*/src/**/*.test.ts', 'tests/types/*.test.ts'], { cwd: repository })
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => !file.startsWith('packages/testing/'))
    .filter((file) => DRAWS.test(fs.readFileSync(path.join(repository, file), 'utf8')));
  const rank = (file: string): number => (READERS.some((reader) => file.includes(reader)) ? 0 : 1);
  return files.sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
}

/** The runs that found something once, one a line: file, seed, factor, and what it was. */
export function parseSeeds(text: string): readonly Run[] {
  return text
    .split('\n')
    .filter((line) => line !== '' && !line.startsWith('#') && !line.startsWith('file\t'))
    .map((line) => {
      const [file = '', seed, factor, what = ''] = line.split('\t');
      const run = { file, seed: Number(seed), factor: Number(factor) };
      if (!Number.isInteger(run.seed) || !(Number.isInteger(run.factor) && run.factor > 0) || what === '') {
        throw new Error(`tests/fuzz/seeds.tsv: not a file, a seed, a factor and what it found: ${line}`);
      }
      return run;
    });
}

/** Plays a run; what it printed when it failed, or was stopped after `longest` seconds of computing. */
export function play({ file, seed, factor }: Run, longest = LONGEST): Promise<string | undefined> {
  const preloads = ['./scripts/test-env.ts', './scripts/lib/fuzz-preload.ts'].flatMap((one) => ['--import', one]);
  // The system counts and stops: a process held by a loop answers nothing.
  const limited = ['-c', 'ulimit -t "$0" && exec "$@"', String(longest), process.execPath, ...preloads, file];
  const child = spawn('bash', limited, {
    cwd: root,
    env: { ...process.env, [SEED]: String(seed), [FACTOR]: String(factor), NODE_TEST_CONTEXT: undefined },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const said: Buffer[] = [];
  child.stdout.on('data', (part: Buffer) => said.push(part));
  child.stderr.on('data', (part: Buffer) => said.push(part));
  return new Promise((resolve) => {
    child.on('close', (code, signal) => {
      const text = Buffer.concat(said).toString();
      const stopped = signal === null ? '' : `stopped by ${signal}, after ${longest} s of computing at most\n`;
      resolve(code === 0 ? undefined : `${stopped}${text}`);
    });
  });
}

/** What a failed run says of its failures: from the summary on, which repeats them whole, without the tests passed. */
const failuresIn = (text: string): string => text.slice(Math.max(0, text.lastIndexOf('✖ failing tests:')));

async function main(args: readonly string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: { minutes: { type: 'string' }, factor: { type: 'string' }, seed: { type: 'string' } },
  });
  const [minutes, factor] = [Number(values.minutes ?? 5), Number(values.factor ?? DEFAULT_FACTOR)];
  const again = values.seed === undefined ? undefined : Number(values.seed);
  const files = drawingFiles(root).filter(
    (file) => positionals.length === 0 || positionals.some((part) => file.includes(part)),
  );
  if (!(minutes > 0) || !(Number.isInteger(factor) && factor > 0) || files.length === 0) {
    console.error('usage: node scripts/fuzz.ts [--minutes <n>] [--factor <n>] [--seed <n>] [part of a file name...]');
    return 2;
  }
  const known = parseSeeds(fs.readFileSync(path.join(root, 'tests', 'fuzz', 'seeds.tsv'), 'utf8'));
  const waiting: Run[] =
    again === undefined
      ? known.filter(({ file }) => files.includes(file))
      : files.map((file) => ({ file, seed: again, factor }));
  const end = Date.now() + minutes * 60_000;
  let [round, played, failed] = [0, 0, 0];
  const next = (): Run | undefined => {
    if (waiting.length === 0 && again === undefined && Date.now() < end) {
      // Never one that a machine drew before: seeds are drawn, and written with what they find.
      waiting.push(...files.map((file) => ({ file, seed: Math.trunc(Math.random() * 2 ** 31), factor })));
      round += 1;
    }
    return waiting.shift();
  };
  const worker = async (): Promise<void> => {
    for (let run = next(); run !== undefined; run = next()) {
      const text = await play(run);
      played += 1;
      if (text !== undefined) {
        failed += 1;
        const command = `node scripts/fuzz.ts --seed ${run.seed} --factor ${run.factor} ${run.file}`;
        console.log(`${failuresIn(text)}\nfailed: ${command}`);
        if (process.env['GITHUB_ACTIONS'] === 'true') {
          console.log(`::error file=${run.file}::a law fails: ${command}`);
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(files.length, os.availableParallelism()) }, worker));
  const what = `${played} runs of ${files.length} files, ${round} rounds, ${factor} times the draws of a commit`;
  console.log(failed === 0 ? `ok: ${what}` : `error: ${failed} failed of ${what}`);
  return failed === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
