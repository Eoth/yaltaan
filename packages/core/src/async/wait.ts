// What the functions of the module share: one caller that waits, and the first event that ends its wait.
import { checkDelay, type DelayOptions } from './clock.ts';
import { checkSignal, type CallOptions, type Signal } from './signal.ts';

/**
 * What a task is given.
 * @since 0.1
 * @experimental
 */
export interface TaskContext {
  /** An `AbortSignal` for this call alone, aborted when it is stopped before the task has answered, with the reason. */
  readonly signal: Signal;
}

/**
 * The wait of one caller. The first event that ends it settles the promise of the caller; the next ones do nothing.
 *
 * Its signal, once aborted, is what ends it, whatever is said then: it is asked each time, since its listener may not
 * have been heard yet, or never will be, when another one was there first.
 */
export interface Wait {
  /** Whether the caller still waits: asked after any code that is not ours, before anything starts. */
  goesOn(): boolean;
  /** Ends the wait with an answer, or with a failure. */
  settle(failed?: boolean, value?: unknown): void;
  /** Ends the wait with a failure that comes from outside of what is waited for. */
  stop(reason: unknown): void;
  /**
   * Has `release` called as the wait ends, after those already held, with the reason if it is stopped; or now, if it
   * has ended. It lets go of what the caller holds, and tells what is waited for that nobody waits.
   */
  hold(release: Release): void;
}

type Release = (reason?: unknown) => void;

/**
 * The promise of a caller, whose wait `begin` starts, and that the `signal` of `options` stops. Aborted already, it
 * rejects the promise and nothing begins. What `begin` throws is a failure, as what an accessor of `options` does.
 */
export function wait<T>(options: CallOptions = {}, begin: (caller: Wait) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const { signal } = options;
    checkSignal(signal);
    let open = true;
    const held: Release[] = [];
    const end = (failed?: boolean, value?: unknown, reason?: unknown): void => {
      if (open) {
        open = false;
        signal?.removeEventListener('abort', goesOn);
        if (signal?.aborted) {
          failed = true;
          value = reason = signal.reason;
        }
        (failed ? reject : resolve)(value as T);
        held.forEach((release) => release(reason));
      }
    };
    const goesOn = (): boolean => {
      if (signal?.aborted) {
        end();
      }
      return open;
    };
    signal?.addEventListener('abort', goesOn);
    try {
      if (goesOn()) {
        begin({
          goesOn,
          settle: end,
          stop: (reason) => end(true, reason, reason),
          hold: (release) => {
            if (goesOn()) {
              held.push(release);
            } else {
              release();
            }
          },
        });
      }
    } catch (error) {
      end(true, error);
    }
  });
}

/** Has `clock` call `run` in `ms` milliseconds, unless `caller` stops waiting before, as the timer is set for one. */
export function waitUntil(
  caller: Wait,
  { clock = globalThis }: DelayOptions = {},
  name: string,
  ms: number,
  run: () => void = () => caller.settle(),
): void {
  checkDelay(name, ms);
  if (caller.goesOn()) {
    const timer = clock.setTimeout(run, ms);
    caller.hold(() => clock.clearTimeout(timer));
  }
}

/** Calls `task`, and gives what it answers. What it throws is given as a promise that is rejected at once. */
export function start(task: () => unknown): unknown {
  try {
    return task();
  } catch (error) {
    return Promise.reject(error);
  }
}

/** Calls `task` at once, then `settle` with what it answers, as `await` reads it, or with how it fails. */
export async function follow(task: () => unknown, settle: Wait['settle']): Promise<void> {
  let failed: boolean | undefined;
  let answer: unknown;
  try {
    answer = await start(task);
  } catch (error) {
    failed = true;
    answer = error;
  }
  settle(failed, answer);
}

/**
 * Has `caller`, if it still waits, wait for `task`: called at once, with a signal of its own, aborted when the wait is
 * stopped before the task has answered. Resolves once it has, whether the caller still waits or not.
 */
export function run(caller: Wait, task: (context: TaskContext) => unknown): Promise<void> | undefined {
  if (!caller.goesOn()) {
    return undefined;
  }
  const controller = new AbortController();
  caller.hold((reason) => {
    if (reason !== undefined) {
      controller.abort(reason);
    }
  });
  return follow(() => task({ signal: controller.signal }), caller.settle);
}
