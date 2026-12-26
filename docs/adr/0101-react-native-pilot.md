# ADR 0101 — Judge the supplier form on TanStack Form and React

- Date: 2026-12-26
- Status: accepted

## Context

ADR 0053 needs two native applications with reusable states. The supplier page must expose every issue, including a failed rule beside a failed schema check. A refinement runs only on a successful read. TanStack Form names a row by index, while the supplier's server names it by key.

## Options

1. **Native states alone.** TanStack marks a field touched on entry and dirty after a change back. The product shows touched on blur or a check and compares values with the last save.
2. **One refinement of the supplier schema.** A shape error suppresses unrelated rules and can start a server check on a locally invalid value.
3. **Two Standard Schema validators in one FormApi.** Both read the same projection. Keep the product states by key in a separate module. The application supplies the projection, rules, questions to ask, submission and page.

## Measurements

On 2026-12-26, Node 24.21.0, React 19.3.1 and TanStack React Form 1.33.6. After `bash scripts/build.sh`, `node --test examples/pilot-react/*.test.ts` passes 114 interactions and 264 acceptances on the engine and again on the page. Of those acceptances, 241 start empty and 23 open as drafts. The tests compare the controls and words of the React and Angular pages and draw sequences of edits, moves and resets against the form of live.ts. Times were not measured.

`node bench/pilot/cross-framework.ts --available` runs the comparison on the entries present even when it cannot decide. Page bytes include the form and its states, minified and brotli-compressed, esbuild / Rollup. The lines of the second application exclude every line already counted for the first.

| Page | Application lines | Reusable native states | Page bytes |
|---|---|---|---|
| Angular, library | 1,025 | | 21,190 / 20,962 |
| Angular, Signal Forms with the schema and rules | 991 | 179 | 27,443 / 26,873 |
| Same, inputs wired by hand | | | 21,389 / 20,735 |
| React, TanStack Form after Signal Forms | 608 | 205 | 23,795 / 20,537 |

The two native applications together take 1,599 lines. In Angular alone the library page already exceeds the one wired by hand by 227 bytes under Rollup. `node scripts/size-report.ts` gives 7,954 / 8,000 and 9,920 / 9,992 bytes for the two form scenarios, 1,479 / 1,494 for the Angular adapter and no measurement for the React adapter.

## Decision

Use option 3. The judge is the catalogue played through replay.ts and the DOM, with the server payload read by the schema and compared with live.ts. The form holds complete editable drafts with unique row keys. Hidden and wholly blank optional groups are absent from validation. A check belongs to a field and its unchanged, locally valid value. It survives moves and a reset to that value. Removal, invalidation and closing cancel it, including its pause. Only its current answer counts. A submission answer lasts until the field changes or the form resets. Warnings never block.

| Condition | Judge |
|---|---|
| Scenarios | Every page passes both complete suites, including the native Angular page wired by hand. |
| Lines | The union of application lines for the library is strictly smaller. Count templates and reachable declarations once per side, excluding imports, types, common checks and reusable native states. |
| Bytes | In each framework and under each bundler the library page weighs at most the native page wired by the application. Leave the framework out and keep the state modules in. |
| Budgets | Both bundlers measure each form and adapter import within its own budget. A missing measurement fails. |

TanStack's `parseValuesWithSchema` reads each validator and returns its errors grouped by field. Reading those tables directly avoids a store update per error on a long list. The page reads changes through React's `useSyncExternalStore`. The two bundles contain the same FormApi used by the engine. The CommonJS selector shim imported by an unused hook is left external for Rollup and the build refuses an import of it in either output.

For lines, use Signal Forms with its directive. Its reusable code still lives inside the supplier form. Count the helpers for keyed lists and field state, the baseline, flags, server answers, marking and resetting fields, the validator placing server issues and the returned operations as reusable. Charge the application for the model, validator wiring, supplier checks, visible values and the call that builds the submission. This reproduces the 991 lines measured by ADR 0053 without moving the Angular source. For React the reusable code is `states.ts`.

## Consequences

The native page can stand alone. The comparison remains incomplete until the React page of the library and the React adapter scenario exist. This record leaves the verdict to the command. No adapter API changes.

## Review condition

A change to the scenarios, the states TanStack provides, or the attribution of application lines in ADR 0053.
