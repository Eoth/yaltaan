// What the functions of the module share: one caller that waits, and the first event that ends its wait.
import { checkSignal, type Signal } from './signal.ts';

/**
 * What a task is given.
 * @since 0.1
 * @experimental
 */
export interface TaskContext {
  /** An `AbortSignal` for this call alone, aborted when it is stopped before the task has answered, with the reason. */
  readonly signal: Signal;
}

/** Why a wait ended before what it waited for. */
export interface Stopped {
  readonly reason: unknown;
}

/** The wait of one caller. The first call that ends it settles the promise of the caller; the next ones do nothing. */
export interface Wait {
  open: boolean;
  /** Ends the wait with an answer, or with a failure. */
  settle(failed: boolean, value: unknown): void;
  /** Ends the wait with a failure that comes from outside of what is waited for. */
  stop(reason: unknown): void;
  /** Called once, as the wait ends: lets go of what it holds, and tells what is waited for why nobody waits. */
  release: (stopped: Stopped | undefined) => void;
}

const nothing = (): void => {};

/**
 * The promise of a caller, whose wait `begin` starts, and that `signal` stops. Aborted already, `signal` rejects it and
 * nothing begins. What `begin` throws is a failure.
 */
export function wait<T>(signal: Signal | undefined, begin: (caller: Wait) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    checkSignal(signal);
    signal?.throwIfAborted();
    const end = (failed: boolean, value: unknown, stopped?: Stopped): void => {
      if (caller.open) {
        caller.open = false;
        signal?.removeEventListener('abort', abort);
        (failed ? reject : resolve)(value as T);
        caller.release(stopped);
      }
    };
    const abort = (): void => caller.stop(signal!.reason);
    const caller: Wait = {
      open: true,
      settle: (failed, value) => end(failed, value),
      stop: (reason) => end(true, reason, { reason }),
      release: nothing,
    };
    signal?.addEventListener('abort', abort);
    try {
      begin(caller);
    } catch (error) {
      caller.settle(true, error);
    }
  });
}

/**
 * Calls `task` at once, then `settle` with what it answers, as `await` reads it, or with how it fails; never before
 * `follow` has returned: what a task throws is told when a promise rejected at once would tell it.
 */
export async function follow(task: () => unknown, settle: Wait['settle']): Promise<void> {
  let answer: unknown;
  try {
    answer = task();
  } catch (error) {
    answer = Promise.reject(error);
  }
  try {
    answer = await answer;
  } catch (error) {
    settle(true, error);
    return;
  }
  settle(false, answer);
}

/**
 * Has `caller`, which still waits, wait for `task`: called at once, with a signal of its own, aborted when the wait is
 * stopped before the task has answered. Resolves once it has, whether the caller still waits or not.
 */
export function run(caller: Wait, task: (context: TaskContext) => unknown): Promise<void> {
  const controller = new AbortController();
  const { release } = caller;
  caller.release = (stopped) => {
    release(stopped);
    if (stopped !== undefined) {
      controller.abort(stopped.reason);
    }
  };
  return follow(() => task({ signal: controller.signal }), caller.settle);
}
