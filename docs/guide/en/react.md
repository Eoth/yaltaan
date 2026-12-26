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

Keep paths immutable. Reusing the same path saves a walk when React commits a render. An inline path like `[0]` also keeps the subscriptions to unchanged nodes. Changing the path, form or selector updates the view immediately.

Looking up a key scans the list. To display every row, read `useNode(rows.items)` once in the parent and pass each item to a row component with `key={item.key}`. Inside the row read `useField(item, [])` or a path relative to that item. React ends each subscription on unmount.

## Stop checks on page close

Create a form and an `AbortController` together outside render. In each [validator](form.md), combine its signal with the controller’s signal. Call `controller.abort()` when you finally unmount the root. Strict Mode can unsubscribe and subscribe again while the page is still open. Keep the controller alive across those subscriptions.

If a component manages the form in an effect, create a fresh controller and form inside each setup. Return `() => controller.abort()` from that setup. Strict Mode runs setup, cleanup and setup again in development. A controller stored once in a ref would give the second form an already aborted signal.

## Render on the server

Both hooks use the same read for `getServerSnapshot` and `getSnapshot`. Create one form per request. Recreate it in the browser with the same initial values, item order and visible states. Wait for hydration before writing. In a Server Components application, call the hooks from a client component. These hooks and the form are experimental.
