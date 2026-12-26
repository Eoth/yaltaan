# ADR 0113 — Keep the raw comparison for array dirtiness

- Date: 2026-12-26
- Status: accepted

## Context

[ADR 0044](0044-form-arrays.md) compares a list with the values of its last reset. [ADR 0047](0047-what-the-form-submits.md) hides a disabled field's changes from its group. An array above that group still reports the change. A page watching the form can warn about a value it will never send.

## Options

1. **Keep the raw comparison.** A write into a hidden field can trigger the warning.
2. **Compare submitted values.** Submission drops whole items and represents an omitted child and an included `undefined` alike. It loses both the original positions and the distinction a field comparator needs.
3. **Ask each row for its dirty flag.** A replacement row starts clean even when its value differs from the original row at that position. Resetting one field can also change its baseline independently of the array.
4. **Apply the current exclusions to both sides.** Keep the original positions and each array's own baseline. Retain the distinction between an omitted node and an included blank until the comparison.

## Measurements

On 2026-12-26 with Node 24.21.0 after `bash scripts/build.sh`, run `node scripts/size-report.ts` and `node bench/pilot/cross-framework.ts`. The table gives Brotli bytes under esbuild / Rollup. For option 4, use the same entries with the source callback of `bundleScenario` and `bundleEntry` to change only the array module. Build a comparison tree lazily for lists and groups that can omit values. Reuse each field's judged value, keep a sentinel for an omitted position and rewire the tree on each structural edit.

| Entry | Raw comparison | Current exclusions |
|---|---:|---:|
| Form with an array | 9,989 / 10,027 | 10,102 / 10,159 |
| Angular supplier page | 21,160 / 20,942 | 21,277 / 21,055 |
| Signal Forms wired by hand | 21,641 / 21,012 | 21,641 / 21,012 |

This comparison used a target of 10,040 bytes for the array and a margin of at least 60 bytes under Rollup on the Angular page. The current array budget in `bench/size/budgets.tsv` is 10,100 bytes. Option 4 exceeds the array target under both bundlers and loses by 43 bytes on that page. Option 1 leaves 70 bytes. The earlier comparison before hardening reply reads cost 125 / 124 bytes on the array entry and left 7 bytes on that page.

The following heap and instruction counts compare the original implementations of options 1 and 4, before the changes to reply handling. For the heap, run `node --expose-gc`. Build a group with one array of 1,000 groups of five numeric fields, all zero. In the conditional case give the last field a disabled condition with no dependencies that always holds. Build the description and its initial inputs before measuring. Retain five forms, collect before construction and after the last form, and divide the difference in `process.memoryUsage().heapUsed` by 5,000. For the second reading call `form.dirty.get()` once on each fresh form before collecting. Each figure is the median of five runs after a warm-up. Differences of a few bytes are within the spread.

| Bytes per row | Built before | Built after | Dirty read before | Dirty read after |
|---|---:|---:|---:|---:|
| Unconditional | 6,226 | 6,226 | 6,428 | 6,427 |
| Last field disabled | 7,742 | 7,744 | 7,949 | 8,614 |

For instructions use `countMarked` from `scripts/lib/marked-count.ts` with `node --no-opt --no-maglev --no-sparkplug --no-regexp-tier-up --no-lazy-feedback-allocation --no-flush-bytecode` under Callgrind. Use the same forms with 100 rows. In the last row set the first field to 1, 2, 1, 2, 1 and count each subsequent `form.dirty.get()` without the write. Restore zero and repeat with the last field. Keep the median of the last three reads in each case.

| Last row edited | Before | After |
|---|---:|---:|
| Unconditional, first field | 3,362,299 | 2,856,838 |
| Unconditional, last field | 3,379,652 | 2,872,245 |
| Last field disabled, first field | 3,371,639 | 3,980,020 |
| Last field disabled, last field | 3,390,731 | 1,967,371 |

An included edit in a conditional list costs more because the comparison depends on the conditions. An excluded edit can leave the comparison's inputs unchanged.

## Decision

Reject option 4. Keep option 1. An enabled, visible array compares the raw list with its own initial list by length and by position, using the fields' comparisons. A disabled or hidden array stays clean. A field left out of submission can still make its containing array dirty. A change to a condition alone need not trigger a notification.

The generated programs in `packages/form/src/properties.test.ts` compare the raw lists with Node's `isDeepStrictEqual`. The examples in `packages/form/src/array.test.ts` cover custom comparisons, a disabled field and its return.

## Consequences

For fixed rows of fields, use the row groups' flags when only active fields matter.

```ts
const items = rows.items.get();
const changed = () => items.some(row => row.dirty.get());
```

This works while membership and order stay fixed, with no nested lists and no separate resets. A newly inserted row starts clean. Resetting a field changes its own baseline independently of the array.

## Review condition

Revisit when a comparison that honors exclusions keeps both size margins without adding a parallel tree to conditional lists.
