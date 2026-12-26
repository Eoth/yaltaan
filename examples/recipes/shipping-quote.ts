import { equal } from '@yaltaan/core/equal';

interface Basket {
  readonly postalCode: string;
  readonly lines: readonly { readonly sku: string; readonly quantity: number; readonly price: number }[];
}

/** A carrier quotes by destination and contents. A price update alone leaves the quote valid. */
export function needsShippingQuote(quoted: Basket, current: Basket): boolean {
  return !equal(quoted, current, { pick: { postalCode: true, lines: { sku: true, quantity: true } } });
}
