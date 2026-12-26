// Bounded caches: an LRU cache by number, by weight and by time, and the three functions that remember their answers.
export { createLru, memo, memoAsync, memoWeak } from '@yaltaan/core/cache';
