import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

import fc from 'fast-check';

import { outcomeOfPromise, TestClock, turn } from './clock.ts';

type Step =
  | { readonly does: 'set'; readonly ms: number; readonly then: number | undefined }
  | { readonly does: 'clear'; readonly place: number }
  | { readonly does: 'tick'; readonly ms: number };

// From 1: Node waits a millisecond for none, and a browser does not.
const ms = fc.integer({ min: 1, max: 20 });
const program = fc.array(
  fc.oneof(
    fc.record({ does: fc.constant('set' as const), ms, then: fc.option(ms, { nil: undefined }) }),
    fc.record({ does: fc.constant('clear' as const), place: fc.nat(8) }),
    fc.record({ does: fc.constant('tick' as const), ms }),
  ),
  { maxLength: 14 },
);

/** What runs, in its order, with the time that `Date.now` gives then: read from the globals, as a library does. */
function runs(steps: readonly Step[], tick: (ms: number) => void): readonly string[] {
  const log: string[] = [];
  const ids: unknown[] = [];
  const start = Date.now();
  const set = (name: string, wait: number, then: number | undefined): void => {
    const run = (): void => {
      log.push(`${name} at ${Date.now() - start}`);
      if (then !== undefined) {
        set(`${name}, then`, then, undefined);
      }
    };
    ids.push(setTimeout(run, wait));
  };
  for (const [index, step] of steps.entries()) {
    if (step.does === 'set') {
      set(String(index), step.ms, step.then);
    } else if (step.does === 'clear') {
      clearTimeout(ids[step.place] as number | undefined);
    } else {
      tick(step.ms);
    }
  }
  return log;
}

test('a TestClock runs the timers that the mocked ones of Node run, at the same times, in the same order', async () => {
  const { setTimeout: before } = globalThis;
  await fc.assert(
    fc.asyncProperty(program, async (steps) => {
      const clock = new TestClock();
      const ours = await clock.asGlobal(() => runs(steps, (wait) => clock.tick(wait)));
      mock.timers.enable({ apis: ['setTimeout', 'Date'] });
      try {
        // A millisecond at a time: those of Node read the time of the end while they run the timers before it.
        const tick = (wait: number): void => Array.from({ length: wait }).forEach(() => mock.timers.tick(1));
        assert.deepEqual(ours, runs(steps, tick));
      } finally {
        mock.timers.reset();
      }
    }),
    { numRuns: 500 },
  );
  assert.equal(globalThis.setTimeout, before);
});

test('a TestClock put in the place of the platform tells its time to performance.now, then gives it back', async () => {
  const { now } = globalThis.performance;
  const own = Object.getOwnPropertyDescriptor(globalThis.performance, 'now');
  const clock = new TestClock();
  clock.tick(5);
  const failed = clock.asGlobal(() => {
    assert.deepEqual([globalThis.performance.now(), clock.performance.now()], [5, 5]);
    throw new Error('failed');
  });
  await assert.rejects(failed, { message: 'failed' });
  assert.equal(globalThis.performance.now, now);
  assert.deepEqual(Object.getOwnPropertyDescriptor(globalThis.performance, 'now'), own);
});

test('advance lets what settles be told between two timers, tick does not', async () => {
  for (const [moves, expected] of [
    ['advance', ['first', 'told', 'second']],
    ['tick', ['first', 'second', 'told']],
  ] as const) {
    const clock = new TestClock();
    const log: string[] = [];
    clock.setTimeout(() => {
      log.push('first');
      void Promise.resolve().then(() => log.push('told'));
    }, 5);
    clock.setTimeout(() => log.push('second'), 5);
    assert.equal(clock.waiting, 2);
    await clock[moves](5);
    await turn();
    assert.deepEqual([log, clock.waiting, clock.now()], [expected, 0, 5]);
  }
});

test('outcomeOfPromise says what became of a promise, once it has been told', async () => {
  const error = new Error('failed');
  const [answered, failed] = [outcomeOfPromise(Promise.resolve(1)), outcomeOfPromise(Promise.reject(error))];
  assert.deepEqual(answered(), { state: 'pending' });
  await turn();
  assert.deepEqual(
    [answered(), failed()],
    [
      { state: 'answered', value: 1 },
      { state: 'failed', error },
    ],
  );
});

test('a TestClock that reuses its numbers gives those of the timers that have run or were cleared', () => {
  const clock = new TestClock({ reuses: true });
  const nothing = (): void => {};
  assert.deepEqual([clock.setTimeout(nothing, 1), clock.setTimeout(nothing, 2)], [1, 2]);
  clock.tick(1);
  assert.deepEqual([clock.setTimeout(nothing, 1), clock.setTimeout(nothing, 1)], [1, 3]);
  clock.clearTimeout(3);
  assert.deepEqual([clock.setTimeout(nothing, 1), clock.waiting], [3, 3]);
  const other = new TestClock();
  other.clearTimeout(other.setTimeout(nothing));
  assert.equal(other.setTimeout(nothing), 2);
});
