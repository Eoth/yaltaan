// What the functions of the module share: which values they walk, which keys they read, how a mask entry is read, and
// how a copy is written. Internal to the package: no sub-path exports it.
import type { IsWide, NameOf, Own } from '../path/step.ts';

type Once<T> = (value: T) => T;
/**
 * What a mask on a `T` walks into: the elements of its arrays, however deep they nest, and its other objects. `Seen`
 * holds the arrays entered, for those of a type that refers to itself, as an array of JSON holds arrays of JSON.
 */
export type Walked<T, Seen = never> = unknown extends T
  ? T
  : T extends readonly (infer E)[]
    ? Once<T> extends Seen
      ? never
      : Walked<E, Seen | Once<T>>
    : T extends object
      ? T
      : never;

// Compare the names that JavaScript enumerates. An index can match any literal under it, in either direction.
// Only a required property under a single name rules out absence.
type Named<T> = { [K in keyof T as NameOf<K>]: T[K] };
/** What a `T` holds under the name `K`, `Missing` where it may hold nothing. */
export type Entry<
  T,
  K extends PropertyKey,
  Missing = undefined,
  N extends PropertyKey = NameOf<K>,
> = keyof T extends never
  ? Missing
  : IsWide<N> extends true
    ? Named<T>[N & keyof Named<T>] | Missing
    : Named<T> extends Record<N, infer V>
      ? V
      : Own<Named<T>, N & keyof Named<T>> | Missing;

// Check every literal key, including a misspelling beside a correct one and a key of just one union member.
export type FieldKeys<T> = T extends unknown ? NameOf<keyof T> : never;
type FieldValue<T, K extends PropertyKey> = T extends unknown ? Entry<T, K, never> : never;
/** `M`, whose keys that no member of `T` has become `never`, at every depth. */
export type Exact<M, T> =
  unknown extends Walked<T>
    ? M
    : {
        readonly [K in keyof M]: IsWide<K> extends true
          ? M[K]
          : NameOf<K> extends FieldKeys<Walked<T>>
            ? M[K] extends true
              ? true
              : Exact<M[K], FieldValue<Walked<T>, K>>
            : never;
      };

/** A record: an object whose prototype is `Object.prototype` or `null`. */
export function isRecord(value: unknown): value is Readonly<Record<PropertyKey, unknown>> {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === null || prototype === Object.prototype;
}

/**
 * An array of this realm whose prototype is `Array.prototype`. A subclass is a class instance; walking it with `map`
 * would also run the constructor its `Symbol.species` names, which the data may choose.
 */
export function isPlainArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value) && Object.getPrototypeOf(value) === Array.prototype;
}

/** The own enumerable string keys of `object`, in their order, then its own enumerable symbols when asked. */
export function keysOf(object: object, symbols: boolean): PropertyKey[] {
  const keys: PropertyKey[] = Object.keys(object);
  if (symbols) {
    for (const symbol of Object.getOwnPropertySymbols(object)) {
      if (Object.prototype.propertyIsEnumerable.call(object, symbol)) {
        keys.push(symbol);
      }
    }
  }
  return keys;
}

/** Throws unless `value` is a record, as a mask is: not an array nor a class instance. Returns it; `name` names it. */
export function checkRecord(value: unknown, name: unknown): Readonly<Record<PropertyKey, unknown>> {
  if (!isRecord(value)) {
    throw new TypeError(`${String(name)}: not a plain object`);
  }
  return value;
}

/**
 * The entry of `mask` for `key`: `true`, a nested mask, or `undefined` when the mask does not name the key. Only an own
 * enumerable entry counts, so that no mask names "constructor" or "toString" through `Object.prototype`.
 */
export function maskEntry(mask: object, key: PropertyKey): object | true | undefined {
  if (!Object.prototype.propertyIsEnumerable.call(mask, key)) {
    return undefined;
  }
  const entry: unknown = (mask as Readonly<Record<PropertyKey, unknown>>)[key];
  return entry === true || entry === undefined ? entry : checkRecord(entry, key);
}

/** An empty record with the prototype of `record`, so that a dictionary without prototype stays one. */
export function blank(record: object): Record<PropertyKey, unknown> {
  return Object.getPrototypeOf(record) === null ? (Object.create(null) as Record<PropertyKey, unknown>) : {};
}

// The code of a class is strict wherever a bundler puts it, in a script as well, where an assignment that is refused
// would say nothing and lose the field.
export class Copy {
  /** Writes a field in the copy of a record. */
  static put(copy: Record<PropertyKey, unknown>, key: PropertyKey, value: unknown): void {
    // Assigning "__proto__" would replace the prototype.
    if (key !== '__proto__') {
      try {
        copy[key] = value;
        return;
      } catch {
        // "toString", or another name of a prototype that an application has frozen: asking of each key whether the
        // prototype holds it takes `omit` 10 to 17 % more instructions, the attempt 1 % at most.
      }
    }
    // A computed key of a literal is always a field, writable as an assigned one is.
    Object.defineProperty(copy, key, Object.getOwnPropertyDescriptor({ [key]: value }, key) as PropertyDescriptor);
  }
}
