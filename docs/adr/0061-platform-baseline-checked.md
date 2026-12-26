# ADR 0061 — Check the platform baseline with web-features, a development dependency

- Date: 2026-12-22
- Status: accepted (technical choice; a development dependency, never published)

## Context

ADR 0004 lets a published package use an interface of the platform only when it is Widely available, and has the library give up a function once the platform does its work. Both were held by reading: a table copied by hand into ARCHITECTURE.md §4 in October, from web-features 3.42.0, and nothing on the code. Two lines of that table have become wrong since, by their own dates: `Intl.Segmenter` and `AbortSignal.timeout` are Widely available. ADR 0004 already says what comes next: the table as a data file, checked against `web-features` by the gate.

## Options

1. **Do nothing.** The table ages in silence, and an iterator helper used in the core shows as an error in a browser two years old. Rejected.
2. **`lib` of TypeScript as the judge**: the compiler refuses what is newer than the target. It dates the language by year and the interfaces of a browser not at all, and it says nothing of the browsers: `Promise.try` and `Set.prototype.union` come with ES2025, before they are Widely available. Kept for the syntax only.
3. **`@mdn/browser-compat-data`, with the rule of Baseline written here.** 18 MB, and a second definition of Widely available to maintain. Rejected.
4. **A plug-in of a linter** (`eslint-plugin-compat`, `@eslint/css`…): the repository has no linter, and the interfaces of a value (`list.values().map`) need the types. Rejected.
5. **`web-features` 3.50.0 as a development dependency, and the interfaces read with the types.** Kept.

## Decision

- [docs/native.tsv](../native.tsv) holds, for each need, what the platform calls it, the keys of its interfaces in the data of MDN, the lines of Node that miss them, and what the library adds. `node scripts/check-platform.ts --update` makes the table of ARCHITECTURE.md §4 from it, and names each line whose status has changed: a change to Widely available is the moment to look at what the library has in its place.
- The gate compares the table, and judges the code: every property, function and class that the TypeScript declarations of the platform hold and that `packages/{core,schema,rules,form,temporal,angular}/src` uses must be Widely available, or it is refused with its file and line. An interface that the data does not know is refused too, but for the fields of a record given by a function that is judged (`Intl.SegmentData.segment`).
- A pattern (`const { escape } = RegExp`) is judged where it is declared, by the type of what it takes apart. On the left of an assignment, or of the `of` of a loop that declares nothing, one that reads a property is refused as such: the code has none, and the compiler does not say what each of its names takes.
- One exception, that of ADR 0005: Temporal, in `packages/temporal` alone.
- The lines of Node are judged by Node itself: a test looks for each key on the line that runs it, and CI runs the three of them.
- The version of `web-features` is raised as any other dependency is, and before each major release.

## Measurements

On 2026-12-22, with `web-features` 3.50.0:

- one package, no dependency, no install script, 5.1 MB, Apache-2.0, published by the WebDX group of the W3C; 103 → 104 packages in the lock file;
- 170 interfaces used in 24 files, all in the baseline but Temporal; 3.6 s of processor;
- refused when planted: `list.values().map(…)`, `const { escape } = RegExp`, `one['union'](one)`, `Promise.try`, `document.startViewTransition`, and `Temporal` in the core.

## Consequences

- The table is dated by the version of the data and no longer by hand. The data of 3.50.0 was made before 2026-12-11: it still says that the methods of `Set` are Newly available. The next version will move them, and the check will name them.
- **Not seen**: an interface read from a value of type `any`, or by a name that its type does not tell; the options of a function (`Intl.NumberFormat` with `roundingMode`), which the data often knows and the types do not tell apart; a behaviour that a browser has wrong while the data calls it supported; the browsers that Baseline does not follow.

## To undo it

Remove `scripts/check-platform.ts`, `scripts/lib/platform.ts`, their test, the gate step and the dependency; the table stays, written by hand again. Fifteen minutes.

## Review condition

Baseline redefined by the WebDX group; `web-features` no longer publishing the status of each interface (`by_compat_key`); or an interface found missing from a browser of the baseline after the check accepted it.
