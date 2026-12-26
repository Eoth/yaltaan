// Selecting fields by a mask, ARCHITECTURE.md §7.1 and ADR 0021. A mask names fields the way the value nests them:
// `true` takes a field whole, a nested mask walks into it, and a mask on an array applies to each element. The
// compiler checks every key of a mask against the type of the value, at every depth, so a field renamed in the model
// breaks the build instead of a comparison or a log line. Then merging, defaults and mapping, ARCHITECTURE.md §7.1:
// one record laid over or mapped into another.
//
// Support table, for every function of this module:
//   records (prototype Object.prototype or null)  own enumerable string keys, symbols opt-in; the copy keeps the
//                                                  prototype, and a "__proto__" key stays a key
//   arrays (prototype Array.prototype)             by a mask: each element by the same mask; merged: joined or
//                                                  replaced, never walked; holes stay holes
//   anything else (Map, Set, Date, class instances, arrays of another realm or subclass)  taken whole, as the value
// A getter is read once, and only when its field is kept; an exception it throws is propagated.
//
// Differences from es-toolkit 1.53.2, each checked on generated inputs by the judge of the tests:
//   - pick, omit, mapValues, mapKeys, merge, defaults: a dictionary without prototype stays one; es-toolkit returns an
//     `Object` instance
//   - pick, mapValues, mapKeys: a "__proto__" key stays a key; es-toolkit assigns it, which replaces the prototype of
//     the copy
//   - omit: a symbol key counts only with `symbols: true`; es-toolkit always copies it
//   - merge, defaults: a "__proto__" key stays a key; es-toolkit skips it
//   - merge: an array that meets an array or a record is replaced, or joined by `arrays: 'concat'`; es-toolkit merges
//     them by index
//   - merge: an `undefined` field of the overrides is copied, as a spread does; es-toolkit skips it
//   - merge, defaults: symbol keys of both values count only with `symbols: true`; es-toolkit keeps those of the first
//     and ignores the second
//   - defaults: an array is a value, kept whole; es-toolkit fills its missing indexes from the fallback
//   - mapValues, mapKeys: `symbols: true` maps symbol keys too; es-toolkit never reads them
export {
  get,
  has,
  remove,
  set,
  update,
  type AccessIssue,
  type AccessOptions,
  type WriteIssue,
  type WriteOptions,
} from './access.ts';
import type { IsWide, NameOf, Own } from '../path/step.ts';
import { blank, checkRecord, Copy, isPlainArray, isRecord, keysOf, maskEntry } from './mask.ts';

type Opaque =
  | Date
  | RegExp
  | ((...args: never[]) => unknown)
  | ReadonlyMap<unknown, unknown>
  | ReadonlySet<unknown>
  | WeakMap<WeakKey, unknown>
  | WeakSet<WeakKey>
  | WeakRef<WeakKey>
  | FinalizationRegistry<unknown>
  | ArrayBuffer
  | SharedArrayBuffer
  | DataView
  | Int8Array
  | Uint8Array
  | Uint8ClampedArray
  | Int16Array
  | Uint16Array
  | Int32Array
  | Uint32Array
  | Float32Array
  | Float64Array
  | BigInt64Array
  | BigUint64Array
  | Promise<unknown>;

/**
 * A mask on a value whose type is unknown: any key, any depth.
 * @since 0.1
 * @stable
 */
export interface UntypedMask {
  readonly [key: string]: true | UntypedMask;
  readonly [key: symbol]: true | UntypedMask;
}

/**
 * The fields of a `T` a function selects: `true` for a whole field, a nested mask to walk into it; a mask on an array
 * applies to each element. Only the fields of `T` are allowed, at every depth; on `unknown`, any key is.
 * @since 0.1
 * @stable
 * @example const mask: Mask<User> = { password: true, address: { geo: true } };
 */
export type Mask<T> = unknown extends T
  ? UntypedMask
  : T extends readonly (infer Element)[]
    ? Mask<Element>
    : T extends Opaque
      ? never
      : T extends object
        ? { readonly [K in keyof T]?: true | Mask<T[K]> }
        : never;

// Compare the names that JavaScript enumerates. An index can match any literal under it, in either direction.
// Only a required property under a single name rules out absence.
type Named<T> = { [K in keyof T as NameOf<K>]: T[K] };
type Entry<T, K extends PropertyKey, Missing = undefined, N extends PropertyKey = NameOf<K>> = keyof T extends never
  ? Missing
  : IsWide<N> extends true
    ? Named<T>[N & keyof Named<T>] | Missing
    : Named<T> extends Record<N, infer V>
      ? V
      : Own<Named<T>, N & keyof Named<T>> | Missing;

// Check every literal key, including a misspelling beside a correct one and a key of just one union member.
type Fields<T> = T extends readonly (infer E)[] ? Fields<E> : T extends object ? T : never;
type FieldKeys<T> = T extends unknown ? NameOf<keyof T> : never;
type FieldValue<T, K extends PropertyKey> = T extends unknown ? Entry<T, K, never> : never;
type Exact<M, T> = unknown extends T
  ? M
  : {
      readonly [K in keyof M]: IsWide<K> extends true
        ? M[K]
        : NameOf<K> extends FieldKeys<Fields<T>>
          ? M[K] extends true
            ? true
            : Exact<M[K], FieldValue<Fields<T>, K>>
          : never;
    };

type Flat<T> = { [K in keyof T]: T[K] };

// A pick skips absent entries, an omission skips true, and redaction skips neither.
type Presence<K, E, Skip> = [E] extends [Skip]
  ? never
  : K extends symbol
    ? 'maybe'
    : IsWide<K> extends true
      ? 'maybe'
      : Skip extends E
        ? 'maybe'
        : 'keep';
type Part<T, M, Mode, R, P, Skip = Mode extends 'pick' ? undefined : Mode extends 'omit' ? true : false> = {
  [K in keyof T as P extends Presence<K, Entry<M, K>, Skip> ? K : never]: Selected<Own<T, K>, Entry<M, K>, Mode, R>;
};
type Copied<T, M = {}, Mode = 'omit', R = never> = T extends unknown
  ? Flat<Part<T, M, Mode, R, 'keep'> & Partial<Part<T, M, Mode, R, 'maybe'>>>
  : never;

type Selected<T, M, Mode, R = never> = M extends true
  ? Mode extends 'pick'
    ? T
    : R
  : M extends undefined
    ? Mode extends 'pick'
      ? never
      : T
    : T extends readonly unknown[]
      ? { [I in keyof T]: Selected<T[I], M, Mode, R> }
      : T extends Opaque
        ? T
        : T extends object
          ? Copied<T, M, Mode, R>
          : T;

/**
 * The fields a mask picks. A field the mask may leave out and a copied symbol are optional.
 * @since 0.1
 * @stable
 */
export type Picked<T, M> = Selected<T, M, 'pick'>;

/**
 * The fields a mask leaves after omission. A field it may drop and a copied symbol are optional.
 * @since 0.1
 * @stable
 */
export type Omitted<T, M> = Selected<T, M, 'omit'>;

/**
 * The fields after redaction, including `R` wherever the mask may replace a field. Copied symbols are optional.
 * @since 0.1
 * @stable
 */
export type Redacted<T, M, R> = Selected<T, M, 'redact', R>;

/**
 * The option every function of this module takes: which keys of a record count.
 * @since 0.1
 * @stable
 */
export interface KeyOptions {
  /** Whether own enumerable symbol keys of records count too; `false` by default, as for every object function. */
  readonly symbols?: boolean;
}

/**
 * Options of `pick` and `omit`.
 * @since 0.1
 * @stable
 */
export interface MaskOptions extends KeyOptions {}

/**
 * Options of `redact`.
 * @since 0.1
 * @stable
 */
export interface RedactOptions<R> extends MaskOptions {
  /** What a redacted field holds; `'***'` by default. */
  readonly replacement?: R;
}

function symbolsOf(options: KeyOptions): boolean {
  const { symbols = false } = options;
  if (typeof symbols !== 'boolean') {
    throw new TypeError(`symbols: ${String(symbols)}`);
  }
  return symbols;
}

/** Writes in `copy`, from `start` on, what `walk` gives for each element of an array, holes kept. */
function each(
  array: readonly unknown[],
  walk: (element: unknown) => unknown,
  copy = new Array<unknown>(array.length),
  start = 0,
): unknown[] {
  for (let index = 0; index < array.length; index += 1) {
    if (index in array) {
      copy[start + index] = walk(array[index]);
    }
  }
  return copy;
}

function choose(value: unknown, mask: object, symbols: boolean): unknown {
  if (isPlainArray(value)) {
    return each(value, (element) => choose(element, mask, symbols));
  }
  if (!isRecord(value)) {
    return value;
  }
  const copy = blank(value);
  for (const key of keysOf(mask, symbols)) {
    const entry = maskEntry(mask, key);
    if (entry !== undefined && Object.prototype.propertyIsEnumerable.call(value, key)) {
      Copy.put(copy, key, entry === true ? value[key] : choose(value[key], entry, symbols));
    }
  }
  return copy;
}

// omit and redact walk alike: a field named `true` is dropped, or replaced when `redacting`.
function strip(value: unknown, mask: object, symbols: boolean, redacting: boolean, replacement?: unknown): unknown {
  if (isPlainArray(value)) {
    return each(value, (element) => strip(element, mask, symbols, redacting, replacement));
  }
  if (!isRecord(value)) {
    return value;
  }
  const copy = blank(value);
  for (const key of keysOf(value, symbols)) {
    const entry = maskEntry(mask, key);
    if (entry !== true) {
      Copy.put(copy, key, entry === undefined ? value[key] : strip(value[key], entry, symbols, redacting, replacement));
    } else if (redacting) {
      Copy.put(copy, key, replacement);
    }
  }
  return copy;
}

/**
 * A copy of `value` with only the fields `mask` names: `true` keeps a field whole, a nested mask walks into it, a
 * mask on an array applies to each element. A field the value lacks stays absent. Fields are written in the order of
 * the mask; what the mask cannot walk into (see the support table) is kept whole.
 * @pure
 * @sharing structural
 * @complexity O(n + m) (n = length of the arrays walked, holes included, m = mask entries reached, over each element)
 * @throws TypeError when `mask` or one of its entries is neither `true` nor a plain object; `undefined` names no field
 * @throws TypeError when `symbols` is not a boolean
 * @throws what a getter or a Proxy trap throws, unchanged
 * @throws RangeError when the mask refers to itself and the value is cyclic or deeper than the call stack
 * @since 0.1
 * @stable
 * @example pick({ id: 1, address: { city: 'Paris', zip: '75001' } }, { address: { city: true } })
 */
export function pick<T, const M extends Mask<T>>(
  value: T,
  mask: M & Exact<M, T>,
  options: MaskOptions = {},
): Picked<T, M> {
  const symbols = symbolsOf(options);
  return choose(value, checkRecord(mask, 'mask'), symbols) as Picked<T, M>;
}

/**
 * A copy of `value` without the fields `mask` names `true`; a nested mask walks into its field, a mask on an array
 * applies to each element. Fields keep the order of the value; what the mask cannot walk into is kept whole.
 * @pure
 * @sharing structural
 * @complexity O(n) (n = keys of the records walked, and length of the arrays, holes included)
 * @throws TypeError when `mask` or an entry read is neither `true` nor a plain object; `undefined` names no field
 * @throws TypeError when `symbols` is not a boolean
 * @throws what a getter or a Proxy trap throws, unchanged
 * @throws RangeError when the mask refers to itself and the value is cyclic or deeper than the call stack
 * @since 0.1
 * @stable
 * @example omit({ name: 'Ada', password: 's3cret', lines: [{ id: 1 }] }, { password: true, lines: { id: true } })
 */
export function omit<T, const M extends Mask<T>>(
  value: T,
  mask: M & Exact<M, T>,
  options: MaskOptions = {},
): Omitted<T, M> {
  const symbols = symbolsOf(options);
  return strip(value, checkRecord(mask, 'mask'), symbols, false) as Omitted<T, M>;
}

/**
 * A copy of `value` where each field `mask` names `true` holds `replacement` (`'***'` by default), for a log or an
 * error report; a field the value lacks stays absent. Walks as `omit` does.
 * @pure
 * @sharing structural
 * @complexity O(n) (n = keys of the records walked, and length of the arrays, holes included)
 * @throws TypeError when `mask` or an entry read is neither `true` nor a plain object; `undefined` names no field
 * @throws TypeError when `symbols` is not a boolean
 * @throws what a getter or a Proxy trap throws, unchanged
 * @throws RangeError when the mask refers to itself and the value is cyclic or deeper than the call stack
 * @since 0.1
 * @stable
 * @example redact({ card: { number: '4970 1012', expiry: '12/29' } }, { card: { number: true } })
 */
export function redact<T, const M extends Mask<T>, const R>(
  value: T,
  mask: M & Exact<M, T>,
  options: RedactOptions<R> & { readonly replacement: R },
): Redacted<T, M, R>;
export function redact<T, const M extends Mask<T>, const O extends RedactOptions<unknown> | undefined>(
  value: T,
  mask: M & Exact<M, T>,
  options: O & (string extends keyof O ? unknown : Record<Exclude<keyof O, keyof RedactOptions<unknown>>, never>),
): Redacted<T, M, O extends unknown ? Entry<O, 'replacement', '***'> : never>;
export function redact<T, const M extends Mask<T>, const R = '***'>(
  value: T,
  mask: M & Exact<M, T>,
  options?: RedactOptions<R>,
): Redacted<T, M, R | '***'>;
export function redact(value: unknown, mask: unknown, options: RedactOptions<unknown> = {}): unknown {
  const symbols = symbolsOf(options);
  const replacement = 'replacement' in options ? options.replacement : '***';
  return strip(value, checkRecord(mask, 'mask'), symbols, true, replacement);
}

type Values<T> = T extends unknown ? T[keyof T] : never;

/**
 * How `merge` combines two arrays at the same place: `'replace'` takes the second whole, `'concat'` joins both.
 * @since 0.1
 * @stable
 */
export type ArrayStrategy = 'replace' | 'concat';

/**
 * Options of `merge`. The array strategy has no default: whether a list of overrides replaces or extends the base one
 * is a choice of the caller, and a silent default would make one of them a surprise.
 * @since 0.1
 * @stable
 */
export interface MergeOptions<S extends ArrayStrategy> extends KeyOptions {
  readonly arrays: S;
}

/**
 * What `merge(base, overrides, { arrays: S })` returns: `B`, unless both are records (merged field by field) or both
 * arrays joined by `'concat'`. A field `B` declares optional may be missing, so it may hold `A`'s.
 * @since 0.1
 * @stable
 */
export type Merged<A, B, S extends ArrayStrategy> = Combined<A, B, S>;

/**
 * What `defaults(value, fallback)` returns: `D` where `T` is `undefined`, the records merged where both are records,
 * `T` anywhere else.
 * @since 0.1
 * @stable
 */
export type Defaulted<T, D> = Combined<D, T, 'defaults'>;

// B has priority. Missing differs from an override whose value is explicitly undefined.
declare const missing: unique symbol;
type Shape<T> = { [K in keyof T]: unknown };
type Pair<A, B, S, K extends PropertyKey, V = Entry<B, K, typeof missing>> = V extends typeof missing
  ? Entry<A, K, never>
  : Combined<Entry<A, K>, V, S>;
type Together<A, B, S, T = Shape<A> & Shape<B>> = Copied<{ [K in keyof T]: Pair<A, B, S, K> }>;
type Joined<A, B extends readonly unknown[]> = A extends readonly (infer E)[]
  ? (E | B[number])[]
  : readonly unknown[] extends A
    ? readonly unknown[]
    : B;
type Combined<A, B, S> = unknown extends B
  ? unknown
  : B extends undefined
    ? S extends 'defaults'
      ? A
      : B
    : B extends readonly unknown[]
      ? S extends 'concat'
        ? Joined<A, B>
        : B
      : B extends Opaque
        ? B
        : B extends object
          ? unknown extends A
            ? unknown
            : A extends readonly unknown[] | Opaque
              ? B
              : A extends object
                ? Together<A, B, S>
                : B
          : B;

function checkKey(key: unknown): PropertyKey {
  if (typeof key !== 'string' && typeof key !== 'number' && typeof key !== 'symbol') {
    throw new TypeError(`not a property key: ${String(key)}`);
  }
  return key;
}

/**
 * A copy of `record` whose each field holds what `map` returns for its value and key, in the order of the record.
 * The copy keeps the prototype of the record (a dictionary without prototype stays one).
 * @pure
 * @sharing structural
 * @complexity O(n) (n = keys of the record), plus one call of `map` per key
 * @throws TypeError when `record` is not a plain object, or `symbols` not a boolean
 * @throws what `map`, a getter or a Proxy trap throws, unchanged
 * @since 0.1
 * @stable
 * @example mapValues({ apples: 3, pears: 5 }, (count) => count * 2) // { apples: 6, pears: 10 }
 */
export function mapValues<T extends object, U>(
  record: T,
  map: (value: Values<T>, key: FieldKeys<T>) => U,
  options: KeyOptions = {},
): Copied<{ [K in keyof T]: U }> {
  const source = checkRecord(record, 'record');
  const copy = blank(source);
  for (const key of keysOf(source, symbolsOf(options))) {
    Copy.put(copy, key, (map as (value: unknown, key: PropertyKey) => U)(source[key], key));
  }
  return copy as Copied<{ [K in keyof T]: U }>;
}

/**
 * A copy of `record` whose each field is renamed to what `rename` returns for its key and value. When two fields get
 * the same name, the later one in the order of the record wins, as with `Object.fromEntries`.
 * @pure
 * @sharing structural
 * @complexity O(n) (n = keys of the record), plus one call of `rename` per key
 * @throws TypeError when `record` is not a plain object, `rename` returns no property key, or `symbols` is no boolean
 * @throws what `rename`, a getter or a Proxy trap throws, unchanged
 * @since 0.1
 * @stable
 * @example mapKeys({ first_name: 'Ada' }, (key) => key.replace('_n', 'N')) // { firstName: 'Ada' }
 */
export function mapKeys<T extends object, K extends PropertyKey>(
  record: T,
  rename: (key: FieldKeys<T>, value: Values<T>) => K,
  options: KeyOptions = {},
): Partial<Record<K, Values<T>>> {
  const source = checkRecord(record, 'record');
  const copy = blank(source);
  for (const key of keysOf(source, symbolsOf(options))) {
    const value = source[key];
    Copy.put(copy, checkKey((rename as (key: PropertyKey, value: unknown) => unknown)(key, value)), value);
  }
  return copy as Partial<Record<K, Values<T>>>;
}

// Both arrays are plain: the copy is built by index, so that no Symbol.isConcatSpreadable or species of the data runs.
function join(first: readonly unknown[], second: readonly unknown[]): unknown[] {
  const itself = (element: unknown): unknown => element;
  return each(second, itself, each(first, itself, new Array(first.length + second.length)), first.length);
}

function combine(base: unknown, overrides: unknown, concat: boolean, symbols: boolean): unknown {
  if (isRecord(base) && isRecord(overrides)) {
    const copy = blank(base);
    for (const key of keysOf(base, symbols)) {
      Copy.put(copy, key, base[key]);
    }
    // The copy, never the base, answers whether a key is there: a getter of the base is read once, and a key the base
    // inherits ("constructor", "__proto__") is no field to merge into.
    for (const key of keysOf(overrides, symbols)) {
      const value = overrides[key];
      Copy.put(
        copy,
        key,
        Object.prototype.propertyIsEnumerable.call(copy, key) ? combine(copy[key], value, concat, symbols) : value,
      );
    }
    return copy;
  }
  return concat && isPlainArray(base) && isPlainArray(overrides) ? join(base, overrides) : overrides;
}

/**
 * `overrides` laid over `base`: two records are merged field by field, at every depth, the fields of `overrides`
 * winning; two arrays are joined or replaced as `arrays` says; anything else is `overrides`, even `undefined`, as a
 * spread `{ ...base, ...overrides }` does one level deep. Neither value is changed; what is not merged is shared.
 * @pure
 * @sharing structural
 * @complexity O(n) (n = keys of the records both values hold at the same place), plus the length of joined arrays
 * @throws TypeError when `arrays` is neither `'replace'` nor `'concat'`, or `symbols` is not a boolean
 * @throws what a getter or a Proxy trap throws, unchanged
 * @throws RangeError when both values are cyclic along the same keys, or deeper than the call stack
 * @since 0.1
 * @stable
 * @example merge({ retry: { count: 3, delay: 100 } }, { retry: { delay: 500 } }, { arrays: 'replace' })
 */
export function merge<A, B, S extends ArrayStrategy>(base: A, overrides: B, options: MergeOptions<S>): Merged<A, B, S> {
  const arrays: unknown = (options as MergeOptions<S> | undefined)?.arrays;
  if (arrays !== 'replace' && arrays !== 'concat') {
    throw new TypeError(`arrays: ${String(arrays)}`);
  }
  return combine(base, overrides, arrays === 'concat', symbolsOf(options)) as Merged<A, B, S>;
}

function fill(value: unknown, fallback: unknown, symbols: boolean): unknown {
  if (value === undefined) {
    return fallback;
  }
  if (!isRecord(value) || !isRecord(fallback)) {
    return value;
  }
  const copy = blank(value);
  for (const key of keysOf(value, symbols)) {
    const own = value[key];
    Copy.put(
      copy,
      key,
      Object.prototype.propertyIsEnumerable.call(fallback, key) ? fill(own, fallback[key], symbols) : own,
    );
  }
  for (const key of keysOf(fallback, symbols)) {
    if (!Object.prototype.hasOwnProperty.call(copy, key)) {
      Copy.put(copy, key, fallback[key]);
    }
  }
  return copy;
}

/**
 * `value` with what it lacks taken from `fallback`: `undefined` gives `fallback`, a field that is missing or
 * `undefined` takes the field of `fallback`, at every depth where both are records. As a default in a destructuring,
 * `null` is a value and is kept; arrays are values too, never joined. Fields keep the order of `value`, then those it
 * lacked follow in the order of `fallback`. Neither value is changed; what is not filled is shared.
 * @pure
 * @sharing structural
 * @complexity O(n) (n = keys of the records both values hold at the same place)
 * @throws TypeError when `symbols` is not a boolean
 * @throws what a getter or a Proxy trap throws, unchanged
 * @throws RangeError when both values are cyclic along the same keys, or deeper than the call stack
 * @since 0.1
 * @stable
 * @example defaults({ retry: { count: 5 } }, { retry: { count: 3, delay: 9 } }) // { retry: { count: 5, delay: 9 } }
 */
export function defaults<T, D>(value: T, fallback: D, options: KeyOptions = {}): Defaulted<T, D> {
  return fill(value, fallback, symbolsOf(options)) as Defaulted<T, D>;
}
