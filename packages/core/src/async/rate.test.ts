import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { test } from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

import { debounce as theirDebounce, throttle as theirThrottle } from 'es-toolkit';

import {
  assertCovers,
  assertType,
  CallbackError,
  createJudge,
  declareAdversarial,
  fc,
  TestClock,
  type Callback,
  type Equal,
} from '@yaltaan/testing';

import { debounce, throttle, type Rated } from './index.ts';

const SUBPATH = '@yaltaan/core/async';
const judge = createJudge(new URL('./rate.ts', import.meta.url), 'es-toolkit');

const listeners = (signal: AbortSignal): number => getEventListeners(signal, 'abort').length;

/** What is done `gap` milliseconds after what was done before. */
interface Step {
  readonly gap: number;
  readonly does: 'call' | 'cancel' | 'flush' | 'abort';
}
type Edges = { readonly leading: boolean; readonly trailing: boolean };
/** The time of a run, and the place among the calls of the one whose argument it was given. */
type Run = readonly [at: number, call: number];

const BOTH: Edges = { leading: true, trailing: true };
const edges = fc.constantFrom<Edges>(BOTH, { leading: true, trailing: false }, { leading: false, trailing: true });
const does = (...others: readonly Step['does'][]) =>
  fc.constantFrom<Step['does']>('call', 'call', 'call', 'call', 'call', 'call', 'call', 'call', ...others);
const stepsOf = (kinds: fc.Arbitrary<Step['does']>, most: number) =>
  fc.array(fc.record({ gap: fc.nat(7), does: kinds }), { maxLength: most });

/** When a function runs, and with which call, by numbers alone: `ends` is the time at which the window is over. */
function expected(kind: string, ms: number, { leading, trailing }: Edges, steps: readonly Step[]): readonly Run[] {
  const runs: Run[] = [];
  let [now, calls] = [0, 0];
  let ends = Number.NEGATIVE_INFINITY;
  let held: number | undefined;
  const until = (time: number): void => {
    while (held !== undefined && ends <= time) {
      runs.push([ends, held]);
      held = undefined;
      ends += kind === 'throttle' ? ms : 0;
    }
    now = time;
  };
  for (const { gap, does } of steps) {
    until(now + gap);
    if (does === 'call') {
      const opens = ends <= now;
      if (opens || kind === 'debounce') {
        ends = now + ms;
      }
      if (opens && leading) {
        runs.push([now, calls]);
      } else if (trailing) {
        held = calls;
      }
      calls += 1;
    } else if (does === 'flush') {
      if (held !== undefined) {
        runs.push([now, held]);
        ends = kind === 'throttle' ? now + ms : ends;
      }
      held = undefined;
    } else {
      held = undefined;
      ends = Number.NEGATIVE_INFINITY;
      if (does === 'abort') {
        return runs;
      }
    }
  }
  until(Number.POSITIVE_INFINITY);
  return runs;
}

/** Runs `steps` by `clock` on what `build` makes of a function, and gives its runs. */
function played(
  steps: readonly Step[],
  clock: TestClock,
  build: (fn: (call: number) => void) => Pick<Rated<[number]>, 'cancel' | 'flush'> & ((call: number) => void),
  after: (step: Step) => void = () => {},
): readonly Run[] {
  const runs: Run[] = [];
  const rated = build((call) => void runs.push([clock.now(), call]));
  let calls = 0;
  for (const step of steps) {
    clock.tick(step.gap);
    if (step.does === 'call') {
      rated(calls);
      calls += 1;
    } else if (step.does !== 'abort') {
      rated[step.does]();
    }
    after(step);
  }
  clock.tick(100);
  return runs;
}

const functions = { debounce, throttle };

test('debounce and throttle run when the numbers say, with the call they say, and leave nothing', async () => {
  const input = fc.record({
    kind: fc.constantFrom('debounce' as const, 'throttle' as const),
    ms: fc.nat(8),
    edges,
    steps: stepsOf(does('cancel', 'flush', 'flush', 'abort'), 12),
  });
  const met = { cancel: 0, flush: 0, abort: 0 };
  fc.assert(
    fc.property(input, ({ kind, ms, edges, steps }) => {
      const clock = new TestClock();
      const controller = new AbortController();
      const { signal } = controller;
      const build = (fn: (call: number) => void) => functions[kind](fn, ms, { ...edges, signal, clock });
      const runs = played(steps, clock, build, ({ does }) => {
        if (does === 'abort') {
          controller.abort();
        }
        // The signal is listened to while a window is open, by one listener and with one timer.
        assert.ok(clock.waiting <= 1);
        assert.equal(listeners(signal), clock.waiting);
        assert.ok(clock.waiting === 0 || (does !== 'cancel' && does !== 'abort'));
      });
      assert.deepEqual(runs, expected(kind, ms, edges, steps));
      assert.deepEqual([clock.waiting, listeners(signal)], [0, 0]);
      for (const what of ['cancel', 'flush', 'abort'] as const) {
        const without = steps.filter((step) => step.does !== what);
        met[what] += expected(kind, ms, edges, without).length === runs.length ? 0 : 1;
      }
    }),
    { numRuns: 3000 },
  );
  // Counted when it changes how many runs there are.
  for (const [what, share] of Object.entries({ cancel: 0.05, flush: 0.075, abort: 0.24 })) {
    assertCovers(what, 3000, met[what as keyof typeof met], share);
  }
});

test('two functions that share a clock, which gives the number of a timer that is over to the next, run apart', () => {
  const one = fc.record({
    kind: fc.constantFrom('debounce' as const, 'throttle' as const),
    ms: fc.integer({ min: 1, max: 8 }),
    edges,
  });
  const step = fc.record({ who: fc.nat(1), gap: fc.nat(4), does: does('cancel', 'cancel', 'cancel', 'flush') });
  let met = 0;
  fc.assert(
    fc.property(fc.tuple(one, one), fc.array(step, { size: 'max', maxLength: 16 }), (both, steps) => {
      const clock = new TestClock({ reuses: true });
      const runs: [Run[], Run[]] = [[], []];
      const rated = both.map(({ kind, ms, edges }, who) =>
        functions[kind]((call: number) => runs[who]!.push([clock.now(), call]), ms, { ...edges, clock }),
      );
      const own: [Step[], Step[]] = [[], []];
      const calls = [0, 0];
      const last: [at: number, at: number] = [0, 0];
      let twice = false;
      for (const { who, gap, does } of steps) {
        clock.tick(gap);
        twice ||= does === 'cancel' && own[who]!.at(-1)?.does === 'cancel' && clock.waiting > 0;
        own[who]!.push({ gap: clock.now() - last[who]!, does });
        last[who] = clock.now();
        if (does === 'call') {
          rated[who]!(calls[who]!);
          calls[who]! += 1;
        } else if (does !== 'abort') {
          rated[who]![does]();
        }
      }
      clock.tick(100);
      both.forEach(({ kind, ms, edges }, who) => assert.deepEqual(runs[who], expected(kind, ms, edges, own[who]!)));
      assert.equal(clock.waiting, 0);
      met += twice ? 1 : 0;
    }),
    { numRuns: 1000 },
  );
  assertCovers('one cancelled twice, a timer of the other set', 1000, met, 0.09);
});

test('throttle: runs are ms apart, in the order of the calls, and each call is run, or a later one, ms after', () => {
  const input = fc.record({ ms: fc.integer({ min: 1, max: 8 }), leading: fc.boolean(), steps: stepsOf(does(), 14) });
  fc.assert(
    fc.property(input, ({ ms, leading, steps }) => {
      const clock = new TestClock();
      const made: number[] = [];
      const runs = played(
        steps,
        clock,
        (fn) => throttle(fn, ms, { leading, clock }),
        () => made.push(clock.now()),
      );
      runs.slice(1).forEach(([at, call], index) => {
        assert.ok(at - runs[index]![0] >= ms && call > runs[index]![1]);
      });
      for (const [call, at] of made.entries()) {
        assert.ok(
          runs.some((run) => run[1] >= call && run[0] <= at + ms),
          `the call ${call}`,
        );
      }
    }),
    { numRuns: 1000 },
  );
});

/** The runs under a clock that is the platform's: es-toolkit takes no other. */
const byTheirClock = (
  steps: readonly Step[],
  build: (fn: (call: number) => void, signal: AbortSignal) => ReturnType<typeof theirDebounce<(call: number) => void>>,
): Promise<readonly Run[]> => {
  const clock = new TestClock();
  const controller = new AbortController();
  const stop = ({ does }: Step): void => void (does === 'abort' && controller.abort());
  return clock.asGlobal(() => played(steps, clock, (fn) => build(fn, controller.signal), stop));
};
const theirEdges = ({ leading, trailing }: Edges): ('leading' | 'trailing')[] => [
  ...(leading ? ['leading' as const] : []),
  ...(trailing ? ['trailing' as const] : []),
];

interface Input {
  readonly ms: number;
  readonly edges: Edges;
  readonly steps: readonly Step[];
}
const inputOf = (often: fc.Arbitrary<Edges>): fc.Arbitrary<Input> =>
  fc.record({
    ms: fc.integer({ min: 1, max: 8 }),
    edges: fc.oneof(
      { weight: 12, arbitrary: often },
      { weight: 1, arbitrary: fc.constant({ leading: false, trailing: false }) },
    ),
    steps: stepsOf(does('cancel', 'flush', 'abort'), 7),
  });
/** The place of the first `does`, or past the last step. */
const stepOf = (steps: readonly Step[], does: Step['does']): number =>
  steps.some((step) => step.does === does) ? steps.findIndex((step) => step.does === does) : steps.length;
const neither = {
  text: 'with neither `leading` nor `trailing`, a `TypeError`; es-toolkit never runs the function',
  applies: ({ edges }: Input) => !edges.leading && !edges.trailing,
};
const flushes = {
  text:
    '`flush` runs what the end of the window would, nothing when `trailing` is false; es-toolkit runs the last call ' +
    'all the same',
  applies: ({ edges, steps }: Input) => !edges.trailing && steps.some((step) => step.does === 'flush'),
};

judge.compareLater('debounce', {
  input: inputOf(edges),
  ours: ({ ms, edges, steps }) => byTheirClock(steps, (fn, signal) => debounce(fn, ms, { ...edges, signal }) as never),
  theirs: ({ ms, edges, steps }) =>
    byTheirClock(steps, (fn, signal) => theirDebounce(fn, ms, { edges: theirEdges(edges), signal })),
  differences: [neither, flushes],
});

judge.compareLater('throttle', {
  // Those without `trailing`, where no call waits, are the ones to compare.
  input: inputOf(fc.oneof(edges, fc.constant({ leading: true, trailing: false }))),
  ours: ({ ms, edges, steps }) => byTheirClock(steps, (fn, signal) => throttle(fn, ms, { ...edges, signal }) as never),
  theirs: ({ ms, edges, steps }) =>
    byTheirClock(steps, (fn, signal) => theirThrottle(fn, ms, { edges: theirEdges(edges), signal }) as never),
  differences: [
    neither,
    flushes,
    {
      text: 'nothing runs once the signal is aborted; es-toolkit runs a call that finds the window over',
      applies: ({ edges, steps }) =>
        !edges.trailing && steps.findLastIndex((step) => step.does === 'call') > stepOf(steps, 'abort'),
    },
    {
      text:
        'a call that waits runs at the end of the window; es-toolkit runs it `ms` milliseconds after the last call, ' +
        'or leaves it for a later one that finds the window over',
      applies: ({ edges, steps }) => edges.trailing && steps.filter((step) => step.does === 'call').length > 1,
    },
  ],
});

test('the function may call again, stop everything or throw: the window is what it is to be before it runs', () => {
  for (const functionOf of [debounce, throttle]) {
    const clock = new TestClock();
    const log: Run[] = [];
    let calls = 0;
    const again = functionOf(
      (call: number) => {
        log.push([clock.now(), call]);
        if (calls < 3) {
          again((calls += 1));
        }
      },
      10,
      { ...BOTH, clock },
    );
    again(0);
    clock.tick(100);
    assert.deepEqual(
      log,
      functionOf === debounce
        ? [
            [0, 0],
            [10, 1],
            // The window is over as this one is run: the call it makes opens another one, and runs as it opens.
            [10, 2],
            [20, 3],
          ]
        : [
            [0, 0],
            [10, 1],
            [20, 2],
            [30, 3],
          ],
    );

    const stopping: Rated<[]> = functionOf((): void => stopping.cancel(), 10, { ...BOTH, clock });
    stopping();
    assert.equal(clock.waiting, 0);

    const error = new Error('thrown');
    let runs = 0;
    const throws = functionOf(
      () => {
        runs += 1;
        throw error;
      },
      10,
      { ...BOTH, clock },
    );
    assert.throws(() => throws(), error);
    throws();
    assert.throws(() => clock.tick(10), error);
    assert.deepEqual([runs, clock.waiting], [2, functionOf === debounce ? 0 : 1]);
    clock.tick(10);
    assert.throws(() => throws(), error);
  }
});

test('a signal aborted already lets nothing run, and one that outlives the function holds no listener of it', () => {
  const clock = new TestClock();
  for (const functionOf of [debounce, throttle]) {
    const never = functionOf(() => assert.fail('run'), 5, { ...BOTH, clock, signal: AbortSignal.abort() });
    never();
    never.flush();
    assert.equal(clock.waiting, 0);
  }
});

test('an abort event that comes from no abort lets go of no call, and the abort after it is still heard', () => {
  const clock = new TestClock();
  for (const functionOf of [debounce, throttle]) {
    const controller = new AbortController();
    const ran: string[] = [];
    const fn = functionOf((text: string) => ran.push(text), 5, { clock, signal: controller.signal, leading: false });
    fn('kept');
    controller.signal.dispatchEvent(new Event('abort'));
    clock.tick(5);
    assert.deepEqual(ran, ['kept']);
    fn('let go');
    controller.signal.dispatchEvent(new Event('abort'));
    controller.abort();
    clock.tick(10);
    assert.deepEqual(ran, ['kept']);
    assert.equal(clock.waiting, 0);
  }
});

test('without trailing, a call in a window is held neither to run nor in memory', async () => {
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  const clock = new TestClock();
  for (const functionOf of [debounce, throttle]) {
    let ran = 0;
    const fn = functionOf((_given: object) => (ran += 1), 5, { clock, leading: true, trailing: false });
    const refs = Array.from({ length: 3 }, () => {
      const given = {};
      fn(given);
      return new WeakRef(given);
    });
    await new Promise((resolve) => setImmediate(resolve));
    collect();
    assert.deepEqual(
      refs.map((ref) => ref.deref()),
      [undefined, undefined, undefined],
    );
    fn.flush();
    clock.tick(5);
    assert.equal(ran, 1);
  }
});

test('the clock is the one of the platform by default, an argument that is not what is asked is refused', async () => {
  const clock = new TestClock();
  const runs = await clock.asGlobal(() => {
    const log: string[] = [];
    const [late, early] = [
      debounce((what: string) => log.push(what), 5),
      throttle((what: string) => log.push(what), 5),
    ];
    late('last');
    early('first');
    clock.tick(5);
    return log;
  });
  assert.deepEqual(runs, ['first', 'last']);
  for (const functionOf of [debounce, throttle]) {
    const fn = (): void => {};
    assert.throws(() => functionOf(1 as never, 1), { name: 'TypeError', message: 'fn: not a function' });
    for (const ms of [-1, Number.NaN, 2 ** 31, '1'] as number[]) {
      assert.throws(() => functionOf(fn, ms), { name: 'RangeError', message: `ms: ${ms}` });
    }
    assert.throws(() => functionOf(fn, 1, { signal: {} as never }), { message: 'signal: not an AbortSignal' });
    assert.throws(() => functionOf(fn, 1, { leading: false, trailing: false }), TypeError);
  }
});

test('the types: the arguments are those of the function, and nothing is given back', () => {
  const rated = debounce((id: string, count?: number) => `${id}${count}`, 5, { clock: new TestClock() });
  assertType<Equal<typeof rated, Rated<[id: string, count?: number | undefined]>>>();
  assertType<Equal<ReturnType<typeof rated>, void>>();
  const check = (): void => {
    // @ts-expect-error -- an identifier is asked for
    rated();
    // @ts-expect-error -- it is a string
    rated(1);
  };
  assert.equal(typeof check, 'function');
});

for (const [name, functionOf] of Object.entries(functions)) {
  // Held in an array, so that what it is does not count: the value reaches the function as it is.
  const reaches = (value: unknown): void => {
    const clock = new TestClock();
    const given: unknown[] = [];
    const call = functionOf((each: unknown) => given.push(each), 5, { ...BOTH, clock });
    call(value);
    call([value]);
    call(value);
    clock.tick(5);
    assert.ok(given.length === 2 && given.every((each) => Object.is(each, value)));
  };
  declareAdversarial(SUBPATH, name, {
    boundary: reaches,
    structures: reaches,
    hostile: reaches,
    unicode: reaches,
    callbacks: (callback: Callback) => {
      const clock = new TestClock();
      const items = [1, 2, 3];
      const call = functionOf(callback as (...args: unknown[]) => unknown, 5, { ...BOTH, clock });
      for (const step of [() => call(1, 0, items), () => call(2, 1, items), () => clock.tick(5), () => clock.tick(5)]) {
        try {
          step();
        } catch (error) {
          assert.ok(error instanceof CallbackError || typeof error === 'string', String(error));
        }
      }
      assert.equal(clock.waiting, 0);
    },
    async: ({ signal }) => {
      const clock = new TestClock();
      const runs: number[] = [];
      const call = functionOf((each: number) => runs.push(each), 5, { ...BOTH, clock, signal });
      call(0);
      call(1);
      clock.tick(20);
      assert.deepEqual(runs, signal.aborted ? [] : [0, 1]);
      assert.deepEqual([clock.waiting, listeners(signal)], [0, 0]);
    },
  });
}
