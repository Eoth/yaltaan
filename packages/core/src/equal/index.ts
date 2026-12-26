// Deep equality, ARCHITECTURE.md §7.5 and ADR 0020. Two values are equal when walking them in step never finds a
// difference (bisimulation): past the first pairs, a pair of objects already met counts as equal, which ends every
// cycle and spares an aliased subtree. The walk keeps its own stack, so 10,000 levels cost heap, not call stack.
//
// Support table, both values having the same prototype (`Object.prototype` and `null` count as one):
//   records (prototype Object.prototype or null)  own enumerable string keys, symbols opt-in
//   arrays                                         length, then each index; a hole differs from `undefined`
//   Map                                            same size, keys by SameValueZero (`has`), values deeply
//   Set                                            same size, elements by SameValueZero (`has`)
//   Date                                           time values, as numbers
//   typed arrays                                   length, then each element, as numbers
//   ArrayBuffer, SharedArrayBuffer                 their bytes, none once these were transferred
//   DataView                                       the bytes it gives access to; a TypeError where the platform gives
//                                                  none, its buffer being transferred or too short
//   wrapper objects (`Object(1)`)                  the primitive they hold
//   RegExp                                         source and flags; `lastIndex` is where a search stopped, not data
//   URL, URLSearchParams, Intl.Locale              their text, in which the order of the parameters counts
//   Headers, FormData                              their entries, in order; a `File` in one by identity
//   Error, its native subclasses, DOMException     name, message, cause, errors, then own fields as a record; no stack
//   Temporal objects                               their `equals`; Temporal.Duration, which has none, field by field
//   anything else                                  identity: class instances, functions, objects of another realm, and
//                                                  the native types whose content no synchronous code can read
//                                                  (Promise, Blob, WeakMap), that do something (AbortController,
//                                                  Intl formatters) or that the baseline lacks (SuppressedError)
// The tests hold the table of every constructor that Node gives, with the reason of each identity (ADR 0068).
// An object is read by the methods and the accessors of its prototype: what it carries under their names is no part of
// it. Two exceptions, for the time they would take at each element or each pair: a Map and a Set are read by their own
// `size`, `has`, `get` and iterator, a typed array by its own `length`. An error is what its fields say, whether a
// constructor made it or `Object.create(Error.prototype)`.
// A `pick` or `omit` mask (ADR 0021) walks into records and arrays only: under any other value it compares it whole.
// The memory of pairs is kept per mask, since one pair may be equal under one mask and differ under another.
//
// Differences from es-toolkit 1.53.2, each checked on generated inputs by the judge of the tests:
//   - equal: a hole of an array differs from `undefined`, as a missing key from an `undefined` field; es-toolkit takes
//     both alike
//   - equal: elements of a `Set` match by SameValueZero, as `has` reads them; es-toolkit also pairs equal objects
//   - equal: a wrapper object differs from the primitive it holds; es-toolkit takes both alike
//   - equal: a `DataView` holds the bytes it reads; es-toolkit compares its place, and none of them
//   - equal: an error holds all it says and carries; es-toolkit reads its name and its message only
//   - equal: two native objects that hold the same are equal; es-toolkit takes `BigInt` objects, `Float16Array`,
//     `SharedArrayBuffer`, `Intl.Locale`, and the types of the web and of Temporal by identity
//   - equal: an instance of a class is equal to itself only; es-toolkit compares its fields
//   - equal: a buffer whose bytes were transferred holds none; es-toolkit throws
//
// Differences from node:util, whose `isDeepStrictEqual` is judged against `equality: 'SameValue'`:
//   - equal: elements of a `Set` match by SameValueZero, as `has` reads them; Node also pairs equal objects
//   - equal: keys of a `Map` match by SameValueZero, as `has` reads them; Node also pairs equal objects
//   - equal: a record without prototype is a record as any other; Node tells them apart
//   - equal: the fields added to a native object, and the `lastIndex` of a regular expression, are no part of it; Node
//     reads them
//   - equal: a `URLSearchParams`, `Headers`, `FormData`, `Intl.Locale` or Temporal object holds what it gives; Node
//     takes any two alike
//   - equal: an object whose content is out of reach is equal to itself only; Node compares its fields, if any
//   - equal: an absent `cause` reads as `undefined`; Node tells them apart
//   - equal: a buffer whose bytes were transferred holds none; Node throws
import type { Mask } from '../object/index.ts';
import { checkRecord, keysOf, maskEntry, type Exact } from '../object/mask.ts';
import { contentOf } from './content.ts';

/**
 * Options of `equal`.
 * @since 0.1
 * @stable
 */
export interface EqualOptions {
  /**
   * How two primitives compare, and two numbers of a typed array or two time values of a `Date`: `'SameValueZero'`
   * (the default, what `Map`, `Set` and `includes` use: `NaN` equals `NaN`, `0` equals `-0`) or `'SameValue'`
   * (`Object.is`: `0` and `-0` differ).
   */
  readonly equality?: 'SameValueZero' | 'SameValue';
  /** Whether own enumerable symbol keys of records count too; `false` by default, as for every object function. */
  readonly symbols?: boolean;
}

/**
 * The fields of records `equal` compares, by a mask checked against `T`, the type of the first value. One of the two
 * at most.
 * @since 0.1
 * @stable
 */
export type EqualMasks<T> = OneMask<Mask<T>>;

// The type of a call without a mask, or with one declared as `Mask<T>`, is `Mask<T>` itself: it names no wrong field,
// and a `T` that refers to itself, as JSON does, would be unrolled without end.
type Identical<X, Y> = (<Z>() => Z extends X ? 1 : 2) extends <Z>() => Z extends Y ? 1 : 2 ? true : false;
type Checked<M, T> = Identical<M, Mask<T>> extends true ? unknown : Exact<M, T>;

type OneMask<M> =
  | {
      /**
       * Compare only these fields. A nested mask walks into a field or each element of an array. A field that both
       * values lack is equal, one that only one has differs.
       */
      readonly pick?: M;
      readonly omit?: never;
    }
  | {
      /** Skip the fields named `true`. A nested mask walks into its field. */
      readonly omit?: M;
      readonly pick?: never;
    };

// A cycle is unrolled at most this many object pairs before pairs are remembered; below it, comparing a value of a
// form allocates no memory table.
const REMEMBER_AFTER = 64;

type Same = (x: unknown, y: unknown) => boolean;

/**
 * How records are compared in one call: 0, every key (no mask was given); 1, all but those an `omit` mask names `true`;
 * 2, those a `pick` mask names. In mode 0 the stack holds pairs only, so a comparison without masks pays for none.
 */
type Mode = 0 | 1 | 2;

/** The memory of pairs of one mask: the first partner of each object, then the others (see `met`). */
type Memory = [Map<object, object>, Map<object, Set<object>>];

// ECMA-262 §7.2.10 SameValueZero: `===`, except that NaN equals NaN.
function sameValueZero(x: unknown, y: unknown): boolean {
  return x === y || (x !== x && y !== y);
}

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

/** Whether two values may still be equal: decided now for primitives and identical values, pushed for objects. */
function step(x: unknown, y: unknown, same: Same, pending: unknown[]): boolean {
  if (same(x, y)) {
    return true;
  }
  if (!isObject(x) || !isObject(y)) {
    return false;
  }
  pending.push(x, y);
  return true;
}

/** `step` under a mask: objects are pushed with the mask they are compared under. */
function stepUnder(x: unknown, y: unknown, same: Same, pending: unknown[], mask: object | undefined): boolean {
  if (same(x, y)) {
    return true;
  }
  if (!isObject(x) || !isObject(y)) {
    return false;
  }
  pending.push(x, y, mask);
  return true;
}

/** Whether two objects, never the same one, may still be equal; their children are pushed on `pending`. */
function compare(
  x: object,
  y: object,
  same: Same,
  symbols: boolean,
  pending: unknown[],
  mask: object | undefined,
  mode: Mode,
): boolean {
  const prototype = Object.getPrototypeOf(x) as object | null;
  const other = Object.getPrototypeOf(y) as object | null;
  if (prototype === null || prototype === Object.prototype) {
    return (
      (other === null || other === Object.prototype) &&
      (mode === 0 ? whole(x, y, same, symbols, pending) : record(x, y, same, symbols, pending, mask, mode))
    );
  }
  // An array may have any prototype: it is told first, of either object, so that both orders answer alike.
  const list = Array.isArray(x);
  if (prototype !== other || list !== Array.isArray(y)) {
    return false;
  }
  if (list) {
    return array(x, y as readonly unknown[], same, pending, mask, mode);
  }
  if (prototype === Map.prototype) {
    return map(x as Map<unknown, unknown>, y as Map<unknown, unknown>, same, pending, mode);
  }
  if (prototype === Set.prototype) {
    return set(x as Set<unknown>, y as Set<unknown>);
  }
  if (prototype === Date.prototype) {
    return same((prototype as Date).getTime.call(x), (prototype as Date).getTime.call(y));
  }
  // Asked of the prototype, which both have, not of the object: a DataView may carry a field of that name.
  if (ArrayBuffer.isView(x) && 'BYTES_PER_ELEMENT' in prototype) {
    return (
      ArrayBuffer.isView(y) && typedArray(x as unknown as ArrayLike<unknown>, y as unknown as ArrayLike<unknown>, same)
    );
  }
  const held = contentOf(x, prototype);
  return held === undefined
    ? temporal(x, y, prototype)
    : array(held, contentOf(y, prototype)!, same, pending, undefined, mode);
}

/**
 * The keys of a record that are compared: all of them; under an `omit` mask, those it does not name `true`; under a
 * `pick` mask, those it names that the record has.
 */
function compared(object: object, symbols: boolean, mask: object | undefined, mode: Mode): PropertyKey[] {
  return mask === undefined
    ? keysOf(object, symbols)
    : mode === 2
      ? keysOf(mask, symbols).filter(
          (key) => maskEntry(mask, key) !== undefined && Object.prototype.propertyIsEnumerable.call(object, key),
        )
      : keysOf(object, symbols).filter((key) => maskEntry(mask, key) !== true);
}

/** Two records compared under a mask, or whole beneath a field a mask names `true`. */
function record(
  x: object,
  y: object,
  same: Same,
  symbols: boolean,
  pending: unknown[],
  mask: object | undefined,
  mode: Mode,
): boolean {
  const keys = compared(x, symbols, mask, mode);
  if (keys.length !== compared(y, symbols, mask, mode).length) {
    return false;
  }
  const left = x as Record<PropertyKey, unknown>;
  const right = y as Record<PropertyKey, unknown>;
  for (const key of keys) {
    // Same number of keys compared, and each one of x an own enumerable key of y: the same keys.
    const entry = mask && maskEntry(mask, key);
    if (
      !Object.prototype.propertyIsEnumerable.call(y, key) ||
      !stepUnder(left[key], right[key], same, pending, entry === true ? undefined : entry)
    ) {
      return false;
    }
  }
  return true;
}

// Two records compared on every key, in mode 0: apart from `record`, which reads masks, so that a comparison without
// masks pays for no test of them in its loop over keys.
function whole(x: object, y: object, same: Same, symbols: boolean, pending: unknown[]): boolean {
  const keys = keysOf(x, symbols);
  if (keys.length !== keysOf(y, symbols).length) {
    return false;
  }
  const left = x as Record<PropertyKey, unknown>;
  const right = y as Record<PropertyKey, unknown>;
  for (const key of keys) {
    if (!Object.prototype.propertyIsEnumerable.call(y, key) || !step(left[key], right[key], same, pending)) {
      return false;
    }
  }
  return true;
}

function array(
  x: readonly unknown[],
  y: readonly unknown[],
  same: Same,
  pending: unknown[],
  mask: object | undefined,
  mode: Mode,
): boolean {
  if (x.length !== y.length) {
    return false;
  }
  for (let index = 0; index < x.length; index += 1) {
    const left = x[index];
    const right = y[index];
    // `in` only where both read undefined: a hole and an undefined element differ, as a missing key does.
    if (
      left === undefined && right === undefined
        ? index in x !== index in y
        : !(mode === 0 ? step(left, right, same, pending) : stepUnder(left, right, same, pending, mask))
    ) {
      return false;
    }
  }
  return true;
}

function map(x: Map<unknown, unknown>, y: Map<unknown, unknown>, same: Same, pending: unknown[], mode: Mode): boolean {
  if (x.size !== y.size) {
    return false;
  }
  for (const [key, value] of x) {
    if (
      !y.has(key) ||
      !(mode === 0 ? step(value, y.get(key), same, pending) : stepUnder(value, y.get(key), same, pending, undefined))
    ) {
      return false;
    }
  }
  return true;
}

function set(x: Set<unknown>, y: Set<unknown>): boolean {
  if (x.size !== y.size) {
    return false;
  }
  for (const element of x) {
    if (!y.has(element)) {
      return false;
    }
  }
  return true;
}

function typedArray(x: ArrayLike<unknown>, y: ArrayLike<unknown>, same: Same): boolean {
  if (x.length !== y.length) {
    return false;
  }
  for (let index = 0; index < x.length; index += 1) {
    if (!same(x[index], y[index])) {
      return false;
    }
  }
  // A view of a class that only says it has elements has no length: it is not a typed array.
  return x.length >= 0;
}

// Temporal objects are told by their tag, which every implementation sets on its prototypes: the library cannot name
// a global that may be missing, nor import a polyfill. The prototypes are already known to be the same. A duration has
// no `equals`: it is its units, which are accessors of the prototype that has the tag, where the rest is common.
function temporal(x: object, y: object, prototype: object): boolean {
  const tag = Reflect.get(prototype, Symbol.toStringTag, x) as unknown;
  if (typeof tag !== 'string' || !tag.startsWith('Temporal.')) {
    return false;
  }
  if (tag === 'Temporal.Duration') {
    // A class made from it inherits them.
    let units = prototype;
    while (!Object.hasOwn(units, Symbol.toStringTag)) {
      units = Object.getPrototypeOf(units) as object;
    }
    return Reflect.ownKeys(units).every((key) => Reflect.get(units, key, x) === Reflect.get(units, key, y));
  }
  const { equals } = prototype as { readonly equals?: unknown };
  return typeof equals === 'function' && equals.call(x, y) === true;
}

/**
 * Whether the pair was met before, once the walk remembers pairs; remembers it if not. `first` holds the first partner
 * of each object, `more` the others, so that comparing two trees allocates no set.
 */
function met(x: object, y: object, first: Map<object, object>, more: Map<object, Set<object>>): boolean {
  const partner = first.get(x);
  if (partner === undefined) {
    first.set(x, y);
    return false;
  }
  if (partner === y) {
    return true;
  }
  const others = more.get(x);
  if (others === undefined) {
    more.set(x, new Set([y]));
    return false;
  }
  if (others.has(y)) {
    return true;
  }
  others.add(y);
  return false;
}

/** `met`, in the memory of the pairs compared under `mask`. */
function metUnder(mask: object, x: object, y: object, masked: Map<object, Memory>): boolean {
  let memory = masked.get(mask);
  if (memory === undefined) {
    memory = [new Map(), new Map()];
    masked.set(mask, memory);
  }
  return met(x, y, memory[0], memory[1]);
}

/**
 * Whether `a` and `b` hold the same data: primitives by SameValueZero (or `Object.is`), records, arrays, `Map`, `Set`,
 * `Date`, buffers and views of them, regular expressions, errors, URLs, `Headers`, `FormData`, `Intl.Locale`, wrapper
 * and Temporal objects by content, anything else by identity. Two structures are equal when walking them in step never
 * finds a difference, so cycles end and an aliased subtree is not compared again on every path. A `pick` or `omit`
 * mask, checked against the type of `a`, restricts the fields of records compared.
 * @pure
 * @sharing none
 * @complexity O(n) (n = values reached), O(n × m) at worst between two graphs with cycles or shared
 *   parts (m = objects of `b`)
 * @throws TypeError when `equality` is neither 'SameValueZero' nor 'SameValue', or `symbols` is not a boolean
 * @throws TypeError when both `pick` and `omit` are given
 * @throws TypeError when a mask or an entry read is neither `true` nor a plain object; `undefined` names no field
 * @throws what a getter, a Proxy trap or the `equals` method of a Temporal object throws, unchanged
 * @throws TypeError when an object made from the prototype of a native type compared by content is not of this type;
 *   made from that of an array or a typed array, it differs instead, and from that of an error of the language, it is
 *   an error, which says what its fields say
 * @throws TypeError when the platform refuses to read a `DataView`, whose buffer was transferred or made shorter
 * @since 0.1
 * @stable
 * @example equal({ tags: ['a'], at: new Date(0) }, { tags: ['a'], at: new Date(0) }) // true
 */
export function equal<T, const M extends Mask<T> = Mask<T>>(
  a: T,
  b: unknown,
  options: EqualOptions & OneMask<M & Checked<M, T>> = {},
): boolean {
  const { equality = 'SameValueZero', symbols = false, pick, omit } = options;
  if (equality !== 'SameValueZero' && equality !== 'SameValue') {
    throw new TypeError(`equality: ${String(equality)}`);
  }
  if (typeof symbols !== 'boolean') {
    throw new TypeError(`symbols: ${String(symbols)}`);
  }
  if (pick !== undefined && omit !== undefined) {
    throw new TypeError('pick and omit exclude each other');
  }
  const mode: Mode = pick !== undefined ? 2 : omit !== undefined ? 1 : 0;
  const same: Same = equality === 'SameValue' ? Object.is : sameValueZero;
  if (same(a, b)) {
    return true;
  }
  if (!isObject(a) || !isObject(b)) {
    return false;
  }
  // The walk keeps its own stack of pairs still to compare: the two objects, then their mask unless in mode 0.
  const pending: unknown[] = mode === 0 ? [a, b] : [a, b, checkRecord(pick ?? omit, mode === 2 ? 'pick' : 'omit')];
  let first: Map<object, object> | undefined;
  let more: Map<object, Set<object>> | undefined;
  let masked: Map<object, Memory> | undefined;
  let pairs = 0;
  while (pending.length > 0) {
    const mask = mode === 0 ? undefined : (pending.pop() as object | undefined);
    const y = pending.pop() as object;
    const x = pending.pop() as object;
    if (pairs < REMEMBER_AFTER) {
      pairs += 1;
    } else if (
      mask === undefined
        ? met(x, y, (first ??= new Map()), (more ??= new Map()))
        : metUnder(mask, x, y, (masked ??= new Map()))
    ) {
      continue;
    }
    if (!compare(x, y, same, symbols, pending, mask, mode)) {
      return false;
    }
  }
  return true;
}
