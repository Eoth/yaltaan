'use client';

import type { Path, PathSegment, PathValue, ValidPath } from '@yaltaan/core/path';
import type { ReadableNode } from '@yaltaan/core/reactive';
import type { FormNode } from '@yaltaan/form';
import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react';

// Each render can have a different selector. A ref shared with a suspended render would change what the
// committed tree sees. Keep the last input and output together in the snapshot reader React received.
function useSnapshot<T, R>(
  node: ReadableNode<T> & { get(path: Path): T },
  selector?: (value: T) => R,
  path?: Path,
): T | R {
  const subscribe = useMemo(() => node.subscribe.bind(node), [node]);
  const read = useMemo(() => {
    if (selector === undefined) return path ? () => node.get(path) : node.get.bind(node);
    let known = false;
    let last: T;
    let result: R;
    return () => {
      const value = path ? node.get(path) : node.get();
      if (!known || !Object.is(last, value)) {
        result = selector(value);
        last = value;
        known = true;
      }
      return result;
    };
  }, [node, selector, path]);
  return useSyncExternalStore<T | R>(subscribe, read, read);
}

/**
 * Read a reactive node in a React component. React compares the value, or what the pure selector gives for it,
 * by `Object.is`. The server and hydration read the same way. Start the client with the same data.
 * @mutates node
 * @sharing structural
 * @complexity O(1) plus the node's reads and subscription and the selector
 * @throws what the node, selector or React throws
 * @since 0.3
 * @experimental
 * @example const waiting = useNode(form.pending);
 */
export function useNode<T>(node: ReadableNode<T>, selector?: undefined): T;
export function useNode<T, R>(node: ReadableNode<T>, selector: (value: T) => R): R;
export function useNode<T, R>(node: ReadableNode<T>, selector: ((value: T) => R) | undefined): T | R;
export function useNode<T, R>(node: ReadableNode<T>, selector?: (value: T) => R): T | R {
  return useSnapshot(node, selector);
}

type Node = FormNode<unknown, unknown>;

// A field ends the walk. A FormNode whose concrete kind was erased may still have children.
type ChildrenOf<N> = N extends { children: infer C }
  ? C
  : N extends { items: ReadableNode<infer Items> }
    ? Items
    : N extends { kind: 'field' } | undefined
      ? undefined
      : unknown;

type RawAt<N, P extends Path> = unknown extends N
  ? unknown
  : P extends readonly [infer K extends PathSegment, ...infer Rest extends Path]
    ? RawAt<PathValue<ChildrenOf<N>, [K]>, Rest>
    : P extends readonly []
      ? N extends Node
        ? ReturnType<N['raw']['get']>
        : undefined
      : unknown;

// Validate against the tree of nodes. The raw type alone would also admit paths into an object held by a field.
type Shape<N> = N extends { children: infer C }
  ? { [K in keyof C as K extends symbol ? never : K]: Shape<C[K]> }
  : N extends { items: ReadableNode<readonly (infer E)[]> }
    ? Shape<E>[]
    : null;

type Branch = Node & {
  readonly children?: Readonly<Record<string, Branch>>;
  readonly items?: ReadableNode<readonly (Branch & { readonly key: number })[]>;
};
type Stop = () => void;

function child(node: Branch, key: unknown): Branch | undefined {
  return typeof key === 'string' && node.children && Object.hasOwn(node.children, key) ? node.children[key] : undefined;
}

// Only an array can change which node a path reaches. Listen to the lists on the way even when a step is missing.
// A move can replace the leaf without changing its value, so reconnect before notifying React.
function throughList(start: Branch, from: number) {
  let current: Path;
  let connected: Path | undefined;
  let follow: (() => void) | undefined;

  function find(path: Path, watch?: (items: ReadableNode<unknown>) => void): Branch | undefined {
    let node: Branch | undefined = start;
    for (let i = from; node && i < path.length; i++) {
      if (!node.items) {
        node = child(node, path[i]);
        continue;
      }
      watch?.(node.items);
      const step = path[i];
      const items = node.items.get();
      node = undefined;
      if (typeof step === 'number' && Object.hasOwn(items, step)) {
        node = items[step];
      } else if (typeof step === 'function' || (typeof step === 'object' && step !== null)) {
        const key = step.key;
        for (const item of items) {
          if (item.key === key) {
            node = item;
            break;
          }
        }
      }
    }
    return node;
  }

  return {
    get: (path = current) => find(path)?.raw.get(),
    commit(path: Path) {
      current = path;
      if (path !== connected) follow?.();
    },
    subscribe(listener: () => void) {
      const watches: { node: ReadableNode<unknown>; stop: Stop }[] = [];
      let used = 0;
      function watch(node: ReadableNode<unknown>, notify = move) {
        const previous = watches[used];
        if (previous?.node !== node) {
          const stop = node.subscribe(notify);
          previous?.stop();
          watches[used] = { node, stop };
        }
        used++;
      }
      function trim(keep: number) {
        while (watches.length > keep) watches.pop()!.stop();
      }
      function connect() {
        used = 0;
        connected = undefined;
        try {
          const leaf = find(current, watch);
          if (leaf) watch(leaf.raw, listener);
          connected = current;
        } finally {
          trim(used);
        }
      }
      function move() {
        connect();
        listener();
      }
      try {
        connect();
        follow = connect;
      } catch (error) {
        trim(0);
        throw error;
      }
      return () => {
        follow = undefined;
        trim(0);
      };
    },
  };
}

const absent: ReadableNode<undefined> = { get: () => undefined, subscribe: () => () => {} };

/**
 * Read the raw value at a path relative to a form node, or the result of a pure selector of that value.
 * An index follows a position, `{ key }` the item's generated key. A missing step gives `undefined`.
 * Keep paths immutable. For a row, pass the item itself and a path from it to avoid searching the list.
 * @mutates form
 * @sharing structural
 * @complexity O(d + n) per read or subscription (d = path length, n = items scanned for keys), plus the work of
 *   React, the graph and the selector
 * @throws what the path, node, selector or React throws
 * @since 0.3
 * @experimental
 * @example const empty = useField(form, ['email'], (value) => value === '');
 */
export function useField<N extends Node, const P extends Path>(
  form: N,
  path: ValidPath<Shape<N>, P>,
  selector?: undefined,
): RawAt<N, P>;
export function useField<N extends Node, const P extends Path, R>(
  form: N,
  path: ValidPath<Shape<N>, P>,
  selector: (value: RawAt<N, P>) => R,
): R;
export function useField<N extends Node, const P extends Path, R>(
  form: N,
  path: ValidPath<Shape<N>, P>,
  selector: ((value: RawAt<N, P>) => R) | undefined,
): RawAt<N, P> | R;
export function useField(form: Node, path: Path, selector?: (value: unknown) => unknown): unknown {
  let node: Branch | undefined = form;
  let i = 0;
  while (node && i < path.length && !node.items) node = child(node, path[i++]);
  const list = i < path.length ? node : undefined;
  const source = useMemo(() => list && throughList(list, i), [list, i]);
  // Only a commit may redirect the live subscription. Even an unchanged path can need a retry after a failed move.
  useLayoutEffect(() => source?.commit(path));
  return useSnapshot(source ?? node?.raw ?? absent, selector, source && path);
}
