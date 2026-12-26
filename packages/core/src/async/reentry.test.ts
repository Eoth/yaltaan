// What `debounce` and `throttle` owe when the code they call calls them back: the function, but also the clock as it
// sets or clears a timer, before it does or after. Each may call, cancel, flush or abort, and is called again by what
// this does.
//
// Judged without a model of the windows, which would need to say where in the middle of a call each thing happens: by
// what must hold of the order of what is asked and of what runs, wherever that is.
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { test } from 'node:test';

import { assertCovers, fc, TestClock } from '@yaltaan/testing';

import { debounce, throttle } from './index.ts';

const ACTS = ['call', 'cancel', 'flush', 'abort'] as const;
type Act = (typeof ACTS)[number];
const PLACES = ['before set', 'after set', 'before clear', 'after clear', 'run'] as const;
type Place = (typeof PLACES)[number];

const act = fc.constantFrom<Act>('call', 'call', 'call', 'cancel', 'flush');
const drawn = fc.record({
  kind: fc.constantFrom('debounce' as const, 'throttle' as const),
  ms: fc.integer({ min: 1, max: 6 }),
  edges: fc.constantFrom(
    { leading: true, trailing: true },
    { leading: true, trailing: false },
    { leading: false, trailing: true },
  ),
  steps: fc.array(fc.record({ gap: fc.nat(7), act: fc.oneof({ weight: 12, arbitrary: act }, fc.constant('abort')) }), {
    minLength: 1,
    maxLength: 8,
  }),
  /** What each piece of code called back does, in the order in which they are called: mostly nothing. */
  inside: fc.array(fc.oneof({ weight: 3, arbitrary: fc.constant(undefined) }, act, fc.constant('abort' as const)), {
    maxLength: 12,
  }),
  throws: fc.boolean(),
});

test('called back by any code they call, they keep one timer, lose no call, and run none that was let go', () => {
  const runs = 20_000;
  const met = new Map<string, number>();
  fc.assert(
    fc.property(fc.noBias(drawn), ({ kind, ms, edges, steps, inside, throws }) => {
      const clock = new TestClock({ reuses: true });
      const controller = new AbortController();
      const { signal } = controller;
      const script = [...inside];
      const seen = new Set<string>();
      /** The calls, by their number, and when each was made. */
      const calls: number[] = [];
      /** The calls that may open a window: none was open, or it was being opened or let go of. */
      const opened: boolean[] = [];
      let between = 0;
      let isLeft = false;
      /** The first call that nothing has let go: `cancel` and the abort let go of those before them. */
      let kept = 0;
      let ran = -1;
      /** The time before which `throttle` runs nothing more, unless it is asked to. */
      let quiet = Number.NEGATIVE_INFINITY;
      /** What ran since, in a timer of the function. */
      let byTimer = false;
      let own = 0;
      let [set, others] = [0, 0];

      const guarded = (what: () => void): void => {
        try {
          what();
        } catch (error) {
          if ((error as Error).message !== 'thrown') {
            throw error;
          }
        }
      };
      const does = (asked: Act): void => {
        if (asked === 'call') {
          calls.push(clock.now());
          opened.push(own === 0 || between > 0 || isLeft);
          isLeft = false;
          rated(calls.length - 1);
          return;
        }
        if (asked !== 'flush') {
          kept = calls.length;
          isLeft = true;
        }
        // Asked for, or after a window that was ended: no longer held to the wait.
        quiet = Number.NEGATIVE_INFINITY;
        if (asked === 'abort') {
          controller.abort();
        } else {
          rated[asked]();
        }
      };
      const happens = (place: Place): void => {
        // Others set timers all the time, and take the numbers of those that are over.
        set += 1;
        clock.setTimeout(() => (others += 1), 1);
        const next = script.shift();
        if (next !== undefined) {
          seen.add(`${kind}: ${next}, ${place}`);
          const timed = byTimer;
          byTimer = false;
          // A timer that is set, by a clock that then throws, is one whose number nobody has been given.
          guarded(() => does(next as Act));
          byTimer = timed;
        }
      };
      const run = (call: number): void => {
        assert.ok(call >= kept, 'a call that was let go runs');
        assert.ok(!signal.aborted, 'a call runs once the signal is aborted');
        assert.equal(call, calls.length - 1, 'a call runs that is not the last one');
        assert.ok(call > ran, 'a call runs twice');
        assert.ok(edges.trailing || opened[call], 'a call runs that opens no window, without `trailing`');
        ran = call;
        if (kind === 'throttle') {
          assert.ok(clock.now() >= quiet, 'two runs are too close');
          quiet = clock.now() + ms;
        } else if (byTimer) {
          assert.ok(clock.now() >= calls[call]! + ms, 'a call runs before the calls have stopped');
        }
        happens('run');
        if (throws) {
          throw new Error('thrown');
        }
      };
      const rated = { debounce, throttle }[kind](run, ms, {
        ...edges,
        signal,
        clock: {
          setTimeout: (end: () => void, wait: number): number => {
            const opens = own === 0 || opened.at(-1) ? 1 : 0;
            between += opens;
            happens('before set');
            const timer = clock.setTimeout(() => {
              own -= 1;
              byTimer = true;
              guarded(end);
              byTimer = false;
            }, wait);
            own += 1;
            happens('after set');
            between -= opens;
            return timer;
          },
          clearTimeout: (timer: unknown): void => {
            between += 1;
            happens('before clear');
            const { waiting } = clock;
            clock.clearTimeout(timer);
            assert.equal(clock.waiting, waiting - 1, 'a timer that is over is cleared');
            own -= 1;
            happens('after clear');
            between -= 1;
          },
        },
      });
      const checked = (): void => {
        assert.ok(own <= 1, `${own} timers are set`);
        assert.equal(getEventListeners(signal, 'abort').length, own);
        assert.ok(own === 0 || calls.length > kept, 'a window is left once it is cancelled');
      };
      for (const { gap, act } of steps) {
        for (let gone = 0; gone < gap; gone += 1) {
          clock.tick(1);
          checked();
        }
        const free = own === 0 && !signal.aborted;
        const before = calls.length;
        guarded(() => does(act as Act));
        checked();
        if (free && act === 'call' && edges.leading && kept <= before) {
          assert.ok(ran >= before, 'a call that opens a window does not run');
        }
      }
      clock.tick(200);
      checked();
      assert.deepEqual([clock.waiting, others], [0, set]);
      if (edges.trailing && calls.length > kept && !signal.aborted) {
        assert.equal(ran, calls.length - 1, 'the last call never runs');
      }
      seen.forEach((what) => met.set(what, (met.get(what) ?? 0) + 1));
    }),
    { numRuns: runs },
  );
  for (const kind of ['debounce', 'throttle']) {
    for (const place of PLACES) {
      for (const what of ACTS) {
        const shown = `${kind}: ${what}, ${place}`;
        assertCovers(shown, runs, met.get(shown) ?? 0, 0.001);
      }
    }
  }
});
