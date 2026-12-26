import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fc } from '@yaltaan/testing';

import { needsShippingQuote } from './shipping-quote.ts';

test('request a fresh quote exactly when the destination or the packing list changes', () => {
  const item = fc.record({ sku: fc.string(), quantity: fc.integer({ min: 1 }), price: fc.nat() });
  const basket = fc.record({ postalCode: fc.string(), lines: fc.array(item) });
  type Basket = Parameters<typeof needsShippingQuote>[0];
  const manifest = ({ postalCode, lines }: Basket) => [postalCode, lines.map(({ sku, quantity }) => [sku, quantity])];
  fc.assert(
    fc.property(basket, basket, (quoted, other) => {
      const repriced = quoted.lines.map((line) => ({ ...line, price: line.price + 1 }));
      const extra = { sku: 'box', quantity: 1, price: 0 };
      for (const current of [
        other,
        { ...quoted, lines: repriced },
        { ...quoted, postalCode: quoted.postalCode + '0' },
        { ...quoted, lines: [...repriced, extra] },
        { ...quoted, lines: repriced.map((line) => ({ ...line, quantity: line.quantity + 1 })) },
        { ...quoted, lines: repriced.map((line) => ({ ...line, sku: line.sku + 'x' })) },
      ]) {
        assert.equal(
          needsShippingQuote(quoted, current),
          JSON.stringify(manifest(quoted)) !== JSON.stringify(manifest(current)),
        );
      }
    }),
  );
});
