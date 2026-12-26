# ADR 0078 — `@js-temporal/polyfill` under test262 and under the laws of the package

- Date: 2026-12-26
- Status: accepted

## Context

[ADR 0005](0005-temporal-as-a-platform-peer.md) recommends `temporal-polyfill` and promises tests on `@js-temporal/polyfill` for as long as it remains widely installed. [ADR 0035](0035-test262-judge.md) judged the first only, and nothing was said of the second. It is still widely installed: 5,930,696 downloads from npm in the week from 2026-12-18 to 2026-12-24, and 10,051,341 for `temporal-polyfill` (`https://api.npmjs.org/downloads/point/last-week/<package>`), where ADR 0005 read 4.3 and 4.8 million in October. Its last version, 0.5.1, is of March 2025.

## Options

1. **Native, or do nothing**: take the promise back. An application that has this polyfill would learn from its users what does not work. Rejected while nearly six million installations a week say that it is there.
2. **A development dependency.** Two more packages in the lockfile (`jsbi` with it), installed by every contributor, for a polyfill that nothing here recommends. Rejected.
3. **A pinned target of the judge**, fetched into the user's cache as Node and test262 are, its files checked against a sum. Kept.

Which of its builds: the module, `dist/index.esm.js`, with `jsbi` beside it, is what Node and the bundlers load. `dist/index.umd.js`, for a script element, is compiled for older engines and fails 249 more tests. The first is judged.

## Decision

- `scripts/test262.sh` pins `@js-temporal/polyfill` 0.5.1 and `jsbi` 4.3.2 by the sum of the files they hold, and `scripts/test262.ts` runs it as `js-temporal`, with its table in `docs/test262/js-temporal.tsv`. It installs nothing by itself: the judge does what its own `lib/init.ts` does for the same tests.
- `scripts/temporal-laws.ts` runs every law of `@yaltaan/temporal` on it, on the pinned Node, beside the native Temporal for those that mix two implementations.
- Both runs are skipped when nothing they read has changed since the last green run on the machine. The key of the laws is the tests as they are built, with all they import.
- **What it gets wrong is written, not corrected**: `@yaltaan/temporal` computes nothing itself ([ADR 0037](0037-temporal-package.md)). One law has an exception on this polyfill, of three days, and a test holds the defect: it fails if a version repairs it.
- A test of test262 has 600 seconds, where it had 60: that limit is of the time that goes by, and the slowest test, 8 s of processor time on this polyfill, went over it on a loaded machine and was counted as not passed.

## Measurements

On 2026-12-25 and 2026-12-26, Node 26.12.1, ICU 78.3, time zone data 2026e, test262 `0b4e0812`.

| Implementation | Passed, of 6,634 | Not passed: ISO calendar and the rest of the language | Not passed: `intl402` |
|---|---:|---:|---:|
| native Temporal | 6,607 | 10 | 17 |
| `temporal-polyfill` 1.0.8, `full` entry | 6,612 | 8 | 14 |
| `@js-temporal/polyfill` 0.5.1 | 5,395 | 37 | 1,202 |

- **The 1,202**: 998 are about eras and months of other calendars, whose rules and names changed after its last version and which newer ICU data name otherwise; 85 are a difference in months or days in those calendars; the others are offsets with seconds, formats, dates at the limits, and changes of clock close together. The 37: offsets such as `+00:0000` that it accepts, the order in which options are read, `PlainYearMonth.add` with days, rounding of durations.
- **The archives** are those npm publishes: their SHA-512 is `hloP58zR…nKwFQ==` and `9fqMSQbh…YMkIew==`, the `dist.integrity` of the two versions, and the sum of their files, computed apart, is the one pinned.
- **Second method**: the 1,239 tests that do not pass and 300 drawn among the others, each in a plain Node process that imports the module as npm publishes it, without a `vm` context nor a bundler: 1,539 of 1,539 agree. The names of its classes, read in such a process, had shown that esbuild renames a class that speaks of itself (`_Duration`), which two tests read: the judge now keeps the names.
- **The table does not move with time**, though the polyfill reads the date to know how far to look for a change of clock: the same rows with the clock 2, 5 and 12 years ahead.
- **Laws**: 49 on this polyfill, all green on Node 26.12.1, and on Node 24.21.0 by hand; eight more draws of the laws on dates and on reading, all green.
- **Every change of clock** of 418 zones from 1850 to 2100, 42,015 of them, compared with the native Temporal at 1,219,815 points (`startOf` and `endOf` a day, `toDate` with each `disambiguation`, the offset): nine points differ, all on 8 October 2000 or the day before it, in `America/Boa_Vista`, `America/Noronha` and `America/Recife`. The clock skipped midnight and went back a week later; the polyfill looks for the next change by steps of two weeks, sees none, and answers with 2001 or throws a `TypeError`. test262 names it, `startOfDay/transitions-close-together`.
- **Calendars**, 60 days drawn from 1870 to 2070 for each, then 1,500 for those it reads, on Node 26.12.1, the 60 on Node 24.21.0 too: the Chinese, Dangi, Coptic and Ethiopic calendars throw a `RangeError` on every day; the twelve others give the year, month, day, and starts and ends of month and year of the native Temporal, and other eras.
- **Time**, in microseconds of processor, native, `temporal-polyfill`, this one: `PlainDate.compare` 0.7, 0.1, 2.3; `parsePlainDate` 0.9, 1.5, 1.6; `fromDate` 1.1, 1.0, 1.3; `startOf` a month in a zone 1.8, 3.6, 30. 100,000 equal intervals merge in 0.23, 0.04 and 0.78 s.
- **Types**, TypeScript 7.0.2 and 6.0.3: a value typed by its own declarations is refused by the functions of the package, whose types are those of the language; the global set by a cast compiles under both.
- **The gate**, on a machine at work: the step of test262 takes 54 s where it took 33 s when an input changed, and 0.6 s as before when none did; the laws take 28 s, and 1.3 s when nothing they read changed.

## Consequences

- The promise of ADR 0005 holds, and [the README of the package](../../packages/temporal/README.md) says what an application on this polyfill must set and cannot do.
- CI, whose cache is empty, always pays both runs, and downloads 0.85 MB more.
- What this does not see: this polyfill on Node 22, Safari and iOS, where the ICU data differ, and its script build.

## Review condition

Fewer than a million downloads a week, or a tenth of those of `temporal-polyfill`: the promise ends, and the target goes. A new version of it: the pin is raised, the table read, and the exception of the law with it.
