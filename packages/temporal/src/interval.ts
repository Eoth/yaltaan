/// <reference lib="esnext.temporal" preserve="true" />
// Intervals over any Temporal value that can be ordered: plain values, half-open, the empty one explicit. One function
// compares two bounds, and refuses a mix that Temporal itself would answer unevenly: `compare` ignores the calendar and
// accepts another kind without a word, and two implementations read each other as bags of fields, or throw.
import { ok, type Result } from '@yaltaan/core/result';
import { failure, type TemporalIssue } from './shared.ts';

const MAX_INTERVALS = 1_000_000;

/**
 * A value an interval can hold: every Temporal class that has `compare`.
 * @since 0.3
 * @stable
 */
export type IntervalBound =
  | Temporal.PlainDate
  | Temporal.PlainDateTime
  | Temporal.PlainTime
  | Temporal.PlainYearMonth
  | Temporal.Instant
  | Temporal.ZonedDateTime;

/**
 * An interval that holds something: from `start`, included, to `end`, left out; `start` comes first.
 * @since 0.3
 * @stable
 */
export interface Span<T extends IntervalBound> {
  readonly start: T;
  readonly end: T;
}

/**
 * The interval that holds nothing.
 * @since 0.3
 * @stable
 */
export interface EmptyInterval {
  readonly start: undefined;
  readonly end: undefined;
}

/**
 * An interval, half-open: a span, or nothing.
 * @since 0.3
 * @stable
 */
export type Interval<T extends IntervalBound> = Span<T> | EmptyInterval;

/**
 * The interval that holds nothing.
 * @since 0.3
 * @stable
 */
export const emptyInterval: EmptyInterval = { start: undefined, end: undefined };

/**
 * Whether an interval holds something. What is neither, the `Result` of `interval` first among them, would read as
 * empty and vanish from a list without a word.
 */
function isSpan<T extends IntervalBound>(one: Interval<T>): one is Span<T> {
  if (typeof one.start !== 'object' && (one.start !== undefined || !('start' in one))) {
    throw new TypeError('Not an interval: read the Result of interval');
  }
  return one.start !== undefined;
}

function order(one: IntervalBound, other: IntervalBound): number {
  const kind = one.constructor as unknown as { compare(a: IntervalBound, b: IntervalBound): number };
  if (
    (kind as unknown) !== other.constructor ||
    (one as Temporal.PlainDate).calendarId !== (other as Temporal.PlainDate).calendarId
  ) {
    throw new TypeError('Mixed classes, implementations or calendars');
  }
  return kind.compare(one, other);
}

// On a tie, the bound given first: two bounds in two time zones can name one instant.
const earlier = <T extends IntervalBound>(one: T, other: T): T => (order(other, one) < 0 ? other : one);
const later = <T extends IntervalBound>(one: T, other: T): T => (order(one, other) < 0 ? other : one);

/**
 * The interval from `start` to `end`, left out; `emptyInterval` when they are equal.
 * @pure
 * @sharing identity-preserving
 * @complexity O(1)
 * @throws TypeError when the bounds differ by class, implementation or calendar
 * @since 0.3
 * @stable
 * @example interval(end, start) // err: temporal.inverted_interval
 */
export function interval<T extends IntervalBound>(start: T, end: T): Result<Interval<T>, TemporalIssue> {
  const sign = order(start, end);
  if (sign > 0) {
    return failure('temporal.inverted_interval', { start: String(start), end: String(end) });
  }
  return ok(sign === 0 ? emptyInterval : { start, end });
}

/**
 * Whether this value is inside: at `start`, or after it and before `end`.
 * @pure
 * @sharing none
 * @complexity O(1)
 * @throws TypeError when a value is not an interval, as the `Result` of `interval` is not, or values differ by class,
 * implementation or calendar
 * @since 0.3
 * @stable
 * @example contains(span, span.start) // true
 */
export function contains<T extends IntervalBound>(within: Interval<T>, value: T): boolean {
  return isSpan(within) && order(within.start, value) <= 0 && order(value, within.end) < 0;
}

/**
 * Whether two intervals hold a value in common. Intervals that touch do not.
 * @pure
 * @sharing none
 * @complexity O(1)
 * @throws TypeError when a value is not an interval, as the `Result` of `interval` is not, or values differ by class,
 * implementation or calendar
 * @since 0.3
 * @stable
 * @example overlaps(january, february) // false
 */
export function overlaps<T extends IntervalBound>(one: Interval<T>, other: Interval<T>): boolean {
  // Both are looked at: an empty one does not hide one that is no interval.
  const first = isSpan(one);
  const second = isSpan(other);
  return first && second && order(one.start, other.end) < 0 && order(other.start, one.end) < 0;
}

/**
 * What two intervals hold in common; each bound is that of `one` when both have the same.
 * @pure
 * @sharing identity-preserving
 * @complexity O(1)
 * @throws TypeError when a value is not an interval, as the `Result` of `interval` is not, or values differ by class,
 * implementation or calendar
 * @since 0.3
 * @stable
 * @example intersect(january, february) // emptyInterval
 */
export function intersect<T extends IntervalBound>(one: Interval<T>, other: Interval<T>): Interval<T> {
  const first = isSpan(one);
  const second = isSpan(other);
  if (!first || !second) {
    return emptyInterval;
  }
  const start = later(one.start, other.start);
  const end = earlier(one.end, other.end);
  return order(start, end) < 0 ? { start, end } : emptyInterval;
}

function merged<T extends IntervalBound>(list: readonly Interval<T>[]): Span<T>[] {
  const spans = list.filter(isSpan);
  spans.sort((one, other) => order(one.start, other.start));
  const result: Span<T>[] = [];
  let last: Span<T> | undefined;
  for (const span of spans) {
    if (last === undefined || order(last.end, span.start) < 0) {
      last = span;
      result.push(last);
    } else if (order(last.end, span.end) < 0) {
      last = { start: last.start, end: span.end };
      result[result.length - 1] = last;
    }
  }
  return result;
}

/**
 * What two intervals hold, as the fewest spans in order: one when they overlap or touch, two otherwise, none when both
 * are empty.
 * @pure
 * @sharing identity-preserving
 * @complexity O(1)
 * @throws TypeError when a value is not an interval, as the `Result` of `interval` is not, or values differ by class,
 * implementation or calendar
 * @since 0.3
 * @stable
 * @example union(january, february) // one span, from January to the end of February
 */
export function union<T extends IntervalBound>(one: Interval<T>, other: Interval<T>): readonly Span<T>[] {
  return merged([one, other]);
}

/**
 * What these intervals hold, as the fewest spans in order, each bound from the first interval of the list that has it.
 * Over 1,000,000 intervals, `temporal.too_large`, none read.
 * @pure
 * @sharing identity-preserving
 * @complexity O(n log n) comparisons (n = intervals), O(n) when they come in order
 * @throws TypeError when a value is not an interval, as the `Result` of `interval` is not, or values differ by class,
 * implementation or calendar
 * @since 0.3
 * @stable
 * @example mergeAll([february, january]) // ok: one span
 */
export function mergeAll<T extends IntervalBound>(
  intervals: readonly Interval<T>[],
): Result<readonly Span<T>[], TemporalIssue> {
  return intervals.length > MAX_INTERVALS
    ? failure('temporal.too_large', { maximum: MAX_INTERVALS })
    : ok(merged(intervals));
}

/**
 * What lies between these intervals, in order; with `within`, what it holds that they do not, its two ends included,
 * and its bound where an interval has the same. Over 1,000,000 intervals, `temporal.too_large`, none read.
 * @pure
 * @sharing identity-preserving
 * @complexity O(n log n) comparisons (n = intervals), O(n) when they come in order
 * @throws TypeError when a value is not an interval, as the `Result` of `interval` is not, or values differ by class,
 * implementation or calendar
 * @since 0.3
 * @stable
 * @example gaps([january, march]) // ok: February, as one span
 */
export function gaps<T extends IntervalBound>(
  intervals: readonly Interval<T>[],
  options?: { readonly within?: Interval<T> },
): Result<readonly Span<T>[], TemporalIssue> {
  if (intervals.length > MAX_INTERVALS) {
    return failure('temporal.too_large', { maximum: MAX_INTERVALS });
  }
  const within = options?.within;
  const spans = merged(intervals);
  if (within !== undefined && !isSpan(within)) {
    return ok([]);
  }
  const holes: Span<T>[] = [];
  let from = within?.start;
  const close = (to: T): void => {
    if (from !== undefined && order(from, to) < 0) {
      holes.push({ start: from, end: to });
    }
  };
  for (const { start, end } of spans) {
    close(within === undefined ? start : earlier(within.end, start));
    from = from === undefined ? end : later(from, end);
  }
  if (within !== undefined) {
    close(within.end);
  }
  return ok(holes);
}
