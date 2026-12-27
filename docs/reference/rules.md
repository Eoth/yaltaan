# `@yaltaan/rules`

Written by `node scripts/check-contract-tags.ts --update` from the contract tags of the published declarations ([ADR 0012](../adr/0012-contract-tag-checker.md)); never edited by hand: the verification gate fails when this folder differs from what the tags give.

## `@yaltaan/rules`

It also names the types of other entries that it gives: `Issue`, `IssueSeverity`, `StandardIssue`, `StandardPathSegment` of [`@yaltaan/core/issue`](core.md#yaltaancoreissue); `KeySegment`, `PathSegment` of [`@yaltaan/core/path`](core.md#yaltaancorepath); `StandardOptions`, `StandardProps`, `StandardResult`, `StandardSchema`, `StandardTypes` of [`@yaltaan/schema`](schema.md#yaltaanschema).

### `AggregateOptions`

A type.

How to fold the nonblank values at a path in a list. The element itself is the default.

```ts
export interface AggregateOptions<T> {
    readonly at?: Path;
    readonly initial: T;
    /**
     * Called in index order for each nonblank value. Leave both arguments unchanged.
     * @supplied
     */
    readonly reduce: (this: void, accumulator: T, value: unknown) => T;
    /**
     * Called once after the fold, with the initial value if nothing contributed. Skipped on an oversized list.
     * @supplied
     */
    readonly check: (this: void, result: T) => boolean;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

#### `AggregateOptions.check`

A supplied member.

Called once after the fold, with the initial value if nothing contributed. Skipped on an oversized list.

```ts
readonly check: (this: void, result: T) => boolean;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

#### `AggregateOptions.reduce`

A supplied member.

Called in index order for each nonblank value. Leave both arguments unchanged.

```ts
readonly reduce: (this: void, accumulator: T, value: unknown) => T;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

### `Condition`

A type.

What a rule's condition reads, and what it says of those values.

```ts
export interface Condition {
    /** The paths whose values `when` is given. */
    readonly reads: readonly Path[];
    /**
     * Given the value of each path of `reads`, in order, and `undefined` for an absent one; called once per check.
     * @supplied
     */
    readonly when: (this: void, ...values: readonly unknown[]) => boolean;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

#### `Condition.when`

A supplied member.

Given the value of each path of `reads`, in order, and `undefined` for an absent one; called once per check.

```ts
readonly when: (this: void, ...values: readonly unknown[]) => boolean;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

### `EachOptions`

A type.

The options of `unique` and `each`: the field of an element that holds its stable key, so that a path names the element by `{ key, index }`, or just by index for a blank or absent key.

```ts
export interface EachOptions {
    readonly identity?: Path;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `ElementSegment`

A type.

How a path of `unique` or `each` names an element whose `identity` holds a key: by that key, which follows it when the list is reordered, and by where it stood in the list the rule read, for a form engine that reaches the elements by their index. Read `index` with those values only: another list may hold another element there.

```ts
export interface ElementSegment extends KeySegment {
    readonly index: number;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `ListSource`

A type.

The elements of a list that count: those whose value at `at`, the element itself without it, is not blank and passes `where`. A callback never meets a blank value, and the rule declares what it reads.

```ts
export interface ListSource {
    readonly list: Path;
    readonly at?: Path;
    /**
     * Whether this value counts; every value that is not blank without it. Called once per element whose value is not
     * blank.
     * @supplied
     */
    readonly where?: (this: void, value: unknown) => boolean;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

#### `ListSource.where`

A supplied member.

Whether this value counts; every value that is not blank without it. Called once per element whose value is not blank.

```ts
readonly where?: (this: void, value: unknown) => boolean;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

### `OrderedOptions`

A type.

The options of `ordered`.

```ts
export interface OrderedOptions {
    /** Refuses equal values too. */
    readonly strict?: boolean;
    /**
     * Negative when `start` comes first, as for `Array.prototype.sort`; for what `<` cannot order, such as Temporal.
     * Called once if both values are present and nonblank.
     * @supplied
     */
    readonly compare?: (this: void, start: unknown, end: unknown) => number;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

#### `OrderedOptions.compare`

A supplied member.

Negative when `start` comes first, as for `Array.prototype.sort`; for what `<` cannot order, such as Temporal. Called once if both values are present and nonblank.

```ts
readonly compare?: (this: void, start: unknown, end: unknown) => number;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

### `RefineOptions`

A type.

The options of `refine`.

```ts
export interface RefineOptions<O = unknown> {
    /**
     * Called once per blocking rule issue to build its message. Defaults to the issue code.
     * @supplied
     */
    readonly format?: (this: void, issue: Issue) => string;
    /**
     * Called for every keyed segment reached, including one with an index. Defaults to that index. Returning -1 or
     * undefined stops the path at the list. The third argument is the accepted value of this validation.
     * @supplied
     */
    readonly resolveKey?: (this: void, segment: KeySegment, parent: Path, value: O) => number | undefined;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

#### `RefineOptions.format`

A supplied member.

Called once per blocking rule issue to build its message. Defaults to the issue code.

```ts
readonly format?: (this: void, issue: Issue) => string;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

#### `RefineOptions.resolveKey`

A supplied member.

Called for every keyed segment reached, including one with an index. Defaults to that index. Returning -1 or undefined stops the path at the list. The third argument is the accepted value of this validation.

```ts
readonly resolveKey?: (this: void, segment: KeySegment, parent: Path, value: O) => number | undefined;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

### `Requirement`

A type.

One required field, the leaf rule that requires it, and its inputs. Paths start at the root. Values and contexts are shared with the caller and can contain sensitive data.

```ts
export interface Requirement {
    readonly path: Path;
    readonly rule: string;
    readonly values: readonly Evidence[];
    readonly contexts: readonly unknown[];
}
```

| Contract | Value |
|---|---|
| `@since` | 0.3 |
| `@stable` | yes |

### `Rule`

A type.

A stateless check across fields, its declared reads and its targets. Test an application rule with `assertDeclaredReads` on inputs that exercise each branch.

```ts
export interface Rule {
    /** Identifier for `explainRequired`. A built-in that can require a field uses its issue code. */
    readonly name?: string;
    /** What the rule reads. A path covers what is under it; `anyElement` stands for every element of a list. */
    readonly reads: readonly Path[];
    /** Where the rule can place an issue, `rules.too_many_issues` aside; `anyElement` as in `reads`. */
    readonly targets: readonly Path[];
    /**
     * Report issues on declared targets, except for the overflow marker at the root. Return an empty list when
     * the rule holds. Leave the values unchanged.
     * @pure
     * @sharing structural
     * @complexity O(k) for a rule of this package (k = what its function states), plus the cost of its callbacks
     * @throws what a callback or getter throws, unchanged
     * @throws RangeError for an invalid issue count or path length in a composition
     */
    readonly check: (values: unknown) => readonly Issue[];
    /**
     * The fields the rule needs, filled or not: it can hold with this one filled, and cannot with it blank, whatever
     * becomes of the fields still blank. A blank one gets an issue unless a limit ends the check. Omit to require none.
     * @pure
     * @sharing structural
     * @complexity O(k) for a rule of this package (k = what its function states), plus the cost of its callbacks
     * @throws what a callback or getter throws, unchanged
     */
    readonly required?: (values: unknown) => readonly Path[];
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

#### `Rule.check`

A member.

Report issues on declared targets, except for the overflow marker at the root. Return an empty list when the rule holds. Leave the values unchanged.

```ts
readonly check: (values: unknown) => readonly Issue[];
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(k) for a rule of this package (k = what its function states), plus the cost of its callbacks |
| `@throws` | what a callback or getter throws, unchanged |
| `@throws` | RangeError for an invalid issue count or path length in a composition |

#### `Rule.required`

A member.

The fields the rule needs, filled or not: it can hold with this one filled, and cannot with it blank, whatever becomes of the fields still blank. A blank one gets an issue unless a limit ends the check. Omit to require none.

```ts
readonly required?: (values: unknown) => readonly Path[];
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(k) for a rule of this package (k = what its function states), plus the cost of its callbacks |
| `@throws` | what a callback or getter throws, unchanged |

### `RuleIssue`

A type.

A failure reported by a built-in rule. Two codes signal that a check reached its limit. A minor release may add a code or an optional parameter. It cannot remove or rename an existing code or parameter or change its meaning. Handle new codes with a default branch.

- `rules.required_if`: the condition holds, and this field is blank; - `rules.all_or_none`: another field of the group is filled, and this one is blank; - `rules.at_least`, `rules.exactly`: `count` of the fields or elements count, under `minimum` or not `expected`; - `rules.at_most`: more fields or elements count than the maximum; - `rules.aggregate`: the folded value fails its check; - `rules.mutually_exclusive`: another field of the group is filled, and so is this one; - `rules.unique`: another element of the list has the same key; - `rules.ordered`: the end comes first, ties in strict mode or cannot be compared with the start; - `rules.too_large`: the list has more than `maximum` elements, none of them read; - `rules.too_many_issues`: the next error after `maximum` becomes this final marker at the root.

```ts
export type RuleIssue = {
    readonly code: 'rules.required_if';
    readonly path: Path;
} | {
    readonly code: 'rules.all_or_none';
    readonly path: Path;
} | {
    readonly code: 'rules.aggregate';
    readonly path: Path;
} | {
    readonly code: 'rules.at_most';
    readonly path: Path;
    readonly params: {
        readonly maximum: number;
        readonly count: number;
    };
} | {
    readonly code: 'rules.at_least';
    readonly path: Path;
    readonly params: {
        readonly minimum: number;
        readonly count: number;
    };
} | {
    readonly code: 'rules.exactly';
    readonly path: Path;
    readonly params: {
        readonly expected: number;
        readonly count: number;
    };
} | {
    readonly code: 'rules.mutually_exclusive';
    readonly path: Path;
} | {
    readonly code: 'rules.unique';
    readonly path: Path;
} | {
    readonly code: 'rules.ordered';
    readonly path: Path;
} | {
    readonly code: 'rules.too_large';
    readonly path: Path;
    readonly params: {
        readonly maximum: number;
    };
} | {
    readonly code: 'rules.too_many_issues';
    readonly path: Path;
    readonly params: {
        readonly maximum: number;
    };
};
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `UniqueOptions`

A type.

The options of `unique`.

```ts
export interface UniqueOptions extends EachOptions {
    /**
     * What is compared, from the value at `at`, which is not blank: `(email) => (typeof email === 'string' ?
     * email.toLowerCase() : email)`. A blank answer is not compared either. Called once per nonblank value visited.
     * @supplied
     */
    readonly by?: (this: void, value: unknown) => unknown;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

#### `UniqueOptions.by`

A supplied member.

What is compared, from the value at `at`, which is not blank: `(email) => (typeof email === 'string' ? email.toLowerCase() : email)`. A blank answer is not compared either. Called once per nonblank value visited.

```ts
readonly by?: (this: void, value: unknown) => unknown;
```

| Contract | Value |
|---|---|
| `@supplied` | yes |

### `aggregate`

A function.

Fold a list from left to right. A failed check gives the list one `rules.aggregate`. A missing list is empty.

```ts
export declare function aggregate<T>(list: Path, options: AggregateOptions<T>): Rule;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(e) (e = elements, each read by its own path), times the cost of the reducer, plus the final check |
| `@throws` | TypeError for an invalid path, reducer or check |
| `@throws` | what a getter or callback throws, unchanged |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
aggregate(['parts'], { initial: 0, reduce: (n, x) => typeof x === 'number' ? n + x : NaN, check: n => n === 100 })
```

### `allOrNone`

A function.

Fields given together or not at all: when some are filled, each blank one gets `rules.all_or_none`. A field is required once another one is filled, and stays so when it is filled too.

```ts
export declare function allOrNone(paths: readonly Path[]): Rule;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(k) (k = number of paths, each of its own length) |
| `@throws` | TypeError when there are fewer than two paths, or a path is not an array of names and indexes |
| `@throws` | what a getter or iterator throws, unchanged |
| `@since` | 0.2 |
| `@stable` | yes |

**Example**

```ts
allOrNone([['number'], ['signedOn']]).check({ number: 'C-1' }) // an issue at ['signedOn']
```

### `anyElement`

A constant.

In a path a rule declares, every element of the list before it: `['contacts', anyElement, 'email']`.

```ts
export declare const anyElement: KeySegment;
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `assertDeclaredReads`

A function.

Runs a rule on views of plain records and arrays. Throws for undeclared reads or writes on those views. It checks both walks up to their respective limits, including reads of returned issues and paths by an enclosing rule. Not seen: a branch these values do not take, what a closure reads, the inside of a Date, a Map or a class instance, and a decision on a value a declared path only goes through (`values.a === 5` where `['a', 'b']` is declared). Two paths to one object are two views, so that they compare as different here.

```ts
export declare function assertDeclaredReads(rule: Rule, values: unknown): void;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(r × d × l) (r = reads and visits, d = declarations along the active branch, l = longest path length) |
| `@throws` | Error for an undeclared read or a write through a tracked view |
| `@throws` | what the rule or a getter throws, unchanged |
| `@since` | 0.2 |
| `@stable` | yes |

**Example**

```ts
assertDeclaredReads({ ...ordered(['a'], ['b']), reads: [] }, { a: 1, b: 2 }) // throws
```

### `atLeast`

A function.

At least `n` of these fields are filled, each blank one getting `rules.at_least`; or at least `n` elements of a list count, the list getting the issue. Every field is required when `n` is their number, and the list from 1 on. Monotonic: filling one more field, or adding an element that counts, never creates an issue, but for a list that passes the limit of 1,000,000 elements.

```ts
export declare function atLeast(n: number, source: readonly Path[] | ListSource): Rule;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(k) (k = number of paths, each of its own length), or O(e) (e = number of elements, each read by its own path) times the cost of `where` |
| `@throws` | TypeError unless `n` is a nonnegative safe integer, a field group has at least one and at least `n` paths, paths contain only names and indexes, and any supplied predicate is callable |
| `@throws` | what `where` or a getter throws, unchanged |
| `@since` | 0.2 |
| `@stable` | yes |

**Example**

```ts
atLeast(1, [['phone'], ['email']]).check({}) // an issue at ['phone'] and one at ['email']
```

### `atMost`

A function.

At most `n` fields or list elements count. Over the limit every filled field or the list gets `rules.at_most`.

```ts
export declare function atMost(n: number, source: readonly Path[] | ListSource): Rule;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(k) (k = paths, each of its own length), or O(e) (e = elements) times the cost of the path and predicate |
| `@throws` | TypeError unless `n` is a nonnegative safe integer, a field group has at least one and at least `n` paths, paths contain only names and indexes, and any supplied predicate is callable |
| `@throws` | what a getter or predicate throws, unchanged |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
atMost(1, [['phone'], ['email']]).check({ phone: '1', email: 'a' })
```

### `checkRules`

A function.

In rule order, keep the first 1,000 warnings and 1,000 errors. The next error becomes a final `rules.too_many_issues` at the root and ends the check.

```ts
export declare function checkRules(rules: readonly Rule[], values: unknown): readonly Issue[];
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(r) (r = cost of the rules); memory bounded by 2,001 issues |
| `@throws` | what a rule or a getter of the values throws, unchanged |
| `@throws` | RangeError for an invalid issue count or path length in a composition |
| `@since` | 0.2 |
| `@stable` | yes |

**Example**

```ts
checkRules([atLeast(1, [['a']])], { a: 1 }) // []
```

### `each`

A function.

Applies `rules` to every element of a list, as if each element were the values: their paths are relative to it, and an issue or a required path comes back with the path of the element in front. A path that holds no array has no element. Holes are skipped. An own `undefined` is an element. Lists nest.

```ts
export declare function each(list: Path, rules: readonly Rule[], options?: EachOptions): Rule;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(e × r) (e = number of elements, r = cost of the rules on one, and the length of its path) |
| `@throws` | TypeError when `rules` is not an array of rules, or a path is not an array of names and indexes |
| `@throws` | what a rule or a getter throws, unchanged |
| `@throws` | RangeError for invalid lengths, over 1,000,000 issues from one check or over 1,000,000 path segments across the issues retained by this check, including prefixes |
| `@since` | 0.2 |
| `@stable` | yes |

**Example**

```ts
const taxed = requiredIf({ reads: [['taxable']], when: (taxable) => taxable === true }, [['rate']]);
each(['products'], [taxed]).check({ products: [{ taxable: true }] }) // an issue at ['products', 0, 'rate']
```

### `exactly`

A function.

Exactly `n` of these fields are filled: under it, each blank one gets `rules.exactly`, over it, each filled one; or exactly `n` elements of a list count, the list getting the issue. What it requires is as for `atLeast`.

```ts
export declare function exactly(n: number, source: readonly Path[] | ListSource): Rule;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(k) (k = number of paths, each of its own length), or O(e) (e = number of elements, each read by its own path) times the cost of `where` |
| `@throws` | TypeError unless `n` is a nonnegative safe integer, a field group has at least one and at least `n` paths, paths contain only names and indexes, and any supplied predicate is callable |
| `@throws` | what `where` or a getter throws, unchanged |
| `@since` | 0.2 |
| `@stable` | yes |

**Example**

```ts
exactly(1, { list: ['contacts'], at: ['primary'], where: (primary) => primary === true })
```

### `explainRequired`

A function.

The same fields as `requiredPaths`, including duplicates, with the rule, the inputs that decided and any bound contexts. A custom rule contributes its name (or "custom") and the enclosing conditions. No issue is needed.

```ts
export declare function explainRequired(rules: readonly Rule[], values: unknown): readonly Requirement[];
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(r) (r = work of deriving the requirements and copying their evidence, including path prefixes) |
| `@throws` | what a rule or getter throws, unchanged |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
explainRequired([allOrNone([['a'], ['b']])], { a: 1 })
```

### `mutuallyExclusive`

A function.

At most one field of a group is filled: when two or more are, each filled one gets `rules.mutually_exclusive`.

```ts
export declare function mutuallyExclusive(paths: readonly Path[]): Rule;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(k) (k = number of paths, each of its own length) |
| `@throws` | TypeError when there are fewer than two paths, or a path is not an array of names and indexes |
| `@throws` | what a getter or iterator throws, unchanged |
| `@since` | 0.2 |
| `@stable` | yes |

**Example**

```ts
mutuallyExclusive([['a'], ['b']]).check({ a: 1, b: 2 }) // an issue at ['a'] and one at ['b']
```

### `ordered`

A function.

`start` does not come after `end`: `end` gets `rules.ordered`, and so it does when the two cannot be compared, since a rule that cannot tell must not pass. Numbers and bigints compare by value, dates by time, strings by code unit, the order of fixed-width YYYY-MM-DD dates. Supply `compare` for other types. Either blank skips the comparison.

```ts
export declare function ordered(start: Path, end: Path, { strict, compare }?: OrderedOptions): Rule;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(1) (the two paths, each of its own length), plus the cost of `compare` |
| `@throws` | TypeError when a path is not an array of names and indexes, or `compare` is not a function |
| `@throws` | what `compare` or a getter throws, unchanged |
| `@since` | 0.2 |
| `@stable` | yes |

**Example**

```ts
ordered(['from'], ['to']).check({ from: 2, to: 1 }) // [{ code: 'rules.ordered', path: ['to'] }]
```

### `refine`

A function.

Run rules on the output of a successful Standard Schema v1 validation. The returned schema validates asynchronously when the underlying schema does. Only errors become Standard Schema issues. Use `checkRules` to see warnings.

```ts
export declare function refine<I, O>(schema: StandardSchema<I, O>, rules: readonly Rule[], options?: RefineOptions<NoInfer<O>>): StandardSchema<I, O>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(r) to build (r = number of rules), plus schema, rules and issue conversion on each validation |
| `@throws` | TypeError when `schema` has no `~standard` interface, `rules` is not an array of rules, or `format` or `resolveKey` is not a function, or returns an invalid result |
| `@throws` | what a rule, getter, `format`, `resolveKey` or `schema` throws, unchanged |
| `@throws` | RangeError for an invalid issue count or path length in a composition |
| `@since` | 0.2 |
| `@stable` | yes |

**Example**

```ts
refine(object({ a: optional(string()), b: optional(string()) }), [allOrNone([['a'], ['b']])])
```

### `requiredIf`

A function.

`paths` are required while the condition holds: a blank one gets `rules.required_if`. Blank is `undefined`, `null`, an empty string or an empty array; `0` and `false` are values.

```ts
export declare function requiredIf(condition: Condition, paths: readonly Path[]): Rule;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(k) (k = number of paths and reads, each of its own length), plus the cost of `when` |
| `@throws` | TypeError for empty reads or targets, an invalid path or a missing or non-callable condition |
| `@throws` | what `when` or a getter throws, unchanged |
| `@since` | 0.2 |
| `@stable` | yes |

**Example**

```ts
const rule = requiredIf({ reads: [['country']], when: (country) => country === 'FR' }, [['siren']]);
rule.check({ country: 'FR' }) // [{ code: 'rules.required_if', path: ['siren'] }]
```

### `requiredPaths`

A function.

The fields these values require, derived from the rules and never written into them: what a form marks as required. In the order of the rules, up to 1,000: a field two rules require comes twice. It shows, and `checkRules` decides.

```ts
export declare function requiredPaths(rules: readonly Rule[], values: unknown): readonly Path[];
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(r) (r = cost of the rules); memory bounded by 1,000 paths |
| `@throws` | what a rule or a getter of the values throws, unchanged |
| `@since` | 0.2 |
| `@stable` | yes |

**Example**

```ts
requiredPaths([allOrNone([['a'], ['b']])], { a: 1 }) // [['b']]
```

### `ruleCycle`

A function.

The first closed walk of distinct named rules, first name repeated at the end, or undefined. A target leads to any other rule reading it, an ancestor or a descendant. Indexes can name keyed elements. A wildcard read includes the length of the list. All cases participate, even mutually exclusive ones. This diagnostic on declarations runs no check and never blocks validation.

```ts
export declare function ruleCycle(named: Readonly<Record<string, Rule>>): readonly string[] | undefined;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | none |
| `@complexity` | O(d × d) (d = rules and declared paths, each of its own length), linear space in the number of rules |
| `@throws` | what a getter of the declarations throws, unchanged |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
ruleCycle({ forward: ordered(['a'], ['b']), back: ordered(['b'], ['a']) }) // ['forward','back','forward']
```

### `unique`

A function.

No two elements of a list have the same value at `at`, the element itself when it is empty, compared by SameValueZero and, for strings, on the first 16,000 code units. Skip blanks before and after `by`. Mark the first two matches together, then each repeat, until the error limit.

```ts
export declare function unique(list: Path, at: Path, { by, identity: given }?: UniqueOptions): Rule;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(e) (e = number of elements, each read and named by its own path), times the cost of `by` |
| `@throws` | TypeError when `by` is not a function, or a path is not an array of names and indexes |
| `@throws` | what `by` or a getter throws, unchanged |
| `@since` | 0.2 |
| `@stable` | yes |

**Example**

```ts
unique(['tags'], []).check({ tags: ['a', 'a'] }) // an issue at ['tags', 0] and one at ['tags', 1]
```

### `when`

A function.

Check just the case matching the discriminant by SameValueZero, none if absent from the map. All cases declare their reads and targets up front. An absent field selects the undefined key.

```ts
export declare function when(discriminant: Path, cases: ReadonlyMap<CaseKey, readonly Rule[]>): Rule;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(k) (k = cases, rules and their declarations) to build, plus the path and selected rules on a check |
| `@throws` | TypeError for an invalid path, nonprimitive case key or invalid list of rules |
| `@throws` | what a getter or rule throws, unchanged |
| `@throws` | RangeError for an invalid issue count or path length in a composition |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
when(['country'], new Map([['FR', [atLeast(1, [['siren']])]]]))
```

### `withContext`

A function.

Bind immutable application context at construction. Build again for a new context. The result declares exactly what the built rule reads and targets.

```ts
export declare function withContext<T>(context: T, build: (context: T) => Rule): Rule;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(1) plus the cost of the builder and, on a check, the built rule |
| `@throws` | TypeError for an invalid rule |
| `@throws` | what the builder, a getter or the rule throws, unchanged |
| `@since` | 0.3 |
| `@stable` | yes |

**Example**

```ts
withContext({ limit: 3 }, ({ limit }) => atMost(limit, { list: ['contacts'] }))
```
