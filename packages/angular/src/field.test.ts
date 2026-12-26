import '@angular/compiler';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Component, Directive, ElementRef, ErrorHandler, inject, signal } from '@angular/core';
import { getTestBed, TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import type { Issue } from '@yaltaan/core/issue';
import type { ReadableNode } from '@yaltaan/core/reactive';
import { createForm, field, group, type FieldNode } from '@yaltaan/form';
import { requiredIf } from '@yaltaan/rules';
import { string } from '@yaltaan/schema';
import { CallbackError, declareAdversarial, fc, type Callback } from '@yaltaan/testing';
import { JSDOM } from 'jsdom';

import { bindField, fromNode } from './index.ts';

const { window } = new JSDOM('<!doctype html><html><body></body></html>');
Object.assign(globalThis, { window, document: window.document, Node: window.Node });
getTestBed().initTestEnvironment(BrowserTestingModule, platformBrowserTesting());

const failures: unknown[] = [];
TestBed.configureTestingModule({
  providers: [{ provide: ErrorHandler, useValue: { handleError: (error: unknown) => failures.push(error) } }],
});

type Node = FieldNode<unknown, unknown>;

class Host {
  readonly node = signal<Node>(createForm(field<unknown>('')));
  readonly id = signal('errors');
  readonly errors = signal<readonly Issue[]>([]);
  readonly options = signal(['', '5.5', '10']);
  readErrors: () => readonly Issue[] = this.errors;
  kind = 'text';
  describe: () => string = this.id;
}

class Control {
  constructor() {
    const host = inject(Host);
    bindField(inject(ElementRef).nativeElement, host.node, {
      describedBy: () => host.describe(),
      errors: () => host.readErrors(),
      numeric: host.kind === 'rate',
    });
  }
}
Directive({ selector: '[control]' })(Control);
Component({
  imports: [Control],
  template: `
    @if (kind === 'choice' || kind === 'rate') {
      <select control>
        @for (option of options(); track $index) { <option [value]="option">{{ option }}</option> }
      </select>
    } @else {
      <input control [type]="kind">
    }
  `,
})(Host);

function render(kind = 'text') {
  const fixture = TestBed.createComponent(Host);
  const host = fixture.componentInstance;
  host.kind = kind;
  const draw = (): void => {
    TestBed.tick();
    if (failures.length) throw failures.shift();
  };
  draw();
  const page = fixture.nativeElement as HTMLElement;
  const input = page.querySelector('input')!;
  const select = page.querySelector('select')!;

  return { host, input, select, draw, destroy: () => fixture.destroy() };
}

const enter = (element: Element): void => {
  element.dispatchEvent(new window.Event('input'));
};

const actions = [
  'input',
  'clear',
  'bad',
  'silent',
  'erase',
  'blur',
  'Enter',
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'Tab',
  'set',
  'zero',
  'reset',
  'resetBeforeEnter',
  'replaceBeforeEnter',
  'replace',
  'unreadable',
  'options',
  'restore',
  'render',
] as const;
type Action = (typeof actions)[number];

const cases: readonly [string, Action[]][] = [
  ['date', ['silent', 'Shift']],
  ['date', ['silent', 'Control']],
  ['date', ['set', 'unreadable', 'Enter']],
  ['number', ['set', 'unreadable', 'Enter']],
  ['date', ['silent', 'blur', 'reset', 'Enter']],
  ['date', ['bad', 'resetBeforeEnter']],
  ['date', ['unreadable', 'silent', 'resetBeforeEnter']],
  ['number', ['silent', 'replaceBeforeEnter']],
  ['rate', ['input']],
  ['rate', ['set', 'restore', 'zero', 'options', 'restore']],
  ['choice', ['set', 'options']],
  ['checkbox', ['input', 'reset']],
  ['text', ['clear', 'replace']],
];

for (const [kind, prefix] of cases) {
  test(`${kind} follows the event table from ${prefix.join(', ')}`, () => {
    const { host, select, input, draw, destroy } = render(kind);
    const control = select ?? input;
    const number = kind === 'number';
    const box = kind === 'checkbox';
    const partial = number || kind === 'date';
    const rate = kind === 'rate';
    const empty = box ? false : number ? null : '';
    const value = box ? true : number ? 123 : kind === 'date' ? '2024-02-29' : rate ? 5.5 : '10';
    const validity = { badInput: false };
    if (partial) {
      const native = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!;
      Object.defineProperties(input, {
        validity: { value: validity },
        value: {
          get: () => native.get!.call(input),
          set: (text: string) => {
            native.set!.call(input, text);
            validity.badInput = false;
          },
        },
      });
    }
    try {
      fc.assert(
        fc.property(fc.array(fc.constantFrom(...actions), { maxLength: 24 }), (tail) => {
          let raw: unknown = empty;
          let bad = false;
          let editing = false;
          let touched = false;
          let choices = ['', '5.50', '10'];
          host.options.set(choices);
          host.node.set(createForm(field<unknown>(empty)));
          draw();
          for (const action of [...prefix, ...tail]) {
            const current = host.node();
            switch (action) {
              case 'input':
              case 'clear':
              case 'bad':
                if (action === 'bad' && !partial) continue;
                if (box) input.checked = action === 'input';
                else control.value = action === 'input' ? (select ? choices[1]! : String(value)) : '';
                editing = bad = validity.badInput = action === 'bad';
                if (bad) raw = NaN;
                else if (box) raw = input.checked;
                else if (!control.value) raw = empty;
                else raw = number || rate ? Number(control.value) : control.value;
                enter(control);
                break;
              case 'silent':
              case 'erase':
                if (!partial || input.value !== '' || (action === 'erase' && !bad)) continue;
                input.value = '';
                bad = validity.badInput = action === 'silent';
                break;
              case 'blur':
              case 'Enter':
              case 'Shift':
              case 'Control':
              case 'Alt':
              case 'Meta':
              case 'Tab':
                if (action === 'blur') control.dispatchEvent(new window.Event('blur'));
                else
                  control.dispatchEvent(
                    new window.KeyboardEvent('keydown', {
                      key: action === 'Tab' ? 'Tab' : 'Enter',
                      shiftKey: action === 'Shift',
                      ctrlKey: action === 'Control',
                      altKey: action === 'Alt',
                      metaKey: action === 'Meta',
                    }),
                  );
                if (action !== 'Tab') {
                  touched = true;
                  if (bad || editing) raw = bad ? NaN : empty;
                  editing = bad;
                }
                break;
              case 'set':
              case 'zero':
              case 'reset': {
                if (action === 'zero' && !rate) continue;
                const next = action === 'zero' ? 0 : action === 'set' ? value : empty;
                if (!Object.is(raw, next)) editing = bad = false;
                raw = next;
                if (action !== 'reset') current.set(raw);
                else {
                  current.reset(raw);
                  touched = false;
                }
                break;
              }
              case 'resetBeforeEnter':
              case 'replaceBeforeEnter':
                if (!partial) continue;
                raw = action === 'resetBeforeEnter' ? empty : value;
                if (action === 'resetBeforeEnter') {
                  if (Object.is(current.raw.get(), raw)) continue;
                  current.reset(raw);
                } else host.node.set(createForm(field<unknown>(raw)));
                editing = bad = false;
                touched = true;
                control.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter' }));
                break;
              case 'replace':
              case 'unreadable':
                if (action === 'unreadable' && !partial) continue;
                editing = bad = touched = false;
                raw = action === 'replace' ? value : NaN;
                host.node.set(createForm(field<unknown>(raw)));
                break;
              case 'options':
              case 'restore':
                choices = action === 'options' ? ['', '10', '20'] : ['', '5.50', '5.5', '0.00'];
                host.options.set(choices);
                break;
              case 'render':
                host.id.update((id) => id + 'x');
                break;
            }
            assert.equal(host.node().raw.get(), raw, action);
            assert.equal(host.node().touched.get(), touched, action);
            draw();
            assert.equal(host.node().raw.get(), raw, action);
            if (select) {
              const match = choices.indexOf(String(raw));
              const index = match >= 0 || !rate ? match : choices.findIndex((x) => x !== '' && Number(x) === raw);
              assert.equal(select.selectedIndex, index, action);
            } else if (box) assert.equal(input.checked, raw, action);
            else {
              assert.equal(validity.badInput, bad, action);
              assert.equal(input.value, bad || Number.isNaN(raw) ? '' : String(raw ?? ''), action);
            }
          }
        }),
        { numRuns: 25 },
      );
    } finally {
      destroy();
    }
  });
}

test('only the signals read by the description and errors cause another read', () => {
  const { host, input, draw, destroy } = render();
  try {
    const model = createForm(field('', { schema: string({ minLength: 3 }) }));
    const issues = TestBed.runInInjectionContext(() => fromNode(model.issues));
    let calls = 0;
    host.readErrors = () => {
      calls++;
      return issues();
    };
    host.node.set(model);
    host.id.set('before');
    draw();
    assert.equal(input.getAttribute('aria-invalid'), 'true');
    const reads = calls;
    draw();
    assert.equal(calls, reads);
    input.value = 'abc';
    enter(input);
    draw();
    assert.equal(host.node().issues.get().length, 0);
    assert.equal(input.getAttribute('aria-invalid'), 'false');
    host.id.set('after');
    draw();
    assert.equal(input.getAttribute('aria-describedby'), 'after');
  } finally {
    destroy();
  }
});

test('the DOM reads each entry, the node wins each batch, and equivalent number spellings survive', () => {
  for (const kind of ['number', 'date', 'checkbox', 'text']) {
    const { host, input, draw, destroy } = render(kind);
    const model = createForm(field<unknown>(''));
    host.node.set(model);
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

test('blur and Enter read silent validity changes before touching, other keys leave the field alone', () => {
  for (const kind of ['number', 'date']) {
    const { host, input, draw, destroy } = render(kind);
    const node = host.node();
    const seen: unknown[] = [];
    const stop = node.touched.subscribe(() => {
      if (node.touched.get()) seen.push(node.raw.get());
    });
    const validity = { badInput: true };
    Object.defineProperty(input, 'validity', { value: validity });
    const key = (key: string) => input.dispatchEvent(new window.KeyboardEvent('keydown', { key }));
    let overwritten = false;
    Object.defineProperty(input, 'value', {
      get: () => '',
      set: () => {
        overwritten = true;
      },
    });
    host.id.set('new-description');
    draw();
    assert.equal(overwritten, false, 'a description update leaves the silent edit alone');
    key('Tab');
    assert.equal(node.touched.get(), false);
    assert.equal(node.raw.get(), '');
    key('Enter');
    assert.equal(node.touched.get(), true);
    assert.equal(node.raw.get(), NaN);
    draw();
    assert.equal(overwritten, false);
    validity.badInput = false;
    input.dispatchEvent(new window.Event('blur'));
    assert.equal(node.raw.get(), kind === 'number' ? null : '');
    node.reset();
    validity.badInput = true;
    input.dispatchEvent(new window.Event('blur'));
    assert.equal(node.touched.get(), true);
    assert.equal(node.raw.get(), NaN);
    stop();
    assert.deepEqual(seen, [NaN, NaN]);
    destroy();
  }
});

test('a select keeps string choices unless numeric, and clearing either writes empty text', () => {
  for (const kind of ['choice', 'rate']) {
    const { host, select, draw, destroy } = render(kind);
    host.node().set(10);
    draw();
    assert.equal(select.value, '10');
    for (const value of ['5.5', '']) {
      select.value = value;
      enter(select);
      assert.equal(host.node().raw.get(), kind === 'rate' && value ? 5.5 : value);
    }
    destroy();
  }
});

test('only the current field is watched, including requiredness independent of its own value', () => {
  const { host, input, draw, destroy } = render();
  const form = createForm(
    group(
      { country: field('DE'), name: field('') },
      {
        rules: [requiredIf({ reads: [['country']], when: (country) => country === 'FR' }, [['name']])],
      },
    ),
  );
  const options = { describedBy: host.id, errors: host.errors };
  // @ts-expect-error A group has a raw value and a touch method too, but cannot take a scalar entry.
  assert.throws(() => bindField(input, () => form, options), /NG0203/);
  const { name, country } = form.children;
  let active = 0;
  function watched<T>(state: ReadableNode<T>): ReadableNode<T> {
    return {
      get: () => state.get(),
      subscribe: (listener) => {
        active++;
        const stop = state.subscribe(listener);
        return () => {
          active--;
          stop();
        };
      },
    };
  }
  const watchedName = {
    ...name,
    raw: watched(name.raw),
    required: watched(name.required),
    set: (value: string) => name.set(value),
    touch: () => name.touch(),
  };
  host.node.set(watchedName);
  draw();
  assert.equal(active, 2);
  assert.equal(input.required, false);
  assert.equal(input.getAttribute('aria-invalid'), 'false');
  country.set('FR');
  draw();
  assert.equal(input.required, true);
  host.errors.set([{ code: 'app.name', path: [] }]);
  draw();
  assert.equal(input.getAttribute('aria-invalid'), 'true');
  host.id.set('name-errors');
  draw();
  assert.equal(input.getAttribute('aria-describedby'), 'name-errors');
  host.node.set(createForm(field('other')));
  draw();
  assert.equal(active, 0);
  assert.equal(input.value, 'other');
  assert.equal(input.required, false);
  input.value = 'edited';
  enter(input);
  assert.equal(name.raw.get(), '');
  assert.equal(host.node().raw.get(), 'edited');
  host.node.set(watchedName);
  draw();
  destroy();
  assert.equal(active, 0);
  host.node.set(name);
  input.value = 'late';
  enter(input);
  input.dispatchEvent(new window.Event('blur'));
  input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter' }));
  assert.equal(name.raw.get(), '');
  assert.equal(name.touched.get(), false);
});

function checkText(text: string): void {
  const { input, host, draw, destroy } = render();
  try {
    const reference = window.document.createElement('input');
    reference.value = text;
    host.node().set(text);
    draw();
    assert.equal(input.value, reference.value);
    enter(input);
    assert.equal(host.node().raw.get(), reference.value);
  } finally {
    destroy();
  }
}

declareAdversarial('@yaltaan/angular', 'bindField', {
  boundary: (value) => checkText(String(value)),
  unicode: checkText,
  structures: { na: 'A single native control edits a scalar.' },
  hostile: { na: 'The element and node are supplied by Angular and the form. Entries are DOM primitives.' },
  callbacks: (callback: Callback) => {
    const { host, input, draw, destroy } = render();
    let called = false;
    host.describe = () => {
      called = true;
      callback();
      return 'changed';
    };
    host.id.set('trigger');
    try {
      draw();
      assert.equal(input.getAttribute('aria-describedby'), 'changed');
    } catch (error) {
      assert.ok(error instanceof CallbackError || error === 'callback failure', String(error));
    } finally {
      destroy();
    }
    assert.ok(called);
  },
  async: { na: 'DOM events write synchronously. The binding starts no asynchronous work.' },
});
