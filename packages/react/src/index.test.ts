import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Path } from '@yaltaan/core/path';
import { createGraph } from '@yaltaan/core/reactive';
import { array, createForm, field, group, type FormNode } from '@yaltaan/form';
import { assertType, declareAdversarial, type Equal } from '@yaltaan/testing';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

import { useField, useNode } from './index.ts';

function read<T>(hook: () => T): T {
  let answer!: T;
  renderToString(
    createElement(() => {
      answer = hook();
      return null;
    }),
  );
  return answer;
}

test('the path enters only own children and current items and stops at a field', () => {
  const form = createForm(group({ toString: field('own'), value: field({ x: 1 }), rows: array(field('')) }));
  const row = form.children.rows.insert(0, 'first');
  assert.equal(
    read(() => useField(form, ['toString'])),
    'own',
  );
  assert.equal(
    read(() => useField(form, row.path)),
    'first',
  );
  const at = (path: Path) => read(() => useField(form, path));
  Object.setPrototypeOf(form.children, { inherited: form.children.value });
  for (const path of [
    ['inherited'],
    ['value', 'x'],
    ['__proto__'],
    ['constructor'],
    ['hasOwnProperty'],
    [Symbol()],
    ['rows', '0'],
    ['rows', -1],
    ['rows', 0.1],
    ['rows', 1],
    ['rows', { key: '0' }],
    ['rows', { key: 12 }],
  ] as const) {
    assert.equal(at(path), undefined);
  }
  assert.equal(at(Object.freeze(['rows', Object.freeze({ key: row.key })])), 'first');
  const error = new Error();
  assert.throws(
    () =>
      at([
        'rows',
        {
          get key() {
            throw error;
          },
        },
      ]),
    (e) => e === error,
  );
  const sparse: string[] = [];
  sparse.length = 2 ** 32 - 1;
  assert.equal(at(sparse), undefined);
});

test('the selector sees even a missing first snapshot', () => {
  const list = createForm(array(field('')));
  assert.equal(
    read(() => useField(list, [0], (value) => value ?? 'absent')),
    'absent',
  );
});

test('a numeric step cannot enter the string child of a group', () => {
  const form = createForm(group({ '0': field('zero') }));
  const path: Path = [0];
  assert.equal(
    read(() => useField(form, path)),
    undefined,
  );
  assert.equal(
    read(() => useField(form, ['0'])),
    'zero',
  );
});

test('a direct field reads its raw getter with no arguments', () => {
  const node = createForm(field('Ada'));
  const get = node.raw.get.bind(node.raw);
  node.raw.get = function () {
    return arguments.length ? 'wrong' : get();
  };
  assert.equal(
    read(() => useField(node, [])),
    'Ada',
  );
});

test('a callable key segment resolves like an object with the same key', () => {
  const list = createForm(array(field(''), { initial: ['Ada'] }));
  const segment = Object.assign(() => {}, { key: list.items.get()[0]!.key });
  for (const step of [segment, { key: segment.key }]) {
    assert.equal(
      read(() => useField(list, [step])),
      'Ada',
    );
  }
});

test('each branch of a union that stops at a field contributes undefined, also to the selector', () => {
  const form = createForm(group({ a: field({ name: 'Ada' }), b: group({ name: field('Emmy') }) }));
  function View(k: 'a' | 'b', path: readonly ['a' | 'b', 'name'] | readonly ['b']) {
    const node = form.children[k];
    const byName = useField(form, [k, 'name']);
    const byNode = useField(node, ['name']);
    const byPath = useField(form, path);
    const selected = useField(node, ['name'], (name) => name);
    assertType<Equal<typeof byName, string | undefined>>();
    assertType<Equal<typeof byNode, string | undefined>>();
    assertType<Equal<typeof byPath, string | { name: string } | undefined>>();
    assertType<Equal<typeof selected, string | undefined>>();
    // @ts-expect-error a field has no child named name
    useField(form, [k, 'name'], (name: string) => name);
    return [byName, byNode, byPath, selected];
  }
  for (const k of ['a', 'b'] as const) {
    const expected = k === 'a' ? undefined : form.children.b.children.name.raw.get();
    assert.deepEqual(
      read(() => View(k, [k, 'name'])),
      Array(4).fill(expected),
    );
  }
});

test('a step that only enters a group cannot read an array item on another branch', () => {
  const groupNode = createForm(group({ name: field('Ada') }));
  const list = createForm(array(field(1), { initial: [2] }));
  function View(form: typeof groupNode | typeof list) {
    const name = useField(form, ['name']);
    const item = useField(form, [0]);
    assertType<Equal<typeof name, string | undefined>>();
    assertType<Equal<typeof item, number | undefined>>();
    return [name, item];
  }
  assert.deepEqual(
    read(() => View(groupNode)),
    ['Ada', undefined],
  );
  assert.deepEqual(
    read(() => View(list)),
    [undefined, 2],
  );
  function Erased(form: typeof groupNode | FormNode<{ name: number }, unknown>) {
    const name = useField(form, ['name']);
    assertType<Equal<typeof name, unknown>>();
    return name;
  }
  assert.equal(
    read(() => Erased(createForm(group({ name: field(1) })))),
    1,
  );
});

test('the type follows form nodes, including a missing row and an object held by a single field', () => {
  const form = createForm(group({ rows: array(group({ x: field(1) })), info: field({ name: '' }) }));
  function View(path: Path) {
    const all = useField(form, []);
    const item = useField(form, ['rows', { key: 0 }, 'x']);
    const label = useField(form, ['rows', 0, 'x'], (n) => n?.toFixed());
    const name = useField(form, ['info'], (info) => info.name);
    const checked = useNode(form.dirty, undefined);
    const info = useField(form, ['info'], undefined);
    assertType<Equal<typeof info, { name: string }>>();
    const total = useNode(form.children.rows.items, (items) => items.length);
    const dynamic = useField(form, path);
    assertType<Equal<typeof all, ReturnType<typeof form.raw.get>>>();
    assertType<Equal<typeof item, number | undefined>>();
    assertType<Equal<typeof label, string | undefined>>();
    assertType<Equal<typeof name, string>>();
    assertType<Equal<typeof checked, boolean>>();
    assertType<Equal<typeof total, number>>();
    assertType<Equal<typeof dynamic, unknown>>();
    // @ts-expect-error a field has no children, even when its value is an object
    useField(form, ['info', 'name']);
    // @ts-expect-error only an index or a key can enter a list
    useField(form, ['rows', '0']);
    // @ts-expect-error the group has no such child
    useField(form, ['missing']);
    // @ts-expect-error a selector must accept the absence of the item
    useField(form, ['rows', 0, 'x'], (n: number) => n);
    // @ts-expect-error the selector reads a boolean
    useNode(form.dirty, (n: number) => n);
    return [all, item, label, name, checked, total, dynamic];
  }
  assert.deepEqual(
    read(() => View(['info'])),
    [form.raw.get(), undefined, undefined, '', false, 0, { name: '' }],
  );
});

for (const name of ['useField', 'useNode']) {
  function snapshot(value: unknown, select: (input: unknown) => unknown) {
    if (name === 'useNode') {
      const node = createGraph().source(value);
      return read(() => useNode(node, select));
    }
    const form = createForm(field(value));
    return read(() => useField(form, [], select));
  }
  function same(value: unknown) {
    assert.ok(
      Object.is(
        snapshot(value, (v) => v),
        value,
      ),
    );
  }
  declareAdversarial('@yaltaan/react', name, {
    boundary: same,
    structures: same,
    hostile: same,
    unicode: same,
    callbacks(callback) {
      let error: unknown;
      let called = false;
      const select = (value: unknown) => {
        called = true;
        try {
          return callback(value);
        } catch (thrown) {
          error = thrown;
          throw thrown;
        }
      };
      try {
        snapshot(1, select);
        assert.equal(error, undefined);
      } catch (thrown) {
        assert.equal(thrown, error);
      }
      assert.ok(called);
    },
    async: { na: 'reads synchronously with no cancellation signal or concurrency option' },
  });
}

test('one read of each branch per server snapshot', () => {
  const form = createForm(group({ steps: array(field(''), { initial: ['Pack'] }) }));
  let children = 0;
  let items = 0;
  const steps = new Proxy(form.children.steps, {
    get(target, key) {
      if (key === 'items') items++;
      return Reflect.get(target, key);
    },
  });
  const view = new Proxy(form, {
    get(target, key) {
      if (key !== 'children') return Reflect.get(target, key);
      children++;
      return { steps };
    },
  });
  assert.equal(
    read(() => useField(view, ['steps', 0])),
    'Pack',
  );
  assert.deepEqual({ children, items }, { children: 1, items: 1 });
});

test('an overloaded getter never promises the result of a different call', () => {
  function get(): string;
  function get(index?: number): number;
  function get(index?: number): number | string {
    return arguments.length ? (index ?? 0) : 'item';
  }
  const node = { get, subscribe: () => () => {} };
  const actual = read(() => useNode(node));
  assertType<Equal<typeof actual, unknown>>();
  assert.equal(actual, 'item');
  const select = (value: unknown) => String(value);
  assert.equal(
    read(() => useNode(node, select)),
    'item',
  );
  if (false) {
    // @ts-expect-error a selector cannot assume the result of the last overload
    useNode(node, (value: number) => value);
  }
});
