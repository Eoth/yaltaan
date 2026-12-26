# ADR 0086 — Promote `@yaltaan/temporal` to stable, its list of codes closed

- Date: 2026-12-26
- Status: accepted

## Context

[ADR 0037](0037-temporal-package.md) decided the package: intervals, declared formats, the boundary with `Date`, units and business days, on whichever Temporal the platform has. It names `Path` and `Result`, both stable. The subpath of codecs that is to come (T4.4) has its own contract and is not part of this record.

One question was left. Every failure is a `TemporalIssue`, a union of thirteen codes, each with its parameters: may a minor version add a fourteenth? [ADR 0019](0019-issue-and-code-registry.md) lets a package add codes freely, and `Issue.code` is a `string`. This union is narrower: an application that writes a `switch` over it, complete today, is told by the compiler that nothing is left out.

## Options

1. **A minor version may add a code.** The day a reader of durations arrives, every complete `switch` stops compiling, for a function its application does not call.
2. **The union is closed: a code more is a major version.** A function to come whose failures are not among the thirteen returns a union of its own.
3. **`TemporalIssue` becomes `Issue`.** Nothing to break, and nothing checked either: the parameters of a code (`at`, `maximum`) would be read as `unknown`.

## Measurements

On 2026-12-26, Node 24.21.0, `temporal-polyfill` 1.0.8, after `bash scripts/build.sh`.

| Criterion of §10.5 | Proof for `@yaltaan/temporal` |
|---|---|
| Contract tags | `node scripts/check-contract-tags.ts`: 31 exports, 18 of them functions |
| Bundle budget | `node scripts/size-report.ts`: every function, 2,945 / 2,962 B brotli, esbuild / Rollup, budget 3,000 B |
| Adversarial categories tested | `node scripts/check-adversarial.ts` on the records of the test run: none deferred |
| Property tests | `node --test packages/temporal/src/*.test.ts`: laws on drawn dates, zones and lists, on the polyfill and on the native Temporal of Node 26; the ISO reader against a regular expression and Temporal together |
| An outside judge | [test262](0035-test262-judge.md) for the two implementations; [161,636 cases](../comparisons/dayjs.md) against dayjs, with java.time as the referee |
| Planted faults | `node scripts/mutate.ts temporal/src`: 754 faults, 725 caught by a test, 25 by their cost, 4 equivalent, none missed |
| Benchmark | [What each side costs](../comparisons/dayjs-measures.md): bytes, and instructions per call against dayjs, the native Temporal and the polyfill |
| Complete documentation | [English](../guide/en/temporal.md) and [French](../guide/fr/temporal.md), with what it does not do |
| Real case | `examples/recipes/book-room.ts`: a stay typed in a form, the nights taken, those left in the season, and the day a payment is due |

The judge of planted faults read `packages/core` alone; it now reads this package too, and a package whose `src` no folder divides is one module. On its first run it missed 35 faults of 798. Most were in code that asked twice, and is gone. The others were laws that saw too little: two lists of spans were compared by a text that is the same for every span, an intersection with nothing in common could come back as a span that ends before it starts, and the refusal of a quarter outside the ISO and Gregorian calendars returned before it checked anything.

The review of the API found two things that were not said. Two time zones can name one instant: when two bounds are equal, the one kept is that of the first interval given, and that of `within` for a gap. And an empty interval hid what stood beside it: `overlaps(emptyInterval, value)` answered `false` for a value that is no interval, where it now throws, as the other functions do.

## Decision

Option 2. The main entry of `@yaltaan/temporal` is `@stable`, all its exports.

- The tokens of a format, the ISO form read without one, the limits (64 code units, 1,000,000 intervals or days, 100,000 holidays), the codes and their parameters are part of the contract.
- A token this list lacks is `temporal.invalid_format` today, and can be read by a minor version: no text accepted changes its meaning.
- What the platform answers is not: a difference in time zone data or a calendar is a difference in the answer.

## Consequences

From the first major version, a change of these exports is a major version. Until then nothing is published, and the tag can be taken back by a record.

## Review condition

Those of ADR 0037; Temporal in every core browser for 30 months, when the polyfill leaves the guide; a function to come whose own union of codes makes its callers write twice what one would say.
