import { createRequire } from 'node:module';

import { createGraph, type ReadableNode } from '@yaltaan/core/reactive';

import type { Scales } from '../scale.ts';

// Keep Vue's DOM declarations out of the platform-independent TypeScript project.
const require = createRequire(import.meta.url);
const { nodeRef }: { nodeRef(node: ReadableNode<number>): unknown } = require('@yaltaan/vue');
const { effectScope }: { effectScope(): { run(open: () => unknown): unknown; stop(): void } } = require('vue');

function subscribe(node: ReadableNode<number>) {
  let scope = effectScope();
  const open = () => nodeRef(node);
  return {
    before: () => {
      scope.stop();
      scope = effectScope();
    },
    call: () => scope.run(open),
  };
}

export default {
  specifier: '@yaltaan/vue',
  works: {
    'nodeRef: n of O(n): wide': (size) => {
      const graph = createGraph();
      const deps = Array.from({ length: size }, () => graph.source(1));
      return subscribe(graph.derived(deps, (...values) => values.length));
    },
    'nodeRef: n of O(n): deep': (size) => {
      const graph = createGraph();
      let node: ReadableNode<number> = graph.source(1);
      for (let i = 0; i < size; i++) node = graph.derived([node], (value) => value);
      return subscribe(node);
    },
  },
} satisfies Scales;
