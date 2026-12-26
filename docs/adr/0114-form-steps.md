# ADR 0114 — Check a step through the paths it covers

- Date: 2026-12-26
- Status: accepted

## Context

The supplier page checks the company while the catalogue can still be empty. Its last step covers both documents and declarations. A change to the country can invalidate the documents. The form already places each issue on a node and tracks which checks can still affect that node ([ADR 0043](0043-form-package.md), [ADR 0045](0045-form-validators.md)).

## Options

1. **Use the selected nodes and `Array.every`.** Both pages already hold those nodes. Their parsed results include errors below them and account for outstanding checks.
2. **Filter the root's error list.** This requires a read of the entire form. A pending check can leave the list empty. A server issue can retain a path into an omitted field even though it landed on its parent ([ADR 0111](0111-submission-snapshot.md)).
3. **Register steps with the form.** This would duplicate the page's choices about membership, navigation and when to reveal errors.

## Measurements

On 2026-12-26 with Node 24.21.0, after `bash scripts/build.sh`, `node scripts/size-report.ts` measured 8,001 / 8,043 Brotli bytes for form-realistic and 10,035 / 10,085 for form-array under esbuild / Rollup. The budgets are 8,100 and 10,100 bytes respectively.

`node bench/pilot/cross-framework.ts` passed [ADR 0053](0053-form-proven-on-a-second-framework.md). Each of the five pages passed 114 interactions and 264 acceptance scenarios, including the step checked alone and the rule across steps. The two applications take 1,363 lines against 1,603. The Angular page takes 21,106 / 20,867 bytes against 21,534 / 20,874 for Signal Forms wired by hand. The React page takes 22,280 / 18,792 against 23,814 / 20,402 for TanStack Form.

`node --test packages/form/src/steps.test.ts` checks 300 generated selections and replies. The judge filters the supplied issues by path prefix using Node's `isDeepStrictEqual` on segments, accounting for a move that changes the submitted list and root. The four tests caught all eight faults tried by hand in issue placement, aggregation, warnings, touch, rules, pending checks and snapshot handling.

## Decision

Choose option 1. A step selects live nodes by their paths. It covers the union of their subtrees. An issue belongs to the step exactly when a selected path is a segment prefix of the path of the node holding it. A row keeps its key across moves. The paths a rule reads have no bearing on where its issues count.

| What the step covers | Can advance |
|---|---|
| A pending node, even without issues | No |
| An issue with missing severity or severity `error` | No |
| Only warnings or no issues, with no pending node | Yes |
| No paths | Yes |

Select branches that stay in the submission, as the pilot does. For those branches the test is `parts.every(part => part.parsed.get().ok)`. A conditional child can be omitted without blocking its parent. If selecting the child itself, check for pending work and non-warning issues explicitly. Omission alone also makes its parsed result an error ([ADR 0047](0047-what-the-form-submits.md)). Show an error from a server on the included ancestor that received it, even when its path still names an omitted child.

Touch all selected branches together before testing. The page remembers which steps to reveal, including errors on empty lists. Keep other steps in the form. On final submission check the root, including earlier steps and global errors.

## Consequences

No new export, state or code in a form bundle. A step is a decision about navigation. An ancestor can still read other branches and a later edit can invalidate a step already visited. An error on the root blocks final submission and only affects navigation if the step selects the root.

## Review condition

Revisit if a page needs to decide a step without resolving its paths to live nodes, or if a pilot needs validation that the selected nodes cannot express.
