import assert from 'node:assert/strict';
import { test } from 'node:test';

import { packingSlip } from './packing-slip.ts';

test('the printer receives only packing fields, including on the second line', () => {
  const order = {
    reference: 'R7',
    customer: 'Ada',
    note: 'Invoice paid',
    items: [
      { sku: 'A', shelf: '3', quantity: 2, cost: 50 },
      { sku: 'B', shelf: '2', quantity: 1, cost: 80, supplier: 'Central' },
    ],
  };
  assert.deepEqual(packingSlip(order), {
    reference: 'R7',
    items: [
      { sku: 'A', shelf: '3', quantity: 2 },
      { sku: 'B', shelf: '2', quantity: 1 },
    ],
  });
});
