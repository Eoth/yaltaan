# ADR 0128 — Promote `@yaltaan/rules` to stable

- Date: 2026-12-26
- Status: accepted

## Context

The rules of [ADR 0034](0034-rules-package.md), [ADR 0071](0071-an-element-named-by-its-key-and-its-index.md), [ADR 0097](0097-composing-rules.md) and [ADR 0098](0098-explaining-requirements.md) also drive form subscriptions. A second property read can select a different callback from the one checked, or put a duplicate on a row the rule never saw. The public signature of `refine` needs the frozen Standard Schema v1 contract of [ADR 0052](0052-contracts-frozen-form-judged-later.md).

## Options

1. **Native, or do nothing.** A loop over known rows can collect every missing field. Choose this for a single check with no subscriptions, required fields or integration with other validators.
2. **Use a predicate or a validation engine.** [Zod refine](https://zod.dev/api#refinements) can give a custom issue a path. [Valibot check](https://valibot.dev/api/check/) takes a predicate and optional message. Both fit a check tied to one schema. [Vest](https://vestjs.dev/docs/get_started) groups tests by field and keeps earlier results for focused updates. [Signal Forms](https://angular.dev/guide/forms/signals/validation) gives validators a reactive field context and lets a tree validator target several fields. [json-rules-engine](https://github.com/CacheControl/json-rules-engine) evaluates facts against JSON conditions to trigger events. Each solves a different part of the problem.
3. **Keep one synchronous rule object.** Explicit reads and targets work before the first value arrives. The same check can run on a server and behind any Standard Schema. Keep state, scheduling and messages with the caller.

## Measurements

On 2026-12-26 with Node 24.21.0, after `bash scripts/build.sh`, `node scripts/size-report.ts` measured 1,724 / 1,720 B brotli (esbuild / Rollup) for `yaltaan/rules-five` before promotion. The earlier baseline of 1,580 / 1,584 B predates bounded issue reads and the fast merge for composed checks.

| Criterion of §10.5 | Command and result |
|---|---|
| API, types and contracts | `node scripts/check-contract-tags.ts --update` checks 332 exports on 22 subpaths, 30 here. With the empty tuple on the overflow marker, `npx tsc -b` and `node node_modules/@typescript/typescript6/bin/tsc6 --noEmit` each report four errors in the new list test. With `Path`, both pass under 7.0.2 and 6.0.3, including the frozen Standard Schema types |
| Nominal and boundary tests | `node --import ./scripts/test-env.ts --test packages/rules/src/*.test.ts` gives 1,394 passes, 23 categories inapplicable and 0 failures |
| Bundle budget | `node scripts/size-report.ts` passes. The five rules weigh 1,825 / 1,809 B of 1,850 B, identical before and after the path type change. The increase of 101 / 89 B over the pre-promotion build covers row identity, the captured condition, cross-realm dates and the four corrections below. A shared issue factory for field groups and a single pass over missing targets keep the bundle within budget |
| Adversarial declarations and tests | `YALTAAN_ADVERSARIAL_RECORDS=1 node --import ./scripts/test-env.ts --test --test-reporter=@yaltaan/testing/reporter packages/rules/src/*.test.ts` gives 108 records. `judgeAdversarial` from `scripts/check-adversarial.ts` on this package gives 18 functions, 85 tests, 23 inapplicable, none deferred |
| Properties and planted faults | The same tests check determinism, declared reads, monotonicity and the laws below. `node scripts/mutate.ts --lines 'rules/src/'` plants 942 faults across the three source files. Tests catch 862 and cost catches 62. The remaining 18 are equivalent. In particular, both NaN and undefined from the private comparator fail both tests for a passing order |
| Benchmark | `node --test --test-name-pattern='rules.ts' bench/perf/scenarios.test.ts` passes three checks including equal answers. `node scripts/check-scales.ts --table '@yaltaan/rules '` confirms 27 growths. Building `refine` takes 673,916, 1,339,658 and 2,673,696 instructions at 128, 256 and 512 rules |
| Documentation | `node scripts/check-doc-examples.ts` gives 317 examples and 944 assertions. The [English](../guide/en/rules.md) and [French](../guide/fr/rules.md) pages exercise both a known code and the default branch |
| Real case | `node --test examples/recipes/check-shipment.test.ts` passes one test. Before the fix a second lookup in `unique` failed with `parcel fetched again` |
| API review | `node scripts/check-stable.ts` accepts 15 of 22 entry points including this one, after [ADR 0127](0127-promote-schema.md), whose `StandardSchema` type `refine` names. See the review below |

Seven runs ended with SIGKILL. Repeating the affected lines with `node scripts/mutate.ts --lines --all-faults 'rules/src/index.ts:(162|168|173|888)$'` caught all seven in the pilot test. The totals count each fault once.

For `exactly`, building a rule and checking a valid group gave a spread of 6.0% between the lowest two instruction counts, above the 5% limit. At the same 1,100, 2,200 and 4,400 fields, building and reporting every excess field takes 9,942,053, 19,882,157 and 39,712,852 instructions. Checking a valid group again with a rule already built takes 2,836,094, 5,676,538 and 11,327,390.

For the shipment counts use [Counting a scenario](0120-promote-number.md#counting-a-scenario) with `rules` in place of `reading`. The table gives the lower of two counts for one call in the Node interpreter. All three sides return the indexes of parcels missing a tracking number. The native loop and Valibot 1.5.0 check already typed rows. The rules also select the confirmed state, produce qualified issues and project their paths to indexes. Use the loop when the indexes alone suffice.

| Rows | Missing | N | Native | Valibot check | Rules before review | Rules after |
|---|---:|---:|---:|---:|---:|---:|
| 1 | 1 | 100 | 1,916 | 7,314 | 27,125 | 25,323 |
| 100 | 10 | 5 | 32,965 | 666,659 | 1,103,467 | 1,022,590 |
| 1,000 | 1,000 | 1 | 608,004 | 11,967,062 | 16,805,466 | 14,835,702 |

At 100 rows the original check took 1,143,369 instructions. Capturing the method at construction removed an argument array per rule per row. Collecting missing fields directly now saves an intermediate array per row. The merge of composed checks still uses the original check function as its key.

### API review

- Keep `Rule` as a record. Its callbacks and all options with callable values are function properties, so a callback expecting a string cannot stand in for one accepting unknown values. A builder reads the callbacks and declarations it checks once. A rule built by `withContext` keeps its optional name, and a context change means rebuilding it. No generator, overload or regular expression is needed. A getter, callback or validator that throws interrupts the operation with the same exception.
- Keep the condition first in `requiredIf`, with nonempty reads in argument order, followed by nonempty targets. An absent own field, undefined, null, the empty string and an empty array are blank. A condition sees blanks. The condition makes every target required and marks only blanks. `allOrNone` marks the remaining blanks once any field is filled. `mutuallyExclusive` marks every filled field once two are filled. Both groups need at least two paths. Measure the minimum on the paths actually yielded, including for array subclasses.
- Keep `atLeast`, `atMost` and `exactly` with the bound first, then either a group or a list source in one union. The bound is a nonnegative safe integer. Groups need at least one field and at least as many fields as the bound. Count repeated paths separately. Mark blanks on a shortfall, filled fields on an excess, in declaration order. On a list, mark the list once. Keep `count` and respectively `minimum`, `maximum` or `expected` as parameters.
- One definition says which fields a rule requires, the one ADR 0034 wrote: those it cannot hold without. A field is required when the rule can hold with it filled and cannot with it blank, whatever becomes of the fields still blank. The groups returned only what was still to fill, so a field lost its mark as soon as it was filled, while a target of `requiredIf` kept it. `allOrNone` now requires each field another filled one calls for, `atLeast` and `exactly` the whole group when the bound is its size, and the list from a count of one, which nothing required before. A test compares every group of two to four fields, every bound and every way to fill them with a search over all completions.
- An option or a severity planted on `Object.prototype` is not the word of whoever writes a rule. A planted `severity` turned every error into a warning, and `refine` accepted the value. A planted `at` made a count or an `aggregate` read another field than the element. The same value is now read as absent.
- `unique` compares numbers and texts behind the name of their kind, `number1` or `string1`. V8 places a 32-bit integer in a Map by a hash without a secret, so 32,768 chosen numbers of a 350 KB body all met in one place and took 3.9 s. Some versions, as the one of Deno 2.9.9, do the same to a text of digits: 7.9 s for as many. Both take the time of ordinary ones now. A test and a scale scenario build such numbers from the hash. A `bigint`, which JSON cannot carry, is still compared by itself.
- List paths come first. Missing lists and non-arrays are empty. Visit own indexes in ascending order, including an explicit undefined for `each`. Counts and `aggregate` skip blanks at the selected field, the element itself by default. Check the initial accumulator once on an empty fold. `unique` takes the comparison path second. Skip blanks before and after projection, use SameValueZero, and keep the first 16,000 UTF-16 units for strings. With `identity`, retain row references so a duplicate can be named without a second index lookup. Within `unique`, read the key only for a retained issue, never for the overflow marker. Both `unique` and `each` use the index alone for a blank identity and `{ key, index }` otherwise.
- `ordered(start, end)` skips either blank and marks the end on a reversed or incomparable pair. Keep equality unless strict. The default compares like kinds, dates by their internal time value across realms and strings by UTF-16 code unit. Offsets in timestamps need a custom comparison. `when` takes the discriminant before the map of primitive cases, runs only the matching case and declares every branch. An absent discriminant matches undefined.
- Keep rules before values in the queries. Empty rule lists give empty results. Keep duplicates in `requiredPaths` and `explainRequired`, up to 1,000 in rule order, including evidence only in the latter. The optional `ruleCycle` compares declarations in enumeration order and returns the first closed walk in depth-first order or undefined. `assertDeclaredReads` checks the two walks separately on the supplied data. Neither diagnostic schedules work.
- `checkRules` keeps the first 1,000 warnings and stops on the 1,001st error. The overflow marker replaces that error at the root, even for nested checks. Both limit codes keep `maximum`. A list above one million gives `rules.too_large` without inspecting its rows. Crossing the application boundary reads only the five issue members once per entry. Invalid issue counts or more than one million path segments copied by an `each` check, including prefixes, throw RangeError.
- `refine(schema, rules, options?)` preserves Standard Schema input and output types, validation options, receiver and asynchronous results. The output comes from the schema alone: an annotation on `resolveKey` no longer widens it. Read each result field once and return the very value checked on success. Only a callable `then` makes the answer asynchronous. Rules see accepted output only. Omit warnings, use error codes as messages by default and use the element index unless the caller supplies a resolver. A resolver result of -1 or undefined stops at the list. Building the wrapper checks each rule and therefore costs O(r), even if validation never runs.

## Decision

Choose 3. Promote all 30 exports together after the shared Standard Schema type is stable. A new rule can have its own [issue code](../issue-codes/rules.md). A minor release may add a code or an optional parameter. It may never remove or rename an existing code or parameter or change its meaning. Application rules can still return any shared `Issue`.

If any member of an issue union can name a field, every member declares `path: Path`. The overflow marker still has an empty path at run time. Giving it the type `readonly []` makes TypeScript require a `never` argument for `issue.path.includes('email')` on the union. TypeScript 7 and 6 check that an application can filter, find, group by first segment and prefix paths across a list of `RuleIssue` values.

Set the ceiling for the five pilot rules to 1,850 B. [ADR 0111](0111-submission-snapshot.md) put it at 1,750 B. Keeping each option takes the five rules to 1,754 / 1,733 B. The definition of a required field, the planted names and the numbers of `unique` take them to 1,825 / 1,809 B. The 1,600 B ceiling before it left no room for reading inherited issue fields once, checking lengths and preserving the order and separate limits of errors and warnings across compositions. Keep the full diagnostics on invalid arguments.

The law for a builder is substitution by the first value of each configuration property. Call option functions as plain functions, including `when` in `requiredIf`, `where`, `by`, `compare`, `reduce`, the aggregate’s `check`, `format` and `resolveKey`. Call an application rule’s `check` and `required` as methods of that rule, without inspecting the functions. Strict JavaScript calls and proxies judge the receiver and the accesses. For an independent query read a rule member once per use. For each list index compare the value from that visit and name that same row if it collides. For a duplicate, report the first row at the second occurrence, then each repeat as encountered. Ordinary property access, Map and a scan of preceding indexes judge these laws. Native date comparisons and a second realm from `node:vm` check the ordering of instants. Each separately declared path, rule and walk remains a separate observation.

## Consequences

Give a `switch` on `RuleIssue.code` a default branch so it can handle a new code after a minor upgrade.

Changing the callback behind a getter after construction has no effect. Build a new rule to change its configuration. Two rules on the same form can still see different data if a getter changes between them.

## Review condition

A form that needs asynchronous rules or subscriptions to only the active case, or a revision of Standard Schema.
