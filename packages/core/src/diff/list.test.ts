// The elements that a list names by their keys, found again in an array read from its start after each operation, and
// the moves of `order.ts` against the length of a longest increasing subsequence, found the slow way.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fc } from '@yaltaan/testing';

import { List, NONE, SEVERAL } from './list.ts';
import { moves } from './order.ts';

const itself = (element: unknown): unknown => element;

const steps = fc.record({
  kind: fc.constantFrom('insert', 'drop', 'move', 'replace'),
  at: fc.nat(),
  to: fc.nat(),
  value: fc.integer({ min: 0, max: 30 }),
});

test('law: an element is found by its key wherever it went, and one of two with the same key never is', () => {
  fc.assert(
    fc.property(
      fc.array(fc.integer({ min: 0, max: 12 }), { maxLength: 8 }),
      fc.array(steps, { maxLength: 20, size: 'max' }),
      (elements, drawn) => {
        const array = elements.slice();
        const list = new List(elements, itself);
        // The keys that two elements have had at once, since the keys are read.
        const twice = new Set<number>();
        list.find(0);
        const note = (): void => array.forEach((key, at) => array.indexOf(key) !== at && twice.add(key));
        note();
        for (const { kind, at, to, value } of drawn) {
          const index = at % Math.max(array.length, 1);
          if (kind === 'insert' || array.length === 0) {
            array.splice(at % (array.length + 1), 0, value);
            list.insert(at % array.length, value);
          } else if (kind === 'move') {
            const [moved] = array.splice(index, 1);
            array.splice(to % (array.length + 1), 0, moved!);
            list.move(index, to % array.length);
          } else if (kind === 'replace') {
            array[index] = value;
            list.replace(index, value);
          } else {
            array.splice(index, 1);
            list.drop(index);
          }
          note();
          for (const key of [value, to % 13]) {
            const found = twice.has(key) ? SEVERAL : array.indexOf(key);
            assert.equal(list.find(key), found);
          }
        }
        assert.deepEqual(list.copy, array);
      },
    ),
    { numRuns: 1000 },
  );
});

test('the key of an element is read once, and not from null, undefined nor a hole', () => {
  const asked: unknown[] = [];
  const row = { id: 1 };
  const list = new List([null, , undefined, row, { id: 2 }], (element) => {
    asked.push(element);
    return (element as { id: unknown }).id;
  });
  assert.equal(list.find(1), 3);
  list.put(3, { id: 9 });
  assert.equal(list.find(9), NONE);
  assert.equal(list.find(1), 3);
  assert.equal(list.find(undefined), NONE);
  list.move(3, 0);
  assert.equal(list.find(1), 0);
  list.replace(0, { id: 3 });
  assert.equal(list.find(1), NONE);
  assert.equal(list.find(3), 0);
  assert.deepEqual(asked, [row, { id: 2 }, { id: 3 }]);
  assert.equal(new List([row], undefined).find(1), NONE);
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
