import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fc } from '@yaltaan/testing';
import * as v from 'valibot';

import * as s from './index.ts';

function issues(schema: s.Schema, input: unknown, options?: s.ParseOptions): readonly s.SchemaIssue[] {
  const result = s.parse(schema, input, options);
  return result.ok ? [] : result.error;
}

const large = (maximum: number, path: s.SchemaPath = []) => ({ code: 'schema.too_large', path, params: { maximum } });
const deep = (maximum: number, path: s.SchemaPath = []) => ({ code: 'schema.too_deep', path, params: { maximum } });
const unreadable = (...path: s.SchemaPath) => ({ code: 'schema.unreadable', path });
const raise = (): never => {
  throw new Error('inaccessible');
};

test('read options are checked before input, including a zero issue allowance', () => {
  for (const key of ['maxDepth', 'maxKeys', 'maxElements', 'maxIssues']) {
    for (const bound of [-1, 0.1, Infinity, NaN, 2 ** 53, '1', null]) {
      assert.throws(() => s.parse(s.string(), '', { [key]: bound }), TypeError);
    }
  }
  assert.deepEqual(issues(s.number(), '', { maxIssues: 0, abortEarly: true }), [
    { code: 'schema.too_many_issues', path: [], params: { maximum: 0 } },
  ]);
});

test('native sizes decide each collection limit, independently of field bounds', () => {
  fc.assert(
    fc.property(fc.nat(20), fc.nat(20), (size, maximum) => {
      const values = Array.from({ length: size }, (_, i) => i);
      const pairs = values.map((n) => [String(n), n] as const);
      const input = Object.fromEntries(pairs);
      const cases: [s.Schema, unknown, number][] = [
        [s.array(s.number()), values, values.length],
        [s.tuple(values.map(() => s.number())), values, values.length],
        [s.map(s.string(), s.number()), new Map(pairs), new Map(pairs).size],
        [s.set(s.number()), new Set(values), new Set(values).size],
        [s.record(s.string(), s.number()), input, Object.keys(input).length],
        [s.object({}, { unknownKeys: 'passthrough' }), input, Object.keys(input).length],
        [s.object(Object.fromEntries(pairs.map(([k]) => [k, s.number()]))), input, Object.keys(input).length],
      ];
      for (const [schema, data, count] of cases) {
        const options = { maxKeys: maximum, maxElements: maximum };
        const result = s.parse(schema, data, options);
        assert.deepEqual(result, count <= maximum ? { ok: true, value: data } : { ok: false, error: [large(maximum)] });
      }
    }),
  );
});

test('the first excess stops before values, including one discount over the declared length', () => {
  const discounts = [60, 20, 10, 5];
  const reference = v.pipe(v.array(v.pipe(v.number(), v.maxValue(50))), v.maxLength(3));
  assert.deepEqual(
    v.safeParse(reference, discounts).issues?.map((issue) => issue.type),
    ['max_value', 'max_length'],
  );
  const list = s.array(s.number({ max: 50 }), { maxLength: 3 });
  let reads = 0;
  Object.defineProperty(discounts, 0, { get: () => ++reads });
  for (const maxElements of [2, 3, 4]) {
    assert.deepEqual(issues(list, discounts, { maxElements }), [large(Math.min(3, maxElements))]);
  }
  const input = {
    get key() {
      return ++reads;
    },
    extra: true,
  };
  for (const unknownKeys of ['reject', 'passthrough'] as const) {
    assert.deepEqual(issues(s.object({ key: s.number() }, { unknownKeys }), input, { maxKeys: 1 }), [large(1)]);
  }
  assert.equal(reads, 0);
  assert.ok(s.parse(s.object({}), new Proxy(input, { ownKeys: raise }), { maxKeys: 0 }).ok);
});

test('the issue limit keeps a prefix and reads just far enough to detect overflow', () => {
  fc.assert(
    fc.property(fc.nat(16), fc.nat(16), fc.boolean(), (size, maxIssues, abortEarly) => {
      const values = Array<number>(size).fill(1);
      const all = v.safeParse(v.array(v.string()), values).issues ?? [];
      let reads = 0;
      const proxy = new Proxy(values, {
        get(target, key) {
          if (key !== 'length') reads++;
          return Reflect.get(target, key);
        },
      });
      const expected: unknown[] = all.slice(0, maxIssues).map((issue) => ({
        code: 'schema.invalid_type',
        path: issue.path?.map(({ key }) => key),
        params: { expected: 'string' },
      }));
      if (all.length > maxIssues)
        expected.push({ code: 'schema.too_many_issues', path: [], params: { maximum: maxIssues } });
      assert.deepEqual(
        issues(s.array(s.string()), proxy, { maxIssues, abortEarly }),
        abortEarly ? expected.slice(0, 1) : expected,
      );
      assert.equal(reads, Math.min(size, abortEarly ? 1 : maxIssues + 1));
    }),
  );
});

test('path depth bounds static schemas, cyclic input, merges and lazy calls at the same path', () => {
  let schema: s.Schema = s.number();
  let input: unknown = 1;
  for (let i = 0; i < 65; i++) {
    schema = s.object({ x: schema });
    input = { x: input };
  }
  assert.deepEqual(issues(schema, input), [deep(64, Array<string>(64).fill('x'))]);
  assert.ok(s.parse(schema, input, { maxDepth: 65 }).ok);
  const cycle: unknown[] = [];
  cycle.push(cycle);
  const recursive: s.Schema = s.lazy(() => s.array(recursive));
  assert.deepEqual(issues(recursive, cycle, { maxDepth: 2 }), [deep(2, [0, 0])]);
  const self: s.Schema = s.lazy(() => self);
  assert.deepEqual(issues(self, null, { maxDepth: 3 }), [deep(3)]);
  const raw = s.object({}, { unknownKeys: 'passthrough' });
  const a = s.transform(s.number(), () => ({ nested: { n: 1 } }));
  assert.deepEqual(issues(s.intersect([a, a]), 1, { maxDepth: 1 }), [deep(1, ['nested'])]);
  assert.deepEqual(issues(raw, {}, { maxDepth: 0 }), [deep(0)]);
});

test('unreadable properties, traps and revoked proxies stop parse and Standard Schema at the same path', () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  const field = s.object({ x: s.number() });
  const input = {
    get x() {
      return raise();
    },
  };
  const rows: [s.Schema, unknown, s.SchemaPath][] = [
    [field, input, ['x']],
    [field, new Proxy({}, { getPrototypeOf: raise }), []],
    [field, new Proxy({}, { getOwnPropertyDescriptor: raise }), ['x']],
    [s.record(s.string(), s.number()), new Proxy({}, { ownKeys: raise }), []],
    [s.object({}, { unknownKeys: 'passthrough' }), input, ['x']],
    [s.discriminatedUnion('x', [s.object({ x: s.literal(1) })]), input, ['x']],
    [s.array(field), proxy, []],
    [s.array(field), [input], [0, 'x']],
    [s.tuple([field]), new Proxy([input], { get: raise }), []],
    [s.union([s.object({ absent: s.string(), x: s.number() }), field]), input, ['x']],
  ];
  for (const [schema, data, path] of rows) {
    assert.deepEqual(issues(schema, data), [unreadable(...path)]);
    assert.deepEqual(schema['~standard'].validate(data), {
      issues: [path.length ? { message: 'schema.unreadable', path } : { message: 'schema.unreadable' }],
    });
  }
});

test('a proxy length is never coerced or read twice, even on a tuple or a merge', () => {
  fc.assert(
    fc.property(fc.constantFrom(NaN, -1, 1.5, '0', 0n, Infinity, Symbol(), { valueOf: raise }), (fake) => {
      let reads = 0;
      const forged = new Proxy([], {
        get: () => {
          reads++;
          return fake;
        },
      });
      for (const schema of [s.array(s.number()), s.tuple([])]) {
        assert.deepEqual(issues(schema, forged), [unreadable()]);
      }
      const result = s.intersect([s.transform(s.number(), () => forged), s.transform(s.number(), () => [])]);
      assert.deepEqual(issues(result, 0), [unreadable()]);
      assert.equal(reads, 3);
    }),
  );
});

test('a shared list spends work outside recursive schemas and stops before the next sibling', () => {
  const leaf = Array<number>(500_000).fill(0);
  const schema = s.object({ a: s.array(s.number()), b: s.array(s.number()), c: s.number() });
  let reads = 0;
  assert.deepEqual(
    issues(schema, {
      a: leaf,
      b: leaf,
      get c() {
        return ++reads;
      },
    }),
    [{ code: 'schema.too_complex', path: ['b'] }],
  );
  assert.equal(reads, 0);
});

test('n, 2n, 4n slots cost one access each, or none past a width bound', () => {
  for (const n of [128, 256, 512]) {
    const values = Array<number>(n).fill(1);
    const entries = Object.fromEntries(values.map((value, i) => [i, value]));
    for (const [schema, input] of [
      [s.array(s.number()), values],
      [s.record(s.string(), s.number()), entries],
      [s.object({}, { unknownKeys: 'passthrough' }), entries],
    ] as const) {
      let reads = 0;
      const counted = new Proxy(input, {
        get(target, key) {
          if (key !== 'length') reads++;
          return Reflect.get(target, key);
        },
      });
      assert.deepEqual(issues(schema, counted, { maxKeys: n - 1, maxElements: n - 1 }), [large(n - 1)]);
      assert.equal(reads, 0);
      assert.deepEqual(s.parse(schema as s.Schema, counted, { maxKeys: n, maxElements: n }), {
        ok: true,
        value: input,
      });
      assert.equal(reads, n);
    }
  }
});

test('each enumeration spends work even when its width alone already fails', () => {
  const values = Object.fromEntries(Array.from({ length: 10_001 }, (_, i) => [i, 1]));
  let enumerations = 0;
  const shared = new Proxy(values, {
    ownKeys(target) {
      enumerations++;
      return Reflect.ownKeys(target);
    },
  });
  const result = issues(s.array(s.record(s.string(), s.number())), Array(101).fill(shared));
  assert.equal(enumerations, 100);
  assert.deepEqual(result.at(-1), large(10_000, [99]));
});

test('map paths spend two segments per pair and the right side of a merge obeys the element limit', () => {
  const data = new Map([[1, 2]]);
  const schema = s.map(s.number(), s.number());
  assert.deepEqual(issues(schema, data, { maxDepth: 1 }), [deep(1)]);
  assert.ok(s.parse(schema, data, { maxDepth: 2 }).ok);
  const a = s.transform(s.number(), () => []);
  const b = s.transform(s.number(), () => [1, 2]);
  assert.deepEqual(issues(s.intersect([a, b]), 0, { maxElements: 1 }), [large(1)]);
});

test('path segments and active lazy calls each have the full depth allowance', () => {
  fc.assert(
    fc.property(fc.nat(8), fc.nat(8), fc.nat(8), (segments, calls, maxDepth) => {
      let schema: s.Schema = s.number();
      let input: unknown = 1;
      for (let i = 0; i < calls; i++) {
        const inner = schema;
        schema = s.lazy(() => inner);
      }
      for (let i = 0; i < segments; i++) {
        schema = s.array(schema);
        input = [input];
      }
      const result = s.parse(schema, input, { maxDepth });
      if (segments <= maxDepth && calls <= maxDepth) assert.deepEqual(result, { ok: true, value: input });
      else
        assert.deepEqual(result, { ok: false, error: [deep(maxDepth, Array(Math.min(segments, maxDepth)).fill(0))] });
    }),
    { examples: [[1, 1, 1]] },
  );
});

test('depth options leave stack space for the caller even on a cycle', () => {
  const shape: s.Schema = s.lazy(() => s.object({ next: shape }));
  const input = { next: {} };
  input.next = input;
  let nested: s.Schema = s.lazy(() => nested);
  for (let i = 0; i < 96; i++) nested = s.object({ next: nested });
  assert.deepEqual(issues(nested, input), [deep(64, Array<string>(64).fill('next'))]);
  assert.deepEqual(issues(shape, input, { maxDepth: 256 }), [deep(256, Array<string>(256).fill('next'))]);
  assert.throws(() => s.parse(shape, input, { maxDepth: 257 }), TypeError);
});

test('inherited properties cannot turn a throwing input access into a callback exception', () => {
  const schema = s.object({ x: s.number() });
  Object.defineProperty(Object.prototype, 'callback', { configurable: true, value: true });
  try {
    assert.deepEqual(
      issues(schema, {
        get x() {
          return raise();
        },
      }),
      [unreadable('x')],
    );
  } finally {
    Reflect.deleteProperty(Object.prototype, 'callback');
  }
});

test('a deleted name cannot read an inherited value later in the walk', () => {
  const values = { valueOf: 1 };
  const key = s.transform(s.string(), (name) => {
    Reflect.deleteProperty(values, name);
    return name;
  });
  assert.deepEqual(s.parse(s.record(key, s.number()), values), { ok: true, value: {} });
  for (const schema of [s.record(s.string(), s.number()), s.object({}, { unknownKeys: 'passthrough' })]) {
    const input = {
      get a() {
        Reflect.deleteProperty(this, 'valueOf');
        return 1;
      },
      valueOf: 2,
    };
    assert.deepEqual(s.parse(schema as s.Schema, input), { ok: true, value: { a: 1 } });
  }
});

test('native map iteration ignores subclass overrides and entries appended by a getter', () => {
  class More extends Map<number, unknown> {
    override get size(): number {
      return Infinity;
    }
    override entries(): never {
      assert.fail();
    }
    override [Symbol.iterator](): never {
      assert.fail();
    }
  }
  const input = new More();
  input.set(1, {
    get n() {
      input.set(2, {});
      return 1;
    },
  });
  assert.deepEqual(s.parse(s.map(s.number(), s.object({ n: s.number() })), input), {
    ok: true,
    value: new Map([[1, { n: 1 }]]),
  });
});

test('an inherited optional flag never makes a field optional', () => {
  const field = Object.setPrototypeOf(s.number(), { optional: true });
  assert.deepEqual(issues(s.object({ n: field }), {}), [{ code: 'schema.missing', path: ['n'] }]);
});

test('a trial keeps depth failures local but a work failure stops even a recursive retry', () => {
  const json: s.Schema = s.lazy(() => s.union([s.string(), s.array(json), s.record(s.string(), json)]));
  let value: unknown = '';
  for (let i = 0; i < 64; i++) value = [value];
  assert.deepEqual(issues(json, value), [{ code: 'schema.no_match', path: [] }]);

  const tree: s.Schema = s.lazy(() =>
    s.union([
      s.object({ a: tree, k: s.literal(1) }),
      s.object({ a: tree, k: s.literal(2) }),
      s.record(s.string(), s.string()),
    ]),
  );
  let listed = 0;
  const wide = Object.fromEntries(Array.from({ length: 10_001 }, (_, i) => [i, 1]));
  value = new Proxy(wide, {
    ownKeys(target) {
      const names = Reflect.ownKeys(target);
      listed += names.length;
      return names;
    },
  });
  for (let i = 0; i < 8; i++) value = { k: 3, a: value };
  const error = issues(tree, value);
  assert.equal(listed, 100 * 10_001);
  assert.deepEqual(error, [{ code: 'schema.too_large', path: Array(8).fill('a'), params: { maximum: 10_000 } }]);
});

test('each attempted option spends a unit before the read and stops once at the failing index', () => {
  const schema = s.array(s.union([s.string(), s.number()]));
  assert.deepEqual(issues(schema, Array(600_000).fill(1)), [{ code: 'schema.too_complex', path: [200_000] }]);
});

test('a merge refuses deep output before listing its keys', () => {
  const part = s.transform(s.number(), () => new Proxy({}, { ownKeys: raise }));
  assert.deepEqual(issues(s.intersect([part, part]), 1, { maxDepth: 0 }), [deep(0)]);
});

test('a budget issue survives provisional failures at the issue limit', () => {
  const branch = s.object({ bad: s.string(), values: s.array(s.number()) });
  assert.deepEqual(issues(s.union([branch]), { values: new Array(1_000_000) }, { maxIssues: 1 }), [
    { code: 'schema.too_complex', path: ['values'] },
  ]);
});

test('only an accepted record name permits a value access, including through Standard Schema', () => {
  const names = s.transform(s.string({ maxLength: 50 }), (key) => key.toLowerCase());
  const schema = s.record(names, s.array(s.number()));
  const long = 'a'.repeat(100_000);
  const input = { A: [1], ok: [2] };
  const rejected = [long, 'CONSTRUCTOR', 'a'];
  for (const name of rejected) Object.defineProperty(input, name, { get: raise, enumerable: true });
  const errors = [
    { code: 'schema.too_long', path: [long], params: { maximum: 50, length: long.length } },
    { code: 'schema.unknown_key', path: ['CONSTRUCTOR'] },
    { code: 'schema.conflict', path: ['a'] },
  ];
  assert.deepEqual(issues(schema, input), errors);
  assert.deepEqual(schema['~standard'].validate(input), {
    issues: errors.map(({ code, path }) => ({ message: code, path })),
  });
});

test('an absent or asynchronous schema is a programming error even on invalid input', () => {
  for (const schema of [undefined, null, {}, s.refineAsync(s.string(), async () => true)]) {
    assert.throws(() => s.parse(schema as never, 'x'), TypeError);
  }
});

test('a throwing length stops a union after charging the other array, whichever side throws', () => {
  const bad = new Proxy([], { get: raise });
  assert.deepEqual(issues(s.union([s.tuple([]), s.number()]), bad), [unreadable()]);
  const emit = (value: unknown) => s.transform(s.number(), () => value);
  for (const length of [0, 1_000_000]) {
    const other = new Proxy([], { get: () => length });
    for (const [a, b] of [
      [bad, other],
      [other, bad],
    ]) {
      const first = s.intersect([emit(a), emit(b)]);
      const result = issues(s.union([first, s.number()]), 0);
      assert.deepEqual(result, length ? [{ code: 'schema.too_complex', path: [] }] : [unreadable()]);
    }
  }
});
