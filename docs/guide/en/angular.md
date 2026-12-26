# Angular: rules and forms on signals

`import { fromNode, signalsOf, validateRules } from '@yaltaan/angular';`

## The problem

Angular Signal Forms checks one field at a time, and a whole form through a schema. What holds between fields is left to you: a validator that reads several of them, an error to send to each, a `required` written again beside it. Your [rules](rules.md) already say all three, in plain functions a server can run too. The bridge puts them into Signal Forms as they are, and shows a [form](form.md) or any [node](reactive.md) of the library as signals.

## Getting started

Use Angular's `required` for one mandatory field. For a schema alone, `validateStandardSchema` already accepts a [schema](schema.md). Use `validateRules` to share checks across fields with your server.

The package is not published yet: [try it from the repository](README.md#try-it-before-the-first-release).

Use an application with `@angular/core` and `@angular/forms` 22.x. Save the first block as `contract.ts`. Add `Contract` to the parent component's `imports` and put `<app-contract />` in its template.

Choose the entry point that matches your data. Signal Forms takes [rules](rules.md) directly through the bridge. A [Yaltaan form](form.md) exposes its states through `signalsOf`.

```mermaid
flowchart LR
  rules["Your rules"] -->|"validateRules"| fields["Errors and required on the fields"]
  form["A form of the library"] -->|"signalsOf"| states["Its states, as signals"]
  node["A node of a graph"] -->|"fromNode"| signal["One signal"]
```

## What you write

Pass the rules to `validateRules` inside `form`. Each error reaches the field named by its path. Its `kind` is the issue code. Supply `format` to turn that code into a message. The bridge also sets the native `required` attribute without adding a second error.

```ts angular
import { Component, signal } from '@angular/core';
import { form, FormField, validateStandardSchema } from '@angular/forms/signals';
import { validateRules, type ValidateRulesOptions } from '@yaltaan/angular';
import { ordered, requiredIf } from '@yaltaan/rules';
import { object, string } from '@yaltaan/schema';

const WORDS: Readonly<Record<string, string>> = {
  'rules.required_if': 'Needed for a French company.',
  'rules.ordered': 'The end comes before the start.',
};

const messages: ValidateRulesOptions = { format: issue => WORDS[issue.code] ?? issue.code };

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
    const fields = { country: string({ minLength: 2 }), siren: string(), from: string(), to: string() };
    validateStandardSchema(path, object(fields));
    validateRules(
      path,
      [
        requiredIf({ reads: [['country']], when: (country) => country === 'FR' }, [['siren']]),
        ordered(['from'], ['to']),
      ],
      messages,
    );
  });
}
```

The SIREN field initially shows “Needed for a French company.” The end date also has an error. Typing a SIREN clears the first error. Only the rule that reads the SIREN runs again. For a list, a rule that reads an index or `anyElement` runs again on any change to the list.

## A list

A rule names an element of a list by the key that `identity` finds in it, so that an issue follows the element when the list moves, and by its index in the values it read, which is how Signal Forms finds a field.

```ts angular
import { Component, signal } from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { validateRules } from '@yaltaan/angular';
import { unique } from '@yaltaan/rules';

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
    validateRules(path, [unique(['products'], ['reference'], { identity: ['id'] })]),
  );
}
```

The first and the third product show `rules.unique`, the second nothing.

A [rule of your own](rules.md#a-rule-of-your-own) names an element in the same way, `{ key, index }`. Where one gives a `{ key }` alone, the error stops at the list, unless `resolveKey` gives the index of that key: build a map of the keys once per list, since a search through the list for each error makes the check quadratic.

## A form of the library

`signalsOf` turns each state of a node of `@yaltaan/form` into a signal: `raw`, `parsed`, `issues`, `required`, `dirty`, `touched`, `pending`, `submitted`, `disabled`, `hidden`, `readonly`, the `items` of an array, and the `children` of a group in the same way. Writes go through the node, never through its signals.

```ts angular
import { Component, inject, Injector } from '@angular/core';
import { fromNode, signalsOf, type FromNodeOptions, type NodeSignals } from '@yaltaan/angular';
import { createForm, field, group } from '@yaltaan/form';
import { string } from '@yaltaan/schema';

@Component({
  selector: 'app-account',
  template: `
    <label for="email">Email</label>
    <input
      id="email"
      [value]="states.raw()"
      [attr.aria-invalid]="states.touched() && states.issues().length > 0"
      aria-describedby="email-errors"
      (input)="email.set($any($event.target).value)"
      (blur)="email.touch()"
    />
    <ul id="email-errors" aria-live="polite">
      @if (states.touched()) {
        @for (issue of states.issues(); track $index) {
          <li>{{ issue.code }}</li>
        }
      }
    </ul>
    <button type="button" [disabled]="!changed()" (click)="account.reset()">Undo</button>
  `,
})
export class Account {
  readonly account = createForm(group({ email: field('', { schema: string({ minLength: 3 }) }) }));
  readonly email = this.account.children.email;
  readonly states: NodeSignals<typeof this.email> = signalsOf(this.email);
  private readonly options: FromNodeOptions = { injector: inject(Injector) };
  readonly changed = fromNode(this.account.dirty, this.options);
}
```

Call it once per node, in a constructor or a field initializer: its subscriptions end with the component. For a list, call it on each item in the component of its row, so that a row removed takes its subscriptions with it.

## One node

The Undo button needs just one [node](reactive.md). `fromNode` subscribes to `account.dirty` and exposes it as `changed()`. Type a letter, leave the input and click Undo. The error appears on blur and disappears on reset.

If Angular reports `NG0203`, move the call into a field initializer or constructor. Outside an injection context, pass a live `injector` captured there. Both functions unsubscribe when the injector is destroyed.

## Good to know

- **Warnings are not errors.** Signal Forms has no warning: an issue of severity `warning` is left out. Read it with `checkRules`.
- **Hidden and disabled fields are read** by the rules, as Angular holds them; Angular does not show their errors.
- **Only fields a rule targets are marked as required.** A field required below a target is refused all the same, without the mark.
- **Long lists.** Each error stands on its field, so that a keystroke costs what the list has of rows, whatever their errors. Keep the elements that a change does not touch, `{ ...row, qty }` in the place of one: Angular holds in memory the fields of each element that a write replaces.
- **Which error comes first.** Angular lists the errors of a field in the order the schema function adds its validators, those of `validateRules` among them, then the errors that a rule places on a parent. If you show only the first, call `required` before `validateRules`.
- **A schema, in a form you destroy yourself**: read [how to pass it](schema.md#in-a-form-engine) without keeping the form in memory.

## Limits

Call `validateRules` inside the schema function passed to `form`. If a message lands on a parent, check that the model has a value at the target path. Angular creates no field for `undefined`. Start a text field with `''`. The bridge provides no controls or templates and does not connect to Reactive Forms.

[Angular reference](../../reference/angular.md)
