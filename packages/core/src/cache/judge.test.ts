// The functions of the module against what others do on the same calls: `memoize` of es-toolkit over the same cache,
// and the `Map` of the language, whose `get` and `set` a cache with room for all agrees with, whatever a key is, and
// whose `getOrInsertComputed`, where the runtime has it, says what becomes of a value computed while the map changes.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { memoize } from 'es-toolkit';

import { adversarial, createJudge, fc } from '@yaltaan/testing';

import { createLru, memo, memoWeak } from './index.ts';

const judge = createJudge(new URL('./memo.ts', import.meta.url), 'es-toolkit');

/** A clock that moves by `step` each time it is read. */
function ticking(step: number): { readonly performance: { now(): number } } {
  let time = 0;
  return { performance: { now: () => (time += step) } };
}

const calls = fc.record({
  inputs: fc.array(fc.constantFrom(1, 2, 3, Number.NaN, 0, -0), { maxLength: 20 }),
  max: fc.integer({ min: 1, max: 4 }),
  step: fc.constantFrom(0, 0, 0, 1),
  self: fc.constantFrom(undefined, undefined, undefined, 'an object'),
});
type Calls = typeof calls extends fc.Arbitrary<infer T> ? T : never;

/** What `make` gives for each input, called on `self`, and what its cache holds in the end. */
function played(
  { inputs, max, step, self }: Calls,
  make: (
    fn: (this: unknown, input: number) => unknown,
    cache: ReturnType<typeof createLru<number, unknown>>,
  ) => unknown,
): unknown {
  const cache = createLru<number, unknown>({ max, ttl: 5, clock: ticking(step) });
  let runs = 0;
  const called = make(function (input) {
    runs += 1;
    if (input === 3) {
      throw new Error('three');
    }
    // One answer in two is `undefined`: a value like another one.
    return runs % 2 === 0 ? undefined : [runs, this];
  }, cache) as (this: unknown, input: number) => unknown;
  const given = inputs.map((input) => {
    try {
      return called.call(self, input);
    } catch (error) {
      return (error as Error).message;
    }
  });
  return { given, runs, kept: step === 0 ? [...cache] : [] };
}

judge.compare('memo', {
  input: calls,
  ours: (input) => played(input, (fn, cache) => memo(fn, { cache })),
  theirs: (input) => played(input, (fn, cache) => memoize(fn, { cache })),
  differences: [
    {
      text: 'the function is called without `this`; es-toolkit hands on the one it is called on',
      applies: ({ self }) => self !== undefined,
    },
    {
      text: 'an entry that expires between two reads of the cache is computed again; es-toolkit gives `undefined`',
      applies: ({ step }) => step > 0,
    },
  ],
});

/** What `make` gives for the object of each place. */
function playedOn(places: readonly number[], make: (fn: (input: object) => unknown) => (input: object) => unknown) {
  const objects = Array.from({ length: 5 }, () => ({}));
  let runs = 0;
  const called = make((input) => ((runs += 1) % 2 === 0 ? undefined : [runs, input]));
  return places.map((place) => called(objects[place]!));
}

judge.compare('memoWeak', {
  input: fc.array(fc.nat(4), { maxLength: 20 }),
  ours: (places) => playedOn(places, (fn) => memoWeak(fn)),
  // A `WeakMap` is no `MemoizeCache` by its type, for want of `clear` and `size`, which are not called.
  theirs: (places) => playedOn(places, (fn) => memoize(fn, { cache: new WeakMap() as never })),
});

/** What a key may be: any value of the catalogue, and those that a `Map` compares in its own way. */
const key = fc.oneof(
  adversarial.boundary.arbitrary.map(({ value }) => ({ value })),
  adversarial.hostile.arbitrary.map(({ value }) => ({ value: value as unknown })),
  fc
    .constantFrom<unknown>(Number.NaN, 0, -0, 0n, '', '0', Symbol.iterator, null, undefined)
    .map((value) => ({ value })),
);

test('a cache with room for all agrees with a Map: the keys it tells apart, what it gives, its entries', () => {
  const step = fc.record({ does: fc.constantFrom('set', 'set', 'get', 'has', 'delete', 'clear'), at: fc.nat(5) });
  fc.assert(
    fc.property(fc.array(key, { minLength: 6, maxLength: 6 }), fc.array(step, { maxLength: 30 }), (keys, steps) => {
      const cache = createLru<unknown, unknown>({ max: 100 });
      const map = new Map<unknown, unknown>();
      for (const [index, { does, at }] of steps.entries()) {
        const { value: name } = keys[at]!;
        if (does === 'set') {
          assert.equal(cache.set(name, index), true);
          // A use puts an entry last.
          map.delete(name);
          map.set(name, index);
        } else if (does === 'get') {
          const found = map.get(name);
          assert.equal(cache.get(name), found);
          if (map.delete(name)) {
            map.set(name, found);
          }
        } else if (does === 'has') {
          assert.equal(cache.has(name), map.has(name));
        } else if (does === 'delete') {
          assert.equal(cache.delete(name), map.delete(name));
        } else {
          cache.clear();
          map.clear();
        }
        assert.equal(cache.size, map.size);
      }
      const [ours, theirs] = [[...cache], [...map]];
      assert.equal(ours.length, theirs.length);
      ours.forEach(([name, value], index) => {
        assert.ok(Object.is(name, theirs[index]![0]) && value === theirs[index]![1]);
      });
    }),
    { numRuns: 500 },
  );
});

type Upsert = <K, V>(this: Map<K, V>, key: K, compute: (key: K) => V) => V;
const upsert = (Map.prototype as { getOrInsertComputed?: Upsert }).getOrInsertComputed;

test(
  'memo gives and keeps what Map.prototype.getOrInsertComputed does, when the function changes the cache',
  { skip: upsert === undefined && 'this runtime has no Map.prototype.getOrInsertComputed' },
  () => {
    const inside = fc.record({ does: fc.constantFrom('set', 'delete', 'clear', 'throw', 'nothing'), key: fc.nat(2) });
    fc.assert(
      fc.property(fc.array(fc.record({ key: fc.nat(2), inside }), { maxLength: 12 }), (steps) => {
        const cache = createLru<number, string>({ max: 100 });
        const map = new Map<number, string>();
        for (const [index, { key: name, inside }] of steps.entries()) {
          const compute =
            (held: Pick<Map<number, string>, 'delete' | 'clear'> & { set(key: number, value: string): unknown }) =>
            (): string => {
              if (inside.does === 'throw') {
                throw new Error('failed');
              }
              if (inside.does === 'set') {
                held.set(inside.key, `inside ${index}`);
              } else if (inside.does === 'delete') {
                held.delete(inside.key);
              } else if (inside.does === 'clear') {
                held.clear();
              }
              return `computed ${index}`;
            };
          const outcome = (run: () => string): string => {
            try {
              return run();
            } catch (error) {
              return (error as Error).message;
            }
          };
          assert.equal(
            outcome(() => memo(compute(cache), { cache, key: () => name })(undefined)),
            outcome(() => upsert!.call(map as Map<unknown, unknown>, name, compute(map)) as string),
          );
          const byKey = (entries: Iterable<[number, string]>) => [...entries].sort(([a], [b]) => a - b);
          assert.deepEqual(byKey(cache), byKey(map));
        }
      }),
    );
  },
);
