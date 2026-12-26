# ADR 0077 — A bounded cache: what has expired is gone, and what was invalidated never comes back

- Date: 2026-12-25
- Status: accepted

## Context

ARCHITECTURE.md §7.7 puts in `core/cache` an LRU cache with a mandatory size, a function that remembers its answers, one that does so for asynchronous answers and one whose keys are objects held weakly. It settles that a cache is always an instance, that none is unbounded, and that eviction is strict and deterministic. It does not say what counts as a use, whether an expired entry still counts in `size` or takes the place of a live one, what an entry heavier than the limit does, nor what becomes of an answer computed while its key is invalidated. [ADR 0072](0072-waiting-for-what-answers-later.md) settles the clock, an object with `performance.now()`, and how the callers of one task share it.

The platform has `Map`, unbounded, and `WeakMap`. `Map.prototype.getOrInsertComputed` is in Node 26, not in the baseline.

## Options

1. **Native, or do nothing.** A `Map` in a module grows as long as the page or the server lives. A `Map` whose first key is deleted when it is full is the LRU written most often: V8 keeps the holes of what was deleted at its front, and each eviction walks them again (figures below).
2. **The rules of es-toolkit**: `memoize` over a `Map` by default, unbounded, or over a cache the caller writes; no LRU, no time. A promise that rejects is remembered like an answer.
3. **An expired entry that stays until it is read or evicted**, as most LRU caches do: `size` counts entries that `get` does not find, and a live entry is evicted while a dead one keeps its place. A method to purge, or a timer, then repairs it. Rejected.
4. **One rule for all, kept at each call without a timer.** Kept.

## Decision

**One rule.** An entry whose time has passed is gone, as if it had been deleted at that moment, for every method, for `size`, for `weight` and for what is evicted. An answer whose work began before its key was invalidated is never kept.

### `createLru({ max, maxWeight, weigh, ttl, clock })`

| Call | Gives | Counts as a use |
|---|---|---|
| `get(key)` | the value, or `undefined` | yes, when it finds one |
| `peek(key)` | the same | no |
| `has(key)` | whether an entry is held, one that holds `undefined` included | no |
| `set(key, value)` | whether the entry is kept | yes; its time starts again |
| `delete(key)` | whether there was one | |
| `clear()` | nothing | |
| iteration | the entries as `[key, value]`, the next to be evicted first, as they were when it began | no |
| `size`, `weight` | how many entries are held, and the sum of their weights | no |

| Question | Rule |
|---|---|
| Keys | any value, compared as a `Map` does: `NaN` is found, `-0` is `0` |
| `max` | a whole number from 1, no default; anything else is a `RangeError` |
| Eviction | by one order, the least recent use first, for the number and for the weight: the fewest entries that make room for the new one, never more |
| `maxWeight`, `weigh` | together or not at all. A weight is a whole number from 0, so that the sum is exact; anything else is a `RangeError`, and the cache is as it was |
| An entry heavier than `maxWeight` | is not kept, and `set` gives `false`; the entry of its key, which it replaced, is gone; the others stay |
| `ttl` | milliseconds since `set`, not since the last use: a value read often would otherwise never be read again from its source. The entry is there before that time, and gone at it. A number above 0; `Infinity`, the default, asks no time of the clock |
| `clock` | an object with `performance.now()`, `globalThis` by default, read at each call: a time that never goes back, where `Date.now()` may |
| `weigh` or the clock that calls the cache | what they do comes first: they run before anything changes, and a call that throws changes nothing |
| A cache that changes as it is iterated | the iteration goes on over what it read as it began: deleting by a prefix, or reading each entry, is safe |

`get` gives `undefined` for a key that is missing and for a value that is `undefined`: `has`, asked **after**, tells them apart. Asked before, it leaves a time for the entry to expire between the two.

### `memo(fn, { cache, key })` and `memoWeak(fn, { cache })`

| Question | Rule |
|---|---|
| The cache | the caller's own, with no default for `memo`: it says how much is kept, and invalidates with `cache.delete(key)`. `memoWeak` makes a `WeakMap`, or takes one. The types refuse a cache that does not take every key and every value of the function |
| `key` | the input itself when it is a primitive value; asked for by the types when it is anything else, since an object built for the call is never found again |
| `undefined` given by `fn` | kept like any value |
| `fn` throws | the caller gets the error, nothing is kept |
| `fn` that calls the cache, or itself | its value is kept once it returns, over what it wrote under the key, as `Map.prototype.getOrInsertComputed` does |
| A promise given by `fn` | kept like any value, its failure as well: that is what `memoAsync` is for |

### `memoAsync(task, { max, key, maxWeight, weigh, ttl, staleWhileRevalidate, failureTtl, clock })`

The function it gives takes `(input, { signal })`, as the one of `dedupe` does, and has `delete(key)` and `clear()`. Its cache is its own: an invalidation must reach the calls in flight, which a cache held apart knows nothing of.

| What is held for the key | A call |
|---|---|
| an answer younger than `ttl` | gives it |
| an answer older, by less than `staleWhileRevalidate` | gives it at once, and runs the task for the next calls, unless it runs already or a failure is held |
| a failure younger than `failureTtl` | rejects with the same error |
| a task that runs | waits for it with the others |
| nothing | runs the task |

| Question | Rule |
|---|---|
| A caller aborted while others wait | leaves alone; the answer is kept |
| The last caller aborted | the signal of the task is aborted, and whatever it says later is not kept |
| A task that fails | every caller that waits gets the error; nothing is kept, unless `failureTtl` is given |
| A revalidation that fails | the old answer is given until its time is over, and the next call tries again, not before `failureTtl` when it is given. The failure is told to nobody: a task that wants it known says so itself |
| `delete(key)` or `clear()` while the task runs | those who wait get its answer, which is not kept; a call made afterwards runs the task again, at once; a revalidation, which nobody waits for, has its signal aborted |
| When the time starts | when the answer arrives |
| `failureTtl` | no failure is kept by default. Failures are held apart, `max` of them at most: they evict no answer. `delete` and `clear` forget them |
| `staleWhileRevalidate` | `Cache-Control` gives the name and the meaning, in milliseconds here. It asks for a `ttl`, which may then be 0 |
| `weigh` that throws, or a wrong weight | a failure of the call |

**Not here**: a time since the last use; a time or a weight given with each `set`; a function told of what is evicted; an answer put in the cache of `memoAsync` by hand; the choice of the failures that are kept, since a failure that is expected, a user who does not exist, is an answer: a `Result`.

## Measurements

On 2026-12-26, Node 24.21.0, on a machine shared with other work.

- **Two lines beside the `Map`**, linked lists: one by the last use, one, kept only with a `ttl`, by the time of the `set`. Every entry lives as long as the others, so the first of the second line is the first to expire, and nothing is sorted. In nanoseconds, for a hit then for a `set` that evicts:

| Entries | Linked lists | `Map` alone, deleted and set again at each use | `Map` with one iterator kept open |
|---:|---:|---:|---:|
| 1,000 | 66, 112 | 121, 420 | 137, 103 |
| 10,000 | 75, 120 | 123, 6,564 | 130, 104 |
| 50,000 | 155, 214 | 271, 24,259 | 303, 194 |
| 100,000 | 315, 371 | 380, 31,330 | 433, 287 |

- **An entry** takes 109 bytes of heap, 182 with a `ttl`, where one of a `Map` takes 37. Built field after field, the same objects took 133 and 230.
- **The cache, against a list** that is searched from end to end and knows no line: 3,000 programs of calls, some made by `weigh` as a `set` runs, over keys that a `Map` tells apart or not. Every answer, the size, the weight and the order are compared after each step.
- **`memoAsync`, against lists** that know no promise: 1,500 programs of calls, answers, failures, aborts, invalidations and times, several in one job. Which tasks start, every outcome, every signal and the number of listeners are compared after each job. The answer is written one turn of the microtasks before those who wait are told, and the task keeps its key until then: a first version gave the key up before, and a call made between the two ran the task again.
- **An abort or an invalidation at the nth thing that happens**, whatever code it comes from, the signal as it is read, the key, the clock, the task, its answer or the weight, which then goes on or throws, a listener of the signal that was there first being told before: 4,000 draws. The clock and the weight are asked for before what is held is looked at, never between the look and the write; a first version ran the task of a call that the clock had aborted. **An answer is kept if somebody still waits for it**, 2,000 draws, whether they have heard the abort of the others or a listener that was there first keeps the event for itself: each caller is asked, as the answer comes. **Any order of the calls and of the answers**, by `fc.scheduler()`: no call gets an answer older than the last invalidation before it.
- **es-toolkit 1.53.2 beside it**: `memoize` over the same cache gives the same on 552 of 1,000 programs, the others being the two differences written in the module; `memoWeak` on 1,000 of 1,000. **The platform beside it**: a `Map` for the keys, and on Node 26 its `getOrInsertComputed` for what the function writes meanwhile.
- **What is let go**: an entry evicted, replaced, deleted, cleared or expired, a failure, and an answer invalidated are collected, which a test asks of the garbage collector.
- **Bytes**, brotli, esbuild then Rollup: the four functions 1,795 and 1,810 (scenario `core-cache`, budget 1,815), where `memoize` of es-toolkit, with neither a limit nor a time, is 143 and 146. Alone, by esbuild: `createLru` 740, with `memo` 854, `memoWeak` 218, `memoAsync` 1,675.
- **What it shares with `core/async`**, the wait, the call that several wait for and the line of the limiter, is paid once: `memoAsync` and `dedupe` together take 59 bytes more than `memoAsync` alone.

## Consequences

- `get`, `peek`, `has`, `size` and the iteration of a cache with a `ttl` let go of what has expired: they change the cache, and an entry that has expired stays in memory until the next call, since no timer is set.
- A burst that expires together is let go by one call, in a time that grows with it; each entry pays once.
- `core/cache` depends on `core/async` for the wait, the shared task and the line; `core/async` does not know of it.
- A revalidation that fails is silent. An application that wants to know writes it in its task.
- The clock of the tests, `TestClock`, now stands for `performance.now()` too.

## Review condition

`Map.prototype.getOrInsertComputed` in the baseline, for `memo` and `memoWeak`; a cache in the language or in the platform that is bounded; a use that needs an entry to live from its last use, or a time of its own.
