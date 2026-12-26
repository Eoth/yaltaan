# ADR 0121 — Promote `@yaltaan/core/collection` to stable

- Date: 2026-12-26
- Status: accepted

## Context

[ADR 0024](0024-collections-by-key.md) puts the second occurrence of a duplicate at its position in the input. A path with an arbitrary number of fields leaves even the type of that position unknown. [ADR 0025](0025-collections-by-order.md) specifies stable selection. [ADR 0064](0064-lazy-groups-and-concurrent-mapping.md) follows the iteration protocol, and calls the methods of an iterator as `next.call(iterator)`: a function that hides `call` behind a property of its own is not called, where a loop calls it.

## Options

1. **Use native methods.** A stable sort and a slice give the right first k values but retain the input. A `Map` built from pairs loses the first occurrence of a repeated key.
2. **Leave the signatures alone.** A consumer would need a type guard to use a known index.
3. **Expose the index.** A single numeric tuple position is the whole public path.
4. **Call the methods of an iterator by `Reflect.apply` as well**, which consults no property of the function. Measured below, and refused: every element pays for a function nobody writes.

## Measurements

On 2026-12-26 with Node 24.21.0 and es-toolkit 1.53.2, after `bash scripts/build.sh`. Brotli figures give esbuild first and Rollup second. The adversarial verdict uses `judgeAdversarial` from `scripts/check-adversarial.ts` on this subpath and the records of its tests. The skips below are categories with reasons.

| Criterion of §10.5 | Command and result |
|---|---|
| API and contracts | `node scripts/check-contract-tags.ts` covers 28 exports here, 15 callable. `npx tsc -b` and `node node_modules/@typescript/typescript6/bin/tsc6 --noEmit` pass under 7.0.2 and 6.0.3 |
| Nominal and boundary tests | `node --test packages/core/src/collection/*.test.ts` gives 1,211 passed, 15 skipped, 0 failed |
| Bundle budget | `node scripts/size-report.ts` gives `yaltaan/core-collection` 1,518 / 1,533 B for the eleven eager functions, budget 1,560 B |
| Adversarial declarations and tests | `YALTAAN_ADVERSARIAL_RECORDS=1 node --test --test-reporter=@yaltaan/testing/reporter packages/core/src/collection/*.test.ts` gives 15 × 6 records, 75 tested, 15 inapplicable, 0 deferred |
| Properties and planted faults | The same tests check partition conservation, first collision, stable selection against toSorted, iteration against language loops, scheduled completions. `node scripts/mutate.ts --lines core/src/collection/` reports 880 faults, 795 caught by a test, 72 by cost, 13 previously registered equivalents and 0 missed |
| Benchmark | `node --test --test-name-pattern='leaderboard.ts' bench/perf/scenarios.test.ts` checks the three datasets and matching answers. `node scripts/check-scales.ts 'core/(collection\|object) '` confirms 57 growths across both modules. See the counts below |
| Documentation | `node scripts/check-doc-examples.ts` checks 273 examples and 818 results across both languages. [English](../guide/en/collection.md) and [French](../guide/fr/collection.md) include limits |
| Real case | `node --test examples/recipes/reorder-stock.test.ts` passes one test. With a planted fault, reversing the tie changed the product at the cutoff |
| API review | `node scripts/check-stable.ts` accepts three of 18 subpaths. This one is among them. The choices below are the review |

The eager import cost 1,517 / 1,533 B before this change. Its ceiling is close to the cost today. The lodash-compatible es-toolkit import weighs 4,162 / 4,143 B. The shorter array-only operations from `es-toolkit` weigh just 683 / 689 B. They have no heap selection or duplicate report. The compatibility build pays for additional iteratee forms that this API excludes. The smaller build remains cheaper for simple arrays. The lazy and concurrent imports retain their own ceilings from [ADR 0064](0064-lazy-groups-and-concurrent-mapping.md).

Option 4 moves `core-lazy` from 855 / 862 to 870 / 881 B (budget 900) and `core-map-concurrent` from 1,217 / 1,231 to 1,239 / 1,250 B (budget 1,400), with one empty argument list for every call. Its cost on each element is in the last column below. Without it, a method that hides its `call` gives `TypeError: source.next.call is not a function`: an error, never a wrong answer.

Run [Counting a scenario](0120-promote-number.md#counting-a-scenario) with `leaderboard` as the argument. Each call ranks two columns and keeps the first ten rows, with earlier rows winning ties.

| Rows | N | Native map and sort | es-toolkit zip and orderBy | `zip` and `topK` | the same under option 4 |
|---|---:|---:|---:|---:|---:|
| 5 | 500 | 10,018 | 37,847 | 94,758 | 99,131 |
| 200 | 20 | 776,091 | 4,332,736 | 2,007,917 | 2,166,169 |
| 2,000 increasing | 3 | 2,469,064 | 9,372,239 | 36,428,451 | 38,006,060 |

Option 4 adds about 8% on 200 rows. Native sort wins on all three arrays. In particular it recognizes a run where the heap must replace its root at every new score after the tenth. Keeping just ten rows makes sense when the columns arrive as streams or the full sort would retain too much data.

For each heap index i from 1 through 2³² − 2 the parent must be `Math.floor((i - 1) / 2)`. A separate `node --input-type=module` check ran the source of `siftUp` on sparse arrays with only i and that parent set. The comparator checked its second argument and stopped the move. With fast-check, seed 17 and the first example 2³¹ + 1, the signed shift read undefined on that example. The unsigned shift passed 1,000 cases. No dense array of that length was built.

There is also a cost to the iterator protocol in `mapConcurrent`. Using the [same marked loop](0120-promote-number.md#counting-a-scenario) with `kept[i & 15] = await run()` and N = 100, the two counts of `Array.fromAsync(mapConcurrent([1, 2, 3, 4], twice, options))` were 126,737 and 132,256 instructions. The array and `options = { concurrency: 4 }` are built once. `twice` returns `Promise.resolve(x * 2)`. The two counts of `Promise.all(items.map(twice))` were 8,275 and 8,542. For four known inputs that fit the limit, use the platform.

### API review

- Keep data first and one pass. `partition(items, predicate)` returns the passing array first and narrows both halves for a type guard. The two arrays preserve order, including two empty arrays for empty input. Array holes normally give `undefined` as in a native loop. `countBy(items, key)` and `indexBy(items, key)` preserve key identity and first insertion order, including empty maps. The latter wraps its map in a `Result`. The [lodash](https://lodash.com/docs/4.18.1#keyBy) and es-toolkit `keyBy` functions and [Remeda's indexBy](https://remedajs.com/docs/#indexBy) keep a last value under a property key. A stock count cannot afford to lose the first line. Keep `collection.duplicate_key`, the one-index path and `params.first`, both zero-based.
- `uniqueBy(items, key, options?)` keeps the first for each key. The key of a retained element must be independent of position for idempotence. `intersectionBy` and `differenceBy` take items, others, a common unary key and optional equality. They read others first and preserve multiplicity in items, unlike the distinct intersection of es-toolkit. These three accept `SameValue` for signed zeros. Otherwise keep native SameValueZero, subject to [ADR 0067](0067-a-key-costs-what-a-map-asks.md). Other indexed predicates and keys receive the position second.
- `minBy` and `maxBy` take a key and return the first tie or `undefined` without a present key. `sortBy` takes one criterion or a list, empty for an unchanged order. Keep the union of a key function, a key with optional direction, and a key with a comparator. Order is ascending by default. Numeric values including booleans and bigints precede text by UTF-16 in ascending order. Missing keys (`undefined`, `null`, `NaN`) tie last either way. A custom comparator must accept every present key its extractor produces. The method signature permits a narrower comparator and cannot establish that relationship for a heterogeneous list.
- `topK(items, k, compare)` follows stable `toSorted(compare).slice(0, k)`, including `undefined` last. Zero consumes nothing. Negative or unsafe k throws a `RangeError`. The unsigned shift keeps a heap parent nonnegative even past index 2³¹. `paginate(items, { pageIndex, pageSize })` preserves an out-of-range index with an empty page. Numbering starts at zero and the empty input has zero pages. Only arrays support direct access to a page.
- Keep `chunks(items, size)` with its short final group and `windows(items, size, options?)` with `only-full` by default. `allow-partial` admits a nonempty shorter source once. Empty sources yield nothing. Size must be an integer (TypeError) in 1 through 2³² − 1 (RangeError). `zip(sources, options?)` stops at the shortest, like [Remeda's pairwise zip](https://remedajs.com/docs/#zip). Choose `longest` to fill like es-toolkit or `strict` to throw a TypeError on different lengths. Only longest accepts padding, and each row position reflects its source and possible padding. No sources give no rows.
- `mapConcurrent(items, mapper, options)` requires a positive safe integer concurrency (RangeError otherwise). Preserve ordered answers, a distinct signal per pending call, failure at its position, and cancellation by the caller's signal. Empty input starts no work. The private `Signal` type resolves against the application's platform declarations. No experimental public type is named. Reordering results as promises settle would need a separate operation.
- Keep error classes and argument names for invalid options, and propagate iterator and callback errors unchanged. In `RangeError: k: -1` and `TypeError: iterables: not all of one length`, the explanation after the argument is diagnostic. Adding a member to a closed union, changing the order of callbacks or turning a duplicate into success would require a major version.

## Decision

Choose 3. The whole `core/collection` subpath is `@stable`. The law for a duplicate is the least second position whose key already occurred, with the first such position in `params.first`. A loop over the same source judges what the lazy functions read, and the close on early exit.

## Consequences

The position is a number even with checked indexed access. A field prepended by an application changes the issue type. Native iterator helpers becoming widely available would justify migration instructions. Removing these functions would still take a major version.

## Review condition

A platform operation that performs stable selection with bounded storage, or a use requiring a different policy for duplicates or concurrent failures.
