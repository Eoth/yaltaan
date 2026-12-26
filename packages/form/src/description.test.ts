import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { StandardSchema } from '@yaltaan/schema';
import { assertType, type Equal, fc } from '@yaltaan/testing';
import {
  array,
  createForm,
  field,
  group,
  type FieldNode,
  type FieldOptions,
  type FormIssue,
  type OutputOf,
} from './index.ts';

test('a description uses the children and options it checked, even through inherited getters', () => {
  fc.assert(
    fc.property(fc.boolean(), fc.integer(), (inherited, value) => {
      const once = <T extends object>(properties: T, inherit = inherited): T => {
        const first = new Set<PropertyKey>();
        const source = inherit ? (Object.create(properties) as T) : properties;
        return new Proxy(source, {
          get(target, key) {
            assert.ok(!first.has(key), String(key));
            first.add(key);
            return Reflect.get(target, key);
          },
        });
      };
      const condition = { reads: [], when: () => false };
      const options = { disabled: condition, readonly: condition, hidden: condition, validate: () => [] };
      const entry = field(value, once({ ...options, equals: Object.is }));
      const row = group(once({ entry }, false), once({ ...options, optional: false }));
      const spec = array(row, once({ ...options, maxLength: 2, initial: [{ entry: value }], identity: ['entry'] }));
      for (let i = 0; i < 2; i++) {
        const form = createForm(spec, once({ maxItems: 1 }));
        form.set([{ entry: value }]);
        assert.equal(form.dirty.get(), false);
        assert.deepEqual(form.submit(), { ok: true, value: [{ entry: value }] });
        form.reset();
      }
    }),
  );
});

test('each synchronous check propagates the very error it threw', () => {
  const error = new RangeError('application');
  const fail = (): never => {
    throw error;
  };
  const schema = { '~standard': { version: 1, vendor: 'other', validate: fail } } as const;
  const rules = [{ reads: [], targets: [], check: fail }];
  for (const options of [{ schema }, { rules }, { validate: fail }, { hidden: { reads: [], when: fail } }]) {
    assert.throws(
      () => createForm(field('', options)).submit(),
      (thrown) => thrown === error,
    );
  }
  assert.throws(
    () => createForm(field('', { equals: fail })).dirty.get(),
    (thrown) => thrown === error,
  );
});

test('a schema that may be absent leaves the raw value among the outputs', () => {
  const schema: StandardSchema<unknown, number> = {
    '~standard': { version: 1, vendor: 'test', validate: (value) => ({ value: Number(value) }) },
  };
  for (const strict of [true, false]) {
    const spread = field('7', { ...(strict && { schema }) });
    const either = field('7', strict ? { schema } : {});
    const rows = array(field('7'), { initial: ['7'], ...(strict && { schema }) });
    const parts = group({ a: field('7') }, { ...(strict && { schema }) });
    const read = strict ? 7 : '7';
    for (const spec of [spread, either]) assert.deepEqual(createForm(spec).submit(), { ok: true, value: read });
    assert.deepEqual(createForm(rows).submit(), { ok: true, value: strict ? 7 : ['7'] });
    assert.deepEqual(createForm(parts).submit(), { ok: true, value: strict ? NaN : { a: '7' } });
    assertType<Equal<OutputOf<typeof spread>, string | number>>();
    assertType<Equal<OutputOf<typeof either>, string | number>>();
    assertType<Equal<OutputOf<typeof rows>, string[] | number>>();
    assertType<Equal<OutputOf<typeof parts>, { a: string } | number>>();
  }
  const always = field('7', { schema });
  assertType<Equal<OutputOf<typeof always>, number>>();
});

test('callback domains include every value the node can receive', () => {
  const check = (node: FieldNode<string>, failure: FormIssue): void => {
    // @ts-expect-error a validator cannot refuse a string the field can hold
    const validator: FieldOptions<string> = { validate: (_value: 'one') => [] };
    // @ts-expect-error both arguments to the comparison can be any string
    const comparison: FieldOptions<string> = { equals: (_a: string, _b: 'one') => true };
    // @ts-expect-error a string node cannot be used to write null
    const wider: FieldNode<string | null> = node;
    const relative: readonly [] = failure.path;
    const root: readonly [] = createForm(field('')).path;
    void [validator, comparison, wider, relative, root];
  };
  void check;
});

test('a validation answer follows a thenable once with its own receiver', async () => {
  let reads = 0;
  const then = Object.assign(
    function (this: unknown, accept: (list: unknown[]) => void) {
      assert.equal(this, reply);
      accept([]);
    },
    { bind: null },
  );
  const reply = {
    get then() {
      assert.equal(++reads, 1);
      return then;
    },
  };
  const form = createForm(field('A', { validate: () => reply as never }));
  assert.ok(form.pending.get());
  await new Promise<void>((done) => setImmediate(done));
  assert.deepEqual(form.submit(), { ok: true, value: 'A' });
  assert.equal(reads, 1);
});
