import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fc, TestClock } from '@yaltaan/testing';

import { createStockReader } from './stock.ts';

test('a late read before a sale cannot refill the shelf after it', async () => {
  await fc.assert(
    fc.asyncProperty(fc.string(), fc.integer({ min: 1 }), fc.boolean(), async (sku, stock, oldFirst) => {
      const reads: string[] = [];
      const finish: ((value: number) => void)[] = [];
      const { available, sold } = createStockReader((key) => {
        reads.push(key);
        return new Promise<number>((resolve) => finish.push(resolve));
      }, new TestClock());
      const first = available(sku);
      const second = available(sku);
      assert.deepEqual(reads, [sku]);
      sold(sku);
      const next = available(sku);
      assert.deepEqual(reads, [sku, sku]);
      if (oldFirst) {
        finish[0]!(stock);
        await first;
      }
      finish[1]!(stock - 1);
      assert.equal(await next, stock - 1);
      if (!oldFirst) finish[0]!(stock);
      assert.deepEqual(await Promise.all([first, second]), [stock, stock]);
      assert.equal(await available(sku), stock - 1);
      assert.equal(reads.length, 2);
    }),
  );
});
