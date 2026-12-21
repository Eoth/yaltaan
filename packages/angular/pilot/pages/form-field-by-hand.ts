// `[formField]` written by hand, as `NodeControl` of library.ts connects an input to its node: put in place of the
// directive of Signal Forms in the page of signal-forms.ts (bench/pilot/report.ts), it tells what that directive ships.
// It does for the inputs of the pilot what the directive does for them, and nothing else: no control of a component, no
// class, no bounds, no name, no focus, no control of the classic forms. Its input has a name of its own: Angular's
// compiler gives any binding named `formField` the instructions that serve the directive of Signal Forms.
import { afterRenderEffect, computed, Directive, ElementRef, inject, input } from '@angular/core';
import type { FieldTree } from '@angular/forms/signals';

/** What a date holds for an entry the browser cannot read, half typed: a text that is no date. */
const UNREAD = 'unread';

/**
 * An entry the browser cannot read, which only a date or a number gives, is held as `UNREAD` or `NaN`, which every
 * check refuses, and stays as the user wrote it; so does a number it shows already, which the user may still be typing.
 */
@Directive({
  selector: 'input[pilotBind], select[pilotBind]',
  host: {
    '(input)': 'enter()',
    '(blur)': 'leave()',
    '(keydown.enter)': 'leave()',
    '[required]': 'state().required()',
  },
})
export class PilotBind {
  private readonly element = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;
  readonly pilotBind = input.required<FieldTree<unknown>>();
  protected readonly state = computed(() => this.pilotBind()());

  constructor() {
    afterRenderEffect({
      write: () => {
        const value = this.state().value();
        const { type } = this.element;
        if (type === 'checkbox') {
          this.element.checked = value === true;
        } else if (type === 'date' ? value !== UNREAD : !Number.isNaN(value) && this.element.valueAsNumber !== value) {
          this.element.value = String(value ?? '');
        }
      },
    });
  }

  protected enter(): void {
    const { type, checked, validity, value, valueAsNumber } = this.element;
    const entered = type === 'number' ? (value === '' ? null : valueAsNumber) : value;
    const unread = type === 'number' ? Number.NaN : UNREAD;
    this.state().controlValue.set(type === 'checkbox' ? checked : validity.badInput ? unread : entered);
  }

  protected leave(): void {
    // A date left half typed, or erased since, changes no value: no `input` event tells of it.
    if (this.element.validity.badInput || (this.element.type === 'date' && this.state().value() === UNREAD)) {
      this.enter();
    }
    this.state().markAsTouched();
  }
}
