// The signal of a call wins from the moment it is aborted, whatever code aborts it and whatever this code does next:
// every function of the module is given options, a clock, tasks and keys that abort the signal at the nth thing that
// happens, then go on, throw or say no; and a listener that was there before theirs, which hears the abort first, calls
// them back or keeps the event for itself.
//
// The clock gives the number of a timer that is over to the next one, and others set timers by it all the time: one
// that is cleared by mistake never runs, which is seen.
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { test } from 'node:test';

import { assertCovers, fc, outcomeOfPromise, TestClock, turn, type Outcome } from '@yaltaan/testing';

import {
  createLimiter,
  debounce,
  dedupe,
  delay,
  latest,
  retry,
  throttle,
  withTimeout,
  type DelayOptions,
  type Rated,
  type RetryOptions,
  type TaskContext,
} from './index.ts';

/** What a function is called with: which call it is, and whether the signal is its own. */
interface Input {
  readonly id: number;
  readonly key: number;
}
/** What the code of the caller does as it is called: `happens` says it, and may abort, throw, or give `false`. */
interface World {
  happens(event: string, id?: number): boolean;
  task(input: Input, context: TaskContext): unknown;
}
type Build = (world: World) => (input: Input, options: DelayOptions) => Promise<unknown> | undefined;

/** Three attempts at most, whose times and conditions are code of the caller. */
const retried = (world: World, input: Input, options: DelayOptions): Promise<unknown> => {
  const own: RetryOptions = {
    attempts: 3,
    retryIf: () => world.happens('retryIf', input.id),
    backoff: () => (world.happens('backoff', input.id), 1),
    get signal() {
      return options.signal;
    },
    get clock() {
      return options.clock;
    },
  };
  return retry((context) => world.task(input, context), own);
};

/** A function that runs less often is made once, by the options of its first call: its signal is the one of all. */
const rate =
  (functionOf: typeof debounce): Build =>
  (world) => {
    let rated: Rated<[Input]> | undefined;
    return (input, options) => {
      rated ??= functionOf((each: Input) => void world.happens('task', each.id), 3, withEdges(options, input.key > 0));
      rated(input);
      if (input.id % 3 === 2) {
        rated.flush();
      }
      return undefined;
    };
  };
const withEdges = (options: DelayOptions, leading: boolean) => ({
  leading,
  get signal() {
    return options.signal;
  },
  get clock() {
    return options.clock;
  },
});

const builds: Record<string, Build> = {
  createLimiter: (world) => {
    const limited = createLimiter(1);
    return (input, options) => limited((context) => world.task(input, context), options);
  },
  debounce: rate(debounce),
  dedupe: (world) => dedupe(world.task, ({ id, key }: Input) => (world.happens('key', id), key)),
  delay: () => (_, options) => delay(2, options),
  latest: (world) => latest(world.task),
  retry: (world) => (input, options) => retried(world, input, options),
  throttle: rate(throttle),
  withTimeout: (world) => (input, options) =>
    withTimeout((context) => world.task(input, context), 1 + input.key * 4, options),
};
const RATES = new Set(['debounce', 'throttle']);

const drawn = fc.record({
  name: fc.constantFrom(...Object.keys(builds)),
  calls: fc.array(fc.record({ key: fc.nat(1), signalled: fc.constantFrom(true, true, false), after: fc.nat(2) }), {
    minLength: 2,
    maxLength: 6,
  }),
  ways: fc.array(fc.constantFrom('value', 'throws', 'resolves', 'resolves', 'rejects', 'rejects'), {
    minLength: 3,
    maxLength: 3,
  }),
  at: fc.integer({ min: 1, max: 14 }),
  /** What the code that aborts does next. */
  next: fc.constantFrom('goes on', 'throws', 'says no'),
  /** What the listener that was there first does. */
  first: fc.constantFrom('nothing', 'calls', 'calls with the signal', 'keeps the event'),
});

test('a signal aborted by any code that is called wins, whatever this code does next, and nothing starts', async () => {
  const runs = 6000;
  const met = new Map<string, number>();
  const meet = (shown: string): void => void met.set(shown, (met.get(shown) ?? 0) + 1);
  await fc.assert(
    fc.asyncProperty(fc.noBias(drawn), async ({ name, calls, ways, at, next, first }) => {
      const clock = new TestClock({ reuses: true });
      const controller = new AbortController();
      const { signal } = controller;
      const isRate = RATES.has(name);
      const outcomes: { readonly signalled: boolean; outcome: () => Outcome }[] = [];
      /** The timers set for the calls that have the signal, by their number. */
      const own = new Set<unknown>();
      const wrong: string[] = [];
      /** The calls that are to end by the reason: their own accessor aborted the signal. */
      const due: number[] = [];
      let [events, starts, waiting, others, ran] = [0, 0, 0, 0, 0];
      const other = (): void => {
        others += 1;
        clock.setTimeout(() => (ran += 1), 1);
      };
      const happens = (event: string, id?: number): boolean => {
        other();
        if (id !== undefined && signal.aborted && outcomes[id]!.signalled) {
          wrong.push(`${event} for the call ${id}, whose signal is aborted`);
        }
        events += 1;
        if (events !== at) {
          return true;
        }
        meet(`${name}: ${event}`);
        meet(next);
        meet(`first ${first}`);
        waiting = getEventListeners(signal, 'abort').length - 1;
        controller.abort('why');
        void turn().then(() => {
          if (first !== 'keeps the event' && own.size > 0) {
            wrong.push('a timer is left');
          }
        });
        other();
        // What a listener throws goes to the platform, and a timer is let go of without a word.
        if (next === 'throws' && event !== 'clear' && event !== 'told') {
          throw new Error('thrown');
        }
        return next !== 'says no';
      };
      const optionsOf = (signalled: boolean, id: number): DelayOptions => {
        const read = (event: string): void => {
          const before = events;
          happens(event);
          if (before < at && events >= at && signalled) {
            due.push(id);
          }
        };
        return {
          get signal() {
            read('signal');
            return signalled ? signal : undefined;
          },
          get clock() {
            read('clock');
            return {
              setTimeout: (run: () => void, ms: number): number => {
                if (signalled && signal.aborted) {
                  wrong.push('a timer is set, though the signal is aborted');
                }
                if (next === 'throws') {
                  happens('set');
                }
                const timer = clock.setTimeout(() => {
                  own.delete(timer);
                  run();
                }, ms);
                if (signalled) {
                  own.add(timer);
                }
                if (next !== 'throws') {
                  happens('set');
                }
                return timer;
              },
              clearTimeout: (timer: unknown): void => {
                own.delete(timer);
                clock.clearTimeout(timer);
                happens('clear');
              },
            };
          },
        };
      };
      const ask = (key: number, wanted: boolean): void => {
        const signalled = wanted || isRate;
        const id = outcomes.push({ signalled, outcome: () => ({ state: 'pending' }) }) - 1;
        const options = optionsOf(signalled, id);
        if (isRate) {
          try {
            void called({ id, key }, options);
          } catch (error) {
            assert.equal((error as Error).message, 'thrown');
          }
        } else {
          // Never an exception, whatever is thrown meanwhile.
          outcomes[id]!.outcome = outcomeOfPromise(called({ id, key }, options)!);
        }
      };
      signal.addEventListener('abort', (event) => {
        if (first === 'keeps the event') {
          event.stopImmediatePropagation();
        } else if (first !== 'nothing') {
          // The third call of a function that runs less often is a flush too.
          [0, 1, 0].forEach((key) => ask(key, first === 'calls with the signal'));
        }
      });
      const task = ({ id }: Input, context: TaskContext): unknown => {
        context.signal.addEventListener('abort', () => happens('told'));
        const way = ways[starts % ways.length]!;
        starts += 1;
        happens('task', id);
        if (way === 'throws') {
          throw way;
        }
        const answers = (resolve: (value: unknown) => void, reject: (error: unknown) => void): void => {
          try {
            happens('answer');
            (way === 'resolves' ? resolve : reject)(way);
          } catch (error) {
            reject(error);
          }
        };
        return way === 'value'
          ? way
          : new Promise((resolve, reject) => void clock.setTimeout(() => answers(resolve, reject), 2));
      };
      const called = builds[name]!({ happens, task });
      const goesBy = async (ms: number): Promise<void> => {
        for (let gone = 0; gone < ms; gone += 1) {
          try {
            await clock.advance(1);
          } catch (error) {
            // A function that runs less often lets what it runs throw to the timer.
            assert.ok(isRate && (error as Error).message === 'thrown');
          }
        }
      };
      for (const { key, signalled, after } of calls) {
        ask(key, signalled);
        other();
        await goesBy(after);
        await turn();
      }
      for (let left = 60; left > 0 && clock.waiting > 0; left -= 1) {
        await goesBy(1);
        await turn();
      }
      assert.deepEqual(wrong, []);
      assert.deepEqual([own.size, getEventListeners(signal, 'abort').length, clock.waiting], [0, 1, 0]);
      assert.equal(ran, others, 'a timer of others was cleared');
      if (isRate) {
        return;
      }
      const reasons = outcomes.map(({ signalled, outcome }) => {
        const said = outcome();
        assert.notEqual(said.state, 'pending');
        const isReason = said.state === 'failed' && said.error === 'why';
        assert.ok(signalled || !isReason, 'the reason of a signal that is not its own');
        return isReason;
      });
      if (next !== 'throws') {
        due.forEach((id) => assert.ok(reasons[id], `the call ${id}, whose accessor aborted`));
      }
      const ended = reasons.filter(Boolean).length;
      assert.ok(ended >= waiting, `${ended} calls ended by the reason, ${waiting} waited`);
    }),
    { numRuns: runs },
  );
  const shares = {
    'createLimiter: answer': 0.019,
    'createLimiter: signal': 0.033,
    'createLimiter: task': 0.03,
    'debounce: clear': 0.025,
    'debounce: clock': 0.0077,
    'debounce: set': 0.03,
    'debounce: signal': 0.0091,
    'debounce: task': 0.015,
    'dedupe: answer': 0.013,
    'dedupe: key': 0.028,
    'dedupe: signal': 0.031,
    'dedupe: task': 0.022,
    'delay: clear': 0.019,
    'delay: clock': 0.028,
    'delay: set': 0.025,
    'delay: signal': 0.03,
    'latest: answer': 0.017,
    'latest: signal': 0.03,
    'latest: task': 0.03,
    'latest: told': 0.01,
    'retry: answer': 0.01,
    'retry: backoff': 0.0078,
    'retry: clear': 0.0042,
    'retry: clock': 0.022,
    'retry: retryIf': 0.0096,
    'retry: set': 0.007,
    'retry: signal': 0.024,
    'retry: task': 0.026,
    'throttle: clear': 0.0092,
    'throttle: clock': 0.0088,
    'throttle: set': 0.026,
    'throttle: signal': 0.0091,
    'throttle: task': 0.022,
    'withTimeout: answer': 0.0063,
    'withTimeout: clear': 0.014,
    'withTimeout: clock': 0.023,
    'withTimeout: set': 0.02,
    'withTimeout: signal': 0.023,
    'withTimeout: task': 0.018,
    'withTimeout: told': 0.0044,
    'first calls': 0.19,
    'first calls with the signal': 0.19,
    'first keeps the event': 0.18,
    'first nothing': 0.19,
    'goes on': 0.25,
    'says no': 0.25,
    throws: 0.25,
  };
  assert.deepEqual([...met.keys()].sort(), Object.keys(shares).sort());
  for (const [shown, share] of Object.entries(shares)) {
    assertCovers(shown, runs, met.get(shown) ?? 0, share);
  }
});
