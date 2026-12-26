import { createGraph, rewire, type ReadableNode, type SourceNode } from '@yaltaan/core/reactive';

/** Whole cents, so that a sum of prices is exact. */
export interface OrderLine {
  readonly quantity: SourceNode<number>;
  readonly unitCents: SourceNode<number>;
  readonly totalCents: ReadableNode<number>;
}

const add = (...values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);

/**
 * An order as a screen follows it, without a framework: each total is a node, which React reads by
 * `useSyncExternalStore`, Angular as a signal and Vue as a ref. A screen is told once per change of what it shows.
 */
export function createOrder(freeShippingFromCents: number) {
  const graph = createGraph();
  const lines = graph.source<readonly OrderLine[]>([]);
  const goodsCents = graph.derived([] as ReadableNode<number>[], add);
  const shipsFree = graph.derived([goodsCents], (cents) => cents >= freeShippingFromCents);

  const keep = (next: readonly OrderLine[]): void => {
    graph.batch(() => {
      lines.set(next);
      rewire(
        goodsCents,
        next.map((line) => line.totalCents),
      );
    });
  };

  return {
    lines: lines as ReadableNode<readonly OrderLine[]>,
    goodsCents,
    shipsFree,
    add(quantity: number, unitCents: number): OrderLine {
      const line = { quantity: graph.source(quantity), unitCents: graph.source(unitCents) };
      const totalCents = graph.derived([line.quantity, line.unitCents], (count, cents) => count * cents);
      const added = { ...line, totalCents };
      keep([...lines.get(), added]);
      return added;
    },
    remove(line: OrderLine): void {
      keep(lines.get().filter((each) => each !== line));
    },
    /** Every price at once, as a new tariff changes them: the screen never shows half of it. */
    reprice(price: (cents: number) => number): void {
      graph.batch(() => {
        for (const { unitCents } of lines.get()) {
          unitCents.set(price(unitCents.get()));
        }
      });
    },
  };
}
