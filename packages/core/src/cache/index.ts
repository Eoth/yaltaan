// Bounded caches, ARCHITECTURE.md §7.7 and ADR 0077: the entries used last, the answers of a function, of one that
// answers later, of one that is asked about objects.
//
// One rule holds for all of them. An entry whose time has passed is gone, as if it had been deleted at that moment, for
// every method, for the size and for what is evicted; no timer is set, each call first lets go of what has expired. An
// answer whose work began before its key was invalidated is never kept. No cache is shared, and none is unbounded.
export { memoAsync, type MemoAsyncOptions, type MemoizedAsync } from './later.ts';
export { createLru, type CacheClock, type Lru, type LruOptions, type Weighing } from './lru.ts';
export { memo, memoWeak, type Keyed, type MemoOptions, type Primitive } from './memo.ts';
