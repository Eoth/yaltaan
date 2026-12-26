# ADR 0110 — Round the pilot's prices with the platform and share the input template

- Date: 2026-12-26
- Status: accepted

## Context

[ADR 0053](0053-form-proven-on-a-second-framework.md) compares whole pages. Under Rollup the Angular page of the library costs 272 B more than Signal Forms on the same schema and rules with the inputs connected by hand. Both pages compute a price including VAT. Only one ships code to round to any place in nine modes.

## Options

1. **Keep the call to `round`.** It handles more places and modes than the pilot uses.
2. **Use the platform.** One `Intl.NumberFormat` for cents, with no grouping, gives the decimal that `Number` reads back. Keep the general function as a judge in the tests.
3. **Change how a field compares values.** This would change when a field becomes clean again. It would also leave `equal` in the bundle, since the form compares issues by content.
4. **Share the template of the four single inputs.** Angular can bind their type and step just as it binds their label and error references. This also reduces the number of lines the application writes.

## Measurements

On 2026-12-26, Node 24.21.0, Angular 22.3.0, esbuild 0.28.2 and Rollup 4.68.8, after `bash scripts/build.sh`. Bytes minified and compressed with Brotli, Angular's core external, from `node bench/pilot/report.ts`.

| Page | esbuild | Rollup |
|---|---:|---:|
| Library, before | 21134 | 21007 |
| Library, native rounding alone | 20792 | 20631 |
| Library, shared input alone | 21152 | 20992 |
| Library, both | 20727 | 20565 |
| Signal Forms on the schema and rules, without `[formField]`, before | 21389 | 20735 |
| Same page, after | 21377 | 20735 |

The library's page saves 407 / 442 B. The application over an empty one goes from 31378 / 31096 B to 30891 / 30643 B. With imports and types left out, the application goes from 1025 to 1005 lines. The template saves 27 and the derivation adds seven.

Signal Forms imports the schema and rules from the same file. Removing the number import there moves the two functions of `core/result` past the schema exports in the esbuild bundle. That is the only difference in its 85637 bytes before compression. The Rollup output is identical.

To locate the cost, bundle `library-page` with `bundleEntry` from `bench/pilot/report.ts` and `angularBuild` from `bench/pilot/angular-build.ts`. In the source callback, replace just the named module's exports or function with empty functions, a template with empty text or the derivations with an empty object. Apply `measure` from `scripts/size-report.ts` to each complete bundle. These probes start from the original page each time. They include whatever else the bundler then drops, so the savings do not add up.

| Left out | esbuild | Rollup |
|---|---:|---:|
| `core/equal` | 19911 | 19725 |
| Only `contentOf` in `core/equal` | 20945 | 20743 |
| `core/reactive` | 20160 | 19939 |
| `core/issue` | 20920 | 20716 |
| `form/place` | 20888 | 20691 |
| `form/array` | 19714 | 19460 |
| Angular bridge | 20985 | 20812 |
| Field template | 20603 | 20469 |
| Page template | 19278 | 19105 |
| Body of `NodeControl`, keeping its input | 20991 | 20837 |
| `liveSpec` | 16060 | 15725 |
| All derivations | 20336 | 20127 |
| Only `round` | 20700 | 20563 |

Accounting for the field comparisons alone as calls to `Object.is` in both the field and the list gives 21214 / 21034 B.

`node --import ./scripts/test-env.ts --test examples/pilot/form.test.ts bench/pilot/library-page.test.ts bench/pilot/pages.test.ts` checks the prices against `round` over 2000 cases, plays the 114 interactions and 264 acceptance scenarios and compares the rendered fields with Signal Forms. The price test catches ties rounded to even, grouped digits, a saved price left in place and an overflow kept. The comparison of the pages catches a number restricted to whole steps.

`bash scripts/perf-count.sh --repeat HEAD 2 '^keyed-list '` counts the form on identical code. The built packages it loads compare byte for byte with those of the original tree. The largest spread for the form was 0.0152%. This scenario exercises list writes and reads, leaving prices out.

A separate probe of `derivations['price-including-vat']` with `countMarked` from `scripts/lib/marked-count.ts`, Callgrind 3.26.0, counts ten derivations over 50 taxable products with unit prices `10.01 + i / 100`, starting at zero for `i`. Take the least of five counts with a collection before each. At 20% VAT, after 200 warm-up calls, 3032934 instructions become 3703848 (+22%). With the implementations run in reverse order, cycling through 5.5%, 10% and 20%, after 300 warm-up calls, 3068786 become 3685897 (+20%). With `--jitless`, at 20%, the least of three counts after 40 warm-up calls goes from 7230404 to 4916635 (−32%). These counts include the product copies and exclude creation of the formatter.

## Decision

Options 2 and 4. Discard any saved price including VAT. For a finite unit price, a product marked non-taxable keeps that price unchanged. For a taxable product with a finite rate, multiply by `1 + rate / 100`, then round the shortest decimal of the result to cents, ties away from zero. Keep the sign of a zero. In every other case, including overflow, leave the price absent.

On the page, keep the controls for one choice, a rate and several choices. Every remaining kind is an input of its own type, except that a boolean uses a checkbox. Only a number gets `step="any"`. All keep the same node binding and the same links to their issues.

## Consequences

One formatter serves every product. Its output uses ASCII digits and a decimal point even when the page runs in another locale. The byte saving costs more instructions for taxable products under V8's JIT. The form's equality, the comparison page, the budgets and the decision procedure of ADR 0053 stay as they are.

## Review condition

Revisit if a supported engine disagrees with `round` on cents, if the pilot needs a rounding mode the platform lacks, or if the page already ships `round` for another use.
