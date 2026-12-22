// The judge of what a law met, against the binomial law added up another way, then on laws drawn with a known share.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fewestOf } from './coverage.ts';
import { assertCovers, fc } from './index.ts';

/** The chance of each number of programs that show a case, one program added at a time: no logarithm, no factorial. */
function spread(chances: readonly number[]): number[] {
  let spreadSoFar = [1];
  for (const chance of chances) {
    spreadSoFar = Array.from(
      { length: spreadSoFar.length + 1 },
      (_, shown) => (spreadSoFar[shown] ?? 0) * (1 - chance) + (spreadSoFar[shown - 1] ?? 0) * chance,
    );
  }
  return spreadSoFar;
}

const under = (chances: readonly number[], bound: number): number =>
  spread(chances)
    .slice(0, bound)
    .reduce((sum, chance) => sum + chance, 0);

const share = fc.integer({ min: 1, max: 99 }).map((hundredths) => hundredths / 100);

test('the bound is the highest a draw goes under once in ten million at most', () => {
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 400 }), share, (runs, chance) => {
      const alike = Array.from({ length: runs }, () => chance);
      const fewest = fewestOf(runs, chance);
      assert.ok(under(alike, fewest) <= 1.000001e-7);
      assert.ok(fewest === runs || under(alike, fewest + 1) > 0.999999e-7);
    }),
  );
  assert.equal(fewestOf(200, 1), 200);
});

test('programs that differ go under the bound of their mean share no more often than programs alike', () => {
  fc.assert(
    fc.property(fc.array(share, { minLength: 50, maxLength: 200, size: 'max' }), (chances) => {
      const mean = chances.reduce((sum, chance) => sum + chance, 0) / chances.length;
      assert.ok(under(chances, fewestOf(chances.length, mean)) <= 1.000001e-7);
    }),
  );
});

test('a case no program shows any more is told, and so is a law too short to tell', () => {
  assertCovers('moves', 200, 60, 0.28);
  assert.throws(() => assertCovers('moves', 200, 0, 0.28), /moves: shown by 0 programs of 200, \d+ at least expected/);
  assert.throws(() => assertCovers('moves', 200, fewestOf(200, 0.28) - 1, 0.28), /moves: shown by/);
  assertCovers('moves', 200, fewestOf(200, 0.28), 0.28);
  assert.throws(() => assertCovers('moves', 20, 20, 0.28), /20 programs do not tell a share of 0\.28 from none/);
  for (const wrong of [0, -1, 1.1, Number.NaN]) {
    assert.throws(() => assertCovers('moves', 200, 200, wrong), /a share is over 0/);
  }
});
