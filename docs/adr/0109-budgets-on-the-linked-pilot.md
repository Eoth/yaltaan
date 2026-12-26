# ADR 0109 — Calibrate import budgets on the linked pilot form

- Date: 2026-12-26
- Status: accepted
- Replaces: [ADR 0051](0051-budgets-calibrated-on-the-pilot.md)

## Context

[ADR 0010](0010-import-size-budgets.md) allows up to one and a half times the reference for the same work. ADR 0051 compared the sum of six import budgets with a lower estimate of what Signal Forms ships. It left the classic forms module out and kept unused directives. The pilot now links Angular's declarations before bundling, so the bundlers can discard unused directives and keep the parts of classic forms that the application uses.

The unit here is a form without a page. The library's form uses `signalsOf`. Its page supplies the directive that connects an input to a node. Signal Forms can also leave that work to the page. [ADR 0053](0053-form-proven-on-a-second-framework.md) judges the choice of engine separately, on complete pages in two frameworks, with the library's schema and rules on both sides.

## Options

1. **Keep the estimate.** This would let code removed by the linker buy room in the budgets.
2. **Link Signal Forms and count `[formField]`.** The sum fits, but only by charging the reference for connecting inputs, work the library's form leaves to the application.
3. **Link both forms without input directives and keep adding the budgets.** Even adding the six measured imports exceeds the limit. Both bundlers include all nine library modules of `form-realistic` in `form-array` too. Both forms include the modules of `core-issue` and `core-result`. The bridge and the five rules share the rules module. A shared file can contribute different exports to each bundle, and Brotli compresses each bundle as a whole. Subtracting the smaller import would also give a fictitious size.
4. **Weigh the linked forms without input directives and check each import separately.** The application pays once for shared code. Each import still has its own stop condition.

## Measurements

On 2026-12-26, Node 24.21.0, Angular 22.3.0, esbuild-wasm 0.28.2 and Rollup 4.68.8. After `bash scripts/build.sh`, run `node bench/pilot/report.ts` and `node scripts/size-report.ts`. Bytes minified and Brotli-compressed under each bundler, with Angular's core, common, platform-browser and RxJS external to the forms. The pilot uses Angular's compiler through `bench/pilot/angular-build.ts`. No Angular CLI build or timings were measured here.

| Form | esbuild | Rollup |
|---|---|---|
| Signal Forms alone, old estimate before its removal | 16,382 | 16,229 |
| Signal Forms linked with `[formField]` | 19,333 | 19,060 |
| Signal Forms linked without `[formField]` | 12,954 | 12,592 |
| 1.5 × the preceding row | 19,431 | 18,888 |
| Library linked without an input directive | 16,281 | 16,130 |
| Room left for the form | 3,150 | 2,758 |

| Import | esbuild | Rollup | Budget in this measurement |
|---|---|---|---|
| `core-issue` | 487 | 498 | 550 |
| `core-result` | 122 | 121 | 150 |
| `rules-five` | 1,537 | 1,547 | 1,550 |
| `form-realistic` | 7,954 | 8,000 | 8,100 |
| `form-array` | 9,920 | 9,992 | 10,000 |
| `angular-adapter` | 1,479 | 1,494 | 1,500 |
| Sum of separate imports | 21,499 | 21,652 | 21,850 |

## Decision

Option 4. For each bundler independently, let R be the whole linked `signal-forms` entry in the report, including application code. The ceiling is the largest integer C such that 2C ≤ 3R.

- The whole linked `library` entry must weigh at most C.
- Exactly the six imports above have basis `pilot`. Each must ship at least one library module and every such module must contribute code to the library's pilot form under the same bundler.
- For each import, measured bytes ≤ its budget in `bench/size/budgets.tsv` ≤ C. No budgets are added. A change to an individual budget still requires a decision record.

Keep all six rows. Two were raised after these measurements, the form with lists to 10,100 B ([ADR 0071](0071-an-element-named-by-its-key-and-its-index.md)) and the Angular bridge to 1,700 B ([ADR 0049](0049-bridge-errors-by-field.md)); both stay under the ceiling, and their sum, which counts shared code several times, is no part of the rule. The bridge scenario covers `validateRules`, which the library's pilot form does not call. The React bridge keeps its hypothesis until measured on its own scenario.

## Consequences

`bench/pilot/report.test.ts` checks the rule against the bundles behind the report. The two unlinked rows leave the report. The whole form can fail even when each import fits, for instance if application code grows. Conversely, a small form cannot excuse an oversized import. Module coverage alone says nothing about the cost of an individual export. A page with its template, a directive or the whole Angular runtime answers a different question.

## Review condition

Revisit when either form starts supplying input bindings as part of the measured entry, the pilot changes engines under ADR 0053, a comparable reference becomes available for an individual import, or a release breaks the rule.
