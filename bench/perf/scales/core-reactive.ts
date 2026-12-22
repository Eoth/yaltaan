import { createGraph, rewire, type ReadableNode } from '@yaltaan/core/reactive';
import type { Scales } from '../scale.ts';

const add = (...values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);

function sources(graph: ReturnType<typeof createGraph>, count: number): readonly ReadableNode<number>[] {
  return Array.from({ length: count }, (_, index) => graph.source(index));
}

/** A source and `length` nodes derived from it, each from the one before. */
function chain(length: number) {
  const graph = createGraph();
  const source = graph.source(0);
  let last: ReadableNode<number> = source;
  for (let index = 0; index < length; index += 1) {
    last = graph.derived([last], (value) => value + 1);
  }
  let written = 0;
  return { graph, last, write: () => source.set((written += 1)) };
}

/** A source, `width` nodes derived from it, and the one that reads them all: as many nodes as edges, half each. */
function fan(width: number) {
  const graph = createGraph();
  const source = graph.source(0);
  const middle = Array.from({ length: width }, () => graph.derived([source], (value) => value + 1));
  const last = graph.derived(middle, add);
  let written = 0;
  return { graph, middle, last, write: () => source.set((written += 1)) };
}

const listener = (): void => {};

const scales: Scales = {
  specifier: '@yaltaan/core/reactive',
  works: {
    'Graph.derived: d of O(d)': (d) => {
      const graph = createGraph();
      const dependencies = sources(graph, d);
      return () => graph.derived(dependencies, add);
    },
    'ReadableNode.get: n of O(n)': (n) => {
      const { last, write } = chain(n);
      return { before: write, call: () => last.get() };
    },
    'ReadableNode.get: n of O(n): a fan': (n) => {
      const { last, write } = fan(n);
      return { before: write, call: () => last.get() };
    },
    'ReadableNode.subscribe: n of O(n)': (n) => {
      const { last } = chain(n);
      let stop = (): void => {};
      return { before: () => stop(), call: () => (stop = last.subscribe(listener)) };
    },
    'ReadableNode.subscribe: n of O(n): a fan': (n) => {
      const { last } = fan(n);
      let stop = (): void => {};
      return { before: () => stop(), call: () => (stop = last.subscribe(listener)) };
    },
    'SourceNode.set: w of O(w)': (w) => {
      const { last, write } = chain(w);
      last.subscribe(listener);
      return write;
    },
    'SourceNode.set: w of O(w): a fan': (w) => {
      const { last, write } = fan(w);
      last.subscribe(listener);
      return write;
    },
    'SourceNode.set: w of O(w): a listener for each': (w) => {
      const { middle, write } = fan(w);
      middle.toReversed().forEach((node) => node.subscribe(listener));
      return write;
    },
    'rewire: d of O(d + r)': (d) => {
      const graph = createGraph();
      const [one, other] = [sources(graph, d), sources(graph, d)];
      const total = graph.derived(one, add);
      let turn = 0;
      return () => rewire(total, (turn += 1) % 2 === 0 ? one : other);
    },
    'rewire: r of O(d + r)': (r) => {
      const { graph, last } = chain(r);
      const other = graph.source(0);
      const total = graph.derived([last], add);
      return { before: () => rewire(total, [other]), call: () => rewire(total, [last]) };
    },
    'rewire: r of O(d + r): a fan': (r) => {
      const { graph, last } = fan(r);
      const other = graph.source(0);
      const total = graph.derived([last], add);
      return { before: () => rewire(total, [other]), call: () => rewire(total, [last]) };
    },
    // The node is watched, and so is the chain, until it is let go.
    'rewire: r of O(d + r): a chain let go': (r) => {
      const { graph, last } = chain(r);
      const other = graph.source(0);
      const total = graph.derived([last], add);
      total.subscribe(() => {});
      return { before: () => rewire(total, [last]), call: () => rewire(total, [other]) };
    },
    // Each new dependency reads the end of one chain, which is walked once for all of them.
    'rewire: d, r of O(d + r)': (size) => {
      const { graph, last } = chain(size);
      const readers = () => Array.from({ length: size }, () => graph.derived([last], add));
      const [one, other] = [readers(), readers()];
      const total = graph.derived(one, add);
      let turn = 0;
      return () => rewire(total, (turn += 1) % 2 === 0 ? one : other);
    },
  },
};

export default scales;
