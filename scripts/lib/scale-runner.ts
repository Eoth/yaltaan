// The process the scale check measures: loads the works of one file of bench/perf/scales/ and runs each at n, 2n and
// 4n, between two marks. A mark is a call of `os.getPriority`, whose function Callgrind is told to stop at: it then
// writes what it counted since the last one. One process gives every count of a file, where a process for each would
// spend its time starting Node.
//
// The three sizes run by turns, so that all are counted on the same machine code once the engine has settled on it: the
// least of the rounds is the work without what the engine compiles or collects meanwhile.
//
// Usage: node scale-runner.ts <scales file> <regex of the works> <rounds> <times the calls of each work>
// Prints, as JSON, the works in the order of their marks: one line at the end, none when a work throws.
import os from 'node:os';
import { pathToFileURL } from 'node:url';

interface Prepared {
  readonly before?: () => unknown;
  readonly call: () => unknown;
}
type WorkAt = (size: number) => (() => unknown) | Prepared;
interface LoadedScales {
  readonly specifier: string;
  readonly works: Readonly<
    Record<string, WorkAt | { readonly from?: number; readonly calls?: number; readonly at: WorkAt }>
  >;
}

const [file = '', filter = '', rounds = '', times = ''] = process.argv.slice(2);
const { default: scales } = (await import(pathToFileURL(file).href)) as { default: LoadedScales };
// Results are kept in a small ring, so that the optimizing compiler cannot prove a call useless and drop it.
const kept: unknown[] = new Array<unknown>(16);
const ran: { readonly key: string; readonly from: number; readonly windows: number }[] = [];
const mark = (): unknown => os.getPriority();
for (const [key, work] of Object.entries(scales.works)) {
  if (!new RegExp(filter).test(`${scales.specifier} ${key}`)) {
    continue;
  }
  const { from = 128, calls = 10, at } = typeof work === 'function' ? { at: work } : work;
  const count = calls * Number(times);
  // One window for all the calls, or one for each when something is done between them.
  const run = ({ before, call }: Prepared, bound: () => unknown): void => {
    if (before === undefined) {
      bound();
      for (let i = 0; i < count; i++) {
        kept[i & 15] = call();
      }
      bound();
      return;
    }
    for (let i = 0; i < count; i++) {
      before();
      bound();
      kept[i & 15] = call();
      bound();
    }
  };
  const sizes = [from, 2 * from, 4 * from].map((size): Prepared => {
    const made = at(size);
    return typeof made === 'function' ? { call: made } : made;
  });
  sizes.forEach((size) => run(size, () => undefined));
  for (let round = 0; round < Number(rounds); round++) {
    sizes.forEach((size) => run(size, mark));
  }
  ran.push({ key, from, windows: sizes[0]?.before === undefined ? 1 : count });
}
process.stdout.write(`${JSON.stringify({ specifier: scales.specifier, ran })}\n`);
