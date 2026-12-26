import assert from 'node:assert/strict';
import { test } from 'node:test';

import { equal } from '@yaltaan/core/equal';
import { declareAdversarial, fc, type Callback } from '@yaltaan/testing';
import { readStandard } from '@yaltaan/testing/schema-judge';
import { Temporal } from 'temporal-polyfill';
import * as v from 'valibot';
import * as s from './index.ts';

function decimal() {
  return s.codec(s.transform(s.string(), Number), String);
}

function roundTrip(schema: s.Codec, output: unknown, wire: unknown): void {
  const result = s.encode(schema, output);
  assert.deepEqual(result, { ok: true, value: wire });
  assert.ok(result.ok);
  const read = s.decode(schema, result.value);
  assert.ok(read.ok && equal(read.value, output));
  assert.deepEqual(read, s.parse(schema, wire));
}

const layers = ['object', 'array', 'nullable', 'optional', 'default', 'union', 'tuple', 'record', 'tagged'] as const;
interface Pair {
  schema: s.Codec;
  reference: v.GenericSchema;
  input: unknown;
  output: unknown;
  wire: unknown;
}

function wrap(kind: (typeof layers)[number], mode: number, pair: Pair): Pair {
  const { schema, reference, input, output, wire } = pair;
  switch (kind) {
    case 'object':
      return {
        schema: s.object({ a: schema }),
        reference: v.object({ a: reference }),
        input: { a: input },
        output: { a: output },
        wire: { a: wire },
      };
    case 'array':
      return {
        schema: s.array(schema),
        reference: v.array(reference),
        input: [input, wire],
        output: [output, output],
        wire: [wire, wire],
      };
    case 'nullable':
      return {
        schema: s.nullable(schema),
        reference: v.nullable(reference),
        ...(mode ? { input, output, wire } : { input: null, output: null, wire: null }),
      };
    case 'optional':
      return {
        schema: s.object({ a: s.optional(schema) }),
        reference: v.object({ a: v.optional(reference) }),
        input: mode === 0 ? {} : { a: mode === 1 ? undefined : input },
        output: mode === 0 ? {} : { a: mode === 1 ? undefined : output },
        wire: mode === 0 ? {} : { a: mode === 1 ? undefined : wire },
      };
    case 'default':
      return {
        schema: s.object({ a: s.withDefault(schema, input) }),
        reference: v.object({ a: v.optional(reference, () => input) }),
        input: mode ? {} : { a: undefined },
        output: { a: output },
        wire: { a: wire },
      };
    case 'union':
      return {
        schema: s.union([s.boolean(), schema]),
        reference: v.union([v.boolean(), reference]),
        input,
        output,
        wire,
      };
    case 'tuple':
      return {
        schema: s.tuple([schema, s.literal(1)]),
        reference: v.strictTuple([reference, v.literal(1)]),
        input: [input, 1],
        output: [output, 1],
        wire: [wire, 1],
      };
    case 'record':
      return {
        schema: s.record(s.string(), schema),
        reference: v.record(v.string(), reference),
        input: { x: input },
        output: { x: output },
        wire: { x: wire },
      };
    case 'tagged':
      return {
        schema: s.discriminatedUnion('t', [s.object({ t: s.literal(1), a: schema }), s.object({ t: s.literal(2) })]),
        reference: v.variant('t', [v.object({ t: v.literal(1), a: reference }), v.object({ t: v.literal(2) })]),
        input: { t: 1, a: input },
        output: { t: 1, a: output },
        wire: { t: 1, a: wire },
      };
  }
}

test('generated codecs agree with valibot, write the native spelling and round trip under core equality', () => {
  fc.assert(
    fc.property(
      fc.array(fc.tuple(fc.constantFrom(...layers), fc.integer({ min: 0, max: 4 })), { maxLength: 10 }),
      fc.integer(),
      (steps, n) => {
        let pair: Pair = {
          schema: decimal(),
          reference: v.pipe(v.string(), v.transform(Number)),
          input: ' ' + n,
          output: n,
          wire: String(n),
        };
        for (const [layer, mode] of steps) pair = wrap(layer, mode, pair);
        const { schema, reference, input, output, wire } = pair;
        assert.deepEqual(readStandard(schema, input), readStandard(reference, input));
        assert.deepEqual(s.decode(schema, input), { ok: true, value: output });
        roundTrip(schema, output, wire);
      },
    ),
    { numRuns: 1000 },
  );
});

test('on arbitrary data a successful write has exactly the requested output', () => {
  const shape = s.object({ a: s.withDefault(decimal(), '1'), b: s.optional(s.array(decimal())) });
  const schema = s.union([shape, s.nullable(decimal())]);
  const atom = fc.oneof(fc.integer(), fc.string(), fc.boolean(), fc.constant(null));
  fc.assert(
    fc.property(
      fc.oneof(fc.anything({ maxDepth: 3 }), atom, fc.record({ a: atom, b: fc.array(atom) }, { requiredKeys: [] })),
      (value) => {
        const result = s.encode(schema, value);
        if (!result.ok) {
          assert.ok(result.error.length > 0);
          return;
        }
        const read = s.decode(schema, result.value);
        assert.ok(read.ok && equal(read.value, value));
      },
    ),
    { numRuns: 1000 },
  );
});

test('each inverse is tried against the entire ordered union, even below an object', () => {
  const first = s.codec(
    s.transform(s.string(), (x) => '!' + x),
    (x) => x.slice(1),
  );
  const second = s.codec(
    s.transform(s.literal(1), () => 'one'),
    () => 1 as const,
  );
  const either = s.union([first, second]);
  roundTrip(s.object({ a: s.array(either) }), { a: ['one', '!two'] }, { a: [1, 'two'] });
  const shadowed = s.union([s.string(), decimal()]);
  assert.deepEqual(s.encode(shadowed, 3), { ok: false, error: [{ code: 'schema.no_match', path: [] }] });
  const inverse = s.codec(
    s.transform(s.string(), (x) => x.toUpperCase()),
    (x) => x.toLowerCase(),
  );
  roundTrip(s.union([inverse, s.number()]), 2, 2);
  roundTrip(s.union([inverse, s.string()]), 'RED', 'red');
});

test('invalid output, throwing access, callback failures and excessive width are results', () => {
  const bomb = new Proxy(
    {},
    {
      get: () => {
        throw Error();
      },
    },
  );
  const explode = (): never => {
    throw bomb;
  };
  const broken = s.codec(s.string(), explode);
  const unreadable = { ok: false, error: [{ code: 'schema.unreadable', path: ['a'] }] };
  assert.deepEqual(s.encode(s.object({ a: broken }), { a: '' }), unreadable);
  assert.deepEqual(
    s.encode(s.object({ a: s.string() }), {
      get a() {
        return explode();
      },
    }),
    unreadable,
  );
  const badRead = s.codec(s.transform(s.string(), explode), () => '');
  assert.deepEqual(s.encode(s.object({ a: badRead }), { a: '' }), unreadable);
  assert.throws(
    () => s.decode(badRead, ''),
    (error) => error === bomb,
  );
  assert.throws(() => s.codec(s.number(), null!), TypeError);
  assert.throws(() => s.codec(null as unknown as s.Schema, String), TypeError);
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  assert.ok(!s.encode(s.object({}), revoked.proxy).ok);
  assert.ok(!s.encode(s.array(s.optional(s.number())), Array(1)).ok);
  assert.ok(!s.encode(s.array(s.number()), Array(2 ** 32 - 1)).ok);
  assert.ok(!s.encode(s.object({}), { lost: true }).ok);
  assert.ok(!s.encode(s.object({ n: s.withDefault(decimal(), '9') }), {}).ok);
  assert.ok(!s.encode(decimal(), '1').ok);
  assert.ok(
    !s.encode(
      s.codec(s.number(), () => 0),
      5,
    ).ok,
  );
});

test('refinement sees decoded values, defaults are written, and a missing optional field stays absent', () => {
  const schema = s.withMessages(
    s.object({
      n: s.withDefault(
        s.refine(decimal(), (n) => typeof n === 'number' && n >= 0),
        '3',
      ),
      x: s.optional(decimal(), { exactOptional: true }),
    }),
    () => 'invalid',
  );
  roundTrip(schema, { n: 3 }, { n: '3' });
  assert.deepEqual(s.encode(schema, { n: -1 }), { ok: false, error: [{ code: 'schema.refinement', path: ['n'] }] });
  assert.ok(!s.encode(schema, { n: 3, x: undefined }).ok);
  roundTrip(s.deepPartial(s.object({ a: s.object({ n: decimal() }) })), { a: { n: 2 } }, { a: { n: '2' } });
});

test('collection keys and members obey native identity and codecs can cover a whole conversion', () => {
  roundTrip(s.map(decimal(), s.set(decimal())), new Map([[2, new Set([1])]]), new Map([['2', new Set(['1'])]]));
  assert.ok(!s.encode(s.set(s.object({})), new Set([{}])).ok);
  const key = s.codec(
    s.transform(s.string(), (x) => x.slice(1)),
    (x) => '_' + x,
  );
  roundTrip(s.record(key, decimal()), { x: 2 }, { _x: '2' });
  const date = s.codec(
    s.transform(s.number(), (n) => new Date(n)),
    (d) => d.getTime(),
  );
  roundTrip(date, new Date(123), 123);
  const length = s.transform(s.string(), (x) => x.length);
  roundTrip(
    s.codec(s.object({ length }), ({ length }) => ({ length: 'a'.repeat(length) })),
    { length: 2 },
    { length: 'aa' },
  );
});

test('checks of failed alternatives and hostile converted values stay bounded', () => {
  const large = s.codec(s.array(s.number(), { maxLength: 1 }), () => Array(600_000));
  const choice = s.union([large, large, s.number()]);
  assert.equal(s.encode(choice, 0).ok, false);
  const once = s.union([large, s.number()]);
  roundTrip(once, 0, 0);
  assert.deepEqual(s.encode(s.array(once), [0, 0]), {
    ok: false,
    error: [{ code: 'schema.too_large', path: [1], params: { maximum: 1 } }],
  });
  const obj = s.codec(
    s.transform(s.string(), () => ({
      get next(): unknown {
        return this;
      },
    })),
    () => '',
  );
  let reads = 0;
  const fresh = (): unknown => ({
    get next() {
      reads++;
      return fresh();
    },
  });
  assert.ok(!s.encode(obj, fresh()).ok);
  assert.ok(reads <= 64);
});

for (const name of ['codec', 'encode', 'decode']) {
  const check = (input: unknown) => {
    const schema = s.codec(s.string(), (value) => value);
    const result = name === 'decode' ? s.decode(schema, input) : s.encode(schema, input);
    assert.equal(result.ok, typeof input === 'string');
    if (result.ok) assert.equal(result.value, input);
  };
  declareAdversarial('@yaltaan/schema', name, {
    boundary: check,
    structures: check,
    hostile: check,
    unicode: check,
    callbacks: (callback: Callback) => {
      let failed = false;
      const invoke = () => {
        try {
          callback(0, 0, []);
        } catch (error) {
          failed = true;
          throw error;
        }
        return 0;
      };
      if (name === 'decode') {
        const schema = s.codec(s.transform(s.number(), invoke), Number);
        try {
          assert.ok(s.decode(schema, 0).ok);
        } catch (error) {
          if (!failed) throw error;
        }
      } else {
        const result = s.encode(s.codec(s.number(), invoke), 0);
        assert.equal(result.ok, !failed);
      }
    },
    async: { na: 'synchronous, no signal' },
  });
}

test('opaque temporal values compare as core compares them', () => {
  const day = s.codec(
    s.transform(s.string(), (x) => Temporal.PlainDate.from(x)),
    (d) => d.toString(),
  );
  roundTrip(day, Temporal.PlainDate.from('2000-02-29'), '2000-02-29');
  assert.ok(!s.encode(day, '2000-02-29').ok);
});

test('a comparison charges even the own names it ignores, before touching any value', () => {
  let reads = 0;
  const output = Object.fromEntries(Array.from({ length: 10_001 }, () => [Symbol(), 0]));
  const schema = s.codec(
    s.transform(s.number(), () => ({})),
    () => 1,
  );
  const input = new Proxy(output, {
    getOwnPropertyDescriptor() {
      reads++;
      return undefined;
    },
  });
  assert.deepEqual(s.encode(schema, input), {
    ok: false,
    error: [{ code: 'schema.too_large', path: [], params: { maximum: 10_000 } }],
  });
  assert.equal(reads, 0);
});

test('undefined can itself be the decoded value of a default', () => {
  const absent = s.codec(
    s.transform(s.string(), () => undefined),
    (value) => (value === undefined ? 'none' : 'wrong'),
  );
  roundTrip(s.withDefault(absent, 'empty'), undefined, 'none');
});

test('a failed candidate can throw deep in its forward check without leaking a path or changing direction', () => {
  const broken = s.codec(
    s.object({
      a: s.transform(s.string(), (): never => {
        throw null;
      }),
    }),
    () => ({ a: '' }),
  );
  const field = s.union([broken, decimal()]);
  roundTrip(s.array(field), [5, 6], ['5', '6']);
  assert.deepEqual(s.encode(s.array(field), [5, false]), {
    ok: false,
    error: [{ code: 'schema.no_match', path: [1] }],
  });
});

test('even a JavaScript call cannot encode through an unpaired transformation', () => {
  const bare = s.transform(s.string(), (x) => x.toUpperCase());
  // @ts-expect-error a JavaScript caller has no static check
  assert.deepEqual(s.encode(bare, 'ABC'), { ok: false, error: [{ code: 'schema.conflict', path: [] }] });
});

function constant(value: unknown) {
  return s.codec(
    s.transform(s.number(), () => value),
    () => 1,
  );
}

const conflict = { ok: false, error: [{ code: 'schema.conflict', path: [] }] };

test('native collection operations used by core equality cannot be shadowed on either side', () => {
  for (const make of [() => new Map([[0, 1]]), () => new Set([1])]) {
    const clean = make();
    const operations = ['size', 'has', Symbol.iterator];
    if (clean instanceof Map) operations.push('get');
    for (const key of operations) {
      const altered = Object.defineProperty(make(), key, {
        value: key === 'size' ? 0 : key === 'has' ? () => false : key === 'get' ? () => 2 : () => [2].values(),
      });
      if (key !== Symbol.iterator) assert.ok(!equal(clean, altered));
      assert.deepEqual(s.encode(constant(clean), altered), conflict);
      assert.deepEqual(s.encode(constant(altered), clean), conflict);
    }
    const schema = clean instanceof Map ? s.map(s.number(), s.number()) : s.set(s.number());
    assert.deepEqual(s.encode(schema, Object.defineProperty(make(), 'size', { value: 0 })), conflict);
  }
});

test('arrays with a record prototype cannot hide a field from core equality', () => {
  for (const prototype of [null, Object.prototype]) {
    const tagged = (tag: string) => Object.setPrototypeOf(Object.assign([1], { tag }), prototype);
    const left = tagged('A');
    const right = tagged('B');
    assert.ok(!equal(left, right));
    assert.deepEqual(s.encode(constant(left), right), conflict);
  }
});

test('even a comparison rejected on width or mismatched lengths spends the announced slots', () => {
  for (const size of [1_000_001, 1_000_000, 500_000]) {
    const large = constant(Array(size).fill(0));
    const choice = s.union([large, large, s.tuple([])]);
    const issue =
      size > 1_000_000
        ? { code: 'schema.too_large', path: [], params: { maximum: 1_000_000 } }
        : { code: 'schema.too_complex', path: [] };
    assert.deepEqual(s.encode(choice, []), { ok: false, error: [issue] });
  }
});

test('the comparison has exactly the path depth of the corresponding structural map read', () => {
  for (const pairs of [[], [[0, 1] as const]]) {
    let schema: s.Schema = s.map(s.number(), s.number());
    let left: unknown = new Map(pairs);
    let right: unknown = new Map(pairs);
    for (let depth = 0; depth <= 64; depth++) {
      if (depth >= 62) {
        const read = s.decode(schema, right);
        const result = s.encode(constant(left), right);
        assert.equal(result.ok, read.ok, `${depth} arrays, ${pairs.length} pairs`);
        if (!result.ok && !read.ok) assert.equal(result.error[0]?.code, read.error[0]?.code);
      }
      schema = s.array(schema);
      left = [left];
      right = [right];
    }
  }
});

test('a constant inverse cannot substitute another value under the same map key', () => {
  fc.assert(
    fc.property(fc.string(), fc.uniqueArray(fc.integer(), { minLength: 2, maxLength: 2 }), (key, [a, b]) => {
      const left = new Map([[key, a]]);
      const right = new Map([[key, b]]);
      assert.ok(!equal(left, right));
      assert.deepEqual(s.encode(constant(left), right), conflict);
    }),
  );
});

test('array comparisons and merges spend the larger valid length in either order, after depth', () => {
  const size = fc.constantFrom(999_995, 999_996, 999_997, 1_000_000, 1_000_001);
  const shorter = fc.oneof(fc.nat(900_000), fc.constantFrom(NaN, -1, 2 ** 32, '1'));
  let reads = 0;
  let listings = 0;
  const announced = (length: unknown) =>
    new Proxy([], {
      get: () => {
        reads++;
        return length;
      },
      ownKeys: () => {
        listings++;
        return ['length'];
      },
    });
  const nest = (value: unknown, depth: number): unknown => {
    for (let i = 0; i < depth; i++) value = [value];
    return value;
  };
  fc.assert(
    fc.property(size, shorter, fc.constantFrom(0, 1, 63, 64), (width, other, depth) => {
      const large = announced(width);
      const small = announced(other);
      for (const [a, b] of [
        [large, small],
        [small, large],
      ]) {
        const x = nest(a, depth);
        const y = nest(b, depth);
        const fallback = s.codec(
          s.transform(s.string(), () => y),
          () => '',
        );
        reads = 0;
        const compared = s.encode(s.union([constant(x), fallback]), y);
        assert.equal(reads, depth === 64 ? 0 : 2);
        reads = 0;
        const part = (output: unknown) => s.transform(s.number(), () => output);
        const merged = s.intersect([part(a), part(b)]);
        const written = s.encode(
          s.codec(s.union([merged, s.number()]), () => 0),
          0,
        );
        assert.equal(reads, 2);
        assert.equal(listings, 0);
        // Two inverse trials with one then two forward trials. A merge tries two parts and two alternatives.
        for (const [result, units, value] of [
          [compared, depth === 64 ? 0 : width + depth + 5, ''],
          [written, width + 4, 0],
        ] as const) {
          if (units <= 1_000_000) assert.deepEqual(result, { ok: true, value });
          else {
            assert.ok(!result.ok);
            assert.equal(result.error[0]?.code, width > 1_000_000 ? 'schema.too_large' : 'schema.too_complex');
          }
        }
      }
    }),
  );
});

test('no schema, or an asynchronous one, is refused before the value is written, as a read refuses it', () => {
  const later = s.refineAsync(s.number(), () => Promise.resolve(true));
  for (const schema of [undefined, null, {}, later]) {
    assert.throws(() => s.encode(schema as unknown as s.Codec, 1), TypeError);
    assert.throws(() => s.parse(schema as unknown as s.Codec, 1), TypeError);
  }
});

test('the comparison that ends a write has a budget of its own: a list as long as a read allows is written', () => {
  const list = Array.from({ length: 600_000 }, (_, index) => index);
  const written = s.encode(s.array(s.number()), list);
  assert.ok(written.ok && written.value.length === list.length);
});
