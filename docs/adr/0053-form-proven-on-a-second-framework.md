# ADR 0053 — The form is kept on trial, and a second framework decides it before the rest of its lot

- Date: 2026-12-22
- Status: accepted

## Context

ARCHITECTURE.md §7.11 makes `@yaltaan/form` conditional: it exists only if the pilot shows what it adds over the native engines, Signal Forms of Angular 22 and TanStack Form for React. ADR 0052 asks that it be judged against the product a no-go leaves, not against Signal Forms with every check written by hand. That product is now written and rendered (T2.17): the pilot on Signal Forms, reading the library's schema and rules through the bridge, on a page judged by the same 114 interaction and 264 acceptance scenarios as the page of the library's form.

**A no-go has two versions.** The pilot on Signal Forms writes 246 lines of states and actions the product requires and Signal Forms does not give: a value set back is clean again, a field touched while hidden, the server's answers kept until their field changes, warnings that hold nothing back, a discard that keeps a check. An application could write them, or the bridge could give them once for all. 207 of those lines name nothing of the pilot, given list elements identified by `key`. The second version is the honest rival.

**What the form costs.** 2,231 lines of source and 7,091 of tests in `packages/form/src`, and nine tickets still open in its lot. Nothing is published: withdrawing it before the first major version breaks no application.

## Options

1. **Native, or do nothing: Signal Forms on the library's schema and rules, the states left to each application.** No engine to maintain. Each application that needs what the pilot needs writes those lines again: with the native `dirty` and `touched` alone, 97 of the 114 interaction scenarios fail.
2. **No-go, the bridge gives the states.** Under Angular it comes within 31 lines of the library's form (Measurements). It costs a record: with the states, the bridge ships about 2,350 B for a budget of 1,500 B, and ARCHITECTURE.md §7.12 wants an adapter without a state of its own. It serves Angular alone; React would need the same work over TanStack Form.
3. **Go, the whole lot.** The bytes, the times and the type cost favour the form, but the lead in lines all but vanishes against option 2, and what is left to justify an engine, one form for several frameworks, is measured by nothing. Nine tickets and a public API would rest on it. Rejected.
4. **On trial: the proof under React first, the rest of the lot after it (kept).** Two tickets instead of nine before the answer, and the answer is a command.

## Measurements

On 2026-12-21 and 22, Ubuntu 26.04 x64, 12th Gen Intel Core i7-12700H on mains power, Node 24.21.0, Angular 22.3.0, by `node bench/pilot/report.ts` and `mesure node --expose-gc bench/pilot/time.ts 9`. Bytes minified and brotli-compressed, esbuild / Rollup. "States in the bridge" is a trial outside the repository, by a second reader and run again since: the generic lines taken out of `packages/angular/pilot/form.ts` into a module counted as the library's, the scenarios green on it. No command of the repository gives its figures.

| Under Angular, page and form | Library's form | Signal Forms, schema and rules | The same, states in the bridge |
|---|---|---|---|
| Lines an application writes | 1,139 | 1,375 | 1,170 |
| of which neither imports nor types | 1,025 | 1,174 | 991 |
| Page, Angular's core left out | 20,785 / 20,578 | 27,447 / 26,863 | 27,458 / 26,868 |
| Application over an empty one | 30,975 / 30,655 | 44,221 / 43,957 | 44,298 / 43,935 |
| Page without `[formField]` | | 21,412 / 20,770 | 21,384 / 20,734 |
| Application without `[formField]` | | 33,787 / 33,488 | 33,856 / 33,561 |

- **Lines.** Against option 1, 236 fewer. Against option 2, 31 fewer, and 34 more once imports and types are left out. The page of the library's form is the longer of the two (540 lines against 484): it connects its inputs by hand (T6.8).
- **Bytes.** About 13 kB less for a whole application, ten of them `[formField]` and what it brings. Against an application that writes its own directive, as the library's page does, 200 to 600 B less on the page and about 3 kB on the whole.
- **Time**, fastest of nine passes: a letter typed among fifty products 0.68 ms against 2.48, a price 1.14 against 2.52. Both are far under the 16 ms of a frame: no user of this machine sees the difference. Not measured: a slower machine, a browser drawing the page.
- **Type cost**: 7,816 / 7,753 instantiations (TypeScript 7 / 6) against 20,594 / 20,338, the nodes of the library's form not typed as the pilot writes them. **Views drawn again**: the same.
- **What the library's form does not give yet**: an input connected to its node (T6.8), the checks under way dropped when the page closes (T6.9), the fields the schema requires marked so (4 fields of the pilot against 35).
- **React**: nothing. TanStack Form reads the library's schema and rules with no bridge (`tests/interop/tanstack.mjs`); no form of the pilot is written on it.

## Decision

Option 4. `@yaltaan/form` stays, `@experimental`, and the order of its lot changes: the React bridge (T6.4), then the supplier form of the pilot under React (first half of T6.5), before any other ticket of the lot. The native side of that comparison is the strong one: TanStack Form and Signal Forms on the library's schema and rules, the states the product requires given by a module counted as the library's on both.

A command, `node bench/pilot/cross-framework.ts`, then says whether the form stays. It fails unless, for the two applications together, Angular and React, a file they share counted once:

1. every page passes the interaction and acceptance scenarios of the pilot;
2. the library's form takes fewer lines than the two native engines, imports and types left out, templates counted;
3. in each framework, its page ships no more bytes than the native one that connects its inputs by a directive or component of the application;
4. the budgets of the form and of its bridges hold.

If it fails, the form is withdrawn before the first major version: `packages/form`, `signalsOf` and the tickets of its lot go; the schema, the rules, `validateRules` and the pilot on Signal Forms stay, and a record decides whether the bridge takes the states. If it passes, the rest of the lot follows, and T7.4 promotes the form on its criteria as it does any module.

A second reader, given the question and the code without this answer, came to the same one after building option 2, whose figures are above.

## Consequences

- The proof costs two tickets of size M, spent in vain if the form goes. The seven others wait for it.
- Until then the README and the reference of the form say that it is `@experimental`, and that it may go.
- Nothing is decided about the states in the bridge: option 2 is the fallback, its cost known.

## Review condition

`node bench/pilot/cross-framework.ts` failing; a release of Signal Forms or TanStack Form that gives the states written by hand here; the React bridge found impossible within its budget (T6.4).
