# ADR 0102 — Decide the form on the Angular and React supplier pages

- Date: 2026-12-26
- Status: accepted

## Context

[ADR 0053](0053-form-proven-on-a-second-framework.md) asks what sharing one form between two applications saves over Signal Forms and TanStack Form. Both native engines use the same schema and rules. They get the reusable states of [ADR 0101](0101-react-native-pilot.md) at no cost in application lines, and pay for them in the bundles. The first comparison failed on Angular by 227 bytes under Rollup.

## Options

1. **Use the native engines.** If any condition fails, withdraw the form and its bindings before the first major release. Keep the schema, rules and native pilots. Decide separately where to provide the extra states.
2. **Keep the experimental form.** Continue work on the form and its bindings if all four conditions hold. This retains a second implementation of field state, validation and submission to maintain.

## Measurements

On 2026-12-26, after `bash scripts/build.sh`, `node bench/pilot/cross-framework.ts` printed `ADR 0053 passes` and exited with status 0. The comparison used Node 24.21.0, Angular 22.3.0, React 19.3.1, TanStack React Form 1.33.6, esbuild-wasm 0.28.2 and Rollup 4.68.8. No timings were taken.

| Condition | Judge and rule |
|---|---|
| Scenarios | The pilot catalogue, DOM and submitted values must agree on every page, including both Angular bindings. |
| Lines | TypeScript counts each reachable line once per side, templates included, imports, type declarations, common checks and reusable native states excluded. The library must use strictly fewer lines in total. |
| Page bytes | Node compresses each minified bundle with Brotli. In each framework and under each bundler the library must fit within the native page wired by the application. |
| Import budgets | Each form and adapter scenario must have a measurement within its ceiling under both bundlers. |

### What the applications write

The native Angular line count uses the standard directive. The two React pages share the same inputs, including the handling of Enter on a partially typed date. The library reuses the live form from Angular. The native React application supplies its own form on TanStack and imports the pilot's derivations for the first time on that side.

| Lines | Library | Native |
|---|---:|---:|
| Angular with templates | 1,005 | 973 |
| React inputs | 99 | 99 |
| React page and controls | 205 + 73 | 287 |
| React form setup and operations | 12 | 85 |
| React application and pilot model | 21 + 9 | 61 + 10 |
| Supplier derivations first reached by React | 0 | 88 |
| Additional React lines | 419 | 630 |
| Both applications | 1,424 | 1,603 |

The count excludes 179 lines of reusable Angular states and 205 of React states. Summing the declarations new to React with `usedBy`, `namesOf` and `declarations` in `bench/pilot/lines.ts` gives the same totals. Angular costs the library 32 more lines. React saves 211. Even giving the native side all 40 lines of the empty draft and all 88 lines of derivations as shared would leave 51 of the 179 lines saved.

### Scenarios and page sizes

Each page plays the 114 interactions on the esbuild bundle and the 264 acceptances on Rollup's. Of the latter, 241 start empty and 23 open on drafts. Both builds leave out the framework.

| Page | esbuild B | Rollup B |
|---|---:|---:|
| Angular, library | 20,727 | 20,565 |
| Signal Forms, standard directive | 27,358 | 26,838 |
| Signal Forms, wired by hand | 21,338 | 20,695 |
| React, library | 22,146 | 18,657 |
| React, TanStack Form | 23,543 | 20,151 |

### How the Angular comparison changed

The first Rollup bundles weighed 20,962 B for the library and 20,735 B for Signal Forms wired by hand. The library was smaller before compression (78,968 against 83,819 B). Brotli reversed the order. The library shipped a general rounding function for a single operation. Signal Forms already used one `Intl.NumberFormat` to round prices including VAT to cents.

The following measurements use the same updated form and core throughout. With `bundleEntry` and `angularBuild` from `bench/pilot/report.ts` and `bench/pilot/angular-build.ts`, vary the rounding in `examples/pilot/form.ts` and the input template independently as in [ADR 0110](0110-rounding-in-the-pilot.md). Apply `measure` from `scripts/size-report.ts` to each complete bundle.

| Angular page | esbuild B | Rollup B |
|---|---:|---:|
| Library before either change | 21,134 | 21,007 |
| Library with the shared input alone | 21,152 | 20,992 |
| Library with native rounding alone | 20,792 | 20,631 |
| Library with both | 20,727 | 20,565 |
| Signal Forms by hand, before either change | 21,389 | 20,735 |
| Same, after the shared module lost its number import | 21,377 | 20,735 |
| Same, sharing the four inputs too | 21,338 | 20,695 |

The initial deficit of 227 B had grown to 272 B. Native rounding recovered 376 B under Rollup. Sharing one input for text, dates, numbers and checkboxes recovered a further 66 B. The rival saved 40 B with the same template, leaving the library 130 B ahead. Both React pages also use the new rounding. Their sizes before it were 22,587 / 19,083 B and 23,978 / 20,559 B respectively, measured by substituting the original pilot module in the same React bundles.

Three changes followed these measurements: the bridge places each issue by a validator of its own field ([ADR 0049](0049-spread-by-a-validator-per-field.md)), the rules compose ([ADR 0097](0097-composing-rules.md)), and `core/equal` was corrected for the values of a class. `node bench/pilot/cross-framework.ts` on the result passes again, with the same lines and scenarios:

| Page | esbuild B | Rollup B |
|---|---:|---:|
| Angular, library | 20,955 | 20,714 |
| Signal Forms, standard directive | 27,809 | 27,166 |
| Signal Forms, wired by hand | 21,711 | 21,074 |
| React, library | 22,365 | 18,862 |
| React, TanStack Form | 23,814 | 20,402 |

The standard Angular directive needs a separate date input. It checks the input type at creation to decide whether to watch validity changes. A dynamic type missed a partly typed date in an empty input and its erasure in `node --test bench/pilot/pages.test.ts`. Keeping the static date and sharing the other three inputs saves 18 template lines and takes the standard page from 27,424 / 26,873 B to 27,358 / 26,838 B. The application directive reads the type at each event, so its template can share all four and save 27 lines. The line counter applies the same transformation as the compiler.

### Cost of rounding

The price law in `node --test examples/pilot/form.test.ts` checks 2,000 inputs against `round`, including ties away from zero, negative zero and overflow. The Callgrind counts in ADR 0110 cover ten calculations over 50 taxable products with the formatter already built. With V8's JIT, 20% VAT takes 3,032,934 → 3,703,848 instructions (+22%). Alternating rates in the reverse run takes 3,068,786 → 3,685,897 (+20%). Without the JIT the first case takes 7,230,404 → 4,916,635 (−32%). The keyed list benchmark omits prices and cannot show this increase.

### Import budgets

`node scripts/size-report.ts` measures each import in isolation. `node --test packages/react/bench/budget.test.ts` also checks the React bridge against the smaller reference bundle under [ADR 0099](0099-react-bridge.md), giving a second ceiling of 910 B.

| Import | esbuild B | Rollup B | Budget B |
|---|---:|---:|---:|
| Form, realistic | 7,983 | 8,033 | 8,100 |
| Form, array | 9,999 | 10,072 | 10,100 |
| Angular adapter | 1,672 | 1,680 | 1,700 |
| React adapter | 722 | 735 | 1,500 |

## Decision

Option 2. Keep `@yaltaan/form`. All five pages passed every scenario. The library saves 179 application lines, 756 / 360 B on Angular and 1,449 / 1,540 B on React. The smallest import margin is 20 B, on the Angular adapter under Rollup.

## Consequences

The form and both bindings remain experimental. The remaining form work can proceed. Promotion still requires its own review. We accept the extra instructions for taxable products in exchange for smaller bundles. The comparison covers one supplier form and puts no bound on rendering time or the cost of other applications.

## Review condition

Reopen if `node bench/pilot/cross-framework.ts` fails, a native engine provides the missing states, or a second form changes how much the two applications can share.
