// Writing values that others are derived from, while a screen watches them: what an application writes with nothing but
// the platform, everything computed again after each write and compared with what the screen shows; the signals of
// preact; and Yaltaan's graph. A call writes, puts back what it wrote, and returns how many times the screen was told,
// and the last value it read.
import { batch, computed, effect, signal } from '@preact/signals-core';
import { createGraph, type ReadableNode } from '@yaltaan/core/reactive';
import type { PerfScenario, PerfVariant } from '../scenario.ts';

/** An order as its form holds it: a quantity and a price for each line, whose totals add up. */
const LINES = 20;
const RATE = 0.25;
const PRICES = Array.from({ length: LINES }, (_, line) => 3 + ((line * 7) % 11));

const add = (...values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);

/** What a screen does with an order: a quantity typed, line after line, then three quantities changed at once. */
function type(order: { write: (line: number, quantity: number) => void; atOnce: (run: () => void) => void }): void {
  for (const quantity of [2, 1]) {
    for (let line = 0; line < 5; line += 1) {
      order.write(line, quantity);
    }
    order.atOnce(() => {
      for (let line = 5; line < 8; line += 1) {
        order.write(line, quantity);
      }
    });
  }
}

/** Values, those computed from them, and what the screen shows of each: `compute` runs whole after a write. */
function watched(compute: () => readonly number[]): { readonly tell: () => void; readonly told: () => number } {
  let shown = compute();
  let told = 0;
  return {
    tell: () => {
      const next = compute();
      told += next.filter((value, index) => !Object.is(value, shown[index])).length;
      shown = next;
    },
    told: () => told,
  };
}

const nativeOrder: PerfVariant = () => {
  const quantities = PRICES.map(() => 1);
  let total = 0;
  const { tell, told } = watched(() => {
    const lines = quantities.map((quantity, line) => quantity * PRICES[line]!);
    const sum = add(...lines);
    total = sum + sum * RATE;
    return [...lines, total];
  });
  let held = false;
  return () => {
    const before = told();
    type({
      write: (line, quantity) => {
        quantities[line] = quantity;
        if (!held) {
          tell();
        }
      },
      atOnce: (run) => {
        held = true;
        run();
        held = false;
        tell();
      },
    });
    return [told() - before, total];
  };
};

const preactOrder: PerfVariant = () => {
  let told = 0;
  const quantities = PRICES.map(() => signal(1));
  const lines = quantities.map((quantity, line) => computed(() => quantity.value * PRICES[line]!));
  const sum = computed(() => add(...lines.map((line) => line.value)));
  const tax = computed(() => sum.value * RATE);
  const total = computed(() => sum.value + tax.value);
  [...lines, total].forEach((node) =>
    effect(() => {
      void node.value;
      told += 1;
    }),
  );
  return () => {
    const before = told;
    type({ write: (line, quantity) => (quantities[line]!.value = quantity), atOnce: batch });
    return [told - before, total.value];
  };
};

const yaltaanOrder: PerfVariant = () => {
  let told = 0;
  const graph = createGraph();
  const quantities = PRICES.map(() => graph.source(1));
  const lines = quantities.map((quantity, line) => graph.derived([quantity], (count) => count * PRICES[line]!));
  const sum = graph.derived(lines, add);
  const tax = graph.derived([sum], (value) => value * RATE);
  const total = graph.derived([sum, tax], (value, due) => value + due);
  [...lines, total].forEach((node) => node.subscribe(() => (told += 1)));
  return () => {
    const before = told;
    type({ write: (line, quantity) => quantities[line]!.set(quantity), atOnce: (run) => graph.batch(run) });
    return [told - before, total.get()];
  };
};

/** A value that `width` others are derived from, each watched, and `depth` more in a chain, whose last is watched. */
interface Shape {
  readonly width: number;
  readonly depth: number;
}

const nativeShape =
  ({ width, depth }: Shape): PerfVariant =>
  () => {
    let source = 0;
    let last = 0;
    const { tell, told } = watched(() => {
      last = source;
      for (let level = 0; level < depth; level += 1) {
        last += 1;
      }
      return [...Array.from({ length: width }, (_, index) => source + index), last];
    });
    return () => {
      const before = told();
      for (const value of [1, 0]) {
        source = value;
        tell();
      }
      return [told() - before, last];
    };
  };

const preactShape =
  ({ width, depth }: Shape): PerfVariant =>
  () => {
    let told = 0;
    const source = signal(0);
    const nodes = Array.from({ length: width }, (_, index) => computed(() => source.value + index));
    let last = computed(() => source.value);
    for (let level = 0; level < depth; level += 1) {
      const below = last;
      last = computed(() => below.value + 1);
    }
    [...nodes, last].forEach((node) =>
      effect(() => {
        void node.value;
        told += 1;
      }),
    );
    return () => {
      const before = told;
      source.value = 1;
      source.value = 0;
      return [told - before, last.value];
    };
  };

const yaltaanShape =
  ({ width, depth }: Shape): PerfVariant =>
  () => {
    let told = 0;
    const graph = createGraph();
    const source = graph.source(0);
    const nodes = Array.from({ length: width }, (_, index) => graph.derived([source], (value) => value + index));
    let last: ReadableNode<number> = graph.derived([source], (value) => value);
    for (let level = 0; level < depth; level += 1) {
      last = graph.derived([last], (value) => value + 1);
    }
    [...nodes, last].forEach((node) => node.subscribe(() => (told += 1)));
    return () => {
      const before = told;
      source.set(1);
      source.set(0);
      return [told - before, last.get()];
    };
  };

const small: Shape = { width: 0, depth: 1 };
const large: Shape = { width: 500, depth: 500 };

const scenario: PerfScenario = {
  calls: { micro: 20_000, realistic: 300, pathological: 20 },
  variants: {
    'native/micro': nativeShape(small),
    'preact/micro': preactShape(small),
    'yaltaan/micro': yaltaanShape(small),
    'native/realistic': nativeOrder,
    'preact/realistic': preactOrder,
    'yaltaan/realistic': yaltaanOrder,
    'native/pathological': nativeShape(large),
    'preact/pathological': preactShape(large),
    'yaltaan/pathological': yaltaanShape(large),
  },
};

export default scenario;
