# @yaltaan/angular

Use `validateRules` with Angular Signal Forms to put each error on the deepest field that exists along its path. Use `fromNode` for one reactive value or `signalsOf` for the states of a Yaltaan form. In your directive, [`bindField`](https://github.com/Eoth/yaltaan/blob/v1.0.1/docs/adr/0116-angular-field-binding.md) connects a native input or single select to a Yaltaan field. You choose the markup and when to show errors.

**Stable.** Read the guide in [English](https://github.com/Eoth/yaltaan/blob/v1.0.1/docs/guide/en/angular.md) or [French](https://github.com/Eoth/yaltaan/blob/v1.0.1/docs/guide/fr/angular.md). Use matching 22.x versions from 22.2.0 of `@angular/core` and `@angular/forms`.

```ts angular
import { Component, signal } from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { validateRules } from '@yaltaan/angular';
import { allOrNone, requiredIf } from '@yaltaan/rules';

@Component({
  selector: 'app-supplier',
  imports: [FormField],
  template: `
    <label for="siren">SIREN</label>
    <input
      id="siren"
      [formField]="supplier.siren"
      [attr.aria-invalid]="supplier.siren().invalid()"
      aria-describedby="siren-errors"
    />
    <ul id="siren-errors" aria-live="polite">
      @for (error of supplier.siren().errors(); track $index) {
        <li>{{ error.message }}</li>
      }
    </ul>
  `,
})
export class Supplier {
  readonly model = signal({ country: 'FR', siren: '', contract: { number: 'C-1', signedOn: '' } });
  readonly supplier = form(this.model, (path) =>
    validateRules(path, [
      requiredIf({ reads: [['country']], when: (country) => country === 'FR' }, [['siren']]),
      allOrNone([
        ['contract', 'number'],
        ['contract', 'signedOn'],
      ]),
    ]),
  );
}
```

The SIREN input is required and shows `rules.required_if`. Typing a SIREN clears this error. The model also has a `rules.all_or_none` error on `contract.signedOn`. Pass `format` to choose the messages.

- [Reference](https://github.com/Eoth/yaltaan/blob/v1.0.1/docs/reference/angular.md).
- Why it is built this way: [the bridge, and Angular installed to build and test it](https://github.com/Eoth/yaltaan/blob/v1.0.1/docs/adr/0048-angular-bridge.md).

Peer dependencies: `@angular/core` and `@angular/forms` ^22.2.0. No other third-party runtime dependency: `@yaltaan/core`, `@yaltaan/rules`, `@yaltaan/form`, and the types of `@yaltaan/schema`. ESM only, `"sideEffects": false`.
