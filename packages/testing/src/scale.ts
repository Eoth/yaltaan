// Judges how the time of a piece of work grows with its size, by a clock: the only judge of a cost no counter sees (a
// list copied, a text scanned again), and one a loaded machine disturbs. Two sizes of the same work are compared by
// the fastest run of each. What makes the verdict hold under load:
// - the two sizes run by turns, so that a disturbance as long as several runs slows both. Each size timed in a block of
//   its own read 8 to 13 for a ratio of 2 to 5, on a shared machine and on the runners of the CI;
// - the machine code of a function changes while it runs: by turns, both sizes are timed on the same one;
// - a run too short for a clock is repeated, as many times for both sizes;
// - the turns go on until the ratio stays under the limit: a disturbance ends, a cost does not.
// The limit is `midway` between the ratio expected and the one refused, as far from both as it can be.
//
// Not seen: a cost that grows by less than the square root of the ratio of the sizes, such as `n log n` for `n`.
import assert from 'node:assert/strict';

const WARM = 2;
/**
 * The turns in a row under the limit that make a verdict: under it once, the large size alone may have had a run
 * nothing disturbed. Of 200,000 quadratic costs drawn on the simulated machine of the tests, one turn after eight let
 * 1,158 through, eight in a row 100, fifteen 2; no rule refused a linear one.
 */
const TURNS_UNDER = 15;
const MOST_TURNS = 60;
/** The least a timed run lasts, in nanoseconds. */
const LEAST_TIME = 200_000;
/** Over the limit by as much, no load explains it: work that explodes is not run sixty times. */
const HOPELESS = 8;

/** As far from `expected` as from `refused`, two ratios of times: `midway(8, 64)`, linear against quadratic. */
export function midway(expected: number, refused: number): number {
  return Math.sqrt(expected * refused);
}

/**
 * How many times as long the large size takes, by the fastest run of each: `time` gives the time of one run. Under
 * `limit` once it stayed there; over it once no turn is left, or when nothing explains it.
 */
export function ratioOf(time: (size: 'small' | 'large') => number, limit: number): number {
  const fastest = { small: Number.POSITIVE_INFINITY, large: Number.POSITIVE_INFINITY };
  let ratio = Number.POSITIVE_INFINITY;
  let under = 0;
  for (let turn = 1; turn <= MOST_TURNS && under < TURNS_UNDER; turn += 1) {
    // Each size goes first every other turn: neither always runs on the caches the other leaves.
    for (const size of turn % 2 === 0 ? (['large', 'small'] as const) : (['small', 'large'] as const)) {
      fastest[size] = Math.min(fastest[size], time(size));
    }
    ratio = fastest.large / fastest.small;
    under = ratio < limit ? under + 1 : 0;
    if (turn >= HOPELESS && ratio > limit * HOPELESS) {
      break;
    }
  }
  return ratio;
}

/**
 * Throws when `large` takes `limit` times as long as `small` or more: the same work at two sizes, each a function that
 * can run any number of times, what it needs built beforehand.
 */
export function assertScales(what: string, small: () => unknown, large: () => unknown, limit: number): void {
  const timed = (run: () => unknown, repeats: number): number => {
    const started = process.hrtime.bigint();
    for (let repeat = 0; repeat < repeats; repeat += 1) {
      run();
    }
    return Number(process.hrtime.bigint() - started);
  };
  let once = Number.POSITIVE_INFINITY;
  for (let warm = 0; warm < WARM; warm += 1) {
    once = Math.min(once, timed(small, 1));
    large();
  }
  const repeats = Math.ceil(LEAST_TIME / Math.max(once, 1));
  const ratio = ratioOf((size) => timed(size === 'small' ? small : large, repeats), limit);
  assert.ok(ratio < limit, `${what}: ${ratio.toFixed(1)} times as long, ${limit.toFixed(1)} or more`);
}
