# ADR 0116 — Bind a native Angular control to one field

- Date: 2026-12-26
- Status: accepted

## Context

The supplier page repeats the same wiring for two selects and an input. A user can send a half-written date by pressing Enter before the browser reports a change. Replacing a number with its canonical spelling on each render loses the zero in `1.0` on the way to `1.05`. [ADR 0102](0102-supplier-form-verdict.md) leaves 130 B under Rollup between this page and Signal Forms wired by hand.

## Options

1. **Keep the application directive.** Each application must know when the browser can change validity without dispatching an input event.
2. **Ship an Angular directive.** A reusable selector is convenient. Publishing it would require Angular library compilation and linking. The package builds with TypeScript alone.
3. **Export a function for an application's directive.** Angular owns the lifetime of the listeners and subscriptions. The application owns the selector, the options of a select, the messages and when to reveal them.

## Measurements

On 2026-12-26 with Node 24.21.0 and Angular 22.3.0, after `bash scripts/build.sh`, run `node bench/pilot/cross-framework.ts` and `node scripts/size-report.ts`. For the page alone, use `countPageLines(process.cwd())[0]` from `bench/pilot/lines.ts`. Sizes in bytes after minification and Brotli compression, esbuild / Rollup.

| Measure | Before | With the binding |
|---|---:|---:|
| Supplier field template, lines | 63 | 42 |
| All page templates, lines | 236 | 215 |
| Page with templates, lines | 513 | 460 |
| Angular application excluding types and imports, lines | 1,005 | 952 |
| Angular and React applications together, lines | 1,424 | 1,371 |
| Angular page | 20,727 / 20,565 | 20,931 / 20,691 |
| Angular adapter scenario | 1,479 / 1,494 | 1,480 / 1,494 |
| Form with an array | 9,965 / 10,044 | 9,965 / 10,044 |
| Realistic form | 7,952 / 8,008 | 7,952 / 8,008 |

[ADR 0053](0053-form-proven-on-a-second-framework.md) passes. Each of the five pages passed 114 interactions and 264 acceptance scenarios, including 241 entered through the controls. The native applications take 1,603 lines. The Angular page wired by hand weighs 21,338 / 20,695 B. The library saves 407 / 4 B.

To isolate the binding, run `bundleScenario` from `scripts/lib/bundle.ts` on `bench/size/yaltaan/angular-adapter.js` with Angular external and replace the named exports in memory through `source`. Importing `bindField` alone costs 801 / 722 B. With `signalsOf` it costs 1,082 / 1,039 B. The existing scenario excludes the binding module under both bundlers. Removing the re-export in memory restores the original esbuild hash. Nine occurrences of the minified names `m` and `y` trade places, leaving 3,354 B before compression and adding one byte after Brotli. Importing all four functions together would take 2,078 / 2,078 B, above the 1,500 B scenario budget. That combination includes both the native engine's rule bridge and the library form's input binding. Keep them independently importable.

Run `node packages/angular/bench/field-browser.ts` with the pinned Playwright and Chromium. In Chromium 161.0.8219.4 and 153.0.8010.12 (selected through `YALTAAN_ENGINE_CHROMIUM`), Enter sends the German supplier with a blank end date. Type one digit instead and Enter, Shift+Enter and Control+Enter all leave the two errors beside the field and the server receives nothing. Before checking the key independently of modifiers, Shift+Enter sent the partial date and Control+Enter left the field valid.

For the input path, `countMarked` from `scripts/lib/marked-count.ts` compared the initial binding with the one that handles changing options and partial edits. It ran both esbuild outputs of `bundleBuilt` for `library-page` in the same Node interpreter under Callgrind, Angular in production mode over jsdom. Pass `--no-opt --no-maglev --no-sparkplug --no-regexp-tier-up --no-lazy-feedback-allocation --no-flush-bytecode` to Node. In an empty form, write `Company` then `Company X` in the legal name input, dispatch a bubbling input event, tick the application and check the raw name after each write. Warm up with six pairs, then count three pairs with garbage collection outside each pair. The initial page (20,789 / 20,528 B) took 4,952,621 / 5,000,700 / 4,956,102 instructions. The updated page took 5,576,187 / 5,573,524 / 5,577,663. The least increased by 12.54%. This includes checking every select after rendering, even on an edit elsewhere in the form.

Counting calls to the description in the initial binding gives zero for each pair. Switching the attribute writer alone from `afterRenderEffect` to `afterEveryRender` gives 52 per pair in all three runs, each with a read of the error list and two attribute writes. With this change alone the least instruction count goes from 4,952,621 to 10,281,351. This measures the whole attribute update, including DOM writes. It does not isolate the cost of the callbacks. No rendering time was measured.

For numeric selection, run the `bindField` work of `packages/angular/bench/scales.ts` through `countMarked` with the same flags. The option at index `i` spells it with two decimal places. Search for the last number three times, taking the least instruction count. For 128, 256 and 512 options the lookup took 142,137, 284,217 and 568,377 instructions. The second increase is twice the first. This isolates the scan from the cost of the browser's collection.

On 2026-12-26, the extended event table below took the Angular supplier page from 20,766 / 20,679 to 20,777 / 20,775 B with `node bench/pilot/cross-framework.ts`, where the page wired by hand takes 21,488 / 21,041 B. Using the same isolated import as above gives 811 / 730 B for `bindField`. With `node --test packages/react/bench/budget.test.ts`, `useInput` takes 869 / 798 B and all three hooks take 1,333 / 1,333 B.

Repeating the legal name count above with both engines in one process on 2026-12-26 gave 5,527,226 then 5,540,648 instructions for Angular and 4,237,216 then 4,252,073 for React, taking the least of three pairs. Use the same interpreter flags with `NODE_ENV=production`, the React supplier page from `reactBundles` and `flushSync` around each React input event.

Run `node --test packages/angular/src/field.test.ts packages/react/src/input.test.ts` for the 27 prefixes and generated event sequences shared by the two bindings. In Chromium 161.0.8219.4, `node packages/react/bench/input-browser.ts` shows `Ada` when Suspense releases the input and `Bea` after the next write. A choice of B restored to A produces two notifications. A partial date reset to an empty string then set to `NaN` stays blank and invalid. `node packages/angular/bench/field-browser.ts` checks the same reset and restoration on the supplier page.

On 2026-12-26, `node --test packages/angular/src/field.test.ts` reproduced a date and a number losing a fresh edit when the field changed before rendering. Recording the receiving node kept both edits. The same generated sequences passed with React's `useInput`, which switches the control's field at commit.

On the same day, isolate the Angular binding with `countMarked` and the interpreter flags above. Strip types with Node. Supply a plain control, synchronous field notifications, an inert change detector and a renderer that records listeners. Count the input listener and render write, taking the median of three calls after two warm-ups. A text change on the same field went from 6,766 to 6,963 instructions. Replace a date field before input, set the bad-input flag and run cleanup and the subscription effect between input and write. That case went from 16,499 to 15,213 instructions. Only the second version preserved the flag. Both counts exclude framework scheduling and DOM work.

## Decision

Choose option 3. Call `bindField` once for a native control in its directive's injection context. A function gives the current field, reading a signal when the field can change. The DOM judges parsing, selection and sanitization. Angular judges when the options exist. Generated sequences check both the raw value and the control after each transition. jsdom supplies the control with a simulated bad-input flag. Chromium supplies the real flag and decides whether Enter submits.

| Event | Text | Checkbox | Number | Date | Single select |
|---|---|---|---|---|---|
| Control attached, even after its parent rendered | Current string | Current boolean | Current number or blank | Current date or blank | Current choice |
| Control detached | Stop listening | Stop listening | Stop listening | Stop listening | Stop listening |
| Input | Element string | Element boolean | Element's `valueAsNumber`, empty gives `null` | Element string | Element string, nonempty decimal converted by `Number` only with `numeric` |
| Change alone | — | — | — | — | Read like input |
| Change confirming input | — | — | — | — | No second write, even if a listener restored the node |
| Silent bad input | — | — | Element keeps edit | Element keeps edit | — |
| Bad input reported | — | — | Write `NaN`, keep edit | Write `NaN`, keep edit | — |
| Blur or Enter with any modifiers | Touch | Touch | Check edit then touch | Check edit then touch | Touch |
| Other key | No change | No change | No change | No change | No change |
| Application write or reset | Node string | Node boolean | Node, keep equivalent spelling | Node, clear bad input even for an empty string | Node choice |
| Several notifications before rendering | Last string | Last boolean | Last number or blank | Last date or blank | Last choice |
| Node replaced | New string | New boolean | New number or blank | New date or blank | New choice |
| Input after replacement, before the next render | New field takes the string | New field takes the boolean | Keep its own partial edit | Keep its own partial edit | New field takes the choice |
| Options replaced | — | — | — | — | Node choice, after every render |
| Unrelated render | Keep | Keep | Keep edit | Keep edit | Node choice |

Check an edit synchronously before submission. Read a bad input even if it sent no input event. Read its silent erasure only if this control reported the unreadable entry for this node. A new node with `NaN` has no such edit. Clear the old presentation and leave that node invalid. A value change reported by the node and an input event both request reconciliation at the next render, even when the application restored the previous value in the same batch. If the application resets an unreadable input or replaces the field before rendering, blur and Enter touch the current node without restoring the previous edit. A fresh input event starts a new edit. A reset that changes no observable value cannot signal an unreported edit.

Each notification of a value other than `NaN` ends the reported edit immediately. Returning to `NaN` before the next render leaves a blank invalid field. A new input can start another edit before that render. On a select, the first change confirming the preceding input belongs to that input. Compare the selected index with the one left by the input or by an intervening render. An empty option and no selection both read as the empty string. A different choice or a change on its own is a new entry.

For a select, prefer the exact option string, then the first numerically equal nonempty option in numeric mode. Leave no selection when neither exists. An empty option never stands for zero. The application supplies finite decimal values. The lookup takes one pass over the options and constant extra space.

Reflect requiredness, the description ID and whether the application shows errors. A change to these alone preserves the edit. The description and error callbacks run in an Angular render effect. Read a signal for every change they should reflect. A plain node read cannot notify Angular. Release subscriptions on replacement and all listeners on destruction.

The raw type must admit every entry above. A schema must reject `NaN` to block submission. The pilot keeps both `schema.invalid_type` and `rules.ordered` for an unreadable end date. Neither issue is a duplicate of the other check. The bridge adds no issue and stores no parallel value.

## Consequences

The application supplies the visible errors without warnings, includes draft choices in its options and handles groups of checkboxes itself. This binding targets a browser, with one control type per element. A programmatic submission without blur or Enter cannot detect a silent change of validity.

The form exposes what rules require. Its node exposes neither a schema nor input constraints. Standard Schema can validate values but gives no portable description of HTML bounds or requiredness. Probing it with a blank value could run asynchronous checks and cannot distinguish an invalid spelling from a required field. The pilot therefore keeps the four rule marks and no schema bounds. Applications can set additional constraints explicitly.

## Review condition

Revisit when the form exposes input constraints or a DOM parse error independently of the raw value, or when the package builds Angular declarations.
