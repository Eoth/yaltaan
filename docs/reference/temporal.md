# `@yaltaan/temporal`

Written by `node scripts/check-contract-tags.ts --update` from the contract tags of the published declarations ([ADR 0012](../adr/0012-contract-tag-checker.md)); never edited by hand: the verification gate fails when this folder differs from what the tags give.

## `@yaltaan/temporal`

It also names the types of other entries that it gives: `Err`, `Ok`, `Result` of [`@yaltaan/core/result`](core.md#yaltaancoreresult).

### `BusinessCalendar`

A type.

Which days a business does not work: both lists are required, as no country is a default. `weekend` holds days from 1, Monday, to 7, Sunday; an application fills `holidays` for the years it needs.

```ts
export interface BusinessCalendar {
    readonly weekend: readonly number[];
    readonly holidays: readonly Temporal.PlainDate[];
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `CalendarUnit`

A type.

A unit of the calendar that `startOf` and `endOf` know.

```ts
export type CalendarUnit = 'day' | 'week' | 'month' | 'quarter' | 'year';
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `DatedValue`

A type.

A value with a date in it: what has a start and an end of a unit.

```ts
export type DatedValue = Temporal.PlainDate | Temporal.PlainDateTime | Temporal.ZonedDateTime;
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `Disambiguation`

A type.

What to do with a wall clock that does not exist or exists twice in a zone: the values of Temporal, `reject` by default here where it is `compatible` there.

```ts
export type Disambiguation = 'compatible' | 'earlier' | 'later' | 'reject';
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `EmptyInterval`

A type.

The interval that holds nothing.

```ts
export interface EmptyInterval {
    readonly start: undefined;
    readonly end: undefined;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `Interval`

A type.

An interval, half-open: a span, or nothing.

```ts
export type Interval<T extends IntervalBound> = Span<T> | EmptyInterval;
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `IntervalBound`

A type.

A value an interval can hold: every Temporal class that has `compare`.

```ts
export type IntervalBound = Temporal.PlainDate | Temporal.PlainDateTime | Temporal.PlainTime | Temporal.PlainYearMonth | Temporal.Instant | Temporal.ZonedDateTime;
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `ParseOptions`

A type.

How to read a text. Without `format`, only the ISO form is read, and anything else is `temporal.ambiguous_format`. A format is made of `yyyy yy MM M dd d HH H mm ss SSS` and of literal characters, `T` among them; `M`, `d` and `H` read one or two digits. `yy` needs `pivotYear`: the year falls from `pivotYear` to `pivotYear + 99`.

```ts
export interface ParseOptions {
    readonly format?: string;
    readonly pivotYear?: number;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `ParseZonedOptions`

A type.

How to read a text as a wall clock in a time zone. `disambiguation` says what to do with a wall clock that does not exist or exists twice there; by default it is refused.

```ts
export interface ParseZonedOptions extends ParseOptions {
    readonly timeZone: string;
    readonly disambiguation?: Disambiguation;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `Span`

A type.

An interval that holds something: from `start`, included, to `end`, left out; `start` comes first.

```ts
export interface Span<T extends IntervalBound> {
    readonly start: T;
    readonly end: T;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `TemporalIssue`

A type.

An expected failure of this package. An issue never holds the text it refused: - `temporal.inverted_interval`: the start of an interval comes after its end; - `temporal.too_large`: more intervals, holidays or days than `maximum`; - `temporal.ambiguous_format`: no format says how to read this text, or `yy` has no `pivotYear`; - `temporal.invalid_format`: the format cannot be read: an unknown letter, a token used twice, a missing field, `SSS` without `ss`, or a `pivotYear` that is not an integer from 0 to 9900; - `temporal.format_mismatch`: the text does not follow the format from the code unit `index`; - `temporal.too_long`: the text has `length` code units, more than `maximum`; - `temporal.invalid_date`: no such date or time, or an invalid `Date`; - `temporal.invalid_time_zone`, `temporal.invalid_calendar`: Temporal does not know this name; - `temporal.nonexistent_time`: this wall clock does not exist in this zone: the clock jumps over it; - `temporal.ambiguous_time`: this wall clock exists twice in this zone: the clock goes back over it; - `temporal.out_of_range`: the result would fall outside the range of Temporal; - `temporal.no_business_day`: every day of the week is in the weekend.

```ts
export type TemporalIssue = {
    readonly code: 'temporal.inverted_interval';
    readonly path: readonly [];
    readonly params: {
        readonly start: string;
        readonly end: string;
    };
} | {
    readonly code: 'temporal.too_large';
    readonly path: readonly [];
    readonly params: {
        readonly maximum: number;
    };
} | {
    readonly code: 'temporal.ambiguous_format';
    readonly path: readonly [];
} | {
    readonly code: 'temporal.invalid_format';
    readonly path: readonly [];
} | {
    readonly code: 'temporal.format_mismatch';
    readonly path: readonly [];
    readonly params: {
        readonly index: number;
    };
} | {
    readonly code: 'temporal.too_long';
    readonly path: readonly [];
    readonly params: {
        readonly length: number;
        readonly maximum: number;
    };
} | {
    readonly code: 'temporal.invalid_date';
    readonly path: readonly [];
} | {
    readonly code: 'temporal.invalid_time_zone';
    readonly path: readonly [];
} | {
    readonly code: 'temporal.invalid_calendar';
    readonly path: readonly [];
} | {
    readonly code: 'temporal.nonexistent_time';
    readonly path: readonly [];
} | {
    readonly code: 'temporal.ambiguous_time';
    readonly path: readonly [];
} | {
    readonly code: 'temporal.out_of_range';
    readonly path: readonly [];
} | {
    readonly code: 'temporal.no_business_day';
    readonly path: readonly [];
};
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `WeekOptions`

A type.

What a week starts on, from 1, Monday, to 7, Sunday. No locale decides for an application.

```ts
export interface WeekOptions {
    readonly firstDayOfWeek: number;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `addBusinessDays`

A function.

This date moved by `days` business days, forwards or backwards; 0 days does not move a day off to a working day. More than 1,000,000 days, or more than 100,000 holidays: `temporal.too_large`.

```ts
export declare function addBusinessDays(date: Temporal.PlainDate, options: BusinessCalendar & {
    readonly days: number;
}): Result<Temporal.PlainDate, TemporalIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(d + h) (d = days, h = holidays) |
| `@throws` | TypeError when a date is not a `PlainDate`, or `weekend` is not a list |
| `@throws` | RangeError when `weekend` does not hold days from 1 to 7, or `days` is not an integer |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
addBusinessDays(friday, { days: 1, weekend: [6, 7], holidays: [] }) // ok: the Monday after
```

### `businessDaysBetween`

A function.

How many business days lie from `start`, included, to `end`, left out; when `end` comes first, minus the count from `end` to `start`. Over 1,000,000 days apart, or more than 100,000 holidays: `temporal.too_large`.

```ts
export declare function businessDaysBetween(start: Temporal.PlainDate, end: Temporal.PlainDate, calendar: BusinessCalendar): Result<number, TemporalIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(d + h) (d = days apart, h = holidays) |
| `@throws` | TypeError when a date is not a `PlainDate`, or `weekend` is not a list |
| `@throws` | RangeError when `weekend` does not hold days from 1 to 7 |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
businessDaysBetween(monday, nextMonday, { weekend: [6, 7], holidays: [] }) // ok: 5
```

### `contains`

A function.

Whether this value is inside: at `start`, or after it and before `end`.

```ts
export declare function contains<T extends IntervalBound>(within: Interval<T>, value: T): boolean;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1) |
| `@throws` | TypeError when a value is not an interval, as the `Result` of `interval` is not, or values differ by class, implementation or calendar |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
contains(span, span.start) // true
```

### `emptyInterval`

A constant.

The interval that holds nothing.

```ts
export declare const emptyInterval: EmptyInterval;
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `endOf`

A function.

The last moment of this unit, of the same kind as this value: the last day for a date, one nanosecond before the next start for a time, and the later one where a clock goes back over it. An interval is half-open, and the next start is the end to give it: `endOf` is for showing.

```ts
export declare function endOf<T extends DatedValue>(value: T, unit: CalendarUnit, options: WeekOptions): T;
export declare function endOf<T extends DatedValue>(value: T, unit: Exclude<CalendarUnit, 'week'>): T;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1) |
| `@throws` | RangeError at the limits of Temporal, for an unknown unit, a week whose `firstDayOfWeek` is out of 1 to 7, or a quarter outside the ISO and Gregorian calendars |
| `@throws` | TypeError for a value of another kind |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
endOf(date, 'month') // the last day of its month
```

### `fromDate`

A function.

This `Date` in this time zone, and in this calendar if one is given. An invalid `Date` is `temporal.invalid_date`.

```ts
export declare function fromDate(date: Date, options: {
    readonly timeZone: string;
    readonly calendar?: string;
}): Result<Temporal.ZonedDateTime, TemporalIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1): a name over 64 code units is refused unread |
| `@throws` | TypeError when the platform has no Temporal |
| `@throws` | what a getter of `options` throws, unchanged |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
fromDate(new Date(0), { timeZone: 'Asia/Tokyo' }) // ok: 1970-01-01T09:00:00+09:00[Asia/Tokyo]
```

### `gaps`

A function.

What lies between these intervals, in order; with `within`, what it holds that they do not, its two ends included, and its bound where an interval has the same. Over 1,000,000 intervals, `temporal.too_large`, none read.

```ts
export declare function gaps<T extends IntervalBound>(intervals: readonly Interval<T>[], options?: {
    readonly within?: Interval<T>;
}): Result<readonly Span<T>[], TemporalIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | identity-preserving |
| `@complexity` | O(n log n) comparisons (n = intervals), O(n) when they come in order |
| `@throws` | TypeError when a value is not an interval, as the `Result` of `interval` is not, or values differ by class, implementation or calendar |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
gaps([january, march]) // ok: February, as one span
```

### `intersect`

A function.

What two intervals hold in common; each bound is that of `one` when both have the same.

```ts
export declare function intersect<T extends IntervalBound>(one: Interval<T>, other: Interval<T>): Interval<T>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | identity-preserving |
| `@complexity` | O(1) |
| `@throws` | TypeError when a value is not an interval, as the `Result` of `interval` is not, or values differ by class, implementation or calendar |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
intersect(january, february) // emptyInterval
```

### `interval`

A function.

The interval from `start` to `end`, left out; `emptyInterval` when they are equal.

```ts
export declare function interval<T extends IntervalBound>(start: T, end: T): Result<Interval<T>, TemporalIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | identity-preserving |
| `@complexity` | O(1) |
| `@throws` | TypeError when the bounds differ by class, implementation or calendar |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
interval(end, start) // err: temporal.inverted_interval
```

### `isBusinessDay`

A function.

Whether a business works on this date.

```ts
export declare function isBusinessDay(date: Temporal.PlainDate, calendar: BusinessCalendar): boolean;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(h) (h = holidays) |
| `@throws` | RangeError when `weekend` does not hold days from 1 to 7, or for a date at the very limits of Temporal |
| `@throws` | TypeError when a date is not a `PlainDate`, or `weekend` is not a list |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
isBusinessDay(sunday, { weekend: [6, 7], holidays: [] }) // false
```

### `mergeAll`

A function.

What these intervals hold, as the fewest spans in order, each bound from the first interval of the list that has it. Over 1,000,000 intervals, `temporal.too_large`, none read.

```ts
export declare function mergeAll<T extends IntervalBound>(intervals: readonly Interval<T>[]): Result<readonly Span<T>[], TemporalIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | identity-preserving |
| `@complexity` | O(n log n) comparisons (n = intervals), O(n) when they come in order |
| `@throws` | TypeError when a value is not an interval, as the `Result` of `interval` is not, or values differ by class, implementation or calendar |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
mergeAll([february, january]) // ok: one span
```

### `overlaps`

A function.

Whether two intervals hold a value in common. Intervals that touch do not.

```ts
export declare function overlaps<T extends IntervalBound>(one: Interval<T>, other: Interval<T>): boolean;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1) |
| `@throws` | TypeError when a value is not an interval, as the `Result` of `interval` is not, or values differ by class, implementation or calendar |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
overlaps(january, february) // false
```

### `parsePlainDate`

A function.

This text as a date, in the declared format, or in `yyyy-MM-dd` without one.

```ts
export declare function parsePlainDate(text: string, options?: ParseOptions): Result<Temporal.PlainDate, TemporalIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1): text and format over 64 code units are refused, and read at most once |
| `@throws` | TypeError when the platform has no Temporal |
| `@throws` | what a getter of `options` throws, unchanged |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
parsePlainDate(text, { format: 'dd/MM/yyyy' }) // err: temporal.invalid_date, for the 31st of February
```

### `parsePlainDateTime`

A function.

This text as a date and a time, in the declared format, or in `yyyy-MM-ddTHH:mm:ss` without one.

```ts
export declare function parsePlainDateTime(text: string, options?: ParseOptions): Result<Temporal.PlainDateTime, TemporalIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1): text and format over 64 code units are refused, and read at most once |
| `@throws` | TypeError when the platform has no Temporal |
| `@throws` | what a getter of `options` throws, unchanged |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
parsePlainDateTime(text, { format: 'yyyy-MM-dd HH:mm' }) // ok, when the text follows it
```

### `parsePlainTime`

A function.

This text as a time, in the declared format, or in `HH:mm:ss` without one.

```ts
export declare function parsePlainTime(text: string, options?: ParseOptions): Result<Temporal.PlainTime, TemporalIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1): text and format over 64 code units are refused, and read at most once |
| `@throws` | TypeError when the platform has no Temporal |
| `@throws` | what a getter of `options` throws, unchanged |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
parsePlainTime('25:00', { format: 'HH:mm' }) // err: temporal.invalid_date
```

### `parseZonedDateTime`

A function.

This text as a wall clock in a time zone, in the declared format, or in `yyyy-MM-ddTHH:mm:ss` without one. A wall clock the zone jumps over is `temporal.nonexistent_time`, one it goes through twice `temporal.ambiguous_time`, unless `disambiguation` decides.

```ts
export declare function parseZonedDateTime(text: string, options: ParseZonedOptions): Result<Temporal.ZonedDateTime, TemporalIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1): text, format and time zone over 64 code units are refused, and read at most once |
| `@throws` | TypeError when the platform has no Temporal, or `disambiguation` is not one of its four values |
| `@throws` | what a getter of `options` throws, unchanged |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
parseZonedDateTime(text, { timeZone: 'America/New_York' }) // err: temporal.nonexistent_time
```

### `startOf`

A function.

The start of this unit, of the same kind as this value: a class that extends one of Temporal gives that one. In a zone, the start of a day comes from the zone: 01:00 where the clock jumps over midnight.

```ts
export declare function startOf<T extends DatedValue>(value: T, unit: CalendarUnit, options: WeekOptions): T;
export declare function startOf<T extends DatedValue>(value: T, unit: Exclude<CalendarUnit, 'week'>): T;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1) |
| `@throws` | RangeError at the limits of Temporal, for an unknown unit, a week whose `firstDayOfWeek` is out of 1 to 7, or a quarter outside the ISO and Gregorian calendars |
| `@throws` | TypeError for a value of another kind |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
startOf(date, 'quarter') // the first of January, April, July or October
```

### `toDate`

A function.

This date, at the start of its day there, or this wall clock, as a `Date`, in this time zone: there is no conversion without one. A wall clock the zone jumps over or goes through twice is refused unless `disambiguation` decides. A `ZonedDateTime` or an `Instant` needs no function: `new Date(value.epochMilliseconds)`.

```ts
export declare function toDate(value: Temporal.PlainDate | Temporal.PlainDateTime, options: {
    readonly timeZone: string;
    readonly disambiguation?: Disambiguation;
}): Result<Date, TemporalIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1): a name over 64 code units is refused unread |
| `@throws` | TypeError when a wall clock comes with a `disambiguation` that is not one of its four values, or the value is neither a `PlainDate` nor a `PlainDateTime` |
| `@throws` | what a getter of `options` throws, unchanged |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
toDate(date, { timeZone: 'UTC' }) // ok: the Date of that midnight
```

### `union`

A function.

What two intervals hold, as the fewest spans in order: one when they overlap or touch, two otherwise, none when both are empty.

```ts
export declare function union<T extends IntervalBound>(one: Interval<T>, other: Interval<T>): readonly Span<T>[];
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | identity-preserving |
| `@complexity` | O(1) |
| `@throws` | TypeError when a value is not an interval, as the `Result` of `interval` is not, or values differ by class, implementation or calendar |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
union(january, february) // one span, from January to the end of February
```

## `@yaltaan/temporal/schema`

### `TemporalCodec`

A type.

What `temporalCodec` gives: the codec `C` of strings that the functions of `@yaltaan/schema` build, its output the Temporal value `V`.

```ts
export type TemporalCodec<C, V extends Value> = {
    [K in keyof C]: K extends '~run' ? C[K] extends (...args: infer P) => unknown ? (...args: P) => V : never : K extends '~standard' ? Standard<C[K], V> : C[K];
};
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `temporalCodec`

A function.

A codec between a string and a Temporal value. Pass the `string`, `transform`, `refine` and `codec` of `@yaltaan/schema`. It reads only the exact strings that it writes, up to 256 code units: the text of Temporal, with the reference date of a partial date, the offset, zone and calendar of a zoned one, and the ten fields of a duration in constructor order (ADR 0106 and 0133). A zoned text that its zone no longer gives, its rules changed since, is refused as any other.

```ts
export declare function temporalCodec<K extends Kind, S, A, C>(kind: K, schema: Builders<S, A, C>): TemporalCodec<C, InstanceType<(typeof Temporal)[K]>>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1) to build and to convert a bounded string, plus platform and schema costs |
| `@throws` | TypeError without Temporal, or when `kind` is not the name of one of its eight value classes |
| `@throws` | what the functions supplied throw |
| `@since` | 0.3 |
| `@stable` | yes |
