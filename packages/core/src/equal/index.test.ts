import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { assertType, DEEP, declareAdversarial, fc, HostileError, type Equal } from '@yaltaan/testing';
import { Temporal } from 'temporal-polyfill';

import type { Mask, UntypedMask } from '../object/index.ts';
import { equal, type EqualMasks, type EqualOptions } from './index.ts';

const SUBPATH = '@yaltaan/core/equal';
const SAME_VALUE: EqualOptions = { equality: 'SameValue' };

// A copy that `equal` must find equal to its original: records keep their prototype and every own key (defined, so a
// "__proto__" key stays a key), arrays their holes, Map keys and Set elements their identity, cycles their shape; any
// other object is shared. Iterative, so that it copies a structure 10,000 levels deep.
function twin<T>(value: T): T {
  const copies = new Map<object, object>();
  const work: (() => void)[] = [];
  const copyOf = (source: unknown): unknown => {
    if (typeof source !== 'object' || source === null) {
      return source;
    }
    const known = copies.get(source);
    if (known !== undefined) {
      return known;
    }
    const prototype: unknown = Object.getPrototypeOf(source);
    let copy: object;
    if (Array.isArray(source)) {
      const array = new Array<unknown>(source.length);
      work.push(() => {
        source.forEach((element, index) => {
          array[index] = copyOf(element);
        });
      });
      copy = array;
    } else if (source instanceof Map) {
      const map = new Map<unknown, unknown>();
      work.push(() => {
        source.forEach((element, key) => map.set(key, copyOf(element)));
      });
      copy = map;
    } else if (source instanceof Set) {
      copy = new Set(source);
    } else if (source instanceof Date) {
      copy = new Date(source.getTime());
    } else if (prototype === null || prototype === Object.prototype) {
      const record = Object.create(prototype as object | null) as object;
      work.push(() => {
        for (const key of Reflect.ownKeys(source)) {
          const descriptor = Object.getOwnPropertyDescriptor(source, key);
          if (descriptor?.enumerable === true) {
            const element: unknown = (source as Record<PropertyKey, unknown>)[key];
            Object.defineProperty(record, key, { value: copyOf(element), enumerable: true, writable: true });
          }
        }
      });
      copy = record;
    } else {
      return source;
    }
    copies.set(source, copy);
    return copy;
  };
  const root = copyOf(value) as T;
  for (let next = work.pop(); next !== undefined; next = work.pop()) {
    next();
  }
  return root;
}

function nested(depth: number, leaf: unknown): object {
  let node: object = { leaf };
  for (let level = 1; level < depth; level += 1) {
    node = { child: node };
  }
  return node;
}

// The three ways records are compared: whole, all but what a mask names, only what a mask names.
const WAYS: readonly EqualMasks<unknown>[] = [{}, { omit: { absent: true } }, { pick: { value: true } }];

// More pairs of objects than a comparison goes through before it remembers the pairs it met. Put on both sides of what
// a test looks at, so that it holds whichever end the walk takes first.
const padding = (): object[] => Array.from({ length: 70 }, (_, index) => ({ index }));

test('primitives compare by SameValueZero, or by Object.is', () => {
  assert.equal(equal(1, 1), true);
  assert.equal(equal('a', 'a'), true);
  assert.equal(equal(1n, 1n), true);
  assert.equal(equal(Number.NaN, Number.NaN), true);
  assert.equal(equal(0, -0), true);
  assert.equal(equal(0, -0, SAME_VALUE), false);
  assert.equal(equal(Number.NaN, Number.NaN, SAME_VALUE), true);
  assert.equal(equal(1, '1'), false);
  assert.equal(equal(1, 1n), false);
  assert.equal(equal(null, undefined), false);
  assert.equal(equal(Symbol('a'), Symbol('a')), false);
  assert.equal(equal({}, null), false);
  assert.equal(equal([], ''), false);
});

test('two values compare in a record, an array or a Map as they do by themselves, under a mask or not', () => {
  const values = [undefined, null, 0, 1, '', Number.NaN, {}, []];
  const holders: ((value: unknown) => unknown)[] = [
    (value) => ({ held: value }),
    (value) => [value],
    (value) => new Map([['held', value]]),
  ];
  for (const options of [{}, { omit: { other: true } }] as EqualMasks<unknown>[]) {
    for (const hold of holders) {
      for (const [row, x] of values.entries()) {
        for (const [column, y] of values.entries()) {
          assert.equal(equal(hold(x), hold(y), options), row === column, `${String(x)} and ${String(y)}`);
        }
      }
    }
  }
});

test('records compare by their own enumerable string keys, in any order', () => {
  assert.equal(equal({ a: 1, b: { c: [1, 2] } }, { b: { c: [1, 2] }, a: 1 }), true);
  assert.equal(equal({ a: 1 }, { a: 2 }), false);
  assert.equal(equal({ a: 1 }, { a: 1, b: 2 }), false);
  assert.equal(equal({ a: 1, b: 2 }, { a: 1 }), false);
  // A key holding undefined is still a key.
  assert.equal(equal({ a: undefined }, {}), false);
  assert.equal(equal({ a: undefined }, { b: undefined }), false);
  // Same number of keys, but the key of one side is not enumerable on the other.
  const hidden = Object.defineProperty({ b: 1 }, 'a', { value: 1, enumerable: false });
  assert.equal(equal({ a: 1, b: 1 }, hidden), false);
  assert.equal(equal(Object.assign(Object.create(null) as object, { a: 1 }), { a: 1 }), true);
});

test('symbol keys count only when asked for', () => {
  const key = Symbol('k');
  assert.equal(equal({ [key]: 1 }, { [key]: 2 }), true);
  assert.equal(equal({ [key]: 1 }, { [key]: 2 }, { symbols: true }), false);
  assert.equal(equal({ [key]: 1 }, {}, { symbols: true }), false);
  assert.equal(equal({ [key]: { a: 1 } }, { [key]: { a: 1 } }, { symbols: true }), true);
  const hidden = Object.defineProperty({}, key, { value: 1, enumerable: false });
  assert.equal(equal(hidden, {}, { symbols: true }), true);
});

test('arrays compare by length and index, and a hole differs from undefined', () => {
  assert.equal(equal([1, [2, { a: 3 }]], [1, [2, { a: 3 }]]), true);
  assert.equal(equal([1, 2], [2, 1]), false);
  assert.equal(equal([1], [1, 2]), false);
  // A hole written through Array(n): the formatter would turn `[, 1]` into something else.
  const holed = new Array<unknown>(2);
  holed[1] = 1;
  assert.equal(equal(holed, [undefined, 1]), false);
  assert.equal(equal([undefined, 1], holed), false);
  assert.equal(equal(holed, twin(holed)), true);
  assert.equal(equal([], {}), false);
  assert.equal(equal({ length: 0 }, []), false);
});

test('two arrays that differ at one index differ, whichever index it is', () => {
  for (let length = 1; length <= 5; length += 1) {
    const list = Array.from({ length }, (_, index) => index);
    for (let index = 0; index < length; index += 1) {
      const other = list.with(index, -1);
      assert.equal(equal(list, other), false, `index ${index} of ${length}`);
      assert.equal(equal<unknown>(list, other, { omit: {} }), false, `index ${index} of ${length}, under a mask`);
      assert.equal(equal(Int8Array.from(list), Int8Array.from(other)), false, `index ${index} of ${length}, typed`);
    }
  }
});

test('an array is asked for no index past its end', () => {
  const asked: PropertyKey[] = [];
  const watched = new Proxy([1, , 3], {
    get: (list, key) => (asked.push(key), Reflect.get(list, key) as unknown),
    has: (list, key) => (asked.push(key), Reflect.has(list, key)),
  });
  assert.equal(equal(watched, [1, , 3]), true);
  assert.deepEqual([...new Set(asked)].sort(), ['0', '1', '2', 'length']);
});

test('Map values compare deeply, Map keys and Set elements by identity', () => {
  assert.equal(equal(new Map([['a', { b: 1 }]]), new Map([['a', { b: 1 }]])), true);
  assert.equal(equal(new Map([['a', 1]]), new Map([['a', 2]])), false);
  assert.equal(equal(new Map([['a', 1]]), new Map([['b', 1]])), false);
  assert.equal(equal(new Map([['a', 1]]), new Map()), false);
  assert.equal(equal(new Map(), new Map([['a', 1]])), false);
  // A key holding undefined is still a key.
  assert.equal(equal(new Map([['a', undefined]]), new Map([['b', undefined]])), false);
  assert.equal(equal(new Map([[Number.NaN, 1]]), new Map([[Number.NaN, 1]])), true);
  assert.equal(equal(new Map([[{ k: 1 }, 1]]), new Map([[{ k: 1 }, 1]])), false);
  const key = { k: 1 };
  assert.equal(equal(new Map([[key, [1]]]), new Map([[key, [1]]])), true);
  assert.equal(equal(new Set([1, 'a', Number.NaN]), new Set(['a', Number.NaN, 1])), true);
  assert.equal(equal(new Set([1]), new Set([2])), false);
  assert.equal(equal(new Set([1]), new Set([1, 2])), false);
  assert.equal(equal(new Set([{ a: 1 }]), new Set([{ a: 1 }])), false);
  assert.equal(equal(new Set([key]), new Set([key])), true);
  assert.equal(equal(new Map(), new Set()), false);
  assert.equal(equal(new Map(), {}), false);
});

test('dates compare by time value, invalid dates included', () => {
  assert.equal(equal(new Date(0), new Date(0)), true);
  assert.equal(equal(new Date(0), new Date(1)), false);
  assert.equal(equal(new Date(Number.NaN), new Date(Number.NaN)), true);
  assert.equal(equal({ at: new Date(5) }, { at: new Date(5) }), true);
  assert.equal(equal(new Date(0), 0), false);
  assert.equal(equal(new Date(0), {}), false);
});

test('typed arrays compare element by element, of the same type only', () => {
  assert.equal(equal(new Uint8Array([1, 2]), new Uint8Array([1, 2])), true);
  assert.equal(equal(new Uint8Array([1, 2]), new Uint8Array([1, 3])), false);
  assert.equal(equal(new Uint8Array([1]), new Uint8Array([1, 0])), false);
  assert.equal(equal(new Uint8Array([1]), new Int8Array([1])), false);
  // An array that says it is shorter than it is: nothing is read past the length it gives.
  const shorter = (last: number): Uint8Array =>
    Object.defineProperty(new Uint8Array([1, last]), 'length', { value: 1 });
  assert.equal(equal(shorter(2), shorter(3)), true);
  assert.equal(equal(new Float64Array([Number.NaN, 0]), new Float64Array([Number.NaN, -0])), true);
  assert.equal(equal(new Float64Array([0]), new Float64Array([-0]), SAME_VALUE), false);
  assert.equal(equal(new BigInt64Array([1n]), new BigInt64Array([1n])), true);
  assert.equal(equal(new Uint8Array([1]), [1]), false);
});

test('class instances and functions compare by identity', () => {
  class Point {
    readonly x: number;
    constructor(x: number) {
      this.x = x;
    }
  }
  const point = new Point(1);
  assert.equal(equal(point, point), true);
  assert.equal(equal(new Point(1), new Point(1)), false);
  assert.equal(equal({ at: point }, { at: point }), true);
  class Failure extends Error {}
  assert.equal(equal(new Failure('a'), new Failure('a')), false);
  class View extends DataView<ArrayBuffer> {}
  assert.equal(equal(new View(new ArrayBuffer(1)), new View(new ArrayBuffer(1))), false);
  assert.equal(
    equal(
      () => 1,
      () => 1,
    ),
    false,
  );
  // A subclass of Map is not a Map of the support table.
  class Registry extends Map<string, number> {}
  assert.equal(equal(new Registry([['a', 1]]), new Registry([['a', 1]])), false);
  // An `equals` method is called on Temporal objects only, told by their tag.
  class Money {
    equals(): boolean {
      return true;
    }
  }
  class Tagged extends Money {
    readonly [Symbol.toStringTag] = 'Money';
  }
  // A tag that the class gives, from what only its objects hold.
  class Labelled extends Money {
    readonly #label = 'Money';
    get [Symbol.toStringTag](): string {
      return this.#label;
    }
  }
  for (const Class of [Money, Tagged, Labelled]) {
    assert.equal(equal(new Class(), new Class()), false, Class.name);
  }
  // An object posing as a Temporal object without an equals method.
  const tagged = (): object => Object.create({ [Symbol.toStringTag]: 'Temporal.Fake' }) as object;
  const fake = tagged();
  assert.equal(equal(fake, Object.create(Object.getPrototypeOf(fake) as object) as object), false);
});

test('Temporal objects compare by their equals, durations field by field', () => {
  const day = Temporal.PlainDate.from('2026-10-25');
  assert.equal(equal(day, Temporal.PlainDate.from('2026-10-25')), true);
  assert.equal(equal(day, Temporal.PlainDate.from('2026-10-26')), false);
  assert.equal(equal({ due: day }, { due: Temporal.PlainDate.from('2026-10-25') }), true);
  assert.equal(equal(day, Temporal.PlainDateTime.from('2026-10-25T00:00')), false);
  const instant = Temporal.Instant.from('2026-10-25T10:00:00Z');
  assert.equal(equal(instant.toZonedDateTimeISO('UTC'), instant.toZonedDateTimeISO('UTC')), true);
  // The same instant in another zone is another ZonedDateTime, as its own equals says.
  assert.equal(equal(instant.toZonedDateTimeISO('UTC'), instant.toZonedDateTimeISO('Europe/Paris')), false);
  assert.equal(equal(Temporal.Duration.from('PT1H'), Temporal.Duration.from({ hours: 1 })), true);
  assert.equal(equal(Temporal.Duration.from('PT1H'), Temporal.Duration.from('PT60M')), false);
  assert.equal(
    equal(Temporal.Duration.from({ seconds: 1, milliseconds: 500 }), Temporal.Duration.from({ milliseconds: 1500 })),
    false,
  );
});

test('the values of a class made from one of Temporal compare as those of Temporal do', () => {
  class Delay extends Temporal.Duration {}
  class Pause extends Delay {}
  class Due extends Temporal.PlainDate {}
  for (const Made of [Delay, Pause]) {
    assert.equal(equal(new Made(1, 2), new Made(1, 2)), true);
    assert.equal(equal(new Made(1, 2), new Made(1, 3)), false);
    assert.equal(equal(new Made(1), new Temporal.Duration(1)), false);
  }
  assert.equal(equal(new Due(2026, 1, 1), new Due(2026, 1, 1)), true);
  assert.equal(equal(new Due(2026, 1, 1), new Due(2026, 1, 2)), false);
});

test('two durations that differ by one unit differ, whichever unit it is', () => {
  const units = [
    'years',
    'months',
    'weeks',
    'days',
    'hours',
    'minutes',
    'seconds',
    'milliseconds',
    'microseconds',
    'nanoseconds',
  ] as const;
  const fields = Object.fromEntries(units.map((unit, index) => [unit, index + 1]));
  const duration = Temporal.Duration.from(fields);
  assert.equal(equal(duration, Temporal.Duration.from(fields)), true);
  for (const unit of units) {
    assert.equal(equal(duration, duration.with({ [unit]: 99 })), false, unit);
  }
});

test('cycles end, and two cycles that no walk tells apart are equal', () => {
  const self = (name: string): object => {
    const node: Record<string, unknown> = { name };
    node['self'] = node;
    return node;
  };
  assert.equal(equal(self('a'), self('a')), true);
  assert.equal(equal(self('a'), self('b')), false);
  // { self: a } against { self: { self: b } }: both unfold to the same infinite chain.
  const one: Record<string, unknown> = {};
  one['self'] = one;
  const two: Record<string, unknown> = {};
  two['self'] = { self: two };
  assert.equal(equal(one, two), true);
  assert.equal(equal(two, one), true);
  const list: unknown[] = [1];
  list.push(list);
  assert.equal(equal(list, twin(list)), true);
  const map = new Map<string, unknown>();
  map.set('self', map);
  assert.equal(equal(map, twin(map)), true);
  // A long cycle, unrolled beyond the pairs compared before any is remembered.
  const ring = (length: number, last: number): object => {
    const head: Record<string, unknown> = { value: 0 };
    let node = head;
    for (let index = 1; index < length; index += 1) {
      const next: Record<string, unknown> = { value: index === length - 1 ? last : index };
      node['next'] = next;
      node = next;
    }
    node['next'] = head;
    return head;
  };
  assert.equal(equal(ring(500, 499), ring(500, 499)), true);
  assert.equal(equal(ring(500, 499), ring(500, -1)), false);
});

test('the walk of a cycle ends, wherever it is entered, and finds the one value that differs in it', () => {
  // A node reads its successor through `budget`: a walk that goes round for ever throws instead of never ending.
  let budget = 0;
  const chain = (values: readonly string[], back: number): object => {
    const nodes: object[] = values.map((value, index) =>
      Object.defineProperty({ value }, 'next', {
        enumerable: true,
        get: () => {
          budget -= 1;
          assert.ok(budget > 0, 'the walk does not end');
          return nodes[index + 1] ?? nodes[back];
        },
      }),
    );
    return nodes[0]!;
  };
  const omitted: Record<string, unknown> = { absent: true };
  omitted['next'] = omitted;
  const picked: Record<string, unknown> = { value: true };
  picked['next'] = picked;
  for (const options of [{}, { omit: omitted as UntypedMask }, { pick: picked as UntypedMask }]) {
    // A cycle of one to four nodes, all alike, against another one at the end of a chain: every pair of nodes is met.
    for (const before of [0, 1, 70]) {
      for (const [one, two] of [1, 2, 3, 4].flatMap((left) => [1, 2, 3, 4].map((right) => [left, right] as const))) {
        const ring = chain(new Array<string>(one).fill('v'), 0);
        const values = new Array<string>(before + two).fill('v');
        budget = 1000;
        assert.equal(equal(ring, chain(values, before), options), true, `${one}, then ${two} after ${before}`);
        for (let index = before; index < values.length; index += 1) {
          budget = 1000;
          const other = chain(values.with(index, 'w'), before);
          assert.equal(
            equal(ring, other, options),
            false,
            `${one}, then ${two} after ${before}, not alike at ${index}`,
          );
        }
      }
    }
  }
});

test('an object reached beside several others is compared with each of them', () => {
  for (const options of WAYS) {
    const one = { value: 1 };
    for (let count = 1; count <= 4; count += 1) {
      const others = Array.from({ length: count }, () => ({ value: 1 }));
      const compared = (against: readonly object[]): boolean =>
        equal<unknown>(
          [...padding(), ...against.map(() => one), ...padding()],
          [...padding(), ...against, ...padding()],
          options,
        );
      assert.equal(compared(others), true);
      for (let index = 0; index < count; index += 1) {
        assert.equal(compared(others.with(index, { value: 2 })), false, `the one that differs is ${index} of ${count}`);
      }
    }
  }
});

test('once pairs are remembered, a pair is compared once, however many places hold it', () => {
  for (const options of WAYS) {
    let reads = 0;
    const counted = (): object =>
      Object.defineProperty({}, 'value', {
        enumerable: true,
        get: () => {
          reads += 1;
          return 1;
        },
      });
    const one = counted();
    const others = [counted(), counted(), counted()];
    const places = [...others, ...others, ...others];
    const left = [...padding(), ...places.map(() => one), ...padding()];
    const right = [...padding(), ...places, ...padding()];
    assert.equal(equal<unknown>(left, right, options), true);
    // Three pairs, each read on both sides.
    assert.equal(reads, 6);
  }
});

test('an aliased subtree is not compared again on every path that reaches it', () => {
  // Each level points twice to the next: 2^60 paths, 60 objects.
  const ladder = (levels: number, leaf: number): object => {
    let node: object = { leaf };
    for (let level = 0; level < levels; level += 1) {
      node = { left: node, right: node };
    }
    return node;
  };
  const started = performance.now();
  assert.equal(equal(ladder(60, 1), ladder(60, 1)), true);
  assert.equal(equal(ladder(60, 1), ladder(60, 2)), false);
  assert.ok(performance.now() - started < 1000, 'the walk followed every path');
});

test('a structure 10,000 levels deep is compared without overflowing the call stack', () => {
  assert.equal(equal(nested(DEEP, 1), nested(DEEP, 1)), true);
  assert.equal(equal(nested(DEEP, 1), nested(DEEP, 2)), false);
});

test('each property is read once on each side', () => {
  let reads = 0;
  const counted = (): object =>
    Object.defineProperty({}, 'a', {
      enumerable: true,
      get: () => {
        reads += 1;
        return { b: 1 };
      },
    });
  assert.equal(equal(counted(), counted()), true);
  assert.equal(reads, 2);
});

test('options outside their type are a bug of the caller', () => {
  assert.throws(() => equal(1, 1, { equality: 'loose' as unknown as 'SameValue' }), TypeError);
  assert.throws(() => equal(1, 1, { symbols: 'yes' as unknown as boolean }), TypeError);
  assert.equal(equal(1, 1, { equality: 'SameValueZero', symbols: false }), true);
});

test('a refusal names the option it refuses, or the entry of its mask', () => {
  for (const [options, message] of [
    [{ equality: 'loose' }, 'equality: loose'],
    [{ symbols: 'yes' }, 'symbols: yes'],
    [{ pick: 1 }, 'pick: not a plain object'],
    [{ omit: 1 }, 'omit: not a plain object'],
    [{ pick: { a: 1 } }, 'a: not a plain object'],
    [{ omit: { a: 1 } }, 'a: not a plain object'],
  ] as const) {
    assert.throws(() => equal({ a: {} }, { a: {} }, options as never), { name: 'TypeError', message });
  }
});

const primitive = fc.oneof(fc.double(), fc.integer(), fc.bigInt(), fc.string(), fc.boolean(), fc.constant(undefined));
const anything = fc.anything({ maxDepth: 3, withMap: true, withSet: true, withDate: true, withTypedArray: true });

test('equal is reflexive on copies, and symmetric', () => {
  fc.assert(
    fc.property(anything, (value) => {
      assert.equal(equal(value, twin(value)), true);
      assert.equal(equal(twin(value), value, SAME_VALUE), true);
    }),
  );
  fc.assert(
    fc.property(anything, anything, (left, right) => {
      assert.equal(equal(left, right), equal(right, left));
      assert.equal(equal(left, right, SAME_VALUE), equal(right, left, SAME_VALUE));
    }),
  );
});

test('equal agrees with Object.is on primitives, and with SameValueZero by default', () => {
  fc.assert(
    fc.property(primitive, primitive, (left, right) => {
      assert.equal(equal(left, right, SAME_VALUE), Object.is(left, right));
      assert.equal(equal(left, right), Object.is(left, right) || (left === 0 && right === 0));
    }),
  );
});

test('equal agrees with Node isDeepStrictEqual on JSON data', () => {
  // A second, independent implementation: on JSON data the two semantics coincide under SameValue.
  const json = fc.jsonValue({ maxDepth: 3 });
  const pair = fc.oneof(
    fc.tuple(json, json),
    json.map((value) => [value, twin(value)] as const),
  );
  fc.assert(
    fc.property(pair, ([left, right]) => {
      assert.equal(equal(left, right, SAME_VALUE), isDeepStrictEqual(left, right));
    }),
    { numRuns: 500 },
  );
});

interface Order {
  readonly id: string;
  readonly updatedAt: string;
  readonly customer: { readonly name: string; readonly email?: string };
  readonly lines: readonly { readonly id: number; readonly sku: string; readonly quantity: number }[];
}

const saved: Order = {
  id: 'o-1',
  updatedAt: '2026-10-01',
  customer: { name: 'Ada' },
  lines: [{ id: 1, sku: 'a', quantity: 2 }],
};

test('omit compares every field but those a mask names, at any depth and in each element of an array', () => {
  const current: Order = { ...saved, id: 'o-2', updatedAt: '2026-10-25', lines: [{ id: 9, sku: 'a', quantity: 2 }] };
  assert.equal(equal(saved, current), false);
  assert.equal(equal(saved, current, { omit: { id: true, updatedAt: true, lines: { id: true } } }), true);
  assert.equal(equal(saved, current, { omit: { id: true, updatedAt: true } }), false);
  assert.equal(equal(saved, { ...current, customer: { name: 'Bob' } }, { omit: { id: true, updatedAt: true } }), false);
  // A field omitted on one side only is not compared either: the key sets compared are the same.
  assert.equal(equal({ a: 1, b: 2 }, { a: 1 }, { omit: { b: true } }), true);
  assert.equal(equal({ a: 1, b: 2 } as unknown, { a: 1 }, { omit: { c: true } }), false);
});

test('pick compares only the fields a mask names; a field both lack is equal, one that only one has differs', () => {
  const current: Order = { ...saved, updatedAt: 'later', customer: { name: 'Ada', email: 'a@b.c' } };
  assert.equal(equal(saved, current, { pick: { id: true, lines: { sku: true } } }), true);
  assert.equal(equal(saved, current, { pick: { customer: { name: true } } }), true);
  assert.equal(equal(saved, current, { pick: { customer: { email: true } } }), false);
  assert.equal(equal(saved, { ...saved }, { pick: { customer: { email: true } } }), true);
  assert.equal(equal(saved, current, { pick: { customer: true } }), false);
  assert.equal(equal([saved], [current], { pick: { id: true } }), true);
  assert.equal(equal([saved], [current, current], { pick: { id: true } }), false);
});

test('a mask that names no field of two records, or all of them, leaves the answer as it is', () => {
  const records: object[] = [
    {},
    { a: undefined },
    { b: undefined },
    { a: 1 },
    { b: 1 },
    { a: 1, b: undefined },
    { a: 1, b: 1 },
  ];
  for (const [row, x] of records.entries()) {
    for (const [column, y] of [...records, ...records.map(twin)].entries()) {
      const expected = row === column % records.length;
      const pair = `${row} and ${column}`;
      assert.equal(equal(x, y), expected, pair);
      assert.equal(equal(x, y, { omit: { other: true } as UntypedMask }), expected, `omit, ${pair}`);
      assert.equal(equal(x, y, { pick: { a: true, b: true, other: true } as UntypedMask }), expected, `pick, ${pair}`);
      // An entry that holds undefined names no field.
      assert.equal(equal(x, y, { omit: { a: undefined } as never }), expected, `omit of undefined, ${pair}`);
      assert.equal(equal(x, y, { pick: { a: undefined } as never }), true, `pick of undefined, ${pair}`);
    }
  }
});

test('a mask walks into records and arrays only: under any other value, it compares the value whole', () => {
  const left = { map: new Map([['k', { a: 1, b: 1 }]]), at: new Date(0) };
  const right = { map: new Map([['k', { a: 1, b: 2 }]]), at: new Date(0) };
  assert.equal(equal(left, right, { omit: { map: { b: true } } as UntypedMask }), false);
  assert.equal(equal(left, right, { omit: { map: true } }), true);
  assert.equal(equal(left, right, { pick: { at: true } }), true);
});

test('the memory of pairs is kept per mask: a pair equal under one mask is compared again under another', () => {
  // Past 64 pairs, pairs are remembered. `shared` is reached first under the mask that omits `x`, where it equals
  // `other`, then under no mask at all, where it differs; one memory for both would answer true.
  const shared = { x: 1, y: 1 };
  const other = { x: 2, y: 1 };
  const left = { whole: shared, masked: shared, padding: padding() };
  const right = { whole: other, masked: other, padding: padding() };
  assert.equal(equal(left, right, { omit: { masked: { x: true } } }), false);
  assert.equal(equal(left, right, { omit: { masked: { x: true }, whole: { x: true } } }), true);
  // A mask that refers to itself compares two cyclic values without looping.
  const mask: { stamp: true; next?: unknown } = { stamp: true };
  mask.next = mask;
  const a: Record<string, unknown> = { stamp: 1, value: 'v' };
  a['next'] = a;
  const b: Record<string, unknown> = { stamp: 2, value: 'v' };
  b['next'] = b;
  assert.equal(equal(a, b, { omit: mask as UntypedMask }), true);
  assert.equal(equal(a, { ...b, value: 'w', next: b }, { omit: mask as UntypedMask }), false);
});

test('masks: both at once, or one that is not a mask, is a TypeError', () => {
  const both = { pick: { a: true }, omit: { a: true } } as const;
  const refusal = { name: 'TypeError', message: 'pick and omit exclude each other' };
  // @ts-expect-error a comparison takes at most one mask, even through a variable
  assert.throws(() => equal({ a: 1 }, { a: 1 }, both), refusal);
  for (const mask of [null, 1, 'a', [], new Map()]) {
    assert.throws(() => equal({ a: 1 }, { a: 2 }, { omit: mask as never }), TypeError, String(mask));
  }
  assert.throws(() => equal({ a: { b: 1 } }, { a: { b: 1 } }, { pick: { a: false } as never }), TypeError);
  // The same value is equal to itself whatever the mask, before any mask entry is read.
  assert.equal(equal(saved, saved, { pick: { id: false } as never }), true);
});

test('types: a mask names only fields of the first value, at every depth', () => {
  assertType<
    Equal<
      EqualMasks<{ readonly a: { readonly b: number } }>['pick'],
      { readonly a?: true | { readonly b?: true } } | undefined
    >
  >();
  const settings: EqualOptions = { equality: 'SameValue' };
  assert.equal(equal(saved, saved, settings), true);
  const typed: EqualOptions & EqualMasks<Order> = { omit: { updatedAt: true } };
  assert.equal(equal(saved, saved, typed), true);
  // A value that may be missing, or of one type among several, is compared by the fields of each.
  const missing = saved as Order | undefined;
  const either = saved as Order | { readonly kind: 'draft' } | null;
  assert.equal(equal(missing, { ...saved, updatedAt: '' }, { omit: { updatedAt: true } }), true);
  assert.equal(equal(either, { ...saved, updatedAt: '' }, { omit: { updatedAt: true, kind: true } }), true);
  assert.equal(equal(either, saved, { pick: { lines: { sku: true } } }), true);
  const optional: Mask<Order | undefined> = { updatedAt: true };
  assert.equal(equal(missing, saved, { omit: optional }), true);
  // A type that refers to itself is not unrolled.
  type Json = string | number | null | readonly Json[] | { readonly [key: string]: Json };
  const json = { a: [{ b: 1 }] } as Json;
  assert.equal(equal(json, { a: [{ b: 1 }] }, settings) && equal<Json>(json, { a: 1 }, { omit: { a: true } }), true);
  assert.equal(equal(json, { a: [{ b: 2 }] }, { omit: { a: { b: true } } }), true);
  const named = { id: true, lines: { sku: true } } as const;
  assert.equal(equal(saved, saved, { pick: named }), true);
  // Checked by the compiler only: each call is wrong, and is never made.
  const misspelt = { id: true, updatedat: true } as const;
  const inside = { id: true, lines: { sku: true, quantty: true } } as const;
  const wrong = (): void => {
    // @ts-expect-error a misspelt field
    equal(saved, saved, { omit: { updatedat: true } });
    // @ts-expect-error a misspelt field beside a correct one, in a mask written before the call
    equal(saved, saved, { omit: misspelt });
    // @ts-expect-error the same, in the elements of an array
    equal(saved, saved, { pick: inside });
    // @ts-expect-error a field that no type of the value has
    equal(either, saved, { omit: { updatedAt: true, kinds: true } });
    // @ts-expect-error one mask at most
    equal(saved, saved, { pick: { id: true }, omit: { id: true } });
    // @ts-expect-error a misspelt field beside a correct one, in the elements of an array
    equal(saved, saved, { pick: { lines: { sku: true, quantty: true } } });
    // @ts-expect-error a number has no field
    equal(1, 1, { pick: { a: true } });
  };
  assert.equal(typeof wrong, 'function');
});

// A value of any category: equal to itself and to its copy, in both directions, or what a hostile object throws.
function equalToItsCopy(value: unknown): void {
  assert.equal(equal(value, value), true);
  let copy: unknown;
  try {
    copy = twin(value);
  } catch (error) {
    // The copy could not read it: equal may throw the same, or answer.
    assert.ok(error instanceof HostileError || error instanceof TypeError, String(error));
    try {
      assert.equal(typeof equal(value, {}), 'boolean');
    } catch (thrown) {
      assert.ok(thrown instanceof HostileError || thrown instanceof TypeError, String(thrown));
    }
    return;
  }
  // Compared without deepEqual: a failing one would print a structure 10,000 levels deep, for minutes.
  assert.ok(equal(value, copy) && equal(copy, value), 'a value differs from its copy');
  assert.ok(equal(value, copy, SAME_VALUE), 'a value differs from its copy under SameValue');
  assert.equal(equal(value, [value]), false);
}

declareAdversarial(SUBPATH, 'equal', {
  boundary: (value) => {
    equalToItsCopy(value);
    for (const other of [undefined, null, 0, -0, Number.NaN, '', [], {}]) {
      assert.equal(equal(value, other), equal(other, value));
    }
  },
  structures: equalToItsCopy,
  hostile: (value) => {
    equalToItsCopy(value);
    try {
      assert.equal(equal(value, value, { symbols: true }), true);
      assert.equal(typeof equal(value, { a: 1 }, { symbols: true }), 'boolean');
    } catch (error) {
      assert.ok(error instanceof HostileError || error instanceof TypeError, String(error));
    }
  },
  unicode: (text) => {
    // Code units, never a normalization: a decomposed text differs from its composed form.
    assert.equal(equal(text, text.normalize('NFC')), text === text.normalize('NFC'));
    assert.equal(equal({ [text]: [text] }, { [text]: [text] }), true);
    assert.equal(equal({ [text]: 1 }, { [`${text}x`]: 1 }), false);
  },
  callbacks: { na: 'equal takes no callback; the equals method of a Temporal object belongs to the value compared' },
  async: { na: 'equal is synchronous and takes no signal' },
});
