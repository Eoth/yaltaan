// What `equal` does of every native type: a table of the constructors the runtime gives, each compared by its content
// or by identity, with the reason; one that is missing turns the first test red. A type compared by content is judged
// on what was drawn to build two objects of it (`NATIVE_DATA` in @yaltaan/testing), so on nothing `equal` reads.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { createContext, runInContext } from 'node:vm';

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

/** One of each kind of object there is: a few of every type, what poses as one, and an object of a class. */
function specimens(): readonly (readonly [string, object])[] {
  class Point {
    readonly x = 1;
  }
  class Failure extends Error {}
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

const lacksCause = (error: object, copy: object): boolean => 'cause' in error && !('cause' in copy);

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
      // What it does not keep: the fields of an error, its cause on some engines, and the type of some objects, a
      // Buffer or an AggregateError for one, which the copy then does not have.
      const isLessened = value instanceof Error && (Object.keys(value).length > 0 || lacksCause(value, copy));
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

test('a buffer whose bytes were transferred holds none, and neither does a view of it', () => {
  const buffer = new ArrayBuffer(2);
  const views = [new DataView(buffer), new DataView(buffer, 1), new Uint8Array(buffer)];
  structuredClone(buffer, { transfer: [buffer] });
  assert.equal(equal(buffer, new ArrayBuffer(0)), true);
  assert.equal(equal(buffer, new ArrayBuffer(1)), false);
  for (const view of views.slice(0, 2)) {
    assert.equal(equal(view, new DataView(new ArrayBuffer(4), 4)), true);
    assert.equal(equal(new DataView(new ArrayBuffer(1)), view), false);
  }
  assert.equal(equal(views[2], new Uint8Array()), true);
  // A view past the end of a buffer made shorter: the platform refuses to tell its place.
  const shrunk = new (ArrayBuffer as unknown as new (length: number, options: object) => ArrayBuffer)(4, {
    maxByteLength: 4,
  });
  const past = new DataView(shrunk, 2, 2);
  (shrunk as unknown as { resize: (length: number) => void }).resize(1);
  assert.throws(() => equal(past, new DataView(new ArrayBuffer(2))), TypeError);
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
    [/a/, 'flags'],
    [Object(1), 'valueOf'],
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
