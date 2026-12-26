import '@angular/compiler';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Component, Directive, ElementRef, ErrorHandler, inject, signal } from '@angular/core';
import { getTestBed, TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import type { Issue } from '@yaltaan/core/issue';
import type { ReadableNode } from '@yaltaan/core/reactive';
import { createForm, field, group, type AnyFieldNode } from '@yaltaan/form';
import { requiredIf } from '@yaltaan/rules';
import { string } from '@yaltaan/schema';
import { CallbackError, declareAdversarial, fc, type Callback } from '@yaltaan/testing';
import { JSDOM } from 'jsdom';

import { checkEvents } from '../../../bench/pilot/field-events.ts';
import { resetLaw } from '../../../bench/pilot/reset-law.ts';
import { bindField, fromNode } from './index.ts';

const { window } = new JSDOM('<!doctype html><html><body></body></html>');
Object.assign(globalThis, { window, document: window.document, Node: window.Node });
getTestBed().initTestEnvironment(BrowserTestingModule, platformBrowserTesting());

const failures: unknown[] = [];
TestBed.configureTestingModule({
  providers: [{ provide: ErrorHandler, useValue: { handleError: (error: unknown) => failures.push(error) } }],
});

type Node = AnyFieldNode;

class Host {
  readonly visible = signal(true);
  readonly node = signal<Node>(createForm(field<unknown>('')));
  readNode = () => this.node();
  readonly id = signal('errors');
  readonly errors = signal<readonly Issue[]>([]);
  readonly options = signal(['', '5.5', '10']);
  readErrors: () => readonly Issue[] = this.errors;
  readonly reads: PropertyKey[] = [];
  shadowCall = false;
  kind = 'text';
  describe: () => string = this.id;
}

class Control {
  constructor() {
    const host = inject(Host);
    bindField(
      inject(ElementRef).nativeElement,
      () => host.readNode(),
      new Proxy(
        {
          describedBy: () => host.describe(),
          errors: () => host.readErrors(),
          numeric: host.kind === 'rate',
        },
        {
          get(target, key) {
            host.reads.push(key);
            const value = Reflect.get(target, key);
            if (host.shadowCall && typeof value === 'function') Object.defineProperty(value, 'call', { value: null });
            return value;
          },
        },
      ),
    );
  }
}
Directive({ selector: '[control]' })(Control);
Component({
  imports: [Control],
  template: `
    <form>
      <button type="reset" (click)="node().reset()">Reset</button>
      @if (!visible()) {} @else if (kind === 'choice' || kind === 'rate') {
        <select control>
          @for (option of options(); track $index) { <option [value]="option">{{ option }}</option> }
        </select>
      } @else {
        <input control [type]="kind">
      }
    </form>
  `,
})(Host);

function render(kind = 'text', shadowCall = false) {
  const fixture = TestBed.createComponent(Host);
  const host = fixture.componentInstance;
  host.kind = kind;
  host.shadowCall = shadowCall;
  const draw = (): void => {
    TestBed.tick();
    if (failures.length) throw failures.shift();
  };
  draw();
  const page = fixture.nativeElement as HTMLElement;
  const input = page.querySelector('input')!;
  const select = page.querySelector('select')!;

  const show = (next: boolean) => {
    host.visible.set(next);
    draw();
  };
  const control = () => page.querySelector<HTMLInputElement | HTMLSelectElement>('input,select')!;
  return { host, input, select, show, control, draw, destroy: () => fixture.destroy() };
}

const enter = (element: Element): void => {
  element.dispatchEvent(new window.Event('input'));
};

checkEvents((kind) => {
  const { host, control, show, draw, destroy } = render(kind);
  return {
    get node() {
      return host.node();
    },
    set node(node: Node) {
      host.node.set(node);
    },
    set options(choices: string[]) {
      host.options.set(choices);
    },
    control,
    show,
    draw,
    destroy,
    replaceBeforeEnter: host.node.set,
    redraw: () => host.id.update((id) => id + 'x'),
  };
});

test('native reset shows the node even when a second reset sends no notification', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { host, input, draw, destroy } = render();
  try {
    const node = createForm(field('Ada'));
    host.node.set(node);
    draw();
    input.value = 'Emmy';
    enter(input);
    draw();
    const button = input.form!.querySelector('button')!;
    for (let i = 0; i < 2; i++) {
      button.click();
      t.mock.timers.tick(1);
      draw();
      assert.equal(node.raw.get(), 'Ada');
      assert.equal(input.value, node.raw.get());
    }
  } finally {
    destroy();
  }
});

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

resetLaw(() => {
  const { host, input, draw, destroy } = render();
  host.node.set(createForm(field('Ada')));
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
      host.node.set(model);
      draw();
      const shown = () => {
        const element = control();
        if ('options' in element) return element.selectedIndex;
        return element.type === 'checkbox' ? element.checked : element.value;
      };
      fc.assert(
        fc.property(fc.array(fc.boolean(), { minLength: 1, maxLength: 5 }), (steps) => {
          for (const filled of steps) {
            const numeric = kind === 'number' || kind === 'rate';
            const raw = filled ? value : kind === 'checkbox' ? false : numeric ? null : '';
            model.set(raw);
            draw();
            const text = String(raw ?? '');
            const expected = 'options' in control() ? host.options().indexOf(text) : kind === 'checkbox' ? raw : text;
            control().form!.reset();
            t.mock.timers.tick(1);
            draw();
            assert.equal(shown(), expected, kind);
            assert.equal(model.raw.get(), raw);
            assert.equal(model.touched.get(), false);
          }
        }),
        { examples: [[[true, true, false]]], numRuns: 10 },
      );
    } finally {
      destroy();
    }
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
    host.node().set(10 as never);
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
    host.node().set(text as never);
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
  async: { na: 'Reset scheduling follows the DOM. No signal or concurrency option is accepted.' },
});

test('the binding reads configuration once and calls the captured functions on changes', () => {
  const { host, select, draw, destroy } = render('rate', true);
  try {
    host.id.set('tax');
    host.node().set(10 as never);
    draw();
    select.value = '5.5';
    enter(select);
    draw();
    assert.equal(host.node().raw.get(), 5.5);
    assert.equal(select.getAttribute('aria-describedby'), 'tax');
    assert.deepEqual(host.reads.sort(), ['describedBy', 'errors', 'numeric']);
  } finally {
    destroy();
  }
});

test('blur and Enter write an unreadable edit and touch the same field', () => {
  for (const event of [new window.Event('blur'), new window.KeyboardEvent('keydown', { key: 'Enter' })]) {
    const { host, input, destroy } = render('number');
    try {
      const current = host.node();
      const other = createForm(field<unknown>(''));
      let reads = 0;
      host.readNode = () => (++reads === 1 ? current : other);
      Object.defineProperty(input.validity, 'badInput', { value: true });
      input.dispatchEvent(event);
      assert.equal(current.raw.get(), NaN);
      assert.equal(current.touched.get(), true);
      assert.equal(other.raw.get(), '');
      assert.equal(reads, 1);
    } finally {
      destroy();
    }
  }
});
