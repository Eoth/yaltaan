# ADR 0124 — Promote `@yaltaan/core/cache` to stable

- Date: 2026-12-26
- Status: accepted

## Context

A product page reads the same stock level from several components. While a request runs, a sale can invalidate it. An old answer may still reach its callers but must never become the next buyer's answer. [ADR 0077](0077-a-bounded-cache.md) defines that rule and the order of eviction. The signatures use `CallOptions` and `TaskContext` of `core/async`, so that module goes first.

## Options

1. **Use a Map or WeakMap.** Good for a fixed set of keys or answers tied to object lifetime. A Map alone has neither expiry nor a way to forget work in progress.
2. **Use a default cache.** [Lodash](https://lodash.com/docs/4.17.15#memoize) takes its first argument as key unless given a resolver. Both it and es-toolkit supply storage and forward the receiver. Neither default sets a limit. [Remeda](https://remedajs.com/docs/) lists no memoizer.
3. **Keep the four entry points.** Choose storage explicitly for synchronous answers. Let the function that knows about outstanding work handle invalidation of asynchronous answers.

## Measurements

On 2026-12-26, Node 24.21.0, es-toolkit 1.53.2, after `bash scripts/build.sh`. Sizes are minified brotli bytes, esbuild then Rollup.

| Criterion of §10.5 | Proof for `core/cache` |
|---|---|
| API, types and contract tags | `npx tsc -b` and `npx tsc6 --noEmit -p tsconfig.json` exit 0. `node scripts/check-contract-tags.ts` finds 13 exports here among 296. |
| Nominal and boundary tests | `node --import ./scripts/test-env.ts --test packages/core/src/cache/*.test.ts` gives 340 passes, 4 skips, no failures. For the skipped native Map insertion test, `node --test packages/core/src/cache/judge.test.ts` passes all four tests on Node 26.12.1. |
| Bundle budget | `node scripts/size-report.ts` gives 1,797 / 1,814 B for `core-cache`, ceiling 1,815 B. The bounded reference below weighs 5,248 / 5,135 B. Ratio at most 0.36. |
| Adversarial declarations and tests | `YALTAAN_ADVERSARIAL_RECORDS=1 node --import ./scripts/test-env.ts --test --test-reporter=@yaltaan/testing/reporter packages/core/src/cache/*.test.ts` gives 21 tested, 3 inapplicable and none deferred under `judgeAdversarial` of `scripts/check-adversarial.ts` on this subpath. |
| Properties and mutations | The same tests check 3,000 programs against a list and 1,500 against a model of tasks. Map judges the keys. Of 1,000 sequences each, 1,000 agree with es-toolkit for `memoWeak` and 552 for `memo`. The others exercise expiry between reads and receiver binding. `node scripts/mutate.ts --lines core/src/cache/` reports 259 faults, 239 caught by a test, 17 by their cost, 3 equivalent, 0 missed. |
| Benchmark | `node scripts/check-scales.ts --table 'core/cache '` confirms 10 growths. Evicting entries with one heavy write takes 330,280 / 652,352 / 1,296,559 instructions at n, 2n and 4n. |
| Documentation | [English](../guide/en/cache.md) and [French](../guide/fr/cache.md) include limits. `node scripts/check-doc-examples.ts` checks 273 examples and 818 assertions across the documentation. |
| Real case | `node --test examples/recipes/stock.test.ts` passes one property. The test counts reads and checks both orders in which two requests can finish across a sale. It fails with a fault planted by leaving the old task under its key on deletion. |
| API review | `node scripts/check-stable.ts` passes with 3 of 18 subpaths stable. The 13 exports pass together once `CallOptions` and `TaskContext` are stable. Keep their signatures. |

The small `memoize` import named in the budget table (143 / 146 B) has no eviction, weight or expiry. The comparison for this decision is the browser export of `lru-cache` 11.5.1, which provides all three and can share work in flight. Its extra policies make it a broader reference. Keep the existing 1,815 B ceiling. The following command measures the copy distributed with npm, outside the dependency graph.

```sh
node --input-type=module - "$(npm root -g)/npm/node_modules/lru-cache/dist/esm/browser/index.min.js" <<'EOF'
import { bundleScenario } from './scripts/lib/bundle.ts';
import { PackageIndex } from './scripts/lib/packages.ts';
import { measure } from './scripts/size-report.ts';
const request = { root: process.cwd(), entry: process.argv[2], external: [], packages: new PackageIndex() };
for (const { bundler, code } of await bundleScenario(request)) console.log(bundler, measure(code).brotli);
EOF
```

### Instructions per call

Callgrind via `countMarked` in `scripts/lib/marked-count.ts`, with the interpreter flags of `scripts/check-scales.ts` and the scenarios stripped by `toJavaScript` in `scripts/lib/perf-count.ts`. For each variant, build once, call twice, then take the median of three calls, each preceded by two minor collections outside the count.

Each call of `bench/perf/scenarios/cache.ts` builds an empty cache and prices one page. `node --test --test-name-pattern 'cache.ts:' bench/perf/scenarios.test.ts` checks the total and the number of misses across variants. The Map deletes and reinserts on a hit. It needs no expiry, weights or support for stored undefined here. Both memoizers use the same `createLru` to isolate the work of looking up a price.

| Lookups / capacity | Misses | Map | es-toolkit `memoize` | `memo` |
|---|---:|---:|---:|---:|
| 5 / 2 | 3 | 12,683 | 54,230 | 57,040 |
| 100 / 20 | 48 | 205,455 | 730,979 | 736,044 |
| 2,000 / 500 | 1,917 | 7,732,613 | 17,759,059 | 20,620,506 |

On a page of 100 products the wrappers are within 1% of each other. When most lookups miss, `memo` pays for checking whether the cache holds undefined after a read. Asking `has` first would introduce a race with expiry between the two reads.

## Decision

Choose 3. Promote all exports together after `core/async`. Keep the following choices from ADR 0077.

- `createLru<K, V>({ max, ... })` starts empty, with size and weight zero. `Weighing` takes both `maxWeight` and `weigh(value, key)` or neither. Limits are positive safe integers, weights nonnegative safe integers. An overweight replacement drops the previous entry and returns false. The other entries survive.
- Keys follow Map, including zero and NaN. Iteration takes a snapshot, least recent use first. Only a hit on `get` and a successful `set` promote a key. A miss and a stored undefined both read as undefined. Ask `has` afterwards. `delete` returns a boolean. `clear` returns nothing.
- `memo(fn, { cache, key? })` takes one input, no receiver. Primitive inputs (including null and undefined) and a function with no input need no key selector. Other inputs require it. `memoWeak(fn, { cache? })` accepts objects by identity and defaults to a new WeakMap. Throws escape, promises are values, and the return of a reentrant function wins over what it wrote meanwhile. The clock must not call the memoized function during a lookup.
- `memoAsync(task, options)` takes the same key choice, requires `max` and returns a callable taking input then optional signal options, giving a promise of the awaited answer. The first input starts the task. Aborting one caller leaves the others. Both `delete(key)` and `clear()` return void. Invalidation stops a refresh with no waiters (`AbortError`, `its answer was invalidated`), and detaches other work without changing its callers' promises.
- Time in milliseconds starts at insertion, from `performance.now()` unless a clock is given. TTL defaults to infinity. A positive stale window requires an explicit TTL, then zero is allowed. At expiry a stale answer wins over a remembered failure, which suppresses a refresh. Without a usable answer a remembered failure wins over a new request. No stale time or failure retention by default. Keep the numeric check at run time, since a computed duration may be zero.
- For invalid numbers keep `RangeError` with the option name and value (`max: 0`), for invalid functions `TypeError` with the name (`cache.get: not a function`). Invalidation and abort have different audiences. Merging them would turn a save into a failed read.

## Consequences

The entry count bounds completed answers. Failures have a separate allowance and a burst of distinct requests needs its own concurrency limit. The cache keeps references, so sharing it across users with different permissions requires a key that tells them apart.

## Review condition

A platform cache with bounded retention and in-flight invalidation, or a use where an old caller also needs to be stopped on a save.
