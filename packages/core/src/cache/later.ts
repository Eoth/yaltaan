// The answers of a function that gives them later: one task for the calls of a key made while it runs, an answer kept
// for a time, given for another time while the next one is asked for, and failures kept only if asked.
//
// A task is under its key until it has answered, until nobody waits for it any more, or until the key is invalidated:
// only the answer of a task still under its key is kept, as those who wait for it are told.
import { share, type Shared } from '../async/share.ts';
import type { CallOptions } from '../async/signal.ts';
import { start, wait, type TaskContext, type Wait } from '../async/wait.ts';
import { checkFunction } from '../collection/check.ts';
import { checkTime, createLru, type CacheClock, type Weighing } from './lru.ts';
import { itself, type Keyed, type Primitive } from './memo.ts';

/**
 * How many answers are kept, and for how long.
 * @since 0.1
 * @stable
 */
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

/**
 * A function that remembers what its task answered.
 * @since 0.1
 * @stable
 */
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

/** An answer that is kept. */
interface Answer<V> {
  readonly value: V;
  readonly weight: number | undefined;
  /** When to ask for the next one, if this one is still given then. */
  readonly staleAt: number;
}

/**
 * `task`, whose answers are kept, `max` of them at most, and given again without calling it. The calls of a key made
 * while the task runs for it share its answer, as those of `dedupe` do: a caller that stops waiting leaves the others
 * to it, and the signal of the task is aborted when the last one has left. A failure is given to those who wait, and is
 * not kept unless `failureTtl` is given. An answer begun before its key was invalidated, by `delete` or `clear`, is
 * never kept.
 * @pure
 * @sharing none
 * @complexity O(1) to build, and to call besides the time `key` takes, an answer that leaves the cache being counted
 *   with the call that put it there
 * @throws TypeError when `task` or `key` is not a function, or `maxWeight` is given and `weigh` is not one
 * @throws RangeError when `max` or `maxWeight` is not a whole number from 1, or a time is not a number, is negative, or
 *   is 0 where nothing would then be kept
 * @since 0.1
 * @stable
 * @example const loadUser = memoAsync((id: string, { signal }) => getUser(id, signal), { max: 500, ttl: 60_000 });
 */
export function memoAsync<T, I extends Primitive | void = void>(
  task: (input: I, context: TaskContext) => T,
  options: MemoAsyncOptions<NoInfer<I>, Awaited<T>> & { readonly key?: undefined },
): MemoizedAsync<I, I, Awaited<T>>;
export function memoAsync<T, I, K>(
  task: (input: I, context: TaskContext) => T,
  options: MemoAsyncOptions<K, Awaited<T>> & Keyed<I, K>,
): MemoizedAsync<I, K, Awaited<T>>;
export function memoAsync<I, V>(
  task: (input: I, context: TaskContext) => unknown,
  options: MemoAsyncOptions<unknown, V> & { readonly key?: Keyed<I, unknown>['key'] | undefined },
): MemoizedAsync<I, unknown, V> {
  const { max, maxWeight, weigh, ttl = Infinity, failureTtl, clock = globalThis, key = itself } = options;
  const { staleWhileRevalidate: stale = 0 } = options;
  checkFunction('task', task);
  checkFunction('key', key);
  if (weigh !== undefined) {
    checkFunction('weigh', weigh);
  }
  checkTime('staleWhileRevalidate', stale, 0);
  checkTime('ttl', stale > 0 ? options.ttl : ttl, 0);
  // The clock and `weigh` are code of the caller, which may call `delete` or abort a signal. They are asked first: the
  // caches read the time of the last look at the clock, and the weight written in the answer, so that nothing runs
  // between the look at what is held and what is done of it.
  let now = 0;
  const time = { performance: { now: () => now } };
  const look = (): void => {
    if (ttl !== Infinity || failureTtl !== undefined) {
      now = clock.performance.now();
    }
  };
  const weighing = { maxWeight, weigh: weigh && (({ weight }) => weight) } as Weighing<unknown, Answer<V>>;
  const answers = createLru<unknown, Answer<V>>({ max, ttl: ttl + stale, clock: time, ...weighing });
  if (failureTtl !== undefined) {
    checkTime('failureTtl', failureTtl, Number.MIN_VALUE);
  }
  const failures =
    failureTtl === undefined
      ? undefined
      : createLru<unknown, { readonly error: unknown }>({ max, ttl: failureTtl, clock: time });
  const running = new Map<unknown, Shared>();

  /** What `task` says, kept on its way to those who wait, unless its key was invalidated or left by all before. */
  const kept = async (input: I, name: unknown, context: TaskContext): Promise<unknown> => {
    const isCurrent = (): boolean => {
      // Asked now: a caller whose signal is aborted may not have heard it, when another listener keeps the event.
      running.get(name)?.callers.forEach((each) => each.goesOn());
      return running.get(name)?.controller.signal === context.signal;
    };
    let value: V;
    try {
      value = (await start(() => task(input, context))) as V;
    } catch (error) {
      if (failures !== undefined) {
        look();
        if (isCurrent()) {
          failures.set(name, { error });
        }
      }
      throw error;
    }
    if (isCurrent()) {
      const weight = weigh?.(value, name);
      look();
      if (isCurrent()) {
        answers.set(name, { value, weight, staleAt: now + ttl });
      }
    }
    return value;
  };
  const ask = (input: I, name: unknown, caller?: Wait): void =>
    share(running, name, (context) => kept(input, name, context), caller);
  const call = (input: I, options?: CallOptions): Promise<V> =>
    wait(options, (caller) => {
      const name = key(input);
      look();
      if (!caller.goesOn()) {
        return;
      }
      const answer = answers.get(name);
      if (answer !== undefined) {
        caller.settle(false, answer.value);
        if (now >= answer.staleAt && !failures?.has(name)) {
          ask(input, name);
        }
        return;
      }
      const failure = failures?.get(name);
      if (failure !== undefined) {
        caller.settle(true, failure.error);
      } else {
        ask(input, name, caller);
      }
    });

  /** Tells a task that is no longer current, unless somebody waits for it. */
  const stop = ({ callers, controller }: Shared): void => {
    if (callers.size === 0) {
      controller.abort(new DOMException('its answer was invalidated', 'AbortError'));
    }
  };
  return Object.assign(call, {
    delete: (name: unknown): void => {
      const shared = running.get(name);
      running.delete(name);
      answers.delete(name);
      failures?.delete(name);
      if (shared !== undefined) {
        stop(shared);
      }
    },
    clear: (): void => {
      const tasks = [...running.values()];
      running.clear();
      answers.clear();
      failures?.clear();
      tasks.forEach(stop);
    },
  });
}
