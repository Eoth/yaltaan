// The native types: the constructors a runtime gives, found by looking, and for each type whose content is data, what
// is drawn of it and how an object that holds it is built. Two objects of a type hold the same thing when what was
// drawn for them is the same, which Node's `util.isDeepStrictEqual` says of plain values: a function that compares,
// copies or prints native objects is judged on that, whatever it reads of them.
//
// Not seen: a type named in lower case or nested deeper than one namespace (`console.Console`), those that only a
// browser gives, and what no constructor names (generators, module namespaces, the iterators of a `Map`).
import fc from 'fast-check';

type Construct = new (...args: readonly unknown[]) => object;

/** Every constructor `scope` gives, by its name, those of a namespace such as `Intl` after the name of it. */
export function constructorsOf(scope: object): ReadonlyMap<string, Construct> {
  const found = new Map<string, Construct>();
  const look = (from: object, prefix: string): void => {
    for (const name of Object.getOwnPropertyNames(from).filter((each) => /^[A-Z]/.test(each))) {
      const value: unknown = (from as Record<string, unknown>)[name];
      const prototype: unknown = typeof value === 'function' ? value.prototype : undefined;
      if (prototype !== undefined && prototype !== null) {
        found.set(prefix + name, value as Construct);
      } else if (typeof value === 'object' && value !== null && prefix === '') {
        look(value, `${name}.`);
      }
    }
  };
  look(scope, '');
  return found;
}

/** A type whose content is data. */
export interface NativeData<D = unknown> {
  readonly drawn: fc.Arbitrary<D>;
  /**
   * An object that holds `data`. `aside`, 0 or 1, changes what is no part of it: the order in which the keys of a
   * record were written, the place of bytes in their buffer, the `lastIndex` of a regular expression.
   */
  readonly build: (data: D, aside: number) => object;
}

const make = (name: string, ...args: readonly unknown[]): object =>
  new (globalThis as unknown as Record<string, Construct>)[name]!(...args);
/** `list` as it is, or from its end. */
const turned = <T>(list: readonly T[], aside: number): readonly T[] => (aside === 0 ? list : list.toReversed());

// Without a null prototype, which Node tells from `Object.prototype`.
const drawnRecord = <T>(model: { [K in keyof T]: fc.Arbitrary<T[K]> }): fc.Arbitrary<T> =>
  fc.record(model, { noNullPrototype: true }) as fc.Arbitrary<T>;
const plain = fc.constantFrom<unknown>(0, 1, 'a', '', null, undefined, true);
const fields = (...names: readonly string[]): fc.Arbitrary<Record<string, unknown>> =>
  fc.dictionary(fc.constantFrom(...names), plain, { maxKeys: names.length, noNullPrototype: true });
const bytes = fc.array(fc.nat({ max: 2 }), { maxLength: 3 });

const holds = <D>(drawn: fc.Arbitrary<D>, build: (data: D, aside: number) => object): NativeData =>
  ({ drawn, build }) as unknown as NativeData;

/** `data` in the middle of a longer buffer, or alone in its own. */
function placed(data: readonly number[], aside: number): readonly [ArrayBuffer, number, number] {
  const buffer = new ArrayBuffer(data.length + 2 * aside);
  new Uint8Array(buffer).fill(7).set(data, aside);
  return [buffer, aside, data.length];
}

/** A buffer of `data` that can grow, or not. */
const buffered = (name: string) =>
  holds(bytes, (data, aside) => {
    const buffer = make(name, data.length, ...(aside === 0 ? [] : [{ maxByteLength: 8 }]));
    new Uint8Array(buffer as ArrayBuffer).set(data);
    return buffer;
  });

const typed = (name: string, of: (byte: number) => number | bigint = (byte) => byte) =>
  holds(bytes, (data, aside) => {
    const all = make(name, [...data, ...new Array<number>(aside).fill(7)].map(of)) as Uint8Array;
    return all.subarray(0, data.length);
  });

interface Failure {
  readonly message: string;
  readonly own: Readonly<Record<string, unknown>>;
  readonly options: readonly { readonly cause: unknown }[];
  readonly errors: readonly unknown[];
}

/** An error, its options and its own fields; made elsewhere, with another stack, or here. */
const failed = (name: string, before: (failure: Failure) => readonly unknown[] = () => []) =>
  holds<Failure>(
    drawnRecord({
      message: fc.constantFrom('', 'a'),
      own: fields('code', 'name'),
      options: fc.array(drawnRecord({ cause: fc.constantFrom<unknown>('late', 0, { code: 1 }, { code: 2 }) }), {
        maxLength: 1,
      }),
      errors: name === 'AggregateError' ? fc.array(plain, { maxLength: 2 }) : fc.constant([]),
    }),
    (data, aside) => {
      const error = make(name, ...before(data), data.message, ...data.options);
      Object.defineProperty(error, 'stack', { value: `made elsewhere ${aside}`, enumerable: false });
      return Object.assign(error, data.own);
    },
  );

const moment = (name: string, ...texts: readonly string[]) =>
  holds(fc.constantFrom(...texts), (text) => {
    const { Temporal } = globalThis as unknown as { Temporal: Record<string, { from: (text: string) => object }> };
    return Temporal[name]!.from(text);
  });

const pairs = fc.array(fc.tuple(fc.constantFrom('a', 'b'), fc.constantFrom('', '1', 'é&=')), { maxLength: 3 });

/** The types whose content is data, by the name of their constructor. */
export const NATIVE_DATA: Readonly<Record<string, NativeData>> = {
  Object: holds(fields('a', 'b'), (data, aside) =>
    Object.assign(Object.create(aside === 0 ? Object.prototype : null) as object, {
      ...Object.fromEntries(turned(Object.entries(data), aside)),
    }),
  ),
  Array: holds(fc.array(plain, { maxLength: 3 }), (data) => [...data]),
  Map: holds(fields('a', 'b'), (data, aside) => new Map(turned(Object.entries(data), aside))),
  Set: holds(fc.subarray(['a', 1, null, true]), (data, aside) => new Set(turned(data, aside))),
  Date: holds(fc.constantFrom(0, 1, Number.NaN), (data) => new Date(data)),
  RegExp: holds(
    fc.tuple(fc.constantFrom('a', 'A', '[/]', 'a|b'), fc.constantFrom('', 'g', 'i', 'gi', 'y')),
    ([source, flags], aside) => Object.assign(new RegExp(source, flags), { lastIndex: aside }),
  ),
  Number: holds(fc.constantFrom(0, 1, Number.NaN, Infinity), (data) => Object(data) as object),
  String: holds(fc.constantFrom('', '1', 'a'), (data) => Object(data) as object),
  Boolean: holds(fc.boolean(), (data) => Object(data) as object),
  BigInt: holds(fc.constantFrom(0n, 1n), (data) => Object(data) as object),
  Symbol: holds(fc.constantFrom(Symbol.iterator, Symbol.for('a')), (data) => Object(data) as object),
  ArrayBuffer: buffered('ArrayBuffer'),
  SharedArrayBuffer: buffered('SharedArrayBuffer'),
  DataView: holds(bytes, (data, aside) => new DataView(...placed(data, aside))),
  Buffer: holds(bytes, (data, aside) => Buffer.from(...placed(data, aside))),
  Uint8Array: holds(bytes, (data, aside) => new Uint8Array(...placed(data, aside))),
  Int8Array: typed('Int8Array'),
  Uint8ClampedArray: typed('Uint8ClampedArray'),
  Int16Array: typed('Int16Array'),
  Uint16Array: typed('Uint16Array'),
  Int32Array: typed('Int32Array'),
  Uint32Array: typed('Uint32Array'),
  Float16Array: typed('Float16Array'),
  Float32Array: typed('Float32Array'),
  Float64Array: typed('Float64Array'),
  BigInt64Array: typed('BigInt64Array', BigInt),
  BigUint64Array: typed('BigUint64Array', BigInt),
  Error: failed('Error'),
  EvalError: failed('EvalError'),
  RangeError: failed('RangeError'),
  ReferenceError: failed('ReferenceError'),
  SyntaxError: failed('SyntaxError'),
  TypeError: failed('TypeError'),
  URIError: failed('URIError'),
  AggregateError: failed('AggregateError', ({ errors }) => [errors]),
  DOMException: holds(
    drawnRecord({ message: fc.constantFrom('', 'a'), name: fc.constantFrom('AbortError', 'DataError', 'Other') }),
    ({ message, name }) => new DOMException(message, name),
  ),
  URL: holds(
    drawnRecord({
      path: fc.constantFrom('/', '/b'),
      search: fc.constantFrom('', '?q=1'),
      hash: fc.constantFrom('', '#h'),
    }),
    ({ path, search, hash }, aside) =>
      new URL((aside === 0 ? 'https://a.test' : 'HTTPS://A.test:443') + path + search + hash),
  ),
  URLSearchParams: holds(pairs, (data, aside) => {
    const params = new URLSearchParams(data);
    return aside === 0 ? params : new URLSearchParams(params.toString());
  }),
  FormData: holds(pairs, (data) => {
    const form = new FormData();
    data.forEach(([name, value]) => form.append(name, value));
    return form;
  }),
  Headers: holds(
    fc.dictionary(fc.constantFrom('accept', 'x-one'), fc.constantFrom('', '1', '1, 2'), { noNullPrototype: true }),
    (data, aside) =>
      new Headers(
        turned(Object.entries(data), aside).map(([name, value]): [string, string] => [
          aside === 0 ? name : name.toUpperCase(),
          value,
        ]),
      ),
  ),
  'Intl.Locale': holds(
    fc.constantFrom('fr', 'fr-FR', 'en-US-u-ca-buddhist'),
    (tag, aside) => new Intl.Locale(aside === 0 ? tag : tag.toUpperCase()),
  ),
  'Temporal.Duration': moment('Duration', 'PT1H', 'PT60M', 'P1D'),
  'Temporal.Instant': moment('Instant', '2026-10-25T10:00Z', '2026-10-25T11:00Z'),
  'Temporal.PlainDate': moment('PlainDate', '2026-10-25', '2026-10-26'),
  'Temporal.PlainDateTime': moment('PlainDateTime', '2026-10-25T10:00', '2026-10-26T10:00'),
  'Temporal.PlainMonthDay': moment('PlainMonthDay', '10-25', '10-26'),
  'Temporal.PlainTime': moment('PlainTime', '10:00', '11:00'),
  'Temporal.PlainYearMonth': moment('PlainYearMonth', '2026-10', '2026-11'),
  'Temporal.ZonedDateTime': moment('ZonedDateTime', '2026-10-25T10:00[UTC]', '2026-10-25T10:00[Asia/Tokyo]'),
};

/** The data of two objects of a type: the same, drawn apart, or apart in one field only of those that make it. */
export function drawnPair<D>({ drawn }: NativeData<D>): fc.Arbitrary<readonly [D, D]> {
  return fc.tuple(drawn, drawn, fc.constantFrom('same', 'apart', 'by a field'), fc.nat()).map(([one, two, how, at]) => {
    if (how === 'same') {
      return [one, one];
    }
    const names = Object.keys(two as object);
    const name = names[at % names.length];
    return how === 'apart' || name === undefined || Object.getPrototypeOf(two) !== Object.prototype
      ? [one, two]
      : [one, { ...one, [name]: (two as Record<string, unknown>)[name] }];
  });
}
