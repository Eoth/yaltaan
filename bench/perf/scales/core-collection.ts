import {
  chunks,
  countBy,
  differenceBy,
  indexBy,
  intersectionBy,
  mapConcurrent,
  maxBy,
  minBy,
  paginate,
  partition,
  sortBy,
  topK,
  uniqueBy,
  windows,
  zip,
} from '@yaltaan/core/collection';
import { names, readAll, shuffled, type Scales } from '../scale.ts';

const itself = <T>(item: T): T => item;
const ascending = (a: number, b: number): number => a - b;
const fallen = (count: number): number[] => shuffled(count).sort((a, b) => b - a);

const scales: Scales = {
  specifier: '@yaltaan/core/collection',
  works: {
    'chunks: n of O(n)': (n) => {
      const items = names(n);
      return () => Array.from(chunks(items, 10));
    },
    'chunks: n of O(n): one group': (n) => {
      const items = names(n);
      return () => Array.from(chunks(items, n));
    },
    'countBy: n of O(n)': (n) => {
      const items = names(n);
      return () => countBy(items, itself);
    },
    'differenceBy: n of O(n + m)': (n) => {
      const [items, others] = [names(n), names(100)];
      return () => differenceBy(items, others, itself);
    },
    'differenceBy: m of O(n + m)': (m) => {
      const [items, others] = [names(100), names(m)];
      return () => differenceBy(items, others, itself);
    },
    'differenceBy: n, m of O(n + m)': (n) => {
      const [items, others] = [names(n), names(n)];
      return () => differenceBy(items, others, itself);
    },
    'differenceBy: n, m of O(n + m): the same elements': (size) => {
      const items = names(size);
      return () => differenceBy(items, items, itself);
    },
    'indexBy: n of O(n)': (n) => {
      const items = names(n);
      return () => indexBy(items, itself);
    },
    'intersectionBy: n of O(n + m)': (n) => {
      const [items, others] = [names(n), names(100)];
      return () => intersectionBy(items, others, itself);
    },
    'intersectionBy: m of O(n + m)': (m) => {
      const [items, others] = [names(100), names(m)];
      return () => intersectionBy(items, others, itself);
    },
    'intersectionBy: n, m of O(n + m)': (n) => {
      const [items, others] = [names(n), names(n)];
      return () => intersectionBy(items, others, itself);
    },
    'mapConcurrent: n of O(n)': (n) => {
      const items = names(n);
      return () => readAll(mapConcurrent(items, itself, { concurrency: 4 }));
    },
    'mapConcurrent: n of O(n): all at once': (n) => {
      const items = names(n);
      return () => readAll(mapConcurrent(items, itself, { concurrency: n }));
    },
    'maxBy: n of O(n)': (n) => {
      const items = shuffled(n);
      return () => maxBy(items, itself);
    },
    'minBy: n of O(n)': (n) => {
      const items = shuffled(n);
      return () => minBy(items, itself);
    },
    'paginate: pageSize of O(pageSize)': (pageSize) => {
      const items = names(1000);
      return () => paginate(items, { pageIndex: 0, pageSize });
    },
    'paginate: n of O(n)': (n) => {
      const items = new Set(names(n));
      return () => paginate(items, { pageIndex: 0, pageSize: 10 });
    },
    'partition: n of O(n)': (n) => {
      const items = shuffled(n);
      return () => partition(items, (item) => item < 0.5);
    },
    'sortBy: n of O(n log n)': (n) => {
      const items = shuffled(n);
      return () => sortBy(items, itself);
    },
    'sortBy: n of O(n log n): equal, then in reverse': (n) => {
      const items = fallen(n);
      return () => sortBy(items, [() => 'key', itself]);
    },
    // From the largest down: each item enters the heap, and goes through its whole depth.
    'topK: n of O(n log k)': (n) => {
      const items = fallen(n);
      return () => topK(items, 10, ascending);
    },
    'topK: k of O(n log k)': {
      from: 8,
      at: (k) => {
        const items = fallen(500);
        return () => topK(items, k, ascending);
      },
    },
    'uniqueBy: n of O(n)': (n) => {
      const items = names(n);
      return () => uniqueBy(items, itself);
    },
    'uniqueBy: n of O(n): one key': (n) => {
      const items = names(n);
      return () => uniqueBy(items, () => 'key');
    },
    'windows: n of O(n × s)': (n) => {
      const items = names(n);
      return () => Array.from(windows(items, 10));
    },
    // A hundred windows at each size, past the width up to which V8 copies an element at a lesser cost.
    'windows: s of O(n × s)': {
      from: 2048,
      at: (s) => {
        const items = names(100 + s);
        return () => Array.from(windows(items, s));
      },
    },
    'zip: n of O(n × k)': (n) => {
      const sources = [names(n), names(n)];
      return () => Array.from(zip(sources));
    },
    'zip: k of O(n × k)': (k) => {
      const sources = Array.from({ length: k }, () => names(10));
      return () => Array.from(zip(sources));
    },
  },
};

export default scales;
