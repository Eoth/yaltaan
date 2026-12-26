import assert from 'node:assert/strict';
import { test } from 'node:test';

import { reorderStock } from './reorder-stock.ts';

test('a restock order respects the cutoff tie and stops on a duplicate even outside the order', () => {
  const counts = [
    { code: 'rice', target: 10, onHand: 8 },
    { code: 'tea', target: 5, onHand: 7 },
    { code: 'oil', target: 3, onHand: 1 },
    { code: 'flour', target: 12, onHand: 1 },
  ];
  assert.deepEqual(reorderStock(counts, 2), {
    order: [
      { code: 'flour', quantity: 11 },
      { code: 'rice', quantity: 2 },
    ],
  });
  assert.deepEqual(reorderStock([...counts, counts[1]!], 2), { duplicateLines: [2, 5] });
});
