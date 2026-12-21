// The judge of the growth of a time, on a simulated machine, where the true ratio is known, then on real work of a
// known cost. The simulated clock disturbs the runs as machines were seen to: a load that slows a stretch of runs, up
// to ten times, and a run now and then faster than the others.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assertScales, fc, midway } from './index.ts';
import { ratioOf } from './scale.ts';

const TIMES = 8;

/** The machine: its runs in stretches, slowed every other one, and how each run differs from the next. */
const machine = fc.noBias(
  fc.record({
    stretches: fc.array(fc.tuple(fc.integer({ min: 1, max: 12 }), fc.double({ min: 1, max: 10, noNaN: true })), {
      minLength: 40,
      maxLength: 60,
      size: 'max',
    }),
    runs: fc.array(fc.double({ min: 0.7, max: 1.5, noNaN: true }), { minLength: 120, maxLength: 120 }),
    loaded: fc.boolean(),
  }),
);
type Machine = typeof machine extends fc.Arbitrary<infer T> ? T : never;

/** The time of each run on `machine` when the large size takes `ratio` times as long. */
function clockOf({ stretches, runs, loaded }: Machine, ratio: number): (size: 'small' | 'large') => number {
  const slowed = stretches.flatMap(([length, slower], index) =>
    Array.from({ length }, () => ((index % 2 === 0) === loaded ? slower : 1)),
  );
  let run = 0;
  return (size) => {
    const time = (size === 'small' ? 1 : ratio) * slowed[run % slowed.length]! * runs[run % runs.length]!;
    run += 1;
    return time;
  };
}

for (const [expected, refused] of [
  [TIMES, TIMES ** 2],
  [1, TIMES],
  [1, 16],
] as const) {
  test(`on a loaded machine, a cost ${expected} times as long passes and one ${refused} times does not`, () => {
    const limit = midway(expected, refused);
    const machines = fc.sample(machine, 1000);
    const refusals = machines.filter((each) => ratioOf(clockOf(each, expected), limit) >= limit);
    assert.equal(refusals.length, 0, 'a cost as expected is never refused');
    const passes = machines.filter((each) => ratioOf(clockOf(each, refused), limit) < limit);
    // One in 100,000 has no small run undisturbed when a large one was.
    assert.ok(passes.length <= 1, `${passes.length} costs of 1,000 let through`);
  });
}

test('on real work, nested loops over the size are refused, and one loop is not, however short', () => {
  let sink = 0;
  const loop = (n: number) => (): void => {
    for (let index = 0; index < n; index += 1) {
      sink = (sink + index) % 1_000_003;
    }
  };
  assertScales('one loop', loop(500), loop(4000), midway(TIMES, TIMES ** 2));
  assert.throws(
    () => assertScales('two loops', loop(100 ** 2), loop(800 ** 2), midway(TIMES, TIMES ** 2)),
    /two loops: \d+\.\d times as long, 22\.6 or more/,
  );
});

test('a cost far over the limit is told at once, not after every turn', () => {
  let runs = 0;
  const ratio = ratioOf((size) => {
    runs += 1;
    return size === 'small' ? 1 : 2 ** 16;
  }, 8);
  assert.equal(ratio, 2 ** 16);
  assert.equal(runs, 16);
});
