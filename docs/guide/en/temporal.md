# Dates: what Temporal does not provide

`import { contains, fromDate, interval, parsePlainDate, startOf } from '@yaltaan/temporal';`

## The problem

Temporal computes dates correctly, with time zones and daylight saving, and this package does not compute them again. Temporal has no interval, reads only ISO 8601, and gives no start of a month or a week; every application writes those, and that is where its date bugs live.

## Getting started

For a known ISO date, use `Temporal.PlainDate.from` and `add`. For a date typed by a user, `parsePlainDate` lets you declare the format and handle a bad date as a value.

The package is not published yet: [try it from the repository](README.md#try-it-before-the-first-release).

```mermaid
flowchart LR
  text["Text from outside"] -->|"parsePlainDate: Result"| value["Temporal value"]
  old["Date of an old API"] -->|"fromDate: names its zone"| value
  value -->|"interval, startOf, addBusinessDays"| result["Temporal value"]
  value -->|"toDate: names its zone"| old2["Date for an old API"]
  result -->|"Intl.DateTimeFormat"| screen["The screen"]
```

## Where Temporal comes from

On Chrome, Edge, Firefox, Safari and iOS from 27.3, Node 26, Deno and Bun, Temporal is native and costs nothing. On an older Safari or iOS, Node 22 and 24, install `temporal-polyfill` and import it once, at the start of the application: about 18 kB, once. Importing this package never needs Temporal; calling a function that builds a value does, and the error names what to install. Run `npm install --save-exact temporal-polyfill@1.0.9` in the application; where `globalThis.Temporal` exists, leave the first import of each example out.

```ts
import 'temporal-polyfill/global';
import { parsePlainDate } from '@yaltaan/temporal';

const delivery = parsePlainDate('29/02/2024', { format: 'dd/MM/yyyy' });
const nextDay = delivery.ok ? delivery.value.add({ days: 1 }).toString() : delivery.error.code;
nextDay; // → '2024-03-01'
```

The declarations of this package bring the types of Temporal with them: no `lib` to add, from TypeScript 6.0.

Use `temporal-polyfill` 1.0.9. Versions before 1.0.8 miss short daylight saving periods in some zones, including `Africa/Casablanca` and `Africa/Cairo` ([comparison](../../comparisons/dayjs.md)). The polyfill caches zone data. Prefer native Temporal on servers that accept dates and zones from outside.

An application that already has `@js-temporal/polyfill` can keep it: [what to set, and what it cannot do](../../../packages/temporal/README.md#with-js-temporalpolyfill).

## Saving a form

Keep a Temporal value while editing and a string in storage. Install Temporal before building the field. Pass the four functions of `@yaltaan/schema`, so that the main Temporal import stays independent of it.

```ts
import 'temporal-polyfill/global';
import { codec, decode, encode, object, refine, string, transform } from '@yaltaan/schema';
import type { Codec, Leaf } from '@yaltaan/schema';
import { temporalCodec, type TemporalCodec } from '@yaltaan/temporal/schema';

type Day = TemporalCodec<Codec<string, string> & Leaf<string, string>, Temporal.PlainDate>;
const day: Day = temporalCodec('PlainDate', { string, transform, refine, codec });
const booking = object({ arrival: day });
const read = decode(booking, { arrival: '2024-02-29' });

if (read.ok) {
  const arrival = read.value.arrival.add({ days: 1 });
  encode(booking, { arrival }); // → { ok: true, value: { arrival: '2024-03-01' } }
}

decode(booking, { arrival: '2023-02-29' }).ok; // → false
```

TypeScript infers the type of `day`; the one written here is for a declaration that must name it. Use the class name as the first argument. For `PlainDate`, `PlainTime`, `PlainDateTime` and `Instant`, the string is the one Temporal writes as JSON. For `PlainYearMonth` and `PlainMonthDay`, it includes the full reference date and calendar. A `ZonedDateTime` keeps the hour on its clock with the offset, the zone and the calendar, `2025-11-05T09:00:00-06:00[America/Winnipeg][u-ca=iso8601]`, even when the clock shows the same time twice. A `Duration` keeps all ten numbers in constructor order, separated by commas. For example, the millisecond field can hold 1,000 without carrying a second.

Zones change their rules. A saved time that its zone no longer gives, because the offset is another one since, is refused as an invalid value is: the text has both the hour and the instant, and your application says which one to keep. `Temporal.ZonedDateTime.from(text, { offset: 'ignore' })` keeps the hour on the clock, `{ offset: 'use' }` the instant. [`examples/recipes/keep-appointment.ts`](../../../examples/recipes/keep-appointment.ts) does it for an appointment.

Use the same Temporal implementation and the same calendars on both sides. The codec accepts exactly the strings it writes, up to 256 UTF-16 code units. On a read, a wrong type gives `schema.invalid_type`, a longer string gives `schema.too_long`, and another spelling or an invalid value gives `schema.refinement` at the field. Writing a value of the wrong class gives `schema.unreadable`. To read a date someone typed, use a [declared format](#reading-a-date).

## Intervals

An interval holds its start and not its end: January ends where February starts, and two touching intervals do not overlap. A closed end is the next value. `interval` returns a `Result`, as bounds often come from data: an inverted one is an issue, equal bounds give `emptyInterval`.

```ts
import 'temporal-polyfill/global';
import { contains, gaps, interval, mergeAll, overlaps } from '@yaltaan/temporal';

const day = (text: string) => Temporal.PlainDate.from(text);

const january = interval(day('2024-01-01'), day('2024-02-01'));
const february = interval(day('2024-02-01'), day('2024-03-01'));
const april = interval(day('2024-04-01'), day('2024-05-01'));

if (january.ok && february.ok && april.ok) {
  contains(january.value, day('2024-01-31')); // → true
  contains(january.value, day('2024-02-01')); // → false
  overlaps(january.value, february.value); // → false
  const busy = mergeAll([april.value, january.value, february.value]);
  busy.ok && busy.value.length; // → 2
  const free = gaps([january.value, april.value]);
  free.ok && free.value.map(slot => [String(slot.start), String(slot.end)]); // → [['2024-02-01', '2024-04-01']]
}

interval(day('2024-02-01'), day('2024-01-01')).ok; // → false
```

Pass `result.value` to list operations after testing `result.ok`. Passing the whole `Result` throws a `TypeError`. So does comparing bounds from different classes, implementations or calendars. A list over a million intervals gives `temporal.too_large`.

`mergeAll` sorts and merges spans. `gaps` gives the spaces between them. For two intervals use `union` and `intersect`. An empty intersection has `start` set to `undefined`. Two time zones can name one instant: when two bounds are equal, the one of the first interval given is kept, and for a gap that of `within`.

```ts
import 'temporal-polyfill/global';
import { emptyInterval, interval, intersect, union } from '@yaltaan/temporal';
import type { EmptyInterval, Interval, IntervalBound, Span } from '@yaltaan/temporal';

function hasDates<T extends IntervalBound>(slot: Interval<T>): slot is Span<T> {
  return slot.start !== undefined;
}

const day = (text: string) => Temporal.PlainDate.from(text);
const none: EmptyInterval = emptyInterval;
hasDates(none); // → false

const summer = interval(day('2024-06-21'), day('2024-09-22'));
const leave = interval(day('2024-09-01'), day('2024-10-01'));
const winter = interval(day('2024-12-21'), day('2025-03-20'));

if (summer.ok && leave.ok && winter.ok) {
  const shared = intersect(summer.value, leave.value);
  hasDates(shared) && shared.start.toString(); // → '2024-09-01'
  intersect(summer.value, winter.value) === emptyInterval; // → true
  union(summer.value, leave.value).length; // → 1
  union(summer.value, winter.value).length; // → 2
}
```

## Reading a date

A format is declared, and what does not follow it is refused. There is no guess: without a format, `parsePlainDate` reads `yyyy-MM-dd` only. `parsePlainTime` reads a time the same way, `HH:mm:ss` without a format, and `parsePlainDateTime` a date with its time, `yyyy-MM-ddTHH:mm:ss`. A date that does not exist is refused, where `dayjs('2024-02-31')` moves to March. No issue holds a part of the text.

```ts
import 'temporal-polyfill/global';
import { parsePlainDate } from '@yaltaan/temporal';

parsePlainDate('31/12/2024', { format: 'dd/MM/yyyy' }).ok; // → true
const invalid = parsePlainDate('31/02/2024', { format: 'dd/MM/yyyy' });
!invalid.ok && invalid.error; // → { code: 'temporal.invalid_date', path: [] }
const short = parsePlainDate('1/2/24', { format: 'dd/MM/yyyy' });
!short.ok && short.error; // → { code: 'temporal.format_mismatch', path: [], params: { index: 1 } }
parsePlainDate('01/02/03'); // → { ok: false, error: { code: 'temporal.ambiguous_format', path: [] } }
```

```ts
import 'temporal-polyfill/global';
import { parsePlainDateTime, parsePlainTime } from '@yaltaan/temporal';

const opening = parsePlainTime('8:30', { format: 'H:mm' });
opening.ok && String(opening.value); // → '08:30:00'
parsePlainTime('24:00:00'); // → { ok: false, error: { code: 'temporal.invalid_date', path: [] } }

const signed = parsePlainDateTime('31/12/2024 23:59', { format: 'dd/MM/yyyy HH:mm' });
signed.ok && String(signed.value); // → '2024-12-31T23:59:00'
```

A format is made of `yyyy yy MM M dd d HH H mm ss SSS` and of literal characters. `M`, `d` and `H` read one or two digits, the others exactly their width. A two-digit year says which hundred years it falls in:

```ts
import 'temporal-polyfill/global';
import { parsePlainDate } from '@yaltaan/temporal';
import type { ParseOptions, TemporalIssue } from '@yaltaan/temporal';

const format: ParseOptions = { format: 'dd/MM/yy', pivotYear: 1970 };
const reason = (error: TemporalIssue) => error.code;
const wrong = parsePlainDate('31/02/24', format);
!wrong.ok && reason(wrong.error); // → 'temporal.invalid_date'

const ambiguous = parsePlainDate('01/02/03', { format: 'dd/MM/yy' });
!ambiguous.ok && ambiguous.error; // → { code: 'temporal.ambiguous_format', path: [] }

const read = parsePlainDate('01/02/69', format);
read.ok && read.value.year; // → 2069
```

Use ASCII digits. Each field appears once at most. Separate `M`, `d` and `H` from the next digit or token. `SSS` requires `ss`. A date needs a year, month and day. A time needs hours and minutes. The 100-year window starts at `pivotYear` (an integer from 0 to 9900).

For `temporal.invalid_format`, fix the format first. For `temporal.format_mismatch`, look at the input from `params.index`, a zero-based offset. Both strings are limited to 64 UTF-16 code units. A longer input gives `temporal.too_long`.

## A wall clock in a zone

A clock change can skip a local time or make it occur twice. The default is to reject both cases. Choose a policy only if your application can decide which instant to use.

```ts
import 'temporal-polyfill/global';
import { parseZonedDateTime, type Disambiguation, type ParseZonedOptions } from '@yaltaan/temporal';

const timeZone = 'America/New_York';

const missing = parseZonedDateTime('2024-03-10T02:30:00', { timeZone });
!missing.ok && missing.error; // → { code: 'temporal.nonexistent_time', path: [] }
const repeated = parseZonedDateTime('2024-11-03T01:30:00', { timeZone });
!repeated.ok && repeated.error; // → { code: 'temporal.ambiguous_time', path: [] }

const disambiguation: Disambiguation = 'compatible';
const options: ParseZonedOptions = { timeZone, disambiguation };
const decided = parseZonedDateTime('2024-03-10T02:30:00', options);
decided.ok && decided.value.hour; // → 3
```

Keep `reject` to ask for a correction. For a repeated time, `earlier` and `later` select the first and second occurrence. For a missing time they shift it back and forward by the gap. `compatible` chooses the first occurrence or shifts forward.

## The boundary with `Date`

Supply `timeZone` in both directions. `fromDate` gives a `ZonedDateTime` for the same instant. `toDate` takes a `PlainDate` at the start of its day or a `PlainDateTime` in that zone. Check `ok` before using the result. For a `ZonedDateTime` or an `Instant`, use `new Date(value.epochMilliseconds)`.

```ts
import 'temporal-polyfill/global';
import { fromDate, toDate } from '@yaltaan/temporal';

const tokyo = fromDate(new Date(0), { timeZone: 'Asia/Tokyo' });
tokyo.ok && tokyo.value.hour; // → 9

fromDate(new Date(Number.NaN), { timeZone: 'Asia/Tokyo' }).ok; // → false
const unknown = fromDate(new Date(0), { timeZone: 'Mars/Olympus' });
!unknown.ok && unknown.error; // → { code: 'temporal.invalid_time_zone', path: [] }

const date = toDate(Temporal.PlainDate.from('2024-03-10'), { timeZone: 'UTC' });
date.ok && date.value.toISOString(); // → '2024-03-10T00:00:00.000Z'
```

## Units

`startOf` and `endOf` preserve the kind of value. For a week, supply the first day explicitly. In a time zone, a day starts at its first valid instant. In Havana on 10 March 2024 that was 01:00.

```ts
import 'temporal-polyfill/global';
import { endOf, startOf, type CalendarUnit, type DatedValue, type WeekOptions } from '@yaltaan/temporal';

const date = Temporal.PlainDate.from('2024-05-15');

const unit = 'quarter' satisfies CalendarUnit;
const monday: WeekOptions = { firstDayOfWeek: 1 };
const weekStart = <T extends DatedValue>(value: T) => startOf(value, 'week', monday);

startOf(date, unit).toString(); // → '2024-04-01'
endOf(date, 'month').toString(); // → '2024-05-31'
weekStart(date).toString(); // → '2024-05-13'
startOf(date, 'week', { firstDayOfWeek: 7 }).toString(); // → '2024-05-12'

const havana = Temporal.ZonedDateTime.from('2024-03-10T12:00:00[America/Havana]');
startOf(havana, 'day').hour; // → 1
```

Use the next start as the exclusive end of an interval. `endOf` gives the last date for a `PlainDate` and the last nanosecond for a date with time. For a week, use 1 for Monday through 7 for Sunday. When the unit is only known as a `CalendarUnit`, give `firstDayOfWeek` too: the other units do not read it. Quarters require the ISO or Gregorian calendar.

## Business days

Supply both `weekend` and `holidays`. `businessDaysBetween` includes the start, excludes the end and negates the count for the reverse trip. `addBusinessDays` starts counting on the next or previous day. Zero leaves the date unchanged.

Both operations refuse more than a million days or 100,000 holidays. `days` is a whole number: anything else is a `RangeError`. For `temporal.no_business_day`, leave at least one weekday open. `isBusinessDay` tests one date and simply returns `false` for a closed day.

```ts
import 'temporal-polyfill/global';
import { addBusinessDays, businessDaysBetween, isBusinessDay, type BusinessCalendar } from '@yaltaan/temporal';

const calendar: BusinessCalendar = { weekend: [6, 7], holidays: [Temporal.PlainDate.from('2024-05-01')] };
const tuesday = Temporal.PlainDate.from('2024-04-30');

isBusinessDay(tuesday, calendar); // → true
isBusinessDay(tuesday.add({ days: 1 }), calendar); // → false

const next = addBusinessDays(tuesday, { ...calendar, days: 1 });
next.ok && next.value.toString(); // → '2024-05-02'

businessDaysBetween(tuesday, tuesday.add({ days: 7 }), calendar); // → { ok: true, value: 4 }
addBusinessDays(tuesday, { weekend: [1, 2, 3, 4, 5, 6, 7], holidays: [], days: 1 }).ok; // → false
```

## A stay in a room

Two dates typed in a form, each issue on its own field, a room that may already be taken, the nights left in the season and the day a payment is due: [`examples/recipes/book-room.ts`](../../../examples/recipes/book-room.ts).

## What it does not do

- Time zones, daylight saving, calendars: Temporal does them.
- Formatting: `Intl.DateTimeFormat` does it, and its output follows a locale, not a pattern.
- Other time zones than the platform's data: a difference in time zone data is a difference in the answer.
- Reading other texts than its own into a field: `temporalCodec` refuses `12:30`, `PT1H` or the JSON of a `Date`. It says that a text is not the one it writes, not why.

Moving from dayjs, with what each one answers: [the comparison](../../comparisons/dayjs.md) and [what each costs](../../comparisons/dayjs-measures.md). Every function: [the reference](../../reference/temporal.md); every issue: [the codes](../../issue-codes/temporal.md).
