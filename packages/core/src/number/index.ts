// Numbers, ARCHITECTURE.md §7.4 and ADR 0026: a strict reading of number text, bounds, a comparison within explicit
// tolerances, rounding by the named modes of Intl.NumberFormat, and conversions between `number` and `bigint`. No
// conversion loses precision without saying so: a text that says more than the number read keeps, a `bigint` between
// two numbers and a fraction asked to become a `bigint` are issues, never a silent rounding.
//
// Text grammar of parseNumber, `decimal` and `grouping` being the separators of the options:
//   number   = [sign] integer [decimal digits] [exponent]
//   sign     = [mark] ("-" | "−") [mark], "−" being U+2212 and mark U+061C, U+200E or U+200F, which right-to-left
//              locales write around it
//   integer  = digits | first *(grouping group) grouping last, when `grouping` is given; `last` has as many digits as
//              the first of `groupSizes`, `group` as the second, and `first` from one to as many, not starting with 0
//   exponent = ("e" | "E") ["+" | "-"] digits, unless `exponent: false`
//   digits   = 1*digit, one of the ten of `numerals`
// One loop reads the text after its sign: each turn takes one code unit or two, and none is read again; the digits that
// a number must keep are counted on the way. What the loop wrote is then cut once at its exponent and once at its
// decimal separator, and 767 digits at most are compared exactly: the time is linear in the length.
//
// `round` rounds the shortest decimal of a number, the one `String` and `toExponential()` write, then reads back the
// nearest number: the decimal a person reads is the one rounded, as Intl.NumberFormat rounds it, never the binary
// value that `toFixed` rounds.
//
// Differences from es-toolkit 1.53.2, each checked on generated inputs by the judge of the tests:
//   - clamp, inRange: a `NaN` bound is a RangeError; es-toolkit compares with it
//   - clamp: a `min` above `max` is a RangeError; es-toolkit returns `max`
//   - clamp: a value within the bounds comes back as it is, so a zero keeps its sign; es-toolkit returns the zero
//     `Math.min` or `Math.max` chooses
//   - inRange: a `min` equal to `max` with a bound excluded is an empty range, so false; es-toolkit throws an
//     `Error`
//   - inRange: a `min` above `max` is a RangeError; es-toolkit throws an `Error`
//   - round: the shortest decimal is rounded, so 1.005 rounds to 1.01; es-toolkit rounds `x × 10^digits` in floating
//     point, then divides it, and each step may err (1.005 to 1, 1e21 to 999999999999999900000)
//   - round: `digits` that is not an integer is a RangeError; es-toolkit throws an `Error`
import { err, ok, type Result } from '../result/index.ts';

/**
 * Why a number could not be read or converted. The path is always empty.
 * - `number.syntax`: the text breaks the grammar at code unit `index`, the first one that no text of the grammar has
 *   there after those before it; the length of a text that stops too soon.
 * - `number.too_long`: the text is `length` code units long, over `maximum`.
 * - `number.out_of_range`: the value is beyond the largest finite number, or not zero and nearer to zero than the
 *   smallest.
 * - `number.inexact`: the value has `digits` significant digits, more than the nearest number keeps.
 * - `number.not_integer`: a `bigint` was asked of a fraction, `NaN` or an infinity.
 * @since 0.1
 * @stable
 */
export type NumberIssue =
  | { readonly code: 'number.syntax'; readonly path: readonly []; readonly params: { readonly index: number } }
  | {
      readonly code: 'number.too_long';
      readonly path: readonly [];
      readonly params: { readonly length: number; readonly maximum: number };
    }
  | { readonly code: 'number.out_of_range'; readonly path: readonly [] }
  | { readonly code: 'number.inexact'; readonly path: readonly []; readonly params: { readonly digits: number } }
  | { readonly code: 'number.not_integer'; readonly path: readonly [] };

/**
 * What `parseNumber` reads.
 * @since 0.1
 * @stable
 */
export interface ParseNumberOptions {
  /** The decimal separator, a character of one code unit; `'.'` by default. */
  readonly decimal?: string;
  /** The group separator of the integer part, like the decimal one; none by default, so that no group is read. */
  readonly grouping?: string;
  /** How many digits the last group holds, then each one before it: `[3, 2]` for `12,34,567`; `[3]` by default. */
  readonly groupSizes?: readonly [last: number, others?: number];
  /** The ten digits, from zero to nine, read in the place of `'0123456789'`: `'٠١٢٣٤٥٦٧٨٩'` for Arabic. */
  readonly numerals?: string;
  /** Whether an exponent (`1.5e-7`) is read; true by default, so that every text of `String(x)` is. */
  readonly exponent?: boolean;
  /** Most code units of the text; 1,000 by default. */
  readonly maxLength?: number;
}

/**
 * The bounds of `clamp`, each inclusive and optional.
 * @since 0.1
 * @stable
 */
export interface Bounds {
  readonly min?: number;
  readonly max?: number;
}

/**
 * The range of `inRange`: closed unless `exclusive` names the bounds it leaves out.
 * @since 0.1
 * @stable
 */
export interface Range extends Bounds {
  readonly exclusive?: 'min' | 'max' | 'both';
}

/**
 * The tolerances of `approxEqual`: an absolute difference, non-negative, a fraction of the larger magnitude, from 0
 * to 1, or both, the wider winning.
 * @since 0.1
 * @stable
 */
export type Tolerance =
  { readonly absolute: number; readonly relative?: number } | { readonly absolute?: number; readonly relative: number };

/**
 * A rounding mode, named as `Intl.NumberFormat`'s `roundingMode`: toward +∞ (`ceil`), −∞ (`floor`), away from zero
 * (`expand`) or toward it (`trunc`), or to the nearest with a tie broken one of those ways or to the even digit.
 * @since 0.1
 * @stable
 */
export type RoundingMode =
  'ceil' | 'floor' | 'expand' | 'trunc' | 'halfCeil' | 'halfFloor' | 'halfExpand' | 'halfTrunc' | 'halfEven';

/**
 * What `round` does.
 * @since 0.1
 * @stable
 */
export interface RoundOptions {
  /** Fractional digits kept, a safe integer; 0 by default, negative to round to tens, hundreds… */
  readonly digits?: number;
  readonly mode: RoundingMode;
}

const DEFAULT_MAX_LENGTH = 1000;
// Any decimal of at most 15 significant digits reads back from the nearest normal number (DBL_DIG).
const ALWAYS_EXACT_DIGITS = 15;
// The most digits `toExponential` writes.
const MOST_WRITTEN_DIGITS = 101;
// The most digits that the exact value of a number has: a decimal with more is a whole unit of its last digit away from
// each of them, at least.
const MOST_DIGITS = 767;
const SMALLEST_NORMAL = 2.2250738585072014e-308;
const ZERO = 48;
const GROUPS_OF_THREE: readonly [last: number, others?: number] = [3];
const NUMERALS = '0123456789';
// What right-to-left locales write around a sign, so that it stays beside its number.
const MARKS = '\u061C\u200E\u200F';
// What has a role in every text, or is half of a character: no option gives it another one.
const RESERVED = /[-\u2212+eE\u061C\u200E\u200F\uD800-\uDFFF]/u;
// Ten characters, all of one code unit or all of two, none of them twice.
const TEN_CHARACTERS = /^(?=[\0-\uFFFF]+$|[^\0-\uFFFF]+$)(?:(.)(?!.*\1)){10}$/su;
// The parts of a number after its sign, in their order: the reading never goes back to one.
const INTEGER = 0;
const GROUP = 1;
const FRACTION = 2;
const EXPONENT = 3;
const POWER = 4;
// A literal, not `BigInt(Number.MAX_SAFE_INTEGER)`: a bundler keeps a call at the top of a module, used or not.
const MAX_SAFE = 9_007_199_254_740_991n;
// An array, not a Set: a module of the library runs nothing when it loads.
const MODES: readonly string[] = [
  'ceil',
  'floor',
  'expand',
  'trunc',
  'halfCeil',
  'halfFloor',
  'halfExpand',
  'halfTrunc',
  'halfEven',
] satisfies readonly RoundingMode[];

function issue(code: 'number.out_of_range' | 'number.not_integer'): Result<never, NumberIssue> {
  return err({ code, path: [] });
}

function syntax(index: number): Result<never, NumberIssue> {
  return err({ code: 'number.syntax', path: [], params: { index } });
}

function inexact(digits: number): Result<never, NumberIssue> {
  return err({ code: 'number.inexact', path: [], params: { digits } });
}

function checkNumber(name: string, value: unknown): void {
  if (typeof value !== 'number') {
    throw new TypeError(`${name}: not a number`);
  }
}

// Refuses a separator, which `numerals` cannot hold, or the ten numerals.
function checkCharacters(name: string, value: string, numerals?: string): void {
  if (typeof value !== 'string') {
    throw new TypeError(`${name} must be a string, not ${typeof value}`);
  }
  const asked = numerals === undefined ? TEN_CHARACTERS.test(value) : value.length === 1 && !numerals.includes(value);
  if (!asked || RESERVED.test(value)) {
    throw new RangeError(
      `${name} must be ${numerals === undefined ? 'ten different characters of one length' : 'one code unit'}, ` +
        'with no other role in a number',
    );
  }
}

/**
 * Reads a number written as the grammar of this module says (`-1234.5`, `1.5e-7`, `1 234,5` with the separators of a
 * locale), or says why not. The text is untrusted: its length is bounded, a departure from the grammar is an issue at
 * the first code unit that no text of the grammar has there, and a text that says more than the number read keeps
 * (beyond the finite numbers, below the smallest, more significant digits than it holds: another decimal of as many
 * digits, nearer to the number, reads as it too) is refused, never rounded in silence. A number that the platform
 * writes at its shortest, `String(x)`, or at 17 significant digits or more, as `Intl.NumberFormat` can, reads back as
 * itself.
 * @pure
 * @sharing none
 * @complexity O(n) (n = length of the text)
 * @throws TypeError when `text`, a separator or `numerals` is not a string, or `exponent` is not a boolean
 * @throws RangeError when a separator is not a character of one code unit, or `numerals` not ten different characters
 *   of one length; when a character of the options has two roles, as a digit, a separator, a sign, an exponent mark
 *   or a mark of direction; when `groupSizes` is not an array of one or two positive integers; when `maxLength` is
 *   neither a non-negative integer nor Infinity
 * @since 0.1
 * @stable
 * @example parseNumber('1 234,5', { decimal: ',', grouping: ' ' }) // { ok: true, value: 1234.5 }
 */
export function parseNumber(text: string, options: ParseNumberOptions = {}): Result<number, NumberIssue> {
  if (typeof text !== 'string') {
    throw new TypeError(`parseNumber reads a string, not ${typeof text}`);
  }
  const { decimal = '.', grouping, groupSizes = GROUPS_OF_THREE, numerals = NUMERALS } = options;
  const { exponent = true, maxLength = DEFAULT_MAX_LENGTH } = options;
  const { isInteger } = Number;
  if (numerals !== NUMERALS) {
    checkCharacters('numerals', numerals);
  }
  checkCharacters('decimal', decimal, numerals);
  if (grouping !== undefined) {
    checkCharacters('grouping', grouping, numerals);
  }
  if (grouping === decimal) {
    throw new RangeError('decimal and grouping must differ');
  }
  // Each read once, by its index: a method that the array carries could answer something else than what it holds.
  const sizes = Array.isArray(groupSizes) ? groupSizes : [];
  const { length: levels } = sizes;
  const last = sizes[0]!;
  const others = levels === 1 ? last : sizes[1]!;
  if (levels > 2 || !(isInteger(last) && last > 0 && isInteger(others) && others > 0)) {
    throw new RangeError('groupSizes must be an array of one or two positive integers');
  }
  if (typeof exponent !== 'boolean') {
    throw new TypeError(`exponent must be a boolean, not ${typeof exponent}`);
  }
  if (!(isInteger(maxLength) && maxLength >= 0) && maxLength !== Infinity) {
    throw new RangeError(`maxLength must be a non-negative integer or Infinity, not ${String(maxLength)}`);
  }
  const { length } = text;
  if (length > maxLength) {
    return err({ code: 'number.too_long', path: [], params: { length, maximum: maxLength } });
  }
  const width = numerals.length / 10;
  let index = 0;
  if (MARKS.includes(text[0]!)) {
    index = 1;
  }
  const negative = '-\u2212'.includes(text[index]!);
  if (negative) {
    index += 1;
    if (MARKS.includes(text[index]!)) {
      index += 1;
    }
  } else if (index > 0) {
    return syntax(index);
  }
  // What `Number` reads, ASCII digits, no group and `.` for the decimal separator, up to `copied`; from there on, the
  // text is already so.
  let plain = '';
  let copied = index;
  let part = INTEGER;
  // The digits read since the part, or the group, started, and whether they can end there.
  let count = 0;
  let whole = false;
  // The digits before the exponent: since the first that is not zero, and up to the last that is not.
  let since = 0;
  let kept = 0;
  while (index < length) {
    const unit = text[index]!;
    const digit = digitAt(text, index, numerals);
    let written = '';
    let size = 1;
    if (digit >= 0 && !(part === GROUP && count === Math.max(last, others))) {
      if (digit > 9) {
        return syntax(index + 1);
      }
      // A first group that starts with 0 is a decimal written in another locale (`0,123`), never 123: it is as long as
      // no group can be.
      count += part === INTEGER && count === 0 && digit === 0 ? Infinity : 1;
      if (part < EXPONENT && since + digit > 0) {
        since += 1;
        kept = digit > 0 ? since : kept;
      }
      written = String(digit);
      size = width;
    } else if (unit === decimal && whole && part < FRACTION) {
      part = FRACTION;
      count = 0;
      written = '.';
    } else if (
      unit === grouping &&
      (part === INTEGER ? whole && count <= others : part === GROUP && count === others)
    ) {
      part = GROUP;
      count = 0;
    } else if (exponent && 'eE'.includes(unit) && whole && part < EXPONENT) {
      part = EXPONENT;
      count = 0;
      written = 'e';
    } else if ('+-'.includes(unit) && part === EXPONENT && count === 0) {
      part = POWER;
      written = unit;
    } else {
      return syntax(index);
    }
    if (written !== unit) {
      plain += text.slice(copied, index) + written;
      copied = index + size;
    }
    index += size;
    whole = part === GROUP ? count === last : count > 0;
  }
  if (!whole) {
    return syntax(index);
  }
  plain += text.slice(copied);
  const magnitude = Number(plain);
  if (magnitude === Infinity || (magnitude === 0 && kept > 0)) {
    return issue('number.out_of_range');
  }
  if (kept > ALWAYS_EXACT_DIGITS || (kept > 0 && magnitude < SMALLEST_NORMAL)) {
    if (kept > MOST_DIGITS) {
      return inexact(kept);
    }
    const [mantissa, power = ''] = plain.split('e') as [string, string?];
    const [integer, fraction = ''] = mantissa.split('.') as [string, string?];
    const digits = (integer + fraction).slice(-since).slice(0, kept);
    // The decimal of as many digits nearest to the number, which the text is in all but three cases: a text exactly
    // halfway between two decimals of its length, where `toExponential` takes the upper one, and more digits than it
    // writes, both for the exact comparison to decide; and a power of two, below which numbers are twice as close: its
    // nearest decimal of 16 digits may read as the one below. The text is then the only one of 16 that reads as it.
    const nearest = magnitude.toExponential(Math.min(kept, MOST_WRITTEN_DIGITS) - 1);
    if (
      !nearest.replace('.', '').startsWith(digits) &&
      Number(nearest) === magnitude &&
      !isWithinHalfUnit(magnitude, digits, Number(power) - fraction.length + since - kept)
    ) {
      return inexact(kept);
    }
  }
  return ok(negative ? -magnitude : magnitude);
}

// The digit, 0 to 9, that `numerals` has at `index` of the text; 10 where the text only has the first of the two code
// units of one; a negative number where no numeral starts.
function digitAt(text: string, index: number, numerals: string): number {
  if (numerals === NUMERALS) {
    const digit = text.charCodeAt(index) - ZERO;
    return digit <= 9 ? digit : -1;
  }
  const first = numerals.indexOf(text[index]!);
  if (numerals.length === 10) {
    return first;
  }
  if (first % 2 !== 0) {
    return -1;
  }
  const numeral = numerals.indexOf(text[index]! + text[index + 1]!);
  return numeral < 0 ? 10 : numeral / 2;
}

// Whether the decimal `digits` × 10^`exponent` lies within half a unit of its last digit from the exact value of
// `magnitude`, a positive finite number: with `magnitude` = y / 2^shift, whether 2 |digits × 10^exponent - y / 2^shift|
// <= 10^exponent, in exact bigint arithmetic. Doubling a number is exact, so `y` is found without rounding. From 10^0
// up, the shift is 0.
function isWithinHalfUnit(magnitude: number, digits: string, exponent: number): boolean {
  let y = magnitude;
  let shift = 0;
  while (!Number.isInteger(y)) {
    y *= 2;
    shift += 1;
  }
  const scale = 2n ** BigInt(shift);
  const tens = 10n ** BigInt(Math.abs(exponent));
  const difference = exponent >= 0 ? BigInt(digits) * tens - BigInt(y) : BigInt(digits) * scale - BigInt(y) * tens;
  return 2n * (difference < 0n ? -difference : difference) <= (exponent >= 0 ? tens : scale);
}

// Two bounds, not an array of them: an array would be allocated on every call.
function checkRange(min: number, max: number): void {
  checkNumber('min', min);
  checkNumber('max', max);
  // Not `min > max`: `NaN`, on either side, is refused too.
  if (!(min <= max)) {
    throw new RangeError(`min ${String(min)} must be at most max ${String(max)}`);
  }
}

/**
 * `value` brought within `min` and `max`: `value` itself when it is within them (so `-0` stays `-0`), the bound it
 * crosses otherwise; `NaN` stays `NaN`. A bound left out does not limit.
 * @pure
 * @sharing none
 * @complexity O(1)
 * @throws TypeError when `value` or a bound is not a number
 * @throws RangeError when a bound is `NaN`, or `min` is above `max`
 * @since 0.1
 * @stable
 * @example clamp(12, { min: 0, max: 10 }) // 10
 */
export function clamp(value: number, bounds: Bounds): number {
  checkNumber('value', value);
  // `-Infinity` and `Infinity` rather than `Number.NEGATIVE_INFINITY`: the minifier writes them in three bytes.
  const { min = -Infinity, max = Infinity } = bounds;
  checkRange(min, max);
  return value < min ? min : value > max ? max : value;
}

/**
 * Whether `value` lies within the range: closed by default, without the bounds `exclusive` names; a bound left out
 * does not limit, excluded or not. `NaN` lies in no range, and a range whose bounds are equal and one of them excluded
 * holds nothing.
 * @pure
 * @sharing none
 * @complexity O(1)
 * @throws TypeError when `value` or a bound is not a number, or `exclusive` is not `'min'`, `'max'` or `'both'`
 * @throws RangeError when a bound is `NaN`, or `min` is above `max`
 * @since 0.1
 * @stable
 * @example inRange(10, { min: 0, max: 10, exclusive: 'max' }) // false
 */
export function inRange(value: number, range: Range): boolean {
  checkNumber('value', value);
  const { min: lower, max: upper, exclusive } = range;
  const min = lower === undefined ? -Infinity : lower;
  const max = upper === undefined ? Infinity : upper;
  checkRange(min, max);
  if (exclusive !== undefined && exclusive !== 'min' && exclusive !== 'max' && exclusive !== 'both') {
    throw new TypeError(`exclusive: ${String(exclusive)}`);
  }
  // Only a bound given is excluded: one left out does not limit, so it lets the infinity on its side in.
  const openMin = lower !== undefined && (exclusive === 'min' || exclusive === 'both');
  const openMax = upper !== undefined && (exclusive === 'max' || exclusive === 'both');
  return (openMin ? value > min : value >= min) && (openMax ? value < max : value <= max);
}

function tolerance(name: string, value: number | undefined, most: number): number {
  if (value === undefined) {
    return 0;
  }
  checkNumber(name, value);
  if (!(value >= 0 && value <= most)) {
    throw new RangeError(`${name} must be a number from 0 to ${String(most)}, not ${String(value)}`);
  }
  return value;
}

/**
 * Whether `a` and `b` differ by at most the wider of the absolute tolerance and the relative one times the larger
 * magnitude. Equal numbers always are (`-0` and `0`, an infinity and itself), `NaN` never is, and an infinity is
 * only to itself.
 * @pure
 * @sharing none
 * @complexity O(1)
 * @throws TypeError when `a`, `b` or a tolerance is not a number, or no tolerance is given
 * @throws RangeError when a tolerance is negative or `NaN`, or `relative` is above 1
 * @since 0.1
 * @stable
 * @example approxEqual(0.1 + 0.2, 0.3, { relative: 1e-9 }) // true
 */
export function approxEqual(a: number, b: number, within: Tolerance): boolean {
  checkNumber('a', a);
  checkNumber('b', b);
  const { absolute: difference, relative: fraction } = within;
  if (difference === undefined && fraction === undefined) {
    throw new TypeError('approxEqual needs an absolute or a relative tolerance');
  }
  const absolute = tolerance('absolute', difference, Infinity);
  // Above 1, a relative tolerance means nothing, and `relative * max` could overflow to a false `true`.
  const relative = tolerance('relative', fraction, 1);
  if (a === b) {
    return true;
  }
  if (!(Number.isFinite(a) && Number.isFinite(b))) {
    return false;
  }
  return Math.abs(a - b) <= Math.max(absolute, relative * Math.max(Math.abs(a), Math.abs(b)));
}

// Whether the kept digits move one unit away from zero, given the first digit dropped and whether a non-zero digit
// follows it. The digits dropped are never all zeros: the shortest decimal ends with a non-zero digit.
function roundsAway(mode: RoundingMode, negative: boolean, lastKept: number, dropped: number, rest: boolean): boolean {
  switch (mode) {
    case 'trunc':
      return false;
    case 'expand':
      return true;
    case 'ceil':
      return !negative;
    case 'floor':
      return negative;
    default:
      break;
  }
  if (dropped !== 5 || rest) {
    return dropped >= 5;
  }
  switch (mode) {
    case 'halfCeil':
      return !negative;
    case 'halfFloor':
      return negative;
    case 'halfExpand':
      return true;
    case 'halfTrunc':
      return false;
    default:
      return lastKept % 2 === 1;
  }
}

// The decimal digits of `digits` plus one, as text: `'199'` gives `'200'`, `'99'` gives `'100'`, `''` gives `'1'`.
function increment(digits: string): string {
  let index = digits.length - 1;
  while (digits.charCodeAt(index) === ZERO + 9) {
    index -= 1;
  }
  if (index === -1) {
    return `1${'0'.repeat(digits.length)}`;
  }
  return digits.slice(0, index) + String(Number(digits[index]) + 1) + '0'.repeat(digits.length - index - 1);
}

/**
 * `value` rounded to `digits` fractional digits by `mode`, on its shortest decimal (the one `String` writes), then
 * read back as the nearest number: `1.005` rounds to `1.01`, as `Intl.NumberFormat` rounds it. `NaN`, the infinities
 * and the zeros come back as they are, and a negative value rounded to zero gives `-0`.
 * @pure
 * @sharing none
 * @complexity O(1)
 * @throws TypeError when `value` is not a number, or `mode` is not a rounding mode
 * @throws RangeError when `digits` is not a safe integer, or the result is beyond the largest finite number
 * @since 0.1
 * @stable
 * @example round(2.345, { digits: 2, mode: 'halfEven' }) // 2.34
 */
export function round(value: number, options: RoundOptions): number {
  checkNumber('value', value);
  const { digits = 0, mode } = options;
  if (!Number.isSafeInteger(digits)) {
    throw new RangeError(`digits must be a safe integer, not ${String(digits)}`);
  }
  if (!MODES.includes(mode)) {
    throw new TypeError(`mode: ${String(mode)}`);
  }
  if (!Number.isFinite(value) || value === 0) {
    return value;
  }
  // `d.ddde±x`: the shortest digits, the first one in the units place of 10^x.
  const written = value.toExponential();
  const negative = value < 0;
  const mark = written.indexOf('e');
  const mantissa = written.slice(negative ? 1 : 0, mark).replace('.', '');
  const kept = Number(written.slice(mark + 1)) + 1 + digits;
  if (kept >= mantissa.length) {
    return value;
  }
  const head = kept > 0 ? mantissa.slice(0, kept) : '';
  const dropped = kept >= 0 ? mantissa.charCodeAt(kept) - ZERO : 0;
  const rest = kept + 1 < mantissa.length;
  const lastKept = head === '' ? 0 : head.charCodeAt(head.length - 1) - ZERO;
  const away = roundsAway(mode, negative, lastKept, dropped, rest);
  const units = away ? increment(head) : head;
  if (units === '') {
    return negative ? -0 : 0;
  }
  const result = Number(`${negative ? '-' : ''}${units}e${String(-digits)}`);
  if (!Number.isFinite(result)) {
    throw new RangeError(`${String(value)} rounded to ${String(digits)} digits is beyond the largest finite number`);
  }
  return result;
}

/**
 * The number equal to `value`, or why there is none: `number.out_of_range` beyond the largest finite number,
 * `number.inexact` between two numbers, where `Number(value)` would round in silence.
 * @pure
 * @sharing none
 * @complexity O(1): a value over 309 digits, past the largest finite number, is refused unread
 * @throws TypeError when `value` is not a bigint
 * @since 0.1
 * @stable
 * @example bigIntToNumber(2n ** 53n + 1n).ok // false
 */
export function bigIntToNumber(value: bigint): Result<number, NumberIssue> {
  if (typeof value !== 'bigint') {
    throw new TypeError(`bigIntToNumber reads a bigint, not ${typeof value}`);
  }
  const number = Number(value);
  if (value >= -MAX_SAFE && value <= MAX_SAFE) {
    return ok(number);
  }
  if (!Number.isFinite(number)) {
    return issue('number.out_of_range');
  }
  if (BigInt(number) !== value) {
    // Its digits but the zeros that end it.
    const written = String(value);
    let end = written.length;
    while (written[end - 1] === '0') {
      end -= 1;
    }
    return inexact(value < 0n ? end - 1 : end);
  }
  return ok(number);
}

/**
 * The `bigint` equal to `value`, an integer (`-0` gives `0n`), or `number.not_integer` for a fraction, `NaN` or an
 * infinity.
 * @pure
 * @sharing none
 * @complexity O(1)
 * @throws TypeError when `value` is not a number
 * @since 0.1
 * @stable
 * @example numberToBigInt(2 ** 60) // { ok: true, value: 1152921504606846976n }
 */
export function numberToBigInt(value: number): Result<bigint, NumberIssue> {
  checkNumber('value', value);
  return Number.isInteger(value) ? ok(BigInt(value)) : issue('number.not_integer');
}
