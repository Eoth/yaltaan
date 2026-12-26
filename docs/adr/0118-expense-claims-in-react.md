# ADR 0118 — Test the React form on expense claims

- Date: 2026-12-26
- Status: accepted

## Context

[ADR 0102](0102-supplier-form-verdict.md) decided the cost of sharing supplier onboarding between Angular and React. A claim introduces a different dependency. Changing a single unit changes the meaning of an input, the evidence to include, an amount rounded before summation and the people who must approve the result.

## Options

1. **Keep the supplier comparison alone.** It cannot tell whether the form pays for itself in one small React application.
2. **Compare two React pages on the same expense policy.** Give both the schema, rules, controls and review process. Keep the four tests of [ADR 0053](0053-form-proven-on-a-second-framework.md) on the supplier pages.
3. **Add workflow and conversion to the form package.** This charges unrelated forms for business decisions which differ even between employers.

## Measurements

On 2026-12-26, Node 24.21.0, React 19.3.1, TanStack React Form 1.33.6, esbuild-wasm 0.28.2 and Rollup 4.68.8. After `bash scripts/build.sh`, run `node bench/pilot/expense-report.ts`. Both catalogues run on both minified bundles of each page, with React and React DOM external. Node compresses each with Brotli. The supplier counter in `bench/pilot/lines.ts` follows the named imports from each entry, excluding imports, types, comments and empty lines. Counting the executable lines by file gives the same totals.

| Expense page | Shared lines | Engine-specific lines | Total lines | esbuild B | Rollup B |
|---|---:|---:|---:|---:|---:|
| Library | 222 | 36 | 258 | 13,025 | 13,059 |
| TanStack Form | 222 | 36 | 258 | 13,851 | 13,847 |

The model takes 7 lines, the policy 58 and the React page 157. Each bundle passes 114 acceptances and 7 interactions. The driver fills blank rows through the DOM, reads each message at the field that describes it, and compares the draft and the complete approved claim. A seeded draft also lets it test a return from review, or a move while two receipts are in error. Starting in the paid state fails all 484 runs of `node --test bench/pilot/expenses.test.ts`.

`node --test examples/second-pilot/policy.test.ts` compares the calculation against exact BigInt ratios for 2,000 generated inputs in each unit. A second property checks that reversing the rows preserves the total and puts every duplicate on the same business key. Removing the uniqueness rule fails both that property and the catalogue of issues. The conversion has an observable consequence. Two USD 0.05 lines at EUR 0.90 to the dollar contribute five cents each. With EUR 99.90 they reach the finance threshold. Rounding their sum once would stop at EUR 99.99.

`node bench/pilot/cross-framework.ts` prints `ADR 0053 passes`. The five supplier pages still pass 114 interactions and 264 acceptances apiece, with 1,424 application lines against 1,603 across both frameworks. `node scripts/size-report.ts` gives 7,983 / 8,033 B for the realistic form and 9,999 / 10,072 B for the array, which this example does not change.

`node --expose-gc bench/pilot/expense-report.ts --time`, run twice on a core left idle, gives the time of one edit of the tenth of twenty lines in jsdom, as the [pilot](../../examples/second-pilot/README.md) describes it: 2.75 then 2.68 ms at best for the library, 2.90 then 2.88 ms for TanStack Form (medians 2.82 and 2.85 against 3.02 and 2.98).

## Decision

Use option 2 and keep the experimental form under ADR 0102. The library saves 826 / 788 B on the claim. It saves no application lines here. The strict line advantage in ADR 0053 concerns an application shared by two frameworks. The claim supplies no evidence for promising that advantage to an application using React alone.

Keep editable quantities as text. Convert only complete positive values and round each line before summation. A change to kilometres keeps the receipt in the draft and excludes it from both validation and payment. Each approval belongs to a frozen submission. A return drops every approval. Reviews are simulated locally and the receipts are references to existing documents.

## Consequences

The library resolves a condition on the unit of the same row and submits its parsed values. TanStack Form reads the same checks through Standard Schema. Its application supplies the projection that leaves hidden receipts out, then reads the field errors of `parseValuesWithSchema`. The draft reader bounds the shape before editing, so one refinement suffices here. The quantity and receipt checks run as independent rules even on an incomplete line.

Both pages still spell out how an input reads and writes a field, exposes its bounds and describes its issues. Both also repeat the visibility decision when drawing a line. The React hooks read nodes but supply no input binding. A separate optional binding would have to save lines across both pilots and keep the small imports within budget. The draft reader also checks key uniqueness before building a form, since resetting an array with duplicate identities throws. A fallible draft import could report those paths before reset. Keep these questions separate from the exchange rates, receipt policy and reviewer order, which belong to the application. No package or budget changes.

## Review condition

Revisit if either page fails the catalogue, if the supplier comparison fails or if another application needs the same operations.
