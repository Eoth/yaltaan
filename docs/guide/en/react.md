# Reading a form in React

The [supplier example](../../../examples/pilot-react/README.md) shows the same form built with these hooks and with TanStack Form. Both use the same schema and rules. [ADR 0102](../../adr/0102-supplier-form-verdict.md) compares the two implementations.

Pass a [form](form.md) directly to a React 19 component. `useField(form, path)` reads the raw value at a node, including an empty field or a disabled one. An empty path reads the node itself as a raw value. A path stops at a field even when that field holds an object. Use a selector to read part of the object.

## Choose what changes the view

This heading cares about the first letter. Changing the rest of the name leaves the heading alone. `useNode` also reads any [reactive value](reactive.md), including a form state such as `pending`, `issues` or `dirty`.

```ts react
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { createForm, field, group } from '@yaltaan/form';
import { useField, useNode } from '@yaltaan/react';

const form = createForm(group({ name: field('Ada') }));
function Heading() {
  const initial = useField(form, ['name'], (name) => name[0] ?? '?');
  const pending = useNode(form.children.name.pending);
  return createElement('h2', null, pending ? '…' : initial);
}

renderToString(createElement(Heading)); // → '<h2>A</h2>'
```

A selector must be pure. React compares its results with `Object.is`. Prefer a primitive or an existing reference. Returning a fresh object on every changed input requests another render. A parent can still render its children. Write from event handlers, for example with `form.children.name.set(value)`.

## Follow a row or a position

```ts react
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { array, createForm, field } from '@yaltaan/form';
import { useField } from '@yaltaan/react';

const rows = createForm(array(field(''), { initial: ['Ada', 'Emmy'] }));
const ada = rows.items.get()[0]!;
const position = [0] as const;
const identity = [{ key: ada.key }] as const;
function Names() {
  const first = useField(rows, position);
  const chosen = useField(rows, identity);
  return [first, chosen].join(' / ');
}

rows.move(ada, 1);
renderToString(createElement(Names)); // → 'Emmy / Ada'
rows.remove(ada);
renderToString(createElement(Names)); // → 'Emmy / '
```

An index follows a position. A key is the number the form gave the item, independent of any business identifier. A missing step gives `undefined`, including to the selector. If a path reaches a group in one branch of a union and a field in another, only the group can have a child. The type of the child's value includes `undefined`.

Keep paths immutable. Reusing the same path saves a walk when React commits a render. An inline path like `[0]` also keeps the subscriptions to unchanged nodes. A change of path, form or selector takes effect when React commits the render.

Looking up a key scans the list. To display every row, read `useNode(rows.items)` once in the parent and pass each item to a row component with `key={item.key}`. Inside the row read `useField(item, [])` or a path relative to that item. React ends each subscription on unmount.

## Stop checks on page close

Create a form and an `AbortController` together outside render. In each [validator](form.md), combine its signal with the controller’s signal. Call `controller.abort()` when you finally unmount the root. Strict Mode can unsubscribe and subscribe again while the page is still open. Keep the controller alive across those subscriptions.

If a component manages the form in an effect, create a fresh controller and form inside each setup. Return `() => controller.abort()` from that setup. Strict Mode runs setup, cleanup and setup again in development. A controller stored once in a ref would give the second form an already aborted signal.

## Render on the server

`useField` and `useNode` use the same read for `getServerSnapshot` and `getSnapshot`. Create one form per request. Recreate it in the browser with the same initial values, item order and visible states. Wait for hydration before writing. In a Server Components application, call the hooks from a client component.

## Bind a native input

Import `useInput` separately. Spread the props on one uncontrolled input or single select. Let the hook own its ref and value. Keep its type fixed. The browser receives the initial value when React attaches the control, even if a child inside `Suspense` appears later. The server example checks the accessibility attributes. It leaves the input value to the client.

```ts react
import { createElement as h, useId } from 'react';
import { renderToString } from 'react-dom/server';
import { createForm, field } from '@yaltaan/form';
import { number } from '@yaltaan/schema';
import { useNode } from '@yaltaan/react';
import { useInput, type InputOptions, type InputProps } from '@yaltaan/react/input';

const price = createForm(field<number | null, number>(null, { schema: number() }));
function Price() {
  const id = useId();
  const issues = useNode(price.issues);
  const touched = useNode(price.touched);
  const error = touched && issues.some((issue) => issue.severity !== 'warning');
  const options: InputOptions = { describedBy: id, invalid: error };
  const props: InputProps = useInput(price, options);
  return h(
    'label',
    null,
    'Price',
    h('input', { ...props, type: 'number', step: 'any' }),
    h('span', { id }, error ? 'Enter a number' : ''),
  );
}

renderToString(h(Price)).includes('aria-invalid="false"'); // → true
price.set(NaN);
price.touch();
renderToString(h(Price)).includes('aria-invalid="true"'); // → true
```

A reset button, `form.reset()` or a successful React form action restores the browser’s defaults on uncontrolled inputs. In a later task, the hook puts the current field value back on screen. To clear a saved entry, call `price.reset()` in the action after saving. Unbound inputs keep the browser’s defaults.

The binding follows the form the control belongs to when the reset starts, even after a change of the `form` attribute within the same document or shadow root. Do not move a control to another form from a `reset` handler. A reset preserves the field value and its `touched` state. The browser clears an unfinished number or date. A field that already held `NaN` keeps it. Cancel the event with `preventDefault()` to keep the edit. If you move a control to another root, mount the binding there again.

The field supplies `required` from rules. Set other constraints such as `maxLength` or `step` explicitly. Pass the ID of your messages as `describedBy` and set `invalid` when you show errors. Read `useNode(field.hidden)` to decide whether to render the label and control together, as on the [expense page](../../../examples/second-pilot/library.ts). Always call the hook before a conditional return.

A checkbox writes a boolean. Text, dates and single selects write strings. A number writes a number or `null` when empty. An unreadable date or number writes `NaN`. Allow those values in the raw type and reject `NaN` in the schema. The browser keeps an unfinished edit such as `1.0` on the way to `1.05`. Blur and Enter, including modified Enter, check silent edits before touching the field. A direct submission without either event cannot detect a silent edit. A reset that changes the raw value or a replacement field takes precedence over the old edit. If the field reports an empty value and then `NaN` before the next render, the editor stays blank and the field remains invalid.

A single select accepts `change` alone. When the browser sends `input` followed by `change`, the binding writes once, even if a listener restores the previous value.

For a numeric select, pass `{ numeric: true }` and use finite decimal options. An empty option still writes `''`. Render the options with the hook. It selects the exact spelling first, then the first numerically equal nonempty option. An absent value leaves no selection. Include extra draft choices yourself. The [supplier page](../../../examples/pilot-react/library/controls.ts) also shows how to handle a group of checkboxes.

## What it does not do

These client hooks do not fetch a server snapshot, compare objects by their contents or stop a parent from rendering its children. Give `useNode` a stable snapshot until the node changes. For an overloaded `get`, the result is `unknown`. Expose the zero-argument call alone to keep its type.

`useInput` does not control the element through React’s `value` prop. Do not combine it with a controlled value or replace its ref. Use separate handlers for a multiple select or a checkbox group. The binding checks the browser's validity flag on blur and Enter. A direct submission can miss a silent edit.
