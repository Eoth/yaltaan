// The laws of `diff` and `apply` on arrays, by index and by key. What `diff` finds is judged by
// `util.isDeepStrictEqual`; what `apply` does, by a model that changes a deep copy of JSON in place, `splice` for each
// operation of an array.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { assertCovers, fc } from '@yaltaan/testing';

import { equal } from '../equal/index.ts';
import type { Path } from '../path/index.ts';
import { apply, diff, invert, type Operation, type Patch, type PatchIssue } from './index.ts';

interface Row {
  readonly id?: unknown;
  readonly [field: string]: unknown;
}
const keyOf = (element: unknown): unknown => (element as Row).id;
const BY_KEY = { keyOf };
const HOLE = Symbol('hole');

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

function deepFreeze<T>(value: T): T {
  if (isObject(value) && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

function applied(patch: readonly Operation[], value: unknown, options = {}): unknown {
  const result = apply(value, patch, options);
  assert.ok(result.ok, result.ok ? '' : result.error.code);
  return result.value;
}

/** An array of these, a hole for each `HOLE`. */
function holed(elements: readonly unknown[]): unknown[] {
  const array = [...elements];
  elements.forEach((element, index) => element === HOLE && delete array[index]);
  return array;
}

const leaves = fc.constantFrom<unknown>(0, 1, 2, 'a', null, undefined, Number.NaN);
const rowOf =
  (held: fc.Arbitrary<unknown>) =>
  (id: unknown): fc.Arbitrary<unknown> =>
    fc.record({ id: fc.constant(id), a: held, b: leaves }, { requiredKeys: ['id'], noNullPrototype: true });
/** Rows whose ids are most often there and different, down to lists of rows in rows, and lists of anything. */
const lists = (depth: number): fc.Arbitrary<unknown[]> => {
  const held = depth === 0 ? leaves : fc.oneof(leaves, lists(depth - 1));
  const ids = fc.uniqueArray(fc.integer({ min: 0, max: 8 }), { maxLength: 7, size: 'max' });
  const objects = ids.map((all) => all.map((n) => ({ n })));
  return fc.oneof(
    { weight: 6, arbitrary: ids.chain((all) => fc.tuple(...all.map(rowOf(held)))) },
    { weight: 1, arbitrary: objects.chain((all) => fc.tuple(...all.map(rowOf(held)))) },
    { weight: 1, arbitrary: fc.array(fc.constantFrom(0, 1, 2, undefined).chain(rowOf(held)), { maxLength: 4 }) },
    { weight: 2, arbitrary: fc.array(held, { maxLength: 6, size: 'max' }) },
    { weight: 1, arbitrary: fc.array(fc.oneof(held, fc.constant(HOLE)), { maxLength: 4 }).map(holed) },
  );
};
/** A list, and another one drawn apart or made of its elements: some out, some in, some elsewhere. */
const pairs = lists(1).chain((a) => {
  const edited = fc
    .tuple(
      fc.shuffledSubarray(a, { minLength: a.length >> 1 }),
      fc.array(fc.integer({ min: 9, max: 12 }).chain(rowOf(leaves))),
      fc.nat({ max: 7 }),
    )
    .map(([kept, more, at]): [unknown[], unknown[]] => [a, kept.toSpliced(at, 0, ...more.slice(0, 2))]);
  return fc.oneof({ weight: 1, arbitrary: fc.tuple(fc.constant(a), lists(1)) }, { weight: 3, arbitrary: edited });
});
const options = fc.constantFrom({}, BY_KEY, BY_KEY);

test('law: the patch from a to b makes b of a, and is empty when they are equal, and only then', () => {
  let moved = 0;
  fc.assert(
    fc.property(pairs, options, ([a, b], how) => {
      const patch = deepFreeze(diff(deepFreeze(a), deepFreeze(b), { ...how, equality: 'SameValue' }));
      moved += patch.some(({ op }) => op === 'move') ? 1 : 0;
      assert.ok(isDeepStrictEqual(applied(patch, a, how), b), 'not b');
      assert.equal(patch.length === 0, equal(a, b));
      assert.deepEqual(diff(a, structuredClone(a), how), []);
    }),
    { numRuns: 2000 },
  );
  assertCovers('patches that move an element', 2000, moved, 0.125);
});

test('law: patches put end to end do what they do one after the other, by index as by key', () => {
  // Rows of few ids, often shared or missing, so that a list goes from one way to the other: two fields make a key.
  const pair = (element: unknown): unknown => {
    const { a, b } = element as Row;
    return a === undefined ? undefined : `${String(a)}:${String(b)}`;
  };
  const few = fc.integer({ min: 0, max: 2 });
  const row = fc.record({ id: few, a: few, b: few, q: few }, { requiredKeys: ['q'], noNullPrototype: true });
  const states = fc.array(fc.array(row, { maxLength: 4 }), { minLength: 3, maxLength: 6 });
  let mixed = 0;
  fc.assert(
    fc.property(states, fc.constantFrom(keyOf, pair), (drawn, by) => {
      const how = { keyOf: by, reversible: true };
      const patches = drawn.slice(1).map((state, index) => diff(drawn[index]!, state, how));
      const joined = patches.flat();
      const ways = new Set(joined.map(({ path }) => typeof path[0]));
      mixed += ways.size === 2 ? 1 : 0;
      assert.deepEqual(applied(joined, drawn[0], how), drawn.at(-1));
      const undone = invert(joined);
      assert.ok(undone.ok);
      assert.deepEqual(applied(undone.value, drawn.at(-1), how), drawn[0]);
    }),
    { numRuns: 3000 },
  );
  assertCovers('patches that name rows both ways', 3000, mixed, 0.3);
});

test('law: each operation is needed, and no path is longer than what it changes is deep', () => {
  fc.assert(
    fc.property(pairs, options, ([a, b], how) => {
      const patch = diff(a, b, how);
      patch.forEach((_, left) => {
        const others = apply(
          a,
          patch.filter((__, index) => index !== left),
          how,
        );
        assert.ok(!others.ok || !equal(others.value, b));
      });
      assert.ok(patch.every(({ path }) => path.length <= 5));
    }),
    { numRuns: 500 },
  );
});

test('law: an element that no operation goes through keeps its reference, wherever it goes', () => {
  fc.assert(
    fc.property(pairs, ([a, b]) => {
      const patch = diff(a, b, BY_KEY);
      const result = applied(patch, a, BY_KEY) as unknown[];
      if (patch.some(({ path }) => typeof path[0] !== 'object')) {
        return;
      }
      const changed = new Set(patch.filter(({ op, path }) => op !== 'move' || path.length > 1).map(keyIn));
      for (const element of a.filter((held) => isObject(held) && !changed.has(held['id']))) {
        assert.ok(result.includes(element));
      }
    }),
    { numRuns: 500 },
  );
  function keyIn({ path }: Operation): unknown {
    return (path[0] as { readonly key: unknown }).key;
  }
});

test('law: elements put in or taken out together, among others that stay, are the only ones named', () => {
  fc.assert(
    fc.property(
      fc.array(fc.oneof(leaves, fc.record({ a: leaves })), { maxLength: 8 }),
      fc.array(fc.string({ minLength: 2 }), { minLength: 1, maxLength: 4 }),
      fc.nat({ max: 8 }),
      (list, added, drawn) => {
        const at = Math.min(drawn, list.length);
        const longer = list.toSpliced(at, 0, ...added);
        const indexes = added.map((_, index) => at + index);
        assert.deepEqual(
          diff(list, longer),
          indexes.map((index) => ({ op: 'add', path: [index], value: longer[index] })),
        );
        assert.deepEqual(
          diff(longer, list),
          indexes.reverse().map((index) => ({ op: 'remove', path: [index] })),
        );
      },
    ),
  );
});

/**
 * What an operation does, by the letter, to a deep copy of the value; or the position of the first it cannot do. A key
 * names the one element that has it when the operation is done.
 */
function model(patch: readonly Operation[], value: unknown): { value: unknown } | { failed: number } {
  const root: Record<string, unknown> = { value: JSON.parse(JSON.stringify(value)) };
  const indexIn = (list: unknown, segment: unknown): number | undefined => {
    if (!Array.isArray(list)) {
      return undefined;
    }
    if (typeof segment === 'number') {
      return segment;
    }
    if (!isObject(segment)) {
      return undefined;
    }
    const has = (element: unknown): boolean => isObject(element) && element['id'] === segment['key'];
    return segment['key'] === undefined || list.filter(has).length > 1 ? undefined : list.findIndex(has);
  };
  const entered = (holder: unknown, segment: unknown): unknown => {
    const key = Array.isArray(holder) ? indexIn(holder, segment) : segment;
    return isObject(holder) && key !== undefined && typeof key !== 'object' && Object.hasOwn(holder, key as string)
      ? holder[key as string]
      : undefined;
  };
  const done = (operation: Operation): boolean => {
    const path = ['value', ...operation.path];
    const last = path.pop();
    const holder = path.reduce(entered, root as unknown);
    if (!Array.isArray(holder)) {
      if (!isObject(holder) || typeof last !== 'string' || operation.op === 'move') {
        return false;
      }
      const there = Object.hasOwn(holder, last);
      if (operation.op === 'add' ? there : !there || (operation.op === 'remove' && holder === root)) {
        return false;
      }
      if (operation.op === 'remove') {
        delete holder[last];
      } else {
        holder[last] = structuredClone(operation.value);
      }
      return true;
    }
    const named = isObject(last);
    const index = indexIn(holder, last);
    if (index === undefined) {
      return false;
    }
    const brought = operation.op === 'add' || operation.op === 'replace' ? structuredClone(operation.value) : undefined;
    if (named && 'value' in operation && !(isObject(brought) && brought['id'] === last['key'])) {
      return false;
    }
    if (operation.op === 'add') {
      const at = named ? operation.at! : index;
      if ((named && index !== -1) || at > holder.length) {
        return false;
      }
      holder.splice(at, 0, brought);
    } else if (index < 0 || index >= holder.length) {
      return false;
    } else if (operation.op === 'remove') {
      holder.splice(index, 1);
    } else if (operation.op === 'replace') {
      holder[index] = brought;
    } else if (operation.to >= holder.length) {
      return false;
    } else {
      holder.splice(operation.to, 0, ...holder.splice(index, 1));
    }
    return true;
  };
  const failed = patch.findIndex((operation) => !done(operation));
  return failed === -1 ? { value: root['value'] } : { failed };
}

/** Each place of a value: through an array by index, and by key where an element has an id. */
function* placesOf(value: unknown, path: Path = []): Generator<[Path, unknown]> {
  yield [path, value];
  if (Array.isArray(value)) {
    for (const [index, element] of value.entries()) {
      yield* placesOf(element, [...path, index]);
      if (isObject(element) && element['id'] !== undefined) {
        yield* placesOf(element, [...path, { key: element['id'] }]);
      }
    }
  } else if (isObject(value)) {
    for (const key of Object.keys(value).filter((name) => name !== 'id')) {
      yield* placesOf(value[key], [...path, key]);
    }
  }
}

const jsonRow = fc.record(
  { id: fc.integer({ min: 0, max: 5 }), a: fc.constantFrom(0, 1, 'a', null) },
  { noNullPrototype: true },
);
const jsonLists = fc.array(fc.oneof({ weight: 4, arbitrary: jsonRow }, { weight: 1, arbitrary: fc.integer() }), {
  maxLength: 6,
  size: 'max',
});
const json = fc.oneof(
  fc.record({ list: jsonLists, row: jsonRow }, { noNullPrototype: true }),
  jsonLists.map((list) => [...list, { id: 6, rows: list }]),
);
const draws = fc.record({
  op: fc.constantFrom('add', 'add', 'remove', 'replace', 'move', 'move'),
  value: fc.oneof({ weight: 3, arbitrary: jsonRow }, { weight: 1, arbitrary: jsonLists }),
  place: fc.nat(),
  at: fc.nat({ max: 7 }),
  named: fc.boolean(),
});

/** A patch whose operations mostly find the place they ask for, in what the ones before them leave. */
const drifting = fc
  .tuple(json, fc.array(draws, { maxLength: 8, size: 'max' }))
  .map(([value, drawn]): [unknown, readonly Operation[]] => {
    const patch: Operation[] = [];
    let current: { value: unknown } = { value };
    for (const { op, value: brought, place, at, named } of drawn) {
      const inArray = (path: Path): boolean => typeof path.at(-1) === 'number' || isObject(path.at(-1));
      const places = [...placesOf(current.value)].filter(([path, held]) =>
        op === 'add' ? Array.isArray(held) : op !== 'move' || inArray(path),
      );
      if (places.length === 0) {
        continue;
      }
      const [path] = places[place % places.length]!;
      const last = path[path.length - 1];
      const id = isObject(brought) && !Array.isArray(brought) ? brought['id'] : 0;
      const drawnOperation: Record<string, unknown> =
        op === 'remove'
          ? { op, path }
          : op === 'move'
            ? { op, path, to: at }
            : op === 'replace'
              ? { op, path, value: isObject(last) && named ? { id: last['key'], a: 9 } : brought }
              : named
                ? { op, path: [...path, { key: id }], at, value: brought }
                : { op, path: [...path, at], value: brought };
      const operation = drawnOperation as unknown as Operation;
      const next = model([operation], current.value);
      // One that cannot be done ends most patches: one in four is left in.
      if ('value' in next || place % 4 === 0) {
        patch.push(operation);
      }
      current = 'value' in next ? next : current;
    }
    return [value, patch];
  });

test('law: a patch drawn at random does what the model does, or stops at the same operation', () => {
  let [done, stopped] = [0, 0];
  fc.assert(
    fc.property(drifting, ([value, patch]) => {
      const result = apply(deepFreeze(value), deepFreeze(patch), BY_KEY);
      const expected = model(patch, value);
      if ('failed' in expected) {
        stopped += 1;
        assert.ok(!result.ok);
        const { error } = result;
        const at = error.code === 'diff.malformed' ? error.path[0] : error.params.operation;
        assert.equal(at, expected.failed);
      } else {
        done += patch.length > 3 ? 1 : 0;
        assert.deepEqual(result, { ok: true, value: expected.value });
      }
    }),
    { numRuns: 2000 },
  );
  assertCovers('patches of four operations or more, all done', 2000, done, 0.118);
  assertCovers('patches stopped', 2000, stopped, 0.334);
});

test('a list compared by key names its rows, says which moved, and how the others changed', () => {
  const a = [
    { id: 'a', qty: 1 },
    { id: 'b', qty: 2 },
    { id: 'c', qty: 3 },
    { id: 'd', qty: 4 },
  ];
  const b = [a[3], { id: 'e', qty: 5 }, a[0], { id: 'c', qty: 30 }];
  const patch = diff({ rows: a }, { rows: b }, BY_KEY);
  assert.deepEqual(patch, [
    { op: 'replace', path: ['rows', { key: 'c' }, 'qty'], value: 30 },
    { op: 'remove', path: ['rows', { key: 'b' }] },
    { op: 'move', path: ['rows', { key: 'd' }], to: 0 },
    { op: 'add', path: ['rows', { key: 'e' }], value: b[1], at: 1 },
  ]);
  assert.deepEqual(applied(JSON.parse(JSON.stringify(patch)) as Patch, { rows: a }, BY_KEY), { rows: b });
  // The same rows by index: those of the same index are compared.
  assert.deepEqual(diff(a.slice(0, 2), [{ id: 'a', qty: 9 }, { id: 'z', qty: 2 }, 7]), [
    { op: 'replace', path: [0, 'qty'], value: 9 },
    { op: 'replace', path: [1, 'id'], value: 'z' },
    { op: 'add', path: [2], value: 7 },
  ]);
});

test('a list where an element has no key, or two have the same, is compared by index', () => {
  const row = (id: unknown, a = 0): Row => ({ id, a });
  const lists: readonly [unknown[], unknown[]][] = [
    [[row(1)], [row(2)]],
    [
      [row(1), row(1)],
      [row(1), row(2)],
    ],
    [
      [row(1), row(2)],
      [row(2), row(2)],
    ],
    [
      [row(1), row(2)],
      [row(2), row(undefined)],
    ],
    [
      [row(1), row(2)],
      [row(2), null],
    ],
    [
      [row(1), undefined],
      [row(2), row(1)],
    ],
    [
      [row(1), 'a'],
      [row(2), row(1)],
    ],
  ];
  assert.deepEqual(
    lists.map(([a, b]) => diff(a, b, BY_KEY).every(({ path }) => typeof path[0] === 'object')),
    [true, false, false, false, false, false, false],
  );
  // An object is the same as itself only, and so is a function: two equal rows would have two keys.
  for (const id of [{ n: 1 }, [1], new Date(0), () => 1, Object(1)] as const) {
    assert.deepEqual(diff([row(id)], [row(id, 1)], BY_KEY), [{ op: 'replace', path: [0, 'a'], value: 1 }]);
  }
  for (const id of [null, '', false, 0, 1n, Symbol('s')]) {
    assert.deepEqual(diff([row(id)], [row(id, 1)], BY_KEY), [{ op: 'replace', path: [{ key: id }, 'a'], value: 1 }]);
  }
  // Keys are told apart as a Map does.
  assert.deepEqual(diff([row(Number.NaN)], [row(Number.NaN, 1)], BY_KEY), [
    { op: 'replace', path: [{ key: Number.NaN }, 'a'], value: 1 },
  ]);
  // A list of texts has them for keys, if told so.
  assert.deepEqual(diff(['a', 'b', 'c'], ['c', 'a', 'b'], { keyOf: (tag) => tag }), [
    { op: 'move', path: [{ key: 'c' }], to: 0 },
  ]);
});

test('what two lists end with is told the same as `equal` is told', () => {
  const [a, b] = [
    [1, 0, Number.NaN],
    [1, 'in', -0, Number.NaN],
  ];
  assert.deepEqual(diff(a, b), [{ op: 'add', path: [1], value: 'in' }]);
  assert.deepEqual(diff(a, b, { equality: 'SameValue' }), [
    { op: 'replace', path: [1], value: 'in' },
    { op: 'add', path: [2], value: -0 },
  ]);
});

test('an array with a hole is replaced whole, and one that is applied to keeps its own', () => {
  const sparse = holed([1, HOLE, 3]);
  assert.deepEqual(diff(sparse, [1, undefined, 3]), [{ op: 'replace', path: [], value: [1, undefined, 3] }]);
  assert.deepEqual(diff({ a: [1, 2, 3] }, { a: sparse }), [{ op: 'replace', path: ['a'], value: sparse }]);
  assert.deepEqual(diff(sparse, holed([1, HOLE, 3])), []);
  assert.deepEqual(diff([undefined, 1], [undefined, 2]), [{ op: 'replace', path: [1], value: 2 }]);
  assert.deepEqual(applied([{ op: 'replace', path: [0], value: 9 }], sparse), holed([9, HOLE, 3]));
  assert.deepEqual(applied([{ op: 'add', path: [0], value: 9 }], sparse), holed([9, 1, HOLE, 3]));
  assert.deepEqual(applied([{ op: 'move', path: [2], to: 0 }], sparse), holed([3, 1, HOLE]));
  const past = holed([1, HOLE]);
  assert.deepEqual(applied([{ op: 'add', path: [2], value: 9 }], past), holed([1, HOLE, 9]));
});

/** What `apply` answers for one operation: the value, or the code of the issue and where it is. */
function answer(operation: unknown, value: unknown, how = {}): unknown {
  const result = apply(value, [operation] as readonly Operation[], how);
  if (result.ok) {
    return result.value;
  }
  const { code, path } = result.error;
  return code === 'diff.malformed' ? [code, ...path] : [code, result.error.params.index];
}

test('table: what each operation does in an array, by index and by key', () => {
  const rows = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 3 }];
  const [one, two, three, other] = rows as [Row, Row, Row, Row];
  const seven = { id: 7 };
  type Answers = readonly [Path, add: unknown, remove: unknown, replace: unknown, move: unknown];
  const missing = ['path.missing', 0];
  const conflict = ['diff.conflict', 0];
  const closed = ['path.not_traversable', 0];
  const table: readonly Answers[] = [
    [[0], [seven, ...rows], [two, three, other], [seven, two, three, other], [two, one, three, other]],
    [[3], [one, two, three, seven, other], [one, two, three], [one, two, three, seven], [one, other, two, three]],
    [[4], [...rows, seven], missing, missing, missing],
    [[5], missing, missing, missing, missing],
    [[2 ** 31], missing, missing, missing, missing],
    [[Number.MAX_SAFE_INTEGER], missing, missing, missing, missing],
    ...[-1, 0.5, Number.NaN, 2 ** 53, '0', 'length', null, true].map((segment): Answers => {
      return [[segment as number], closed, closed, closed, closed];
    }),
    [[{ key: 7 }], [one, seven, two, three, other], missing, missing, missing],
    [
      [{ key: 1 }],
      ['diff.malformed', 0, 'value'],
      [two, three, other],
      ['diff.malformed', 0, 'value'],
      [two, one, three, other],
    ],
    [[{ key: 3 }], conflict, conflict, conflict, conflict],
    [[{} as { key: unknown }], ['diff.malformed', 0, 'value'], missing, missing, missing],
  ];
  for (const [path, add, remove, replace, move] of table) {
    const shown = JSON.stringify(path);
    assert.deepEqual(answer({ op: 'add', path, value: seven, at: 1 }, rows, BY_KEY), add, `add ${shown}`);
    assert.deepEqual(answer({ op: 'remove', path }, rows, BY_KEY), remove, `remove ${shown}`);
    assert.deepEqual(answer({ op: 'replace', path, value: seven }, rows, BY_KEY), replace, `replace ${shown}`);
    assert.deepEqual(answer({ op: 'move', path, to: 1 }, rows, BY_KEY), move, `move ${shown}`);
  }
  const twin = { id: 1, twin: true };
  const cases: readonly [unknown, unknown][] = [
    [{ op: 'replace', path: [{ key: 1 }], value: twin }, [twin, two, three, other]],
    [{ op: 'add', path: [{ key: 1 }], value: twin, at: 0 }, conflict],
    [{ op: 'add', path: [{ key: 7 }], value: seven, at: 4 }, [...rows, seven]],
    [{ op: 'add', path: [{ key: 7 }], value: seven, at: 5 }, conflict],
    [{ op: 'add', path: [{ key: 7 }], value: null, at: 0 }, ['diff.malformed', 0, 'value']],
    [{ op: 'add', path: [{ key: undefined }], value: null, at: 0 }, ['diff.malformed', 0, 'value']],
    [{ op: 'move', path: [0], to: 3 }, [two, three, other, one]],
    [{ op: 'move', path: [0], to: 4 }, conflict],
    [{ op: 'move', path: [{ key: 2 }], to: 2 ** 40 }, conflict],
    [{ op: 'move', path: [], to: 0 }, closed],
    ...[undefined, -1, 0.5, '0', 2 ** 53].flatMap((index): [unknown, unknown][] => [
      [{ op: 'move', path: [0], to: index }, ['diff.malformed', 0, 'to']],
      [{ op: 'add', path: [{ key: 7 }], value: seven, at: index }, ['diff.malformed', 0, 'at']],
      [{ op: 'add', path: [0], value: seven, at: index }, [seven, ...rows]],
    ]),
    [{ op: 'replace', path: [{ key: 1 }, 'id'], value: 9 }, [{ id: 9 }, two, three, other]],
    [{ op: 'remove', path: [{ key: 7 }, 'id'] }, missing],
    [{ op: 'remove', path: [{ key: 3 }, 'id'] }, conflict],
    [{ op: 'add', path: [8, 'id'], value: 1 }, missing],
  ];
  for (const [operation, expected] of cases) {
    assert.deepEqual(answer(operation, rows, BY_KEY), expected, JSON.stringify(operation));
  }
  // Without `keyOf`, no key names an element; a record has none, nor an order.
  assert.deepEqual(answer({ op: 'remove', path: [{ key: 1 }] }, rows), closed);
  assert.deepEqual(answer({ op: 'remove', path: [{ key: 1 }] }, { 1: 1 }, BY_KEY), closed);
  assert.deepEqual(answer({ op: 'move', path: ['a'], to: 0 }, { a: 1 }), closed);
  assert.throws(() => apply(1, [], { keyOf: 'id' as never }), TypeError);
  assert.throws(() => diff(1, 1, { keyOf: 'id' as never }), TypeError);
});

test('an element entered by its key goes by it until an operation goes elsewhere', () => {
  const value = [{ id: 1, at: 0 }, { id: 2 }];
  const patch: readonly Operation[] = [
    { op: 'replace', path: [{ key: 1 }, 'id'], value: 2 },
    { op: 'replace', path: [{ key: 1 }, 'at'], value: 5 },
    { op: 'move', path: [{ key: 1 }], to: 1 },
  ];
  assert.deepEqual(applied(patch, value, BY_KEY), [{ id: 2 }, { id: 2, at: 5 }]);
  const elsewhere: readonly Operation[] = [
    { op: 'add', path: [0], value: { id: 3 } },
    { op: 'remove', path: [1] },
    { op: 'replace', path: [1], value: { id: 3 } },
    { op: 'replace', path: [1, 'at'], value: 5 },
    { op: 'move', path: [1], to: 0 },
  ];
  for (const operation of elsewhere) {
    const result = apply(value, [patch[0]!, operation, patch[1]!], BY_KEY);
    assert.equal(result.ok ? 'none' : result.error.code, 'path.missing', JSON.stringify(operation));
  }
  // A key made of two fields is another one while they change.
  const twoFields = (row: unknown): string => `${(row as Row)['a']}${(row as Row)['b']}`;
  const [a, b] = [[{ a: 'x', b: 'yz' }], [{ a: 'xy', b: 'z' }]];
  assert.deepEqual(applied(diff(a, b, { keyOf: twoFields }), a, { keyOf: twoFields }), b);
});

test('the key of an element is asked for once, and once more only when something inside has changed', () => {
  const value = Array.from({ length: 9 }, (_, id) => ({ id, n: 0 }));
  const readsOf = (patch: readonly Operation[]): number => {
    let reads = 0;
    const keyOf = (row: unknown): unknown => {
      reads += 1;
      return (row as Row)['id'];
    };
    assert.ok(apply(value, patch, { keyOf }).ok);
    return reads;
  };
  const moves = value.map(({ id }): Operation => ({ op: 'move', path: [{ key: id }], to: 8 - id }));
  const changes = value.map(({ id }): Operation => ({ op: 'replace', path: [{ key: id }, 'n'], value: 1 }));
  assert.equal(readsOf(moves), 9);
  // Each but the last, which no other operation follows.
  assert.equal(readsOf(changes), 9 + 8);
  assert.equal(readsOf([...changes, ...moves]), 9 + 9);
});

test('law: a patch of anything gives a result or an issue, never an exception, and pollutes nothing', () => {
  const segment = fc.oneof(
    fc.constantFrom<unknown>(0, 1, 1e9, -1, 'a', 'id', '__proto__', 'constructor', 'length', null, { key: 1 }, {}),
    fc.anything({ maxDepth: 1 }),
  );
  const operation = fc.record(
    {
      op: fc.constantFrom('add', 'remove', 'replace', 'move', 'test'),
      path: fc.oneof({ weight: 9, arbitrary: fc.array(segment, { maxLength: 3 }) }, { weight: 1, arbitrary: segment }),
      value: fc.oneof(fc.anything({ maxDepth: 1 }), fc.constant({ id: 1 })),
      at: fc.constantFrom<unknown>(0, 1, 1e9, -1, '0'),
      to: fc.constantFrom<unknown>(0, 1, 1e9, -1, '0'),
    },
    { requiredKeys: ['op', 'path'] },
  );
  const codes: Record<PatchIssue['code'] | 'none', number> = {
    'diff.conflict': 0,
    'diff.malformed': 0,
    'path.forbidden_segment': 0,
    'path.missing': 0,
    'path.not_traversable': 0,
    none: 0,
  };
  const value = deepFreeze({ a: [{ id: 1 }, null, { id: 2, a: [0] }], id: 1 });
  const before = Reflect.ownKeys(Object.prototype).length;
  fc.assert(
    fc.property(fc.array(operation, { maxLength: 4 }), fc.boolean(), (patch, inList) => {
      const result = apply(inList ? value.a : value, patch as readonly Operation[], BY_KEY);
      codes[result.ok ? 'none' : result.error.code] += 1;
    }),
    { numRuns: 2000 },
  );
  assert.equal(Reflect.ownKeys(Object.prototype).length, before);
  assert.ok(Object.values(codes).every((count) => count > 0));
});
