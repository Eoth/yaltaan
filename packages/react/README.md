# @yaltaan/react

Read a form field or a reactive node in a React 19 component. Both hooks use `useSyncExternalStore`. Pass the form directly. No context provider or markup is required.

**Stable.** [ADR 0102](https://github.com/Eoth/yaltaan/blob/v1.0.1/docs/adr/0102-supplier-form-verdict.md) compares the supplier form across React and Angular.

```ts react
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { createForm, field, group } from '@yaltaan/form';
import { useField, useNode } from '@yaltaan/react';

const form = createForm(group({ email: field('') }));
function Status() {
  const empty = useField(form, ['email'], (text) => text.trim() === '');
  const pending = useNode(form.children.email.pending);
  return pending ? 'Checking' : empty ? 'Enter an email' : 'Entered';
}

renderToString(createElement(Status)); // → 'Enter an email'
form.children.email.set('ada@example.org');
renderToString(createElement(Status)); // → 'Entered'
```

A selector reads the raw value with `useField`, or the node's value with `useNode`. React compares the result by `Object.is`. Give each server request its own form and start the client with the same data. The hooks run in client components, including their initial server render.

For a native input or single select, import `useInput` from `@yaltaan/react/input` and spread the returned props on the uncontrolled element. The hook sets the initial value on the client and touches the field on blur or Enter. An unreadable date or number writes `NaN`, so use a schema that rejects it. [ADR 0119](https://github.com/Eoth/yaltaan/blob/v1.0.1/docs/adr/0119-react-input-binding.md) describes the event rules. The [expense page](https://github.com/Eoth/yaltaan/blob/v1.0.1/examples/second-pilot/library.ts) binds its inputs and hides a receipt with its field.

React 19 is the only runtime peer. TypeScript builds use the optional `@types/react` peer. The package imports types from Yaltaan's core and form, including the rules and schema types the form reads. ESM only, with `sideEffects: false`.

[Reference](https://github.com/Eoth/yaltaan/blob/v1.0.1/docs/reference/react.md) · [Decision and measurements](https://github.com/Eoth/yaltaan/blob/v1.0.1/docs/adr/0099-react-bridge.md)
