import '@angular/compiler';
import {
  ChangeDetectionStrategy,
  Component,
  Directive,
  ElementRef,
  inject,
  provideZoneChangeDetection,
  provideZonelessChangeDetection,
} from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import { bindField } from '@yaltaan/angular';
import { createForm, field } from '@yaltaan/form';
import { useInput, type InputProps } from '@yaltaan/react/input';
import { createElement as h, StrictMode, useLayoutEffect } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';

export const layouts = ['inside', 'external', 'added', 'moved', 'shadow'] as const;
export type Mode = 'angular' | 'zone' | 'react' | 'strict';

export interface Trial {
  mode: Mode;
  layout: (typeof layouts)[number];
  trigger: 'button' | 'method' | 'action';
  cancel: boolean;
}

export function* trials(mode: Mode): Generator<Trial> {
  for (const layout of layouts) {
    for (const trigger of ['button', 'method', 'action'] as const) {
      if (trigger === 'action' && (mode === 'angular' || mode === 'zone')) continue;
      for (const cancel of [true, false]) yield { mode, layout, trigger, cancel };
    }
  }
}

const kinds = ['text', 'number', 'date', 'checkbox', 'checkbox', 'number', 'date', 'text', 'text'];
const initial = ['Ada', null, '', true, false, 12, '2024-02-29', '', 'Emmy'];
const shown = ['Ada', '', '', true, false, '12', '2024-02-29', '', 'Emmy'];

export async function mount({ mode, layout, trigger, cancel }: Trial, bound = true) {
  const parent = document.body.appendChild(document.createElement('div'));
  const root = layout === 'shadow' ? parent.attachShadow({ mode: 'open' }) : document;
  const host = (root === document ? parent : root).appendChild(document.createElement('div'));
  const nodes = initial.map((value) => createForm(field<unknown>(value)));
  const inside = layout === 'inside' || layout === 'shadow';
  const external = layout === 'external';
  let renders = 0;
  let actions = 0;
  let destroy: () => void;
  let stable: () => Promise<unknown>;
  if (mode === 'angular' || mode === 'zone') {
    class Control {
      constructor() {
        const input: HTMLInputElement = inject(ElementRef).nativeElement;
        const node = nodes[Number(input.id.slice(1))]!;
        if (bound) bindField(input, () => node, { describedBy: () => '', errors: () => [] });
      }
    }
    Directive({ selector: '[control]' })(Control);
    class Page {
      ngDoCheck() {
        renders++;
      }
    }
    const fields = kinds
      .map((type, i) => `<input control id="i${i}" type="${type}" ${external ? 'form="f"' : ''}>`)
      .join('');
    Component({
      selector: [mode, layout, trigger, String(cancel), String(bound)].join('-'),
      imports: [Control],
      changeDetection: ChangeDetectionStrategy.Eager,
      template: `<form id="f"><input id="free"><button type="reset">Reset</button>${inside ? fields : ''}</form>
        <form id="old">${layout === 'moved' ? fields : ''}</form>
        ${external || layout === 'added' ? fields : ''}`,
    })(Page);
    const app = await createApplication({
      providers: [mode === 'zone' ? provideZoneChangeDetection() : provideZonelessChangeDetection()],
    });
    app.bootstrap(Page, host);
    stable = () => app.whenStable();
    destroy = () => app.destroy();
  } else {
    function Bound() {
      const props = [
        useInput(nodes[0]!),
        useInput(nodes[1]!),
        useInput(nodes[2]!),
        useInput(nodes[3]!),
        useInput(nodes[4]!),
        useInput(nodes[5]!),
        useInput(nodes[6]!),
        useInput(nodes[7]!),
        useInput(nodes[8]!),
      ];
      return h(Page, { controls: props });
    }
    function Page({ controls }: { controls?: InputProps[] }) {
      useLayoutEffect(() => {
        renders++;
      });
      const fields = kinds.map((type, i) =>
        h('input', {
          ...controls?.[i],
          key: i,
          type,
          id: 'i' + i,
          form: external ? 'f' : undefined,
        }),
      );
      const action = async () => {
        actions++;
      };
      return h(
        'div',
        null,
        h(
          'form',
          { id: 'f', noValidate: true, action },
          h('input', { id: 'free' }),
          h('button', { type: 'reset' }),
          inside && fields,
        ),
        h('form', { id: 'old' }, layout === 'moved' && fields),
        (external || layout === 'added') && fields,
      );
    }
    const tree = createRoot(host);
    const page = bound ? h(Bound) : h(Page, {});
    flushSync(() => tree.render(mode === 'strict' ? h(StrictMode, null, page) : page));
    destroy = () => tree.unmount();
    stable = async () => {};
  }
  await stable();
  const inputs = nodes.map((_, i) => host.querySelector<HTMLInputElement>('#i' + i)!);
  const form = host.querySelector<HTMLFormElement>('#f')!;
  const free = host.querySelector<HTMLInputElement>('#free')!;
  free.value = 'draft';
  if (layout === 'added') for (const input of inputs) input.setAttribute('form', 'f');
  if (layout === 'moved') form.append(...inputs);
  if (!inputs.every((input) => input.form === form)) throw Error('Wrong form');
  let resets = 0;
  let microtask = '';
  const onReset = (event: Event) => {
    resets++;
    queueMicrotask(() => {
      microtask = free.value;
    });
    if (cancel) event.preventDefault();
  };
  root.addEventListener('reset', onReset);
  let before = 0;
  let writes = 0;
  return {
    inputs,
    free,
    form,
    stable,
    focus() {
      flushSync(() => free.focus());
    },
    microtask: () => microtask,
    start() {
      before = renders;
      // The empty text field and the unchecked box already match their defaults.
      for (const i of [4, 7]) {
        const input = inputs[i]!;
        const key = input.type === 'checkbox' ? 'checked' : 'value';
        const descriptor =
          Object.getOwnPropertyDescriptor(input, key) ??
          Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, key)!;
        Object.defineProperty(input, key, {
          ...descriptor,
          set(value) {
            writes++;
            descriptor.set!.call(input, value);
          },
        });
      }
      for (const node of nodes) {
        const write = (): void => {
          writes++;
        };
        Object.assign(node, { set: write, touch: write });
      }
      if (bound && ![1, 2].every((i) => inputs[i]!.validity.badInput && Number.isNaN(nodes[i]!.raw.get()))) {
        throw Error('Missing partial edit');
      }
    },
    trigger() {
      if (trigger === 'method') form.reset();
      else if (trigger === 'button') form.querySelector('button')!.click();
      else form.requestSubmit();
    },
    done: () => resets > 0,
    result() {
      return {
        renders: renders - before,
        resets,
        actions,
        writes,
        free: free.value,
        screen: inputs.map((input) => (input.type === 'checkbox' ? input.checked : input.value)),
        partial: inputs.map((input) => input.validity.badInput),
        raw: nodes.map((node) => node.raw.get()),
      };
    },
    destroy() {
      root.removeEventListener('reset', onReset);
      destroy();
      parent.remove();
    },
  };
}

export function expected({ cancel, trigger }: Trial, renders: number) {
  return {
    renders,
    resets: 1,
    actions: Number(trigger === 'action'),
    writes: 0,
    free: cancel ? 'draft' : '',
    screen: shown,
    partial: kinds.map((_, i) => cancel && (i === 1 || i === 2)),
    raw: initial.map((value, i) => (i === 1 || i === 2 ? NaN : value)),
  };
}
