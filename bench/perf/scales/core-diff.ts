import { apply, diff, fromJsonPatch, invert, toJsonPatch, type Operation } from '@yaltaan/core/diff';
import { nested, onRecord, record, shuffled, type Scales, type SizedWork } from '../scale.ts';

interface Row {
  readonly id: number;
  readonly value: number;
}
const BY_KEY = { keyOf: (row: unknown) => (row as Row).id };

/** `count` rows of ids from 0 on, in the order of `ids`. */
const rows = (ids: readonly number[], value = 0): Row[] => ids.map((id) => ({ id, value }));
const upTo = (count: number): number[] => Array.from({ length: count }, (_, id) => id);
/** The numbers up to `count` in no order. */
function mixed(count: number): number[] {
  const drawn = shuffled(count);
  return upTo(count).sort((a, b) => drawn[a]! - drawn[b]!);
}

/** `count` operations on a list of `size` rows, all over it: a row that moves, one that comes, one that changes. */
function operations(count: number, size: number): Operation[] {
  const [places, targets] = [shuffled(count), shuffled(count + 1)];
  return places.map((place, index): Operation => {
    const [at, to] = [Math.floor(place * size), Math.floor(targets[index]! * size)];
    return [
      { op: 'move', path: ['rows', { key: at }], to },
      { op: 'add', path: ['rows', at], value: { id: size + index, value: 0 } },
      { op: 'replace', path: ['rows', { key: at }, 'value'], value: index },
    ][index % 3] as Operation;
  });
}

/** `size` rows in eight lists, themselves in a list. */
const listed = (size: number) => upTo(8).map((id) => ({ id, rows: rows(upTo(size / 8)) }));
/** 64 operations in these eight lists. */
const inEach = (size: number): Operation[] =>
  operations(64, size / 8).map((operation, index): Operation => ({
    ...operation,
    path: [{ key: index % 8 }, ...operation.path],
  }));

/** `count` operations that each change a field of a record of `size` ones, all over it. */
const changes = (count: number, size: number): Operation[] =>
  shuffled(count).map((place, value) => ({ op: 'replace', path: [`key${Math.floor(place * size)}`], value }));

/** Operations on a list shorter than they are many: a row is looked for no further than the list is long. */
const manyOn = (size: number, call: (patch: Operation[], value: unknown) => () => unknown): SizedWork => ({
  from: 512,
  at: (s) => call(operations(s, size), { rows: rows(upTo(size)) }),
});

const scales: Scales = {
  specifier: '@yaltaan/core/diff',
  works: {
    'diff: n of O(n)': onRecord((n) => {
      const [a, b] = [record(n, 1), record(n, 2)];
      return () => diff(a, b);
    }),
    'diff: n of O(n): a list of records': (n) => {
      const [a, b] = [rows(upTo(n)), rows(upTo(n), 1)];
      return () => diff(a, b);
    },
    'diff: n of O(n): a chain': (n) => {
      const [a, b] = [nested(n, 1), nested(n, 2)];
      return () => diff(a, b);
    },
    'diff: n of O(n log n)': (n) => {
      const [a, b] = [rows(upTo(n)), rows(mixed(n), 1)];
      return () => diff(a, b, BY_KEY);
    },
    'diff: n of O(n log n): from one end to the other': (n) => {
      const [a, b] = [rows(upTo(n)), rows(upTo(n).reverse())];
      return () => diff(a, b, BY_KEY);
    },
    'apply: s of O(s + w)': onRecord((s) => {
      const [value, patch] = [record(1100, 1), changes(s, 1100)];
      return () => apply(patch, value);
    }),
    'apply: w of O(s + w)': onRecord((w) => {
      const [value, patch] = [record(w, 1), changes(1100, w)];
      return () => apply(patch, value);
    }),
    // As deep as a path may go: lists of the same length, each the first element of another.
    'apply: w of O(s + w): a chain': {
      from: 8192,
      at: (w) => {
        const path = Array<number>(64).fill(0);
        const value = path.reduce<unknown>((inner) => [inner, ...upTo(w / 64)], 1);
        return () => apply([{ op: 'replace', path, value: 2 }], value);
      },
    },
    'apply: s, w of O(s + w)': onRecord((n) => {
      const [value, patch] = [record(n, 1), changes(n, n)];
      return () => apply(patch, value);
    }),
    'apply: s of O(s × w)': manyOn(128, (patch, value) => () => apply(patch, value, BY_KEY)),
    'apply: w of O(s × w)': (w) => {
      const [value, patch] = [{ rows: rows(upTo(w)) }, operations(64, w)];
      return () => apply(patch, value, BY_KEY);
    },
    'apply: w of O(s × w): lists in a list': {
      from: 512,
      at: (w) => {
        const [value, patch] = [listed(w), inEach(w)];
        return () => apply(patch, value, BY_KEY);
      },
    },
    'invert: n of O(n)': (n) => {
      const patch = diff({ rows: rows(upTo(n)) }, { rows: rows(mixed(n), 1) }, { ...BY_KEY, reversible: true });
      return () => invert(patch);
    },
    'toJsonPatch: s of O(s × w)': manyOn(128, (patch, value) => () => toJsonPatch(patch, value, BY_KEY)),
    'toJsonPatch: w of O(s × w)': (w) => {
      const [value, patch] = [{ rows: rows(upTo(w)) }, operations(64, w)];
      return () => toJsonPatch(patch, value, BY_KEY);
    },
    'toJsonPatch: w of O(s × w): lists in a list': {
      from: 512,
      at: (w) => {
        const [value, patch] = [listed(w), inEach(w)];
        return () => toJsonPatch(patch, value, BY_KEY);
      },
    },
    'fromJsonPatch: s of O(s × w)': (s) => {
      const value = { rows: rows(upTo(1024)), others: [] };
      const [places, moved] = [shuffled(s), shuffled(s + 1)];
      const document = places.map((place, index) => {
        const [at, to] = [place, moved[index]!].map((drawn) => `/rows/${Math.floor(drawn * 512)}`);
        return [
          { op: 'move', from: at, path: to },
          { op: 'copy', from: at, path: '/others/0' },
          { op: 'add', path: to, value: { id: index } },
          { op: 'replace', path: `${at}/id`, value: 1 },
        ][index % 4];
      });
      return () => fromJsonPatch(document, value);
    },
    'fromJsonPatch: w of O(s × w)': onRecord((w) => {
      const document = upTo(64).map((at) => ({ op: 'move', from: `/key${at}`, path: `/moved${at}` }));
      const value = record(w, 1);
      return () => fromJsonPatch(document, value);
    }),
    'fromJsonPatch: w of O(s × w): lists of records': onRecord((w) => {
      const document = upTo(64).map((at) => ({ op: 'move', from: `/0/key${at}`, path: `/0/moved${at}` }));
      const value = [record(w, 1)];
      return () => fromJsonPatch(document, value);
    }),
  },
};

export default scales;
