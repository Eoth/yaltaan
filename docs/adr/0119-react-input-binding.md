# ADR 0119 — Bind a native React control to a field

- Date: 2026-12-26
- Status: accepted

## Context

The supplier and expense pages need the same boundary between a form node and an editable DOM value. React can restore a controlled input after an event. A number can have several equivalent spellings and an incomplete date can change validity without an event. The supplier comparison must still pass [ADR 0053](0053-form-proven-on-a-second-framework.md).

## Options

1. **Keep the application handlers.** Each form must recognize a partial date even when the user submits it with a modified Enter key. Neither page tracks which field reported the bad input.
2. **Control the value in React.** This requires keeping the spelling and parse state separately from the form. Writing even an empty string can erase an unfinished date.
3. **Return props for an uncontrolled input or single select.** React attaches the control on commit. The browser retains the edit until the field needs a different value. The application supplies the markup and visible errors.

## Measurements

On 2026-12-26 with Node 24.21.0, React 19.3.1, TanStack React Form 1.33.6, esbuild-wasm 0.28.2 and Rollup 4.68.8, run `bash scripts/build.sh`, `node bench/pilot/cross-framework.ts` and `node bench/pilot/expense-report.ts`. For the original supplier rows, use `applicationLines` from the first report and `reactBundles` from `examples/pilot-react/bundle.ts`. Lines exclude types and imports. Supplier lines are those React adds to the Angular application. Sizes in bytes after minification and Brotli compression, esbuild / Rollup.

| Page | Lines before | Lines after | Bytes before | Bytes after |
|---|---:|---:|---:|---:|
| Supplier, library | 422 | 395 | 22,012 / 18,673 | 22,441 / 19,127 |
| Supplier, TanStack Form | 630 | 630 | 23,650 / 20,526 | 23,718 / 20,536 |
| Expenses, library | 258 | 230 | 12,985 / 12,884 | 13,520 / 13,406 |
| Expenses, TanStack Form | 258 | 242 | 14,024 / 13,970 | 14,105 / 14,050 |

The applications together take 1,340 lines against 1,604. Each supplier page plays 114 interactions and 264 acceptances, including 241 entered through the controls. Both bundles of both expense pages pass 114 acceptances and seven interactions each. Sharing the markup saves lines for both engines. The expense page shares 195 lines and adds 35 with the binding or 47 with TanStack Form. Each engine renders a memoized component per field and decides receipt visibility once.

In TanStack Form, `handleChange` still takes a decoded value. The supplier needs touch on blur or Enter and validation by stable key. The expense page can write directly with `setFieldValue`. In a trial on the expense page before memoizing its inputs, `bundleWithEsbuild` with React and React DOM external and production mode gave 13,660 B. Reading the store through `useStore` saved three lines and took 14,755 B. Replacing construction and mounting with `useForm` alone took 19,471 B. Both retained the CommonJS selector shim excluded by the Rollup comparison in [ADR 0101](0101-react-native-pilot.md). Keep the direct subscription.

`node scripts/size-report.ts` leaves the reading hooks at 722 / 735 B. `node --test packages/react/bench/budget.test.ts` measures 869 / 798 B for the input alone and 1,333 / 1,333 B for all three hooks together under the same 1,500 B ceiling. The smaller reference ceiling of 910 B still applies to the two reading hooks. The realistic form stays at 8,015 / 7,988 B and the array at 9,961 / 9,943 B.

A trial extracted the framework-independent editor from Angular in memory with `bundleEntry` from `bench/pilot/report.ts`, entry `library-page`, after `angularBuild`. Put the read, pending edit, input, leave and write in one function of the element, field getter, options and redraw callback. Return the input, leave and write methods and a method that switches the watched field and returns its unsubscribe function. Keep the renderer, effects and requiredness in Angular. Its page went from 20,931 / 20,691 B to 20,950 / 20,763 B. The native page wired by hand costs 21,338 / 20,695 B. On that tree, sharing this editor would have failed the Rollup comparison by 68 B. The two packages cannot import each other under the dependency graph. Keep the decimal lookup local to each.

`node --test packages/react/src/input.test.ts` runs the same 25 prefixes and fast-check generator as Angular in ordinary and Strict Mode. A replacement in React takes effect at commit. A separate Suspense test edits the old field while the next render waits. Removing the ref fails all 70 checks that run. Touching before reading fails the observer on the first silent edit. Listening to both input and change without checking the current value writes a single selection twice.

`node packages/react/bench/input-browser.ts` runs the supplier under Strict Mode in Chromium 161.0.8219.4. Enter sends a blank optional end date. After one digit, Enter, Shift+Enter and Control+Enter each leave `rules.ordered` and `schema.invalid_type` beside the date and send nothing. Typing a price one key at a time gives `1.05`.

The numeric selection work for `useInput` in the scale runner uses decimal options ending in `.00` and searches for the last number. With `countMarked` and the interpreter flags of `scripts/check-scales.ts`, 128, 256 and 512 options cost 142,749, 284,829 and 568,989 instructions. The second increase is twice the first.

For the input path, run `countMarked` from `scripts/lib/marked-count.ts` with the interpreter flags from `scripts/check-scales.ts`, `NODE_ENV=production` and the esbuild outputs of `reactBundles`. Mount in jsdom 31.0.1. In a blank supplier, enter `Company` then `Company X` in the legal name. In a claim with twenty USD 10 lines, enter `10.05` then `10` in the tenth quantity. Dispatch a bubbling input event inside `flushSync` and check the raw name or displayed total after each edit. Warm up with six pairs, then count three with garbage collection outside each pair. The table gives the least instruction count per pair.

| Page | Before | After |
|---|---:|---:|
| Supplier, library | 4,283,856 | 4,195,845 |
| Supplier, TanStack Form | 14,388,513 | 14,389,411 |
| Expenses, library | 51,685,145 | 27,896,091 |
| Expenses, TanStack Form | 52,459,246 | 22,147,326 |

The expense comparison includes the effect of memoizing components. Without memoization on TanStack Form the new markup took 55,482,271 instructions. The memoized version adds one application line and 53 / 82 B. The form with the binding still costs more instructions per pair on this page. Rendering time and paint were not measured.

## Decision

Choose option 3. Import `useInput` separately from `@yaltaan/react/input`. Spread its props on one control of a fixed kind. The [event table of ADR 0116](0116-angular-field-binding.md#decision) applies in full. The DOM judges parsing, validity and selection. React decides which field is committed. A suspended replacement has no effect on a live editor. Detaching a ref releases its listeners and subscriptions, including when Strict Mode reattaches it.

An input event writes immediately. A number uses the browser's number or null. A date uses its string. Bad input on either writes NaN. Blur and Enter with any modifiers catch silent changes before touching. Only the editor that reported bad input may turn its silent erasure into an empty value. A reset that changes the raw value wins over an older edit. A reset with no observable change cannot signal a silent edit. Reconcile even when the application restored a value in the input batch. Preserve equivalent number spellings. Reconcile selects after each render of the binding, preferring an exact spelling, then the first numerically equal nonempty option in numeric mode.

## Consequences

The application decides when to show errors and supplies their description ID. The field supplies rule requiredness. Standard Schema exposes no portable HTML bounds. Keep explicit constraints, checkbox groups and draft choices in the application. Provide a raw type admitting each entry and a schema rejecting NaN. The browser binding writes the initial value at commit. A submission without blur or Enter cannot detect a silent edit.

## Review condition

Revisit if the form describes native constraints, React changes the lifetime of callback refs, or either pilot loses the benefit in application lines or fails its comparison.
