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
| `@stable` | yes |

**Example**

```ts
const empty = useField(form, ['email'], (value) => value === '');
```

### `useNode`

A function.

Read a reactive node in a React component. React compares the value, or what the pure selector gives for it, by `Object.is`. An overloaded getter gives `unknown`. The server and hydration read the same way. Start the client with the same data.

```ts
export declare function useNode<N extends ReadableNode<unknown>>(node: N, selector?: undefined): Value<N['get']>;
export declare function useNode<N extends ReadableNode<unknown>, R>(node: N, selector: (value: Value<N['get']>) => R): R;
export declare function useNode<N extends ReadableNode<unknown>, R>(node: N, selector: ((value: Value<N['get']>) => R) | undefined): Value<N['get']> | R;
```

| Contract | Value |
|---|---|
| `@mutates` | node |
| `@sharing` | structural |
| `@complexity` | O(1) plus the node's reads and subscription and the selector |
| `@throws` | what the node, selector or React throws |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
const waiting = useNode(form.pending);
```

## `@yaltaan/react/input`

### `InputOptions`

A type.

Presentation of a single native control.

```ts
export interface InputOptions {
    /** The ID of the description rendered by the application. */
    readonly describedBy?: string;
    /** Whether errors are visible, excluding warnings. */
    readonly invalid?: boolean;
    /** Read nonempty values of a single select as numbers. Use finite decimal values. */
    readonly numeric?: boolean;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `InputProps`

A type.

Props for one uncontrolled input or single select.

```ts
export interface InputProps {
    /**
     * React attaches the control on commit and runs the returned cleanup on detachment.
     * @mutates element
     * @sharing none
     * @complexity O(1) plus the initial write and subscriptions
     * @throws what the node or DOM throws
     */
    readonly ref: (element: Control | null) => void | (() => void);
    readonly required: boolean;
    readonly 'aria-invalid': boolean;
    readonly 'aria-describedby': string | undefined;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

#### `InputProps.ref`

A member.

React attaches the control on commit and runs the returned cleanup on detachment.

```ts
readonly ref: (element: Control | null) => void | (() => void);
```

| Contract | Value |
|---|---|
| `@mutates` | element |
| `@sharing` | none |
| `@complexity` | O(1) plus the initial write and subscriptions |
| `@throws` | what the node or DOM throws |

### `useInput`

A function.

Spread the props on one uncontrolled input or single select. Keep its type fixed. React attaches the control on commit. Text and dates write strings, checkboxes booleans, numbers their value or null. Bad input writes NaN even for dates. Choose a raw type admitting those entries and a schema rejecting NaN. Blur and Enter recheck silent edits before touching. Render options with the hook. A numeric select prefers an exact spelling, then the first numerically equal nonempty choice. Supply HTML bounds separately. Rules supply requiredness. A native form reset, including one after a successful action, restores the node in a later task unless canceled.

```ts
export declare function useInput(node: AnyFieldNode, { numeric, describedBy, invalid }?: InputOptions): InputProps;
```

| Contract | Value |
|---|---|
| `@mutates` | node |
| `@sharing` | none |
| `@complexity` | O(n) per numeric selection (n = options), O(1) otherwise, plus DOM operations, decimal conversions, React and node operations |
| `@throws` | what an option getter, the node, DOM or React throws. The browser reports listener errors |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
const props = useInput(form.children.email, { describedBy: id, invalid: errors.length > 0 });
```
