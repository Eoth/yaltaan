// The schemas of ARCHITECTURE.md §7.9: functions that read unknown data into a Result of typed values or of every
// issue found, and that speak Standard Schema version 1 to any engine. Nothing runs on import, and a bundler drops
// every function nobody calls: that is why these are functions and not methods.
//
// A read writes nothing to its input and reads each field once per branch. A discriminated union reads its key
// once more to choose its option, whose own read then decides. Every declared container is fresh in the output.
// A value kept by `passthrough` is unchecked and shared. A conversion can also return a shared value.
//
// The path is one stack pushed and popped along the walk, so that a success copies no path at all. What an input can
// make a read hold is bounded by the issue and collection limits. A lazy read counts active calls, including ones
// that consume no path segment. Failed alternatives spend work even when their issues are discarded (ADR 0091).
// A pattern comes from the application and requires maxLength. Exponential backtracking stays its author's to avoid.
//
// Differences from valibot 1.5.0, each checked by the judge of this package:
//   - parse: number takes finite numbers only; valibot also takes an infinite one
//   - parse: object and discriminatedUnion take a plain object only, whose prototype is Object.prototype or null;
//     valibot also takes an array, a Date, a Map or a class instance, and reads their keys
//   - parse: a key is read only if it is the object's own; valibot also reads an inherited one, such as toString
//   - parse: reject gives every unknown key an issue; valibot stops at the first
//   - parse: an array over maxLength gets that one issue and its elements are not read; valibot reads them too
//   - parse: the count of an array under minLength is reported even when an element is invalid; valibot skips it when
//     an element has the wrong type
//   - parse: a pattern is not tested on a text over maxLength; valibot tests it as well, and gives a second issue
//   - record: reserved names fail at the key instead of being silently dropped
//   - record: arrays are not plain objects
//   - tuple: a wrong length fails at the tuple before reading children
//   - map: paths count entries and distinguish keys from values
//   - set: paths count entries instead of using null
//   - union: no match always fails at the union, even with one typed branch
//   - intersect: conflicting defaults fail at the field
//   - lazy: the 65th active expansion fails before the factory runs
//   - refine: a failed child check blocks the parent check even if the child has the right type
import {
  bound,
  checkSchema,
  enumerable,
  fail,
  isLength,
  isRecord,
  lengthOf,
  make,
  merge,
  overBudget,
  put,
  unsafe,
  writing,
  type Codec,
  type Through,
  type InferInput,
  type InferOutput,
  type Leaf,
  type Reading,
  type Schema,
  type SchemaLiteral,
} from './read.ts';

export { parseAsync, refineAsync, type AsyncSchema, type ParseAsyncOptions } from './async.ts';
export { versioned } from './versioned.ts';
export { codec, encode } from './codec.ts';

export {
  parse,
  parse as decode,
  type Codec,
  type Leaf,
  type Through,
  refine,
  transform,
  withMessages,
  type InferInput,
  type InferOutput,
  type ParseOptions,
  type Schema,
  type SchemaLiteral,
  type SchemaPath,
  type SchemaIssue,
  type StandardOptions,
  type StandardProps,
  type StandardResult,
  type StandardSchema,
  type StandardTypes,
} from './read.ts';

function invalid(reading: Reading, expected: string): void {
  fail(reading, 'schema.invalid_type', { expected });
}

/**
 * The bounds of a text, in UTF-16 code units, and the pattern it must match. A pattern requires `maxLength`: it is not
 * tested on a text over it, so that it only ever meets a bounded text.
 * @since 0.2
 * @experimental
 */
export type StringOptions =
  | { readonly minLength?: number; readonly maxLength?: number; readonly pattern?: undefined }
  | {
      readonly minLength?: number;
      readonly maxLength: number;
      /** Without the `g` or `y` flag, whose `lastIndex` would make two reads differ. */
      readonly pattern: RegExp;
    };

/**
 * A schema of strings, any string by default: empty, with lone surrogates, of any length.
 * @pure
 * @sharing structural
 * @complexity O(1) to build; a read is O(1), plus the cost of `pattern`
 * @throws TypeError when a bound is not a whole number from 0, `minLength` is over `maxLength`, or `pattern` has the
 *   `g` or `y` flag or comes without `maxLength`
 * @since 0.2
 * @experimental
 * @example parse(string({ minLength: 2 }), 'a') // an error, code 'schema.too_short'
 */
export function string({ minLength, maxLength, pattern }: StringOptions = {}): Codec<string> {
  if (
    (bound(minLength) as number) > (bound(maxLength) as number) ||
    (pattern !== undefined && (maxLength === undefined || pattern.global || pattern.sticky))
  ) {
    throw new TypeError('minLength > maxLength, or pattern without maxLength or with g or y');
  }
  return make((input, reading) => {
    if (typeof input !== 'string') return invalid(reading, 'string');
    const { length } = input;
    if (length < (minLength as number)) fail(reading, 'schema.too_short', { length, minimum: minLength });
    if (length > (maxLength as number)) {
      fail(reading, 'schema.too_long', { length, maximum: maxLength });
    } else if (pattern && reading.issues.length <= reading.limit && !overBudget(reading, length >>> 6, Infinity, -1)) {
      reading.callback = true;
      if (!pattern.test(input)) fail(reading, 'schema.invalid_format', { pattern: pattern.source });
      reading.callback = false;
    }
    return input;
  });
}

/**
 * The bounds of a number, both included, and whether it must be whole.
 * @since 0.2
 * @experimental
 */
export interface NumberOptions {
  readonly min?: number;
  readonly max?: number;
  readonly integer?: boolean;
}

/**
 * A schema of finite numbers: `NaN` and the infinities are refused, as they are by JSON; `-0` is kept.
 * @pure
 * @sharing structural
 * @complexity O(1)
 * @throws TypeError when a bound is not a finite number, or `min` is over `max`
 * @since 0.2
 * @experimental
 * @example parse(number({ max: 10 }), 11) // an error, code 'schema.too_large'
 */
export function number({ min, max, integer }: NumberOptions = {}): Codec<number> {
  if (
    (min !== undefined && !Number.isFinite(min)) ||
    (max !== undefined && !Number.isFinite(max)) ||
    (min as number) > (max as number)
  ) {
    throw new TypeError('expected finite min <= max');
  }
  return make((input, reading) => {
    if (!Number.isFinite(input)) return invalid(reading, 'number');

    if ((input as number) < (min as number)) {
      fail(reading, 'schema.too_small', { minimum: min });
    }
    if ((input as number) > (max as number)) {
      fail(reading, 'schema.too_large', { maximum: max });
    }
    if (integer === true && !Number.isInteger(input)) {
      fail(reading, 'schema.not_integer');
    }
    return input;
  });
}

/**
 * A schema of `true` and `false`: a checkbox. Nothing else is read as one, neither `0`, `'false'` nor a `Boolean`.
 * @pure
 * @sharing identity-preserving
 * @complexity O(1)
 * @throws never
 * @since 0.2
 * @experimental
 * @example parse(boolean(), 'true') // an error, code 'schema.invalid_type'
 */
export function boolean(): Codec<boolean> {
  return make((input, reading) => (typeof input === 'boolean' ? input : invalid(reading, 'boolean')));
}

/**
 * A schema that holds its literal, which an option of a `discriminatedUnion` reads.
 * @since 0.2
 * @experimental
 */
export interface LiteralSchema<T extends SchemaLiteral> extends Codec<T> {
  readonly literal: T;
}

/**
 * A schema of one value, compared by `===`: `literal(0)` also takes `-0`, and gives back what it read.
 * @pure
 * @sharing identity-preserving
 * @complexity O(1)
 * @throws TypeError when `value` is `NaN`, which no value equals, or is not a literal
 * @since 0.2
 * @experimental
 * @example parse(literal('card'), 'cash') // an error, code 'schema.invalid_value'
 */
export function literal<const T extends SchemaLiteral>(value: T): LiteralSchema<T> {
  if (value !== null && typeof value !== 'string' && typeof value !== 'boolean' && !Number.isFinite(value)) {
    throw new TypeError(`not a literal: ${String(value)}`);
  }
  const expected = Object.freeze([value]);
  return make(
    (input, reading) => {
      if (input !== value) {
        fail(reading, 'schema.invalid_value', { expected });
      }
      return input;
    },
    { literal: value },
  );
}

/**
 * A schema of one of a few texts or numbers, compared by `===`: the options of a select or of radio buttons.
 * `picklist([0])` also takes `-0`, and a read gives back what it read.
 * @pure
 * @sharing identity-preserving
 * @complexity O(n) to build (n = number of options); a read is O(1)
 * @throws TypeError when there is no option, an option is not a string or a finite number, or two options are the same
 * @since 0.2
 * @experimental
 * @example parse(picklist(['EUR', 'USD']), 'GBP') // an error, code 'schema.invalid_value'
 */
export function picklist<const T extends readonly (string | number)[]>(options: T): Codec<T[number]> {
  // A Set compares as `===` does once NaN is refused: `0` and `-0` are one option.
  const allowed = new Set<unknown>(Array.isArray(options) ? options : []);
  if (
    allowed.size === 0 ||
    allowed.size !== options.length ||
    options.some((option) => typeof option !== 'string' && !Number.isFinite(option))
  ) {
    throw new TypeError(`not a list of distinct texts or finite numbers: ${String(options)}`);
  }
  const expected = Object.freeze([...options]);
  return make((input, reading) => {
    if (!allowed.has(input)) {
      fail(reading, 'schema.invalid_value', { expected });
    }
    return input;
  });
}

/**
 * A schema an object may leave out.
 * @since 0.2
 * @experimental
 */
export interface OptionalSchema<Input, Output = Input> extends Schema<Input, Output> {
  readonly optional: true;
}

/**
 * The options of `optional`.
 * @since 0.2
 * @experimental
 */
export interface OptionalOptions {
  /** Takes an absent key only, and refuses an explicit `undefined`. */
  readonly exactOptional?: boolean;
}

/**
 * `schema`, or nothing: an object may leave the key out, and an explicit `undefined` is kept as it is, unless
 * `exactOptional` refuses it. Under `exactOptionalPropertyTypes`, the types say the same.
 * @pure
 * @sharing structural
 * @complexity O(1) to build; a read costs that of `schema`
 * @throws TypeError when `schema` is not a schema
 * @since 0.2
 * @experimental
 * @example parse(object({ age: optional(number()) }), {}) // { ok: true, value: {} }
 */
export function optional<S extends Schema, const Exact extends boolean = false>(
  schema: S,
  options: OptionalOptions & { readonly exactOptional?: Exact } = {},
): OptionalSchema<InferInput<S> | undefined, InferOutput<S> | undefined> &
  Through<S> & { readonly inner: S; readonly exact: Exact } {
  checkSchema(schema);
  const exact = options.exactOptional === true;
  return make((input, reading) => (input === undefined && !exact ? input : schema['~run'](input, reading)), {
    optional: true,
    inner: schema,
    exact,
  });
}

/**
 * `schema`, or `null`. An object must still hold the key: absence and `null` are two states, stated one by one.
 * @pure
 * @sharing structural
 * @complexity O(1) to build; a read costs that of `schema`
 * @throws TypeError when `schema` is not a schema
 * @since 0.2
 * @experimental
 * @example parse(nullable(string()), null) // { ok: true, value: null }
 */
export function nullable<S extends Schema>(
  schema: S,
): Schema<InferInput<S> | null, InferOutput<S> | null> &
  Through<S> & {
    readonly nullable: S;
  } {
  checkSchema(schema);
  return make((input, reading) => (input === null ? input : schema['~run'](input, reading)), { nullable: schema });
}

/**
 * Bounds on the number of elements of an array. The read limit applies independently.
 * @since 0.2
 * @experimental
 */
export interface ArrayOptions {
  readonly minLength?: number;
  readonly maxLength?: number;
}

/**
 * A schema of arrays. An array over `maxLength` gets that one issue, and no element is read. Otherwise each element is
 * read in turn, a hole as `undefined`, and `minLength` is checked after them, so that one read reports them all. The
 * output is a new dense array.
 * @pure
 * @sharing structural
 * @complexity O(n) (n = number of elements), times the cost of `element`
 * @throws TypeError when `element` is not a schema, a bound is not a whole number from 0, or `minLength` is over
 *   `maxLength`
 * @since 0.2
 * @experimental
 * @example parse(array(number()), [1, 'a']) // an error at path [1], code 'schema.invalid_type'
 */
export function array<S extends Schema>(
  element: S,
  { minLength, maxLength }: ArrayOptions = {},
): Schema<InferInput<S>[], InferOutput<S>[]> &
  Through<S> & {
    readonly element: S;
  } & ArrayOptions {
  checkSchema(element);
  if ((bound(minLength) as number) > (bound(maxLength) as number)) throw new TypeError('minLength > maxLength');
  return make(
    (input, reading) => {
      if (!Array.isArray(input)) return invalid(reading, 'array');
      const { length } = input;
      if (!isLength(length) || length >= 2 ** 32) return fail(reading, 'schema.unreadable');
      const maximum = Math.min(maxLength ?? Infinity, reading.maxElements);
      if (overBudget(reading, length, maximum)) return;
      const { path, issues } = reading;
      const output: unknown[] = [];
      for (let index = 0; index < length && issues.length <= reading.limit; index += 1) {
        path.push(index);
        output.push(element['~run'](input[index], reading));
        path.pop();
      }
      if (length < (minLength as number)) {
        fail(reading, 'schema.too_small', { minimum: minLength });
      }
      return output;
    },
    { element, minLength, maxLength },
  );
}

/**
 * The fields of an object schema: a schema per key.
 * @since 0.2
 * @experimental
 */
export type Entries = Readonly<Record<string, Schema<unknown, unknown>>>;

/**
 * What an object does with a key it does not declare: drop it (`strip`), give it the issue `schema.unknown_key`
 * (`reject`, for untrusted input), or keep it unchecked (`passthrough`), but for `__proto__`, `constructor` and
 * `prototype` among the keys of that object. A value kept is not walked: what it holds is its own.
 * @since 0.2
 * @experimental
 */
export type UnknownKeys = 'strip' | 'reject' | 'passthrough';

/**
 * The options of `object`.
 * @since 0.2
 * @experimental
 */
export interface ObjectOptions<U extends UnknownKeys = UnknownKeys> {
  /** `strip` by default. */
  readonly unknownKeys?: U;
}

// An index signature, even a template pattern, requires no particular key.
type LiteralNames<K> = K extends PropertyKey ? ({} extends Record<K, unknown> ? never : K) : never;
type Certain<T, All = T> = T extends unknown
  ? All extends T
    ? T extends readonly FieldName[]
      ? number extends T['length']
        ? false
        : false extends { [I in keyof T]: Certain<T[I]> }[number]
          ? false
          : true
      : T extends FieldName
        ? T extends LiteralNames<T>
          ? true
          : false
        : keyof T extends LiteralNames<keyof T>
          ? T extends Record<keyof T, unknown>
            ? true
            : false
          : false
    : false
  : never;

type OptionalName<S, K> = S extends { optional: infer F extends boolean }
  ? { input: K; output: F extends true ? K : never }
  : never;
type OptionalKeys<E> = { [K in keyof E]-?: OptionalName<E[K], K> }[keyof E];

// One object type in an editor's tooltip, where two mapped types would show as an intersection.
type Flatten<T> = { [K in keyof T]: T[K] } & {};

type Side = 'input' | 'output';
type Value<S extends Schema, P extends Side> = NonNullable<S['~standard']['types']>[P];
// Only a known exact field separates absence from its inner type. Widening must keep the possibility of absence.
type FieldValue<S extends Schema, P extends Side> = S extends { exact: true; inner: infer Inner extends Schema }
  ? Value<Inner, P>
  : Value<S, P>;
type Fields<E extends Entries, P extends Side, Keys extends keyof E> = [Keys] extends [never]
  ? { -readonly [K in keyof E]: NonNullable<E[K]['~standard']['types']>[P] }
  : Flatten<
      { -readonly [K in Exclude<keyof E, Keys>]: NonNullable<E[K]['~standard']['types']>[P] } & {
        -readonly [K in Keys]?: FieldValue<E[K], P>;
      }
    >;

/**
 * The type of a value an object schema takes.
 * @since 0.2
 * @experimental
 */
export type ObjectInput<E extends Entries> =
  Certain<E> extends true ? Fields<E, 'input', OptionalKeys<E>['input']> : never;

type Guaranteed<E extends Entries> = {
  [K in keyof E as {} extends Pick<E, K> ? never : K extends OptionalKeys<E>['output'] ? never : K]: InferOutput<E[K]>;
};

/**
 * The type of the value an object schema gives.
 * @since 0.2
 * @experimental
 */
export type ObjectOutput<E extends Entries> =
  Certain<E> extends true ? Fields<E, 'output', OptionalKeys<E>['output']> : Guaranteed<E> & Record<string, unknown>;

/**
 * A schema of objects, which holds its fields.
 * @since 0.2
 * @experimental
 */
export interface ObjectSchema<E extends Entries, U extends UnknownKeys = 'strip'>
  extends
    Schema<
      ObjectInput<E>,
      U extends 'passthrough' ? ObjectOutput<E> & { readonly [key: string]: unknown } : ObjectOutput<E>
    >,
    Through<Certain<E> extends true ? E[keyof E] : Schema> {
  readonly entries: E;
  readonly unknownKeys: U;
}

type Named<E> = E & { [key: symbol]: never };

/**
 * A schema of plain objects: a prototype of `Object.prototype` or `null`, own keys only. An absent key is
 * `schema.missing` unless its schema is `optional` or `withDefault`; the output is fresh.
 * @pure
 * @sharing structural
 * @complexity O(k) to build and to read (k = number of declared keys), plus, to read, the fields' cost and, unless
 *   `strip`, the keys of the input
 * @throws TypeError when `entries` is not a plain object (`{ __proto__: string() }` sets its prototype), an entry is
 *   not a schema, is hidden, has a symbol key, or its key is `__proto__`, `constructor` or `prototype`
 * @throws what a callback throws when reading
 * @since 0.2
 * @experimental
 * @example parse(object({ name: string() }), { name: 'Ada', x: 1 }) // { ok: true, value: { name: 'Ada' } }
 */
export function object<const E extends Entries, const U extends UnknownKeys = 'strip'>(
  entries: Named<E>,
  { unknownKeys = 'strip' as U }: ObjectOptions<U> = {},
): ObjectSchema<E, U> {
  if (!isRecord(entries)) throw new TypeError('expected entries');
  const fields = Reflect.ownKeys(entries);
  const copy = Object.freeze(
    Object.fromEntries(
      fields.map((key): [string, Schema] => {
        if (!enumerable(entries, key) || unsafe.includes(key)) throw new TypeError('unsafe or hidden key');
        return [key, checkSchema(entries[key])];
      }),
    ),
  );
  const size = fields.length;
  return make(
    (input, reading) => {
      if (!isRecord(input)) return invalid(reading, 'object');
      if (overBudget(reading, size)) return;
      const { path, issues } = reading;
      const names = unknownKeys !== 'strip' && Reflect.ownKeys(input);
      // A spread creates own data properties even over inherited setters. Copying a wide shape costs more.
      const small = !names && size <= 8;
      if (names && overBudget(reading, names.length)) return;
      const output: Record<string, unknown> = small ? { ...copy } : { __proto__: null };
      for (const key of fields as string[]) {
        if (issues.length > reading.limit) return;
        const field = copy[key] as Schema & { readonly optional?: boolean };
        path.push(key);
        if (Object.hasOwn(input, key)) output[key] = field['~run'](input[key], reading);
        else if (!Object.hasOwn(field, 'optional')) fail(reading, 'schema.missing');
        else if (!field.optional) output[key] = field['~run'](undefined, reading);
        else delete output[key];
        path.pop();
      }
      if (names) {
        for (const key of names) {
          if (issues.length > reading.limit) return;
          if (Object.hasOwn(copy, key) || !enumerable(input, key)) continue;
          path.push(key);
          if (unknownKeys !== 'passthrough') fail(reading, 'schema.unknown_key');
          else if (!unsafe.includes(key)) output[key] = input[key];
          path.pop();
        }
      }
      return small ? output : Object.setPrototypeOf(output, Object.prototype);
    },
    { entries: copy, unknownKeys },
  );
}

/**
 * An option of a discriminated union under the key `K`: an object schema whose field `K` is a literal.
 * @since 0.2
 * @experimental
 */
export type UnionOption<K extends string> = Schema<unknown, unknown> & {
  readonly entries: { readonly [Key in K]: LiteralSchema<SchemaLiteral> };
};

/**
 * A schema of objects of several forms, told apart by the literal under `key`: the option it names reads the object,
 * and the issues are those of that option alone. An absent `key` is `schema.missing`, and a value no option names is
 * `schema.invalid_value`, both at `key`.
 * @pure
 * @sharing structural
 * @complexity O(n) to build (n = number of options); a read is O(1), plus the cost of the option
 * @throws TypeError when an option is not a schema or has no literal under `key`, or two options have the same one
 * @throws what a callback throws when reading
 * @since 0.2
 * @experimental
 * @example
 * const pay = discriminatedUnion('by', [object({ by: literal('card') }), object({ by: literal('cash') })]);
 * parse(pay, { by: 'cash' }) // { ok: true, value: { by: 'cash' } }
 */
export function discriminatedUnion<K extends string, const O extends readonly UnionOption<K>[]>(
  key: K,
  options: O,
): Schema<InferInput<O[number]>, InferOutput<O[number]>> & Through<O[number]> {
  const optionOf = new Map<unknown, Schema>();
  for (const option of options) {
    checkSchema(option);
    const field = (option as Partial<UnionOption<K>> | undefined)?.entries?.[key] as
      Partial<LiteralSchema<SchemaLiteral>> | undefined;
    if (field === undefined || !('literal' in field) || optionOf.has(field.literal)) {
      throw new TypeError(`an option needs its own literal under ${key}`);
    }
    optionOf.set(field.literal, option);
  }
  const expected = Object.freeze([...optionOf.keys()]);
  return make((input, reading) => {
    if (!isRecord(input)) {
      fail(reading, 'schema.invalid_type', { expected: 'object' });
      return input;
    }
    if (overBudget(reading, 1, Infinity)) return input;
    const { path } = reading;
    path.push(key);
    const present = Object.hasOwn(input, key);
    const option = present ? optionOf.get(input[key]) : undefined;
    if (option !== undefined) {
      path.pop();
      return option['~run'](input, reading);
    }
    if (present) {
      fail(reading, 'schema.invalid_value', { expected });
    } else {
      fail(reading, 'schema.missing');
    }
    path.pop();
    return input;
  });
}

/**
 * Substitutes `value` for an absent field or an explicit `undefined`, then reads it through `schema`.
 * The key is optional on input and required on output.
 * @pure
 * @sharing structural
 * @complexity O(1) plus the cost of the inner read
 * @throws TypeError when given no schema, and whatever the inner schema throws on a read
 * @since 0.2
 * @experimental
 */
export function withDefault<S extends Schema>(
  schema: S,
  value: InferInput<S>,
): Schema<InferInput<S> | undefined, InferOutput<S>> &
  Through<S> & {
    readonly optional: false;
  } {
  checkSchema(schema);
  return make((input, reading) => schema['~run'](input === undefined && !reading[writing()] ? value : input, reading), {
    optional: false,
  });
}

/**
 * Resolves the factory on the first read. By default up to 64 nested lazy calls may be active, even at the same path.
 * @pure
 * @sharing structural
 * @complexity O(1) per call plus the factory and the schema it returns
 * @throws TypeError for a missing factory or a result that is no schema, and whatever the factory throws
 * @since 0.2
 * @experimental
 */
export function lazy<I, O = I>(factory: () => Schema<I, O>): Schema<I, O> {
  if (typeof factory !== 'function') throw new TypeError('expected a schema factory');
  let resolved: Schema<I, O> | undefined;
  return make((input, reading) => {
    if (overBudget(reading, 1, Infinity, reading.depth)) return input;
    if (resolved === undefined) {
      reading.callback = true;
      const schema = factory();
      checkSchema(schema);
      resolved = schema;
      reading.callback = false;
    }
    reading.depth++;
    const output = resolved['~run'](input, reading);
    reading.depth--;
    return output;
  });
}

type Dictionary<K extends string, V> = string extends K ? Record<string, V> : Partial<Record<K, V>>;

/**
 * Checks the own enumerable names and values of a plain object. A forbidden write name gives `schema.unknown_key`.
 * Read a value only after its name passes and converts to a safe, unique string (`schema.conflict` on a collision).
 * At most 10,000 names by default. Even inherited names become own data properties on the output.
 * @pure
 * @sharing structural
 * @complexity O(n) (n = names), plus the key and value reads
 * @throws TypeError for an invalid schema, and whatever the inner schemas throw on a read
 * @since 0.2
 * @experimental
 */
export function record<K extends Schema<string, string>, V extends Schema>(
  key: K,
  value: V,
): Schema<Dictionary<InferInput<K>, InferInput<V>>, Dictionary<InferOutput<K>, InferOutput<V>>> &
  Through<K | V> & {
    readonly recordValue: V;
    readonly recordKey: K;
  } {
  checkSchema(key);
  checkSchema(value);
  return make(
    (input, reading) => {
      if (!isRecord(input)) return invalid(reading, 'object');
      if (overBudget(reading, 0)) return input;
      const names = Reflect.ownKeys(input);
      if (overBudget(reading, names.length)) return input;
      const output = {};
      const { path, issues } = reading;
      for (const name of names) {
        if (issues.length > reading.limit) break;
        if (!enumerable(input, name)) continue;
        path.push(name);
        if (unsafe.includes(name)) {
          fail(reading, 'schema.unknown_key');
        } else {
          const start = issues.length;
          const converted = key['~run'](name, reading);
          if (issues.length === start) {
            if (typeof converted !== 'string') {
              reading.callback = true;
              throw new TypeError('expected a string key');
            }
            if (unsafe.includes(converted)) fail(reading, 'schema.unknown_key');
            else if (Object.hasOwn(output, converted)) fail(reading, 'schema.conflict');
            else if (Object.hasOwn(input, name)) put(output, converted, value['~run'](input[name], reading));
          }
        }
        path.pop();
      }
      return output;
    },
    { recordKey: key, recordValue: value },
  );
}

function snapshot(items: readonly Schema[], allowEmpty = false): Schema[] {
  if (!Array.isArray(items) || (!allowEmpty && !items.length)) throw new TypeError('expected a list of schemas');
  const copy = [...items];
  for (const item of copy) checkSchema(item);
  return copy;
}

/**
 * An array of exactly as many elements as there are schemas, read in order after the length check.
 * @pure
 * @sharing structural
 * @complexity O(n) (n = items), plus the element reads
 * @throws TypeError for an invalid schema list, and whatever the inner schemas throw on a read
 * @since 0.2
 * @experimental
 */
export function tuple<const T extends readonly Schema[]>(
  items: T,
): Schema<{ -readonly [K in keyof T]: InferInput<T[K]> }, { -readonly [K in keyof T]: InferOutput<T[K]> }> &
  Through<T[number]> & {
    readonly items: Readonly<T>;
  } {
  const fields = snapshot(items, true);
  const size = fields.length;
  return make(
    (input, reading) => {
      if (!Array.isArray(input)) return invalid(reading, 'array');
      const length = lengthOf(input, reading, size);
      if (length < 0) return input;
      if (length < size) {
        fail(reading, 'schema.too_small', { minimum: size });
      } else {
        const output = [];
        for (let i = 0; i < size && reading.issues.length <= reading.limit; i++) {
          reading.path.push(i);
          output.push(fields[i]!['~run'](input[i], reading));
          reading.path.pop();
        }
        return output;
      }
      return input;
    },
    { items: Object.freeze(fields) },
  );
}

// The native size getter checks the internal slot and ignores a subclass's overrides and forged prototypes.
function sizeOf(input: unknown, reading: Reading, expected: 'map' | 'set'): number {
  let size: number;
  try {
    size = Reflect.get(expected === 'map' ? Map.prototype : Set.prototype, 'size', input);
  } catch {
    fail(reading, 'schema.invalid_type', { expected });
    return -1;
  }
  const depth = reading.path.length + (expected === 'map' && size ? 1 : 0);
  return overBudget(reading, size, reading.maxElements, depth) ? -1 : size;
}

/**
 * A fresh map with checked entries in insertion order. Paths use the entry index then 0 for key or 1 for value.
 * @pure
 * @sharing structural
 * @complexity O(n) (n = entries, up to one million by default), plus the key and value reads
 * @throws TypeError for an invalid schema, and whatever the inner schemas throw on a read
 * @since 0.2
 * @experimental
 */
export function map<K extends Schema, V extends Schema>(
  key: K,
  value: V,
): Schema<Map<InferInput<K>, InferInput<V>>, Map<InferOutput<K>, InferOutput<V>>> &
  Through<K | V> & { readonly mapValue: V; readonly mapKey: K } {
  checkSchema(key);
  checkSchema(value);
  return make(
    (input, reading) => {
      const size = sizeOf(input, reading, 'map');
      if (size < 0) return input;
      const output = new Map<unknown, unknown>();
      const { path, issues } = reading;
      let index = 0;
      for (const [k, v] of Map.prototype.entries.call(input)) {
        path.push(index++, 0);
        const start = issues.length;
        const name = key['~run'](k, reading);
        if (issues.length === start && output.has(name)) fail(reading, 'schema.conflict');
        path[path.length - 1] = 1;
        if (issues.length <= reading.limit) {
          const accepted = issues.length === start;
          const item = value['~run'](v, reading);
          if (accepted) output.set(name, item);
        }
        path.length -= 2;
        if (index >= size || issues.length > reading.limit) break;
      }
      return output;
    },
    { mapKey: key, mapValue: value },
  );
}

/**
 * A fresh set with checked members in insertion order. Paths use the member index.
 * @pure
 * @sharing structural
 * @complexity O(n) (n = members, up to one million by default), plus the member reads
 * @throws TypeError for an invalid schema, and whatever the inner schemas throw on a read
 * @since 0.2
 * @experimental
 */
export function set<V extends Schema>(
  value: V,
): Schema<Set<InferInput<V>>, Set<InferOutput<V>>> & Through<V> & { readonly member: V } {
  checkSchema(value);
  return make(
    (input, reading) => {
      const size = sizeOf(input, reading, 'set');
      if (size < 0) return input;
      const output = new Set<unknown>();
      const { path, issues } = reading;
      let index = 0;
      for (const item of Set.prototype.values.call(input)) {
        path.push(index++);
        const start = issues.length;
        const converted = value['~run'](item, reading);
        if (issues.length === start) {
          const before = output.size;
          if (output.add(converted).size === before) fail(reading, 'schema.conflict');
        }
        path.pop();
        if (index >= size || issues.length > reading.limit) break;
      }
      return output;
    },
    { member: value },
  );
}

type Options = readonly [Schema, ...Schema[]];

/**
 * Tries options in order, discarding the issues of each failed trial. One `schema.no_match` here if none succeeds.
 * @pure
 * @sharing structural
 * @complexity O(n) (n = options), plus the reads and the issues of the options tried
 * @throws TypeError for an empty or invalid schema list, and whatever the inner schemas throw on a read
 * @since 0.2
 * @experimental
 */
export function union<const T extends Options>(
  options: T,
): Schema<InferInput<T[number]>, InferOutput<T[number]>> & Through<T[number]> {
  const choices = snapshot(options);
  const schema = make<Schema<InferInput<T[number]>, InferOutput<T[number]>> & Through<T[number]>>((input, reading) => {
    const { issues } = reading;
    const start = issues.length;
    for (const choice of choices) {
      if (overBudget(reading, 1, Infinity, -1)) return input;
      // A discarded issue cannot end the read or save work for a later trial.
      const { limit, maxIssues } = reading;
      // The stop threshold still bounds the trial. Only committed issues can trigger the overflow notice.
      if (maxIssues !== Infinity) reading.limit = maxIssues;
      if (start < maxIssues) reading.maxIssues = Infinity;
      try {
        const output = choice['~run'](input, reading);
        if (issues.length === start) {
          reading[writing()]?.(schema, output, input, reading);
          if (issues.length === start) return output;
        }
      } finally {
        reading.maxIssues = maxIssues;
        if (reading.remaining < 0) {
          issues[start] = issues[issues.length - 1]!;
          issues.length = start + 1;
        } else {
          issues.length = start;
          reading.limit = limit;
        }
      }
      if (reading.remaining < 0) return input;
    }
    fail(reading, 'schema.no_match');
    return input;
  });
  return schema;
}

// A missing optional field places no constraint on the value another branch contributes.
type RequiredOutput<T> = T extends
  ReadonlyMap<unknown, unknown> | ReadonlySet<unknown> | Date | ((...args: never[]) => unknown)
  ? T
  : T extends readonly unknown[]
    ? { [K in keyof T]: RequiredOutput<T[K]> }
    : T extends object
      ? { [K in keyof T as {} extends Pick<T, K> ? never : K]: RequiredOutput<T[K]> }
      : T;

// Numeric literal keys exclude a spread that can contribute no parts.
type Common<T extends Options, Side extends 'input' | 'output'> = T extends unknown
  ? {
      [K in keyof T]: (value: Side extends 'input' ? InferInput<T[K]> : RequiredOutput<InferOutput<T[K]>>) => void;
    }[keyof T & `${number}`] extends (value: infer V) => void
    ? V
    : never
  : never;

/**
 * Reads each option on the original input. Merges agreeing outputs, reporting the first conflict at its path.
 * Only required fields constrain a combined output. Defaults and conversions can make a second read fail.
 * @pure
 * @sharing structural
 * @complexity O(n) (n = options and slots visited while merging), plus the option reads
 * @throws TypeError for an empty or invalid schema list, and whatever the inner schemas throw on a read
 * @since 0.2
 * @experimental
 */
export function intersect<const T extends Options>(
  options: T,
): Schema<Common<T, 'input'>, T extends readonly [Schema] ? InferOutput<T[0]> : Common<T, 'output'>> {
  const parts = snapshot(options);
  return make((input, reading) => {
    if (overBudget(reading, parts.length, Infinity, -1)) return input;
    const start = reading.issues.length;
    const outputs = [];
    for (const part of parts) {
      outputs.push(part['~run'](input, reading));
      if (reading.issues.length > reading.limit) return input;
    }
    let output = outputs[0];
    const owned = new WeakSet<object>();
    for (let i = 1; i < outputs.length && reading.issues.length === start; i++) {
      output = merge(output, outputs[i], reading, owned);
    }
    return output;
  });
}

type Shape<E extends Entries, U extends UnknownKeys> = Schema & { readonly entries: E; readonly unknownKeys: U };

function checkObject(schema: Shape<Entries, UnknownKeys>): void {
  checkSchema(schema);
  if (!Object.hasOwn(schema, 'entries')) throw new TypeError('expected an object schema');
}

function select(
  schema: Shape<Entries, UnknownKeys>,
  keys: readonly (string | number)[],
  keep: boolean,
): Shape<Entries, UnknownKeys> {
  checkObject(schema);
  const names = new Set<string>();
  for (const key of keys) {
    const name = String(key);
    if (!Object.hasOwn(schema.entries, name)) throw new TypeError('undeclared field');
    names.add(name);
  }
  const fields: Record<string, Schema> = Object.create(null);
  for (const name of Object.keys(schema.entries)) {
    if (names.has(name) === keep) fields[name] = schema.entries[name]!;
  }
  return object(fields, schema);
}

type FieldName = string | number;
type NumericAlias<K> = K extends `${infer N extends number}` ? (`${N}` extends K ? N : never) : never;
type NamesOf<E> = (keyof E & FieldName) | `${keyof E & number}` | NumericAlias<keyof E>;
type Matching<E, K extends FieldName> = {
  [P in keyof E & FieldName]: `${P}` extends `${K}` ? P : never;
}[keyof E & FieldName];

type Selection<E, K extends readonly FieldName[], Fields> = false extends Certain<E> | Certain<K> ? Entries : Fields;

/**
 * Keeps the named fields in declaration order, with the original unknown key policy.
 * An uncertain declaration or selection guarantees no input shape or inverse. Check unknown fields before use.
 * @pure
 * @sharing structural
 * @complexity O(n) to build (n = declared and requested names)
 * @throws TypeError for a non-object schema or an undeclared name
 * @since 0.2
 * @experimental
 */
export function pick<E extends Entries, U extends UnknownKeys, const K extends readonly NamesOf<E>[]>(
  schema: Shape<E, U>,
  keys: K,
): ObjectSchema<Selection<E, K, Pick<E, Matching<E, K[number]>>>, U> {
  return select(schema, keys, true) as ObjectSchema<Selection<E, K, Pick<E, Matching<E, K[number]>>>, U>;
}

/**
 * Removes the named fields. The original unknown key policy applies to those names too.
 * Dynamic key lists have the same limits on inference as in `pick`.
 * @pure
 * @sharing structural
 * @complexity O(n) to build (n = declared and requested names)
 * @throws TypeError for a non-object schema or an undeclared name
 * @since 0.2
 * @experimental
 */
export function omit<E extends Entries, U extends UnknownKeys, const K extends readonly NamesOf<E>[]>(
  schema: Shape<E, U>,
  keys: K,
): ObjectSchema<Selection<E, K, Omit<E, Matching<E, K[number]>>>, U> {
  return select(schema, keys, false) as ObjectSchema<Selection<E, K, Omit<E, Matching<E, K[number]>>>, U>;
}

type Extended<E, F> = false extends Certain<E> | Certain<F>
  ? Entries & { [K in keyof F as {} extends Pick<F, K> ? never : K]: F[K] }
  : Omit<E, Matching<E, keyof F & FieldName>> & F;

/**
 * Adds or replaces fields as with object spread. Keeps the original unknown key policy.
 * @pure
 * @sharing structural
 * @complexity O(n) to build (n = original and supplied fields)
 * @throws TypeError for a non-object schema or invalid entries, and whatever an entry getter throws
 * @since 0.2
 * @experimental
 */
export function extend<E extends Entries, U extends UnknownKeys, const F extends Entries>(
  schema: Shape<E, U>,
  entries: Named<F>,
): ObjectSchema<Extended<E, F>, U> {
  checkObject(schema);
  const extra = object<F>(entries).entries;
  const extended: Shape<Entries, U> = object<Entries, U>({ ...schema.entries, ...extra }, schema);
  return extended as ObjectSchema<Extended<E, F>, U>;
}

type Loose<S extends Schema> = S extends { optional: true } ? S : ReturnType<typeof optional<S>>;
type Patch<E extends Entries> = { [K in keyof E]: Loose<E[K]> };
type DeepTuple<T extends readonly Schema[], P extends Side> = { -readonly [K in keyof T]: Deep<T[K], P> };
type Deep<S extends Schema, P extends Side> =
  S extends Shape<infer E, infer U>
    ? Value<ObjectSchema<DeepFields<E>, U>, P>
    : S extends { inner: infer V extends Schema; exact: infer X }
      ? Deep<V, P> | (X extends true ? never : undefined)
      : S extends { nullable: infer V extends Schema }
        ? Deep<V, P> | null
        : S extends { element: infer V extends Schema }
          ? Deep<V, P>[]
          : S extends { items: infer T extends readonly Schema[] }
            ? DeepTuple<T, P>
            : S extends { recordKey: infer K extends Schema<string, string>; recordValue: infer V extends Schema }
              ? Dictionary<Value<K, P>, Deep<V, P>>
              : S extends { mapKey: infer K extends Schema; mapValue: infer V extends Schema }
                ? Map<Value<K, P>, Deep<V, P>>
                : S extends { member: infer V extends Schema }
                  ? Set<Deep<V, P>>
                  : S extends Leaf<unknown, unknown>
                    ? Value<S, P>
                    : Extract<Value<S, P>, object> extends never
                      ? Value<S, P>
                      : unknown;
type DeepField<S extends Schema> = S extends { exact: true; inner: infer V extends Schema }
  ? ReturnType<typeof optional<Schema<Deep<V, 'input'>, Deep<V, 'output'>>, true>>
  : OptionalSchema<Deep<S, 'input'> | undefined, Deep<S, 'output'> | undefined>;
type DeepFields<E extends Entries> = {
  [K in keyof E]: DeepField<E[K]> & Through<E[K]>;
};

function patchFields(
  schema: Shape<Entries, UnknownKeys>,
  visit?: (child: Schema) => Schema,
): Shape<Entries, UnknownKeys> {
  const fields: Record<string, Schema> = Object.create(null);
  for (const name of Object.keys(schema.entries)) {
    const child = schema.entries[name]!;
    const field = visit ? visit(child) : child;
    fields[name] =
      Object.hasOwn(field, 'optional') && 'optional' in field && field.optional === true ? field : optional(field);
  }
  return object(fields, schema);
}

/**
 * Makes each field optional, preserving fields already optional, including exact ones.
 * @pure
 * @sharing structural
 * @complexity O(n) to build (n = declared fields)
 * @throws TypeError for a non-object schema
 * @since 0.2
 * @experimental
 */
export function partial<E extends Entries, U extends UnknownKeys>(schema: Shape<E, U>): ObjectSchema<Patch<E>, U> {
  checkObject(schema);
  return patchFields(schema) as ObjectSchema<Patch<E>, U>;
}

/**
 * Like `partial`, through objects, optional and nullable wrappers, arrays, tuples, record and map values and sets.
 * Other nodes, including defaults, callbacks, unions and lazy schemas, keep their original requirements.
 * Widening a child to `Schema` can erase its structure and leave its patched value unknown.
 * @pure
 * @sharing structural
 * @complexity O(n) to build (n = schema nodes and slots visited)
 * @throws TypeError for a non-object schema
 * @since 0.2
 * @experimental
 */
export function deepPartial<E extends Entries, U extends UnknownKeys>(
  schema: Shape<E, U>,
): ObjectSchema<DeepFields<E>, U> {
  checkObject(schema);
  const seen = new Map<Schema, Schema>();
  function visit(child: Schema): Schema {
    const previous = seen.get(child);
    if (previous) return previous;
    const result = descend(child);
    seen.set(child, result);
    return result;
  }
  function descend(child: Schema): Schema {
    if (Object.hasOwn(child, 'entries')) return patchFields(child as Shape<Entries, UnknownKeys>, visit);
    if (Object.hasOwn(child, 'inner')) {
      const field = child as ReturnType<typeof optional>;
      return optional(visit(field.inner), { exactOptional: field.exact });
    }
    if (Object.hasOwn(child, 'nullable')) return nullable(visit((child as ReturnType<typeof nullable>).nullable));
    if (Object.hasOwn(child, 'element')) {
      const list = child as ReturnType<typeof array>;
      return array(visit(list.element), list);
    }
    if (Object.hasOwn(child, 'items')) return tuple((child as ReturnType<typeof tuple>).items.map(visit));
    if (Object.hasOwn(child, 'recordValue')) {
      const dict = child as ReturnType<typeof record>;
      return record(dict.recordKey, visit(dict.recordValue));
    }
    if (Object.hasOwn(child, 'mapValue')) {
      const dict = child as ReturnType<typeof map>;
      return map(dict.mapKey, visit(dict.mapValue));
    }
    if (Object.hasOwn(child, 'member')) return set(visit((child as ReturnType<typeof set>).member));
    return child;
  }
  return patchFields(schema, visit) as ObjectSchema<DeepFields<E>, U>;
}
