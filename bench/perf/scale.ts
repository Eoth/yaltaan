// What a scale scenario of bench/perf/scales/ exports, and the inputs they build. A scenario is the work of one export
// at a size given: scripts/check-scales.ts counts its instructions at n, 2n and 4n, and judges how they grow by what
// the `@complexity` tag of the export says.
import { seededRandom } from './scenario.ts';

/** A call that needs something done before each time, which is not counted: undoing what the last one did. */
export interface Prepared {
  readonly before: () => unknown;
  readonly call: () => unknown;
}

/**
 * The work at one size: builds its input (never counted), then returns what is counted, one call of the function the
 * work is named after.
 */
export type WorkAt = (size: number) => (() => unknown) | Prepared;

/** A work that asks for another smallest size than the usual one, or for another number of calls. */
export interface SizedWork {
  /** The smallest of the three sizes, 128 unless given. */
  readonly from?: number;
  /** The calls a count adds up, 10 unless given: fewer for a call of millions of instructions. */
  readonly calls?: number;
  readonly at: WorkAt;
}

/**
 * A work on a record as wide as the size. V8 changes how it holds the fields of a record past 128, then past 1,020 of
 * them, and each field costs up to three times as much from there on; below, it copies the fields it holds each time a
 * few more are written. The three sizes stay past both.
 */
export const onRecord = (at: WorkAt): SizedWork => ({ from: 1100, calls: 1, at });

/** A work whose every step costs thousands of instructions. */
export const heavy = (at: WorkAt): SizedWork => ({ calls: 1, at });

/**
 * The works of one subpath, the default export of each file of `bench/perf/scales/`, one for each size of each
 * expression a `@complexity` tag states: `parsePath: n of O(n)`, `Graph.derived: d of O(d)` for a member of a type.
 * Only the size named grows, the others of the expression stay as they are. Two sizes that are added,
 * `differenceBy: n, m of O(n + m)`, have a third work where both grow.
 */
export interface Scales {
  readonly specifier: string;
  readonly works: Readonly<Record<string, WorkAt | SizedWork>>;
}

export function names(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `key${index}`);
}

export function record<T>(count: number, value: T): Record<string, T> {
  return Object.fromEntries(names(count).map((name) => [name, value]));
}

/** `leaf` under `depth` records, one in the other, each under its own name of `names(depth)`. */
export function nested(depth: number, leaf: unknown): unknown {
  return names(depth).reduceRight((inner: unknown, name) => ({ [name]: inner }), leaf);
}

/** `count` numbers in no order, the same at every run. */
export function shuffled(count: number): number[] {
  const random = seededRandom(count);
  return Array.from({ length: count }, random);
}
