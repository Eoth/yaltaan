// How often a function runs, ARCHITECTURE.md §7.6 and ADR 0073: once the calls have stopped for a while, `debounce`, or
// once in a while however many the calls, `throttle`.
//
// One rule holds for both: a window opens at a call that finds none, and lasts `ms` milliseconds. `leading` runs the
// function as the window opens, with the arguments of this call; `trailing` as it ends, with those of the last call
// made since the last run, if there is one. They differ by two things:
//   - a call made in the window starts it again for `debounce`; for `throttle`, it does not
//   - a run at the end of a window opens another one for `throttle`, so that two runs are `ms` milliseconds apart at
//     least; for `debounce`, it does not
//
// Both give nothing back: a call may never run, and a promise of it would be one that is never settled, or one that
// rejects at each key typed. Who waits for an answer calls `latest` around a `delay`.
//
// Differences from es-toolkit 1.53.2, each checked on generated inputs by the judge of the tests:
//   - throttle: a call that waits runs at the end of the window; es-toolkit runs it `ms` milliseconds after the last
//     call, or leaves it for a later one that finds the window over
//   - throttle: nothing runs once the signal is aborted; es-toolkit runs a call that finds the window over
//   - debounce, throttle: `flush` runs what the end of the window would, nothing when `trailing` is false; es-toolkit
//     runs the last call all the same
//   - debounce, throttle: with neither `leading` nor `trailing`, a `TypeError`; es-toolkit never runs the function
import { checkFunction } from '../collection/check.ts';
import { checkDelay, type DelayOptions } from './clock.ts';
import { checkSignal } from './signal.ts';

/**
 * When a function runs, and what stops it.
 * @since 0.1
 * @experimental
 */
export interface RateOptions extends DelayOptions {
  /** Whether it runs as a window opens, with the call that opens it: `false` for `debounce`, `true` for `throttle`. */
  readonly leading?: boolean | undefined;
  /** Whether it runs as a window ends, with the last call made in it that has not run: `true` by default. */
  readonly trailing?: boolean | undefined;
}

/**
 * A function that runs less often than it is called.
 * @since 0.1
 * @experimental
 */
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

function rated<A extends readonly unknown[]>(
  fn: (...args: A) => unknown,
  ms: number,
  leading: boolean | undefined,
  { trailing = true, signal, clock = globalThis }: RateOptions,
  restarts: boolean,
): Rated<A> {
  checkFunction('fn', fn);
  checkDelay('ms', ms);
  checkSignal(signal);
  if (!leading && !trailing) {
    throw new TypeError('leading, trailing: one of the two is true');
  }
  /** The timer of the window that is open: once it has run, or is cleared, its number may be another's. */
  let timer: readonly [unknown] | undefined;
  let waiting: A | undefined;
  /** Whether what waits is to run: without `trailing`, a call in a window makes it longer and never does. */
  let runs: boolean;
  // What is called here, the clock included, may call us back: all is as it is to be before it is.
  const replace = (next?: readonly [unknown]): void => {
    const over = timer;
    timer = next;
    signal?.[next ? 'addEventListener' : 'removeEventListener']('abort', cancel);
    if (over) {
      clock.clearTimeout(over[0]);
    }
  };
  const cancel = (): void => {
    waiting = undefined;
    replace();
  };
  const start = (): void => {
    const next = clock.setTimeout(end, ms);
    if (waiting) {
      replace([next]);
    } else {
      // Let go of, or run, while the timer was set.
      clock.clearTimeout(next);
    }
    check();
  };
  const check = (): void => {
    if (signal?.aborted) {
      cancel();
    }
  };
  const run = (args: A): void => {
    if (waiting === args) {
      waiting = undefined;
      fn(...args);
    }
  };
  const flush = (): void => {
    check();
    const args = waiting;
    if (runs && args) {
      if (!restarts) {
        start();
      }
      run(args);
    }
  };
  const end = (): void => {
    timer = undefined;
    replace();
    flush();
  };
  const call = (...args: A): void => {
    const opens = !timer;
    waiting = args;
    runs = opens || trailing;
    check();
    if (waiting && (opens || restarts)) {
      start();
    }
    if (opens && leading) {
      run(args);
    } else if (!trailing) {
      waiting = undefined;
    }
  };
  return Object.assign(call, { cancel, flush });
}

/**
 * `fn`, run once `ms` milliseconds have passed without a call, with the arguments of the last one: the end of what
 * someone types, of a window resized. With `leading`, it runs at the first call too. Calls that never stop never run it
 * at the end: `throttle` bounds the wait. What `fn` throws goes to who called, or to the timer; what it gives is left.
 * @pure
 * @sharing none
 * @complexity O(1), and the time `fn` takes
 * @throws TypeError when `fn` is not a function, `signal` is not an `AbortSignal`, or neither edge is asked for
 * @throws RangeError when `ms` is not a number from 0 to 2³¹ − 1, the longest wait of a timer
 * @since 0.1
 * @experimental
 * @example const save = debounce((draft: Draft) => store(draft), 500);
 */
export function debounce<A extends readonly unknown[]>(
  fn: (...args: A) => unknown,
  ms: number,
  options: RateOptions = {},
): Rated<A> {
  return rated(fn, ms, options.leading, options, true);
}

/**
 * `fn`, run at the first call, then every `ms` milliseconds at most while calls go on, with the arguments of the last
 * one: a position while it scrolls, a progress. What `fn` throws goes to who called, or to the timer; what it gives is
 * left.
 * @pure
 * @sharing none
 * @complexity O(1), and the time `fn` takes
 * @throws TypeError when `fn` is not a function, `signal` is not an `AbortSignal`, or neither edge is asked for
 * @throws RangeError when `ms` is not a number from 0 to 2³¹ − 1, the longest wait of a timer
 * @since 0.1
 * @experimental
 * @example const follow = throttle(() => draw(scrollY), 100);
 */
export function throttle<A extends readonly unknown[]>(
  fn: (...args: A) => unknown,
  ms: number,
  options: RateOptions = {},
): Rated<A> {
  return rated(fn, ms, options.leading ?? true, options, false);
}
