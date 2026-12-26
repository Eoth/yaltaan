# ADR 0106 — Keep the full Temporal value in a form

- Date: 2026-12-26
- Status: accepted; the text of a `ZonedDateTime`, the list of classes and the name `TemporalField` are replaced by [ADR 0133](0133-promote-temporal-schema.md)

## Context

A decoded field must survive a write and another read under [ADR 0094](0094-reversible-schemas.md). The package graph of [ADR 0011](0011-dependency-graph-check.md) excludes even a type import from the schema package. The application already knows which schema constructors and which Temporal implementation it uses.

## Options

1. **Native JSON and `from`.** Fine for an instant. Two different reference dates or two different durations can give the same string.
2. **Import the schema package in a separate module.** A bundler can drop it, but the manifest and declarations would still add an edge.
3. **Take the four schema functions as an argument.** The application chooses the constructors. Its codec supplies the type evidence for a reversible field. One conversion per direction handles the differences between value kinds.

## Measurements

On 2026-12-26, run with `node --input-type=module` on Node 26.12.1, with `T` set in turn to native Temporal, temporal-polyfill 1.0.8 and @js-temporal/polyfill 0.5.1. All three gave the same results.

```js
const month = new T.PlainYearMonth(2023, 1, 'iso8601', 23);
const date = new T.PlainMonthDay(3, 14, 'iso8601', 1997);
for (const x of [month, date]) {
  const y = x.constructor.from(x.toString({ calendarName: 'always' }));
  console.log(x.equals(y), y.toString({ calendarName: 'always' }));
}
const span = new T.Duration(0, 0, 0, 0, 0, 0, 2, 1345, 4567, 7890);
console.log(T.Duration.from(span.toString()).milliseconds);
```

Both comparisons were false. The day became 1, the year 1972 and the milliseconds 349.

On the same day, after `bash scripts/build.sh`, `node scripts/size-report.ts` gave the same hashes for both existing imports. The layer weighed 1,486 / 1,503 bytes and the main entry 2,949 / 2,969 bytes (brotli, esbuild / Rollup). Running `bundleScenario` and `measure` with the main scenario's source replaced in memory by `export * from '@yaltaan/temporal/schema';` gave 692 / 677 bytes, then 670 / 691 with a single prototype check and a common exit for invalid spellings. Only the schema and shared modules of the Temporal package contributed code.

## Decision

Option 3. Import `temporalCodec` from `@yaltaan/temporal/schema`. Give it a Temporal class name and the application's `string`, `transform`, `refine` and `codec`. Build a synchronous reversible string field against the Temporal installed at construction. Use one implementation throughout, as in [ADR 0037](0037-temporal-package.md).

| Kind | Canonical string |
|---|---|
| PlainDate, PlainDateTime, PlainTime, Instant | Temporal's default string. |
| PlainYearMonth, PlainMonthDay | The full reference date with the calendar always shown. Read the ISO fields into the constructor. |
| ZonedDateTime | The UTC instant followed by the zone in brackets and the calendar annotation. An offset rounded to minutes need not identify a historical instant. |
| Duration | Ten comma-separated numbers in constructor order, years through nanoseconds. Carrying a unit would change the fields compared by core. |

For a value of the named class, reading its encoding must give an equal value under Temporal's `equals`, or the same ten fields for Duration. The reverse law holds for each accepted string. Accept only strings of at most 256 UTF-16 code units which the implementation can read and write back verbatim. The bound leaves room for signed years, nanoseconds, zone and calendar names, or ten signed numeric fields. The string schema checks type and length before conversion. A malformed or noncanonical string fails the refinement at the field path. The schema package checks the inverse on every write. A value of the wrong class makes the inverse throw and the writer returns `schema.unreadable`.

## Consequences

There is no new runtime or declaration dependency. A form can use all eight value classes and the normal issue paths. Use the same calendar support and time-zone data to read and write. Values from another implementation, subclasses, altered instances and implementation defects are outside the guarantee. The platform or polyfill still owns its time-zone caches. These strings are a storage format. Use a declared format reader for human input.

## Review condition

A supported implementation fails to round-trip a value in this domain, a form needs another wire format, or the schema package offers a public protocol for supplying a conversion without importing it.
