import type { ReadableNode, SourceNode } from '@yaltaan/core/reactive';
import {
  customRef,
  getCurrentScope,
  hasInjectionContext,
  inject,
  onScopeDispose,
  ssrContextKey,
  toRaw,
  toRef,
  type Ref,
} from 'vue';

// Inference sees only the last overload. Even a narrower result can be wrong for the call without arguments.
type Same<A, B> = (<U>() => U extends A ? 1 : 2) extends <U>() => U extends B ? 1 : 2 ? true : false;
type Value<G> = G extends (...args: infer A) => infer T
  ? Same<G, (...args: A) => T> extends true
    ? T
    : unknown
  : never;

// A union of sources may read more than any one of them can write. Check the setter as a function, not a method.
type NodeRef<N extends ReadableNode<unknown>, T = Value<N['get']>> = [N] extends [{ set: (value: T) => void }]
  ? Ref<T>
  : Readonly<Ref<T>>;

/**
 * Follow the raw node in the active Vue effect scope. Reads track before calling get, even when it throws.
 * Each assignment calls the source's set, even for the same value. Only node notifications trigger the ref.
 * Without a setter, Vue reports the ref as read-only and leaves its value untouched.
 * The ref is writable when set accepts every value get can return. An overloaded getter gives unknown.
 * Evaluate Vue computations and effects outside graph batches. An intermediate value can stay cached if
 * the batch restores the original value and the graph sends no notification.
 * Server setup does not subscribe. Hydrate with a fresh application instance.
 * Vue releases the subscription on scope disposal unless an earlier cleanup throws and prevents it.
 * @mutates node
 * @sharing structural
 * @complexity O(1) plus Vue and the subscription, O(n) for a first graph subscription (n = nodes and edges
 *   it depends on), plus their computations
 * @throws TypeError without an active scope, or what the node or Vue throws
 * @since 0.3
 * @stable
 * @example const pending = nodeRef(form.pending);
 */
export function nodeRef<N extends ReadableNode<unknown>>(node: N): NodeRef<N>;
export function nodeRef<T>(node: ReadableNode<T>): Ref<T> {
  const scope = getCurrentScope();
  if (!scope?.active) throw new TypeError('nodeRef needs an active Vue scope');
  node = toRaw(node);
  const writable = typeof (node as SourceNode<T>).set === 'function';
  const ref = customRef<T>((track, trigger) => {
    if (!hasInjectionContext() || !inject(ssrContextKey, null)) {
      const stop = node.subscribe(trigger);
      if (scope.active) onScopeDispose(stop);
      else stop();
    }
    return {
      get() {
        track();
        return node.get();
      },
      set: (value) => (node as SourceNode<T>).set(value),
    };
  });
  return writable ? ref : toRef(() => ref.value);
}
