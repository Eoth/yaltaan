# ADR 0133 — Promote `@yaltaan/temporal/schema` to stable, a zoned time written with its clock

- Date: 2026-12-26
- Status: accepted
- Replaces: of [ADR 0106](0106-temporal-codecs.md), the text of a `ZonedDateTime`, the list of classes left open and the name `TemporalField`; the rest stands

## Context

[ADR 0106](0106-temporal-codecs.md) decided a codec between a string and each of the eight value classes of Temporal, built from functions that the application supplies. [ADR 0127](0127-promote-schema.md) promoted those functions. The texts it writes are a storage format: data written today is read by a later version, so that a text cannot change after the promise. A second reader looked for what only a major version would repair, and found one text and one type.

A `ZonedDateTime` was written as its instant and its zone. Zones change their rules: the time zone data of Node 24.21.0 (2026c) and of Node 26.12.1 (2026e) differ on Winnipeg in November 2026. An appointment saved for 09:00 by the first was read at 10:00 by the second, as a valid value, and its text no longer had the hour that had been agreed.

## Options

1. **Native JSON.** `toJSON` gives `2026-11-05T09:00:00-06:00[America/Winnipeg]`, and `from` refuses it once the offset is another one. It leaves out the calendar on some engines, and near 39 of 588,336 changes of clock from 1800 to 2100, all before 1953, the offset rounded to a minute names another instant.
2. **Keep the instant, and say so.** The writer never fails and the reader never refuses. The hour moves in silence, and nothing stored can tell that it did.
3. **Write the clock, the offset, the zone and the calendar, and the instant only where that text names another time.** The text of Temporal, which other systems read. A reader whose rules differ refuses the text, which still has the hour and the instant.

## Measurements

On 2026-12-26, Node 24.21.0 with `temporal-polyfill` 1.0.8, Node 26.12.1 with its own Temporal, after `bash scripts/build.sh`.

| Criterion of §10.5 | Command and result |
|---|---|
| API and contracts | `node scripts/check-contract-tags.ts` covers the two exports. TypeScript 7.0.2 and 6.0.3 name the codec in a declaration, and refuse a class that the types of the platform would gain |
| Nominal and boundary tests | `node --import ./scripts/test-env.ts --test packages/temporal/src/schema*.test.ts` gives 0 failed on the polyfill and on the native Temporal; `node scripts/temporal-laws.ts` plays the same laws on `@js-temporal/polyfill` 0.5.1 |
| Properties | Any instant in four zones, every change of clock of five zones before 1980, every calendar of `Intl` that the platform builds, any duration. Apart from these tests, 26,645 to 32,861 values of the eight classes on each of seven pairs of engine and implementation came back equal, and none of 28,416 hostile texts was read or took a millisecond |
| Planted faults | `node scripts/mutate.ts temporal/src` plants 844 faults in the package: 814 caught by a test, 26 by their cost, 4 equivalent and 0 missed |
| Adversarial declarations | Every synchronous category is tested. What a function supplied throws is thrown on as it is |
| Bundle budget | `temporal-codec` weighs 701 / 686 B (esbuild / Rollup), for a limit of 750 B |
| Benchmark | None: a field is read or written once, and its time is that of Temporal |
| Documentation | [English](../guide/en/temporal.md#saving-a-form) and [French](../guide/fr/temporal.md), with what it does not do |
| Real case | `node --test examples/recipes/keep-appointment.test.ts`: an appointment kept, and the choice offered when its zone changed |

## Decision

Option 3. Both exports are `@stable`.

- A `ZonedDateTime` is written `2025-11-05T09:00:00-06:00[America/Winnipeg][u-ca=iso8601]`, the calendar always shown. Where Temporal does not read that text back as the same time, it is written from its instant, `…Z[zone][u-ca=calendar]`. One text a value, and one value a text, as before.
- The eight names are a closed list. A class that Temporal gains is refused by the type and by the function, until a minor version writes it. Before, it was accepted, and nothing it built could be read.
- The type is `TemporalCodec`, after `temporalCodec` and `Codec`: a field is something else in `@yaltaan/form`.
- The functions supplied are those of `@yaltaan/schema`. The parameter stays structural, for the graph of packages; the type of the result promises nothing for others.

## Consequences

A text saved before the rules of its zone changed can be refused, with `schema.refinement` on its field. The application chooses, with the text in hand: `from(text, { offset: 'ignore' })` keeps the hour, `{ offset: 'use' }` the instant. The guide shows it.

A minor version may write a ninth class, say why a text was refused, or read more spellings. Nothing written today stops being read.

## Review condition

Those of ADR 0106: an implementation that does not give a value back, a form that needs another text, a public protocol of the schema package for a conversion.
