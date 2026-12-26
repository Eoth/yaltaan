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

On 2026-12-26 the same interpreter and counting method measured the full read at the boundary. Use 100 rows with numeric `id` and `v`, identity at `id`. Set the list to its original rows for each write. For placement, put one warning per row on the saved list and read the parsed result. Use the same warnings on a list of 100 numbers for the rule and validator. For the foreign schema create 100 fresh issues with one index and a message on each call. For composition, run `checkRules` with `each` returning one warning per row and `when` selecting the full list of warnings by length.

| Instructions per call | Before | After |
|---|---:|---:|
| Write by identity | 3,011,456 | 2,671,553 |
| Submit with a snapshot | 4,184,231 | 4,265,773 |
| Place and read 100 warnings | 10,482,094 | 10,586,077 |
| Read a rule | 4,773,882 | 4,943,130 |
| Read a validator | 5,045,010 | 5,211,548 |
| Read a foreign schema | 7,285,638 | 2,689,672 |
| Compose the two rules | 1,071,963 | 2,423,559 |

The composition cost includes making ordinary copies at the first check of severity. The foreign schema avoids a separate conversion pass. For `each` count the prefixes as well as the supplied segments against one limit across the list. A failing getter inside rule composition propagates from the rule call. A failing getter on the result received by the form is a failed validation.

On 2026-12-26 repeat the count with diagnostic messages enabled. Use the same flags and `countMarked`, with two warm-ups and the median of the next three reads. Compare the sources at `efbe19b` stripped with Node's `stripTypeScriptTypes` and the output of `bash scripts/build.sh`. Pass a fresh one-element list with a warning at the empty path for each row and a fixed list of 100 indexed warnings for the length branch. Check that the 200 warnings carry the expected indices in order. Change the first field before each local read and snapshot. Place the whole list of warnings against the saved rows.

| Instructions per call | Before the bounded read | With the bounded read |
|---|---:|---:|
| Write by identity | 3,010,964 | 2,631,868 |
| Submit with a snapshot | 4,197,025 | 4,277,273 |
| Place and read 100 warnings | 10,502,190 | 10,655,678 |
| Read a rule | 4,783,629 | 5,006,171 |
| Read a validator | 5,119,343 | 5,342,533 |
| Read a foreign schema | 7,292,648 | 2,828,377 |
| Compose the two rules | 1,068,225 | 1,096,174 |

Copy an application's five issue properties at the first composition boundary. A private weak map identifies the checks of `each` and `when` that return fresh issues. Binding context retains such a check. A replacement check still supplies foreign data. A parent can prefix a fresh path or append a complete result and its error count. When the combined length might exceed either limit, count the issues again in order, preserving the first overflow and stopping there.

On the same build, `node scripts/size-report.ts` measured 8,098 / 8,061 B for the realistic form, 10,093 / 10,080 B for the form with an array and 1,674 / 1,686 B for the Angular adapter. The five-rule example used 1,724 / 1,720 B: 140 bytes for errors that say what was expected and for issues read within bounds and copied once. Whoever writes a rule reads the first, and a page that receives rules from elsewhere needs the second, so its budget goes from 1,600 to 1,750 B. A form now reads the issues of another validator itself, once and within bounds, so the linked pilot of [ADR 0109](0109-budgets-on-the-linked-pilot.md) no longer ships the conversions of `core/issue` under esbuild. The budget of `core-issue` stays at 550 B, for 487 / 498 B, with no page left to hold it against. The form checks whether a subtree can omit a value while validating declared reads. This includes an array's element description even when it has no rows. With `node bench/pilot/cross-framework.ts` the Angular page weighed 26,150 / 21,157 B and the page wired by hand weighed 28,235 / 21,431 B. Both passed 114 interactions and 264 acceptance cases.

On 2026-12-26 repeat the 100-row count above on Node 24.21.0 before and after checking the presence of the output. Use `bash scripts/build.sh` for both builds and the same `countMarked` flags, warm-ups and median. For the last two rows the schema returns either 100 fresh indexed issues or the input array as its value.

| Instructions per call | Before | After |
|---|---:|---:|
| Write by identity | 2,618,558 | 2,598,716 |
| Submit with a snapshot | 4,264,493 | 4,264,832 |
| Place and read 100 warnings | 10,635,140 | 10,607,435 |
| Read a rule | 4,994,919 | 4,966,630 |
| Read a validator | 5,267,028 | 5,241,827 |
| Read a foreign failure | 2,816,723 | 2,789,658 |
| Read a foreign success | 1,687,427 | 1,689,048 |

With `node scripts/size-report.ts`, the realistic form went from 8,098 / 8,061 to 8,099 / 8,063 B, the form with an array from 10,093 / 10,080 to 10,094 / 10,072 B and the Angular adapter from 1,674 / 1,686 to 1,684 / 1,697 B. Keep the array's output filter with the array implementation so a form without lists can leave it out. Compare rows while building the next list to avoid another pass.

Run `node bench/pilot/cross-framework.ts` on both builds. With 114 interactions and 264 acceptance cases on each page, the Angular page went from 21,240 / 21,156 to 21,179 / 21,200 B. The page wired by hand went from 21,869 / 21,410 to 21,912 / 21,422 B. The library saves 733 / 222 B.

On the same day, `node scripts/check-scales.ts '@yaltaan/(form(/draft)?|angular) '` checked 84 growth rates by instruction count. For Angular, count the calls in `packages/angular/bench/scales.ts` separately at size 100. Keep the form build fixed and load each version of the adapter through Node's `stripTypeScriptTypes`. Use the same interpreter flags and median as above. The counts include Angular's work.

| Instructions per call | Before | After |
|---|---:|---:|
| Read the children of `signalsOf` | 10,414,877 | 10,389,669 |
| Install 100 rules | 26,208,516 | 26,246,018 |
| Install a rule with 100 paths | 11,833,339 | 11,836,105 |
| Validate a change among 100 fields | 12,489,585 | 12,534,858 |
| Read 100 errors after a change | 32,269,951 | 32,409,548 |

## Decision

Choose option 4. `submitWithSnapshot(form)` calls `form.submit()`. After the batch and a successful parse it records the values checked by the form, before schema transformations. Fields keep their references. Treat values as immutable. A failed submission sends nothing and preserves the previous snapshot. A successful ordinary submission or a root reset forgets it. Without a snapshot, placement uses the current tree as in ADR 0050.

Capture the submission before reading the reply, even its length. A getter may submit again or remove a row. A reply still names the rows in the captured order. Compare against the live nodes after reading the reply.

Each issue received from a server, validator, rule or native schema contributes only `code`, `path`, `params`, `severity` and `cause`. Read each once by ordinary ECMAScript property access, including inherited getters. Never enumerate extra properties. Read lists and paths by numeric index after checking their lengths. Copy key segments including any index. For Standard Schema read only the message and optional path, unwrapping property keys. Carry the cause by reference and never inspect it, even when comparing repeated failures. An unreadable validation answer gives `form.validation_failed` with the thrown value as cause. A synchronous exception from the check itself still propagates. Check and route the same values. A warning remains non-blocking. Bound each local answer at 1,000,000 issues and 1,000,000 supplied path segments. An excess throws `RangeError` on read. An asynchronous check reports this error as the cause of `form.validation_failed`.

Apply the same table to a foreign Standard Schema result returned directly or fulfilled by a promise. Standard Schema v1 (`StandardSchemaV1.SuccessResult` in `@standard-schema/spec` 1.1.0) defines success by a falsy `issues` and requires a `value` member. Test presence on the result object by ECMAScript `in`, including inherited properties. JSON can lose an undefined member in transit. Accepting the resulting empty object would also accept a server error with no output.

| Answer, in order | Verdict |
|---|---|
| Truthy `issues`, a nonempty list of valid issues | Report each as `issue.external`, even with a value. |
| Truthy `issues`, empty or malformed | `form.validation_failed`. The limits and read errors above still apply. |
| Missing or falsy `issues`, with `value` | Success with that value, including explicit `undefined`. |
| Anything else, including `null`, a primitive, `[]` or `{ error: 'down' }` | `form.validation_failed` with the answer as cause. |

For each reply, resolve each path in the saved tree by child name, submitted rank or submitted key. Apply the fallback to the nearest included ancestor there. Keep the issue exactly when the node still belongs to the form and its current submitted value is the same by ECMAScript `Object.is`. Compare at placement, even when nobody watches the node. Moving an item preserves its identity. Removing it and inserting an equal item does not. A subsequent change clears an issue under ADR 0050.

When writing a keyed list, reuse the values read along the identity path as the write descends into the row. When placing a reply, record both the key at each submitted rank and the first rank for each key. Publish the index only after every key has been read. A failed read can then be retried on the same submitted list.

Bound the reply before any placement. Keep the form's `maxItems` limit on the issue count. In addition, allow at most 1,000,000 path segments in total, counting repeated references each time. This covers 100 segments per issue at the default limit. A sparse path must not force a copy of billions of entries. Reject an oversized reply with `RangeError`, leaving earlier issues intact.

## Consequences

The application must match replies to requests. Ignore older requests and replies after discarding the editor. The form keeps one map entry per node until the next successful submission or root reset. It retains submitted lists and their rows, including rows since removed. A field changed and restored before placement compares equal. A recomputed group may be a new object. Paths must describe the input tree even when a schema transforms its output.

## Review condition

Revisit if a caller needs simultaneous submissions or the cost of retaining the submitted tree prevents use on a large form.
