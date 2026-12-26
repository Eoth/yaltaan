// The operations that change one value into another. Two records are walked field by field, two arrays element by
// element, those of the same index or of the same key; anything else that differs is replaced whole, by reference,
// `equal` being the judge of what differs.
//
// What is compared whole, besides what `equal` does not walk or walks by content (Map, Set, Date, typed arrays,
// Temporal objects, class instances, functions):
//   - a record that has a field named `__proto__`, `constructor` or `prototype`, which no path may write
//   - an array that has a hole, which no operation makes
//   - a record or an array 64 segments down: a value 10,000 levels deep that changes at each of them would give paths
//     of 50 million segments in all
//   - a record or an array of the first value once those met again at another place are 10,000: thirty records that
//     each hold the next one twice have a billion places
import { equal, type EqualOptions } from '../equal/index.ts';
import type { AccessOptions } from '../object/index.ts';
import { isPlainArray, isRecord, keysOf } from '../object/mask.ts';
import type { PathSegment } from '../path/index.ts';
import { checkKeyOf, keyIn, type KeyOf } from './list.ts';
import { moves } from './order.ts';
import { MOST_SEGMENTS, type Operation, type Patch } from './patch.ts';

/**
 * How `diff` compares: `equality` and `symbols` as `equal` does. With `keyOf`, the one that `apply`, `get` and `set`
 * take, two arrays are compared by the keys of their elements, where all have one and no two the same: `null`,
 * `undefined` and an element whose key is `undefined`, an object or a function have none. Any other array is compared
 * by index. A key is read in what `equal` compares: two elements that are `equal` have the same.
 * @since 0.1
 * @experimental
 */
export interface DiffOptions extends EqualOptions, AccessOptions {
  /** Whether the patch says what it takes out, and from where, so that `invert` can turn it round; no by default. */
  readonly reversible?: boolean;
}

/** How many times the records and the arrays met before are walked again. */
const MOST_REPEATS = 10_000;

const REFUSED = ['__proto__', 'constructor', 'prototype'];

type Fields = Readonly<Record<PropertyKey, unknown>>;
type Elements = readonly unknown[];

const has = (record: object, key: PropertyKey): boolean => Object.prototype.propertyIsEnumerable.call(record, key);

const named = (record: object): boolean => REFUSED.some((key) => has(record, key));

function holed(elements: Elements): boolean {
  for (let index = 0; index < elements.length; index += 1) {
    if (!(index in elements)) {
      return true;
    }
  }
  return false;
}

/**
 * The index of each element by its key; nothing when one has no key, or two the same. An object is no key, nor is a
 * function: it is the same as itself only, and two elements that are `equal` would have different ones.
 */
function indexed(elements: Elements, keyOf: KeyOf): ReadonlyMap<unknown, number> | undefined {
  const indexes = new Map<unknown, number>();
  for (let index = 0; index < elements.length; index += 1) {
    const key = keyIn(elements[index], keyOf);
    if (key === undefined || Object(key) === key || indexes.has(key)) {
      return undefined;
    }
    indexes.set(key, index);
  }
  return indexes;
}

/**
 * The patch that changes `a` into `b`: `apply(diff(a, b), a)` gives a value `equal` to `b`. Empty when they are equal.
 * Records are compared field by field, arrays by index, or by key with `keyOf`: the elements that change place are then
 * moved, as few of them as can be. Anything else that differs is replaced whole, and what the patch holds of `b` it
 * shares.
 * @pure
 * @sharing structural
 * @complexity O(n) (n = records, arrays and what they hold, at each of their places), O(n log n) with `keyOf`
 * @throws TypeError when a record or an array of `a` is found inside itself
 * @throws TypeError when `equality` is neither 'SameValueZero' nor 'SameValue', `symbols` or `reversible` is not a
 *   boolean, or `keyOf` is not a function
 * @throws what `equal`, `keyOf`, a getter or a Proxy trap throws, unchanged
 * @since 0.1
 * @experimental
 * @example diff({ name: 'Ada', age: 36 }, { name: 'Ada', age: 37 }) // [{ op: 'replace', path: ['age'], value: 37 }]
 */
export function diff<T>(a: T, b: T, options: DiffOptions = {}): Patch<T> {
  const { equality = 'SameValueZero', symbols = false, reversible = false, keyOf } = options;
  const how = { equality, symbols };
  // Nothing may be left to compare by `equal`, which checks the options.
  equal(a, a, how);
  checkKeyOf(keyOf);
  if (typeof reversible !== 'boolean') {
    throw new TypeError(`reversible: ${String(reversible)}`);
  }
  const same = equality === 'SameValue' ? Object.is : (x: unknown, y: unknown) => x === y || Object.is(x, y);
  const patch: Operation[] = [];
  const path: PathSegment[] = [];
  // The records and arrays of `a` entered: whether the walk is still in them.
  const entered = new Map<object, boolean>();
  let repeats = 0;

  const enters = (x: object): boolean => {
    const inside = entered.get(x);
    if (inside) {
      throw new TypeError('a value holds itself');
    }
    repeats += inside === undefined ? 0 : 1;
    return repeats <= MOST_REPEATS;
  };

  const compareAt = (segment: PathSegment, x: unknown, y: unknown): void => {
    path.push(segment);
    compare(x, y);
    path.pop();
  };

  const compare = (x: unknown, y: unknown): void => {
    if (same(x, y)) {
      return;
    }
    const records = isRecord(x) && isRecord(y) && !named(x) && !named(y);
    const arrays = isPlainArray(x) && isPlainArray(y) && !holed(x) && !holed(y);
    if ((records || arrays) && path.length < MOST_SEGMENTS && enters(x as object)) {
      entered.set(x as object, true);
      if (records) {
        compareRecords(x, y);
      } else {
        compareArrays(x as Elements, y as Elements);
      }
      entered.set(x as object, false);
    } else if (!equal(x, y, how)) {
      patch.push({ op: 'replace', path: path.slice(), value: y, ...(reversible && { old: x }) });
    }
  };

  const compareRecords = (x: Fields, y: Fields): void => {
    for (const key of keysOf(x, symbols)) {
      if (has(y, key)) {
        compareAt(key, x[key], y[key]);
      } else {
        patch.push({ op: 'remove', path: [...path, key], ...(reversible && { old: x[key] }) });
      }
    }
    for (const key of keysOf(y, symbols)) {
      if (!has(x, key)) {
        patch.push({ op: 'add', path: [...path, key], value: y[key] });
      }
    }
  };

  const compareArrays = (x: Elements, y: Elements): void => {
    const from = indexed(x, keyOf);
    const to = from && indexed(y, keyOf);
    if (to !== undefined) {
      compareByKey(x, y, from!, to);
      return;
    }
    // The elements that both end with are set aside: one put in or taken out before them moves none.
    let [end, stop] = [x.length, y.length];
    while (Math.min(end, stop) > 0 && same(x[end - 1], y[stop - 1])) {
      end -= 1;
      stop -= 1;
    }
    const both = Math.min(end, stop);
    for (let index = 0; index < both; index += 1) {
      compareAt(index, x[index], y[index]);
    }
    for (let index = end - 1; index >= both; index -= 1) {
      patch.push({ op: 'remove', path: [...path, index], ...(reversible && { old: x[index] }) });
    }
    for (let index = both; index < stop; index += 1) {
      patch.push({ op: 'add', path: [...path, index], value: y[index] });
    }
  };

  const compareByKey = (
    x: Elements,
    y: Elements,
    from: ReadonlyMap<unknown, number>,
    to: ReadonlyMap<unknown, number>,
  ): void => {
    // The index of each element that stays, once the others are gone, in the order of `x` then of `y`.
    const ranks = new Map<unknown, number>();
    const gone: unknown[] = [];
    for (const [key, index] of from) {
      if (to.has(key)) {
        ranks.set(key, ranks.size);
        compareAt({ key }, x[index], y[to.get(key)!]);
      } else {
        gone.push(key);
      }
    }
    for (const key of gone.reverse()) {
      const at = from.get(key)!;
      patch.push({ op: 'remove', path: [...path, { key }], ...(reversible && { old: x[at], at }) });
    }
    const kept = [...to.keys()].filter((key) => ranks.has(key));
    moves(
      kept.map((key) => ranks.get(key)!),
      (position, before, index) =>
        patch.push({
          op: 'move',
          path: [...path, { key: kept[position] }],
          to: index,
          ...(reversible && { from: before }),
        }),
    );
    for (const [key, at] of to) {
      if (!ranks.has(key)) {
        patch.push({ op: 'add', path: [...path, { key }], value: y[at], at });
      }
    }
  };

  compare(a, b);
  return patch as readonly Operation[] as Patch<T>;
}
