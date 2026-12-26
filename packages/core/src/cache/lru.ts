// The cache itself: a `Map` that finds an entry, and two lines that say which one goes first, by its last use and by
// the time it was written. Every entry lives as long as the others, so the first written is the first to expire.
//
// The code of the caller, `weigh` and the clock, runs before anything changes: it may call the cache, or throw.
import { apart, enter, leave, type Place } from '../async/line.ts';
import { checkCount, checkFunction } from '../collection/check.ts';

/**
 * What tells the time of a cache: `globalThis` is one, and the clock of every cache that is given no other; so is any
 * object with a `performance.now()`, whose time a test moves.
 * @since 0.1
 * @stable
 */
export interface CacheClock {
  readonly performance: {
    /**
     * Called by each call of a cache whose entries expire: a number of milliseconds, that never goes back.
     * @supplied
     */
    now(): number;
  };
}

/**
 * The limit on the weight of a cache: both options, or neither.
 * @since 0.1
 * @stable
 */
export type Weighing<K, V> =
  | {
      /** The most that the entries weigh together, a whole number from 1. */
      readonly maxWeight: number;
      /**
       * Called once by each `set`, before the cache changes: the weight of the entry, a whole number from 0, such as
       * the length of a text.
       * @supplied
       */
      readonly weigh: (value: V, key: K) => number;
    }
  | { readonly maxWeight?: undefined; readonly weigh?: undefined };

/**
 * How much a cache holds, and for how long.
 * @since 0.1
 * @stable
 */
export type LruOptions<K, V> = Weighing<K, V> & {
  /** The most entries, a whole number from 1. */
  readonly max: number;
  /** How long an entry lives once it is set, in milliseconds, above 0. By default, until it is evicted. */
  readonly ttl?: number | undefined;
  /** `globalThis` by default, whose `performance.now()` is read at each call when there is a `ttl`. */
  readonly clock?: CacheClock | undefined;
};

/**
 * A cache of the entries used last. Keys are compared as a `Map` compares them. An entry that has expired is gone, for
 * every method and for the size: each call first lets go of those.
 * @since 0.1
 * @stable
 */
export interface Lru<K, V> {
  /** How many entries there are, `max` at most. Throws what the clock throws, when entries expire, as each method. */
  readonly size: number;
  /** What the entries weigh together, `maxWeight` at most; 0 without `weigh`. */
  readonly weight: number;
  /**
   * The value of `key`, which counts as a use, or `undefined`. A value may be `undefined` too: `has`, asked afterwards,
   * tells the two apart.
   * @mutates this
   * @sharing identity-preserving
   * @complexity O(1 + e) (e = entries expired since the last call)
   * @throws what the clock throws, when entries expire; the cache is then as it was
   */
  get(key: K): V | undefined;
  /**
   * As `get`, without counting as a use.
   * @mutates this
   * @sharing identity-preserving
   * @complexity O(1 + e) (e = entries expired since the last call)
   * @throws what the clock throws, when entries expire; the cache is then as it was
   */
  peek(key: K): V | undefined;
  /**
   * Whether there is an entry for `key`, which does not count as a use.
   * @mutates this
   * @sharing none
   * @complexity O(1 + e) (e = entries expired since the last call)
   * @throws what the clock throws, when entries expire; the cache is then as it was
   */
  has(key: K): boolean;
  /**
   * Puts `value` under `key`, in the place of the one before: a use, from which its time counts. The entries used least
   * recently leave, as few as make room for it. Gives whether it is kept: an entry heavier than `maxWeight` is not, and
   * the one it replaces is gone all the same.
   * @mutates this
   * @sharing structural
   * @complexity O(1 + e) (e = entries expired since the last call, or evicted)
   * @throws RangeError when `weigh` gives something else than a whole number from 0; the cache is then as it was
   * @throws what `weigh` or the clock throws, unchanged; the cache is then as it was
   */
  readonly set: (key: K, value: V) => boolean;
  /**
   * Removes the entry of `key`; gives whether there was one.
   * @mutates this
   * @sharing none
   * @complexity O(1 + e) (e = entries expired since the last call)
   * @throws what the clock throws, when entries expire; the cache is then as it was
   */
  delete(key: K): boolean;
  /**
   * Removes every entry.
   * @mutates this
   * @sharing none
   * @complexity O(1)
   * @throws never
   */
  clear(): void;
  /**
   * The entries as they are now, the next one to be evicted first, whatever becomes of the cache meanwhile. None of
   * them counts as used.
   * @mutates this
   * @sharing structural
   * @complexity O(n + e) (n = entries, e = those expired since the last call)
   * @throws what the clock throws, when entries expire; the cache is then as it was
   */
  [Symbol.iterator](): IteratorObject<[K, V], undefined>;
}

/** An entry, at its place in the line of the uses. */
interface Entry<K, V> extends Place<Entry<K, V>> {
  readonly key: K;
  readonly value: V;
  readonly weight: number;
  /** Its place in the line of the writes, when entries expire. */
  written: Written<K, V> | undefined;
}

interface Written<K, V> extends Place<Written<K, V>> {
  readonly entry: Entry<K, V>;
  /** The time at which the entry expires. */
  readonly until: number;
}

/** Refuses what is no length of time, or one under `least`. */
export function checkTime(name: string, ms: unknown, least: number): void {
  if (typeof ms !== 'number' || !(ms >= least)) {
    throw new RangeError(`${name}: ${String(ms)}`);
  }
}

/**
 * A cache of `max` entries at most: the one used least recently leaves first. With `maxWeight` and `weigh`, they weigh
 * `maxWeight` together at most; with `ttl`, each lives that many milliseconds. No timer is set.
 * @pure
 * @sharing none
 * @complexity O(1)
 * @throws RangeError when `max` or `maxWeight` is not a whole number from 1, or `ttl` is not a number above 0
 * @throws TypeError when `maxWeight` is given and `weigh` is not a function
 * @since 0.1
 * @stable
 * @example const pages = createLru<string, string>({ max: 500, maxWeight: 5e6, weigh: (html) => html.length });
 */
export function createLru<K, V>(options: LruOptions<K, V>): Lru<K, V> {
  const { max, maxWeight, weigh, ttl = Infinity, clock = globalThis } = options;
  checkCount('max', max, 1);
  if (maxWeight !== undefined || weigh !== undefined) {
    checkCount('maxWeight', maxWeight, 1);
    checkFunction('weigh', weigh);
  }
  checkTime('ttl', ttl, Number.MIN_VALUE);
  const held = new Map<K, Entry<K, V>>();
  const uses = apart({} as Entry<K, V>);
  // What closes it has no time, which no comparison holds with: the look at those that have expired ends there.
  const writes = apart({} as Written<K, V>);
  let total = 0;
  const drop = (entry: Entry<K, V>): void => {
    held.delete(entry.key);
    leave(entry);
    if (entry.written) {
      leave(entry.written);
    }
    total -= entry.weight;
  };
  /** Lets go of what has expired, and gives the time, which is asked for when entries expire only. */
  const expire = (): number => {
    const now = ttl === Infinity ? NaN : clock.performance.now();
    while (writes.after.until <= now) {
      drop(writes.after.entry);
    }
    return now;
  };
  const find = (key: K): Entry<K, V> | undefined => {
    expire();
    return held.get(key);
  };
  return {
    get size() {
      expire();
      return held.size;
    },
    get weight() {
      expire();
      return total;
    },
    get: (key) => {
      const entry = find(key);
      if (entry !== undefined) {
        leave(entry);
        enter(uses, entry);
      }
      return entry?.value;
    },
    peek: (key) => find(key)?.value,
    has: (key) => find(key) !== undefined,
    set: (key, value) => {
      const weight = weigh === undefined ? 0 : weigh(value, key);
      checkCount('weight', weight, 0);
      const until = expire() + ttl;
      const before = held.get(key);
      if (before !== undefined) {
        drop(before);
      }
      // What is left for the others: written so that no sum passes the largest exact number.
      const left = (maxWeight ?? Infinity) - weight;
      if (left < 0) {
        return false;
      }
      while (held.size === max || total > left) {
        drop(uses.after);
      }
      // `-0` is held as 0, as a `Map` does.
      const name = key === 0 ? (0 as K) : key;
      const entry: Entry<K, V> = { before: uses, after: uses, key: name, value, weight, written: undefined };
      held.set(key, entry);
      enter(uses, entry);
      total += weight;
      if (ttl !== Infinity) {
        entry.written = { before: writes, after: writes, entry, until };
        enter(writes, entry.written);
      }
      return true;
    },
    delete: (key) => {
      const entry = find(key);
      if (entry !== undefined) {
        drop(entry);
      }
      return entry !== undefined;
    },
    clear: () => {
      held.clear();
      apart(uses);
      apart(writes);
      total = 0;
    },
    [Symbol.iterator]: () => {
      expire();
      const entries: [K, V][] = [];
      for (let entry = uses.after; entry !== uses; entry = entry.after) {
        entries.push([entry.key, entry.value]);
      }
      return entries.values();
    },
  };
}
