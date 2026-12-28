// Reading and writing one place of a value by its `Path`, ARCHITECTURE.md §7.1 and ADR 0023. Segments are strict: a
// string or a symbol names an own enumerable property of a record, a number an index of a plain array, a `{ key }`
// segment the element of a plain array whose `keyOf` is that key (SameValueZero). Anything else designates nothing.
// A write copies the records and arrays along the path and shares everything else; nothing is ever mutated.
//
// Support table:
//   records (prototype Object.prototype or null)  walked by string and symbol segments; a copy keeps the prototype
//                                                  and every own enumerable key, symbols included
//   arrays (prototype Array.prototype)             walked by number and `{ key }` segments; a copy keeps the holes,
//                                                  a removed element is spliced out, no write creates a hole
//   anything else (Map, Set, Date, class instances, arrays of another realm or subclass, primitives)  not walked
// A getter is read once, and only on the path; an exception it throws is propagated.
//
// Differences from es-toolkit 1.54.0, each checked on generated inputs by the judge of the tests:
//   - get, has, set, update: an empty path designates the value itself; es-toolkit reads or writes nothing there
//   - remove: a field that holds `undefined` is removed; es-toolkit leaves it
//   - get, has, set, update, remove: a number segment designates an index of an array, a string a field of a record,
//     nothing else; es-toolkit reads either as a property name
//   - get: only own enumerable fields of records and arrays are read; es-toolkit also reads what a value inherits, a
//     primitive's included
//   - set, update: a value in the way that is no record or array is never replaced; es-toolkit replaces it
//   - set, update: no write creates a hole; es-toolkit leaves holes before an index past the end
//   - set, update: a missing container is created as an array for a number segment only; es-toolkit also for a string
//     that reads as one, such as '0'
//   - remove: an array element is spliced out, the elements after it moving down; es-toolkit leaves a hole
import type { FoundAt, Path, PathIssue, PathSegment, TakenAt, ValidPath } from '../path/index.ts';
import type { Beyond, Step, Vague } from '../path/step.ts';
import { err, ok, type Result } from '../result/index.ts';
import { blank, Copy, isPlainArray, isRecord, keysOf } from './mask.ts';

/**
 * Why a path designates nothing in a value; `index` is the segment where the walk stopped, `path` the path given.
 * - `path.missing`: the container is there, but holds nothing at that segment (a field absent, an index at or past
 *   the end or on a hole, no element with that key).
 * - `path.not_traversable`: the value at that point cannot be walked by that segment (a primitive, a `Map`, a class
 *   instance, a number on a record, a string on an array).
 * @since 0.1
 * @stable
 */
export type AccessIssue = {
  readonly code: 'path.missing' | 'path.not_traversable';
  readonly path: Path;
  readonly params: { readonly index: number };
};

/**
 * Why a write failed: the path designates nothing, or one of its segments is refused for a write.
 * @since 0.1
 * @stable
 */
export type WriteIssue = AccessIssue | Extract<PathIssue, { readonly code: 'path.forbidden_segment' }>;

/**
 * Options of every function that reads a value by a path.
 * @since 0.1
 * @stable
 */
export interface AccessOptions {
  /**
   * The stable key of an array element, which a `{ key }` segment is matched against; required by such a segment, and
   * called up to the first match. The walk uses that same element without reading its slot again.
   * @supplied
   */
  readonly keyOf?: (element: unknown) => unknown;
}

/**
 * Options of `set` and `update`.
 * @since 0.1
 * @stable
 */
export interface WriteOptions extends AccessOptions {
  /**
   * Creates what the path misses instead of failing: `'object'` creates records, `'array-if-numeric'` an array where
   * the next segment is a number. Never a hole: an index past the end still fails. What is made holds only what the
   * path names: by a path written in the call, the compiler refuses the option where one of those records or arrays
   * would lack what its type requires, or lengthen a tuple, and names that type `incomplete`.
   */
  readonly createMissing?: 'object' | 'array-if-numeric';
}

type CreateMissing = NonNullable<WriteOptions['createMissing']>;

/** The options of a write at `P`: `createMissing` where each record or array it would make is a whole one. */
type OptionsAt<T, P extends Path, Mode = CreateMissing> = AccessOptions & {
  readonly createMissing?: [Incomplete<T, P, never>] extends [never] ? Mode : Incomplete<T, P, never>;
};

/**
 * What creating the end of `P` would leave without a field or an element its type requires, or with one too many:
 * each container from the first place that may be missing on, holding only what the path names. `T` is what one place
 * holds, and `Made` is `true` past the first that may be missing.
 */
type Incomplete<T, P extends Path, Made> = P extends readonly [
  infer Segment extends PathSegment,
  ...infer Rest extends Path,
]
  ? | ([Made] extends [never] ? never : [Alone<T, Segment>] extends [T] ? never : { readonly incomplete: T })
    | (Rest extends readonly [] ? never : IncompleteBelow<T, Segment, Rest, Made>)
  : never;

/** Each place a segment may lead to is looked at by itself: a union of them would take what suits another. */
type IncompleteBelow<T, Segment extends PathSegment, Rest extends Path, Made> = T extends unknown
  ? Segment extends unknown
    ? | Extract<Filled<T, Segment>, object>
      | IncompleteIn<Step<T, Segment>, Rest, Made | Filled<T, Segment>>
      | IncompleteBeyond<Beyond<T, Vague<Segment>>, Rest, Made>
    : never
  : never;

type IncompleteIn<Entry, Rest extends Path, Made> = Entry extends { is: infer Held }
  ? [Held] extends [never]
    ? never
    : Incomplete<Held, Rest, Made>
  : never;

/** A field that a name known by its type only may name is missing by itself, whatever stands beside it. */
type IncompleteBeyond<Entry, Rest extends Path, Before> = Entry extends {
  or: (value: infer Held) => void;
  made: infer Made;
}
  ? IncompleteIn<{ is: Held }, Rest, Before | Made>
  : never;

/** The record or the array that a segment makes: none for a `{ key }`, nor for an index that is not 0. */
type Alone<T, Segment> = Segment extends string | symbol
  ? Holding<Segment, FoundAt<T, readonly [Segment]>>
  : 0 extends Segment
    ? Holding<0, FoundAt<T, readonly [0]>>
    : never;

/** One container for each thing it may hold: anything, in one for a place that does not know the segment. */
type Holding<Name extends PropertyKey, Value> = ([Value] extends [never] ? unknown : Value) extends infer Held
  ? Held extends unknown
    ? Name extends number
      ? [Held]
      : { readonly [One in Name]: Held }
    : never
  : never;

/** Whether a segment may name a place that a `T` lacks and may have; `incomplete` for one a tuple would not take. */
type Filled<T, Segment> = unknown extends T
  ? true
  : T extends readonly unknown[]
    ? Segment extends number
      ? true extends Lacks<T, Segment>
        ? [Appended<T, Segment>] extends [never]
          ? { readonly incomplete: T }
          : true
        : never
      : never
    : Segment extends string | symbol
      ? [FoundAt<T, readonly [string]>] extends [never]
        ? never
        : Lacks<T, Segment>
      : never;

/** What a `T` takes past its elements: `never` for a tuple, by an index known as `number` only. */
type Appended<T, Segment extends number> = '0' extends (number extends Segment ? keyof T : never)
  ? never
  : TakenAt<T, readonly [Segment]>;

type Lacks<T, Segment extends PropertyKey> = { [Name in never]: 1 } extends { [Name in Segment]: 1 }
  ? true
  : T extends { [Name in Segment]: unknown }
    ? never
    : true;

type Container = Readonly<Record<PropertyKey, unknown>> | readonly unknown[];
// A keyed search has already read the element. Keep it with its position, even when it holds undefined.
type Slot = {
  readonly container: Container;
  readonly key: PropertyKey;
  readonly value: unknown;
  readonly prefix?: unknown[] | undefined;
};
// A missing field or index gives undefined. A missing key cannot be created.
type Located = Slot | undefined | AccessIssue['code'];

function checkedKeyOf(path: Path, options: AccessOptions): AccessOptions['keyOf'] {
  if (!Array.isArray(path)) {
    throw new TypeError(`not a path: ${String(path)}`);
  }
  const { keyOf } = options;
  if (keyOf !== undefined && typeof keyOf !== 'function') {
    throw new TypeError(`keyOf: ${String(keyOf)}`);
  }
  return keyOf;
}

function locate(
  container: unknown,
  key: PathSegment | undefined,
  keyOf: AccessOptions['keyOf'],
  writing?: boolean,
): Located {
  if (typeof key === 'string' || typeof key === 'symbol') {
    if (!isRecord(container)) return 'path.not_traversable';
    if (!Object.prototype.propertyIsEnumerable.call(container, key)) return undefined;
  } else if (!isPlainArray(container)) {
    return 'path.not_traversable';
  } else if (typeof key === 'number') {
    if (!Number.isSafeInteger(key) || key < 0) return 'path.not_traversable';
    if (key >= container.length || !Object.hasOwn(container, key)) return undefined;
  } else {
    if (typeof key !== 'object' || key === null) return 'path.not_traversable';
    if (keyOf === undefined) throw new TypeError('keyOf: missing');
    const target = key.key;
    // A write reuses the start of its copy so that it never reads the preceding getters again.
    const prefix: unknown[] | undefined = writing ? [] : undefined;
    for (let index = 0, length = container.length; index < length; index += 1) {
      if (Object.hasOwn(container, index)) {
        const value = container[index];
        const id = keyOf(value);
        if (id === target || Object.is(id, target)) {
          return { container, key: index, value, prefix };
        }
        if (prefix) prefix[index] = value;
      }
    }
    return 'path.missing';
  }
  return { container, key, value: (container as Record<PropertyKey, unknown>)[key] };
}

function issue(code: AccessIssue['code'], path: Path, index: number): Result<never, AccessIssue> {
  return err({ code, path, params: { index } });
}

/**
 * The value at `path` in `value`, or why there is none: a field that holds `undefined` is a value, a missing one is
 * not. An empty path designates `value` itself. A path written in the call is checked against the type of `value`, and
 * types what is found; one known at run time only (`Path`, a `string` segment) finds `unknown`.
 * @pure
 * @sharing identity-preserving
 * @complexity O(d) (d = segments), plus O(n) per `{ key }` segment (n = elements of its array)
 * @throws TypeError when `path` is not an array, `keyOf` is not a function, or a `{ key }` segment meets no `keyOf`
 * @throws what a getter, a Proxy trap or `keyOf` throws, unchanged
 * @since 0.1
 * @stable
 * @example get({ lines: [{ qty: 2 }] }, ['lines', 0, 'qty']) // { ok: true, value: 2 }
 */
export function get<T, const P extends Path>(
  value: T,
  path: ValidPath<T, P>,
  options: AccessOptions = {},
): Result<FoundAt<T, P>, AccessIssue> {
  const keyOf = checkedKeyOf(path, options);
  let current: unknown = value;
  for (let index = 0, length = path.length; index < length; index += 1) {
    const slot = locate(current, path[index], keyOf);
    if (typeof slot !== 'object') {
      return issue(slot ?? 'path.missing', path, index);
    }
    current = slot.value;
  }
  return ok(current as FoundAt<T, P>);
}

/**
 * Whether `path` designates a value in `value`: `get(value, path, options).ok`.
 * @pure
 * @sharing identity-preserving
 * @complexity O(d) (d = segments), plus O(n) per `{ key }` segment (n = elements of its array)
 * @throws TypeError when `path` is not an array, `keyOf` is not a function, or a `{ key }` segment meets no `keyOf`
 * @throws what a getter, a Proxy trap or `keyOf` throws, unchanged
 * @since 0.1
 * @stable
 * @example has({ note: undefined }, ['note']) // true
 */
export function has<T, const P extends Path>(value: T, path: ValidPath<T, P>, options: AccessOptions = {}): boolean {
  return get(value, path, options).ok;
}

// What a write does at the end of the path, given what is there: a new value, or the removal of the slot.
const REMOVE = {};

// On a plain array, "in" can mistake a hole for an element only if that index is on the prototype chain.
function copyRange(array: readonly unknown[], copy: unknown[], i: number, end: number, offset: number): void {
  for (; i < end; i += 1) {
    if (i in Array.prototype ? Object.hasOwn(array, i) : i in array) copy[i - offset] = array[i];
  }
}

// A copy of `container` with `slot` replaced by `change`. Every other key is read once, in its order.
function replaced(slot: Slot, change: unknown): Container {
  const { container, key } = slot;
  if (typeof key === 'number') {
    const array = container as readonly unknown[];
    const length = array.length;
    const offset = key < length && change === REMOVE ? 1 : 0;
    const copy = slot.prefix ?? new Array<unknown>(length - offset);
    if (slot.prefix) {
      copy.length = length - offset;
    } else {
      copyRange(array, copy, 0, key, 0);
    }
    copyRange(array, copy, key + 1, length, offset);
    if (change !== REMOVE) copy[key] = change;
    return copy;
  }
  const record = container as Readonly<Record<PropertyKey, unknown>>;
  const copy = blank(record);
  for (const name of keysOf(record, true)) {
    if (name !== key) {
      Copy.put(copy, name, record[name]);
    } else if (change !== REMOVE) {
      Copy.put(copy, name, change);
      change = REMOVE;
    }
  }
  if (change !== REMOVE) Copy.put(copy, key, change);
  return copy;
}

const EMPTY_RECORD = {};
const EMPTY_ARRAY: readonly unknown[] = [];

type Ending = 'set' | 'update' | 'remove';

function write(
  value: unknown,
  path: Path,
  ending: Ending,
  change: (current: unknown) => unknown,
  options: WriteOptions,
): Result<unknown, WriteIssue> {
  const keyOf = checkedKeyOf(path, options);
  const { createMissing } = options;
  if (createMissing !== undefined && createMissing !== 'object' && createMissing !== 'array-if-numeric') {
    throw new TypeError(`createMissing: ${String(createMissing)}`);
  }
  const length = path.length;
  if (length === 0) {
    return ending === 'remove' ? issue('path.missing', path, 0) : ok(change(value));
  }
  // Existing containers need their slot. Below the first missing one, the key alone builds its parent.
  const slots: (Slot | PropertyKey)[] = [];
  let current = value;
  let creating = false;
  for (let index = 0; index < length; index += 1) {
    const segment = path[index]!;
    if (segment === '__proto__' || segment === 'constructor' || segment === 'prototype') {
      return err({ code: 'path.forbidden_segment', path, params: { index, segment } });
    }
    if (creating) {
      current =
        typeof segment === 'object' || (typeof segment === 'number' && createMissing !== 'object')
          ? EMPTY_ARRAY
          : EMPTY_RECORD;
    }
    const slot = locate(current, segment, keyOf, !creating);
    if (slot) {
      if (typeof slot === 'string') return issue(slot, path, index);
      slots[index] = slot;
      current = slot.value;
      continue;
    }
    if (
      ending === 'remove' ||
      (createMissing === undefined && (ending !== 'set' || index + 1 < length)) ||
      (typeof segment === 'number' && (segment > (current as readonly unknown[]).length || segment === 2 ** 32 - 1))
    ) {
      return issue('path.missing', path, index);
    }
    slots[index] = creating
      ? (segment as PropertyKey)
      : { container: current as Container, key: segment as PropertyKey, value: undefined };
    current = undefined;
    creating = true;
  }
  let leaf = change(current);
  if (!creating && Object.is(leaf, current)) return ok(value);
  for (let index = length - 1; index >= 0; index -= 1) {
    const slot = slots[index]!;
    leaf = typeof slot === 'object' ? replaced(slot, leaf) : slot === 0 ? [leaf] : { [slot]: leaf };
  }
  return ok(leaf);
}

/**
 * A copy of `value` where `path` holds `next`; the records and arrays along the path are copied, everything else is
 * shared, and `value` is returned itself when `path` already holds `next` (`Object.is`). The last segment may be new
 * (a field, or the index equal to the length of an array); any other missing segment fails, unless `createMissing`.
 * The compiler checks a path written in the call, and that `next` is what its place takes, or every place it may lead
 * to; by a path known at run time only, the caller vouches that the write keeps the shape of `value`.
 * @pure
 * @sharing structural
 * @complexity O(d + w) (d = segments, w = keys and elements of the containers copied along the path)
 * @throws TypeError when `path` is not an array, an option has the wrong type, or a `{ key }` segment meets no `keyOf`
 * @throws what a getter, a Proxy trap or `keyOf` throws, unchanged
 * @since 0.1
 * @stable
 * @example set({ user: { name: 'Ada' } }, ['user', 'name'], 'Grace')
 */
export function set<T, const P extends Path>(
  value: T,
  path: ValidPath<T, P>,
  next: TakenAt<T, P>,
  options: OptionsAt<T, P> = {},
): Result<T, WriteIssue> {
  return write(value, path, 'set', () => next, options as WriteOptions) as Result<T, WriteIssue>;
}

/**
 * A copy of `value` where `path` holds what `change` returns for its current value, copied as `set` does; `value`
 * itself when `change` returns the current value (`Object.is`). A missing path fails, unless `createMissing`, which
 * calls `change` with `undefined`: the type of its argument says so when the options may hold it.
 * @pure
 * @sharing structural
 * @complexity O(d + w) (d = segments, w = keys and elements of the containers copied along the path)
 * @throws TypeError when `path` is not an array, an option has the wrong type, or a `{ key }` segment meets no `keyOf`
 * @throws what `change`, a getter, a Proxy trap or `keyOf` throws, unchanged
 * @since 0.1
 * @stable
 * @example update({ count: 1 }, ['count'], (n) => n + 1) // { ok: true, value: { count: 2 } }
 */
export function update<T, const P extends Path, Mode extends CreateMissing = never>(
  value: T,
  path: ValidPath<T, P>,
  change: (current: FoundAt<T, P> | (Mode extends never ? never : undefined)) => TakenAt<T, P>,
  options: OptionsAt<T, P, Mode> = {},
): Result<T, WriteIssue> {
  return write(value, path, 'update', change as (current: unknown) => unknown, options as WriteOptions) as Result<
    T,
    WriteIssue
  >;
}

/**
 * A copy of `value` without what `path` designates: a field is dropped, an array element spliced out (the elements
 * after it move down one index). A missing path fails, an empty one too: a value cannot be removed from itself. The
 * result is typed as `value`: the caller vouches that it can do without the field.
 * @pure
 * @sharing structural
 * @complexity O(d + w) (d = segments, w = keys and elements of the containers copied along the path)
 * @throws TypeError when `path` is not an array, `keyOf` is not a function, or a `{ key }` segment meets no `keyOf`
 * @throws what a getter, a Proxy trap or `keyOf` throws, unchanged
 * @since 0.1
 * @stable
 * @example remove({ tags: ['a', 'b', 'c'] }, ['tags', 1]) // { ok: true, value: { tags: ['a', 'c'] } }
 */
export function remove<T, const P extends Path>(
  value: T,
  path: ValidPath<T, P>,
  options: AccessOptions = {},
): Result<T, WriteIssue> {
  return write(value, path, 'remove', () => REMOVE, options) as Result<T, WriteIssue>;
}
