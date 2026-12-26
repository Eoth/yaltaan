import * as ng from '@angular/core';
import type { Issue } from '@yaltaan/core/issue';
import type { AnyFieldNode } from '@yaltaan/form';

import { numericChoice } from './select.ts';

const NO_ARGS: [] = [];

/**
 * What a field's application shows alongside its input.
 * @since 0.3
 * @stable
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
 * A native form reset restores the current node value in a later task unless canceled.
 * @mutates element
 * @mutates node
 * @sharing none
 * @complexity O(n) per numeric selection (n = options), O(1) otherwise, plus DOM operations, decimal conversions,
 * node operations and supplied functions
 * @throws Error (NG0203) outside an injection context, or what an option getter throws. Angular handles errors
 *   from effects and listeners
 * @since 0.3
 * @stable
 * @example bindField(inject(ElementRef).nativeElement, this.field, { describedBy: this.id, errors: this.errors });
 */
export function bindField(
  element: HTMLInputElement | HTMLSelectElement,
  node: () => AnyFieldNode,
  options: BindFieldOptions,
): void {
  const renderer = ng.inject(ng.Renderer2);
  const view = ng.inject(ng.ChangeDetectorRef);
  const { numeric, describedBy, errors } = options;
  const select = 'options' in element;

  const read = (): string | number | boolean | null => {
    const { type, value } = element;
    if (type === 'checkbox') return (element as HTMLInputElement).checked;
    if (type === 'number') return value ? (element as HTMLInputElement).valueAsNumber : null;
    return select && numeric && value ? Number(value) : value;
  };
  let active: ReturnType<typeof node>;
  // Null when current. A pending write must discard an unreadable edit if its node moved on.
  let clear: boolean | null;
  let editing: typeof active | null;
  let choice: number | null;
  const badInput = () => element.validity.badInput;
  const refresh = (): void => {
    if (clear === null) view.markForCheck();
    if (editing === active && !Number.isNaN(active.raw.get())) editing = null;
    clear = !editing && badInput();
  };
  const write = (field: typeof active): void => {
    editing = badInput() ? field : null;
    if (select) choice = element.selectedIndex;
    field.set((editing ? NaN : read()) as never);
    // Even when a batch or a listener restored the old value before the render.
    refresh();
  };
  const leave = (): void => {
    const field = node();
    // An old editor can still report bad input between a reset or replacement and the next render.
    if (editing === field ? Number.isNaN(field.raw.get()) : field === active && !clear && badInput()) {
      write(field);
    }
    field.touch();
  };
  ng.effect((cleanup) => {
    active = node();
    choice = null;
    clear = false;
    if (editing !== active || !Number.isNaN(active.raw.get())) editing = null;
    cleanup(active.raw.subscribe(refresh));
    const mark = (): void => {
      element.required = active.required.get();
    };
    cleanup(active.required.subscribe(mark));
    mark();

    cleanup(renderer.listen(element, 'input', () => write(node())));
    if (select) {
      cleanup(
        renderer.listen(element, 'change', () => {
          if (element.selectedIndex !== choice) write(node());
          choice = null;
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
  const render = (): void => {
    // Angular may reuse an option at the same index with a different value.
    if (clear === null && !select) return;
    clear = null;
    const raw = active.raw.get();
    if (select && numeric && typeof raw === 'number') {
      const index = numericChoice(element.options, raw);
      if (element.selectedIndex !== index) element.selectedIndex = index;
    } else if (raw !== raw) {
      if (!editing && (element.value || badInput())) element.value = '';
    } else if ((select ? element.selectedIndex < 0 : badInput()) || read() !== raw) {
      if (element.type === 'checkbox') (element as HTMLInputElement).checked = raw === true;
      else element.value = String(raw ?? '');
    }
    // A render can fall between input and its matching change.
    if (choice !== null) choice = (element as HTMLSelectElement).selectedIndex;
  };
  ng.afterEveryRender({ write: render });
  // Angular runs after-render callbacks outside its zone.
  ng.afterRenderEffect((cleanup) => {
    let timer: ReturnType<typeof setTimeout>;
    let pending: Event | null;
    const stopReset = (): void => {
      if (pending) clearTimeout(timer);
    };
    // A real click can drain microtasks before the browser restores the defaults.
    cleanup(
      renderer.listen(
        element.getRootNode(),
        'reset',
        (event: Event): void => {
          if (event.target === element.form && (!pending || pending.defaultPrevented)) {
            stopReset();
            pending = event;
            timer = setTimeout(() => {
              pending = null;
              if (!event.defaultPrevented && !badInput()) {
                editing = choice = null;
                clear = false;
                render();
              }
            });
          }
        },
        { capture: true },
      ),
    );
    cleanup(stopReset);
  });
  // A change of description or requiredness must not erase a date edited without an input event.
  ng.afterRenderEffect(() => {
    element.setAttribute('aria-describedby', Reflect.apply(describedBy, options, NO_ARGS));
    element.setAttribute('aria-invalid', String(Reflect.apply(errors, options, NO_ARGS).length > 0));
  });
}
