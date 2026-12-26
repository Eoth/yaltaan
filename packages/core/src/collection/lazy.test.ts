import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  assertType,
  CallbackError,
  declareAdversarial,
  drawnIterator,
  fc,
  HostileError,
  outcomeOf,
  sourceOf,
  type Callback,
  type Equal,
} from '@yaltaan/testing';

import { chunks, windows, zip, type WindowsOptions, type ZipLongestOptions, type ZipOptions } from './index.ts';

const SUBPATH = '@yaltaan/core/collection';

/** A source that writes in `told` what is done to it: opened, asked, closed. */
function told<T>(name: string, items: readonly T[], log: string[], onClose?: () => void): Iterable<T> {
  return {
    [Symbol.iterator]() {
      log.push(`${name} opens`);
      let index = 0;
      return {
        next() {
          log.push(`${name} ${index}`);
          return index < items.length ? { done: false, value: items[index++]! } : { done: true, value: undefined };
        },
        return() {
          log.push(`${name} closes`);
          onClose?.();
          return { done: true, value: undefined };
        },
      };
    },
  };
}

const failing = (error: unknown): Iterable<never> => ({
  [Symbol.iterator]: () => ({
    next() {
      throw error;
    },
    return() {
      throw new Error('closed after it threw');
    },
  }),
});

test('chunks groups the elements, the last group shorter; windows slides by one', () => {
  assert.deepEqual([...chunks('abcde', 2)], [['a', 'b'], ['c', 'd'], ['e']]);
  assert.deepEqual([...chunks([1, 2], 5)], [[1, 2]]);
  assert.deepEqual([...chunks([], 5)], []);
  assert.deepEqual(
    [...windows([1, 2, 3, 4], 3)],
    [
      [1, 2, 3],
      [2, 3, 4],
    ],
  );
  assert.deepEqual([...windows([1, 2], 3)], []);
  assert.deepEqual([...windows([1, 2], 3, { undersized: 'only-full' })], []);
  assert.deepEqual([...windows([1, 2], 3, { undersized: 'allow-partial' })], [[1, 2]]);
  assert.deepEqual([...windows([1, 2], 2, { undersized: 'allow-partial' })], [[1, 2]]);
  assert.deepEqual([...windows([], 3, { undersized: 'allow-partial' })], []);
});

test('each group and each window is an array of its own', () => {
  for (const given of [chunks([1, 2, 3, 4], 2), windows([1, 2, 3], 2)]) {
    const [first, second] = [...given];
    first!.push(0);
    assert.equal(second!.length, 2);
  }
  const kept = windows([1, 2, 3], 2);
  const first = kept.next().value!;
  first[1] = 9;
  assert.deepEqual(kept.next().value, [2, 3]);
});

test('zip reads the sources side by side, to the end of the shortest, of the longest, or of all at once', () => {
  assert.deepEqual(
    [...zip([['a', 'b', 'c'], new Set([1, 2])])],
    [
      ['a', 1],
      ['b', 2],
    ],
  );
  assert.deepEqual([...zip([])], []);
  assert.deepEqual([...zip([[], [1]])], []);
  const sources = [[1], [2, 3], []] as const;
  assert.deepEqual(
    [...zip(sources, { mode: 'longest' })],
    [
      [1, 2, undefined],
      [undefined, 3, undefined],
    ],
  );
  assert.deepEqual(
    [...zip(sources, { mode: 'longest', padding: ['x', 'y'] })],
    [
      [1, 2, undefined],
      ['x', 3, undefined],
    ],
  );
  assert.deepEqual(
    [
      ...zip(
        [
          [1, 2],
          ['a', 'b'],
        ],
        { mode: 'strict' },
      ),
    ],
    [
      [1, 'a'],
      [2, 'b'],
    ],
  );
});

test('zip in strict mode throws where a source ends before another, whichever it is', () => {
  for (const sources of [
    [[1, 2], [1]],
    [[1], [1, 2]],
    [[1], [1], [1, 2]],
    [[], [1]],
  ]) {
    const rows = zip(sources, { mode: 'strict' });
    const read: unknown[] = [];
    assert.throws(
      () => {
        for (const row of rows) {
          read.push(row);
        }
      },
      { name: 'TypeError', message: 'iterables: not all of one length' },
    );
    assert.equal(read.length, Math.min(...sources.map((source) => source.length)));
  }
});

test('chunks, windows and zip are typed as the helpers of the language, which can take their place', () => {
  // What the platform gives of an array is typed as its helpers are.
  const native = [[1, 2]].values();
  const groups: ReturnType<typeof chunks<number>> = native;
  const runs: ReturnType<typeof windows<number>> = native;
  assert.equal(groups, runs);
  assert.deepEqual([...groups], [[1, 2]]);
});

test('zip types each position by its source, and what may be missing', () => {
  const pairs = zip([['a'], new Set([1])]);
  assertType<Equal<typeof pairs, IteratorObject<[string, number], undefined>>>();
  const longest = zip([['a'], [1], [true]], { mode: 'longest', padding: ['', null] });
  assertType<Equal<typeof longest, IteratorObject<[string, number | null, boolean | undefined], undefined>>>();
  const many = zip([[1], [2]] as number[][]);
  assertType<Equal<typeof many, IteratorObject<number[], undefined>>>();
  assert.deepEqual(
    [...pairs, ...longest, ...many],
    [
      ['a', 1],
      ['a', 1, true],
      [1, 2],
    ],
  );
});

test('zip types a row of sources, or a padding, of unknown length by all that may be in it', () => {
  const lists: number[][] = [[1], []];
  const texts: string[] = ['x'];
  const bare = zip(lists, { mode: 'longest' });
  assertType<Equal<typeof bare, IteratorObject<(number | undefined)[], undefined>>>();
  const filled = zip(lists, { mode: 'longest', padding: ['a', true] });
  assertType<Equal<typeof filled, IteratorObject<(number | string | boolean | undefined)[], undefined>>>();
  const pair = zip([[], [true]] as [number[], boolean[]], { mode: 'longest', padding: texts });
  assertType<
    Equal<typeof pair, IteratorObject<[number | string | undefined, boolean | string | undefined], undefined>>
  >();
  const rest = zip([[true], [1], []] as [boolean[], ...number[][]], { mode: 'longest', padding: ['a', 1n] });
  type Rest = [boolean | string, ...(number | string | bigint | undefined)[]];
  assertType<Equal<typeof rest, IteratorObject<Rest, undefined>>>();
  assert.deepEqual(
    [...bare, ...filled, ...pair, ...rest],
    [
      [1, undefined],
      [1, true],
      ['x', true],
      [true, 1, undefined],
    ],
  );
});

test('zip types the place of what is missing by a padding that may not be there', () => {
  const some = Math.random() < 2;
  const maybe = some ? undefined : (['x', 'y'] as [string, string]);
  const given = zip([[1], []] as [number[], number[]], { mode: 'longest', padding: maybe });
  assertType<
    Equal<typeof given, IteratorObject<[number | string | undefined, number | string | undefined], undefined>>
  >();
  const options: { readonly mode: 'longest'; readonly padding?: [string, string] } = { mode: 'longest' };
  const held = zip([[1], []] as [number[], number[]], options);
  assertType<Equal<typeof held, typeof given>>();
  // Of options that may be of several kinds, each says its own.
  const either: { mode: 'longest' } | { mode: 'longest'; padding: [string, string] } = some
    ? { mode: 'longest' }
    : { mode: 'longest', padding: ['x', 'y'] };
  const one = zip([[1], []] as [number[], number[]], either as typeof either | typeof options);
  assertType<Equal<typeof one, typeof given>>();
  const none = zip([[1], []] as [number[], number[]], { mode: 'longest', padding: undefined });
  assertType<Equal<typeof none, IteratorObject<[number | undefined, number | undefined], undefined>>>();
  assert.deepEqual([...given, ...held, ...one, ...none], Array(4).fill([1, undefined]));
});

test('a source is opened, asked and closed as for…of does it, whatever it answers', () => {
  function* native(source: Iterable<unknown>): Generator<unknown[]> {
    for (const item of source) {
      yield [item];
    }
  }
  const read = (rows: Iterable<unknown[]>, count: number): readonly unknown[] => {
    const given: unknown[] = [];
    try {
      for (const row of rows) {
        if (given.push(row) === count) {
          return outcomeOf(given, 'stopped');
        }
      }
      return outcomeOf(given, 'ended');
    } catch (error) {
      return outcomeOf(given, error);
    }
  };
  const ours = {
    chunks: (source: Iterable<unknown>) => chunks(source, 1),
    windows: (source: Iterable<unknown>) => windows(source, 1),
    zip: (source: Iterable<unknown>) => zip([source]),
    longest: (source: Iterable<unknown>) => zip([source], { mode: 'longest' }),
    strict: (source: Iterable<unknown>) => zip([source], { mode: 'strict' }),
    beside: (source: Iterable<unknown>) => zip([source, new Set([0, 1, 2, 3, 4, 5, 6])]),
  };
  fc.assert(
    fc.property(drawnIterator, fc.integer({ min: 1, max: 7 }), (drawn, count) => {
      const log: string[] = [];
      const expected = read(native(sourceOf(drawn, log)), count);
      for (const [name, call] of Object.entries(ours)) {
        const seen: string[] = [];
        const given = read(call(sourceOf(drawn, seen)), count);
        assert.deepEqual(seen, log, name);
        assert.deepEqual(
          given.map((row) => (Array.isArray(row) ? row.slice(0, 1) : row)),
          expected,
          name,
        );
      }
    }),
    { numRuns: 1000 },
  );
});

test('a source is opened at the first step, read as far as asked, and closed when the reader stops', () => {
  const log: string[] = [];
  const groups = chunks(told('a', [1, 2, 3, 4, 5], log), 2);
  assert.deepEqual(log, []);
  assert.deepEqual(groups.next(), { done: false, value: [1, 2] });
  assert.deepEqual(log.splice(0), ['a opens', 'a 0', 'a 1']);
  groups.return!(undefined);
  assert.deepEqual(log.splice(0), ['a closes']);

  for (const _ of windows(told('a', [1, 2, 3], log), 2)) {
    break;
  }
  assert.deepEqual(log.splice(0), ['a opens', 'a 0', 'a 1', 'a closes']);

  for (const _ of zip([told('a', [1], log), told('b', [2], log), told('c', [3], log)])) {
    break;
  }
  assert.deepEqual(log.splice(0), [
    'a opens',
    'b opens',
    'c opens',
    'a 0',
    'b 0',
    'c 0',
    'c closes',
    'b closes',
    'a closes',
  ]);
});

test('zip closes the sources left open, the last first, and none that has ended', () => {
  const log: string[] = [];
  assert.deepEqual([...zip([told('a', [1, 2], log), told('b', [1], log), told('c', [1, 2], log)])], [[1, 1, 1]]);
  assert.deepEqual(log.splice(0).slice(6), ['a 1', 'b 1', 'c closes', 'a closes']);
  const strict = { mode: 'strict' } as const;
  assert.throws(() => [...zip([told('a', [], log), told('b', [], log), told('c', [1], log)], strict)], TypeError);
  assert.deepEqual(log.splice(0).slice(3), ['a 0', 'b 0', 'c 0', 'c closes']);
  const longest = { mode: 'longest' } as const;
  assert.equal([...zip([told('a', [], log), told('b', [1], log)], longest)].length, 1);
  assert.deepEqual(log.splice(0).slice(2), ['a 0', 'b 0', 'b 1']);
});

test('what a source throws comes out unchanged, the others closed; what a close throws hides no failure', () => {
  const error = new Error('read');
  const log: string[] = [];
  const close = (): void => {
    throw new Error('close');
  };
  assert.throws(() => [...chunks(failing(error), 1)], error);
  assert.throws(() => [...windows(failing(error), 1)], error);
  assert.throws(() => [...zip([told('a', [1], log, close), failing(error), told('c', [1], log)])], error);
  assert.deepEqual(log, ['a opens', 'c opens', 'a 0', 'c closes', 'a closes']);
  // Without a failure before it, the first of what the closes throw comes out.
  const other = (): void => {
    throw error;
  };
  assert.throws(() => [...zip([[], told('b', [1], [], close), told('c', [1], [], other)])], error);
  // A source that does not open closes those that did.
  const shut = {
    [Symbol.iterator]() {
      throw error;
    },
  };
  assert.throws(() => zip([told('a', [1], log.splice(0) && log), shut as Iterable<unknown>]).next(), error);
  assert.deepEqual(log, ['a opens', 'a closes']);
});

test('zip names its argument when an iterator gives no object, where the engine would name what it has read', () => {
  const next = (): unknown => ({ value: 1 });
  for (const iterator of [1, { next: () => 1 }, { next, return: () => 1 }]) {
    const source = { [Symbol.iterator]: () => iterator } as unknown as Iterable<number>;
    const read = (): void => {
      for (const _ of zip([source])) {
        break;
      }
    };
    assert.throws(read, { name: 'TypeError', message: 'iterables: an iterator gives no object' });
  }
});

test('padding is read as far as there are sources, and only for the longest', () => {
  const log: string[] = [];
  const padding = told('p', [1, 2, 3], log) as unknown as readonly number[];
  assert.deepEqual([...zip([[], [5]], { mode: 'longest', padding })], [[1, 5]]);
  assert.deepEqual(log.splice(0), ['p opens', 'p 0', 'p 1', 'p closes']);
  assert.deepEqual([...zip([[5]], { mode: 'longest', padding })], [[5]]);
  assert.deepEqual(log.splice(0), ['p opens', 'p 0', 'p closes']);
  zip([], { mode: 'longest', padding });
  zip([[], [5]], { mode: 'shortest', padding } as unknown as ZipOptions);
  assert.deepEqual(log, []);
});

test('an argument that is not what is asked is refused at the call, by its name', () => {
  for (const size of ['1', undefined, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 1n] as number[]) {
    assert.throws(() => chunks([], size), { name: 'TypeError', message: 'size: not an integer' });
    assert.throws(() => windows([], size), { name: 'TypeError', message: 'size: not an integer' });
  }
  for (const size of [0, -0, -1, 2 ** 32]) {
    assert.throws(() => chunks([], size), { name: 'RangeError', message: `size: ${size}` });
    assert.throws(() => windows([], size), { name: 'RangeError', message: `size: ${size}` });
  }
  assert.deepEqual([...chunks([1], 2 ** 32 - 1)], [[1]]);
  for (const items of [undefined, null, 1, {}, { [Symbol.iterator]: 1 }] as unknown as Iterable<unknown>[]) {
    assert.throws(() => chunks(items, 1), { name: 'TypeError', message: 'items: not iterable' });
    assert.throws(() => windows(items, 1), { name: 'TypeError', message: 'items: not iterable' });
    const message = 'iterables: not an iterable object';
    assert.throws(() => zip(items as never), { name: 'TypeError', message });
    assert.throws(() => zip([[], items as never]), { name: 'TypeError', message });
  }
  for (const text of ['ab', undefined, null] as never[]) {
    assert.throws(() => zip(text), /^TypeError: iterables: not an iterable object$/);
    assert.throws(() => zip([text]), /^TypeError: iterables: not an iterable object$/);
  }
  assert.throws(() => zip([], { mode: 'longest', padding: 'ab' as never }), /^TypeError: padding: not an iterable/);
  assert.throws(() => zip([], { mode: 'all' as never }), /^TypeError: mode: not shortest, strict nor longest$/);
  const undersized = { undersized: 'none' } as unknown as WindowsOptions;
  assert.throws(() => windows([], 1, undersized), /^TypeError: undersized: neither only-full nor allow-partial$/);
});

const items = fc.array(fc.nat(9), { maxLength: 20 });
const size = fc.integer({ min: 1, max: 22 });

test('chunks: joined, the elements; every group full but the last, none empty', () => {
  fc.assert(
    fc.property(items, size, (list, by) => {
      const groups = [...chunks(new Set(list.entries()), by)];
      assert.deepEqual(groups.flat(), [...list.entries()]);
      assert.ok(groups.slice(0, -1).every((group) => group.length === by));
      assert.ok(groups.every((group) => group.length > 0));
    }),
  );
});

test('windows: the slice at each position, and the whole source when it is shorter than a window', () => {
  fc.assert(
    fc.property(items, size, (list, by) => {
      const slices = list.map((_, start) => list.slice(start, start + by)).filter((slice) => slice.length === by);
      assert.deepEqual(
        [...windows(new Set(list.entries()), by)].map((window) => window.map(([, item]) => item)),
        slices,
      );
      const partial = slices.length === 0 && list.length > 0 ? [list] : slices;
      assert.deepEqual([...windows(list, by, { undersized: 'allow-partial' })], partial);
    }),
  );
});

test('zip: the column of each source, cut or filled, in every mode', () => {
  const mode = fc.constantFrom('shortest', 'strict', 'longest');
  fc.assert(
    fc.property(fc.array(items, { minLength: 1, maxLength: 5 }), items, mode, (lists, padding, mode) => {
      const lengths = lists.map((list) => list.length);
      const [least, most] = [Math.min(...lengths), Math.max(...lengths)];
      const options = { mode, padding } as ZipLongestOptions<number[]>;
      if (mode === 'strict' && least !== most) {
        assert.throws(() => [...zip(lists, options)], TypeError);
        return;
      }
      const rows = [...zip(lists, options)];
      assert.equal(rows.length, mode === 'longest' ? most : least);
      for (const [column, list] of lists.entries()) {
        const expected = rows.map((_, index) => (index < list.length ? list[index] : padding[column]));
        assert.deepEqual(
          rows.map((row) => row[column]),
          expected,
        );
      }
    }),
  );
});

// Adversarial values reach each function as an element or as the source itself; what may come out is a result, a
// TypeError (not iterable), or the error of the hostile value.
function survives(run: () => unknown): void {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof HostileError || error instanceof TypeError, String(error));
  }
}

const CALLS = {
  chunks: (source: unknown) => chunks(source as Iterable<unknown>, 2),
  windows: (source: unknown) => windows(source as Iterable<unknown>, 2),
  zip: (source: unknown) => zip([source as unknown[], [1, 2]], { mode: 'longest', padding: [source] }),
} as const;

for (const [name, call] of Object.entries(CALLS)) {
  const handles = (value: unknown): void => {
    survives(() => [...call(value)]);
    // An element is given back as it is, whatever it is.
    const [first] = [...call([value, value])] as unknown[][];
    assert.ok(Object.is(first![0], value));
  };
  declareAdversarial(SUBPATH, name, {
    boundary: handles,
    structures: handles,
    hostile: handles,
    unicode: (text) => {
      const points = [...text];
      const [first] = [...call(points)] as unknown[][];
      // No window of two holds the one element of a source, and `zip` fills the row of an empty one.
      assert.ok(points.length === 0 || (first === undefined ? points.length < 2 : first[0] === points[0]));
    },
    callbacks: (callback: Callback) => {
      // The one code of the caller that runs is the source: what it throws comes out as it is, and it is not closed.
      const source = {
        [Symbol.iterator]: () => ({
          next: () => (callback(1, 0, []), { done: true, value: undefined }),
          return: () => assert.fail('closed after it ended or threw'),
        }),
      };
      try {
        assert.ok([...call(source)].length <= 2);
      } catch (error) {
        assert.ok(error instanceof CallbackError || typeof error === 'string', String(error));
      }
    },
    async: { na: `${name} is synchronous and takes no signal` },
  });
}
