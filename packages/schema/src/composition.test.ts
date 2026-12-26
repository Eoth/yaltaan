import assert from 'node:assert/strict';
import { test } from 'node:test';

import { declareAdversarial, fc, HostileError, type Callback } from '@yaltaan/testing';
import { readStandard } from '@yaltaan/testing/schema-judge';
import * as v from 'valibot';

import * as s from './index.ts';
import type { Schema, SchemaIssue } from './index.ts';

function issues(schema: Schema, input: unknown): readonly SchemaIssue[] {
  const result = s.parse(schema, input);
  assert.ok(!result.ok);
  return result.error;
}

function valid(schema: Schema, input: unknown): unknown {
  const result = s.parse(schema, input);
  assert.ok(result.ok);
  return result.value;
}

test('record checks names before values, never reading a forbidden property', () => {
  const schema = s.record(s.string({ minLength: 2 }), s.number());
  const input = Object.create(null) as Record<string, unknown>;
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    Object.defineProperty(input, key, { enumerable: true, get: () => assert.fail(key) });
  }
  input['x'] = null;
  assert.deepEqual(issues(schema, input), [
    ...['__proto__', 'constructor', 'prototype'].map((key) => ({ code: 'schema.unknown_key', path: [key] })),
    { code: 'schema.too_short', path: ['x'], params: { length: 1, minimum: 2 } },
  ]);
  const item = Object.freeze({ toString: 1, [Symbol()]: 'ignored' });
  assert.deepEqual(valid(schema, item), { toString: 1 });
  assert.ok(!s.parse(schema, new Date()).ok);
  assert.deepEqual(valid(s.record(s.literal('x'), s.string()), {}), {});
});

test('record accepts ten thousand keys and reads no value over the bound', () => {
  const input = Object.fromEntries(Array.from({ length: 10_000 }, (_, i) => [i, i]));
  const schema = s.record(s.string(), s.number());
  assert.deepEqual(valid(schema, input), input);
  Object.defineProperty(input, 'more', { enumerable: true, get: () => assert.fail() });
  assert.deepEqual(issues(schema, input), [{ code: 'schema.too_large', path: [], params: { maximum: 10_000 } }]);
});

test('tuple takes a snapshot, checks arity before children and reads holes densely', () => {
  const items = [s.optional(s.number())];
  const tuple = s.tuple(items);
  items.pop();
  assert.deepEqual(valid(tuple, new Array(1)), [undefined]);
  assert.deepEqual(valid(s.tuple([]), []), []);
  assert.deepEqual(issues(tuple, []), [{ code: 'schema.too_small', path: [], params: { minimum: 1 } }]);
  assert.deepEqual(issues(tuple, Object.defineProperty([1, 2], 0, { get: () => assert.fail() })), [
    { code: 'schema.too_large', path: [], params: { maximum: 1 } },
  ]);
});

test('map and set use insertion positions and return fresh containers and children', () => {
  const member = s.object({ count: s.number() });
  const a = { count: 1, extra: true };
  const b = { count: 2, extra: true };
  const map = s.map(member, member);
  const input = new Map([[a, b]]);
  const output = valid(map, input) as Map<unknown, unknown>;
  assert.deepEqual(output, new Map([[{ count: 1 }, { count: 2 }]]));
  assert.notEqual(output, input);
  assert.ok(!output.has(a));
  assert.notEqual(output.values().next().value, b);
  const set = valid(s.set(member), new Set([a])) as Set<unknown>;
  assert.deepEqual(set, new Set([{ count: 1 }]));
  assert.ok(!set.has(a));
  const bad = { count: 'x' };
  const error = { code: 'schema.invalid_type', params: { expected: 'number' } };
  assert.deepEqual(
    issues(
      map,
      new Map<unknown, unknown>([
        [a, b],
        [bad, bad],
      ]),
    ),
    [
      { ...error, path: [1, 0, 'count'] },
      { ...error, path: [1, 1, 'count'] },
    ],
  );
  assert.deepEqual(issues(s.set(member), new Set([a, bad])), [{ ...error, path: [1, 'count'] }]);
});

test('native collection reads ignore overrides, stop at the initial size and reject collisions', () => {
  class More extends Set<unknown> {
    override get size(): number {
      return Infinity;
    }
    override [Symbol.iterator](): never {
      assert.fail();
    }
  }
  const input = new More();
  input.add({
    get x() {
      input.add({});
      return 1;
    },
  });
  assert.deepEqual(valid(s.set(s.object({ x: s.number() })), input), new Set([{ x: 1 }]));
  const key = s.withDefault(s.number(), 1);
  assert.deepEqual(issues(s.set(key), new Set([1, undefined])), [{ code: 'schema.conflict', path: [1] }]);
  assert.deepEqual(
    issues(
      s.map(key, s.number()),
      new Map([
        [undefined, 1],
        [1, 2],
      ]),
    ),
    [{ code: 'schema.conflict', path: [1, 0] }],
  );
  assert.equal(issues(s.map(key, key), Object.create(Map.prototype))[0]?.code, 'schema.invalid_type');
  assert.equal(issues(s.set(key), new Proxy(new Set(), {}))[0]?.code, 'schema.invalid_type');
});

test('default substitutes only undefined and absence, validating each fresh output', () => {
  const value = { n: 1 };
  const field = s.withDefault(s.nullable(s.object({ n: s.number() })), value);
  const schema = s.object({ field });
  for (const input of [{}, { field: undefined }]) {
    const out = valid(schema, input) as { field: unknown };
    assert.deepEqual(out, { field: value });
    assert.notEqual(out.field, value);
  }
  assert.deepEqual(valid(schema, { field: null }), { field: null });
  assert.deepEqual(valid(s.object({ field: s.optional(field) }), {}), {});
  assert.deepEqual(issues(s.object({ a: s.withDefault(s.number({ min: 2 }), 1) }), {}), [
    { code: 'schema.too_small', path: ['a'], params: { minimum: 2 } },
  ]);
  assert.deepEqual(issues(s.withDefault(s.string(), 'a'), null)[0]?.code, 'schema.invalid_type');
});

test('union rolls back only its own issues, even at the limit, and stops on first success', () => {
  const choice = s.union([s.array(s.string()), s.array(s.number()), s.lazy(() => assert.fail())]);
  const values = Array.from({ length: 1100 }, () => 1);
  assert.deepEqual(valid(choice, values), values);
  assert.deepEqual(issues(s.object({ a: s.string(), b: choice }), { b: values }), [
    { code: 'schema.missing', path: ['a'] },
  ]);
  const branches: [Schema, Schema] = [s.object({ a: s.string() }), s.object({ b: s.string() })];
  const schema = s.object({ item: s.union(branches) });
  branches.reverse();
  assert.deepEqual(valid(schema, { item: { a: '', b: '' } }), { item: { a: '' } });
  assert.deepEqual(issues(schema, { item: {} }), [{ code: 'schema.no_match', path: ['item'] }]);
  assert.deepEqual(issues(s.union([s.number()]), ''), [{ code: 'schema.no_match', path: [] }]);
});

test('intersect reads the original each time and merges successful nested outputs only', () => {
  const line = (name: string) => s.object({ lines: s.array(s.object({ [name]: s.number() })) });
  const schema = s.intersect([line('a'), line('b'), line('a')]);
  const input = Object.freeze({ lines: [Object.freeze({ a: 1, b: 2, c: 3 })] });
  assert.deepEqual(valid(schema, input), { lines: [{ a: 1, b: 2 }] });
  assert.deepEqual(
    issues(schema, { lines: [{}] }).map((issue) => issue.path),
    [
      ['lines', 0, 'a'],
      ['lines', 0, 'b'],
      ['lines', 0, 'a'],
    ],
  );
  const field = (n: number) => s.object({ n: s.withDefault(s.number(), n) });
  assert.deepEqual(issues(s.array(s.intersect([field(0), field(1)])), [{}]), [
    { code: 'schema.conflict', path: [0, 'n'] },
  ]);
  assert.deepEqual(issues(s.intersect([s.set(s.number()), s.set(s.number())]), new Set()), [
    { code: 'schema.conflict', path: [] },
  ]);
});

test('lazy resolves once and counts active expansions across mutually recursive schemas', () => {
  let built = 0;
  const even: Schema = s.lazy(() => {
    built++;
    return s.nullable(s.object({ odd }));
  });
  const odd: Schema = s.lazy(() => s.object({ even }));
  assert.equal(built, 0);
  const shared = { odd: { even: null } };
  assert.deepEqual(valid(s.tuple([even, even]), [shared, shared]), [shared, shared]);
  assert.equal(built, 1);
  assert.deepEqual(issues(even, { odd: null })[0]?.path, ['odd']);
  const cycle = { odd: { even: {} } };
  cycle.odd.even = cycle;
  assert.deepEqual(issues(even, cycle), [
    {
      code: 'schema.too_deep',
      path: Array.from({ length: 32 }, () => ['odd', 'even']).flat(),
      params: { maximum: 64 },
    },
  ]);
  assert.deepEqual(valid(even, null), null);
  const self: Schema = s.lazy(() => self);
  assert.deepEqual(issues(self, false), [{ code: 'schema.too_deep', path: [], params: { maximum: 64 } }]);
});

test('lazy bounds depth and repeated expansion of a small graph', () => {
  const tree: Schema = s.lazy(() => s.nullable(s.array(tree)));
  let input: unknown = null;
  for (let i = 1; i < 64; i++) input = [input];
  assert.deepEqual(valid(tree, input), input);
  for (let i = 0; i < 50_000; i++) input = [input];
  assert.equal(issues(tree, input)[0]?.path.length, 64);
  const leaf = new Array(500_000).fill(1);
  const lists = s.lazy(() => s.array(s.array(s.number())));
  assert.equal(issues(lists, [leaf, leaf])[0]?.code, 'schema.too_complex');
});

test('construction rejects empty alternatives, bad children and bad factories', () => {
  const bad = null as never;
  for (const build of [
    () => s.record(bad, s.number()),
    () => s.map(s.number(), bad),
    () => s.set(bad),
    () => s.tuple([bad]),
    () => s.intersect([] as never),
    () => s.union([] as never),
    () => s.withDefault(bad as Schema, 1),
    () => s.lazy(bad),
    () =>
      s.parse(
        s.lazy(() => bad),
        1,
      ),
  ])
    assert.throws(build, TypeError);
});

const wrappers = ['record', 'tuple', 'map', 'set', 'union', 'intersect', 'lazy', 'withDefault'] as const;
type Wrapper = (typeof wrappers)[number];

interface Pair {
  ours: Schema;
  theirs: v.GenericSchema;
  input: unknown;
}

// Carry a witness through both interpreters. Invalid leaves also exercise paths under the whole composition.
function wrap(name: Wrapper, { ours, theirs, input }: Pair): Pair {
  switch (name) {
    case 'record':
      return { ours: s.record(s.string(), ours), theirs: v.record(v.string(), theirs), input: { key: input } };
    case 'tuple':
      return { ours: s.tuple([s.number(), ours]), theirs: v.strictTuple([v.number(), theirs]), input: [1, input] };
    case 'map':
      return { ours: s.map(s.number(), ours), theirs: v.map(v.number(), theirs), input: new Map([[9, input]]) };
    case 'set':
      return { ours: s.set(ours), theirs: v.set(theirs), input: new Set([input]) };
    case 'union':
      return { ours: s.union([s.literal(null), ours]), theirs: v.union([v.null(), theirs]), input };
    case 'intersect':
      return {
        ours: s.intersect([s.object({ a: ours }), s.object({ b: s.number() })]),
        theirs: v.intersect([v.object({ a: theirs }), v.object({ b: v.number() })]),
        input: { a: input, b: 1 },
      };
    case 'lazy':
      return { ours: s.lazy(() => ours), theirs: v.lazy(() => theirs), input };
    case 'withDefault':
      return { ours: s.withDefault(ours, input), theirs: v.optional(theirs, () => input), input };
  }
}

function compare(names: Wrapper[], text: string, wrong: boolean): void {
  let pair: Pair = { ours: s.string(), theirs: v.string(), input: wrong ? 0 : text };
  for (const name of names) pair = wrap(name, pair);
  const { ours, theirs, input } = pair;
  const first = s.parse(ours, input);
  assert.deepEqual(s.parse(ours, input), first);
  assert.equal(first.ok, !wrong);
  const actual = readStandard(ours, input);
  const reference = v.safeParse(theirs, input);
  const expected =
    reference.success || !names.includes('set')
      ? readStandard(theirs, input)
      : {
          valid: false as const,
          paths: reference.issues.map((issue) => (issue.path ?? []).map((part) => part.key)),
        };
  if (!expected.valid) {
    // At a union the invalid children disappear. A map key and a null set key stand for insertion positions.
    const paths = expected.paths.map((path) =>
      path.flatMap((part) => (part === 9 ? [0, 1] : part === null ? [0] : [part])),
    );
    assert.deepEqual(actual, { valid: false, paths });
  } else {
    assert.deepEqual(actual, expected);
  }
  if (first.ok) {
    assert.deepEqual(first.value, input);
    assert.deepEqual(s.parse(ours, first.value), first);
  }
}

for (const name of wrappers) {
  test(`${name} agrees with valibot and is deterministic and idempotent on valid data`, () => {
    fc.assert(fc.property(fc.string(), fc.boolean(), (text, wrong) => compare([name], text, wrong)));
  });
}

test('generated compositions agree with valibot and obey both parse laws', () => {
  fc.assert(
    fc.property(
      fc.array(fc.constantFrom(...wrappers), { minLength: 2, maxLength: 10 }),
      fc.string(),
      fc.boolean(),
      compare,
    ),
    { numRuns: 1000 },
  );
});

for (const name of wrappers) {
  const check = (input: unknown) => {
    const schema = wrap(name, { ours: s.string(), theirs: v.string(), input: '' }).ours;
    const result = s.parse(schema, input);
    assert.deepEqual(s.parse(schema, input), result);
  };
  declareAdversarial('@yaltaan/schema', name, {
    boundary: check,
    structures: check,
    hostile: (input) => {
      try {
        check(input);
      } catch (error) {
        assert.ok(error instanceof HostileError || error instanceof TypeError);
      }
    },
    unicode: (text) => compare([name], text, false),
    callbacks:
      name === 'lazy'
        ? (callback: Callback) => {
            let calls = 0;
            let thrown: { error: unknown } | undefined;
            const lazy = s.lazy(() => {
              calls++;
              try {
                callback(0, 0, []);
              } catch (error) {
                thrown = { error };
                throw error;
              }
              return s.number();
            });
            try {
              assert.deepEqual(s.parse(lazy, 1), { ok: true, value: 1 });
              assert.equal(thrown, undefined);
            } catch (error) {
              assert.ok(thrown);
              assert.equal(error, thrown.error);
            } finally {
              assert.equal(calls, 1);
            }
          }
        : { na: 'takes no callback' },
    async: { na: 'synchronous, no signal' },
  });
}

test('object snapshots a field getter once, including its default', () => {
  let reads = 0;
  const schema = s.object({
    get price() {
      return s.withDefault(s.number(), ++reads);
    },
  });
  assert.deepEqual(valid(schema, {}), { price: 1 });
  assert.equal(reads, 1);
});

test('a failed trial cannot spend the same work again in another branch', () => {
  const values = Array<number>(500_000).fill(1);
  const schema = s.union([s.array(s.string()), s.array(s.number())]);
  assert.deepEqual(issues(schema, values), [{ code: 'schema.too_complex', path: [] }]);
});

test('a merge leaves passthrough objects alone and refuses unsafe names on either side', () => {
  const raw = s.object({}, { unknownKeys: 'passthrough' });
  const checked = s.object({ inner: s.object({ name: s.withDefault(s.string(), 'a') }) });
  for (const schema of [s.intersect([raw, checked]), s.intersect([checked, raw])]) {
    const inner = Object.freeze({ x: 1 });
    assert.deepEqual(valid(schema, { inner }), { inner: { x: 1, name: 'a' } });
    assert.deepEqual(issues(schema, { inner: { ['__proto__']: 1 } }), [
      { code: 'schema.conflict', path: ['inner', '__proto__'] },
    ]);
  }
});

test('a collection issue limit stops the walk before another getter', () => {
  const late = {
    get n() {
      return assert.fail();
    },
  };
  const entry = s.object({ n: s.number() });
  const inputs = Array.from({ length: 1_001 }, () => ({})).concat(late);
  const entries = inputs.map((value, index) => [String(index), value] as const);
  let names = 0;
  const pattern = new (class extends RegExp {
    override test(): boolean {
      names++;
      return true;
    }
  })('');
  const key = s.string({ maxLength: 10, pattern });
  for (const errors of [
    issues(s.record(key, entry), Object.fromEntries(entries)),
    issues(s.map(s.string(), entry), new Map(entries)),
    issues(s.set(entry), new Set(inputs)),
    issues(s.tuple(Array<Schema>(inputs.length).fill(entry)), inputs),
  ]) {
    assert.equal(errors.length, 1_001);
    assert.equal(errors.at(-1)?.code, 'schema.too_many_issues');
  }
  assert.equal(names, 1_001);
});

test('a budget failure inside a trial reports one issue at the exhausted field', () => {
  const values = Array<number>(500_000).fill(1);
  const schema = s.union([s.object({ a: s.array(s.number()), b: s.array(s.number()) }), s.string()]);
  assert.deepEqual(issues(schema, { a: values, b: values }), [{ code: 'schema.too_complex', path: ['b'] }]);
});

test('record rejects an array even when its prototype has been removed', () => {
  assert.deepEqual(issues(s.record(s.string(), s.number()), Object.setPrototypeOf([], null)), [
    { code: 'schema.invalid_type', path: [], params: { expected: 'object' } },
  ]);
});
