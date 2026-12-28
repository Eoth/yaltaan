// The elements that a list names by their keys, found again in an array read from its start after each operation, and
// the moves of `order.ts` against the length of a longest increasing subsequence, found the slow way.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fc } from '@yaltaan/testing';

import { List, NONE, SEVERAL } from './list.ts';
import { moves } from './order.ts';

interface Cell {
  key: number;
}
const keyOf = (element: unknown): unknown => (element as Cell).key;

const steps = fc.record({
  kind: fc.constantFrom('insert', 'drop', 'move', 'replace', 'enter', 'enter by key'),
  at: fc.nat(),
  to: fc.nat(),
  value: fc.integer({ min: 0, max: 12 }),
});

test('law: a key finds the one element that has it now, wherever it went, and none when several have it', () => {
  fc.assert(
    fc.property(
      fc.array(fc.integer({ min: 0, max: 12 }), { maxLength: 8 }),
      fc.array(steps, { maxLength: 20, size: 'max' }),
      (keys, drawn) => {
        const array = keys.map((key): Cell => ({ key }));
        const list = new List(array, keyOf);
        const expected = (key: number): number =>
          array.filter((cell) => cell.key === key).length > 1 ? SEVERAL : array.findIndex((cell) => cell.key === key);
        list.find(0);
        for (const { kind, at, to, value } of drawn) {
          const index = at % Math.max(array.length, 1);
          if (kind === 'insert' || array.length === 0) {
            array.splice(at % (array.length + 1), 0, { key: value });
            list.insert(at % array.length, array[at % array.length]);
          } else if (kind === 'move') {
            const [moved] = array.splice(index, 1);
            array.splice(to % (array.length + 1), 0, moved!);
            list.move(index, to % array.length);
          } else if (kind === 'replace') {
            array[index] = { key: value };
            list.replace(index, array[index]);
          } else if (kind === 'drop') {
            array.splice(index, 1);
            list.drop(index);
          } else {
            // Several may be changed before a key is asked for.
            const old = array[index]!.key;
            const named = kind === 'enter by key' && list.find(old) === index;
            list.enter(index, named);
            array[index]!.key = value;
            if (named) {
              // Its name for as long as nothing else is done.
              assert.equal(list.find(old), index);
            } else if (to % 2 === 0) {
              continue;
            }
          }
          for (const key of [value, to % 13]) {
            // Another key first: the one of the element entered last would name it still.
            list.find(-1);
            assert.equal(list.find(key), expected(key));
          }
        }
        assert.deepEqual(list.copy, array);
      },
    ),
    { numRuns: 2000 },
  );
});

test('the key of an element is read once until it changes, and not from null, undefined nor a hole', () => {
  const asked: unknown[] = [];
  const row = { id: 1 };
  const list = new List([null, , undefined, row, { id: 2 }], (element) => {
    asked.push(element);
    return (element as { id: unknown }).id;
  });
  assert.equal(list.find(1), 3);
  assert.equal(list.find(undefined), NONE);
  list.move(3, 0);
  assert.equal(list.find(1), 0);
  list.enter(0, true);
  list.put(0, { id: 9 });
  assert.equal(list.find(1), 0);
  assert.deepEqual(asked.splice(0), [row, { id: 2 }]);
  assert.equal(list.find(9), 0);
  assert.equal(list.find(1), NONE);
  assert.equal(list.find(2), 4);
  assert.deepEqual(asked.splice(0), [{ id: 9 }]);
  list.replace(0, { id: 3 });
  assert.equal(list.find(9), NONE);
  assert.equal(list.find(3), 0);
  assert.deepEqual(asked, [{ id: 3 }]);
  assert.equal(new List([row], undefined).find(1), NONE);
  const sparse = new List(Array(1), keyOf);
  Object.setPrototypeOf(sparse.copy, [{ key: 1 }]);
  assert.equal(sparse.find(1), NONE);
});

/** The length of a longest increasing subsequence, in the square of the length. */
function longest(order: readonly number[]): number {
  const lengths: number[] = [];
  order.forEach((rank, position) => {
    lengths.push(1 + Math.max(0, ...lengths.filter((_, before) => order[before]! < rank && before < position)));
  });
  return Math.max(0, ...lengths);
}

test('law: the moves put a list in its order, each from where the element is, and no fewer could', () => {
  const orders = fc
    .integer({ min: 0, max: 14 })
    .chain((length) => fc.shuffledSubarray([...Array(length).keys()], { minLength: length }));
  fc.assert(
    fc.property(orders, (order) => {
      const list = order.toSorted((a, b) => a - b);
      let count = 0;
      moves(order, (position, from, to) => {
        count += 1;
        assert.equal(list[from], order[position]);
        list.splice(to, 0, ...list.splice(from, 1));
        assert.equal(list[to], order[position]);
      });
      assert.deepEqual(list, order);
      assert.equal(count, order.length - longest(order));
    }),
    { numRuns: 2000 },
  );
});
