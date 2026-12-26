import { memoAsync, type CacheClock } from '@yaltaan/core/cache';

/** Share stock reads within one shop and forget a product as soon as its sale is confirmed. */
export function createStockReader(
  read: (sku: string, signal: AbortSignal) => Promise<number>,
  clock: CacheClock = globalThis,
) {
  const available = memoAsync((sku: string, { signal }) => read(sku, signal), { max: 100, ttl: 30_000, clock });
  return { available, sold: available.delete };
}
