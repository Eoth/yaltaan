# ADR 0125 — Promote `@yaltaan/core/async` to stable

- Date: 2026-12-26
- Status: accepted

## Context

Two clicks can start two reads whose answers come back in reverse order. A caller leaving and a task finishing are separate events. The first ends a wait, the second releases a place in a limiter. The cache uses the same distinction and exposes the types of a call and a task.

## Options

1. **Use the platform.** Pass a signal to fetch and use `AbortSignal.timeout` for one cooperative request. Racing promises alone leaves the losing timer or task running.
2. **Follow the nearest helpers.** es-toolkit supplies timers, retries and a semaphore. Its retry can run indefinitely and a caller cannot leave the semaphore queue with a signal. [Lodash](https://lodash.com/docs/4.17.15#debounce) returns the last result from a debounced call. [Remeda](https://remedajs.com/docs/#funnel) offers a configurable funnel. A previous result would give a search box an answer to a different question.
3. **Keep the eight functions.** Use a promise for a wait and a void call for a gesture that may be dropped. Leave a queue with priority or pause to a separate decision ([ADR 0076](0076-a-queue-from-a-limiter.md)).

## Measurements

On 2026-12-26, Node 24.21.0, es-toolkit 1.53.2, after `bash scripts/build.sh`. Sizes are minified brotli bytes, esbuild then Rollup.

| Criterion of §10.5 | Proof for `core/async` |
|---|---|
| API, types and contract tags | `npx tsc -b` and `npx tsc6 --noEmit -p tsconfig.json` exit 0. `node scripts/check-contract-tags.ts` finds 18 exports here among 296. |
| Nominal and boundary tests | `node --import ./scripts/test-env.ts --test packages/core/src/async/*.test.ts` gives 671 passes, 4 skips, no failures. |
| Bundle budget | `node scripts/size-report.ts` gives 1,232 / 1,249 B for `core-async`, ceiling 1,250 B against 884 / 881 B. For `core-rate`, 510 / 522 B, ceiling 525 B against 381 / 392 B. Both ceilings are within 1.42 times es-toolkit. |
| Adversarial declarations and tests | `YALTAAN_ADVERSARIAL_RECORDS=1 node --import ./scripts/test-env.ts --test --test-reporter=@yaltaan/testing/reporter packages/core/src/async/*.test.ts` gives 44 tested, 4 inapplicable and none deferred under `judgeAdversarial` of `scripts/check-adversarial.ts` on this subpath. |
| Properties and mutations | The same tests check scheduler permutations, simulated timers and reentrant calls. All 600 limiter programs agree with the es-toolkit semaphore. The timer comparisons check the documented differences. `node scripts/mutate.ts --lines core/src/async/` reports 328 faults, 323 caught by a test, 5 by their cost, 0 equivalent, 0 missed. |
| Benchmark | `node scripts/check-scales.ts --table 'core/async '` confirms one growth. With a simulated clock, `retry` takes 5,813,466 / 11,630,773 / 23,263,892 instructions at n, 2n and 4n attempts. |
| Documentation | [English](../guide/en/async.md) and [French](../guide/fr/async.md) include limits. `node scripts/check-doc-examples.ts` checks 273 examples and 818 assertions across the documentation. |
| Real case | `node --test examples/recipes/preview.test.ts` passes one property. With the completion order drawn by `fc.scheduler()`, only the last selected file appears. It fails with a fault planted by removing the abort of the previous call from `latest`. |
| API review | `node scripts/check-stable.ts` passes with 3 of 18 subpaths stable. All 18 exports pass together. Their declarations name no experimental public type. |

## Decision

Choose 3. Promote the whole module. [ADR 0072](0072-waiting-for-what-answers-later.md) and [ADR 0073](0073-how-often-a-function-runs.md) give the event and window tables. Keep these choices.

- `delay(ms, options?)` resolves to undefined. `withTimeout(task, ms, options?)` arms the timer before calling the task. The range is 0 through 2³¹ − 1 ms. Even zero goes through the clock, by default the platform timers. A timeout gives both sides the same `TimeoutError` (`no answer in 0 ms` for zero).
- `retry(task, options)` requires a positive safe integer `attempts`, counting from one. With attempts left, pass `{ attempt, error }` to `retryIf` and, on agreement, to `backoff`. The defaults are true and zero. Neither runs after the final failure, which reaches the caller unchanged.
- `createLimiter(concurrency)` requires a positive safe integer. The returned function takes task then call options. Start in arrival order, skip calls aborted while waiting and keep a running task's slot until it settles. An empty queue schedules nothing.
- `latest(task)` replaces the pending call with an `AbortError` (`a later call was made`). `dedupe(task, key)` shares the first input's answer or failure by Map key until settlement. The functions take input then call options. Input defaults to void. Tasks receive a context with their own signal. The promise gives `Awaited<T>`. A signal already aborted starts nothing and displaces nobody. Leaving the last wait aborts unfinished work with that reason.
- `debounce(fn, ms, options?)` defaults to trailing only, `throttle` to both edges. Keep the arguments as a tuple and the result void. Only debounce restarts on every call. Only throttle starts another window when running a pending call. On an empty window `flush()` does nothing. `cancel()` forgets the window. An abort disables the function. Keep both edges optional booleans. A check at construction covers computed settings as well as literals.
- Invalid counts and durations give `RangeError` (`attempts: 0`), invalid callbacks or signals give `TypeError` (`task: not a function`, `signal: not an AbortSignal`), as do two disabled edges (`leading, trailing: one of the two is true`). Promise calls reject, factories throw. Preserve user errors and abort reasons by identity. Like other listeners on the same signal, the wait can miss an event blocked by `stopImmediatePropagation()` and checks again on its next event.

## Consequences

There is no implied retry policy, receiver binding or result for a dropped call. A task that ignores its signal can keep a slot indefinitely. Adding a queue later would be additive.

## Review condition

A platform primitive that also releases the caller of an uncooperative task, or a request that needs a distinct queue discipline.
