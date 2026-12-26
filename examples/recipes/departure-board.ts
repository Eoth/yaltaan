import { createRequire } from 'node:module';
import type { ReadableNode } from '@yaltaan/core/reactive';

// A Node display process uses the same Vue effect scope as a component, without a DOM.
const require = createRequire(import.meta.url);
const {
  nodeRef,
}: {
  nodeRef: (node: ReadableNode<number>) => { readonly value: number };
} = require('@yaltaan/vue');
const { watchSyncEffect }: { watchSyncEffect: (draw: () => void) => void } = require('vue');

/** Run inside the board's effect scope. One graph batch can reassign a train several times. */
export function departureBoard(platform: ReadableNode<number>, display: (label: string) => void): void {
  const track = nodeRef(platform);
  watchSyncEffect(() => {
    const number = track.value;
    display(number === 0 ? 'Awaiting platform' : 'Platform ' + number);
  });
}
