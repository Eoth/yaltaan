// Waiting for what answers later, ARCHITECTURE.md §7.6 and ADR 0072: a delay, a time limit, attempts, a limit of
// concurrency, the latest of several calls, one call for all those that ask the same thing.
//
// One rule holds for all of them. A caller waits for the first of the events that may end its wait, and hears no other:
// the answer of its task, its failure, a time limit, a later call, its `signal`. An abort acts at once, whatever runs
// then, and rejects with the reason of the signal; a signal aborted already starts nothing. A task is given a signal of
// its own, aborted if its callers stop waiting before it has answered, with the reason they were given. Once a wait has
// ended, it holds no listener and no timer, and what its task says later is heard by nobody.
//
// A task may give a value, a promise or anything that `await` reads; what it throws is a failure like another one.
//
// Differences from es-toolkit 1.53.2, each checked on generated inputs by the judge of the tests:
//   - delay: an abort rejects with the reason of the signal; es-toolkit rejects with an error of its own
//   - withTimeout: an abort rejects at once with the reason of the signal; es-toolkit lifts the time limit
//   - withTimeout: the time starts with the call, and an answer due as it ends is late; es-toolkit starts it once the
//     task has given its promise
//   - retry: an abort rejects at once with the reason of the signal; es-toolkit waits for the attempt and for the delay
//     that run, then rejects with the last failure
import { checkCount, checkFunction } from '../collection/check.ts';
import { checkDelay, type DelayOptions } from './clock.ts';
import type { CallOptions } from './signal.ts';
import { follow, run, wait, type TaskContext, type Wait } from './wait.ts';

export type { Clock, DelayOptions } from './clock.ts';
export { debounce, throttle, type Rated, type RateOptions } from './rate.ts';
export type { CallOptions } from './signal.ts';
export type { TaskContext } from './wait.ts';

/** Waits for what `length` says, which is the code of the caller for `retry`: it may abort the signal. */
function sleep(name: string, length: () => number, { signal, clock = globalThis }: DelayOptions): Promise<void> {
  return wait(signal, (caller) => {
    const ms = length();
    checkDelay(name, ms);
    if (caller.open) {
      const timer = clock.setTimeout(() => caller.settle(false, undefined), ms);
      caller.release = () => clock.clearTimeout(timer);
    }
  });
}

/**
 * Resolves in `ms` milliseconds, or rejects as soon as `signal` is aborted.
 * @pure
 * @sharing none
 * @complexity O(1)
 * @throws RangeError (a rejection) when `ms` is not a number from 0 to 2³¹ − 1, the longest wait of a timer
 * @throws TypeError (a rejection) when `signal` is not an `AbortSignal`
 * @throws the reason of `signal` (a rejection), once it is aborted
 * @since 0.1
 * @experimental
 * @example await delay(300, { signal });
 */
export function delay(ms: number, options: DelayOptions = {}): Promise<void> {
  return sleep('ms', () => ms, options);
}

/**
 * What `task` answers, unless `ms` milliseconds pass before it has: the call then rejects with a `TimeoutError`, as
 * `AbortSignal.timeout` does, and the signal of the task is aborted with it. The time covers what the task waits for: a
 * response whose body is read after the call is not cut.
 * @pure
 * @sharing none
 * @complexity O(1)
 * @throws RangeError (a rejection) when `ms` is not a number from 0 to 2³¹ − 1, the longest wait of a timer
 * @throws TypeError (a rejection) when `task` is not a function or `signal` is not an `AbortSignal`
 * @throws DOMException (a rejection) named `TimeoutError`, once the time has passed
 * @throws what `task` throws or rejects with, unchanged (a rejection), or the reason of `signal`, once it is aborted
 * @since 0.1
 * @experimental
 * @example await withTimeout(({ signal }) => fetch(url, { signal }).then((response) => response.json()), 5000);
 */
export function withTimeout<T>(
  task: (context: TaskContext) => T,
  ms: number,
  { signal, clock = globalThis }: DelayOptions = {},
): Promise<Awaited<T>> {
  return wait(signal, (caller) => {
    checkFunction('task', task);
    checkDelay('ms', ms);
    const late = (): void => caller.stop(new DOMException(`no answer in ${ms} ms`, 'TimeoutError'));
    const timer = clock.setTimeout(late, ms);
    caller.release = () => clock.clearTimeout(timer);
    void run(caller, task);
  });
}

/**
 * What an attempt is given.
 * @since 0.1
 * @experimental
 */
export interface AttemptContext extends TaskContext {
  /** Which attempt it is, from 1. */
  readonly attempt: number;
}

/**
 * An attempt that failed.
 * @since 0.1
 * @experimental
 */
export interface FailedAttempt {
  /** Which attempt it was, from 1. */
  readonly attempt: number;
  /** What it threw or rejected with. */
  readonly error: unknown;
}

/**
 * How many attempts, when, and what stops them.
 * @since 0.1
 * @experimental
 */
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

/**
 * What `task` answers, called again after each failure, `attempts` times at most. Rejects with the last failure.
 * @pure
 * @sharing none
 * @complexity O(a) (a = attempts made), and O(1) memory
 * @throws TypeError (a rejection) when `task`, `backoff` or `retryIf` is not a function or `signal` is not an
 *   `AbortSignal`
 * @throws RangeError (a rejection) when `attempts` is not a whole number from 1, or what `backoff` gives is no wait
 * @throws the last failure of `task`, or what `backoff` or `retryIf` throws, unchanged (a rejection)
 * @throws the reason of `signal` (a rejection), once it is aborted
 * @since 0.1
 * @experimental
 * @example await retry(load, { attempts: 4, backoff: ({ attempt }) => 250 * 2 ** attempt });
 */
export async function retry<T>(task: (context: AttemptContext) => T, options: RetryOptions): Promise<Awaited<T>> {
  const { attempts, backoff = () => 0, retryIf = () => true, signal } = options;
  checkFunction('task', task);
  checkCount('attempts', attempts, 1);
  checkFunction('backoff', backoff);
  checkFunction('retryIf', retryIf);
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await wait<Awaited<T>>(signal, (caller) => {
        void run(caller, (context) => task({ signal: context.signal, attempt }));
      });
    } catch (error) {
      if (attempt === attempts) {
        throw error;
      }
      signal?.throwIfAborted();
      if (!retryIf({ attempt, error })) {
        throw error;
      }
      await sleep('backoff', () => backoff({ attempt, error }), options);
    }
  }
}

/**
 * Calls a task as soon as fewer run than the limit, the calls that wait in their order.
 * @since 0.1
 * @experimental
 */
export type Limiter = <T>(task: (context: TaskContext) => T, options?: CallOptions) => Promise<Awaited<T>>;

/** A call that waits for its turn, between the one before it and the one after it. */
interface Place {
  before: Place;
  after: Place;
  readonly start: () => void;
}

/** A place alone, tied to no other one: a call that never ends would hold those after it. */
function placeOf(start: () => void): Place {
  const place = { start } as Place;
  place.before = place;
  place.after = place;
  return place;
}

function leave(place: Place): void {
  place.before.after = place.after;
  place.after.before = place.before;
  place.before = place;
  place.after = place;
}

/**
 * A function that runs the tasks it is given, `concurrency` of them at a time at most, the others in their order as
 * soon as one has answered. A call aborted while it waits never runs, and gives its place up; one aborted while it runs
 * rejects at once, and its task counts among those that run until it has answered.
 * @pure
 * @sharing none
 * @complexity O(1) to build, and to call whatever the number of calls that wait
 * @throws RangeError when `concurrency` is not a whole number from 1
 * @since 0.1
 * @experimental
 * @example const limit = createLimiter(4); await Promise.all(urls.map((url) => limit(() => fetch(url))));
 */
export function createLimiter(concurrency: number): Limiter {
  checkCount('concurrency', concurrency, 1);
  let free = concurrency;
  // The two ends of the line, one place that nobody waits in: a circle, so that no place is without a neighbour.
  const line = placeOf(() => (free += 1));
  const next = (): void => {
    const place = line.after;
    leave(place);
    place.start();
  };
  return (task, { signal } = {}) =>
    wait(signal, (caller) => {
      checkFunction('task', task);
      const start = (): void => void run(caller, task).then(next);
      if (free > 0) {
        free -= 1;
        start();
        return;
      }
      const place = placeOf(start);
      place.before = line.before;
      place.after = line;
      line.before.after = place;
      line.before = place;
      caller.release = () => leave(place);
    });
}

/**
 * `task`, each call of which stops the one before if it still waits: this one rejects with an `AbortError`, and its
 * signal is aborted. Results come in the order of the calls, and none of a call once a later one is made.
 * @pure
 * @sharing none
 * @complexity O(1)
 * @throws TypeError when `task` is not a function
 * @since 0.1
 * @experimental
 * @example const search = latest((text: string, { signal }) => fetch(`/search?q=${text}`, { signal }));
 */
export function latest<T, I = void>(
  task: (input: I, context: TaskContext) => T,
): (input: I, options?: CallOptions) => Promise<Awaited<T>> {
  checkFunction('task', task);
  let last: Wait | undefined;
  return (input, { signal } = {}) =>
    wait(signal, (caller) => {
      const before = last;
      last = caller;
      caller.release = () => {
        if (last === caller) {
          last = undefined;
        }
      };
      before?.stop(new DOMException('a later call was made', 'AbortError'));
      // The code that heard of it may have called again.
      if (caller.open) {
        void run(caller, (context) => task(input, context));
      }
    });
}

/** A task that runs, and those who wait for it. */
interface Shared {
  readonly callers: Set<Wait>;
  readonly controller: AbortController;
}

/**
 * `task`, run once for all the calls of one key made until it has answered: each gets its answer, the same value, or
 * its failure. The task is given the input of the first of them. A caller that stops waiting leaves the others to
 * theirs; the signal of the task is aborted when the last one has left, and the next call then runs it again. Nothing
 * is kept once it has answered.
 * @pure
 * @sharing none
 * @complexity O(1), and the time `key` takes
 * @throws TypeError when `task` or `key` is not a function
 * @since 0.1
 * @experimental
 * @example const loadUser = dedupe((id: string, { signal }) => fetch(`/users/${id}`, { signal }), (id) => id);
 */
export function dedupe<T, I = void>(
  task: (input: I, context: TaskContext) => T,
  key: (input: I) => unknown,
): (input: I, options?: CallOptions) => Promise<Awaited<T>> {
  checkFunction('task', task);
  checkFunction('key', key);
  const running = new Map<unknown, Shared>();
  return (input, { signal } = {}) =>
    wait(signal, (caller) => {
      const name = key(input);
      // The code of the key may have aborted the signal.
      if (!caller.open) {
        return;
      }
      const joined = running.get(name);
      const { callers, controller } = joined ?? { callers: new Set(), controller: new AbortController() };
      callers.add(caller);
      caller.release = (stopped) => {
        callers.delete(caller);
        if (stopped !== undefined && callers.size === 0) {
          running.delete(name);
          controller.abort(stopped.reason);
        }
      };
      if (joined === undefined) {
        running.set(name, { callers, controller });
        void follow(
          () => task(input, { signal: controller.signal }),
          (failed, value) => {
            // With nobody left, the key is free since then, or another task runs under it.
            if (callers.size > 0) {
              running.delete(name);
              callers.forEach((each) => each.settle(failed, value));
            }
          },
        );
      }
    });
}
