# ADR 0058 — Judge the work of the type check by the instructions of the compiler

- Date: 2026-12-22
- Status: accepted (technical choice; no dependency)
- Replaces: the time budget of [ADR 0033](0033-type-cost-of-the-schema.md) and what [ADR 0014](0014-type-cost-harness-and-typescript-6.md) times; their ceilings of instantiations stand

## Context

The gate judges what the public types cost the type check of an application in two ways. Instantiation counts are exact and catch most regressions, but leave out the relations between types and the overloads a call goes through. For these, ADR 0033 compared check times: a project with the usage in each of its 2,000 files against the same one without, at most +900 %, on the medians of five interleaved passes.

On 2026-11-14, the same code read +706, +738, +744 and +709 % for `form-array` on a quiet machine, then +895 % beside another build; on 2026-12-22, +1,001 %, red, under load. The project without the usage checks in 0.17 s, and a difference of 50 ms moves the ratio by a hundred points. The gate changes its mind on code that has not changed. And it was a coarse alarm in the first place: 80 overloads added to `string`, +29 % of check time, stayed green.

## Options

1. **Do nothing.** Rejected: a gate that turns red by itself is run again until it is green.
2. **More passes, and the least of each side.** The least still follows the clock of a processor that others heat and share, and each pass makes the step longer. Rejected without a measure: the next option does not depend on the clock at all.
3. **The instructions of the compiler.** TypeScript 7 is a native program, which valgrind can count. The gate already uses valgrind ([ADR 0057](0057-count-growth-in-the-interpreter.md)). Kept.
4. **The instructions of TypeScript 6.0 as well.** Its instantiations are judged, its time never was, and nothing asks for more. Not measured.

## Decision

- The harness counts the instructions of TypeScript 7 on two sizes of a project, under `cachegrind`: 10 and 110 files with a usage, 10 and 410 without any. **The difference, for each file added, is the work of a file**, what the compiler does once left out.
- A usage is judged by how many files of the reference project one file with it costs. Its **ceiling**, the row `work` of `bench/types/ceilings.tsv`, stands 10 % over the measure; only a new record changes it, as for the ceilings of instantiations.
- The compiler runs on one thread, without garbage collection nor the preemption of the Go runtime, whose moments follow the clock.
- The check time and the memory of each project are still printed, and judge nothing. The project of 2,000 files with a usage is still checked once, for its instantiations.
- Without valgrind, the rest is checked and the step says that the work is not. A valgrind that is installed and cannot run fails the step.

## Measurements

On 2026-12-22, Ubuntu 26.04 x64, Node 24.21.0, TypeScript 7.0.2, valgrind 3.26.0, `node scripts/type-cost.ts`. In files of the reference project, 1.53 million instructions each:

| Usage | A file, in instructions | In files of the reference | Ceiling |
|---|---:|---:|---:|
| `schema-object` | 9.02 million | 5.87 | 6.5 |
| `form` | 9.35 million | 6.09 | 6.7 |
| `form-array` | 10.20 million | 6.65 | 7.4 |
| `path` | 12.02 million | 7.83 | 8.7 |

- **Ten measures of the same code**, five beside another count on the same cores and five during a whole gate: `path` between 7.79 and 7.86 files, `form` 6.07 to 6.13, `form-array` 6.61 to 6.69, `schema-object` 5.81 to 5.95. The widest holds in 14 points of a hundred, where the former verdict moved by nearly 300.
- **From another folder**, `path` costs 7.71 and 7.75 files: the paths the compiler handles are part of its work, by one or two hundredths.
- **Overloads added to `string`**, which no instantiation count sees, for `schema-object`: 40, 6.74 files; 80, 7.68; 200, 10.46. All refused. `path`, which reads no schema, stays between 7.82 and 7.83.
- **Repeats**: the count of one project moves by 0.2 to 2.3 % between runs, by the seeds of the hash tables of the Go runtime, which nothing sets. From 10 to 110 files, it leaves one point in a hundred on the work of a file.
- **Duration** of the whole step, on eight cores: 34 to 56 s over five runs, where the former one took 71 to 93 s over three.

## Consequences

- The verdict is the same on a loaded machine as on a quiet one, and finer: 10 % over each usage, where the one budget stood 18 % over the heaviest, 39 % over `schema-object`.
- A new version of TypeScript 7 can move the work of all the usages at once. The unit, a file of the reference project, takes most of it out; what is left asks for new ceilings, in the record that changes the version.
- **Not seen**: a cost that only a larger project shows, past 110 files, unless its instantiations grow; what TypeScript 6.0 pays beside its instantiations; the time a person waits, which also depends on how well the compiler shares its work between threads.

## To undo it

Put back `judgeCheckTime` and its passes in `scripts/type-cost.ts`, and drop the `work` rows. Half an hour.

## Review condition

A verdict that changes on the same code; a version of TypeScript 7 that valgrind cannot run; or a usage whose check time grows by half while its work does not.
