// Judges how the time of a piece of work grows with its size, by the time its processor spent on it: the only judge of
// a cost no counter sees (a list copied, a text scanned again), and one a loaded machine disturbs. Two sizes of the
// same work are compared by the fastest run of each. What makes the verdict hold under load:
// - the time is the one the process ran, not the one that went by. On a processor shared by several programs, a run
//   longer than the turn each is given is interrupted every time, a shorter one now and then: by a clock on the wall,
//   the ratio of 9 of a text eight times as long read 50 to 75 on a processor shared by seven, however many the runs;
// - the two sizes run by turns, so that a disturbance as long as several runs slows both. Each size timed in a block of
//   its own read 8 to 13 for a ratio of 2 to 5, on a shared machine and on the runners of the CI;
// - the machine code of a function changes while it runs: by turns, both sizes are timed on the same one;
// - a run too short for the counter is repeated, as many times for both sizes;
// - the turns go on until the ratio stays within its bounds: a disturbance ends, a cost does not.
// The bounds are midway between the cost expected and the one refused, and midway between no growth and the cost
// expected: a large size that costs no more than the small one was not read, refused at once or cut by a limit, and
// the test would judge nothing.
//
// Not seen: a cost that grows by less than the square root of the ratio of the sizes, such as `n log n` for `n`; one
// the sizes are too small to show, beside a larger linear one; time spent waiting, on a timer or a file.
import assert from 'node:assert/strict';

const WARM = 2;
/**
 * The turns in a row within the bounds that make a verdict: once, the large size alone may have had a run nothing
 * disturbed. Of 200,000 quadratic costs drawn on the simulated machine of the tests, one turn after eight let 1,158
 * through, eight in a row 100, fifteen 2; no rule refused a linear one.
 */
const TURNS_WITHIN = 15;
const MOST_TURNS = 60;
/** The least a timed run lasts, in microseconds, the unit of the counter. */
const LEAST_TIME = 200;
/** Over the limit by as much, no load explains it: work that explodes is not run sixty times. */
const HOPELESS = 8;

/** How many times as long the large size takes: as `expected` of the work, and with the defect the test `refused`. */
export interface Growth {
  readonly expected: number;
  readonly refused: number;
}

/** The ratios of times taken for the one `expected`, each bound as far from it as from what it refuses. */
export function boundsOf({ expected, refused }: Growth): { readonly least: number; readonly most: number } {
  // Work that is to cost the same at any size may cost less: nothing to refuse there.
  return { least: expected === 1 ? 0 : Math.sqrt(expected), most: Math.sqrt(expected * refused) };
}

/**
 * How many times as long the large size takes, by the fastest run of each, and whether it stayed within the bounds of
 * `growth` before no turn was left: `time` gives the time of one run.
 */
export function ratioOf(
  time: (size: 'small' | 'large') => number,
  growth: Growth,
): { readonly ratio: number; readonly within: boolean } {
  const { least, most } = boundsOf(growth);
  const fastest = { small: Number.POSITIVE_INFINITY, large: Number.POSITIVE_INFINITY };
  let ratio = Number.POSITIVE_INFINITY;
  let within = 0;
  for (let turn = 1; turn <= MOST_TURNS && within < TURNS_WITHIN; turn += 1) {
    // Each size goes first every other turn: neither always runs on the caches the other leaves.
    for (const size of turn % 2 === 0 ? (['large', 'small'] as const) : (['small', 'large'] as const)) {
      fastest[size] = Math.min(fastest[size], time(size));
    }
    ratio = fastest.large / fastest.small;
    within = ratio >= least && ratio < most ? within + 1 : 0;
    if (turn >= HOPELESS && ratio > most * HOPELESS) {
      break;
    }
  }
  return { ratio, within: within >= TURNS_WITHIN };
}

/**
 * Throws when the time of `large` against the one of `small` is not as `growth` says: the same work at two sizes, each
 * a function that can run any number of times, what it needs built beforehand.
 */
export function assertScales(what: string, small: () => unknown, large: () => unknown, growth: Growth): void {
  const timed = (run: () => unknown, repeats: number): number => {
    const started = process.cpuUsage();
    for (let repeat = 0; repeat < repeats; repeat += 1) {
      run();
    }
    const { user, system } = process.cpuUsage(started);
    return user + system;
  };
  for (let warm = 0; warm < WARM; warm += 1) {
    small();
    large();
  }
  let repeats = 1;
  while (timed(small, repeats) < LEAST_TIME) {
    repeats *= 2;
  }
  const { ratio, within } = ratioOf((size) => timed(size === 'small' ? small : large, repeats), growth);
  const { least, most } = boundsOf(growth);
  assert.ok(within, `${what}: ${ratio.toFixed(1)} times as long, not from ${least.toFixed(1)} to ${most.toFixed(1)}`);
}
