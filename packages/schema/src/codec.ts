import { equal } from '@yaltaan/core/equal';
import type { Result } from '@yaltaan/core/result';

import {
  checkCallback,
  checkedRun,
  enumerable,
  fail,
  isRecord,
  lengthOf,
  overBudget,
  startRead,
  writing,
  type Codec,
  type InferInput,
  type InferOutput,
  type Leaf,
  type Reading,
  type Schema,
  type SchemaIssue,
} from './read.ts';

// A dynamic declaration has no statically safe input. Its explicit inverse is checked by the forward read.
type Wire<S extends Schema> = [InferInput<S>] extends [never] ? unknown : InferInput<S>;

/**
 * Gives a schema an inverse from its whole output to its original input. Use a pure synchronous callback.
 * For an uncertain object shape the inverse supplies an unknown candidate, checked on every write.
 * Put optional fields and defaults outside this conversion. The Standard Schema reader stays unchanged.
 * @pure
 * @sharing structural
 * @complexity O(1) to build, plus the schema or callback cost on use
 * @throws TypeError for an invalid schema or inverse
 * @since 0.2
 * @stable
 */
export function codec<S extends Schema>(
  schema: S,
  encode: (value: InferOutput<S>) => Wire<S>,
): Leaf<Wire<S>, InferOutput<S>> & Codec<Wire<S>, InferOutput<S>> {
  checkCallback(schema, encode);
  return {
    '~standard': schema['~standard'],
    '~run': (input: unknown, reading: Reading) => {
      if (!reading[writing()]) return schema['~run'](input, reading);
      try {
        return encode(input as InferOutput<S>);
      } catch {
        fail(reading, 'schema.unreadable');
        return undefined;
      }
    },
  } as Leaf<Wire<S>, InferOutput<S>> & Codec<Wire<S>, InferOutput<S>>;
}

// The reader uses native operations directly. Core equality looks them up on the collections.
function shadowed(value: object): boolean {
  return (
    Object.hasOwn(value, 'size') ||
    Object.hasOwn(value, 'has') ||
    Object.hasOwn(value, 'get') ||
    Object.hasOwn(value, Symbol.iterator)
  );
}

// A fresh getter result at every level can make even a cycle-aware comparison run forever.
// Charge the same slots as a read and never follow a collection's own iterator.
function agrees(a: unknown, b: unknown, reading: Reading, depth: number): boolean {
  if (a === b || (a !== a && b !== b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const prototype: object | null = Object.getPrototypeOf(a);
  if (Array.isArray(a)) {
    if (prototype !== Array.prototype || !Array.isArray(b) || prototype !== Object.getPrototypeOf(b)) return false;
    const size = lengthOf(a, reading, b, depth);
    if (size < 0) return false;
    for (let i = 0; i < size; i++) {
      const present = Object.hasOwn(a, i);
      if (present !== Object.hasOwn(b, i) || (present && !agrees(a[i], b[i], reading, depth + 1))) return false;
    }
    return true;
  }
  if (prototype === Object.prototype || prototype === null) {
    if (!isRecord(b) || overBudget(reading, 0, reading.maxKeys, depth)) return false;
    const keys = Reflect.ownKeys(a);
    if (overBudget(reading, keys.length, reading.maxKeys, depth)) return false;
    const other = Reflect.ownKeys(b);
    if (overBudget(reading, other.length, reading.maxKeys, depth)) return false;
    let count = 0;
    for (const key of other) if (enumerable(b, key)) count++;
    for (const key of keys) {
      if (!enumerable(a, key)) continue;
      if (!enumerable(b, key) || !agrees((a as Record<string, unknown>)[key], b[key], reading, depth + 1)) return false;
      count--;
    }
    return count === 0;
  }
  if (prototype !== Object.getPrototypeOf(b)) return false;
  if (prototype !== Map.prototype && prototype !== Set.prototype) {
    const tag: unknown = Object.getOwnPropertyDescriptor(prototype, Symbol.toStringTag)?.value;
    return (prototype === Date.prototype || (typeof tag === 'string' && tag.startsWith('Temporal.'))) && equal(a, b);
  }
  const size: number = Reflect.get(prototype, 'size', a);
  const other: number = Reflect.get(prototype, 'size', b);
  const width = Math.max(size, other);
  if (overBudget(reading, width, reading.maxElements, depth + (prototype === Map.prototype && width ? 1 : 0)))
    return false;
  if (size !== other || shadowed(a) || shadowed(b)) return false;
  let left = size;
  if (prototype === Map.prototype) {
    for (const [key, value] of Map.prototype.entries.call(a)) {
      if (
        !left-- ||
        !Map.prototype.has.call(b, key) ||
        !agrees(value, Map.prototype.get.call(b, key), reading, depth + 2)
      )
        return false;
    }
  } else {
    for (const value of Set.prototype.values.call(a)) {
      if (!left-- || !Set.prototype.has.call(b, value)) return false;
    }
  }
  return !left;
}

// A trial has to survive earlier decoders too. Restore the enclosing walk even if a callback throws.
function verify(run: Schema['~run'], input: unknown, output: unknown, reading: Reading, final = false): void {
  const { issues, path, depth } = reading;
  const start = issues.length;
  const at = path.length;
  reading[writing()] = undefined;
  try {
    const decoded = run(input, reading);
    if (issues.length !== start) return;
    if (final) reading.remaining = reading.maxElements;
    if (!agrees(decoded, output, reading, at) && issues.length === start) fail(reading, 'schema.conflict');
  } catch {
    fail(reading, 'schema.unreadable');
  } finally {
    path.length = at;
    reading.depth = depth;
    reading[writing()] = verify;
  }
}

/**
 * Writes a decoded value to an input that decodes to the same value. Checks the round trip, including union order.
 * Uses the default read limits. A disagreement gives schema.conflict and a thrown conversion gives schema.unreadable.
 * @pure
 * @sharing structural
 * @complexity O(n) (n = slots visited across all trials, reads and comparisons), plus callbacks and issue path copies
 * @throws TypeError for a missing or asynchronous schema
 * @since 0.2
 * @stable
 */
export function encode<S extends Codec>(schema: S, value: unknown): Result<InferInput<S>, readonly SchemaIssue[]> {
  const run = checkedRun(schema);
  const reading = startRead();
  reading[writing()] = verify;
  try {
    const input = run(value, reading);
    if (!reading.issues.length) {
      reading.remaining = reading.maxElements;
      verify(run, input, value, reading, true);
      if (!reading.issues.length) return { ok: true, value: input as InferInput<S> };
    }
  } catch {
    fail(reading, 'schema.unreadable');
  }
  return { ok: false, error: reading.issues };
}
