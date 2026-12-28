import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fc } from '@yaltaan/testing';

import * as s from './index.ts';

function once<T extends object>(target: T): T {
  const seen = new Set<PropertyKey>();
  return new Proxy(target, {
    get(value, key) {
      assert.ok(!seen.has(key), String(key));
      seen.add(key);
      return Reflect.get(value, key);
    },
  });
}

test('a picklist checks and reports exactly the indexed values it first read', () => {
  fc.assert(
    fc.property(fc.uniqueArray(fc.oneof(fc.string(), fc.integer()), { minLength: 1 }), (items) => {
      const field = s.picklist(once(items));
      for (const item of items) assert.deepEqual(s.parse(field, item), { ok: true, value: item });
      assert.deepEqual(s.parse(field, null), {
        ok: false,
        error: [{ code: 'schema.invalid_value', path: [], params: { expected: items } }],
      });
      assert.throws(() => s.picklist(once([...items, items[0]!])), TypeError);
    }),
  );
});

test('schema and option lists use their original indices even with a different iterator', () => {
  class Reversed<T> extends Array<T> {
    override [Symbol.iterator]() {
      return this.toReversed().values();
    }
  }
  const a = s.object({ id: s.literal(1) });
  const b = s.object({ id: s.literal(2) });
  const tag = s.discriminatedUnion('id', new Reversed<typeof a | typeof b>(a, b));
  for (const field of [tag, s.picklist(new Reversed(1, 2))]) {
    const result = s.parse(field, { id: 3 });
    assert.ok(!result.ok && result.error[0]?.code === 'schema.invalid_value');
    assert.deepEqual(result.error[0].params.expected, [1, 2]);
  }
  const items = new Reversed<s.Schema>(s.number(), s.string());
  assert.ok(s.parse(s.tuple(once(items)), [1, 'a']).ok);
  const x = s.transform(s.number(), () => 1);
  const y = s.transform(s.number(), () => 2);
  assert.deepEqual(s.parse(s.union(once(new Reversed(x, y)) as [typeof x, typeof y]), 0), { ok: true, value: 1 });
});

test('only a distinct own tag can select a branch', () => {
  const id = s.literal(1);
  const a = s.object({ id });
  assert.throws(() => s.discriminatedUnion('id', []), TypeError);
  const inherited = Object.create({ id }) as typeof a.entries;
  assert.throws(() => s.discriminatedUnion('id', [{ ...a, entries: inherited }]), TypeError);
  const field = Object.create({ literal: 1 }) as typeof id;
  assert.throws(() => s.discriminatedUnion('id', [{ ...a, entries: { id: field } }]), TypeError);
  const tagged = { ...a, entries: { id: once(id) } };
  assert.ok(s.parse(s.discriminatedUnion('id', once([tagged])), { id: 1 }).ok);
});

test('each derivation reads the declaration once', () => {
  const shape = s.object({ a: s.number(), b: s.string() });
  assert.deepEqual(Object.keys(s.pick(once(shape), ['a']).entries), ['a']);
  assert.deepEqual(Object.keys(s.omit(once(shape), ['a']).entries), ['b']);
  assert.ok(s.parse(s.partial(once(shape)), {}).ok);
  assert.ok(s.parse(s.deepPartial(once(shape)), {}).ok);
  assert.ok(s.parse(s.withMessages(once(shape), String), { a: 1, b: '' }).ok);
});

test('the function checked at the read boundary is the one invoked', () => {
  const field = s.number();
  assert.ok(s.parse(once(field), 1).ok);
  assert.ok(s.encode(once(field), 1).ok);
});

test('only arrays supply the list of checks and the segments of an issue path', () => {
  const test = async () => true;
  const schema = s.string();
  assert.throws(() => s.refineAsync(schema, { 0: { test }, length: 1 } as never), TypeError);
  assert.throws(() => s.refineAsync(schema, [{ test, path: 'a' as never }]), TypeError);
});

test('the root path can be explicit and both readers identify the same vendor', async () => {
  const local = s.string();
  const remote = s.refineAsync(local, [{ path: [], test: async () => false }]);
  assert.equal(remote['~standard'].vendor, local['~standard'].vendor);
  assert.deepEqual(await s.parseAsync(remote, ''), { ok: false, error: [{ code: 'schema.refinement', path: [] }] });
  for (const concurrency of [1.5, Infinity, 2 ** 53]) {
    await assert.rejects(s.parseAsync(remote, '', { abortEarly: true, concurrency }), RangeError);
  }
});

test('an abort while reading options wins before the next stage can touch a getter', async () => {
  const schema = s.refineAsync(s.object({ x: s.boolean() }), async () => true);
  for (const key of ['timeout', 'concurrency']) {
    const controller = new AbortController();
    const reason = new RangeError();
    let touched = false;
    const options = Object.defineProperty({ signal: controller.signal }, key, {
      get() {
        controller.abort(reason);
        return undefined;
      },
    });
    const model = Object.defineProperty({}, 'x', { get: () => (touched = true) });
    if (key === 'timeout') Object.defineProperty(options, 'context', { get: () => (touched = true) });
    await assert.rejects(s.parseAsync(schema, model, options), (error) => error === reason);
    assert.equal(touched, false);
  }
});

test('each declared position must be its own even on a subclass', () => {
  class Options<T> extends Array<T> {}
  const inherited = <T>(value: T) => {
    Object.defineProperty(Options.prototype, 0, { value, configurable: true });
    return new Options<T>(1);
  };
  assert.throws(() => s.picklist(inherited('x')), /missing declaration/);
  assert.throws(() => s.discriminatedUnion('id', inherited(s.object({ id: s.literal(1) }))), TypeError);
  assert.throws(() => s.pick(s.object({ x: s.number() }), inherited('x' as const)), TypeError);
  assert.throws(() => s.refineAsync(s.number(), inherited({ test: async () => true })), TypeError);
  const a = inherited(12);
  for (const schema of [s.array(s.optional(s.number())), s.tuple([s.optional(s.number())])]) {
    assert.deepEqual(s.parse(schema, a), { ok: true, value: [...a] });
  }
});
