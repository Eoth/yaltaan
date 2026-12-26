import assert from 'node:assert/strict';
import { after, test } from 'node:test';

import { createGraph, type ReadableNode } from '@yaltaan/core/reactive';
import { array, createForm, field, group } from '@yaltaan/form';
import { fc } from '@yaltaan/testing';
import { JSDOM } from 'jsdom';
import { act, createElement as h, memo, startTransition, StrictMode, Suspense, useLayoutEffect } from 'react';
import { renderToString } from 'react-dom/server';

import { useField, useNode } from './index.ts';

const { window } = new JSDOM();
const { document } = window;
Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
after(() => window.close());
const { createRoot, hydrateRoot } = await import('react-dom/client');

function mounted() {
  const page = document.createElement('div');
  const root = createRoot(page);
  return { page, root, close: () => act(() => root.unmount()) };
}

function count(node: ReadableNode<unknown>) {
  const counts = { active: 0, started: 0 };
  const subscribe = node.subscribe.bind(node);
  node.subscribe = (listener) => {
    const stop = subscribe(listener);
    counts.active++;
    counts.started++;
    return () => {
      counts.active--;
      stop();
    };
  };
  return counts;
}

for (const strict of [false, true]) {
  test(`one keystroke draws only the input and what changed with it (strict: ${strict})`, () => {
    const form = createForm(group({ name: field('A'), city: field('Oslo') }));
    const { name, city } = form.children;
    const full = form.graph.derived([name.raw, city.raw], (a, b) => a + b);
    const subscriptions = [name.raw, city.raw, full, form.raw].map(count);
    const draws = [0, 0, 0, 0];
    function Name() {
      draws[0]!++;
      return h('input', { value: useField(form, ['name']), onInput: (e) => name.set(e.currentTarget.value) });
    }
    function City() {
      draws[1]!++;
      return useField(form, ['city']);
    }
    function Label() {
      draws[2]!++;
      return useNode(full);
    }
    function First() {
      draws[3]!++;
      return useField(form, ['name'], (value) => value[0]);
    }
    const { root, page, close } = mounted();
    const view = h('div', null, h(Name), h(City), h(Label), h(First));
    act(() => root.render(strict ? h(StrictMode, null, view) : view));
    const input = page.querySelector('input')!;
    const times = strict ? 2 : 1;
    assert.deepEqual(draws, [times, times, times, times]);
    draws.fill(0);
    act(() => {
      input.value = 'Ab';
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    assert.equal(page.textContent, 'OsloAbOsloA');
    assert.deepEqual(draws, [times, 0, times, 0]);
    assert.deepEqual(
      subscriptions.map((n) => n.active),
      [2, 1, 1, 0],
    );
    assert.deepEqual(
      subscriptions.map((n) => n.started),
      [times * 2, times, times, 0],
    );
    close();
    assert.deepEqual(
      subscriptions.map((n) => n.active),
      [0, 0, 0, 0],
    );
  });
}

const React = await import('react');
if ('Activity' in React) {
  test('hiding and revealing a list leaves no detached subscriptions', () => {
    const list = createForm(array(field(''), { initial: ['Ada'] }));
    const counts = [list.items, list.items.get()[0]!.raw].map(count);
    const { root, close } = mounted();
    const Row = () => h('b', null, useField(list, [0]));
    for (const mode of ['visible', 'hidden', 'visible', 'hidden', 'visible'] as const) {
      act(() => root.render(h(React.Activity, { mode, children: h(Row) })));
    }
    close();
    assert.deepEqual(
      counts.map((state) => state.active),
      [0, 0],
    );
  });
}

test('hydration uses the server snapshot and leaves the server unsubscribed', async () => {
  const make = () => createForm(group({ text: field('<Ada>') }));
  function Name({ form }: { form: ReturnType<typeof make> }) {
    return h('b', null, useField(form, ['text']), useNode(form.dirty) ? '*' : '');
  }
  const server = make();
  const raw = count(server.children.text.raw);
  const dirty = count(server.dirty);
  const page = document.createElement('div');
  page.innerHTML = renderToString(h(Name, { form: server }));
  assert.equal(page.innerHTML, '<b>&lt;Ada&gt;</b>');
  assert.equal(raw.started + dirty.started, 0);
  const before = page.firstChild;
  const form = make();
  const errors: unknown[] = [];
  let root!: ReturnType<typeof hydrateRoot>;
  await act(async () => {
    root = hydrateRoot(page, h(Name, { form }), { onRecoverableError: (error) => errors.push(error) });
  });
  assert.deepEqual(errors, []);
  assert.equal(page.firstChild, before);
  act(() => form.children.text.set('Ada'));
  assert.equal(page.textContent, 'Ada*');
  act(() => root.unmount());
});

test('a suspended transition keeps the committed path and selector live, then reads both fields together', async () => {
  const form = createForm(array(field(''), { initial: ['A', 'B'] }));
  const [left, right] = form.items.get();
  const counts = [left!.raw, right!.raw].map(count);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let waiting = true;
  const attempts: string[] = [];
  const commits: string[] = [];
  function View({ next }: { next: boolean }) {
    const a = useField(form, [next ? 1 : 0], (v) => (next ? v!.toLowerCase() : v!));
    const b = useNode(right!.raw);
    attempts.push(a + b);
    useLayoutEffect(() => {
      commits.push(a + b);
    });
    if (next && waiting) throw gate;
    return a + b;
  }
  const view = (next: boolean) => h(Suspense, { fallback: '?' }, h(View, { next }));
  const { root, page, close } = mounted();
  act(() => root.render(view(false)));
  await act(async () => startTransition(() => root.render(view(true))));
  try {
    assert.ok(attempts.includes('bB'));
    assert.equal(page.textContent, 'AB');
    act(() => left!.set('C'));
    assert.equal(page.textContent, 'CB');
    assert.deepEqual(
      counts.map((n) => n.active),
      [1, 1],
    );
  } finally {
    await act(async () => {
      waiting = false;
      release();
    });
  }
  assert.equal(page.textContent, 'bB');
  assert.deepEqual(commits, ['AB', 'CB', 'bB']);
  assert.deepEqual(
    counts.map((n) => n.active),
    [0, 2],
  );
  close();
  assert.deepEqual(
    counts.map((n) => n.active),
    [0, 0],
  );
});

test('a concurrent render interrupted by a write between siblings never commits a mixed pair', async () => {
  const form = createForm(group({ x: field(1), y: field(1) }));
  const { root, page, close } = mounted();
  const commits: string[] = [];
  const reads: number[] = [];
  function Left() {
    const n = useField(form, ['x']);
    reads.push(n);
    return n;
  }
  function Right() {
    if (reads.length === 1) form.set({ x: 2, y: 2 });
    return useNode(form.children.y.raw);
  }
  function Pair() {
    useLayoutEffect(() => {
      commits.push(page.textContent);
    });
    return h('div', null, h(Left), h(Right));
  }
  await act(async () => startTransition(() => root.render(h(Pair))));
  assert.deepEqual(reads, [1, 2]);
  assert.deepEqual(commits, ['22']);
  close();
});

test('changing the path, form or selector agrees with a fresh mount before and after a write', () => {
  const choice = fc.tuple(fc.boolean(), fc.integer({ min: 0, max: 2 }), fc.boolean(), fc.boolean());
  fc.assert(
    fc.property(fc.array(choice, { maxLength: 10 }), (steps) => {
      const make = (initial: string[]) => createForm(array(field(''), { initial }));
      const a = make(['Ada', 'Emmy']);
      const b = make(['Grace', 'Mary']);
      b.move(b.items.get()[0]!, 1);
      const upper = (name: string | undefined) => name?.toUpperCase();
      const positions = [0, 1, 2].map((index) => [index] as const);
      function Name({ form, index, keyOf, caps }: { form: typeof a; index: number; keyOf: boolean; caps: boolean }) {
        return useField(form, keyOf ? [{ key: index }] : positions[index]!, caps ? upper : undefined) ?? '-';
      }
      const { page, root, close } = mounted();
      try {
        function show(other: boolean, index: number, keyOf: boolean, caps: boolean) {
          const form = other ? b : a;
          const view = h(Name, { form, index, keyOf, caps });
          act(() => root.render(view));
          assert.equal(page.textContent, renderToString(view));
          return view;
        }
        show(false, 0, false, false);
        const second = show(false, 1, false, false);
        act(() => a.items.get()[1]!.set('Emmy!'));
        assert.equal(page.textContent, renderToString(second));
        show(false, 1, false, true);
        show(true, 1, false, true);
        for (const [other, index, keyOf, caps] of steps) {
          const view = show(other, index, keyOf, caps);
          const form = other ? b : a;
          act(() => form.set(form.raw.get().map((name) => name + 'x')));
          assert.equal(page.textContent, renderToString(view));
        }
      } finally {
        close();
      }
    }),
  );
});

test('a failed move keeps the reached lists live and a new render repairs the rest of the path', () => {
  const list = createForm(array(array(field(''))));
  const outer = count(list.items);
  let reads = 0;
  const key = Object.freeze({
    get key() {
      if (!reads++) throw new Error('unavailable');
      return 1;
    },
  });
  const path = Object.freeze([0, key] as const);
  function Name() {
    return useField(list, path) ?? '-';
  }
  const { page, root, close } = mounted();
  act(() => root.render(h(Name)));
  assert.throws(() => list.insert(0, ['Ada']), /unavailable/);
  act(() => root.render(h(Name)));
  assert.equal(page.textContent, 'Ada');
  act(() => list.items.get()[0]!.set(['Emmy']));
  assert.equal(page.textContent, 'Emmy');
  assert.deepEqual(outer, { started: 1, active: 1 });
  close();
  assert.equal(outer.active, 0);
});

test('fresh paths to the same nodes reuse their subscriptions across edits and structural writes', () => {
  for (const byKey of [false, true]) {
    const list = createForm(array(field(''), { initial: ['A'] }));
    const row = list.items.get()[0]!;
    const counts = [list.items, row.raw].map(count);
    const seen: string[] = [];
    function Name() {
      const value = useField(list, [byKey ? { key: row.key } : 0])!;
      seen.push(value);
      return value;
    }
    const { root, close } = mounted();
    act(() => root.render(h(Name)));
    for (const value of ['Ad', 'Ada', 'Ada!']) act(() => row.set(value));
    assert.deepEqual(seen, ['A', 'Ad', 'Ada', 'Ada!']);
    const once = { active: 1, started: 1 };
    assert.deepEqual(counts, [once, once]);
    act(() => {
      list.insert(1, 'Emmy');
    });
    assert.deepEqual(counts, [once, once]);
    close();
    assert.deepEqual(
      counts.map((n) => n.active),
      [0, 0],
    );
  }
});

test('a list reached before a path accessor throws can repair the subscription on its next move', () => {
  const list = createForm(array(array(field(''))));
  let reads = 0;
  const path = Object.freeze([0, 0] as const);
  const steps = new Proxy(path, {
    get(target, property) {
      if (property === '1' && !reads++) throw new Error('unavailable');
      return Reflect.get(target, property);
    },
  });
  function Name() {
    return useField(list, steps) ?? '-';
  }
  const { root, page, close } = mounted();
  act(() => root.render(h(Name)));
  assert.throws(() => list.insert(0, []), /unavailable/);
  act(() => list.items.get()[0]!.set(['Ada']));
  assert.equal(page.textContent, 'Ada');
  close();
});

test('a row follows its key, a position follows its new occupant even when the value stayed equal', () => {
  const list = createForm(array(group({ x: field('') }), { initial: [{ x: 'a' }, { x: 'a' }] }));
  const [a, b] = list.items.get();
  const counts = [list.items, a!.children.x.raw, b!.children.x.raw].map(count);
  const Row = memo(({ id }: { id: number }) => h('li', null, useField(list, [{ key: id }, 'x'])));
  function Rows() {
    return h('ul', null, ...useNode(list.items).map(({ key }) => h(Row, { key, id: key })));
  }
  let draws = 0;
  function First() {
    draws++;
    return useField(list, [0, 'x']) ?? '-';
  }
  const { page, root, close } = mounted();
  act(() => root.render(h('div', null, h(Rows), h(First))));
  const row = page.querySelector('li');
  act(() => {
    list.move(a!, 1);
  });
  assert.equal(page.querySelectorAll('li')[1], row);
  assert.equal(draws, 1);
  act(() => b!.children.x.set('b'));
  assert.equal(page.textContent, 'bab');
  act(() => {
    list.insert(0, { x: 'c' });
  });
  assert.equal(page.textContent, 'cbac');
  act(() => {
    list.remove(a!);
  });
  assert.equal(counts[1]!.active, 0);
  assert.equal(page.textContent, 'cbc');
  act(() => list.set([]));
  assert.equal(page.textContent, '-');
  act(() => list.set([{ x: 'z' }]));
  assert.equal(page.textContent, 'zz');
  close();
  assert.deepEqual(
    counts.map((n) => n.active),
    [0, 0, 0],
  );
});

test('nested lists switch dependencies even as the path goes missing and returns', () => {
  const form = createForm(array(array(field('')), { initial: [[], []] }));
  const [a, b] = form.items.get();
  const counts = [form.items, a!.items, b!.items].map(count);
  function Head() {
    return useField(form, [0, 0]) ?? '-';
  }
  const { page, root, close } = mounted();
  act(() => root.render(h(Head)));
  assert.equal(page.textContent, '-');
  act(() => {
    form.move(b!, 0);
  });
  assert.deepEqual(
    counts.map((n) => n.active),
    [1, 0, 1],
  );
  act(() => b!.set(['B']));
  assert.equal(page.textContent, 'B');
  act(() => form.reset());
  assert.equal(page.textContent, '-');
  act(() => form.set([]));
  assert.deepEqual(
    counts.map((n) => n.active),
    [1, 0, 0],
  );
  close();
  assert.deepEqual(
    counts.map((n) => n.active),
    [0, 0, 0],
  );
});

test('Object.is on the projection decides every render, including NaN and signed zero', () => {
  const draw = fc.constantFrom(NaN, -0, 0, 1, 2, 3, 4);
  fc.assert(
    fc.property(fc.array(draw, { minLength: 2, maxLength: 20 }), (writes) => {
      const form = createForm(field(1));
      const select = (n: number) => n % 2;
      const seen: number[] = [];
      function Parity() {
        seen.push(useField(form, [], select));
        return null;
      }
      const { root, close } = mounted();
      act(() => root.render(h(Parity)));
      const expected = [1];
      for (const n of writes) {
        act(() => form.set(n));
        if (!Object.is(expected.at(-1), select(n))) expected.push(select(n));
      }
      close();
      assert.deepEqual(seen, expected);
    }),
  );
});

test('selector results keep identity across repeated reads, and a new selector or source is used immediately', () => {
  const graph = createGraph();
  const a = graph.source('one');
  const b = graph.source('two');
  const counts = [a, b].map(count);
  let calls = 0;
  const box = (value: string) => ({ value, call: ++calls });
  function View({ node, upper }: { node: typeof a; upper: boolean }) {
    const selected = useNode(node, upper ? (v) => box(v.toUpperCase()) : box);
    return selected.value;
  }
  const { root, page, close } = mounted();
  act(() => root.render(h(View, { node: a, upper: false })));
  assert.equal(calls, 1);
  act(() => a.set('new'));
  assert.equal(calls, 2);
  assert.equal(page.textContent, 'new');
  act(() => root.render(h(View, { node: a, upper: true })));
  assert.equal(page.textContent, 'NEW');
  act(() => root.render(h(View, { node: a, upper: false })));
  assert.equal(page.textContent, 'new');
  act(() => root.render(h(View, { node: b, upper: false })));
  assert.equal(page.textContent, 'two');
  assert.deepEqual(
    counts.map((n) => n.active),
    [0, 1],
  );
  close();
  assert.deepEqual(
    counts.map((n) => n.active),
    [0, 0],
  );
});

test('if a leaf refuses the subscription, the lists on the way retain no listener', () => {
  const list = createForm(array(field(''), { initial: ['x'] }));
  const items = count(list.items);
  const error = new Error('refused');
  list.items.get()[0]!.raw.subscribe = () => {
    throw error;
  };
  const { root, close } = mounted();
  function Row() {
    return useField(list, [0]);
  }
  assert.throws(
    () => act(() => root.render(h(Row))),
    (reason) => reason === error,
  );
  assert.equal(items.active, 0);
  close();
});

test('after every edit the DOM follows the index and the key in an ordinary array', () => {
  const edit = fc.tuple(fc.constantFrom('insert', 'remove', 'move', 'write', 'reset'), fc.nat(8), fc.nat(3));
  fc.assert(
    fc.property(fc.array(edit, { minLength: 4, maxLength: 20 }), (edits) => {
      const list = createForm(array(field(0), { initial: [1, 2] }));
      const first = list.items.get()[0]!;
      const original = list.items.get().map((item) => ({ item, value: item.raw.get() }));
      let model = original.slice();
      const { page, root, close } = mounted();
      function Pair() {
        const byIndex = useField(list, [1]);
        const byKey = useField(list, first.path);
        return [byIndex, byKey].join('/');
      }
      act(() => root.render(h(Pair)));
      for (const [action, position, value] of edits) {
        act(() => {
          const at = position % (model.length || 1);
          const row = model[at];
          if (action === 'reset') {
            list.reset();
            model = original.slice();
          } else if (action === 'insert' || !row) {
            const index = position % (model.length + 1);
            model.splice(index, 0, { item: list.insert(index, value), value });
          } else if (action === 'remove') {
            list.remove(row.item);
            model.splice(at, 1);
          } else if (action === 'move') {
            const target = value % model.length;
            list.move(row.item, target);
            model.splice(at, 1);
            model.splice(target, 0, row);
          } else {
            row.item.set(value);
            model[at] = { item: row.item, value };
          }
        });
        const chosen = model.find((row) => row.item === first);
        assert.equal(page.textContent, [model[1]?.value, chosen?.value].join('/'));
      }
      close();
    }),
  );
});

test('get and subscribe can shadow bind and still receive their node', () => {
  const node = {
    value: 42,
    get() {
      return this.value;
    },
    subscribe() {
      assert.equal(this, node);
      return () => {};
    },
  };
  Object.defineProperty(node.get, 'bind', { value: null });
  Object.defineProperty(node.subscribe, 'bind', { value: null });
  const { root, page, close } = mounted();
  const Value = () => h('b', null, useNode(node));
  try {
    act(() => root.render(h(Value)));
    assert.equal(page.textContent, String(node.get()));
  } finally {
    close();
  }
});
