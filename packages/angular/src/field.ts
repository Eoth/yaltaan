import { afterEveryRender, afterRenderEffect, ChangeDetectorRef, effect, inject, Renderer2 } from '@angular/core';
import type { Issue } from '@yaltaan/core/issue';
import type { FieldNode } from '@yaltaan/form';

import { numericChoice } from './select.ts';

/**
 * What a field's application shows alongside its input.
 * @since 0.3
 * @experimental
 */
export interface BindFieldOptions {
  /**
   * The description ID. Read an Angular signal for each change that should update it after rendering.
   * @supplied
   */
  readonly describedBy: () => string;
  /**
   * Visible errors without warnings. Read Angular signals for changes to the list or its visibility.
   * @supplied
   */
  readonly errors: () => readonly Issue[];
  /** Read nonempty values of a single select as numbers. Use finite decimal values. */
  readonly numeric?: boolean;
}

/**
 * Connects a native control to the field that `node` gives. Call once in the directive's injection context. A checkbox
 * writes a boolean. An empty number writes null. Text, dates and single selects write strings by default. Bad input
 * writes NaN even for a date. Choose a raw type that admits those values and a schema that rejects NaN.
 * Blur and Enter with any modifiers recheck unreadable entries and touch the field. Selects match the exact spelling
 * first, then the first numerically equal option in numeric mode. A replacement field never inherits a partial edit.
 * Read Angular signals for changes to the field, description or errors. After rendering the control shows the value,
 * required state and description, with aria-invalid true for visible errors. Destroying the directive ends the binding.
 * @mutates element
 * @mutates node
 * @sharing none
 * @complexity O(n) per numeric selection (n = options), O(1) otherwise, plus DOM operations, decimal conversions,
 * node operations and supplied functions
 * @throws Error (NG0203) outside an injection context
 * @since 0.3
 * @experimental
 * @example bindField(inject(ElementRef).nativeElement, this.field, { describedBy: this.id, errors: this.errors });
 */
export function bindField(
  element: HTMLInputElement | HTMLSelectElement,
  node: () => FieldNode<unknown, unknown>,
  options: BindFieldOptions,
): void {
  const renderer = inject(Renderer2);
  const view = inject(ChangeDetectorRef);
  const select = 'options' in element;

  const read = (): string | number | boolean | null => {
    const { type, value } = element;
    if (type === 'checkbox') return (element as HTMLInputElement).checked;
    if (type === 'number') return value === '' ? null : (element as HTMLInputElement).valueAsNumber;
    return value && select && options.numeric ? Number(value) : value;
  };
  let active: ReturnType<typeof node>;
  // Undefined when current. A pending write must discard an unreadable edit if its node moved on.
  let clear: boolean | undefined;
  let editing: typeof active | undefined;
  let choice: number | undefined;
  const badInput = () => element.validity.badInput;
  const refresh = (): void => {
    if (clear === undefined) view.markForCheck();
    if (editing === active && !Number.isNaN(active.raw.get())) editing = undefined;
    clear = !editing && badInput();
  };
  const enter = (): void => {
    const field = node();
    editing = badInput() ? field : undefined;
    if (select) choice = element.selectedIndex;
    field.set(editing ? NaN : read());
    // Even when a batch or a listener restored the old value before the render.
    refresh();
  };
  const leave = (): void => {
    const field = node();
    // An old editor can still report bad input between a reset or replacement and the next render.
    if (editing === field ? Number.isNaN(field.raw.get()) : field === active && !clear && badInput()) {
      enter();
    }
    field.touch();
  };
  effect((cleanup) => {
    active = node();
    choice = undefined;
    clear = false;
    if (editing !== active || !Number.isNaN(active.raw.get())) editing = undefined;
    cleanup(active.raw.subscribe(refresh));
    const mark = (): void => {
      element.required = active.required.get();
    };
    cleanup(active.required.subscribe(mark));
    mark();

    cleanup(renderer.listen(element, 'input', enter));
    if (select) {
      cleanup(
        renderer.listen(element, 'change', () => {
          if (element.selectedIndex !== choice) enter();
          choice = undefined;
        }),
      );
    }
    cleanup(renderer.listen(element, 'blur', leave));
    cleanup(
      renderer.listen(element, 'keydown', (event: KeyboardEvent) => {
        if (event.key === 'Enter') leave();
      }),
    );
  });
  afterEveryRender({
    write: () => {
      // Angular may reuse an option at the same index with a different value.
      if (clear === undefined && !select) return;
      clear = undefined;
      const raw = active.raw.get();
      if (select && options.numeric && typeof raw === 'number') {
        const index = numericChoice(element.options, raw);
        if (element.selectedIndex !== index) element.selectedIndex = index;
      } else if (element.type === 'checkbox') {
        (element as HTMLInputElement).checked = raw === true;
      } else if (Number.isNaN(raw)) {
        if (!editing) element.value = '';
      } else if ((select ? element.selectedIndex < 0 : badInput()) || read() !== raw) {
        element.value = String(raw ?? '');
      }
      // A render can fall between input and its matching change.
      if (choice !== undefined) choice = (element as HTMLSelectElement).selectedIndex;
    },
  });
  // A change of description or requiredness must not erase a date edited without an input event.
  afterRenderEffect({
    write: () => {
      element.setAttribute('aria-describedby', options.describedBy());
      element.setAttribute('aria-invalid', String(options.errors().length > 0));
    },
  });
}
