'use client';

import type { AnyFieldNode } from '@yaltaan/form';
import { useLayoutEffect, useMemo, useReducer, useSyncExternalStore } from 'react';

import { numericChoice } from './select.ts';

type Control = HTMLInputElement | HTMLSelectElement;

/**
 * Presentation of a single native control.
 * @since 0.3
 * @stable
 */
export interface InputOptions {
  /** The ID of the description rendered by the application. */
  readonly describedBy?: string;
  /** Whether errors are visible, excluding warnings. */
  readonly invalid?: boolean;
  /** Read nonempty values of a single select as numbers. Use finite decimal values. */
  readonly numeric?: boolean;
}

/**
 * Props for one uncontrolled input or single select.
 * @since 0.3
 * @stable
 */
export interface InputProps {
  /**
   * React attaches the control on commit and runs the returned cleanup on detachment.
   * @mutates element
   * @sharing none
   * @complexity O(1) plus the initial write and subscriptions
   * @throws what the node or DOM throws
   */
  readonly ref: (element: Control | null) => void | (() => void);
  readonly required: boolean;
  readonly 'aria-invalid': boolean;
  readonly 'aria-describedby': string | undefined;
}

const toggle = (turn: boolean) => !turn;

function binding(node: AnyFieldNode, numeric: boolean, draw: () => void) {
  let render: (() => void) | undefined;

  const ref: InputProps['ref'] = (element) => {
    if (!element) return;
    const select = 'options' in element ? element : undefined;
    const input = element as HTMLInputElement;
    const read = () => {
      const { type, value } = element;
      if (type === 'checkbox') return input.checked;
      if (type === 'number') return value ? input.valueAsNumber : null;
      return select && numeric && value ? Number(value) : value;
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
    render = () => {
      if (clear === undefined && !select) return;
      clear = undefined;
      const raw = node.raw.get();
      if (select && numeric && typeof raw === 'number') {
        const index = numericChoice(select.options, raw);
        if (select.selectedIndex !== index) select.selectedIndex = index;
      } else if (Number.isNaN(raw)) {
        if (!editing && (element.value || element.validity.badInput)) element.value = '';
      } else {
        editing = false;
        if (read() !== raw || (select ? select.selectedIndex < 0 : element.validity.badInput)) {
          if (element.type === 'checkbox') input.checked = raw === true;
          else element.value = String(raw ?? '');
        }
      }
      // A render can fall between input and its matching change.
      if (choice !== undefined) choice = select!.selectedIndex;
    };
    // A child can attach after the layout effect of the component that owns the hook. First of all, since React is
    // given no cleanup when it throws.
    render();
    const stop = node.raw.subscribe(refresh);
    const enter = (): void => {
      editing = element.validity.badInput;
      choice = select?.selectedIndex;
      node.set((editing ? NaN : read()) as never);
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
    let timer: ReturnType<typeof setTimeout>;
    let pending: Event | null;
    const stopReset = (): void => {
      if (pending) clearTimeout(timer);
    };
    // A real click can drain microtasks before the browser restores the defaults.
    const reset = (event: Event): void => {
      if (event.target === element.form && (!pending || pending.defaultPrevented)) {
        stopReset();
        pending = event;
        timer = setTimeout(() => {
          pending = null;
          if (!event.defaultPrevented && !element.validity.badInput) {
            editing = false;
            choice = undefined;
            clear = false;
            render!();
          }
        });
      }
    };
    const root = element.getRootNode();
    root.addEventListener('reset', reset, true);
    element.addEventListener('input', enter);
    select?.addEventListener('change', change);
    element.addEventListener('blur', leave);
    element.addEventListener('keydown', key);

    return () => {
      render = undefined;
      stop();
      stopReset();
      root.removeEventListener('reset', reset, true);
      element.removeEventListener('input', enter);
      select?.removeEventListener('change', change);
      element.removeEventListener('blur', leave);
      element.removeEventListener('keydown', key);
    };
  };
  return {
    ref,
    write: () => render?.(),
    subscribe: (listener: () => void) => node.required.subscribe(listener),
    required: () => node.required.get(),
  };
}

/**
 * Spread the props on one uncontrolled input or single select. Keep its type fixed. React attaches the control
 * on commit. Text and dates write strings, checkboxes booleans, numbers their value or null. Bad input writes NaN
 * even for dates. Choose a raw type admitting those entries and a schema rejecting NaN. Blur and Enter recheck
 * silent edits before touching. Render options with the hook. A numeric select prefers an exact spelling, then
 * the first numerically equal nonempty choice. Supply HTML bounds separately. Rules supply requiredness.
 * A native form reset, including one after a successful action, restores the node in a later task unless canceled.
 * @mutates node
 * @sharing none
 * @complexity O(n) per numeric selection (n = options), O(1) otherwise, plus DOM operations, decimal conversions,
 * React and node operations
 * @throws what an option getter, the node, DOM or React throws. The browser reports listener errors
 * @since 0.3
 * @stable
 * @example const props = useInput(form.children.email, { describedBy: id, invalid: errors.length > 0 });
 */
export function useInput(
  node: AnyFieldNode,
  { numeric = false, describedBy, invalid = false }: InputOptions = {},
): InputProps {
  const [, draw] = useReducer(toggle, false);
  const control = useMemo(() => binding(node, numeric, draw), [node, numeric]);
  useLayoutEffect(control.write);
  return {
    ref: control.ref,
    required: useSyncExternalStore(control.subscribe, control.required, control.required),
    'aria-invalid': invalid,
    'aria-describedby': describedBy,
  };
}
