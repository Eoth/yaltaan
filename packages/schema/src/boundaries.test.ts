import assert from 'node:assert/strict';
import { test } from 'node:test';
import { equal } from '@yaltaan/core/equal';
import { fc } from '@yaltaan/testing';

import * as s from './index.ts';
import { readResult, startRead } from './read.ts';

function fixed(output: unknown) {
  return s.codec(
    s.transform(s.number(), () => output),
    () => 1,
  );
}

const conflict = { ok: false, error: [{ code: 'schema.conflict', path: [] }] };
const success = { ok: true, value: 1 };

test('a write distinguishes unequal values from unreadable data in either order', () => {
  const values = [
    null,
    undefined,
    NaN,
    0,
    -0,
    false,
    '',
    1,
    true,
    'a',
    {},
    Object.create(null),
    { n: 1 },
    { n: 2 },
    Object.defineProperty({}, 'n', { value: 1 }),
    Object.defineProperty({ m: 2 }, 'n', { value: 1 }),
    [],
    [1],
    [2],
    Array(1),
    [undefined],
    new Date(0),
    new Date(1),
    new Set(),
    new Set([1]),
    new Set([2]),
    new Map(),
    new Map([[1, 0]]),
    new Map([[2, 0]]),
  ];
  for (const a of values) {
    const schema = fixed(a);
    for (const b of values) {
      assert.deepEqual(s.encode(schema, b), equal(a, b) ? success : conflict);
    }
  }
});

test('a different kind or an array subclass ends comparison before reading any element', () => {
  class Items extends Array<number> {}
  const callable = Proxy.revocable(() => 1, {});
  callable.revoke();
  const impostor = Object.create(Array.prototype, { length: { value: 0 } });
  for (const [left, right] of [
    [callable.proxy, new Date()],
    [new Date(), callable.proxy],
    [[], new Items()],
    [[], impostor],
  ]) {
    assert.deepEqual(s.encode(fixed(left), right), conflict);
  }
});

test('comparison stops at the first mismatch, including an invalid or unequal array length', () => {
  fc.assert(
    fc.property(fc.nat(8), (length) => {
      for (const mismatch of [Array(length + 1), new Proxy([], { get: () => -1 }), [false]]) {
        let reads = 0;
        const left = [Array(length), 1];
        const right = Object.defineProperty([mismatch, 1], 1, { get: () => ++reads });
        const result = s.encode(fixed(left), right);
        assert.ok(!result.ok);
        assert.equal(reads, 0);
      }
    }),
  );
});

test('array comparison never asks for a position past the last', () => {
  assert.deepEqual(s.encode(fixed([]), []), success);
  const values = [1, 2];
  const positions: string[] = [];
  const observed = new Proxy(values, {
    getOwnPropertyDescriptor(array, key) {
      positions.push(String(key));
      return Reflect.getOwnPropertyDescriptor(array, key);
    },
  });
  assert.deepEqual(s.encode(fixed(observed), [...values]), success);
  assert.deepEqual(positions, Object.keys(values));
  const sparse = new Proxy(Array(1), {
    get(array, key) {
      assert.notEqual(key, '0');
      return Reflect.get(array, key);
    },
  });
  assert.deepEqual(s.encode(fixed(sparse), Array(1)), success);
});

test('record comparison pays for exactly both key lists, even in a union trial', () => {
  // Two attempted inverses, with two forward trials each. The rejected array consumes the rest.
  for (const width of [0, 1, 20]) {
    const data = Object.fromEntries(Array.from({ length: width }, (_, index) => [index, 1]));
    for (const extra of [0, 1]) {
      const length = 1_000_000 - 6 - 2 * width + extra;
      const pad = s.codec(s.array(s.number(), { maxLength: 0 }), () => new Proxy([], { get: () => length }));
      const result = s.encode(s.union([pad, fixed(data)]), { ...data });
      assert.deepEqual(result, extra ? { ok: false, error: [{ code: 'schema.too_complex', path: [] }] } : success);
    }
  }
});

test('a depth or width refusal in comparison stops before any further key access', () => {
  let listings = 0;
  let siblings = 0;
  const empty = new Proxy(
    {},
    {
      ownKeys() {
        listings++;
        return [];
      },
    },
  );
  let first: unknown = empty;
  let second: unknown = {};
  for (let i = 0; i < 64; i++) {
    first = [first];
    second = [second];
  }
  assert.deepEqual(s.encode(fixed(first), second), {
    ok: false,
    error: [{ code: 'schema.too_deep', path: [], params: { maximum: 64 } }],
  });
  assert.equal(listings, 0);
  const wide = Object.fromEntries(Array.from({ length: 10_001 }, (_, i) => [i, 1]));
  for (const [a, b] of [
    [wide, empty],
    [empty, wide],
  ]) {
    const next = Object.defineProperty([b, 1], 1, { get: () => ++siblings });
    assert.deepEqual(s.encode(fixed([a, 1]), next), {
      ok: false,
      error: [{ code: 'schema.too_large', path: [], params: { maximum: 10_000 } }],
    });
    assert.equal(siblings, 0);
  }
  assert.equal(listings, 1);
});

test('opaque objects outside the wire comparison domain require identity', () => {
  for (const make of [() => /abc/, () => new ArrayBuffer(0)]) {
    const original = make();
    const copy = make();
    assert.ok(equal(original, copy));
    assert.deepEqual(s.encode(fixed(original), original), success);
    assert.deepEqual(s.encode(fixed(original), copy), conflict);
  }
});

test('record fields and set members cost one segment, map values cost two', () => {
  for (const width of [61, 62, 63]) {
    const wrap = (leaf: unknown): unknown => {
      for (let i = 0; i < width; i++) leaf = [leaf];
      return leaf;
    };
    for (const [create, segments] of [
      [() => ({ child: {} }), 1],
      [() => new Map([[0, {}]]), 2],
      [() => new Set([1]), 0],
    ] as const) {
      const expected =
        width + segments < 64
          ? success
          : {
              ok: false,
              error: [{ code: 'schema.too_deep', path: [], params: { maximum: 64 } }],
            };
      assert.deepEqual(s.encode(fixed(wrap(create())), wrap(create())), expected);
    }
  }
});

test('a map cannot lose a key, even when lookup would return undefined for both', () => {
  assert.deepEqual(s.encode(fixed(new Map([[0, undefined]])), new Map([[1, undefined]])), conflict);
  const changing = new Map<number, object>();
  changing.set(0, {
    get n() {
      changing.delete(1);
      return 0;
    },
  });
  changing.set(1, {});
  assert.deepEqual(
    s.encode(
      fixed(changing),
      new Map([
        [0, { n: 0 }],
        [1, {}],
      ]),
    ),
    conflict,
  );
});

test('a failed forward check never inspects the requested output', () => {
  let reads = 0;
  const schema = s.codec(
    s.refine(s.object({ n: s.number() }), () => false),
    () => ({ n: 1 }),
  );
  const result = s.encode(schema, {
    get n() {
      return ++reads;
    },
  });
  assert.deepEqual(result, { ok: false, error: [{ code: 'schema.refinement', path: [] }] });
  assert.equal(reads, 0);
});

test('a collection past the comparison depth blocks all later fields', () => {
  let reads = 0;
  let left: unknown = new Map([[0, 1]]);
  let right: unknown = new Map([[0, 1]]);
  for (let i = 0; i < 62; i++) {
    left = [left];
    right = [right];
  }
  const output = Object.defineProperty([right, 1], 1, { get: () => ++reads });
  const result = s.encode(fixed([left, 1]), output);
  assert.ok(!result.ok && result.error[0]?.code === 'schema.too_deep');
  assert.equal(reads, 0);
});

test('a discarded throwing candidate restores all active lazy calls before the next write', () => {
  let failing: s.Schema<0, number> = s.transform(s.literal(0), (): number => {
    throw new RangeError();
  });
  for (let i = 0; i < 64; i++) {
    const child = failing;
    failing = s.lazy(() => child);
  }
  const first = s.codec(failing, () => 0 as const);
  const next = s.codec(
    s.lazy(() => s.number()),
    (n) => n,
  );
  assert.deepEqual(s.encode(s.union([first, next]), 1), success);
});

test('a bounded pattern at depth zero runs as a callback and can throw its own RangeError', () => {
  const reason = new RangeError();
  class Throws extends RegExp {
    override test(): boolean {
      throw reason;
    }
  }
  const field = s.string({ maxLength: 64, pattern: new Throws('x') });
  assert.throws(
    () => s.parse(field, 'x'.repeat(64), { maxDepth: 0 }),
    (error) => error === reason,
  );
});

test('each rejected container names its expected kind before any child issue', () => {
  const n = s.number();
  for (const [expected, schemas] of [
    ['array', [s.array(n), s.tuple([n])]],
    ['object', [s.object({ n }), s.record(s.string(), n), s.discriminatedUnion('n', [s.object({ n: s.literal(1) })])]],
    ['map', [s.map(n, n)]],
    ['set', [s.set(n)]],
  ] as const) {
    for (const schema of schemas) {
      assert.deepEqual(s.parse(schema, expected === 'array' ? { 0: 1, length: 1 } : null), {
        ok: false,
        error: [{ code: 'schema.invalid_type', path: [], params: { expected } }],
      });
    }
  }
});

test('impossible array lengths fail before the width limit, in declarations and in data', () => {
  for (const length of [-1, 0.1, NaN, 2 ** 32, Number.MAX_SAFE_INTEGER]) {
    const list = new Proxy([], {
      getOwnPropertyDescriptor: () => assert.fail('a position was inspected before the length was checked'),
      get(_target, key) {
        assert.equal(key, 'length');
        return length;
      },
    });
    for (const schema of [s.array(s.string()), s.tuple([])]) {
      assert.deepEqual(s.parse(schema, list), { ok: false, error: [{ code: 'schema.unreadable', path: [] }] });
    }
    assert.throws(() => s.tuple(list), TypeError);
  }
});

test('a discriminator reports the missing declaration and never reads an absent tag', () => {
  const shape = s.object({ kind: s.literal('x') });
  for (const invalid of [s.number(), s.object({})]) {
    assert.throws(() => s.discriminatedUnion('kind', [invalid as never]), /literal under kind/);
  }
  const input = new Proxy(
    {},
    {
      get: () => {
        throw new RangeError();
      },
    },
  );
  assert.deepEqual(s.parse(s.discriminatedUnion('kind', [shape]), input), {
    ok: false,
    error: [{ code: 'schema.missing', path: ['kind'] }],
  });
});

test('record rejects a reserved source name before conversion to a safe one', () => {
  assert.throws(() => s.record(s.string(), undefined as never), TypeError);
  const names = ['__proto__', 'constructor', 'prototype'];
  const key = s.transform(s.string(), (name) => '_' + name);
  const data = Object.fromEntries(names.map((name) => [name, 1]));
  assert.deepEqual(s.parse(s.record(key, s.number()), data), {
    ok: false,
    error: names.map((name) => ({ code: 'schema.unknown_key', path: [name] })),
  });
});

test('native collections keep empty outputs fresh and need one segment per set member', () => {
  const n = s.number();
  assert.throws(() => s.map(null as never, n), TypeError);
  const empty = new Map();
  const result = s.parse(s.map(n, n), empty);
  assert.ok(result.ok && result.value !== empty && result.value.size === 0);
  assert.deepEqual(s.parse(s.set(n), new Set([1]), { maxDepth: 1 }), { ok: true, value: new Set([1]) });
});

test('failed keys neither register a collision nor reserve the value for a later key', () => {
  const key = s.transform(s.literal(1), () => 2);
  for (const keys of [
    [1, 2],
    [2, 1],
  ]) {
    const input = new Map(keys.map((k) => [k, 0]));
    assert.deepEqual(s.parse(s.map(key, s.number()), input), {
      ok: false,
      error: [{ code: 'schema.invalid_value', path: [keys.indexOf(2), 0], params: { expected: [1] } }],
    });
  }
});

test('the first committed map issue stops even key callbacks', () => {
  const seen: number[] = [];
  const key = s.refine(s.number(), (k) => {
    seen.push(k);
    return false;
  });
  const result = s.parse(
    s.map(key, s.number()),
    new Map([
      [1, 0],
      [2, 0],
    ]),
    { abortEarly: true },
  );
  assert.deepEqual(result, { ok: false, error: [{ code: 'schema.refinement', path: [0, 0] }] });
  assert.deepEqual(seen, [1]);
});

test('a failed inverse never starts forward validation', () => {
  let calls = 0;
  const check = s.refine(s.number(), () => ++calls > 0);
  assert.deepEqual(s.encode(s.union([s.literal(0), check]), 1), success);
  assert.equal(calls, 2);
});

test('all object derivations need a reader and its own declaration', () => {
  const model = s.object({ id: s.number() });
  for (const invalid of [{ entries: model.entries }, Object.create(model)] as (typeof model)[]) {
    for (const derive of [
      () => s.pick(invalid, ['id']),
      () => s.omit(invalid, []),
      () => s.extend(invalid, {}),
      () => s.partial(invalid),
      () => s.deepPartial(invalid),
    ])
      assert.throws(derive, TypeError);
  }
});

test('a patch preserves an exact field only with a visible own optional marker', () => {
  const inherited = Object.setPrototypeOf(s.number(), { optional: true });
  const hidden = new Proxy(s.optional(s.number(), { exactOptional: true }), { has: () => false });
  for (const field of [inherited, hidden]) {
    const shape = s.partial(s.object({ field }));
    assert.deepEqual(s.parse(shape, { field: undefined }), { ok: true, value: { field: undefined } });
  }
});

test('the write marker cannot be inherited under a string name', () => {
  const reading = Object.setPrototypeOf(startRead(), { undefined: true });
  const field = s.transform(s.number(), String);
  assert.deepEqual(readResult(field['~run'], 1, reading), { ok: true, value: '1' });
});

test('missing schemas report the argument and null is not an omitted options object', () => {
  assert.throws(() => s.parse(undefined as never, 1), /expected schema/);
  assert.throws(() => s.parse(s.number(), 1, null as never), TypeError);
});

test('exactly spending the work budget on a refused batch leaves room for a scalar issue', () => {
  const field = s.object({ a: s.array(s.number(), { maxLength: 0 }), b: s.number() });
  const a = new Proxy([], { get: () => 999_998 });
  assert.deepEqual(s.parse(field, { a }), {
    ok: false,
    error: [
      { code: 'schema.too_large', path: ['a'], params: { maximum: 0 } },
      { code: 'schema.missing', path: ['b'] },
    ],
  });
});

test('a policy planted on Object.prototype lets no unknown key through', () => {
  const planted = Object.getOwnPropertyDescriptor(Object.prototype, 'unknownKeys');
  Object.defineProperty(Object.prototype, 'unknownKeys', { configurable: true, value: 'passthrough' });
  try {
    for (const schema of [s.object({ name: s.string() }), s.object({ name: s.string() }, {})]) {
      assert.deepEqual(s.parse(schema, { name: 'Ada', admin: true }), { ok: true, value: { name: 'Ada' } });
    }
  } finally {
    if (planted) Object.defineProperty(Object.prototype, 'unknownKeys', planted);
    else Reflect.deleteProperty(Object.prototype, 'unknownKeys');
  }
});

test('record and merge give every name a data descriptor even if Object.prototype supplies get or set', () => {
  const shape = s.object({ toString: s.number(), id: s.number() });
  const input = { toString: 1, id: 2 };
  for (const field of [s.record(s.string(), s.number()), s.intersect([shape, shape])]) {
    for (const key of ['get', 'set']) {
      const previous = Object.getOwnPropertyDescriptor(Object.prototype, key);
      let result;
      try {
        Object.defineProperty(Object.prototype, key, { configurable: true, value: () => 0 });
        result = s.parse(field, input);
      } finally {
        if (previous) Object.defineProperty(Object.prototype, key, previous);
        else Reflect.deleteProperty(Object.prototype, key);
      }
      assert.ok(result.ok);
      assert.deepEqual(Object.getOwnPropertyDescriptors(result.value), Object.getOwnPropertyDescriptors(input));
    }
  }
});

function emit(value: unknown) {
  return s.transform(s.number(), () => value);
}

function limited(schema: s.Schema, remaining: number, input: unknown = 1) {
  const reading = startRead();
  reading.remaining = remaining;
  return readResult(schema['~run'], input, reading);
}

test('a failed length access charges only the announced side of a merge', () => {
  for (const get of [
    () => NaN,
    () => {
      throw new RangeError();
    },
  ]) {
    const bad = new Proxy([], { get });
    for (const pair of [
      [bad, []],
      [[], bad],
    ]) {
      assert.deepEqual(limited(s.intersect([emit(pair[0]), emit(pair[1])]), 2), {
        ok: false,
        error: [{ code: 'schema.unreadable', path: [] }],
      });
    }
  }
});

test('named and unnamed conflicts restore the parent path for the next field', () => {
  for (const [left, right, tail] of [
    [{ constructor: 1 }, {}, ['constructor']],
    [1, 2, []],
  ] as const) {
    const model = s.object({ row: s.object({ a: s.intersect([emit(left), emit(right)]), b: s.number() }) });
    assert.deepEqual(s.parse(model, { row: { a: 1 } }), {
      ok: false,
      error: [
        { code: 'schema.conflict', path: ['row', 'a', ...tail] },
        { code: 'schema.missing', path: ['row', 'b'] },
      ],
    });
  }
});

test('only a dense first array within budget permits inspecting the second key list', () => {
  let reads = 0;
  const right = new Proxy([1], {
    ownKeys(target) {
      reads++;
      return Reflect.ownKeys(target);
    },
  });
  for (const left of [Array(1), [1]]) {
    const result = limited(s.intersect([emit(left), emit(right)]), 3);
    assert.equal(result.ok, false);
    assert.equal(reads, 0);
  }
  const short = new Proxy([, 1], { get: () => 0, ownKeys: () => ['length', '1'] });
  assert.deepEqual(s.parse(s.intersect([emit(short), emit([])]), 1), conflict);
});

test('array agreement requires two arrays of enumerable elements, including the empty pair', () => {
  for (const value of [[], new Date(0)]) {
    for (const pair of [
      [{}, value],
      [value, {}],
    ]) {
      assert.deepEqual(s.parse(s.intersect([emit(pair[0]), emit(pair[1])]), 1), conflict);
    }
  }
  assert.deepEqual(s.parse(s.intersect([emit([]), emit([])]), 1), { ok: true, value: [] });
  const hidden = Object.defineProperty([1], 0, { enumerable: false });
  assert.deepEqual(s.parse(s.intersect([emit([1]), emit(hidden)]), 1), {
    ok: false,
    error: [{ code: 'schema.conflict', path: [0] }],
  });
});

test('each source key is charged once over any number of disjoint record parts', () => {
  fc.assert(
    fc.property(fc.integer({ min: 3, max: 20 }), (count) => {
      const parts = Array.from({ length: count }, (_, i) => ({ [i]: i }));
      assert.deepEqual(limited(s.intersect([emit(parts[0]), ...parts.slice(1).map(emit)]), 2 * count), {
        ok: true,
        value: Object.assign({}, ...parts),
      });
    }),
  );
});

test('an empty version table stops before inspecting migrations', () => {
  const steps = new Proxy(
    {},
    {
      ownKeys() {
        throw new RangeError();
      },
    },
  );
  assert.throws(() => s.versioned({} as never, steps as never), /incomplete versions/);
});

test('throwing after changing the tag cannot turn a failed migration into a success', () => {
  const item = { version: 1 };
  const versions = { 1: s.object({ version: s.literal(1) }), 2: s.object({ version: s.literal(2) }) };
  const model = s.versioned(versions, {
    1(value) {
      Object.assign(value, { version: 2 });
      throw new RangeError();
    },
  });
  assert.deepEqual(s.parse(model, item), {
    ok: false,
    error: [{ code: 'schema.migration_failed', path: [], params: { version: 2 } }],
  });
});

test('a destination spending the last unit of work restores the issue limit for siblings', () => {
  const versions = {
    1: s.object({ version: s.literal(1) }),
    2: s.refine(s.object({ version: s.literal(2) }), () => false),
  };
  const model = s.versioned(versions, { 1: () => ({ version: 2 as const }) });
  const root = s.object({ draft: model, name: s.string() });
  assert.deepEqual(limited(root, 7, { draft: { version: 1 } }), {
    ok: false,
    error: [
      { code: 'schema.migration_failed', path: ['draft'], params: { version: 2 } },
      { code: 'schema.missing', path: ['name'] },
    ],
  });
});
