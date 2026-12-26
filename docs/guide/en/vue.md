# Reading a form in Vue

Call `nodeRef` once per [reactive node](reactive.md) in `setup()`. The ref follows that node until unmount. If a parent replaces the form, give the component a new key so that Vue runs setup again. Vue 3.5.44 or a later 3.x release is required.

## Show a field and its state

This example also needs `@yaltaan/form` and its dependencies. Use the [field](form.md) to edit the value. Treat its raw value and its states as read-only. Vue unwraps top-level refs in a template. A render function reads `.value`.

```ts vue
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createForm, field } from '@yaltaan/form';
import { nodeRef } from '@yaltaan/vue';

const name = createForm(field('Ada'));
const Status = {
  setup() {
    const text = nodeRef(name.raw);
    const dirty = nodeRef(name.dirty);
    return () => h('b', text.value + (dirty.value ? '*' : ''));
  },
};

await renderToString(createSSRApp(Status)); // → '<b>Ada</b>'
name.set('Grace');
await renderToString(createSSRApp(Status)); // → '<b>Grace*</b>'
```

Server setup does not subscribe. A write to a source still changes it. Create a form per request. For hydration, call `createSSRApp` again on the client with the same initial values. Reusing the server application keeps its server context and prevents subscriptions. On the client, a component that reads several changed refs can update once for all of them. A synchronous effect can run for each notification.

## Write through a source

Outside a component, create an effect scope and stop it when done. Calling `nodeRef` without an active scope throws a `TypeError`. Each assignment to `.value` calls the source's `set`, even for the same value. For a node without a setter, Vue’s `isReadonly` returns `true`, as for a read-only `computed`. For an overloaded `get`, the value type falls back to `unknown`.

Keep cleanup callbacks from throwing. If an earlier cleanup throws, Vue skips the unsubscribe callback. The node can then keep notifying readers in other scopes even after `stop()`.

```ts vue
import { effectScope, reactive, watchSyncEffect } from 'vue';
import { createGraph } from '@yaltaan/core/reactive';
import { nodeRef } from '@yaltaan/vue';

const graph = createGraph();
const amount = graph.source(1);
const scope = effectScope();
const seen: number[] = [];
scope.run(() => {
  const quantity = nodeRef(reactive(amount));
  watchSyncEffect(() => seen.push(quantity.value));
  graph.batch(() => {
    amount.set(2);
    quantity.value; // → 2
    quantity.value = 3;
  });
  seen; // → [1, 3]
});
scope.stop();
amount.set(4);
seen; // → [1, 3]
```

With `reactive` or `shallowReactive`, the ref uses the underlying node so Vue cannot track the graph's internal writes. On a custom node, leave `__v_raw` to Vue. Vue uses it to find the original object. A direct read calls `get()` even inside a batch. It gives the same object or throws the same error. Replace an object to signal a change to the graph.

Wait until the batch ends before first reading a `computed` or starting an effect. If a batch changes 0 to 1 and back to 0, the graph sends no notification. A computation or effect that read 1 in the meantime can keep that intermediate value.

## What it does not do

A ref follows one node. It does not switch when you replace the variable holding the node or turn nested objects into reactive proxies. Use a Vue ref directly for state that only Vue needs.

A ref does not validate form input or turn a field's raw value into an editor. Write through the field so its rules run. If you bind an input yourself, handle the form’s `reset` event too. After disposal a direct read still reaches the node, but a view cannot rely on further notifications. A paused scope keeps its subscription until you stop it.
