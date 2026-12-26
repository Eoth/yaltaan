import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { ReadableNode } from '@yaltaan/core/reactive';
import { fc } from '@yaltaan/testing';

import { createOrder, type OrderLine } from './live-order.ts';

function follow<T>(node: ReadableNode<T>): T[] {
  const seen: T[] = [];
  node.subscribe(() => seen.push(node.get()));
  return seen;
}

test('a screen is told once per change of what it shows, and never of half a tariff', () => {
  const order = createOrder(5000);
  const totals = follow(order.goodsCents);
  const shipping = follow(order.shipsFree);
  const desk = order.add(1, 4000);
  const lamp = order.add(2, 400);
  lamp.quantity.set(3);
  order.reprice((cents) => cents / 2);
  order.remove(desk);
  assert.deepEqual(totals, [4000, 4800, 5200, 2600, 600]);
  assert.deepEqual(shipping, [true, false]);
  desk.quantity.set(9);
  assert.equal(order.goodsCents.get(), 600);
  assert.equal(totals.length, 5);
});

test('whatever is added, typed and removed, the total is that of the lines left', () => {
  const step = fc.record({ kind: fc.constantFrom('add', 'type', 'remove'), at: fc.nat(9), count: fc.nat(20) });
  fc.assert(
    fc.property(fc.array(step, { maxLength: 30 }), fc.boolean(), (steps, watched) => {
      const order = createOrder(5000);
      const totals = watched ? follow(order.goodsCents) : [];
      let kept: { line: OrderLine; count: number }[] = [];
      for (const { kind, at, count } of steps) {
        const target = kept[at % Math.max(kept.length, 1)];
        if (kind === 'add') {
          kept.push({ line: order.add(count, 100 + at), count });
        } else if (target && kind === 'type') {
          target.line.quantity.set(count);
          target.count = count;
        } else if (target) {
          order.remove(target.line);
          kept = kept.filter((each) => each !== target);
        }
        const expected = kept.reduce((sum, { line, count: typed }) => sum + typed * line.unitCents.get(), 0);
        assert.equal(order.goodsCents.get(), expected);
        assert.equal(totals.at(-1) ?? order.goodsCents.get(), expected);
        assert.equal(order.shipsFree.get(), expected >= 5000);
        assert.deepEqual(
          order.lines.get(),
          kept.map(({ line }) => line),
        );
      }
    }),
  );
});
