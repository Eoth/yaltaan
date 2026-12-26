# Travel expenses in React

The following policy is fictional. The exchange rates are fixed for the claim. A receipt is the reference of a document already filed. The page simulates the reviewers locally. It provides neither storage nor authorization.

| Input or action | Effect |
|---|---|
| Claim | One to twenty lines, each with a stable key. A draft can be empty or invalid. |
| EUR, USD or GBP | A positive amount, one to six ASCII digits before the optional point and one or two after it. Only a single zero can start a fraction below one. No sign, spaces or leading zeros. |
| Receipt | Required for money. One to sixteen uppercase ASCII letters or digits, unique among visible receipts. Mark every duplicate. |
| km | Positive whole kilometres, up to six digits. Hide and retain the receipt. Leave it out of checks and the claim. Reinterpret the same input on every unit change. |
| Conversion | EUR, USD and GBP pay 100, 90 and 115 euro cents per unit, travel pays 42 per kilometre. Round each line to the nearest cent, ties up, then sum. A bad quantity blanks that line and the total. Receipts never alter amounts. |
| Save draft, Restore | Save raw lines, including hidden receipts, even with errors. Restore the last save or opening values. Either clears displayed errors. |
| Submit | Reveal all errors until save or restore. Only a valid claim goes to the manager. Freeze editing during review. |
| Approve, Return | From 100 euros inclusive, finance must approve after the manager. Either may return the claim for editing, cancelling all approvals. Only the last approval releases one ordered claim with its rounded lines, total and reviewers. |

The catalogue uses JavaScript string operations and exact BigInt ratios to judge the page arithmetic. The DOM and the callback arguments judge the controls, draft, messages, approvals and submitted data after each action.

## Run the comparison

From the repository root, run `bash scripts/build.sh`, then `node --test examples/second-pilot/*.test.ts bench/pilot/expenses.test.ts`. Run `node bench/pilot/expense-report.ts` for application lines and Brotli bytes. It plays both catalogues on each of the four bundles before reporting. On a dedicated machine, `node --expose-gc bench/pilot/expense-report.ts --time` also reports the best and median edit in jsdom over nine passes, alternating the order of the two esbuild pages. Each pass edits the tenth of twenty lines forty times. This includes event dispatch and React updates. It excludes opening, submission, layout and paint.

Render the named `Page` from [library-page.ts](library-page.ts) or [tanstack-page.ts](tanstack-page.ts) with two synchronous callbacks, `save(draft)` and `pay(claim)`. Pass a saved draft as `opens` on mount to resume editing. A draft holds a `lines` array with distinct keys of 1 to 64 code units, a known unit, and the original single-line strings for quantity and receipt (at most 9 and 16 code units). An unreadable draft displays an alert. Storage, schema upgrades, file transfer and server checks belong to the host application.

[scenarios.ts](scenarios.ts) generates quantity boundaries in every unit and switches the same input between money and distance. [The driver](../../bench/pilot/expenses.ts) types the acceptances into blank rows that already have their keys. Interactions also exercise the Add button and opening saved values. The checks read the controls, the field descriptions, the totals, the current reviewer and every value leaving the page.

Both pages render the same labels, constraints and messages. The [library page](library.ts) binds the controls with `useInput` and reads the receipt field's visibility. The [TanStack page](tanstack.ts) uses `setFieldValue` and the same distance test for projection and display. [ADR 0119](../../docs/adr/0119-react-input-binding.md) compares their application lines and bundles.
