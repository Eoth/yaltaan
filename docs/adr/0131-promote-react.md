# ADR 0131 — Promote `@yaltaan/react` to stable. Promote `@yaltaan/react/input` to stable

- Date: 2026-12-26
- Status: accepted

## Context

The external store contract of [ADR 0099](0099-react-bridge.md) needs the value returned by a call without arguments. Inference from a getter with overloads takes the last one, even when it describes a different call. The control in [ADR 0119](0119-react-input-binding.md) can be a select. React's RefCallback uses a method signature and accepts a function restricted to an input. An application can consequently replace the ref with one that cannot handle the element it receives.

## Options

1. **Use React directly.** A fixed node needs only useSyncExternalStore with its methods bound. Following lists, caching selector results and keeping a browser edit through a render remain application work.
2. **Keep the hooks and tighten the types.** Preserve React's choice of when to invoke a ref. Require it to accept the entire set of controls. Infer the getter as in ADR 0117. Read the branch once so the node watched and the one read cannot be chosen by two different accessors in one walk.

## Measurements

On 2026-12-26 with Node 24.21.0 and React and React DOM 19.3.1 with @types/react 19.3.4, after `bash scripts/build.sh`. Brotli bytes give esbuild first and Rollup second. For the adversarial counts, run the tests below with `YALTAAN_ADVERSARIAL_RECORDS=1` and `--test-reporter=@yaltaan/testing/reporter`, then apply `judgeAdversarial` from `scripts/check-adversarial.ts` to this package's exports and records. The skips are categories with reasons. `scripts/mutate.ts` covers the packages without a framework. Each manual fault below was run separately with the corresponding test.

| Criterion of §10.5 | Command and result |
|---|---|
| API and contracts | `node scripts/check-contract-tags.ts --update` covers 5 exports here. `npx tsc -p packages/react/tsconfig.json` and `node_modules/.bin/tsc6 -p packages/react/tsconfig.json` pass under 7.0.2 and 6.0.3 |
| Nominal and boundary tests | `node --test packages/react/src/*.test.ts packages/react/bench/budget.test.ts` gives 282 passed, 6 skipped, 0 failed |
| Bundle budget | `node scripts/size-report.ts` gives `yaltaan/react-adapter` 722 / 735 → 723 / 734 B, budget 1,500 B. The separate `yaltaan/react-input` goes from 869 / 798 to 877 / 894 B, budget 900 B |
| Adversarial declarations and tests | 18 records, 12 tested, 6 inapplicable, 0 deferred |
| Properties and planted faults | fast-check compares writes to native DOM controls. The tests reject bypassing either selector, reversing the key match, writing twice on a select and rejecting an exact numeric option |
| Benchmark | `node scripts/check-scales.ts --table '@yaltaan/react '` and the same for `'@yaltaan/react/input '` give four linear growths below |
| Documentation | `node scripts/check-doc-examples.ts` checks 317 examples across both languages with 960 results and compiles 11 Angular examples. [English](../guide/en/react.md) and [French](../guide/fr/react.md) cover limits |
| Real case | `node --test packages/react/src/parcel-label.test.ts` passes in Strict Mode. Replacing the input write with null in the built hook breaks the preview on the first edit |
| API review | `node scripts/check-stable.ts` reports no problems for either entry. The hooks use ReadableFormNode and AnyFieldNode of the form |

With React, React DOM and their declarations at 19.0.0, both compilers pass with `--noEmit -p packages/react/tsconfig.build.json`. The command `node --test packages/react/src/{components,index,input}.test.ts` gives 268 passed, 6 skipped. React itself drives useSyncExternalStore, suspension, hydration and cleanup. A keystroke draws the four components 1 / 0 / 1 / 0 times normally and 2 / 0 / 2 / 0 in Strict Mode. Both leave 2 / 1 / 1 / 0 active subscriptions on the four nodes, then none after unmounting.

On the supplier form, `node bench/pilot/cross-framework.ts` plays 114 interactions and 264 acceptance cases, 241 typed, on each page. With the reset listener, `reactBundles` on `libraryPage` gives 22,981 / 19,652 B against 24,065 / 20,964 B for TanStack. The shared implementation takes 1,340 application lines against 1,604. The overall verdict also depends on the form package's own budget.

With `node packages/react/bench/input-browser.ts`, Chromium 161.0.8219.4 submits the optional blank date and refuses an incomplete date for Enter, Shift+Enter and Control+Enter. The tests in `packages/react/bench/budget.test.ts` measure the three hooks together at 1,461 / 1,463 B and TanStack's reading hooks at 2,424 / 601 B. Rollup can make a smaller import for the latter.

| Work at 128, 256, 512 | Instructions before | Instructions after |
|---|---|---|
| useField, depth | 293,539 / 471,971 / 828,835 | 284,432 / 453,904 / 792,848 |
| useField, depth and list length | 348,531 / 589,811 / 1,072,371 | 340,544 / 574,144 / 1,041,344 |
| useField, list length | 192,403 / 255,251 / 380,947 | 192,256 / 256,384 / 384,640 |
| useInput, numeric choice | 142,749 / 284,829 / 568,989 | 142,749 / 284,829 / 568,989 |

With `tsc --declaration --emitDeclarationOnly` and `tsc6` on a public hook returning useInput, both compilers give TS4058 with a private Props and emit a reference to InputProps with the export. Closing over the node saves four bytes in each reading bundle compared with calling bind. The regression tests reject selecting nothing on an absent first value, entering a string child by index, leaking subscriptions through two Activity cycles, passing a path to a raw getter, keeping a confirmed choice and forcing a numeric match on a text select.

With `countMarked` and the interpreter flags of `scripts/check-scales.ts`, invoke the memo factories and have the store hook subscribe, read once and unsubscribe from a constant node. After four warmups the minimum of three calls goes from 5,058 to 4,986 instructions. On 2026-12-26, repeat the input and render write of the [numeric choice measurement](0130-promote-angular.md#measurements) with synchronous notifications, a no-op dispatch and no accessibility write. This gives 8,689 → 8,634 instructions. These counts exclude scheduling and layout.

The [reset trials](0130-promote-angular.md#measurements) include 60 React cases in Chromium and jsdom. Two partial edits survive cancellation. Nine inputs in one component add zero commits. The transition could add nine on one click. With `node scripts/size-report.ts`, the input goes from 893 / 842 to 877 / 894 B. Use React’s external store hook directly for requiredness. The input needs no selector cache. Keep a single pending task per control and release it with the ref. The first write comes before any listener or subscription, since React receives no cleanup from a ref that throws. A test counts none left on the document and the node.

## Decision

Choose 2. Keep the two reading hooks together and the input in its own entry. Take the node first. With no selector, return the snapshot. A selector that can be absent gives the union. An overloaded getter gives unknown. The first type argument of useNode describes the node. React judges snapshots by Object.is and owns subscription and cleanup, including Strict Mode and interrupted renders.

Keep the relative path second in useField. An empty path reads the node's raw value. A string enters an own child. An index follows the position and a key follows the item through moves. A missing step, including an attempt to enter a field, gives `undefined`. Keep subscriptions to lists on the way. Only a commit redirects them. Selectors run on the resulting snapshot including absence.

Keep the [event table](0116-angular-field-binding.md#decision) for one uncontrolled control per useInput call. Require an input, a select or null at the ref boundary. A non-null attachment gives React a cleanup. Keep numeric conversion off, the description absent and invalid false by default. No hook adds issues or derives HTML bounds. After a reset, including a successful React form action, reconcile the control with the current field even if no notification arrived. Leave unrelated controls to the browser. Export InputProps so a hook returning these props can emit a declaration.

Apply the [native reset table](0130-promote-angular.md#decision) to the committed control, including the reset after a successful action. No transition or render is needed.

## Consequences

The application provides immutable snapshots and matching server and hydration data. Key scans cost the length of the list. Pass the item itself to a repeated row. A narrower ref or a selector assuming the last overload of get now fails type checking. For a known overload, expose the zero-argument call alone.

## Review condition

A change to React's snapshot or callback ref lifetime, or a pilot that can remove the bridge while retaining the same subscriptions and editor behaviour.
