# `@yaltaan/angular`

Written by `node scripts/check-contract-tags.ts --update` from the contract tags of the published declarations ([ADR 0012](../adr/0012-contract-tag-checker.md)); never edited by hand: the verification gate fails when this folder differs from what the tags give.

## `@yaltaan/angular`

It also names the types of other entries that it gives: `Err`, `Ok`, `Result` of [`@yaltaan/core/result`](core.md#yaltaancoreresult); `Issue`, `IssueFormatter`, `IssueSeverity` of [`@yaltaan/core/issue`](core.md#yaltaancoreissue); `KeySegment`, `PathSegment` of [`@yaltaan/core/path`](core.md#yaltaancorepath).

### `BindFieldOptions`

A type.

What a field's application shows alongside its input.

```ts
export interface BindFieldOptions {
    /**
     * The description ID. Read an Angular signal for each change that should update it after rendering.
     * @supplied
     */
    readonly describedBy: () => string;
    /**
     * Visible errors without warnings. Read Angular signals for changes to the list or its visibility.
     * @supplied
     */
    readonly errors: () => readonly Issue[];
    /** Read nonempty values of a single select as numbers. Use finite decimal values. */
    readonly numeric?: boolean;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

#### `BindFieldOptions.describedBy`

A supplied member.

The description ID. Read an Angular signal for each change that should update it after rendering.

```ts
readonly describedBy: () => string;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

#### `BindFieldOptions.errors`

A supplied member.

Visible errors without warnings. Read Angular signals for changes to the list or its visibility.

```ts
readonly errors: () => readonly Issue[];
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

### `FromNodeOptions`

A type.

The options of `fromNode` and `signalsOf`.

```ts
export interface FromNodeOptions {
    /** The injector whose destruction ends the subscriptions; that of the current injection context by default. */
    readonly injector?: Injector;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `NodeSignals`

A type.

Each state of a node of `@yaltaan/form` as a signal, `items` of an array included; `children` of a group, the same for each child except symbol keys, which the form ignores.

```ts
export type NodeSignals<N> = {
    readonly [K in Extract<keyof N, State>]: N[K] extends ReadableNode<unknown> ? Signal<Value<N[K]['get']>> : never;
} & (N extends {
    readonly children: infer C;
} ? {
    readonly children: {
        readonly [K in keyof C as K extends symbol ? never : K]: NodeSignals<C[K]>;
    };
} : unknown);
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `ValidateRulesOptions`

A type.

The options of `validateRules`.

```ts
export interface ValidateRulesOptions {
    /**
     * Builds the message of the error of an issue; the issue's code by default, as `refine` of `@yaltaan/rules` does.
     * Called once per retained error, when Angular computes the errors.
     * @supplied
     */
    readonly format?: IssueFormatter;
    /**
     * The current index of the element a `{ key }` names, in the list at `parent`, from the values the rule read: for a
     * rule of the application whose keys come without an `index`, on which an error stops at the list that holds the
     * element otherwise, and a field so named is not marked as required. Called for each `{ key }` of each issue and
     * required path, up to some thousands of times a check on a list a user fills: a search through the list makes the
     * check quadratic, where a map of the keys built once per list does not.
     * @supplied
     */
    readonly resolveKey?: (segment: KeySegment, parent: Path, values: unknown) => number | undefined;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

#### `ValidateRulesOptions.format`

A supplied member.

Builds the message of the error of an issue; the issue's code by default, as `refine` of `@yaltaan/rules` does. Called once per retained error, when Angular computes the errors.

```ts
readonly format?: IssueFormatter;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

#### `ValidateRulesOptions.resolveKey`

A supplied member.

The current index of the element a `{ key }` names, in the list at `parent`, from the values the rule read: for a rule of the application whose keys come without an `index`, on which an error stops at the list that holds the element otherwise, and a field so named is not marked as required. Called for each `{ key }` of each issue and required path, up to some thousands of times a check on a list a user fills: a search through the list makes the check quadratic, where a map of the keys built once per list does not.

```ts
readonly resolveKey?: (segment: KeySegment, parent: Path, values: unknown) => number | undefined;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

### `bindField`

A function.

Connects a native control to the field that `node` gives. Call once in the directive's injection context. A checkbox writes a boolean. An empty number writes null. Text, dates and single selects write strings by default. Bad input writes NaN even for a date. Choose a raw type that admits those values and a schema that rejects NaN. Blur and Enter with any modifiers recheck unreadable entries and touch the field. Selects match the exact spelling first, then the first numerically equal option in numeric mode. A replacement field never inherits a partial edit. Read Angular signals for changes to the field, description or errors. After rendering the control shows the value, required state and description, with aria-invalid true for visible errors. Destroying the directive ends the binding. A native form reset restores the current node value in a later task unless canceled.

```ts
export declare function bindField(element: HTMLInputElement | HTMLSelectElement, node: () => AnyFieldNode, options: BindFieldOptions): void;
```

| Contract | Value |
|---|---|
| `@mutates` | element |
| `@mutates` | node |
| `@sharing` | none |
| `@complexity` | O(n) per numeric selection (n = options), O(1) otherwise, plus DOM operations, decimal conversions, node operations and supplied functions |
| `@throws` | Error (NG0203) outside an injection context, or what an option getter throws. Angular handles errors from effects and listeners |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
bindField(inject(ElementRef).nativeElement, this.field, { describedBy: this.id, errors: this.errors });
```

### `fromNode`

A function.

A signal that follows `node`: its value, computed when the signal is read, and what it throws. Subscribed to the node until the current or supplied injector is destroyed. Destruction stops notifications. A pending read can still compute from the current node. An overloaded getter gives `unknown`.

```ts
export declare function fromNode<N extends ReadableNode<unknown>>(node: N, options?: FromNodeOptions): Signal<Value<N['get']>>;
```

| Contract | Value |
|---|---|
| `@mutates` | node |
| `@sharing` | structural |
| `@complexity` | O(1) plus the subscription and the cost of the node on a read |
| `@throws` | Error (NG0203) when called outside an injection context without `injector` |
| `@throws` | what the subscription throws, or what the node throws on a signal read |
| `@throws` | Error (NG0205, NG0911) when the injector, or the component, is already destroyed; nothing subscribed |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
const total = fromNode(graph.derived([price], (value) => value * 2)); // in a component's field
```

### `signalsOf`

A function.

Each state of `node`, a node of `@yaltaan/form`, as a signal that `fromNode` makes on its first read, shown as the form gives it: `dirty` on a read-only node too, where Angular hides it, and nothing hidden on a node left out of the submission. The lazy properties cannot be replaced. A group's children are made on the first read of `children`. An array's `items` signals the item nodes. Call `signalsOf` on each in turn. Each subscription ends with the injector of the call, which is captured then, so that a template may read a state for the first time. Each call subscribes anew, until that injector is destroyed: call it once per node, in a constructor or a field initializer, an item's in the component of its row, so that a row removed takes its subscriptions with it; views made in a `computed` over `items` would pile up the subscriptions of every item ever shown.

```ts
export declare function signalsOf<N extends ReadableFormNode>(node: N, options?: FromNodeOptions): NodeSignals<N>;
```

| Contract | Value |
|---|---|
| `@mutates` | node |
| `@sharing` | structural |
| `@complexity` | O(1), and O(c) on the first read of `children` (c = children of the group) |
| `@throws` | what a state subscription or signal read throws, including an injector destroyed before the first read |
| `@throws` | Error (NG0203) when called outside an injection context without `injector` |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
const email = signalsOf(form.children.email); // email.issues(), email.dirty() in the template
```

### `validateRules`

A function.

The rules, in the schema function of Signal Forms' `form`, on the value at `path`: their issues but warnings, each an error of kind its code, placed on the field its path names, by a validator of that field when a target of the rule names it, otherwise as a tree error at `path` on the deepest field that exists on the way; the fields that `required` of a rule names marked as required, which adds no error of Angular's (the rule's issue says what is missing), where a target of the rule names them, `anyElement` or an index standing for each item: Angular marks only a field named when the schema is defined, so that a field a rule requires under a target, not at one, is not marked. A rule reads, and is checked again for, only the values its `reads` declare, each down to its first index or `anyElement`, the list then read whole; a field built or removed on the way of one of its issues places it again, without checking. It reads what Angular holds, hidden and disabled fields included, whose errors Angular does not show. Up to 1,000 errors per rule, then `rules.too_many_issues`, as `checkRules` gives. Angular lists the errors of a field's validators in the order the schema function adds them, then the tree errors.

```ts
export declare function validateRules<TValue, TPathKind extends PathKind = PathKind.Root>(path: SchemaPath<TValue, SchemaPathRules.Supported, TPathKind>, rules: readonly Rule[], options?: ValidateRulesOptions): void;
```

| Contract | Value |
|---|---|
| `@mutates` | path |
| `@sharing` | none |
| `@complexity` | O(r × d) to define for fixed path depth and key length (r = rules, d = paths per rule). A check costs that of the rule, a scan of its issue list through the first excess error, O(d) reads and O(k) (k = segments of its issues and required paths), a call of `resolveKey` for each that is a `{ key }`, with a copy of the path before it; then a lookup per field a target names, and for each field below `path` a filter of the issues left as tree errors |
| `@throws` | TypeError when `rules` is not an array of rules |
| `@throws` | RangeError for a rule returning an invalid issue count or over 1,000,000 issues |
| `@throws` | Error when called outside a schema function of Signal Forms |
| `@throws` | what a rule, `format` or `resolveKey` throws, unchanged, when Angular computes the errors or the required fields; TypeError when `resolveKey` returns something else than an index, -1 or undefined |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
form(model, (path) => validateRules(path, [allOrNone([['number'], ['signedOn']])]), { injector })
```
