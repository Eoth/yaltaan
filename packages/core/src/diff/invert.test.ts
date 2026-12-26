// The laws of `invert`, on what `diff` gives if `reversible`: `util.isDeepStrictEqual` judges that what is undone is
// what was there.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { assertCovers, declareAdversarial, fc, HostileError } from '@yaltaan/testing';

import { equal } from '../equal/index.ts';
import type { Path } from '../path/index.ts';
import { apply, diff, invert, type Operation, type Patch } from './index.ts';

const BY_KEY = { keyOf: (element: unknown) => (element as { readonly id?: unknown }).id };

function applied(patch: readonly Operation[], value: unknown): unknown {
  const result = apply(patch, value, BY_KEY);
  assert.ok(result.ok, result.ok ? '' : result.error.code);
  return result.value;
}

function inverted(patch: readonly Operation[]): Patch {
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

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** Each place of a value, by index and by key where a row has an id, with what holds it; not the ids themselves. */
function* placesOf(value: unknown, path: Path = []): Generator<{ path: Path; holder: object; key: string }> {
  if (isObject(value)) {
    for (const key of Object.keys(value).filter((name) => name !== 'id')) {
      const held = value[key];
      const names = Array.isArray(value)
        ? [Number(key), ...(isObject(held) && 'id' in held ? [{ key: held['id'] }] : [])]
        : [key];
      for (const segment of names) {
        yield { path: [...path, segment], holder: value, key };
        yield* placesOf(held, [...path, segment]);
      }
    }
  }
}

const steps = fc.record({
  op: fc.constantFrom('add', 'add', 'remove', 'replace', 'move', 'move'),
  place: fc.nat(),
  to: fc.nat(),
  value: leaf,
  named: fc.boolean(),
});

/**
 * Patches written by hand, each operation at a place that the ones before it leave, with what `invert` needs. No row
 * takes another id where it is, nor the one of another row of its list.
 */
const written = fc.tuple(documents, fc.array(steps, { maxLength: 9, size: 'max' })).map(([value, drawn]) => {
  const patch: Operation[] = [];
  let current: unknown = value;
  let fresh = 100;
  for (const { op, place, to, value: brought, named } of drawn) {
    const places = [...placesOf(current)].filter(({ holder }) => op !== 'move' || Array.isArray(holder));
    const { path, holder, key } = places[place % Math.max(places.length, 1)] ?? {};
    if (path === undefined || holder === undefined) {
      continue;
    }
    const above = path.slice(0, -1);
    const { key: id } = Object(path[path.length - 1]) as { readonly key?: unknown };
    const [old, list] = [(holder as Record<string, unknown>)[key!], Array.isArray(holder)];
    const [byKey, index] = [id !== undefined, Number(key)];
    const length = Array.isArray(holder) ? holder.length : 0;
    let operation: Operation;
    if (op === 'remove') {
      operation = { op, path, old, ...(byKey && { at: index }) };
    } else if (op === 'move') {
      operation = { op, path, to: to % length, ...(byKey && { from: index }) };
    } else if (op === 'replace') {
      const row = { id: byKey ? id : (fresh += 1), b: brought };
      operation = { op, path, value: byKey || named ? row : brought, old };
    } else if (list) {
      const row = { id: (fresh += 1), a: brought };
      const at = to % (length + 1);
      operation = named
        ? { op, path: [...above, { key: row.id }], value: row, at }
        : { op, path: [...above, at], value: to % 2 === 0 ? row : brought };
    } else {
      operation = { op, path: [...above, `new${(fresh += 1)}`], value: named ? [{ id: 1, a: brought }] : brought };
    }
    patch.push(operation);
    current = applied([operation], current);
  }
  return [value, patch] as const;
});

test('law: a patch written by hand that says as much is undone too, if each row keeps the key it is named by', () => {
  let [keyed, long] = [0, 0];
  fc.assert(
    fc.property(written, ([value, patch]) => {
      const inverse = inverted(patch);
      assert.ok(isDeepStrictEqual(applied(inverse, applied(patch, value)), value), 'not undone');
      assert.deepEqual(inverted(inverse), patch);
      keyed += patch.some(({ path }) => path.some((segment) => typeof segment === 'object')) ? 1 : 0;
      long += patch.length > 5 ? 1 : 0;
    }),
    { numRuns: 1000 },
  );
  assertCovers('patches that name a row by its key', 1000, keyed, 0.68);
  assertCovers('patches of six operations or more', 1000, long, 0.37);
});

test('what gives a row another key is not undone: the inverse finds the rows by the keys they have in the end', () => {
  const rowsOf = (first: string, second: string): unknown => [
    { id: 1, n: first },
    { id: 2, n: second },
  ];
  const swapped = [1, 2].map((key): Operation => ({ op: 'replace', path: [{ key }, 'id'], value: 3 - key, old: key }));
  const result = applied(swapped, rowsOf('a', 'b'));
  assert.deepEqual(result, [
    { id: 2, n: 'a' },
    { id: 1, n: 'b' },
  ]);
  assert.deepEqual(applied(inverted(swapped), result), result);
  // By index, it is.
  const byIndex = [1, 2].map((id): Operation => ({ op: 'replace', path: [id - 1, 'id'], value: 3 - id, old: id }));
  assert.deepEqual(applied(byIndex, rowsOf('a', 'b')), result);
  assert.deepEqual(applied(inverted(byIndex), result), rowsOf('a', 'b'));
});

test('law: no patch fails to be undone but one that changes a key it names, or puts in another row that has it', () => {
  interface Row {
    readonly id: number;
    readonly n: number;
  }
  interface Step {
    readonly kind: 'field' | 'key' | 'remove' | 'add' | 'replace' | 'move';
    readonly at: number;
    readonly to: number;
    readonly id: number;
    readonly byKey: boolean;
  }
  const drawnStep: fc.Arbitrary<Step> = fc.record({
    kind: fc.constantFrom('field', 'key', 'remove', 'add', 'replace', 'move'),
    at: fc.nat(),
    to: fc.nat(),
    id: fc.integer({ min: 1, max: 4 }),
    byKey: fc.boolean(),
  });
  const list: readonly Row[] = [1, 2, 3].map((id) => ({ id, n: 0 }));
  const operationOf = (current: readonly Row[], { kind, at, to, id, byKey }: Step): Operation => {
    const index = at % current.length;
    const old = current[index]!;
    const row = { id: byKey && kind === 'replace' ? old.id : id, n: to };
    const place = byKey ? { key: kind === 'add' ? id : old.id } : index;
    switch (kind) {
      case 'field':
        return { op: 'replace', path: [place, 'n'], value: to, old: old.n };
      case 'key':
        return { op: 'replace', path: [place, 'id'], value: id, old: old.id };
      case 'remove':
        return { op: 'remove', path: [place], old, ...(byKey && { at: index }) };
      case 'add':
        return { op: 'add', path: [place], value: row, ...(byKey && { at: index }) };
      case 'replace':
        return { op: 'replace', path: [place], value: row, old };
      default:
        return { op: 'move', path: [place], to: to % current.length, ...(byKey && { from: index }) };
    }
  };
  let [changed, putIn] = [0, 0];
  const law = fc.property(fc.array(drawnStep, { minLength: 2, maxLength: 5 }), (steps) => {
    const patch: Operation[] = [];
    let current = list;
    const [named, given, brought] = [new Set<unknown>(), new Set<unknown>(), new Set<unknown>()];
    for (const step of steps) {
      if (current.length === 0) {
        break;
      }
      const operation = operationOf(current, step);
      const { id } = current[step.at % current.length]!;
      const result = apply([...patch, operation], list, BY_KEY);
      // A step that asks for a key that names two rows, or none, is no part of the patch.
      if (!result.ok) {
        continue;
      }
      patch.push(operation);
      current = result.value as readonly Row[];
      if (typeof operation.path[0] === 'object') {
        named.add(operation.path[0].key);
      }
      if (step.kind === 'key') {
        given.add(id).add(step.id);
      } else if (!step.byKey && (step.kind === 'add' || step.kind === 'replace')) {
        brought.add(step.id);
      }
    }
    const back = apply(inverted(patch), current, BY_KEY);
    if (!back.ok || !isDeepStrictEqual(back.value, list)) {
      const [isChanged, isPutIn] = [given, brought].map((keys) => [...keys].some((key) => named.has(key)));
      assert.ok(isChanged || isPutIn, `not undone: ${JSON.stringify(patch)}`);
      changed += isPutIn ? 0 : 1;
      putIn += isChanged ? 0 : 1;
    }
  });
  fc.assert(law, { numRuns: 5000, seed: 1 });
  assert.ok(changed > 50 && putIn > 5, `${changed} by a key changed alone, ${putIn} by a row put in alone`);
});

test('a reversible patch says what it takes out, and from where', () => {
  const [one, two, three, four] = [{ id: 1 }, { id: 2, n: 1 }, { id: 3 }, { id: 4 }];
  const a = { list: [one, two, three], tags: ['x'], old: undefined };
  const b = { list: [three, { id: 2, n: 2 }, four], tags: [] };
  const patch = diff<unknown>(a, b, { ...BY_KEY, reversible: true });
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
    const result: unknown = invert([first, operation as Operation]);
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
