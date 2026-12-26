// A saved cart used to contain a single product. Only ask the catalogue about a complete, current cart.
import { array, literal, number, object, parseAsync, refine, refineAsync, string, versioned } from '@yaltaan/schema';

const sku = string({ minLength: 1, maxLength: 40 });
const strict = { unknownKeys: 'reject' } as const;
const maxPerSku = 99;
const line = object({ sku, quantity: number({ min: 1, max: maxPerSku, integer: true }) }, strict);
const lines = refine(array(line, { minLength: 1, maxLength: 50 }), (items) => {
  const totals = new Map<string, number>();
  for (const { sku, quantity } of items) {
    const total = (totals.get(sku) ?? 0) + quantity;
    if (total > maxPerSku) return false;
    totals.set(sku, total);
  }
  return true;
});
const cart = versioned(
  {
    1: object({ version: literal(1), sku }, strict),
    2: object({ version: literal(2), lines }, strict),
  },
  { 1: ({ sku }) => ({ version: 2, lines: [{ sku, quantity: 1 }] }) },
);

export function restoreCart(saved: unknown, available: (skus: string[], signal: AbortSignal) => Promise<boolean>) {
  const checked = refineAsync(cart, [
    {
      path: ['lines'],
      test: ({ lines }, { signal }) =>
        available(
          lines.map(({ sku }) => sku),
          signal,
        ),
    },
  ]);
  return parseAsync(checked, saved, { abortEarly: true, timeout: 5_000 });
}
