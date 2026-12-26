import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkDeliveryTemperature } from './check-delivery-temperature.ts';

test('the cold store accepts both limits and distinguishes a bad label from a bad temperature', () => {
  for (const text of ['2', '4,5', '8,0']) {
    assert.equal(checkDeliveryTemperature(text), 'accept');
  }
  for (const text of ['1,99', '8,01', '-3']) {
    assert.equal(checkDeliveryTemperature(text), 'hold');
  }
  for (const text of ['', '2.5', '5e0', '6°C', '2,00000000001']) {
    assert.equal(checkDeliveryTemperature(text), 'read again');
  }
});
