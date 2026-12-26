// A refrigerated delivery arrives with a temperature in degrees Celsius on a French shipping label.
// Reject unreadable labels separately so the clerk knows when to request a second reading.
import { inRange, parseNumber } from '@yaltaan/core/number';

const label = { decimal: ',', exponent: false, maxLength: 12 };
const accepted = { min: 2, max: 8 };

export function checkDeliveryTemperature(text: string): 'read again' | 'accept' | 'hold' {
  const reading = parseNumber(text, label);
  if (!reading.ok) {
    return 'read again';
  }
  return inRange(reading.value, accepted) ? 'accept' : 'hold';
}
