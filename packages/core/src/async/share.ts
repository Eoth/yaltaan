// One task for all those who ask for the same thing while it runs: `dedupe`, and `memoAsync` of `core/cache`.
import { follow, type TaskContext, type Wait } from './wait.ts';

/** A task that runs, and those who wait for it. */
export interface Shared {
  readonly callers: Set<Wait>;
  readonly controller: AbortController;
}

/**
 * Has `caller`, which still waits, wait for the task that runs under `name`, or for `task`, called now, when there is
 * none. Its signal is aborted when the last of its callers stops waiting. It is under its name until then, until it has
 * answered or until it is taken out of `running`: whoever asks afterwards runs another one. Without a `caller`, the
 * task runs for nobody.
 */
export function share(
  running: Map<unknown, Shared>,
  name: unknown,
  task: (context: TaskContext) => unknown,
  caller?: Wait,
): void {
  const joined = running.get(name);
  const shared: Shared = joined ?? { callers: new Set(), controller: new AbortController() };
  const { callers, controller } = shared;
  const free = (): void => {
    // Another task may run under the name, since this one was taken out.
    if (running.get(name) === shared) {
      running.delete(name);
    }
  };
  if (caller) {
    callers.add(caller);
    caller.hold((reason) => {
      callers.delete(caller);
      if (reason !== undefined && callers.size === 0) {
        free();
        controller.abort(reason);
      }
    });
  }
  if (!joined) {
    running.set(name, shared);
    void follow(
      () => task({ signal: controller.signal }),
      (failed, value) => {
        free();
        callers.forEach((each) => each.settle(failed, value));
      },
    );
  }
}
