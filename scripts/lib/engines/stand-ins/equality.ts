// `util.isDeepStrictEqual` of Node on any engine, by the rules Node 24 and 26 follow: same constructor, same tag, same
// own enumerable keys and symbols with equal values, and what each native type holds besides. Node's own judges it on
// drawn pairs (scripts/tests/engine-stand-ins.test.ts).
//
// As with Node, two objects of a native type it does not know, with no key of their own, are equal whatever they hold.
type Holder = Readonly<Record<PropertyKey, unknown>>;

/** The value a getter or a method of `prototype` reads from an object of its type; `undefined` from any other. */
function reader(prototype: object | undefined, name: PropertyKey): (value: object) => unknown {
  const found = prototype === undefined ? undefined : Object.getOwnPropertyDescriptor(prototype, name);
  const read = (found?.get ?? found?.value) as ((this: object) => unknown) | undefined;
  return (value) => {
    try {
      return read === undefined ? undefined : read.call(value);
    } catch {
      return undefined;
    }
  };
}

const { SharedArrayBuffer: Shared, URL: Address } = globalThis as Partial<typeof globalThis>;
const mapSize = reader(Map.prototype, 'size');
const setSize = reader(Set.prototype, 'size');
const timeOf = reader(Date.prototype, 'getTime');
const isGlobal = reader(RegExp.prototype, 'global');
const bufferLength = reader(ArrayBuffer.prototype, 'byteLength');
const sharedLength = reader(Shared?.prototype, 'byteLength');
const hrefOf = reader(Address?.prototype, 'href');
const viewTag = reader(Object.getPrototypeOf(Uint8Array.prototype) as object, Symbol.toStringTag);
const BOXED = [Number, String, Boolean, BigInt, Symbol].map(({ prototype }) => reader(prototype, 'valueOf'));

const isRegExp = (value: object): value is RegExp => isGlobal(value) !== undefined;
const lengthOfBytes = (value: object): unknown => bufferLength(value) ?? sharedLength(value);
const boxed = (value: object): unknown => BOXED.map((read) => read(value)).find((held) => held !== undefined);
const isError = (value: object): value is Error =>
  value instanceof Error || (Error as { isError?: (value: unknown) => boolean }).isError?.(value) === true;
const hasEnumerable = (value: object, key: PropertyKey): boolean =>
  Object.prototype.propertyIsEnumerable.call(value, key);
const isIndex = (key: string): boolean => /^(?:0|[1-9]\d{0,9})$/.test(key) && Number(key) < 2 ** 32 - 1;
const tagOf = (value: object): string => Object.prototype.toString.call(value);

function sameTag(a: object, b: object): boolean {
  const [one, two] = [(a as Holder)[Symbol.toStringTag], (b as Holder)[Symbol.toStringTag]];
  return one !== undefined && two !== undefined ? one === two : tagOf(a) === tagOf(b);
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

const bytesOf = (view: ArrayBufferView): Uint8Array => new Uint8Array(view.buffer, view.byteOffset, view.byteLength);

/** The own enumerable keys and symbols compared: an array's elements are apart, for its holes to be told. */
function keysOf(value: object, isList: boolean): readonly PropertyKey[] {
  const names = Object.keys(value);
  return [
    ...(isList ? names.filter((name) => !isIndex(name)) : names),
    ...Object.getOwnPropertySymbols(value).filter((symbol) => hasEnumerable(value, symbol)),
  ];
}

/** The pairs being compared, from the outermost: an object met again inside itself equals its counterpart alone. */
type Around = readonly (readonly [object, object])[];

function errorsAlike(a: Error, b: Error, around: Around): boolean {
  const alike = ['message', 'name', 'cause', 'errors'].every(
    (key) => hasEnumerable(b, key) || same((a as unknown as Holder)[key], (b as unknown as Holder)[key], around),
  );
  return alike && Object.hasOwn(a, 'cause') === Object.hasOwn(b, 'cause');
}

/** An object of no native type, but for one that hides its own: to ask it for each of them throws as many errors. */
const isOrdinary = (value: object): boolean =>
  (value as Holder)[Symbol.toStringTag] === undefined && tagOf(value) === '[object Object]';

/** Whether what the native type of `a` holds is alike in `b`, but for the entries of a `Map` or a `Set`. */
function contentsAlike(a: object, b: object, around: Around): boolean {
  if (ArrayBuffer.isView(a)) {
    return ArrayBuffer.isView(b) && viewTag(a) === viewTag(b) && sameBytes(bytesOf(a), bytesOf(b));
  }
  if (timeOf(a) !== undefined) {
    return Object.is(timeOf(a), timeOf(b)) && sameTag(a, b);
  }
  if (isRegExp(a)) {
    return isRegExp(b) && String(a) === String(b) && a.lastIndex === b.lastIndex && sameTag(a, b);
  }
  if (lengthOfBytes(a) !== undefined) {
    const buffers = [a, b] as ArrayBuffer[];
    return (
      lengthOfBytes(a) === lengthOfBytes(b) &&
      sameBytes(new Uint8Array(buffers[0]!), new Uint8Array(buffers[1]!)) &&
      sameTag(a, b)
    );
  }
  if (!sameTag(a, b) || Array.isArray(b) || mapSize(b) !== undefined || setSize(b) !== undefined) {
    return false;
  }
  if (isError(a)) {
    return isError(b) && errorsAlike(a, b, around);
  }
  if (boxed(a) !== undefined || boxed(b) !== undefined) {
    return Object.is(boxed(a), boxed(b));
  }
  if (hrefOf(a) !== undefined) {
    return hrefOf(a) === hrefOf(b);
  }
  return !(isError(b) || a instanceof WeakMap || a instanceof WeakSet || a instanceof Promise);
}

function listsAlike(a: readonly unknown[], b: readonly unknown[], around: Around): boolean {
  for (let index = 0; index < a.length; index += 1) {
    const isHole = !Object.hasOwn(a, index);
    if (isHole !== !Object.hasOwn(b, index) || (!isHole && !same(a[index], b[index], around))) {
      return false;
    }
  }
  return true;
}

const isPlain = (value: unknown): boolean => typeof value !== 'object' || value === null;

/** Each of `entries` with one of `others` of its own that `alike` accepts, first come, first served. */
function matched<T>(entries: readonly T[], others: readonly T[], alike: (one: T, other: T) => boolean): boolean {
  const left = [...others];
  for (const entry of entries) {
    const found = left.findIndex((other) => alike(entry, other));
    if (found === -1) {
      return false;
    }
    left.splice(found, 1);
  }
  return true;
}

function compared(a: object, b: object, outside: Around): boolean {
  const { constructor } = a as { readonly constructor?: unknown };
  const isInherited = constructor !== undefined && !Object.hasOwn(a, 'constructor');
  if (isInherited ? constructor !== b.constructor : Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) {
    return false;
  }
  const isList = Array.isArray(a);
  const isSimple = !isList && isOrdinary(a);
  const [isMap, isSet] = isList || isSimple ? [] : [mapSize(a) !== undefined, setSize(a) !== undefined];
  const around: Around = [...outside, [a, b]];
  if (isList) {
    if (!Array.isArray(b) || a.length !== b.length || !sameTag(a, b)) {
      return false;
    }
  } else if (isMap || isSet) {
    if (mapSize(a) !== mapSize(b) || setSize(a) !== setSize(b) || !sameTag(a, b)) {
      return false;
    }
  } else if (isSimple ? !sameTag(a, b) : !contentsAlike(a, b, around)) {
    return false;
  }
  const isView = ArrayBuffer.isView(a);
  const keys = keysOf(a, isList || isView);
  if (
    keys.length !== keysOf(b, isList || isView).length ||
    !keys.every((key) => hasEnumerable(b, key) && same((a as Holder)[key], (b as Holder)[key], around))
  ) {
    return false;
  }
  if (isList) {
    return listsAlike(a, b as unknown as readonly unknown[], around);
  }
  return !(isMap || isSet) || entriesAlike(a as Map<unknown, unknown>, b as Map<unknown, unknown>, isMap!, around);
}

/** The entries of two maps, or of two sets: a key that is no object is looked up, the others are matched in turn. */
function entriesAlike(
  a: ReadonlyMap<unknown, unknown>,
  b: ReadonlyMap<unknown, unknown>,
  isMap: boolean,
  around: Around,
): boolean {
  const pairs = (from: ReadonlyMap<unknown, unknown>): [unknown, unknown][] =>
    [...from.entries()].map(([key, value]) => [key, isMap ? value : undefined]);
  const alike = ([key, value]: [unknown, unknown], [other, held]: [unknown, unknown]): boolean =>
    same(key, other, around) && same(value, held, around);
  const [ones, others] = [pairs(a), pairs(b)];
  return (
    ones.every(([key, value]) => !isPlain(key) || (b.has(key) && (!isMap || same(value, b.get(key), around)))) &&
    matched(
      ones.filter(([key]) => !isPlain(key)),
      others.filter(([key]) => !isPlain(key)),
      alike,
    )
  );
}

function same(a: unknown, b: unknown, around: Around): boolean {
  if (isPlain(a) || isPlain(b)) {
    return Object.is(a, b);
  }
  if (a === b) {
    return true;
  }
  const met = around.find(([one, other]) => one === a || other === b);
  return met === undefined ? compared(a as object, b as object, around) : met[0] === a && met[1] === b;
}

export function isDeepStrictEqual(a: unknown, b: unknown): boolean {
  return same(a, b, []);
}
