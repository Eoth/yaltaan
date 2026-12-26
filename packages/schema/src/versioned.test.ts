import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assertType, declareAdversarial, fc, HostileError, type Callback, type Equal } from '@yaltaan/testing';
import { readStandard } from '@yaltaan/testing/schema-judge';
import * as v from 'valibot';

import * as s from './index.ts';
import { startRead } from './read.ts';

const one = s.object({ version: s.literal(1), name: s.string() });
const two = s.object({ version: s.literal(2), title: s.string({ minLength: 1 }) });
const three = s.object({ version: s.literal(3), size: s.number({ min: 1 }) });
const versions = { 3: three, 1: one, 2: two };

test('every starting version agrees with the corresponding valibot pipeline', () => {
  const last = v.object({ version: v.literal(3), size: v.pipe(v.number(), v.minValue(1)) });
  const middle = v.pipe(
    v.object({ version: v.literal(2), title: v.pipe(v.string(), v.minLength(1)) }),
    v.transform(({ title }) => ({ version: 3 as const, size: title.length })),
    last,
  );
  const first = v.pipe(
    v.object({ version: v.literal(1), name: v.string() }),
    v.transform(({ name }) => ({ version: 2 as const, title: name + '!' })),
    middle,
  );
  const trace: number[] = [];
  const schema = s.versioned(versions, {
    1: ({ name }) => {
      trace.push(1);
      return { version: 2, title: name + '!' };
    },
    2: ({ title }) => {
      trace.push(2);
      return { version: 3, size: title.length };
    },
  });
  assertType<Equal<s.InferOutput<typeof schema>, { version: 3; size: number }>>();
  assertType<Equal<s.InferInput<typeof schema>, s.InferInput<(typeof versions)[1 | 2 | 3]>>>();
  fc.assert(
    fc.property(fc.string(), fc.integer({ min: 1 }), (name, size) => {
      for (const [input, judge, calls] of [
        [{ version: 1, name }, first, [1, 2]],
        [{ version: 2, title: name + '?' }, middle, [2]],
        [{ version: 3, size }, last, []],
      ] as const) {
        trace.length = 0;
        const expected = readStandard(judge, input);
        assert.ok(expected.valid);
        assert.deepEqual(readStandard(schema, Object.freeze(input)), expected);
        trace.length = 0;
        assert.deepEqual(s.parse(schema, input), { ok: true, value: expected.value });
        assert.deepEqual(trace, calls);
        assert.deepEqual(s.parse(schema, expected.value), { ok: true, value: expected.value });
        assert.deepEqual(trace, calls);
      }
    }),
  );
});

test('the first failed check ends the chain for any length and starting version', () => {
  fc.assert(
    fc.property(fc.array(fc.boolean(), { minLength: 1, maxLength: 16 }), (accepted) => {
      const visited: number[] = [];
      const tables: Record<number, s.Schema> = {};
      const steps: Record<number, () => { version: number }> = {};
      for (const [index, valid] of accepted.entries()) {
        const version = index + 1;
        tables[version] = s.refine(s.object({ version: s.literal(version) }), () => {
          visited.push(version);
          return valid;
        });
        if (version < accepted.length) steps[version] = () => ({ version: version + 1 });
      }
      const build = s.versioned as (schemas: typeof tables, migrations: typeof steps) => s.Schema;
      const schema = build(tables, steps);
      for (let start = 0; start < accepted.length; start++) {
        visited.length = 0;
        const result = s.parse(schema, { version: start + 1 });
        const failed = accepted.indexOf(false, start);
        const end = failed === -1 ? accepted.length : failed + 1;
        assert.deepEqual(
          visited,
          accepted.slice(start, end).map((_, i) => start + i + 1),
        );
        if (failed === -1) assert.deepEqual(result, { ok: true, value: { version: end } });
        else if (failed === start)
          assert.deepEqual(result, { ok: false, error: [{ code: 'schema.refinement', path: [] }] });
        else
          assert.deepEqual(result, {
            ok: false,
            error: [{ code: 'schema.migration_failed', path: [], params: { version: end } }],
          });
      }
    }),
  );
});

test('each step sees the checked output and returns the input of its successor', () => {
  const a = s.transform(one, ({ name }) => name.length);
  const b = s.object({ version: s.literal(2), n: s.transform(s.string(), Number) });
  const c = s.transform(three, ({ size }) => size * 2);
  const schema = s.versioned(
    { 1: a, 2: b, 3: c },
    {
      1: (length) => ({ version: 2, n: length.toFixed() }),
      2: ({ n }) => ({ version: 3, size: n + 1 }),
    },
  );
  assertType<Equal<s.InferOutput<typeof schema>, number>>();
  assert.deepEqual(s.parse(schema, { version: 1, name: 'abc' }), { ok: true, value: 8 });
  assert.deepEqual(s.parse(schema, { version: 2, n: '6' }), { ok: true, value: 14 });
  assert.deepEqual(s.parse(schema, { version: 3, size: 7 }), { ok: true, value: 14 });
});

const unknown = { code: 'schema.unknown_version', path: ['version'] };

test('only an own numeric tag in the declared interval selects a schema', () => {
  const schema = s.versioned({ 1: one, 2: two }, { 1: ({ name }) => ({ version: 2, title: name }) });
  const poison = { valueOf: () => assert.fail(), toString: () => assert.fail() };
  const tags = [
    undefined,
    null,
    false,
    true,
    -Infinity,
    -1,
    -0,
    0,
    0.1,
    1.5,
    3,
    1e100,
    Infinity,
    NaN,
    '1',
    '01',
    '1.0',
    'constructor',
    1n,
    Symbol(),
    new Number(1),
    poison,
    [1],
  ];
  for (const input of [{}, ...tags.map((version) => ({ version }))]) {
    Object.defineProperty(input, 'name', { get: () => assert.fail() });
    assert.deepEqual(s.parse(schema, input), { ok: false, error: [unknown] });
  }
  const input = Object.assign(Object.create(null) as object, { name: 'Ada' });
  Object.defineProperty(input, 'version', { value: 1 });
  assert.deepEqual(s.parse(schema, input), { ok: true, value: { version: 2, title: 'Ada' } });
  const inherited = new Proxy({}, { get: () => 1 });
  assert.deepEqual(s.parse(schema, inherited), { ok: false, error: [unknown] });
  assert.deepEqual(readStandard(s.array(schema), [{}]), { valid: false, paths: [[0, 'version']] });
  for (const bad of [false, null, undefined, [], Object.create({ version: 1 })]) {
    assert.deepEqual(s.parse(schema, bad), {
      ok: false,
      error: [{ code: 'schema.invalid_type', path: [], params: { expected: 'object' } }],
    });
  }
});

test('failed steps identify their destination and never feed another step', () => {
  for (const migrate of [
    () => {
      throw null;
    },
    () => ({ version: 2 as const, title: '' }),
    () => ({ version: 3, size: 1 }) as never,
    () => ({ version: 1, name: '' }) as never,
    () => null as never,
  ]) {
    let calls = 0;
    const draft = s.versioned(versions, {
      1: () => {
        calls++;
        return migrate();
      },
      2: () => {
        calls++;
        throw 0;
      },
    });
    const schema = s.object({ draft });
    for (const abortEarly of [false, true]) {
      for (const input of [
        { version: 1, name: 'a' },
        { version: 2, title: 'b' },
      ]) {
        calls = 0;
        const params = { version: input.version + 1 };
        assert.deepEqual(s.parse(schema, { draft: input }, { abortEarly }), {
          ok: false,
          error: [{ code: 'schema.migration_failed', path: ['draft'], params }],
        });
        assert.equal(calls, 1);
      }
    }
  }
});

test('source issues stay intact, siblings share the read and callback errors escape', () => {
  let calls = 0;
  const draft = s.versioned(
    { 1: one, 2: two },
    {
      1: ({ name }) => {
        calls++;
        return { version: 2, title: name };
      },
    },
  );
  const input = [{ version: 1 }, { version: 1, name: '' }, { version: 1, name: 'ok' }, {}];
  const schema = s.array(draft);
  assert.deepEqual(s.parse(schema, input, { abortEarly: true }), {
    ok: false,
    error: [{ code: 'schema.missing', path: [0, 'name'] }],
  });
  assert.equal(calls, 0);
  assert.deepEqual(s.parse(schema, input), {
    ok: false,
    error: [
      { code: 'schema.missing', path: [0, 'name'] },
      { code: 'schema.migration_failed', path: [1], params: { version: 2 } },
      { ...unknown, path: [3, 'version'] },
    ],
  });
  assert.equal(calls, 2);
  const cause = new Error();
  const fail = (): never => {
    throw cause;
  };
  const throws = s.versioned({ 1: one, 2: s.refine(two, fail) }, { 1: () => ({ version: 2, title: 'x' }) });
  assert.throws(
    () => s.parse(throws, input[2]),
    (error) => error === cause,
  );
  const unreadable = Object.defineProperty({}, 'version', { get: fail });
  assert.deepEqual(s.parse(draft, unreadable), {
    ok: false,
    error: [{ code: 'schema.unreadable', path: ['version'] }],
  });
});

test('a failed source reports exactly what its own schema reports', () => {
  const second = s.object({ version: s.literal(2), n: s.number(), t: s.string() });
  const schema = s.versioned({ 1: one, 2: second }, { 1: () => assert.fail() });
  for (const abortEarly of [false, true]) {
    const input = { version: 2 };
    assert.deepEqual(s.parse(schema, input, { abortEarly }), s.parse(second, input, { abortEarly }));
  }
});

test('the next tag is mandatory even when a schema would accept another tag', () => {
  const lax = s.object({ version: s.number(), title: s.string() }) as unknown as typeof two;
  const schema = s.versioned({ 1: one, 2: lax }, { 1: () => ({ version: 1, title: 'x' }) as never });
  assert.deepEqual(s.parse(schema, { version: 1, name: 'x' }), {
    ok: false,
    error: [{ code: 'schema.migration_failed', path: [], params: { version: 2 } }],
  });
});

test('both tables are complete own-key snapshots', () => {
  const tables = { 1: one, 2: two };
  const steps = { 1: () => ({ version: 2 as const, title: 'x' }) };
  const schema = s.versioned(tables, steps);
  tables[2] = s.object({ version: s.literal(2), title: s.string({ minLength: 5 }) });
  steps[1] = () => assert.fail();
  assert.deepEqual(s.parse(schema, { version: 1, name: 'a' }), { ok: true, value: { version: 2, title: 'x' } });
  for (const [schemas, migrations] of [
    [{}, {}],
    [{ 2: two }, {}],
    [{ 1: one, 3: three }, steps],
    [{ 1: one, '02': two }, steps],
    [{ 1: null }, {}],
    [tables, {}],
    [tables, { 1: true }],
    [tables, { 2: String }],
    [tables, { ...steps, 2: String }],
    [tables, Object.create(steps)],
    [tables, Object.assign(Object.create(steps), { x: true })],
    [{ 1: one, x: true, __proto__: { 2: two } }, steps],
    [tables, { ...steps, [Symbol()]: String }],
  ])
    assert.throws(() => s.versioned(schemas as never, migrations as never), TypeError);
});

test('a migration spends the enclosing work budget before calling application code', () => {
  let calls = 0;
  const schema = s.versioned(
    { 1: one, 2: two },
    {
      1: () => {
        calls++;
        return { version: 2, title: 'a' };
      },
    },
  );
  const input = { version: 1, name: 'x' };
  // One tag and two fields leave no room for the migration.
  const reading = startRead();
  reading.remaining = 3;
  schema['~run'](input, reading);
  assert.deepEqual(reading.issues, [{ code: 'schema.too_complex', path: [] }]);
  assert.equal(calls, 0);
  const last = startRead();
  last.remaining = 7;
  assert.deepEqual(schema['~run'](input, last), { version: 2, title: 'a' });
  assert.deepEqual(last.issues, []);
  assert.equal(last.remaining, 0);
  assert.equal(calls, 1);
});

test('the shared work limit survives a failed destination check at the draft path', () => {
  const second = s.object({ version: s.literal(2), xs: s.lazy(() => s.array(s.number({ max: 0 }))) });
  const input = { draft: { version: 1, name: '' } };
  fc.assert(
    fc.property(fc.nat(32), fc.boolean(), (length, invalid) => {
      const xs = Array<number>(length).fill(invalid ? 1 : 0);
      const draft = s.versioned({ 1: one, 2: second }, { 1: () => ({ version: 2, xs }) });
      const schema = s.object({ draft });
      // Five fields, two tags, one migration, one lazy expansion and one unit per element.
      for (const remaining of [length + 8, length + 9]) {
        const reading = startRead();
        const { issues } = reading;
        reading.remaining = remaining;
        schema['~run'](input, reading);
        assert.equal(reading.remaining, remaining - length - 9);
        if (remaining === length + 8) assert.deepEqual(issues, [{ code: 'schema.too_complex', path: ['draft'] }]);
        else if (invalid && length)
          assert.deepEqual(issues, [{ code: 'schema.migration_failed', path: ['draft'], params: { version: 2 } }]);
        else assert.deepEqual(issues, []);
      }
    }),
  );
});

function checkTag(version: unknown): void {
  const schema = s.versioned({ 1: one }, {});
  const result = s.parse(schema, { version, name: 'Ada' });
  if (version === 1) assert.deepEqual(result, { ok: true, value: { version, name: 'Ada' } });
  else assert.deepEqual(result, { ok: false, error: [unknown] });
}

declareAdversarial('@yaltaan/schema', 'versioned', {
  boundary: checkTag,
  structures: checkTag,
  unicode: checkTag,
  hostile: (input) => {
    const schema = s.versioned({ 1: one }, {});
    try {
      assert.deepEqual(s.parse(schema, input), s.parse(schema, input));
    } catch (error) {
      assert.ok(error instanceof HostileError || error instanceof TypeError);
    }
  },
  callbacks: (callback: Callback) => {
    let called = false;
    let returned = false;
    const schema = s.versioned(
      { 1: one, 2: two },
      {
        1: () => {
          called = true;
          callback(0, 0, []);
          returned = true;
          return { version: 2, title: 'x' };
        },
      },
    );
    assert.equal(s.parse(schema, { version: 1, name: '' }).ok, returned);
    assert.ok(called);
  },
  async: { na: 'synchronous migrations only' },
});

if (false) {
  const step = () => ({ version: 2 as const, title: 'x' });
  // @ts-expect-error version 2 still needs a migration
  s.versioned(versions, { 1: step });
  // @ts-expect-error version 1 cannot be skipped
  s.versioned(versions, { 2: () => ({ version: 3, size: 1 }) });
  // @ts-expect-error migration returns the input of version 2
  s.versioned({ 1: one, 2: two }, { 1: () => ({ version: 2, title: 1 }) });
  // @ts-expect-error migrations take the checked output of version 1
  s.versioned({ 1: one, 2: two }, { 1: (value: string) => ({ version: 2, title: value }) });
  // @ts-expect-error synchronous only
  s.versioned({ 1: one, 2: two }, { 1: async () => step() });
  // @ts-expect-error tags match their table keys
  s.versioned({ 1: two }, {});
  // @ts-expect-error the last version has no migration
  s.versioned({ 1: one }, { 1: step });
  // @ts-expect-error no gaps
  s.versioned({ 1: one, 3: three }, { 1: step });
  // @ts-expect-error at least one version
  s.versioned({}, {});
}

// Tuple positions give an independent interval of keys, including every decimal carry through 1,000.
type Ten<T extends unknown[]> = [...T, ...T, ...T, ...T, ...T, ...T, ...T, ...T, ...T, ...T];
type Positions<T extends unknown[]> = { [K in keyof T]: K extends `${infer N extends number}` ? N : never };
type Thousand = Ten<Ten<Ten<[0]>>>;
type Targets = Positions<[...Thousand, 0]> extends [0, ...infer Rest] ? Rest : never;
type Tag<K> = { version: K };
type Tables = { [K in Targets[number]]: s.Schema<Tag<K>> };
declare const long: Tables;
declare const steps: { [K in Exclude<Targets[number], 1000>]: (value: Tag<K>) => Tag<Targets[K]> };
declare const flag: boolean;
declare const variable: Pick<typeof versions, 1 | 2> | typeof versions;

if (false) {
  interface Pair {
    1: typeof one;
    2: typeof two;
  }
  const pair: Pair = { 1: one, 2: two };
  const draft = s.versioned(pair, { 1: ({ name }) => ({ version: 2, title: name }) });
  assertType<Equal<s.InferOutput<typeof draft>, s.InferOutput<typeof two>>>();
  assertType<Equal<s.InferInput<typeof draft>, s.InferInput<Pair[1 | 2]>>>();
  // @ts-expect-error a conditional table cannot make a version optional
  s.versioned(flag ? { 1: one, 2: two } : { 1: one }, { 1: () => false });
  // @ts-expect-error the two branches must have the same keys even with a valid step
  s.versioned(variable, { 1: () => ({ version: 2, title: 'x' }) });
  const alternate = s.object({ version: s.literal(2), n: s.number() });
  const choice = flag ? { 1: one, 2: two } : { 1: one, 2: alternate };
  const either = s.versioned(choice, { 1: ({ name }) => ({ version: 2, title: name, n: name.length }) });
  assertType<Equal<s.InferOutput<typeof either>, s.InferOutput<typeof two | typeof alternate>>>();
  // @ts-expect-error the step must satisfy both possible destinations
  s.versioned(choice, { 1: () => ({ version: 2, title: 'x' }) });

  const only = s.versioned({ 1: one }, {});
  assertType<Equal<s.InferOutput<typeof only>, s.InferOutput<typeof one>>>();
  const last = s.versioned(long, steps);
  assertType<Equal<s.InferOutput<typeof last>, { version: 1000 }>>();
  assertType<Equal<s.InferInput<typeof last>['version'], Targets[number]>>();
  // @ts-expect-error the last step must return version 1,000
  s.versioned(long, { ...steps, 999: () => ({ version: 999 }) });
}

test('the tag obeys depth before access, and each migration checks its own destination limits', () => {
  const second = s.object({ version: s.literal(2), xs: s.withDefault(s.array(s.number()), [1]) });
  const draft = s.versioned({ 1: one, 2: second }, { 1: () => ({ version: 2 }) });
  let calls = 0;
  const input = {
    get version() {
      calls++;
      return 1;
    },
    name: 'x',
  };
  assert.deepEqual(s.parse(draft, input, { maxDepth: 0 }), {
    ok: false,
    error: [{ code: 'schema.too_deep', path: [], params: { maximum: 0 } }],
  });
  assert.equal(calls, 0);
  assert.deepEqual(s.parse(draft, input, { maxKeys: 1 }), {
    ok: false,
    error: [{ code: 'schema.too_large', path: [], params: { maximum: 1 } }],
  });
  for (const options of [{ maxDepth: 1 }, { maxElements: 0 }]) {
    assert.deepEqual(s.parse(draft, input, options), {
      ok: false,
      error: [{ code: 'schema.migration_failed', path: [], params: { version: 2 } }],
    });
  }
  assert.deepEqual(s.parse(draft, input, { maxElements: 1, maxDepth: 2 }), {
    ok: true,
    value: { version: 2, xs: [1] },
  });
});

test('exhaustion in generated data stops even an enclosing union and an asynchronous read', async () => {
  const next = s.object({ version: s.literal(2), items: s.array(s.number()) });
  const items = new Array<number>(1_000_000);
  const draft = s.versioned({ 1: one, 2: next }, { 1: () => ({ version: 2, items }) });
  const local = s.object({ draft: s.union([draft, one]) });
  const input = { draft: { version: 1, name: 'ok' } };
  const remote = s.refineAsync(local, async () => assert.fail());
  for (const maxIssues of [0, 1, 2]) {
    const expected = maxIssues
      ? { code: 'schema.too_complex', path: ['draft'] }
      : { code: 'schema.too_many_issues', path: [], params: { maximum: 0 } };
    assert.deepEqual(s.parse(local, input, { maxIssues }), { ok: false, error: [expected] });
    assert.deepEqual(await s.parseAsync(remote, input, { maxIssues }), { ok: false, error: [expected] });
  }
  assert.deepEqual(await remote['~standard'].validate(input), {
    issues: [{ message: 'schema.too_complex', path: ['draft'] }],
  });
});

test('a whole inverse can write any accepted version and must survive migration', () => {
  const first = s.object({ version: s.literal(1), n: s.withDefault(s.string(), '0') });
  const last = s.object({ version: s.literal(2), n: s.number() });
  const draft = s.versioned({ 1: first, 2: last }, { 1: ({ n }) => ({ version: 2, n: Number(n) }) });
  const old = s.codec(draft, ({ n }) => ({ version: 1 as const, n: String(n) }));
  const current = s.codec(draft, (value) => value);
  fc.assert(
    fc.property(fc.integer(), (n) => {
      const value = { version: 2, n };
      for (const [schema, wire] of [
        [old, { version: 1, n: String(n) }],
        [current, value],
      ] as const) {
        const result = s.encode(schema, value);
        assert.deepEqual(result, { ok: true, value: wire });
        assert.ok(result.ok);
        assert.deepEqual(s.decode(schema, result.value), { ok: true, value });
      }
    }),
  );
  const lossy = s.codec(draft, () => ({ version: 1 as const }));
  assert.deepEqual(s.encode(lossy, { version: 2, n: 1 }), {
    ok: false,
    error: [{ code: 'schema.conflict', path: [] }],
  });
  // @ts-expect-error a migration alone does not supply an inverse
  assert.deepEqual(s.encode(draft, { version: 2, n: 1 }), {
    ok: false,
    error: [{ code: 'schema.conflict', path: [] }],
  });
});

test('a generated getter has no saved path, and a budget failure prevents reading the next draft', () => {
  const second = s.object({ version: s.literal(2), xs: s.array(s.number()) });
  const saved = { version: 1, name: 'x' };
  const broken = s.versioned(
    { 1: one, 2: second },
    {
      1: () => ({
        version: 2,
        get xs(): number[] {
          throw null;
        },
      }),
    },
  );
  assert.deepEqual(s.parse(s.array(broken), [saved]), {
    ok: false,
    error: [{ code: 'schema.unreadable', path: [0] }],
  });
  let calls = 0;
  const draft = s.versioned(
    { 1: one, 2: second },
    {
      1: () => {
        calls++;
        return { version: 2, xs: new Array<number>(1_000_001) };
      },
    },
  );
  assert.deepEqual(s.parse(s.array(draft), [saved, saved]), {
    ok: false,
    error: [{ code: 'schema.too_large', path: [0], params: { maximum: 1_000_000 } }],
  });
  assert.equal(calls, 1);
});
