import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkShipment } from './check-shipment.ts';

test('a confirmed manifest identifies both duplicates and the missing label, even with lazy rows', () => {
  const parcels = [
    { id: 'blue', sent: true, tracking: 'AU' },
    { id: 'red', sent: true, tracking: '' },
    { id: 'green', sent: true, tracking: 'AU' },
    { id: 'yellow', sent: false, tracking: '' },
  ];
  const first = parcels[0]!;
  let reads = 0;
  Object.defineProperty(parcels, 0, { get: () => (++reads <= 2 ? first : assert.fail('parcel fetched again')) });
  assert.deepEqual(checkShipment('draft', parcels), []);
  assert.deepEqual(checkShipment('confirmed', parcels), [
    { code: 'rules.required_if', path: ['parcels', { key: 'red', index: 1 }, 'tracking'] },
    { code: 'rules.unique', path: ['parcels', { key: 'blue', index: 0 }, 'tracking'] },
    { code: 'rules.unique', path: ['parcels', { key: 'green', index: 2 }, 'tracking'] },
  ]);
  assert.equal(reads, 2);
});
