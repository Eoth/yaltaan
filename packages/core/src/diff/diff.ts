// The operations that change one value into another. Two records are walked field by field; anything else that differs
// is replaced whole, by reference, `equal` being the judge of what differs.
//
// What is compared whole, besides what `equal` does not walk or walks by content (Map, Set, Date, typed arrays,
// Temporal objects, class instances, functions):
//   - a record that has a field named `__proto__`, `constructor` or `prototype`, which no path may write
//   - a record 64 segments down: a value 10,000 levels deep that changes at each of them would give paths of 50 million
//     segments in all
//   - a record of the first value that its places have shown 10,000 times already, all records together: thirty records
//     that each hold the next one twice have a billion places
import { equal, type EqualOptions } from '../equal/index.ts';
import { isRecord, keysOf } from '../object/mask.ts';
import type { PathSegment } from '../path/index.ts';
import type { Operation, Patch } from './patch.ts';

/**
 * How `diff` compares, as `equal` does: its `equality` and its `symbols`.
 * @since 0.1
 * @experimental
 */
export interface DiffOptions extends EqualOptions {}

/** The most segments of a path of a patch: as many as `parsePath` reads. */
const MOST_SEGMENTS = 64;
/** How many times the records met before are walked again. */
const MOST_REPEATS = 10_000;

const REFUSED = ['__proto__', 'constructor', 'prototype'];

type Fields = Readonly<Record<PropertyKey, unknown>>;

const has = (record: object, key: PropertyKey): boolean => Object.prototype.propertyIsEnumerable.call(record, key);

/**
 * The patch that changes `a` into `b`: `apply(diff(a, b), a)` gives a value `equal` to `b`. Empty when they are equal.
 * Records are compared field by field; anything else that differs is replaced whole, and what the patch holds of `b` it
 * shares.
 * @pure
 * @sharing structural
 * @complexity O(n) (n = records and their fields, at each of their places)
 * @throws TypeError when a record of `a` is found inside itself
 * @throws TypeError when `equality` is neither 'SameValueZero' nor 'SameValue', or `symbols` is not a boolean
 * @throws what `equal` throws, a getter or a Proxy trap, unchanged
 * @since 0.1
 * @experimental
 * @example diff({ name: 'Ada', age: 36 }, { name: 'Ada', age: 37 }) // [{ op: 'replace', path: ['age'], value: 37 }]
 */
export function diff(a: unknown, b: unknown, options: DiffOptions = {}): Patch {
  const { equality = 'SameValueZero', symbols = false } = options;
  const how = { equality, symbols };
  // Nothing may be left to compare by `equal`, which checks the options.
  equal(a, a, how);
  const patch: Operation[] = [];
  const path: PathSegment[] = [];
  // The records of `a` entered: whether the walk is still in them.
  const entered = new Map<object, boolean>();
  let repeats = 0;

  const enters = (x: unknown, y: unknown): x is Fields => {
    if (!isRecord(x) || !isRecord(y) || path.length === MOST_SEGMENTS) {
      return false;
    }
    if (REFUSED.some((key) => has(x, key) || has(y, key))) {
      return false;
    }
    const inside = entered.get(x);
    if (inside) {
      throw new TypeError('a record holds itself');
    }
    repeats += inside === undefined ? 0 : 1;
    return repeats <= MOST_REPEATS;
  };

  const compare = (x: unknown, y: unknown): void => {
    if (Object.is(x, y)) {
      return;
    }
    if (!enters(x, y)) {
      if (!equal(x, y, how)) {
        patch.push({ op: 'replace', path: path.slice(), value: y });
      }
      return;
    }
    entered.set(x, true);
    for (const key of keysOf(x, symbols)) {
      path.push(key);
      if (has(y as Fields, key)) {
        compare(x[key], (y as Fields)[key]);
      } else {
        patch.push({ op: 'remove', path: path.slice() });
      }
      path.pop();
    }
    for (const key of keysOf(y as Fields, symbols)) {
      if (!has(x, key)) {
        patch.push({ op: 'add', path: [...path, key], value: (y as Fields)[key] });
      }
    }
    entered.set(x, false);
  };

  compare(a, b);
  return patch;
}
