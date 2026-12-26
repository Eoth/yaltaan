// The laws of `invert`, on what `diff` gives if `reversible`: `util.isDeepStrictEqual` judges that what is undone is
// what was there.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { assertCovers, declareAdversarial, fc, HostileError } from '@yaltaan/testing';

import { equal } from '../equal/index.ts';
import { apply, diff, invert, type Operation, type Patch } from './index.ts';

const BY_KEY = { keyOf: (element: unknown) => (element as { readonly id?: unknown }).id };

function applied(patch: Patch, value: unknown): unknown {
  const result = apply(patch, value, BY_KEY);
  assert.ok(result.ok, result.ok ? '' : result.error.code);
  return result.value;
}

function inverted(patch: Patch): Patch {
  const result = invert(patch);
  assert.ok(result.ok, result.ok ? '' : `${result.error.code} at ${result.error.path.join()}`);
  return result.value;
}

const leaf = fc.constantFrom<unknown>(0, -0, 1, 'a', null, undefined, Number.NaN, 7n, new Date(0), [, 1]);
const rowOf = (id: number): fc.Arbitrary<unknown> =>
  fc.record({ id: fc.constant(id), a: leaf, b: leaf }, { requiredKeys: ['id'], noNullPrototype: true });
const rows = fc
  .uniqueArray(fc.integer({ min: 0, max: 7 }), { maxLength: 7, size: 'max' })
  .chain((ids) => fc.tuple(...ids.map(rowOf)));
const documents = fc.record(
  {
    rows,
    tags: fc.array(leaf, { maxLength: 4 }),
    meta: fc.dictionary(fc.constantFrom('a', 'b', 'toString'), leaf, { noNullPrototype: true }),
    any: fc.oneof(leaf, rows),
  },
  { requiredKeys: ['rows'], noNullPrototype: true },
);

test('law: what a reversible patch has done, its inverse undoes, and the inverse of the inverse is the patch', () => {
  let moved = 0;
  fc.assert(
    fc.property(documents, documents, fc.boolean(), (a, b, byKey) => {
      const how = { equality: 'SameValue', ...(byKey && BY_KEY) } as const;
      const patch = diff(a, b, { ...how, reversible: true });
      const inverse = inverted(patch);
      const result = applied(patch, a);
      assert.ok(isDeepStrictEqual(result, b), 'not b');
      assert.ok(isDeepStrictEqual(applied(inverse, result), a), 'not a');
      assert.deepEqual(inverted(inverse), patch);
      moved += patch.some(({ op }) => op === 'move') ? 1 : 0;
      // What it says more changes nothing else.
      const bare = patch.map((operation) => {
        const { old: _, at, from: __, ...rest } = operation as Operation & Record<'old' | 'at' | 'from', unknown>;
        return at === undefined || rest.op === 'remove' ? rest : { ...rest, at };
      });
      assert.deepEqual(bare, diff(a, b, how));
    }),
    { numRuns: 1000 },
  );
  assertCovers('patches that move an element', 1000, moved, 0.13);
});

test('a reversible patch says what it takes out, and from where', () => {
  const [one, two, three, four] = [{ id: 1 }, { id: 2, n: 1 }, { id: 3 }, { id: 4 }];
  const a = { list: [one, two, three], tags: ['x'], old: undefined };
  const b = { list: [three, { id: 2, n: 2 }, four], tags: [] };
  const patch = diff(a, b, { ...BY_KEY, reversible: true });
  assert.deepEqual(patch, [
    { op: 'replace', path: ['list', { key: 2 }, 'n'], value: 2, old: 1 },
    { op: 'remove', path: ['list', { key: 1 }], old: one, at: 0 },
    { op: 'move', path: ['list', { key: 3 }], to: 0, from: 1 },
    { op: 'add', path: ['list', { key: 4 }], value: four, at: 2 },
    { op: 'remove', path: ['tags', 0], old: 'x' },
    { op: 'remove', path: ['old'], old: undefined },
  ]);
  assert.deepEqual(inverted(patch), [
    { op: 'add', path: ['old'], value: undefined },
    { op: 'add', path: ['tags', 0], value: 'x' },
    { op: 'remove', path: ['list', { key: 4 }], old: four, at: 2 },
    { op: 'move', path: ['list', { key: 3 }], to: 1, from: 0 },
    { op: 'add', path: ['list', { key: 1 }], value: one, at: 0 },
    { op: 'replace', path: ['list', { key: 2 }, 'n'], value: 1, old: 2 },
  ]);
  assert.throws(() => diff(1, 2, { reversible: 1 as never }), TypeError);
});

test('table: an operation that does not say enough, or is none, has no inverse', () => {
  const key = { key: 1 };
  const table: readonly [unknown, unknown][] = [
    [
      { op: 'add', path: ['a'], value: 1 },
      { op: 'remove', path: ['a'], old: 1 },
    ],
    [
      { op: 'add', path: [0], value: 1 },
      { op: 'remove', path: [0], old: 1 },
    ],
    [
      { op: 'move', path: ['a', 3], to: 1 },
      { op: 'move', path: ['a', 1], to: 3 },
    ],
    [
      { op: 'move', path: ['a', 'b', 0], to: 1 },
      { op: 'move', path: ['a', 'b', 1], to: 0 },
    ],
    [
      { op: 'remove', path: ['a'], old: undefined },
      { op: 'add', path: ['a'], value: undefined },
    ],
    [
      { op: 'replace', path: [], value: 1, old: 2 },
      { op: 'replace', path: [], value: 2, old: 1 },
    ],
    [{ op: 'remove', path: ['a'] }, ['diff.not_invertible', 'old']],
    [{ op: 'replace', path: ['a'], value: 1 }, ['diff.not_invertible', 'old']],
    [{ op: 'remove', path: [key], old: 1 }, ['diff.not_invertible', 'at']],
    [{ op: 'remove', path: [key], old: 1, at: -1 }, ['diff.not_invertible', 'at']],
    [{ op: 'move', path: [key], to: 1 }, ['diff.not_invertible', 'from']],
    [{ op: 'move', path: [key], to: 1, from: '0' }, ['diff.not_invertible', 'from']],
    [{ op: 'add', path: [key], value: 1 }, ['diff.malformed', 'at']],
    [{ op: 'move', path: ['a'], to: 1 }, ['diff.malformed', 'path']],
    [{ op: 'move', path: [], to: 1 }, ['diff.malformed', 'path']],
    [{ op: 'test', path: [], value: 1 }, ['diff.malformed', 'op']],
    [null, ['diff.malformed']],
  ];
  const first: Operation = { op: 'add', path: ['first'], value: 0 };
  for (const [operation, expected] of table) {
    const result = invert([first, operation as Operation]);
    const undone = [expected, { op: 'remove', path: ['first'], old: 0 }];
    const [code, ...path] = Array.isArray(expected) ? (expected as string[]) : [];
    assert.deepEqual(
      result,
      code === undefined ? { ok: true, value: undone } : { ok: false, error: { code, path: [1, ...path] } },
    );
  }
  assert.deepEqual(invert({ length: 1 } as never), { ok: false, error: { code: 'diff.malformed', path: [] } });
});

declareAdversarial('@yaltaan/core/diff', 'invert', {
  boundary: (value) => {
    const [undone] = inverted([{ op: 'replace', path: [], value, old: 0 }]);
    assert.ok(undone?.op === 'replace' && undone.value === 0 && Object.is(undone.old, value));
    assert.equal(invert([value] as never).ok, false);
  },
  structures: (value) => {
    const patch = diff({ a: value }, { a: 1 }, { reversible: true });
    assert.ok(equal(applied(inverted(patch), { a: 1 }), { a: value }));
  },
  hostile: (value) => {
    try {
      assert.equal(invert([value] as never).ok, false);
    } catch (error) {
      assert.ok(error instanceof HostileError || error instanceof TypeError, String(error));
    }
  },
  unicode: (text) => {
    const [patch] = inverted([{ op: 'remove', path: [text], old: text }]);
    assert.deepEqual(patch, { op: 'add', path: [text], value: text });
  },
  callbacks: { na: 'invert takes no callback' },
  async: { na: 'invert is synchronous' },
});
