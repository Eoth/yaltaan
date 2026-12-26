import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fc, TestClock, turn } from '@yaltaan/testing';

import { restoreCart } from './restore-cart.ts';

test('a saved cart reaches the catalogue only after migration and local validation', async () => {
  const requests: string[][] = [];
  const available = async (skus: string[]) => {
    requests.push(skus);
    return !skus.includes('sold');
  };
  const tea = { sku: 'tea', quantity: 1 };
  assert.deepEqual(await restoreCart({ version: 1, sku: 'tea' }, available), {
    ok: true,
    value: { version: 2, lines: [tea] },
  });
  const saved = (quantity: number) => ({ version: 2, lines: [tea, { sku: 'sold', quantity }] });
  assert.deepEqual(await restoreCart(saved(0), available), {
    ok: false,
    error: [{ code: 'schema.too_small', path: ['lines', 1, 'quantity'], params: { minimum: 1 } }],
  });
  assert.deepEqual(await restoreCart(saved(1), available), {
    ok: false,
    error: [{ code: 'schema.refinement', path: ['lines'] }],
  });
  assert.deepEqual(requests, [['tea'], ['tea', 'sold']]);
});

test('the catalogue gets five seconds even if it ignores cancellation', async () => {
  const clock = new TestClock();
  await clock.asGlobal(async () => {
    const signals: AbortSignal[] = [];
    const result = restoreCart({ version: 1, sku: 'tea' }, (_, signal) => {
      signals.push(signal);
      return new Promise<boolean>(() => {});
    });
    await turn();
    clock.tick(4_999);
    assert.equal(signals[0]?.aborted, false);
    assert.equal(clock.waiting, 1);
    clock.tick(1);
    await assert.rejects(result, (error) => error === signals[0]?.reason && signals[0]?.reason.name === 'TimeoutError');
    assert.equal(clock.waiting, 0);
  });
});

test('each product has one allowance across all lines before any catalogue request', async () => {
  const line = fc.record({
    sku: fc.constantFrom('tea', 'coffee', '__proto__'),
    quantity: fc.integer({ min: 1, max: 99 }),
  });
  await fc.assert(
    fc.asyncProperty(fc.array(line, { minLength: 1, maxLength: 50 }), async (lines) => {
      const valid = lines.every(
        ({ sku }) => lines.filter((item) => item.sku === sku).reduce((sum, item) => sum + item.quantity, 0) <= 99,
      );
      let requests = 0;
      const result = await restoreCart({ version: 2, lines }, async () => {
        requests++;
        return true;
      });
      assert.equal(result.ok, valid);
      assert.equal(requests, valid ? 1 : 0);
    }),
    {
      examples: [98, 99].map((quantity) => [
        [
          { sku: 'tea', quantity },
          { sku: 'coffee', quantity: 99 },
          { sku: 'tea', quantity: 1 },
        ],
      ]),
    },
  );
});
