import assert from 'node:assert/strict';
import { after, test } from 'node:test';

import { createForm, field, group, type AnyFieldNode } from '@yaltaan/form';
import { requiredIf } from '@yaltaan/rules';
import { declareAdversarial, fc } from '@yaltaan/testing';
import { JSDOM } from 'jsdom';
import { act, createElement as h, startTransition, StrictMode, Suspense, useState, type ReactElement } from 'react';

import { checkEvents } from '../../../bench/pilot/field-events.ts';
import { resetLaw } from '../../../bench/pilot/reset-law.ts';
import { useInput, type InputProps } from './input.ts';

const { window } = new JSDOM();
const { document } = window;
Object.assign(globalThis, { window, document });
after(() => window.close());
const { createRoot } = await import('react-dom/client');
const { flushSync } = await import('react-dom');

type Node = AnyFieldNode;

function render(kind = 'text', strict = false) {
  const page = document.createElement('div');
  const root = createRoot(page);
  const host = {
    node: createForm(field<unknown>('')) as Node,
    id: 'errors',
    invalid: false,
    numeric: kind === 'rate',
    options: ['', '5.5', '10'],
  };
  let visible!: (next: boolean) => void;
  function Child({ element }: { element: ReactElement }) {
    const [shown, set] = useState(true);
    visible = set;
    return shown ? element : null;
  }
  function Control() {
    const { node, id, invalid, options } = host;
    const props: InputProps = useInput(node, { describedBy: id, invalid, numeric: host.numeric });
    if (false) {
      // @ts-expect-error a select can also reach this callback
      const inputOnly: typeof props.ref = (_input: HTMLInputElement | null) => {};
      inputOnly(null);
    }
    const element =
      kind === 'choice' || kind === 'rate'
        ? h(
            'select',
            props,
            options.map((value, key) => h('option', { key, value }, value)),
          )
        : h('input', { ...props, type: kind });
    return h('form', null, h(Child, { element }));
  }
  const draw = () => flushSync(() => root.render(strict ? h(StrictMode, null, h(Control)) : h(Control)));
  draw();
  const input = page.querySelector('input')!;
  const select = page.querySelector('select')!;
  const show = (next: boolean) => flushSync(() => visible(next));
  const control = () => page.querySelector<HTMLInputElement | HTMLSelectElement>('input,select')!;
  return { host, input, select, show, control, draw, destroy: () => root.unmount() };
}

const enter = (element: Element): void => {
  element.dispatchEvent(new window.Event('input'));
};

for (const strict of [false, true]) {
  checkEvents((kind) => {
    const { host, control, show, draw, destroy } = render(kind, strict);
    return Object.assign(host, {
      control,
      show,
      draw,
      destroy,
      replaceBeforeEnter(node: Node) {
        host.node = node;
        draw();
      },
      redraw: () => (host.id += 'x'),
    });
  }, ` (strict: ${strict})`);
}

resetLaw(() => {
  const { host, input, draw, destroy } = render();
  host.node = createForm(field('Ada'));
  draw();
  return { input, destroy };
});

test('a browser reset restores the committed presentation without touching or changing the field', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const [kind, value] of Object.entries({
    text: 'Ada',
    checkbox: true,
    number: 12,
    date: '2024-02-29',
    choice: '10',
    rate: 5.5,
  })) {
    const { host, control, draw, destroy } = render(kind);
    const model = createForm(field<unknown>(value));
    try {
      host.node = model;
      host.numeric = kind === 'number' || kind === 'rate';
      draw();
      const shown = () => {
        const element = control();
        if ('options' in element) return element.selectedIndex;
        return element.type === 'checkbox' ? element.checked : element.value;
      };
      Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
      fc.assert(
        fc.property(fc.array(fc.boolean(), { minLength: 1, maxLength: 5 }), (steps) => {
          for (const filled of steps) {
            const raw = filled ? value : kind === 'checkbox' ? false : host.numeric ? null : '';
            act(() => model.set(raw));
            const text = String(raw ?? '');
            const expected = 'options' in control() ? host.options.indexOf(text) : kind === 'checkbox' ? raw : text;
            act(() => control().form!.reset());
            t.mock.timers.tick(1);
            assert.equal(shown(), expected, kind);
            assert.equal(model.raw.get(), raw);
            assert.equal(model.touched.get(), false);
          }
        }),
        { examples: [[[true, true, false]]], numRuns: 10 },
      );
    } finally {
      Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
      destroy();
    }
  }
});

test('the DOM reads each entry, the node wins each batch, and equivalent number spellings survive', () => {
  for (const kind of ['number', 'date', 'checkbox', 'text']) {
    const { host, input, draw, destroy } = render(kind);
    const model = createForm(field<unknown>(''));
    host.node = model;
    draw();
    try {
      const entry = fc.oneof(
        fc.string(),
        fc.integer().map(String),
        fc.constantFrom('-0', '1.0', '1.05', '1.00e3', '1e999', '2024-02-29', ''),
      );
      fc.assert(
        fc.property(fc.array(fc.tuple(entry, fc.boolean()), { minLength: 1, maxLength: 12 }), (actions) => {
          model.reset(kind === 'number' ? null : kind === 'checkbox' ? false : '');
          draw();
          for (const [text, restore] of actions) {
            const previous = model.raw.get();
            input.value = text;
            input.checked = text !== '';
            const shown = input.value;
            const expected =
              kind === 'checkbox' ? input.checked : kind !== 'number' ? shown : shown ? Number(shown) : null;
            model.graph.batch(() => {
              enter(input);
              assert.equal(model.raw.get(), expected);
              if (restore) model.set(previous);
            });
            draw();
            const raw = restore ? previous : expected;
            if (kind === 'checkbox') assert.equal(input.checked, raw === true);
            else assert.equal(input.value, raw === expected ? shown : String(raw ?? ''));
          }
        }),
      );
    } finally {
      destroy();
    }
  }
});

test('the committed control follows the field, its rules and the visible errors until detached', () => {
  const form = createForm(
    group(
      { country: field('DE'), name: field('Ada') },
      { rules: [requiredIf({ reads: [['country']], when: (country) => country === 'FR' }, [['name']])] },
    ),
  );
  const { name, country } = form.children;
  const { host, input, draw, destroy } = render('text', true);
  let live = 0;
  let writes = 0;
  for (const state of [name.raw, name.required]) {
    const subscribe = state.subscribe.bind(state);
    state.subscribe = (notify) => {
      live++;
      const stop = subscribe(notify);
      return () => {
        live--;
        stop();
      };
    };
  }
  const watched = {
    ...name,
    raw: name.raw,
    required: name.required,
    set(value: string) {
      writes++;
      name.set(value);
    },
    touch: () => name.touch(),
  };
  // @ts-expect-error A group cannot take a scalar entry.
  host.node = form;
  host.node = watched;
  draw();
  assert.equal(input.value, 'Ada');
  assert.equal(live, 2);
  assert.equal(input.required, false);
  assert.equal(input.getAttribute('aria-invalid'), 'false');
  flushSync(() => country.set('FR'));
  assert.equal(input.required, true);
  host.id = 'message';
  host.invalid = true;
  draw();
  assert.equal(input.getAttribute('aria-invalid'), 'true');
  assert.equal(input.getAttribute('aria-describedby'), 'message');
  input.value = 'Bea';
  enter(input);
  assert.equal(writes, 1);
  host.node = createForm(field('Other'));
  draw();
  assert.equal(live, 0);
  assert.equal(input.value, 'Other');
  host.node = watched;
  draw();
  destroy();
  assert.equal(live, 0);
  input.value = 'late';
  enter(input);
  input.dispatchEvent(new window.Event('blur'));
  input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter' }));
  assert.equal(writes, 1);
  assert.equal(name.touched.get(), false);
});

test('the node wins an input batch even when React has no new props and the raw value did not change', () => {
  const { host, input, draw, destroy } = render('number', true);
  const model = createForm(field(1));
  host.node = model;
  try {
    draw();
    assert.equal(input.value, '1');
    input.value = '1.0';
    flushSync(() => enter(input));
    assert.equal(input.value, '1.0');
    input.value = '1.05';
    flushSync(() =>
      model.graph.batch(() => {
        enter(input);
        assert.equal(host.node.raw.get(), 1.05);
        host.node.set(1 as never);
      }),
    );
    assert.equal(input.value, '1');
  } finally {
    destroy();
  }
});

test('a touch observer already sees the silent edit on blur and modified Enter', () => {
  for (const kind of ['date', 'number']) {
    const { host, input, draw, destroy } = render(kind, true);
    const validity = { badInput: true };
    Object.defineProperty(input, 'validity', { value: validity });
    const seen: unknown[] = [];
    const stop = host.node.touched.subscribe(() => {
      if (host.node.touched.get()) seen.push(host.node.raw.get());
    });
    try {
      host.invalid = true;
      draw();
      input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', shiftKey: true }));
      draw();
      validity.badInput = false;
      input.dispatchEvent(new window.Event('blur'));
      assert.equal(host.node.raw.get(), kind === 'date' ? '' : null);
      host.node.reset();
      draw();
      validity.badInput = true;
      input.dispatchEvent(new window.Event('blur'));
      assert.deepEqual(seen, [NaN, NaN]);
    } finally {
      stop();
      destroy();
    }
  }
});

test('a select accepts change alone and writes once for input followed by change', () => {
  const { host, select, draw, destroy } = render('rate', true);
  const model = createForm(field<unknown>(''));
  const writes: unknown[] = [];
  const set = model.set.bind(model);
  Object.assign(model, {
    set(value: unknown) {
      writes.push(value);
      set(value);
    },
  });
  host.node = model;
  draw();
  try {
    select.value = '10';
    select.dispatchEvent(new window.Event('change'));
    select.value = '5.5';
    enter(select);
    select.dispatchEvent(new window.Event('change'));
    assert.deepEqual(writes, [10, 5.5]);
  } finally {
    destroy();
  }
});

test('each input claims only one confirming change, even after a listener restored the field', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { host, select, draw, destroy } = render('rate', true);
  const model = createForm(field<unknown>(10));
  let writes = 0;
  host.node = model;
  const set = model.set.bind(model);
  Object.assign(model, {
    set(value: unknown) {
      writes++;
      set(value);
    },
  });
  const stop = model.raw.subscribe(() => set(10));
  try {
    draw();
    select.value = '5.5';
    enter(select);
    draw();
    select.dispatchEvent(new window.Event('change'));
    assert.equal(writes, 1);
    select.value = '5.5';
    select.dispatchEvent(new window.Event('change'));
    select.dispatchEvent(new window.Event('change'));
    assert.equal(writes, 3);
    select.value = '5.5';
    enter(select);
    draw();
    select.form!.reset();
    t.mock.timers.tick(1);
    draw();
    select.dispatchEvent(new window.Event('change'));
    assert.equal(writes, 5, 'a reset ends the pending confirmation');
  } finally {
    stop();
    destroy();
  }
});

test('a text select never falls back to numeric equality', () => {
  const { host, select, draw, destroy } = render('choice');
  try {
    host.options = ['', '10', '5.00'];
    host.node.set(5 as never);
    draw();
    assert.equal(select.selectedIndex, host.options.indexOf('5'));
  } finally {
    destroy();
  }
});

test('a reset ends a bad edit and a detached control ignores later resets', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { input, host, show, draw, destroy } = render('number');
  const form = input.form!;
  try {
    input.defaultValue = '42';
    const validity = { badInput: true };
    Object.defineProperty(input, 'validity', { configurable: true, value: validity });
    enter(input);
    draw();
    validity.badInput = false;
    form.reset();
    t.mock.timers.tick(1);
    draw();
    assert.equal(host.node.raw.get(), NaN);
    assert.equal(input.value, '');
    show(false);
    let reads = 0;
    Object.defineProperty(input, 'validity', { get: () => (++reads, validity) });
    form.reset();
    t.mock.timers.tick(1);
    assert.equal(reads, 0);
  } finally {
    destroy();
  }
});

test('a successful form action leaves the current node on screen', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const root = createRoot(document.body);
  const { FormData } = globalThis;
  const node = createForm(field('Ada'));
  let submitted = 0;
  function Form() {
    return h(
      'form',
      {
        action: async () => {
          submitted++;
        },
      },
      h('input', useInput(node)),
    );
  }
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, FormData: window.FormData });
  try {
    act(() => root.render(h(Form)));
    const input = document.querySelector('input')!;
    await act(async () => input.form!.requestSubmit());
    t.mock.timers.tick(1);
    assert.equal(submitted, 1);
    assert.equal(input.value, node.raw.get());
  } finally {
    act(() => root.unmount());
    globalThis.FormData = FormData;
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  }
});

test('a field that cannot be read when its input is mounted leaves nothing behind', () => {
  const node = createForm(field('Ada'));
  const refused = new Error('no value yet');
  let watched = 0;
  const raw = {
    get: (): string => {
      throw refused;
    },
    subscribe: () => {
      watched += 1;
      return () => (watched -= 1);
    },
  };
  const unread = Object.create(node, { raw: { value: raw } }) as typeof node;
  const heard = new Set<unknown>();
  const [add, remove] = [document.addEventListener, document.removeEventListener];
  document.addEventListener = (...[type, listener, ...rest]: Parameters<typeof add>) => {
    if (type === 'reset') heard.add(listener);
    add.call(document, type, listener, ...rest);
  };
  document.removeEventListener = (...[type, listener, ...rest]: Parameters<typeof remove>) => {
    heard.delete(listener);
    remove.call(document, type, listener, ...rest);
  };
  const page = document.body.appendChild(document.createElement('div'));
  try {
    const errors: unknown[] = [];
    const root = createRoot(page, { onUncaughtError: (error) => errors.push(error) });
    const Control = () => h('form', null, h('input', useInput(unread)));
    flushSync(() => root.render(h(Control)));
    flushSync(() => root.unmount());
    assert.deepEqual(errors, [refused]);
    assert.deepEqual([heard.size, watched], [0, 0]);
    // The same field, readable, is watched while its input is mounted.
    const shown = createRoot(page);
    flushSync(() => shown.render(h(() => h('form', null, h('input', useInput(node))))));
    assert.equal(heard.size, 1);
    flushSync(() => shown.unmount());
    assert.equal(heard.size, 0);
  } finally {
    page.remove();
    Object.assign(document, { addEventListener: add, removeEventListener: remove });
  }
});

test('a suspended replacement leaves the committed field in charge', async () => {
  const page = document.createElement('div');
  const root = createRoot(page);
  const first = createForm(field('A'));
  const second = createForm(field('B'));
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let waiting = true;
  let tried = false;
  function Control({ node }: { node: Node }) {
    const props = useInput(node);
    if (node === second && waiting) {
      tried = true;
      throw gate;
    }
    return h('input', props);
  }
  const view = (node: Node) => h(Suspense, null, h(Control, { node }));
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  try {
    act(() => root.render(view(first)));
    await act(async () => startTransition(() => root.render(view(second))));
    assert.ok(tried);
    const input = page.querySelector('input')!;
    input.value = 'C';
    act(() => enter(input));
    assert.deepEqual([first.raw.get(), second.raw.get()], ['C', 'B']);
    await act(async () => {
      waiting = false;
      release();
    });
    assert.equal(input.value, 'B');
    act(() => {
      input.dispatchEvent(new window.Event('blur'));
    });
    assert.equal(first.touched.get(), false);
    assert.equal(second.touched.get(), true);
  } finally {
    act(() => root.unmount());
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  }
});

function checkText(text: string): void {
  const { input, host, destroy } = render();
  try {
    const reference = document.createElement('input');
    reference.value = text;
    flushSync(() => host.node.set('previous' as never));
    assert.equal(input.value, 'previous');
    flushSync(() => host.node.set(text as never));
    assert.equal(input.value, reference.value);
    enter(input);
    assert.equal(host.node.raw.get(), reference.value);
  } finally {
    destroy();
  }
}

declareAdversarial('@yaltaan/react/input', 'useInput', {
  boundary: (value) => checkText(String(value)),
  unicode: checkText,
  structures: { na: 'One native control takes a scalar.' },
  hostile: { na: 'React and the form supply the control and field. Entries are DOM primitives.' },
  callbacks: { na: 'The hook accepts no application callback.' },
  async: { na: 'React owns rendering. The hook takes no cancellation signal or concurrency option.' },
});
