# `@yaltaan/schema`

Written by `node scripts/check-contract-tags.ts --update` from the contract tags of the published declarations ([ADR 0012](../adr/0012-contract-tag-checker.md)); never edited by hand: the verification gate fails when this folder differs from what the tags give.

## `@yaltaan/schema`

It also names the types of other entries that it gives: `Clock` of [`@yaltaan/core/async`](core.md#yaltaancoreasync); `Err`, `Ok`, `Result` of [`@yaltaan/core/result`](core.md#yaltaancoreresult); `StandardIssue`, `StandardPathSegment` of [`@yaltaan/core/issue`](core.md#yaltaancoreissue).

### `ArrayOptions`

A type.

Bounds on the number of elements of an array. The read limit applies independently.

```ts
export interface ArrayOptions {
    readonly minLength?: number;
    readonly maxLength?: number;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `AsyncSchema`

A type.

A completed schema with independent asynchronous checks. Read it with `parseAsync` or Standard Schema.

```ts
export interface AsyncSchema<I = unknown, O = I> extends StandardSchema<I, O> {
    readonly '~standard': {
        readonly version: 1;
        readonly vendor: string;
        /**
         * Reads the whole value with default options and uses issue codes as messages.
         * @pure
         * @sharing structural
         * @complexity O(n) (n = checks), plus the local read, predicates and conversion of issue paths
         * @throws what the read or a check throws or rejects with, as a rejection
         */
        readonly validate: (input: unknown, options?: StandardOptions) => Promise<StandardResult<O>>;
        readonly types?: StandardTypes<I, O> | undefined;
    };
    readonly '~base': Schema<I, O>;
    readonly '~checks': readonly Required<Check<O>>[];
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

#### `AsyncSchema.~standard.validate`

A member.

Reads the whole value with default options and uses issue codes as messages.

```ts
readonly validate: (input: unknown, options?: StandardOptions) => Promise<StandardResult<O>>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = checks), plus the local read, predicates and conversion of issue paths |
| `@throws` | what the read or a check throws or rejects with, as a rejection |

### `Codec`

A type.

A schema with an inverse, either supplied by the caller or inherited from all its children.

```ts
export interface Codec<Input = unknown, Output = Input> extends Schema<Input, Output>, Reversible {
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `Entries`

A type.

The fields of an object schema: a schema per key.

```ts
export type Entries = Readonly<Record<string, Schema<unknown, unknown>>>;
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `InferInput`

A type.

The type of a value a schema takes.

```ts
export type InferInput<S extends StandardSchema> = NonNullable<S['~standard']['types']>['input'];
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `InferOutput`

A type.

The type of the value a schema gives.

```ts
export type InferOutput<S extends StandardSchema> = NonNullable<S['~standard']['types']>['output'];
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `Leaf`

A type.

A schema whose output stays whole under a deep patch.

```ts
export interface Leaf<I, O> extends Schema<I, O> {
    readonly [leaf]: true;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `LiteralSchema`

A type.

A schema that holds its literal, which an option of a `discriminatedUnion` reads.

```ts
export interface LiteralSchema<T extends SchemaLiteral> extends Codec<T> {
    readonly literal: T;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `NumberOptions`

A type.

The bounds of a number, both included, and whether it must be whole.

```ts
export interface NumberOptions {
    readonly min?: number;
    readonly max?: number;
    readonly integer?: boolean;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `ObjectInput`

A type.

The type of a value an object schema takes.

```ts
export type ObjectInput<E extends Entries> = KnownFields<E> extends true ? Fields<E, 'input', OptionalKeys<E>['input']> : never;
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `ObjectOptions`

A type.

The options of `object`.

```ts
export interface ObjectOptions<U extends UnknownKeys = UnknownKeys> {
    /** `strip` by default. */
    readonly unknownKeys?: U;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `ObjectOutput`

A type.

The type of the value an object schema gives.

```ts
export type ObjectOutput<E extends Entries> = KnownFields<E> extends true ? Fields<E, 'output', OptionalKeys<E>['output']> : Guaranteed<E> & Record<string, unknown>;
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `ObjectSchema`

A type.

A schema of objects, which holds its fields.

```ts
export interface ObjectSchema<E extends Entries, U extends UnknownKeys = 'strip'> extends Schema<ObjectInput<E>, U extends 'passthrough' ? ObjectOutput<E> & {
    readonly [key: string]: unknown;
} : ObjectOutput<E>>, Through<KnownFields<E> extends true ? E[keyof E] : Schema> {
    readonly entries: E;
    readonly unknownKeys: U;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `OptionalOptions`

A type.

The options of `optional`.

```ts
export interface OptionalOptions {
    /** Leaves an absent key out and delegates an explicit `undefined` to the inner schema. */
    readonly exactOptional?: boolean;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `OptionalSchema`

A type.

A schema an object may leave out.

```ts
export interface OptionalSchema<Input, Output = Input> extends Schema<Input, Output> {
    readonly optional: true;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `ParseAsyncOptions`

A type.

Options for one asynchronous read. Only own properties count. The signal and deadline cover all checks together.

```ts
export interface ParseAsyncOptions extends ParseOptions, DelayOptions {
    /** A positive safe integer. One by default, with `abortEarly` or with a zero issue limit. */
    readonly concurrency?: number;
    /** Milliseconds from the start of the read. No deadline by default. */
    readonly timeout?: number;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `ParseOptions`

A type.

Options for one synchronous read. Only own properties count.

```ts
export interface ParseOptions {
    /** Shared by reference with the refinements of this read only. */
    readonly context?: unknown;
    /** Stop at the first reported issue. A union still completes each provisional trial. */
    readonly abortEarly?: boolean;
    /** Path segments to a leaf and active lazy calls, separately. Default 64, at most 256. */
    readonly maxDepth?: number;
    /** Declared fields or own keys per enumeration. Default 10,000. */
    readonly maxKeys?: number;
    /** Entries per array, tuple, map or set. Default 1,000,000. */
    readonly maxElements?: number;
    /** Issues before one final notice at the root. Default 1,000. */
    readonly maxIssues?: number;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `Schema`

A type.

A schema: it reads an unknown value into an `Output`, and is the type of a value of its own `Input`. Its `validate` is synchronous, and its issues carry the code as their message until `withMessages` gives them words.

```ts
export interface Schema<Input = unknown, Output = Input> extends StandardSchema<Input, Output> {
    readonly '~standard': {
        readonly version: 1;
        readonly vendor: string;
        /**
         * Reads `value`, synchronously, as `parse` does: the value, or the issues, their messages built by the formatter.
         * @pure
         * @sharing structural
         * @complexity O(n + i × d) (n = slots visited across all trials and merges, i = all issues including failed trials,
         *   d = segments of their paths), plus callback costs
         * @throws what a callback throws, unchanged
         */
        readonly validate: (value: unknown, options?: StandardOptions | undefined) => StandardResult<Output>;
        readonly types?: StandardTypes<Input, Output> | undefined;
    };
    /**
     * The read itself, for the schemas that hold this one: adds its issues to `reading`. Not part of the contract: call
     * `parse`.
     * @mutates reading
     * @sharing structural
     * @complexity O(n) (n = slots visited), plus callback costs and the copy of a path for each issue
     * @throws what a getter, Proxy trap or callback throws, unchanged
     */
    readonly '~run': (input: unknown, reading: Reading) => Output;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

#### `Schema.~run`

A member.

The read itself, for the schemas that hold this one: adds its issues to `reading`. Not part of the contract: call `parse`.

```ts
readonly '~run': (input: unknown, reading: Reading) => Output;
```

| Contract | Value |
|---|---|
| `@mutates` | reading |
| `@sharing` | structural |
| `@complexity` | O(n) (n = slots visited), plus callback costs and the copy of a path for each issue |
| `@throws` | what a getter, Proxy trap or callback throws, unchanged |

#### `Schema.~standard.validate`

A member.

Reads `value`, synchronously, as `parse` does: the value, or the issues, their messages built by the formatter.

```ts
readonly validate: (value: unknown, options?: StandardOptions | undefined) => StandardResult<Output>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n + i × d) (n = slots visited across all trials and merges, i = all issues including failed trials, d = segments of their paths), plus callback costs |
| `@throws` | what a callback throws, unchanged |

### `SchemaIssue`

A type.

An expected failure of a read. A minor release may add a code, a name in `params.expected` or an optional parameter. Existing names and meanings stay the same. Keep a default branch when switching on them. - `schema.invalid_type`: the value is outside the expected type of primitive or container; - `schema.unknown_version`: no own numeric version selects a schema; - `schema.migration_failed`: migration to `version` threw or gave invalid input; - `schema.refinement`: a predicate refused the output at this path; - `schema.no_match`: no option of a union accepted the input; - `schema.conflict`: intersected outputs disagree, or a record, map or set would lose an entry; - `schema.too_deep`: the container depth or active lazy calls exceed `maxDepth`; - `schema.too_complex`: the read exhausted its shared work budget at this path; - `schema.unreadable`: input access threw or an array reported an invalid length; - `schema.invalid_value`: the value is none of the literals or options of `expected`; - `schema.missing`: the object has no own key here, and its schema requires the key; - `schema.unknown_key`: the object has a key its schema rejects; - `schema.too_short`, `schema.too_long`: the text has `length` code units, outside `minimum` or `maximum`; - `schema.too_small`, `schema.too_large`: a number or size is outside `minimum` or `maximum`; - `schema.not_integer`: the number has a fraction; - `schema.invalid_format`: the text does not match `pattern`, the source of the regular expression; - `schema.too_many_issues`: the read stopped at `maximum` issues, the last in the list, at the root.

```ts
export type SchemaIssue = {
    readonly code: 'schema.unknown_version';
    readonly path: SchemaPath;
} | {
    readonly code: 'schema.migration_failed';
    readonly path: SchemaPath;
    readonly params: {
        readonly version: number;
    };
} | {
    readonly code: 'schema.too_complex';
    readonly path: SchemaPath;
} | {
    readonly code: 'schema.unreadable';
    readonly path: SchemaPath;
} | {
    readonly code: 'schema.refinement';
    readonly path: SchemaPath;
} | {
    readonly code: 'schema.no_match';
    readonly path: SchemaPath;
} | {
    readonly code: 'schema.conflict';
    readonly path: SchemaPath;
} | {
    readonly code: 'schema.too_deep';
    readonly path: SchemaPath;
    readonly params: {
        readonly maximum: number;
    };
} | {
    readonly code: 'schema.invalid_type';
    readonly path: SchemaPath;
    readonly params: {
        readonly expected: 'string' | 'number' | 'boolean' | 'array' | 'object' | 'map' | 'set';
    };
} | {
    readonly code: 'schema.invalid_value';
    readonly path: SchemaPath;
    readonly params: {
        readonly expected: readonly SchemaLiteral[];
    };
} | {
    readonly code: 'schema.missing';
    readonly path: SchemaPath;
} | {
    readonly code: 'schema.unknown_key';
    readonly path: SchemaPath;
} | {
    readonly code: 'schema.too_short';
    readonly path: SchemaPath;
    readonly params: {
        readonly length: number;
        readonly minimum: number;
    };
} | {
    readonly code: 'schema.too_long';
    readonly path: SchemaPath;
    readonly params: {
        readonly length: number;
        readonly maximum: number;
    };
} | {
    readonly code: 'schema.too_small';
    readonly path: SchemaPath;
    readonly params: {
        readonly minimum: number;
    };
} | {
    readonly code: 'schema.too_large';
    readonly path: SchemaPath;
    readonly params: {
        readonly maximum: number;
    };
} | {
    readonly code: 'schema.not_integer';
    readonly path: SchemaPath;
} | {
    readonly code: 'schema.too_many_issues';
    readonly path: SchemaPath;
    readonly params: {
        readonly maximum: number;
    };
} | {
    readonly code: 'schema.invalid_format';
    readonly path: SchemaPath;
    readonly params: {
        readonly pattern: string;
    };
};
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `SchemaLiteral`

A type.

A value a literal schema can hold.

```ts
export type SchemaLiteral = string | number | boolean | null;
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `SchemaPath`

A type.

Where an issue of a schema is: property names and indexes, from the root of the value read.

```ts
export type SchemaPath = readonly (string | number)[];
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `StandardOptions`

A type.

The options of `validate` in the Standard Schema interface. Schemas of this package read none of them.

```ts
export interface StandardOptions {
    readonly libraryOptions?: Record<string, unknown> | undefined;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `StandardProps`

A type.

The properties of the Standard Schema interface, version 1.

```ts
export interface StandardProps<Input = unknown, Output = Input> {
    readonly version: 1;
    readonly vendor: string;
    /**
     * Reads `value` into a value or issues. An asynchronous schema answers with a promise.
     * @pure
     * @sharing structural
     * @complexity O(n + i × d) (n = slots visited across all trials and merges, i = all issues including failed trials,
     *   d = segments of their paths), plus callback costs
     * @throws what a callback throws, unchanged
     */
    readonly validate: (value: unknown, options?: StandardOptions | undefined) => StandardResult<Output> | Promise<StandardResult<Output>>;
    readonly types?: StandardTypes<Input, Output> | undefined;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

#### `StandardProps.validate`

A member.

Reads `value` into a value or issues. An asynchronous schema answers with a promise.

```ts
readonly validate: (value: unknown, options?: StandardOptions | undefined) => StandardResult<Output> | Promise<StandardResult<Output>>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n + i × d) (n = slots visited across all trials and merges, i = all issues including failed trials, d = segments of their paths), plus callback costs |
| `@throws` | what a callback throws, unchanged |

### `StandardResult`

A type.

The result of `validate` in the Standard Schema interface: a value, or issues.

```ts
export type StandardResult<Output> = {
    readonly value: Output;
    readonly issues?: undefined;
} | {
    readonly issues: readonly StandardIssue[];
};
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `StandardSchema`

A type.

The Standard Schema interface, version 1: what any engine that accepts a schema reads.

```ts
export interface StandardSchema<Input = unknown, Output = Input> {
    readonly '~standard': StandardProps<Input, Output>;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `StandardTypes`

A type.

The inferred types a Standard Schema advertises to a consumer.

```ts
export interface StandardTypes<Input = unknown, Output = Input> {
    readonly input: Input;
    readonly output: Output;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `StringOptions`

A type.

The bounds of a text, in UTF-16 code units, and the pattern it must match. A pattern requires `maxLength`: it is not tested on a text over it, so that it only ever meets a bounded text.

```ts
export type StringOptions = {
    readonly minLength?: number;
    readonly maxLength?: number;
    readonly pattern?: undefined;
} | {
    readonly minLength?: number;
    readonly maxLength: number;
    /** Without the `g` or `y` flag, whose `lastIndex` would make two reads differ. */
    readonly pattern: RegExp;
};
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `Through`

A type.

Evidence of an inverse inherited from every child schema.

```ts
export interface Through<Children> {
    readonly [provideAnInverseWithCodec]: InverseOf<Children>;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `UnionOption`

A type.

An option of a discriminated union under the key `K`: an object schema whose field `K` is a literal.

```ts
export type UnionOption<K extends string> = Schema<unknown, unknown> & {
    readonly entries: {
        readonly [Key in K]: LiteralSchema<SchemaLiteral>;
    };
};
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `UnknownKeys`

A type.

For extra own enumerable string keys, drop each (`strip`), report `schema.unknown_key` for each (`reject`, for untrusted input), or keep it unchecked (`passthrough`), but for `__proto__`, `constructor` and `prototype` among the keys of that object. A value kept is not walked: what it holds is its own.

```ts
export type UnknownKeys = 'strip' | 'reject' | 'passthrough';
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@stable` | yes |

### `array`

A function.

A schema of arrays. An array over `maxLength` gets that one issue, and no element is read. Otherwise each element is read in turn, a hole as `undefined`, and `minLength` is checked after them, so that one read reports them all. The output is a new dense array.

```ts
export declare function array<S extends Schema>(element: S, { minLength, maxLength }?: ArrayOptions): Schema<InferInput<S>[], InferOutput<S>[]> & Through<S> & {
    readonly element: S;
} & ArrayOptions;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = number of elements), times the cost of `element` |
| `@throws` | TypeError when `element` is not a schema, a bound is not a whole number from 0, or `minLength` is over `maxLength` |
| `@since` | 0.2 |
| `@stable` | yes |

**Example**

```ts
parse(array(number()), [1, 'a']) // an error at path [1], code 'schema.invalid_type'
```

### `boolean`

A function.

A schema of `true` and `false`: a checkbox. Nothing else is read as one, neither `0`, `'false'` nor a `Boolean`.

```ts
export declare function boolean(): Codec<boolean>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | identity-preserving |
| `@complexity` | O(1) |
| `@throws` | never |
| `@since` | 0.2 |
| `@stable` | yes |

**Example**

```ts
parse(boolean(), 'true') // an error, code 'schema.invalid_type'
```

### `codec`

A function.

Gives a schema an inverse from its whole output to its original input. Use a pure synchronous callback. For an uncertain object shape the inverse supplies an unknown candidate, checked on every write. Put optional fields and defaults outside this conversion. The Standard Schema reader stays unchanged.

```ts
export declare function codec<S extends Schema>(schema: S, encode: (value: InferOutput<S>) => Wire<S>): Leaf<Wire<S>, InferOutput<S>> & Codec<Wire<S>, InferOutput<S>>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(1) to build, plus the schema or callback cost on use |
| `@throws` | TypeError for an invalid schema or inverse |
| `@since` | 0.2 |
| `@stable` | yes |

### `decode`

A function.

Reads `input` by `schema`: a `Result` of the output, or of every issue found, in the order of the schema, up to `maxIssues` and then `schema.too_many_issues`. A throwing input access gives `schema.unreadable`. Without transformations such as stripping keys, substituting defaults or converting values, stable data reads the same again. With `abortEarly` only the first issue is reported. A callback runs after the node succeeds.

```ts
export declare function parse<S extends Schema>(schema: S, input: unknown, options?: ParseOptions): Result<InferOutput<S>, readonly SchemaIssue[]>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = slots visited), plus callback costs and the copy of a path for each issue |
| `@throws` | TypeError for a missing or asynchronous schema or an invalid limit |
| `@throws` | what option access or a callback throws |
| `@since` | 0.2 |
| `@stable` | yes |

**Example**

```ts
parse(number(), '1') // an error at path [], code 'schema.invalid_type'
```

### `deepPartial`

A function.

Like `partial`, through objects, optional and nullable wrappers, arrays, tuples, record and map values and sets. Other nodes, including defaults, callbacks, unions and lazy schemas, keep their original requirements. Widening a child to `Schema` can erase its structure and leave its patched value unknown.

```ts
export declare function deepPartial<E extends Entries, U extends UnknownKeys>(schema: Shape<E, U>): ObjectSchema<DeepFields<E>, U>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) to build (n = schema nodes and slots visited) |
| `@throws` | TypeError for a non-object schema |
| `@since` | 0.2 |
| `@stable` | yes |

### `discriminatedUnion`

A function.

A schema of objects of several forms, told apart by the literal under `key`: the option it names reads the object, and the issues are those of that option alone. An absent `key` is `schema.missing`, and a value no option names is `schema.invalid_value`, both at `key`.

```ts
export declare function discriminatedUnion<K extends string, const O extends readonly UnionOption<K>[]>(key: K, options: O): Schema<InferInput<O[number]>, InferOutput<O[number]>> & Through<O[number]>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) to build (n = number of options); a read is O(1), plus the cost of the option |
| `@throws` | TypeError for an empty list, an invalid schema, a missing own literal under `key` or a duplicate literal |
| `@throws` | what a callback throws when reading |
| `@since` | 0.2 |
| `@stable` | yes |

**Example**

```ts
const pay = discriminatedUnion('by', [object({ by: literal('card') }), object({ by: literal('cash') })]);
parse(pay, { by: 'cash' }) // { ok: true, value: { by: 'cash' } }
```

### `encode`

A function.

Writes a decoded value to an input that decodes to the same value. Checks the round trip, including union order. Uses the default read limits. A disagreement gives schema.conflict and a thrown conversion gives schema.unreadable.

```ts
export declare function encode<S extends Codec>(schema: S, value: unknown): Result<InferInput<S>, readonly SchemaIssue[]>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = slots visited across all trials, reads and comparisons), plus callbacks and issue path copies |
| `@throws` | TypeError for a missing or asynchronous schema |
| `@since` | 0.2 |
| `@stable` | yes |

### `extend`

A function.

Adds or replaces fields as with object spread. Keeps the original unknown key policy.

```ts
export declare function extend<E extends Entries, U extends UnknownKeys, const F extends Entries>(schema: Shape<E, U>, entries: Named<F>): ObjectSchema<Extended<E, F>, U>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) to build (n = original and supplied fields) |
| `@throws` | TypeError for a non-object schema or invalid entries, and whatever an entry getter throws |
| `@since` | 0.2 |
| `@stable` | yes |

### `intersect`

A function.

Reads each option on the original input. Merges agreeing outputs, reporting the first conflict at its path. Only required fields constrain a combined output. Defaults and conversions can make a second read fail.

```ts
export declare function intersect<const T extends Options>(options: T): Schema<Common<T, 'input'>, T extends readonly [Schema] ? InferOutput<T[0]> : Common<T, 'output'>>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = options and slots visited while merging), plus the option reads |
| `@throws` | TypeError for an empty or invalid schema list, and whatever the inner schemas throw on a read |
| `@since` | 0.2 |
| `@stable` | yes |

### `lazy`

A function.

Resolves the factory on the first read. By default up to 64 nested lazy calls may be active, even at the same path.

```ts
export declare function lazy<I, O = I>(factory: () => Schema<I, O>): Schema<I, O>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(1) per call plus the factory and the schema it returns |
| `@throws` | TypeError for a missing factory or a result that is no schema, and whatever the factory throws |
| `@since` | 0.2 |
| `@stable` | yes |

### `literal`

A function.

A schema of one value, compared by `===`: `literal(0)` also takes `-0`, and gives back what it read.

```ts
export declare function literal<const T extends SchemaLiteral>(value: T): LiteralSchema<T>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | identity-preserving |
| `@complexity` | O(1) |
| `@throws` | TypeError for a non-finite number or a value outside the literal types |
| `@since` | 0.2 |
| `@stable` | yes |

**Example**

```ts
parse(literal('card'), 'cash') // an error, code 'schema.invalid_value'
```

### `map`

A function.

A fresh map with checked entries in insertion order. Paths use the entry index then 0 for key or 1 for value.

```ts
export declare function map<K extends Schema, V extends Schema>(key: K, value: V): Schema<Map<InferInput<K>, InferInput<V>>, Map<InferOutput<K>, InferOutput<V>>> & Through<K | V> & {
    readonly mapValue: V;
    readonly mapKey: K;
};
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = entries, up to one million by default), plus the key and value reads |
| `@throws` | TypeError for an invalid schema, and whatever the inner schemas throw on a read |
| `@since` | 0.2 |
| `@stable` | yes |

### `nullable`

A function.

`schema`, or `null`. An object must still hold the key: absence and `null` are two states, stated one by one.

```ts
export declare function nullable<S extends Schema>(schema: S): Schema<InferInput<S> | null, InferOutput<S> | null> & Through<S> & {
    readonly nullable: S;
};
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(1) to build; a read costs that of `schema` |
| `@throws` | TypeError when `schema` is not a schema |
| `@since` | 0.2 |
| `@stable` | yes |

**Example**

```ts
parse(nullable(string()), null) // { ok: true, value: null }
```

### `number`

A function.

A schema of finite numbers. Even JSON numbers can overflow. Infinities and `NaN` fail and `-0` is kept.

```ts
export declare function number({ min, max, integer }?: NumberOptions): Codec<number>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(1) |
| `@throws` | TypeError when a bound is not a finite number, or `min` is over `max` |
| `@since` | 0.2 |
| `@stable` | yes |

**Example**

```ts
parse(number({ max: 10 }), 11) // an error, code 'schema.too_large'
```

### `object`

A function.

A schema of plain objects: a prototype of `Object.prototype` or `null`, own keys only. An absent key is `schema.missing` unless its schema is `optional` or `withDefault`; the output is fresh.

```ts
export declare function object<const E extends Entries>(entries: Named<E>): ObjectSchema<E>;
export declare function object<const E extends Entries, const O extends ObjectOptions | undefined>(entries: Named<E>, options: O & (OptionKeys<O> extends keyof ObjectOptions ? unknown : never)): ObjectSchema<E, Setting<O, 'unknownKeys', 'strip'>>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(k) to build and to read (k = number of declared keys), plus, to read, the fields' cost and, unless `strip`, the keys of the input |
| `@throws` | TypeError when `entries` is not a plain object (`{ __proto__: string() }` sets its prototype), an entry is not a schema, is hidden, has a symbol key, or its key is `__proto__`, `constructor` or `prototype` |
| `@throws` | what a callback throws when reading |
| `@since` | 0.2 |
| `@stable` | yes |

**Example**

```ts
parse(object({ name: string() }), { name: 'Ada', x: 1 }) // { ok: true, value: { name: 'Ada' } }
```

### `omit`

A function.

Removes the named fields. The original unknown key policy applies to those names too. Dynamic key lists have the same limits on inference as in `pick`.

```ts
export declare function omit<E extends Entries, U extends UnknownKeys, const K extends readonly NamesOf<E>[]>(schema: Shape<E, U>, keys: K): ObjectSchema<Selection<E, K, Omit<E, Matching<E, K[number]>>>, U>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) to build (n = declared and requested names) |
| `@throws` | TypeError for a non-object schema or an undeclared name |
| `@since` | 0.2 |
| `@stable` | yes |

### `optional`

A function.

An object may leave the key out. An explicit `undefined` passes through unchanged by default. With `exactOptional`, the inner schema reads it and can accept, replace or reject it.

```ts
export declare function optional<S extends Schema>(schema: S): OptionalSchema<InferInput<S> | undefined, InferOutput<S> | undefined> & Through<S> & {
    readonly inner: S;
    readonly exact: false;
};
export declare function optional<S extends Schema, const O extends OptionalOptions | undefined>(schema: S, options: O & (OptionKeys<O> extends keyof OptionalOptions ? unknown : never)): OptionalSchema<InferInput<S> | undefined, InferOutput<S> | undefined> & Through<S> & {
    readonly inner: S;
    readonly exact: Setting<O, 'exactOptional', false>;
};
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(1) to build; a read costs that of `schema` |
| `@throws` | TypeError when `schema` is not a schema |
| `@since` | 0.2 |
| `@stable` | yes |

**Example**

```ts
parse(object({ age: optional(number()) }), {}) // { ok: true, value: {} }
```

### `parse`

A function.

Reads `input` by `schema`: a `Result` of the output, or of every issue found, in the order of the schema, up to `maxIssues` and then `schema.too_many_issues`. A throwing input access gives `schema.unreadable`. Without transformations such as stripping keys, substituting defaults or converting values, stable data reads the same again. With `abortEarly` only the first issue is reported. A callback runs after the node succeeds.

```ts
export declare function parse<S extends Schema>(schema: S, input: unknown, options?: ParseOptions): Result<InferOutput<S>, readonly SchemaIssue[]>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = slots visited), plus callback costs and the copy of a path for each issue |
| `@throws` | TypeError for a missing or asynchronous schema or an invalid limit |
| `@throws` | what option access or a callback throws |
| `@since` | 0.2 |
| `@stable` | yes |

**Example**

```ts
parse(number(), '1') // an error at path [], code 'schema.invalid_type'
```

### `parseAsync`

A function.

Reads locally, then checks the output in declaration order. Pass the supplied signal on to the operation. A rejection is delivered at its position, after earlier answers. An abort ends the wait immediately.

```ts
export declare function parseAsync<I, O>(schema: AsyncSchema<I, O>, input: unknown, options?: ParseAsyncOptions): Promise<Answer<O>>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = checks), plus the local read and predicates, O(c) memory for c outstanding checks |
| `@throws` | RangeError for invalid concurrency or timeout, TypeError for invalid limits, signal or answer |
| `@throws` | option access and callback errors, the abort reason or a TimeoutError, as rejections |
| `@since` | 0.2 |
| `@stable` | yes |

### `partial`

A function.

Makes each field optional, preserving fields already optional, including exact ones.

```ts
export declare function partial<E extends Entries, U extends UnknownKeys>(schema: Shape<E, U>): ObjectSchema<PatchFields<E>, U>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) to build (n = declared fields) |
| `@throws` | TypeError for a non-object schema |
| `@since` | 0.2 |
| `@stable` | yes |

### `pick`

A function.

Keeps the named fields in declaration order, with the original unknown key policy. An uncertain declaration or selection guarantees no input shape or inverse. Check unknown fields before use.

```ts
export declare function pick<E extends Entries, U extends UnknownKeys, const K extends readonly NamesOf<E>[]>(schema: Shape<E, U>, keys: K): ObjectSchema<Selection<E, K, Pick<E, Matching<E, K[number]>>>, U>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) to build (n = declared and requested names) |
| `@throws` | TypeError for a non-object schema or an undeclared name |
| `@since` | 0.2 |
| `@stable` | yes |

### `picklist`

A function.

A schema of one of a few texts or numbers, compared by `===`: the options of a select or of radio buttons. `picklist([0])` also takes `-0`, and a read gives back what it read.

```ts
export declare function picklist<const T extends readonly (string | number)[]>(options: T): Codec<T[number]>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | identity-preserving |
| `@complexity` | O(n) to build (n = number of options); a read is O(1) |
| `@throws` | TypeError when there is no option, an option is not a string or a finite number, or two options are the same |
| `@since` | 0.2 |
| `@stable` | yes |

**Example**

```ts
parse(picklist(['EUR', 'USD']), 'GBP') // an error, code 'schema.invalid_value'
```

### `record`

A function.

Checks the own enumerable names and values of a plain object. A forbidden write name gives `schema.unknown_key`. Read a value only after its name passes and converts to a safe, unique string (`schema.conflict` on a collision). At most 10,000 names by default. Even inherited names become own data properties on the output.

```ts
export declare function record<K extends Schema<string, string>, V extends Schema>(key: K, value: V): Schema<Dictionary<InferInput<K>, InferInput<V>>, Dictionary<InferOutput<K>, InferOutput<V>>> & Through<K | V> & {
    readonly recordValue: V;
    readonly recordKey: K;
};
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = names), plus the key and value reads |
| `@throws` | TypeError for an invalid schema, and whatever the inner schemas throw on a read |
| `@since` | 0.2 |
| `@stable` | yes |

### `refine`

A function.

Tests the successful output with the read's context. False gives `schema.refinement` at the node.

```ts
export declare function refine<S extends Schema>(schema: S, test: (value: InferOutput<S>, context: unknown) => boolean): Leaf<InferInput<S>, InferOutput<S>> & Through<S>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(1) plus the inner read and the predicate |
| `@throws` | TypeError for an invalid schema, predicate or non-boolean answer, and whatever the read or predicate throws |
| `@since` | 0.2 |
| `@stable` | yes |

### `refineAsync`

A function.

Checks the decoded output, once per predicate, only after the whole synchronous schema succeeds. Supply one predicate or a nonempty list of `{ test, path? }`. False reports `schema.refinement` at that path.

```ts
export declare function refineAsync<I, O>(schema: Schema<I, O>, checks: Predicate<NoInfer<O>> | readonly Check<NoInfer<O>>[]): AsyncSchema<I, O>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = checks and declared path segments) |
| `@throws` | TypeError for an invalid schema, empty list, invalid predicate or path |
| `@throws` | RangeError for more than 1,000 checks |
| `@since` | 0.2 |
| `@stable` | yes |

### `set`

A function.

A fresh set with checked members in insertion order. Paths use the member index.

```ts
export declare function set<V extends Schema>(value: V): Schema<Set<InferInput<V>>, Set<InferOutput<V>>> & Through<V> & {
    readonly member: V;
};
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = members, up to one million by default), plus the member reads |
| `@throws` | TypeError for an invalid schema, and whatever the inner schemas throw on a read |
| `@since` | 0.2 |
| `@stable` | yes |

### `string`

A function.

A schema of strings, any string by default: empty, with lone surrogates, of any length.

```ts
export declare function string({ minLength, maxLength, pattern }?: StringOptions): Codec<string>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(1) to build; a read is O(1), plus the cost of `pattern` |
| `@throws` | TypeError when a bound is not a whole number from 0, `minLength` is over `maxLength`, or `pattern` has the `g` or `y` flag or comes without `maxLength` |
| `@since` | 0.2 |
| `@stable` | yes |

**Example**

```ts
parse(string({ minLength: 2 }), 'a') // an error, code 'schema.too_short'
```

### `transform`

A function.

Converts a successful output once. Use a pure synchronous function. The input type stays the same.

```ts
export declare function transform<I, O, T>(schema: Schema<I, O>, convert: (value: NoInfer<O>) => T & ([Extract<T, PromiseLike<unknown>>] extends [never] ? unknown : never)): Leaf<I, T>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(1) plus the inner read and the conversion |
| `@throws` | TypeError for an invalid schema or conversion, and whatever the read or conversion throws |
| `@since` | 0.2 |
| `@stable` | yes |

### `tuple`

A function.

An array of exactly as many elements as there are schemas, read in order after the length check.

```ts
export declare function tuple<const T extends readonly Schema[]>(items: T): Schema<{
    -readonly [K in keyof T]: InferInput<T[K]>;
}, {
    -readonly [K in keyof T]: InferOutput<T[K]>;
}> & Through<T[number]> & {
    readonly items: Readonly<T>;
};
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = items), plus the element reads |
| `@throws` | TypeError for an invalid schema list, and whatever the inner schemas throw on a read |
| `@since` | 0.2 |
| `@stable` | yes |

### `union`

A function.

Tries options in order, discarding the issues of each failed trial. One `schema.no_match` here if none succeeds.

```ts
export declare function union<const T extends Options>(options: T): Schema<InferInput<T[number]>, InferOutput<T[number]>> & Through<T[number]>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = options), plus the reads and the issues of the options tried |
| `@throws` | TypeError for an empty or invalid schema list, and whatever the inner schemas throw on a read |
| `@since` | 0.2 |
| `@stable` | yes |

### `versioned`

A function.

Reads a plain object at its own numeric `version`, then migrates and checks each successor through the last. Declare versions 1 to N and a synchronous migration under each source number below N. An unknown tag fails at `version`. A thrown migration or a rejected result fails at the object with the destination in `params.version`. Exhaustion at a destination reports `schema.too_complex` at the object unless a simultaneous width limit takes precedence. A throwing access to generated data gives `schema.unreadable` at the object.

```ts
export declare function versioned<const S extends Record<keyof S, Schema> & {
    1: Schema;
}>(schemas: S & Tagged<S>, migrations: NoInfer<keyof S extends 1 ? Record<PropertyKey, never> : Links<S>>): Schema<InferInput<S[keyof S & number]>, Latest<S>>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) to build (n = versions), O(k) to read (k = versions visited), plus schemas and migrations |
| `@throws` | TypeError for incomplete tables, invalid schemas or non-function migrations |
| `@throws` | what a schema callback throws outside a migration |
| `@since` | 0.2 |
| `@stable` | yes |

### `withDefault`

A function.

Substitutes `value` for an absent field or an explicit `undefined`, then reads it through `schema`. The key is optional on input and required on output.

```ts
export declare function withDefault<S extends Schema>(schema: S, value: InferInput<S>): Schema<InferInput<S> | undefined, InferOutput<S>> & Through<S> & {
    readonly optional: false;
};
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(1) plus the cost of the inner read |
| `@throws` | TypeError when given no schema, and whatever the inner schema throws on a read |
| `@since` | 0.2 |
| `@stable` | yes |

### `withMessages`

A function.

`schema` with the application's words: the issues its `~standard` interface gives carry what `format` builds, where they would carry their code. Call it on the one schema an engine reads; the schemas it holds need nothing. The schema is not changed, and `parse` gives the same issues as before.

```ts
export declare function withMessages<S extends Schema<unknown, unknown>>(schema: S, format: IssueFormatter): S;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(1), plus one call of `format` per issue of a read through `~standard` |
| `@throws` | TypeError when `schema` is not a schema |
| `@throws` | TypeError when `format` is not a function, or returns something else than a string, at the read |
| `@since` | 0.2 |
| `@stable` | yes |

**Example**

```ts
withMessages(number(), (issue) => `Invalid: ${issue.code}`)
```
