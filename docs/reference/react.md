# `@yaltaan/react`

Written by `node scripts/check-contract-tags.ts --update` from the contract tags of the published declarations ([ADR 0012](../adr/0012-contract-tag-checker.md)); never edited by hand: the verification gate fails when this folder differs from what the tags give.

## `@yaltaan/react`

### `useField`

A function.

Read the raw value at a path relative to a form node, or the result of a pure selector of that value. An index follows a position, `{ key }` the item's generated key. A missing step gives `undefined`. Keep paths immutable. For a row, pass the item itself and a path from it to avoid searching the list.

```ts
export declare function useField<N extends Node, const P extends Path>(form: N, path: ValidPath<Shape<N>, P>, selector?: undefined): RawAt<N, P>;
export declare function useField<N extends Node, const P extends Path, R>(form: N, path: ValidPath<Shape<N>, P>, selector: (value: RawAt<N, P>) => R): R;
export declare function useField<N extends Node, const P extends Path, R>(form: N, path: ValidPath<Shape<N>, P>, selector: ((value: RawAt<N, P>) => R) | undefined): RawAt<N, P> | R;
```

| Contract | Value |
|---|---|
| `@mutates` | form |
| `@sharing` | structural |
| `@complexity` | O(d + n) per read or subscription (d = path length, n = items scanned for keys), plus the work of React, the graph and the selector |
| `@throws` | what the path, node, selector or React throws |
| `@since` | 0.3 |
| `@experimental` | yes |

**Example**

```ts
const empty = useField(form, ['email'], (value) => value === '');
```

### `useNode`

A function.

Read a reactive node in a React component. React compares the value, or what the pure selector gives for it, by `Object.is`. The server and hydration read the same way. Start the client with the same data.

```ts
export declare function useNode<T>(node: ReadableNode<T>, selector?: undefined): T;
export declare function useNode<T, R>(node: ReadableNode<T>, selector: (value: T) => R): R;
export declare function useNode<T, R>(node: ReadableNode<T>, selector: ((value: T) => R) | undefined): T | R;
```

| Contract | Value |
|---|---|
| `@mutates` | node |
| `@sharing` | structural |
| `@complexity` | O(1) plus the node's reads and subscription and the selector |
| `@throws` | what the node, selector or React throws |
| `@since` | 0.3 |
| `@experimental` | yes |

**Example**

```ts
const waiting = useNode(form.pending);
```
