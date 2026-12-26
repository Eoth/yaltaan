# `@yaltaan/form`

Written by `node scripts/check-contract-tags.ts --update` from the contract tags of the published declarations ([ADR 0012](../adr/0012-contract-tag-checker.md)); never edited by hand: the verification gate fails when this folder differs from what the tags give.

## `@yaltaan/form`

### `AnyFieldNode`

A type.

A field whatever it holds: what a component that binds an input asks for. The type of the input alone says what it gives, so what it writes is asserted, `as never`, where a `FieldNode` of a known type checks it.

```ts
export type AnyFieldNode = ReadableFormNode & Pick<FieldNode<never, unknown>, 'kind' | 'set' | 'touch' | 'reset'>;
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `ArrayNode`

A type.

An array of a form, and its items.

```ts
export interface ArrayNode<E extends Spec, Output = OutputOf<E>[]> extends FormNode<RawOf<E>[], Output> {
    readonly kind: 'array';
    /** The items, in order: a new list each time one is inserted, removed or moved, or a write changes them. */
    readonly items: ReadableNode<readonly ItemOf<E>[]>;
    /**
     * Builds an item from `raw`, read as `set` reads it, or, when `raw` is `undefined`, from the initial value of the
     * element, and inserts it at `index`, in one batch: its initial value is that value, so that it is not dirty until it
     * changes.
     * @mutates this
     * @sharing structural
     * @complexity O(n × d + m + r) (n = nodes the item holds, d = depth of the tree, each node holding its path and
     *   following the checks above it, m = items, and the segments of `identity` read in each, r = nodes that the
     *   conditions of the item and the rules above it read, those of each rule counted, walked to refuse a cycle), plus
     *   the notifications of the graph
     * @throws RangeError when `index` is not a whole number from 0 to the number of items, or the array already holds
     *   `maxLength` items; nothing written
     * @throws TypeError when `raw` does not fit the element, as for `set`, or with `identity`, its key is blank or
     *   another item's; nothing written
     * @throws what a getter of `raw` throws, nothing written
     * @throws what the graph's `set` throws: the errors of listeners, or a `TypeError` when called by a computation of
     *   the form's graph
     */
    readonly insert: (index: number, raw?: RawOf<E>) => ItemOf<E>;
    /**
     * Removes `item` from the items, in one batch, and returns whether it was one of them; nothing happens otherwise. The
     * node removed keeps its own states, but no state of the form reads it any longer.
     * @mutates this
     * @sharing structural
     * @complexity O(m + n + r) (m = items, n = nodes the item holds, whose validators stop, r = row projections
     *   reconnected for all rules that read the list), plus the notifications of the graph
     * @throws what the graph's `set` throws: the errors of listeners, or a `TypeError` when called by a computation of
     *   the form's graph
     */
    readonly remove: (item: ItemOf<E>) => boolean;
    /**
     * Moves `item` to `index` among the items, in one batch, and returns whether it was one of them; nothing happens
     * otherwise. Its states, and the issues placed on it, follow it.
     * @mutates this
     * @sharing structural
     * @complexity O(m + r) (m = items, r = row projections reconnected for all rules that read the list), plus the
     *   notifications of the graph
     * @throws RangeError when `index` is not a whole number from 0 to the number of items minus one; nothing written
     * @throws what the graph's `set` throws: the errors of listeners, or a `TypeError` when called by a computation of
     *   the form's graph
     */
    readonly move: (item: ItemOf<E>, index: number) => boolean;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

#### `ArrayNode.insert`

A member.

Builds an item from `raw`, read as `set` reads it, or, when `raw` is `undefined`, from the initial value of the element, and inserts it at `index`, in one batch: its initial value is that value, so that it is not dirty until it changes.

```ts
readonly insert: (index: number, raw?: RawOf<E>) => ItemOf<E>;
```

| Contract | Value |
|---|---|
| `@mutates` | this |
| `@sharing` | structural |
| `@complexity` | O(n × d + m + r) (n = nodes the item holds, d = depth of the tree, each node holding its path and following the checks above it, m = items, and the segments of `identity` read in each, r = nodes that the conditions of the item and the rules above it read, those of each rule counted, walked to refuse a cycle), plus the notifications of the graph |
| `@throws` | RangeError when `index` is not a whole number from 0 to the number of items, or the array already holds `maxLength` items; nothing written |
| `@throws` | TypeError when `raw` does not fit the element, as for `set`, or with `identity`, its key is blank or another item's; nothing written |
| `@throws` | what a getter of `raw` throws, nothing written |
| `@throws` | what the graph's `set` throws: the errors of listeners, or a `TypeError` when called by a computation of the form's graph |

#### `ArrayNode.move`

A member.

Moves `item` to `index` among the items, in one batch, and returns whether it was one of them; nothing happens otherwise. Its states, and the issues placed on it, follow it.

```ts
readonly move: (item: ItemOf<E>, index: number) => boolean;
```

| Contract | Value |
|---|---|
| `@mutates` | this |
| `@sharing` | structural |
| `@complexity` | O(m + r) (m = items, r = row projections reconnected for all rules that read the list), plus the notifications of the graph |
| `@throws` | RangeError when `index` is not a whole number from 0 to the number of items minus one; nothing written |
| `@throws` | what the graph's `set` throws: the errors of listeners, or a `TypeError` when called by a computation of the form's graph |

#### `ArrayNode.remove`

A member.

Removes `item` from the items, in one batch, and returns whether it was one of them; nothing happens otherwise. The node removed keeps its own states, but no state of the form reads it any longer.

```ts
readonly remove: (item: ItemOf<E>) => boolean;
```

| Contract | Value |
|---|---|
| `@mutates` | this |
| `@sharing` | structural |
| `@complexity` | O(m + n + r) (m = items, n = nodes the item holds, whose validators stop, r = row projections reconnected for all rules that read the list), plus the notifications of the graph |
| `@throws` | what the graph's `set` throws: the errors of listeners, or a `TypeError` when called by a computation of the form's graph |

### `ArrayOptions`

A type.

The options of an array.

```ts
export interface ArrayOptions<Item, Output = Item[], Submitted = Item> extends NodeSpecOptions<Output, Submitted[]> {
    /** The items the array starts with, and gives back on `reset()`, each read as `set` reads one; none by default. */
    readonly initial?: readonly Item[];
    /**
     * The path, in an item's raw value, of its business key, as `each` of `@yaltaan/rules` names it, never blank
     * (`undefined`, `null`, `''` or an empty list) nor the same as another item's: `set` and `reset` keep the item whose
     * value holds the key of each value given, `insert` refuses a key an item holds, and a `{ key }` segment of an issue
     * names the item whose value holds that key, all compared on what the values hold at that time, so that an item
     * whose key field was edited is found by its new key. Keys compare by SameValueZero on their first 16,000 code
     * units, as `@yaltaan/rules` compares them. The key at the end of an item's path stays the form's. Without
     * `identity`, `set` and `reset` keep the items by position, and a `{ key }` segment names an item by the form's key.
     */
    readonly identity?: Path;
    /** The most items the array may hold, 1,000 by default: a write that would hold more throws a `RangeError`. */
    readonly maxLength?: number;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `ArrayOptionsGiven`

A type.

The options of an array as `array` reads them when it infers its type arguments: `Disabled` and `Hidden` are the types of the `when` of the conditions given, `unknown` for none.

```ts
export interface ArrayOptionsGiven<Item, Output, Disabled, Hidden, Submitted = Item> extends ArrayOptions<Item, Output, Submitted> {
    /** As `disabled` of `NodeSpecOptions`. */
    readonly disabled?: Condition | ConditionGiven<Disabled>;
    /** As `hidden` of `NodeSpecOptions`. */
    readonly hidden?: Condition | ConditionGiven<Hidden>;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `ArraySpec`

A type.

What `createForm` builds an array from: the spec of each item, and its options.

```ts
export interface ArraySpec<E extends Spec = Spec, Output = OutputOf<E>[]> {
    readonly kind: 'array';
    readonly element: E;
    readonly options: ArrayOptions<unknown, Output, Spec extends E ? never : Sent<E>>;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `Children`

A type.

The children of a group, by key.

```ts
export type Children = Readonly<Record<string, Spec>>;
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `ConditionGiven`

A type.

A condition as `field`, `group` and `array` read it when they infer their type arguments: `When`, the type of its `when`, tells them that it was given, so that the node, which may be left out of the submission, reads `Output | undefined` in its group's.

```ts
export interface ConditionGiven<When> {
    /** The paths whose values `when` is given. */
    readonly reads: readonly Path[];
    /**
     * Given the value of each path of `reads`, in order, and `undefined` for an absent one.
     * @supplied
     */
    readonly when: When extends Condition['when'] ? When : Condition['when'];
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

#### `ConditionGiven.when`

A supplied member.

Given the value of each path of `reads`, in order, and `undefined` for an absent one.

```ts
readonly when: When extends Condition['when'] ? When : Condition['when'];
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

### `FieldNode`

A type.

A field of a form.

```ts
export interface FieldNode<Raw, Output = Raw> extends FormNode<Raw, Output> {
    readonly kind: 'field';
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `FieldOptions`

A type.

The options of a field.

```ts
export interface FieldOptions<Raw, Output = Raw> extends NodeSpecOptions<Output, Raw> {
    /**
     * Called with the initial raw value and the raw value, each time either changes while `dirty` is read or watched;
     * true when they are the same, and the field is then not dirty. `equal` of `@yaltaan/core/equal` by default; must be
     * pure, and what it throws is thrown by `dirty`.
     * @supplied
     */
    readonly equals?: (initial: Raw, raw: Raw) => boolean;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

#### `FieldOptions.equals`

A supplied member.

Called with the initial raw value and the raw value, each time either changes while `dirty` is read or watched; true when they are the same, and the field is then not dirty. `equal` of `@yaltaan/core/equal` by default; must be pure, and what it throws is thrown by `dirty`.

```ts
readonly equals?: (initial: Raw, raw: Raw) => boolean;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

### `FieldOptionsGiven`

A type.

The options of a field as `field` reads them when it infers its type arguments: `Disabled` and `Hidden` are the types of the `when` of the conditions given, `unknown` for none.

```ts
export interface FieldOptionsGiven<Raw, Output, Disabled, Hidden> extends FieldOptions<Raw, Output> {
    /** As `disabled` of `NodeSpecOptions`. */
    readonly disabled?: Condition | ConditionGiven<Disabled>;
    /** As `hidden` of `NodeSpecOptions`. */
    readonly hidden?: Condition | ConditionGiven<Hidden>;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `FieldSpec`

A type.

What `createForm` builds a field from: its initial raw value and its options.

```ts
export interface FieldSpec<Raw = unknown, Output = Raw> {
    readonly kind: 'field';
    readonly initial: Raw;
    readonly options: FieldOptions<unknown extends Raw ? never : Raw, Output>;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `Form`

A type.

The root of a form, its graph, and its submission.

```ts
export type Form<S extends Spec> = NodeOf<S> & {
    readonly path: readonly [];
    /** The graph of every node of the form: batch writes to it, or build nodes beside them. */
    readonly graph: Graph;
    /**
     * Marks every field as touched and the form as submitted, in one batch, then returns what `parsed` of its root
     * gives. While a check is pending, the result is an error with the issues known so far.
     * Success discards the previous snapshot, as does a root reset. Use `submitWithSnapshot` to take another.
     * @mutates this
     * @sharing structural
     * @complexity O(n) (n = nodes), plus what reading `parsed` computes and the notifications of the graph
     * @throws what reading `parsed` of the root throws
     * @throws what the graph's `set` throws: the errors of listeners, or a `TypeError` when called by a computation of
     *   the form's graph
     */
    readonly submit: () => Result<OutputOf<S>, readonly Issue[]>;
};
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

#### `Form.submit`

A member.

Marks every field as touched and the form as submitted, in one batch, then returns what `parsed` of its root gives. While a check is pending, the result is an error with the issues known so far. Success discards the previous snapshot, as does a root reset. Use `submitWithSnapshot` to take another.

```ts
readonly submit: () => Result<OutputOf<S>, readonly Issue[]>;
```

| Contract | Value |
|---|---|
| `@mutates` | this |
| `@sharing` | structural |
| `@complexity` | O(n) (n = nodes), plus what reading `parsed` computes and the notifications of the graph |
| `@throws` | what reading `parsed` of the root throws |
| `@throws` | what the graph's `set` throws: the errors of listeners, or a `TypeError` when called by a computation of the form's graph |

### `FormIssue`

A type.

A failed check before placement. A rejected or unreadable answer carries its reason as `cause`. The relative path is empty. Once placed, the issue has the path of the node that ran the check.

```ts
export interface FormIssue extends Issue {
    readonly path: readonly [];
    readonly code: 'form.validation_failed';
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `FormNode`

A type.

What every node of a form holds: what it shows, and the writes. A write takes the raw values of its own node, so that a node of a text is no node of `unknown`, which a number could be written to.

```ts
export interface FormNode<Raw, Output> extends ReadableFormNode<Raw, Output> {
    /**
     * Writes `raw`: a field's raw value; for a group, the own property of `raw` of each child's key, `undefined` when
     * absent; for an array, the elements of `raw`, each to the item that holds its key with `identity`, or by position
     * without, an item built for each other one and the items left removed. Every value is read once, and checked,
     * before any is written, all in one batch.
     * @mutates this
     * @sharing structural
     * @complexity O(n + r + b × d + b × r) (n = nodes at or below this node, and the segments of `identity` read in
     *   each item, r = nodes that the conditions of an item and the rules above it read, those of each rule counted,
     *   walked to refuse a cycle, b = nodes of the items a value builds, d = depth of the tree, each node built holding
     *   its path and following the checks above it), plus the notifications of the graph, in which each ancestor read or
     *   watched composes its raw value again, O(c) each (c = its children).
     *   With `identity`, numeric keys chosen to collide in a `Map` can make key checks quadratic.
     * @throws TypeError when a group, this node or one below, is given anything else than an object, or an array
     *   anything else than an array, or with `identity`, two values the same key or a blank one; nothing written
     * @throws RangeError above an array's `maxLength` or the form's `maxItems` in one input, nothing written
     * @throws what a getter of `raw` throws, nothing written
     * @throws what the graph's `set` throws: the errors of listeners, or a `TypeError` when called by a computation of
     *   the form's graph
     */
    readonly set: (raw: Raw) => void;
    /**
     * Marks every field at or below this node as touched, in one batch.
     * @mutates this
     * @sharing none
     * @complexity O(n) (n = nodes at or below this node), plus the notifications of the graph
     * @throws what the graph's `set` throws: the errors of listeners, or a `TypeError` when called by a computation of
     *   the form's graph
     */
    readonly touch: () => void;
    /**
     * Gives every field at or below this node its initial raw value back and marks it untouched, and every array the
     * items of its last reset, in their order, each given back its own initial value likewise, their raw values then
     * the array's initial list, in one batch; with `raw` other than `undefined`, makes `raw` the initial value first,
     * read as `set` reads it, and the items it leaves the items to give back. On the root, also clears `submitted`.
     * @mutates this
     * @sharing structural
     * @complexity O(n + r + b × d + b × r) (n = nodes at or below this node, and the segments of `identity` read in
     *   each item, r = nodes that the conditions of an item and the rules above it read, those of each rule counted,
     *   walked to refuse a cycle, b = nodes of the items it builds or brings back, d = depth of the tree, each node built
     *   holding its path and following the checks above it), plus O(i × d) (i = nodes of the form that hold issues
     *   `placeIssues` put, each looking for this node above it), plus the notifications of the graph.
     *   With `identity`, numeric keys chosen to collide in a `Map` can make key checks quadratic.
     * @throws TypeError when a group, this node or one below, is given anything else than an object, or an array
     *   anything else than an array, or with `identity`, two values the same key or a blank one; nothing written
     * @throws RangeError above an array's `maxLength` or the form's `maxItems` in one input, nothing written
     * @throws what a getter of `raw` throws, nothing written
     * @throws what the graph's `set` throws: the errors of listeners, or a `TypeError` when called by a computation of
     *   the form's graph
     */
    readonly reset: (raw?: Raw) => void;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

#### `FormNode.reset`

A member.

Gives every field at or below this node its initial raw value back and marks it untouched, and every array the items of its last reset, in their order, each given back its own initial value likewise, their raw values then the array's initial list, in one batch; with `raw` other than `undefined`, makes `raw` the initial value first, read as `set` reads it, and the items it leaves the items to give back. On the root, also clears `submitted`.

```ts
readonly reset: (raw?: Raw) => void;
```

| Contract | Value |
|---|---|
| `@mutates` | this |
| `@sharing` | structural |
| `@complexity` | O(n + r + b × d + b × r) (n = nodes at or below this node, and the segments of `identity` read in each item, r = nodes that the conditions of an item and the rules above it read, those of each rule counted, walked to refuse a cycle, b = nodes of the items it builds or brings back, d = depth of the tree, each node built holding its path and following the checks above it), plus O(i × d) (i = nodes of the form that hold issues `placeIssues` put, each looking for this node above it), plus the notifications of the graph. With `identity`, numeric keys chosen to collide in a `Map` can make key checks quadratic. |
| `@throws` | TypeError when a group, this node or one below, is given anything else than an object, or an array anything else than an array, or with `identity`, two values the same key or a blank one; nothing written |
| `@throws` | RangeError above an array's `maxLength` or the form's `maxItems` in one input, nothing written |
| `@throws` | what a getter of `raw` throws, nothing written |
| `@throws` | what the graph's `set` throws: the errors of listeners, or a `TypeError` when called by a computation of the form's graph |

#### `FormNode.set`

A member.

Writes `raw`: a field's raw value; for a group, the own property of `raw` of each child's key, `undefined` when absent; for an array, the elements of `raw`, each to the item that holds its key with `identity`, or by position without, an item built for each other one and the items left removed. Every value is read once, and checked, before any is written, all in one batch.

```ts
readonly set: (raw: Raw) => void;
```

| Contract | Value |
|---|---|
| `@mutates` | this |
| `@sharing` | structural |
| `@complexity` | O(n + r + b × d + b × r) (n = nodes at or below this node, and the segments of `identity` read in each item, r = nodes that the conditions of an item and the rules above it read, those of each rule counted, walked to refuse a cycle, b = nodes of the items a value builds, d = depth of the tree, each node built holding its path and following the checks above it), plus the notifications of the graph, in which each ancestor read or watched composes its raw value again, O(c) each (c = its children). With `identity`, numeric keys chosen to collide in a `Map` can make key checks quadratic. |
| `@throws` | TypeError when a group, this node or one below, is given anything else than an object, or an array anything else than an array, or with `identity`, two values the same key or a blank one; nothing written |
| `@throws` | RangeError above an array's `maxLength` or the form's `maxItems` in one input, nothing written |
| `@throws` | what a getter of `raw` throws, nothing written |
| `@throws` | what the graph's `set` throws: the errors of listeners, or a `TypeError` when called by a computation of the form's graph |

#### `FormNode.touch`

A member.

Marks every field at or below this node as touched, in one batch.

```ts
readonly touch: () => void;
```

| Contract | Value |
|---|---|
| `@mutates` | this |
| `@sharing` | none |
| `@complexity` | O(n) (n = nodes at or below this node), plus the notifications of the graph |
| `@throws` | what the graph's `set` throws: the errors of listeners, or a `TypeError` when called by a computation of the form's graph |

### `FormOptions`

A type.

The options of `createForm`.

```ts
export interface FormOptions {
    /** The graph to build the nodes in, so that a batch holds writes to them and to other nodes; a new one by default. */
    readonly graph?: Graph;
    /**
     * The most items one write may read in its value, those of every array counted, nested ones included: 10,000 by
     * default. Past it the write throws a `RangeError`, nothing written, so that a value from outside, a draft or a
     * server answer, cannot build more items than this, whatever the `maxLength` of each array.
     */
    readonly maxItems?: number;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `GroupNode`

A type.

A group of a form, and its children by key.

```ts
export interface GroupNode<C extends Children, Output = OutputOf<C>> extends FormNode<RawOf<C>, Output> {
    readonly kind: 'group';
    readonly children: {
        readonly [K in keyof C]: NodeOf<C[K]>;
    };
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `GroupOptions`

A type.

The options of a group.

```ts
export interface GroupOptions<Output, Raw = unknown> extends NodeSpecOptions<Output, Raw> {
    /**
     * Leaves the group out of the submission while none of its fields holds anything but a blank (`undefined`, `null`,
     * an empty string or an empty list, as `@yaltaan/rules` reads one), nor any of its arrays an item: a sub-form the
     * user has not started is then absent, as an optional sub-form of a schema, so that a rule finds it blank and its
     * fields are not checked, nor its own rules: a server agrees when it runs them under the same optional node. A field
     * that starts with a value that is not blank, `false` or `0`, keeps it present. Refused on a field or an array.
     */
    readonly optional?: boolean;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `GroupOptionsGiven`

A type.

The options of a group as `group` reads them when it infers its type arguments: `Disabled` and `Hidden` are the types of the `when` of the conditions given, `unknown` for none; `Optional` the type of `optional`, `unknown` when absent.

```ts
export interface GroupOptionsGiven<Output, Raw, Disabled, Hidden, Optional> extends GroupOptions<Output, Raw> {
    /** As `disabled` of `NodeSpecOptions`. */
    readonly disabled?: Condition | ConditionGiven<Disabled>;
    /** As `hidden` of `NodeSpecOptions`. */
    readonly hidden?: Condition | ConditionGiven<Hidden>;
    /** As `optional` of `GroupOptions`. */
    readonly optional?: Optional extends boolean ? Optional : boolean;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `GroupSpec`

A type.

What `createForm` builds a group from: its children by key, and its options.

```ts
export interface GroupSpec<C extends Children = Children, Output = OutputOf<C>> {
    readonly kind: 'group';
    readonly children: C;
    readonly options: GroupOptions<Output, Children extends C ? never : SentChildren<C>>;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `ItemOf`

A type.

An item of an array: the node of its element, and the key it holds for as long as it lives.

```ts
export type ItemOf<E> = NodeOf<E> & {
    /** The key the form gave it, at the end of its path: the next integer from 0 in the order the form builds items. */
    readonly key: number;
};
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `NodeOf`

A type.

The node `createForm` builds from a spec.

```ts
export type NodeOf<S> = S extends FieldSpec<infer R, infer O> ? FieldNode<R, O> : S extends GroupSpec<infer C, infer O> ? GroupNode<C, O> : S extends ArraySpec<infer E, infer O> ? ArrayNode<E, O> : never;
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `NodeSpecOptions`

A type.

The options a field, a group and an array share.

```ts
export interface NodeSpecOptions<Output, Raw = unknown> {
    /**
     * Reads what the node submits, its raw value without what is left out: any Standard Schema, which may answer with a
     * promise; its output is the node's parsed value, and each of its issues goes to the node its path names below this
     * one. Not asked while the node, or an ancestor, is left out of the submission. A rejected promise, or a failure
     * without a readable issue list, places `form.validation_failed` on the node. The same issue and path limits
     * apply as for `validate`. A listener throwing on settlement causes an unhandled rejection.
     */
    readonly schema?: StandardSchema<unknown, Output>;
    /**
     * Disables the node, and every node below it, while `when` holds on the raw values of `reads`: paths from the root
     * of the form, each naming one of its nodes; through an array that holds the node, a `{ key }` segment without a key
     * (`anyElement` of `@yaltaan/rules`) names the item that holds it. A disabled node keeps its raw value and is left
     * out of the submission, as the platform leaves out a disabled control: its group holds `undefined` in its place, its
     * array drops it, and its schema, validator and rules, and those below it, are not asked. It shows neither `dirty`
     * nor `touched`. A rule of an ancestor that still requires it shows its issue on it: nothing is hidden.
     */
    readonly disabled?: Condition;
    /**
     * Hides the node, and every node below it, while `when` holds, read as `disabled` reads its condition: a hidden node
     * is left out of the submission and shows neither `dirty` nor `touched`, as a disabled one, so that a value the user
     * cannot see is neither sent nor checked.
     */
    readonly hidden?: Condition;
    /**
     * Makes the node, and every node below it, read only while `when` holds, read as `disabled` reads its condition: a
     * read-only node is submitted and checked, as the platform submits a read-only control: it shows `dirty` when its
     * value differs from its initial one, and never `touched`.
     */
    readonly readonly?: Condition;
    /**
     * Checks what the node submits, as the application alone can, a server's answer for instance: returns the issues
     * found, their paths from this node, placed as a schema's are, or a promise of them; an empty list when there is
     * none. Called with a signal of its own when a state that needs its answer is read and no run counts, once no schema
     * or rule of this node, of a node below or of an ancestor has placed an issue that is not a warning on it or below,
     * nor a schema has yet to answer, while the node is submitted. A run counts until what the node submits, or the lives
     * of the items that hold the node, change, a schema or a rule places such an issue, or the node leaves the form or
     * the submission; a schema that has yet to answer
     * neither starts nor drops one, so that a write elsewhere asks nothing again, and an item given back by `reset()`
     * asks again. A promise that rejects places
     * `form.validation_failed` on the node, the reason as `cause`, and so does an answer that is not a list of issues, or
     * that throws when read, that answer or the error as `cause`; what it throws at once is thrown by every state that
     * depends on it. A list from a validator or rule can have up to 1,000,000 issues and 1,000,000 path segments in
     * total. Exceeding either limit throws a RangeError on a synchronous read. On a promise it becomes the cause
     * of `form.validation_failed`. A validator must neither read nor write the form's graph.
     * @supplied
     */
    readonly validate?: (raw: Raw, validation: Validation) => readonly Issue[] | PromiseLike<readonly Issue[]>;
    /**
     * Rules across the fields of the node, as `@yaltaan/rules` writes them, their paths from this node, each checked
     * against the description when the form is built: a group's segment names a child, any segment of an array stands
     * for every item, and a path into a field reads the field. Each rule is a node of the graph that reads what the paths
     * it declares submit and nothing else, as `checkRules` would read what the node submits: a node left out is
     * `undefined` there, an item left out is not in its list, and a sub-form left empty is an object unless its group is
     * `optional`. It is checked again only once one of them changes, or the items of an array on its way do, and only
     * when a state that needs it is read; not while its node, or an ancestor, is left out of the submission. Its issues
     * keep their code, placed as a schema's are, after the schema's of the same node, even on a node left out; what
     * `required` gives makes those nodes required. What a rule throws is thrown by every state that depends on it.
     */
    readonly rules?: readonly Rule[];
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

#### `NodeSpecOptions.validate`

A supplied member.

Checks what the node submits, as the application alone can, a server's answer for instance: returns the issues found, their paths from this node, placed as a schema's are, or a promise of them; an empty list when there is none. Called with a signal of its own when a state that needs its answer is read and no run counts, once no schema or rule of this node, of a node below or of an ancestor has placed an issue that is not a warning on it or below, nor a schema has yet to answer, while the node is submitted. A run counts until what the node submits, or the lives of the items that hold the node, change, a schema or a rule places such an issue, or the node leaves the form or the submission; a schema that has yet to answer neither starts nor drops one, so that a write elsewhere asks nothing again, and an item given back by `reset()` asks again. A promise that rejects places `form.validation_failed` on the node, the reason as `cause`, and so does an answer that is not a list of issues, or that throws when read, that answer or the error as `cause`; what it throws at once is thrown by every state that depends on it. A list from a validator or rule can have up to 1,000,000 issues and 1,000,000 path segments in total. Exceeding either limit throws a RangeError on a synchronous read. On a promise it becomes the cause of `form.validation_failed`. A validator must neither read nor write the form's graph.

```ts
readonly validate?: (raw: Raw, validation: Validation) => readonly Issue[] | PromiseLike<readonly Issue[]>;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

### `OutputOf`

A type.

The parsed value of a spec, or of the children of a group: what its schema gives, or with none, a field's raw value, an object of its children's parsed values and a list of its items'.

```ts
export type OutputOf<S> = S extends {
    readonly kind: Spec['kind'];
    readonly options: {
        readonly schema?: StandardSchema<unknown, infer O>;
    };
} ? O : S extends Children ? {
    -readonly [K in keyof S]: OutputOf<S[K]>;
} : never;
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `RawOf`

A type.

The raw value of a spec: a field's own, an object of its children's for a group, a list of its items' for an array.

```ts
export type RawOf<S> = S extends {
    readonly kind: 'field';
    readonly initial: infer R;
} ? R : S extends {
    readonly kind: 'group';
    readonly children: infer C extends Children;
} ? {
    -readonly [K in keyof C]: RawOf<C[K]>;
} : S extends {
    readonly kind: 'array';
    readonly element: infer E extends Spec;
} ? RawOf<E>[] : S extends Children ? {
    -readonly [K in keyof S]: RawOf<S[K]>;
} : never;
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `ReadableFormNode`

A type.

What every node of a form shows: its path, its values and its states, each a node of the form's graph. It writes nothing, so that a node of a text is one of `unknown`: what a component asks for to show any node.

```ts
export interface ReadableFormNode<Raw = unknown, Output = unknown> {
    /** The keys from the root of the form to this node, `{ key }` for an item; empty for the root. */
    readonly path: Path;
    /**
     * What the inputs hold: a field's own value, the object of its children's raw values for a group, the list of its
     * items' for an array.
     */
    readonly raw: ReadableNode<Raw>;
    /**
     * The read value: the issues of this node and of its descendants while one of them is not a warning, the node is
     * pending, or it is left out of the submission (with the issues known so far), the parsed value otherwise.
     */
    readonly parsed: ReadableNode<Result<Output, readonly Issue[]>>;
    /**
     * The issues placed on this node by the schemas, validators and rules of the node and of its ancestors, the
     * outermost first, a node's schema or validator before its rules, then those `placeIssues` put on it; none is
     * hidden, on a node left out of the submission either.
     */
    readonly issues: ReadableNode<readonly Issue[]>;
    /** Whether a rule of the node or of an ancestor requires this node, by its `required` on the values it reads. */
    readonly required: ReadableNode<boolean>;
    /**
     * A field compares its raw value with its initial value. A group reports any dirty child. An array compares its
     * length and raw values with its initial list at the same positions, including fields left out of submission.
     * Disabled and hidden nodes never show dirty.
     */
    readonly dirty: ReadableNode<boolean>;
    /**
     * Whether a field was touched since its last reset and is not disabled, hidden or read only; whether a group or an
     * array holds such a field.
     */
    readonly touched: ReadableNode<boolean>;
    /**
     * Whether a schema or validator of this node, an ancestor or a descendant still has to answer.
     */
    readonly pending: ReadableNode<boolean>;
    /** Whether the form was submitted since its last reset: one node, shared by every node of the form. */
    readonly submitted: ReadableNode<boolean>;
    /** Whether the `disabled` condition of this node or of an ancestor holds. */
    readonly disabled: ReadableNode<boolean>;
    /** Whether the `hidden` condition of this node or of an ancestor holds. */
    readonly hidden: ReadableNode<boolean>;
    /** Whether the `readonly` condition of this node or of an ancestor holds. */
    readonly readonly: ReadableNode<boolean>;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `Spec`

A type.

A field, a group or an array, as `field`, `group` and `array` describe it.

```ts
export type Spec = FieldSpec<unknown, unknown> | GroupSpec<Children, unknown> | ArraySpec<Spec, unknown>;
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `Staying`

A type.

Options that leave a node in the submission whatever its fields hold: neither `disabled` nor `hidden` (nor, for a group, `optional`). Read by `field`, `group` and `array` when their type arguments are written out: these options make the node's read value `Output` in its group's, and any other options, those holding one of them or a variable of a wider type, `Output | undefined`.

```ts
export interface Staying {
    readonly disabled?: undefined;
    readonly hidden?: undefined;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `Validation`

A type.

What a validator of the application is handed beside the raw value it checks.

```ts
export interface Validation {
    /**
     * Aborted when this run stops counting before the form has received its answer: when its node is next read after its
     * raw value changed, when a schema or a rule places an issue on the node or below, or when the node leaves the form,
     * an item removed. Aborted on the next microtask, out of any computation of the graph: what listens to it may read
     * the form.
     */
    readonly signal: AbortSignal;
    /** The path of the node, from the root of the form. */
    readonly path: Path;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `array`

A function.

An array of items, each built from `element`: its raw value is the list of theirs. Each item keeps a generated key. A business key at `identity` lets a write find the item again. Its states and issues follow it when it moves; `initial` items are read and checked when a form is built. With a `disabled` or a `hidden` condition, or options of a wider type, its read value may be `undefined` in its group's.

```ts
export declare function array<const E extends Spec, const O extends ArrayOptions<RawOf<NoInfer<E>>, unknown, Sent<NoInfer<E>>> | undefined>(element: E, options: O): ArraySpec<E, Configured<O, OutputOf<E>[]>>;
export declare function array<const E extends Spec, Disabled, Hidden, Output = OutputOf<E>[]>(element: E, options: ArrayOptionsGiven<RawOf<NoInfer<E>>, Output, Disabled, Hidden, Sent<NoInfer<E>>>): ArraySpec<E, NoInfer<Output> | (unknown extends Disabled & Hidden ? never : undefined)>;
export declare function array<const E extends Spec, Output = OutputOf<E>[]>(element: E, options?: ArrayOptions<RawOf<NoInfer<E>>, Output, Sent<NoInfer<E>>> & Staying): ArraySpec<E, NoInfer<Output>>;
export declare function array<const E extends Spec, Output = OutputOf<E>[]>(element: E, options?: ArrayOptions<RawOf<NoInfer<E>>, Output, Sent<NoInfer<E>>>): ArraySpec<E, NoInfer<Output> | undefined>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(r) (r = rules of the options) |
| `@throws` | what reading the options throws |
| `@throws` | TypeError when `element` is not a spec, or an option is not of its kind: `schema` a Standard Schema, `disabled`, `hidden` and `readonly` conditions, `validate` a function, `rules` rules, `initial` an array, `identity` a path, `maxLength` a whole number from 0; when given `optional` |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
array(group({ sku: field(''), qty: field(1) }), { identity: ['sku'], initial: [{ sku: 'A', qty: 2 }] })
```

### `createForm`

A function.

The form `spec` describes: a node for each field, group, array and item, on one graph, every value and state a node of it that computes when read, and again only once what it reads has changed.

```ts
export declare function createForm<S extends Spec>(spec: S, options?: FormOptions): Form<S>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n × d + r) (n = fields, groups, arrays, items, their rules, the paths that rules and conditions read, and the segments of `identity` read in each item, d = depth of the tree, each node holding its path, r = nodes that the rules read, through every item of a list, those of each rule counted) With `identity`, numeric keys chosen to collide in a `Map` can make key checks quadratic. |
| `@throws` | what reading the description, initial values or options throws |
| `@throws` | TypeError when `spec` is not a spec of `field`, `group` or `array`, an initial item does not fit its element, two initial items of an array with `identity` hold the same key or a blank one, or a condition reads a path that names no node of the form |
| `@throws` | RangeError when an array starts with more items than its `maxLength`, or the form with more than `maxItems` |
| `@throws` | TypeError when `graph` is not a graph, or `maxItems` not a whole number from 0 |
| `@throws` | RangeError when groups are nested deeper than the call stack allows |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
const form = createForm(group({ email: field('', { schema: string({ minLength: 3 }) }) }));
form.children.email.set('ada@example.org');
form.submit() // { ok: true, value: { email: 'ada@example.org' } }
```

### `field`

A function.

A field holding `initial` until it is set; with a `disabled` or a `hidden` condition, or options of a wider type, its read value may be `undefined` in its group's.

```ts
export declare function field<Raw, const O extends FieldOptions<NoInfer<Raw>, unknown> | undefined>(initial: Raw, options: O): FieldSpec<Raw, Configured<O, Raw>>;
export declare function field<Raw, Disabled, Hidden, Output = Raw>(initial: Raw, options: FieldOptionsGiven<NoInfer<Raw>, Output, Disabled, Hidden>): FieldSpec<Raw, NoInfer<Output> | (unknown extends Disabled & Hidden ? never : undefined)>;
export declare function field<Raw, Output = Raw>(initial: Raw, options?: FieldOptions<NoInfer<Raw>, Output> & Staying): FieldSpec<Raw, NoInfer<Output>>;
export declare function field<Raw, Output = Raw>(initial: Raw, options?: FieldOptions<NoInfer<Raw>, Output>): FieldSpec<Raw, NoInfer<Output> | undefined>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(r) (r = rules of the options) |
| `@throws` | what reading the options throws |
| `@throws` | TypeError when an option is not of its kind: `schema` a Standard Schema, `disabled`, `hidden` and `readonly` conditions, `equals` and `validate` functions, `rules` rules; when given `optional` |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
field('', { schema: string({ minLength: 1 }) })
```

### `group`

A function.

A group of `children`, by key: its raw value is the object of theirs; with a `disabled` or a `hidden` condition, or `optional`, or options of a wider type, its read value may be `undefined` in its parent's.

```ts
export declare function group<const C extends Children, const O extends GroupOptions<unknown, SentChildren<C>> | undefined>(children: C, options: O): GroupSpec<C, Configured<O, OutputOf<C>>>;
export declare function group<const C extends Children, Disabled, Hidden, Optional, Output = OutputOf<C>>(children: C, options: GroupOptionsGiven<Output, SentChildren<C>, Disabled, Hidden, Optional>): GroupSpec<C, NoInfer<Output> | (unknown extends Disabled & Hidden ? unknown extends Optional ? never : true extends Optional ? undefined : never : undefined)>;
export declare function group<const C extends Children, Output = OutputOf<C>>(children: C, options?: GroupOptions<Output, SentChildren<C>> & Staying & {
    readonly optional?: false;
}): GroupSpec<C, NoInfer<Output>>;
export declare function group<const C extends Children, Output = OutputOf<C>>(children: C, options?: GroupOptions<Output, SentChildren<C>>): GroupSpec<C, NoInfer<Output> | undefined>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(c + r) (c = number of children, r = rules of the options) |
| `@throws` | what reading the children or options throws |
| `@throws` | TypeError when `children` is not an object of specs, a key is `__proto__`, `constructor` or `prototype`, or an option is not of its kind |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
group({ email: field(''), password: field('') })
```

### `placeIssues`

A function.

Puts `issues`, what a server answered a submission of `form` with, on the nodes their paths name from the root, in place of those a previous call put. With a snapshot from `submitWithSnapshot(form)`, read paths in the saved submission and skip issues whose node has left the form or submits a different value (`Object.is`). Without one, capture the current tree before reading the reply. Each issue goes on the deepest included node its path names, through a child's own key, and an item's index among the items its array submits or its `{ key }`, the key its value holds at `identity` (the form's key without `identity`), replaced by the item's own `{ key }`; of a `{ key, index }`, the index names the item when its value holds the key, or without `identity`; the rest of the path is kept, so that what names a node left out lands on the nearest node submitted above it. An issue then follows its node, an item moved taking it along; it is shown after the other issues of its node, holds `parsed` of its node and of every ancestor in error unless it is a warning, and starts, holds back or aborts no validator. It is dropped for good the first time the issues of its node are computed, read or watched, while the node submits another value than when the issue was put there (`Object.is`, a node left out included): a write set back within one batch, or before anything read them, drops nothing, as a view never sees it. A `reset` of its node or of an ancestor drops it too, and so does the next call: `placeIssues(form, [])` drops them all.

```ts
export declare function placeIssues(form: Root<unknown>, issues: readonly Issue[]): void;
```

| Contract | Value |
|---|---|
| `@mutates` | form |
| `@sharing` | structural |
| `@complexity` | O(n + i × d × p + i × r) (n = nodes, whose submitted value it reads, and the segments of `identity` read in each item, i = issues, those it drops included, d = depth of the form, p = length of a path, r = nodes that what the node of an issue submits depends on, walked to refuse a cycle), plus the notifications of the graph |
| `@throws` | TypeError when `form` is not the root of a form, or `issues` not a list of issues, each with a code and a path; nothing put |
| `@throws` | RangeError above the form's `maxItems` issues (10,000 by default) or 1,000,000 path segments in total. Neither case changes the issues already placed. |
| `@throws` | what a getter of `issues` throws, each issue read once; nothing put |
| `@throws` | what the graph's `batch` throws: the errors of listeners, or a `TypeError` when called by a computation of the form's graph |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
const form = createForm(group({ email: field('ada@example.org') }));
submitWithSnapshot(form);
placeIssues(form, [{ code: 'app.email_taken', path: ['email'] }]);
form.children.email.issues.get() // [{ code: 'app.email_taken', path: ['email'] }]
```

### `submitWithSnapshot`

A function.

Calls `form.submit()` and, on success, remembers the inputs and row order before schema transformations for `placeIssues`. After a pending check, call again and send only a successful result. A failure keeps the last snapshot. A successful ordinary submission or a root reset clears it. Keep field values immutable and ignore replies to older requests.

```ts
export declare function submitWithSnapshot<Output>(form: Root<Output>): Result<Output, readonly Issue[]>;
```

| Contract | Value |
|---|---|
| `@mutates` | form |
| `@sharing` | structural |
| `@complexity` | O(n) (n = nodes), plus the computations and notifications of submission |
| `@throws` | TypeError unless `form` is the root of a form |
| `@throws` | what submitting or reading the inputs throws |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
const form = createForm(field('Ada'));
submitWithSnapshot(form) // { ok: true, value: 'Ada' }
```

## `@yaltaan/form/draft`

### `parseDraft`

A function.

Reads a stored draft without writing to the form. Use a versioned schema whose latest output holds the complete raw value, including omitted fields. Pass a success to `form.reset` unchanged. Use stable data and pure callbacks. After parsing, check the form's array limits and identities, up to 10,000 items in total. Every repeated key gets rules.unique at its numeric position and identity path under raw. A blank key or undefined root gets schema.refinement. Stop after 1,000 issues and an overflow notice. A throwing callback gives schema.unreadable.

```ts
export declare function parseDraft<Raw>(form: FormNode<Raw, unknown> & {
    readonly graph: Graph;
}, schema: Schema<unknown, {
    readonly version: number;
    readonly raw: NoInfer<Raw>;
}>, input: unknown): Result<Raw, readonly Issue[]>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = slots and identity segments visited), plus schema costs and copying issue paths. With `identity`, numeric keys chosen to collide in a `Map` can make key checks quadratic. |
| `@throws` | TypeError unless `form` is a form root and `schema` is a synchronous schema from `@yaltaan/schema` |
| `@since` | 0.3 |
| `@stable` | yes |
