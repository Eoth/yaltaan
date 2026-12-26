import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fc } from '@yaltaan/testing';
import * as s from './index.ts';

// A rejected sparse array reserves its length without reading any elements. Two trials and two fields
// leave exactly the requested allowance. No test reads the interpreter's counters.
function limited(schema: s.Schema, value: unknown, allowance: number) {
  const pad = new Proxy([], { get: () => 1_000_000 - allowance - 4 });
  return s.parse(s.union([s.object({ pad: s.array(s.number(), { maxLength: 0 }) }), s.object({ value: schema })]), {
    pad,
    value,
  });
}

test('the last available unit is inclusive for every kind of work, including both sides of a merge', () => {
  const n = s.number();
  const data = { a: 1, b: 2 };
  const emit = (value: unknown) => s.transform(n, () => value);
  const rows: [s.Schema, unknown, number][] = [
    [s.object({ a: n, b: n }), data, 2],
    [s.object({}, { unknownKeys: 'passthrough' }), data, 2],
    [s.record(s.string(), n), data, 2],
    [s.array(n), [1, 2], 2],
    [s.tuple([n, n]), [1, 2], 2],
    [s.map(s.string(), n), new Map(Object.entries(data)), 2],
    [s.set(n), new Set([1, 2]), 2],
    [s.union([s.string(), n]), 1, 2],
    [s.lazy(() => n), 1, 1],
    [s.discriminatedUnion('a', [s.object({ a: s.literal(1) })]), data, 2],
    [s.intersect([n, n]), 1, 2],
    [s.intersect([emit({ a: 1 }), emit({ b: 2 })]), 1, 4],
    [s.intersect([emit([1, 2]), emit([1, 2])]), 1, 8],
  ];
  for (const [schema, value, units] of rows) {
    assert.ok(limited(schema, value, units).ok);
    assert.deepEqual(limited(schema, value, units - 1), {
      ok: false,
      error: [{ code: 'schema.too_complex', path: ['value'] }],
    });
  }
});

test('generated recursive reads never visit more slots or try more alternatives than reserved', () => {
  const nodes = fc.constantFrom(
    'array',
    'object',
    'record',
    'tuple',
    'map',
    'set',
    'union',
    'intersect',
    'merge',
    'lazy',
    'recursive',
  );
  fc.assert(
    fc.property(
      fc.array(nodes, { minLength: 1, maxLength: 8 }),
      fc.nat(80),
      fc.boolean(),
      fc.anything({ maxDepth: 2 }),
      (steps, allowance, valid, other) => {
        let visited = 0;
        const watch = (child: s.Schema): s.Schema => ({
          ...child,
          '~run'(input, reading) {
            visited++;
            return child['~run'](input, reading);
          },
        });
        const proxy = <T extends object>(input: T) =>
          new Proxy(input, {
            get(target, name) {
              if (name !== 'length') visited++;
              return Reflect.get(target, name);
            },
          });
        let schema: s.Schema = s.number();
        let value: unknown = valid ? 1 : other;
        for (const step of steps) {
          const child = schema;
          switch (step) {
            case 'array':
              schema = s.array(child);
              value = proxy([value, value]);
              break;
            case 'tuple':
              schema = s.tuple([child, child]);
              value = proxy([value, value]);
              break;
            case 'object':
              schema = s.object({ a: child, b: child });
              value = proxy({ a: value, b: value });
              break;
            case 'record':
              schema = s.record(s.string(), child);
              value = proxy({ a: value, b: value });
              break;
            case 'map':
              schema = s.map(s.number(), watch(child));
              value = new Map([
                [0, value],
                [1, value],
              ]);
              break;
            case 'set':
              schema = s.set(watch(child));
              value = new Set([value]);
              break;
            case 'union':
              schema = s.union([watch(s.literal(null)), watch(child)]);
              break;
            case 'intersect':
              schema = s.intersect([watch(child), watch(child)]);
              break;
            case 'merge': {
              const part = s.transform(child, () => proxy({ a: 1, b: 2 }));
              schema = s.intersect([watch(part), watch(part)]);
              break;
            }
            case 'recursive': {
              const tree: s.Schema = s.lazy(() => watch(s.union([watch(s.object({ next: tree })), watch(child)])));
              schema = tree;
              value = proxy({ next: proxy({ next: value }) });
              break;
            }
            case 'lazy':
              schema = s.lazy(() => watch(child));
              break;
          }
        }
        visited = 0;
        limited(schema, value, allowance);
        assert.ok(visited <= allowance, `${visited} visits for ${allowance} units`);
      },
    ),
    {
      numRuns: 500,
      examples: [
        [['merge'], 3, true, null],
        [['merge'], 5, true, null],
        [['union'], 1, true, null],
      ],
    },
  );
});

test('generated siblings release lazy depth and merge shared fields with absent defaults', () => {
  fc.assert(
    fc.property(fc.integer({ min: 2, max: 10 }), fc.nat(6), (width, layers) => {
      const field = s.object({ x: s.withDefault(s.number(), 1) });
      let child: s.Schema = s.intersect([field, field]);
      for (let i = 0; i <= layers; i++) {
        const current = child;
        child = s.lazy(() => current);
      }
      const input = Array(width).fill({});
      const schema = s.array(child);
      assert.deepEqual(s.parse(schema, input, { maxDepth: Math.max(layers + 1, 2) }), {
        ok: true,
        value: Array(width).fill({ x: 1 }),
      });
      const shallow = s.parse(schema, input, { maxDepth: layers, abortEarly: true });
      assert.ok(!shallow.ok);
      assert.equal(shallow.error[0]?.code, 'schema.too_deep');
    }),
  );
});

test('excessive work ends an intersection before any later callback', () => {
  let calls = 0;
  const late = s.transform(s.number(), () => ++calls);
  const schema = s.intersect([s.lazy(() => s.number()), late]);
  assert.ok(!limited(schema, 1, 2).ok);
  assert.equal(calls, 0);
});

test('symbols and non-enumerable input names also spend the enumeration budget', () => {
  const value = Object.defineProperty({ [Symbol()]: 0 }, 'hidden', { value: 1 });
  for (const schema of [s.object({}, { unknownKeys: 'reject' }), s.record(s.string(), s.number())]) {
    assert.ok(limited(schema, value, 2).ok);
    assert.ok(!limited(schema, value, 1).ok);
  }
});

test('a successful trial leaves the configured budget available to later siblings', () => {
  const size = 1_100_000;
  const schema = s.object({ a: s.union([s.number()]), b: s.array(s.number(), { maxLength: 2_000_000 }) });
  const result = s.parse(schema, { a: 1, b: Array(size).fill(1) }, { maxElements: size + 3 });
  assert.ok(result.ok);
  assert.equal(result.value.b.length, size);
});

test('different merged lengths conflict before any element is read', () => {
  const longer = s.transform(s.number(), () => new Proxy([1, 2], { ownKeys: () => assert.fail() }));
  const shorter = s.transform(s.number(), () => [1]);
  assert.deepEqual(s.parse(s.intersect([longer, shorter]), 0), {
    ok: false,
    error: [{ code: 'schema.conflict', path: [] }],
  });
});

test('each pattern attempt reserves complete blocks of 64 code units before calling test', () => {
  fc.assert(
    fc.property(fc.nat(300), fc.boolean(), (pairs, odd) => {
      const text = '🚲'.repeat(pairs) + (odd ? 'x' : '');
      const units = Math.floor(text.length / 64);
      let calls = 0;
      const pattern = new (class extends RegExp {
        override test(value: string) {
          calls++;
          return super.test(value);
        }
      })('^');
      const field = s.string({ maxLength: text.length, pattern });
      const schema = s.union([s.refine(field, () => false), field]);
      assert.ok(limited(schema, text, 2 + 2 * units).ok);
      assert.equal(calls, 2);
      assert.deepEqual(limited(schema, text, 1 + 2 * units), {
        ok: false,
        error: [{ code: 'schema.too_complex', path: ['value'] }],
      });
      assert.equal(calls, 3);
    }),
    {
      examples: [
        [31, true],
        [32, false],
        [32, true],
      ],
    },
  );
});

test('a recursive union pays for every scan, including those in discarded branches', () => {
  let scanned = 0;
  const pattern = new (class extends RegExp {
    override test(value: string) {
      scanned += value.length;
      return super.test(value);
    }
  })('^[a-z ]*$');
  const note = s.optional(s.string({ maxLength: 10_000, pattern }));
  const branch = (k: string) => s.object({ k: s.literal(k), next: s.optional(tree), note });
  const tree: s.Schema = s.lazy(() => s.union([branch('a'), branch('b')]));
  let input: unknown = { k: 'c', note: 'x'.repeat(10_000) };
  for (let i = 0; i < 16; i++) input = { k: 'c', next: input };
  const result = s.parse(tree, input);
  assert.ok(!result.ok);
  assert.equal(result.error[0]?.code, 'schema.too_complex');
  assert.ok(scanned > 0 && scanned <= 64 * 1_000_000, String(scanned));
});
