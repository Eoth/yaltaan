# `@yaltaan/schema`

Written by `node scripts/check-contract-tags.ts --update` from the contract tags of the published declarations ([ADR 0012](../adr/0012-contract-tag-checker.md)); never edited by hand: the verification gate fails when this folder differs from what the tags give.

## `@yaltaan/schema`

### `ArrayOptions`

A type.

The bounds of the number of elements of an array. `maxLength` is 1,000,000 unless given; it may be larger.

```ts
export interface ArrayOptions {
    readonly minLength?: number;
    readonly maxLength?: number;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@experimental` | yes |

### `Entries`

A type.

The fields of an object schema: a schema per key.

```ts
export type Entries = Readonly<Record<string, Schema<unknown, unknown>>>;
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@experimental` | yes |

### `InferInput`

A type.

The type of a value a schema takes.

```ts
export type InferInput<S extends StandardSchema> = NonNullable<S['~standard']['types']>['input'];
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@experimental` | yes |

### `InferOutput`

A type.

The type of the value a schema gives.

```ts
export type InferOutput<S extends StandardSchema> = NonNullable<S['~standard']['types']>['output'];
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@experimental` | yes |

### `LiteralSchema`

A type.

A schema that holds its literal, which an option of a `discriminatedUnion` reads.

```ts
export interface LiteralSchema<T extends SchemaLiteral> extends Schema<T> {
    readonly literal: T;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@experimental` | yes |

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
| `@experimental` | yes |

### `ObjectInput`

A type.

The type of a value an object schema takes.

```ts
export type ObjectInput<E extends Entries> = Flatten<{
    -readonly [K in Exclude<keyof E, OptionalKeys<E>>]: InferInput<E[K]>;
} & {
    -readonly [K in OptionalKeys<E>]?: InferInput<E[K]>;
}>;
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@experimental` | yes |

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
| `@experimental` | yes |

### `ObjectOutput`

A type.

The type of the value an object schema gives.

```ts
export type ObjectOutput<E extends Entries> = Flatten<{
    -readonly [K in Exclude<keyof E, OptionalKeys<E>>]: InferOutput<E[K]>;
} & {
    -readonly [K in OptionalKeys<E>]?: InferOutput<E[K]>;
}>;
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@experimental` | yes |

### `ObjectSchema`

A type.

A schema of objects, which holds its fields.

```ts
export interface ObjectSchema<E extends Entries, U extends UnknownKeys = 'strip'> extends Schema<ObjectInput<E>, U extends 'passthrough' ? ObjectOutput<E> & {
    readonly [key: string]: unknown;
} : ObjectOutput<E>> {
    readonly entries: E;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@experimental` | yes |

### `OptionalOptions`

A type.

The options of `optional`.

```ts
export interface OptionalOptions {
    /** Takes an absent key only, and refuses an explicit `undefined`. */
    readonly exactOptional?: boolean;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@experimental` | yes |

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
| `@experimental` | yes |

### `Schema`

A type.

A schema: it reads an unknown value into an `Output`, and is the type of a value of its own `Input`. Its `validate` is synchronous, and its issues carry the code as their message until `withMessages` gives them words.

```ts
export interface Schema<Input = unknown, Output = Input> extends StandardSchema<Input, Output> {
    readonly '~standard': SynchronousProps<Input, Output>;
    /**
     * The read itself, for the schemas that hold this one: adds its issues to `reading`. Not part of the contract: call
     * `parse`.
     * @mutates reading
     * @sharing structural
     * @complexity O(n) (n = size of the part of `input` the schema reads), plus the copy of a path for each issue, 1,000
     *   at most
     * @throws what a getter or a Proxy trap of the input throws, unchanged
     */
    readonly '~run': (input: unknown, reading: Reading) => Output;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@experimental` | yes |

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
| `@complexity` | O(n) (n = size of the part of `input` the schema reads), plus the copy of a path for each issue, 1,000 at most |
| `@throws` | what a getter or a Proxy trap of the input throws, unchanged |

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
| `@complexity` | O(n + i × d) (n = size of the part of `value` the schema reads, i = issues, 1,000 at most, d = segments of their paths) |
| `@throws` | what a getter or a Proxy trap of the value throws, unchanged |

### `SchemaIssue`

A type.

An expected failure of a read: - `schema.invalid_type`: the value is not a `string`, a finite `number`, a `boolean`, an `array` or a plain `object`; - `schema.invalid_value`: the value is none of the literals or options of `expected`; - `schema.missing`: the object has no own key here, and its schema is not `optional`; - `schema.unknown_key`: the object has a key its schema does not declare, under `unknownKeys: 'reject'`; - `schema.too_short`, `schema.too_long`: the text has `length` code units, outside `minimum` or `maximum`; - `schema.too_small`, `schema.too_large`: the number or the number of elements is outside `minimum` or `maximum`; - `schema.not_integer`: the number has a fraction; - `schema.invalid_format`: the text does not match `pattern`, the source of the regular expression; - `schema.too_many_issues`: the read stopped at `maximum` issues, the last in the list, at the root.

```ts
export type SchemaIssue = {
    readonly code: 'schema.invalid_type';
    readonly path: SchemaPath;
    readonly params: {
        readonly expected: 'string' | 'number' | 'boolean' | 'array' | 'object';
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
| `@experimental` | yes |

### `SchemaLiteral`

A type.

A value a literal schema can hold.

```ts
export type SchemaLiteral = string | number | boolean | null;
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@experimental` | yes |

### `SchemaPath`

A type.

Where an issue of a schema is: property names and indexes, from the root of the value read.

```ts
export type SchemaPath = readonly (string | number)[];
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@experimental` | yes |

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
| `@experimental` | yes |

### `StandardProps`

A type.

The properties of the Standard Schema interface, version 1.

```ts
export interface StandardProps<Input = unknown, Output = Input> {
    readonly version: 1;
    readonly vendor: string;
    /**
     * Reads `value`: the value, or the issues. A schema of this library answers synchronously, as `parse` does, the
     * messages built by its formatter; any other engine's answers as its own documentation says.
     * @pure
     * @sharing structural
     * @complexity O(n + i × d) for a schema of this library (n = size of the part of `value` it reads, i = issues,
     *   1,000 at most, d = segments of their paths)
     * @throws what a getter or a Proxy trap of the value throws, unchanged
     */
    readonly validate: (value: unknown, options?: StandardOptions | undefined) => StandardResult<Output> | Promise<StandardResult<Output>>;
    readonly types?: StandardTypes<Input, Output> | undefined;
}
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@experimental` | yes |

#### `StandardProps.validate`

A member.

Reads `value`: the value, or the issues. A schema of this library answers synchronously, as `parse` does, the messages built by its formatter; any other engine's answers as its own documentation says.

```ts
readonly validate: (value: unknown, options?: StandardOptions | undefined) => StandardResult<Output> | Promise<StandardResult<Output>>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n + i × d) for a schema of this library (n = size of the part of `value` it reads, i = issues, 1,000 at most, d = segments of their paths) |
| `@throws` | what a getter or a Proxy trap of the value throws, unchanged |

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
| `@experimental` | yes |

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
| `@experimental` | yes |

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
| `@experimental` | yes |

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
| `@experimental` | yes |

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
| `@experimental` | yes |

### `UnknownKeys`

A type.

What an object does with a key it does not declare: drop it (`strip`), give it the issue `schema.unknown_key` (`reject`, for untrusted input), or keep it unchecked (`passthrough`), but for `__proto__`, `constructor` and `prototype` among the keys of that object. A value kept is not walked: what it holds is its own.

```ts
export type UnknownKeys = 'strip' | 'reject' | 'passthrough';
```

| Contract | Value |
|---|---|
| `@since` | 0.2 |
| `@experimental` | yes |

### `array`

A function.

A schema of arrays. An array over `maxLength` gets that one issue, and no element is read. Otherwise each element is read in turn, a hole as `undefined`, and `minLength` is checked after them, so that one read reports them all. The output is a new dense array.

```ts
export declare function array<I, O>(element: Schema<I, O>, options?: ArrayOptions): Schema<I[], O[]>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = number of elements), times the cost of `element` |
| `@throws` | TypeError when `element` is not a schema, a bound is not a whole number from 0, or `minLength` is over `maxLength` |
| `@since` | 0.2 |
| `@experimental` | yes |

**Example**

```ts
parse(array(number()), [1, 'a']) // an error at path [1], code 'schema.invalid_type'
```

### `boolean`

A function.

A schema of `true` and `false`: a checkbox. Nothing else is read as one, neither `0`, `'false'` nor a `Boolean`.

```ts
export declare function boolean(): Schema<boolean>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | identity-preserving |
| `@complexity` | O(1) |
| `@throws` | never |
| `@since` | 0.2 |
| `@experimental` | yes |

**Example**

```ts
parse(boolean(), 'true') // an error, code 'schema.invalid_type'
```

### `discriminatedUnion`

A function.

A schema of objects of several forms, told apart by the literal under `key`: the option it names reads the object, and the issues are those of that option alone. An absent `key` is `schema.missing`, and a value no option names is `schema.invalid_value`, both at `key`.

```ts
export declare function discriminatedUnion<K extends string, const O extends readonly UnionOption<K>[]>(key: K, options: O): Schema<InferInput<O[number]>, InferOutput<O[number]>>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) to build (n = number of options); a read is O(1), plus the cost of the option |
| `@throws` | TypeError when an option is not a schema or has no literal under `key`, or two options have the same one |
| `@throws` | what a getter or a Proxy trap of the input throws, unchanged, when reading |
| `@since` | 0.2 |
| `@experimental` | yes |

**Example**

```ts
const pay = discriminatedUnion('by', [object({ by: literal('card') }), object({ by: literal('cash') })]);
parse(pay, { by: 'cash' }) // { ok: true, value: { by: 'cash' } }
```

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
| `@throws` | TypeError when `value` is `NaN`, which no value equals, or is not a literal |
| `@since` | 0.2 |
| `@experimental` | yes |

**Example**

```ts
parse(literal('card'), 'cash') // an error, code 'schema.invalid_value'
```

### `nullable`

A function.

`schema`, or `null`. An object must still hold the key: absence and `null` are two states, stated one by one.

```ts
export declare function nullable<I, O>(schema: Schema<I, O>): Schema<I | null, O | null>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(1) to build; a read costs that of `schema` |
| `@throws` | TypeError when `schema` is not a schema |
| `@since` | 0.2 |
| `@experimental` | yes |

**Example**

```ts
parse(nullable(string()), null) // { ok: true, value: null }
```

### `number`

A function.

A schema of finite numbers: `NaN` and the infinities are refused, as they are by JSON; `-0` is kept.

```ts
export declare function number(options?: NumberOptions): Schema<number>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(1) |
| `@throws` | TypeError when a bound is not a finite number, or `min` is over `max` |
| `@since` | 0.2 |
| `@experimental` | yes |

**Example**

```ts
parse(number({ max: 10 }), 11) // an error, code 'schema.too_large'
```

### `object`

A function.

A schema of plain objects: a prototype of `Object.prototype` or `null`, own keys only. An absent key is `schema.missing` unless its schema is `optional`; the output holds the keys the input held, in a new object.

```ts
export declare function object<const E extends Entries, const U extends UnknownKeys = 'strip'>(entries: E, options?: ObjectOptions<U>): ObjectSchema<E, U>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(k) to build and to read (k = number of declared keys), plus, to read, the fields' cost and, unless `strip`, the keys of the input |
| `@throws` | TypeError when `entries` is not a plain object (`{ __proto__: string() }` sets its prototype), an entry is not a schema, or its key is `__proto__`, `constructor` or `prototype` |
| `@throws` | what a getter or a Proxy trap of the input throws, unchanged, when reading |
| `@since` | 0.2 |
| `@experimental` | yes |

**Example**

```ts
parse(object({ name: string() }), { name: 'Ada', x: 1 }) // { ok: true, value: { name: 'Ada' } }
```

### `optional`

A function.

`schema`, or nothing: an object may leave the key out, and an explicit `undefined` is kept as it is, unless `exactOptional` refuses it. Under `exactOptionalPropertyTypes`, the types say the same.

```ts
export declare function optional<I, O, const Exact extends boolean = false>(schema: Schema<I, O>, options?: OptionalOptions & {
    readonly exactOptional?: Exact;
}): OptionalSchema<Exact extends true ? I : I | undefined, Exact extends true ? O : O | undefined>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(1) to build; a read costs that of `schema` |
| `@throws` | TypeError when `schema` is not a schema |
| `@since` | 0.2 |
| `@experimental` | yes |

**Example**

```ts
parse(object({ age: optional(number()) }), {}) // { ok: true, value: {} }
```

### `parse`

A function.

Reads `input` by `schema`: a `Result` of the output, or of every issue found, in the order of the schema, up to 1,000 and then `schema.too_many_issues`. Never mutates `input`; the same input and schema give the same result, and parsing an output again gives an equal one.

```ts
export declare function parse<I, O>(schema: Schema<I, O>, input: unknown): Result<O, readonly SchemaIssue[]>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(n) (n = size of the part of `input` the schema reads), plus the copy of a path for each issue, 1,000 at most |
| `@throws` | what a getter or a Proxy trap of the input throws, unchanged |
| `@since` | 0.2 |
| `@experimental` | yes |

**Example**

```ts
parse(number(), '1') // an error at path [], code 'schema.invalid_type'
```

### `picklist`

A function.

A schema of one of a few texts or numbers, compared by `===`: the options of a select or of radio buttons. `picklist([0])` also takes `-0`, and a read gives back what it read.

```ts
export declare function picklist<const T extends readonly (string | number)[]>(options: T): Schema<T[number]>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | identity-preserving |
| `@complexity` | O(n) to build (n = number of options); a read is O(1) |
| `@throws` | TypeError when there is no option, an option is not a string or a finite number, or two options are the same |
| `@since` | 0.2 |
| `@experimental` | yes |

**Example**

```ts
parse(picklist(['EUR', 'USD']), 'GBP') // an error, code 'schema.invalid_value'
```

### `string`

A function.

A schema of strings, any string by default: empty, with lone surrogates, of any length.

```ts
export declare function string(options?: StringOptions): Schema<string>;
```

| Contract | Value |
|---|---|
| `@pure` | yes |
| `@sharing` | structural |
| `@complexity` | O(1) to build; a read is O(1), plus the cost of `pattern` |
| `@throws` | TypeError when a bound is not a whole number from 0, `minLength` is over `maxLength`, or `pattern` has the `g` or `y` flag or comes without `maxLength` |
| `@since` | 0.2 |
| `@experimental` | yes |

**Example**

```ts
parse(string({ minLength: 2 }), 'a') // an error, code 'schema.too_short'
```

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
| `@experimental` | yes |

**Example**

```ts
withMessages(number(), (issue) => `Invalid: ${issue.code}`)
```
