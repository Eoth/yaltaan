// clamp, inRange and round against their es-toolkit equivalents, on numbers drawn among the ones that tell them
// apart: the zeros, NaN, the infinities, bounds that cross or meet, decimals on a tie, and digit counts that are not
// integers. es-toolkit takes its bounds by position: `clamp(x, max)` or `clamp(x, min, max)`, `inRange(x, max)` for
// [0, max) or `inRange(x, min, max)` for [min, max), so that ours is called with the same range, `exclusive: 'max'`
// for inRange; its round is ours in the `halfCeil` mode of `Math.round`.
// Blind spots: es-toolkit has no other rounding mode, nor approxEqual, parseNumber or the bigint conversions: their
// judges are Intl.NumberFormat, Number and exact arithmetic, in the laws of the other test files.
import { clamp as theirClamp, inRange as theirInRange, round as theirRound } from 'es-toolkit';

import { createJudge, fc, type Difference } from '@yaltaan/testing';

import { clamp, inRange, round } from './index.ts';

const judge = createJudge(new URL('./index.ts', import.meta.url), 'es-toolkit');

type Call = readonly [value: number, first: number, second: number | undefined];

const values = fc.constantFrom(-2, -1, -0, 0, 0.5, 1, 2, Number.NaN, Number.POSITIVE_INFINITY, -Infinity);
const bounds = fc.constantFrom(-1, -0, 0, 1, 2, Number.NaN, Number.POSITIVE_INFINITY, -Infinity);
const calls: fc.Arbitrary<Call> = fc.tuple(
  fc.oneof(values, fc.double()),
  bounds,
  fc.option(bounds, { nil: undefined, freq: 3 }),
);

const nanBound: Difference<Call> = {
  text: 'a `NaN` bound is a RangeError; es-toolkit compares with it',
  applies: ([, first, second]) => Number.isNaN(first) || (second !== undefined && Number.isNaN(second)),
};

judge.compare('clamp', {
  input: calls,
  ours: ([value, first, second]) => clamp(value, second === undefined ? { max: first } : { min: first, max: second }),
  theirs: ([value, first, second]) =>
    second === undefined ? theirClamp(value, first) : theirClamp(value, first, second),
  differences: [
    nanBound,
    {
      text: 'a `min` above `max` is a RangeError; es-toolkit returns `max`',
      applies: ([, first, second]) => second !== undefined && first > second,
    },
    {
      text:
        'a value within the bounds comes back as it is, so a zero keeps its sign; es-toolkit returns the zero ' +
        '`Math.min` or `Math.max` chooses',
      // Math.min and Math.max choose between two zeros by their sign, ours by their order alone.
      applies: (call) => call.filter((each) => each === 0).length >= 2,
    },
  ],
});

// inRange's range as es-toolkit reads it: [0, first) with one bound, [first, second) with two.
const rangeOf = ([, first, second]: Call): [min: number, max: number] =>
  second === undefined ? [0, first] : [first, second];

judge.compare('inRange', {
  input: calls,
  ours: (call) => {
    const [min, max] = rangeOf(call);
    return inRange(call[0], { min, max, exclusive: 'max' });
  },
  theirs: ([value, first, second]) =>
    second === undefined ? theirInRange(value, first) : theirInRange(value, first, second),
  differences: [
    nanBound,
    {
      text: 'a `min` equal to `max` with a bound excluded is an empty range, so false; es-toolkit throws an `Error`',
      applies: (call) => rangeOf(call)[0] === rangeOf(call)[1],
    },
    {
      text: 'a `min` above `max` is a RangeError; es-toolkit throws an `Error`',
      applies: (call) => rangeOf(call)[0] > rangeOf(call)[1],
    },
  ],
});

// Decimals as a person writes them, half of them a tie of one more digit than a rounding keeps, beside any number.
const units = fc.oneof(fc.integer({ min: -99_999, max: 99_999 }), fc.maxSafeInteger());
const decimals = fc.oneof(
  { arbitrary: fc.double(), weight: 1 },
  {
    arbitrary: fc
      .tuple(units, fc.constantFrom('', '5'), fc.integer({ min: 0, max: 8 }))
      .map(([whole, tie, places]) => Number(`${whole}${tie}e-${places}`)),
    weight: 4,
  },
);

judge.compare('round', {
  input: fc.tuple(
    decimals,
    fc.oneof(
      { arbitrary: fc.integer({ min: -2, max: 6 }), weight: 9 },
      { arbitrary: fc.constantFrom(0.5, -1.5), weight: 1 },
    ),
  ),
  ours: ([value, digits]) => round(value, { digits, mode: 'halfCeil' }),
  theirs: ([value, digits]) => theirRound(value, digits),
  differences: [
    {
      text: '`digits` that is not an integer is a RangeError; es-toolkit throws an `Error`',
      applies: ([, digits]) => !Number.isInteger(digits),
    },
    {
      text:
        'the shortest decimal is rounded whatever its size; es-toolkit counts in floating point, and may miss the ' +
        'last digit of a number of some 15 (35395811412623.7 to 35395811412623.71)',
      applies: ([value, digits]) => Math.abs(value) * 10 ** Math.max(digits, 0) > 2 ** 48,
    },
  ],
});
