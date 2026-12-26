// The laws of `diff` and `apply` on records. What `diff` finds is judged by `util.isDeepStrictEqual`, once `apply` has
// done it; what `apply` does, by a model that changes a deep copy of JSON in place, one operation after the other.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import {
  assertCovers,
  assertType,
  CallbackError,
  DEEP,
  declareAdversarial,
  fc,
  HostileError,
  WIDE,
  type Equal,
} from '@yaltaan/testing';

import { equal, type EqualOptions } from '../equal/index.ts';
import type { Path } from '../path/index.ts';
import type { Result } from '../result/index.ts';
import {
  apply,
  diff,
  fromJsonPatch,
  invert,
  type DiffOptions,
  type InvertIssue,
  type JsonPatchIssue,
  type Operation,
  type Patch,
  type PatchIssue,
} from './index.ts';

const SUBPATH = '@yaltaan/core/diff';
const SYMBOL = Symbol('s');
/** What `isDeepStrictEqual` compares: 0 and -0 differ, symbol keys count. */
const STRICT: EqualOptions = { equality: 'SameValue', symbols: true };
const REFUSED = ['__proto__', 'constructor', 'prototype'];

type Fields = Record<PropertyKey, unknown>;

class Money {
  readonly cents: number;
  constructor(cents: number) {
    this.cents = cents;
  }
}
const COINS = [new Money(1), new Money(2)];

/** A record of these fields, "__proto__" being one as any other. */
function record(entries: Iterable<readonly [PropertyKey, unknown]>): Fields {
  const made: Fields = {};
  for (const [key, value] of entries) {
    Object.defineProperty(made, key, { value, configurable: true, enumerable: true, writable: true });
  }
  return made;
}

const entriesOf = (value: object): [PropertyKey, unknown][] =>
  Reflect.ownKeys(value).map((key) => [key, (value as Fields)[key]]);

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype;

/** One date alone: `isDeepStrictEqual` tells two invalid ones apart before Node 24, where `diff` never does. */
const INVALID = new Date(Number.NaN);
const leaves = fc.oneof(
  fc.constantFrom<unknown>(0, -0, 1, Number.NaN, '', 'a', null, undefined, true, 1n, SYMBOL, ...COINS, Math.max),
  fc.constantFrom(0, 1, Number.NaN).map((time) => (Number.isNaN(time) ? INVALID : new Date(time))),
  fc.array(fc.constantFrom<unknown>(0, 1, { a: 1 }), { maxLength: 2 }),
  fc.constantFrom(1, 2).map((size) => new Map([['size', { size }]])),
  fc.constantFrom(1, 2).map((size) => new Set([size])),
);
const keys = fc.oneof(
  { weight: 40, arbitrary: fc.constantFrom<PropertyKey>('a', 'b', 'c', '0', 'toString', SYMBOL) },
  { weight: 1, arbitrary: fc.constantFrom<PropertyKey>(...REFUSED) },
);
/** Values of these leaves, most of them records of records. */
function drawnRecords(key: fc.Arbitrary<PropertyKey>, leaf: fc.Arbitrary<unknown>): fc.Arbitrary<unknown> {
  const recordOf = (field: fc.Arbitrary<unknown>, minLength: number): fc.Arbitrary<unknown> =>
    fc.array(fc.tuple(key, field), { minLength, maxLength: 5, size: 'max' }).map(record);
  let value = leaf;
  for (let level = 0; level < 2; level += 1) {
    value = fc.oneof(
      { withCrossShrink: true },
      { weight: 1, arbitrary: leaf },
      { weight: 2, arbitrary: recordOf(value, 0) },
    );
  }
  return fc.oneof(
    { withCrossShrink: true },
    { weight: 1, arbitrary: leaf },
    { weight: 9, arbitrary: recordOf(value, 2) },
  );
}
const values = drawnRecords(keys, leaves);
const json = drawnRecords(
  fc.constantFrom<PropertyKey>('a', 'b', 'c', '0', 'toString'),
  fc.constantFrom<unknown>(0, 1, 'a', null, true, []),
);

/** `x` with some of its places taken from `y`: what an edit leaves is the same reference. */
function edited(x: unknown, y: unknown, coin: () => number): unknown {
  if (!isFields(x) || !isFields(y)) {
    return coin() < 0.4 ? y : x;
  }
  const names = new Set([...Reflect.ownKeys(x), ...Reflect.ownKeys(y)]);
  return record(
    [...names].flatMap((name): [PropertyKey, unknown][] => {
      const [mine, other] = [Object.hasOwn(x, name), Object.hasOwn(y, name)];
      if (mine && other) {
        return [[name, edited(x[name], y[name], coin)]];
      }
      return coin() < 0.5 === mine ? [[name, mine ? x[name] : y[name]]] : [];
    }),
  );
}
const pairsOf = (drawn: fc.Arbitrary<unknown>): fc.Arbitrary<[unknown, unknown]> =>
  fc
    .tuple(drawn, drawn, fc.infiniteStream(fc.double({ min: 0, max: 1, noNaN: true })), fc.nat(3))
    .map(([x, y, coins, mixed]) => [x, mixed > 0 ? edited(x, y, () => coins.next().value as number) : y]);
const pairs = pairsOf(values);

function deepFreeze<T>(value: T): T {
  if ((isFields(value) || Array.isArray(value)) && !Object.isFrozen(value)) {
    Object.freeze(value);
    entriesOf(value).forEach(([, held]) => deepFreeze(held));
  }
  return value;
}

function applied(patch: readonly Operation[], value: unknown): unknown {
  const result = apply(value, patch);
  assert.ok(result.ok, result.ok ? '' : result.error.code);
  return result.value;
}

/** Each place of `value`, with what it holds, the whole first; those of records only. */
function* placesOf(value: unknown, path: Path = []): Generator<[Path, unknown]> {
  yield [path, value];
  if (isFields(value)) {
    for (const [key, held] of entriesOf(value)) {
      yield* placesOf(held, [...path, key as string]);
    }
  }
}

const startsWith = (path: Path, start: Path): boolean => start.every((segment, index) => path[index] === segment);

test('law: the patch from a to b makes b of a, and changes neither', () => {
  let nested = 0;
  fc.assert(
    fc.property(pairs, ([a, b]) => {
      const patch = deepFreeze(diff(deepFreeze(a), deepFreeze(b), STRICT));
      nested += patch.some(({ path }) => path.length > 1) ? 1 : 0;
      const result = applied(patch, a);
      assert.ok(isDeepStrictEqual(result, b), 'not b');
    }),
    { numRuns: 1000 },
  );
  assertCovers('patches with an operation under a field', 1000, nested, 0.178);
});

test('law: the patch is empty when the two are equal, and only then, whatever `equal` is told', () => {
  const how = fc.record<EqualOptions>(
    { equality: fc.constantFrom('SameValue', 'SameValueZero'), symbols: fc.boolean() },
    { requiredKeys: [] },
  );
  fc.assert(
    fc.property(pairs, how, ([a, b], options) => {
      const patch = diff(a, b, options);
      assert.equal(patch.length === 0, equal(a, b, options));
      assert.ok(equal(applied(patch, a), b, options));
      assert.deepEqual(diff(a, a, options), []);
    }),
    { numRuns: 1000 },
  );
});

test('law: each operation is needed, and none is under another one', () => {
  fc.assert(
    fc.property(pairs, ([a, b]) => {
      const patch = diff(a, b, STRICT);
      patch.forEach(({ path }, left) => {
        const others = patch.filter((_, index) => index !== left);
        const result = apply(a, others);
        assert.ok(!result.ok || !equal(result.value, b, STRICT));
        assert.ok(!others.some((other) => startsWith(other.path, path)));
      });
    }),
  );
});

test('law: what no operation goes through keeps its reference, and the operations of apart places commute', () => {
  fc.assert(
    fc.property(pairs, ([a, b]) => {
      const patch = diff(a, b, STRICT);
      const result = applied(patch, a);
      const after = new Map([...placesOf(result)].map(([path, held]) => [path.map(String).join('/'), held]));
      for (const [path, held] of placesOf(a)) {
        if (!patch.some((operation) => startsWith(operation.path, path) || startsWith(path, operation.path))) {
          assert.ok(Object.is(after.get(path.map(String).join('/')), held));
        }
      }
      // In an array, an operation moves the elements after its own.
      if (patch.every(({ path }) => path.every((segment) => typeof segment !== 'number'))) {
        assert.ok(isDeepStrictEqual(applied(patch.toReversed(), a), result));
      }
      assert.ok(patch.length > 0 || Object.is(result, a));
    }),
  );
});

test('law: a patch of JSON is JSON', () => {
  fc.assert(
    fc.property(pairsOf(json), ([a, b]) => {
      const patch = diff(a, b);
      const sent = JSON.parse(JSON.stringify(patch)) as Patch;
      assert.deepEqual(sent, patch);
      assert.deepEqual(applied(sent, a), b);
    }),
  );
});

/** What an operation does, by the letter, to a deep copy of the value; or the position of the first it cannot do. */
function model(patch: readonly Operation[], value: unknown): { value: unknown } | { failed: number } {
  const root: Fields = { value: structuredClone(value) };
  for (const [index, operation] of patch.entries()) {
    const steps = ['value', ...(operation.path as string[])];
    const last = steps.pop()!;
    const parent = steps.reduce<unknown>((held, step) => (isFields(held) ? held[step] : undefined), root);
    const there = isFields(parent) && Object.hasOwn(parent, last);
    const wrong = operation.op === 'add' ? there : !there || (operation.op === 'remove' && parent === root);
    if (!isFields(parent) || operation.path.some((step) => REFUSED.includes(String(step))) || wrong) {
      return { failed: index };
    }
    if (operation.op === 'remove') {
      delete parent[last];
    } else {
      parent[last] = structuredClone((operation as { value: unknown }).value);
    }
  }
  return { value: root['value'] };
}

const draws = fc.record({
  op: fc.constantFrom('add', 'remove', 'replace'),
  value: json,
  place: fc.nat(),
  // What the path takes besides the place: a field to add to it, most often.
  more: fc.oneof(
    { weight: 20, arbitrary: fc.constantFrom('a', 'b', 'c', '0', 'toString') },
    { weight: 1, arbitrary: fc.constantFrom(...REFUSED) },
  ),
  longer: fc.integer({ min: 0, max: 9 }),
});

/** A patch whose operations mostly find the place they ask for, in what the ones before them leave. */
const drifting = fc
  .tuple(json, fc.array(draws, { maxLength: 5, size: 'max' }))
  .map(([value, drawn]): [unknown, readonly Operation[]] => {
    const patch: Operation[] = [];
    let current: { value: unknown } = { value };
    for (const { op, value: added, place, more, longer } of drawn) {
      const places = [...placesOf(current.value)].filter(([, held]) => op !== 'add' || isFields(held));
      const at = places.length === 0 ? [] : places[place % places.length]![0];
      const path = (op === 'add') === longer > 0 ? [...at, more] : at;
      patch.push(op === 'remove' ? { op, path } : { op, path, value: added });
      const next = model(patch.slice(-1), current.value);
      current = 'value' in next ? next : current;
    }
    return [value, patch];
  });

test('law: a patch drawn at random does what the model does, or stops at the same operation', () => {
  let done = 0;
  fc.assert(
    fc.property(drifting, ([value, patch]) => {
      const result = apply(deepFreeze(value), deepFreeze(patch));
      const expected = model(patch, value);
      if ('failed' in expected) {
        assert.ok(!result.ok && result.error.code !== 'diff.malformed');
        assert.equal(result.error.params.operation, expected.failed);
        assert.equal(result.error.path, patch[expected.failed]!.path);
      } else {
        done += patch.length > 2 ? 1 : 0;
        assert.deepEqual(result, { ok: true, value: expected.value });
      }
    }),
    { numRuns: 1000 },
  );
  assertCovers('patches of three operations or more, all done', 1000, done, 0.151);
});

test('a patch names each field that changes, and takes whole what is no record', () => {
  const at = new Date(0);
  const before = { name: 'Ada', role: { admin: true, since: at }, tags: ['a'], note: undefined, old: 1 };
  const after = { name: 'Ada', role: { admin: false, since: new Date(1) }, tags: ['b'], fresh: 2 };
  assert.deepEqual(diff<unknown>(before, after), [
    { op: 'replace', path: ['role', 'admin'], value: false },
    { op: 'replace', path: ['role', 'since'], value: after.role.since },
    { op: 'replace', path: ['tags', 0], value: 'b' },
    { op: 'remove', path: ['note'] },
    { op: 'remove', path: ['old'] },
    { op: 'add', path: ['fresh'], value: 2 },
  ]);
  assert.deepEqual(diff({ a: undefined }, {}), [{ op: 'remove', path: ['a'] }]);
  assert.deepEqual(diff({}, { a: undefined }), [{ op: 'add', path: ['a'], value: undefined }]);
  assert.deepEqual(diff({ a: undefined }, { a: null }), [{ op: 'replace', path: ['a'], value: null }]);
  // Of two kinds, or no records: the whole is a place too.
  assert.deepEqual(diff({ a: 1 }, [1]), [{ op: 'replace', path: [], value: [1] }]);
  assert.deepEqual(diff(1, 2), [{ op: 'replace', path: [], value: 2 }]);
  assert.deepEqual(diff(COINS[0], new Money(1)), [{ op: 'replace', path: [], value: new Money(1) }]);
});

test('zeros, NaN and symbol keys differ as `equal` is told', () => {
  assert.deepEqual(diff({ a: 0, b: Number.NaN }, { a: -0, b: Number.NaN }), []);
  assert.deepEqual(diff({ a: INVALID }, { a: new Date(Number.NaN) }, STRICT), []);
  assert.deepEqual(diff({ a: 0 }, { a: -0 }, { equality: 'SameValue' }), [{ op: 'replace', path: ['a'], value: -0 }]);
  assert.deepEqual(diff({ [SYMBOL]: 1 }, { [SYMBOL]: 2 }), []);
  assert.deepEqual(diff({ [SYMBOL]: 1 }, { [SYMBOL]: 2 }, { symbols: true }), [
    { op: 'replace', path: [SYMBOL], value: 2 },
  ]);
  const boxes = [new Map([['a', 0]]), new Map([['a', -0]])];
  assert.equal(diff(boxes[0], boxes[1]).length, 0);
  assert.equal(diff(boxes[0], boxes[1], { equality: 'SameValue' }).length, 1);
  assert.throws(() => diff({}, {}, { equality: 'loose' as never }), TypeError);
  assert.throws(() => diff({}, {}, { symbols: 1 as never }), TypeError);
});

test('a dictionary without prototype is a record, and stays one', () => {
  const dictionary = Object.assign(Object.create(null) as Fields, { a: 1, b: { c: 1 } });
  assert.deepEqual(diff(dictionary, { a: 1, b: { c: 1 } }), []);
  assert.deepEqual(diff({ a: 1, b: { c: 2 } }, dictionary), [{ op: 'replace', path: ['b', 'c'], value: 1 }]);
  const changed = applied([{ op: 'add', path: ['toString'], value: 2 }], dictionary) as Fields;
  assert.equal(Object.getPrototypeOf(changed), null);
  assert.deepEqual(Object.keys(changed), ['a', 'b', 'toString']);
  assert.equal(changed['b'], dictionary['b']);
});

test('a record with a field that no path may write is replaced whole, at the place that holds it', () => {
  for (const key of REFUSED) {
    const [a, b] = [1, 2].map((value): Fields => ({ kept: 0, car: record([[key, { deep: value }]]) })) as [
      Fields,
      Fields,
    ];
    const replaced: readonly Operation[] = [{ op: 'replace', path: ['car'], value: b['car'] }];
    assert.deepEqual(diff(a, b), replaced);
    assert.deepEqual(applied(replaced, a), b);
    // Its arrival and its departure too: neither is a place.
    assert.deepEqual(diff({ ...a, car: {} }, b), replaced);
    assert.deepEqual(diff(a, { ...b, car: {} }), [{ op: 'replace', path: ['car'], value: {} }]);
    // Equal, there is nothing to say, and the rest is walked.
    assert.deepEqual(diff({ ...a, kept: 1 }, { ...structuredClone(a), kept: 2 }), [
      { op: 'replace', path: ['kept'], value: 2 },
    ]);
  }
});

function chain(depth: number, leaf: unknown, side = 0): unknown {
  let node = leaf;
  for (let level = 0; level < depth; level += 1) {
    node = { child: node, side };
  }
  return node;
}

test('no path is longer than 64 segments: what is deeper is replaced whole', () => {
  const [a, b] = [chain(DEEP, 1), chain(DEEP, 2)];
  const patch = diff(a, b);
  assert.deepEqual(
    patch.map(({ op, path }) => [op, path.length]),
    [['replace', 64]],
  );
  assert.ok(equal(applied(patch, a), b));
  assert.equal(diff(chain(64, 1), chain(64, 2))[0]!.path.length, 64);
  assert.equal(diff(chain(65, 1), chain(65, 2))[0]!.path.length, 64);
  // A change at each level: one operation for each of the first 64, and one for all the others.
  assert.equal(diff(a, chain(DEEP, 1, 1)).length, 65);
  assert.deepEqual(diff(chain(500, 1), structuredClone(chain(500, 1))), []);
});

test('a record that holds itself is refused, where the walk goes round', () => {
  const ring = (length: number, name: string): Fields => {
    const links = Array.from({ length }, (): Fields => ({ name }));
    links.forEach((link, index) => (link['next'] = links[(index + 1) % length]));
    return links[0]!;
  };
  assert.throws(() => diff(ring(1, 'a'), ring(1, 'b')), TypeError);
  assert.throws(() => diff(ring(3, 'a'), ring(2, 'a')), TypeError);
  assert.throws(() => diff({ held: ring(2, 'a') }, { held: ring(5, 'b') }), TypeError);
  const one = ring(2, 'a');
  assert.deepEqual(diff(one, one), []);
  // Taken whole, it is not walked.
  assert.deepEqual(diff({}, { one }), [{ op: 'add', path: ['one'], value: one }]);
  // The same record at several places is no cycle.
  const shared = { a: 1 };
  assert.equal(diff({ left: shared, right: { shared } }, { left: { a: 2 }, right: { shared: { a: 3 } } }).length, 2);
});

test('a record held at many places is walked at each of them, up to 10,000 times in all', () => {
  const shared = { a: 1 };
  const many = (count: number, value: unknown): Fields =>
    record(Array.from({ length: count }, (_, index) => [`k${index}`, value]));
  const lengths = (count: number): number[] =>
    diff(many(count, shared), many(count, { a: 2 })).map(({ path }) => path.length);
  assert.ok(lengths(10_001).every((length) => length === 2));
  assert.deepEqual(lengths(10_003).slice(10_000), [2, 1, 1]);
  const tower = (leaf: number): unknown =>
    Array.from({ length: 50 }).reduce<unknown>((held) => ({ left: held, right: held }), { leaf });
  const patch = diff(tower(1), tower(2));
  assert.ok(patch.length < 20_000);
  assert.ok(equal(applied(patch, tower(1)), tower(2)));
  assert.deepEqual(diff(tower(1), tower(1)), []);
});

test('each getter is read once', () => {
  let read = 0;
  const counted = Object.defineProperty({}, 'a', { enumerable: true, get: () => (read += 1) });
  assert.deepEqual(diff(counted, { a: 1, b: 2 }), [{ op: 'add', path: ['b'], value: 2 }]);
  assert.equal(read, 1);
  assert.deepEqual(applied([{ op: 'add', path: ['b'], value: 0 }], counted), { a: 2, b: 0 });
  assert.equal(read, 2);
});

/** What `apply` answers for one operation: the value, or the code of the issue and its index. */
function answer(operation: unknown, value: unknown): unknown {
  const result = apply(value, [operation] as readonly Operation[]);
  if (result.ok) {
    return result.value;
  }
  const { code, path } = result.error;
  return code === 'diff.malformed' ? [code, ...path] : [code, result.error.params.index];
}

test('table: what each operation does at a place held, missing, or that cannot be', () => {
  const value = { a: { b: 1 }, list: [1], none: undefined };
  const rows: readonly [Path, add: unknown, remove: unknown, replace: unknown][] = [
    [[], ['diff.conflict', 0], ['path.missing', 0], 9],
    [['a'], ['diff.conflict', 0], { list: [1], none: undefined }, { ...value, a: 9 }],
    [['none'], ['diff.conflict', 0], { a: { b: 1 }, list: [1] }, { ...value, none: 9 }],
    [['c'], { ...value, c: 9 }, ['path.missing', 0], ['path.missing', 0]],
    [['a', 'b'], ['diff.conflict', 1], { ...value, a: {} }, { ...value, a: { b: 9 } }],
    [['a', 'c'], { ...value, a: { b: 1, c: 9 } }, ['path.missing', 1], ['path.missing', 1]],
    ...(
      [
        [['c', 'd'], 'path.missing', 0],
        [['toString', 'name'], 'path.missing', 0],
        [['a', 'b', 'c'], 'path.not_traversable', 2],
        [['none', 'c'], 'path.not_traversable', 1],
        [['list', '0'], 'path.not_traversable', 1],
        [[0], 'path.not_traversable', 0],
        [[{ key: 'a' }], 'path.not_traversable', 0],
        [[null], 'path.not_traversable', 0],
        [['__proto__'], 'path.forbidden_segment', 0],
        [['a', 'constructor'], 'path.forbidden_segment', 1],
        [['c', 'd', 'prototype', 'e'], 'path.forbidden_segment', 2],
      ] as const
    ).map(([path, ...issue]): [Path, unknown, unknown, unknown] => [path as Path, issue, issue, issue]),
  ];
  for (const [path, add, remove, replace] of rows) {
    assert.deepEqual(answer({ op: 'add', path, value: 9, at: 0 }, value), add, `add ${String(path)}`);
    assert.deepEqual(answer({ op: 'remove', path }, value), remove, `remove ${String(path)}`);
    assert.deepEqual(answer({ op: 'replace', path, value: 9 }, value), replace, `replace ${String(path)}`);
  }
});

test('table: an operation that is none is refused, at its place in the patch', () => {
  const rows: readonly [unknown, ...string[]][] = [
    [null],
    [undefined],
    ['add'],
    [7],
    [{}, 'op'],
    [{ op: 'copy', path: ['a'] }, 'op'],
    [{ op: ['add'], path: ['a'], value: 1 }, 'op'],
    [{ op: 'add', value: 1 }, 'path'],
    [{ op: 'remove', path: 'a' }, 'path'],
    [{ op: 'replace', path: { length: 1, 0: 'a' }, value: 1 }, 'path'],
    [{ op: 'add', path: ['b'] }, 'value'],
    [{ op: 'replace', path: ['a'] }, 'value'],
  ];
  for (const [operation, ...fault] of rows) {
    assert.deepEqual(answer(operation, { a: 1 }), ['diff.malformed', 0, ...fault]);
  }
  for (const patch of [null, undefined, {}, 'add', { length: 1 }]) {
    assert.deepEqual(apply(1, patch as never), { ok: false, error: { code: 'diff.malformed', path: [] } });
  }
  const second = apply({ a: 1 }, [{ op: 'remove', path: ['a'] }, {}] as never);
  assert.deepEqual(second, { ok: false, error: { code: 'diff.malformed', path: [1, 'op'] } });
});

test('a wide record is copied once, whatever the number of its fields that change', () => {
  const [a, b] = [0, 1].map((step) => record(Array.from({ length: WIDE }, (_, index) => [`k${index}`, index + step])));
  const patch = diff(a, b);
  assert.equal(patch.length, WIDE);
  assert.deepEqual(applied(patch, a), b);
});

test('an issue gives the path and the position of its operation', () => {
  const path = ['a', 'constructor'];
  const removed: Operation = { op: 'remove', path: ['a'] };
  assert.deepEqual(apply({ a: 1 }, [removed, { op: 'remove', path }]), {
    ok: false,
    error: { code: 'path.forbidden_segment', path, params: { index: 1, segment: 'constructor', operation: 1 } },
  });
  assert.deepEqual(apply({ a: 1 }, [removed, removed]), {
    ok: false,
    error: { code: 'path.missing', path: ['a'], params: { index: 0, operation: 1 } },
  });
});

test('a value of the patch changed by a later operation is copied too, and a field may take any name', () => {
  const value = deepFreeze({ b: { c: 1 } });
  const patch = deepFreeze<readonly Operation[]>([
    { op: 'add', path: ['a'], value },
    { op: 'replace', path: ['a', 'b', 'c'], value: 2 },
    { op: 'add', path: ['a', 'b', 'toString'], value: 3 },
  ]);
  const result = applied(patch, {}) as { a: { b: Fields } };
  assert.deepEqual(result.a.b, { c: 2, toString: 3 });
  // What the copy keeps: symbol keys, and a "__proto__" that is a field.
  const odd = record([
    ['__proto__', 1],
    [SYMBOL, 2],
  ]);
  const changed = applied([{ op: 'add', path: ['a'], value: 0 }], odd) as Fields;
  assert.deepEqual(entriesOf(changed), [
    ['__proto__', 1],
    ['a', 0],
    [SYMBOL, 2],
  ]);
  assert.equal(Object.getPrototypeOf(changed), Object.prototype);
});

interface Draft {
  readonly title: string;
  readonly note?: string;
  readonly tags: readonly string[];
  readonly state: { readonly kind: 'new' } | { readonly kind: 'sent'; readonly at: number };
}

test('types: a patch says the type of the values it is between, and what is applied is of this type', () => {
  type Applied<T> = Result<T, PatchIssue>;
  const [a, b]: [Draft, Draft] = [
    { title: 'a', tags: [], state: { kind: 'new' } },
    { title: 'b', note: '', tags: ['x'], state: { kind: 'sent', at: 1 } },
  ];
  const patch = diff(a, b);
  assertType<Equal<typeof patch, Patch<Draft>>>();
  const result = apply(a, patch);
  assertType<Equal<typeof result, Applied<Draft>>>();
  assert.deepEqual(result, { ok: true, value: b });
  // A value that is known to hold more, or to lack what is optional, is a draft as well.
  const [known, bare] = [{ ...b, note: 'n', more: 1 }, { title: 'a', tags: ['y'], state: { kind: 'new' } } as const];
  const [onKnown, onBare] = [apply(known, patch), apply(bare, patch)];
  assertType<Equal<typeof onKnown, Applied<Draft>>>();
  assertType<Equal<typeof onBare, Applied<Draft>>>();
  const generic = <T>(x: T, y: T): Applied<T> => apply(x, diff(x, y));
  assert.deepEqual(generic(a, b), { ok: true, value: b });

  // The type is found from both values: the one that the other is of too.
  const [fixed, open]: [string[], readonly string[]] = [['a'], ['b']];
  const [narrow, wide]: [{ a: number }, { a: number; b?: string }] = [{ a: 1 }, { a: 2, b: '' }];
  const [ofLists, ofRecords, ofTexts] = [diff(fixed, open), diff(narrow, wide), diff('a' as const, 'b' as const)];
  assertType<Equal<typeof ofLists, Patch<readonly string[]>>>();
  assertType<Equal<typeof ofRecords, Patch<{ a: number }>>>();
  assertType<Equal<typeof ofTexts, Patch<'a' | 'b'>>>();
  const price = { price: 1 };
  // @ts-expect-error a price that becomes a text is no price any more
  diff(price, { price: '2' });
  const turned = apply(price, diff<{ price: number | string }>(price, { price: '2' }));
  assertType<Equal<typeof turned, Applied<{ price: number | string }>>>();
  const unlike = diff<unknown>(1, 'a');
  assertType<Equal<typeof unlike, Patch>>();

  // A patch between two drafts is one between two of anything a draft is, and no patch of less.
  const titled: Patch<{ readonly title: string }> = patch;
  const any: Patch = patch;
  // @ts-expect-error between two values with a title, a draft may lose the rest
  const back: Patch<Draft> = titled;
  const inferred: Patch<Draft> = diff({ title: 'a', tags: [], state: { kind: 'new' } }, a);
  assert.deepEqual([any, back, inferred], [patch, patch, []]);
});

test('types: operations written by hand or read from outside make nothing known', () => {
  const value = { a: 1 };
  const operations: Operation[] = [{ op: 'replace', path: ['a'], value: '2' }];
  const [written, literal, read, other] = [
    apply(value, operations),
    apply(value, [{ op: 'remove', path: ['a'] }]),
    apply(value, JSON.parse('[]') as Patch),
    apply(value, diff({ a: '' }, { a: 'b' })),
  ];
  assertType<Equal<typeof written | typeof literal | typeof read | typeof other, Result<unknown, PatchIssue>>>();
  // @ts-expect-error no array of operations says what it changes
  const patch: Patch<typeof value> = operations;
  // @ts-expect-error nor does what waits for the result
  const result: Result<typeof value, PatchIssue> = apply(value, operations);
  // @ts-expect-error nor an argument
  apply<typeof value>(value, operations);
  assert.deepEqual([patch, result], [operations, { ok: true, value: { a: '2' } }]);

  const [turned, back, from] = [invert(operations), invert(diff(value, value)), fromJsonPatch([], value)];
  assertType<Equal<typeof turned, Result<Patch, InvertIssue>>>();
  assertType<Equal<typeof back, Result<Patch<{ a: number }>, InvertIssue>>>();
  assertType<Equal<typeof from, Result<Patch, JsonPatchIssue>>>();
  assertType<Equal<keyof DiffOptions, 'equality' | 'keyOf' | 'reversible' | 'symbols'>>();
  // @ts-expect-error the patch comes first
  apply([], { a: 1 });
  // @ts-expect-error an operation that adds has a value
  apply({}, [{ op: 'add', path: ['a'] }]);
});

const onlyHostile = (run: () => void): void => {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof HostileError || error instanceof TypeError, String(error));
  }
};

declareAdversarial(SUBPATH, 'diff', {
  boundary: (value) => {
    assert.deepEqual(diff(value, value), []);
    const patch = diff({ value: 'other' }, { value });
    assert.ok(equal(applied(patch, { value: 'other' }), { value }));
  },
  structures: (value) => {
    assert.deepEqual(diff(value, value), []);
    assert.deepEqual(diff({ value }, { value: 1 }), [{ op: 'replace', path: ['value'], value: 1 }]);
    assert.ok(equal(applied(diff({}, value), {}), value));
  },
  hostile: (value) => {
    onlyHostile(() => {
      assert.ok(equal(applied(diff({ a: { b: 1 } }, { a: value }), { a: { b: 1 } }), { a: value }));
      assert.ok(equal(applied(diff({ a: value }, { a: { b: 1 } }), { a: value }), { a: { b: 1 } }));
    });
    assert.equal(({} as Fields)['polluted'], undefined);
  },
  unicode: (text) => {
    const patch = diff({ [text]: 1, kept: text }, { [text]: 2, kept: text });
    if (!REFUSED.includes(text)) {
      assert.deepEqual(patch, [{ op: 'replace', path: [text], value: 2 }]);
    }
  },
  callbacks: (keyOf) => {
    const [a, b] = [[{ id: 1 }, { id: 2 }], [{ id: 2 }]];
    let patch: Patch;
    try {
      patch = diff(a, b, { keyOf });
    } catch (error) {
      // Only what the callback throws comes out.
      assert.ok(error instanceof CallbackError || typeof error === 'string', String(error));
      return;
    }
    const result = apply(a, patch, { keyOf });
    assert.ok(!result.ok || Array.isArray(result.value));
  },
  async: { na: 'diff is synchronous' },
});

declareAdversarial(SUBPATH, 'apply', {
  boundary: (value) => {
    assert.ok(Object.is(applied([], value), value));
    assert.ok(Object.is(applied([{ op: 'replace', path: [], value }], 'other'), value));
    assert.equal(apply({}, [value] as never).ok, false);
    assert.equal(apply({ a: 1 }, [{ op: 'remove', path: ['a', value] }] as never).ok, false);
  },
  structures: (value) => {
    const changed = applied([{ op: 'add', path: ['b'], value: 1 }], { a: value }) as Fields;
    assert.equal(changed['a'], value);
  },
  hostile: (value) => {
    onlyHostile(() => assert.equal(apply({}, [value] as never).ok, false));
    onlyHostile(() => {
      const patch: readonly Operation[] = [{ op: 'add', path: ['added'], value }];
      const result = apply(value, patch);
      assert.ok(!result.ok || (result.value as Fields)['added'] === value);
    });
    assert.equal(({} as Fields)['polluted'], undefined);
    assert.equal(({} as Fields)['added'], undefined);
  },
  unicode: (text) => {
    const result = apply({}, [{ op: 'add', path: [text], value: 1 }]);
    assert.equal(result.ok, !REFUSED.includes(text));
  },
  callbacks: (keyOf) => {
    try {
      const result = apply([{ id: 1 }, { id: 2 }], [{ op: 'move', path: [{ key: true }], to: 0 }], { keyOf });
      assert.ok(!result.ok || (result.value as unknown[]).length === 2);
    } catch (error) {
      assert.ok(error instanceof CallbackError || typeof error === 'string', String(error));
    }
  },
  async: { na: 'apply is synchronous' },
});
