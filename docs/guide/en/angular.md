# Angular: rules and forms on signals

`import { bindField, fromNode, signalsOf, validateRules } from '@yaltaan/angular';`

## The problem

Angular Signal Forms checks one field at a time, and a whole form through a schema. What holds between fields is left to you: a validator that reads several of them, an error to send to each, a `required` written again beside it. Your [rules](rules.md) already say all three, in plain functions a server can run too. The bridge puts them into Signal Forms as they are, and shows a [form](form.md) or any [node](reactive.md) of the library as signals.

## Getting started

Use Angular's `required` for one mandatory field. For a schema alone, `validateStandardSchema` already accepts a [schema](schema.md). Use `validateRules` to share checks across fields with your server.

The package is not published yet: [try it from the repository](README.md#try-it-before-the-first-release).

Use an application with `@angular/core` and `@angular/forms` at the same 22.x version, starting at 22.2.0. Save the first block as `contract.ts`. Add `Contract` to the parent component's `imports` and put `<app-contract />` in its template.

Choose the entry point that matches your data. Signal Forms takes [rules](rules.md) directly through the bridge. A [Yaltaan form](form.md) exposes its states through `signalsOf`.

```mermaid
flowchart LR
  rules["Your rules"] -->|"validateRules"| fields["Errors and required on the fields"]
  form["A form of the library"] -->|"signalsOf"| states["Its states, as signals"]
  form <-->|"bindField"| control["A native input or single select"]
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
import { Component, computed, DestroyRef, Directive, ElementRef, inject, Injector } from '@angular/core';
import {
  bindField, fromNode, signalsOf, type BindFieldOptions, type FromNodeOptions, type NodeSignals,
} from '@yaltaan/angular';
import { createForm, field, group } from '@yaltaan/form';
import { string } from '@yaltaan/schema';

@Directive({ selector: 'input[accountEmail]' })
class EmailControl {
  constructor() {
    const account = inject(Account);
    const input = inject<ElementRef<HTMLInputElement>>(ElementRef);
    const options: BindFieldOptions = { describedBy: () => 'email-errors', errors: account.errors };
    bindField(input.nativeElement, () => account.email, options);
  }
}

@Component({
  selector: 'app-account',
  imports: [EmailControl],
  template: `
    <label for="email">Email</label>
    <input id="email" accountEmail />
    @if (states.pending()) { Checking… }
    <ul id="email-errors" aria-live="polite">
      @for (issue of errors(); track $index) {
        <li>{{ issue.code }}</li>
      }
    </ul>
    <button type="button" [disabled]="!changed()" (click)="account.reset()">Undo</button>
  `,
})
export class Account {
  private readonly page = new AbortController();
  readonly account = createForm(
    group({
      email: field('', {
        schema: string({ minLength: 3 }),
        validate: async (email, run) => {
          const signal = AbortSignal.any([run.signal, this.page.signal]);
          await new Promise((resolve) => setTimeout(resolve, 300));
          signal.throwIfAborted();
          const response = await fetch('/check-email', { method: 'POST', body: email, signal });
          return response.status === 409 ? [{ code: 'app.taken', path: [] }] : [];
        },
      }),
    }),
  );
  readonly email = this.account.children.email;
  readonly states: NodeSignals<typeof this.email> = signalsOf(this.email);
  readonly errors = computed(() =>
    this.states.touched() ? this.states.issues().filter(issue => issue.severity !== 'warning') : [],
  );
  private readonly options: FromNodeOptions = { injector: inject(Injector) };
  readonly changed = fromNode(this.account.dirty, this.options);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.page.abort());
  }
}
```

Call `signalsOf` once per node, in a constructor or a field initializer: its subscriptions end with the component. For a list, call it on each item in the component of its row, so that a row removed takes its subscriptions with it.

### Connecting the input

Call `bindField` once in your directive's constructor. Pass the native element, a function returning its field and the options. In a reusable directive, pass the field's input signal as the second argument. Subscriptions follow that signal and end with the directive. Keep one control type per element.

After a reset button or `form.reset()`, the browser first restores the controls’ defaults. In a later task, each bound control displays its current field value again. To restore the initial values as well, call `account.reset()` from the form’s `reset` handler. Unbound controls keep the browser’s defaults.

The binding follows the form the control belongs to when the reset starts, even after a change of the `form` attribute within the same document or shadow root. Do not move a control to another form from a `reset` handler. A reset preserves the field value and its `touched` state. The browser clears an unfinished number or date. A field that already held `NaN` keeps it. Cancel the event with `preventDefault()` to keep the edit. If you move a control to another root, mount the binding there again.

Angular tracks the signals read by `describedBy` and `errors`. Use a signal for each change that should update the attributes, including whether to show errors. Reading `email.issues.get()` alone does not notify Angular. Read `states.issues()` as in the example.

The binding reads `required` from the rules. Standard Schema exposes no portable input constraints through the field. Set bounds such as `min` or `maxlength` yourself. Supply the ID of your description and the errors you show, excluding warnings. The binding sets `aria-describedby` and sets `aria-invalid` to true when this list has entries. You choose the markup and the moment to show errors.

| Control | Raw value |
|---|---|
| Text or date | A string, empty when cleared |
| Checkbox | A boolean |
| Number | A number, or `null` when cleared. Typing `1.0` keeps the zero for the next digit. |
| Single select | A string. With `numeric: true`, use finite decimal options. The empty option stays `''`. Include any draft choice in your options. |

A single select accepts `change` alone. When the browser sends `input` followed by `change`, the binding writes once, even if a listener restores the previous value. After each render the select follows the field, even when Angular reuses options. For a numeric value it looks for the exact spelling first, then the first numerically equal nonempty option. For example, `5.5` selects `5.50` if there is no `5.5`. Without a match nothing is selected.

A partial number or date can set the browser's `badInput` flag. The field receives `NaN` and the input keeps the edit. Allow `number` in the raw type even for dates and reject `NaN` in your schema. A date can then have both a schema error and an ordering error. Blur and Enter, with or without modifiers, recheck silent edits and call `touch()`. A reset from `NaN` to an empty value clears the editor. If the field reports an empty value and then `NaN` before the next render, the editor stays blank and the field remains invalid. Switching to another field holding `NaN` clears the old edit and leaves the new field invalid. If the new field receives a partial edit before the next render, it keeps that edit. If you replace the field, enter a partial number or date and call `reset()` then `set(NaN)` before the replacement first renders, the edit stays visible because the binding has yet to observe the reset. A write that leaves the raw value unchanged cannot clear an edit the browser has yet to report. A direct call to `submit()` cannot see an edit the browser has yet to report. Use this binding in the browser with native controls. Handle multiple selections separately.

## One node

The Undo button needs just one [node](reactive.md). `fromNode` subscribes to `account.dirty` and exposes it as `changed()`. Type a letter, leave the input and click Undo. The error appears on blur and disappears on reset.

If Angular reports `NG0203`, move the call into a field initializer or constructor. Outside an injection context, pass a live `injector` captured there. This option applies to `fromNode` and `signalsOf`. Both unsubscribe when the injector is destroyed.

If the node overloads `get`, the signal gives `unknown`. Wrap the zero-argument call in a single signature to retain its type.

## Stop checks on page close

Register the cleanup once on the component that creates the form. In `Account`, the page checks the email after a pause. The endpoint returns 409 for an address already taken. A new address or a closed page cancels the request. Destroying a row only ends its subscriptions.

## Good to know

- **Warnings are not errors.** Signal Forms has no warning: an issue of severity `warning` is left out. Read it with `checkRules`. If a rule returns more than 1,000,000 issues, Angular raises a `RangeError` when it runs the check. Otherwise it takes the first 1,000 errors per rule and signals any overflow with `rules.too_many_issues`.
- **Hidden and disabled fields are read** by the rules, as Angular holds them; Angular does not show their errors.
- **Only fields a rule targets are marked as required.** A field required below a target is refused all the same, without the mark.
- **Long lists.** Errors that reach their declared fields cost a lookup per field. For errors left on the tree, Angular filters the list of those errors for every field. Keep the elements that a change does not touch, `{ ...row, qty }` in the place of one: Angular holds in memory the fields of each element that a write replaces.
- **Which error comes first.** Angular lists the errors of a field in the order the schema function adds its validators, those of `validateRules` among them, then the errors that a rule places on a parent. If you show only the first, call `required` before `validateRules`.
- **A schema, in a form you destroy yourself**: read [how to pass it](schema.md#in-a-form-engine) without keeping the form in memory.

## What it does not do

The bridge does not validate your HTML bounds, create missing fields or collect warnings. An unresolved item key leaves its error on the list. A signal stops receiving node notifications at destruction. Do not rely on it as a frozen copy, since a pending read can still compute from the current node.

The lazy properties of `signalsOf` cannot be replaced. The rule declarations and binding options are read at setup. Use signals inside the callbacks for values that change. To switch between text and numeric choices, recreate the binding.

Call `validateRules` inside the schema function passed to `form`. If a message lands on a parent, check that the model has a value at the target path. Angular creates no field for `undefined`. Start a text field with `''`. The bridge provides no controls or templates and does not connect to Reactive Forms.

[Angular reference](../../reference/angular.md)
