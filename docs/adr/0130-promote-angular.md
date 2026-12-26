# ADR 0130 — Promote `@yaltaan/angular` to stable

- Date: 2026-12-26
- Status: accepted

## Context

[ADR 0048](0048-angular-bridge.md) gives Angular the lifetime of a subscription. An injector can be destroyed inside the call to subscribe, before the release function is available. Registering a no-op then loses the release. A second read of a rule's check or targets can also change the validator after it was checked. Reading the numeric option again can make the control display one type and write another.

## Options

1. **Use Angular alone.** Use a computed signal for Angular data or a native validator for a single field. Each application would have to translate the shared rules, errors and required marks and release external subscriptions.
2. **Capture the configuration once.** Keep the names. Infer the getter as in ADR 0117. TypeScript infers a number for a getter whose first overload returns text and whose last one takes an optional number and returns a number. The signal actually reads text. Infer the node type and fall back to `unknown` when the getter cannot be reduced to one signature. Register cleanup before subscribing, then release immediately if destruction already ran. Keep the lazy accessors non-configurable. Replacing a signal would hide its live subscription until destruction.

## Measurements

On 2026-12-26 with Node 24.21.0 and Angular 22.3.0, after `bash scripts/build.sh`. Brotli bytes give esbuild first and Rollup second. For the adversarial counts, run the tests below with `YALTAAN_ADVERSARIAL_RECORDS=1` and `--test-reporter=@yaltaan/testing/reporter`, then apply `judgeAdversarial` from `scripts/check-adversarial.ts` to this package's exports and records. The skips are categories with reasons. `scripts/mutate.ts` covers the packages without a framework. Each manual fault below was run separately with the corresponding test.

| Criterion of §10.5 | Command and result |
|---|---|
| API and contracts | `node scripts/check-contract-tags.ts --update` covers 8 exports here. `npx tsc -p packages/angular/tsconfig.json` and `node_modules/.bin/tsc6 -p packages/angular/tsconfig.json` pass under 7.0.2 and 6.0.3 |
| Nominal and boundary tests | `node --test --test-concurrency=1 packages/angular/src/{components,delivery-window,field,guide,index,memory}.test.ts` gives 357 passed, 6 skipped, 0 failed |
| Bundle budget | `node scripts/size-report.ts` gives `yaltaan/angular-adapter` 1,684 / 1,697 → 1,693 / 1,707 B, budget 1,720 B. The separate `yaltaan/angular-field` goes from 843 / 745 to 949 / 866 B, budget 950 B |
| Adversarial declarations and tests | 24 records, 18 tested, 6 inapplicable, 0 deferred |
| Properties and planted faults | fast-check compares sequences of writes against the form and Angular. The tests reject a frozen notification counter, an uncached state, a skipped rule, inverted numeric mode and rejecting an exact numeric option |
| Benchmark | `node scripts/check-scales.ts --table '@yaltaan/angular '` matches six works. The instruction counts below cover the numeric selection |
| Documentation | `node scripts/check-doc-examples.ts` checks 317 examples across both languages with 960 results and compiles 11 Angular examples. [English](../guide/en/angular.md) and [French](../guide/fr/angular.md) cover limits |
| Real case | `node --test packages/angular/src/delivery-window.test.ts` passes. Bypassing format in the built validator shows rules.ordered in place of the delivery instruction |
| API review | `node scripts/check-stable.ts` finds the record, limits, usage and budget. The types this package names from form and rules are stable, under [ADR 0128](0128-promote-rules.md) and [ADR 0129](0129-promote-form.md) |

On the supplier form, `node bench/pilot/cross-framework.ts` plays 114 interactions and 264 acceptance cases, 241 typed, on each page. With the reset listener, `bundleBuilt` on `library-page` gives 21,306 / 21,298 B against 21,847 / 21,445 B for the hand-bound Signal Forms page. The shared implementation takes 1,340 application lines against 1,604. The overall verdict also depends on the form package's own budget.

With `node packages/angular/bench/field-browser.ts`, Chromium 161.0.8219.4 submits the optional blank date and refuses an incomplete date for Enter, Shift+Enter and Control+Enter. The two errors are rules.ordered and schema.invalid_type.

With Angular 22.0.0, `node --test packages/angular/src/{field,index}.test.ts` failed three tests. A minimal reproduction needs no bridge. Set the prototype of a row `{ a: 'x', b: '' }` to null. Read `tree.rows[0]` on a Signal Forms tree created from `signal({ rows: [row] })`. Angular calls the missing hasOwnProperty method. The same row works on 22.3.0 with and without a validator. The row also works on 22.1.0, but the six-file command above fails one property there. Replace `{ billing: null, siren: '', items: [] }` with a null-prototype object holding `{ billing: { country: '', zip: '' }, siren: '', items: null }`. Signal Forms calls `value.hasOwnProperty` while removing stale fields. On 22.2.0, 22.2.5 and 22.3.0 the same command gives 355 passes and 6 inapplicable categories. Both compilers pass. Only the peer ranges in the manifest and lock change. The installed packages stay at 22.3.0, a difference of zero installed bytes.

In separate Node processes with jsdom, run TestBed with provideZonelessChangeDetection and with zone.js 0.16.0 and provideZoneChangeDetection. Bind a source through fromNode in an auto-detected template, write inside NgZone.run and await whenStable. For both configurations on both versions, NgZone.isInAngularZone agreed with the provider, the text changed from first to last and the subscription count went from one to zero on destruction.

For the initial review, use `countMarked` from `scripts/lib/marked-count.ts` with the interpreter flags in `scripts/check-scales.ts`, then `scripts/lib/scale-runner.ts`, the absolute path of `packages/angular/bench/scales.ts`, the JSON array of its work names prefixed with the package name and a space, and `3 16`. These are the minimum instructions of three calls at 16, 32 and 64.

| Work | Before | After |
|---|---|---|
| Numeric option | 19,448 / 37,016 / 72,152 | 19,448 / 37,016 / 72,152 |
| Group children | 950,627 / 1,787,168 / 3,461,161 | 927,886 / 1,743,124 / 3,374,397 |
| Rules at setup | 3,015,974 / 5,520,208 / 10,527,824 | 3,067,775 / 5,623,940 / 10,736,524 |
| Paths at setup | 1,551,524 / 2,563,143 / 4,583,876 | 1,556,755 / 2,570,925 / 4,596,941 |
| Paths on a write | 2,124,270 / 4,025,113 / 7,838,951 | 2,125,550 / 4,030,210 / 7,851,344 |
| Errors on a write | 6,137,704 / 11,093,162 / 21,026,921 | 6,142,726 / 11,100,575 / 21,038,572 |

With the same interpreter, isolate the binding by capturing its renderer's input listener, render write and accessibility write. Run those three in order after selecting 6.00 from 5.00 and 6.00, with synchronous raw notifications, a no-op change detector, a fixed description and no errors. After two warmups the minimum of three calls goes from 10,468 to 11,082 instructions. This excludes Angular scheduling and browser layout. The extra 614 instructions include both calls through Reflect.apply. A callable can hide its own call property. Use a shared empty argument list and keep the original receiver.

The ratio of the second increase to the first is between 1.99 and 2.01. The extra setup cost buys a single reading of the targets. The adapter has no spare byte under Rollup. Building the table directly saves the array of map entries on every check. A missing entry gives Angular its native successful result, undefined, without allocating an empty array. The binding is measured separately because Signal Forms users can omit it.

With `node scripts/size-report.ts` after the reset and receiver checks, the adapter goes from 1,689 / 1,700 to 1,693 / 1,700 B and the binding from 874 / 784 to 891 / 798 B. Copying targets and indexing them in one pass leaves room for Reflect.apply on required. A severity planted on `Object.prototype` used to turn every error into a warning, which the adapter drops. Reading it as absent takes 7 B under Rollup and passes the ceiling of 1,700 B, now 1,720 B. Changing the overflow maximum to 1,001 fails the comparison of the formatted issues with checkRules. With TypeScript 6 and 7 a symbol in a group is absent from the keys of its children.

On 2026-12-26, `node bench/pilot/reset-browser.ts path/to/zone.js/fesm2015/zone.js` with Zone.js 0.16.0 and Chromium 161.0.8219.4 runs the table below. Of 100 trials, 80 failed when restoration requested a render. All 100 pass with a direct write. A microtask in the reset listener still sees the unbound draft on every real click. Angular checks the component nine extra times with Zone.js on the original click inside a form, zero with the listener installed outside Angular. Count checks with ngDoCheck and React commits with useLayoutEffect against the same nine inputs without bindings. The jsdom command is `node --test bench/pilot/field-reset.test.ts`. Add `--import ./path/to/zone.js/fesm2015/zone.js` before `--test` for Zone.js, an optional peer of Angular. jsdom simulates bad input and Node advances the task queue. The tests reject six changes per binding. Keep a timer or listener after detachment, ignore cancellation, listen to every form, lose an accepted reset behind a canceled one, or write a matching control again.

With `node scripts/size-report.ts`, following a new form, preserving canceled edits and canceling work at destruction take the binding from 891 / 798 to 949 / 866 B. Set its ceiling to 950 B. The esbuild output retains external imports of the other Angular functions. A frame callback with explicit zone exit measured 1,026 / 935 B with `bundleScenario` on the same entry. Registering in an after-render effect instead brought it to 1,009 / 932 B. The platform checker also lacks the mapping from AnimationFrameProvider to Window. Use a zero-delay task. A paint may precede it. There is no configurable wait.

With `countMarked` and the interpreter flags above, select 6.00 from the same two options and invoke input, the render write and the accessibility write, with a fixed description and an empty error list. Load both built functions with the same synchronous stand-ins for the renderer, subscription and view. After four warmups the minimum of three calls goes from 11,397 to 11,450 instructions. With the same flags and `scripts/lib/scale-runner.ts`, pass `packages/angular/bench/scales.ts`, `["@yaltaan/angular bindField: n of O(n)"]`, `3 128`. The minima are 142,760 / 284,840 / 569,000 instructions. The second increase is twice the first.

## Decision

Choose 2 for the eight exports. Require matching core and forms versions from 22.2.0 within 22.x, the oldest tested pair that handles both rows and replacement models without a prototype. This narrows the initial range of ADR 0048 before publication. Use Angular's DestroyRef as the judge of lifetime, including destruction during subscription. A destroyed injector refuses a new subscription. A live one releases each subscription exactly once. A signal is lazy and stops receiving node notifications at destruction. A pending computation can still read the node. Keep the optional injector second for both a single node and a lazy view of the states and children of a form.

Keep the schema path first, rules in declaration order and formatting and key resolution last. Read each rule and each binding option once at setup. Copy each target once so requiredness and validation see the same steps. Keep the field selected for an event through both the write and the touch. An empty list adds no errors. Preserve the field before tree ordering of [ADR 0049](0049-bridge-errors-by-field.md), the code as default message, no warnings, the deepest existing field (a callable carrying a key resolves like an object) and the per-rule overflow at the root with maximum 1,000. Propagate application exceptions. Angular owns error reporting in effects and event handlers.

Keep the element, field getter and presentation options in that order. The [event table](0116-angular-field-binding.md#decision) governs edits. Only the field and the results of the two callbacks vary after setup. Signal Forms and the browser judge placement and edits. After a native reset, show the current field again even if its raw value never changed. Leave unrelated controls to the browser. The form decides which children exist, so a symbol gives no child signal. Both check and required run on the rule that supplied them.

The [HTML reset algorithm](https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#resetting-a-form) dispatches a cancelable event before restoring defaults. A real click can drain microtasks between listeners. Observe the event in capture on the control's root, match the current form, and check cancellation in a later task. Write only differences directly to the control outside Angular change detection. Detachment cancels pending work.

Apply each row to a button and `form.reset()` in Angular with and without Zone.js and React with and without Strict Mode, and to successful actions in both React modes. Repeat inside the form, with a `form` attribute, after adding that attribute, after moving to another form and inside a shadow root. A partial edit here has already reached its node. Each reset costs zero extra renders for nine bound controls.

| Entry | Canceled | Screen | Node |
|---|---|---|---|
| Ada | No | Ada | Ada |
| Ada | Yes | Ada | Ada |
| Partial number or date | No | Blank, no bad input | NaN |
| Partial number or date | Yes | Original edit, still bad input | NaN |

Neither case writes or touches the node. One sequence loses a partial number or date: the application calls `form.reset()` and moves the focus out before the later task runs. The browser has emptied the control by then, so blur writes null or an empty string over NaN. An unrelated control follows the browser. Keep one pending task per control. A canceled second reset cannot undo an earlier reset. Read the value at restoration and leave a newer partial edit alone. Remount a control that changes roots.

## Consequences

Changing the lifetime, error ordering or raw values would break applications. Only fields Angular can address have their own validator. Unplaced errors still cost a filter per field. Reuse unchanged rows and put a row's subscriptions in its component.

## Review condition

A change in Angular's destruction, error ordering or control lifecycle, or a pilot requiring Reactive Forms.
