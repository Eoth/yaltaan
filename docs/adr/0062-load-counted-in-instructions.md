# ADR 0062 — Count what an import costs to load, in thousandths of a reference

- Date: 2026-12-22
- Status: accepted (technical choice; no dependency)

## Context

ARCHITECTURE.md §9.1 promised the time each import scenario takes to parse and to run at a cold start, and nothing measured it. The bytes answer for the first part only: V8 compiles a minified byte of any of them for 200 to 260 instructions. They say nothing of a module that works when it is loaded, a table filled at the top level or a class built for nobody, which every start of every application pays.

Nothing had ever run the scenarios either: one of them, a form, threw at its first line, and its bytes were measured all the same.

## Options

1. **Do nothing.** Rejected: the promise stands in the design, and the form shown above.
2. **The clock**, each scenario in new processes. The median of 41 loads repeats within some 5 % on a quiet machine, and moves by half beside a compilation: a verdict of the gate cannot stand on it (ADR 0058). Kept as the second method, by hand.
3. **The instructions under Callgrind**, as for the growth of the published costs (ADR 0057), but with the engine as an application has it: the compilation as lazy as it is, the compilers on. Kept.

For the threshold: a ceiling written by hand for each scenario, as for the bytes, asks for a decision each time and for figures nobody can guess; the record of the last count, with a tolerance, asks for an explanation when it moves. The second is kept.

## Decision

- `scripts/check-load.ts` bundles each scenario of `bench/size/` with esbuild, as the size report does, then each sub-path published that no scenario imports, whole, and loads each bundle twice in a process of Node: what V8 does to compile the module, then what its evaluation does. The least of each is kept. What the bundle leaves out, Angular, is loaded before and not counted.
- Both are given in **thousandths of the compilation of the polyfill of Temporal** (`references/temporal-polyfill`, 56 kB minified), counted in the same process. The unit moves with the version of Node as the counts do.
- `docs/load-baseline.tsv` records them. The gate refuses a count that leaves the record by more than a tenth and two units, up or down, until `--update` writes it, in a commit that says why. What moved by less keeps its record, so that small rises add up: they are refused once together they pass the tenth.
- Rollup's bundles are not counted: their bytes stand within 4 % of esbuild's.

## Measurements

On 2026-12-22, Node 24.21.0, valgrind 3.26.0:

| Scenario | Compile | Run | By the clock: compile | run |
|---|---:|---:|---:|---:|
| `core-ten-primitives` | 63 | 0.5 | 74 | 2 |
| `temporal-package` | 108 | 3 | 127 | 6 |
| `schema-login` | 46 | 64 | 67 | 98 |
| `rules-five` | 59 | 87 | 77 | 113 |
| `form-realistic` | 297 | 710 | 302 | 730 |
| `form-array` | 381 | 617 | 376 | 700 |
| `references/valibot-login` | 45 | 30 | 66 | 46 |
| `references/preact-signals` | 78 | 11 | 91 | 19 |
| `references/temporal-polyfill` | 1,000 | 221 | 1,000 | 334 |

- **By the clock**, the median of 41 loads, each in a new process: the same order, and figures within a seventh for the two forms, whose parts take 0.8 ms and more. Below, some 0.05 ms that every load pays weighs more, and the run of the polyfill takes half as much again as its instructions say. The unit is 2.6 ms of this machine, so the form of the pilot, compiled and built, takes 2.7 ms.
- **Repeated**, all of them within the tolerance on Node 24.21.0 and on Node 26.12.1; 37 s of processor.
- **Seen red**: a bundle that fills an array of 20,000 squares when it is loaded.

## Consequences

- Importing a sub-path of `core`, of `temporal` or the bridge runs some 3 thousandths at most, 8 µs: nothing works at load time. It is now a fact the gate holds.
- A login schema costs twice valibot's to build (64 for 30), and the form of the pilot twice what its code takes to compile. Neither is judged here: they are what to look at if a start is found slow.
- **Not seen**: the download and the disk; another engine than V8; a slower machine, where the milliseconds are multiplied and the ratios are not; the load of the framework.

## To undo it

Remove `scripts/check-load.ts`, `scripts/lib/load-runner.ts`, their test, the gate step and `docs/load-baseline.tsv`. Ten minutes.

## Review condition

A count that moves by more than a tenth between two versions of Node for the same bundles; or a clock that contradicts the order of two scenarios.
