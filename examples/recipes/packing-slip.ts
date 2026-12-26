// The packing desk needs quantities and a shelf for each item. Only these fields go to the printer,
// even when an order starts carrying another internal note or price.
import { pick, type Picked } from '@yaltaan/core/object';

interface Order {
  readonly reference: string;
  readonly customer: string;
  readonly items: readonly { sku: string; shelf: string; quantity: number; cost: number }[];
}

const fields = { reference: true, items: { sku: true, shelf: true, quantity: true } } as const;

export function packingSlip(order: Order): Picked<Order, typeof fields> {
  return pick(order, fields);
}
