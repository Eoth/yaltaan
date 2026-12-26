# `@yaltaan/vue`

Written by `node scripts/check-contract-tags.ts --update` from the contract tags of the published declarations ([ADR 0012](../adr/0012-contract-tag-checker.md)); never edited by hand: the verification gate fails when this folder differs from what the tags give.

## `@yaltaan/vue`

### `nodeRef`

A function.

Follow the raw node in the active Vue effect scope. Reads track before calling get, even when it throws. Each assignment calls the source's set, even for the same value. Only node notifications trigger the ref. Without a setter, Vue reports the ref as read-only and leaves its value untouched. The ref is writable when set accepts every value get can return. An overloaded getter gives unknown. Evaluate Vue computations and effects outside graph batches. An intermediate value can stay cached if the batch restores the original value and the graph sends no notification. Server setup does not subscribe. Hydrate with a fresh application instance. Vue releases the subscription on scope disposal unless an earlier cleanup throws and prevents it.

```ts
export declare function nodeRef<N extends ReadableNode<unknown>>(node: N): NodeRef<N>;
```

| Contract | Value |
|---|---|
| `@mutates` | node |
| `@sharing` | structural |
| `@complexity` | O(1) plus Vue and the subscription, O(n) for a first graph subscription (n = nodes and edges it depends on), plus their computations |
| `@throws` | TypeError without an active scope, or what the node or Vue throws |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
const pending = nodeRef(form.pending);
```
