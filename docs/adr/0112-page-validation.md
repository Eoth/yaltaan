# ADR 0112 — Stop validation requests when a page closes

- Date: 2026-12-26
- Status: accepted

## Context

The supplier page can close while a check waits for typing to stop or for the server to answer. Unsubscribing a view leaves the form usable by other views. Clearing the SIREN and removing the contacts to force a new validation destroys the draft and assumes a fixed set of checks.

## Options

1. **Compose the two native signals.** [ADR 0045](0045-form-validators.md) already gives each run a signal. The application knows which requests belong to the page and when to end them. It must check the combined signal at the point of dispatch.
2. **Give `createForm` a signal.** This would tie all validators to one lifetime, including checks shared with another view. It would also require deciding what a discarded form submits and whether it can resume.
3. **Add a close method.** Stopping pending runs alone leaves lazy reads free to start more. A permanent stop needs the same decisions as option 2.

## Measurements

On 2026-12-26 with Node 24.21.0, `bash scripts/build.sh` then `node scripts/size-report.ts` measured 8,017 / 8,068 B for form-realistic, 10,024 / 10,088 B for form-array and 1,479 / 1,494 B for the Angular bridge (Brotli, esbuild / Rollup). The Rollup margins are 32, 12 and 6 B. The recipe lives entirely in the application.

On the same build, `node bench/pilot/cross-framework.ts` passed [ADR 0053](0053-form-proven-on-a-second-framework.md). Each page passed 114 interactions and 264 acceptance scenarios. The Angular page went from 20,879 / 20,680 B ([ADR 0111](0111-submission-snapshot.md)) to 20,768 / 20,687 B against 21,338 / 20,695 B for Signal Forms wired by hand. The two applications together take 1,408 lines against 1,603. The React pilot still uses its own cleanup.

The first Angular page with cancellation took 20,962 / 20,770 B. Sharing one select for text choices and numeric rates and reading the enclosing field's signals removed the excess. This adds a kind check at input. Callgrind in the Node interpreter, median of three pairs of writes after two warm-ups, counted 38,094 → 40,682 instructions for text, 38,122 → 40,672 for a text choice and 31,089 → 41,785 for a rate. These counts isolate the handlers with a form field, Angular signals and a stand-in for the element. They exclude rendering. Rates previously used a separate handler.

`node --test packages/angular/pilot/close.test.ts packages/angular/src/guide.test.ts` checks the draft by identity, dispatches against Node's mock clock and cancellation through native signals. The old page lost the draft on immediate destruction. The component example caught all four omissions tried independently, removing the cleanup, the final check or either source of the combined signal.

With the field binding, updated rules and snapshot support on 2026-12-26, the same comparison gives 20,977 / 20,727 B against 21,534 / 20,874 B. As first measured, replacing only the page setup and teardown with the previous draft-clearing implementation in the input of `angularBuild` gave 20,919 / 20,714 B against 21,018 / 20,762. The change costs 99 B under esbuild and 48 B under Rollup. Neither form entry imports page code. All five pages still pass 114 interactions and 264 acceptance scenarios each. The two applications take 1,363 lines against 1,603. See [ADR 0111](0111-submission-snapshot.md) for the corresponding form sizes.

## Decision

Choose option 1. Allocate one `AbortController` per page lifetime. Combine its signal with each validation signal using `AbortSignal.any`. After the last wait, call `throwIfAborted()` immediately before dispatch and pass the combined signal to the transport. The platform decides the first abort and preserves its reason.

| First abort of either signal | Effect on the request |
|---|---|
| Before dispatch, including an already closed page | No request starts |
| After dispatch, while waiting | The transport sees an aborted signal |
| After the response | No response is undone |
| Neither signal aborts | The check proceeds normally |

Use `DestroyRef.onDestroy` in the Angular component that creates the form. In React, create the controller and form together outside render, ending them on final unmount. If an effect manages them, each setup creates a fresh pair, including the second setup in Strict Mode. Never end a shared form when a row or one subscriber goes away.

## Consequences

No public API or graph change. Closing a page writes no field and needs no final read. The rule covers cooperative checks of a discarded form. It does not cancel schemas, submissions or the server's own work. A timer may still expire. A validator can still settle on the discarded form, including with a rejection as in ADR 0045. Do not reuse the discarded form.

## Review condition

Reopen if an application needs to suspend and resume checks on the same form or must cancel work inside a validator that cannot receive the application's signal.
