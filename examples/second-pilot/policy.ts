import { atLeast, each, requiredIf, unique, type Rule } from '@yaltaan/rules';
import { array, object, optional, parse, picklist, string } from '@yaltaan/schema';
import { limit, rates, units, type Draft, type Line } from './model.ts';

export const quantityLength = 9;
export const receiptLength = 16;
const fields = {
  key: string({ minLength: 1, maxLength: 64 }),
  unit: picklist(units),
  quantity: string({ maxLength: quantityLength }),
  receipt: string({ maxLength: receiptLength }),
};
const draft = object({ lines: array(object(fields), { maxLength: limit }) });
export const shape = object({
  lines: array(object({ ...fields, receipt: optional(fields.receipt) }), { maxLength: limit }),
});

export function openDraft(input: unknown): Draft | undefined {
  const result = parse(draft, input);
  if (!result.ok) return;
  const keys = new Set<string>();
  for (const { key, quantity, receipt } of result.value.lines) {
    if (keys.has(key) || /[\r\n]/.test(quantity) || /[\r\n]/.test(receipt)) return;
    keys.add(key);
  }
  return result.value;
}

type Amount = Pick<Line, 'unit' | 'quantity'>;

export function cents({ unit, quantity }: Amount): number | undefined {
  if (quantity.length > quantityLength) return;
  let digits = 0;
  let point = -1;
  for (let i = 0; i < quantity.length; i++) {
    const code = quantity.charCodeAt(i);
    if (code === 46 && point < 0 && unit !== 'km') point = i;
    else if (code >= 48 && code <= 57) digits = digits * 10 + code - 48;
    else return;
  }
  const whole = point < 0 ? quantity.length : point;
  if (!digits || !whole || whole > 6 || (whole > 1 && quantity[0] === '0')) return;
  const places = quantity.length - point - 1;
  if (point >= 0 && (places < 1 || places > 2)) return;
  // At most eight digits times 115. Even a hundredth away from a tie remains on its side in binary64.
  return Math.round((digits * rates[unit]) / (point < 0 ? 1 : places === 1 ? 10 : 100));
}

const amount: Rule = {
  reads: [['unit'], ['quantity']],
  targets: [['quantity']],
  check: (row) => (cents(row as Amount) === undefined ? [{ path: ['quantity'], code: 'expense.quantity' }] : []),
};
const evidence: Rule = {
  reads: [['receipt']],
  targets: [['receipt']],
  check(row) {
    const { receipt } = row as Partial<Line>;
    return receipt && /[^A-Z0-9]/.test(receipt) ? [{ path: ['receipt'], code: 'expense.receipt' }] : [];
  },
};
const needsReceipt = requiredIf({ reads: [['unit']], when: (unit) => unit !== 'km' }, [['receipt']]);
const keyed = { identity: ['key'] };
export const rules = [
  atLeast(1, { list: ['lines'] }),
  each(['lines'], [amount, evidence, needsReceipt], keyed),
  unique(['lines'], ['receipt'], keyed),
];
