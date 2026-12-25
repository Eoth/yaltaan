# ADR 0063 — Count the cost of the types on smaller projects, side by side

- Date: 2026-12-22
- Status: accepted (technical choice; no dependency)
- Replaces: the sizes of the projects of [ADR 0014](0014-type-cost-harness-and-typescript-6.md) and [ADR 0058](0058-type-check-work-in-instructions.md), and the ceilings of `path` of [ADR 0038](0038-typed-paths.md); what they judge stands

## Context

Each usage of `bench/types/usages/` adds four checks of a project to the gate, two compilers and two sets of options, a check of 2,000 files, and two counts under cachegrind. With four usages the step takes 34 to 56 s, for a wish of 10 s; a fifth usage, the types of the bridge or of a new package, adds as much again. The step is the longest of the gate that reads no test.

## Options

1. **Do nothing.** Rejected: the step grows with each public type worth a usage, and a step that costs a minute is one that gets skipped.
2. **`tsc -b` over a project for each usage.** One process for TypeScript 6.0, but one count for the whole build: a usage has no figure of its own. Rejected.
3. **The API of TypeScript 6.0**: one process for each set of options, a program and a checker for each project, the parsed standard library shared. Its counts are those of `tsc6 -p`, to the unit. Kept.
4. **Smaller projects.** Kept, for what the measures below show: past ten files, a file added costs the same. A project five times smaller has a shorter chain of imports, and a cost that grows along it would leave the count: the tree is made deeper instead, each file importing the one of half its number where it imported the one ten times lower.
5. **One count under cachegrind for each usage, without its smaller project.** Half the counts, but the start of the compiler and the reading of the standard library would weigh on each, and move with their versions. Rejected without a measure.

## Decision

- The reference project has 400 files, and not 2,000. Its models stand eight one above the other, where those of 2,000 files stood four; five in the 40 files from which a work is read.
- The work of a file is the difference between 10 and 40 files with a usage, 10 and 210 without any.
- TypeScript 6.0 runs once for each set of options, through `scripts/lib/type-count-ts6.ts`; TypeScript 7 is started as the native program it is, without the Node that wraps it.
- Every check and every count runs side by side, as many at once as there are processors. The check time printed is that of a loaded machine: it judges nothing since ADR 0058.

## Measurements

On 2026-12-22 for the durations and on 2026-12-25 for the counts, Ubuntu 26.04 x64, Node 24.21.0, TypeScript 7.0.2 and 6.0.3, valgrind 3.26.0, twenty threads.

- **What a usage adds** to a file is what it added before, to the unit, for `form`, `form-array` and `schema-object`. The usage `path` lists the paths of the models, which now stand one above the other twice as many times: 23,067 instantiations under TypeScript 7 where it was 17,031, 9,880 under 6.0 where it was 7,602, for the same types. Its ceilings are set again a tenth above, 25,400 and 10,900.
- **From 10 to 2,000 files**, at 40, 400 and 1,000, each file added counts for the same instantiations, to the unit: 55 without a usage, 973 with `form`, 1,095 with `form-array`, 1,112 with `schema-object`. With `path`, 941, 888, 911 and 834: it follows which files each thread of the compiler takes.
- **The work of a file**, in files of the reference, five measures on a loaded machine: `path` 12.02 to 12.06, `form-array` 6.58 to 6.78, `form` 6.01 to 6.07, `schema-object` 5.72 to 5.78. The widest holds in 20 points of a hundred, some 3 %. The ceiling of `path` goes from 8.7 to 13.2, a tenth above; the others stand.
- **Duration** of the step: five passes on a quiet machine, 7.05, 7.06, 7.65, 8.04 and 8.90 s, for 71 to 83 s of processor; 13 to 18 s beside thirty other processes.

## Consequences

- A usage more adds some 15 s of processor, a second or two on the clock.
- On a machine of four processors, such as a runner of GitHub, the step takes the processor time divided by four, some 20 s.
- **Not seen**: a cost that only shows past 40 files with a usage, or whose instantiations grow past 400. None of the usages measured has one.

## To undo it

Put the former sizes back in `REFERENCE_FILES` and `COUNTED_FILES` of `scripts/type-cost.ts`, the tenth in `scripts/lib/type-project.ts` and the ceilings of `path`, and record the counts again. Five minutes.

## Review condition

A file added that costs more in a large project than in a small one; a version of TypeScript 6 whose API counts otherwise than its command.
