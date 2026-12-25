// The functions of the module against those of es-toolkit, on tasks drawn: what each gives, and the times at which its
// tasks started and it answered, by one clock put in the place of the platform's, which ours read as well when they are
// given none. `createLimiter` is compared with a `Semaphore` whose place is taken before each task and given back
// after. Blind spots: `latest` and `dedupe` have no equivalent, their judge is the model of the laws; what an error
// says is not compared, nor its name where es-toolkit gives a class of its own.
import {
  delay as theirDelay,
  retry as theirRetry,
  Semaphore,
  TimeoutError,
  withTimeout as theirWithTimeout,
} from 'es-toolkit';

import { createJudge, fc, outcomeOfPromise, TestClock } from '@yaltaan/testing';

import { createLimiter, delay, retry, withTimeout } from './index.ts';

const judge = createJudge(new URL('./index.ts', import.meta.url), 'es-toolkit');

const task = fc.record({
  way: fc.constantFrom('value' as const, 'throws' as const, 'resolves' as const, 'rejects' as const),
  after: fc.nat(8),
});
type Drawn = typeof task extends fc.Arbitrary<infer T> ? T : never;
const at = fc.oneof(fc.constant(undefined), fc.integer({ min: -1, max: 12 }));

/** What a task gives, which throws at once only where it may: es-toolkit reads some tasks outside of a promise. */
function perform({ way, after }: Drawn, value: unknown): Promise<unknown> {
  if (way === 'throws') {
    throw value;
  }
  return new Promise((resolve, reject) => {
    if (way === 'value') {
      resolve(value);
    } else {
      setTimeout(() => (way === 'rejects' ? reject(value) : resolve(value)), after);
    }
  });
}

/** Runs `call` by a clock of its own; `log` is told the time of what happens, and what the promise gives in the end. */
async function timed(
  abortsAt: number | undefined,
  call: (log: (what: unknown) => void, signal: AbortSignal | undefined) => Promise<unknown>,
): Promise<readonly unknown[]> {
  const clock = new TestClock();
  return await clock.asGlobal(async () => {
    const log: unknown[] = [];
    const tell = (what: unknown): void => void log.push([clock.now(), what]);
    const controller = new AbortController();
    if (abortsAt === -1) {
      controller.abort('why');
    } else if (abortsAt !== undefined) {
      setTimeout(() => controller.abort('why'), abortsAt);
    }
    const promise = call(tell, abortsAt === undefined ? undefined : controller.signal);
    promise.then(tell, (error: unknown) => {
      const late = error instanceof TimeoutError || (error instanceof DOMException && error.name === 'TimeoutError');
      tell({ failed: late ? 'late' : error instanceof Error ? 'an error of its own' : error });
    });
    const outcome = outcomeOfPromise(promise);
    await clock.advance(200);
    return [...log, outcome().state];
  });
}

judge.compareLater('delay', {
  input: fc.record({ ms: fc.nat(8), at }),
  ours: ({ ms, at }) => timed(at, (_, signal) => delay(ms, { signal })),
  theirs: ({ ms, at }) => timed(at, (_, signal) => theirDelay(ms, signal && { signal })),
  differences: [
    {
      text: 'an abort rejects with the reason of the signal; es-toolkit rejects with an error of its own',
      applies: ({ ms, at }) => at !== undefined && at <= ms,
      expected: (_, { at }) => [[Math.max(0, at!), { failed: 'why' }], 'failed'],
    },
  ],
  numRuns: 400,
});

judge.compareLater('withTimeout', {
  input: fc.record({ ms: fc.nat(8), task, at }),
  ours: ({ ms, task, at }) => timed(at, (_, signal) => withTimeout(() => perform(task, 1), ms, { signal })),
  theirs: ({ ms, task, at }) =>
    timed(at, (_, signal) => theirWithTimeout(() => perform(task, 1), ms, signal && { signal })),
  differences: [
    {
      text: 'an abort rejects at once with the reason of the signal; es-toolkit lifts the time limit',
      applies: ({ ms, task, at }) => {
        const ends = task.way === 'value' || task.way === 'throws' ? -0.5 : Math.min(ms, task.after);
        return at !== undefined && at <= ends;
      },
      expected: (_, { at }) => [[Math.max(0, at!), { failed: 'why' }], 'failed'],
    },
    {
      text:
        'the time starts with the call, and an answer due as it ends is late; es-toolkit starts it once the task has ' +
        'given its promise',
      applies: ({ ms, task }) => (task.way === 'resolves' || task.way === 'rejects') && task.after === ms,
      expected: (_, { ms }) => [[ms, { failed: 'late' }], 'failed'],
    },
  ],
  numRuns: 600,
});

judge.compareLater('retry', {
  input: fc.record({
    tasks: fc.array(task, { minLength: 1, maxLength: 4 }),
    waits: fc.array(fc.nat(3), { minLength: 4, maxLength: 4 }),
    refused: fc.nat(5),
    at: fc.oneof(
      { weight: 2, arbitrary: fc.constant(undefined) },
      { weight: 1, arbitrary: fc.integer({ min: 0, max: 12 }) },
    ),
  }),
  ours: ({ tasks, waits, refused, at }) =>
    timed(at, (log, signal) =>
      retry(({ attempt }) => (log(attempt), perform(tasks[attempt - 1]!, -attempt)), {
        attempts: tasks.length,
        backoff: ({ attempt }) => waits[attempt - 1]!,
        retryIf: ({ attempt, error }) => attempt !== refused && error === -attempt,
        signal,
      }),
    ),
  theirs: ({ tasks, waits, refused, at }) => {
    let attempt = 0;
    return timed(at, (log, signal) =>
      theirRetry(
        async () => {
          attempt += 1;
          log(attempt);
          return await perform(tasks[attempt - 1]!, -attempt);
        },
        {
          retries: tasks.length - 1,
          delay: (failed) => waits[failed]!,
          shouldRetry: (_, failed) => failed + 1 !== refused,
          ...(signal && { signal }),
        },
      ),
    );
  },
  differences: [
    {
      text:
        'an abort rejects at once with the reason of the signal; es-toolkit waits for the attempt and for the delay ' +
        'that run, then rejects with the last failure',
      applies: ({ at }) => at !== undefined,
    },
  ],
  numRuns: 600,
});

judge.compareLater('createLimiter', {
  input: fc.record({
    tasks: fc.array(fc.record({ task, after: fc.nat(6) }), { maxLength: 7 }),
    limit: fc.integer({ min: 1, max: 4 }),
  }),
  ours: ({ tasks, limit }) => {
    const limited = createLimiter(limit);
    return calls(tasks, (run) => limited(run));
  },
  theirs: ({ tasks, limit }) => {
    const semaphore = new Semaphore(limit);
    return calls(tasks, async (run) => {
      await semaphore.acquire();
      try {
        return await run();
      } finally {
        semaphore.release();
      }
    });
  },
  numRuns: 600,
});

/** Calls `limited` for each task at its time, all those of one time together. */
function calls(
  tasks: readonly { readonly task: Drawn; readonly after: number }[],
  limited: (run: () => Promise<unknown>) => Promise<unknown>,
): Promise<readonly unknown[]> {
  return timed(undefined, async (log) => {
    const ended = tasks.map(
      ({ task, after }, index) =>
        new Promise<void>((resolve) => {
          setTimeout(() => {
            const run = (): Promise<unknown> => (log(`${index} starts`), perform(task, index));
            const told = (how: string): void => (log(`${index} ${how}`), resolve());
            limited(run).then(
              () => told('answers'),
              () => told('fails'),
            );
          }, after);
        }),
    );
    await Promise.all(ended);
    return tasks.length;
  });
}
