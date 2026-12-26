import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fc } from '@yaltaan/testing';

import * as s from './index.ts';
import { readResult, startRead } from './read.ts';

// The witness is close to a valid input. The output predicate uses only the language, even inside callbacks.
interface Example {
  schema: s.Schema;
  input: unknown;
  accepts: (output: unknown) => boolean;
}

const leaves: Example[] = [
  { schema: s.number(), input: -0, accepts: Number.isFinite },
  { schema: s.number({ min: 0, max: 2, integer: true }), input: 1, accepts: (x) => x === 0 || x === 1 || x === 2 },
  { schema: s.string(), input: 'a', accepts: (x) => typeof x === 'string' },
  {
    schema: s.string({ minLength: 1, maxLength: 2, pattern: /^[a-z]+$/ }),
    input: 'ab',
    accepts: (x) => typeof x === 'string' && /^[a-z]{1,2}$/.test(x),
  },
  { schema: s.boolean(), input: false, accepts: (x) => typeof x === 'boolean' },
  { schema: s.picklist(['a', 1]), input: 'a', accepts: (x) => x === 'a' || x === 1 },
  { schema: s.literal(null), input: null, accepts: (x) => x === null },
];

function plain(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype;
}

const reserved = ['constructor', 'prototype', '__proto__'];
const names = fc.constantFrom('a', 'A', '1', 'toString', 'version', '');
const extra = fc.constantFrom('other', ...reserved);
const policies = fc.constantFrom('reject', 'strip', 'passthrough');

function examples(depth: number): fc.Arbitrary<Example> {
  const leaf = fc.constantFrom(...leaves);
  if (!depth) return leaf;
  const child = examples(depth - 1);
  const pair = fc.tuple(child, child);
  const fields = fc.tuple(
    child,
    names,
    policies,
    fc.constantFrom('required', 'exact', 'loose', 'default'),
    fc.boolean(),
  );
  return fc.oneof(
    leaf,
    fields.map<Example>(([{ schema, input, accepts }, key, unknownKeys, mode, absent]) => {
      const optional = mode === 'loose' || mode === 'exact';
      const field = optional
        ? s.optional(schema, { exactOptional: mode === 'exact' })
        : mode === 'default'
          ? s.withDefault(schema, input)
          : schema;
      return {
        schema: s.object({ [key]: field }, { unknownKeys }),
        input: absent ? {} : { [key]: input },
        accepts: (x) =>
          plain(x) &&
          Reflect.ownKeys(x).every(
            (name) =>
              name === key || (unknownKeys === 'passthrough' && typeof name === 'string' && !reserved.includes(name)),
          ) &&
          (Object.hasOwn(x, key) ? (mode === 'loose' && x[key] === undefined) || accepts(x[key]) : optional),
      };
    }),
    child.map<Example>(({ schema, input, accepts }) => ({
      schema: s.array(schema, { maxLength: 2 }),
      input: [input, input],
      accepts: (x) => Array.isArray(x) && x.length <= 2 && [...x].every(accepts),
    })),
    fc.tuple(child, names).map<Example>(([{ schema, input, accepts }, name]) => ({
      schema: s.record(
        s.transform(s.string(), (key) => key.toLowerCase()),
        schema,
      ),
      input: { [name]: input },
      accepts: (x) =>
        plain(x) &&
        Reflect.ownKeys(x).every(
          (k) => typeof k === 'string' && !reserved.includes(k) && k === k.toLowerCase() && accepts(x[k]),
        ),
    })),
    pair.map<Example>(([a, b]) => ({
      schema: s.tuple([a.schema, b.schema]),
      input: [a.input, b.input],
      accepts: (x) => Array.isArray(x) && x.length === 2 && a.accepts(x[0]) && b.accepts(x[1]),
    })),
    pair.map<Example>(([a, b]) => ({
      schema: s.map(a.schema, b.schema),
      input: new Map([[a.input, b.input]]),
      accepts: (x) => x instanceof Map && [...x].every(([k, v]) => a.accepts(k) && b.accepts(v)),
    })),
    child.map<Example>(({ schema, input, accepts }) => ({
      schema: s.set(schema),
      input: new Set([input]),
      accepts: (x) => x instanceof Set && [...x].every(accepts),
    })),
    pair.map<Example>(([a, b]) => ({
      schema: s.union([a.schema, b.schema]),
      input: b.input,
      accepts: (x) => a.accepts(x) || b.accepts(x),
    })),
    pair.map<Example>(([a, b]) => ({
      schema: s.intersect([s.object({ a: a.schema }), s.object({ b: b.schema })]),
      input: { a: a.input, b: b.input },
      accepts: (x) => plain(x) && a.accepts(x['a']) && b.accepts(x['b']),
    })),
    pair.map<Example>(([a, b]) => ({
      schema: s.discriminatedUnion('tag', [
        s.object({ tag: s.literal(1), value: a.schema }),
        s.object({ tag: s.literal(2), value: b.schema }),
      ]),
      input: { tag: 2, value: b.input },
      accepts: (x) => plain(x) && (x['tag'] === 1 ? a.accepts(x['value']) : x['tag'] === 2 && b.accepts(x['value'])),
    })),
    pair.map<Example>(([a, b]) => ({
      schema: s.versioned(
        {
          1: s.object({ version: s.literal(1), value: a.schema }),
          2: s.object({ version: s.literal(2), value: b.schema }),
        },
        { 1: () => ({ version: 2, value: b.input }) },
      ),
      input: { version: 1, value: a.input },
      accepts: (x) => plain(x) && x['version'] === 2 && b.accepts(x['value']),
    })),
    child.map<Example>(({ schema, input, accepts }) => ({
      schema: s.refine(schema, (x) => {
        assert.ok(accepts(x));
        return x !== 1;
      }),
      input,
      accepts: (x) => x !== 1 && accepts(x),
    })),
    child.map<Example>(({ schema, input, accepts }) => ({
      schema: s.transform(schema, (x) => {
        assert.ok(accepts(x));
        return { converted: x };
      }),
      input,
      accepts: (x) => plain(x) && accepts(x['converted']),
    })),
    child.map<Example>(({ schema, input, accepts }) => {
      const list: s.Schema = s.lazy(() => s.nullable(s.object({ value: schema, next: list })));
      const valid = (x: unknown): boolean => x === null || (plain(x) && accepts(x['value']) && valid(x['next']));
      return { schema: list, input: { value: input, next: { value: input, next: null } }, accepts: valid };
    }),
  );
}

const replace = fc.constantFrom(null, undefined, true, NaN, 1, 'a', 'B', -1, 2 ** 33, '2');
const sample = fc.tuple(examples(4), examples(3), fc.nat(4)).map(([example, other, draw]) => ({
  ...example,
  input: draw === 0 ? other.input : example.input,
}));

test('stable reads have the judged output or an issue prefix ending at the chosen limit', () => {
  fc.assert(
    fc.property(sample, fc.nat(4), fc.nat(), ({ schema, input, accepts }, maximum, cut) => {
      const reading = startRead();
      const full = readResult(schema['~run'], input, reading);
      assert.deepEqual(reading.path, []);
      assert.equal(reading.depth, 0);
      assert.equal(reading.callback, false);
      if (full.ok) {
        assert.ok(accepts(full.value));
        checkData(full.value);
      } else {
        assert.ok(full.error.length);
      }
      const early = s.parse(schema, input, { abortEarly: true });
      assert.deepEqual(early, full.ok ? full : { ok: false, error: full.error.slice(0, 1) });
      const capped = s.parse(schema, input, { maxIssues: maximum });
      const notice = { code: 'schema.too_many_issues', path: [], params: { maximum } };
      assert.deepEqual(
        capped,
        full.ok || full.error.length <= maximum
          ? full
          : { ok: false, error: [...full.error.slice(0, maximum), notice] },
      );
      const limited = startRead();
      const used = limited.remaining - reading.remaining;
      limited.remaining = cut % (used + 1);
      const enough = limited.remaining === used;
      const result = readResult(schema['~run'], input, limited);
      if (enough) return assert.deepEqual(result, full);
      assert.ok(!result.ok);
      const last = result.error.at(-1);
      assert.ok(last?.code === 'schema.too_complex' || last?.code === 'schema.too_large');
      assert.deepEqual(result.error.slice(0, -1), full.ok ? [] : full.error.slice(0, result.error.length - 1));
    }),
    { numRuns: 1000 },
  );
});

const changes = fc.array(fc.constantFrom('keep', 'flip', 'erase', 'throw', 'hide', 'list', 'prototype'), {
  minLength: 1,
  maxLength: 16,
});

function hostile(input: unknown, actions: readonly string[], replacement: unknown, name: string, raise: () => never) {
  let index = 0;
  const next = () => actions[index++ % actions.length];
  function visit(x: unknown): unknown {
    if (!x || typeof x !== 'object') return x;
    if (x instanceof Map) return new Map([...x].map(([key, value]) => [visit(key), visit(value)]));
    if (x instanceof Set) return new Set([...x].map(visit));
    if (Array.isArray(x)) {
      return new Proxy(x.map(visit), {
        get(target, key) {
          return next() === 'flip' ? replacement : Reflect.get(target, key);
        },
      });
    }
    const keys = [...Object.keys(x), name];
    const copy = Object.create(next() === 'prototype' ? null : Object.prototype) as Record<string, unknown>;
    for (const [i, key] of keys.entries()) {
      const value = visit(Reflect.get(x, key));
      Object.defineProperty(copy, key, {
        configurable: true,
        enumerable: next() !== 'hide',
        get() {
          const action = next();
          if (action === 'throw') raise();
          if (action === 'erase') Reflect.deleteProperty(copy, keys[(i + 1) % keys.length]!);
          return action === 'flip' ? replacement : value;
        },
      });
    }
    return new Proxy(copy, {
      ownKeys(target) {
        const keys = Reflect.ownKeys(target);
        return next() === 'list' ? [...keys, 'ghost', Symbol()] : keys;
      },
      getPrototypeOf(target) {
        return next() === 'prototype' ? Array.prototype : Reflect.getPrototypeOf(target);
      },
      getOwnPropertyDescriptor(target, key) {
        return next() === 'hide' ? undefined : Reflect.getOwnPropertyDescriptor(target, key);
      },
    });
  }
  return visit(input);
}

function checkData(value: unknown): void {
  if (!value || typeof value !== 'object') return;
  assert.ok(!Object.hasOwn(value, '~run'));
  if (value instanceof Map || value instanceof Set) {
    for (const item of value) checkData(item);
  } else {
    for (const key of Reflect.ownKeys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor && 'value' in descriptor) checkData(descriptor.value);
    }
  }
}

test('changing properties never leak a schema into the output or change its declared shape', () => {
  const prototype = Object.getOwnPropertyDescriptors(Object.prototype);
  fc.assert(
    fc.property(examples(4), changes, replace, extra, ({ schema, input, accepts }, actions, value, name) => {
      const reading = startRead();
      let threw = false;
      const source = hostile(input, actions, value, name, () => {
        threw = true;
        throw new Error();
      });
      const result = readResult(schema['~run'], source, reading);
      assert.deepEqual(Object.getOwnPropertyDescriptors(Object.prototype), prototype);
      if (threw) {
        assert.ok(!result.ok);
        assert.equal(result.error.at(-1)?.code, 'schema.unreadable');
      }
      if (!result.ok) {
        assert.ok(result.error.length);
        return;
      }
      assert.deepEqual(reading.path, []);
      assert.equal(reading.depth, 0);
      assert.equal(reading.callback, false);
      assert.ok(accepts(result.value));
      checkData(result.value);
    }),
    { numRuns: 1000 },
  );
});
