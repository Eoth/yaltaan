'use client';

import type { FieldNode } from '@yaltaan/form';
import { useLayoutEffect, useMemo, useReducer, type RefCallback } from 'react';

import { useNode } from './index.ts';
import { numericChoice } from './select.ts';

type Control = HTMLInputElement | HTMLSelectElement;
type Field = FieldNode<unknown, unknown>;

/**
 * Presentation of a single native control.
 * @since 0.3
 * @experimental
 */
export interface InputOptions {
  /** The ID of the description rendered by the application. */
  readonly describedBy?: string;
  /** Whether errors are visible, excluding warnings. */
  readonly invalid?: boolean;
  /** Read nonempty values of a single select as numbers. Use finite decimal values. */
  readonly numeric?: boolean;
}

interface Props {
  readonly ref: RefCallback<Control>;
  readonly required: boolean;
  readonly 'aria-invalid': boolean;
  readonly 'aria-describedby': string | undefined;
}

const toggle = (turn: boolean) => !turn;

function binding(node: Field, numeric: boolean, draw: () => void) {
  let render: (() => void) | undefined;

  const ref: RefCallback<Control> = (element) => {
    if (!element) return;
    const select = 'options' in element ? element : undefined;
    const input = element as HTMLInputElement;
    const read = () => {
      const { type, value } = element;
      if (type === 'checkbox') return input.checked;
      if (type === 'number') return value === '' ? null : input.valueAsNumber;
      return select && numeric && value !== '' ? Number(value) : value;
    };

    // Undefined when current. A pending write must discard an unreadable edit if its node moved on.
    let clear: boolean | undefined = false;
    let editing = false;
    let choice: number | undefined;
    const refresh = (): void => {
      if (clear === undefined) draw();
      editing &&= Number.isNaN(node.raw.get());
      clear = !editing && element.validity.badInput;
    };
    const stop = node.raw.subscribe(refresh);
    const enter = (): void => {
      editing = element.validity.badInput;
      choice = select?.selectedIndex;
      node.set(editing ? NaN : read());
      // A batch may have restored the old value without any notification.
      refresh();
    };
    const change = (): void => {
      if (select!.selectedIndex !== choice) enter();
      choice = undefined;
    };
    const leave = (): void => {
      if (!clear && (editing ? Number.isNaN(node.raw.get()) : element.validity.badInput)) enter();
      node.touch();
    };
    const key = (event: Event): void => {
      if ((event as KeyboardEvent).key === 'Enter') leave();
    };
    element.addEventListener('input', enter);
    select?.addEventListener('change', change);
    element.addEventListener('blur', leave);
    element.addEventListener('keydown', key);

    render = () => {
      if (clear === undefined && !select) return;
      clear = undefined;
      const raw = node.raw.get();
      if (select && numeric && typeof raw === 'number') {
        const index = numericChoice(select.options, raw);
        if (select.selectedIndex !== index) select.selectedIndex = index;
      } else if (element.type === 'checkbox') {
        input.checked = raw === true;
      } else if (Number.isNaN(raw)) {
        if (!editing) element.value = '';
      } else {
        editing = false;
        if (read() !== raw || (select ? select.selectedIndex < 0 : element.validity.badInput)) {
          element.value = String(raw ?? '');
        }
      }
      // A render can fall between input and its matching change.
      if (choice !== undefined) choice = select!.selectedIndex;
    };
    // A child can attach after the layout effect of the component that owns the hook.
    render();
    return () => {
      render = undefined;
      stop();
      element.removeEventListener('input', enter);
      select?.removeEventListener('change', change);
      element.removeEventListener('blur', leave);
      element.removeEventListener('keydown', key);
    };
  };
  return { ref, write: () => render?.() };
}

/**
 * Spread the props on one uncontrolled input or single select. Keep its type fixed. React attaches the control
 * on commit. Text and dates write strings, checkboxes booleans, numbers their value or null. Bad input writes NaN
 * even for dates. Choose a raw type admitting those entries and a schema rejecting NaN. Blur and Enter recheck
 * silent edits before touching. Render options with the hook. A numeric select prefers an exact spelling, then
 * the first numerically equal nonempty choice. Supply HTML bounds separately. Rules supply requiredness.
 * @mutates node
 * @sharing none
 * @complexity O(n) per numeric selection (n = options), O(1) otherwise, plus DOM operations, decimal conversions,
 * React and node operations
 * @throws what the node, DOM or React throws
 * @since 0.3
 * @experimental
 * @example const props = useInput(form.children.email, { describedBy: id, invalid: errors.length > 0 });
 */
export function useInput(node: Field, { numeric = false, describedBy, invalid = false }: InputOptions = {}): Props {
  const [, draw] = useReducer(toggle, false);
  const control = useMemo(() => binding(node, numeric, draw), [node, numeric]);
  useLayoutEffect(control.write);
  return {
    ref: control.ref,
    required: useNode(node.required),
    'aria-invalid': invalid,
    'aria-describedby': describedBy,
  };
}
