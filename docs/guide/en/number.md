# Numbers: read strictly, bound, compare, round, convert

`import { parseNumber, clamp, inRange, approxEqual, round, bigIntToNumber, numberToBigInt } from '@yaltaan/core/number';`

## The problem

`parseFloat('12abc')` gives 12, `Number('')` gives 0 and `Number(' 12 ')` gives 12: a form field that holds a typo becomes a number in silence. `Number('9007199254740993')` gives 9007199254740992, an identifier quietly changed. A French user who types `1,5` in an English form gets 15 from code that drops the group separators. `Math.round(1.005 * 100) / 100` gives 1, because `1.005 * 100` is 100.49999999999999. And `Number(2n ** 53n + 1n)` rounds a `bigint` without a word.

```mermaid
flowchart LR
  text["Text from a user or a file"] -->|"parseNumber"| result{"Result"}
  result -->|"ok"| value["The number written"]
  result -->|"issue"| why["syntax, too_long, out_of_range, inexact: where and why"]
```

## Reading a number

```ts
import { parseNumber } from '@yaltaan/core/number';

parseNumber('-1234.5'); // → { ok: true, value: -1234.5 }
parseNumber('12abc'); // → { ok: false, error: { code: 'number.syntax', path: [], params: { index: 2 } } }
parseNumber(''); // → { ok: false, error: { code: 'number.syntax', path: [], params: { index: 0 } } }
parseNumber('1 234,5', { decimal: ',', grouping: ' ' }); // → { ok: true, value: 1234.5 }
parseNumber('1,5', { grouping: ',' }).ok; // → false
parseNumber('9007199254740993'); // → { ok: false, error: { code: 'number.inexact', path: [], params: { digits: 16 } } }
```

The text is read whole: no whitespace, no `+`, no `0x`, no `Infinity`, digits on both sides of the decimal separator. Separators are explicit: `'.'` for the decimal by default and no group separator, so `1,5` is never read as 15 by accident. With a group separator, groups are of three digits from the decimal separator, the first not starting with 0, or there are none: `0,123` is a decimal of another locale, never 123. A text that says more than a number holds is refused: too large, too small, or more significant digits than are kept. A sign may be `-` or `−`. Set `exponent: false` for a field where `1e3` would be a typo. Every `NumberIssue` has the empty path (`readonly []`), so keep the field name separately.

The `index` of `number.syntax` is the first code unit that no number has there: what stands before it can still become a number, and a text that only stops too soon, `1e` or an empty one, gives its length.

To read what a locale writes, ask `Intl.NumberFormat` how it writes: its separators, the size of its groups and its numerals.

```ts
import { parseNumber, type ParseNumberOptions } from '@yaltaan/core/number';

function writtenIn(locale: string): ParseNumberOptions {
  const parts = new Intl.NumberFormat(locale).formatToParts(1234567890.5);
  const part = (type: string): string | undefined => parts.find((each) => each.type === type)?.value;
  const groups = parts.filter((each) => each.type === 'integer').map((each) => [...each.value]);
  const digits = groups.flat();
  const grouping = part('group');
  const groupSizes = [groups.at(-1)?.length ?? 3, groups.at(-2)?.length ?? 3] as const;
  return {
    decimal: part('decimal') ?? '.',
    ...(grouping === undefined ? {} : { grouping, groupSizes }),
    // The integer is written from 1 to 9, then 0.
    numerals: [...digits.slice(-1), ...digits.slice(0, -1)].join(''),
  };
}

parseNumber('1\u202F234,5', writtenIn('fr-FR')); // → { ok: true, value: 1234.5 }
parseNumber('12,34,567.5', writtenIn('hi-IN')); // → { ok: true, value: 1234567.5 }
parseNumber('123,456', writtenIn('hi-IN')).ok; // → false
parseNumber('١٬٢٣٤٫٥', writtenIn('ar-EG')); // → { ok: true, value: 1234.5 }
```

- `groupSizes` holds the size of the last group, then that of the others: `[3, 2]` in India.
- `numerals` replaces the digits `0` to `9`: with those of Arabic, `1234` is refused. A field where users type either is read twice, first with the numerals of the locale, then without.
- A minus sign is read between the invisible marks that Arabic, Hebrew or Persian write around it.
- Each character has one role: an option that gives a second one to a digit, a separator, a sign, the `e` of an exponent or one of these marks is a `RangeError`.

French writes its groups with a narrow no-break space (U+202F); a user may type an ordinary space: replace it before reading if the field allows both. Every finite number written by `String(x)` (which writes both zeros as `0`), or by `Intl.NumberFormat` with `maximumSignificantDigits: 17`, whatever the locale and its numerals, reads back to the same number, but in one language: with Arabic numerals (`az-u-nu-arab`, `az-u-nu-arabext`), the locale data of the engines hold words of Azerbaijani, `standart onluq kəsr`, in the place of the pattern of a number, and `Intl.NumberFormat` writes them before the digits. That text is refused.

## Bounds

```ts
import { clamp, inRange } from '@yaltaan/core/number';

clamp(12, { min: 0, max: 10 }); // → 10
clamp(-3, { min: 0 }); // → 0
inRange(10, { min: 0, max: 10 }); // → true
inRange(10, { min: 0, max: 10, exclusive: 'max' }); // → false
```

Bounds are named, each optional, and the range is closed unless `exclusive` says `'min'`, `'max'` or `'both'`. A bound that is `NaN`, or a `min` above `max`, is an error of the calling code: a `RangeError`.

## Nearly equal

```ts
import { approxEqual } from '@yaltaan/core/number';

0.1 + 0.2 === 0.3; // → false
approxEqual(0.1 + 0.2, 0.3, { relative: 1e-9 }); // → true
approxEqual(1e-12, 0, { relative: 1e-9 }); // → false
approxEqual(1e-12, 0, { relative: 1e-9, absolute: 1e-9 }); // → true
```

There is no default tolerance: one that fits numbers near 1 is wrong near 0 or near a billion. A relative tolerance is a fraction, from 0 to 1, of the larger absolute value; near zero, add an absolute one.

## Rounding

```ts
import { round } from '@yaltaan/core/number';

round(1.005, { digits: 2, mode: 'halfExpand' }); // → 1.01
round(2.345, { digits: 2, mode: 'halfEven' }); // → 2.34
round(-2.5, { mode: 'halfCeil' }); // → -2
round(1234, { digits: -2, mode: 'floor' }); // → 1200
```

`round` rounds the decimal that `String` writes, the one a person reads, as `Intl.NumberFormat` rounds it: `1.005` is 1.01, where `toFixed` gives `'1.00'`. The mode is always given, under the names of `Intl.NumberFormat`: `ceil`, `floor`, `expand` (away from zero), `trunc` (toward zero), and `halfCeil`, `halfFloor`, `halfExpand`, `halfTrunc`, `halfEven` for the nearest, a tie going up, down, away from zero, toward zero or to the even digit. The result is the nearest number to the rounded decimal: for money, compute in integers of cents or with a decimal library.

## Between `number` and `bigint`

```ts
import { bigIntToNumber, numberToBigInt } from '@yaltaan/core/number';

bigIntToNumber(2n ** 60n); // → { ok: true, value: 1152921504606846976 }
bigIntToNumber(2n ** 53n + 1n).ok; // → false
numberToBigInt(2 ** 60); // → { ok: true, value: 1152921504606846976n }
numberToBigInt(1.5); // → { ok: false, error: { code: 'number.not_integer', path: [] } }
```

Each conversion is exact or says why not: a `bigint` between two numbers is `number.inexact`, one beyond them `number.out_of_range`, and a fraction, `NaN` or an infinity has no `bigint`.

## Good to know

- `parseNumber` reads at most 1,000 code units by default (`maxLength`), each of them once: its time is linear in the length, whatever the text and the limit.
- `-0` reads as `-0`, and `round` keeps the sign of a value rounded to zero: `round(-0.4, { mode: 'halfExpand' })` is `-0`.
- Each comparison reads each option once. A missing bound lets the infinity on that side in even with `exclusive: 'both'`. An explicit infinite bound can exclude it.
- `round` defaults to zero fractional digits. An unsafe digit count or a rounded result outside the finite range throws a `RangeError`.

## What it does not do

- `parseNumber` never guesses the locale. Decide whether `1,234` means a decimal or a grouped integer before reading it. Strip a unit or currency symbol only after checking it. Parenthesized negatives, trailing signs and mixed numeral systems are rejected.
- A successful read does not guarantee exact decimal arithmetic. Use integer minor units or a decimal library for a ledger. Keep an identifier as text if leading zeros matter.
- `approxEqual` cannot group values into equivalence classes. With an absolute tolerance of 1, 0 is close to 1 and 1 to 2, yet 0 is too far from 2.
