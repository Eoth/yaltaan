import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { assertType, declareAdversarial, fc, HostileError, isStackOverflow, type Equal } from '@yaltaan/testing';
import { build } from 'esbuild-wasm';

import { equal } from '../equal/index.ts';
import type { Path } from '../path/index.ts';
import {
  defaults,
  get,
  has,
  mapKeys,
  mapValues,
  merge,
  omit,
  pick,
  redact,
  remove,
  set,
  update,
  type Mask,
  type Omitted,
  type Picked,
  type Redacted,
  type UntypedMask,
} from './index.ts';

const SUBPATH = '@yaltaan/core/object';

interface User {
  readonly id: number;
  readonly name: string;
  readonly password: string;
  readonly email?: string;
  readonly address: { readonly city: string; readonly geo: readonly [number, number] | null };
  readonly lines: readonly { readonly sku: string; readonly price: number }[];
  readonly since: Date;
}

const ada: User = {
  id: 1,
  name: 'Ada',
  password: 's3cret',
  address: { city: 'Paris', geo: [48.8, 2.3] },
  lines: [
    { sku: 'a', price: 3 },
    { sku: 'b', price: 5 },
  ],
  since: new Date(0),
};

test('pick keeps the fields a mask names, walking into nested records and into each element of an array', () => {
  assert.deepEqual(pick(ada, { name: true, address: { city: true }, lines: { sku: true } }), {
    name: 'Ada',
    address: { city: 'Paris' },
    lines: [{ sku: 'a' }, { sku: 'b' }],
  });
  // A field the value lacks stays absent; the order is the mask's.
  assert.deepEqual(Object.keys(pick(ada, { since: true, email: true, id: true })), ['since', 'id']);
  assert.equal(pick(ada, { since: true }).since, ada.since);
});

test('omit drops the fields a mask names true, keeps the order of the value, and walks where the mask nests', () => {
  const result = omit(ada, { password: true, address: { geo: true }, lines: { price: true } });
  assert.deepEqual(result, {
    id: 1,
    name: 'Ada',
    address: { city: 'Paris' },
    lines: [{ sku: 'a' }, { sku: 'b' }],
    since: ada.since,
  });
  assert.deepEqual(Object.keys(result), ['id', 'name', 'address', 'lines', 'since']);
  assert.deepEqual(omit(ada, {}), ada);
});

test('redact replaces the fields a mask names true, and leaves absent fields absent', () => {
  assert.deepEqual(redact(ada, { password: true, email: true, lines: { price: true } }), {
    ...ada,
    password: '***',
    lines: [
      { sku: 'a', price: '***' },
      { sku: 'b', price: '***' },
    ],
  });
  assert.deepEqual(redact({ token: 'abc' }, { token: true }, { replacement: null }), { token: null });
  assert.deepEqual(redact({ token: 'abc' }, { token: true }, { replacement: undefined }), { token: undefined });
});

test('what a mask does not walk into is shared, and taken whole', () => {
  const result = omit(ada, { password: true });
  assert.equal(result.address, ada.address);
  assert.equal(result.lines, ada.lines);
  const map = new Map([['k', { a: 1 }]]);
  class Point {
    x = 1;
    y = 2;
  }
  const point = new Point();
  const value = { map, point, at: new Date(0), list: Object.assign(new (class extends Array<number> {})(), [1]) };
  const masked = { map: { a: true }, point: { x: true }, at: {}, list: { length: true } } as const;
  assert.deepEqual(omit(value as unknown, masked), value);
  const picked = pick(value as unknown, masked) as typeof value;
  assert.equal(picked.map, map);
  assert.equal(picked.point, point);
  assert.equal(picked.list, value.list);
  assert.equal(omit(5 as unknown, { a: true }), 5);
});

test('arrays keep their holes and their length; records keep a null prototype', () => {
  const sparse = [{ a: 1, b: 2 }, , { a: 3, b: 4 }];
  const result = omit(sparse, { b: true });
  assert.equal(result.length, 3);
  assert.equal(1 in result, false);
  assert.deepEqual(result[2], { a: 3 });
  const dictionary = Object.assign(Object.create(null) as Record<string, number>, { a: 1, b: 2 });
  assert.equal(Object.getPrototypeOf(omit(dictionary, { b: true })), null);
  assert.equal(Object.getPrototypeOf(pick(dictionary, { a: true })), null);
  assert.equal(Object.getPrototypeOf(omit({ a: 1 }, {})), Object.prototype);
});

test('a "__proto__" key stays a key of the copy, and a mask never answers through Object.prototype', () => {
  const parsed = JSON.parse('{ "__proto__": { "isAdmin": true }, "constructor": 1, "toString": 2 }') as Record<
    string,
    unknown
  >;
  for (const copy of [omit(parsed, {}), pick(parsed, { ['__proto__']: true, constructor: true, toString: true })]) {
    assert.equal(Object.getPrototypeOf(copy), Object.prototype);
    assert.deepEqual(Object.keys(copy), ['__proto__', 'constructor', 'toString']);
    assert.equal((copy as { isAdmin?: unknown }).isAdmin, undefined);
  }
  assert.deepEqual(Object.keys(redact(parsed, { ['__proto__']: true })), ['__proto__', 'constructor', 'toString']);
  assert.equal(Object.prototype.hasOwnProperty.call(Object.prototype, 'isAdmin'), false);
  // An empty mask names neither "constructor" nor "toString", which it inherits.
  assert.deepEqual(pick({ constructor: 1, toString: 2 } as unknown, {}), {});
});

test('a getter is read once, only when its field is kept, and what it throws is propagated', () => {
  let reads = 0;
  const value = {
    get kept() {
      reads += 1;
      return 1;
    },
    get dropped(): number {
      throw new HostileError('dropped is read');
    },
  };
  assert.deepEqual(omit(value, { dropped: true }), { kept: 1 });
  assert.deepEqual(pick(value, { kept: true }), { kept: 1 });
  assert.deepEqual(redact(value, { dropped: true }), { kept: 1, dropped: '***' });
  assert.equal(reads, 3);
  assert.throws(() => omit(value, {}), HostileError);
  assert.throws(() => pick(value, { dropped: true }), HostileError);
});

test('symbol keys count only when asked, in the value and in the mask', () => {
  const secret = Symbol('secret');
  const value = { a: 1, [secret]: 2 };
  assert.deepEqual(Reflect.ownKeys(omit(value, {})), ['a']);
  assert.deepEqual(Reflect.ownKeys(omit(value, {}, { symbols: true })), ['a', secret]);
  assert.deepEqual(Reflect.ownKeys(omit(value, { [secret]: true }, { symbols: true })), ['a']);
  assert.deepEqual(Reflect.ownKeys(pick(value, { [secret]: true })), []);
  assert.deepEqual(Reflect.ownKeys(pick(value, { [secret]: true }, { symbols: true })), [secret]);
  assert.equal(redact(value, { [secret]: true }, { symbols: true })[secret], '***');
  // As a string key does, a symbol counts only when it is enumerable.
  const hidden = Object.defineProperty({ a: 1 }, secret, { value: 2, enumerable: false });
  assert.deepEqual(Reflect.ownKeys(omit(hidden, {}, { symbols: true })), ['a']);
});

test('a mask that refers to itself walks a tree to any depth, and ends with the stack on a cyclic value', () => {
  interface Node {
    readonly id: number;
    readonly label: string;
    readonly children: readonly Node[];
  }
  const tree: Node = { id: 1, label: 'root', children: [{ id: 2, label: 'leaf', children: [] }] };
  const mask: { id: true; children?: unknown } = { id: true };
  mask.children = mask;
  assert.deepEqual(omit(tree, mask as UntypedMask), { label: 'root', children: [{ label: 'leaf', children: [] }] });
  const cyclic: Record<string, unknown> = { id: 1 };
  cyclic['children'] = [cyclic];
  assert.throws(() => omit(cyclic, mask as UntypedMask), isStackOverflow);
});

test('a mask entry that holds undefined names no field', () => {
  const value = { a: { b: 1 }, c: 2 };
  const mask = { a: undefined, c: true } as never;
  assert.deepEqual(pick(value, mask), { c: 2 });
  assert.deepEqual(omit(value, mask), { a: { b: 1 } });
  assert.deepEqual(redact(value, mask), { a: { b: 1 }, c: '***' });
});

test('a mask that is not one, or an option of the wrong type, is a TypeError', () => {
  for (const mask of [null, undefined, 1, 'a', [], new Map(), true]) {
    assert.throws(() => omit({ a: 1 }, mask as never), TypeError, String(mask));
    assert.throws(() => pick({ a: 1 }, mask as never), TypeError, String(mask));
  }
  for (const entry of [false, 1, 'yes', null, ['a']]) {
    assert.throws(() => pick({ a: { b: 1 } }, { a: entry } as never), TypeError, String(entry));
    assert.throws(() => omit({ a: { b: 1 } }, { a: entry } as never), TypeError, String(entry));
  }
  // omit reads only the entries of the keys the value has.
  assert.deepEqual(omit({ a: 1 }, { b: false } as never), { a: 1 });
  assert.throws(() => omit({}, {}, { symbols: 'yes' as never }), TypeError);
});

test('a refusal names the argument, the option or the mask entry it refuses, in every function of the module', () => {
  const symbols = 'yes' as never;
  const path = 'a' as unknown as Path;
  const keyOf = 1 as never;
  const createMissing = 'array' as never;
  const same = (value: unknown): unknown => value;
  const refusals: readonly (readonly [message: string, ...calls: (() => unknown)[]])[] = [
    ['mask: not a plain object', () => pick({}, 1 as never), () => omit({}, 1 as never), () => redact({}, 1 as never)],
    [
      'a: not a plain object',
      () => pick({ a: 1 }, { a: 1 } as never),
      () => omit({ a: 1 }, { a: 1 } as never),
      () => redact({ a: 1 }, { a: 1 } as never),
    ],
    [
      'symbols: yes',
      () => pick({}, {}, { symbols }),
      () => omit({}, {}, { symbols }),
      () => redact({}, {}, { symbols }),
      () => merge({}, {}, { arrays: 'replace', symbols }),
      () => defaults({}, {}, { symbols }),
      () => mapValues({}, same, { symbols }),
      () => mapKeys({}, String, { symbols }),
    ],
    ['record: not a plain object', () => mapValues([], same), () => mapKeys([], String)],
    ['not a property key: true', () => mapKeys({ a: 1 }, () => true as never)],
    ['arrays: append', () => merge({}, {}, { arrays: 'append' as never })],
    ['arrays: undefined', () => merge({}, {}, {} as never), () => merge({}, {}, undefined as never)],
    [
      'not a path: a',
      () => get({}, path),
      () => has({}, path),
      () => set({}, path, 1),
      () => update({}, path, same),
      () => remove({}, path),
    ],
    [
      'keyOf: 1',
      () => get({}, [], { keyOf }),
      () => has({}, [], { keyOf }),
      () => set({}, [], 1, { keyOf }),
      () => update({} as unknown, [], same, { keyOf }),
      () => remove({}, [], { keyOf }),
    ],
    [
      'createMissing: array',
      () => set({}, [], 1, { createMissing }),
      () => update({} as unknown, [], same, { createMissing }),
    ],
  ];
  for (const [message, ...calls] of refusals) {
    for (const call of calls) {
      assert.throws(call, { name: 'TypeError', message }, String(call));
    }
  }
});

test('a key that Object.prototype holds is written as any other, hardened or not, module or script', async () => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('./index.ts', import.meta.url))],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'object',
    // Without the settings of this repository, by which esbuild writes "use strict" before a script.
    tsconfigRaw: {},
  });
  assert.doesNotMatch(outputFiles[0]!.text, /use strict/);
  const module = "import * as object from './index.ts';";
  const hardenings = [
    '',
    'Object.freeze(Object.prototype);',
    "Object.defineProperty(Object.prototype, 'toString', { writable: false });",
  ];
  const copies = `
    const { defaults, mapKeys, mapValues, merge, omit, pick, redact, set, update } = object;
    const input = JSON.parse('{ "toString": 1, "__proto__": 2, "a": 3 }');
    const same = (value) => value;
    console.log(JSON.stringify([
      omit(input, {}), pick(input, { toString: true, ['__proto__']: true, a: true }), mapValues(input, same),
      mapKeys(input, same), merge(input, { a: 3 }, { arrays: 'replace' }), defaults({ a: 3 }, input),
      redact(input, {}), set(input, ['a'], 3).value, update({ ...input }, ['toString'], () => 1).value,
    ]));
  `;
  for (const hardening of hardenings) {
    for (const [type, code] of [
      ['module', module],
      ['commonjs', outputFiles[0]!.text],
    ] as const) {
      const run = spawnSync(process.execPath, [`--input-type=${type}`, '--no-warnings', '-'], {
        cwd: fileURLToPath(new URL('.', import.meta.url)),
        encoding: 'utf8',
        input: `${code}\n${hardening}\n${copies}`,
      });
      assert.equal(run.status, 0, run.stderr);
      const written = JSON.parse(run.stdout) as Record<string, unknown>[];
      assert.equal(written.length, 9);
      for (const copy of written) {
        const fields = [
          ['__proto__', 2],
          ['a', 3],
          ['toString', 1],
        ];
        assert.deepEqual(Object.entries(copy).toSorted(), fields, `${type}: ${hardening}`);
      }
    }
  }
});

test('an array is copied by its elements, whatever fields and methods it carries of its own', () => {
  const array = Object.assign([{ id: 1, name: 'Ada' }], { forEach() {}, map() {}, length2: 1 });
  assert.deepEqual(omit(array, { name: true }), [{ id: 1 }]);
  assert.deepEqual(pick(array, { id: true }), [{ id: 1 }]);
  assert.deepEqual(redact(array, { name: true }), [{ id: 1, name: '***' }]);
  assert.deepEqual(merge({ list: array }, { list: array }, { arrays: 'concat' }).list, [...array, ...array]);
});

test('a "__proto__" field is copied as any other one: writable, enumerable and configurable', () => {
  const own = JSON.parse('{ "__proto__": 1, "a": 2 }') as Record<string, unknown>;
  const named = { ['__proto__']: true, a: true } as const;
  for (const copy of [
    pick(own, named),
    omit(own, {}),
    redact(own, named, { replacement: 1 }),
    merge(own, {}, { arrays: 'replace' }),
    merge({}, own, { arrays: 'replace' }),
    defaults(own, {}),
    defaults({}, own),
    mapValues(own, () => 1),
    mapKeys(own, (key) => key),
    ...[set(own, ['a'], 3), update(own, ['a'], () => 3), remove(own, ['a'])].map((written) => {
      assert.ok(written.ok);
      return written.value;
    }),
  ]) {
    assert.deepEqual(Object.getOwnPropertyDescriptor(copy, '__proto__'), {
      value: 1,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }
});

test('an array is asked for no index past its end', () => {
  const asked: PropertyKey[] = [];
  const watched: unknown = new Proxy([1, , 3], {
    get: (list, key) => (asked.push(key), Reflect.get(list, key) as unknown),
    has: (list, key) => (asked.push(key), Reflect.has(list, key)),
    getOwnPropertyDescriptor: (list, key) => (asked.push(key), Reflect.getOwnPropertyDescriptor(list, key)),
  });
  const keyOf = (element: unknown): unknown => element;
  for (const [call, expected] of [
    [() => pick(watched, {}), [1, , 3]],
    [() => omit(watched, {}), [1, , 3]],
    [() => redact(watched, {}), [1, , 3]],
    [() => merge(watched, [4], { arrays: 'concat' }), [1, , 3, 4]],
    [() => merge([4], watched, { arrays: 'concat' }), [4, 1, , 3]],
    [() => set(watched, [0], 2), { ok: true, value: [2, , 3] }],
    [() => set(watched, [3], 4), { ok: true, value: [1, , 3, 4] }],
    [() => remove(watched, [0]), { ok: true, value: [, 3] }],
    [() => has(watched, [3]), false],
    [() => has(watched, [{ key: 4 }], { keyOf }), false],
  ] as const) {
    asked.length = 0;
    assert.deepEqual(call(), expected, String(call));
    const past = asked.filter((key) => typeof key === 'string' && Number(key) >= 3);
    assert.deepEqual(past, [], String(call));
  }
});

test('the types: a mask names only fields of the value, at every depth, and the result has the fields it keeps', () => {
  assertType<
    Equal<
      Picked<User, { readonly name: true; readonly lines: { readonly sku: true } }>,
      {
        readonly name: string;
        readonly lines: readonly { readonly sku: string }[];
      }
    >
  >();
  assertType<
    Equal<
      Omitted<User, { readonly password: true; readonly address: { readonly geo: true } }>,
      {
        readonly id: number;
        readonly name: string;
        readonly email?: string;
        readonly address: { readonly city: string };
        readonly lines: readonly { readonly sku: string; readonly price: number }[];
        readonly since: Date;
      }
    >
  >();
  assertType<
    Equal<
      Redacted<{ readonly token: string; readonly n: number }, { readonly token: true }, null>,
      {
        readonly token: null;
        readonly n: number;
      }
    >
  >();
  const picked = pick(ada, { email: true, address: { city: true } });
  assertType<Equal<typeof picked, { readonly email?: string; readonly address: { readonly city: string } }>>();
  const redacted = redact(ada, { password: true });
  assertType<Equal<(typeof redacted)['password'], '***'>>();
  assertType<Equal<Mask<unknown>, UntypedMask>>();
  assertType<Equal<Mask<Date>, never>>();
  // Checked by the compiler only: each call is wrong, and is never made.
  const wrong = (): void => {
    // @ts-expect-error a field the value does not have
    pick(ada, { nam: true });
    // @ts-expect-error a misspelt field beside a correct one
    omit(ada, { name: true, passwrd: true });
    // @ts-expect-error a misspelt field of a nested record
    omit(ada, { address: { cty: true } });
    // @ts-expect-error a misspelt field of the elements of an array
    pick(ada, { lines: { skus: true } });
    // @ts-expect-error a date is named whole, never walked into
    pick(ada, { since: { getTime: true } });
    // @ts-expect-error an entry is true or a mask, never false
    omit(ada, { password: false });
  };
  assert.equal(typeof wrong, 'function');
  // Any key goes on a value of unknown type.
  omit(JSON.parse('{}') as unknown, { anything: { nested: true } });
});

const keyNames = fc.constantFrom('a', 'b', 'c', '__proto__', 'constructor', 'prototype', 'toString', '0');
const data: fc.Arbitrary<unknown> = fc.letrec((tie) => ({
  value: fc.oneof(
    { depthSize: 'small' },
    fc.oneof(fc.integer(), fc.string(), fc.constant(null), fc.constant(undefined)),
    fc.array(tie('value'), { maxLength: 3 }),
    fc.dictionary(keyNames, tie('value'), { maxKeys: 4 }),
  ),
})).value;
const masks = fc.letrec((tie) => ({
  mask: fc.dictionary(keyNames, fc.oneof({ depthSize: 'small' }, fc.constant(true as const), tie('mask')), {
    maxKeys: 3,
  }),
})).mask as fc.Arbitrary<UntypedMask>;

// fast-check builds dictionaries with defineProperty, so "__proto__" is an own key of the data and of the masks.
test('properties: pick, omit and redact are idempotent, and equal under a mask equals equal of the selections', () => {
  fc.assert(
    fc.property(data, data, masks, (x, y, mask) => {
      const omitted = omit(x, mask);
      assert.ok(equal(omit(omitted, mask), omitted), 'omit twice');
      const picked = pick(x, mask);
      assert.ok(equal(pick(picked, mask), picked), 'pick twice');
      const redacted = redact(x, mask);
      assert.ok(equal(redact(redacted, mask), redacted), 'redact twice');
      assert.ok(equal(omit(redacted, mask), omitted), 'redact then omit');
      assert.equal(equal(x, y, { omit: mask }), equal(omit(x, mask), omit(y, mask)), 'equal with omit');
      assert.equal(equal(x, y, { pick: mask }), equal(pick(x, mask), pick(y, mask)), 'equal with pick');
      assert.ok(equal(x, x, { pick: mask }) && equal(x, x, { omit: mask }), 'reflexive');
    }),
    { numRuns: 1000 },
  );
});

test('fuzz: no key, in the value or in the mask, reaches a prototype', () => {
  const before = Object.getOwnPropertyNames(Object.prototype).sort();
  fc.assert(
    fc.property(data, masks, (x, mask) => {
      for (const result of [omit(x, mask), pick(x, mask), redact(x, mask)]) {
        const seen: unknown[] = [result];
        for (let node = seen.pop(); node !== undefined; node = seen.pop()) {
          if (typeof node === 'object' && node !== null) {
            const prototype: unknown = Object.getPrototypeOf(node);
            assert.ok(prototype === null || prototype === Object.prototype || prototype === Array.prototype);
            seen.push(...Object.values(node));
          }
        }
      }
    }),
    { numRuns: 1000 },
  );
  assert.deepEqual(Object.getOwnPropertyNames(Object.prototype).sort(), before);
  assert.equal(({} as Record<string, unknown>)['a'], undefined);
});

// What any function of the module must do with any value: return a value whose own keys are those of a copy taken
// key by key, or throw what a hostile object or a getter throws.
function selectsSafely(value: unknown): void {
  for (const call of [
    () => omit(value, { a: true }),
    () => pick(value, { a: true, b: { c: true } }),
    () => redact(value, { a: true }, { symbols: true }),
  ]) {
    try {
      const result = call();
      if (typeof value !== 'object' || value === null) {
        assert.ok(Object.is(result, value));
      }
    } catch (error) {
      assert.ok(error instanceof HostileError || error instanceof TypeError || isStackOverflow(error), String(error));
    }
  }
}

for (const name of ['pick', 'omit', 'redact']) {
  declareAdversarial(SUBPATH, name, {
    boundary: selectsSafely,
    structures: selectsSafely,
    hostile: selectsSafely,
    unicode: (text) => {
      // Keys are compared by code units, never normalized.
      assert.deepEqual(omit({ [text]: 1, [`${text}x`]: 2 }, { [text]: true }), { [`${text}x`]: 2 });
      assert.deepEqual(
        pick({ [text]: 1 }, { [text.normalize('NFD')]: true }),
        text === text.normalize('NFD') ? { [text]: 1 } : {},
      );
      assert.deepEqual(redact({ [text]: text }, { [text]: true }), { [text]: '***' });
    },
    callbacks: { na: `${name} takes no callback` },
    async: { na: `${name} is synchronous and takes no signal` },
  });
}

test('merge reads its options wherever they are held, as the functions beside it do', () => {
  class Settings {
    readonly arrays = 'concat';
  }
  assert.deepEqual(merge([1], [2], new Settings()), [1, 2]);
});

test('types: a value of a type that refers to itself, as JSON does, through objects and through arrays', () => {
  type Json = string | number | null | readonly Json[] | { readonly [key: string]: Json };
  interface Folder {
    readonly name: string;
    readonly secret: string;
    readonly folders: readonly Folder[];
  }
  type Nested = { readonly id: number } | readonly Nested[];
  const sent = { user: { name: 'Ada', password: 'x' }, tries: [[{ password: 'y' }]] } as Json;
  const logged: Json = redact(sent, { user: { password: true }, tries: { password: true } });
  assert.deepEqual(logged, { user: { name: 'Ada', password: '***' }, tries: [[{ password: '***' }]] });
  const [some, others]: Json[] = [pick(sent, { user: { name: true } }), omit(sent, { tries: true })];
  assert.deepEqual([some, others], [{ user: { name: 'Ada' } }, { user: { name: 'Ada', password: 'x' } }]);

  const folder: Folder = { name: 'a', secret: 's', folders: [{ name: 'b', secret: 't', folders: [] }] };
  const names = pick(folder, { name: true, folders: { name: true } });
  assertType<Equal<(typeof names)['folders'][number], { readonly name: string }>>();
  const nested: Nested = [[{ id: 1 }], { id: 2 }];
  assert.deepEqual(pick(nested as Nested, { id: true }), nested);

  // Rows just read from JSON are of any shape: any key goes, as on one of them.
  assert.deepEqual(omit([{ a: 1, b: 2 }] as unknown[], { a: true }), [{ b: 2 }]);

  // A dictionary stays one, and the places of a tuple stay where they are.
  const counts: Record<string, number> = omit({ a: 1, b: 2 } as Record<string, number>, { a: true });
  const row: readonly [string, ...Folder[]] = ['x', folder];
  const kept: readonly [string, ...{ readonly name: string }[]] = pick(row, { name: true });
  assert.deepEqual([counts, kept], [{ b: 2 }, ['x', { name: 'a' }]]);
  // Checked by the compiler only.
  const wrong = (): void => {
    // @ts-expect-error a misspelt field, below an array
    omit(folder, { folders: { folders: { secrett: true } } });
    // @ts-expect-error a misspelt field of elements that are arrays too
    pick(nested as Nested, { idd: true });
  };
  assert.equal(typeof wrong, 'function');
});
