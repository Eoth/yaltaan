// Bounded caches, ARCHITECTURE.md §7.7 and ADR 0077: the entries used last, the answers of a function, of one that
// answers later, of one that is asked about objects.
//
// Expired entries count as gone even for size and eviction. Only memoAsync tracks work in progress, so only it can
// keep an answer out of the cache when its key was invalidated during the call.
export { memoAsync, type MemoAsyncOptions, type MemoizedAsync } from './later.ts';
export { createLru, type CacheClock, type Lru, type LruOptions, type Weighing } from './lru.ts';
export { memo, memoWeak, type Keyed, type MemoOptions, type Primitive } from './memo.ts';
