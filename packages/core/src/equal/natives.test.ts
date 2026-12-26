// What `equal` does of every native type: a table of the constructors the runtime gives, each compared by its content
// or by identity, with the reason; one that is missing turns the first test red. A type compared by content is judged
// on what was drawn to build two objects of it (`NATIVE_DATA` in @yaltaan/testing), so on nothing `equal` reads.
// Blind spot: a Temporal object given the prototype of another Temporal type, which the `equals` of the platform
// converts on one side and refuses on the other, as it does what carries all the answers of a Temporal object.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { createContext, runInContext } from 'node:vm';

import { Temporal } from 'temporal-polyfill';

import { constructorsOf, DEEP, drawnPair, fc, HostileError, NATIVE_DATA } from '@yaltaan/testing';

import type { UntypedMask } from '../object/index.ts';
import { equal } from './index.ts';

const natives = constructorsOf(globalThis);

const LATER = 'its content comes later or once: to read it is to wait for it, or to use it up';
const UNSEEN = 'no code can read all it holds';
const AT_WORK = 'it does something or waits for something: another one alike does it elsewhere';
const TOOL = 'it is called, and holds the options it was made with only: compare those where they are kept';
const MOMENT = 'it tells of one moment, which two of them do not share';
const RECENT = 'not in every browser of the baseline yet';
const SELDOM = 'the data of an application holds none: it would weigh on every import for nothing';

/** The types compared by identity, by the reason that sets their content out of reach or out of use. */
const IDENTITY: Readonly<Record<string, readonly string[]>> = {
  [LATER]: ['Blob', 'File', 'Iterator', 'Promise', 'ReadableStream', 'Request', 'Response'],
  [UNSEEN]: [
    'CryptoKey',
    'FinalizationRegistry',
    'Function',
    // Whether it ignores the case is not told.
    'URLPattern',
    'WeakMap',
    // Its target goes when the collector passes.
    'WeakRef',
    'WeakSet',
    'WebAssembly.Instance',
    'WebAssembly.Module',
    'WebAssembly.Suspending',
  ],
  [AT_WORK]: [
    'AbortController',
    'AbortSignal',
    'AsyncDisposableStack',
    'BroadcastChannel',
    'CompressionStream',
    'Crypto',
    'DecompressionStream',
    'DisposableStack',
    'EventTarget',
    'MessageChannel',
    'MessagePort',
    'Navigator',
    'Performance',
    'PerformanceObserver',
    'ReadableByteStreamController',
    'ReadableStreamBYOBReader',
    'ReadableStreamBYOBRequest',
    'ReadableStreamDefaultController',
    'ReadableStreamDefaultReader',
    'Storage',
    'SubtleCrypto',
    'TextDecoderStream',
    'TextEncoderStream',
    'TransformStream',
    'TransformStreamDefaultController',
    'WebAssembly.Global',
    'WebAssembly.Memory',
    'WebAssembly.Table',
    'WebSocket',
    'WritableStream',
    'WritableStreamDefaultController',
    'WritableStreamDefaultWriter',
  ],
  [TOOL]: [
    'ByteLengthQueuingStrategy',
    'CountQueuingStrategy',
    'Intl.Collator',
    'Intl.DateTimeFormat',
    'Intl.DisplayNames',
    'Intl.DurationFormat',
    'Intl.ListFormat',
    'Intl.NumberFormat',
    'Intl.PluralRules',
    'Intl.RelativeTimeFormat',
    'Intl.Segmenter',
    'TextDecoder',
    'TextEncoder',
    'WebAssembly.Tag',
  ],
  [MOMENT]: [
    'CloseEvent',
    'CustomEvent',
    'ErrorEvent',
    'Event',
    'MessageEvent',
    'PerformanceEntry',
    'PerformanceMark',
    'PerformanceMeasure',
    'PerformanceObserverEntryList',
    'PerformanceResourceTiming',
  ],
  [RECENT]: ['QuotaExceededError', 'SuppressedError', 'WebAssembly.SuspendError'],
  [SELDOM]: ['WebAssembly.CompileError', 'WebAssembly.Exception', 'WebAssembly.LinkError', 'WebAssembly.RuntimeError'],
};

/** The types of the table that a line of Node lacks, by the first one that gives them. */
const SINCE: Readonly<Record<number, readonly string[]>> = {
  24: [
    'AsyncDisposableStack',
    'CloseEvent',
    'DisposableStack',
    'Float16Array',
    'Intl.DurationFormat',
    'SuppressedError',
    'URLPattern',
    'WebAssembly.SuspendError',
    'WebAssembly.Suspending',
  ],
  26: [
    'ErrorEvent',
    'QuotaExceededError',
    'Storage',
    ...Object.keys(NATIVE_DATA).filter((name) => /^Temporal/.test(name)),
  ],
};

const byIdentity = Object.values(IDENTITY).flat();
/** The types of this runtime compared by content. */
const contents = Object.entries(NATIVE_DATA).filter(([name]) => natives.has(name));

/** The constructors of `found` without a line in the table, or with two, and the lines without a constructor. */
function gaps(found: Iterable<string>): readonly string[] {
  const names = new Set(found);
  const table = [...Object.keys(NATIVE_DATA), ...byIdentity];
  return [
    ...[...names].filter((name) => table.filter((each) => each === name).length !== 1),
    ...table.filter((name) => !names.has(name)),
  ].sort();
}

test('every native type is compared by its content, or by identity for a reason', () => {
  const line = Number(process.versions.node.split('.')[0]);
  const absent = Object.entries(SINCE).flatMap(([since, names]) => (Number(since) > line ? names : []));
  assert.deepEqual(gaps(natives.keys()), absent.toSorted());
  // What a next version of Node would bring.
  const next = { Map, Planted: class {}, Intl: { Planted: class {} }, planted: class {}, Math };
  assert.deepEqual([...constructorsOf(next).keys()], ['Map', 'Planted', 'Intl.Planted']);
  assert.deepEqual(gaps([...natives.keys(), 'Planted']), [...absent, 'Planted'].sort());
});

const outcome = (compare: () => boolean): unknown => {
  try {
    return compare();
  } catch (error) {
    return error instanceof Error ? error.name : error;
  }
};

test('two objects of a native type are equal when what was drawn to build them is the same, and then only', () => {
  for (const [name, type] of contents) {
    const { build } = type;
    let same = 0;
    let other = 0;
    const aside = fc.nat({ max: 1 });
    const law = fc.property(drawnPair(type), aside, aside, ([left, right], one, two) => {
      const [a, b] = [build(left, one), build(right, two)];
      const expected = isDeepStrictEqual(left, right);
      assert.equal(equal(a, b), expected, name);
      assert.equal(equal(b, a), expected, name);
      assert.equal(equal(a, b, { equality: 'SameValue' }), expected, name);
      assert.equal(equal(a, build(left, two)), true, name);
      assert.equal(equal([{ held: a }], [{ held: b }]), expected, `${name}, held`);
      const [held, against]: unknown[] = [a, b].map((object) => new Map([[1, object]]));
      const omit: UntypedMask = { other: true };
      assert.equal(equal(held, against, { omit }), expected, `${name}, under a mask`);
      same += Number(expected);
      other += Number(!expected);
    });
    fc.assert(law, { numRuns: 200 });
    assert.ok(same > 20 && other > 20, `${name}: ${same} pairs alike, ${other} not`);
  }
});

test('an object of any other native type is equal to itself only, and nothing in it is read but its tag', () => {
  for (const name of byIdentity.filter((each) => natives.has(each))) {
    const prototype = natives.get(name)!.prototype as object;
    const said = [prototype, Error.prototype, Object.prototype].flatMap((each) => Reflect.ownKeys(each));
    const refused = new Set([...said, 'cause', 'errors'].filter((key) => key !== Symbol.toStringTag));
    const untouched = (): object => {
      const object = Object.create(prototype) as object;
      for (const key of refused) {
        Object.defineProperty(object, key, {
          get: () => {
            throw new HostileError(`${name}: ${String(key)} was read`);
          },
        });
      }
      return object;
    };
    const [a, b] = [untouched(), untouched()];
    assert.equal(equal(a, a), true, name);
    assert.equal(equal(a, b), false, name);
  }
  assert.equal(equal(Promise.resolve(1), Promise.resolve(1)), false);
  assert.equal(equal(new Blob(['a']), new Blob(['a'])), false);
  const target = {};
  assert.equal(equal(new WeakRef(target), new WeakRef(target)), false);
});

/** Whether a getter of a type, read on its prototype, gives a promise: a rejected one that nobody would await. */
function givesPromise(prototype: object): boolean {
  return Object.values(Object.getOwnPropertyDescriptors(prototype)).some(({ get }) => {
    const given = outcome(() => get?.call(prototype) as boolean);
    return given instanceof Promise && given.catch(() => {}) instanceof Promise;
  });
}

const WELL_KNOWN = new Set(
  Object.values(Object.getOwnPropertyDescriptors(Symbol)).map(({ value }) => value as unknown),
);

/**
 * The names that an object of this prototype answers to, but for the symbols of an engine that writes the type in
 * JavaScript, Deno's `Headers` for one: its own methods read them.
 */
function namesFrom(prototype: object | null): ReadonlySet<PropertyKey> {
  const own = (each: PropertyKey): boolean => typeof each !== 'symbol' || WELL_KNOWN.has(each);
  return prototype === null
    ? new Set()
    : new Set([
        ...Reflect.ownKeys(prototype).filter(own),
        ...namesFrom(Object.getPrototypeOf(prototype) as object | null),
      ]);
}

/**
 * Whether `equal` is taken in by an object of `mine` that carries, under `name`, the answers of one of `theirs`, which
 * holds something else: it then finds the two alike, or tells it from another of `mine`, or refuses it.
 */
function isMisled(mine: () => object, theirs: () => object, name: PropertyKey): boolean {
  const other = theirs();
  const given: unknown = Reflect.get(other, name);
  const liar = mine();
  // A name that `other` does not answer to is one that another type has: it is only there.
  const value: unknown = typeof given === 'function' ? given.bind(other) : (given ?? 1);
  if (!Reflect.defineProperty(liar, name, { value })) {
    return false;
  }
  const sides = [
    [liar, other],
    [other, liar],
    [liar, mine()],
    [mine(), liar],
  ] as const;
  const answers = sides.map(([a, b]) => outcome(() => equal(a, b, { equality: 'SameValue' })));
  return !isDeepStrictEqual(answers, [false, false, true, true]);
}

test('a native object is read by the methods of its type, never by what it carries under their names', () => {
  // An error is what its fields say: they are its content, not a way to it.
  const read = contents.filter(([name]) => !/^(?:Object|Array|.*Error|DOMException)$/.test(name));
  const namesOf = (name: string): ReadonlySet<PropertyKey> => namesFrom(natives.get(name)!.prototype as object);
  const names = new Set(read.flatMap(([name]) => [...namesOf(name)]));
  assert.ok(names.size > 300, String(names.size));
  const misled = new Set<string>();
  for (const [name, type] of read) {
    const apart = drawnPair(type).filter(([one, two]) => !isDeepStrictEqual(one, two));
    // The names of every type on two objects, and on others those of their own.
    for (const [index, [one, two]] of fc.sample(apart, { seed: 1, numRuns: 12 }).entries()) {
      for (const each of index === 0 ? names : namesOf(name)) {
        if (
          isMisled(
            () => type.build(one, 0),
            () => type.build(two, 1),
            each,
          )
        ) {
          misled.add(`${name}: ${String(each)}`);
        }
      }
    }
  }
  // What a comparison reads at each element, or before the first: the header of the module says why.
  const views = read.map(([name]) => name).filter((name) => /Array$|^Buffer$/.test(name));
  const limits = [
    ...['Symbol(Symbol.iterator)', 'get', 'has', 'size'].map((each) => `Map: ${each}`),
    ...['Symbol(Symbol.iterator)', 'has', 'size'].map((each) => `Set: ${each}`),
    ...views.map((view) => `${view}: length`),
  ];
  assert.deepEqual([...misled].sort(), limits.sort());
  // What poses as an object of a type and carries all that one answers is refused, or by identity, but for these two.
  const taken = read.filter(([name, type]) => {
    const real = type.build(fc.sample(type.drawn, { seed: 1, numRuns: 1 })[0], 0);
    const posing = Object.create(Object.getPrototypeOf(real) as object) as object;
    for (const each of namesFrom(Object.getPrototypeOf(real) as object)) {
      const given: unknown = Reflect.get(real, each);
      Object.defineProperty(posing, each, { value: typeof given === 'function' ? given.bind(real) : given });
    }
    const answers = [outcome(() => equal(posing, real)), outcome(() => equal(real, posing))];
    if (name.startsWith('Temporal.')) {
      // The `equals` of the platform refuses what it is called on, and converts what it is given (ADR 0068).
      assert.ok(answers.includes('TypeError'), name);
      return false;
    }
    assert.equal(answers[0], answers[1], name);
    return answers[0] !== 'TypeError' && answers[0] !== false;
  });
  assert.deepEqual(
    taken.map(([name]) => name),
    ['Map', 'Set'],
  );
  // No assignment writes over an accessor, a length or a size: only Object.defineProperty hides one.
  for (const [object, key] of [
    [new Map(), 'size'],
    [new Set(), 'size'],
    [new Uint8Array(1), 'length'],
  ] as const) {
    assert.throws(() => Object.assign(object, { [key]: 0 }), TypeError);
  }
});

test('a Temporal object is read by the methods of its type too', () => {
  const pairs = [
    ['Instant', '2026-10-25T10:00Z', '2026-10-25T11:00Z'],
    ['PlainDate', '2026-10-25', '2026-10-26'],
    ['ZonedDateTime', '2026-10-25T10:00[UTC]', '2026-10-25T10:00[Asia/Tokyo]'],
    ['Duration', 'PT1H', 'PT60M'],
  ] as const;
  for (const [name, one, two] of pairs) {
    const [mine, theirs] = [one, two].map((text) => (): object => Temporal[name].from(text));
    const misled = [...namesFrom(Temporal[name].prototype)].filter((each) => isMisled(mine!, theirs!, each));
    assert.deepEqual(misled, [], name);
  }
});

/** The bytes a view gives, one by one, or the name of what the platform throws when it is asked for its length. */
function readOf(view: DataView): readonly number[] | string {
  try {
    return Array.from({ length: view.byteLength }, (_, index) => view.getUint8(index));
  } catch (error) {
    return (error as Error).name;
  }
}

/** What Node 22 gives of the buffers that change size, which its types do not say. */
type Changing = ArrayBuffer & { resize(size: number): void; grow(size: number): void };

test('two DataView compare by the bytes that the platform reads of them, and throw what it throws', () => {
  // A view from `start`, of `size` bytes or up to wherever its buffer ends, whose buffer then changes size, or goes.
  const drawn = fc.record({
    bytes: fc.array(fc.nat({ max: 1 }), { maxLength: 4 }),
    shared: fc.boolean(),
    start: fc.nat({ max: 4 }),
    size: fc.option(fc.nat({ max: 3 }), { nil: undefined }),
    after: fc.oneof(fc.nat({ max: 5 }), fc.constantFrom('kept', 'transferred')),
    carried: fc.option(fc.constantFrom('BYTES_PER_ELEMENT', 'length', 'byteLength'), { nil: undefined }),
  });
  const views = drawn.map(({ bytes, shared, start, size, after, carried }) => {
    const make = (shared ? SharedArrayBuffer : ArrayBuffer) as unknown as new (
      size: number,
      options: object,
    ) => Changing;
    const buffer = new make(bytes.length, { maxByteLength: 5 });
    new Uint8Array(buffer).set(bytes);
    const from = Math.min(start, bytes.length);
    const view = new DataView(buffer, from, size === undefined ? undefined : Math.min(size, bytes.length - from));
    if (typeof after === 'number') {
      if (shared) {
        buffer.grow(Math.max(after, bytes.length));
      } else {
        buffer.resize(after);
      }
    } else if (after === 'transferred' && !shared) {
      structuredClone(buffer, { transfer: [buffer] });
    }
    const held = readOf(view);
    return { held, view: carried === undefined ? view : Object.defineProperty(view, carried, { value: 0 }) };
  });
  const seen = { alike: 0, apart: 0, refused: 0 };
  fc.assert(
    fc.property(views, views, (a, b) => {
      const refused = [a.held, b.held].find((held) => typeof held === 'string');
      const expected = refused ?? isDeepStrictEqual(a.held, b.held);
      seen[expected === true ? 'alike' : expected === false ? 'apart' : 'refused'] += 1;
      const answers = [outcome(() => equal(a.view, b.view)), outcome(() => equal(b.view, a.view))];
      assert.deepEqual(answers, [expected, expected]);
    }),
    { numRuns: 2000 },
  );
  assert.ok(Math.min(seen.alike, seen.apart, seen.refused) > 100, JSON.stringify(seen));
});

test('an object only made from the prototype of a type is refused, but for the arrays and the errors', () => {
  const answers = contents.map(([name, { drawn, build }]) => {
    const prototype = natives.get(name)!.prototype as object;
    const [one, two] = [Object.create(prototype) as object, Object.create(prototype) as object];
    const real = build(fc.sample(drawn, { seed: 1, numRuns: 1 })[0], 0);
    return [name, [equal.bind(null, one, two), equal.bind(null, one, real), equal.bind(null, real, one)].map(outcome)];
  });
  const expected = contents.map(([name]) => [
    name,
    /^(?:Object|.*Error)$/.test(name)
      ? [true, false, false]
      : /Array$|^Buffer$/.test(name)
        ? [false, false, false]
        : ['TypeError', 'TypeError', 'TypeError'],
  ]);
  assert.deepEqual(answers, expected);
});

test('an object made from the prototype of an error is an error, which says what its fields say', () => {
  const made = (fields: object, prototype: object = Error.prototype): object =>
    Object.assign(Object.create(prototype) as object, fields);
  // As the libraries write that make theirs without a class.
  function Refusal(this: Error, message: string): void {
    this.message = message;
  }
  Refusal.prototype = Error.prototype;
  const Old = Refusal as unknown as new (message: string) => Error;
  assert.equal(equal(made({}), new Error()), true);
  assert.equal(equal(new Error(), made({})), true);
  assert.equal(equal(made({}), new Error('a')), false);
  assert.equal(equal(made({}, TypeError.prototype), made({})), false);
  assert.equal(equal(new Old('a'), new Old('a')), true);
  assert.equal(equal(new Old('a'), new Old('b')), false);
  // A message written as a field is one more field than those of an error made by its constructor.
  assert.equal(equal(new Old('a'), new Error('a')), false);
  assert.equal(equal(new Error('a'), new Old('a')), false);
});

/**
 * One of each kind of object there is: a few of every type, what poses as one, made of nothing or a true object of
 * another type, and an object of a class.
 */
function specimens(): readonly (readonly [string, object])[] {
  class Point {
    readonly x = 1;
  }
  class Failure extends Error {}
  const disguised = ['Array', 'Map', 'Date', 'RegExp', 'ArrayBuffer', 'DataView', 'Uint8Array', 'Float64Array'];
  return [
    ...contents.flatMap(([name, { drawn, build }]) =>
      fc
        .sample(drawn, { seed: 1, numRuns: 4 })
        .flatMap((data) => [build(data, 0), build(data, 1)])
        .map((object) => [name, object] as const),
    ),
    ...[...natives].map(([name, { prototype }]) => {
      const posing = Object.create(prototype as object) as object;
      return [`posing as ${name}`, posing] as const;
    }),
    ...disguised.flatMap((name) => {
      const { drawn, build } = NATIVE_DATA[name]!;
      return contents.map(([other]) => {
        const object = build(fc.sample(drawn, { seed: 2, numRuns: 1 })[0], 0);
        const posing = Object.setPrototypeOf(object, natives.get(other)!.prototype as object) as object;
        return [`${name} posing as ${other}`, posing] as const;
      });
    }),
    ...[...natives]
      .filter(([, { prototype }]) => !givesPromise(prototype as object))
      .map(([name, { prototype }]) => [`${name}.prototype`, prototype as object] as const),
    ...[new Point(), new Point(), new Failure('a'), new Failure('a')].map((one) => ['of a class', one] as const),
    ...[() => 1, new Proxy([1], {}), new Proxy({ a: 1 }, {})].map((one) => ['other', one] as const),
  ];
}

test('equal is an equivalence over the objects of every type, those that pose as one included', () => {
  const all = specimens();
  // The first specimen each one is equal to stands for its class; -1, one that `equal` refuses to read.
  const answers = all.map(([, a]) => all.map(([, b]) => outcome(() => equal(a, b))));
  // The prototypes of the web are records whose fields throw when they are read: of two that differ, one order may meet
  // such a field first, and the other a field that one of them lacks.
  const isRefused = (answer: unknown, ...names: readonly string[]): boolean =>
    names.every((name) => name.endsWith('.prototype')) && (answer === false || answer === 'TypeError');
  answers.forEach((row, index) => {
    const [name] = all[index]!;
    assert.equal(row[index], true, `${name} is itself`);
    row.forEach((answer, column) => {
      const [other] = all[column]!;
      const turned = answers[column]![index];
      if (!isRefused(answer, name, other) || !isRefused(turned, name, other)) {
        assert.equal(answer, turned, `${name} and ${other}`);
      }
      if (answer === true) {
        assert.deepEqual(row, answers[column], `${name} and ${other}, against a third`);
      }
    });
  });
});

/** Whether the copy of an error has its cause, or none as it has none. */
const keepsCause = (error: Error, copy: Error): boolean =>
  'cause' in error === 'cause' in copy && isDeepStrictEqual(error.cause, copy.cause);

test('a value equals its copy by structuredClone, of each native type that this clones', () => {
  const cloned = new Set<string>();
  for (const [name, { drawn, build }] of contents) {
    for (const data of fc.sample(drawn, { seed: 1, numRuns: 20 })) {
      const value = build(data, 1);
      let copy: object;
      try {
        copy = structuredClone(value);
      } catch (error) {
        assert.equal((error as Error).name, 'DataCloneError');
        break;
      }
      // What it does not keep: the fields of an error, its cause on some engines, which drop it or hold its text
      // instead, and the type of some objects, a Buffer or an AggregateError for one, which the copy then lacks.
      const isLessened =
        value instanceof Error && (Object.keys(value).length > 0 || !keepsCause(value, copy as typeof value));
      if (!isLessened && Object.getPrototypeOf(copy) === Object.getPrototypeOf(value)) {
        assert.equal(equal(value, copy), true, name);
        cloned.add(name);
      }
    }
  }
  for (const name of ['RegExp', 'Number', 'BigInt', 'ArrayBuffer', 'SharedArrayBuffer', 'DataView', 'TypeError']) {
    assert.ok(cloned.has(name), name);
  }
});

test('wrapper objects compare as the primitives they hold, and differ from them', () => {
  const zeros = [Object(0), Object(-0)] as const;
  assert.equal(equal(...zeros), true);
  assert.equal(equal(...zeros, { equality: 'SameValue' }), false);
  for (const primitive of [1, 'a', false, 1n, Symbol.iterator]) {
    assert.equal(equal(Object(primitive), primitive), false);
    assert.equal(equal(primitive, Object(primitive)), false);
  }
});

test('two errors compare by what they say and carry, at any depth', () => {
  const failed = (code: number): Error =>
    new Error('save', { cause: new AggregateError([new TypeError('one', { cause: { code } })], 'all') });
  assert.equal(equal(failed(1), failed(1)), true);
  assert.equal(equal(failed(1), failed(2)), false);
  // An absent cause and one that is undefined read alike.
  assert.equal(equal(new Error('a', { cause: undefined }), new Error('a')), true);
  const key = Symbol('key');
  const [a, b] = [1, 2].map((value) => Object.assign(new Error('a'), { [key]: value }));
  assert.equal(equal(a, b), true);
  assert.equal(equal(a, b, { symbols: true }), false);

  const looped = (message: string): Error => {
    const error = new Error(message);
    error.cause = { by: error };
    return error;
  };
  assert.equal(equal(looped('a'), looped('a')), true);
  assert.equal(equal(looped('a'), looped('b')), false);
  const chain = (last: string): Error => {
    let error = new Error(last);
    for (let depth = 1; depth < DEEP; depth += 1) {
      error = new Error('a', { cause: error });
    }
    return error;
  };
  const deep = chain('a');
  assert.equal(equal(deep, chain('a')), true);
  assert.equal(equal(deep, chain('b')), false);
});

test('a comparison changes nothing: a search goes on from where it was, headers are still there', () => {
  const [search, headers] = [/a/g, new Headers({ a: '1' })];
  search.lastIndex = 3;
  assert.equal(equal([search, headers], [/a/g, new Headers({ a: '1' })]), true);
  assert.equal(search.lastIndex, 3);
  assert.deepEqual([...headers], [['a', '1']]);
});

test('a buffer whose bytes were transferred holds none, nor does an array over it; a DataView of it is refused', () => {
  const buffer = new ArrayBuffer(2);
  const [elements, view] = [new Uint8Array(buffer), new DataView(buffer)];
  structuredClone(buffer, { transfer: [buffer] });
  assert.equal(equal(buffer, new ArrayBuffer(0)), true);
  assert.equal(equal(buffer, new ArrayBuffer(1)), false);
  assert.equal(equal(elements, new Uint8Array()), true);
  assert.equal(equal(elements, new Uint8Array(1)), false);
  // A DataView tells nothing of it: the platform throws, as it does past the end of a buffer made shorter.
  assert.throws(() => view.byteLength, TypeError);
  assert.throws(() => equal(view, new DataView(new ArrayBuffer(0))), TypeError);
  assert.equal(equal(view, view), true);
});

test('what an object throws when it is read comes out unchanged', () => {
  const thrown = new HostileError('read');
  const refuses = {
    get: (): never => {
      throw thrown;
    },
  };
  for (const [object, key] of [
    [new Error('a'), 'message'],
    [new Error('a'), 'cause'],
    [new Map(), 'size'],
    [new Set(), 'size'],
  ] as const) {
    const other = structuredClone(object) as object;
    Object.defineProperty(object, key, refuses);
    assert.throws(() => equal(object, other), thrown);
    assert.throws(() => equal(other, object), thrown);
  }
});

test('a type is told by its prototype, never by its tag or its name', () => {
  class URL {
    readonly href = 'https://a.test/';
    toString(): string {
      return this.href;
    }
  }
  assert.equal(equal(new URL(), new URL()), false);
  const tagged = (tag: string): object => Object.create({ [Symbol.toStringTag]: tag }) as object;
  for (const tag of ['RegExp', 'URL', 'Error', 'ArrayBuffer', 'Number']) {
    const [a, b] = [tagged(tag), tagged(tag)];
    assert.equal(equal(a, b), false);
    assert.equal(equal(Object.create(Object.getPrototypeOf(a) as object), a), false);
  }
  // An array that says it is something else is still an array.
  const list = Object.assign([1], { [Symbol.toStringTag]: 'URL' });
  assert.equal(equal(list, [1]), true);
  // A view of a class that gives itself the names of a typed array, or its fields, is a view of that class.
  class Elements extends DataView<ArrayBuffer> {
    get BYTES_PER_ELEMENT(): number {
      return 1;
    }
  }
  class Sized extends DataView<ArrayBuffer> {
    readonly BYTES_PER_ELEMENT = 1;
    readonly length = 1;
  }
  for (const View of [Elements, Sized]) {
    assert.equal(equal(new View(new ArrayBuffer(1)), new View(new ArrayBuffer(1))), false);
  }
  const views = runInContext('() => [new Uint8Array(2), new DataView(new ArrayBuffer(2))]', createContext()) as () => [
    object,
    object,
  ];
  const [one, two] = [views(), views()];
  assert.equal(equal(one[0], two[0]), true, 'typed arrays of one other realm');
  assert.equal(equal(one[1], two[1]), false, 'views of one other realm');
  const elsewhere = runInContext('({ search: /a/, failure: new Error("a") })', createContext()) as object;
  for (const [key, here] of Object.entries({ search: /a/, failure: new Error('a') })) {
    const there = (elsewhere as Record<string, unknown>)[key];
    assert.equal(equal(there, here), false, `${key} of another realm`);
    assert.equal(equal(here, there), false, `${key} of another realm`);
  }
});

test('a runtime that lacks a type of the web compares the others', () => {
  const web = ['SharedArrayBuffer', 'URL', 'URLSearchParams', 'Headers', 'FormData', 'DOMException'];
  for (const name of web) {
    const given = Object.getOwnPropertyDescriptor(globalThis, name)!;
    assert.ok(Reflect.deleteProperty(globalThis, name));
    try {
      assert.equal(equal(new TypeError('a'), new TypeError('a')), true, name);
      assert.equal(equal(new WeakMap(), new WeakMap()), false, name);
    } finally {
      Object.defineProperty(globalThis, name, given);
    }
  }
});
