// The clock that the functions of the package wait by: the timers of the platform, or those of a test.
import type { CallOptions } from './signal.ts';

/**
 * What calls a function later: the timers of the platform, under their names and their rules. `globalThis` is one, and
 * the clock of every function that is given no other; so is any object with the two methods, whose time a test moves.
 * @since 0.1
 * @experimental
 */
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

/**
 * What stops a call that waits for a time, and what tells this time.
 * @since 0.1
 * @experimental
 */
export interface DelayOptions extends CallOptions {
  /** `globalThis` by default, whose timers are read at each call. */
  readonly clock?: Clock | undefined;
}

/** The longest wait of a timer, some 24.8 days: the platform keeps it on 32 bits, and calls at once past that. */
const LONGEST = 2_147_483_647;

export function checkDelay(name: string, ms: unknown): void {
  if (typeof ms !== 'number' || !(ms >= 0 && ms <= LONGEST)) {
    throw new RangeError(`${name}: ${String(ms)}`);
  }
}
