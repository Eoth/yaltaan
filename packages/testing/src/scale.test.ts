// The judge of the growth of a time, on a simulated machine, where the true ratio is known, then on real work of a
// known cost. The simulated clock disturbs the runs as machines were seen to: a load that slows a stretch of runs, up
// to ten times, and a run now and then faster than the others.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assertScales, fc } from './index.ts';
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

for (const growth of [
  { expected: TIMES, refused: TIMES ** 2 },
  { expected: 1, refused: TIMES },
  { expected: 1, refused: 16 },
]) {
  const { expected, refused } = growth;
  test(`on a loaded machine, a cost ${expected} times as long passes and one ${refused} times does not`, () => {
    const machines = fc.sample(machine, 1000);
    const passes = (ratio: number): number =>
      machines.filter((each) => ratioOf(clockOf(each, ratio), growth).within).length;
    assert.equal(passes(expected), machines.length, 'a cost as expected is never refused');
    // One in 100,000 has no small run undisturbed when a large one was.
    assert.ok(passes(refused) <= 1, 'the cost refused never passes');
    // Work not done costs the same at both sizes, which is refused when it was to grow.
    assert.equal(passes(1) > 1, expected === 1, 'work that does not grow');
  });
}

test('on real work, nested loops over the size are refused, and one loop is not, however short', () => {
  const linear = { expected: TIMES, refused: TIMES ** 2 };
  let sink = 0;
  const loop = (n: number) => (): void => {
    for (let index = 0; index < n; index += 1) {
      sink = (sink + index) % 1_000_003;
    }
  };
  assertScales('one loop', loop(500), loop(4000), linear);
  assert.throws(
    () => assertScales('two loops', loop(100 ** 2), loop(800 ** 2), linear),
    /two loops: \d+\.\d times as long, not from 2\.8 to 22\.6/,
  );
  // A large size refused at once, or cut by a limit: the same time as the small one, and nothing judged.
  assert.throws(() => assertScales('no loop', loop(500), loop(500), linear), /no loop: [01]\.\d times as long/);
});

// The main thread of a page may not wait.
const WAITS = { skip: 'document' in globalThis && 'document here' };

test('the time a run is held off its processor is not counted, whichever size it falls on', WAITS, () => {
  const held = new Int32Array(new SharedArrayBuffer(4));
  let sink = 0;
  const work = (): void => {
    for (let index = 0; index < 1_000_000; index += 1) {
      sink = (sink + index) % 1_000_003;
    }
  };
  // As a processor shared with other programs does to a run longer than its turn, every time.
  const interrupted = (): void => {
    work();
    Atomics.wait(held, 0, 0, 30);
  };
  assertScales('the same work, interrupted', work, interrupted, { expected: 1, refused: TIMES });
});

test('a cost far over the limit is told at once, not after every turn', () => {
  let runs = 0;
  const growth = { expected: 1, refused: 64 };
  const told = ratioOf((size) => {
    runs += 1;
    return size === 'small' ? 1 : 2 ** 16;
  }, growth);
  assert.deepEqual(told, { ratio: 2 ** 16, within: false });
  assert.equal(runs, 16);
});

test('a ratio within its bounds on the last turn only is refused: it did not stay there', () => {
  let larges = 0;
  const told = ratioOf((size) => (size === 'small' ? 1 : (larges += 1) < 60 ? 64 : 16), { expected: 8, refused: 64 });
  assert.deepEqual(told, { ratio: 16, within: false });
});
