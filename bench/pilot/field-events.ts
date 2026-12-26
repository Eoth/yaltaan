import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createForm, field, type AnyFieldNode } from '@yaltaan/form';
import { fc } from '@yaltaan/testing';

function enter(element: Element): void {
  element.dispatchEvent(new window.Event('input'));
}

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
  'replaceBeforeInput',
  'replace',
  'unreadable',
  'options',
  'restore',
  'attach',
  'writes',
  'retry',
  'revert',
  'confirm',
  'confirmAfterRender',
  'change',
  'anotherChoice',
  'replaceChoice',
  'equivalent',
  'render',
] as const;
type Action = (typeof actions)[number];

const cases: readonly [keyof typeof entries, Action[]][] = [
  ['date', ['silent', 'Shift']],
  ['date', ['silent', 'Control']],
  ['date', ['set', 'unreadable', 'Enter']],
  ['number', ['set', 'unreadable', 'Enter']],
  ['date', ['silent', 'blur', 'reset', 'Enter']],
  ['date', ['bad', 'resetBeforeEnter']],
  ['date', ['unreadable', 'silent', 'resetBeforeEnter']],
  ['number', ['silent', 'replaceBeforeEnter']],
  ['date', ['replaceBeforeInput', 'erase', 'Enter']],
  ['number', ['bad', 'replaceBeforeInput', 'blur']],
  ['rate', ['input']],
  ['rate', ['set', 'restore', 'zero', 'options', 'restore']],
  ['choice', ['set', 'options']],
  ['checkbox', ['input', 'reset']],
  ['text', ['clear', 'replace']],
  ['text', ['attach', 'set']],
  ['date', ['silent', 'Enter', 'writes', 'erase', 'Enter']],
  ['number', ['bad', 'writes', 'blur']],
  ['date', ['bad', 'retry', 'erase', 'Enter']],
  ['date', ['revert']],
  ['choice', ['confirm', 'change', 'anotherChoice']],
  ['choice', ['confirmAfterRender', 'change']],
  ['choice', ['input', 'options', 'change']],
  ['rate', ['input', 'options', 'replaceChoice']],
  ['rate', ['confirm', 'change']],
  ['choice', ['replaceChoice', 'attach', 'change']],
  ['rate', ['set', 'equivalent', 'restore']],
];

type Node = AnyFieldNode;

interface Editor {
  node: Node;
  set options(choices: string[]);
  replaceBeforeEnter(node: Node): void;
  control(): HTMLInputElement | HTMLSelectElement;
  show(visible: boolean): void;
  redraw(): void;
  draw(): void;
  destroy(): void;
}

function selectedIndex(choices: string[], raw: unknown, numeric: boolean): number {
  const match = choices.indexOf(String(raw));
  return match >= 0 || !numeric ? match : choices.findIndex((x) => x !== '' && Number(x) === raw);
}

const entries = { checkbox: true, number: 123, date: '2024-02-29', rate: 5.5, text: 'Bea', choice: '10' };

function press(control: Element, action: Action): void {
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
}

function player(host: Editor, kind: keyof typeof entries) {
  const { draw } = host;
  let control: HTMLSelectElement | HTMLInputElement;
  let input: HTMLInputElement;
  let select: HTMLSelectElement | undefined;
  const number = kind === 'number';
  const box = kind === 'checkbox';
  const partial = number || kind === 'date';
  const rate = kind === 'rate';
  const empty = box ? false : number ? null : '';
  const value = entries[kind];
  const validity = { badInput: false };
  function attach(): void {
    control = host.control();
    input = control as HTMLInputElement;
    select = 'options' in control ? control : undefined;
    validity.badInput = false;
    if (!partial) return;
    const native = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!;
    const element = input;
    Object.defineProperties(input, {
      validity: { value: validity },
      value: {
        get: () => native.get!.call(element),
        set: (text: string) => {
          native.set!.call(element, text);
          validity.badInput = false;
        },
      },
    });
  }
  attach();

  return (steps: Action[], zeros: number, writes: boolean[]): void => {
    let raw: unknown = empty;
    let bad = false;
    let editing = false;
    let touched = false;
    let choices = ['', '5.50', '10'];
    host.options = choices;
    host.node = createForm(field<unknown>(empty));
    draw();
    function checkView(action: string): void {
      if (select) {
        assert.equal(select.selectedIndex, selectedIndex(choices, raw, rate), action);
      } else if (box) assert.equal(input.checked, raw, action);
      else {
        assert.equal(validity.badInput, bad, action);
        assert.equal(input.value, bad || Number.isNaN(raw) ? '' : String(raw ?? ''), action);
      }
    }
    function choose(select: HTMLSelectElement) {
      select.value = raw === '' ? choices[1]! : '';
      return rate && select.value !== '' ? Number(select.value) : select.value;
    }
    function confirm(select: HTMLSelectElement, action: Action): void {
      const current = host.node;
      const previous = raw;
      const seen: unknown[] = [];
      const set = current.set;
      Object.assign(current, {
        set(value: never) {
          seen.push(value);
          set.call(current, value);
        },
      });
      const stop = current.raw.subscribe(() => {
        if (seen.length === 1) current.set(previous as never);
      });
      const next = choose(select);
      enter(select);
      if (action === 'confirmAfterRender') draw();
      select.dispatchEvent(new window.Event('change'));
      stop();
      Object.assign(current, { set });
      assert.deepEqual(seen, [next, previous], 'input followed by change');
    }
    for (const action of steps) {
      const current = host.node;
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
          press(control, action);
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
          if (action !== 'reset') current.set(raw as never);
          else {
            current.reset(raw as never);
            touched = false;
          }
          break;
        }
        case 'replaceBeforeInput': {
          if (!partial) continue;
          const previous = current.raw.get();
          host.replaceBeforeEnter(createForm(field<unknown>(value)));
          input.value = '';
          editing = bad = validity.badInput = true;
          raw = NaN;
          touched = false;
          enter(input);
          assert.equal(current.raw.get(), previous, 'the previous field keeps its value');
          break;
        }
        case 'resetBeforeEnter':
        case 'replaceBeforeEnter':
          if (!partial) continue;
          raw = action === 'resetBeforeEnter' ? empty : value;
          if (action === 'resetBeforeEnter') {
            if (Object.is(current.raw.get(), raw)) continue;
            current.reset(raw as never);
          } else {
            host.replaceBeforeEnter(createForm(field<unknown>(raw)));
          }
          editing = bad = false;
          touched = true;
          control.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter' }));
          break;
        case 'replace':
        case 'unreadable':
          if (action === 'unreadable' && !partial) continue;
          editing = bad = touched = false;
          raw = action === 'replace' ? value : NaN;
          host.node = createForm(field<unknown>(raw));
          break;
        case 'options':
        case 'restore':
          choices = action === 'options' ? ['', '10', '20'] : ['', '5.50', '5.5', '0.00'];
          host.options = choices;
          break;
        case 'attach': {
          const old = control;
          host.show(false);
          raw = kind === 'text' ? 'Ada' : value;
          current.set(raw as never);
          editing = bad = false;
          host.show(true);
          attach();
          assert.notEqual(control, old);
          if (select) {
            old.value = '';
            old.dispatchEvent(new window.Event('change'));
            assert.equal(current.raw.get(), raw, 'detached select');
          }
          checkView('late attachment');
          break;
        }
        case 'revert': {
          if (!partial) continue;
          current.reset(empty as never);
          draw();
          const stop = current.raw.subscribe(() => {
            if (Number.isNaN(current.raw.get())) current.set(empty as never);
          });
          validity.badInput = true;
          enter(input);
          stop();
          input.dispatchEvent(new window.Event('blur'));
          raw = empty;
          editing = bad = false;
          touched = true;
          break;
        }
        case 'retry':
        case 'writes':
          if (action === 'retry' && !partial) continue;
          current.reset(empty as never);
          for (const valid of writes) {
            raw = valid ? value : partial ? NaN : empty;
            current.set(raw as never);
          }
          if (partial) {
            raw = NaN;
            current.set(raw as never);
          }
          touched = false;
          editing = bad = action === 'retry';
          if (bad) {
            input.value = '';
            validity.badInput = true;
            enter(input);
          }
          break;
        case 'confirmAfterRender':
        case 'confirm': {
          if (!select) continue;
          confirm(select, action);
          break;
        }
        case 'anotherChoice':
        case 'replaceChoice':
        case 'change': {
          if (!select) continue;
          const previous = raw;
          if (action === 'anotherChoice') {
            raw = choose(select);
            enter(select);
            assert.equal(current.raw.get(), raw, action);
          }
          if (action === 'replaceChoice') {
            host.node = createForm(field<unknown>(raw));
            touched = false;
            draw();
          }
          raw = choose(select);
          select.dispatchEvent(new window.Event('change'));
          if (action === 'replaceChoice') assert.equal(current.raw.get(), previous, 'replaced field');
          break;
        }
        case 'equivalent': {
          if (!rate) continue;
          const first = '5.5' + '0'.repeat(zeros);
          host.options = choices = [first, first + '0', '10', ''];
          break;
        }
        case 'render':
          host.redraw();
          break;
      }
      assert.equal(host.node.raw.get(), raw, action);
      assert.equal(host.node.touched.get(), touched, action);
      draw();
      assert.equal(host.node.raw.get(), raw, action);
      checkView(action);
    }
  };
}

export function checkEvents(render: (kind: string) => Editor, mode = ''): void {
  for (const [kind, prefix] of cases) {
    test(`${kind} follows the event table from ${prefix.join(', ')}${mode}`, () => {
      const host = render(kind);
      try {
        const play = player(host, kind);
        fc.assert(
          fc.property(
            fc.array(fc.constantFrom(...actions), { maxLength: 24 }),
            fc.integer({ min: 1, max: 6 }),
            fc.array(fc.boolean(), { minLength: 1, maxLength: 6 }),
            (tail, zeros, writes) => play([...prefix, ...tail], zeros, writes),
          ),
          { numRuns: 25 },
        );
      } finally {
        host.destroy();
      }
    });
  }
}
