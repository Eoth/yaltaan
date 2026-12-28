import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  assertType,
  CallbackError,
  declareAdversarial,
  fc,
  HostileError,
  isRefusedName,
  type Equal,
} from '@yaltaan/testing';

import type { FoundAt, Path, ValidPath } from '../path/index.ts';
import type { Result } from '../result/index.ts';
import { get, has, remove, set, update, type AccessIssue, type WriteIssue, type WriteOptions } from './index.ts';

const SUBPATH = '@yaltaan/core/object';
const SYMBOL = Symbol('s');

// Values of records and arrays, and paths drawn half from the places a value has, half from the segments that may or
// may not fit, so that every law meets present, missing and mismatched segments.
const segments = fc.constantFrom<string | number | symbol>('a', 'b', '0', 0, 1, 2, SYMBOL);
const data: fc.Arbitrary<unknown> = fc.letrec((tie) => ({
  value: fc.oneof(
    { depthSize: 'small' },
    fc.integer(),
    fc.constant(undefined),
    fc.constant(null),
    fc.array(tie('value'), { maxLength: 3 }),
    fc.dictionary(fc.constantFrom('a', 'b', '0'), tie('value'), { maxKeys: 3 }),
    fc
      .tuple(fc.dictionary(fc.constantFrom('a', 'b'), tie('value'), { maxKeys: 2 }), tie('value'))
      .map(([record, value]) => Object.assign(record, { [SYMBOL]: value })),
  ),
})).value;

/** A value the compiler knows nothing of, which any path may enter. */
const raw = (value: unknown): unknown => value;

/** A path of `value` drawn by walking it, `steps` picking the field or element at each level. */
function walk(value: unknown, steps: readonly number[]): Path {
  const path: (string | number | symbol)[] = [];
  let current = value;
  for (const step of steps) {
    if (typeof current !== 'object' || current === null) {
      break;
    }
    const keys: (string | number | symbol)[] = Array.isArray(current)
      ? current.map((_, index) => index)
      : Reflect.ownKeys(current);
    if (keys.length === 0) {
      break;
    }
    const key = keys[step % keys.length]!;
    path.push(key);
    current = (current as Record<PropertyKey, unknown>)[key];
  }
  return path;
}

const valueAndPath = fc
  .tuple(data, fc.array(fc.nat(), { maxLength: 4 }), fc.array(segments, { maxLength: 3 }), fc.boolean())
  .map(([value, steps, drawn, walked]): [unknown, Path] => [value, walked ? walk(value, steps) : drawn]);

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Reflect.ownKeys(value)) {
      deepFreeze((value as Record<PropertyKey, unknown>)[key]);
    }
  }
  return value;
}

/** What `path` reaches in `value`, level by level: the containers, then the value at the end. */
function along(value: unknown, path: Path): unknown[] {
  const levels = [value];
  for (const segment of path) {
    levels.push((levels[levels.length - 1] as Record<PropertyKey, unknown>)[segment as PropertyKey]);
  }
  return levels;
}

// Every key of each container along the path, but the one the path follows, holds the same value in the copy.
function assertShared(before: unknown, after: unknown, path: Path): void {
  const old = along(before, path);
  const copied = along(after, path);
  path.forEach((segment, depth) => {
    const container = old[depth] as Record<PropertyKey, unknown>;
    for (const key of Reflect.ownKeys(container)) {
      if (key !== segment && key !== 'length' && !(Array.isArray(container) && Number(key) === segment)) {
        assert.ok(Object.is((copied[depth] as Record<PropertyKey, unknown>)[key], container[key]), String(key));
      }
    }
  });
}

test('laws: what set writes, get reads back, and set copies only the containers along the path', () => {
  fc.assert(
    fc.property(valueAndPath, data, ([value, path], next) => {
      const written = set(deepFreeze(value), path, next);
      if (!written.ok) {
        return;
      }
      assert.deepEqual(get(written.value, path), { ok: true, value: next });
      if (path.length > 0 && has(value, path)) {
        assertShared(value, written.value, path);
      }
    }),
  );
});

test('laws: set of the value a path holds, and update by the identity, give back the value itself', () => {
  fc.assert(
    fc.property(valueAndPath, ([value, path]) => {
      const current = get(deepFreeze(value), path);
      const same = update(value, path, (held) => held);
      const rewritten = set(value, path, current.ok ? current.value : undefined);
      if (current.ok) {
        assert.ok(same.ok && same.value === value);
        assert.ok(rewritten.ok && rewritten.value === value);
      } else {
        assert.equal(same.ok, false);
      }
    }),
  );
});

test('laws: update applies its change once to what get reads, and fails where get fails', () => {
  fc.assert(
    fc.property(valueAndPath, data, ([value, path], next) => {
      const read = get(deepFreeze(value), path);
      const calls: unknown[] = [];
      const updated = update(value, path, (held) => {
        calls.push(held);
        return next;
      });
      if (read.ok) {
        assert.deepEqual(calls, [read.value]);
        assert.deepEqual(updated, set(value, path, next));
      } else {
        assert.deepEqual(calls, []);
        assert.deepEqual(updated, read);
      }
    }),
  );
});

test('laws: has is get(…).ok, and a failure names the first segment where the walk stopped', () => {
  fc.assert(
    fc.property(valueAndPath, ([value, path]) => {
      const read = get(value, path);
      assert.equal(has(value, path), read.ok);
      if (!read.ok) {
        const { index } = read.error.params;
        assert.ok(index < path.length);
        assert.equal(read.error.path, path);
        assert.ok(get(value, path.slice(0, index)).ok);
        assert.ok(!get(value, path.slice(0, index + 1)).ok);
      }
    }),
  );
});

test('laws: remove drops a field, splices an element, shares the rest, and fails where get fails', () => {
  fc.assert(
    fc.property(valueAndPath, ([value, path]) => {
      const removed = remove(deepFreeze(value), path);
      if (path.length === 0 || !has(value, path)) {
        assert.equal(removed.ok, false);
        return;
      }
      assert.ok(removed.ok);
      const parent = path.slice(0, -1);
      const last = path[path.length - 1]!;
      const before = (get(value, parent) as { value: Record<PropertyKey, unknown> }).value;
      const after = (get(removed.value, parent) as { value: Record<PropertyKey, unknown> }).value;
      if (Array.isArray(before)) {
        const expected = before.filter((_, index) => index !== last);
        assert.deepEqual(after, expected);
      } else {
        assert.equal(Object.hasOwn(after, last as PropertyKey), false);
        assert.deepEqual(
          Reflect.ownKeys(after),
          Reflect.ownKeys(before).filter((key) => key !== last),
        );
      }
      if (parent.length > 0) {
        assertShared(value, removed.value, parent);
      }
    }),
  );
});

test('laws: a { key } segment designates the element whose keyOf is the key, as its index does', () => {
  const lines = fc.uniqueArray(fc.record({ id: fc.nat(5), qty: fc.integer() }), {
    selector: (line) => line.id,
    maxLength: 4,
  });
  const keyOf = (line: unknown): unknown => (line as { id: number }).id;
  fc.assert(
    fc.property(lines, fc.nat(5), fc.integer(), (items, id, next) => {
      const index = items.findIndex((line) => line.id === id);
      const value = deepFreeze({ items });
      const byKey: Path = ['items', { key: id }, 'qty'];
      const byIndex: Path = ['items', index, 'qty'];
      if (index === -1) {
        assert.deepEqual(get(value, byKey, { keyOf }), {
          ok: false,
          error: { code: 'path.missing', path: byKey, params: { index: 1 } },
        });
        assert.equal(remove(value, byKey, { keyOf }).ok, false);
        return;
      }
      assert.deepEqual(get(value, byKey, { keyOf }), get(value, byIndex));
      assert.deepEqual(set(value, byKey, next, { keyOf }), set(value, byIndex, next));
      assert.deepEqual(remove(value, ['items', { key: id }], { keyOf }), remove(value, ['items', index]));
    }),
  );
});

for (const operation of ['get', 'has', 'set', 'update', 'remove'] as const) {
  test(`${operation} uses the very element compared by key, reading its slot once`, () => {
    fc.assert(
      fc.property(fc.array(fc.integer(), { maxLength: 8 }), fc.integer(), (before, n) => {
        const item = { n };
        const expected = before.map((value) => ({ n: value }));
        const rows: { n: number }[] = [];
        const reads = new Set<number>();
        for (const [index, row] of [...expected, item].entries()) {
          Object.defineProperty(rows, index, {
            get() {
              if (reads.has(index)) throw new Error(`second read of slot ${index}`);
              reads.add(index);
              return row;
            },
          });
        }
        const options = { keyOf: (element: unknown) => element };
        const path = [{ key: item }, 'n'] as const;
        switch (operation) {
          case 'get':
            assert.deepEqual(get(rows, path, options), { ok: true, value: n });
            break;
          case 'has':
            assert.equal(has(rows, path, options), true);
            break;
          case 'set':
            assert.deepEqual(set(rows, path, n + 1, options), { ok: true, value: [...expected, { n: n + 1 }] });
            break;
          case 'update':
            assert.deepEqual(
              update(rows, path, (v) => v + 1, options),
              { ok: true, value: [...expected, { n: n + 1 }] },
            );
            break;
          case 'remove':
            assert.deepEqual(remove(rows, [{ key: item }], options), { ok: true, value: expected });
        }
        assert.equal(reads.size, rows.length);
      }),
    );
  });
}

test('remove splices only a slot still within the length after reading it', () => {
  fc.assert(
    fc.property(fc.integer({ min: 0, max: 8 }), (index) => {
      for (const segment of [index, { key: index }]) {
        for (const length of [0, index, index + 1]) {
          const rows = Array.from({ length: index + 1 }, (_, i) => i);
          const expected = rows.slice(0, length).toSpliced(index, 1);
          Object.defineProperty(rows, index, {
            configurable: true,
            get() {
              rows.length = length;
              return index;
            },
          });
          let lengths = 0;
          const array = new Proxy(rows, {
            get(target, key, receiver) {
              if (key === 'length') lengths += 1;
              return Reflect.get(target, key, receiver);
            },
          });
          assert.deepEqual(remove(array, [segment], { keyOf: raw }), { ok: true, value: expected });
          assert.equal(lengths, 2); // Once for the lookup and once for the copy, after the getter ran.
        }
      }
    }),
  );
});

test('a keyed copy preserves trailing holes even when the last own slot is removed', () => {
  const options = { keyOf: raw };
  const path = [{ key: 1 }] as const;
  const rows = [0, , 1, , ,];
  assert.deepEqual(set(rows, path, 2, options), { ok: true, value: [0, , 2, , ,] });
  assert.deepEqual(remove(rows, path, options), { ok: true, value: [0, , , ,] });
});

test('a { key } segment matches by SameValueZero, searches no hole, and needs keyOf even in an empty array', () => {
  const keys: readonly unknown[] = [1, Number.NaN, 0, '1', undefined, null];
  const items = [, ...keys.map((key) => ({ key }))];
  const keyOf = (item: unknown): unknown => (item as { key: unknown }).key;
  for (const [index, key] of [...keys.entries(), [2, -0] as const]) {
    assert.deepEqual(get(items, [{ key }], { keyOf }), { ok: true, value: items[index + 1] }, String(key));
  }
  for (const key of [2, '', 'NaN', false]) {
    const path: Path = [{ key }];
    assert.deepEqual(get(items, path, { keyOf }), {
      ok: false,
      error: { code: 'path.missing', path, params: { index: 0 } },
    });
  }
  assert.throws(() => get([], [{ key: 1 }]), TypeError);
});

test('what is no segment designates nothing, nor does a number past the last index an array may have', () => {
  const keyOf = (element: unknown): unknown => element;
  for (const segment of [null, undefined, true, 1n]) {
    for (const value of [[1], { null: 1, undefined: 1, true: 1, 1: 1 }]) {
      const path = [segment] as unknown as Path;
      assert.deepEqual(get(value, path, { keyOf }), {
        ok: false,
        error: { code: 'path.not_traversable', path, params: { index: 0 } },
      });
    }
  }
  // An array holds 2^32 - 1 elements at most: what it has under a greater number is a property, not an element.
  const last = 2 ** 32 - 1;
  for (const array of [[], new Array<unknown>(last)]) {
    const holder = Object.assign(array, { [last]: 'a property' });
    assert.equal(has(holder, [last]), false, `an array of ${array.length}`);
    if (array.length === last) Object.defineProperty(array, 0, { get: () => assert.fail() });
    assert.equal(set(raw(holder), [last], 1).ok, false);
  }
});

test('get reads fields, indexes, symbols and keyed elements; a missing field differs from an undefined one', () => {
  const value = { lines: [{ id: 'x', qty: 2 }, { id: 'y' }], note: undefined, [SYMBOL]: 1 };
  assert.deepEqual(get(value, ['lines', 1, 'id']), { ok: true, value: 'y' });
  assert.deepEqual(get(value, [SYMBOL]), { ok: true, value: 1 });
  assert.deepEqual(get(value, ['note']), { ok: true, value: undefined });
  assert.deepEqual(get(value, []), { ok: true, value });
  const keyOf = (line: unknown): unknown => (line as { id: string }).id;
  assert.deepEqual(get(value, ['lines', { key: 'x' }, 'qty'], { keyOf }), { ok: true, value: 2 });
  const missing = (index: number, path: Path) => ({
    ok: false,
    error: { code: 'path.missing', path, params: { index } },
  });
  const stuck = (index: number, path: Path) => ({
    ok: false,
    error: { code: 'path.not_traversable', path, params: { index } },
  });
  for (const [path, expected] of [
    [['absent'], missing(0, ['absent'])],
    [['lines', 2], missing(1, ['lines', 2])],
    [['lines', 1, 'qty'], missing(2, ['lines', 1, 'qty'])],
    [['toString'], missing(0, ['toString'])],
    [['lines', '0'], stuck(1, ['lines', '0'])],
    [['lines', 'length'], stuck(1, ['lines', 'length'])],
    [['lines', -1], stuck(1, ['lines', -1])],
    [['lines', 0.5], stuck(1, ['lines', 0.5])],
    [['lines', 0, 'qty', 'unit'], stuck(3, ['lines', 0, 'qty', 'unit'])],
    [[0], stuck(0, [0])],
  ] as const) {
    assert.deepEqual(get(value, path as Path), expected, String(path));
  }
  assert.deepEqual(get(value, ['lines', { key: 'z' }], { keyOf }), missing(1, ['lines', { key: 'z' }]));
  assert.deepEqual(get(raw(new Map([['a', 1]])), ['a']), stuck(0, ['a']));
  assert.deepEqual(get([, 1], [0]), missing(0, [0]));
  assert.equal(has(value, ['note']), true);
  assert.equal(has(raw(value), ['absent']), false);
});

test('set adds a last field or appends, creates the rest only when asked, and never makes a hole', () => {
  assert.deepEqual(set(raw({ a: 1 }), ['b'], 2), { ok: true, value: { a: 1, b: 2 } });
  assert.deepEqual(set({ a: 1, b: 2 }, ['a'], 3), { ok: true, value: { a: 3, b: 2 } });
  assert.deepEqual(set({ xs: [1] }, ['xs', 1], 2), { ok: true, value: { xs: [1, 2] } });
  assert.deepEqual(set([, 1], [0], 0), { ok: true, value: [0, 1] });
  assert.deepEqual(set({ xs: [1] }, ['xs', 2], 3).ok, false);
  assert.deepEqual(set(raw({}), ['a', 'b'], 1).ok, false);
  assert.deepEqual(set(raw({}), ['a', 'b'], 1, { createMissing: 'object' }), { ok: true, value: { a: { b: 1 } } });
  assert.deepEqual(set(raw({}), ['a', 0, 'b'], 1, { createMissing: 'array-if-numeric' }), {
    ok: true,
    value: { a: [{ b: 1 }] },
  });
  const tooFar = set(raw({}), ['a', 1], 1, { createMissing: 'array-if-numeric' });
  assert.deepEqual(tooFar, { ok: false, error: { code: 'path.missing', path: ['a', 1], params: { index: 1 } } });
  const numberInRecord = set(raw({}), ['a', 0], 1, { createMissing: 'object' });
  assert.equal(!numberInRecord.ok && numberInRecord.error.code, 'path.not_traversable');
  assert.deepEqual(set(raw({ a: 5 }), ['a', 'b'], 1, { createMissing: 'object' }).ok, false);
  assert.deepEqual(set(1, [], 2), { ok: true, value: 2 });
  const bare = Object.assign(Object.create(null) as object, { a: 1 });
  const copy = set(raw(bare), ['b'], 2);
  assert.ok(copy.ok && Object.getPrototypeOf(copy.value) === null);
});

test('createMissing creates fields named by a string or a symbol, and no element named by its key', () => {
  for (const createMissing of ['object', 'array-if-numeric'] as const) {
    assert.deepEqual(set(raw({}), ['a', SYMBOL, 'b'], 1, { createMissing }), {
      ok: true,
      value: { a: { [SYMBOL]: { b: 1 } } },
    });
    const path: Path = ['a', { key: 1 }, 'b'];
    assert.deepEqual(set(raw({}), path, 1, { createMissing, keyOf: () => 1 }), {
      ok: false,
      error: { code: 'path.missing', path, params: { index: 1 } },
    });
  }
});

test('set writes a value into a new field of itself, or at its own end', () => {
  const record = { a: 1 };
  assert.deepEqual(set(raw(record), ['b'], record), { ok: true, value: { a: 1, b: { a: 1 } } });
  const list = [1];
  assert.deepEqual(set(raw(list), [1], list), { ok: true, value: [1, [1]] });
});

test('remove creates nothing, even with the options of a write that creates', () => {
  const options: WriteOptions = { createMissing: 'object' };
  for (const path of [['a'], ['a', 'b']] satisfies Path[]) {
    assert.deepEqual(remove(raw({}), path, options), {
      ok: false,
      error: { code: 'path.missing', path, params: { index: 0 } },
    });
  }
});

test('update creates with undefined when asked; remove splices arrays and refuses the empty path', () => {
  assert.deepEqual(
    update(raw({}), ['n'], (n) => ((n as number | undefined) ?? 0) + 1, { createMissing: 'object' }),
    {
      ok: true,
      value: { n: 1 },
    },
  );
  assert.equal(update(raw({}), ['n'], () => 1).ok, false);
  assert.deepEqual(
    update(2, [], (n) => (n as number) * 2),
    { ok: true, value: 4 },
  );
  assert.deepEqual(remove({ tags: ['a', 'b', 'c'] }, ['tags', 1]), { ok: true, value: { tags: ['a', 'c'] } });
  assert.deepEqual(remove({ a: 1, b: 2 }, ['a']), { ok: true, value: { b: 2 } });
  assert.deepEqual(remove([1, , 3], [2]), { ok: true, value: [1, ,] });
  assert.deepEqual(remove({ a: 1 }, []), {
    ok: false,
    error: { code: 'path.missing', path: [], params: { index: 0 } },
  });
  assert.equal(remove(raw({ a: 1 }), ['b']).ok, false);
});

test('writing a field keeps the order of the other keys and the place of an existing key', () => {
  fc.assert(
    fc.property(fc.dictionary(fc.string(), fc.integer()), fc.integer(), (record, next) => {
      const first = Symbol();
      const last = Symbol();
      const value = { start: 0, ...record, end: 1, [first]: 2, [last]: 3 };
      for (const key of ['start', first, 'added'] as const) {
        const written = set(value as unknown, [key], next);
        assert.ok(written.ok);
        assert.deepEqual(Reflect.ownKeys(written.value as object), Reflect.ownKeys({ ...value, [key]: next }));
      }
    }),
  );
});

test('a write uses each segment once in order, even while creating a suffix', () => {
  fc.assert(
    fc.property(fc.array(segments, { maxLength: 6 }), (drawn) => {
      const keys = ['ok', ...drawn.map((key) => (typeof key === 'number' ? 0 : key))];
      const expected = keys.reduceRight<unknown>((v, k) => (k === 0 ? [v] : { [k]: v }), 1);
      const opts = { createMissing: 'array-if-numeric' } as const;
      for (const write of [
        (p: Path) => set(raw({}), p, 1, opts),
        (p: Path) => update(raw({}), p, () => 1, opts),
        (p: Path) => set(expected, p, 1),
        (p: Path) => remove(expected, p),
      ]) {
        const path: Path = [];
        const seen: number[] = [];
        keys.forEach((key, index) => {
          Object.defineProperty(path, index, { get: () => (seen.push(index) === index + 1 ? key : 'constructor') });
        });
        const result = write(path);
        assert.deepEqual(seen, [...keys.keys()]);
        assert.ok(result.ok);
        assert.deepEqual(result, write(keys));
      }
    }),
  );
});

test('a newly created record defines its own field even over a setter', () => {
  const descriptor = Object.getOwnPropertyDescriptor(Object.prototype, 'valueOf')!;
  let writes = 0;
  let result: Result<unknown, WriteIssue>;
  try {
    Object.defineProperty(Object.prototype, 'valueOf', {
      get: () => descriptor.value,
      set: () => {
        writes += 1;
      },
    });
    result = set(raw({}), ['a', 'valueOf'], 1, { createMissing: 'object' });
  } finally {
    Object.defineProperty(Object.prototype, 'valueOf', descriptor);
  }
  assert.equal(writes, 0);
  assert.deepEqual(result, { ok: true, value: { a: { valueOf: 1 } } });
});

test('creation checks a numeric step just as a lookup in an empty array does', () => {
  fc.assert(
    fc.property(fc.double(), (drawn) => {
      for (const index of [drawn, -1, 0.5, NaN, Infinity, 2 ** 53]) {
        if (index === 0) continue;
        const path: Path = ['a', index];
        const expected = get(raw({ a: [] }), path);
        const options = { createMissing: 'array-if-numeric' } as const;
        assert.deepEqual(set(raw({}), path, 1, options), expected);
        assert.deepEqual(
          update(raw({}), path, () => assert.fail(), options),
          expected,
        );
      }
    }),
  );
});

test('a keyed step needs keyOf even below a missing parent', () => {
  const path: Path = ['a', { key: 1 }];
  for (const createMissing of ['object', 'array-if-numeric'] as const) {
    assert.throws(() => set(raw({}), path, 1, { createMissing }), TypeError);
    assert.throws(() => update(raw({}), path, () => assert.fail(), { createMissing }), TypeError);
  }
});

test('creation stops at the first impossible segment before calling change or reading ahead', () => {
  fc.assert(
    fc.property(fc.array(fc.constantFrom('b', 0, SYMBOL), { maxLength: 6 }), (prefix) => {
      for (const [bad, code] of [
        [1, 'path.missing'],
        [{ key: 1 }, 'path.missing'],
        ['constructor', 'path.forbidden_segment'],
      ] as const) {
        const index = prefix.length + 1;
        const path: Path = ['a', ...prefix, bad, 2];
        const options = { createMissing: 'array-if-numeric', keyOf: raw } as const;
        for (const result of [set(raw({}), path, 1, options), update(raw({}), path, () => assert.fail(), options)]) {
          assert.ok(!result.ok);
          assert.equal(result.error.params.index, index);
          assert.equal(result.error.code, code);
        }
        Object.defineProperty(path, index + 1, { get: () => assert.fail() });
        assert.equal(set(raw({}), path, 1, options).ok, false);
        assert.equal(remove(raw({}), path).ok, false);
      }
    }),
  );
});

test('a write never reaches a prototype, and works on frozen data', () => {
  for (const segment of ['__proto__', 'constructor', 'prototype']) {
    const path = ['a', segment, 'polluted'];
    for (const written of [
      set({ a: {} }, path, true, { createMissing: 'object' }),
      update({ a: {} }, path, () => true, { createMissing: 'object' }),
      remove({ a: { [segment]: 1 } }, path),
    ]) {
      assert.deepEqual(written, {
        ok: false,
        error: { code: 'path.forbidden_segment', path, params: { index: 1, segment } },
      });
    }
  }
  assert.equal((Object.prototype as Record<string, unknown>)['polluted'], undefined);
  const frozen = deepFreeze({ a: { b: [1, 2] } });
  assert.deepEqual(set(frozen, ['a', 'b', 0], 9), { ok: true, value: { a: { b: [9, 2] } } });
  // Reading "__proto__" is no write: an own "__proto__" field is read as any other.
  const own = JSON.parse('{"__proto__": 1}') as unknown;
  assert.deepEqual(get(own, ['__proto__']), { ok: true, value: 1 });
  // A copy along the path keeps an own "__proto__" field as a field, and its prototype as it was.
  const copied = set(own, ['b'], 2);
  assert.ok(copied.ok);
  assert.equal(Object.getPrototypeOf(copied.value), Object.prototype);
  assert.deepEqual(Object.getOwnPropertyDescriptor(copied.value, '__proto__')?.value, 1);
});

test('a getter is read once, only on the path; keyOf and change are called as documented', () => {
  let reads = 0;
  const value = {
    get a() {
      reads += 1;
      return { b: 1 };
    },
    c: 2,
  };
  assert.deepEqual(set(value, ['a', 'b'], 3), { ok: true, value: { a: { b: 3 }, c: 2 } });
  assert.equal(reads, 1);
  set(value, ['c'], 4);
  assert.equal(reads, 2);
  assert.throws(() => get({ xs: [1] }, ['xs', { key: 1 }]), TypeError);
  assert.throws(
    () =>
      get({ xs: [1] }, ['xs', { key: 1 }], {
        keyOf: () => {
          throw new CallbackError();
        },
      }),
    CallbackError,
  );
});

test('options and paths outside their type are a bug of the caller', () => {
  for (const call of [
    () => get({}, 'a' as unknown as Path),
    () => get({}, [], { keyOf: 1 as unknown as () => unknown }),
    () => set(raw({}), ['a'], 1, { createMissing: 'array' as 'object' }),
    () => remove({}, null as unknown as Path),
  ]) {
    assert.throws(call, TypeError);
  }
});

test('types: the writes give the type of their input, and issues narrow by code', () => {
  const value = { a: 1 };
  const written = set(value, ['a'], 2);
  assertType<Equal<typeof written, Result<{ a: number }, WriteIssue>>>();
  if (!written.ok && written.error.code === 'path.forbidden_segment') {
    assertType<Equal<typeof written.error.params.segment, string>>();
  }
  const read = get(raw(value), ['a']);
  assertType<Equal<typeof read, Result<unknown, AccessIssue>>>();
});

interface Order {
  readonly customer: {
    readonly name: string;
    readonly address?: { readonly city: string; readonly zip: string | null };
  };
  readonly lines: readonly { readonly sku: string; readonly quantity: number }[];
  readonly tags: Readonly<Record<string, number>>;
  readonly users: Readonly<Record<number, { readonly name: string }>>;
  readonly pair: readonly [string, number];
  readonly choice: 'red' | 'blue';
  readonly when: Date;
  readonly shape:
    | { readonly kind: 'a'; readonly size: number; readonly note: string }
    | { readonly kind: 'b'; readonly size: string };
}

const order: Order = {
  customer: { name: 'Ada', address: { city: 'Lyon', zip: null } },
  lines: [{ sku: 'A1', quantity: 2 }],
  tags: { red: 1 },
  users: { 42: { name: 'Bob' } },
  pair: ['a', 1],
  choice: 'red',
  when: new Date(0),
  shape: { kind: 'a', size: 1, note: 'n' },
};

function found<Value>(result: Result<Value, AccessIssue>): Value {
  assert.ok(result.ok);
  return result.value;
}

test('types: get follows a path written in the call as the language follows the fields', () => {
  const name = found(get(order, ['customer', 'name']));
  assertType<Equal<typeof name, typeof order.customer.name>>();
  const line = found(get(order, ['lines', 0]));
  assertType<Equal<typeof line, Order['lines'][number]>>();
  const sku = found(get(order, ['lines', Number('0'), 'sku']));
  assertType<Equal<typeof sku, string>>();
  const quantity = found(get(order, ['lines', { key: 'A1' }, 'quantity'], { keyOf: () => 'A1' }));
  assertType<Equal<typeof quantity, number>>();
  const zip = found(get(order, ['customer', 'address', 'zip']));
  assertType<Equal<typeof zip, string | null>>();
  const red = found(get(order, ['tags', 'red']));
  assertType<Equal<typeof red, number>>();
  const second = found(get(order, ['pair', 1]));
  assertType<Equal<typeof second, number>>();
  const size = found(get(order, ['shape', 'size']));
  assertType<Equal<typeof size, number | string>>();
  const note = found(get(order, ['shape', 'note']));
  assertType<Equal<typeof note, string>>();
  const whole = found(get(order, []));
  assertType<Equal<typeof whole, Order>>();
  assert.deepEqual(
    [name, line, sku, quantity, zip, red, second, size, note, whole],
    ['Ada', { sku: 'A1', quantity: 2 }, 'A1', 2, null, 1, 1, 1, 'n', order],
  );
  // The key 42 of a record is the segment '42': a number is an index.
  const user = found(get(order, ['users', '42', 'name']));
  assertType<Equal<typeof user, string>>();
  assert.equal(user, 'Bob');
  const constant = ['customer', 'name'] as const;
  const byConstant = found(get(order, constant));
  assertType<Equal<typeof byConstant, string>>();
  const bySymbol = found(get({ [SYMBOL]: 1 }, [SYMBOL]));
  assertType<Equal<typeof bySymbol, number>>();
});

test('types: a path, a field or a value known at run time only gives unknown', () => {
  const path: Path = ['customer', 'name'];
  const field: string = 'name';
  const results = [
    get(order, path),
    get(order, ['customer', field]),
    get(order, ['customer', ...path.slice(1)]),
    get(raw(order), ['customer', 'name']),
    get(order as any, ['customer', 'name']),
  ];
  assertType<Equal<(typeof results)[number], Result<unknown, AccessIssue>>>();
  for (const result of results) {
    assert.equal(found(result), 'Ada');
  }
  assert.ok(set(order, path, 1).ok && update(order, path, () => 1).ok && has(order, path) && remove(order, path).ok);
  // A path of the model, checked where it is written, says which values it may lead to.
  const typed: Path<Order, 2> = ['choice'];
  assert.equal(found(get(order, typed)), 'red');
});

test('types: a segment the value does not have is refused by every function', () => {
  const calls = [
    // @ts-expect-error: a name misspelt
    () => get(order, ['custmer']),
    // @ts-expect-error: a name misspelt further on
    () => get(order, ['customer', 'address', 'cty']),
    // @ts-expect-error: a field asked of an array
    () => get(order, ['lines', 'sku']),
    // @ts-expect-error: a number is an index, and no field
    () => get(order, ['users', 42]),
    // @ts-expect-error: a numeric key is written as JavaScript does
    () => get(order, ['users', '042']),
    // @ts-expect-error: an index is not negative
    () => get(order, ['lines', -1]),
    // @ts-expect-error: a text has no part
    () => get(order, ['customer', 'name', 'length']),
    // @ts-expect-error: a date has no part
    () => get(order, ['when', 'getTime']),
    // @ts-expect-error: a name misspelt
    () => has(order, ['custmer']),
    // @ts-expect-error: a name misspelt
    () => set(order, ['customer', 'nme'], 'x'),
    // @ts-expect-error: a name misspelt
    () => update(order, ['customer', 'nme'], () => 'x'),
    // @ts-expect-error: a name misspelt
    () => remove(order, ['customer', 'nme']),
  ];
  for (const call of calls) {
    const result = call();
    assert.ok(typeof result === 'boolean' ? !result : result.ok === (call === calls[9]));
  }
});

test('types: a write takes what the place takes', () => {
  assert.ok(set(order, ['lines', 1], { sku: 'B2', quantity: 1 }).ok);
  assert.ok(set(order, ['customer', 'address', 'zip'], null).ok);
  assert.ok(set(order, ['choice'], 'blue').ok);
  assert.ok(set(order, ['shape', 'note'], 'm').ok);
  assert.ok(
    update(order, ['lines', 0, 'quantity'], (quantity) => {
      assertType<Equal<typeof quantity, number>>();
      return quantity + 1;
    }).ok,
  );
  const created = update(
    order,
    ['tags', 'blue'],
    (tag) => {
      assertType<Equal<typeof tag, number | undefined>>();
      return (tag ?? 0) + 1;
    },
    { createMissing: 'object' },
  );
  assert.deepEqual(found(get(raw(created), ['value', 'tags'])), { red: 1, blue: 1 });
  // @ts-expect-error: a number for a text
  void set(order, ['customer', 'name'], 1);
  // @ts-expect-error: a text that is none of the choices
  void set(order, ['choice'], 'green');
  // @ts-expect-error: one member of the union takes a number, the other a text
  void set(order, ['shape', 'size'], 1);
  // @ts-expect-error: a text for a number
  void update(order, ['lines', 0, 'quantity'], () => 'a');
});

test('types: a path that may lead to several places reads any of them, and writes what all of them take', () => {
  interface Size {
    readonly width: number;
    readonly height: number;
    readonly unit: 'cm' | 'in';
  }
  const size: Size = { width: 1, height: 2, unit: 'cm' };
  for (const side of ['width', 'height'] as const) {
    const length = found(get(size, [side]));
    assertType<Equal<typeof length, number>>();
    assert.deepEqual(set(size, [side], 3), { ok: true, value: { ...size, [side]: 3 } });
  }
  // Paths told apart before the call, one of them the root.
  for (const path of [['width'], ['unit']] as const) {
    const read = found(get(size, path));
    assertType<Equal<typeof read, number | 'cm' | 'in'>>();
  }
  const whole = found(get(size, [] as readonly [] | readonly ['width']));
  assertType<Equal<typeof whole, Size | number>>();
  // @ts-expect-error: a number for the unit, which the path may lead to
  void set(size, ['width'] as readonly ['width'] | readonly ['unit'], 1);
  // @ts-expect-error: a number for the whole value, which the path may lead to
  void set(size, ['width'] as readonly [] | readonly ['width'], 1);
  // @ts-expect-error: a name misspelt, among others that are not
  void get(size, ['width' as 'width' | 'widht']);
  function pick<Name extends keyof Size>(name: Name): Result<FoundAt<Size, readonly [Name]>, AccessIssue> {
    return get(size, [name]);
  }
  const unit = found(pick('unit'));
  assertType<Equal<typeof unit, 'cm' | 'in'>>();
  // An index known as `number` only may be the length of the array, which a tuple with a set length cannot follow.
  // @ts-expect-error: a pair of three elements
  void set(order, ['pair', Number('1')], 'x');
});

test('types: createMissing is refused where what it makes would lack a field its type requires', () => {
  interface Profile {
    readonly name?: { readonly first: string; readonly last: string };
    readonly address?: { readonly city: string; readonly zip?: string };
    readonly visits: Readonly<Record<string, { readonly count: number }>>;
    readonly age?: number;
  }
  const profile: Profile = { visits: {} };
  const options = { createMissing: 'object' } as const;
  assert.deepEqual(raw(set(profile, ['address', 'city'], 'Lyon', options)), {
    ok: true,
    value: { visits: {}, address: { city: 'Lyon' } },
  });
  assert.ok(set(profile, ['visits', 'home', 'count'], 1, options).ok);
  // The name made has no `last`, and the address no `city`.
  // @ts-expect-error: incomplete
  assert.ok(set(profile, ['name', 'first'], 'Ada', options).ok);
  // @ts-expect-error: incomplete
  assert.ok(update(profile, ['address', 'zip'], () => '69001', options).ok);
  // Where nothing is made, the option is accepted.
  assert.ok(set(profile, ['age'], 1, options).ok);
  // @ts-expect-error: an optional field that is there holds a number, never `undefined`
  void set(profile, ['age'], undefined);
  // What `change` is given may be `undefined` when one of the options that may be given creates what is missing.
  const either = options as typeof options | { readonly keyOf: () => unknown };
  update(
    profile,
    ['age'],
    (age) => {
      assertType<Equal<typeof age, number | undefined>>();
      return age ?? 0;
    },
    either,
  );
});

test('types: a function of the application takes a path the same way', () => {
  function read<T, const P extends Path>(value: T, path: ValidPath<T, P>): FoundAt<T, P> {
    return found(get(value, path));
  }
  const city = read(order, ['customer', 'address', 'city']);
  assertType<Equal<typeof city, string>>();
  assert.equal(city, 'Lyon');
  // @ts-expect-error: a name misspelt
  assert.throws(() => read(order, ['customer', 'adress', 'city']));
});

function accessesSafely(value: unknown): void {
  for (const call of [
    () => get(value, ['a', 0]),
    () => has(value, ['a']),
    () => set(value, ['a', 0], 1, { createMissing: 'array-if-numeric' }),
    () => update(value, ['a'], () => 1),
    () => remove(value, ['a']),
  ]) {
    try {
      const result = call();
      assert.ok(typeof result === 'boolean' || typeof result.ok === 'boolean');
    } catch (error) {
      assert.ok(
        error instanceof HostileError || error instanceof TypeError || error instanceof RangeError,
        String(error),
      );
    }
  }
}

for (const name of ['get', 'has', 'set', 'update', 'remove'] as const) {
  declareAdversarial(SUBPATH, name, {
    boundary: accessesSafely,
    structures: accessesSafely,
    hostile: accessesSafely,
    unicode: (text) => {
      // Keys are compared by code units, never normalized.
      const value = { [text]: 1 };
      assert.deepEqual(get(value, [text]), { ok: true, value: 1 });
      assert.equal(has(value, [text.normalize('NFD')]), text === text.normalize('NFD'));
      const written = set(value, [text], 2);
      if (isRefusedName(text)) {
        assert.equal(!written.ok && written.error.code, 'path.forbidden_segment');
      } else {
        assert.deepEqual(written, { ok: true, value: { [text]: 2 } });
      }
    },
    callbacks:
      name === 'update'
        ? (callback) => {
            try {
              const result = update(raw({ a: 1 }), ['a'], callback);
              assert.ok(result.ok);
            } catch (error) {
              assert.ok(error instanceof CallbackError || typeof error === 'string', String(error));
            }
          }
        : { na: `${name} takes no callback but keyOf, whose errors propagate as the getter's do` },
    async: { na: `${name} is synchronous and takes no signal` },
  });
}

test('every write copies only own indexes on both sides of the changed slot', () => {
  fc.assert(
    fc.property(fc.array(fc.option(fc.integer(), { nil: undefined }), { maxLength: 8 }), (entries) => {
      const values = [0, , ...entries, , 2];
      for (const prototype of [Array.prototype, Object.prototype]) {
        for (let at = 0; at <= values.length; at++) {
          const expected = values.slice();
          expected[at] = 9;
          const shorter = values.slice();
          shorter.splice(at, 1);
          const present = Object.getOwnPropertyDescriptor(values, at) !== undefined;
          const length = Array.prototype.length;
          let written, changed, removed;
          try {
            for (let i = 0; i < values.length; i++) {
              Object.defineProperty(prototype, i, { value: -1, configurable: true, writable: true });
            }
            written = set(values, [at], 9);
            changed = update(values, [at], () => 9);
            removed = remove(values, [at]);
          } finally {
            for (let i = 0; i < values.length; i++) Reflect.deleteProperty(prototype, i);
            Array.prototype.length = length;
          }
          const missing = { ok: false, error: { code: 'path.missing', path: [at], params: { index: 0 } } };
          assert.deepEqual(written, { ok: true, value: expected });
          assert.deepEqual(changed, present ? written : missing);
          assert.deepEqual(removed, present ? { ok: true, value: shorter } : missing);
        }
      }
    }),
  );
});

test('a write propagates a failing presence check on either side of the change', () => {
  for (const index of [0, 2]) {
    const values = new Proxy([0, 1, 2], {
      has(target, key) {
        if (key === String(index)) throw new HostileError();
        return Reflect.has(target, key);
      },
    });
    assert.throws(() => set(values, [1], 9), HostileError);
  }
});
