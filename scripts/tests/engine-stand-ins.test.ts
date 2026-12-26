// The stand-ins of Node's modules that the tests run on in every engine, against the modules they stand for: the same
// answers on drawn values. The runner as a whole is judged by scripts/check-engines.ts, whose engine `node` compares it
// with Node's own on every test of the packages.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { getEventListeners } from 'node:events';
import { mock, test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { constructorsOf, drawnPair, fc, NATIVE_DATA } from '@yaltaan/testing';

import * as standIn from '../lib/engines/stand-ins/assert.ts';
import { getEventListeners as getStandIn } from '../lib/engines/stand-ins/events.ts';
import { offer } from '../lib/engines/stand-ins/needs.ts';
import { mock as standInMock } from '../lib/engines/stand-ins/runner.ts';

const values = fc.anything({
  maxDepth: 3,
  maxKeys: 4,
  withBigInt: true,
  withBoxedValues: true,
  withDate: true,
  withMap: true,
  withSet: true,
  withNullPrototype: true,
  withSparseArray: true,
  withTypedArray: true,
});
class Point {
  readonly x: unknown;
  constructor(x: unknown) {
    this.x = x;
  }
}
const mark = Symbol('mark');
/** What `value` is held in, or turned into: what two comparisons could read differently. */
const TURNS: readonly ((value: unknown) => unknown)[] = [
  (value) => value,
  (value) => ({ a: [value] }),
  (value) => new Map([[value, 1]]),
  (value) => new Map([[1, value]]),
  (value) => new Set([value, 1]),
  (value) => new Point(value),
  (value) => ({ [mark]: value }),
  (value) => Object.assign([1], { extra: value }),
  (value) => Object.assign(new Error('a'), { extra: value }),
  (value) => new Error('a', { cause: value }),
  (value) => new AggregateError([value], 'a'),
  (value) => (value === null || typeof value !== 'object' ? value : Object.defineProperty(value, 'b', { value: 1 })),
  (value) => {
    const looped: { value: unknown; self?: unknown } = { value };
    looped.self = looped;
    return looped;
  },
];
const natives = constructorsOf(globalThis);
const aside = fc.nat({ max: 1 });
const nativePairs = fc
  .constantFrom(...Object.entries(NATIVE_DATA).filter(([name]) => natives.has(name)))
  .chain(([, type]) =>
    fc.tuple(drawnPair(type), aside, aside).map(([[a, b], one, two]) => [type.build(a, one), type.build(b, two)]),
  );
const copied = values.map((value) => [value, structuredClone(value)]);
const pairs = fc
  .tuple(
    fc.oneof(fc.tuple(values, values), copied, nativePairs) as fc.Arbitrary<readonly [unknown, unknown]>,
    fc.constantFrom(...TURNS),
    fc.constantFrom(...TURNS),
    fc.boolean(),
  )
  .map(([[a, b], turn, other, alike]): readonly [unknown, unknown] => [turn(a), (alike ? turn : other)(b)]);

const outcomeOf = (run: () => unknown): unknown => {
  try {
    return run();
  } catch (error) {
    return (error as Error).name;
  }
};

// The stand-ins follow the line of Node that plays the engines: 22 tells two invalid dates apart.
const JUDGE = { skip: !isDeepStrictEqual(new Date(NaN), new Date(NaN)) && 'this line of Node compares otherwise' };

test('two values are deeply equal when Node says so', JUDGE, () => {
  let equal = 0;
  const law = fc.property(pairs, ([a, b]) => {
    const expected = outcomeOf(() => isDeepStrictEqual(a, b));
    assert.equal(
      outcomeOf(() => standIn.isDeepStrictEqual(a, b)),
      expected,
    );
    assert.equal(
      outcomeOf(() => standIn.isDeepStrictEqual(b, a)),
      outcomeOf(() => isDeepStrictEqual(b, a)),
    );
    equal += expected === true ? 1 : 0;
  });
  fc.assert(law, { numRuns: 20_000, seed: 1 });
  assert.ok(equal > 2000 && equal < 18_000, `${equal} pairs of 20,000 are equal`);
});

const ERRORS = [
  new TypeError('a'),
  new RangeError('b'),
  new Error('a'),
  Object.assign(new Error('a'), { code: undefined }),
  new Point(1),
  new Point(undefined),
  'a',
  undefined,
  null,
] as const;
const EXPECTED: readonly unknown[] = [
  undefined,
  'a message',
  TypeError,
  Error,
  Point,
  /a/,
  /TypeError: a/,
  { message: 'a' },
  { message: /b/, name: 'RangeError' },
  { x: 1 },
  { x: undefined },
  { message: 'a', code: undefined },
  { length: 1 },
  new Error('a'),
  (error: unknown) => error instanceof RangeError,
  () => 1,
];

test('an assertion holds, or fails, as the one of Node', JUDGE, async () => {
  const both = (name: 'equal' | 'notEqual' | 'deepEqual' | 'notDeepEqual', a: unknown, b: unknown): void =>
    assert.equal(
      outcomeOf(() => standIn[name](a, b)),
      outcomeOf(() => assert[name](a, b)),
    );
  fc.assert(
    fc.property(pairs, ([a, b]) => {
      for (const name of ['equal', 'notEqual', 'deepEqual', 'notDeepEqual'] as const) {
        both(name, a, b);
      }
      assert.equal(
        outcomeOf(() => standIn.ok(a)),
        outcomeOf(() => assert.ok(a)),
      );
    }),
    { numRuns: 1000, seed: 2 },
  );
  for (const [text, pattern] of [
    ['abc', /b/],
    ['abc', /d/],
    [1 as never, /1/],
  ] as const) {
    for (const name of ['match', 'doesNotMatch'] as const) {
      assert.equal(
        outcomeOf(() => standIn[name](text, pattern)),
        outcomeOf(() => assert[name](text, pattern)),
        `${name}(${text}, ${pattern})`,
      );
    }
  }
  // An error of the test that the assertion hands back is that very one; any other is told by its name.
  const told = (error: unknown): unknown => (ERRORS.includes(error as never) ? error : (error as Error).name);
  for (const expected of EXPECTED as readonly Error[]) {
    const throwers = ERRORS.map((error) => (): void => {
      throw error;
    });
    for (const run of [(): void => {}, ...throwers]) {
      const said = `${String(run)}, ${String(expected)}`;
      const [mine, theirs] = [standIn, assert].map(({ throws }) => {
        try {
          return throws(run, expected);
        } catch (error) {
          return told(error);
        }
      });
      assert.equal(mine, theirs, `throws, ${said}`);
      const [later, theirsLater] = [standIn, assert].map(({ rejects }) =>
        rejects(async () => run(), expected).catch(told),
      );
      assert.equal(await later, await theirsLater, `rejects, ${said}`);
    }
  }
  assert.throws(() => standIn.fail('said'), /said/);
  assert.throws(() => standIn.doesNotThrow(() => standIn.fail()), standIn.AssertionError);
});

test('the listeners of a target are those Node holds', () => {
  const step = fc.record({
    does: fc.constantFrom('add', 'remove', 'dispatch', 'abort'),
    listener: fc.nat({ max: 2 }),
    options: fc.constantFrom({}, { capture: true }, { once: true }, { signal: true }, { signal: true, once: true }),
  });
  let held = 0;
  const law = fc.property(fc.array(step, { maxLength: 12 }), (steps) => {
    const target = new EventTarget();
    const controller = new AbortController();
    // The first one stops the event, and the ones after it are not called.
    const listeners = [(event: Event) => event.stopImmediatePropagation(), () => {}, () => {}];
    for (const { does, listener, options } of steps) {
      const given = 'signal' in options ? { ...options, signal: controller.signal } : options;
      if (does === 'add') {
        target.addEventListener('abort', listeners[listener]!, given);
      } else if (does === 'remove') {
        target.removeEventListener('abort', listeners[listener]!, given);
      } else if (does === 'dispatch') {
        target.dispatchEvent(new Event('abort'));
      } else {
        controller.abort();
      }
      const expected = getEventListeners(target, 'abort').filter((each) =>
        listeners.includes(each as (event: Event) => void),
      );
      assert.deepEqual(getStandIn(target, 'abort'), expected);
      held = Math.max(held, expected.length);
    }
  });
  fc.assert(law, { numRuns: 2000, seed: 3 });
  assert.ok(held > 2);
});

test('timers moved by hand run when those of Node do, in the same order', () => {
  const steps = fc.array(
    fc.record({ does: fc.constantFrom('set', 'set', 'nest', 'clear', 'tick'), ms: fc.nat({ max: 5 }) }),
    { maxLength: 12 },
  );
  const played = (timers: unknown, program: readonly { does: string; ms: number }[]): readonly unknown[] => {
    const { enable, tick, reset } = timers as {
      enable(options: object): void;
      tick(ms: number): void;
      reset(): void;
    };
    const log: unknown[] = [];
    const ids: ReturnType<typeof setTimeout>[] = [];
    enable.call(timers, { apis: ['setTimeout'] });
    try {
      program.forEach(({ does, ms }, index) => {
        if (does === 'set') {
          ids.push(setTimeout((said: string) => log.push([index, said]), ms, 'said'));
        } else if (does === 'nest') {
          setTimeout(() => setTimeout(() => log.push([index, 'nested']), ms), ms);
        } else if (does === 'clear') {
          clearTimeout(ids[ms]);
        } else {
          tick.call(timers, ms);
          log.push('ticked');
        }
      });
    } finally {
      reset.call(timers);
    }
    return log;
  };
  const law = fc.property(steps, (program) => {
    assert.deepEqual(played(standInMock.timers, program), played(mock.timers, program));
  });
  fc.assert(law, { numRuns: 2000, seed: 4 });
});

test('a module gives what stands in for it, and stops the test that uses more', () => {
  const module = offer('node:os', { given: 1 }) as { given: number; more?: () => void };
  assert.equal(module.given, 1);
  assert.throws(() => module.more?.(), { name: 'Stopped', message: 'needs node:os' });
});

test('a skip for what the engine has or lacks is a failure when it is not so', () => {
  const reasons = ['no V8 here', 'process here', 'no document here', 'document here', 'no process.cpuUsage here'];
  const program = `
import { test } from ${JSON.stringify(new URL('../lib/engines/stand-ins/runner.ts', import.meta.url).href)};
for (const reason of ${JSON.stringify(reasons)}) {
  test(reason, { skip: reason }, () => {});
}
console.log(JSON.stringify((await playFile()).tests.map(({ outcome }) => outcome)));`;
  const { stdout, stderr } = spawnSync(process.execPath, ['--input-type=module', '-e', program], { encoding: 'utf8' });
  assert.equal(stdout.trim(), '["failed","skipped","skipped","failed","failed"]', stderr);
});

test('a watched getter goes on, and tells its readings as Node does', () => {
  for (const mocks of [mock, standInMock] as const) {
    class Row {
      held = 2;
      get double(): number {
        return this.held * 2;
      }
      set double(value: number) {
        this.held = value / 2;
      }
    }
    class Line extends Row {}
    const watched = mocks.getter(Line.prototype, 'double' as never) as unknown as ReturnType<typeof standInMock.getter>;
    const line = new Line();
    assert.equal(line.double, 4);
    line.double = 10;
    assert.equal(line.double, 10);
    assert.equal(new Row().double, 4);
    assert.deepEqual(
      watched.mock.calls.map((call) => [call.this, call.arguments, call.result]),
      [
        [line, [], 4],
        [line, [], 10],
      ],
    );
    assert.throws(() => mocks.getter(Line.prototype, 'held' as never));
  }
});

test('a method watched with another in its place gives what the other gives, as in Node', () => {
  for (const mocks of [mock, standInMock] as const) {
    const row = { held: 2, times: (by: number): number => by };
    const watched = mocks.method(row, 'times', function (this: unknown, by: number) {
      return (this as typeof row).held * by;
    }) as unknown as ReturnType<typeof standInMock.method>;
    assert.equal(row.times(5), 10);
    assert.deepEqual(
      watched.mock.calls.map((call) => [call.this, call.arguments, call.result]),
      [[row, [5], 10]],
    );
  }
});
