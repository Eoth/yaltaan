# ADR 0111 — Resolve server issues in the submitted tree

- Date: 2026-12-26
- Status: accepted

## Context

[ADR 0050](0050-what-the-server-answers.md) resolves a reply when it arrives. Removing the first contact can send its error to the next contact. Editing an email can block a new submission with a refusal of the previous address. A schema can change a field's representation, and a group represents both an omitted child and a field holding `undefined` with the same property value.

## Options

1. **Keep the reference check.** Comparing the result of `submit()` with the latest parsed result discards useful errors after unrelated changes. Two inputs can also parse to the same output.
2. **Remember every successful submission.** This retains values and removed rows even in forms that never handle a reply.
3. **Request a snapshot at submission.** Only callers expecting a reply keep the values. Reuse the list of nodes each submitted array already records for schema errors.
4. **Import the submission that remembers inputs.** Keep the zero-argument method assignable as an event or promise callback. A form that only calls that method needs no capture traversal.

## Measurements

On 2026-12-26 with Node 24.21.0 after `bash scripts/build.sh`, use `bundleScenario` on the two form entries of `scripts/size-report.ts` and `bundleEntry` with `angularBuild` on the supplier page. Sizes in Brotli bytes, esbuild / Rollup. The page uses the field binding and cancellation. The three entries submit without requesting a snapshot. Only the page imports `placeIssues`.

| Entry | Before snapshots | Method option | Separate import | Read once | Final |
|---|---:|---:|---:|---:|---:|
| Realistic form | 7,983 / 8,033 | 8,048 / 8,100 | 8,005 / 8,065 | 8,162 / 8,208 | 7,992 / 8,030 |
| Form with an array | 9,999 / 10,072 | 10,061 / 10,126 | 10,057 / 10,087 | 10,150 / 10,206 | 9,898 / 9,946 |
| Angular page | 21,245 / 21,014 | 21,405 / 21,124 | 21,277 / 21,068 | 21,376 / 21,090 | 20,977 / 20,727 |

The fourth column of figures adds the bounded copy of issues to the separate import. A warning inherited from the prototype previously blocked submission. Repeating one issue with 1,000 extra enumerable getters 100 times ran them 100,000 times. It now runs none. The final implementation shares the initialization and write traversal, keeps ordered children on each group, uses one index for matching and checking keys and keeps the answer of the current asynchronous run. The page keeps the four blank rows together, outside the template.

To isolate the remaining cost, use the source callback of the same bundlers to remove both snapshot resets from the final form, read the current value in placement and skip the snapshot check. The three entries then weigh 29 / 19, 24 / 15 and 59 / 63 B less. The traversal and comparison code ship only where imported. `node scripts/size-report.ts` and `node bench/pilot/cross-framework.ts` measure the final entries.

On the same build, `node scripts/check-scales.ts '@yaltaan/form '` counted 83 growths. For `submitWithSnapshot`, doubling the nodes doubles the work on a list and on a chain. A key getter may submit again during placement. The lookup and the comparison must use the same snapshot even then.

Count instructions with `countMarked` from `scripts/lib/marked-count.ts` in the Node interpreter under Callgrind. Use `--no-opt --no-maglev --no-sparkplug --no-regexp-tier-up --no-lazy-feedback-allocation --no-flush-bytecode`. The table gives the median of three calls after two warm-ups. Each row compares the method option before the changes with the final code. The last two cases include the cost of copying issues at the root, where the old form kept the supplied objects.

| Work on 100 rows | Method option | Final |
|---|---:|---:|
| Ordinary submission | 2,852,534 | 2,560,820 |
| Place a warning after ordinary submission | 583,881 | 577,184 |
| Submission with snapshot | 4,376,849 | 4,185,174 |
| Place a warning after taking a snapshot | 63,875 | 57,918 |
| Read a rule returning 100 warnings | 4,572,720 | 4,787,379 |
| Read a validator returning 100 warnings | 4,899,292 | 5,062,992 |

For each submission mode, build an array of 100 groups with fields `k` (the row index) and `v` (zero). Set the first `v` to 1 through 5 before counting each submission. Then set it to 10 through 14 before counting each placement at `[99, 'v']`. For each local check, build an array of 100 zeros, with the rule reading the whole array or the synchronous validator on the array. Return a fixed list with one warning per index. Set the first field to 1 through 5 before counting each `parsed.get()`. All writes are outside the marks.

With `node --expose-gc`, keep a `WeakRef` to the snapshot, place a warning on a field, edit a sibling and call `submit()`. After five turns of `setImmediate` followed by `gc()`, the warning remained and the snapshot was collected.

## Decision

Choose option 4. `submitWithSnapshot(form)` calls `form.submit()`. After the batch and a successful parse it records the values checked by the form, before schema transformations. Fields keep their references. Treat values as immutable. A failed submission sends nothing and preserves the previous snapshot. A successful ordinary submission or a root reset forgets it. Without a snapshot, placement uses the current tree as in ADR 0050.

Each issue received from a server, validator, rule or native schema contributes only `code`, `path`, `params`, `severity` and `cause`. Read each once by ordinary ECMAScript property access, including inherited getters. Never enumerate extra properties. Check and route the same values. A warning remains non-blocking. Bound each local answer at 1,000,000 issues and 1,000,000 supplied path segments. An excess throws `RangeError` on read. An asynchronous check reports this error as the cause of `form.validation_failed`.

For each reply, resolve each path in the saved tree by child name, submitted rank or submitted key. Apply the fallback to the nearest included ancestor there. Keep the issue exactly when the node still belongs to the form and its current submitted value is the same by ECMAScript `Object.is`. Compare at placement, even when nobody watches the node. Moving an item preserves its identity. Removing it and inserting an equal item does not. A subsequent change clears an issue under ADR 0050.

Bound the reply before any placement. Keep the form's `maxItems` limit on the issue count. In addition, allow at most 1,000,000 path segments in total, counting repeated references each time. This covers 100 segments per issue at the default limit. A sparse path must not force a copy of billions of entries. Reject an oversized reply with `RangeError`, leaving earlier issues intact.

## Consequences

The application must match replies to requests. Ignore older requests and replies after discarding the editor. The form keeps one map entry per node until the next successful submission or root reset. It retains submitted lists and their rows, including rows since removed. A field changed and restored before placement compares equal. A recomputed group may be a new object. Paths must describe the input tree even when a schema transforms its output.

## Review condition

Revisit if a caller needs simultaneous submissions or the cost of retaining the submitted tree prevents use on a large form.
