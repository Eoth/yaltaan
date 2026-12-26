import assert from 'node:assert/strict';
import { test } from 'node:test';

import { declareAdversarial, fc, HostileError, type Callback } from '@yaltaan/testing';
import { fromShape, schemaCases, type ShapeLibrary } from '@yaltaan/testing/schema-judge';
import * as s from './index.ts';

const early = { abortEarly: true };

function first(schema: s.Schema, input: unknown): void {
  const full = s.parse(schema, input);
  assert.deepEqual(s.parse(schema, input, { abortEarly: false }), full);
  const stopped = s.parse(schema, input, early);
  assert.equal(stopped.ok, full.ok);
  assert.deepEqual(stopped, full.ok ? full : { ok: false, error: full.error.slice(0, 1) });
}

test('abortEarly returns the first issue of the complete read on generated schemas', () => {
  const library = s as unknown as ShapeLibrary<s.Schema>;
  fc.assert(
    fc.property(schemaCases, ({ shape, input }) => {
      const schema = fromShape(shape, library);
      first(schema, input);
      first(s.object({ a: s.union([schema, s.number()]), b: s.string(), c: s.string() }), { a: input });
    }),
    { numRuns: 1000 },
  );
});

test('the trace is a depth-first walk with callbacks on successful subtrees only', () => {
  fc.assert(
    fc.property(fc.array(fc.oneof(fc.integer(), fc.string()), { maxLength: 10 }), fc.boolean(), (items, extra) => {
      const trace: unknown[] = [];
      const child = s.transform(
        s.refine(s.number(), (n) => {
          trace.push(['test', n]);
          return n >= 0;
        }),
        (n) => {
          trace.push(['convert', n]);
          return String(n);
        },
      );
      const schema = s.transform(
        s.refine(s.object({ items: s.array(child, { maxLength: 8 }) }, { unknownKeys: 'reject' }), ({ items }) => {
          trace.push(['parent', items]);
          return items.length > 0;
        }),
        ({ items }) => {
          trace.push('done');
          return items.join(',');
        },
      );
      const input = extra ? { items, extra } : { items };
      for (const abortEarly of [false, true]) {
        trace.length = 0;
        const expected: unknown[] = [];
        let valid = items.length <= 8;
        if (valid) {
          for (const item of items) {
            if (typeof item === 'number') expected.push(['test', item]);
            if (typeof item === 'number' && item >= 0) expected.push(['convert', item]);
            else {
              valid = false;
              if (abortEarly) break;
            }
          }
        }
        if (valid && !extra) {
          expected.push(['parent', items.map(String)]);
          if (items.length) expected.push('done');
        }
        const result = s.parse(schema, input, { abortEarly });
        assert.deepEqual(trace, expected);
        assert.equal(result.ok, valid && !extra && items.length > 0);
        if (result.ok) assert.equal(result.value, items.join(','));
      }
      first(schema, input);
    }),
  );
});

test('failed structure and failed children block parent callbacks even after another issue', () => {
  const never = () => assert.fail();
  const guarded = (inner: s.Schema) => s.refine(s.transform(inner, never), never);
  const schema = s.object({
    wrong: guarded(s.object({})),
    absent: guarded(s.object({ x: s.number() })),
    short: guarded(s.array(s.number(), { minLength: 2 })),
    leaf: guarded(s.refine(s.string(), () => false)),
    later: s.refine(s.string(), () => false),
  });
  const result = s.parse(schema, { wrong: [], absent: {}, short: [1], leaf: '', later: '' });
  assert.ok(!result.ok);
  assert.deepEqual(
    result.error.map(({ code, path }) => [code, path]),
    [
      ['schema.invalid_type', ['wrong']],
      ['schema.missing', ['absent', 'x']],
      ['schema.too_small', ['short']],
      ['schema.refinement', ['leaf']],
      ['schema.refinement', ['later']],
    ],
  );
  assert.deepEqual(s.refine(s.number(), () => false)['~standard'].validate(1), {
    issues: [{ message: 'schema.refinement' }],
  });
});

test('abortEarly skips even getters, later predicates, patterns and alternative parts', () => {
  const never = () => assert.fail();
  const next = s.lazy(never);
  const late = Object.defineProperty([false, 0], 1, { get: never });
  const bad = s.number({ min: 2, integer: true });
  const pattern = new (class extends RegExp {
    override test(): never {
      return never();
    }
  })('');
  const rows: [s.Schema, unknown][] = [
    [
      s.object({ a: bad, b: next }),
      {
        a: false,
        get b() {
          return never();
        },
      },
    ],
    [s.array(bad, { minLength: 3 }), late],
    [s.tuple([bad, next]), late],
    [
      s.record(s.literal('a'), next),
      {
        get b() {
          return never();
        },
      },
    ],
    [s.map(bad, next), new Map([[false, 1]])],
    [s.set(s.transform(bad, never)), new Set([false, 2])],
    [s.intersect([bad, next]), 0.5],
    [s.string({ minLength: 1, maxLength: 2, pattern }), ''],
    [s.union([s.number(), s.string()]), null],
  ];
  for (const [schema, input] of rows) {
    const result = s.parse(schema, input, early);
    assert.ok(!result.ok);
    assert.equal(result.error.length, 1);
  }
});

test('trials discard provisional issues but spend the same work in both modes', () => {
  const inner = s.object({ a: s.string(), b: s.array(s.number()) });
  const input = { a: false, b: Array<number>(500_000).fill(0) };
  const schema = s.union([inner, s.object({ b: s.array(s.number()) })]);
  first(schema, input);
  assert.deepEqual(s.parse(schema, input, early), {
    ok: false,
    error: [
      {
        code: 'schema.too_complex',
        path: ['b'],
      },
    ],
  });
  const choice = s.union([inner, s.object({ a: s.boolean() })]);
  assert.deepEqual(s.parse(choice, input, early), { ok: true, value: { a: false } });
});

test('record converts names, checks collisions and never writes a forbidden output name', () => {
  const names = s.record(
    s.transform(s.string(), (key) => key.toLowerCase()),
    s.number(),
  );
  assert.deepEqual(s.parse(names, { A: 1 }), { ok: true, value: { a: 1 } });
  assert.deepEqual(s.parse(names, { A: 1, a: 2, CONSTRUCTOR: 3 }), {
    ok: false,
    error: [
      { code: 'schema.conflict', path: ['a'] },
      { code: 'schema.unknown_key', path: ['CONSTRUCTOR'] },
    ],
  });
  first(names, { A: 1, a: 2 });
});

test('intersections leave shared and frozen transformation outputs untouched', () => {
  const shared = Object.freeze({ a: 1 });
  const schema = s.intersect([s.transform(s.number(), () => shared), s.transform(s.number(), () => ({ b: 2 }))]);
  assert.deepEqual(s.parse(schema, 0), { ok: true, value: { a: 1, b: 2 } });
});

test('patches keep policy, order, exact fields, defaults and child conversions', () => {
  const exact = s.optional(s.string(), { exactOptional: true });
  const schema = s.object({ a: s.number(), b: s.withDefault(s.string(), 'b'), c: exact }, { unknownKeys: 'reject' });
  const replacement = { a: s.transform(s.string(), Number), d: s.number() };
  const extended = s.extend(schema, replacement);
  replacement.d = s.number({ min: 10 });
  const patch = s.partial(extended);
  assert.deepEqual(s.parse(patch, { a: '1', d: 0 }), { ok: true, value: { a: 1, d: 0 } });
  assert.deepEqual(s.parse(patch, { b: undefined }), { ok: true, value: { b: undefined } });
  assert.ok(!s.parse(patch, { c: undefined }).ok);
  assert.deepEqual(s.parse(schema, { a: 1 }), { ok: true, value: { a: 1, b: 'b' } });
  for (const shape of [s.pick(extended, ['d', 'a', 'a']), s.omit(extended, ['c', 'b'])]) {
    assert.deepEqual(Object.keys(shape.entries), ['a', 'd']);
    assert.ok(!s.parse(shape, { a: '1', d: 0, b: 1 }).ok);
  }
  const loose = s.object({ a: s.string() }, { unknownKeys: 'passthrough' });
  assert.deepEqual(s.parse(s.omit(loose, ['a']), { a: 1 }), { ok: true, value: { a: 1 } });
});

test('deep patches follow values through containers and keep checks at opaque boundaries', () => {
  const leaf = s.object({ n: s.transform(s.string(), Number) }, { unknownKeys: 'reject' });
  const shape = s.object({
    group: s.optional(s.nullable(s.array(leaf, { minLength: 1, maxLength: 2 })), { exactOptional: true }),
    tuple: s.tuple([leaf]),
    map: s.map(leaf, leaf),
    set: s.set(leaf),
    record: s.record(s.string(), leaf),
    checked: s.refine(leaf, () => true),
    computed: s.transform(leaf, (x) => x.n),
    lazy: s.lazy(() => leaf),
    choice: s.union([leaf]),
    fallback: s.withDefault(leaf, { n: '1' }),
  });
  const schema = s.deepPartial(shape);
  assert.ok(!s.parse(s.partial(shape), { group: [{}] }).ok);
  assert.deepEqual(s.parse(schema, { group: [{}, { n: '1' }] }), { ok: true, value: { group: [{}, { n: 1 }] } });
  const key = { n: '1' };
  const data = { group: null, tuple: [{}], set: new Set([{}]), record: { x: {} } };
  assert.deepEqual(s.parse(schema, { ...data, map: new Map([[key, {}]]) }), {
    ok: true,
    value: { ...data, map: new Map([[{ n: 1 }, {}]]) },
  });
  for (const input of [
    { group: undefined },
    { group: [] },
    { group: [{}, {}, {}] },
    { group: [{ x: 1 }] },
    { group: [undefined] },
    { tuple: [] },
    { map: new Map([[{}, {}]]) },
    { checked: {} },
    { computed: {} },
    { lazy: {} },
    { choice: {} },
    { fallback: {} },
  ]) {
    assert.ok(!s.parse(schema, input).ok);
  }
});

test('builders reject wrong arguments and callbacks propagate exceptions unchanged', () => {
  const shape = s.object({ name: s.string() });
  const bad = null as never;
  const thrown = new RangeError();
  const fail = () => {
    throw thrown;
  };
  for (const schema of [s.refine(shape, fail), s.transform(shape, fail)]) {
    assert.throws(
      () => s.parse(schema, { name: '' }),
      (error) => error === thrown,
    );
  }
  for (const build of [
    () => s.refine(bad, () => true),
    () => s.transform(bad, String),
    () => s.refine(shape, bad),
    () => s.transform(shape, bad),
    () => s.partial(s.number() as never),
    () => s.deepPartial(bad),
    () => s.pick(shape, ['absent' as never]),
    () => s.omit(shape, ['constructor' as never]),
    () => s.extend(shape, { __proto__: s.number() }),
    () => s.extend(shape, { prototype: s.number() }),
    () =>
      s.parse(
        s.refine(shape, () => 1 as never),
        { name: '' },
      ),
  ])
    assert.throws(build, TypeError);
});

const leaf = s.object({ key: s.string() });
const readers: Record<string, s.Schema> = {
  refine: s.refine(leaf, ({ key }) => key.length > 0),
  transform: s.transform(leaf, ({ key }) => key.length),
  partial: s.partial(leaf),
  deepPartial: s.deepPartial(leaf),
  pick: s.pick(leaf, ['key']),
  omit: s.omit(s.object({ ...leaf.entries, extra: s.number() }), ['extra']),
  extend: s.extend(s.object({}), leaf.entries),
};
for (const [name, schema] of Object.entries(readers)) {
  const check = (input: unknown) => {
    first(schema, input);
    const result = s.parse(schema, input);
    assert.deepEqual(s.parse(schema, input), result);
    if (result.ok && name !== 'transform') assert.deepEqual(s.parse(schema, result.value), result);
  };
  declareAdversarial('@yaltaan/schema', name, {
    boundary: check,
    structures: check,
    unicode: (key) => check({ key }),
    hostile: (input) => {
      try {
        check(input);
      } catch (error) {
        assert.ok(error instanceof HostileError || error instanceof TypeError);
      }
    },
    callbacks:
      name === 'transform' || name === 'refine'
        ? (callback: Callback) => {
            let calls = 0;
            let thrown: { error: unknown } | undefined;
            const invoke = () => {
              calls++;
              try {
                callback(0, 0, []);
              } catch (error) {
                thrown = { error };
                throw error;
              }
              return true;
            };
            const target: s.Schema =
              name === 'transform' ? s.transform(s.number(), invoke) : s.refine(s.number(), invoke);
            try {
              assert.ok(s.parse(target, 1).ok);
              assert.equal(thrown, undefined);
            } catch (error) {
              assert.ok(thrown);
              assert.equal(error, thrown.error);
            }
            assert.equal(calls, 1);
          }
        : { na: 'takes no callback' },
    async: { na: 'synchronous, no signal' },
  });
}

test('a failed set member cannot collide with a later conversion', () => {
  const member = s.transform(
    s.refine(s.number(), (n) => n > 0),
    () => 0,
  );
  assert.deepEqual(s.parse(s.set(member), new Set([0, 1, 2])), {
    ok: false,
    error: [
      { code: 'schema.refinement', path: [0] },
      { code: 'schema.conflict', path: [2] },
    ],
  });
});

test('each key selection agrees with native own-key order and re-reads its output', () => {
  const key = fc.constantFrom('1', 'a', '2', 'toString', 'valueOf', '🚲', '');
  fc.assert(
    fc.property(fc.uniqueArray(key), fc.array(key), (names, requested) => {
      const entries = Object.fromEntries(names.map((name) => [name, s.number()]));
      const all = s.object(entries);
      const input = Object.freeze(Object.fromEntries(names.map((name, i) => [name, i])));
      const list: string[] = requested.filter((name) => Object.hasOwn(entries, name));
      for (const keep of [true, false]) {
        const schema = keep ? s.pick(all, list) : s.omit(all, list);
        const value = Object.fromEntries(Object.entries(input).filter(([name]) => list.includes(name) === keep));
        const result = s.parse(schema, input);
        assert.deepEqual(result, { ok: true, value });
        assert.deepEqual(Object.keys(schema.entries), Object.keys(value));
        assert.deepEqual(s.parse(schema, value), result);
      }
    }),
  );
});

test('declarations reject fields a spread or a string lookup could drop', () => {
  const hidden = Object.defineProperty({}, 'name', { value: s.string() });
  const symbol = { [Symbol()]: s.string() };
  for (const fields of [hidden, symbol]) {
    assert.throws(() => s.object(fields as s.Entries), TypeError);
    assert.throws(() => s.extend(s.object({ name: s.number() }), fields as s.Entries), TypeError);
  }
  assert.deepEqual(s.parse(s.extend(s.object({ 1: s.number() }), { '1': s.string() }), { 1: 'one' }), {
    ok: true,
    value: { 1: 'one' },
  });
});

test('a merge refuses to drop hidden, symbolic or named array properties on either side', () => {
  const convert = (output: unknown) => s.transform(s.number(), () => output);
  for (const data of [{}, [1]]) {
    for (const key of [Symbol(), 'hidden', ...(Array.isArray(data) ? ['extra'] : [])]) {
      const copy = Object.defineProperty(structuredClone(data), key, { value: 1, enumerable: key !== 'hidden' });
      for (const [left, right] of [
        [data, copy],
        [copy, data],
      ]) {
        const schema = s.intersect([convert(left), convert(right)]);
        assert.deepEqual(s.parse(schema, 1), { ok: false, error: [{ code: 'schema.conflict', path: [] }] });
      }
    }
  }
});

test('a valid converted key is reserved even if its value fails', () => {
  const key = s.transform(s.string(), (name) => name.toLowerCase());
  const data = { A: false, a: 2 };
  for (const [schema, input, bad, duplicate] of [
    [s.record(key, s.number()), data, ['A'], ['a']],
    [s.map(key, s.number()), new Map(Object.entries(data)), [0, 1], [1, 0]],
  ] as const) {
    assert.deepEqual(s.parse(schema as s.Schema, input), {
      ok: false,
      error: [
        { code: 'schema.invalid_type', path: bad, params: { expected: 'number' } },
        { code: 'schema.conflict', path: duplicate },
      ],
    });
    first(schema, input);
  }
});

test('an intersection copies each contributed name once even below a shared field', () => {
  const data = Object.fromEntries(Array.from({ length: 1412 }, (_, i) => ['k' + i, i]));
  const parts = Object.keys(data).map((name) => s.object({ [name]: s.number() }));
  const read = (schemas: s.Schema[], input: unknown) =>
    assert.deepEqual(s.parse(s.intersect([schemas[0]!, ...schemas.slice(1)]), input), { ok: true, value: input });
  read(parts, data);
  read(
    parts.map((part) => s.object({ inner: part })),
    { inner: data },
  );
});

test('defaults in one branch can invalidate the output for another on a second read', () => {
  for (const other of [s.object({ x: s.optional(s.string()) }), s.object({}, { unknownKeys: 'reject' })]) {
    const schema = s.intersect([other, s.object({ x: s.withDefault(s.number(), 2) })]);
    const result = s.parse(schema, {});
    assert.deepEqual(result, { ok: true, value: { x: 2 } });
    assert.ok(result.ok && !s.parse(schema, result.value).ok);
  }
  const both = s.intersect([
    s.object({ a: s.number() }, { unknownKeys: 'reject' }),
    s.object({ b: s.number() }, { unknownKeys: 'reject' }),
  ]);
  assert.deepEqual(s.parse(both, { a: 1, b: 2 }), {
    ok: false,
    error: [
      { code: 'schema.unknown_key', path: ['b'] },
      { code: 'schema.unknown_key', path: ['a'] },
    ],
  });
});

test('merging arrays never exposes a hidden index or consults the prototype for a missing one', () => {
  const part = (output: number[]) => s.transform(s.number(), () => output);
  const hidden = Object.defineProperty([1, 2], 1, { enumerable: false });
  const sparse = Object.defineProperty([1, 2], 0, {
    get() {
      Reflect.deleteProperty(this, '1');
      return 1;
    },
  });
  for (const array of [hidden, sparse]) {
    const schema = s.intersect([part(array), part([1, 2])]);
    assert.deepEqual(s.parse(schema, 1), { ok: false, error: [{ code: 'schema.conflict', path: [1] }] });
  }
});
