# ADR 0097 — Counts, folds and conditional rules

- Date: 2026-12-26
- Status: accepted

## Context

The rules of §7.10 run on raw values, on the projections of a form and after any Standard Schema. A consumer needs the complete reads and targets before it sees the first value (ADR 0034, 0046, 0048 and 0049). The pilot already chooses a rule on documents by country. The three positional arguments sketched for `aggregate` in §7.10 exceed the limit of two in §5.7. One options object holds the reducer, its initial value for an empty list, the predicate and the optional field path.

## Options

1. **Native, or do nothing.** A custom rule per condition, or an array reduction after validation. The application repeats the declarations, the blank test, the bounds and the logic for required fields.
2. **Choose declarations at check time.** A changed field can then be invisible to the form.
3. **Bind context at construction, take the union of cases, and fold at one declared path.** Kept. An inactive case can cause another check, but no stale answer.

## Measurements

On 2026-12-26 with Node 24.21.0, after `bash scripts/build.sh`, `bundleScenario` and `measure` from the size report on `bench/size/yaltaan/rules-five.js` and `packages/rules/dist/index.js` gave 1,537 / 1,547 and 2,796 / 2,799 bytes brotli respectively (esbuild / Rollup). `node scripts/check-scales.ts --table '@yaltaan/rules '` counted 635,142 instructions for a list count by `atLeast` at 512 elements.

On the same day, `node scripts/size-report.ts` gave 1,546 / 1,549 for the five rules. Bundling the entire entry again gave 3,822 / 3,830. The Angular adapter moved from 1,479 / 1,494 to 1,485 / 1,496. It includes `checkRules`, which now walks the issues directly instead of building a callback per rule.

The same instruction counts at 512 elements gave 921,162 for `atLeast`, 921,190 for `atMost` and 1,012,071 for `aggregate`. Checking own indexes costs a lookup per element. A successful `each` no longer constructs a prefix array per element and went from 5,661,265 to 5,653,295 instructions. For 4,400 rules, `checkRules` went from 41,413,397 to 38,364,368 instructions.

`node --test packages/rules/src/*.test.ts` exercises the table of filled subsets, native filter, reduce and flatMap on generated lists, and the pilot's country condition. Angular Signal Forms 22.3.0 with `validateRules` and TanStack Form 1.33.5 with `refine` both placed three issues under two keyed lists and cleared them when the case changed.

Repeating the measurements on 2026-12-26 after skipping the path walk for an empty field gave 781,898 instructions for `atLeast`, 781,926 for `atMost`, 872,807 for `aggregate`, 1,698,100 for `unique` on distinct keys and 5,477,825 for a successful `each`. The internal symbol is still created on first use. Checking every own index when copying paths and groups of paths raised the cost of building and checking `atLeast` over fields from 20,641,951 to 28,997,248 instructions at the largest size. Keeping ordinary array iteration for that trusted configuration gave 20,641,081.

The five rules weigh 1,539 / 1,544 bytes brotli, the entire entry 3,912 / 3,930 and the Angular adapter 1,487 / 1,496. Only the minified names changed in the esbuild bundle of the adapter.

These figures were reached with errors that named what was wrong in one word, `TypeError: path`. With sentences, `not a path of names and indexes`, `not 2 path(s) or more`, the five rules weigh 1,580 / 1,584.

## Decision

| Rule | Reads | Targets and result |
|---|---|---|
| `atMost(n, source)` | As for `atLeast` | If the count exceeds n, each filled field, or the list once, gets `rules.at_most` with `maximum` and `count`. No required path, even when n equals the number of fields. |
| `aggregate(list, { at, initial, reduce, check })` | The value at `at` in each element, the element itself by default | Left fold of the nonblank values in index order. Check the result once, including the initial value for an empty list. A failed check gives `rules.aggregate` on the list. |
| `when(path, cases)` | Discriminant and all case reads | All case targets. Run just the matching list of rules in order, including for required fields. No match gives nothing. |
| `withContext(context, build)` | The rule built once with that context | The same rule's targets, issues and requirements. Build again for a new context. |
| `each` around any of these | Prefix every read by list and wildcard, include identity | Target the list for its limit, prefix the inner targets likewise. Prefix each result with list and index or key with index (ADR 0071). |

Counts keep the bounds of ADR 0034. Until a limit stops the walk, list rules visit the indexes for which `Object.hasOwn(list, index)` holds, in ascending order. A hole contributes nothing, even with an inherited value. An own `undefined` is an element for `each` and blank for counts, folds and uniqueness. Each walk captures the numeric length once, even when a proxy gives an object that converts to different numbers on successive comparisons. An absent list or a non-array has no elements. Above one million elements, a list rule gives only `rules.too_large` without inspecting an element or running the fold. A fold keeps one accumulator. Its initial value and context are immutable inputs, and callbacks are pure. A callback sees field data as `unknown`. Case keys are primitive, compared as by a native Map, including NaN and an absent field as undefined. The map and its lists are copied at construction. Rules, paths and callbacks are application code. Supply dense ordinary arrays for paths and groups of paths. Builders copy the values yielded by iteration, which can include inherited segments on an array with a custom prototype. Data may be untrusted.

The budget of `yaltaan/rules-five` becomes 1,600 bytes, from 1,550: 41 bytes for errors that say what was expected where a rule is built wrong, which whoever writes it reads, against none for whoever fills in the form.

## Consequences

The fold can express a sum, a bound or a relation between consecutive values without making an intermediate list. It marks the list alone. A rule targeting a particular row from its predecessor remains a custom rule. A form sees all branches even when mutually exclusive. The depth of a check is the depth of the rules. Shared sublists can multiply the work as in ADR 0034.

## Review condition

A consumer that can change its subscriptions when a case changes, or a pilot that needs a fold targeting individual rows.
