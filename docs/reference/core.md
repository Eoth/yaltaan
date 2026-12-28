# `@yaltaan/core`

Written by `node scripts/check-contract-tags.ts --update` from the contract tags of the published declarations ([ADR 0012](../adr/0012-contract-tag-checker.md)); never edited by hand: the verification gate fails when this folder differs from what the tags give.

## `@yaltaan/core/async`

### `AttemptContext`

A type.

What an attempt is given.

```ts
export interface AttemptContext extends TaskContext {
    /** Which attempt it is, from 1. */
    readonly attempt: number;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `CallOptions`

A type.

What stops a call.

```ts
export interface CallOptions {
    /**
     * An `AbortSignal`: aborted, it rejects the call at once with its `reason`; aborted already, nothing starts. It is
     * heard by a listener of its own, which one added before may keep the event from (`stopImmediatePropagation`): the
     * call then rejects at the next event of its wait, if there is one.
     */
    readonly signal?: Signal | undefined;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `Clock`

A type.

What calls a function later: the timers of the platform, under their names and their rules. `globalThis` is one, and the clock of every function that is given no other; so is any object with the two methods, whose time a test moves.

```ts
export interface Clock {
    /**
     * Calls `run` once, `ms` milliseconds later, never before it has returned; gives what `clearTimeout` takes.
     * @supplied
     */
    setTimeout(run: () => void, ms: number): unknown;
    /**
     * Forgets a call that `setTimeout` was to make; nothing when it was made already.
     * @supplied
     */
    clearTimeout(timer: unknown): void;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

#### `Clock.clearTimeout`

A supplied member.

Forgets a call that `setTimeout` was to make; nothing when it was made already.

```ts
clearTimeout(timer: unknown): void;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

#### `Clock.setTimeout`

A supplied member.

Calls `run` once, `ms` milliseconds later, never before it has returned; gives what `clearTimeout` takes.

```ts
setTimeout(run: () => void, ms: number): unknown;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

### `DelayOptions`

A type.

What stops a call that waits for a time, and what tells this time.

```ts
export interface DelayOptions extends CallOptions {
    /** `globalThis` by default, whose timers are read at each call. */
    readonly clock?: Clock | undefined;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `FailedAttempt`

A type.

An attempt that failed.

```ts
export interface FailedAttempt {
    /** Which attempt it was, from 1. */
    readonly attempt: number;
    /** What it threw or rejected with. */
    readonly error: unknown;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `Limiter`

A type.

Calls a task as soon as fewer run than the limit, the calls that wait in their order.

```ts
export type Limiter = <T>(task: (context: TaskContext) => T, options?: CallOptions) => Promise<Awaited<T>>;
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `RateOptions`

A type.

When a function runs, and what stops it.

```ts
export interface RateOptions extends DelayOptions {
    /** Whether it runs as a window opens, with the call that opens it: `false` for `debounce`, `true` for `throttle`. */
    readonly leading?: boolean | undefined;
    /** Whether it runs as a window ends, with the last call made in it that has not run: `true` by default. */
    readonly trailing?: boolean | undefined;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `Rated`

A type.

A function that runs less often than it is called.

```ts
export interface Rated<A extends readonly unknown[]> {
    (...args: A): void;
    /**
     * Forgets the call that waits, and ends the window: the next call opens another one.
     * @mutates this
     * @sharing none
     * @complexity O(1)
     * @throws never
     */
    cancel(): void;
    /**
     * Runs at once the call that waits, if there is one, as the end of the window would. The window of `debounce` goes
     * on; that of `throttle` starts again.
     * @mutates this
     * @sharing none
     * @complexity O(1), and the time the function takes
     * @throws what the function throws, unchanged
     */
    flush(): void;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

#### `Rated.cancel`

A member.

Forgets the call that waits, and ends the window: the next call opens another one.

```ts
cancel(): void;
```

| Contract | Value |
|---|---|
| `@mutates` | this |
| `@sharing` | none |
| `@complexity` | O(1) |
| `@throws` | never |

#### `Rated.flush`

A member.

Runs at once the call that waits, if there is one, as the end of the window would. The window of `debounce` goes on; that of `throttle` starts again.

```ts
flush(): void;
```

| Contract | Value |
|---|---|
| `@mutates` | this |
| `@sharing` | none |
| `@complexity` | O(1), and the time the function takes |
| `@throws` | what the function throws, unchanged |

### `RetryOptions`

A type.

How many attempts, when, and what stops them.

```ts
export interface RetryOptions extends DelayOptions {
    /** The most attempts, the first one included, a whole number from 1. */
    readonly attempts: number;
    /**
     * Called after each failure but the last, once `retryIf` has agreed: the milliseconds to wait before the next
     * attempt, from 0 to 2³¹ − 1. By default, 0: the next attempt starts at the next turn of the clock.
     * @supplied
     */
    readonly backoff?: ((failed: FailedAttempt) => number) | undefined;
    /**
     * Called after each failure but the last: whether another attempt may succeed. By default, always.
     * @supplied
     */
    readonly retryIf?: ((failed: FailedAttempt) => boolean) | undefined;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

#### `RetryOptions.backoff`

A supplied member.

Called after each failure but the last, once `retryIf` has agreed: the milliseconds to wait before the next attempt, from 0 to 2³¹ − 1. By default, 0: the next attempt starts at the next turn of the clock.

```ts
readonly backoff?: ((failed: FailedAttempt) => number) | undefined;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

#### `RetryOptions.retryIf`

A supplied member.

Called after each failure but the last: whether another attempt may succeed. By default, always.

```ts
readonly retryIf?: ((failed: FailedAttempt) => boolean) | undefined;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

### `TaskContext`

A type.

What a task is given.

```ts
export interface TaskContext {
    /** An `AbortSignal` for this call alone, aborted when it is stopped before the task has answered, with the reason. */
    readonly signal: Signal;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `createLimiter`

A function.

A function that runs the tasks it is given, `concurrency` of them at a time at most, the others in their order as soon as one has answered. A call aborted while it waits never runs, and gives its place up; one aborted while it runs rejects at once, and its task counts among those that run until it has answered.

```ts
export declare function createLimiter(concurrency: number): Limiter;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1) to build, and to call whatever the number of calls that wait |
| `@throws` | RangeError when `concurrency` is not a whole number from 1 |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
const limit = createLimiter(4); await Promise.all(urls.map((url) => limit(() => fetch(url))));
```

### `debounce`

A function.

`fn`, run once `ms` milliseconds have passed without a call, with the arguments of the last one: the end of what someone types, of a window resized. With `leading`, it runs at the first call too. Calls that never stop never run it at the end: `throttle` bounds the wait. What `fn` throws goes to who called, or to the timer; what it gives is left.

```ts
export declare function debounce<A extends readonly unknown[]>(fn: (...args: A) => unknown, ms: number, options?: RateOptions): Rated<A>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1), and the time `fn` takes |
| `@throws` | TypeError when `fn` is not a function, `signal` is not an `AbortSignal`, or neither edge is asked for |
| `@throws` | RangeError when `ms` is not a number from 0 to 2³¹ − 1, the longest wait of a timer |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
const save = debounce((draft: Draft) => store(draft), 500);
```

### `dedupe`

A function.

`task`, run once for all the calls of one key made until it has answered: each gets its answer, the same value, or its failure. The task is given the input of the first of them. A caller that stops waiting leaves the others to theirs; the signal of the task is aborted when the last one has left, and the next call then runs it again. Nothing is kept once it has answered.

```ts
export declare function dedupe<T, I = void>(task: (input: I, context: TaskContext) => T, key: (input: I) => unknown): (input: I, options?: CallOptions) => Promise<Awaited<T>>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1), and the time `key` takes |
| `@throws` | TypeError when `task` or `key` is not a function |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
const loadUser = dedupe((id: string, { signal }) => fetch(`/users/${id}`, { signal }), (id) => id);
```

### `delay`

A function.

Resolves in `ms` milliseconds, or rejects as soon as `signal` is aborted.

```ts
export declare function delay(ms: number, options?: DelayOptions): Promise<void>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1) |
| `@throws` | RangeError (a rejection) when `ms` is not a number from 0 to 2³¹ − 1, the longest wait of a timer |
| `@throws` | TypeError (a rejection) when `signal` is not an `AbortSignal` |
| `@throws` | the reason of `signal` (a rejection), once it is aborted |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
await delay(300, { signal });
```

### `latest`

A function.

`task`, each call of which stops the one before if it still waits: this one rejects with an `AbortError`, and its signal is aborted. Results come in the order of the calls, and none of a call once a later one is made.

```ts
export declare function latest<T, I = void>(task: (input: I, context: TaskContext) => T): (input: I, options?: CallOptions) => Promise<Awaited<T>>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1) |
| `@throws` | TypeError when `task` is not a function |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
const search = latest((text: string, { signal }) => fetch(`/search?q=${text}`, { signal }));
```

### `retry`

A function.

What `task` answers, called again after each failure, `attempts` times at most. Rejects with the last failure.

```ts
export declare function retry<T>(task: (context: AttemptContext) => T, options: RetryOptions): Promise<Awaited<T>>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(a) (a = attempts made), and O(1) memory |
| `@throws` | TypeError (a rejection) when `task`, `backoff` or `retryIf` is not a function or `signal` is not an `AbortSignal` |
| `@throws` | RangeError (a rejection) when `attempts` is not a whole number from 1, or what `backoff` gives is no wait |
| `@throws` | the last failure of `task`, or what `backoff` or `retryIf` throws, unchanged (a rejection) |
| `@throws` | the reason of `signal` (a rejection), once it is aborted |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
await retry(load, { attempts: 4, backoff: ({ attempt }) => 250 * 2 ** attempt });
```

### `throttle`

A function.

`fn`, run at the first call, then every `ms` milliseconds at most while calls go on, with the arguments of the last one: a position while it scrolls, a progress. What `fn` throws goes to who called, or to the timer; what it gives is left.

```ts
export declare function throttle<A extends readonly unknown[]>(fn: (...args: A) => unknown, ms: number, options?: RateOptions): Rated<A>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1), and the time `fn` takes |
| `@throws` | TypeError when `fn` is not a function, `signal` is not an `AbortSignal`, or neither edge is asked for |
| `@throws` | RangeError when `ms` is not a number from 0 to 2³¹ − 1, the longest wait of a timer |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
const follow = throttle(() => draw(scrollY), 100);
```

### `withTimeout`

A function.

What `task` answers, unless `ms` milliseconds pass before it has: the call then rejects with a `TimeoutError`, as `AbortSignal.timeout` does, and the signal of the task is aborted with it. The time covers what the task waits for: a response whose body is read after the call is not cut.

```ts
export declare function withTimeout<T>(task: (context: TaskContext) => T, ms: number, options?: DelayOptions): Promise<Awaited<T>>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1) |
| `@throws` | RangeError (a rejection) when `ms` is not a number from 0 to 2³¹ − 1, the longest wait of a timer |
| `@throws` | TypeError (a rejection) when `task` is not a function or `signal` is not an `AbortSignal` |
| `@throws` | DOMException (a rejection) named `TimeoutError`, once the time has passed |
| `@throws` | what `task` throws or rejects with, unchanged (a rejection), or the reason of `signal`, once it is aborted |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
await withTimeout(({ signal }) => fetch(url, { signal }).then((response) => response.json()), 5000);
```

## `@yaltaan/core/cache`

### `CacheClock`

A type.

What tells the time of a cache: `globalThis` is one, and the clock of every cache that is given no other; so is any object with a `performance.now()`, whose time a test moves.

```ts
export interface CacheClock {
    readonly performance: {
        /**
         * Called by each call of a cache whose entries expire: a number of milliseconds, that never goes back.
         * @supplied
         */
        now(): number;
    };
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

#### `CacheClock.performance.now`

A supplied member.

Called by each call of a cache whose entries expire: a number of milliseconds, that never goes back.

```ts
now(): number;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

### `Keyed`

A type.

The key of an input that is not one by itself.

```ts
export interface Keyed<I, K> {
    /**
     * Called at each call: the key of its input, compared as a `Map` compares them.
     * @supplied
     */
    readonly key: (input: I) => K;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

#### `Keyed.key`

A supplied member.

Called at each call: the key of its input, compared as a `Map` compares them.

```ts
readonly key: (input: I) => K;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

### `Lru`

A type.

A cache of the entries used last. Keys are compared as a `Map` compares them. An entry that has expired is gone, for every method and for the size: each call first lets go of those.

```ts
export interface Lru<K, V> {
    /** How many entries there are, `max` at most. Throws what the clock throws, when entries expire, as each method. */
    readonly size: number;
    /** What the entries weigh together, `maxWeight` at most; 0 without `weigh`. */
    readonly weight: number;
    /**
     * The value of `key`, which counts as a use, or `undefined`. A value may be `undefined` too: `has`, asked afterwards,
     * tells the two apart.
     * @mutates this
     * @sharing identity-preserving
     * @complexity O(1 + e) (e = entries expired since the last call)
     * @throws what the clock throws, when entries expire; the cache is then as it was
     */
    get(key: K): V | undefined;
    /**
     * As `get`, without counting as a use.
     * @mutates this
     * @sharing identity-preserving
     * @complexity O(1 + e) (e = entries expired since the last call)
     * @throws what the clock throws, when entries expire; the cache is then as it was
     */
    peek(key: K): V | undefined;
    /**
     * Whether there is an entry for `key`, which does not count as a use.
     * @mutates this
     * @sharing none
     * @complexity O(1 + e) (e = entries expired since the last call)
     * @throws what the clock throws, when entries expire; the cache is then as it was
     */
    has(key: K): boolean;
    /**
     * Puts `value` under `key`, in the place of the one before: a use, from which its time counts. The entries used least
     * recently leave, as few as make room for it. Gives whether it is kept: an entry heavier than `maxWeight` is not, and
     * the one it replaces is gone all the same.
     * @mutates this
     * @sharing structural
     * @complexity O(1 + e) (e = entries expired since the last call, or evicted)
     * @throws RangeError when `weigh` gives something else than a whole number from 0; the cache is then as it was
     * @throws what `weigh` or the clock throws, unchanged; the cache is then as it was
     */
    readonly set: (key: K, value: V) => boolean;
    /**
     * Removes the entry of `key`; gives whether there was one.
     * @mutates this
     * @sharing none
     * @complexity O(1 + e) (e = entries expired since the last call)
     * @throws what the clock throws, when entries expire; the cache is then as it was
     */
    delete(key: K): boolean;
    /**
     * Removes every entry.
     * @mutates this
     * @sharing none
     * @complexity O(1)
     * @throws never
     */
    clear(): void;
    /**
     * The entries as they are now, the next one to be evicted first, whatever becomes of the cache meanwhile. None of
     * them counts as used.
     * @mutates this
     * @sharing structural
     * @complexity O(n + e) (n = entries, e = those expired since the last call)
     * @throws what the clock throws, when entries expire; the cache is then as it was
     */
    [Symbol.iterator](): IteratorObject<[K, V], undefined>;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

#### `Lru.clear`

A member.

Removes every entry.

```ts
clear(): void;
```

| Contract | Value |
|---|---|
| `@mutates` | this |
| `@sharing` | none |
| `@complexity` | O(1) |
| `@throws` | never |

#### `Lru.delete`

A member.

Removes the entry of `key`; gives whether there was one.

```ts
delete(key: K): boolean;
```

| Contract | Value |
|---|---|
| `@mutates` | this |
| `@sharing` | none |
| `@complexity` | O(1 + e) (e = entries expired since the last call) |
| `@throws` | what the clock throws, when entries expire; the cache is then as it was |

#### `Lru.get`

A member.

The value of `key`, which counts as a use, or `undefined`. A value may be `undefined` too: `has`, asked afterwards, tells the two apart.

```ts
get(key: K): V | undefined;
```

| Contract | Value |
|---|---|
| `@mutates` | this |
| `@sharing` | identity-preserving |
| `@complexity` | O(1 + e) (e = entries expired since the last call) |
| `@throws` | what the clock throws, when entries expire; the cache is then as it was |

#### `Lru.has`

A member.

Whether there is an entry for `key`, which does not count as a use.

```ts
has(key: K): boolean;
```

| Contract | Value |
|---|---|
| `@mutates` | this |
| `@sharing` | none |
| `@complexity` | O(1 + e) (e = entries expired since the last call) |
| `@throws` | what the clock throws, when entries expire; the cache is then as it was |

#### `Lru.peek`

A member.

As `get`, without counting as a use.

```ts
peek(key: K): V | undefined;
```

| Contract | Value |
|---|---|
| `@mutates` | this |
| `@sharing` | identity-preserving |
| `@complexity` | O(1 + e) (e = entries expired since the last call) |
| `@throws` | what the clock throws, when entries expire; the cache is then as it was |

#### `Lru.set`

A member.

Puts `value` under `key`, in the place of the one before: a use, from which its time counts. The entries used least recently leave, as few as make room for it. Gives whether it is kept: an entry heavier than `maxWeight` is not, and the one it replaces is gone all the same.

```ts
readonly set: (key: K, value: V) => boolean;
```

| Contract | Value |
|---|---|
| `@mutates` | this |
| `@sharing` | structural |
| `@complexity` | O(1 + e) (e = entries expired since the last call, or evicted) |
| `@throws` | RangeError when `weigh` gives something else than a whole number from 0; the cache is then as it was |
| `@throws` | what `weigh` or the clock throws, unchanged; the cache is then as it was |

#### `Lru[Symbol.iterator]`

A member.

The entries as they are now, the next one to be evicted first, whatever becomes of the cache meanwhile. None of them counts as used.

```ts
[Symbol.iterator](): IteratorObject<[K, V], undefined>;
```

| Contract | Value |
|---|---|
| `@mutates` | this |
| `@sharing` | structural |
| `@complexity` | O(n + e) (n = entries, e = those expired since the last call) |
| `@throws` | what the clock throws, when entries expire; the cache is then as it was |

### `LruOptions`

A type.

How much a cache holds, and for how long.

```ts
export type LruOptions<K, V> = Weighing<K, V> & {
    /** The most entries, a whole number from 1. */
    readonly max: number;
    /** How long an entry lives once it is set, in milliseconds, above 0. By default, until it is evicted. */
    readonly ttl?: number | undefined;
    /** `globalThis` by default, whose `performance.now()` is read at each call when there is a `ttl`. */
    readonly clock?: CacheClock | undefined;
};
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

#### `LruOptions.weigh`

A supplied member.

Called once by each `set`, before the cache changes: the weight of the entry, a whole number from 0, such as the length of a text.

```ts
readonly weigh: (value: V, key: K) => number;
readonly weigh?: undefined;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

### `MemoAsyncOptions`

A type.

How many answers are kept, and for how long.

```ts
export type MemoAsyncOptions<K, V> = Weighing<K, V> & {
    /** The most answers, a whole number from 1; and the most failures, with `failureTtl`. */
    readonly max: number;
    /**
     * How long an answer is given without asking again, in milliseconds since it arrived. By default, until it is
     * evicted. It may be 0 with `staleWhileRevalidate`.
     */
    readonly ttl?: number | undefined;
    /**
     * For how long after `ttl` an answer is still given, at once, while the task runs for the next calls, in
     * milliseconds. By default, none is.
     */
    readonly staleWhileRevalidate?: number | undefined;
    /** How long a failure is given again without running the task, in milliseconds, above 0. By default, none is kept. */
    readonly failureTtl?: number | undefined;
    /** `globalThis` by default, whose `performance.now()` is read at each call when something expires. */
    readonly clock?: CacheClock | undefined;
};
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

#### `MemoAsyncOptions.weigh`

A supplied member.

Called once by each `set`, before the cache changes: the weight of the entry, a whole number from 0, such as the length of a text.

```ts
readonly weigh: (value: V, key: K) => number;
readonly weigh?: undefined;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

### `MemoOptions`

A type.

Where a function keeps its answers.

```ts
export interface MemoOptions<K, V> {
    /** An `Lru` for this function alone, which its owner reads and invalidates. */
    readonly cache: Pick<Lru<K, V>, 'get' | 'has' | 'set'>;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `MemoizedAsync`

A type.

A function that remembers what its task answered.

```ts
export interface MemoizedAsync<I, K, V> {
    /**
     * Gives the answer kept for `input`, or waits for the task; rejects as it does, with the reason of `signal`, or with
     * what `key`, `weigh` or the clock throws, and a weight that is no whole number from 0 is a `RangeError`: an answer
     * that cannot be weighed is not given.
     */
    (input: I, options?: CallOptions): Promise<V>;
    /**
     * Forgets what is kept under `key`, and does not keep the answer of a task that runs: the next call runs another one.
     * Those who wait for it still get it; when nobody does, its signal is aborted.
     * @mutates this
     * @sharing none
     * @complexity O(1), an answer that has expired being counted with the call that put it there
     * @throws never
     */
    delete(key: K): void;
    /**
     * As `delete`, for every key.
     * @mutates this
     * @sharing none
     * @complexity O(r) (r = tasks that run)
     * @throws never
     */
    clear(): void;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

#### `MemoizedAsync.clear`

A member.

As `delete`, for every key.

```ts
clear(): void;
```

| Contract | Value |
|---|---|
| `@mutates` | this |
| `@sharing` | none |
| `@complexity` | O(r) (r = tasks that run) |
| `@throws` | never |

#### `MemoizedAsync.delete`

A member.

Forgets what is kept under `key`, and does not keep the answer of a task that runs: the next call runs another one. Those who wait for it still get it; when nobody does, its signal is aborted.

```ts
delete(key: K): void;
```

| Contract | Value |
|---|---|
| `@mutates` | this |
| `@sharing` | none |
| `@complexity` | O(1), an answer that has expired being counted with the call that put it there |
| `@throws` | never |

### `Primitive`

A type.

What a cache finds again by its value: the inputs that are a key by themselves.

```ts
export type Primitive = string | number | bigint | boolean | symbol | null | undefined;
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `Weighing`

A type.

The limit on the weight of a cache: both options, or neither.

```ts
export type Weighing<K, V> = {
    /** The most that the entries weigh together, a whole number from 1. */
    readonly maxWeight: number;
    /**
     * Called once by each `set`, before the cache changes: the weight of the entry, a whole number from 0, such as
     * the length of a text.
     * @supplied
     */
    readonly weigh: (value: V, key: K) => number;
} | {
    readonly maxWeight?: undefined;
    readonly weigh?: undefined;
};
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

#### `Weighing.weigh`

A supplied member.

Called once by each `set`, before the cache changes: the weight of the entry, a whole number from 0, such as the length of a text.

```ts
readonly weigh: (value: V, key: K) => number;
readonly weigh?: undefined;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

### `createLru`

A function.

A cache of `max` entries at most: the one used least recently leaves first. With `maxWeight` and `weigh`, they weigh `maxWeight` together at most; with `ttl`, each lives that many milliseconds. No timer is set.

```ts
export declare function createLru<K, V>(options: LruOptions<K, V>): Lru<K, V>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1) |
| `@throws` | RangeError when `max` or `maxWeight` is not a whole number from 1, or `ttl` is not a number above 0 |
| `@throws` | TypeError when `maxWeight` is given and `weigh` is not a function |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
const pages = createLru<string, string>({ max: 500, maxWeight: 5e6, weigh: (html) => html.length });
```

### `memo`

A function.

`fn`, whose answers are kept in `cache` under the key of its input, and given again without calling it while they are there. What it throws is not kept. An input that is not a primitive value asks for a `key`: an object built for a call is never found again. A promise is kept as any value is, and its failure too: `memoAsync` is for those. The clock of the cache must not call it: it may then give `undefined` for an entry that expires meanwhile.

```ts
export declare function memo<I, K, V>(fn: (input: I) => V, options: MemoOptions<NoInfer<K>, V> & Keyed<I, K>): (input: I) => V;
export declare function memo<V, I extends Primitive | void = void>(fn: (input: I) => V, options: MemoOptions<NoInfer<I>, V> & {
    readonly key?: undefined;
}): (input: I) => V;
```

| Contract | Value |
|---|---|
| `@mutates` | options |
| `@sharing` | structural |
| `@complexity` | O(1), and the time `key` and the cache take |
| `@throws` | TypeError when `fn` or `key` is not a function, or `cache` is not a cache |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
const slug = memo(slugify, { cache: createLru({ max: 1000 }) });
```

### `memoAsync`

A function.

`task`, whose answers are kept, `max` of them at most, and given again without calling it. The calls of a key made while the task runs for it share its answer, as those of `dedupe` do: a caller that stops waiting leaves the others to it, and the signal of the task is aborted when the last one has left. A failure is given to those who wait, and is not kept unless `failureTtl` is given. An answer begun before its key was invalidated, by `delete` or `clear`, is never kept.

```ts
export declare function memoAsync<T, I extends Primitive | void = void>(task: (input: I, context: TaskContext) => T, options: MemoAsyncOptions<NoInfer<I>, Awaited<T>> & {
    readonly key?: undefined;
}): MemoizedAsync<I, I, Awaited<T>>;
export declare function memoAsync<T, I, K>(task: (input: I, context: TaskContext) => T, options: MemoAsyncOptions<K, Awaited<T>> & Keyed<I, K>): MemoizedAsync<I, K, Awaited<T>>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1) to build, and to call besides the time `key` takes, an answer that leaves the cache being counted with the call that put it there |
| `@throws` | TypeError when `task` or `key` is not a function, or `maxWeight` is given and `weigh` is not one |
| `@throws` | RangeError when `max` or `maxWeight` is not a whole number from 1, or a time is not a number, is negative, or is 0 where nothing would then be kept |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
const loadUser = memoAsync((id: string, { signal }) => getUser(id, signal), { max: 500, ttl: 60_000 });
```

### `memoWeak`

A function.

`fn`, whose answers are kept as long as the objects it was given, and given again without calling it for the same object. Nothing tells that an object has changed: `cache.delete(object)` does, on a `cache` given. What `fn` throws is not kept.

```ts
export declare function memoWeak<I extends object, V>(fn: (input: I) => V, options?: {
    readonly cache?: (WeakMap<NoInfer<I>, V> & Taking<NoInfer<I>, V>) | undefined;
}): (input: I) => V;
```

| Contract | Value |
|---|---|
| `@mutates` | options |
| `@sharing` | structural |
| `@complexity` | O(1), and the time `fn` takes at the first call for an object |
| `@throws` | TypeError when `fn` is not a function, or `cache` is not a cache |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
const columnsOf = memoWeak((rows: readonly Row[]) => measure(rows));
```

## `@yaltaan/core/collection`

### `CollectionIssue`

A type.

The failure of `indexBy`: - `collection.duplicate_key`: the element at the position the path names has the key of the element at `first`.

```ts
export type CollectionIssue = {
    readonly code: 'collection.duplicate_key';
    readonly path: readonly [second: number];
    readonly params: {
        readonly first: number;
    };
};
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `ComparedCriterion`

A type.

A criterion of `sortBy` whose present keys `compare` orders, `Intl.Collator`'s for a locale order; missing keys (`undefined`, `null`, `NaN`) stay last and never reach it.

```ts
export interface ComparedCriterion<T> {
    /**
     * The key of an element, called once per element with its index, in input order.
     * @supplied
     */
    readonly key: (item: T, index: number) => unknown;
    readonly order?: 'asc' | 'desc';
    /**
     * Negative when `a` comes first, as for `Array.prototype.sort`; called with two present keys only, and must order
     * them consistently.
     * @supplied
     */
    compare(a: unknown, b: unknown): number;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

#### `ComparedCriterion.compare`

A supplied member.

Negative when `a` comes first, as for `Array.prototype.sort`; called with two present keys only, and must order them consistently.

```ts
compare(a: unknown, b: unknown): number;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

#### `ComparedCriterion.key`

A supplied member.

The key of an element, called once per element with its index, in input order.

```ts
readonly key: (item: T, index: number) => unknown;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

### `KeyCriterion`

A type.

A criterion of `sortBy` in the order of `SortKey`, ascending unless `order` is 'desc'.

```ts
export interface KeyCriterion<T> {
    /**
     * The key of an element, called once per element with its index, in input order; returns a `SortKey`.
     * @supplied
     */
    readonly key: (item: T, index: number) => SortKey;
    readonly order?: 'asc' | 'desc';
    readonly compare?: undefined;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

#### `KeyCriterion.key`

A supplied member.

The key of an element, called once per element with its index, in input order; returns a `SortKey`.

```ts
readonly key: (item: T, index: number) => SortKey;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

### `KeyOptions`

A type.

How the functions that return elements compare keys.

```ts
export interface KeyOptions {
    /** SameValueZero (`-0` equals `0`, the default) or SameValue (`Object.is`: they differ). */
    readonly equality?: 'SameValueZero' | 'SameValue';
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `MapConcurrentOptions`

A type.

How many calls run at once, and what stops them.

```ts
export interface MapConcurrentOptions {
    /** The most calls that run at once, a whole number from 1. */
    readonly concurrency: number;
    /** An `AbortSignal`: aborted, it ends the iteration at once with its `reason`, whatever runs then. */
    readonly signal?: Signal | undefined;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `MapContext`

A type.

What the mapper is given beside the element.

```ts
export interface MapContext {
    /** The place of the element, from 0. */
    readonly index: number;
    /** An `AbortSignal`, aborted when the iteration stops before this call has answered; made when read, for it alone. */
    readonly signal: Signal;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `Page`

A type.

A page of `paginate`: its elements, the request, `length` the number of elements of the whole collection, and `pageCount` the number of pages, 0 when the collection is empty.

```ts
export interface Page<T> {
    readonly items: T[];
    readonly pageIndex: number;
    readonly pageSize: number;
    readonly length: number;
    readonly pageCount: number;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `PageRequest`

A type.

Which page `paginate` returns: `pageIndex` from 0, `pageSize` elements per page, as a paginator's page event gives them.

```ts
export interface PageRequest {
    readonly pageIndex: number;
    readonly pageSize: number;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `SortCriterion`

A type.

A criterion of `sortBy`: a key function, ascending, or a criterion object.

```ts
export type SortCriterion<T> = ((item: T, index: number) => SortKey) | KeyCriterion<T> | ComparedCriterion<T>;
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `SortKey`

A type.

A key of `minBy`, `maxBy` and `sortBy`. Numbers, bigints and booleans compare by value (`-0` equals `0`) and come before strings, which compare by UTF-16 code unit; `undefined`, `null` and `NaN` are missing keys, after every present key in both directions.

```ts
export type SortKey = number | bigint | boolean | string | null | undefined;
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `WindowsOptions`

A type.

What `windows` gives of a source shorter than a window.

```ts
export interface WindowsOptions {
    /** Nothing (`'only-full'`, the default), or one window of all its elements (`'allow-partial'`). */
    readonly undersized?: 'only-full' | 'allow-partial' | undefined;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `ZipLongestOptions`

A type.

`zip` goes on to the end of the longest source, and puts in the place of each that has ended the element of `padding` at its position, or `undefined`.

```ts
export interface ZipLongestOptions<P extends readonly unknown[] = readonly []> {
    readonly mode: 'longest';
    readonly padding?: Readonly<P> | undefined;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `ZipOptions`

A type.

Where `zip` stops: with the shortest source, the others closed (the default), or where all end at once, any other length a `TypeError`.

```ts
export interface ZipOptions {
    readonly mode?: 'shortest' | 'strict' | undefined;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `chunks`

A function.

The elements by groups of `size`, in order; the last group holds what is left. Lazy: the elements are read as the groups are asked for, and the source is closed when the iteration stops early.

```ts
export declare function chunks<T>(items: Iterable<T>, size: number): IteratorObject<T[], undefined>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = elements read) |
| `@throws` | TypeError when `size` is not an integer, or `items` is not iterable |
| `@throws` | RangeError when `size` is not from 1 to 4,294,967,295 |
| `@throws` | what the iteration throws, unchanged, at the group that needs the element |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
[...chunks([1, 2, 3, 4, 5], 2)] // [[1, 2], [3, 4], [5]]
```

### `countBy`

A function.

How many elements have each key, keys in order of first appearance.

```ts
export declare function countBy<T, K>(items: Iterable<T>, key: (item: T, index: number) => K): Map<K, number>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = elements) |
| `@throws` | TypeError when `key` is not a function, or `items` is not iterable |
| `@throws` | what `key` or the iteration throws, unchanged |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
countBy(['apple', 'avocado', 'banana'], (word) => word[0])
```

### `differenceBy`

A function.

The elements of `items` whose key is not among the keys of `others`, in input order, duplicates included: with `intersectionBy`, it splits `items` in two. `others` is read first.

```ts
export declare function differenceBy<T, U>(items: Iterable<T>, others: Iterable<U>, key: (item: T | U) => unknown, options?: KeyOptions): T[];
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n + m) (n = items, m = others) |
| `@throws` | TypeError when `key` is not a function, `equality` is neither 'SameValueZero' nor 'SameValue', or a collection is not iterable |
| `@throws` | what `key` or the iteration throws, unchanged |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
differenceBy([{ id: 1 }, { id: 2 }], [{ id: 2 }], (item) => item.id)
```

### `indexBy`

A function.

Each element under its key, keys in input order; `collection.duplicate_key` when two elements share a key, where the second stands, so that no element is lost unseen.

```ts
export declare function indexBy<T, K>(items: Iterable<T>, key: (item: T, index: number) => K): Result<Map<K, T>, CollectionIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = elements) |
| `@throws` | TypeError when `key` is not a function, or `items` is not iterable |
| `@throws` | what `key` or the iteration throws, unchanged |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
indexBy([{ id: 7, name: 'Ada' }], (user) => user.id)
```

### `intersectionBy`

A function.

The elements of `items` whose key is among the keys of `others`, in input order, duplicates included: with `differenceBy`, it splits `items` in two. `others` is read first.

```ts
export declare function intersectionBy<T, U>(items: Iterable<T>, others: Iterable<U>, key: (item: T | U) => unknown, options?: KeyOptions): T[];
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n + m) (n = items, m = others) |
| `@throws` | TypeError when `key` is not a function, `equality` is neither 'SameValueZero' nor 'SameValue', or a collection is not iterable |
| `@throws` | what `key` or the iteration throws, unchanged |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
intersectionBy([{ id: 1 }, { id: 2 }], [{ id: 2 }], (item) => item.id)
```

### `mapConcurrent`

A function.

What `mapper` answers for each element, in the order of the elements, with at most `concurrency` calls at a time. Lazy: the source is read and calls start while a result is asked for, and nothing before the first one is. An iteration that stops before the end, by its reader, a failure or `signal`, aborts the signal of the calls that run and closes the source. `signal` is what stops a wait: a reader that asks to stop while a result is awaited gets that result first, as from every asynchronous generator.

```ts
export declare function mapConcurrent<T, U>(items: Iterable<T> | AsyncIterable<T>, mapper: (item: T, context: MapContext) => U, options: MapConcurrentOptions): AsyncIteratorObject<Awaited<U>, undefined>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(n) (n = elements read), and O(c) memory (c = `concurrency`) |
| `@throws` | TypeError when `items` is not iterable, `mapper` is not a function or `signal` is not an `AbortSignal` |
| `@throws` | RangeError when `concurrency` is not a whole number from 1 |
| `@throws` | what the source or `mapper` throws or rejects with, unchanged, when the result is asked for |
| `@throws` | the reason of `signal`, once it is aborted |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
for await (const page of mapConcurrent(urls, (url) => fetch(url), { concurrency: 4 })) {}
```

### `maxBy`

A function.

The first element with the largest key in the order of `SortKey`, `undefined` when no key is present: an element whose key is missing (`undefined`, `null`, `NaN`) is never chosen.

```ts
export declare function maxBy<T>(items: Iterable<T>, key: (item: T, index: number) => SortKey): T | undefined;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = elements) |
| `@throws` | TypeError when `key` is not a function, returns a key that is not a `SortKey`, or `items` is not iterable |
| `@throws` | what `key` or the iteration throws, unchanged |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
maxBy([{ age: 30 }, { age: 26 }, { age: 28 }], (person) => person.age)
```

### `minBy`

A function.

The first element with the smallest key in the order of `SortKey`, `undefined` when no key is present: an element whose key is missing (`undefined`, `null`, `NaN`) is never chosen.

```ts
export declare function minBy<T>(items: Iterable<T>, key: (item: T, index: number) => SortKey): T | undefined;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = elements) |
| `@throws` | TypeError when `key` is not a function, returns a key that is not a `SortKey`, or `items` is not iterable |
| `@throws` | what `key` or the iteration throws, unchanged |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
minBy([{ age: 30 }, { age: 26 }, { age: 28 }], (person) => person.age)
```

### `paginate`

A function.

The page `pageIndex` (from 0) of `pageSize` elements, with the number of elements and of pages of the whole collection; a page past the end has no element. An array is read only over the page; any other iterable is read whole, to count it, and only the page is kept.

```ts
export declare function paginate<T>(items: Iterable<T>, request: PageRequest): Page<T>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(pageSize) for an array, O(n) for another iterable (n = elements) |
| `@throws` | TypeError when `request` is not an object, or `items` is not iterable |
| `@throws` | RangeError when `pageIndex` is not a non-negative safe integer, or `pageSize` not a positive one |
| `@throws` | what the iteration throws, unchanged |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
paginate(['a', 'b', 'c', 'd', 'e'], { pageIndex: 1, pageSize: 2 })
```

### `partition`

A function.

The elements that pass `predicate` and those that fail it, each in input order: every element lands in exactly one of the two. A type guard narrows both sides.

```ts
export declare function partition<T, S extends T>(items: Iterable<T>, predicate: (item: T, index: number) => item is S): [passed: S[], failed: Exclude<T, S>[]];
export declare function partition<T>(items: Iterable<T>, predicate: (item: T, index: number) => unknown): [passed: T[], failed: T[]];
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = elements) |
| `@throws` | TypeError when `predicate` is not a function, or `items` is not iterable |
| `@throws` | what `predicate` or the iteration throws, unchanged |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
partition([1, 2, 3, 4], (n) => n % 2 === 0)
```

### `sortBy`

A function.

A new array of the elements sorted by the first criterion, then by the next among equals, and so on; elements equal on every criterion keep their input order. Each key is computed once per element and criterion, then the positions are sorted by the native stable sort; a `compare` that is not consistent gives an unspecified order, never a loop.

```ts
export declare function sortBy<T>(items: Iterable<T>, criteria: SortCriterion<T> | readonly SortCriterion<T>[]): T[];
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n log n) comparisons, n calls of each key (n = elements) |
| `@throws` | TypeError when a criterion is neither a key function nor an object with one, `order` is neither 'asc' nor 'desc', `compare` is given and not a function, a key without `compare` is not a `SortKey`, or `items` is not iterable |
| `@throws` | what a key, `compare` or the iteration throws, unchanged |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
sortBy([{ name: 'Lin', age: 30 }, { name: 'Ada', age: 26 }], [(p) => p.age, (p) => p.name])
```

### `topK`

A function.

The `k` first elements of `items.toSorted(compare)`, in that order, equal elements in input order: `undefined` elements come after every other and never reach `compare`. A heap of at most `k` elements keeps the memory at O(k) for a stream; a `compare` that is not consistent gives an unspecified choice of `min(k, n)` elements, never a loop.

```ts
export declare function topK<T>(items: Iterable<T>, k: number, compare: (a: T, b: T) => number): T[];
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n log k) comparisons, O(k) memory (n = elements) |
| `@throws` | TypeError when `compare` is not a function, or `items` is not iterable |
| `@throws` | RangeError when `k` is not a non-negative safe integer |
| `@throws` | what `compare`, the conversion of its result to a number, or the iteration throws, unchanged |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
topK([5, 1, 4, 2, 3], 2, (a, b) => a - b)
```

### `uniqueBy`

A function.

The first element of each key, in input order; idempotent when the key depends only on the element.

```ts
export declare function uniqueBy<T>(items: Iterable<T>, key: (item: T, index: number) => unknown, options?: KeyOptions): T[];
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = elements) |
| `@throws` | TypeError when `key` is not a function, `equality` is neither 'SameValueZero' nor 'SameValue', or `items` is not iterable |
| `@throws` | what `key` or the iteration throws, unchanged |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
uniqueBy([1.2, 1.7, 2.1], Math.floor)
```

### `windows`

A function.

Each run of `size` neighbours, in order, the next starting one element further. Lazy, as `chunks` is.

```ts
export declare function windows<T>(items: Iterable<T>, size: number, options?: WindowsOptions): IteratorObject<T[], undefined>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n × s) (n = elements read, s = `size`) |
| `@throws` | TypeError when `size` is not an integer, `undersized` is unknown, or `items` is not iterable |
| `@throws` | RangeError when `size` is not from 1 to 4,294,967,295 |
| `@throws` | what the iteration throws, unchanged, at the window that needs the element |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
[...windows([1, 2, 3, 4], 2)] // [[1, 2], [2, 3], [3, 4]]
```

### `zip`

A function.

The first elements of each source together, then the second ones, and so on: an array for each position, in the order of the sources. Lazy: the sources are read side by side, and those left open are closed when one ends or the iteration stops.

```ts
export declare function zip<S extends readonly Source[] | readonly []>(iterables: S, options?: ZipOptions): IteratorObject<{
    -readonly [K in keyof S]: ElementOf<S[K]>;
}, undefined>;
export declare function zip<S extends readonly Source[] | readonly [], O extends ZipLongestOptions<readonly unknown[] | readonly []>>(iterables: S, options: O): IteratorObject<{
    -readonly [K in keyof S]: ElementOf<S[K]> | PaddingAt<PaddingOf<O>, K>;
}, undefined>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n × k) (n = arrays given, k = sources) |
| `@throws` | TypeError when `iterables` or one of its elements is not an iterable object, or `mode` is unknown |
| `@throws` | TypeError in strict mode, when a source ends before another |
| `@throws` | what an iteration throws, unchanged, the other sources closed |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
[...zip([['a', 'b'], [1, 2]])] // [['a', 1], ['b', 2]]
```

## `@yaltaan/core/diff`

### `DiffOptions`

A type.

How `diff` compares: `equality` and `symbols` as `equal` does. With `keyOf`, the one that `apply`, `get` and `set` take, two arrays are compared by the keys of their elements, where all have one and no two the same: `null`, `undefined` and an element whose key is `undefined`, an object or a function have none. Any other array is compared by index. A key is read in what `equal` compares: two elements that are `equal` have the same.

```ts
export interface DiffOptions extends EqualOptions, AccessOptions {
    /** Whether the patch says what it takes out, and from where, so that `invert` can turn it round; no by default. */
    readonly reversible?: boolean;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `FromJsonPatchOptions`

A type.

Limits of `fromJsonPatch`.

```ts
export interface FromJsonPatchOptions {
    /**
     * Most values, each field and element being one, that the `copy` operations and the `move` ones from one place to
     * another bring there, all together: 100,000 by default. A document of thirty `copy` can ask for a billion.
     */
    readonly maxCopied?: number;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `InvertIssue`

A type.

Why a patch cannot be turned round; `path` is the place, in the patch, of what is wrong. - `diff.not_invertible`: the operation does not say what it takes out or from where, in `old`, `at` or `from`. - `diff.malformed`: the patch is no patch.

```ts
export interface InvertIssue {
    readonly code: 'diff.not_invertible' | 'diff.malformed';
    readonly path: readonly (string | number)[];
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `JsonPatchIssue`

A type.

Why a patch cannot be written as a JSON Patch, or read from one: it cannot be applied to the value (`PatchIssue`), or - `path.not_textual`: the segment at `index` is a symbol, which no JSON Pointer names; - `path.too_deep`: a JSON Pointer has more than `maximum` tokens; `path` is its place in the patch; - `diff.not_json`: a value that JSON does not hold, or writes as another; `path` is its place in the patch; - `diff.test_failed`: the value does not hold at `path` what a `test` asks; - `diff.too_large`: what `copy` and `move` bring elsewhere holds more than `maximum` values.

```ts
export type JsonPatchIssue = PatchIssue | {
    readonly code: 'path.not_textual';
    readonly path: Path;
    readonly params: {
        readonly index: number;
        readonly operation: number;
    };
} | {
    readonly code: 'path.too_deep';
    readonly path: Path;
    readonly params: {
        readonly maximum: number;
    };
} | {
    readonly code: 'diff.not_json';
    readonly path: Path;
} | {
    readonly code: 'diff.test_failed';
    readonly path: Path;
    readonly params: {
        readonly operation: number;
    };
} | {
    readonly code: 'diff.too_large';
    readonly path: Path;
    readonly params: {
        readonly maximum: number;
        readonly operation: number;
    };
};
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `JsonPatchOperation`

A type.

An operation of a JSON Patch document (RFC 6902); `path` and `from` are JSON Pointers (RFC 6901).

```ts
export type JsonPatchOperation = {
    readonly op: 'add' | 'replace' | 'test';
    readonly path: string;
    readonly value: unknown;
} | {
    readonly op: 'remove';
    readonly path: string;
} | {
    readonly op: 'move' | 'copy';
    readonly from: string;
    readonly path: string;
};
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `Operation`

A type.

One change of a patch, at the place `path` designates once the operations before it are done. - `add`: `value` takes a place that nothing holds: a new field, or an index of an array, the elements from there on moving up by one. An element named by its key goes to the index `at`. - `remove`: the place no longer is; the elements after it move down by one. - `replace`: `value` takes the place of what is there; an empty path is the whole value. - `move`: the element of an array goes to the index `to` of the same array, counted once it has left its own.

`old`, the value that was there, and for an element named by its key the index it had, `at` where it is removed and `from` where it moves, are what `invert` needs: `diff` gives them if `reversible`, and `apply` does not read them.

```ts
export type Operation = {
    readonly op: 'add';
    readonly path: Path;
    readonly value: unknown;
    readonly at?: number;
} | {
    readonly op: 'remove';
    readonly path: Path;
    readonly old?: unknown;
    readonly at?: number;
} | {
    readonly op: 'replace';
    readonly path: Path;
    readonly value: unknown;
    readonly old?: unknown;
} | {
    readonly op: 'move';
    readonly path: Path;
    readonly to: number;
    readonly from?: number;
};
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `Patch`

A type.

What changes a `T` into another: operations done in their order, that `diff` found between two values of this type, hence of any wider one. What is written by hand or read from outside says no type: it is a `readonly Operation[]`.

```ts
export interface Patch<T = unknown> extends ReadonlyArray<Operation> {
    readonly [between]: T;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `PatchIssue`

A type.

Why a patch cannot be applied to a value. `operation` is the position of the operation that fails, `path` its path, and `index` the segment where it stopped. - `path.missing`: the value holds nothing there to enter, remove, replace or move, or the index to add at is past the end; the whole value cannot be removed. - `path.not_traversable`: what is there cannot be entered by that segment, or has no order to move something in. - `path.forbidden_segment`: the segment is `__proto__`, `constructor` or `prototype`. - `diff.conflict`: the value is not the one the operation expects: the place an `add` takes is held already, several elements have the key, or the array is too short for the index asked. - `diff.malformed`: the patch is no patch; `path` is then the place, in the patch, of what is wrong.

```ts
export type PatchIssue = {
    readonly code: 'path.missing' | 'path.not_traversable' | 'diff.conflict';
    readonly path: Path;
    readonly params: {
        readonly index: number;
        readonly operation: number;
    };
} | {
    readonly code: 'path.forbidden_segment';
    readonly path: Path;
    readonly params: {
        readonly index: number;
        readonly segment: string;
        readonly operation: number;
    };
} | {
    readonly code: 'diff.malformed';
    readonly path: Path;
};
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `apply`

A function.

A copy of `value` changed by the operations of `patch`, in their order; the records and the arrays on their paths are copied, and everything else is shared, with `value` or with the patch. An operation that the value cannot take makes the whole an issue, which says which one. The patch may come from outside: it is read, not trusted, and what comes out is then `unknown`, for a schema to check. A patch that `diff` found between two `T` makes a `T` of the first one; of another `T`, it may mix two cases of a union, or two lengths of a tuple. This is so of what `diff` sees: a copied array has its elements and no other field, such as the `index` of a match of `exec`, and a symbol that was not compared stays as it was.

```ts
export declare function apply<T, V extends T = T>(value: V, patch: Patch<T>, options?: AccessOptions): Result<T, PatchIssue>;
export declare function apply(value: unknown, patch: readonly Operation[], options?: AccessOptions): Result<unknown, PatchIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(s + w) (s = operations and segments of their paths, w = fields and elements of the records and the arrays on these paths), O(s × w) where the operations put in, take out or move elements of an array |
| `@throws` | TypeError when `keyOf` is not a function |
| `@throws` | what a getter, a Proxy trap or `keyOf` throws, unchanged; `keyOf` never gets `null` nor `undefined` |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
apply({ age: 36 }, [{ op: 'replace', path: ['age'], value: 37 }]) // { ok: true, value: { age: 37 } }
```

### `diff`

A function.

The patch that changes `a` into `b`: `apply(a, diff(a, b))` gives a value `equal` to `b`. Empty when they are equal. Records are compared field by field, arrays by index, or by key with `keyOf`: the elements that change place are then moved, as few of them as can be. Anything else that differs is replaced whole, and what the patch holds of `b` it shares.

```ts
export declare function diff<T>(a: T, b: T, options?: DiffOptions): Patch<T>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = records, arrays and what they hold, at each of their places), O(n log n) with `keyOf` |
| `@throws` | TypeError when a record or an array of `a` is found inside itself |
| `@throws` | TypeError when `equality` is neither 'SameValueZero' nor 'SameValue', `symbols` or `reversible` is not a boolean, or `keyOf` is not a function |
| `@throws` | what `equal`, `keyOf`, a getter or a Proxy trap throws, unchanged |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
diff({ name: 'Ada', age: 36 }, { name: 'Ada', age: 37 }) // [{ op: 'replace', path: ['age'], value: 37 }]
```

### `fromJsonPatch`

A function.

Reads a JSON Patch document (RFC 6902) made for `value` as a patch of ours, by indexes, which `apply` then does on the same value. Its `test` operations are done here: one that fails is an issue, as is any that the value cannot take. The document comes from outside: it is read, not trusted, and its JSON Pointers are never followed into `__proto__`, `constructor` or `prototype`.

```ts
export declare function fromJsonPatch(patch: unknown, value: unknown, options?: FromJsonPatchOptions): Result<Patch, JsonPatchIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(s × w) (s = length of the pointers, and what the values of the document and those that `copy` and `move` bring elsewhere hold, w = fields and elements of the records and the arrays on their way), as `apply` |
| `@throws` | RangeError when `maxCopied` is neither a non-negative integer nor Infinity |
| `@throws` | what a getter or a Proxy trap throws, unchanged |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
fromJsonPatch([{ op: 'add', path: '/tags/-', value: 'b' }], { tags: ['a'] }) // an ok, at ['tags', 1]
```

### `invert`

A function.

The patch that undoes `patch`: once `patch` has made `b` of `a`, it makes of `b` a value `equal` to `a`. The patch is one that `diff` gives if `reversible`, or whose operations hold as much; it may come from outside, and one that does not say what it takes out is an issue. Turned round twice, it is itself.

It does not see what a key is made of. A patch that names an element by its key may not be undone if it changes this key: the inverse is then refused, or changes another element without an issue. `diff` writes none.

```ts
export declare function invert<T>(patch: Patch<T>): Result<Patch<T>, InvertIssue>;
export declare function invert(patch: readonly Operation[]): Result<Patch, InvertIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = operations and segments of their paths) |
| `@throws` | what a getter or a Proxy trap throws, unchanged |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
invert([{ op: 'add', path: ['a'], value: 1 }]) // an ok, [{ op: 'remove', path: ['a'], old: 1 }]
```

### `toJsonPatch`

A function.

Writes `patch` as a JSON Patch document (RFC 6902) for `value`, the one it is to be applied to: each element named by its key is then at the index where the operations before leave it. What the operations hold for `invert` is left out. A patch that cannot be applied to the value, that names a symbol, that brings what JSON does not hold (`undefined`, `NaN`, a `Date`, a value inside itself, or one with a `toJSON` that gives another), or that changes a part of what JSON writes as something else is an issue. The document is right for the value as JSON writes it, too: a field that JSON leaves out, `undefined` or a function, is added where the patch replaces it, and one taken out writes nothing.

```ts
export declare function toJsonPatch(patch: readonly Operation[], value: unknown, options?: AccessOptions): Result<readonly JsonPatchOperation[], JsonPatchIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(s × w) (s = operations, segments of their paths and what their values hold, w = fields and elements of the records and the arrays on these paths), as `apply` |
| `@throws` | TypeError when `keyOf` is not a function |
| `@throws` | what a getter, a Proxy trap, `keyOf` or a `toJSON` throws, unchanged |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
toJsonPatch([{ op: 'remove', path: ['tags', 0] }], { tags: ['a'] }) // an ok, at '/tags/0'
```

## `@yaltaan/core/equal`

### `EqualMasks`

A type.

The fields of records `equal` compares, by a mask checked against `T`, the type of the first value. One of the two at most.

```ts
export type EqualMasks<T> = OneMask<Mask<T>>;
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `EqualOptions`

A type.

Options of `equal`.

```ts
export interface EqualOptions {
    /**
     * How two primitives compare, and two numbers of a typed array or two time values of a `Date`: `'SameValueZero'`
     * (the default, what `Map`, `Set` and `includes` use: `NaN` equals `NaN`, `0` equals `-0`) or `'SameValue'`
     * (`Object.is`: `0` and `-0` differ).
     */
    readonly equality?: 'SameValueZero' | 'SameValue';
    /** Whether own enumerable symbol keys of records count too; `false` by default, as for every object function. */
    readonly symbols?: boolean;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `equal`

A function.

Whether `a` and `b` hold the same data: primitives by SameValueZero (or `Object.is`), records, arrays, `Map`, `Set`, `Date`, buffers and views of them, regular expressions, errors, URLs, `Headers`, `FormData`, `Intl.Locale`, wrapper and Temporal objects by content, anything else by identity. Two structures are equal when walking them in step never finds a difference, so cycles end and an aliased subtree is not compared again on every path. A `pick` or `omit` mask, checked against the type of `a`, restricts the fields of records compared.

```ts
export declare function equal<T, const M extends Mask<T> = Mask<T>>(a: T, b: unknown, options?: EqualOptions & OneMask<M & Checked<M, T>>): boolean;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(n) (n = values reached), O(n × m) at worst between two graphs with cycles or shared parts (m = objects of `b`) |
| `@throws` | TypeError when `equality` is neither 'SameValueZero' nor 'SameValue', or `symbols` is not a boolean |
| `@throws` | TypeError when both `pick` and `omit` are given |
| `@throws` | TypeError when a mask or an entry read is neither `true` nor a plain object; `undefined` names no field |
| `@throws` | what a getter, a Proxy trap or the `equals` method of a Temporal object throws, unchanged |
| `@throws` | TypeError when an object made from the prototype of a native type compared by content is not of this type; made from that of an array or a typed array, it differs instead, and from that of an error of the language, it is an error, which says what its fields say |
| `@throws` | TypeError when the platform refuses to read a `DataView`, whose buffer was transferred or made shorter |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
equal({ tags: ['a'], at: new Date(0) }, { tags: ['a'], at: new Date(0) }) // true
```

## `@yaltaan/core/issue`

### `ExternalIssue`

A type.

An issue read from another Standard Schema validator: its message is kept as data, the foreign issue as cause.

```ts
export interface ExternalIssue extends Issue {
    readonly code: 'issue.external';
    readonly params: {
        readonly message: string;
    };
    readonly cause: StandardIssue;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `Issue`

A type.

An expected failure: a stable namespaced code (`path.syntax`, `schema.too_small`), where it happened, and the data a message is built from. The library writes no message; codes are listed in a registry per package.

```ts
export interface Issue {
    /** Stable, namespaced, part of the SemVer contract of the package that produces it. */
    readonly code: string;
    /** Where the issue is, from the root of the value checked; empty for the value itself. */
    readonly path: Path;
    /** The data a message is built from. */
    readonly params?: Readonly<Record<string, unknown>>;
    /** `error` when absent. */
    readonly severity?: IssueSeverity;
    /** What caused the issue, for whoever needs more than the code (a foreign issue, a server answer). */
    readonly cause?: unknown;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `IssueFormatter`

A type.

Builds the message of an issue, in the language and the words of the application.

```ts
export type IssueFormatter = (issue: Issue) => string;
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `IssueSeverity`

A type.

How much an issue blocks: an `error` makes the value invalid, a `warning` is shown without blocking.

```ts
export type IssueSeverity = 'error' | 'warning';
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `StandardIssue`

A type.

The issue of the Standard Schema interface, version 1: what its consumers (form engines, resolvers) read.

```ts
export interface StandardIssue {
    readonly message: string;
    readonly path?: readonly (PropertyKey | StandardPathSegment)[] | undefined;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `StandardPathSegment`

A type.

A path segment of the Standard Schema issue: a property name wrapped in an object, never an identity.

```ts
export interface StandardPathSegment {
    readonly key: PropertyKey;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `ToStandardIssueOptions`

A type.

How `toStandardIssue` builds the message and turns `{ key }` segments into indexes.

```ts
export interface ToStandardIssueOptions {
    /**
     * Builds the message; called once per issue, and must return a string.
     * @supplied
     */
    readonly format: IssueFormatter;
    /**
     * The current index of the element that `segment` designates in the array at `parent`, or -1 or `undefined` when it
     * is no longer there: `findIndex` answers as it is. Without it, the path stops before every `{ key }` segment.
     * @supplied
     */
    readonly resolveKey?: (segment: KeySegment, parent: Path) => number | undefined;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

#### `ToStandardIssueOptions.format`

A supplied member.

Builds the message; called once per issue, and must return a string.

```ts
readonly format: IssueFormatter;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

#### `ToStandardIssueOptions.resolveKey`

A supplied member.

The current index of the element that `segment` designates in the array at `parent`, or -1 or `undefined` when it is no longer there: `findIndex` answers as it is. Without it, the path stops before every `{ key }` segment.

```ts
readonly resolveKey?: (segment: KeySegment, parent: Path) => number | undefined;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

### `fromStandardIssue`

A function.

The issue form of a Standard Schema issue from another validator: code `issue.external`, the message in `params.message`, the foreign issue as `cause`. A `{ key }` segment of its path is a property name and is unwrapped.

```ts
export declare function fromStandardIssue(issue: StandardIssue): ExternalIssue;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(d) (d = number of segments) |
| `@throws` | TypeError when `message` is not a string, `path` is neither an array nor undefined, or a segment is neither a property key nor `{ key }` holding one |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
fromStandardIssue({ message: 'Too short', path: [{ key: 'name' }] }) // code 'issue.external', path ['name']
```

### `toStandardIssue`

A function.

The Standard Schema form of an issue: the message `format` builds, and the path in property keys, absent for an issue on the value itself. A `{ key }` segment becomes the index `resolveKey` gives; when it gives none, the path stops before that segment, on the array that holds the element.

```ts
export declare function toStandardIssue(issue: Issue, options: ToStandardIssueOptions): StandardIssue;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(d + k × d) (d = number of segments, k = those that are a `{ key }`, each one resolved with a copy of the path above it), plus one call of `format` and `k` of `resolveKey` |
| `@throws` | TypeError when `format` is not a function or returns something else than a string |
| `@throws` | TypeError when `resolveKey` returns something else than an index, -1 or undefined |
| `@throws` | what `format` or `resolveKey` throws, unchanged |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
toStandardIssue({ code: 'a.b', path: ['x'] }, { format: (i) => i.code }) // { message: 'a.b', path: ['x'] }
```

## `@yaltaan/core/number`

### `Bounds`

A type.

The bounds of `clamp`, each inclusive and optional.

```ts
export interface Bounds {
    readonly min?: number;
    readonly max?: number;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `NumberIssue`

A type.

Why a number could not be read or converted. The path is always empty. - `number.syntax`: the text breaks the grammar at code unit `index`, the first one that no text of the grammar has there after those before it; the length of a text that stops too soon. - `number.too_long`: the text is `length` code units long, over `maximum`. - `number.out_of_range`: the value is beyond the largest finite number, or not zero and nearer to zero than the smallest. - `number.inexact`: the value has `digits` significant digits, more than the nearest number keeps. - `number.not_integer`: a `bigint` was asked of a fraction, `NaN` or an infinity.

```ts
export type NumberIssue = {
    readonly code: 'number.syntax';
    readonly path: readonly [];
    readonly params: {
        readonly index: number;
    };
} | {
    readonly code: 'number.too_long';
    readonly path: readonly [];
    readonly params: {
        readonly length: number;
        readonly maximum: number;
    };
} | {
    readonly code: 'number.out_of_range';
    readonly path: readonly [];
} | {
    readonly code: 'number.inexact';
    readonly path: readonly [];
    readonly params: {
        readonly digits: number;
    };
} | {
    readonly code: 'number.not_integer';
    readonly path: readonly [];
};
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `ParseNumberOptions`

A type.

What `parseNumber` reads.

```ts
export interface ParseNumberOptions {
    /** The decimal separator, a character of one code unit; `'.'` by default. */
    readonly decimal?: string;
    /** The group separator of the integer part, like the decimal one; none by default, so that no group is read. */
    readonly grouping?: string;
    /** How many digits the last group holds, then each one before it: `[3, 2]` for `12,34,567`; `[3]` by default. */
    readonly groupSizes?: readonly [last: number, others?: number];
    /** The ten digits, from zero to nine, read in the place of `'0123456789'`: `'٠١٢٣٤٥٦٧٨٩'` for Arabic. */
    readonly numerals?: string;
    /** Whether an exponent (`1.5e-7`) is read; true by default, so that every text of `String(x)` is. */
    readonly exponent?: boolean;
    /** Most code units of the text; 1,000 by default. */
    readonly maxLength?: number;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `Range`

A type.

The range of `inRange`: closed unless `exclusive` names the bounds it leaves out.

```ts
export interface Range extends Bounds {
    readonly exclusive?: 'min' | 'max' | 'both';
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `RoundOptions`

A type.

What `round` does.

```ts
export interface RoundOptions {
    /** Fractional digits kept, a safe integer; 0 by default, negative to round to tens, hundreds… */
    readonly digits?: number;
    readonly mode: RoundingMode;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `RoundingMode`

A type.

A rounding mode, named as `Intl.NumberFormat`'s `roundingMode`: toward +∞ (`ceil`), −∞ (`floor`), away from zero (`expand`) or toward it (`trunc`), or to the nearest with a tie broken one of those ways or to the even digit.

```ts
export type RoundingMode = 'ceil' | 'floor' | 'expand' | 'trunc' | 'halfCeil' | 'halfFloor' | 'halfExpand' | 'halfTrunc' | 'halfEven';
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `Tolerance`

A type.

The tolerances of `approxEqual`: an absolute difference, non-negative, a fraction of the larger magnitude, from 0 to 1, or both, the wider winning.

```ts
export type Tolerance = {
    readonly absolute: number;
    readonly relative?: number;
} | {
    readonly absolute?: number;
    readonly relative: number;
};
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `approxEqual`

A function.

Whether `a` and `b` differ by at most the wider of the absolute tolerance and the relative one times the larger magnitude. Equal numbers always are (`-0` and `0`, an infinity and itself), `NaN` never is, and an infinity is only to itself.

```ts
export declare function approxEqual(a: number, b: number, within: Tolerance): boolean;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1) |
| `@throws` | TypeError when `a`, `b` or a tolerance is not a number, or no tolerance is given |
| `@throws` | RangeError when a tolerance is negative or `NaN`, or `relative` is above 1 |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
approxEqual(0.1 + 0.2, 0.3, { relative: 1e-9 }) // true
```

### `bigIntToNumber`

A function.

The number equal to `value`, or why there is none: `number.out_of_range` beyond the largest finite number, `number.inexact` between two numbers, where `Number(value)` would round in silence.

```ts
export declare function bigIntToNumber(value: bigint): Result<number, NumberIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1): a value over 309 digits, past the largest finite number, is refused unread |
| `@throws` | TypeError when `value` is not a bigint |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
bigIntToNumber(2n ** 53n + 1n).ok // false
```

### `clamp`

A function.

`value` brought within `min` and `max`: `value` itself when it is within them (so `-0` stays `-0`), the bound it crosses otherwise; `NaN` stays `NaN`. A bound left out does not limit.

```ts
export declare function clamp(value: number, bounds: Bounds): number;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1) |
| `@throws` | TypeError when `value` or a bound is not a number |
| `@throws` | RangeError when a bound is `NaN`, or `min` is above `max` |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
clamp(12, { min: 0, max: 10 }) // 10
```

### `inRange`

A function.

Whether `value` lies within the range: closed by default, without the bounds `exclusive` names; a bound left out does not limit, excluded or not. `NaN` lies in no range, and a range whose bounds are equal and one of them excluded holds nothing.

```ts
export declare function inRange(value: number, range: Range): boolean;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1) |
| `@throws` | TypeError when `value` or a bound is not a number, or `exclusive` is not `'min'`, `'max'` or `'both'` |
| `@throws` | RangeError when a bound is `NaN`, or `min` is above `max` |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
inRange(10, { min: 0, max: 10, exclusive: 'max' }) // false
```

### `numberToBigInt`

A function.

The `bigint` equal to `value`, an integer (`-0` gives `0n`), or `number.not_integer` for a fraction, `NaN` or an infinity.

```ts
export declare function numberToBigInt(value: number): Result<bigint, NumberIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1) |
| `@throws` | TypeError when `value` is not a number |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
numberToBigInt(2 ** 60) // { ok: true, value: 1152921504606846976n }
```

### `parseNumber`

A function.

Reads a number written as the grammar of this module says (`-1234.5`, `1.5e-7`, `1 234,5` with the separators of a locale), or says why not. The text is untrusted: its length is bounded, a departure from the grammar is an issue at the first code unit that no text of the grammar has there, and a text that says more than the number read keeps (beyond the finite numbers, below the smallest, more significant digits than it holds: another decimal of as many digits, nearer to the number, reads as it too) is refused, never rounded in silence. A number that the platform writes at its shortest, `String(x)`, or at 17 significant digits or more, as `Intl.NumberFormat` can, reads back as itself.

```ts
export declare function parseNumber(text: string, options?: ParseNumberOptions): Result<number, NumberIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(n) (n = length of the text) |
| `@throws` | TypeError when `text`, a separator or `numerals` is not a string, or `exponent` is not a boolean |
| `@throws` | RangeError when a separator is not a character of one code unit, or `numerals` not ten different characters of one length; when a character of the options has two roles, as a digit, a separator, a sign, an exponent mark or a mark of direction; when `groupSizes` is not an array of one or two positive integers; when `maxLength` is neither a non-negative integer nor Infinity |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
parseNumber('1 234,5', { decimal: ',', grouping: ' ' }) // { ok: true, value: 1234.5 }
```

### `round`

A function.

`value` rounded to `digits` fractional digits by `mode`, on its shortest decimal (the one `String` writes), then read back as the nearest number: `1.005` rounds to `1.01`, as `Intl.NumberFormat` rounds it. `NaN`, the infinities and the zeros come back as they are, and a negative value rounded to zero gives `-0`.

```ts
export declare function round(value: number, options: RoundOptions): number;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1) |
| `@throws` | TypeError when `value` is not a number, or `mode` is not a rounding mode |
| `@throws` | RangeError when `digits` is not a safe integer, or the result is beyond the largest finite number |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
round(2.345, { digits: 2, mode: 'halfEven' }) // 2.34
```

## `@yaltaan/core/object`

### `AccessIssue`

A type.

Why a path designates nothing in a value; `index` is the segment where the walk stopped, `path` the path given. - `path.missing`: the container is there, but holds nothing at that segment (a field absent, an index at or past the end or on a hole, no element with that key). - `path.not_traversable`: the value at that point cannot be walked by that segment (a primitive, a `Map`, a class instance, a number on a record, a string on an array).

```ts
export type AccessIssue = {
    readonly code: 'path.missing' | 'path.not_traversable';
    readonly path: Path;
    readonly params: {
        readonly index: number;
    };
};
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `AccessOptions`

A type.

Options of every function that reads a value by a path.

```ts
export interface AccessOptions {
    /**
     * The stable key of an array element, which a `{ key }` segment is matched against; required by such a segment, and
     * called up to the first match. The walk uses that same element without reading its slot again.
     * @supplied
     */
    readonly keyOf?: (element: unknown) => unknown;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

#### `AccessOptions.keyOf`

A supplied member.

The stable key of an array element, which a `{ key }` segment is matched against; required by such a segment, and called up to the first match. The walk uses that same element without reading its slot again.

```ts
readonly keyOf?: (element: unknown) => unknown;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

### `ArrayStrategy`

A type.

How `merge` combines two arrays at the same place: `'replace'` takes the second whole, `'concat'` joins both.

```ts
export type ArrayStrategy = 'replace' | 'concat';
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `Defaulted`

A type.

What `defaults(value, fallback)` returns: `D` where `T` is `undefined`, the records merged where both are records, `T` anywhere else.

```ts
export type Defaulted<T, D> = Combined<D, T, 'defaults'>;
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `KeyOptions`

A type.

The option every function of this module takes: which keys of a record count.

```ts
export interface KeyOptions {
    /** Whether own enumerable symbol keys of records count too; `false` by default, as for every object function. */
    readonly symbols?: boolean;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `Mask`

A type.

The fields of a `T` a function selects: `true` for a whole field, a nested mask to walk into it; a mask on an array applies to each element. Only the fields of `T` are allowed, at every depth; on `unknown`, any key is.

```ts
export type Mask<T> = MaskOf<Walked<T>>;
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
const mask: Mask<User> = { password: true, address: { geo: true } };
```

### `MaskOptions`

A type.

Options of `pick` and `omit`.

```ts
export interface MaskOptions extends KeyOptions {
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `MergeOptions`

A type.

Options of `merge`. The array strategy has no default: whether a list of overrides replaces or extends the base one is a choice of the caller, and a silent default would make one of them a surprise.

```ts
export interface MergeOptions<S extends ArrayStrategy> extends KeyOptions {
    readonly arrays: S;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `Merged`

A type.

What `merge(base, overrides, { arrays: S })` returns: `B`, unless both are records (merged field by field) or both arrays joined by `'concat'`. A field `B` declares optional may be missing, so it may hold `A`'s.

```ts
export type Merged<A, B, S extends ArrayStrategy> = Combined<A, B, S>;
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `Omitted`

A type.

The fields a mask leaves after omission. A field it may drop and a copied symbol are optional.

```ts
export type Omitted<T, M> = Selected<T, M, 'omit'>;
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `Picked`

A type.

The fields a mask picks. A field the mask may leave out and a copied symbol are optional.

```ts
export type Picked<T, M> = Selected<T, M, 'pick'>;
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `RedactOptions`

A type.

Options of `redact`.

```ts
export interface RedactOptions<R> extends MaskOptions {
    /** What a redacted field holds; `'***'` by default. */
    readonly replacement?: R;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `Redacted`

A type.

The fields after redaction, including `R` wherever the mask may replace a field. Copied symbols are optional.

```ts
export type Redacted<T, M, R> = Selected<T, M, 'redact', R>;
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `UntypedMask`

A type.

A mask on a value whose type is unknown: any key, any depth.

```ts
export interface UntypedMask {
    readonly [key: string]: true | UntypedMask;
    readonly [key: symbol]: true | UntypedMask;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `WriteIssue`

A type.

Why a write failed: the path designates nothing, or one of its segments is refused for a write.

```ts
export type WriteIssue = AccessIssue | Extract<PathIssue, {
    readonly code: 'path.forbidden_segment';
}>;
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `WriteOptions`

A type.

Options of `set` and `update`.

```ts
export interface WriteOptions extends AccessOptions {
    /**
     * Creates what the path misses instead of failing: `'object'` creates records, `'array-if-numeric'` an array where
     * the next segment is a number. Never a hole: an index past the end still fails. What is made holds only what the
     * path names: by a path written in the call, the compiler refuses the option where one of those records or arrays
     * would lack what its type requires, or lengthen a tuple, and names that type `incomplete`.
     */
    readonly createMissing?: 'object' | 'array-if-numeric';
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `defaults`

A function.

`value` with what it lacks taken from `fallback`: `undefined` gives `fallback`, a field that is missing or `undefined` takes the field of `fallback`, at every depth where both are records. As a default in a destructuring, `null` is a value and is kept; arrays are values too, never joined. Fields keep the order of `value`, then those it lacked follow in the order of `fallback`. Neither value is changed; what is not filled is shared.

```ts
export declare function defaults<T, D>(value: T, fallback: D, options?: KeyOptions): Defaulted<T, D>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = keys of the records both values hold at the same place) |
| `@throws` | TypeError when `symbols` is not a boolean |
| `@throws` | what a getter or a Proxy trap throws, unchanged |
| `@throws` | RangeError when both values are cyclic along the same keys, or deeper than the call stack |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
defaults({ retry: { count: 5 } }, { retry: { count: 3, delay: 9 } }) // { retry: { count: 5, delay: 9 } }
```

### `get`

A function.

The value at `path` in `value`, or why there is none: a field that holds `undefined` is a value, a missing one is not. An empty path designates `value` itself. A path written in the call is checked against the type of `value`, and types what is found; one known at run time only (`Path`, a `string` segment) finds `unknown`.

```ts
export declare function get<T, const P extends Path>(value: T, path: ValidPath<T, P>, options?: AccessOptions): Result<FoundAt<T, P>, AccessIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | identity-preserving |
| `@complexity` | O(d) (d = segments), plus O(n) per `{ key }` segment (n = elements of its array) |
| `@throws` | TypeError when `path` is not an array, `keyOf` is not a function, or a `{ key }` segment meets no `keyOf` |
| `@throws` | what a getter, a Proxy trap or `keyOf` throws, unchanged |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
get({ lines: [{ qty: 2 }] }, ['lines', 0, 'qty']) // { ok: true, value: 2 }
```

### `has`

A function.

Whether `path` designates a value in `value`: `get(value, path, options).ok`.

```ts
export declare function has<T, const P extends Path>(value: T, path: ValidPath<T, P>, options?: AccessOptions): boolean;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | identity-preserving |
| `@complexity` | O(d) (d = segments), plus O(n) per `{ key }` segment (n = elements of its array) |
| `@throws` | TypeError when `path` is not an array, `keyOf` is not a function, or a `{ key }` segment meets no `keyOf` |
| `@throws` | what a getter, a Proxy trap or `keyOf` throws, unchanged |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
has({ note: undefined }, ['note']) // true
```

### `mapKeys`

A function.

A copy of `record` whose each field is renamed to what `rename` returns for its key and value. When two fields get the same name, the later one in the order of the record wins, as with `Object.fromEntries`.

```ts
export declare function mapKeys<T extends object, K extends PropertyKey>(record: T, rename: (key: FieldKeys<T>, value: Values<T>) => K, options?: KeyOptions): Partial<Record<K, Values<T>>>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = keys of the record), plus one call of `rename` per key |
| `@throws` | TypeError when `record` is not a plain object, `rename` returns no property key, or `symbols` is no boolean |
| `@throws` | what `rename`, a getter or a Proxy trap throws, unchanged |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
mapKeys({ first_name: 'Ada' }, (key) => key.replace('_n', 'N')) // { firstName: 'Ada' }
```

### `mapValues`

A function.

A copy of `record` whose each field holds what `map` returns for its value and key, in the order of the record. The copy keeps the prototype of the record (a dictionary without prototype stays one).

```ts
export declare function mapValues<T extends object, U>(record: T, map: (value: Values<T>, key: FieldKeys<T>) => U, options?: KeyOptions): Copied<{
    [K in keyof T]: U;
}>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = keys of the record), plus one call of `map` per key |
| `@throws` | TypeError when `record` is not a plain object, or `symbols` not a boolean |
| `@throws` | what `map`, a getter or a Proxy trap throws, unchanged |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
mapValues({ apples: 3, pears: 5 }, (count) => count * 2) // { apples: 6, pears: 10 }
```

### `merge`

A function.

`overrides` laid over `base`: two records are merged field by field, at every depth, the fields of `overrides` winning; two arrays are joined or replaced as `arrays` says; anything else is `overrides`, even `undefined`, as a spread `{ ...base, ...overrides }` does one level deep. Neither value is changed; what is not merged is shared.

```ts
export declare function merge<A, B, S extends ArrayStrategy>(base: A, overrides: B, options: MergeOptions<S>): Merged<A, B, S>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = keys of the records both values hold at the same place), plus the length of joined arrays |
| `@throws` | TypeError when `arrays` is neither `'replace'` nor `'concat'`, or `symbols` is not a boolean |
| `@throws` | what a getter or a Proxy trap throws, unchanged |
| `@throws` | RangeError when both values are cyclic along the same keys, or deeper than the call stack |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
merge({ retry: { count: 3, delay: 100 } }, { retry: { delay: 500 } }, { arrays: 'replace' })
```

### `omit`

A function.

A copy of `value` without the fields `mask` names `true`; a nested mask walks into its field, a mask on an array applies to each element. Fields keep the order of the value; what the mask cannot walk into is kept whole.

```ts
export declare function omit<T, const M extends Mask<T>>(value: T, mask: M & Exact<M, T>, options?: MaskOptions): Omitted<T, M>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = keys of the records walked, and length of the arrays, holes included) |
| `@throws` | TypeError when `mask` or an entry read is neither `true` nor a plain object; `undefined` names no field |
| `@throws` | TypeError when `symbols` is not a boolean |
| `@throws` | what a getter or a Proxy trap throws, unchanged |
| `@throws` | RangeError when arrays, or records under a mask that refers to itself, nest deeper than the call stack or without end |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
omit({ name: 'Ada', password: 's3cret', lines: [{ id: 1 }] }, { password: true, lines: { id: true } })
```

### `pick`

A function.

A copy of `value` with only the fields `mask` names: `true` keeps a field whole, a nested mask walks into it, a mask on an array applies to each element. A field the value lacks stays absent. Fields are written in the order of the mask; what the mask cannot walk into (see the support table) is kept whole.

```ts
export declare function pick<T, const M extends Mask<T>>(value: T, mask: M & Exact<M, T>, options?: MaskOptions): Picked<T, M>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n + m) (n = length of the arrays walked, holes included, m = mask entries reached, over each element) |
| `@throws` | TypeError when `mask` or one of its entries is neither `true` nor a plain object; `undefined` names no field |
| `@throws` | TypeError when `symbols` is not a boolean |
| `@throws` | what a getter or a Proxy trap throws, unchanged |
| `@throws` | RangeError when arrays, or records under a mask that refers to itself, nest deeper than the call stack or without end |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
pick({ id: 1, address: { city: 'Paris', zip: '75001' } }, { address: { city: true } })
```

### `redact`

A function.

A copy of `value` where each field `mask` names `true` holds `replacement` (`'***'` by default), for a log or an error report; a field the value lacks stays absent. Walks as `omit` does.

```ts
export declare function redact<T, const M extends Mask<T>, const R>(value: T, mask: M & Exact<M, T>, options: RedactOptions<R> & {
    readonly replacement: R;
}): Redacted<T, M, R>;
export declare function redact<T, const M extends Mask<T>, const O extends RedactOptions<unknown> | undefined>(value: T, mask: M & Exact<M, T>, options: O & (string extends keyof O ? unknown : Record<Exclude<keyof O, keyof RedactOptions<unknown>>, never>)): Redacted<T, M, O extends unknown ? Entry<O, 'replacement', '***'> : never>;
export declare function redact<T, const M extends Mask<T>, const R = '***'>(value: T, mask: M & Exact<M, T>, options?: RedactOptions<R>): Redacted<T, M, R | '***'>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = keys of the records walked, and length of the arrays, holes included) |
| `@throws` | TypeError when `mask` or an entry read is neither `true` nor a plain object; `undefined` names no field |
| `@throws` | TypeError when `symbols` is not a boolean |
| `@throws` | what a getter or a Proxy trap throws, unchanged |
| `@throws` | RangeError when arrays, or records under a mask that refers to itself, nest deeper than the call stack or without end |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
redact({ card: { number: '4970 1012', expiry: '12/29' } }, { card: { number: true } })
```

### `remove`

A function.

A copy of `value` without what `path` designates: a field is dropped, an array element spliced out (the elements after it move down one index). A missing path fails, an empty one too: a value cannot be removed from itself. The result is typed as `value`: the caller vouches that it can do without the field.

```ts
export declare function remove<T, const P extends Path>(value: T, path: ValidPath<T, P>, options?: AccessOptions): Result<T, WriteIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(d + w) (d = segments, w = keys and elements of the containers copied along the path) |
| `@throws` | TypeError when `path` is not an array, `keyOf` is not a function, or a `{ key }` segment meets no `keyOf` |
| `@throws` | what a getter, a Proxy trap or `keyOf` throws, unchanged |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
remove({ tags: ['a', 'b', 'c'] }, ['tags', 1]) // { ok: true, value: { tags: ['a', 'c'] } }
```

### `set`

A function.

A copy of `value` where `path` holds `next`; the records and arrays along the path are copied, everything else is shared, and `value` is returned itself when `path` already holds `next` (`Object.is`). The last segment may be new (a field, or the index equal to the length of an array); any other missing segment fails, unless `createMissing`. The compiler checks a path written in the call, and that `next` is what its place takes, or every place it may lead to; by a path known at run time only, the caller vouches that the write keeps the shape of `value`.

```ts
export declare function set<T, const P extends Path>(value: T, path: ValidPath<T, P>, next: TakenAt<T, P>, options?: OptionsAt<T, P>): Result<T, WriteIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(d + w) (d = segments, w = keys and elements of the containers copied along the path) |
| `@throws` | TypeError when `path` is not an array, an option has the wrong type, or a `{ key }` segment meets no `keyOf` |
| `@throws` | what a getter, a Proxy trap or `keyOf` throws, unchanged |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
set({ user: { name: 'Ada' } }, ['user', 'name'], 'Grace')
```

### `update`

A function.

A copy of `value` where `path` holds what `change` returns for its current value, copied as `set` does; `value` itself when `change` returns the current value (`Object.is`). A missing path fails, unless `createMissing`, which calls `change` with `undefined`: the type of its argument says so when the options may hold it.

```ts
export declare function update<T, const P extends Path, Mode extends CreateMissing = never>(value: T, path: ValidPath<T, P>, change: (current: FoundAt<T, P> | (Mode extends never ? never : undefined)) => TakenAt<T, P>, options?: OptionsAt<T, P, Mode>): Result<T, WriteIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(d + w) (d = segments, w = keys and elements of the containers copied along the path) |
| `@throws` | TypeError when `path` is not an array, an option has the wrong type, or a `{ key }` segment meets no `keyOf` |
| `@throws` | what `change`, a getter, a Proxy trap or `keyOf` throws, unchanged |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
update({ count: 1 }, ['count'], (n) => n + 1) // { ok: true, value: { count: 2 } }
```

## `@yaltaan/core/path`

### `FoundAt`

A type.

What `get` finds at this path of `T`, a step that holds nothing being its error and not a value: `never` for a field that `T` does not have; `unknown` under `unknown` or `any`, and for a path whose length its type does not say. Of a path that may lead to several places, a union of paths or of segments, what each holds.

```ts
export type FoundAt<T, P extends Path> = Walk<T, P>[0];
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `KeySegment`

A type.

A segment that designates an array element by a stable identity (an id) rather than by its index, so that what is attached to it follows the element when it moves.

```ts
export interface KeySegment {
    readonly key: unknown;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `ParsePathOptions`

A type.

Limits of `parsePath`. The text is refused before it is read when it is longer than `maxLength`.

```ts
export interface ParsePathOptions {
    /** Most code units of the text; 4,096 by default. */
    readonly maxLength?: number;
    /** Most segments; 64 by default, the depth limit of the schema parsers. */
    readonly maxDepth?: number;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `Path`

A type.

Where a value sits in a structure, from its root; the empty path is the root itself. Without a type argument, any path. `Path<T>` is every path `T` holds, down to 6 segments: an array element by its index or a key segment, a tuple element by its own index, an optional or nullable field as what it holds, a numeric key by its text. Beyond 6 segments, or under `unknown` and `any`, any segments are accepted: the type says what it knows and stops there, and `PathValue` says `unknown`. A union gives the paths of each of its members. The type lists every path, so its cost follows their number: `Path<T, 3>` stops typing after 3 segments, for a model too wide to list, and `Path<T, 8>` goes further, for a model that needs it. A parameter is better typed by `ValidPath`, which checks one path along itself, and refuses what a list cannot leave out: a negative index, or `'01'` for a numeric key.

```ts
export type Path<T = unknown, Depth extends 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 = 6> = unknown extends T ? readonly PathSegment[] : readonly [] | PathsOf<T, Fewer[Depth]>;
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `PathIssue`

A type.

Why a path could not be read, written as text, or used for a write. `path` is the path concerned, empty for a text that could not be read; `params` holds the data a message is built from. - `path.syntax`: the text breaks the grammar at code unit `index`, where a bracket or a name that cannot be read starts, or where a code unit stands that no segment can start with. - `path.too_long`: the text is `length` code units long, over `maximum`. - `path.too_deep`: the text holds more than `maximum` segments. - `path.not_textual`: the segment at `index` has no text form (a symbol, a key segment, a number that is no index). - `path.forbidden_segment`: the segment at `index` is `__proto__`, `constructor` or `prototype`.

```ts
export type PathIssue = {
    readonly code: 'path.syntax';
    readonly path: Path;
    readonly params: {
        readonly index: number;
    };
} | {
    readonly code: 'path.too_long';
    readonly path: Path;
    readonly params: {
        readonly length: number;
        readonly maximum: number;
    };
} | {
    readonly code: 'path.too_deep';
    readonly path: Path;
    readonly params: {
        readonly maximum: number;
    };
} | {
    readonly code: 'path.not_textual';
    readonly path: Path;
    readonly params: {
        readonly index: number;
    };
} | {
    readonly code: 'path.forbidden_segment';
    readonly path: Path;
    readonly params: {
        readonly index: number;
        readonly segment: string;
    };
};
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `PathSegment`

A type.

One step of a `Path`: a property name, an array index, a symbol, or a key segment.

```ts
export type PathSegment = string | number | symbol | KeySegment;
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `PathValue`

A type.

The value at this path of `T`: `undefined` is added where a step may hold nothing (an optional or nullable field, a key of an index signature, an array element, a field only some members of a union have), and is all there is for a field that `T` does not have; `unknown` under `unknown` or `any`, and for a path whose length its type does not say.

```ts
export type PathValue<T, P extends Path> = P extends readonly [infer Segment, ...infer Rest extends Path] ? PathValue<ValueIn<T, Segment>, Rest> : P extends readonly [] ? T : unknown;
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `TakenAt`

A type.

What a write may leave at this path of `T`, whichever value `T` is and wherever the path leads: what every place it may lead to takes, the root for a path that may be empty. `never` where no value suits them all, and by an index that may lengthen a tuple: one known as `number` only, or the length of the tuple where another member of a union has an element there, if the tuple has no rest; any if it has elements after its rest. `never` as well for a field that `T` does not have; `unknown` under `unknown` or `any`, and for a path whose length its type does not say.

```ts
export type TakenAt<T, P extends Path> = Takers<T, P> extends never ? never : Takers<T, P> extends (value: infer Value) => void ? Value : never;
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `ValidPath`

A type.

`P` when each of its segments enters what `T` holds there, and otherwise what was expected in the place of each that does not, which is what the error of the compiler shows. The type of a parameter, `T` and `P` being inferred from the call: `<T, const P extends Path>(value: T, path: ValidPath<T, P>)`. Of a union of models, a segment enters one of them at least; of a union of segments or of paths, each has to enter. A numeric key is entered by its text as JavaScript writes it, `'1'` and not `'01'`. A segment known by its type only, `string` or `symbol`, is accepted where a field may be, and so is any segment under `unknown`: the caller vouches for them, as for what follows a segment whose type is a type parameter, which is compared with little.

```ts
export type ValidPath<T, P extends Path> = Walk<T, P> extends readonly [unknown] ? P : NoInfer<Along<T, P>>;
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `checkWritablePath`

A function.

Checks that a path can be used for a write: none of its string segments is `__proto__`, `constructor` or `prototype`, the keys through which a write reaches a prototype shared by every object. Returns the path itself when it can.

```ts
export declare function checkWritablePath(path: Path): Result<Path, PathIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | identity-preserving |
| `@complexity` | O(d) (d = number of segments) |
| `@throws` | never |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
checkWritablePath(['user', '__proto__', 'isAdmin']) // an error, code 'path.forbidden_segment', index 1
```

### `formatPath`

A function.

Writes the text form of a path, which `parsePath` reads back to the same segments: a string segment as a name where it is an ASCII identifier and as a quoted key elsewhere, an index in brackets. A symbol, a key segment or a number that is no index (negative, fractional, unsafe, NaN) has no text form; `-0` is written as the index 0.

```ts
export declare function formatPath(path: Path): Result<string, PathIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(n) (n = total length of the segments) |
| `@throws` | never |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
formatPath(['items', 3, 'first name']) // { ok: true, value: 'items[3]["first name"]' }
```

### `parsePath`

A function.

Reads the text form of a path (`items[3].name`, `["a.b"][0]`), by the grammar written in this module. The text is untrusted: its length and its number of segments are bounded, and any departure from the grammar is an issue that names where it is, never a guess.

```ts
export declare function parsePath(text: string, options?: ParsePathOptions): Result<Path, PathIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(n) (n = length of the text) |
| `@throws` | TypeError when `text` is not a string |
| `@throws` | RangeError when `maxLength` or `maxDepth` is neither a non-negative integer nor Infinity |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
parsePath('items[3].name') // { ok: true, value: ['items', 3, 'name'] }
```

## `@yaltaan/core/reactive`

### `Graph`

A type.

Builds and batches the nodes of one graph. Nodes of different graphs never depend on each other.

```ts
export interface Graph {
    /**
     * A node holding `initial` until it is set.
     * @pure
     * @sharing structural
     * @complexity O(1)
     * @throws never
     * @example createGraph().source(1).get() // 1
     */
    source<T>(initial: T, options?: NodeOptions<NoInfer<T>>): SourceNode<T>;
    /**
     * A node whose value is `compute` applied to the values of `deps`, in their order. Computes nothing until it is
     * read or subscribed to; `compute` must be pure, and read other nodes through its arguments only: a node of this
     * graph read, subscribed to or written while it runs throws a `TypeError`, which the node holds as its error.
     * @pure
     * @sharing structural
     * @complexity O(d) (d = number of dependencies)
     * @throws TypeError when a dependency is not a node of this graph
     * @example
     * const graph = createGraph();
     * const price = graph.source(10);
     * graph.derived([price], (value) => value * 2).get() // 20
     */
    derived<const D extends readonly ReadableNode<unknown>[], T>(deps: D, compute: (...values: NodeValues<D>) => T, options?: NodeOptions<NoInfer<T>>): ReadableNode<T>;
    /**
     * Calls `run` and returns what it returns, holding the notifications of what it writes until it ends, nested
     * batches included: each listener then runs once, on the values `run` left, and again only for what a listener
     * writes. Reads inside see the writes already made.
     * @pure
     * @sharing none
     * @complexity O(1), plus `run`, plus the notification passes over the watched nodes its writes reached (at most 100)
     * @throws what `run` throws, once its writes are notified; with errors of listeners, all in an `AggregateError`
     * @throws what a listener throws, once every listener has run: the error itself, or an `AggregateError` of all
     * @throws RangeError when listeners write in each of 100 passes of notifications, the hundredth reaching a watched
     *   node, or when the call stack ends in a pass, after the other errors (all in an `AggregateError`); the
     *   notifications left wait for the next write that changes a value, or batch
     */
    batch<R>(run: () => R): R;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

#### `Graph.batch`

A member.

Calls `run` and returns what it returns, holding the notifications of what it writes until it ends, nested batches included: each listener then runs once, on the values `run` left, and again only for what a listener writes. Reads inside see the writes already made.

```ts
batch<R>(run: () => R): R;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1), plus `run`, plus the notification passes over the watched nodes its writes reached (at most 100) |
| `@throws` | what `run` throws, once its writes are notified; with errors of listeners, all in an `AggregateError` |
| `@throws` | what a listener throws, once every listener has run: the error itself, or an `AggregateError` of all |
| `@throws` | RangeError when listeners write in each of 100 passes of notifications, the hundredth reaching a watched node, or when the call stack ends in a pass, after the other errors (all in an `AggregateError`); the notifications left wait for the next write that changes a value, or batch |

#### `Graph.derived`

A member.

A node whose value is `compute` applied to the values of `deps`, in their order. Computes nothing until it is read or subscribed to; `compute` must be pure, and read other nodes through its arguments only: a node of this graph read, subscribed to or written while it runs throws a `TypeError`, which the node holds as its error.

```ts
derived<const D extends readonly ReadableNode<unknown>[], T>(deps: D, compute: (...values: NodeValues<D>) => T, options?: NodeOptions<NoInfer<T>>): ReadableNode<T>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(d) (d = number of dependencies) |
| `@throws` | TypeError when a dependency is not a node of this graph |

**Example**

```ts
const graph = createGraph();
const price = graph.source(10);
graph.derived([price], (value) => value * 2).get() // 20
```

#### `Graph.source`

A member.

A node holding `initial` until it is set.

```ts
source<T>(initial: T, options?: NodeOptions<NoInfer<T>>): SourceNode<T>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(1) |
| `@throws` | never |

**Example**

```ts
createGraph().source(1).get() // 1
```

### `NodeOptions`

A type.

Options of a source or a derived node.

```ts
export interface NodeOptions<T> {
    /**
     * Called with the current value and a new one, when a source is set or a derived node has computed a value after
     * another; true keeps the current value and notifies nobody. `Object.is` by default; must be pure. On a derived
     * node, what it throws is held as the node's error, and a node of the graph read or written there throws.
     * @supplied
     */
    readonly equals?: (current: T, next: T) => boolean;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

#### `NodeOptions.equals`

A supplied member.

Called with the current value and a new one, when a source is set or a derived node has computed a value after another; true keeps the current value and notifies nobody. `Object.is` by default; must be pure. On a derived node, what it throws is held as the node's error, and a node of the graph read or written there throws.

```ts
readonly equals?: (current: T, next: T) => boolean;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

### `NodeValues`

A type.

The values of a list of nodes, in its order: what the compute of a derived node receives.

```ts
export type NodeValues<D extends readonly ReadableNode<unknown>[]> = {
    -readonly [K in keyof D]: D[K] extends ReadableNode<infer V> ? V : never;
};
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `ReadableNode`

A type.

A value that can be read and watched: exactly the contract of React's `useSyncExternalStore` (`subscribe`, then `get` as the snapshot), which converts as directly to an Angular signal or a Vue `customRef`. `get` and `subscribe` are methods: pass `(listener) => node.subscribe(listener)` and `() => node.get()` where a function is expected.

```ts
export interface ReadableNode<T> {
    /**
     * The current value. A derived node computes it on its first read, then again only once a dependency's value has
     * changed; an error its compute or its `equals` threw, or that a dependency holds, is thrown again, until a
     * dependency changes.
     * @pure
     * @sharing none
     * @complexity O(1) for a source, for a watched node when nothing it depends on was written since, and for any node
     *   when nothing in the graph was; otherwise O(n) (n = nodes and edges it depends on), plus one compute per node
     *   whose arguments changed
     * @throws what the compute or the `equals` of this node, or of a node it depends on, threw (the same value)
     * @throws RangeError when the nodes it depends on are nested deeper than the call stack allows (about 4,600 levels
     *   on a first read with Node's default stack): the next read tries again; or when a compute runs out of stack,
     *   given more values than it holds (about 125,000 with the same stack) or called from too deep: its node holds that
     *   error as any other
     * @throws TypeError when called by a compute or an `equals` of a derived node of the same graph, this node's own
     *   included: that node then holds the error, unless its compute catches it
     */
    get(): T;
    /**
     * Calls `listener`, without arguments, once a write, or the batch that holds it, has changed what `get` gives
     * (a value or a thrown error, by `Object.is`) from what this listener saw last; never during a batch, and never
     * after the returned function has been called, by a listener or a computation of the same pass included.
     * Subscribing computes a derived node: the listener has seen that.
     * @mutates this
     * @sharing none
     * @complexity O(n) for the first listener (n = nodes and edges it depends on, which it watches from then on), O(1)
     *   for another
     * @throws TypeError when `listener` is not a function; nothing is then computed or subscribed
     * @throws RangeError when the nodes it depends on are nested deeper than the call stack allows; nothing is then
     *   subscribed
     * @throws TypeError when called by a compute or an `equals` of a derived node of the same graph; nothing is then
     *   subscribed
     */
    subscribe(listener: () => void): () => void;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

#### `ReadableNode.get`

A member.

The current value. A derived node computes it on its first read, then again only once a dependency's value has changed; an error its compute or its `equals` threw, or that a dependency holds, is thrown again, until a dependency changes.

```ts
get(): T;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1) for a source, for a watched node when nothing it depends on was written since, and for any node when nothing in the graph was; otherwise O(n) (n = nodes and edges it depends on), plus one compute per node whose arguments changed |
| `@throws` | what the compute or the `equals` of this node, or of a node it depends on, threw (the same value) |
| `@throws` | RangeError when the nodes it depends on are nested deeper than the call stack allows (about 4,600 levels on a first read with Node's default stack): the next read tries again; or when a compute runs out of stack, given more values than it holds (about 125,000 with the same stack) or called from too deep: its node holds that error as any other |
| `@throws` | TypeError when called by a compute or an `equals` of a derived node of the same graph, this node's own included: that node then holds the error, unless its compute catches it |

#### `ReadableNode.subscribe`

A member.

Calls `listener`, without arguments, once a write, or the batch that holds it, has changed what `get` gives (a value or a thrown error, by `Object.is`) from what this listener saw last; never during a batch, and never after the returned function has been called, by a listener or a computation of the same pass included. Subscribing computes a derived node: the listener has seen that.

```ts
subscribe(listener: () => void): () => void;
```

| Contract | Value |
|---|---|
| `@mutates` | this |
| `@sharing` | none |
| `@complexity` | O(n) for the first listener (n = nodes and edges it depends on, which it watches from then on), O(1) for another |
| `@throws` | TypeError when `listener` is not a function; nothing is then computed or subscribed |
| `@throws` | RangeError when the nodes it depends on are nested deeper than the call stack allows; nothing is then subscribed |
| `@throws` | TypeError when called by a compute or an `equals` of a derived node of the same graph; nothing is then subscribed |

### `SourceNode`

A type.

A node whose value is written by the caller. `set` is called on its node as `get` is: pass `(value) => node.set(value)` where a function is expected.

```ts
export interface SourceNode<T> extends ReadableNode<T> {
    /**
     * Replaces the value, unless `equals` finds it the same. Outside a batch, notifies the listeners of every node whose
     * value changed before returning; inside one, at its end.
     * @mutates this
     * @sharing none
     * @complexity O(w) (w = watched nodes the write reaches, and the edges between them), plus the sort of those
     *   that have a listener, their computes and their listeners, for each of at most 100 passes
     * @throws what `equals` throws, the value unchanged
     * @throws what a listener throws, once every listener has run: the error itself, or an `AggregateError` of all
     * @throws TypeError when called by a compute or an `equals` of a derived node of the same graph, the value unchanged
     * @throws RangeError when the call stack ends before the watched nodes it reaches are marked, the value unchanged
     * @throws RangeError when listeners write in each of 100 passes of notifications, the hundredth reaching a watched
     *   node, or when the call stack ends in a pass, the value written, after the errors of listeners (all in an
     *   `AggregateError`); the notifications left wait for the next write that changes a value, or batch
     */
    readonly set: (value: T) => void;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

#### `SourceNode.set`

A member.

Replaces the value, unless `equals` finds it the same. Outside a batch, notifies the listeners of every node whose value changed before returning; inside one, at its end.

```ts
readonly set: (value: T) => void;
```

| Contract | Value |
|---|---|
| `@mutates` | this |
| `@sharing` | none |
| `@complexity` | O(w) (w = watched nodes the write reaches, and the edges between them), plus the sort of those that have a listener, their computes and their listeners, for each of at most 100 passes |
| `@throws` | what `equals` throws, the value unchanged |
| `@throws` | what a listener throws, once every listener has run: the error itself, or an `AggregateError` of all |
| `@throws` | TypeError when called by a compute or an `equals` of a derived node of the same graph, the value unchanged |
| `@throws` | RangeError when the call stack ends before the watched nodes it reaches are marked, the value unchanged |
| `@throws` | RangeError when listeners write in each of 100 passes of notifications, the hundredth reaching a watched node, or when the call stack ends in a pass, the value written, after the errors of listeners (all in an `AggregateError`); the notifications left wait for the next write that changes a value, or batch |

### `createGraph`

A function.

A new graph, empty, holding its own batches: a write in one never waits for a batch of another.

```ts
export declare function createGraph(): Graph;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(1) |
| `@throws` | never |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
const graph = createGraph();
const first = graph.source('Ada');
const last = graph.source('Lovelace');
const full = graph.derived([first, last], (a, b) => `${a} ${b}`);
full.get() // 'Ada Lovelace'
```

### `rewire`

A function.

Replaces the dependencies of `node`, a derived node, by `deps`, nodes of its graph, as a write does: from then on its own compute receives the values of `deps`, in their order, and runs again on the next read, whatever they are; the types do not check that it accepts them, so a compute meant for rewiring takes any number of values. Every dependent read after it, or watched, is told as of a write, in the same batch, and the listeners of each that changed are called after the writes. For a list that changes at run time, such as the rows of a form: each node still names what it reads, so that no computation reads the graph, and no cycle can be built: a dependency that depends on `node` is refused. A node rewired may depend on nodes created after it, so that listeners, called by creation order of their nodes, are no longer always called in a topological order.

```ts
export declare function rewire(node: ReadableNode<unknown>, deps: readonly ReadableNode<unknown>[]): void;
```

| Contract | Value |
|---|---|
| `@mutates` | node |
| `@sharing` | structural |
| `@complexity` | O(d + r) (d = number of dependencies, old and new; r = nodes and edges the new dependencies depend on, walked to refuse a cycle, and those that only the old ones made watched), plus the notifications of the graph; it computes nothing itself |
| `@throws` | TypeError when `node` is not a derived node, a dependency is not a node of its graph, or depends on `node` or is `node`; when called by a computation of the graph; nothing changed |
| `@throws` | RangeError when the call stack ends before the new dependencies are walked and the watched nodes that depend on `node` marked, nothing changed |
| `@throws` | what a listener throws, or a `RangeError`, as `set` throws them, `node` rewired |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
const graph = createGraph();
const [a, b] = [graph.source(1), graph.source(2)];
const total = graph.derived([a], (...values: number[]) => values.reduce((sum, value) => sum + value, 0));
rewire(total, [a, b]);
total.get() // 3
```

## `@yaltaan/core/result`

### `Err`

A type.

The failure side of a `Result`: holds the error, an expected failure that the caller handles.

```ts
export interface Err<E> {
    readonly ok: false;
    readonly error: E;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `Ok`

A type.

The success side of a `Result`: holds the value.

```ts
export interface Ok<T> {
    readonly ok: true;
    readonly value: T;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `Result`

A type.

The outcome of an operation that can fail in an expected way: a value, or an error, told apart by `ok`.

```ts
export type Result<T, E> = Ok<T> | Err<E>;
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `err`

A function.

A failure holding `error`. It is assignable to `Result<T, E>` whatever `T`.

```ts
export declare function err<E>(error: E): Err<E>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(1) |
| `@throws` | never |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
err('empty') // { ok: false, error: 'empty' }
```

### `mapResult`

A function.

Applies `map` to the value of a success; a failure is returned as it is, and `map` is not called.

```ts
export declare function mapResult<T, E, U>(result: Result<T, E>, map: (value: T) => U): Result<U, E>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | identity-preserving |
| `@complexity` | O(1), plus one call of `map` on a success |
| `@throws` | what `map` throws, unchanged |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
mapResult(ok(2), (n) => n * 10) // { ok: true, value: 20 }
```

### `ok`

A function.

A success holding `value`. It is assignable to `Result<T, E>` whatever `E`.

```ts
export declare function ok<T>(value: T): Ok<T>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(1) |
| `@throws` | never |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
ok(42) // { ok: true, value: 42 }
```

### `unwrapOr`

A function.

The value of a success, or `fallback` for a failure. `fallback` is returned as it is, never called.

```ts
export declare function unwrapOr<T, E, F>(result: Result<T, E>, fallback: F): T | F;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(1) |
| `@throws` | never |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
unwrapOr(err('empty'), 0) // 0
```

## `@yaltaan/core/string`

### `HiddenCharacter`

A type.

A character `findHidden` reports.

```ts
export interface HiddenCharacter {
    /** Where it starts in the text, in code units. */
    readonly index: number;
    readonly codePoint: number;
    readonly kind: HiddenKind;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `HiddenKind`

A type.

Why `findHidden` reports a character: it reorders the text around it (`bidi`), it is not drawn (`invisible`), or it is a control character other than whitespace (`control`).

```ts
export type HiddenKind = 'bidi' | 'invisible' | 'control';
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `JsonIssue`

A type.

Why a JSON text could not be read. Lengths count UTF-16 code units.

```ts
export type JsonIssue = {
    readonly code: 'json.syntax';
    readonly path: readonly [];
} | {
    readonly code: 'json.too_long';
    readonly path: readonly [];
    readonly params: {
        readonly length: number;
        readonly maximum: number;
    };
};
```

| Contract | Value |
|---|---|
| `@since` | 1.0 |
| `@stable` | yes |

### `TruncateOptions`

A type.

The bounds of `truncate`, at least one, and the text that marks a cut: `'…'` by default.

```ts
export type TruncateOptions = {
    readonly maxGraphemes: number;
    readonly maxLength?: number;
    readonly omission?: string;
} | {
    readonly maxGraphemes?: number;
    readonly maxLength: number;
    readonly omission?: string;
};
```

| Contract | Value |
|---|---|
| `@since` | 0.1 |
| `@stable` | yes |

### `UrlPathIssue`

A type.

A missing path, the first segment that cannot keep its place or spelling, or a path over the raw length limit.

```ts
export type UrlPathIssue = {
    readonly code: 'url.empty_path';
    readonly path: readonly [];
} | {
    readonly code: 'url.invalid_segment';
    readonly path: readonly [number];
} | {
    readonly code: 'url.too_long';
    readonly path: readonly [];
    readonly params: {
        readonly maximum: number;
    };
};
```

| Contract | Value |
|---|---|
| `@since` | 1.0 |
| `@stable` | yes |

### `findHidden`

A function.

Gives one at a time, in order, the characters of `text` a reader cannot see or that reorder what is seen: the bidirectional controls of Trojan Source attacks (`bidi`, Unicode Bidi_Control), the other default-ignorable characters (`invisible`: zero-width characters, joiners, soft hyphen, variation selectors, tags, U+FEFF…), and control characters other than whitespace (`control`). Lazy: the text is searched as the characters are asked for, and none is kept; an array of them all, `[...findHidden(text)]`, takes some 56 bytes for each. An emoji sequence holds a zero-width joiner and a variation selector, a Persian word a zero-width non-joiner: the caller filters on `codePoint` what it accepts. Not reported: a character drawn blank that is not default-ignorable (U+2800, U+FFF9–U+FFFB), whitespace, line separators included (`normalizeWhitespace`), and lone surrogates (`isWellFormed`).

```ts
export declare function findHidden(text: string): IteratorObject<HiddenCharacter, undefined>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(n) (n = length of the text read, up to the last character asked for; the engine first puts in one piece, once and whole, a text that was made by joining others) |
| `@throws` | TypeError when `text` is not a string |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
[...findHidden('a\u202Eb')] // [{ index: 1, codePoint: 0x202e, kind: 'bidi' }]
```

### `graphemeLength`

A function.

Counts the graphemes of `text`, the characters a reader sees: an emoji sequence, a flag, a letter and its accents are one each, CR LF is one.

```ts
export declare function graphemeLength(text: string): number;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(n) (n = length of the text) |
| `@throws` | TypeError when `text` is not a string |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
graphemeLength('noe\u0308l') // 4
```

### `normalizeWhitespace`

A function.

Replaces every run of whitespace (Unicode White_Space, line breaks included) by one space, and removes the space at each end.

```ts
export declare function normalizeWhitespace(text: string): string;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(n) (n = length of the text) |
| `@throws` | TypeError when `text` is not a string |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
normalizeWhitespace('  Jean \t\n Dupont ') // 'Jean Dupont'
```

### `parseJson`

A function.

Check the length first (at most 1,000,000 UTF-16 code units by default), then read exactly as JSON.parse does. The last duplicate key wins and numbers can round or overflow. Validate the value before using it.

```ts
export declare function parseJson(text: string, { maxLength }?: {
    readonly maxLength?: number;
}): Result<unknown, JsonIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(n) (n = length of the text, with one native JSON parse within the limit) |
| `@throws` | TypeError when `text` is not a string |
| `@throws` | RangeError when `maxLength` is not a non-negative safe integer |
| `@since` | 1.0 |
| `@stable` | yes |

**Example**

```ts
parseJson('[') // { ok: false, error: { code: 'json.syntax', path: [] } }
```

### `slugify`

A function.

Turns `text` into a slug of ASCII letters and digits separated by `-`: compatibility forms decomposed (NFKD), lower case, marks removed, each Latin letter of a living language that is left spelt in ASCII (æ ae, ß ss, þ th, ŋ n, ə e, ɓ b, ɛ e, ɔ o: 68 letters, listed in the guide), and every other run of characters one `-`, none at either end. The signs of a glottal stop or a click separate, as an apostrophe does, and so does a letter of phonetics or of old manuscripts. A text that leaves no ASCII letter or digit gives `''`; NFKD turns some symbols into ASCII (™ gives tm).

```ts
export declare function slugify(text: string): string;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(n) (n = length of the text) |
| `@throws` | TypeError when `text` is not a string |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
slugify('Crème brûlée : 2 œufs') // 'creme-brulee-2-oeufs'
```

### `truncate`

A function.

Returns `text` when it holds within the bounds, otherwise its longest prefix of whole graphemes that holds within them followed by `omission`: never half an emoji, a flag or a letter and its accents. `maxGraphemes` counts graphemes, `maxLength` code units, the unit of `String.length` and of a storage limit; the omission counts in both, on its own: one that starts with a mark, a joiner or half of a flag joins the last grapheme kept, as it would anywhere it is appended, and the result then has fewer graphemes than counted. No half of a surrogate pair is left before an omission that starts with the other half.

```ts
export declare function truncate(text: string, options: TruncateOptions): string;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(m + o) (m = code units up to the first grapheme past a bound, at most the length of the text, o = length of `omission`) |
| `@throws` | TypeError when `text` or `omission` is not a string, a bound is not a number, or no bound is given |
| `@throws` | RangeError when a bound is neither a non-negative integer nor Infinity, or the omission does not hold within the bounds |
| `@since` | 0.1 |
| `@stable` | yes |

**Example**

```ts
truncate('Crème brûlée', { maxGraphemes: 8 }) // 'Crème b…'
```

### `urlPath`

A function.

Build an absolute path for an HTTP(S) URL from one or more raw segments, at most 8,192 UTF-16 code units including one slash per segment. Refuse missing, non-string, empty, dot, double-dot and ill-formed segments. Split the resulting pathname at slashes before decoding each segment once. A server or proxy that decodes `%2F` before splitting or normalizing the path can still change the destination.

```ts
export declare function urlPath(segments: readonly string[]): Result<string, UrlPathIssue>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(n) (n = total length of the segments read including slashes) |
| `@throws` | TypeError when `segments` is not an array or its length is not a non-negative safe integer |
| `@since` | 1.0 |
| `@stable` | yes |

**Example**

```ts
urlPath(['groups', 'a/b']) // { ok: true, value: '/groups/a%2Fb' }
```
