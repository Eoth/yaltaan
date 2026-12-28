# @yaltaan/vue

Read a reactive node or a form state as a Vue `customRef`. A source also accepts writes. Vue 3.5.44 or later in the 3.x line is a peer. The package uses only types from `@yaltaan/core`.

**Stable.**

```ts vue
import { computed, effectScope } from 'vue';
import { createGraph } from '@yaltaan/core/reactive';
import { nodeRef } from '@yaltaan/vue';

const price = createGraph().source(8);
const scope = effectScope();
scope.run(() => {
  const unit = nodeRef(price);
  const pair = computed(() => unit.value * 2);
  pair.value; // → 16
  unit.value = 9;
  price.get(); // → 9
  pair.value; // → 18
});
scope.stop();
```

Create the ref once in `setup()` or an active effect scope. Vue releases the subscription on disposal unless an earlier cleanup throws. Start effects and first read computed values outside graph batches. Server setup does not subscribe. Give each request its own data and hydrate with a fresh application instance.

[Reference](https://github.com/Eoth/yaltaan/blob/v1.0.1/docs/reference/vue.md) · [Decision and measurements](https://github.com/Eoth/yaltaan/blob/v1.0.1/docs/adr/0117-vue-bridge.md)
