// `equal` against `isEqual` of es-toolkit and `isDeepStrictEqual` of Node, on generated pairs (see the judge in
// @yaltaan/testing). A pair is a value and either itself, a copy by `structuredClone`, a blurred copy (what two
// libraries may read alike or not: holes become `undefined`, 0 becomes -0, a record without prototype an `Object` one),
// or another value drawn alike; or two objects of a native type, or one and what it could be taken for.
// Blind spot: cycles and symbol keys are not drawn.
import { isDeepStrictEqual } from 'node:util';

import { isEqual } from 'es-toolkit';

import { constructorsOf, createJudge, drawnPair, fc, NATIVE_DATA } from '@yaltaan/testing';

import { equal } from './index.ts';

const toolkit = createJudge(new URL('./index.ts', import.meta.url), 'es-toolkit');
const node = createJudge(new URL('./index.ts', import.meta.url), 'node:util');

const values = fc.anything({
  maxDepth: 3,
  maxKeys: 4,
  withBigInt: true,
  withDate: true,
  withMap: true,
  withSet: true,
  withNullPrototype: true,
  withSparseArray: true,
  withTypedArray: true,
});
// Records and arrays are copied with their ambiguities blurred; any other object is kept as is.
function blur(value: unknown): unknown {
  if (Object.is(value, 0)) {
    return -0;
  }
  if (Array.isArray(value)) {
    return Array.from(value, blur);
  }
  if (typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === null) {
    return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, blur(field)]));
  }
  if (typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype) {
    const copy: Record<string, unknown> = {};
    for (const [key, field] of Object.entries(value)) {
      Object.defineProperty(copy, key, { value: blur(field), writable: true, enumerable: true, configurable: true });
    }
    return copy;
  }
  return value;
}

const KINDS = ['same', 'copy', 'blurred', 'other'] as const;
type Pair = readonly [unknown, unknown];
const plain = fc.tuple(values, fc.constantFrom(...KINDS), values).map(([value, kind, other]): Pair => {
  switch (kind) {
    case 'same':
      return [value, value];
    case 'copy':
      return [value, structuredClone(value)];
    case 'blurred':
      return [value, blur(value)];
    case 'other':
      return [value, other];
  }
});

const natives = constructorsOf(globalThis);
const aside = fc.nat({ max: 1 });
const native = fc
  .constantFrom(...Object.entries(NATIVE_DATA).filter(([name]) => natives.has(name)))
  .chain(([, type]) =>
    fc.tuple(drawnPair(type), aside, aside).map(([[a, b], one, two]): Pair => [type.build(a, one), type.build(b, two)]),
  );

class Point {
  readonly x: number;
  constructor(x: number) {
    this.x = x;
  }
}
function detached(): ArrayBuffer {
  const buffer = new ArrayBuffer(1);
  structuredClone(buffer, { transfer: [buffer] });
  return buffer;
}
// Two objects by identity, or one that could be taken for the other.
const near = fc.constantFrom<() => Pair>(
  () => [new Point(1), new Point(1)],
  () => [new WeakMap(), new WeakMap()],
  () => [Promise.resolve(1), Promise.resolve(1)],
  () => [new Intl.NumberFormat('fr'), new Intl.NumberFormat('en')],
  () => [new Blob(['a']), new Blob(['b'])],
  () => [Object(1), 1],
  () => ['a', Object('a')],
  () => [new TypeError('a'), new Error('a')],
  () => [new Error('a', { cause: undefined }), new Error('a')],
  () => [Object.assign(new Date(0), { x: 1 }), new Date(0)],
  () => [Object.assign(/a/, { x: 1 }), /a/],
  () => [detached(), new ArrayBuffer(0)],
  () => [new Uint8Array([1]), new Int8Array([1])],
  () => [new Uint8Array([1]).buffer, new Uint8Array([1])],
);
const pairs: fc.Arbitrary<Pair> = fc
  .tuple(
    fc.oneof(
      { weight: 4, arbitrary: plain },
      { weight: 4, arbitrary: native },
      near.map((pair) => pair()),
    ),
    fc.constantFrom<(value: unknown) => unknown>(
      (value) => value,
      (value) => ({ a: [value] }),
    ),
  )
  .map(([[a, b], held]) => [held(a), held(b)]);

// Whether `test` holds for an object reachable from one of `values`: fields, elements, map keys and values.
function anywhere(test: (value: object) => boolean, ...values: unknown[]): boolean {
  const seen = new Set<object>();
  const visit = (value: unknown): boolean => {
    if (typeof value !== 'object' || value === null || seen.has(value)) {
      return false;
    }
    seen.add(value);
    if (test(value)) {
      return true;
    }
    if (value instanceof Map) {
      return [...value].some(([key, item]) => visit(key) || visit(item));
    }
    if (value instanceof Set) {
      return [...value].some(visit);
    }
    return Reflect.ownKeys(value).some((key) => visit((value as Record<PropertyKey, unknown>)[key]));
  };
  return values.some(visit);
}
const setOfObjects = (value: object): boolean =>
  value instanceof Set && [...value].some((element) => typeof element === 'object' && element !== null);

const withHole = (value: object): boolean =>
  Array.isArray(value) && Array.from(value.keys()).some((index) => !(index in value));

const instanceOf =
  (...names: readonly string[]) =>
  (value: object): boolean =>
    names.some((name) => natives.has(name) && value instanceof natives.get(name)!);
const TEMPORAL = Object.keys(NATIVE_DATA).filter((name) => name.startsWith('Temporal.'));
const isWrapper = instanceOf('Number', 'String', 'Boolean', 'BigInt', 'Symbol');
const isTransferred = (value: object): boolean =>
  value instanceof ArrayBuffer && (value as { detached?: boolean }).detached === true;
const saysMore = (value: object): boolean =>
  value instanceof Error && ('cause' in value || 'errors' in value || Object.keys(value).length > 0);
const hasAddedFields = (value: object): boolean =>
  instanceOf('Date', 'RegExp')(value) && (Object.keys(value).length > 0 || (value as RegExp).lastIndex > 0);
const outOfReach = (value: object): boolean => value instanceof Point || instanceOf('Blob', 'Intl.NumberFormat')(value);
const hasNoPrototype = (value: object): boolean => Object.getPrototypeOf(value) === null;
const hasObjectKeys = (value: object): boolean => value instanceof Map && setOfObjects(new Set(value.keys()));

type Known = readonly [text: string, applies: (pair: Pair) => boolean];
/** A difference reached where `test` holds for an object of the pair, at any depth. */
const where = (text: string, test: (value: object) => boolean): Known => [text, (pair) => anywhere(test, ...pair)];

const TOOLKIT: readonly Known[] = [
  where(
    'a hole of an array differs from `undefined`, as a missing key from an `undefined` field; ' +
      'es-toolkit takes both alike',
    withHole,
  ),
  where(
    'elements of a `Set` match by SameValueZero, as `has` reads them; es-toolkit also pairs equal objects',
    setOfObjects,
  ),
  [
    'a wrapper object differs from the primitive it holds; es-toolkit takes both alike',
    ([a, b]) => anywhere(isWrapper, a) !== anywhere(isWrapper, b),
  ],
  where(
    'a `DataView` holds the bytes it reads; es-toolkit compares its place, and none of them',
    instanceOf('DataView'),
  ),
  where('an error holds all it says and carries; es-toolkit reads its name and its message only', saysMore),
  where(
    'two native objects that hold the same are equal; es-toolkit takes `BigInt` objects, `Float16Array`, ' +
      '`SharedArrayBuffer`, `Intl.Locale`, and the types of the web and of Temporal by identity',
    instanceOf(
      ...['BigInt', 'DOMException', 'Float16Array', 'FormData', 'Headers', 'Intl.Locale', 'SharedArrayBuffer'],
      ...['URL', 'URLSearchParams', ...TEMPORAL],
    ),
  ),
  where(
    'an instance of a class is equal to itself only; es-toolkit compares its fields',
    (value) => value instanceof Point,
  ),
  where('a buffer whose bytes were transferred holds none; es-toolkit throws', isTransferred),
];

const NODE: readonly Known[] = [
  where('elements of a `Set` match by SameValueZero, as `has` reads them; Node also pairs equal objects', setOfObjects),
  where('keys of a `Map` match by SameValueZero, as `has` reads them; Node also pairs equal objects', hasObjectKeys),
  where('a record without prototype is a record as any other; Node tells them apart', hasNoPrototype),
  where(
    'the fields added to a native object, and the `lastIndex` of a regular expression, are no part of it; ' +
      'Node reads them',
    hasAddedFields,
  ),
  where(
    'a `URLSearchParams`, `Headers`, `FormData`, `Intl.Locale` or Temporal object holds what it gives; ' +
      'Node takes any two alike',
    instanceOf('URLSearchParams', 'Headers', 'FormData', 'Intl.Locale', ...TEMPORAL),
  ),
  where(
    'an object whose content is out of reach is equal to itself only; Node compares its fields, if any',
    outOfReach,
  ),
  where(
    'an absent `cause` reads as `undefined`; Node tells them apart',
    (value) => value instanceof Error && 'cause' in value && value.cause === undefined,
  ),
  where('a buffer whose bytes were transferred holds none; Node throws', isTransferred),
];

const differences = (known: readonly Known[]) => known.map(([text, applies]) => ({ text, applies }));

toolkit.compare('equal', {
  input: pairs,
  ours: ([a, b]) => equal(a, b),
  theirs: ([a, b]) => isEqual(a, b),
  differences: differences(TOOLKIT),
  numRuns: 4000,
});

const isInvalidDate = (value: object): boolean => value instanceof Date && Number.isNaN(value.getTime());

// Node compares as `Object.is` does. Two invalid dates are equal from Node 24 on, and are not drawn.
node.compare('equal', {
  input: pairs.filter((pair) => !anywhere(isInvalidDate, ...pair)),
  ours: ([a, b]) => equal(a, b, { equality: 'SameValue' }),
  theirs: ([a, b]) => isDeepStrictEqual(a, b),
  differences: differences(NODE),
  numRuns: 4000,
});
