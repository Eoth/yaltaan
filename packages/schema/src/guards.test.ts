import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fc } from '@yaltaan/testing';

import * as s from './index.ts';
import { configure, readResult, startRead } from './read.ts';

const n = s.number();
const text = s.string();
const draft = s.versioned(
  { 1: s.object({ version: s.literal(1) }), 2: s.object({ version: s.literal(2) }) },
  { 1: () => ({ version: 2 }) },
);

test('every successful node hands the next access and the issue limit back to its parent', () => {
  const cases: [s.Schema, unknown][] = [
    [n, 1],
    [s.boolean(), true],
    [s.string({ maxLength: 2, pattern: /x/ }), 'x'],
    [s.literal(1), 1],
    [s.picklist(['a']), 'a'],
    [s.optional(n), undefined],
    [s.nullable(n), null],
    [s.withDefault(n, 1), undefined],
    [s.object({ n }), { n: 1 }],
    [s.array(n), [1]],
    [s.tuple([n]), [1]],
    [s.record(text, n), { n: 1 }],
    [s.map(text, n), new Map([['n', 1]])],
    [s.set(n), new Set([1])],
    [s.union([text, n]), 1],
    [s.discriminatedUnion('k', [s.object({ k: s.literal(1) })]), { k: 1 }],
    [s.intersect([s.object({ n }), s.object({})]), { n: 1 }],
    [draft, { version: 1 }],
    [s.refine(n, Number.isFinite), 1],
    [s.transform(n, String), 1],
    [s.codec(n, Number), 1],
    [s.lazy(() => n), 1],
  ];
  for (const [first, value] of cases) {
    const schema = s.object({ first, next: s.array(text) });
    const input = {
      first: value,
      get next(): never {
        throw new Error();
      },
    };
    assert.deepEqual(s.parse(schema, input), { ok: false, error: [{ code: 'schema.unreadable', path: ['next'] }] });
    for (const maxIssues of [0, 1, 2]) {
      const bad = Array(maxIssues + 1).fill(1);
      const reference = s.parse(s.object({ next: s.array(text) }), { next: bad }, { maxIssues });
      assert.deepEqual(s.parse(schema, { first: value, next: bad }, { maxIssues }), reference);
    }
  }
});

// Count insertions, including issues a failed trial later discards.
function counted(schema: s.Schema, input: unknown, maxIssues: number, budget?: number) {
  let created = 0;
  const reading = configure({ maxIssues });
  if (budget !== undefined) reading.remaining = budget;
  const issues = new Proxy(reading.issues, {
    set(target, name, value) {
      if (name !== 'length') created++;
      return Reflect.set(target, name, value);
    },
  });
  const result = readResult(schema['~run'], input, { ...reading, issues });
  return { result, created };
}

test('nested trials keep the outer cap on issues created and add one no-match per failed union', () => {
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 8 }), fc.nat(8), fc.integer({ min: 1, max: 40 }), (depth, cap, length) => {
      let schema: s.Schema = s.array(text);
      for (let i = 0; i < depth; i++) schema = s.union([schema]);
      const { result, created } = counted(schema, Array(length).fill(1), cap);
      assert.ok(!result.ok);
      assert.equal(created, Math.min(cap + 1, length) + depth);
      assert.equal(result.error.length, 1);
      assert.equal(result.error[0]?.code, cap ? 'schema.no_match' : 'schema.too_many_issues');
    }),
  );
});

test('a failed migration creates only its first rejection and the replacement at the draft', () => {
  const destination = s.object({ version: s.literal(2), n: text, xs: s.array(n) });
  const schema = s.versioned(
    { 1: s.object({ version: s.literal(1) }), 2: destination },
    { 1: () => ({ version: 2, n: 1 as never, xs: [1] }) },
  );
  // Seven units reach the bad field. Reserving the next array would overdraw the read.
  assert.deepEqual(counted(schema, { version: 1 }, 3, 7), {
    created: 2,
    result: { ok: false, error: [{ code: 'schema.migration_failed', path: [], params: { version: 2 } }] },
  });
});

test('past the depth limit no trial lists names or inspects a tuple length, even during a merge', () => {
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 16 }), fc.nat(32), (trials, width) => {
      let listed = 0;
      let lengths = 0;
      const watch = <T extends object>(target: T) =>
        new Proxy(target, {
          ownKeys(value) {
            const names = Reflect.ownKeys(value);
            listed += names.length;
            return names;
          },
          get(value, name) {
            if (name === 'length') lengths++;
            return Reflect.get(value, name);
          },
        });
      const array = Array<number>(width).fill(1);
      const fields = Object.fromEntries(array.entries());
      const rows: [s.Schema, unknown][] = [
        [s.record(text, n), watch(fields)],
        [s.object({}, { unknownKeys: 'reject' }), watch(fields)],
        [s.tuple(array.map(() => n)), watch(array)],
      ];
      for (const value of [fields, array]) {
        const part = s.transform(n, () => watch(value));
        rows.push([s.intersect([part, part]), 1]);
      }
      for (const [part, value] of rows) {
        const choices = s.union([part, ...Array<s.Schema>(trials - 1).fill(part)]);
        assert.deepEqual(s.parse(s.object({ value: choices }), { value }, { maxDepth: 1 }), {
          ok: false,
          error: [{ code: 'schema.no_match', path: ['value'] }],
        });
        assert.equal(listed, 0);
        assert.equal(lengths, 0);
      }
    }),
  );
});

test('the first overdraw ends even enclosing trials without another reservation', () => {
  const reading = startRead();
  reading.remaining = 2;
  const retry = s.union([s.array(n), n]);
  assert.deepEqual(readResult(s.union([retry, n])['~run'], [1], reading), {
    ok: false,
    error: [{ code: 'schema.too_complex', path: [] }],
  });
  assert.equal(reading.remaining, -1);
});

test('the larger width sets the work allowance above a floor of one million', () => {
  fc.assert(
    fc.property(fc.nat(2_000_000), fc.nat(2_000_000), (maxKeys, maxElements) => {
      const expected = Math.max(1_000_000, maxKeys, maxElements);
      const schema = s.union([s.array(n, { maxLength: 0 }), s.literal(0)]);
      for (const spare of [0, 1]) {
        const input = new Proxy([], { get: () => expected - 2 + spare });
        const result = s.parse(schema, input, { maxKeys, maxElements });
        assert.ok(!result.ok);
        assert.equal(result.error[0]?.code, spare ? 'schema.too_complex' : 'schema.no_match');
      }
    }),
  );
});

test('after the first committed error no later tuple slot or unknown descriptor is inspected', () => {
  for (const [schema, value] of [
    [s.tuple([n, n]), ['x', 2]],
    [s.object({}, { unknownKeys: 'reject' }), { a: 1, b: 2 }],
  ] as const) {
    const touched: PropertyKey[] = [];
    const input = new Proxy(value, {
      get(target, name) {
        if (name !== 'length') touched.push(name);
        return Reflect.get(target, name);
      },
      getOwnPropertyDescriptor(target, name) {
        touched.push(name);
        return Reflect.getOwnPropertyDescriptor(target, name);
      },
    });
    const result = s.parse(schema as s.Schema, input, { abortEarly: true });
    assert.ok(!result.ok);
    assert.deepEqual(touched, [Object.keys(value)[0]]);
  }
});

test('a merge stops at its first conflict and checks the names of dense arrays before any element', () => {
  const part = (output: unknown) => s.transform(n, () => output);
  const reordered = new Proxy([1, 2], { ownKeys: () => ['1', '0', 'length'] });
  const rows: [unknown, unknown, s.SchemaPath][] = [
    [[1, 1], [2, 2], [0]],
    [{ a: 1, b: 1 }, { a: 2, b: 2 }, ['a']],
    [reordered, [1, 2], []],
  ];
  for (const [a, b, path] of rows) {
    assert.deepEqual(s.parse(s.intersect([part(a), part(b)]), 1), {
      ok: false,
      error: [{ code: 'schema.conflict', path }],
    });
  }
});

test('record and merge install own data properties even over a read-only inherited name', () => {
  const descriptor = Object.getOwnPropertyDescriptor(Object.prototype, 'toString')!;
  const input = { toString: 1 };
  const declared = s.object({ toString: n });
  const schemas = [s.record(text, n), s.intersect([declared, s.object({})])];
  try {
    Object.defineProperty(Object.prototype, 'toString', { writable: false });
    for (const schema of schemas) assert.deepEqual(s.parse(schema as s.Schema, input), { ok: true, value: input });
  } finally {
    Object.defineProperty(Object.prototype, 'toString', descriptor);
  }
});

test('a record skips hidden names and refuses non-text conversions before touching the value', () => {
  const input = Object.defineProperty({ a: 1 }, 'hidden', { value: 2 });
  assert.deepEqual(s.parse(s.record(text, n), input), { ok: true, value: { a: 1 } });
  const key = s.transform(text, () => 1 as never);
  assert.throws(() => s.parse(s.record(key, n), input), TypeError);
});

test('set iteration belongs to the platform even on a subclass', () => {
  class Other extends Set<number> {
    override values() {
      return new Set([2]).values();
    }
  }
  const input = new Other([1]);
  assert.deepEqual(s.parse(s.set(n), input), { ok: true, value: new Set(Set.prototype.values.call(input)) });
});

test('a deep patch visits a shared declaration once irrespective of the number of paths to it', () => {
  for (const depth of [1, 4, 8]) {
    let visits = 0;
    let shared: s.Schema = new Proxy(s.object({ n }), {
      getOwnPropertyDescriptor(target, name) {
        if (name === 'entries') visits++;
        return Reflect.getOwnPropertyDescriptor(target, name);
      },
    });
    for (let i = 0; i < depth; i++) shared = s.object({ left: shared, right: shared });
    s.deepPartial(s.object({ shared }));
    assert.equal(visits, 1);
  }
});

test('the issue path shared across asynchronous reads cannot be extended by a consumer', async () => {
  const schema = s.refineAsync(n, [{ test: async () => false, path: ['a'] }]);
  const result = await s.parseAsync(schema, 1);
  assert.ok(!result.ok);
  assert.equal(Reflect.set(result.error[0]!.path, 1, 'b'), false);
  assert.deepEqual(await s.parseAsync(schema, 1), { ok: false, error: [{ code: 'schema.refinement', path: ['a'] }] });
});

test('an earlier abort wins even over a signal with throwing accessors', async () => {
  const reason = new Error();
  const signal = Object.defineProperty(AbortSignal.abort(reason), 'aborted', { get: () => assert.fail() });
  await assert.rejects(
    s.parseAsync(
      s.refineAsync(n, async () => true),
      1,
      { signal },
    ),
    (error) => error === reason,
  );
});

test('aborting a local read settles in order whether its last check passes or fails', async () => {
  const order: boolean[] = [];
  const run = (answer: boolean) => {
    const controller = new AbortController();
    const local = s.refine(n, () => {
      controller.abort(answer);
      return answer;
    });
    const schema = s.refineAsync(local, async () => assert.fail());
    return s.parseAsync(schema, 1, { signal: controller.signal }).catch((reason) => order.push(reason));
  };
  await Promise.all([run(true), run(false)]);
  assert.deepEqual(order, [true, false]);
});
