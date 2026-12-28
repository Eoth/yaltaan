import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createGraph } from '@yaltaan/core/reactive';
import { requiredIf } from '@yaltaan/rules';
import type { StandardSchema } from '@yaltaan/schema';

import { List } from './array.ts';
import { array, createForm, field, group, placeIssues, type FormIssue } from './index.ts';
import { readIssues } from './node.ts';

test('looking up a business key stops at the end of the identity path, even on a group', () => {
  const identity = new Proxy<string[]>([], {
    get(target, key) {
      assert.notEqual(key, '0');
      return Reflect.get(target, key);
    },
  });
  const first = { undefined: 'A' };
  const form = createForm(array(group({ undefined: field('') }), { identity, initial: [first] }));
  form.insert(1, { undefined: 'B' });
  assert.equal(form.items.get().length, 2);
});

test('insert uses the same default length limit as a whole write', () => {
  const values = Array.from({ length: 1_000 }, (_, i) => i);
  const form = createForm(array(field(0), { initial: values }));
  const overflow = new RangeError('maxLength: 0..1000, got 1001');
  assert.throws(() => form.insert(0), overflow);
  assert.throws(() => form.set([...values, 0]), overflow);
  assert.deepEqual(form.raw.get(), values);
});

test('each list receives the write mode of its parent, including on construction and insertion', () => {
  const modes: string[] = [];
  class Nested extends List {
    static override plan(...args: Parameters<typeof List.plan>) {
      modes.push(args[3]);
      return super.plan(...args);
    }
  }
  const lines = { ...array(field(0)), type: Nested };
  const form = createForm(array(lines, { initial: [[1]] }));
  form.insert(1, [2]);
  form.set([[3]]);
  form.reset([[4]]);
  form.reset();
  assert.deepEqual(modes, ['set', 'set', 'set', 'reset', 'restore']);
});

test('after edits, a matching index wins a tie and a missing index still looks up a blank key', () => {
  const form = createForm(array(field<string | undefined>(''), { identity: [], initial: ['A', 'B'] }));
  const [a, b] = form.items.get();
  b!.set('A');
  const target = { key: 'A', index: 1 };
  placeIssues(form, [{ code: 'second', path: [target] }]);
  assert.equal(b!.issues.get()[0]?.code, 'second');
  assert.deepEqual(a!.issues.get(), []);
  b!.set(undefined);
  placeIssues(form, [{ code: 'blank', path: [{ key: undefined }] }]);
  assert.equal(b!.issues.get()[0]?.code, 'blank');
});

test('a failed lookup never follows unrelated properties of the row list', () => {
  const form = createForm(array(field(''), { initial: ['A'] }));
  const [first] = form.items.get();
  for (const key of ['-2', 'undefined']) {
    Object.defineProperty(form.items.get(), key, { get: () => first });
  }
  for (const part of ['unknown', { key: 'missing' }]) {
    placeIssues(form, [{ code: 'missing', path: [part] }]);
    assert.deepEqual(first!.issues.get(), []);
    assert.equal(form.issues.get()[0]?.code, 'missing');
  }
});

test('an identity ending at a group reads no segment for its children', () => {
  const identity = new Proxy(['child'], {
    getOwnPropertyDescriptor(target, key) {
      assert.notEqual(key, '1');
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
    get(target, key) {
      assert.notEqual(key, '1');
      return Reflect.get(target, key);
    },
  });
  const row = group({ child: group({ id: field('') }) });
  const form = createForm(array(row, { identity }));
  const value = [{ child: { id: 'B' } }];
  form.set(value);
  assert.deepEqual(form.raw.get(), value);
  form.set(value);
  assert.deepEqual(form.raw.get(), value);
});

test('constructing a list reads entries in order even if its claimed length cannot size an array', () => {
  const stop = new RangeError('first entry');
  const initial = new Proxy<number[]>([], {
    get(_, key) {
      if (key === 'length') return 2 ** 32;
      assert.equal(key, '0');
      throw stop;
    },
    getOwnPropertyDescriptor: () => ({ configurable: true, enumerable: true }),
  });
  const spec = array(field(0), { initial, maxLength: 2 ** 32 });
  assert.throws(
    () => createForm(spec, { maxItems: 2 ** 32 }),
    (error) => error === stop,
  );
});

test('empty arrays are blank but array-like objects and functions are values', () => {
  for (const raw of [{ length: 0 }, () => undefined, new Uint8Array()]) {
    const form = createForm(group({ value: field(raw) }, { optional: true }));
    assert.deepEqual(form.submit(), { ok: true, value: { value: raw } });
  }
});

test('empty replies share one empty list across validators and placement', () => {
  const empty = readIssues([]);
  assert.deepEqual(empty, []);
  assert.equal(readIssues([], undefined, true), empty);
  assert.equal(readIssues([], 0), empty);
});

test('reply and path lengths are checked before reading the first entry', () => {
  const form = createForm(field('A'), { maxItems: 2 });
  const held = { code: 'held', path: [] };
  placeIssues(form, [held]);
  for (const length of [-1, NaN, 0.1, 1_000_001]) {
    const bad = new Proxy([], {
      get(_, key) {
        assert.equal(key, 'length');
        return length;
      },
    });
    const check = (prefix: string) => new RangeError(prefix + ', got ' + length);
    assert.throws(() => placeIssues(form, bad), check('maxItems issues: 0..2'));
    assert.throws(() => placeIssues(form, [{ code: 'bad', path: bad }]), check('path segments: 0..1000000'));
    assert.deepEqual(form.issues.get(), [held]);
  }
});

test('a malformed Standard Schema issue names the unreadable member in its cause', () => {
  for (const [member, issue] of [
    ['key', { message: 'Bad', path: [false] }],
    ['message', { message: 0 }],
  ] as const) {
    const schema = { '~standard': { version: 1, vendor: 'example', validate: () => ({ issues: [issue] }) } };
    const result = createForm(field('A', { schema: schema as never })).submit();
    assert.ok(!result.ok);
    assert.deepEqual(result.error, [
      { code: 'form.validation_failed', path: [], cause: new TypeError('invalid issue ' + member) },
    ]);
  }
});

test('the vendor name alone cannot select the local schema protocol', () => {
  const schema = {
    '~standard': { version: 1, vendor: 'yaltaan', validate: () => ({ value: 'parsed' }) },
    '~run': {},
  } as const;
  assert.deepEqual(createForm(field(0, { schema })).submit(), { ok: true, value: 'parsed' });
});

test('the comparison given to the graph observes only the active arm of a parsed result', () => {
  const graph = createGraph();
  const derive = graph.derived.bind(graph);
  let compare: ((a: never, b: never) => boolean) | undefined;
  graph.derived = (deps, compute, options) => {
    compare = options?.equals;
    return derive(deps, compute, options);
  };
  const form = createForm(field('A'), { graph });
  void form.parsed;
  assert.ok(compare);
  const success = {
    ok: true,
    value: 'A',
    get error(): never {
      throw new Error('not a failure');
    },
  };
  const failure = {
    ok: false,
    error: [],
    get value(): never {
      throw new Error('not a success');
    },
  };
  for (const a of [success, failure]) {
    for (const b of [success, failure]) {
      assert.equal(compare(a as never, b as never), a === b);
    }
  }
});

test('an identity write reorders the same rows, including their touched state', () => {
  const form = createForm(array(field(''), { identity: [], initial: ['A', 'B'] }));
  const [a, b] = form.items.get();
  a!.touch();
  form.set(['B', 'A']);
  assert.ok(form.items.get()[0] === b);
  assert.ok(form.items.get()[1] === a);
  assert.deepEqual(
    form.items.get().map((item) => item.touched.get()),
    [false, true],
  );
});

test('a severity planted on Object.prototype lets no error through', () => {
  const kept = createForm(field(''));
  const required = requiredIf({ reads: [[]], when: () => true }, [['name']]);
  const validate = () => [{ code: 'app.refused', path: [] }];
  const form = createForm(group({ name: field(''), code: field('x', { validate }) }, { rules: [required] }));
  Object.defineProperty(Object.prototype, 'severity', { value: 'warning', configurable: true, writable: true });
  try {
    const later = createForm(group({ name: field(''), code: field('x', { validate }) }, { rules: [required] }));
    for (const each of [form, later]) {
      assert.equal(each.parsed.get().ok, false);
      assert.equal(each.submit().ok, false);
      placeIssues(each, [{ code: 'app.server', path: ['code'] }]);
      each.set({ name: 'Ada', code: 'y' });
      assert.equal(each.children.code.parsed.get().ok, false);
    }
    placeIssues(kept, [{ code: 'app.server', path: [] }]);
  } finally {
    Reflect.deleteProperty(Object.prototype, 'severity');
  }
  // The issue placed meanwhile did not keep as its own what it inherited.
  assert.equal(kept.parsed.get().ok, false);
  // Nor does one keep a severity that says nothing.
  placeIssues(kept, JSON.parse('[{ "code": "app.server", "path": [], "severity": null }]') as FormIssue[]);
  assert.deepEqual(kept.issues.get(), [{ code: 'app.server', path: [] }]);
  // A warning said by the issue itself still holds nothing back.
  const warned = createForm(field('', { validate: () => [{ code: 'app.note', path: [], severity: 'warning' }] }));
  assert.equal(warned.submit().ok, true);
});

test('an `out` planted on Object.prototype takes no node out of the form', () => {
  const taken = () => [{ code: 'app.taken', path: [] }];
  const spec = group({ rows: array(field('', { validate: taken }), { initial: ['a'] }), code: field('x') });
  const form = createForm(spec);
  Object.defineProperty(Object.prototype, 'out', { value: true, configurable: true, writable: true });
  try {
    for (const each of [form, createForm(spec)]) {
      each.children.rows.insert(1, 'b');
      assert.equal(each.submit().ok, false);
      for (const item of each.children.rows.items.get())
        assert.deepEqual(
          item.issues.get(),
          taken().map((issue) => ({ ...issue, path: item.path })),
        );
      placeIssues(each, [{ code: 'app.server', path: ['code'] }]);
      assert.deepEqual(each.children.code.issues.get(), [{ code: 'app.server', path: ['code'] }]);
    }
  } finally {
    Reflect.deleteProperty(Object.prototype, 'out');
  }
});

test('a `value` planted on Object.prototype answers for no schema', () => {
  const schemaOf = (answer: object) =>
    ({ '~standard': { version: 1, vendor: 'test', validate: () => answer } }) as unknown as StandardSchema<string>;
  class Kept {
    get value() {
      return 'kept';
    }
  }
  const down = createForm(field('a', { schema: schemaOf({ error: 'down' }) }));
  assert.equal(down.submit().ok, false);
  assert.deepEqual(createForm(field('a', { schema: schemaOf(new Kept()) })).submit(), { ok: true, value: 'kept' });
  Object.defineProperty(Object.prototype, 'value', { value: 'planted', configurable: true, writable: true });
  try {
    assert.equal(createForm(field('a', { schema: schemaOf({ error: 'down' }) })).submit().ok, false);
    const read = createForm(field('a', { schema: schemaOf({ value: 'read' }) }));
    assert.deepEqual(read.submit(), { ok: true, value: 'read' });
  } finally {
    Reflect.deleteProperty(Object.prototype, 'value');
  }
});

test('issues placed by a computation of the form are refused, not lost', () => {
  const form = createForm(group({ code: field('x') }));
  const issues = [{ code: 'app.refused', path: ['code'] }];
  const { graph } = form;
  assert.throws(() => graph.derived([form.raw], () => placeIssues(form, issues)).get(), TypeError);
  assert.deepEqual(form.children.code.issues.get(), []);
  placeIssues(form, issues);
  assert.deepEqual(form.children.code.issues.get(), issues);
  // The refusal leaves the issues of the previous call in place.
  assert.throws(() => graph.derived([form.raw], () => placeIssues(form, [])).get(), TypeError);
  assert.deepEqual(form.children.code.issues.get(), issues);
});
