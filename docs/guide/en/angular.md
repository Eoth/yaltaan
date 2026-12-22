# Angular: rules and forms on signals

`import { fromNode, signalsOf, validateRules } from '@yaltaan/angular';`

## The problem

Angular Signal Forms checks one field at a time, and a whole form through a schema. What holds between fields is left to you: a validator that reads several of them, an error to send to each, a `required` written again beside it. Your [rules](rules.md) already say all three, in plain functions a server can run too. The bridge puts them into Signal Forms as they are, and shows a [form](form.md) or any [node](reactive.md) of the library as signals.

```mermaid
flowchart LR
  rules["Your rules"] -->|"validateRules"| fields["Errors and required on the fields"]
  form["A form of the library"] -->|"signalsOf"| states["Its states, as signals"]
  node["A node of a graph"] -->|"fromNode"| signal["One signal"]
```

## What you write

Call `validateRules` in the schema function of `form`, beside the schema that reads the values. Each issue becomes an error whose `kind` is its code, on the field its path names, and the fields a rule requires are marked as required, with the native attribute, without an error of Angular's beside the rule's own. The library writes no message: `format` gives each issue your words, and the code stands for them without it.

```ts angular
import { Component, signal } from '@angular/core';
import { form, FormField, validateStandardSchema } from '@angular/forms/signals';
import { validateRules } from '@yaltaan/angular';
import type { Issue } from '@yaltaan/core/issue';
import { ordered, requiredIf } from '@yaltaan/rules';
import { object, string } from '@yaltaan/schema';

const WORDS: Readonly<Record<string, string>> = {
  'rules.required_if': 'Needed for a French company.',
  'rules.ordered': 'The end comes before the start.',
};

@Component({
  selector: 'app-contract',
  imports: [FormField],
  template: `
    <label for="siren">SIREN</label>
    <input
      id="siren"
      [formField]="contract.siren"
      [attr.aria-invalid]="contract.siren().invalid()"
      aria-describedby="siren-errors"
    />
    <ul id="siren-errors" aria-live="polite">
      @for (error of contract.siren().errors(); track $index) {
        <li>{{ error.message }}</li>
      }
    </ul>
  `,
})
export class Contract {
  readonly model = signal({ country: 'FR', siren: '', from: '2026-01-01', to: '2025-01-01' });
  readonly contract = form(this.model, (path) => {
    validateStandardSchema(path, object({ country: string({ minLength: 2 }), siren: string(), from: string(), to: string() }));
    validateRules(
      path,
      [requiredIf({ reads: [['country']], when: (country) => country === 'FR' }, [['siren']]), ordered(['from'], ['to'])],
      { format: (issue: Issue) => WORDS[issue.code] ?? issue.code },
    );
  });
}
```

The SIREN input is required, marked invalid, and says "Needed for a French company."; the end of the contract holds the other error. Typing a SIREN clears the first, and only the rule that reads the SIREN is checked again: a rule is checked when a value it declares in `reads` changes, not for the rest of the form. A rule that reads elements of a list, one by its index or all of them by `anyElement`, reads that list whole: any change in it, of another element or of a field the rule does not name included, checks the rule again.

## A list

A rule names an element of a list by its key, so that an issue follows the element when the list moves; Signal Forms finds a field by its index. `resolveKey` gives the index of a key in the values the rule read. It is called for each element at fault: build a map of the keys once per list, since a search through the list each time makes the check quadratic.

```ts angular
import { Component, signal } from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { validateRules } from '@yaltaan/angular';
import type { KeySegment, Path } from '@yaltaan/core/path';
import { unique } from '@yaltaan/rules';

interface Product {
  readonly id: number;
  readonly reference: string;
}

/** Where each product of a list is, by its id: built once per list. */
const places = new WeakMap<readonly Product[], ReadonlyMap<unknown, number>>();

function resolveKey({ key }: KeySegment, _parent: Path, values: unknown): number | undefined {
  const { products } = values as { readonly products: readonly Product[] };
  let indexes = places.get(products);
  if (indexes === undefined) {
    indexes = new Map(products.map(({ id }, index) => [id, index]));
    places.set(products, indexes);
  }
  return indexes.get(key);
}

@Component({
  selector: 'app-order',
  imports: [FormField],
  template: `
    @for (product of order.products; track product; let index = $index) {
      <label>
        Reference
        <input [formField]="product.reference" [attr.aria-describedby]="'errors-' + index" />
      </label>
      <ul [id]="'errors-' + index" aria-live="polite">
        @for (error of product.reference().errors(); track $index) {
          <li>{{ error.message }}</li>
        }
      </ul>
    }
  `,
})
export class Order {
  readonly model = signal({
    products: [
      { id: 1, reference: 'A' },
      { id: 2, reference: 'B' },
      { id: 3, reference: 'A' },
    ],
  });
  readonly order = form(this.model, (path) =>
    validateRules(path, [unique(['products'], ['reference'], { identity: ['id'] })], { resolveKey }),
  );
}
```

The first and the third product show `rules.unique`, the second nothing. Without `resolveKey`, the error stops at the list, and no element shows it.

## A form of the library

`signalsOf` turns each state of a node of `@yaltaan/form` into a signal: `raw`, `parsed`, `issues`, `required`, `dirty`, `touched`, `pending`, `submitted`, `disabled`, `hidden`, `readonly`, the `items` of an array, and the `children` of a group in the same way. Writes go through the node, never through its signals.

```ts angular
import { Component } from '@angular/core';
import { signalsOf } from '@yaltaan/angular';
import { createForm, field, group } from '@yaltaan/form';
import { string } from '@yaltaan/schema';

@Component({
  selector: 'app-account',
  template: `
    <label for="email">Email</label>
    <input
      id="email"
      [value]="states.children.email.raw()"
      [attr.aria-invalid]="states.children.email.issues().length > 0"
      aria-describedby="email-errors"
      (input)="email.set($any($event.target).value)"
      (blur)="email.touch()"
    />
    <ul id="email-errors" aria-live="polite">
      @if (states.children.email.touched()) {
        @for (issue of states.children.email.issues(); track $index) {
          <li>{{ issue.code }}</li>
        }
      }
    </ul>
    <button type="button" [disabled]="!states.dirty()" (click)="account.reset()">Undo</button>
  `,
})
export class Account {
  readonly account = createForm(group({ email: field('', { schema: string({ minLength: 3 }) }) }));
  readonly email = this.account.children.email;
  readonly states = signalsOf(this.account);
}
```

Call it once per node, in a constructor or a field initializer: its subscriptions end with the component. For a list, call it on each item in the component of its row, so that a row removed takes its subscriptions with it.

## One node

`fromNode` turns one node of a [graph](reactive.md) into a signal. Both functions take an `injector` when you call them outside an injection context, and stop when it is destroyed.

## Good to know

- **Warnings are not errors.** Signal Forms has no warning: an issue of severity `warning` is left out. Read it with `checkRules`.
- **Hidden and disabled fields are read** by the rules, as Angular holds them; Angular does not show their errors.
- **Only fields a rule targets are marked as required.** A field required below a target is refused all the same, without the mark.
- **Long lists.** Angular filters the errors of the whole form for each field that shows them: hundreds of elements at fault at once cost more than their check.
- **A schema, in a form you destroy yourself**: read [how to pass it](schema.md#in-a-form-engine) without keeping the form in memory.
