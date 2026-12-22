// The pure part of the instruction count: turning a TypeScript module into the JavaScript the counted process loads,
// the flags of that process, reading Callgrind's total, turning two process counts into the work of one call, judging
// A against B, and printing the table a commit message carries. The process side lives in scripts/perf-count.ts.
import { spawnSync } from 'node:child_process';
import { stripTypeScriptTypes } from 'node:module';

/**
 * How many placements a move is counted under before it is believed. V8 keeps small caches whose slot is taken from the
 * address of a string or of an object's shape, or from the hash of a name: two of them share a slot, or not, with
 * whatever was loaded before, and a call of the same code costs up to 9 % more. A placement draws those addresses and
 * those hashes again, on both sides alike (`place` in perf-runner.ts).
 */
export const placements = 8;

/**
 * The flags of a counted process: fixed seeds, the one of the hashes taken from the placement; no background
 * compilation or collection; a heap the runner can empty before the counted calls, and a young generation of one size,
 * so that a collection falls at the same call whatever was loaded before.
 */
export function v8Flags(placement: number): readonly string[] {
  return [
    '--predictable',
    '--random-seed=1',
    `--hash-seed=${placement + 1}`,
    '--single-threaded',
    '--v8-pool-size=0',
    '--expose-gc',
    '--min-semi-space-size=16',
    '--max-semi-space-size=16',
  ];
}

/** The datasets a scenario measures, in the order the table prints them. */
export const perfDatasets: readonly string[] = ['micro', 'realistic', 'pathological'];

/**
 * A TypeScript module as the JavaScript the counted process loads: types erased by Node's own stripping, relative
 * imports of `.ts` files pointed at their `.js` twins. Node strips types with a WebAssembly build of a compiler whose
 * optimizing tier-up is a delayed task: in a process that strips types itself, it lands or not depending on the clock,
 * and moves the count by some 28 million instructions; a process that loads JavaScript only never compiles it.
 */
export function toJavaScript(source: string): string {
  return stripTypeScriptTypes(source, { mode: 'strip' }).replace(
    /(\bfrom\s*|\bimport\s*\(\s*)(['"])(\.{1,2}\/[^'"]*)\.ts\2/g,
    '$1$2$3.js$2',
  );
}

const ESCAPE = /\\(?:u\{([\da-f]+)\}|u([\da-f]{4})|x([\da-f]{2})|(.))/gis;
const ESCAPED: Readonly<Record<string, string>> = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0' };

const IN_ORDER = /\/\/.*|\/\*[\s\S]*?\*\/|'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\[\s\S])*)`/g;
const ALONE = [/'((?:[^'\\\n]|\\.)*)'/g, /"((?:[^"\\\n]|\\.)*)"/g, /`((?:[^`\\\n]|\\.)*)`/g];

/** The value of a string as its source writes it. */
function decoded(text: string): string {
  return text.replace(ESCAPE, (_, point?: string, unit?: string, byte?: string, one = '') => {
    const code = point ?? unit ?? byte;
    return code === undefined ? (ESCAPED[one] ?? one) : String.fromCodePoint(Number.parseInt(code, 16));
  });
}

/**
 * The names a module can write on an object: its identifiers, and its strings. More than its property names, so that
 * none is missed; those it builds as it runs are not seen.
 */
export function namesIn(source: string): readonly string[] {
  const identifiers = source.match(/[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*/gu) ?? [];
  // Read twice: comments and strings in their order, then each kind of quote alone, line by line. A quote inside a
  // regular expression misleads the first reading, and one inside another string the second.
  const strings = [IN_ORDER, ...ALONE].flatMap((pattern) =>
    [...source.matchAll(pattern)].map((match) => decoded(match.slice(1).find((text) => text !== undefined) ?? '')),
  );
  return [...new Set([...identifiers, ...strings])];
}

/** A variant name, `<side>/<dataset>`, split; `undefined` for a name that does not follow the rule. */
export function parseVariant(name: string): { readonly side: string; readonly dataset: string } | undefined {
  const match = /^([a-z][a-z0-9-]*)\/([a-z]+)$/.exec(name);
  if (match === null || !perfDatasets.includes(match[2] ?? '')) {
    return undefined;
  }
  return { side: match[1] ?? '', dataset: match[2] ?? '' };
}

/** The instructions a Callgrind profile counted for the whole process: its `summary:` line, else its `totals:`. */
export function callgrindTotal(profile: string): number {
  const match = /^summary:\s+(\d+)/m.exec(profile) ?? /^totals:\s+(\d+)/m.exec(profile);
  if (match === null) {
    throw new Error('the Callgrind profile has neither a summary nor a totals line');
  }
  return Number(match[1]);
}

/**
 * The instructions of one call, from a process that made `calls` calls (the base) and one that made twice as many
 * (the measured one): what both share, Node's start, the loading of the scenario and the building of its input, and
 * the first `calls` calls, which warm the code up, cancels out.
 */
export function workPerCall(base: number, measured: number, calls: number): number {
  if (!Number.isInteger(calls) || calls <= 0) {
    throw new Error(`calls must be a positive integer, got ${calls}`);
  }
  return (measured - base) / calls;
}

/** The change from `a` to `b`, in percent of `a`. */
export function changePercent(a: number, b: number): number {
  return ((b - a) / a) * 100;
}

/** The spread of repeated counts of the same work: (max − min) / min, in percent; 0 for fewer than two counts. */
export function spreadPercent(counts: readonly number[]): number {
  if (counts.length < 2) {
    return 0;
  }
  const min = Math.min(...counts);
  return ((Math.max(...counts) - min) / min) * 100;
}

export type Verdict = 'same work' | 'MORE work' | 'less work' | 'placement' | 'only in A' | 'only in B' | 'not judged';

/** The instructions per call of each variant, one count per placement, the first one always there. */
export type Counts = ReadonlyMap<string, readonly number[]>;

export interface CountRow {
  /** `<scenario> <side>/<dataset>`. */
  readonly name: string;
  /** The counts under the first placement. */
  readonly a: number | undefined;
  readonly b: number | undefined;
  /** The change under each placement counted, in percent; empty for a variant of one side only. */
  readonly changes: readonly number[];
  readonly verdict: Verdict;
}

/** More or less work when every change goes past `threshold` percent in one direction. */
function verdictOf(changes: readonly number[], threshold: number): Verdict {
  if (changes.every((change) => change > threshold)) {
    return 'MORE work';
  }
  if (changes.every((change) => change < -threshold)) {
    return 'less work';
  }
  return Math.abs(changes[0] ?? 0) > threshold ? 'placement' : 'same work';
}

/** The rows whose work moved under every placement counted so far. */
export function movedRows(rows: readonly CountRow[]): readonly CountRow[] {
  return rows.filter(({ verdict }) => verdict === 'MORE work' || verdict === 'less work');
}

/**
 * The native variants that do more or less work in B. They run the platform alone, none of the packages: one that
 * moves under every placement shows that something other than the packages moves the counts, so that no other variant
 * can be judged by them.
 */
export function movedWitnesses(rows: readonly CountRow[]): readonly CountRow[] {
  return movedRows(rows).filter(({ name }) => parseVariant(name.split(' ')[1] ?? '')?.side === 'native');
}

/**
 * Judges each variant counted at A and at B: more or less work when the instructions per call move by more than
 * `threshold` percent, in one direction, under every placement counted; `placement` when the first one alone, or not
 * all of them, say so. A variant counted on one side only is reported, never judged.
 */
export function judge(a: Counts, b: Counts, threshold: number): readonly CountRow[] {
  const names = [...new Set([...a.keys(), ...b.keys()])].sort(compareNames);
  return names.map((name): CountRow => {
    const countsA = a.get(name);
    const countsB = b.get(name);
    if (countsA === undefined || countsB === undefined) {
      return {
        name,
        a: countsA?.[0],
        b: countsB?.[0],
        changes: [],
        verdict: countsA === undefined ? 'only in B' : 'only in A',
      };
    }
    const changes = countsA.map((count, placement) => changePercent(count, countsB[placement] ?? Number.NaN));
    return { name, a: countsA[0], b: countsB[0], changes, verdict: verdictOf(changes, threshold) };
  });
}

/** The rows of a finished count: when a native variant moved, no other is judged (see `movedWitnesses`). */
export function conclude(rows: readonly CountRow[]): readonly CountRow[] {
  const moved = new Set(movedWitnesses(rows));
  return moved.size === 0
    ? rows
    : rows.map((row) => (moved.has(row) || row.changes.length === 0 ? row : { ...row, verdict: 'not judged' }));
}

/** Scenario, then dataset in the order of `perfDatasets`, then side. */
function compareNames(left: string, right: string): number {
  const [scenarioLeft = '', variantLeft = ''] = left.split(' ');
  const [scenarioRight = '', variantRight = ''] = right.split(' ');
  const parsedLeft = parseVariant(variantLeft);
  const parsedRight = parseVariant(variantRight);
  return (
    scenarioLeft.localeCompare(scenarioRight, 'en') ||
    perfDatasets.indexOf(parsedLeft?.dataset ?? '') - perfDatasets.indexOf(parsedRight?.dataset ?? '') ||
    (parsedLeft?.side ?? variantLeft).localeCompare(parsedRight?.side ?? variantRight, 'en')
  );
}

function formatCount(count: number | undefined): string {
  return count === undefined
    ? '-'
    : count.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

function formatChange(change: number | undefined): string {
  if (change === undefined) {
    return '-';
  }
  const text = change.toFixed(3);
  return change > 0 ? `+${text} %` : `${text === '-0.000' ? '0.000' : text} %`;
}

/** The changes under the placements after the first, as a range and how many there are. */
function formatElsewhere(changes: readonly number[]): string {
  const others = changes.slice(1);
  if (others.length === 0) {
    return '-';
  }
  return `${formatChange(Math.min(...others))} to ${formatChange(Math.max(...others))} (${others.length})`;
}

/** The rows as a Markdown table, instructions per call of A and B, ready for a commit message. */
export function formatTable(rows: readonly CountRow[]): string {
  const lines = [
    '| Scenario | Variant | A, instructions per call | B | Change | Other placements | Verdict |',
    '|---|---|---:|---:|---:|---:|---|',
  ];
  for (const row of rows) {
    const [scenario = '', variant = ''] = row.name.split(' ');
    const cells = [
      scenario,
      variant,
      formatCount(row.a),
      formatCount(row.b),
      formatChange(row.changes[0]),
      formatElsewhere(row.changes),
      row.verdict,
    ];
    lines.push(`| ${cells.join(' | ')} |`);
  }
  return lines.join('\n');
}

/** The same rows as tab-separated values, raw numbers, for a script to read; the placements' changes by commas. */
export function formatTsv(rows: readonly CountRow[]): string {
  const lines = ['scenario\tvariant\ta\tb\tchange_percent\tother_placements\tverdict'];
  for (const row of rows) {
    const [scenario = '', variant = ''] = row.name.split(' ');
    const [first = '', ...others] = row.changes.map((change) => change.toFixed(6));
    lines.push([scenario, variant, row.a ?? '', row.b ?? '', first, others.join(','), row.verdict].join('\t'));
  }
  return `${lines.join('\n')}\n`;
}

/**
 * What valgrind says its version is, or nothing where it is not installed; one that is, and cannot run, is an error:
 * a check that took it for absent would be passed over in silence.
 */
export function valgrindVersion(command = 'valgrind'): string | undefined {
  const { error, status, stdout, stderr } = spawnSync(command, ['--version'], { encoding: 'utf8' });
  if (error !== undefined && 'code' in error && error.code === 'ENOENT') {
    return undefined;
  }
  if (status !== 0) {
    throw new Error(`valgrind is installed and cannot run: ${error?.message ?? stderr.trim()}`);
  }
  return stdout.trim();
}
