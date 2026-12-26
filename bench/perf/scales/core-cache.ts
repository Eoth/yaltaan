import { createLru, memoAsync, type Lru } from '@yaltaan/core/cache';
import type { Prepared, Scales, WorkAt } from '../scale.ts';

/** A clock that stands still until it is moved. */
function clockAt(time: number) {
  const performance = { time, now: () => performance.time };
  return { performance };
}

/** `call` on a cache of `counts[1]` entries that live, and `counts[0]` that have expired since the last call. */
function onCache(counts: readonly [expired: number, live: number], call: (cache: Lru<number, number>) => unknown) {
  const [expired, live] = counts;
  let cache: Lru<number, number>;
  return {
    before: () => {
      const clock = clockAt(0);
      cache = createLru({ max: expired + live, ttl: 2, clock });
      for (let key = 0; key < expired + live; key += 1) {
        clock.performance.time = key < expired ? 0 : 1;
        cache.set(key, key);
      }
      clock.performance.time = 2;
    },
    call: () => call(cache),
  } satisfies Prepared;
}

const onExpired =
  (call: (cache: Lru<number, number>) => unknown): WorkAt =>
  (e) =>
    onCache([e, 1], call);
const read = (cache: Lru<number, number>): unknown => [...cache];

const scales: Scales = {
  specifier: '@yaltaan/core/cache',
  works: {
    'Lru.delete: e of O(1 + e)': onExpired((cache) => cache.delete(0)),
    'Lru.get: e of O(1 + e)': onExpired((cache) => cache.get(0)),
    'Lru.has: e of O(1 + e)': onExpired((cache) => cache.has(0)),
    'Lru.peek: e of O(1 + e)': onExpired((cache) => cache.peek(0)),
    'Lru.set: e of O(1 + e)': onExpired((cache) => cache.set(0, 0)),
    'Lru.set: e of O(1 + e): evicted by one that is heavy': (e) => {
      let cache: Lru<number, number>;
      return {
        before: () => {
          cache = createLru({ max: e, maxWeight: e, weigh: (weight) => weight });
          for (let key = 0; key < e; key += 1) {
            cache.set(key, 1);
          }
        },
        call: () => cache.set(0, e),
      };
    },
    'Lru[Symbol.iterator]: n of O(n + e)': (n) => onCache([100, n], read),
    'Lru[Symbol.iterator]: e of O(n + e)': (e) => onCache([e, 100], read),
    'Lru[Symbol.iterator]: n, e of O(n + e)': (size) => onCache([size, size], read),
    'MemoizedAsync.clear: r of O(r)': (r) => {
      const load = memoAsync((_: number) => new Promise(() => {}), { max: r });
      return {
        before: () => {
          for (let key = 0; key < r; key += 1) {
            void load(key);
          }
        },
        call: () => load.clear(),
      };
    },
  },
};

export default scales;
