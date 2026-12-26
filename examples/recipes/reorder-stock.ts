// A stock count arrives in shelf order. Flag duplicate product codes with both line numbers before ordering.
// Start with the largest shortages, keeping shelf order when two shortages are equal.
import { indexBy, topK } from '@yaltaan/core/collection';

interface Stock {
  readonly code: string;
  readonly target: number;
  readonly onHand: number;
}

export function reorderStock(
  counts: Iterable<Stock>,
  limit: number,
): { duplicateLines: [number, number] } | { order: { code: string; quantity: number }[] } {
  const products = indexBy(counts, (row) => row.code);
  if (!products.ok) {
    const { path, params } = products.error;
    return { duplicateLines: [params.first + 1, path[0] + 1] };
  }
  function* shortages(rows: Iterable<Stock>) {
    for (const { code, target, onHand } of rows) {
      if (onHand < target) {
        yield { code, quantity: target - onHand };
      }
    }
  }
  return { order: topK(shortages(products.value.values()), limit, (a, b) => b.quantity - a.quantity) };
}
