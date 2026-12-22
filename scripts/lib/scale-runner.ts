// The process the scale check measures: loads the works of one file of bench/perf/scales/ and runs each at n, 2n and
// 4n, between two marks. A mark is a call of `os.getPriority`, whose function Callgrind is told to stop at: it then
// writes what it counted since the last one. One process gives every count of a file, where a process for each would
// spend its time starting Node.
//
// Each call is made twice before the counts, which leaves out what the engine does the first time only: reading the
// source of a function, making the shapes of the objects. The young generation is emptied before each count, so that no
// collection falls inside: scripts/check-scales.ts gives it more room than a call takes.
//
// Usage: node scale-runner.ts <scales file> <names of the works, as JSON> <rounds> <usual smallest size>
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
  readonly works: Readonly<Record<string, WorkAt | { readonly from: number; readonly at: WorkAt }>>;
}

const [file = '', asked = '[]', rounds = '', usual = ''] = process.argv.slice(2);
const names = new Set(JSON.parse(asked) as readonly string[]);
const { default: scales } = (await import(pathToFileURL(file).href)) as { default: LoadedScales };
const collect = (globalThis as { gc?: (options: { type: 'minor' }) => void }).gc!;
const ran: { readonly key: string; readonly from: number }[] = [];
for (const [key, work] of Object.entries(scales.works)) {
  if (!names.has(`${scales.specifier} ${key}`)) {
    continue;
  }
  const { from, at } = typeof work === 'function' ? { from: Number(usual), at: work } : work;
  const sizes = [from, 2 * from, 4 * from].map((size): Prepared => {
    const made = at(size);
    return typeof made === 'function' ? { call: made } : made;
  });
  for (const { before, call } of [...sizes, ...sizes]) {
    before?.();
    call();
  }
  for (let round = 0; round < Number(rounds); round++) {
    for (const { before, call } of sizes) {
      before?.();
      // What the first one keeps alive, the second one moves out of the young generation.
      collect({ type: 'minor' });
      collect({ type: 'minor' });
      os.getPriority();
      call();
      os.getPriority();
    }
  }
  ran.push({ key, from });
}
process.stdout.write(`${JSON.stringify({ specifier: scales.specifier, ran })}\n`);
