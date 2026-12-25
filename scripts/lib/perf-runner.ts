// The process the instruction count measures: loads one scenario of bench/perf/scenarios/, builds one variant's input
// and calls it a given number of times, under one placement of what it loads, and nothing else. The count copies this
// file from the working tree into each commit it compares, so that A and B run the same loop and differ only by their
// scenarios and their packages.
//
// Usage:
//   node --expose-gc perf-runner.ts <scenario file> <variant> <calls> <placement> <names file>   make the calls
//   node perf-runner.ts --list <scenario file>                              the variants and calls, as JSON
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

interface LoadedScenario {
  readonly calls: Readonly<Record<string, number>>;
  readonly variants: Readonly<Record<string, () => () => unknown>>;
}

async function load(file: string): Promise<LoadedScenario> {
  const module = (await import(pathToFileURL(file).href)) as { default?: LoadedScenario };
  if (module.default === undefined) {
    throw new Error(`${file} has no default export`);
  }
  return module.default;
}

/** A number drawn from a name and a placement, the same at every run. */
function rankOf(name: string, placement: number): number {
  let hash = 0x811c9dc5 ^ placement;
  for (let i = 0; i < name.length; i++) {
    hash = Math.imul(hash ^ name.charCodeAt(i), 0x01000193);
  }
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  return (hash ^ (hash >>> 13)) >>> 0;
}

/**
 * Decides where the engine puts what the modules bring, before they load. It keeps one copy of each property name,
 * where the name was first written, and some of its caches choose a slot by that address: written here first, the
 * `names` of both commits compared have the same addresses on both sides, whatever each one loads, in an order the
 * placement draws, so that two of them that share a slot under one placement do not under the next. The shapes of the
 * objects have theirs too, given as they are built: each placement builds five more.
 */
function place(names: readonly string[], placement: number): unknown {
  const written: Record<string, number> = {};
  const ranked = names.map((name) => ({ name, rank: rankOf(name, placement) }));
  for (const { name, rank } of ranked.sort((a, b) => a.rank - b.rank || (a.name < b.name ? -1 : 1))) {
    written[name] = rank;
  }
  const shapes: Record<string, number> = {};
  for (let i = 0; i < placement * 5; i++) {
    shapes[`placement ${i}`] = i;
  }
  return [written, shapes];
}

const args = process.argv.slice(2);
if (args[0] === '--list' && args[1] !== undefined) {
  const scenario = await load(args[1]);
  const variants = Object.keys(scenario.variants).map((name) => {
    const dataset = name.slice(name.indexOf('/') + 1);
    return { name, calls: scenario.calls[dataset] };
  });
  process.stdout.write(`${JSON.stringify(variants)}\n`);
} else if (args.length === 5) {
  const [file = '', variant = '', callsText = '', placementText = '', namesFile = ''] = args;
  const calls = Number(callsText);
  const placement = Number(placementText);
  if (![calls, placement].every((count) => Number.isInteger(count) && count >= 0)) {
    process.stderr.write(`calls and placement are integers from 0, got ${callsText} and ${placementText}\n`);
    process.exit(2);
  }
  // What textOfNames (scripts/lib/names.ts) writes. Not as JSON: its parser writes the short strings where it reads
  // them, in the order of the file.
  const names = readFileSync(namesFile, 'utf8')
    .split('\0')
    .map((name) =>
      name.replaceAll(/\\(.{4})/g, (_, digits: string) => String.fromCharCode(Number.parseInt(digits, 16))),
    );
  (globalThis as { placement?: unknown }).placement = place(names, placement);
  const scenario = await load(file);
  const prepare = scenario.variants[variant];
  if (prepare === undefined) {
    process.stderr.write(`no variant ${variant} in ${file}\n`);
    process.exit(2);
  }
  // The heap is emptied after a first call, so that the counted calls start from the same heap whatever was loaded
  // before them: without it, the moment of the first collection depends on the size of the modules loaded, and one
  // collection more or fewer in the window moves a variant that runs none of them.
  const { gc } = globalThis as { gc?: () => void };
  if (gc === undefined) {
    throw new Error('the counted process needs --expose-gc');
  }
  const call = prepare();
  call();
  gc();
  gc();
  // Results are kept in a small ring, so that the optimizing compiler cannot prove a call useless and drop it.
  const kept: unknown[] = new Array<unknown>(16);
  for (let i = 0; i < calls; i++) {
    kept[i & 15] = call();
  }
} else {
  process.stderr.write(
    'usage: perf-runner.ts <scenario file> <variant> <calls> <placement> <names file> | --list <scenario file>\n',
  );
  process.exit(2);
}
