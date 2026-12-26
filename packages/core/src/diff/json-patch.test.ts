// JSON Patch (RFC 6902) both ways. The judges are its conformance tests (tests/json-patch/), and a model written from
// the text of the RFC that changes a deep copy of the document in place.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { assertCovers, CallbackError, declareAdversarial, fc, HostileError } from '@yaltaan/testing';

import { equal } from '../equal/index.ts';
import {
  apply,
  diff,
  fromJsonPatch,
  toJsonPatch,
  type JsonPatchIssue,
  type JsonPatchOperation,
  type Operation,
} from './index.ts';

const BY_KEY = { keyOf: (element: unknown) => (element as { readonly id?: unknown }).id };

type Holder = Record<string, unknown> | unknown[];
type Document = readonly JsonPatchOperation[];

const isObject = (value: unknown): value is Holder => typeof value === 'object' && value !== null;
const copyOf = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

function applied(patch: readonly Operation[], value: unknown, options = {}): unknown {
  const result = apply(patch, value, options);
  assert.ok(result.ok, result.ok ? '' : result.error.code);
  return result.value;
}

/** What a JSON Patch makes of a value through ours, or the issue; the value is left as it was. */
function through(document: unknown, value: unknown): { value: unknown } | { issue: JsonPatchIssue } {
  const before = copyOf(value);
  const read = fromJsonPatch(document, value);
  const result = read.ok ? { value: applied(read.value, value) } : { issue: read.error };
  assert.deepEqual(value, before);
  return result;
}

interface Conformance {
  readonly comment?: string;
  readonly doc: unknown;
  readonly patch: unknown;
  readonly expected?: unknown;
  readonly error?: string;
}

test('the conformance tests of JSON Patch, those disabled as well', () => {
  const counts = { done: 0, refused: 0 };
  // Refused by whoever reads the text: an object has two members of the same name, and JSON.parse keeps the last.
  const twice = 'duplicate ops';
  for (const file of ['tests.json', 'spec_tests.json']) {
    const url = new URL(`../../../../tests/json-patch/${file}`, import.meta.url);
    for (const { comment, doc, patch, expected, error } of JSON.parse(readFileSync(url, 'utf8')) as Conformance[]) {
      const result = through(patch, doc);
      const shown = `${file}: ${comment ?? ''} ${JSON.stringify(patch)}`;
      if (error === undefined || comment === twice) {
        assert.ok('value' in result, shown);
        assert.ok(expected === undefined || isDeepStrictEqual(result.value, expected), shown);
        counts.done += 1;
      } else {
        assert.ok('issue' in result, shown);
        counts.refused += 1;
      }
    }
  }
  assert.deepEqual(counts, { done: 77, refused: 35 });
});

/** What a JSON Patch does, by the text of the RFC; or the position of the first operation that is an error. */
function rfc(document: Document, value: unknown): { value: unknown } | { failed: number } {
  const root = { whole: copyOf(value) };
  const place = (pointer: string): [holder: unknown, token: string] => {
    assert.ok(/^(?:\/(?:[^/~]|~[01])*)*$/.test(pointer));
    const tokens = `/whole${pointer}`.split('/').slice(1);
    const [last = '', ...above] = tokens.map((token) => token.replace(/~1/g, '/').replace(/~0/g, '~')).reverse();
    const holder = above.reduceRight<unknown>((held, token) => (has(held, token) ? held[token as never] : 0), root);
    return [holder, last];
  };
  const has = (holder: unknown, token: string): holder is Holder =>
    isObject(holder) && (!Array.isArray(holder) || String(Number(token)) === token) && Object.hasOwn(holder, token);
  const read = (pointer: string): unknown => {
    const [holder, token] = place(pointer);
    assert.ok(has(holder, token));
    return copyOf(holder[token as never]);
  };
  const take = (pointer: string): void => {
    const [holder, token] = place(pointer);
    assert.ok(has(holder, token) && pointer !== '');
    if (Array.isArray(holder)) {
      holder.splice(Number(token), 1);
    } else {
      delete holder[token];
    }
  };
  const put = (pointer: string, brought: unknown): void => {
    const [holder, token] = place(pointer);
    assert.ok(isObject(holder));
    if (Array.isArray(holder)) {
      const index = token === '-' ? holder.length : Number(token);
      assert.ok(token === '-' || (String(index) === token && index >= 0 && index <= holder.length));
      holder.splice(index, 0, brought);
    } else {
      holder[token] = brought;
    }
  };
  for (const [index, operation] of document.entries()) {
    const { op, path } = operation;
    const { value: given } = operation as { readonly value?: unknown };
    try {
      if (op === 'move' || op === 'copy') {
        const brought = read(operation.from);
        assert.ok(op === 'copy' || !path.startsWith(`${operation.from}/`));
        if (op === 'move' && operation.from !== path) {
          take(operation.from);
        }
        if (op === 'copy' || operation.from !== path) {
          put(path, brought);
        }
      } else if (op === 'remove') {
        take(path);
      } else if (op === 'test') {
        assert.ok(isDeepStrictEqual(read(path), given));
      } else if (op === 'replace' && path !== '') {
        const [holder, token] = place(path);
        assert.ok(has(holder, token));
        holder[token as never] = copyOf(given) as never;
      } else {
        put(path, copyOf(given));
      }
    } catch (error) {
      assert.ok(error instanceof assert.AssertionError, String(error));
      return { failed: index };
    }
  }
  return { value: root.whole };
}

const names = fc.constantFrom('a', 'b', '0', '1', '-', '', 'a/b', '~', '~1', '01', 'é');
const json = fc.letrec<{ value: unknown }>((tie) => ({
  value: fc.oneof(
    { maxDepth: 3 },
    fc.constantFrom<unknown>(0, 1, 'a', null, true),
    fc.array(tie('value'), { maxLength: 4 }),
    fc.dictionary(names, tie('value'), { maxKeys: 4, noNullPrototype: true }),
  ),
})).value;
const documents = fc.oneof(
  fc.array(json, { minLength: 1, maxLength: 5 }),
  fc.dictionary(names, json, { minKeys: 1, maxKeys: 5, noNullPrototype: true }),
);

const escaped = (key: string): string => key.replace(/~/g, '~0').replace(/\//g, '~1');

/** The pointer of each place of a value, with what it holds. */
function* pointersOf(value: unknown, pointer = ''): Generator<[string, unknown]> {
  yield [pointer, value];
  if (isObject(value)) {
    for (const [key, held] of Object.entries(value)) {
      yield* pointersOf(held, `${pointer}/${escaped(key)}`);
    }
  }
}

const draws = fc.record({
  op: fc.constantFrom('add', 'remove', 'replace', 'move', 'move', 'copy', 'test'),
  value: json,
  from: fc.nat(),
  to: fc.nat(),
  // A place that is there, one next to it, or one that is most often nowhere.
  aim: fc.constantFrom('there', 'there', 'beside', 'next', 'lost'),
  name: names,
  stop: fc.nat({ max: 3 }),
});

/** A document whose operations mostly find the places they name, in what the ones before them leave. */
const drifting = fc.tuple(documents, fc.array(draws, { maxLength: 8, size: 'max' })).map(([value, drawn]) => {
  const document: JsonPatchOperation[] = [];
  let current = { value };
  for (const { op, value: brought, from, to, aim, name, stop } of drawn) {
    const places = [...pointersOf(current.value)];
    const [there, held] = places[to % places.length]!;
    const beside = there.replace(/[^/]*$/, () => escaped(name));
    const path = { there, beside: there === '' ? '' : beside, next: `${there}/${name}`, lost: `/${name}/${name}` }[aim];
    const operation = {
      op,
      path,
      ...(op === 'move' || op === 'copy' ? { from: places[from % places.length]![0] } : {}),
      ...(op === 'add' || op === 'replace' ? { value: brought } : {}),
      ...(op === 'test' ? { value: stop === 0 ? brought : copyOf(held) } : {}),
    } as JsonPatchOperation;
    const next = rfc([operation], current.value);
    // One that is an error ends the document: one in four is left in.
    if ('value' in next || stop === 0) {
      document.push(operation);
    }
    current = 'value' in next ? (next as typeof current) : current;
  }
  return [value, document] as const;
});

test('law: a JSON Patch drawn at random does through ours what the RFC says, or stops at the same operation', () => {
  let [done, stopped] = [0, 0];
  fc.assert(
    fc.property(drifting, ([value, document]) => {
      const [result, expected] = [through(document, value), rfc(document, value)];
      if ('failed' in expected) {
        stopped += 1;
        assert.ok('issue' in result, 'done');
        const { issue } = result;
        assert.equal(
          'params' in issue && 'operation' in issue.params ? issue.params.operation : issue.path[0],
          expected.failed,
        );
      } else {
        done += document.length > 3 ? 1 : 0;
        assert.deepEqual(result, expected);
      }
    }),
    { numRuns: 1000 },
  );
  assertCovers('documents of four operations or more, all done', 1000, done, 0.089);
  assertCovers('documents stopped', 1000, stopped, 0.4);
});

const row = fc.record({ id: fc.integer({ min: 0, max: 9 }), a: json }, { noNullPrototype: true });
const rows = fc.uniqueArray(row, { selector: ({ id }) => id, maxLength: 7, size: 'max' });
const lists = fc.record({ 'a/b': rows, '~': json, rest: documents }, { noNullPrototype: true });

test('law: a patch of ours written as a JSON Patch does the same by the RFC, and read back does it again', () => {
  let moved = 0;
  fc.assert(
    fc.property(lists, lists, fc.constantFrom({}, BY_KEY), fc.boolean(), (a, b, options, reversible) => {
      const patch = diff(a, b, { ...options, reversible });
      const written = toJsonPatch(patch, a, options);
      assert.ok(written.ok);
      const sent = copyOf(written.value) as Document;
      assert.deepEqual(sent, written.value);
      assert.deepEqual(rfc(sent, a), { value: b });
      assert.deepEqual(through(sent, a), { value: b });
      assert.equal(sent.length, patch.length);
      moved += sent.some(({ op }) => op === 'move') ? 1 : 0;
    }),
    { numRuns: 1000 },
  );
  assertCovers('documents that move an element', 1000, moved, 0.113);
});

/** Whether what JSON writes of a value it reads back `equal`: the judge of the values that a document may hold. */
function heldByJson(value: unknown): boolean {
  try {
    return equal(JSON.parse(JSON.stringify(value)), value);
  } catch {
    return false;
  }
}

type Quirk = 'none' | 'twice' | 'hidden' | 'more' | 'getter' | 'toJSON field' | 'toJSON';

/** A copy of `held` that JSON reads the same, but for `toJSON`, and that is not made as its text says. */
function disguised(held: Holder, quirk: Quirk): Holder {
  const list = Array.isArray(held);
  const made: Holder = list ? [...held] : { ...held };
  const [first] = Object.keys(held);
  const hide = (key: PropertyKey, value: unknown): Holder =>
    Object.defineProperty(made, key, { value, enumerable: false });
  switch (quirk) {
    case 'none':
      return made;
    case 'twice':
      return list ? [made, made] : { left: made, right: made };
    case 'hidden':
      // An element that no enumeration gives is one for JSON, a field is none.
      return list && first !== undefined ? hide(first, held[0]) : hide('hidden', new Date(0));
    case 'more':
      return list ? Object.assign(made, { more: [held, held], [Symbol('more')]: held }) : hide(Symbol('more'), held);
    case 'getter':
      return first === undefined
        ? made
        : Object.defineProperty(made, first, { get: () => held[first as never] as unknown, enumerable: true });
    case 'toJSON field':
      return list ? hide('toJSON', held) : { ...held, toJSON: held };
    case 'toJSON':
      return hide('toJSON', () => null);
  }
}
/** Values of JSON made in all these ways, down to three levels. */
const quirky = (...quirks: Quirk[]): fc.Arbitrary<Holder> =>
  fc.letrec<{ value: unknown; holder: Holder }>((tie) => ({
    value: fc.oneof({ maxDepth: 3 }, fc.constantFrom<unknown>(0, 1, 'a', null, true), tie('holder')),
    holder: fc
      .tuple(
        fc.oneof(
          fc.array(tie('value'), { maxLength: 3 }),
          fc.dictionary(names, tie('value'), { maxKeys: 3, noNullPrototype: true }),
        ),
        fc.constantFrom(...quirks),
      )
      .map(([held, quirk]) => disguised(held, quirk)),
  })).holder;
const disguises = quirky('none', 'twice', 'hidden', 'more', 'getter', 'toJSON field');

/** The objects of a tree, at each of their places, and how many places it has. */
function* objectsOf(value: unknown): Generator<object> {
  if (isObject(value)) {
    yield value;
    for (const held of Array.isArray(value) ? value : Object.values(value)) {
      yield* objectsOf(held);
    }
  }
}
const sizeOf = (tree: unknown): number =>
  [...objectsOf(tree)].reduce((size, held) => size + Object.keys(held).length, 1);

test('law: `copy` brings what JSON writes of a value, a copy for each of its places, and counts them all', () => {
  let shared = 0;
  fc.assert(
    fc.property(disguises, (value) => {
      const written = copyOf(value);
      const maximum = sizeOf(written);
      const document: Document = [{ op: 'copy', from: '/a', path: '/b' }];
      const read = fromJsonPatch(document, { a: value }, { maxCopied: maximum });
      assert.deepEqual(read, { ok: true, value: [{ op: 'add', path: ['b'], value: written }] });
      const [{ value: copy }] = read.value as unknown as readonly [{ readonly value: unknown }];
      const [copies, originals] = [[...objectsOf(copy)], new Set(objectsOf(value))];
      assert.equal(new Set(copies).size, copies.length);
      assert.ok(copies.every((held) => !originals.has(held)));
      shared += originals.size < copies.length ? 1 : 0;
      assert.deepEqual(fromJsonPatch(document, { a: value }, { maxCopied: maximum - 1 }), {
        ok: false,
        error: { code: 'diff.too_large', path: ['a'], params: { maximum: maximum - 1, operation: 0 } },
      });
    }),
    { numRuns: 1000 },
  );
  assertCovers('values that hold an object twice', 1000, shared, 0.32);
});

test('law: a document that is sent gives what the patch gives, or an issue says that it cannot', () => {
  let [sent, refused] = [0, 0];
  const values = quirky('none', 'twice', 'hidden', 'more', 'getter', 'toJSON field', 'toJSON');
  fc.assert(
    fc.property(fc.record({ a: values, b: values }), fc.record({ a: values, b: values }), (from, to) => {
      const patch = diff(from, to);
      const written = toJsonPatch(patch, from);
      if (written.ok) {
        sent += patch.length > 0 ? 1 : 0;
        const read = fromJsonPatch(copyOf(written.value), from);
        assert.ok(read.ok);
        assert.ok(equal(applied(read.value, from), applied(patch, from)));
      } else {
        refused += 1;
        assert.equal(written.error.code, 'diff.not_json');
        const [at, field] = written.error.path as [number, 'path' | 'value'];
        const { value } = patch[at] as { readonly value: unknown };
        assert.ok(
          [...objectsOf(field === 'path' ? from : value)].some(
            (held) => typeof (held as { toJSON?: unknown }).toJSON === 'function',
          ),
        );
      }
    }),
    { numRuns: 1000 },
  );
  assertCovers('documents sent', 1000, sent, 0.49);
  assertCovers('documents refused', 1000, refused, 0.47);
});

// The server has not the value but what JSON wrote of it: fields left out, others in the place of what has a `toJSON`.
test('law: a document sent makes, of what a server has read of a value, what it would read of the other', () => {
  const raw = (JSON as { rawJSON?: (text: string) => object }).rawJSON;
  const text = { toJSON: () => 'written' };
  // JSON calls the `toJSON` of a function too, and leaves out the field where it gives nothing.
  const signal = Object.assign(() => 120, { toJSON: () => 120 });
  // No element says its place: a row that moves would then read as another one, and no document can say that.
  const secret = { toJSON: (key: string) => (key === 'a' ? undefined : /^\d+$/.test(key) ? 'row' : key) };
  const only: fc.Arbitrary<unknown>[] = [undefined, () => 1, signal, Symbol('s'), new Date(0), text, secret].map((it) =>
    fc.constant(it),
  );
  if (raw !== undefined) {
    only.push(fc.constantFrom('1', '2').map((digit) => raw(digit)));
  }
  const { root } = fc.letrec<{ value: unknown; root: Holder }>((tie) => ({
    value: fc.oneof(
      { maxDepth: 3 },
      fc.constantFrom<unknown>(0, 1, 'a', null),
      fc.oneof(...only),
      fc.dictionary(names, tie('value'), { maxKeys: 3 }),
      fc.array(tie('value'), { maxLength: 3 }),
      fc.nat(1).map((cents) => ({ cents, toJSON: text.toJSON })),
    ),
    root: fc.oneof(
      {
        weight: 3,
        arbitrary: fc.record({ a: tie('value'), b: tie('value') }, { requiredKeys: [], noNullPrototype: true }),
      },
      { weight: 1, arbitrary: fc.array(tie('value'), { maxLength: 3 }) },
    ),
  }));
  let [added, refused, sent] = [0, 0, 0];
  fc.assert(
    fc.property(root, root, (from, to) => {
      const patch = diff(from, to);
      const written = toJsonPatch(patch, from);
      if (written.ok) {
        assert.deepEqual(rfc(copyOf(written.value) as Document, from), { value: copyOf(applied(patch, from)) });
        sent += patch.length > 0 ? 1 : 0;
        added +=
          written.value.filter(({ op }) => op === 'add').length > patch.filter(({ op }) => op === 'add').length ? 1 : 0;
      } else {
        assert.equal(written.error.code, 'diff.not_json');
        refused += written.error.path[1] === 'path' ? 1 : 0;
      }
    }),
    { numRuns: 5000 },
  );
  assertCovers('documents sent', 5000, sent, 0.1);
  assertCovers('fields added that the patch replaces', 5000, added, 0.005);
  assertCovers('changes inside what is written as something else', 5000, refused, 0.005);
});

test('a `toJSON` that a record or an array only inherits is one too', () => {
  for (const [prototype, value] of [
    [Object.prototype, { price: 42 }],
    [Array.prototype, [42]],
  ] as const) {
    const patch = [{ op: 'replace', path: [], value }] as const;
    assert.ok(toJsonPatch(patch, 0).ok);
    try {
      Object.defineProperty(prototype, 'toJSON', { value: () => null, configurable: true });
      assert.deepEqual(toJsonPatch(patch, 0), { ok: false, error: { code: 'diff.not_json', path: [0, 'value'] } });
    } finally {
      delete (prototype as { toJSON?: unknown }).toJSON;
    }
  }
});

test('a raw text of JSON is written as another value, and refused', { skip: !('rawJSON' in JSON) }, () => {
  const value = (JSON as unknown as { rawJSON: (text: string) => object }).rawJSON('1');
  assert.equal(JSON.stringify([value]), '[1]');
  assert.equal(toJsonPatch([{ op: 'replace', path: [], value: [value] }], 0).ok, heldByJson([value]));
});

test('a platform that makes no raw text of JSON has none to refuse', () => {
  const made = Object.getOwnPropertyDescriptor(JSON, 'isRawJSON');
  try {
    delete (JSON as { isRawJSON?: unknown }).isRawJSON;
    assert.ok(toJsonPatch([{ op: 'replace', path: [], value: { rawJSON: '1' } }], 0).ok);
  } finally {
    Object.defineProperties(JSON, made === undefined ? {} : { isRawJSON: made });
  }
});

test('law: a value is written if, and only if, JSON gives back its equal', () => {
  let held = 0;
  const anything = fc.anything({
    maxDepth: 3,
    withBigInt: true,
    withDate: true,
    withMap: true,
    withNullPrototype: true,
    withSparseArray: true,
  });
  fc.assert(
    fc.property(fc.oneof(anything, json, disguises), (value) => {
      const expected = heldByJson(value);
      const written = toJsonPatch([{ op: 'replace', path: [], value }], 0);
      assert.equal(written.ok, expected);
      held += expected && isObject(value) ? 1 : 0;
    }),
    { numRuns: 1000 },
  );
  assertCovers('objects that JSON holds', 1000, held, 0.57);
  // What an operation brings says nothing of what the next one does.
  const second = toJsonPatch(
    [1, undefined].map((value) => ({ op: 'replace', path: [], value })),
    0,
  );
  assert.deepEqual(second, { ok: false, error: { code: 'diff.not_json', path: [1, 'value'] } });
  const shared = { a: [1] };
  const inside: unknown[] = [];
  inside.push({ inside });
  const values = [{ a: shared, b: [shared, shared] }, inside, { [Symbol('a')]: 1 }, [, 1], { a: undefined }];
  assert.deepEqual(
    values.map((value) => toJsonPatch([{ op: 'add', path: ['a'], value }], {}).ok),
    [true, false, false, false, false],
  );
  assert.deepEqual(toJsonPatch([{ op: 'add', path: ['a'], value: [new Date(0)] }], {}), {
    ok: false,
    error: { code: 'diff.not_json', path: [0, 'value'] },
  });
});

test('a path that stops at what holds nothing says so, and one that enters what JSON replaces says that', () => {
  for (const op of ['add', 'replace', 'remove'] as const) {
    const patch = [{ op, path: ['at', 'in'], value: 1 }] as readonly Operation[];
    for (const held of [null, undefined, 'text', 3, true]) {
      assert.deepEqual(toJsonPatch(patch, { at: held }), {
        ok: false,
        error: { code: 'path.not_traversable', path: ['at', 'in'], params: { index: 1, operation: 0 } },
      });
    }
    for (const held of [new Date(0), Object.assign(() => 0, { toJSON: () => 1 })]) {
      assert.deepEqual(toJsonPatch(patch, { at: held }), {
        ok: false,
        error: { code: 'diff.not_json', path: [0, 'path'] },
      });
    }
  }
});

test('what ours says otherwise: keys, places held, and operations that JSON Patch has not', () => {
  const [one, two, three] = [{ id: 1 }, { id: 2 }, { id: 3 }];
  const patch: readonly Operation[] = [
    { op: 'replace', path: ['list', { key: 2 }, 'n'], value: 2, old: 1 },
    { op: 'remove', path: ['list', { key: 1 }], old: one, at: 0 },
    { op: 'move', path: ['list', { key: 3 }], to: 0, from: 1 },
    { op: 'add', path: ['list', { key: 4 }], value: { id: 4 }, at: 1 },
    { op: 'replace', path: ['list', { key: 4 }], value: { id: 4, n: 4 } },
  ];
  assert.deepEqual(toJsonPatch(patch, { list: [one, { ...two, n: 1 }, three] }, BY_KEY), {
    ok: true,
    value: [
      { op: 'replace', path: '/list/1/n', value: 2 },
      { op: 'remove', path: '/list/0' },
      { op: 'move', from: '/list/1', path: '/list/0' },
      { op: 'add', path: '/list/1', value: { id: 4 } },
      { op: 'replace', path: '/list/1', value: { id: 4, n: 4 } },
    ],
  });
  const value = { a: 1, list: ['x', 'y'], 0: { b: [1] } };
  const document: Document = [
    { op: 'test', path: '/list', value: ['x', 'y'] },
    { op: 'add', path: '/a', value: 2 },
    { op: 'add', path: '/list/-', value: 'z' },
    { op: 'move', from: '/list/0', path: '/list/-' },
    { op: 'move', from: '/0/b', path: '/list/1' },
    { op: 'copy', from: '/list/1', path: '/c' },
    { op: 'move', from: '/a', path: '/a' },
    { op: 'remove', path: '/list/0' },
    { op: 'add', path: '', value: null },
  ];
  assert.deepEqual(fromJsonPatch(document, value), {
    ok: true,
    value: [
      { op: 'replace', path: ['a'], value: 2 },
      { op: 'add', path: ['list', 2], value: 'z' },
      { op: 'move', path: ['list', 0], to: 2 },
      { op: 'remove', path: ['0', 'b'] },
      { op: 'add', path: ['list', 1], value: [1] },
      { op: 'add', path: ['c'], value: [1] },
      { op: 'remove', path: ['list', 0] },
      { op: 'replace', path: [], value: null },
    ],
  });
});

test('table: what cannot be converted, and where it is', () => {
  const value = { a: { b: 1 }, list: [{ id: 1 }, 2], s: 'text' };
  const read: readonly [unknown, unknown][] = [
    [null, ['diff.malformed', [1]]],
    [undefined, ['diff.malformed', [1]]],
    ['remove', ['diff.malformed', [1]]],
    [{ op: 'spam', path: '/a' }, ['diff.malformed', [1, 'op']]],
    [{ op: 'remove' }, ['diff.malformed', [1, 'path']]],
    [{ op: 'remove', path: ['a'] }, ['diff.malformed', [1, 'path']]],
    [{ op: 'remove', path: 'a' }, ['diff.malformed', [1, 'path']]],
    [{ op: 'remove', path: '#/a' }, ['diff.malformed', [1, 'path']]],
    [{ op: 'remove', path: '/a~2' }, ['diff.malformed', [1, 'path']]],
    [{ op: 'remove', path: '/a~' }, ['diff.malformed', [1, 'path']]],
    [{ op: 'test', path: '/a' }, ['diff.malformed', [1, 'value']]],
    [{ op: 'copy', path: '/a' }, ['diff.malformed', [1, 'from']]],
    [{ op: 'move', from: 'a', path: '/c' }, ['diff.malformed', [1, 'from']]],
    [{ op: 'move', from: '/a', path: '/a/c' }, ['diff.malformed', [1, 'path']]],
    [{ op: 'move', from: '', path: '/c' }, ['diff.malformed', [1, 'path']]],
    [{ op: 'remove', path: '' }, ['path.missing', [], { index: 0 }]],
    [{ op: 'remove', path: '/c' }, ['path.missing', ['c'], { index: 0 }]],
    [{ op: 'remove', path: '/list/-' }, ['path.missing', ['list', 2], { index: 1 }]],
    [{ op: 'remove', path: '/list/9/a' }, ['path.missing', ['list', 9, 'a'], { index: 1 }]],
    [{ op: 'add', path: '/list/3', value: 0 }, ['path.missing', ['list', 3], { index: 1 }]],
    [{ op: 'move', from: '/list/0', path: '/list/2' }, ['path.missing', ['list', 2], { index: 1 }]],
    [{ op: 'move', from: '/list/0', path: '/list/x' }, ['path.not_traversable', ['list', 'x'], { index: 1 }]],
    [{ op: 'move', from: '/c', path: '/c' }, ['path.missing', ['c'], { index: 0 }]],
    [{ op: 'copy', from: '/list/2', path: '/c' }, ['path.missing', ['list', 2], { index: 1 }]],
    [{ op: 'copy', from: '/a', path: '/s/0' }, ['path.not_traversable', ['s', '0'], { index: 1 }]],
    [{ op: 'add', path: '/list/01', value: 0 }, ['path.not_traversable', ['list', '01'], { index: 1 }]],
    [{ op: 'add', path: `/list/${2 ** 53}`, value: 0 }, ['path.not_traversable', ['list', `${2 ** 53}`], { index: 1 }]],
    [
      { op: 'add', path: '/__proto__/x', value: 0 },
      ['path.forbidden_segment', ['__proto__', 'x'], { index: 0, segment: '__proto__' }],
    ],
    [
      { op: 'copy', from: '/a/constructor', path: '/c' },
      ['path.forbidden_segment', ['a', 'constructor'], { index: 1, segment: 'constructor' }],
    ],
    [{ op: 'test', path: '/a', value: {} }, ['diff.test_failed', ['a'], {}]],
    [{ op: 'test', path: '/list/1', value: '2' }, ['diff.test_failed', ['list', 1], {}]],
  ];
  const first = { op: 'add', path: '/first', value: 0 };
  for (const [operation, [code, path, params]] of read as [unknown, [string, unknown, object?]][]) {
    const expected = params === undefined ? { code, path } : { code, path, params: { ...params, operation: 1 } };
    assert.deepEqual(fromJsonPatch([first, operation], value), { ok: false, error: expected });
  }
  assert.deepEqual(fromJsonPatch({}, value), { ok: false, error: { code: 'diff.malformed', path: [] } });
  assert.deepEqual(fromJsonPatch([{ op: 'move', from: '/a/b/0', path: '/a/b/5' }], { a: { b: [1] } }), {
    ok: false,
    error: { code: 'path.missing', path: ['a', 'b', 5], params: { index: 2, operation: 0 } },
  });
  const symbol = Symbol('s');
  assert.deepEqual(toJsonPatch([{ op: 'add', path: [symbol], value: 1 }], value), {
    ok: false,
    error: { code: 'path.not_textual', path: [symbol], params: { index: 0, operation: 0 } },
  });
  assert.deepEqual(toJsonPatch([{ op: 'move', path: ['a', 'b', 0], to: 1 }], { a: { b: [1, 2] } }), {
    ok: true,
    value: [{ op: 'move', from: '/a/b/0', path: '/a/b/1' }],
  });
  const written: readonly [unknown, unknown][] = [
    [
      { op: 'add', path: ['a', symbol], value: 1 },
      { code: 'path.not_textual', path: ['a', symbol], params: { index: 1, operation: 0 } },
    ],
    [
      { op: 'remove', path: ['c'] },
      { code: 'path.missing', path: ['c'], params: { index: 0, operation: 0 } },
    ],
    [
      { op: 'remove', path: '/a' },
      { code: 'diff.malformed', path: [0, 'path'] },
    ],
  ];
  for (const [operation, error] of written) {
    assert.deepEqual(toJsonPatch([operation] as readonly Operation[], value), { ok: false, error });
  }
  assert.deepEqual(toJsonPatch('' as never, value), { ok: false, error: { code: 'diff.malformed', path: [] } });
  assert.throws(() => toJsonPatch([], value, { keyOf: 1 as never }), TypeError);
});

test('a test reads what the operations before it have made, moves in a list included', () => {
  const value = { rows: [[1], [2], [3]], kept: { deep: [{ a: 1 }] } };
  const changes: Document = [
    { op: 'move', from: '/rows/0', path: '/rows/2' },
    { op: 'add', path: '/rows/0/-', value: 9 },
    { op: 'add', path: '/kept/more', value: 1 },
  ];
  const after = { rows: [[2, 9], [3], [1]], kept: { deep: [{ a: 1 }], more: 1 } };
  const others = [
    { ...after, rows: [[2, 9], [1], [3]] },
    { ...after, rows: [[2, 9], [3]] },
    { ...after, rows: { ...after.rows } },
    { ...after, kept: { deep: [{ a: 1 }] } },
    { ...after, kept: { deep: [{ a: 2 }], more: 1 } },
    { ...after, kept: { deep: [{ a: 1 }], less: 1 } },
    { ...after, kept: [after.kept.deep, 1] },
    null,
  ];
  assert.ok(fromJsonPatch([...changes, { op: 'test', path: '', value: after }], value).ok);
  for (const other of others) {
    assert.equal(fromJsonPatch([...changes, { op: 'test', path: '', value: other }], value).ok, false);
  }
});

test('what `copy` and `move` bring elsewhere is bounded, all together, and is what was there then', () => {
  const doubled: Document = Array.from({ length: 40 }, (_, index) => ({ op: 'copy', from: '/a', path: `/a/${index}` }));
  const bomb = fromJsonPatch(doubled, { a: {} });
  assert.ok(!bomb.ok && bomb.error.code === 'diff.too_large');
  assert.deepEqual(bomb.error.params, { maximum: 100_000, operation: 16 });
  const loop: unknown[] = [];
  loop.push(loop);
  assert.equal(fromJsonPatch([{ op: 'copy', from: '/0', path: '/1' }], loop).ok, false);
  const value = { a: [1, [2]], b: {} };
  const both: Document = [
    { op: 'copy', from: '/a', path: '/c' },
    { op: 'move', from: '/a/1', path: '/b/d' },
    { op: 'replace', path: '/c/1/0', value: 3 },
  ];
  // The list, its two elements, the one of the second; then the second and its own.
  assert.ok(fromJsonPatch(both, value, { maxCopied: 6 }).ok);
  // A field may take any name: its record, itself, and the element of what it holds.
  assert.ok(fromJsonPatch([both[0]], { a: { undefined: [1] } }, { maxCopied: 3 }).ok);
  assert.deepEqual(fromJsonPatch(both, value, { maxCopied: 5 }), {
    ok: false,
    error: { code: 'diff.too_large', path: ['a', 1], params: { maximum: 5, operation: 1 } },
  });
  assert.deepEqual(through(both, value), { value: { a: [1], b: { d: [2] }, c: [1, [3]] } });
  assert.ok(fromJsonPatch(doubled.slice(0, 10), { a: {} }, { maxCopied: Number.POSITIVE_INFINITY }).ok);
  for (const maxCopied of [-1, 0.5, Number.NaN, '1']) {
    assert.throws(() => fromJsonPatch([], {}, { maxCopied: maxCopied as number }), RangeError);
  }
  // A hole stays one, and what no JSON holds is shared.
  const held = { at: new Date(0), sparse: [, 1, ,], [Symbol.for('s')]: 1 };
  const copied: Document = [{ op: 'copy', from: '/a', path: '/b' }];
  assert.deepEqual(fromJsonPatch(copied, { a: held }), { ok: true, value: [{ op: 'add', path: ['b'], value: held }] });
  const far: unknown[] = [];
  far.length = 100_000;
  assert.equal(fromJsonPatch(copied, { a: far }).ok, false);
});

test('law: a document of anything gives a patch or an issue, never an exception, and pollutes nothing', () => {
  const known = ['', '/a', '/a/0', '/a/-', '/a/0/id', '/a/2/0', '/b', '/a/1e9', '/a/999999999', '/__proto__/x'];
  const pointer = fc.oneof({ weight: 9, arbitrary: fc.constantFrom(...known) }, { weight: 1, arbitrary: fc.string() });
  const operation = fc.record(
    {
      op: fc.constantFrom('add', 'remove', 'replace', 'move', 'copy', 'test', 'other'),
      path: fc.oneof({ weight: 9, arbitrary: pointer }, { weight: 1, arbitrary: fc.anything({ maxDepth: 1 }) }),
      from: pointer,
      value: fc.anything({ maxDepth: 1 }),
    },
    { requiredKeys: ['op', 'path'] },
  );
  const before = Reflect.ownKeys(Object.prototype).length;
  let read = 0;
  fc.assert(
    fc.property(fc.array(operation, { minLength: 1, maxLength: 3 }), (document) => {
      const value = { a: [{ id: 1 }, null, [0]], id: 1 };
      const result = fromJsonPatch(document, value);
      if (result.ok) {
        read += 1;
        applied(result.value, value);
      }
    }),
    { numRuns: 2000 },
  );
  assertCovers('documents read', 2000, read, 0.088);
  assert.equal(Reflect.ownKeys(Object.prototype).length, before);
});

const onlyHostile = (run: () => void): void => {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof HostileError || error instanceof TypeError, String(error));
  }
};

declareAdversarial('@yaltaan/core/diff', 'toJsonPatch', {
  boundary: (value) => {
    const written = toJsonPatch([{ op: 'add', path: ['a'], value }], {});
    assert.equal(written.ok, heldByJson(value));
  },
  structures: (value) => {
    assert.ok(toJsonPatch([{ op: 'add', path: ['b'], value: 1 }], { a: value }).ok);
    toJsonPatch([{ op: 'add', path: ['b'], value }], {});
  },
  hostile: (value) => {
    onlyHostile(() => assert.equal(toJsonPatch([value] as never, {}).ok, false));
    onlyHostile(() => toJsonPatch([{ op: 'add', path: ['a'], value }], {}));
    onlyHostile(() => toJsonPatch([{ op: 'add', path: ['a'], value: 1 }], value));
  },
  unicode: (text) => {
    const written = toJsonPatch([{ op: 'replace', path: [text], value: text }], { [text]: 0 });
    assert.ok(!written.ok || equal(through(written.value, { [text]: 0 }), { value: { [text]: text } }));
  },
  callbacks: (keyOf) => {
    try {
      const written = toJsonPatch([{ op: 'move', path: [{ key: true }], to: 0 }], [{ id: 1 }, { id: 2 }], { keyOf });
      assert.ok(!written.ok || written.value.length === 1);
    } catch (error) {
      assert.ok(error instanceof CallbackError || typeof error === 'string', String(error));
    }
  },
  async: { na: 'toJsonPatch is synchronous' },
});

declareAdversarial('@yaltaan/core/diff', 'fromJsonPatch', {
  boundary: (value) => {
    const read = fromJsonPatch([{ op: 'replace', path: '', value }], 0);
    assert.ok(read.ok && Object.is(applied(read.value, 0), value));
    assert.equal(fromJsonPatch([{ op: 'remove', path: value }], {}).ok, false);
  },
  structures: (value) => {
    assert.ok(fromJsonPatch([{ op: 'test', path: '/a', value }], { a: value }).ok);
    fromJsonPatch([{ op: 'copy', from: '/a', path: '/b' }], { a: value });
  },
  hostile: (value) => {
    onlyHostile(() => assert.equal(fromJsonPatch([value], {}).ok, false));
    onlyHostile(() => fromJsonPatch([{ op: 'copy', from: '/a', path: '/b' }], { a: value }));
    onlyHostile(() => fromJsonPatch([{ op: 'test', path: '/a', value }], { a: { b: 1 } }));
    assert.equal(({} as Record<string, unknown>)['polluted'], undefined);
  },
  unicode: (text) => {
    fromJsonPatch([{ op: 'add', path: text, value: 1 }], {});
    const read = fromJsonPatch([{ op: 'add', path: `/${escaped(text)}`, value: 1 }], {});
    assert.ok(!read.ok || equal(read.value, [{ op: 'add', path: [text], value: 1 }]));
  },
  callbacks: { na: 'fromJsonPatch takes no callback' },
  async: { na: 'fromJsonPatch is synchronous' },
});
