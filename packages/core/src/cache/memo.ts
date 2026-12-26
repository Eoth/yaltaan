// The answers of a function, kept in a cache of the caller: by the input or a key of it, or by the object it is given.
//
// Differences from es-toolkit 1.53.2, each checked on generated inputs by the judge of the tests:
//   - memo: the function is called without `this`; es-toolkit hands on the one it is called on
//   - memo: an entry that expires between two reads of the cache is computed again; es-toolkit gives `undefined`
import { checkFunction } from '../collection/check.ts';
import type { Lru } from './lru.ts';

/**
 * What a cache finds again by its value: the inputs that are a key by themselves.
 * @since 0.1
 * @experimental
 */
export type Primitive = string | number | bigint | boolean | symbol | null | undefined;

/**
 * The key of an input that is not one by itself.
 * @since 0.1
 * @experimental
 */
export interface Keyed<I, K> {
  /**
   * Called at each call: the key of its input, compared as a `Map` compares them.
   * @supplied
   */
  readonly key: (input: I) => K;
}

/**
 * Where a function keeps its answers.
 * @since 0.1
 * @experimental
 */
export interface MemoOptions<K, V> {
  /** An `Lru` for this function alone, which its owner reads and invalidates. */
  readonly cache: Pick<Lru<K, V>, 'get' | 'has'> & Taking<K, V, boolean>;
}

/** Not a method, whose parameters a compiler compares both ways: a cache that does not take all of `V` is refused. */
interface Taking<K, V, R> {
  readonly set: (key: K, value: V) => R;
}
type Kept<K, V> = Pick<Lru<K, V>, 'get' | 'has'> & Taking<K, V, unknown>;

export const itself = <T>(input: T): T => input;

function remembered<I, K, V>(fn: (input: I) => V, cache: Kept<K, V>, key: (input: I) => K): (input: I) => V {
  checkFunction('fn', fn);
  checkFunction('key', key);
  checkFunction('cache.get', cache?.get);
  return (input) => {
    const name = key(input);
    let kept = cache.get(name);
    // `undefined` may be what is kept, which `has` says. Read again between two looks: the clock of the cache, code of
    // the caller, may have called this function for the same key, and an entry may expire at each of them.
    if (kept === undefined && (!cache.has(name) || ((kept = cache.get(name)) === undefined && !cache.has(name)))) {
      cache.set(name, (kept = fn(input)));
    }
    return kept as V;
  };
}

/**
 * `fn`, whose answers are kept in `cache` under the key of its input, and given again without calling it while they
 * are there. What it throws is not kept. An input that is not a primitive value asks for a `key`: an object built for a
 * call is never found again. A promise is kept as any value is, and its failure too: `memoAsync` is for those. The
 * clock of the cache must not call it: it may then give `undefined` for an entry that expires meanwhile.
 * @mutates options
 * @sharing structural
 * @complexity O(1), and the time `key` and the cache take
 * @throws TypeError when `fn` or `key` is not a function, or `cache` is not a cache
 * @since 0.1
 * @experimental
 * @example const slug = memo(slugify, { cache: createLru({ max: 1000 }) });
 */
export function memo<I, K, V>(fn: (input: I) => V, options: MemoOptions<NoInfer<K>, V> & Keyed<I, K>): (input: I) => V;
export function memo<V, I extends Primitive | void = void>(
  fn: (input: I) => V,
  options: MemoOptions<NoInfer<I>, V> & { readonly key?: undefined },
): (input: I) => V;
export function memo<I, V>(
  fn: (input: I) => V,
  options: MemoOptions<unknown, V> & { readonly key?: Keyed<I, unknown>['key'] | undefined },
): (input: I) => V {
  const { cache, key = itself } = options;
  return remembered(fn, cache, key);
}

/**
 * `fn`, whose answers are kept as long as the objects it was given, and given again without calling it for the same
 * object. Nothing tells that an object has changed: `cache.delete(object)` does, on a `cache` given. What `fn` throws
 * is not kept.
 * @mutates options
 * @sharing structural
 * @complexity O(1), and the time `fn` takes at the first call for an object
 * @throws TypeError when `fn` is not a function, or `cache` is not a cache
 * @since 0.1
 * @experimental
 * @example const columnsOf = memoWeak((rows: readonly Row[]) => measure(rows));
 */
export function memoWeak<I extends object, V>(
  fn: (input: I) => V,
  options: { readonly cache?: (WeakMap<NoInfer<I>, V> & Taking<NoInfer<I>, V, unknown>) | undefined } = {},
): (input: I) => V {
  const { cache = new WeakMap<I, V>() } = options;
  return remembered(fn, cache, itself);
}
