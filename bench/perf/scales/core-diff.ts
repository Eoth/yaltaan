import { apply, diff, type Operation } from '@yaltaan/core/diff';
import { names, nested, onRecord, record, shuffled, type Scales } from '../scale.ts';

/** `count` operations that each change a field of a record of `size` ones, all over it. */
const changes = (count: number, size: number): Operation[] =>
  shuffled(count).map((place, value) => ({ op: 'replace', path: [`key${Math.floor(place * size)}`], value }));

const scales: Scales = {
  specifier: '@yaltaan/core/diff',
  works: {
    'diff: n of O(n)': onRecord((n) => {
      const [a, b] = [record(n, 1), record(n, 2)];
      return () => diff(a, b);
    }),
    'diff: n of O(n): a chain': (n) => {
      const [a, b] = [nested(n, 1), nested(n, 2)];
      return () => diff(a, b);
    },
    'apply: s of O(s + w)': onRecord((s) => {
      const [value, patch] = [record(1100, 1), changes(s, 1100)];
      return () => apply(patch, value);
    }),
    'apply: w of O(s + w)': onRecord((w) => {
      const [value, patch] = [record(w, 1), changes(1100, w)];
      return () => apply(patch, value);
    }),
    // A path is as long as what it goes down is deep.
    'apply: w of O(s + w): a chain': (w) => {
      const [value, patch] = [nested(w, 1), [{ op: 'replace', path: names(w), value: 2 }] as const];
      return () => apply(patch, value);
    },
    'apply: s, w of O(s + w)': onRecord((n) => {
      const [value, patch] = [record(n, 1), changes(n, n)];
      return () => apply(patch, value);
    }),
  },
};

export default scales;
