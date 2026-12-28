// What the module does of what it is given, whatever that is: a patch, a path and the arrays of a value are read by
// their indexes and their fields, and nothing they hold under the name of a method is called. The judge is the same
// call on plain data; the names are those that the platform gives its arrays and its objects.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assertCovers, fc } from '@yaltaan/testing';

import { apply, diff, fromJsonPatch, invert, toJsonPatch, type JsonPatchIssue, type Operation } from './index.ts';

const BY_KEY = { keyOf: (element: unknown) => (element as { readonly id?: unknown }).id };

const isObject = (value: unknown): value is Record<PropertyKey, unknown> => typeof value === 'object' && value !== null;

/** `value` copied, with a trap under each name of the prototype of its arrays and of its objects. */
function armed<T>(value: T): T {
  if (!isObject(value)) {
    return value;
  }
  const copy = (Array.isArray(value) ? Array(value.length) : {}) as Record<PropertyKey, unknown>;
  for (const [key, held] of Object.entries(value)) {
    copy[key] = armed(held);
  }
  const names = Reflect.ownKeys(Array.isArray(value) ? Array.prototype : Object.prototype);
  for (const name of names.filter((key) => key !== 'length' && key !== '__proto__')) {
    const trap = (): never => assert.fail(`${String(name)} is called`);
    // The constructor of an array may say by what its copies are made.
    const held = name === 'constructor' ? { [Symbol.species]: trap } : trap;
    Object.defineProperty(copy, name, { value: held, configurable: true, writable: true });
  }
  return copy as T;
}

/** What a value holds in its indexes and its fields, without its traps; a hole stays one. */
function plain(value: unknown): unknown {
  if (!isObject(value)) {
    return value;
  }
  const entries = Object.entries(value).map(([key, held]) => [key, plain(held)]);
  return Object.assign(Array.isArray(value) ? Array(value.length) : {}, Object.fromEntries(entries));
}

/** Records of the prototype that `plain` gives. */
const OBJECTS = { noNullPrototype: true } as const;
const leaves = fc.constantFrom<unknown>(0, 1, 'a', null, true);
const sparse = fc.constantFrom<readonly unknown[]>([, 1], [1, , 2, ,], [, , { id: 1 }]);
const rows = fc.uniqueArray(
  fc.record({ id: fc.nat({ max: 7 }), a: fc.oneof(leaves, fc.array(leaves, { maxLength: 3 })) }, OBJECTS),
  { selector: ({ id }) => id, maxLength: 5, size: 'max' },
);
const documents = <T>(held: fc.Arbitrary<T>) =>
  fc.record({ rows, tags: fc.array(leaves, { maxLength: 4 }), held }, OBJECTS);
/** Two documents, the rows of the second those of the first in another order, some of them changed. */
const pairs = fc
  .tuple(documents(leaves), documents(leaves), fc.array(fc.nat(), { minLength: 5, maxLength: 5 }))
  .map(([a, b, drawn]) => {
    const mixed = a.rows.map((row, at) => [drawn[at]!, drawn[at]! % 3 === 0 ? { ...row, a: 'new' } : row] as const);
    return [a, { ...b, rows: mixed.sort(([x], [y]) => x - y).map(([, row]) => row) }] as const;
  });

test('law: no method of a value, of a patch nor of a path is called', () => {
  let moved = 0;
  fc.assert(
    fc.property(pairs, fc.constantFrom({}, BY_KEY), ([a, b], how) => {
      const options = { ...how, reversible: true };
      const patch = diff(a, b, options);
      moved += patch.some(({ op }) => op === 'move') ? 1 : 0;
      assert.deepEqual(plain(diff(armed(a), armed(b), options)), patch);
      assert.deepEqual(plain(apply(armed(a), armed(patch), how)), { ok: true, value: b });
      assert.deepEqual(plain(invert(armed(patch))), invert(patch));
      const written = toJsonPatch(patch, a, how);
      assert.deepEqual(plain(toJsonPatch(armed(patch), armed(a), how)), written);
      assert.ok(written.ok);
      const document = [
        { op: 'copy', from: '', path: '/copy' },
        { op: 'move', from: '/copy', path: '/moved' },
        { op: 'test', path: '/moved', value: a },
        { op: 'remove', path: '/moved' },
        ...written.value,
      ];
      const read = fromJsonPatch(armed(document), armed(a));
      assert.deepEqual(plain(read), fromJsonPatch(document, a));
      assert.ok(read.ok);
      assert.deepEqual(plain(apply(armed(a), read.value)), { ok: true, value: b });
    }),
    { numRuns: 200 },
  );
  assertCovers('patches that move an element', 200, moved, 0.25);
});

test('law: a hole of an array that is copied stays one, whatever its methods are', () => {
  fc.assert(
    fc.property(documents(sparse), (value) => {
      const { held } = value;
      const patch: readonly Operation[] = [{ op: 'add', path: ['held', held.length], value: 9 }];
      const expected = { ...value, held: held.concat(9) };
      assert.deepEqual(plain(apply(armed(value), armed(patch))), { ok: true, value: expected });
      const read = fromJsonPatch([{ op: 'copy', from: '/held', path: '/copy' }], armed(value));
      assert.deepEqual(plain(read), { ok: true, value: [{ op: 'add', path: ['copy'], value: held }] });
    }),
  );
});

test('an array is copied up to its length, whatever a Proxy says that it holds', () => {
  const value = new Proxy([1, 2], {
    getOwnPropertyDescriptor(target, key) {
      assert.notEqual(key, '2');
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  assert.deepEqual(apply(value, [{ op: 'add', path: [2], value: 9 }]), { ok: true, value: [1, 2, 9] });
});

test('an operation that fails leaves the value as it was, though its arrays give themselves for their copies', () => {
  const itself = (elements: unknown[]): unknown[] => {
    const own = () => elements;
    return Object.defineProperties(elements, {
      slice: { value: own },
      constructor: { value: Object.defineProperty(function () {}, Symbol.species, { value: own }) },
    });
  };
  const value = itself([1, 2]);
  const result = apply(value, [
    { op: 'replace', path: [0], value: 9 },
    { op: 'remove', path: [3] },
  ]);
  assert.equal(result.ok, false);
  assert.deepEqual([...value], [1, 2]);
});

test('table: a path of 64 segments is read, a longer one is refused by all that read a patch', () => {
  const nested = (depth: number, held: unknown): unknown =>
    Array.from({ length: depth }).reduce<unknown>((inner) => ({ a: inner }), held);
  const first: Operation = { op: 'add', path: ['b'], value: 0 };
  for (const [length, read] of [
    [64, true],
    [65, false],
    [100_000, false],
  ] as const) {
    const names = Array<string>(length - 1).fill('a');
    const value = nested(Math.min(length, 65) - 1, { a: 0 });
    const operations: readonly Operation[] = [
      { op: 'add', path: [...names, 'c'], value: 1 },
      { op: 'remove', path: [...names, 'a'], old: 0 },
      { op: 'replace', path: [...names, 'a'], value: 1, old: 0 },
    ];
    for (const operation of operations) {
      const patch: readonly Operation[] = [first, operation];
      const refused = { ok: false, error: { code: 'diff.malformed', path: [1, 'path'] } };
      const results: readonly { readonly ok: boolean }[] = [
        apply(value, patch),
        invert(patch),
        toJsonPatch(patch, value),
      ];
      for (const result of results) {
        assert.equal(result.ok, read);
        assert.ok(read || (assert.deepEqual(result, refused), true));
      }
    }
    const [long, short] = [`${'/a'.repeat(length - 1)}/a`, '/a'];
    const tooDeep = (field: string): JsonPatchIssue => ({
      code: 'path.too_deep',
      path: [1, field],
      params: { maximum: 64 },
    });
    const documents: readonly [unknown, 'path' | 'from'][] = [
      [{ op: 'replace', path: long, value: 1 }, 'path'],
      [{ op: 'remove', path: long }, 'path'],
      [{ op: 'test', path: long, value: 0 }, 'path'],
      [{ op: 'copy', from: short, path: long }, 'path'],
      [{ op: 'copy', from: long, path: '/c' }, 'from'],
      [{ op: 'move', from: long, path: '/c' }, 'from'],
    ];
    for (const [operation, field] of documents) {
      const result = fromJsonPatch([{ op: 'add', path: '/b', value: 0 }, operation], value);
      assert.deepEqual(result.ok ? true : result.error, read ? true : tooDeep(field));
    }
  }
});

test('an inherited operation is missing data', () => {
  const inherited = <T>(value: T): T[] => Object.setPrototypeOf(Array<T>(1), [value]);
  const virtual = new Proxy(Array(1), {
    get: (target, key) => (key === '0' ? 1 : Reflect.get(target, key)),
  });
  const put = (value: unknown) => toJsonPatch([{ op: 'add', path: ['a'], value }], {});
  assert.equal(put(virtual).ok, false);
  assert.equal(put({ length: 1 }).ok, true);
  const patch = inherited<Operation>({ op: 'add', path: ['a'], value: 1 });
  for (const result of [
    apply({}, patch),
    invert(patch),
    toJsonPatch(patch, {}),
    fromJsonPatch(inherited({ op: 'add', path: '/a', value: 1 }), {}),
  ]) {
    assert.deepEqual(result, { ok: false, error: { code: 'diff.malformed', path: [0] } });
  }
});
