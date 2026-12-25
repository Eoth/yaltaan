import {
  defaults,
  get,
  has,
  mapKeys,
  mapValues,
  merge,
  omit,
  pick,
  redact,
  remove,
  set,
  update,
} from '@yaltaan/core/object';
import type { Path } from '@yaltaan/core/path';
import { names, nested, onRecord, record, type Scales, type SizedWork, type WorkAt } from '../scale.ts';

const keyOf = (item: unknown): unknown => (item as { readonly id: string }).id;

type Access = (value: unknown, path: Path) => unknown;

/** One name after the other, as deep as the value goes. */
const deeper =
  (access: Access): WorkAt =>
  (d) => {
    const [value, path] = [nested(d, 1), names(d)];
    return () => access(value, path);
  };

/** A field of a record of `w` others. */
const wider = (access: Access): SizedWork =>
  onRecord((w) => {
    const value = record(w, 1);
    return () => access(value, ['key0']);
  });

/** A record of `size` fields, whose first one goes a tenth as deep. */
const both = (access: Access): SizedWork =>
  onRecord((size) => {
    const depth = size / 10;
    const [value, path] = [{ ...record(size, 1), ...(nested(depth, 1) as object) }, names(depth)];
    return () => access(value, path);
  });

/** The last of `n` rows, by its key. */
const searched =
  (access: Access): WorkAt =>
  (n) => {
    const rows = names(n).map((id) => ({ id }));
    return () => access(rows, [{ key: `key${n - 1}` }]);
  };

/** An array of `n` places, all holes but the last: only its length says what walking it costs. */
const holes = (n: number): { readonly key0?: number }[] => {
  const rows = new Array<{ readonly key0?: number }>(n);
  rows[n - 1] = { key0: 1 };
  return rows;
};

const getIn: Access = (value, path) => get(value, path, { keyOf });
const hasIn: Access = (value, path) => has(value, path, { keyOf });
const setIn: Access = (value, path) => set(value, path, 2);
const updateIn: Access = (value, path) => update(value, path, () => 2);
const removeIn: Access = (value, path) => remove(value, path);

const scales: Scales = {
  specifier: '@yaltaan/core/object',
  works: {
    'defaults: n of O(n)': onRecord((n) => {
      const [value, fallback] = [record(n, 1), record(n, 2)];
      return () => defaults(value, fallback);
    }),
    'defaults: n of O(n): a chain': (n) => {
      const [value, fallback] = [nested(n, {}), nested(n, { last: 1 })];
      return () => defaults(value, fallback as never);
    },
    'get: d of O(d)': deeper(getIn),
    'get: n of O(n)': searched(getIn),
    'has: d of O(d)': deeper(hasIn),
    'has: n of O(n)': searched(hasIn),
    'mapKeys: n of O(n)': onRecord((n) => {
      const value = record(n, 1);
      return () => mapKeys(value, (key) => key);
    }),
    'mapValues: n of O(n)': onRecord((n) => {
      const value = record(n, 1);
      return () => mapValues(value, (field) => field);
    }),
    'merge: n of O(n)': onRecord((n) => {
      const [base, overrides] = [record(n, 1), record(n, 2)];
      return () => merge(base, overrides, { arrays: 'replace' });
    }),
    'merge: n of O(n): a chain': (n) => {
      const [base, overrides] = [nested(n, 1), nested(n, 2)];
      return () => merge(base, overrides as never, { arrays: 'replace' });
    },
    'omit: n of O(n)': onRecord((n) => {
      const value = record(n, 1);
      return () => omit(value, { key0: true });
    }),
    'omit: n of O(n): a chain': (n) => {
      const [value, mask] = [nested(n, 1), nested(n, true)];
      return () => omit(value, mask as never);
    },
    'omit: n of O(n): holes': (n) => {
      const value = holes(n);
      return () => omit(value, { key0: true });
    },
    'pick: n of O(n + m)': (n) => {
      const value = holes(n);
      return () => pick(value, { key0: true });
    },
    'pick: m of O(n + m)': onRecord((m) => {
      const [value, mask] = [record(5000, 1), record(m, true as const)];
      return () => pick(value, mask);
    }),
    'pick: m of O(n + m): a chain': (m) => {
      const [value, mask] = [nested(m, 1), nested(m, true)];
      return () => pick(value, mask as never);
    },
    // One element, whose fields the mask names.
    'pick: n, m of O(n + m)': onRecord((size) => {
      const [value, mask] = [holes(size) as object[], record(size, true as const)];
      value[size - 1] = record(size, 1);
      return () => pick(value, mask as never);
    }),
    'redact: n of O(n)': onRecord((n) => {
      const value = record(n, 1);
      return () => redact(value, { key0: true });
    }),
    'redact: n of O(n): a chain': (n) => {
      const [value, mask] = [nested(n, 1), nested(n, true)];
      return () => redact(value, mask as never);
    },
    'redact: n of O(n): holes': (n) => {
      const value = holes(n);
      return () => redact(value, { key0: true });
    },
    'remove: d of O(d + w)': deeper(removeIn),
    'remove: w of O(d + w)': wider(removeIn),
    'remove: d, w of O(d + w)': both(removeIn),
    'set: d of O(d + w)': deeper(setIn),
    'set: w of O(d + w)': wider(setIn),
    'set: d, w of O(d + w)': both(setIn),
    'update: d of O(d + w)': deeper(updateIn),
    'update: w of O(d + w)': wider(updateIn),
    'update: d, w of O(d + w)': both(updateIn),
  },
};

export default scales;
